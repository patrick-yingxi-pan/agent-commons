/** ── The Bridge registry, live Layer-2 projector & rendezvous runtime ────────
 *  Owns both:
 *   1. Durable Layer-1 Bridge definitions (`StoredBridge` + `retiredCreationIds`)
 *      with strict tenant/person walls, orthogonal `configurationRevision` vs.
 *      `secretRevision` compare-and-swap, and HMAC-recoverable `br_live_…`
 *      pairing secrets (zero plaintext secrets stored on disk).
 *   2. Transient daemon liveness (`parkedPoller`, `inFlightCommands`, `lastSeen`,
 *      `pinned`), bounded command queues (`BRIDGE_MAX_INFLIGHT`) with single
 *      deadline owners (`BRIDGE_COMMAND_TIMEOUT_MS`), and **live read-time
 *      Layer-2 projections** into `ModelProvider`, `SavedContext`,
 *      `ConnectorDetail`, and `FsSource` — eliminating split-brain dual tables. */
import {
  MAX_BRIDGES_PER_TENANT,
  MAX_BRIDGE_HOST_CHARS,
  MAX_BRIDGE_LABEL_CHARS,
  MAX_BRIDGE_OFFERINGS,
  bridgeProjectedTarget,
  isBridgeSlug,
  type Bridge,
  type BridgeCapability,
  type BridgeDaemonPollRequest,
  type BridgeDaemonPollResponse,
  type BridgeDaemonReplyRequest,
  type BridgeOffering,
  type BridgePendingCommand,
  type BridgeProvenance,
  type BridgeProvision,
  type BridgeSecretRecovery,
  type CapabilityType,
  type ConnectorDetail,
  type CreateBridgeRequest,
  type CreatedBridgeResponse,
  type FsSource,
  type ModelProvider,
  type RotatedBridgeSecretResponse,
  type SavedContext,
  type ServerEvent,
  type UpdateBridgeRequest,
} from '../contract/index.ts'
import {
  bridgeCreationId,
  bridgeCreationKeyHash,
  bridgeSecretHint,
  bridgeSecretRotationId,
  deriveBridgeCreationSecret,
  deriveBridgeRotationSecret,
  hashBridgeSecret,
  mintRandomBridgeSecret,
  offeringsStructuralHash,
  parseBridgeOffering,
  parseBridgeRegistryState,
  parseCapabilities,
  verifyBridgeSecretHash,
  type BridgeRegistryState,
  type StoredBridge,
} from './bridgePersistence.ts'
import { shSingleQuote } from './bridgeConnectorSetup.ts'
import {
  CapabilityError,
  assertBridgeGrant,
  isCapabilityProvisioned,
  offeringCoversCapability,
} from './bridgeRuntime.ts'
import { bridgeFs, daemonBridgeFs } from './bridgeFs.ts'
import { positiveNumberEnv } from './env.ts'
import { endpointExecution } from './model/endpointExecution.ts'

export { isCapabilityProvisioned, offeringCoversCapability }

export class BridgeRegistryError extends Error {
  readonly code: 'bad_request' | 'not_found' | 'conflict' | 'forbidden' | 'limit_exceeded' | 'capability_unavailable'
  constructor(
    code: BridgeRegistryError['code'],
    message: string,
  ) {
    super(message)
    this.code = code
    this.name = 'BridgeRegistryError'
  }
}

interface ParkedPoller {
  resolve: (response: BridgeDaemonPollResponse) => void
  timer: ReturnType<typeof setTimeout>
  cleanupAbort?: () => void
}

interface InFlightCommand {
  command: BridgePendingCommand
  resolve: (output: unknown) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface BridgeTransient {
  lastSeen: number | null
  onlineLatch: boolean
  daemonPolled: boolean
  offeringsHash: string
  parked: ParkedPoller | null
  queue: BridgePendingCommand[]
  inFlight: Map<string, InFlightCommand>
}

export interface RegisterMachineBridgeInput {
  id?: string
  tenantId?: string
  label: string
  host: string
  kind?: Bridge['kind']
  capabilities: BridgeCapability[]
  offerings?: BridgeOffering[]
  provisionAll?: boolean
}

let unkeyedSeq = 0

export function buildBridgeBootstrapPrompt(serverOrigin: string, label: string, secret: string): string {
  return [
    `Pair Bridge "${label}" with Agent Commons:`,
    `curl -fsSL ${shSingleQuote(`${serverOrigin}/api/v1/bridge-connector`)} -o bridge-connector.mjs && \\`,
    `BRIDGE_URL=${shSingleQuote(serverOrigin)} BRIDGE_SECRET=${shSingleQuote(secret)} node bridge-connector.mjs --root . --label ${shSingleQuote(label)}`,
  ].join('\n')
}

function defaultCapabilitiesFromOfferings(offerings: readonly BridgeOffering[]): BridgeCapability[] {
  const map = new Map<CapabilityType, Set<string>>()
  const add = (type: CapabilityType, scopes: readonly string[]) => {
    let set = map.get(type)
    if (!set) {
      set = new Set()
      map.set(type, set)
    }
    for (const s of scopes.length ? scopes : ['*']) set.add(s)
  }
  for (const off of offerings) {
    switch (off.family) {
      case 'filesystem':
        add('fs.list', off.scopes)
        add('fs.read', off.scopes)
        if (off.descriptor.family === 'filesystem' && off.descriptor.writable) add('fs.write', off.scopes)
        break
      case 'repo':
        add('fs.list', off.scopes)
        add('fs.read', off.scopes)
        break
      case 'mcp':
        add('mcp.call', off.scopes)
        break
      case 'connector':
        add('connector.call', off.scopes)
        break
      case 'model':
        add('model.generate', off.scopes)
        break
      case 'compute':
        if (off.descriptor.family === 'compute') add(off.descriptor.capability, off.scopes)
        break
    }
  }
  return [...map.entries()].map(([type, scopes]) => ({ type, scopes: [...scopes] }))
}

export class BridgeRegistry {
  private readonly rows = new Map<string, StoredBridge>()
  private readonly retired = new Set<string>()
  private readonly runtime = new Map<string, BridgeTransient>()
  private readonly pinned = new Set<string>()
  private readonly emit: (e: ServerEvent) => void
  private readonly now: () => number
  private readonly defaultTenant: () => string

  constructor(
    emit: (e: ServerEvent) => void,
    defaultTenant: () => string = () => 'tenant-personal',
    now: () => number = () => Date.now(),
  ) {
    this.emit = emit
    this.defaultTenant = defaultTenant
    this.now = now
  }

  private ttlMs(): number {
    return positiveNumberEnv(process.env.BRIDGE_TTL_MS ?? process.env.RUNNER_TTL_MS, 120_000)
  }

