/** ── The delegated-cognition relay (docs/delegated-cognition-provider.md) ────
 *  The second transport a Model provider can ride: instead of an endpoint the
 *  backend dials OUT to (`generateReply`), a `kind:'session'` provider is dialed
 *  INTO — a connector next to an AI session the user already runs long-polls
 *  `GET /relay/poll` with the rendezvous secret, receives a turn's prompt, lets
 *  its session's model generate, and posts the answer to `POST /relay/reply`.
 *
 *  Deliberately small (the third design pass; widened per-channel by the v4
 *  multi-session pass): per relay there is at most **one in-flight prompt per
 *  CHANNEL** — a channel is a UI session, so distinct conversations run
 *  concurrently (capped by `RELAY_MAX_INFLIGHT`) while a channel's own second
 *  turn still refuses fast as `relay_busy` — and at most **one parked puller**
 *  (newest wins — a fresh poll preempts a zombie socket). Every prompt is
 *  self-contained (it carries its channel's full history), so the far session
 *  needs no per-channel memory. Binding is presenting the secret: there is no
 *  enrollment protocol, so a laptop-sleep or backend-restart reconnect is the same
 *  act as connecting the first time. The durable identity is the provider row
 *  (its `secretHash`); everything here is transient, like the runner registry.
 *
 *  Liveness = a parked puller OR an in-flight turn (§7.3): while the far model
 *  generates, no socket is parked, so the in-flight entry is the proof-of-life
 *  across the generation gap — no lease clock, no heartbeat cadence. The TTL only
 *  bridges the idle re-poll gap. Clocks are env-tunable and read per call:
 *  `RELAY_POLL_MS` (bounded long-poll window), `RELAY_TTL_MS` (idle grace — must
 *  exceed the poll window), `RELAY_TIMEOUT_MS` (relayReply's own turn deadline —
 *  `MODEL_TIMEOUT_MS` never sees a relay turn). */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type {
  Agent,
  EscalationProposal,
  RelationOp,
  RelayPollResult,
  RelayPrompt,
  RelayPromptTurn,
  RelayToolCall,
  RelayToolDefinition,
  ServerEvent,
  SessionContext,
  ToolActivity,
} from '../contract/index.ts'
import { systemPrompt, type ReplyHandlers, type ReplyResult, type ReplySession } from './generate.ts'
import { baseToolDefinitions, type ToolContext } from './model/tools.ts'
import { deriveConnectorTools, EXTERNAL_CATALOG_LIMIT_MESSAGE } from './model/connectorTools.ts'
import { TOOL_RECEIPT_DATA_LABEL, TOOL_RECEIPT_SYSTEM_ADDITION } from './toolActivityHistory.ts'
import type { McpConnectionView } from '../contract/mcpConnections.ts'
import { deriveApiTools, type ApiToolRuntime } from './model/apiTools.ts'
import { chunkText } from './model/replies.ts'
import { positiveNumberEnv } from './env.ts'
import { attachmentPrompt } from './attachmentInput.ts'
import { deriveServerSecret } from './auth.ts'
import { executeToolBatch, toolExecutionLimits, toolLoopLimits } from './toolExecution.ts'
import { createModelUsageRecorder } from './modelUsage.ts'

/** ── The rendezvous secret ───────────────────────────────────────────────────
 *  High-entropy bearer token, exposed only by its mint/rotate ceremony. Only its
 *  SHA-256 persists (on the server-only `ProviderConfig`) — at once the credential,
 *  durable re-bind identity, and restart-recovery key (§6.1). Unkeyed tokens carry
 *  192 random bits; keyed creation and rotation use 256 HMAC bits, so a fast hash
 *  (not a password KDF) is appropriate for both. */
const SECRET_PREFIX = 'rv_live_'

export function mintRelaySecret(): string {
  return `${SECRET_PREFIX}${randomBytes(24).toString('base64url')}`
}

/** Reconstruct the one-time secret for a keyed provider mint after a response
 * or backend process was lost. HMAC keeps an observed row id/key from being a
 * bearer credential; a stable deployment secret makes restart recovery possible
 * without ever persisting plaintext. */
