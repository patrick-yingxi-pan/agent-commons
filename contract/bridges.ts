/** ── Contract: Bridges — foundational Layer-1 resource connectivity ─────────
 *  A *Bridge* is a foundational Layer-1 resource (co-located desktop host,
 *  user-paired machine daemon, or VPC service bridge) that connects external or
 *  local environments to Agent Commons over an outbound rendezvous link and
 *  provisions typed Layer-2 workspace resources (`ModelProvider`, `SavedContext`,
 *  `FsSource`, and guarded host `Compute`) while keeping credentials, OS paths,
 *  and execution engines at the edge.
 *
 *  Imported verbatim by UI, backend, and tests — strictly framework- and Node-free. */
import type { EndpointProtocol, ModelInfo } from './providers.ts'

export const MAX_BRIDGES_PER_TENANT = 32
export const MAX_BRIDGE_OFFERINGS = 64
export const MAX_BRIDGE_JOURNAL_ENTRIES = 500
export const MAX_BRIDGE_LABEL_CHARS = 120
export const MAX_BRIDGE_HOST_CHARS = 160
export const BRIDGE_SECRET_PREFIX = 'br_live_'

/** Host and mediated capability classes routed through a Bridge. */
export type CapabilityType =
  | 'fs.read'
  | 'fs.list'
  | 'fs.write'
  | 'terminal'
  | 'process'
  | 'mcp.call'
  | 'connector.call'
  | 'model.generate'
  | 'ocr'

/** Is a capability **monotonic** (CALM)? Monotonic observations (`fs.read`,
 *  `fs.list`) never retract a conclusion another session acted on and bypass the
 *  D5 resource guardian; non-monotonic capabilities acquire a reservation first. */
export function isMonotonic(capability: CapabilityType): boolean {
  return capability === 'fs.read' || capability === 'fs.list'
}

export interface BridgeCapability {
  type: CapabilityType
  scopes: string[]
}

export type BridgeKind = 'co-located' | 'paired' | 'service'
export type BridgeStatus = 'online' | 'offline'
export type BridgeOfferingFamily = 'model' | 'mcp' | 'connector' | 'repo' | 'filesystem' | 'compute'
export type BridgeDeliveryMode = 'live' | 'snapshot' | 'live-and-snapshot'
export type BridgeProjectedKind = 'provider' | 'context' | 'fs-source' | 'compute'

export type BridgeOfferingDescriptor =
  | {
      family: 'model'
      protocol: EndpointProtocol | 'session-relay'
      modelFamily: string
      defaultModelId?: string
      models?: ModelInfo[]
      effortLevels?: string[]
    }
  | {
      family: 'mcp'
      transport: 'stdio' | 'http'
      tools: { name: string; description?: string }[]
    }
  | {
      family: 'connector'
      connectorKind?: 'github' | 'connector'
      blurb?: string
      access?: string[]
      itemsLabel?: string
      items?: { label: string; meta?: string }[]
    }
  | {
      family: 'repo'
      branch: string
      remote?: string
      origin?: 'local' | 'github'
    }
  | {
      family: 'filesystem'
      rootLabel: string
      writable?: boolean
    }
  | {
      family: 'compute'
      capability: 'fs.write' | 'terminal' | 'process' | 'ocr'
    }

/** One resource or capability advertised by a Bridge from its edge environment. */
export interface BridgeOffering {
  offeringId: string
  family: BridgeOfferingFamily
  label: string
  detail: string
  scopes: string[]
  monotonic: boolean
  deliveryMode: BridgeDeliveryMode
  descriptor: BridgeOfferingDescriptor
}

/** Owner-controlled projection switch mapping a Bridge offering into Layer 2. */
export interface BridgeProvision {
  offeringId: string
  provisioned: boolean
  projectedKind: BridgeProjectedKind
  projectedId: string
}

/** Serve-time provenance stamp carried on Layer-2 projected resources (`Models`,
 *  `Contexts`, `FsSource`) so daily surfaces link back to their source Bridge
 *  and topology diagrams read authoritative server joins. */
export interface BridgeProvenance {
  id: string
  label: string
  status: BridgeStatus
  offeringId: string
  deliveryMode: BridgeDeliveryMode
}

/** A Bridge as served to the authenticated viewer's workspace. */
export interface Bridge {
  id: string
  tenantId?: string
  kind: BridgeKind
  label: string
  host: string
  /** Computed at serve time from active long-poll / in-flight work or pinned co-located host. */
  status: BridgeStatus
  /** Epoch-ms of last poll / activity, or null if a paired Bridge has never connected. */
  lastSeen: number | null
  /** Live in-flight commands currently executing on this Bridge. */
  activeCommands: number
  /** Monotonic ordering for owner edits (`label`, `provisions`). Orthogonal to liveness and secrets. */
  configurationRevision: number
  /** Monotonic ordering for pairing-secret rotation. */
  secretRevision: number
  /** Built-in co-located Bridges cannot be deleted; paired/service Bridges can. */
  deletable: boolean
  /** Masked tail fingerprint (`br_live_••••3f9a`) for paired/service Bridges; never the raw secret. */
  secretHint?: string
  /** Durable receipt for the latest keyed secret rotation. */
  secretRotationReceipt?: { id: string; state: 'applied' | 'cancelled' }
  /** Host capability summary enforced at mediated `POST /bridges/:id/invoke`. */
  capabilities: BridgeCapability[]
  /** Known offerings advertised by this Bridge. */
  offerings: BridgeOffering[]
  /** Current owner provisioning decisions for each offering. */
  provisions: BridgeProvision[]
  /** Viewer-relative ownership flag stamped at serve time. */
  own?: boolean
}