  private maxInflight(): number {
    return Math.min(32, Math.max(1, Math.floor(positiveNumberEnv(process.env.BRIDGE_MAX_INFLIGHT, 8))))
  }

  private commandTimeoutMs(): number {
    return positiveNumberEnv(process.env.BRIDGE_COMMAND_TIMEOUT_MS, 30_000)
  }

  private transientFor(row: StoredBridge): BridgeTransient {
    let t = this.runtime.get(row.id)
    if (!t) {
      t = {
        lastSeen: this.pinned.has(row.id) ? this.now() : null,
        onlineLatch: this.pinned.has(row.id),
        daemonPolled: false,
        offeringsHash: offeringsStructuralHash(row.capabilities, row.offerings),
        parked: null,
        queue: [],
        inFlight: new Map(),
      }
      this.runtime.set(row.id, t)
    }
    return t
  }

  private isOnline(row: StoredBridge): boolean {
    if (this.pinned.has(row.id)) return true
    const t = this.runtime.get(row.id)
    if (!t) return false
    if (t.parked || t.inFlight.size > 0) return true
    if (!t.onlineLatch || t.lastSeen === null) return false
    return this.now() - t.lastSeen <= this.ttlMs()
  }

  private visibleTo(row: StoredBridge, tenantId?: string): boolean {
    if (!tenantId) return true
    // Unstamped co-located seed infrastructure is visible to the workspace;
    // tenant-stamped paired/service Bridges are strictly walled to their owner tenant.
    return row.tenantId === undefined || row.tenantId === tenantId
  }

  private ownedBy(row: StoredBridge, tenantId: string): boolean {
    if (row.tenantId === undefined) {
      return tenantId === this.defaultTenant() || tenantId === 'tenant-acme'
    }
    return row.tenantId === tenantId
  }

  private toPublic(row: StoredBridge, viewerTenantId?: string): Bridge {
    const t = this.runtime.get(row.id)
    const status = this.isOnline(row) ? 'online' : 'offline'
    const own = viewerTenantId ? this.ownedBy(row, viewerTenantId) : true
    return {
      id: row.id,
      ...(row.tenantId ? { tenantId: row.tenantId } : {}),
      kind: row.kind,
      label: row.label,
      host: row.host,
      status,
      lastSeen: this.pinned.has(row.id) ? (t?.lastSeen ?? this.now()) : (t?.lastSeen ?? null),
      activeCommands: Math.max(0, (t?.inFlight.size ?? 0) - (t?.queue.length ?? 0)),
      configurationRevision: row.configurationRevision,
      secretRevision: row.secretRevision,
      deletable: row.kind !== 'co-located',
      ...(own && row.secretHint ? { secretHint: row.secretHint } : {}),
      ...(own && row.secretRotationReceipt ? { secretRotationReceipt: row.secretRotationReceipt } : {}),
      capabilities: row.capabilities.map((c) => ({ type: c.type, scopes: [...c.scopes] })),
      offerings: structuredClone(row.offerings),
      provisions: row.provisions.map((p) => ({ ...p })),
      own,
    }
  }

  private emitChanged(row: StoredBridge): void {
    this.emit({
      type: 'bridge.changed',
      bridgeId: row.id,
      ...(row.tenantId ? { tenantId: row.tenantId } : {}),
    })
  }

  /** Seed a built-in or demo Bridge without emitting startup noise. */
  seed(bridge: StoredBridge, options: { pin?: boolean; online?: boolean } = {}): void {
    const cloned = structuredClone(bridge)
    this.rows.set(cloned.id, cloned)
    if (options.pin) this.pinned.add(cloned.id)
    const t = this.transientFor(cloned)
    if (options.pin || options.online) {
      t.onlineLatch = true
      t.lastSeen = this.now()
    }
  }

  pin(id: string): void {
    this.pinned.add(id)
    const row = this.rows.get(id)
    if (row) {
      const t = this.transientFor(row)
      t.onlineLatch = true
      if (t.lastSeen === null) t.lastSeen = this.now()
    }
  }

  snapshot(): BridgeRegistryState {
    return {
      bridges: [...this.rows.values()].map((row) => structuredClone(row)),
      retiredCreationIds: [...this.retired],
    }
  }

  rehydrate(
    raw: BridgeRegistryState | undefined,
    seeds: { localSeed?: StoredBridge; demoSeeds?: StoredBridge[] } = {},
  ): void {
    for (const t of this.runtime.values()) {
      this.closeTransient(t, new CapabilityError('capability_unavailable', 'Bridge state rehydrated'))
    }
    this.runtime.clear()
    this.rows.clear()
    this.retired.clear()
    this.pinned.clear()

    const parsed = parseBridgeRegistryState(raw)
    for (const id of parsed.retiredCreationIds) this.retired.add(id)
    for (const row of parsed.bridges) this.rows.set(row.id, structuredClone(row))

    // Code-owned seeds stay authoritative when absent from older snapshots (P9 rule),
    // unless explicitly retired.
    if (seeds.localSeed && !this.retired.has(seeds.localSeed.id)) {
      const existing = this.rows.get(seeds.localSeed.id)
      if (!existing) this.rows.set(seeds.localSeed.id, structuredClone(seeds.localSeed))
      this.pin(seeds.localSeed.id)
    }
    for (const demo of seeds.demoSeeds ?? []) {
      if (!this.retired.has(demo.id) && !this.rows.has(demo.id)) {
        this.rows.set(demo.id, structuredClone(demo))
      }
      if (this.rows.has(demo.id)) {
        this.pin(demo.id)
      }
    }
  }

  hasPairingSecret(id: string): boolean {
    return Boolean(this.rows.get(id)?.secretHash)
  }

  list(viewerTenantId?: string): Bridge[] {
    return [...this.rows.values()]
      .filter((row) => this.visibleTo(row, viewerTenantId))
      .map((row) => this.toPublic(row, viewerTenantId))
  }

  listAllInternal(): Bridge[] {
    return [...this.rows.values()].map((row) => this.toPublic(row))
  }

  get(id: string, viewerTenantId?: string): Bridge | undefined {
    const row = this.rows.get(id)
    if (!row || !this.visibleTo(row, viewerTenantId)) return undefined
    return this.toPublic(row, viewerTenantId)
  }

  find(type: CapabilityType, viewerTenantId?: string): Bridge[] {
    return this.list(viewerTenantId).filter(
      (b) => b.status === 'online' && b.capabilities.some((c) => c.type === type),
    )
  }