export function deriveRelayCreationSecret(tenantId: string, idempotencyKey: string): string {
  const bytes = deriveServerSecret('provider-relay-creation-v1', `${tenantId}\0${idempotencyKey}`)
  return `${SECRET_PREFIX}${bytes.toString('base64url')}`
}

/** Reconstruct the credential for one exact keyed rotation after an acknowledgement
 * is lost. The provider id separates two relays even when a client repeats a key. */
export function deriveRelayRotationSecret(
  tenantId: string,
  providerId: string,
  idempotencyKey: string,
): string {
  const bytes = deriveServerSecret(
    'provider-relay-rotation-v1',
    `${tenantId}\0${providerId}\0${idempotencyKey}`,
  )
  return `${SECRET_PREFIX}${bytes.toString('base64url')}`
}

export function hashRelaySecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

/** The tail for the masked `rv_live_••••3f9a` fingerprint — never the secret. */
export function relaySecretHint(secret: string): string {
  return secret.slice(-4)
}

/** Constant-time digest equality (the `timingSafeEqual` bearer-wall pattern). */
export function sameSecretHash(a: string, b: string): boolean {
  const ab = Buffer.from(a) as Uint8Array
  const bb = Buffer.from(b) as Uint8Array
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/** ── Framing dedupe (v3) ─────────────────────────────────────────────────────
 *  Content address for the prompt's near-invariant parts (system framing, tool
 *  schemas): SHA-256, truncated — a cache key, not a credential, so 16 hex chars
 *  (64 bits) are plenty against accidental collision. Deterministic across
 *  restarts by construction (pure content hash), which is what makes the
 *  connector's cache survive a backend restart. */
export function hashRelayContent(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16)
}

/** Strip the bodies a puller already holds — decided at DELIVERY time (per
 *  puller, against the hashes its poll advertised), never at build time: the
 *  same in-flight prompt must deliver full to a fresh connector and pruned to a
 *  warm one, whichever shows up. */
function deliverPrompt(prompt: RelayPrompt, have: ReadonlySet<string>): RelayPrompt {
  if (!have.size) return prompt
  const pruned = { ...prompt }
  if (prompt.system !== undefined && have.has(prompt.systemHash)) delete pruned.system
  if (prompt.tools !== undefined && prompt.toolsHash && have.has(prompt.toolsHash)) delete pruned.tools
  return pruned
}

/** How a relayed entry resolves: the far session's prose (a refusal is a reply),
 *  its relayed-unexecuted tool calls (v2 — the loop continues with a follow-up
 *  entry carrying the executed results), or the connector's own explicit
 *  failure (§7.6). */
export type RelayOutcome =
  | { kind: 'completion'; text: string }
  | { kind: 'toolCalls'; calls: RelayToolCall[] }
  | { kind: 'error'; reason: string }

interface InflightTurn {
  entryId: string
  /** The platform conversation this turn belongs to (v4 — one in-flight entry
   *  per channel; the prompt's `channel.id`, '' for a channel-less prompt). */
  channelId: string
  prompt: RelayPrompt
  /** Delivered to a puller (the generation gap) vs still waiting for one. */
  taken: boolean
  settle: (o: RelayOutcome) => void
}

interface ParkedPoll {
  resolve: (r: RelayPollResult) => void
  timer: ReturnType<typeof setTimeout>
  /** The framing/tool hashes this puller advertised as cached — bodies it
   *  already holds are stripped from whatever prompt it is handed. */
  have: ReadonlySet<string>
  images: boolean
}

let entrySeq = 0

/** The allocation-free empty view `turnsOf` hands back for unknown relays. */
const EMPTY_TURNS: ReadonlyMap<string, InflightTurn> = new Map()

/** The transient half of every relay, keyed by provider id (the relay id IS the
 *  provider id, §7.3). Since v4 a relay admits SEVERAL in-flight entries — one
 *  per **channel** (UI session), capped by `RELAY_MAX_INFLIGHT` — so distinct
 *  conversations run concurrently over one drain loop while a channel still
 *  admits one turn at a time. Constructed by the store with its `emit`, like
 *  `RunnerRegistry`. */
