/** ── Commands ──────────────────────────────────────────────────────────────
 *  The UI's writes. Reads come back through hooks + the cache; writes go here.
 *  Streaming turn dispatch lives directly in this entry module; domain mutation
 *  commands live in cohesive slices under `./commands/*.ts` and are re-exported
 *  here so callers keep one stable `../api/commands` import door. */
import type {
  ModelProvider,
  ReplyStreamEvent,
  Reservation,
  ResourceStatus,
  SendMessageRequest,
  UpdateProviderConnectionRequest,
} from '../../contract/index.ts'
import type { Identity } from '../../contract/identity.ts'
import { API_BASE, apiPatch, apiPost } from './client.ts'
import { invalidate, peek } from './cache.ts'
import { keys, paths } from './keys.ts'
import { readReplyEvents } from './replyStream.ts'
import { acceptProviderConnection } from './commands/cognitionCommands.ts'

/** Freeze the account source for an async first-party write intent. `null`
 * means the current cached `/me` is not a verified session identity. */
export function captureSessionWriteSourceUserId(): string | null | undefined {
  const me = peek<Identity>(keys.me)
  return me ? (me.via === 'session' ? me.user.id : null) : undefined
}

/** Callbacks for a streamed assistant turn. Each fires as its event arrives. */
export interface SendHandlers {
  /** The server admitted this turn and it can now be deliberately stopped,
   * even before the provider has produced an assistant message. */
  onTurnStart?: (turnId: string) => void
  /** The turn was stopped before any assistant message shell was created. */
  onTurnCancelled?: (turnId: string) => void
  /** The (empty) assistant message shell — append it, then fill via deltas.
   *  `turnId` is the server-owned turn handle (cancel / reattach); absent only
   *  from pre-turn-registry servers. */
  onStart?: (messageId: string, message: Extract<ReplyStreamEvent, { type: 'message.start' }>['message'], turnId?: string) => void
  /** A chunk of assistant text to append to the message. */
  onDelta?: (messageId: string, text: string) => void
  /** A mid-turn relation proposal (render the confirm card). */
  onRelations?: (messageId: string, relationActions: Extract<ReplyStreamEvent, { type: 'message.relations' }>['relationActions']) => void
  /** A mid-turn escalation proposal (open_workspace / connect_repo / create_project)
   *  — render the consent prompt; apply on approval. */
  onEscalation?: (messageId: string, escalation: Extract<ReplyStreamEvent, { type: 'message.escalation' }>['escalation']) => void
  /** Mid-turn connector/MCP tool activity (P6) — the tools the model called + their
   *  (mock) results; render the activity card (a read needs no consent). */
  onToolActivity?: (messageId: string, toolActivities: Extract<ReplyStreamEvent, { type: 'message.toolActivity' }>['toolActivities']) => void
  /** The final, complete assistant message (authoritative). */
  onEnd?: (message: Extract<ReplyStreamEvent, { type: 'message.end' }>['message']) => void
}

/** The live-turn handle can disappear in the gap between the session detail
 * read and the stream attach after the server persists its answer. This typed
 * transport error lets the controller perform one authoritative detail read;
 * it must not be confused with an arbitrary 404 or an English error string. */
export class LiveTurnUnavailableError extends Error {
  readonly code = 'live_turn_unavailable'

  constructor() {
    super('The live reply is no longer available. Retry to check the saved conversation.')
    this.name = 'LiveTurnUnavailableError'
  }
}

/** Send one logical turn and stream the reply. The caller may retain the
 *  `idempotencyKey` and pass it again after a transport failure; that is what
 *  lets the server attach/replay instead of duplicating work. `retryLastUser`
 *  additionally covers the process-restart/error case where the server kept
 *  the user row but no longer has a live/completed turn handle. */