  /** First-party / MCP creation of a paired Bridge. Supports keyed idempotency
   *  and deterministic HMAC secret recovery without persisting raw secrets. */
  createPaired(params: {
    tenantId: string
    ownerUserId?: string
    input: CreateBridgeRequest
    logicalKey?: string
    serverSecret?: string
    serverOrigin: string
  }): { response: CreatedBridgeResponse; mutated: boolean } {
    const { tenantId, ownerUserId, input, logicalKey, serverOrigin } = params
    const label = typeof input?.label === 'string' ? input.label.trim() : ''
    if (!label || label.length > MAX_BRIDGE_LABEL_CHARS || /[\u0000-\u001f\u007f]/u.test(label)) {
      throw new BridgeRegistryError('bad_request', `Bridge label is required (1–${MAX_BRIDGE_LABEL_CHARS} chars).`)
    }
    const rawHost = input.host === undefined ? 'remote-host' : typeof input.host === 'string' ? input.host.trim() : ''
    if (!rawHost || rawHost.length > MAX_BRIDGE_HOST_CHARS || /[\u0000-\u001f\u007f]/u.test(rawHost)) {
      throw new BridgeRegistryError('bad_request', `Bridge host must be 1–${MAX_BRIDGE_HOST_CHARS} printable chars.`)
    }

    const id = logicalKey
      ? bridgeCreationId(tenantId, logicalKey)
      : `bridge-${(unkeyedSeq += 1).toString(36)}-${this.now().toString(36)}`

    if (this.retired.has(id)) {
      throw new BridgeRegistryError('conflict', 'This Bridge creation key was already retired.')
    }

    const existing = this.rows.get(id)
    if (existing) {
      if (!this.ownedBy(existing, tenantId)) {
        throw new BridgeRegistryError('not_found', `No bridge '${id}'`)
      }
      if (existing.label !== label || existing.host !== rawHost) {
        throw new BridgeRegistryError('conflict', 'This Bridge creation key was already used with different parameters.')
      }
      if (logicalKey && existing.creationKeyHash === bridgeCreationKeyHash(tenantId, logicalKey) && existing.secretRevision === 0) {
        const secret = deriveBridgeCreationSecret(tenantId, logicalKey)
        return {
          response: {
            bridge: this.toPublic(existing, tenantId),
            secret,
            bootstrapPrompt: buildBridgeBootstrapPrompt(serverOrigin, existing.label, secret),
          },
          mutated: false,
        }
      }
      throw new BridgeRegistryError('conflict', 'Bridge creation key was already used and rotated.')
    }

    const tenantCount = [...this.rows.values()].filter((r) => r.tenantId === tenantId).length
    if (tenantCount >= MAX_BRIDGES_PER_TENANT) {
      throw new BridgeRegistryError('limit_exceeded', `Maximum of ${MAX_BRIDGES_PER_TENANT} Bridges per workspace reached.`)
    }

    let offerings: BridgeOffering[] = []
    if (input.offerings !== undefined) {
      if (!Array.isArray(input.offerings) || input.offerings.length > MAX_BRIDGE_OFFERINGS) {
        throw new BridgeRegistryError('bad_request', `Offerings must be an array of at most ${MAX_BRIDGE_OFFERINGS} items.`)
      }
      const seen = new Set<string>()
      offerings = input.offerings.map((o) => {
        try {
          const parsed = parseBridgeOffering(o)
          if (seen.has(parsed.offeringId)) throw new Error('duplicate')
          seen.add(parsed.offeringId)
          return parsed
        } catch {
          throw new BridgeRegistryError('bad_request', 'Invalid Bridge offering definition.')
        }
      })
    }

    const secret = logicalKey
      ? deriveBridgeCreationSecret(tenantId, logicalKey)
      : mintRandomBridgeSecret()

    const provisions: BridgeProvision[] = offerings.map((off) => ({
      offeringId: off.offeringId,
      // INV-9 least-privilege default: newly advertised offerings start unprovisioned!
      provisioned: false,
      ...bridgeProjectedTarget(id, off.offeringId, off.family),
    }))

    const stored: StoredBridge = {
      id,
      tenantId,
      ...(ownerUserId ? { ownerUserId } : {}),
      kind: 'paired',
      label,
      host: rawHost,
      configurationRevision: 0,
      secretRevision: 0,
      secretHash: hashBridgeSecret(secret),
      secretHint: bridgeSecretHint(secret),
      ...(logicalKey ? { creationKeyHash: bridgeCreationKeyHash(tenantId, logicalKey) } : {}),
      capabilities: defaultCapabilitiesFromOfferings(offerings),
      offerings,
      provisions,
    }

    this.rows.set(id, stored)
    this.transientFor(stored)
    this.emitChanged(stored)
    return {
      response: {
        bridge: this.toPublic(stored, tenantId),
        secret,
        bootstrapPrompt: buildBridgeBootstrapPrompt(serverOrigin, label, secret),
      },
      mutated: true,
    }
  }

  recoverCreationSecret(params: {
    tenantId: string
    logicalKey: string
    serverSecret?: string
    serverOrigin: string
  }): BridgeSecretRecovery {
    const { tenantId, logicalKey, serverOrigin } = params
    const id = bridgeCreationId(tenantId, logicalKey)
    if (this.retired.has(id)) return { state: 'cancelled' }
    const row = this.rows.get(id)
    if (!row || !this.ownedBy(row, tenantId)) return { state: 'absent' }
    if (row.secretRevision !== 0 || row.creationKeyHash !== bridgeCreationKeyHash(tenantId, logicalKey)) {
      return { state: 'cancelled' }
    }
    const secret = deriveBridgeCreationSecret(tenantId, logicalKey)
    return {
      state: 'active',
      bridge: this.toPublic(row, tenantId),
      secret,
      bootstrapPrompt: buildBridgeBootstrapPrompt(serverOrigin, row.label, secret),
    }
  }