export class RelayRuntime {
  /** providerId → entryId → turn (insertion order = delivery order). */
  private readonly inflight = new Map<string, Map<string, InflightTurn>>()
  private readonly parked = new Map<string, ParkedPoll>()
  private readonly lastSeen = new Map<string, number>()
  /** The v5 serving handshake's far-side half: the concurrent-conversation count
   *  the binding's polls advertise (`?channels=`), re-recorded on EVERY poll
   *  (stateless, like the `have` hashes). Absent advertisement = 1 — a silent
   *  far side is SERIAL (a pre-v4 connector's depth-1 buffer drops a second
   *  undelivered prompt, so fanning out to it would lose turns). Transient,
   *  like everything here. */
  private readonly advertised = new Map<string, number>()
  private readonly imageCapable = new Set<string>()
  /** Relays currently announced online (drives edge-triggered relay.* events). */
  private readonly announced = new Set<string>()
  private readonly reapTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly emit: (e: ServerEvent) => void
  private readonly now: () => number

  // Explicit field assignment (not parameter properties) — Node's runtime
  // type-stripping only supports erasable TS syntax.
  constructor(emit: (e: ServerEvent) => void, now: () => number = () => Date.now()) {
    this.emit = emit
    this.now = now
  }

  private ttlMs(): number {
    return positiveNumberEnv(process.env.RELAY_TTL_MS, 90_000)
  }
  private pollWindowMs(): number {
    return positiveNumberEnv(process.env.RELAY_POLL_MS, 25_000)
  }
  /** Concurrent-conversation ceiling per relay (v4; the server-side bound on
   *  the negotiated window). "In flight" means a turn is WAITING on the far
   *  side, not being processed in parallel — the mailbox queues and a serial
   *  far model drains one at a time — so the cap guards turn LATENCY against
   *  the relay deadline, not correctness. Default 8 (the first live run showed
   *  4 quietly nullified an ambitious declaration; the advertisement clamp is
   *  16, and `RELAY_MAX_INFLIGHT` tunes either way). */
  private maxInflight(): number {
    return positiveNumberEnv(process.env.RELAY_MAX_INFLIGHT, 8)
  }

  /** Read-only view of a relay's in-flight turns — never allocates (reads for
   *  unknown/retired relays must not seed the map; only `offer` creates). */
  private turnsOf(providerId: string): ReadonlyMap<string, InflightTurn> {
    return this.inflight.get(providerId) ?? EMPTY_TURNS
  }

  /** Online = a parked puller OR an in-flight turn OR a fresh `lastSeen` (§7.3).
   *  The in-flight entry keeps a relay alive across the generation gap, when no
   *  socket is held; the TTL covers only the sub-second idle re-poll hop. */
  online(providerId: string): boolean {
    if (this.parked.has(providerId) || this.turnsOf(providerId).size > 0) return true
    const seen = this.lastSeen.get(providerId)
    return seen !== undefined && this.now() - seen < this.ttlMs()
  }

  /** One turn at a time per CHANNEL (v4) — the `relay_busy` pre-turn gate reads
   *  this for the sending session; other sessions' turns run concurrently. */
  busy(providerId: string, channelId: string): boolean {
    for (const turn of this.turnsOf(providerId).values()) if (turn.channelId === channelId) return true
    return false
  }

  /** The NEGOTIATED concurrent-conversation ceiling (v5 handshake): the server
   *  cap bounded by what the binding's polls advertise. No advertisement ⇒ 1. */
  window(providerId: string): number {
    return Math.min(this.maxInflight(), this.advertised.get(providerId) ?? 1)
  }

  /** How many conversations hold an in-flight turn right now (≤ one entry per
   *  channel — the per-channel wall — so the entry count IS the channel count). */
  activeConversations(providerId: string): number {
    return this.turnsOf(providerId).size
  }

  /** The relay-wide ceiling (v4; negotiated since v5): every admitted slot is
   *  taken — the pre-turn gate refuses a NEW conversation's turn until one
   *  settles. */
  atCapacity(providerId: string): boolean {
    return this.turnsOf(providerId).size >= this.window(providerId)
  }

  /** The observed half of the v5 handshake: an entry was delivered or settled.
   *  Thin by convention (the client re-reads the providers list for the
   *  `activeConversations` / `conversationWindow` stamps). */
  private notifyActivity(providerId: string): void {
    this.emit({ type: 'relay.activity', providerId })
  }