export function isBridgeSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
}

export function bridgeFsSourceId(bridgeId: string, offeringId?: string): string {
  return offeringId ? `bridge:${bridgeId}:${offeringId}` : `bridge:${bridgeId}`
}

export function parseBridgeFsSourceId(sourceId: string): { bridgeId: string; offeringId?: string } | null {
  if (!sourceId.startsWith('bridge:')) return null
  const rest = sourceId.slice('bridge:'.length)
  const parts = rest.split(':')
  if (parts.length === 1 && isBridgeSlug(parts[0])) return { bridgeId: parts[0] }
  if (parts.length === 2 && isBridgeSlug(parts[0]) && isBridgeSlug(parts[1])) {
    return { bridgeId: parts[0], offeringId: parts[1] }
  }
  return null
}

export function bridgeProjectedTarget(
  bridgeId: string,
  offeringId: string,
  family: BridgeOfferingFamily,
): { projectedKind: BridgeProjectedKind; projectedId: string } {
  switch (family) {
    case 'model':
      return { projectedKind: 'provider', projectedId: `bridge-provider-${bridgeId}-${offeringId}` }
    case 'mcp':
    case 'connector':
    case 'repo':
      return { projectedKind: 'context', projectedId: `bridge-context-${bridgeId}-${offeringId}` }
    case 'filesystem':
      return { projectedKind: 'fs-source', projectedId: bridgeFsSourceId(bridgeId, offeringId) }
    case 'compute':
      return { projectedKind: 'compute', projectedId: `bridge-compute-${bridgeId}-${offeringId}` }
  }
}

/** Body of `POST /v1/bridges` — pair a new Bridge in the caller's namespace. */
export interface CreateBridgeRequest {
  label: string
  host?: string
  offerings?: BridgeOffering[]
}

/** Response of `POST /v1/bridges` — includes the one-time pairing secret and bootstrap prompt. */
export interface CreatedBridgeResponse {
  bridge: Bridge
  secret: string
  bootstrapPrompt: string
}

/** Exact keyed recovery read for a dropped `POST /v1/bridges` response. */
export type BridgeSecretRecovery =
  | { state: 'active'; bridge: Bridge; secret: string; bootstrapPrompt: string }
  | { state: 'absent' | 'cancelled' }

/** Body of `PATCH /v1/bridges/:id` — rename or toggle offering provisioning (CAS-pinned). */
export interface UpdateBridgeRequest {
  label?: string
  provisions?: { offeringId: string; provisioned: boolean }[]
  expectedRevision?: number
}

/** Body of `POST /v1/bridges/:id/rotate-secret` — rotate a paired Bridge's secret. */
export interface RotateBridgeSecretRequest {
  expectedSecretRevision?: number
}

export interface RotatedBridgeSecretResponse {
  bridge: Bridge
  secret: string
  bootstrapPrompt: string
}

/** Body of `DELETE /v1/bridges/:id` — remove a paired Bridge. */
export interface DeleteBridgeRequest {
  expectedRevision?: number
}

/** Daemon advertisement payload sent on `POST /v1/bridges/poll`. */
export interface BridgeDaemonPollRequest {
  host?: string
  capabilities?: BridgeCapability[]
  offerings?: BridgeOffering[]
  waitMs?: number
}

export interface BridgePendingCommand {
  commandId: string
  capability: CapabilityType
  target: string
  args?: Record<string, unknown>
  offeringId?: string
}

export type BridgeDaemonPollResponse =
  | { status: 'idle'; bridgeId: string }
  | { status: 'command'; bridgeId: string; command: BridgePendingCommand }

/** Daemon command completion sent to `POST /v1/bridges/reply`. */
export interface BridgeDaemonReplyRequest {
  commandId: string
  ok: boolean
  output?: unknown
  error?: {
    code: 'capability_unavailable' | 'forbidden' | 'bad_request'
    message: string
  }
}

/** Body of `POST /v1/bridges/:id/invoke` — mediated capability invocation. */
export interface CapabilityRequest {
  sessionId: string
  contextId: string
  capability: CapabilityType
  target: string
  args?: Record<string, unknown>
  commandId?: string
  commissionId?: string
}

export interface CapabilityResult {
  capability: CapabilityType
  bridgeId: string
  target: string
  output: unknown
}

export type BridgeEffectStatus = 'done' | 'failed' | 'uncertain'

/** One recorded capability effect in a Bridge's bounded journal. */
export interface CapabilityEffect {
  commandId: string
  bridgeId: string
  capability: CapabilityType
  target: string
  output: unknown
  bridgeSeq: number
  at: number
  status?: BridgeEffectStatus
}

export interface EffectReport {
  commandId: string
  capability: CapabilityType
  target: string
  output: unknown
  at?: number
}

export interface SyncEffectsRequest {
  effects: EffectReport[]
}

export interface SyncEffectsResult {
  projected: CapabilityEffect[]
  cursor: number
}