  /** CAS-pinned update to `label` and/or `provisions`. */
  update(tenantId: string, id: string, patch: UpdateBridgeRequest): { bridge: Bridge; mutated: boolean } {
    const row = this.rows.get(id)
    if (!row || !this.visibleTo(row, tenantId)) {
      throw new BridgeRegistryError('not_found', `No bridge '${id}'`)
    }
    if (!this.ownedBy(row, tenantId)) {
      throw new BridgeRegistryError('not_found', `No bridge '${id}'`)
    }
    if (patch.label === undefined && patch.provisions === undefined) {
      throw new BridgeRegistryError('bad_request', 'Update must specify label and/or provisions.')
    }

    let nextLabel = row.label
    if (patch.label !== undefined) {
      if (typeof patch.label !== 'string' || !patch.label.trim() || patch.label.trim().length > MAX_BRIDGE_LABEL_CHARS || /[\u0000-\u001f\u007f]/u.test(patch.label)) {
        throw new BridgeRegistryError('bad_request', `Bridge label must be 1–${MAX_BRIDGE_LABEL_CHARS} printable chars.`)
      }
      nextLabel = patch.label.trim()
    }

    const nextProvisions = row.provisions.map((p) => ({ ...p }))
    if (patch.provisions !== undefined) {
      if (!Array.isArray(patch.provisions)) {
        throw new BridgeRegistryError('bad_request', 'provisions must be an array.')
      }
      const byOffering = new Map(nextProvisions.map((p) => [p.offeringId, p]))
      for (const item of patch.provisions) {
        if (!item || typeof item !== 'object' || typeof item.offeringId !== 'string' || typeof item.provisioned !== 'boolean') {
          throw new BridgeRegistryError('bad_request', 'Each provision patch requires offeringId and boolean provisioned.')
        }
        const target = byOffering.get(item.offeringId)
        if (!target) {
          throw new BridgeRegistryError('bad_request', `Unknown offering '${item.offeringId}' on Bridge '${id}'.`)
        }
        target.provisioned = item.provisioned
      }
    }

    const desiredMatchesCurrent =
      nextLabel === row.label &&
      nextProvisions.every((p, idx) => p.provisioned === row.provisions[idx]?.provisioned)

    if (patch.expectedRevision !== undefined) {
      if (!Number.isSafeInteger(patch.expectedRevision) || patch.expectedRevision < 0) {
        throw new BridgeRegistryError('bad_request', 'expectedRevision must be a non-negative integer.')
      }
      if (patch.expectedRevision !== row.configurationRevision) {
        throw new BridgeRegistryError(
          'conflict',
          `Bridge '${row.label}' changed (expected revision ${patch.expectedRevision}, current ${row.configurationRevision}).`,
        )
      }
    }

    if (desiredMatchesCurrent) {
      return { bridge: this.toPublic(row, tenantId), mutated: false }
    }

    row.label = nextLabel
    row.provisions = nextProvisions
    row.configurationRevision += 1
    this.emitChanged(row)
    return { bridge: this.toPublic(row, tenantId), mutated: true }
  }

  rotateSecret(params: {
    tenantId: string
    id: string
    expectedSecretRevision?: number
    logicalKey?: string
    serverSecret?: string
    serverOrigin: string
  }): { response: RotatedBridgeSecretResponse; mutated: boolean } {
    const { tenantId, id, expectedSecretRevision, logicalKey, serverOrigin } = params
    const row = this.rows.get(id)
    if (!row || !this.visibleTo(row, tenantId) || !this.ownedBy(row, tenantId)) {
      throw new BridgeRegistryError('not_found', `No bridge '${id}'`)
    }
    if (row.kind === 'co-located') {
      throw new BridgeRegistryError('capability_unavailable', 'Built-in co-located Bridges do not use a remote pairing secret.')
    }

    const receiptId = logicalKey ? bridgeSecretRotationId(tenantId, id, logicalKey) : undefined
    if (receiptId && row.secretRotationReceipt?.id === receiptId) {
      if (row.secretRotationReceipt.state === 'cancelled') {
        throw new BridgeRegistryError('conflict', 'This secret rotation ceremony was cancelled.')
      }
      const secret = deriveBridgeRotationSecret(tenantId, id, logicalKey!, row.secretRevision)
      if (row.secretHash && verifyBridgeSecretHash(secret, row.secretHash)) {
        return {
          response: {
            bridge: this.toPublic(row, tenantId),
            secret,
            bootstrapPrompt: buildBridgeBootstrapPrompt(serverOrigin, row.label, secret),
          },
          mutated: false,
        }
      }
    }

    if (expectedSecretRevision !== undefined) {
      if (!Number.isSafeInteger(expectedSecretRevision) || expectedSecretRevision < 0) {
        throw new BridgeRegistryError('bad_request', 'expectedSecretRevision must be a non-negative integer.')
      }
      if (expectedSecretRevision !== row.secretRevision) {
        throw new BridgeRegistryError(
          'conflict',
          `Bridge secret revision changed (expected ${expectedSecretRevision}, current ${row.secretRevision}).`,
        )
      }
    }

    const nextRev = row.secretRevision + 1
    const secret = logicalKey
      ? deriveBridgeRotationSecret(tenantId, id, logicalKey, nextRev)
      : mintRandomBridgeSecret()

    row.secretRevision = nextRev
    row.secretHash = hashBridgeSecret(secret)
    row.secretHint = bridgeSecretHint(secret)
    delete row.creationKeyHash
    if (receiptId) {
      row.secretRotationReceipt = { id: receiptId, state: 'applied' }
    } else {
      delete row.secretRotationReceipt
    }

    // Disconnect any parked poller and abort in-flight/queued commands bound under the old secret immediately.
    const t = this.runtime.get(id)
    if (t) {
      this.closeTransient(t, new CapabilityError('forbidden', 'Bridge pairing secret was rotated'))
      t.daemonPolled = false
    }

    this.emitChanged(row)
    return {
      response: {
        bridge: this.toPublic(row, tenantId),
        secret,
        bootstrapPrompt: buildBridgeBootstrapPrompt(serverOrigin, row.label, secret),
      },
      mutated: true,
    }
  }

  remove(tenantId: string, id: string, expectedRevision?: number): { removed: boolean; retiredProjections: BridgeProvision[] } {
    const row = this.rows.get(id)
    if (!row || !this.visibleTo(row, tenantId) || !this.ownedBy(row, tenantId)) {
      throw new BridgeRegistryError('not_found', `No bridge '${id}'`)
    }
    if (row.kind === 'co-located') {
      throw new BridgeRegistryError('forbidden', 'The built-in co-located Bridge cannot be deleted; unprovision individual offerings instead.')
    }
    if (expectedRevision !== undefined) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw new BridgeRegistryError('bad_request', 'expectedRevision must be a non-negative integer.')
      }
      if (expectedRevision !== row.configurationRevision) {
        throw new BridgeRegistryError(
          'conflict',
          `Bridge '${row.label}' changed before removal (expected revision ${expectedRevision}, current ${row.configurationRevision}).`,
        )
      }
    }