  /** A connector activity (poll / reply) proves liveness: refresh `lastSeen`,
   *  announce the flip to online, and re-arm the offline check. */
  private markSeen(providerId: string): void {
    this.lastSeen.set(providerId, this.now())
    if (!this.announced.has(providerId)) {
      this.announced.add(providerId)
      this.emit({ type: 'relay.connected', providerId })
    }
    this.armReap(providerId)
  }

  /** Re-arm the single offline check. Edge-triggered like `reapStale`, but timer-
   *  driven: when it fires and nothing keeps the relay online, announce offline.
   *  (`unref` so a pending check never holds the process open.) */
  private armReap(providerId: string): void {
    const prev = this.reapTimers.get(providerId)
    if (prev) clearTimeout(prev)
    const timer = setTimeout(() => {
      this.reapTimers.delete(providerId)
      if (this.online(providerId)) this.armReap(providerId)
      else if (this.announced.delete(providerId)) this.emit({ type: 'relay.disconnected', providerId })
    }, this.ttlMs() + 50)
    ;(timer as { unref?: () => void }).unref?.()
    this.reapTimers.set(providerId, timer)
  }

  /** Offer a turn's prompt to the relay's mailbox. Returns the entry + the
   *  completion promise `relayReply` awaits, or `undefined` when the prompt's
   *  channel already has a turn in flight or the relay is at its concurrency
   *  ceiling (the busy races the pre-turn gate usually catches first). A
   *  `continuation` offer (a tool round of a turn already underway — the channel
   *  held a slot until its previous round settled a moment ago) bypasses only
   *  the CEILING, never the per-channel wall: without the bypass, a rival
   *  channel filling the last slot between rounds would fail a mid-flight
   *  conversation, and the transient overshoot is bounded by the number of
   *  turns already admitted. If a puller is parked, the prompt is handed over
   *  on the spot — a parked puller means no undelivered entry exists, so this
   *  one is next. */
  offer(providerId: string, prompt: RelayPrompt, continuation = false): { entryId: string; completion: Promise<RelayOutcome> } | undefined {
    const channelId = prompt.channel?.id ?? ''
    if (this.busy(providerId, channelId) || (!continuation && this.atCapacity(providerId))) return undefined
    const entryId = `rve-${(entrySeq += 1).toString(36)}-${this.now().toString(36)}`
    let settle!: (o: RelayOutcome) => void
    const completion = new Promise<RelayOutcome>((resolve) => {
      settle = resolve
    })
    const turn: InflightTurn = { entryId, channelId, prompt, taken: false, settle }
    let turns = this.inflight.get(providerId)
    if (!turns) {
      turns = new Map()
      this.inflight.set(providerId, turns)
    }
    turns.set(entryId, turn)
    const parked = this.parked.get(providerId)
    if (parked) {
      this.parked.delete(providerId)
      clearTimeout(parked.timer)
      turn.taken = true
      parked.resolve(this.deliverTurn(providerId, turn, parked.have, parked.images))
    }
    // One signal per offer, delivered-on-the-spot or queued alike — the entry
    // now COUNTS toward `activeConversations`, so the observers must hear it.
    this.notifyActivity(providerId)
    return { entryId, completion }
  }