export async function sendMessage(
  sessionId: string,
  text: string,
  handlers: SendHandlers,
  opts: {
    signal?: AbortSignal
    ephemeral?: boolean
    idempotencyKey?: string
    retryLastUser?: boolean
  } = {},
): Promise<void> {
  const { signal, ephemeral, retryLastUser } = opts
  const body: SendMessageRequest = {
    text,
    ...(ephemeral ? { ephemeral: true } : {}),
    ...(retryLastUser ? { retryLastUser: true as const } : {}),
  }
  let res: Response
  try {
    res = await fetch(`${API_BASE}${paths.sessionMessages(sessionId)}`, {
      method: 'POST',
      headers: {
        // Identity rides the session cookie (P6) — the browser attaches it to
        // this streamed fetch like any other request; nothing to inject.
        'Content-Type': 'application/json',
        // One key per LOGICAL send (design §5.4, invariant I4): a transport retry
        // of this call can never double-append the user turn or double-generate —
        // the server dedupes by (session, key) and attaches the retry to the live
        // turn (or replays the persisted result).
        'Idempotency-Key': opts.idempotencyKey ?? crypto.randomUUID(),
      },
      body: JSON.stringify(body),
      signal,
    })
  } catch {
    throw new Error('Couldn’t reach Agent Commons. Your message is safe — retry when the connection returns.')
  }
  if (!res.ok || !res.body) {
    // Surface the server's own refusal copy (the pre-persist gates: a spend limit's
    // 429, a Session provider's relay_offline / relay_busy 503) — those messages are
    // written for the user ("Your session isn't answering — start its drain loop and
    // retry"), so the thrown error carries them to the retry affordance.
    const envelope = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new Error(envelope?.error?.message ?? `send failed: ${res.status}`)
  }
  try {
    await readReplyEvents(res.body, (event) => dispatch(event, handlers))
  } catch {
    throw new Error('The connection closed before the reply finished. Your message is safe — retry to resume it.')
  }
}

/** Reattach to a turn already running server-side (multi-account §6.4/§6.5):
 *  the stream replays buffered frames after `after` (0 = from the top), then
 *  follows the live tail through the original stream's message.end or
 *  pre-output turn.cancelled terminal. A 404 means the live handle is unavailable — the controller makes
 *  one authoritative session read before exposing recovery. Fetch-streamed (fetch CAN set headers; only
 *  EventSource can't), so it joins the standard identity policy. */