    const retiredProjections = row.provisions.filter((p) => p.provisioned).map((p) => ({ ...p }))
    const t = this.runtime.get(id)
    if (t) {
      this.closeTransient(t, new CapabilityError('capability_unavailable', `Bridge '${id}' was removed`))
      this.runtime.delete(id)
    }
    this.rows.delete(id)
    this.retired.add(id)
    this.emitChanged(row)
    return { removed: true, retiredProjections }
  }

  // ── Daemon Rendezvous & Machine Callbacks ──────────────────────────────────

  authenticateDaemon(secret: string): StoredBridge | undefined {
    if (!secret) return undefined
    for (const row of this.rows.values()) {
      if (row.secretHash && verifyBridgeSecretHash(secret, row.secretHash)) return row
    }
    return undefined
  }

  private releaseParked(t: BridgeTransient, response: BridgeDaemonPollResponse): void {
    if (!t.parked) return
    const current = t.parked
    t.parked = null
    clearTimeout(current.timer)
    current.cleanupAbort?.()
    current.resolve(response)
  }

  private closeTransient(t: BridgeTransient, err: Error): void {
    if (t.parked) {
      const p = t.parked
      t.parked = null
      clearTimeout(p.timer)
      p.cleanupAbort?.()
      p.resolve({ status: 'idle', bridgeId: '' })
    }
    t.queue.length = 0
    for (const [, cmd] of t.inFlight) {
      clearTimeout(cmd.timer)
      cmd.reject(err)
    }
    t.inFlight.clear()
    t.onlineLatch = false
  }

  /** Outbound long-poll from `bridge-connector.ts`. Updates transient liveness
   *  without touching disk unless the advertised offerings structurally changed! */
  async daemonPoll(
    secret: string,
    payload: BridgeDaemonPollRequest,
    signal?: AbortSignal,
  ): Promise<{ response: BridgeDaemonPollResponse; mutatedPersistence: boolean }> {
    const row = this.authenticateDaemon(secret)
    if (!row) throw new BridgeRegistryError('forbidden', 'Invalid Bridge pairing secret.')
    const t = this.transientFor(row)
    const wasOnline = this.isOnline(row)
    const firstPollSinceBoot = !t.daemonPolled
    t.lastSeen = this.now()
    t.onlineLatch = true
    t.daemonPolled = true

    let mutatedPersistence = false
    if (payload.host !== undefined) {
      if (
        typeof payload.host !== 'string' ||
        !payload.host.trim() ||
        payload.host.trim().length > MAX_BRIDGE_HOST_CHARS ||
        /[\u0000-\u001f\u007f]/u.test(payload.host)
      ) {
        throw new BridgeRegistryError('bad_request', `Bridge host must be 1–${MAX_BRIDGE_HOST_CHARS} printable chars.`)
      }
      if (row.host !== payload.host.trim()) {
        row.host = payload.host.trim()
        mutatedPersistence = true
      }
    }

    if (payload.offerings !== undefined || payload.capabilities !== undefined) {
      let nextOfferings = row.offerings
      if (payload.offerings !== undefined) {
        if (!Array.isArray(payload.offerings) || payload.offerings.length > MAX_BRIDGE_OFFERINGS) {
          throw new BridgeRegistryError('bad_request', `Offerings must contain at most ${MAX_BRIDGE_OFFERINGS} items.`)
        }
        const seen = new Set<string>()
        nextOfferings = payload.offerings.map((o) => {
          try {
            const parsed = parseBridgeOffering(o)
            if (seen.has(parsed.offeringId)) throw new Error('duplicate')
            seen.add(parsed.offeringId)
            return parsed
          } catch {
            throw new BridgeRegistryError('bad_request', 'Invalid Bridge offering definition.')
          }
        })
      }
      let nextCaps: BridgeCapability[]
      if (payload.capabilities !== undefined) {
        try {
          nextCaps = parseCapabilities(payload.capabilities)
        } catch {
          throw new BridgeRegistryError('bad_request', 'Invalid Bridge capabilities advertisement.')
        }
      } else {
        nextCaps = defaultCapabilitiesFromOfferings(nextOfferings)
      }
      const nextHash = offeringsStructuralHash(nextCaps, nextOfferings)
      if (nextHash !== t.offeringsHash) {
        const existingProvisions = new Map(row.provisions.map((p) => [p.offeringId, p.provisioned]))
        row.offerings = nextOfferings
        row.capabilities = nextCaps
        row.provisions = nextOfferings.map((off) => ({
          offeringId: off.offeringId,
          // Preserve existing owner provisioning decision; newly advertised offerings default false!
          provisioned: existingProvisions.get(off.offeringId) ?? false,
          ...bridgeProjectedTarget(row.id, off.offeringId, off.family),
        }))
        t.offeringsHash = nextHash
        mutatedPersistence = true
      }
    }

    if (!wasOnline || mutatedPersistence) {
      this.emitChanged(row)
    }

    if (signal?.aborted) {
      return { response: { status: 'idle', bridgeId: row.id }, mutatedPersistence }
    }

    // Preempt any stale zombie puller on this same Bridge (newest socket wins).
    if (t.parked) {
      this.releaseParked(t, { status: 'idle', bridgeId: row.id })
    }

    const queued = t.queue.shift()
    if (queued) {
      return { response: { status: 'command', bridgeId: row.id, command: queued }, mutatedPersistence }
    }

    // If a live daemon reconnected after a server restart/rehydrate or the row has
    // zero offerings/capabilities cached and omitted its advertisement payload,
    // prompt an immediate re-advertisement instead of parking blind (`F-11`).
    if (
      payload.offerings === undefined &&
      payload.capabilities === undefined &&
      (firstPollSinceBoot || (row.offerings.length === 0 && row.capabilities.length === 0))
    ) {
      return {
        response: { status: 'idle', bridgeId: row.id, needsAdvertisement: true } as BridgeDaemonPollResponse,
        mutatedPersistence,
      }
    }

    if (
      typeof payload.waitMs === 'number' &&
      Number.isFinite(payload.waitMs) &&
      payload.waitMs <= 0
    ) {
      return { response: { status: 'idle', bridgeId: row.id }, mutatedPersistence }
    }

    const serverDefaultWait = positiveNumberEnv(process.env.BRIDGE_POLL_MS, 15_000)
    const rawWait =
      typeof payload.waitMs === 'number' && Number.isFinite(payload.waitMs)
        ? payload.waitMs
        : serverDefaultWait
    // Map to a closed set of constant server-owned timer buckets so user input
    // never flows as a dynamic timer duration (CodeQL js/resource-exhaustion).
    const pollDurationMs =
      rawWait <= 1_000
        ? 1_000
        : rawWait <= 4_000
          ? 4_000
          : rawWait <= 5_000
            ? 5_000
            : rawWait <= 10_000
              ? 10_000
              : rawWait <= 15_000
                ? 15_000
                : rawWait <= 25_000
                  ? 25_000
                  : 30_000

    const response = await new Promise<BridgeDaemonPollResponse>((resolve) => {
      const timer = setTimeout(() => {
        if (t.parked?.timer === timer) {
          t.parked.cleanupAbort?.()
          t.parked = null
        }
        t.lastSeen = this.now()
        resolve({ status: 'idle', bridgeId: row.id })
      }, pollDurationMs)
      ;(timer as { unref?: () => void }).unref?.()

      const onAbort = () => {
        if (t.parked?.timer === timer) {
          clearTimeout(timer)
          t.parked = null
        }
        resolve({ status: 'idle', bridgeId: row.id })
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      t.parked = {
        resolve,
        timer,
        cleanupAbort: signal ? () => signal.removeEventListener('abort', onAbort) : undefined,
      }
    })

    return { response, mutatedPersistence }
  }

  /** Settle an in-flight command delivered to the daemon. Unknown/expired commands
   *  return `false` so the route answers `410 gone` cleanly (Rule F-7 / F-8). */
  daemonReply(secret: string, reply: BridgeDaemonReplyRequest): boolean {
    const row = this.authenticateDaemon(secret)
    if (!row) throw new BridgeRegistryError('forbidden', 'Invalid Bridge pairing secret.')
    if (!reply || typeof reply.commandId !== 'string' || typeof reply.ok !== 'boolean') {
      throw new BridgeRegistryError('bad_request', 'commandId and boolean ok are required.')
    }
    const t = this.transientFor(row)
    t.lastSeen = this.now()
    t.onlineLatch = true
    t.daemonPolled = true
    const entry = t.inFlight.get(reply.commandId)
    if (!entry) return false
    t.inFlight.delete(reply.commandId)
    clearTimeout(entry.timer)
    if (reply.ok) {
      entry.resolve(reply.output ?? null)
    } else {
      const rawCode = reply.error?.code
      const code: 'capability_unavailable' | 'forbidden' | 'bad_request' =
        rawCode === 'forbidden' || rawCode === 'bad_request' || rawCode === 'capability_unavailable'
          ? rawCode
          : 'capability_unavailable'
      const rawMsg = typeof reply.error?.message === 'string' ? reply.error.message.slice(0, 512) : ''
      entry.reject(new CapabilityError(code, rawMsg || `Bridge '${row.id}' command failed.`))
    }
    return true
  }

  /** Dispatch a live command to a connected daemon if one is bound, or return
   *  `undefined` when no live daemon loop has polled (e.g. co-located/mock). */
  hasActiveDaemon(bridgeId: string): boolean {
    const row = this.rows.get(bridgeId)
    if (!row || row.kind === 'co-located') return false
    const t = this.runtime.get(bridgeId)
    return !!t && t.daemonPolled && this.isOnline(row)
  }

  async dispatchToDaemon(bridgeId: string, command: BridgePendingCommand): Promise<unknown> {
    const row = this.rows.get(bridgeId)
    if (!row) throw new CapabilityError('capability_unavailable', `No bridge '${bridgeId}'`)
    assertBridgeGrant(
      {
        id: row.id,
        capabilities: row.capabilities,
        offerings: row.offerings,
        provisions: row.provisions,
      },
      command,
    )
    if (!this.isOnline(row)) {
      throw new CapabilityError('capability_unavailable', `Bridge '${bridgeId}' is offline`)
    }
    const t = this.transientFor(row)
    if (t.inFlight.has(command.commandId)) {
      throw new CapabilityError('bad_request', `Command '${command.commandId}' is already in flight on Bridge '${bridgeId}'`)
    }
    if (t.inFlight.size >= this.maxInflight()) {
      throw new CapabilityError('capability_unavailable', `Bridge '${bridgeId}' is at its in-flight command limit`)
    }

    const timeoutMs = this.commandTimeoutMs()
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        t.inFlight.delete(command.commandId)
        const qIdx = t.queue.findIndex((c) => c.commandId === command.commandId)
        if (qIdx >= 0) t.queue.splice(qIdx, 1)
        reject(new CapabilityError('capability_unavailable', `Bridge '${bridgeId}' command timed out after ${timeoutMs}ms`))
      }, timeoutMs)
      ;(timer as { unref?: () => void }).unref?.()

      t.inFlight.set(command.commandId, { command, resolve, reject, timer })
      if (t.parked) {
        this.releaseParked(t, { status: 'command', bridgeId, command })
      } else {
        t.queue.push(command)
      }
    })
  }

  // ── Direct Machine Registration Helpers (Programmatic & Test Drivers) ──────

  registerMachine(input: RegisterMachineBridgeInput): Bridge {
    const id = input.id ?? `bridge-${(unkeyedSeq += 1).toString(36)}-${this.now().toString(36)}`
    if (!isBridgeSlug(id)) {
      throw new BridgeRegistryError('bad_request', 'bridge id must be alphanumeric with dashes/underscores only')
    }
    const label = typeof input.label === 'string' ? input.label.trim() : ''
    if (!label || label.length > MAX_BRIDGE_LABEL_CHARS || /[\u0000-\u001f\u007f]/u.test(label)) {
      throw new BridgeRegistryError('bad_request', `Bridge label must be 1–${MAX_BRIDGE_LABEL_CHARS} printable chars.`)
    }
    const host = typeof input.host === 'string' ? input.host.trim() : ''
    if (!host || host.length > MAX_BRIDGE_HOST_CHARS || /[\u0000-\u001f\u007f]/u.test(host)) {
      throw new BridgeRegistryError('bad_request', `Bridge host must be 1–${MAX_BRIDGE_HOST_CHARS} printable chars.`)
    }
    let capabilities: BridgeCapability[]
    try {
      capabilities = parseCapabilities(input.capabilities)
    } catch {
      throw new BridgeRegistryError('bad_request', 'Invalid Bridge capabilities array.')
    }
    const existing = this.rows.get(id)
    const wasOnline = existing ? this.isOnline(existing) : false
    const seenOfferings = new Set<string>()
    const offerings = (input.offerings ?? existing?.offerings ?? []).map((o) => {
      try {
        const parsed = parseBridgeOffering(o)
        if (seenOfferings.has(parsed.offeringId)) throw new Error('duplicate')
        seenOfferings.add(parsed.offeringId)
        return parsed
      } catch {
        throw new BridgeRegistryError('bad_request', 'Invalid Bridge offering definition.')
      }
    })
    const existingProvisions = new Map((existing?.provisions ?? []).map((p) => [p.offeringId, p.provisioned]))
    const provisions: BridgeProvision[] = offerings.map((off) => ({
      offeringId: off.offeringId,
      provisioned: existingProvisions.get(off.offeringId) ?? (input.provisionAll === true),
      ...bridgeProjectedTarget(id, off.offeringId, off.family),
    }))
    const nextHash = offeringsStructuralHash(capabilities, offerings)
    const prevHash = existing ? offeringsStructuralHash(existing.capabilities, existing.offerings) : ''

    const stored: StoredBridge = {
      id,
      ...(input.tenantId ? { tenantId: input.tenantId } : existing?.tenantId ? { tenantId: existing.tenantId } : {}),
      kind: input.kind ?? existing?.kind ?? 'paired',
      label,
      host,
      configurationRevision: existing?.configurationRevision ?? 0,
      secretRevision: existing?.secretRevision ?? 0,
      ...(existing?.secretHash ? { secretHash: existing.secretHash } : {}),
      ...(existing?.secretHint ? { secretHint: existing.secretHint } : {}),
      capabilities,
      offerings,
      provisions,
    }
    this.rows.set(id, stored)
    const t = this.transientFor(stored)
    t.lastSeen = this.now()
    t.onlineLatch = true
    t.offeringsHash = nextHash
    if (!existing || !wasOnline || nextHash !== prevHash) {
      this.emitChanged(stored)
    }
    return this.toPublic(stored, stored.tenantId)
  }

  heartbeat(id: string): Bridge | undefined {
    const row = this.rows.get(id)
    if (!row) return undefined
    const wasOnline = this.isOnline(row)
    const t = this.transientFor(row)
    t.lastSeen = this.now()
    t.onlineLatch = true
    if (!wasOnline) this.emitChanged(row)
    return this.toPublic(row, row.tenantId)
  }

  setCapabilities(id: string, rawCapabilities: BridgeCapability[]): Bridge | undefined {
    const row = this.rows.get(id)
    if (!row) return undefined
    let capabilities: BridgeCapability[]
    try {
      capabilities = parseCapabilities(rawCapabilities)
    } catch {
      throw new BridgeRegistryError('bad_request', 'Invalid Bridge capabilities array.')
    }
    const prevHash = offeringsStructuralHash(row.capabilities, row.offerings)
    const nextHash = offeringsStructuralHash(capabilities, row.offerings)
    const t = this.transientFor(row)
    t.lastSeen = this.now()
    t.onlineLatch = true
    if (prevHash !== nextHash) {
      row.capabilities = capabilities
      t.offeringsHash = nextHash
      this.emitChanged(row)
    }
    return this.toPublic(row, row.tenantId)
  }

  deregister(id: string): boolean {
    const row = this.rows.get(id)
    if (!row || !this.isOnline(row) || this.pinned.has(id)) return false
    const t = this.runtime.get(id)
    if (t) {
      this.closeTransient(t, new CapabilityError('capability_unavailable', `Bridge '${id}' disconnected`))
    }
    this.emitChanged(row)
    return true
  }

  reapStale(ttlMs = this.ttlMs()): string[] {
    const cutoff = this.now() - ttlMs
    const reaped: string[] = []
    for (const row of this.rows.values()) {
      if (this.pinned.has(row.id)) continue
      const t = this.runtime.get(row.id)
      if (!t || t.parked || t.inFlight.size > 0) continue
      if (t.onlineLatch && (t.lastSeen === null || t.lastSeen < cutoff)) {
        t.onlineLatch = false
        this.emitChanged(row)
        reaped.push(row.id)
      }
    }
    return reaped
  }

  // ── Live Layer-2 Projections (Zero Split-Brain!) ───────────────────────────

  private provenance(row: StoredBridge, off: BridgeOffering): BridgeProvenance {
    return {
      id: row.id,
      label: row.label,
      status: this.isOnline(row) ? 'online' : 'offline',
      offeringId: off.offeringId,
      deliveryMode: off.deliveryMode,
    }
  }

  projectedProviders(viewerTenantId?: string): ModelProvider[] {
    const out: ModelProvider[] = []
    for (const row of this.rows.values()) {
      if (!this.visibleTo(row, viewerTenantId)) continue
      const online = this.isOnline(row)
      const provByOffering = new Map(row.provisions.map((p) => [p.offeringId, p]))
      for (const off of row.offerings) {
        if (off.family !== 'model' || off.descriptor.family !== 'model') continue
        const prov = provByOffering.get(off.offeringId)
        if (!prov?.provisioned) continue
        const desc = off.descriptor
        const defaultModelId = desc.defaultModelId ?? desc.models?.[0]?.id
        out.push({
          id: prov.projectedId,
          ...(row.tenantId ? { tenantId: row.tenantId } : {}),
          kind: desc.protocol === 'session-relay' ? 'session' : 'endpoint',
          ...(desc.protocol !== 'session-relay' ? { protocol: desc.protocol } : {}),
          ...(desc.protocol === 'session-relay'
            ? { online }
            : {
                execution: !online
                  ? ('unconfigured' as const)
                  : this.hasActiveDaemon(row.id)
                    ? ('configured' as const)
                    : endpointExecution({ ...(defaultModelId ? { model: defaultModelId } : {}) }),
                ...(defaultModelId ? { defaultModelId } : {}),
                replyOutputTokens: 8192,
              }),
          connectionRevision: row.secretRevision,
          definitionRevision: row.configurationRevision,
          label: off.label,
          modelFamily: desc.modelFamily,
          effortLevels: desc.effortLevels?.length ? [...desc.effortLevels] : ['Low', 'Medium', 'High'],
          ...(desc.models?.length ? { models: structuredClone(desc.models), catalogSource: 'listed' as const } : {}),
          bridge: this.provenance(row, off),
        })
      }
    }
    return out
  }

  projectedSavedContexts(viewerTenantId?: string): SavedContext[] {
    const out: SavedContext[] = []
    for (const row of this.rows.values()) {
      if (!this.visibleTo(row, viewerTenantId)) continue
      const online = this.isOnline(row)
      const provByOffering = new Map(row.provisions.map((p) => [p.offeringId, p]))
      for (const off of row.offerings) {
        if (off.family !== 'mcp' && off.family !== 'connector' && off.family !== 'repo') continue
        const prov = provByOffering.get(off.offeringId)
        if (!prov?.provisioned) continue
        const repoDetail =
          off.descriptor.family === 'repo'
            ? `${off.scopes[0] ?? '~'} · ${off.descriptor.branch}`
            : `${off.detail} · via ${row.label}`
        out.push({
          id: prov.projectedId,
          label: off.label,
          kind: off.family,
          status: online ? 'connected' : 'needs-auth',
          connectionRevision: row.configurationRevision,
          detail: repoDetail,
          lastUsedAt: null,
          sessions: 0,
          ...(off.descriptor.family === 'connector' && off.descriptor.connectorKind
            ? { connectorKind: off.descriptor.connectorKind }
            : {}),
          ...(off.descriptor.family === 'repo'
            ? { origin: off.descriptor.origin ?? 'local' }
            : {}),
          bridge: this.provenance(row, off),
        })
      }
    }
    return out
  }

  projectedConnectorDetail(contextId: string, viewerTenantId?: string): ConnectorDetail | undefined {
    for (const row of this.rows.values()) {
      if (!this.visibleTo(row, viewerTenantId)) continue
      const prov = row.provisions.find((p) => p.projectedId === contextId && p.provisioned)
      if (!prov) continue
      const off = row.offerings.find((o) => o.offeringId === prov.offeringId)
      if (!off) continue
      const statusText = this.isOnline(row) ? 'online' : 'offline'
      if (off.descriptor.family === 'mcp') {
        return {
          blurb: `Provisioned via Bridge "${row.label}" (${row.host} · ${statusText}). Transport: ${off.descriptor.transport} MCP.`,
          access: off.scopes.map((s) => `Tool scope: ${s}`),
          itemsLabel: 'Admitted MCP tools',
          items: off.descriptor.tools.map((t) => ({ label: t.name, meta: t.description ?? 'Bridged tool' })),
        }
      }
      if (off.descriptor.family === 'connector') {
        return {
          blurb:
            off.descriptor.blurb ??
            `Edge-custodied connector provisioned via Bridge "${row.label}" (${row.host} · ${statusText}).`,
          access: off.descriptor.access ?? off.scopes.map((s) => `Scope: ${s}`),
          itemsLabel: off.descriptor.itemsLabel ?? 'Bridged resources',
          items: off.descriptor.items ?? off.scopes.map((s) => ({ label: s })),
        }
      }
      if (off.descriptor.family === 'repo') {
        const desc = off.descriptor
        return {
          blurb: `Git working tree provisioned via Bridge "${row.label}" (${row.host} · ${statusText}).`,
          access: [`Branch: ${desc.branch}`, ...off.scopes.map((s) => `Root: ${s}`)],
          itemsLabel: 'Tracked scope',
          items: off.scopes.map((s) => ({ label: s, meta: `branch ${desc.branch}` })),
        }
      }
    }
    return undefined
  }

  resolveProjectedProvider(
    providerId: string,
    viewerTenantId?: string,
  ): { bridge: Bridge; offering: BridgeOffering; hasActiveDaemon: boolean } | undefined {
    for (const row of this.rows.values()) {
      if (!this.visibleTo(row, viewerTenantId)) continue
      const prov = row.provisions.find(
        (p) => p.projectedKind === 'provider' && p.projectedId === providerId && p.provisioned,
      )
      if (!prov) continue
      const offering = row.offerings.find((o) => o.offeringId === prov.offeringId && o.family === 'model')
      if (!offering) continue
      return {
        bridge: this.toPublic(row, viewerTenantId),
        offering: structuredClone(offering),
        hasActiveDaemon: this.hasActiveDaemon(row.id),
      }
    }
    return undefined
  }

  resolveProjectedContext(
    contextId: string,
    viewerTenantId?: string,
  ): { bridge: Bridge; offering: BridgeOffering; hasActiveDaemon: boolean } | undefined {
    for (const row of this.rows.values()) {
      if (!this.visibleTo(row, viewerTenantId)) continue
      const prov = row.provisions.find(
        (p) => p.projectedKind === 'context' && p.projectedId === contextId && p.provisioned,
      )
      if (!prov) continue
      const offering = row.offerings.find((o) => o.offeringId === prov.offeringId)
      if (!offering) continue
      return {
        bridge: this.toPublic(row, viewerTenantId),
        offering: structuredClone(offering),
        hasActiveDaemon: this.hasActiveDaemon(row.id),
      }
    }
    return undefined
  }

  projectedFsSources(viewerTenantId?: string): FsSource[] {
    const out: FsSource[] = []
    for (const row of this.rows.values()) {
      if (!this.visibleTo(row, viewerTenantId) || !this.isOnline(row)) continue
      const mapped = bridgeFs(row)
      const activeDaemon = !mapped && this.hasActiveDaemon(row.id)
      if (!mapped && !activeDaemon) continue

      const fsOfferings = row.offerings.filter((o) => o.family === 'filesystem')
      if (fsOfferings.length > 0) {
        if (mapped && !mapped.supports('fs.read') && !mapped.supports('fs.list')) continue
        const provisionedFs = fsOfferings.filter((o) =>
          row.provisions.some((p) => p.offeringId === o.offeringId && p.provisioned),
        )
        for (const fsOff of provisionedFs) {
          if (activeDaemon) {
            const dFs = daemonBridgeFs(row, fsOff.offeringId)
            if (!dFs || (!dFs.supports('fs.read') && !dFs.supports('fs.list'))) continue
          }
          const single = fsOfferings.length === 1
          out.push({
            id: single ? `bridge:${row.id}` : `bridge:${row.id}:${fsOff.offeringId}`,
            kind: 'bridge',
            label: single ? row.label : `${row.label} (${fsOff.label})`,
            bridgeId: row.id,
            bridge: this.provenance(row, fsOff),
          })
        }
      } else if (row.offerings.length === 0) {
        if (mapped) {
          if (!mapped.supports('fs.read') && !mapped.supports('fs.list')) continue
        } else {
          const dFs = daemonBridgeFs(row)
          if (!dFs || (!dFs.supports('fs.read') && !dFs.supports('fs.list'))) continue
        }
        // Machine-registered Bridge advertising raw fs.read/fs.list capabilities without explicit offering entries.
        out.push({
          id: `bridge:${row.id}`,
          kind: 'bridge',
          label: row.label,
          bridgeId: row.id,
        })
      }
    }
    return out
  }

  /** Whether an online Bridge currently permits served filesystem reads/lists
   *  for `offeringId` (or any provisioned filesystem offering on the Bridge).
   *  Unprovisioning a filesystem offering immediately closes served FS access. */
  fsOfferingProvisioned(bridgeId: string, offeringId?: string, viewerTenantId?: string): boolean {
    const row = this.rows.get(bridgeId)
    if (!row || !this.visibleTo(row, viewerTenantId) || !this.isOnline(row)) return false
    const fsOfferings = row.offerings.filter((o) => o.family === 'filesystem')
    if (fsOfferings.length === 0) return offeringId === undefined
    if (offeringId) {
      const target = fsOfferings.find((o) => o.offeringId === offeringId)
      if (!target) return false
      return row.provisions.some((p) => p.offeringId === target.offeringId && p.provisioned)
    }
    return fsOfferings.some((o) => row.provisions.some((p) => p.offeringId === o.offeringId && p.provisioned))
  }
}