  /** A connector's long-poll. Resolves with the oldest undelivered prompt (now
   *  or when one arrives), `{idle}` after the bounded window (the §4.2 re-call
   *  sentinel), or `{superseded}` when a newer poll takes the parked slot
   *  (newest wins — a zombie socket must not lock out the restarted loop) or the
   *  relay retires. `abandon` is the socket-close hook: it unparks AND resolves,
   *  so the route handler never dangles. */
  poll(
    providerId: string,
    have: ReadonlySet<string> = new Set(),
    channels?: number,
    images = false,
  ): { result: Promise<RelayPollResult>; abandon: () => void } {
    if (images === true) this.imageCapable.add(providerId)
    else this.imageCapable.delete(providerId)
    // Record the advertisement EVERY poll (stateless, like `have`): a malformed
    // or absent value reads as serial — the minimal-risk meaning (INV-9's shape:
    // an absence never widens what the far side is sent).
    this.advertised.set(providerId, Number.isFinite(channels) && channels! >= 1 ? Math.min(Math.floor(channels!), 16) : 1)
    this.markSeen(providerId)
    for (const turn of this.turnsOf(providerId).values()) {
      if (turn.taken) continue
      turn.taken = true
      const result = this.deliverTurn(providerId, turn, have, images)
      this.notifyActivity(providerId)
      return { result: Promise.resolve(result), abandon: () => {} }
    }
    const prev = this.parked.get(providerId)
    if (prev) {
      this.parked.delete(providerId)
      clearTimeout(prev.timer)
      prev.resolve({ superseded: true })
    }
    let resolveResult!: (r: RelayPollResult) => void
    const result = new Promise<RelayPollResult>((resolve) => {
      resolveResult = resolve
    })
    const parked: ParkedPoll = {
      resolve: resolveResult,
      timer: setTimeout(() => this.unpark(providerId, parked, { idle: true }), this.pollWindowMs()),
      have,
      images,
    }
    ;(parked.timer as { unref?: () => void }).unref?.()
    this.parked.set(providerId, parked)
    return { result, abandon: () => this.unpark(providerId, parked, { idle: true }) }
  }

  supportsImages(providerId: string): boolean { return this.imageCapable.has(providerId) }

  /** A connector can be replaced after generation captured its capability.
   * Recheck the actual receiver: never send image-bearing input to an old
   * connector that would silently discard it while reporting a normal reply. */
  private deliverTurn(providerId: string, turn: InflightTurn, have: ReadonlySet<string>, images: boolean): RelayPollResult {
    if (!images && turn.prompt.messages.some((message) => message.images?.length)) {
      this.dropTurn(providerId, turn.entryId)
      turn.settle({ kind: 'error', reason: 'The connected session no longer supports images. Reconnect with the current connector and try again.' })
      return { idle: true }
    }
    return { entryId: turn.entryId, prompt: deliverPrompt(turn.prompt, have) }
  }

  /** Remove THIS parked poll (if still the one parked) and settle its promise.
   *  Idempotent — the window timer and the socket-close hook can both fire. */
  private unpark(providerId: string, parked: ParkedPoll, result: RelayPollResult): void {
    if (this.parked.get(providerId) !== parked) return
    this.parked.delete(providerId)
    clearTimeout(parked.timer)
    parked.resolve(result)
    this.armReap(providerId) // the socket just left — start the idle-gap clock
  }

  /** A connector's answer. Settles the entry it names — only the live one; a late
   *  or duplicate submit gets `gone` (410: settled or gone, drop it and poll on).
   *  The one response covers post-deadline, post-cancel, post-rotate AND
   *  network-retry duplicates (§7.1 — no recorded-ack cache to maintain). */
  submit(providerId: string, entryId: string, outcome: RelayOutcome): 'accepted' | 'gone' {
    this.markSeen(providerId)
    const turn = this.inflight.get(providerId)?.get(entryId)
    if (!turn) return 'gone'
    this.dropTurn(providerId, entryId)
    turn.settle(outcome)
    this.notifyActivity(providerId)
    return 'accepted'
  }

  /** Drop an in-flight entry WITHOUT settling — `relayReply`'s own deadline or
   *  cancel path already resolved its race; a late submit now meets 410. */
  clear(providerId: string, entryId: string): void {
    if (this.dropTurn(providerId, entryId)) this.notifyActivity(providerId)
  }

  /** Delete one turn, pruning the relay's map when it empties — `inflight` must
   *  only hold relays with live turns, or retired providers accrete empty maps. */
  private dropTurn(providerId: string, entryId: string): boolean {
    const turns = this.inflight.get(providerId)
    if (!turns?.delete(entryId)) return false
    if (turns.size === 0) this.inflight.delete(providerId)
    return true
  }