export async function reattachTurn(
  sessionId: string,
  turnId: string,
  after: number,
  handlers: SendHandlers,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}${paths.turnStream(sessionId, turnId, after)}`, { signal })
  } catch {
    throw new Error('Couldn’t reconnect to the reply. Retry will reattach to the same generation.')
  }
  if (res.status === 404) {
    throw new LiveTurnUnavailableError()
  }
  if (!res.ok || !res.body) throw new Error(`reattach failed: ${res.status}`)
  try {
    await readReplyEvents(res.body, (event) => dispatch(event, handlers))
  } catch {
    throw new Error('The reply connection was interrupted. Retry will reattach to the same generation.')
  }
}

/** Deliberately stop a live turn (multi-account §5.2 — the explicit cancel, as
 *  opposed to merely detaching a view). The partial persists server-side. */
export async function cancelTurn(sessionId: string, turnId: string, signal?: AbortSignal): Promise<void> {
  await apiPost(paths.turnCancel(sessionId, turnId), undefined, { signal })
}

/** Replace selected write-only connection fields after the server has probed
 * the effective endpoint. No current endpoint, credential reference, or raw key
 * is ever returned to this client. */
export async function updateProviderConnection(
  id: string,
  patch: UpdateProviderConnectionRequest,
  idempotencyKey: string,
): Promise<ModelProvider> {
  const provider = await apiPatch<ModelProvider>(paths.providerConnection(id), patch, { idempotencyKey })
  return acceptProviderConnection(provider)
}

// ── Resource guardians (reservations) ───────────────────────────────────────

/** Reserve a shared resource for a holder (a session) — the reversible escrow
 *  hold (D5). Re-entrant for the same holder; rejects with `conflict` when another
 *  session holds the resource at capacity. */
export async function reserveResource(key: string, holder: string, ttlMs?: number): Promise<Reservation> {
  const r = await apiPost<Reservation>(paths.resourceReserve(key), { holder, ttlMs })
  invalidate(keys.resourceStatus(key))
  return r
}

/** Commit a reservation — record the single irreversible step. */
export async function commitReservation(id: string): Promise<Reservation> {
  const r = await apiPost<Reservation>(paths.reservationCommit(id))
  invalidate(keys.resourceStatus(r.resourceId))
  return r
}

/** Release a reservation — free the slot for another session. */
export async function releaseReservation(id: string): Promise<Reservation> {
  const r = await apiPost<Reservation>(paths.reservationRelease(id))
  invalidate(keys.resourceStatus(r.resourceId))
  return r
}

/** Set how many distinct sessions may concurrently hold a resource (default 1). */
export async function setResourceCapacity(key: string, capacity: number): Promise<ResourceStatus> {
  const s = await apiPatch<ResourceStatus>(paths.resource(key), { capacity })
  invalidate(keys.resourceStatus(key))
  return s
}

function dispatch(event: ReplyStreamEvent, h: SendHandlers): void {
  switch (event.type) {
    case 'turn.start':
      h.onTurnStart?.(event.turnId)
      break
    case 'turn.cancelled':
      h.onTurnCancelled?.(event.turnId)
      break
    case 'message.start':
      h.onStart?.(event.message.id, event.message, event.turnId)
      break
    case 'message.delta':
      h.onDelta?.(event.messageId, event.text)
      break
    case 'message.relations':
      h.onRelations?.(event.messageId, event.relationActions)
      break
    case 'message.escalation':
      h.onEscalation?.(event.messageId, event.escalation)
      break
    case 'message.toolActivity':
      h.onToolActivity?.(event.messageId, event.toolActivities)
      break
    case 'message.end':
      h.onEnd?.(event.message)
      break
  }
}

export type { CreateSessionOptions } from './commands/sessionCommands.ts'
export {
  createSession,
  loadSession,
  loadEarlierSession,
  updateSessionContextState,
  patchSessionPreferences,
  acceptSessionMetadata,
  patchSession,
  deleteSession,
} from './commands/sessionCommands.ts'

export {
  applyRelationOp,
  acceptRelationOp,
  reconcileRelationOp,
  rebaseRelationOp,
  acceptScheduleDefinition,
  reconcileScheduleDefinition,
  patchSchedule,
  deleteSchedule,
} from './commands/coordinationCommands.ts'

export type { ProviderDeletionPrecondition } from './commands/cognitionCommands.ts'
export {
  reconcileCommissionConfiguration,
  patchCommissionConfiguration,
  deleteCommission,
  refreshProviderModels,
  reconcileProviderConnection,
  reconcileProviderDefinition,
  patchProviderDefinition,
  deleteProvider,
  probePrompt,
  reconcileSystemPromptDefinition,
  patchSystemPromptDefinition,
  deleteSystemPrompt,
  acceptAgentConfiguration,
  reconcileAgentConfiguration,
  patchAgent,
  deleteAgent,
  a2aAgentCardUrl,
  loadA2aAgentCard,
  loadImportedAgentCard,
} from './commands/cognitionCommands.ts'

export {
  redeemShareLink,
  reactToDiscussionPost,
  reportDiscussionPost,
  reconcileSocialProposals,
  landSocialProposal,
  declineSocialProposal,
  recordView,
} from './commands/socialCommands.ts'

export {
  peekArtifactContent,
  acceptArtifactContent,
  reconcileArtifactContent,
  patchArtifactContent,
} from './commands/artifactCommands.ts'

export {
  reconcileSavedContextConnection,
  patchSavedContextConnection,
  deleteSavedContext,
  pushRecentId,
} from './commands/workspaceCommands.ts'

export {
  registerPartner,
  issuePartnerDomain,
  provePartnerSigningKey,
  changePartnerKey,
  startPartnerConformance,
  reviewPartner,
  readPartnerDomainChallenge,
  createPartnerTask,
  savePartnerTask,
  actOnPartnerTask,
  startTaskHandoff,
  decideTaskHandoff,
  grantPartnerCredits,
  fundPartnerTask,
  reconcilePartner,
  downloadPartnerOutput,
  renameTaskPartner,
  revisePartnerTask,
} from './taskPartners.ts'