  /** The kill switch (rotate / delete — §7.5): the parked poll is superseded on
   *  the spot, every in-flight turn fails to its fallback immediately (not at
   *  the deadline), and the relay announces offline. A later poll re-binds only
   *  by presenting whatever secret the provider row NOW carries. */
  retire(providerId: string): void {
    const parked = this.parked.get(providerId)
    if (parked) this.unpark(providerId, parked, { superseded: true })
    for (const turn of this.turnsOf(providerId).values()) {
      turn.settle({ kind: 'error', reason: 'The relay was rotated or removed.' })
    }
    this.inflight.delete(providerId)
    this.advertised.delete(providerId)
    this.imageCapable.delete(providerId)
    this.lastSeen.delete(providerId)
    const timer = this.reapTimers.get(providerId)
    if (timer) clearTimeout(timer)
    this.reapTimers.delete(providerId)
    if (this.announced.delete(providerId)) this.emit({ type: 'relay.disconnected', providerId })
  }
}

/** ── relayReply — the relay transport's turn driver ──────────────────────────
 *  The `kind:'session'` sibling of `generateReply`, behind the exact same seam
 *  (`ReplyHandlers` in, `ReplyResult` out) so the messages route around it doesn't
 *  change. No Messages impersonation anywhere (§6.5): it owns its own deadline
 *  (`RELAY_TIMEOUT_MS`, spanning the WHOLE turn — every tool round shares it),
 *  knows its relay as a plain argument, streams the whole completion via
 *  `chunkText` (no token streaming — the reply arrives when the far session
 *  answers), and estimates usage (~4 chars/token — the backend never sees the
 *  far session's real meter). Degrades to the relay-specific fallback copy on
 *  deadline or error — mid-turn included, which the shared `fallbackReply`
 *  couldn't say.
 *
 *  v2 runs the same tool-use loop `generateReply` runs, over the mailbox: the
 *  prompt document declares the turn's tools (the Agent's allowlist + the
 *  session's attached connectors); the far session RELAYS tool calls back
 *  unexecuted (`toolCalls` — the relay-not-execute discipline); the backend
 *  executes each into the identical consent-gated proposal a dial-out turn
 *  produces and offers a follow-up entry carrying the `toolResults`; the loop
 *  ends on prose. One offer/settle per round — the slot protocol is unchanged. */

const FALLBACK_TIMEOUT =
  'Your delegated session didn’t answer in time — make sure its drain loop is still running, then try again.'
const FALLBACK_DEGENERATE =
  'Your delegated session couldn’t produce a reply just now (its connector reported an error or an empty answer). Check the session and try again.'
const FALLBACK_BUSY = 'Your delegated session couldn’t take this turn — another turn claimed its slot first. Try again in a moment.'
const FALLBACK_LOOP =
  'Your delegated session kept relaying tool calls without concluding — the turn was stopped. Try again, or simplify the request.'

/** Stream a local relay-fallback message — the relay mirror of `fallbackReply`.
 *  Completed consent proposals/provenance from earlier rounds remain reviewable:
 *  a later timeout or runaway stop must not silently erase settled tool work. */
function relayFallback(
  handlers: ReplyHandlers,
  content: string,
  state?: {
    relationOps: RelationOp[]
    escalation?: EscalationProposal
    toolActivities: ToolActivity[]
    usage?: { inputTokens: number; outputTokens: number }
  },
): ReplyResult {
  const id = `msg_relay_fallback_${Date.now().toString(36)}`
  handlers.onStart(id)
  for (const c of chunkText(content)) handlers.onDelta(c)
  return {
    message: {
      id,
      role: 'assistant',
      content,
      relationActions: state?.relationOps.length ? state.relationOps : undefined,
      escalation: state?.escalation,
      toolActivities: state?.toolActivities.length ? state.toolActivities : undefined,
    },
    usage: state?.usage ?? { inputTokens: 0, outputTokens: 0 },
    outcome: 'fallback',
  }
}

const estimateTokens = (s: string): number => Math.ceil(s.length / 4)

/** ~4-chars/token estimate over the whole document — prose turns plus the JSON
 *  weight of relayed calls/results (the far session read those too). */
const turnChars = (t: RelayPromptTurn): number =>
  (t.text?.length ?? 0) + (t.toolCalls ? JSON.stringify(t.toolCalls).length : 0) + (t.toolResults ? JSON.stringify(t.toolResults).length : 0)

export async function relayReply(
  session: ReplySession,
  agent: Agent,
  text: string,
  handlers: ReplyHandlers,
  signal: AbortSignal | undefined,
  relay: RelayRuntime,
  providerId: string,
  commons?: ToolContext['commons'],
  connectorContexts: SessionContext[] = [],
  history: RelayPromptTurn[] = [],
  api?: ApiToolRuntime,
  externalMcpConnections?: readonly McpConnectionView[],
): Promise<ReplyResult> {
  // The turn's callable surface — the exact list `generateReply` declares: the
  // Agent's allowlist plus the session's attached connector/MCP tools (P6;
  // authority stays structural — only what's attached is reachable) plus the
  // generated API tools (access-parity INV-11 — the in-app leg is equally
  // capable whichever provider serves it). Renamed to
  // the wire's `inputSchema` so the contract stays SDK-shape-free.
  const ctx: ToolContext = { session: { id: session.id, title: session.title }, commons }
  // Session providers are minted with toolUse:true; the relay mail carries the
  // Agent's base allowlist through the same selector as endpoint generation.
  const agentTools = baseToolDefinitions(agent.tools, true)
  const { definitions: connectorDefs, bindings: connectorBindings, externalUnavailable } = deriveConnectorTools(connectorContexts, {
    externalMcpConnections,
    tenantId: session.tenantId,
  })
  const apiDefs = api ? deriveApiTools(api.catalog).definitions : []
  const tools: RelayToolDefinition[] = [...agentTools, ...connectorDefs, ...apiDefs].map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.input_schema as unknown as Record<string, unknown>,
  }))
  const input = attachmentPrompt(text, session.attachments, session.images, relay.supportsImages(providerId) && session.supportsImages !== false)
  const system = [systemPrompt(session, agent), input.systemAddition,
    externalUnavailable ? EXTERNAL_CATALOG_LIMIT_MESSAGE : '',
    history.some(turn => turn.text?.includes(TOOL_RECEIPT_DATA_LABEL)) ? TOOL_RECEIPT_SYSTEM_ADDITION : '',
  ].filter(Boolean).join('\n\n')
  // Content-address the near-invariant parts once per turn (v3 framing dedupe):
  // delivery strips whichever bodies the pulling connector already holds.
  const systemHash = hashRelayContent(system)
  const toolsHash = tools.length ? hashRelayContent(JSON.stringify(tools)) : undefined
  // The prompt survives as a document, not a string (§7.4): system framing apart
  // from the turns. Since v4 the document opens with the CHANNEL's full prior
  // history (multi-session relays: every entry is self-contained, so the far
  // side needs no per-channel memory — any executor can answer any entry), then
  // the new user turn; the loop appends a relayed-calls turn + an executed-
  // results turn per round, so every follow-up entry carries the WHOLE exchange
  // — the mailbox is stateless across entries by design.
  const channel = { id: session.id, title: session.title }
  const turns: RelayPromptTurn[] = [...history, { role: 'user', text: input.userText, ...(input.images?.length ? { images: input.images } : {}) }]

  // The consent-gated proposals the relayed tool calls accumulate — identical
  // collection to `generateReply`'s (including the same-turn chaining window:
  // ctx.pending lets create_agent bundle a prompt proposed in an earlier round).
  const relationOps: RelationOp[] = []
  ctx.pending = relationOps
  const toolActivities: ToolActivity[] = []
  let escalation: EscalationProposal | undefined
  const usage = createModelUsageRecorder(handlers.onUsage)

  // ONE deadline spans the whole turn — tool rounds share it, so a chatty far
  // session can't stretch a turn to rounds × timeout.
  const timeoutMs = positiveNumberEnv(process.env.RELAY_TIMEOUT_MS, 120_000)
  const startedAt = Date.now()
  const { maxBatches } = toolLoopLimits()
  let executedBatches = 0
  const fallback = (content: string) => relayFallback(handlers, content, {
    relationOps,
    escalation,
    toolActivities,
    usage: usage.snapshot(),
  })

  for (let round = 0; ; round += 1) {
    // Check the one whole-turn deadline BEFORE offering an entry. Otherwise a
    // tool batch that consumes the final millisecond can hand a continuation to
    // a parked connector and immediately clear it; the far side then wastes work
    // answering an entry guaranteed to receive 410.
    const remaining = timeoutMs - (Date.now() - startedAt)
    if (remaining <= 0) return fallback(FALLBACK_TIMEOUT)
    // Rounds past the first are CONTINUATIONS: the channel held a slot until its
    // previous round settled, so they bypass the concurrency ceiling — a rival
    // channel grabbing the last slot between rounds must not fail a conversation
    // already mid-flight (the per-channel wall still applies).
    const offer = relay.offer(providerId, { system, systemHash, channel, messages: turns, ...(tools.length ? { tools, toolsHash } : {}) }, round > 0)
    // The pre-turn gate refused busy before anything persisted; this catches only
    // the enqueue race behind it.
    if (!offer) return fallback(FALLBACK_BUSY)

    const raced = await new Promise<RelayOutcome | 'timeout' | 'cancelled'>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), remaining)
      ;(timer as { unref?: () => void }).unref?.()
      const onAbort = () => resolve('cancelled')
      signal?.addEventListener('abort', onAbort, { once: true })
      void offer.completion.then((o) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve(o)
      })
    })

    if (raced === 'cancelled') {
      relay.clear(providerId, offer.entryId) // a late submit meets 410, never a wrong turn
      throw new Error('relay turn cancelled') // the route's catch reads the signal, persists nothing
    }
    if (raced === 'timeout') {
      relay.clear(providerId, offer.entryId)
      return fallback(FALLBACK_TIMEOUT)
    }
    // An explicit connector error has no completed model response to meter.
    if (raced.kind === 'error') return fallback(FALLBACK_DEGENERATE)

    // The connector's accepted response is the model call boundary. Meter every
    // completed response exactly once before any fallback, tool effect, or prose
    // streaming can happen.
    usage.record({
      inputTokens: estimateTokens(system) + turns.reduce((sum, t) => sum + Math.ceil(turnChars(t) / 4), 0),
      outputTokens: raced.kind === 'completion' ? estimateTokens(raced.text) : estimateTokens(JSON.stringify(raced.calls)),
    })

    // An empty/whitespace completion is still a completed response, but falls
    // back — final, no redelivery (§7.6). A refusal is a completion.
    if (raced.kind === 'completion' && !raced.text.trim()) return fallback(FALLBACK_DEGENERATE)

    if (raced.kind === 'toolCalls') {
      // Relayed calls against a tool-less prompt, or a far session that never
      // concludes, both stop the turn honestly rather than spinning the slot.
      if (!tools.length || executedBatches >= maxBatches) return fallback(FALLBACK_LOOP)
      // Defense in depth, same as `generateReply`'s: only EXECUTE a tool this
      // turn actually declared. Mailbox text is untrusted input — a far session
      // relaying an undeclared curated tool must not bypass the Agent's grant.
      const declaredNames = new Set(tools.map((t) => t.name))
      // Same executor as the endpoint transport: no authority, timeout, batch,
      // or failure semantics can drift with provider transport. The relay's one
      // whole-turn deadline also clamps every per-tool deadline across rounds.
      const executed = await executeToolBatch(raced.calls, {
        declaredNames,
        connectorBindings,
        api,
        context: ctx,
        relationOps,
        toolActivities,
        escalation,
        signal,
        deadlineAt: startedAt + timeoutMs,
        limits: toolExecutionLimits(),
      })
      escalation = executed.escalation
      if (executed.turnDeadlineReached) return fallback(FALLBACK_TIMEOUT)
      const results = executed.results.map((result) => ({
        toolCallId: result.callId,
        content: result.content,
        ...(result.isError ? { isError: true } : {}),
      }))
      turns.push({ role: 'assistant', toolCalls: raced.calls }, { role: 'user', toolResults: results })
      executedBatches += 1
      continue
    }

    // Prose — the turn concludes, carrying whatever proposals the rounds built.
    const content = raced.text
    const id = `msg_relay_${Date.now().toString(36)}`
    handlers.onStart(id)
    for (const c of chunkText(content)) handlers.onDelta(c)
    return {
      message: {
        id,
        role: 'assistant',
        content,
        relationActions: relationOps.length ? relationOps : undefined,
        escalation,
        toolActivities: toolActivities.length ? toolActivities : undefined,
      },
      usage: usage.snapshot(),
      outcome: 'ok',
    }
  }
}
