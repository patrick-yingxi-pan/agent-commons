/** Durable state schema, validation, and HMAC/hash identity primitives for
 *  Layer-1 Bridges. Kept as a pure leaf module (only `node:crypto` + `contract/*`)
 *  so `server/persistence/format.ts` and `server/bridgeRegistry.ts` share one
 *  validation authority with zero import cycles. */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { deriveServerSecret } from './auth.ts'
import {
  BRIDGE_SECRET_PREFIX,
  MAX_BRIDGE_HOST_CHARS,
  MAX_BRIDGE_LABEL_CHARS,
  MAX_BRIDGE_OFFERINGS,
  bridgeProjectedTarget,
  isBridgeSlug,
  type BridgeCapability,
  type BridgeDeliveryMode,
  type BridgeKind,
  type BridgeOffering,
  type BridgeOfferingDescriptor,
  type BridgeOfferingFamily,
  type BridgeProvision,
  type CapabilityType,
} from '../contract/bridges.ts'

export interface StoredBridge {
  id: string
  tenantId?: string
  /** Private person custody anchor in shared/org workspaces; stripped on wire reads. */
  ownerUserId?: string
  kind: BridgeKind
  label: string
  host: string
  configurationRevision: number
  secretRevision: number
  /** SHA-256 hex digest of the active `br_live_…` pairing secret (paired/service only). */
  secretHash?: string
  secretHint?: string
  secretRotationReceipt?: { id: string; state: 'applied' | 'cancelled' }
  /** SHA-256 hex digest of the logical creation key while `secretRevision === 0` recovery is active. */
  creationKeyHash?: string
  capabilities: BridgeCapability[]
  offerings: BridgeOffering[]
  provisions: BridgeProvision[]
}

export interface BridgeRegistryState {
  bridges: StoredBridge[]
  retiredCreationIds: string[]
}

const VALID_CAPABILITIES = new Set<CapabilityType>([
  'fs.read',
  'fs.list',
  'fs.write',
  'terminal',
  'process',
  'mcp.call',
  'connector.call',
  'model.generate',
  'ocr',
])
const VALID_KINDS = new Set<BridgeKind>(['co-located', 'paired', 'service'])
const VALID_FAMILIES = new Set<BridgeOfferingFamily>([
  'model',
  'mcp',
  'connector',
  'repo',
  'filesystem',
  'compute',
])
const VALID_DELIVERY = new Set<BridgeDeliveryMode>(['live', 'snapshot', 'live-and-snapshot'])
const HEX_64 = /^[a-f0-9]{64}$/

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
const isNonEmptyText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v)
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

export class BridgeStateValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BridgeStateValidationError'
  }
}

const isSafeScope = (v: unknown): v is string => {
  if (!isNonEmptyText(v, 512)) return false
  if (v === '*') return true
  if (v.includes('\\')) return false
  return v.split('/').every((seg) => seg !== '..')
}

export function parseCapabilities(raw: unknown): BridgeCapability[] {
  if (!Array.isArray(raw) || raw.length > MAX_BRIDGE_OFFERINGS) {
    throw new BridgeStateValidationError('Invalid bridge capabilities array.')
  }
  return raw.map((entry) => {
    if (!isRecord(entry) || !VALID_CAPABILITIES.has(entry.type as CapabilityType) || !Array.isArray(entry.scopes) || entry.scopes.length > 32) {
      throw new BridgeStateValidationError('Invalid bridge capability entry.')
    }
    const scopes = entry.scopes.map((s) => {
      if (!isSafeScope(s)) throw new BridgeStateValidationError('Invalid bridge capability scope.')
      return s
    })
    return { type: entry.type as CapabilityType, scopes }
  })
}

function parseDescriptor(raw: unknown, expectedFamily: BridgeOfferingFamily): BridgeOfferingDescriptor {
  if (!isRecord(raw) || raw.family !== expectedFamily) {
    throw new BridgeStateValidationError('Bridge offering descriptor family mismatch.')
  }
  switch (expectedFamily) {
    case 'model': {
      if (
        (raw.protocol !== 'anthropic-messages' &&
          raw.protocol !== 'openai-responses' &&
          raw.protocol !== 'session-relay') ||
        !isNonEmptyText(raw.modelFamily, 80)
      ) {
        throw new BridgeStateValidationError('Invalid model offering descriptor.')
      }
      const models = Array.isArray(raw.models)
        ? raw.models.map((m) => {
            if (!isRecord(m) || !isNonEmptyText(m.id, 160) || !isNonEmptyText(m.label, 160)) {
              throw new BridgeStateValidationError('Invalid model offering catalog entry.')
            }
            return {
              id: m.id,
              label: m.label,
              ...(typeof m.blurb === 'string' ? { blurb: m.blurb.slice(0, 240) } : {}),
              ...(isNonNegInt(m.contextWindow) ? { contextWindow: m.contextWindow } : {}),
              ...(isNonNegInt(m.maxOutputTokens) ? { maxOutputTokens: m.maxOutputTokens } : {}),
            }
          })
        : undefined
      const effortLevels = Array.isArray(raw.effortLevels)
        ? raw.effortLevels.filter((e): e is string => isNonEmptyText(e, 40))
        : undefined
      return {
        family: 'model',
        protocol: raw.protocol,
        modelFamily: raw.modelFamily,
        ...(isNonEmptyText(raw.defaultModelId, 160) ? { defaultModelId: raw.defaultModelId } : {}),
        ...(models ? { models } : {}),
        ...(effortLevels ? { effortLevels } : {}),
      }
    }
    case 'mcp': {
      if ((raw.transport !== 'stdio' && raw.transport !== 'http') || !Array.isArray(raw.tools) || raw.tools.length > 64) {
        throw new BridgeStateValidationError('Invalid mcp offering descriptor.')
      }
      const tools = raw.tools.map((t) => {
        if (!isRecord(t) || !isNonEmptyText(t.name, 128)) {
          throw new BridgeStateValidationError('Invalid mcp offering tool.')
        }
        return {
          name: t.name,
          ...(typeof t.description === 'string' ? { description: t.description.slice(0, 512) } : {}),
        }
      })
      return { family: 'mcp', transport: raw.transport, tools }
    }
    case 'connector': {
      if (raw.connectorKind !== undefined && raw.connectorKind !== 'github' && raw.connectorKind !== 'connector') {
        throw new BridgeStateValidationError('Invalid connector offering kind.')
      }
      return {
        family: 'connector',
        ...(raw.connectorKind ? { connectorKind: raw.connectorKind } : {}),
        ...(typeof raw.blurb === 'string' ? { blurb: raw.blurb.slice(0, 360) } : {}),
        ...(Array.isArray(raw.access) ? { access: raw.access.filter((a): a is string => isNonEmptyText(a, 120)) } : {}),
        ...(typeof raw.itemsLabel === 'string' ? { itemsLabel: raw.itemsLabel.slice(0, 80) } : {}),
        ...(Array.isArray(raw.items)
          ? {
              items: raw.items
                .filter((i): i is Record<string, unknown> => isRecord(i) && isNonEmptyText(i.label, 160))
                .slice(0, 32)
                .map((i) => ({
                  label: i.label as string,
                  ...(typeof i.meta === 'string' ? { meta: i.meta.slice(0, 160) } : {}),
                })),
            }
          : {}),
      }
    }
    case 'repo': {
      if (!isNonEmptyText(raw.branch, 120)) {
        throw new BridgeStateValidationError('Invalid repo offering descriptor.')
      }
      return {
        family: 'repo',
        branch: raw.branch,
        ...(isNonEmptyText(raw.remote, 200) ? { remote: raw.remote } : {}),
        ...(raw.origin === 'local' || raw.origin === 'github' ? { origin: raw.origin } : {}),
      }
    }
    case 'filesystem': {
      if (!isNonEmptyText(raw.rootLabel, 240)) {
        throw new BridgeStateValidationError('Invalid filesystem offering descriptor.')
      }
      return {
        family: 'filesystem',
        rootLabel: raw.rootLabel,
        ...(typeof raw.writable === 'boolean' ? { writable: raw.writable } : {}),
      }
    }
    case 'compute': {
      if (
        raw.capability !== 'fs.write' &&
        raw.capability !== 'terminal' &&
        raw.capability !== 'process' &&
        raw.capability !== 'ocr'
      ) {
        throw new BridgeStateValidationError('Invalid compute offering descriptor.')
      }
      return { family: 'compute', capability: raw.capability }
    }
  }
}

export function parseBridgeOffering(raw: unknown): BridgeOffering {
  if (
    !isRecord(raw) ||
    !isBridgeSlug(raw.offeringId) ||
    !VALID_FAMILIES.has(raw.family as BridgeOfferingFamily) ||
    !isNonEmptyText(raw.label, MAX_BRIDGE_LABEL_CHARS) ||
    typeof raw.detail !== 'string' ||
    raw.detail.length > 320 ||
    !Array.isArray(raw.scopes) ||
    raw.scopes.length > 32 ||
    typeof raw.monotonic !== 'boolean' ||
    !VALID_DELIVERY.has(raw.deliveryMode as BridgeDeliveryMode)
  ) {
    throw new BridgeStateValidationError('Invalid bridge offering.')
  }
  const family = raw.family as BridgeOfferingFamily
  const scopes = raw.scopes.map((s) => {
    if (!isSafeScope(s)) throw new BridgeStateValidationError('Invalid bridge offering scope.')
    return s
  })
  return {
    offeringId: raw.offeringId,
    family,
    label: raw.label.trim(),
    detail: raw.detail.trim(),
    scopes,
    monotonic: raw.monotonic,
    deliveryMode: raw.deliveryMode as BridgeDeliveryMode,
    descriptor: parseDescriptor(raw.descriptor, family),
  }
}

export function parseBridgeRegistryState(raw: unknown): BridgeRegistryState {
  if (raw === undefined) return { bridges: [], retiredCreationIds: [] }
  if (!isRecord(raw) || !Array.isArray(raw.bridges) || !Array.isArray(raw.retiredCreationIds)) {
    throw new BridgeStateValidationError('Malformed persisted bridge registry state.')
  }
  const seenIds = new Set<string>()
  const bridges: StoredBridge[] = raw.bridges.map((entry) => {
    if (
      !isRecord(entry) ||
      !isBridgeSlug(entry.id) ||
      seenIds.has(entry.id) ||
      !VALID_KINDS.has(entry.kind as BridgeKind) ||
      !isNonEmptyText(entry.label, MAX_BRIDGE_LABEL_CHARS) ||
      !isNonEmptyText(entry.host, MAX_BRIDGE_HOST_CHARS) ||
      !isNonNegInt(entry.configurationRevision) ||
      !isNonNegInt(entry.secretRevision) ||
      !Array.isArray(entry.offerings) ||
      entry.offerings.length > MAX_BRIDGE_OFFERINGS ||
      !Array.isArray(entry.provisions)
    ) {
      throw new BridgeStateValidationError('Invalid persisted bridge row.')
    }
    seenIds.add(entry.id)
    if (entry.tenantId !== undefined && !isNonEmptyText(entry.tenantId, 160)) {
      throw new BridgeStateValidationError('Invalid bridge tenantId.')
    }
    if (entry.ownerUserId !== undefined && !isNonEmptyText(entry.ownerUserId, 160)) {
      throw new BridgeStateValidationError('Invalid bridge ownerUserId.')
    }
    if (entry.secretHash !== undefined && (typeof entry.secretHash !== 'string' || !HEX_64.test(entry.secretHash))) {
      throw new BridgeStateValidationError('Invalid bridge secretHash.')
    }
    if (entry.creationKeyHash !== undefined && (typeof entry.creationKeyHash !== 'string' || !HEX_64.test(entry.creationKeyHash))) {
      throw new BridgeStateValidationError('Invalid bridge creationKeyHash.')
    }
    if (entry.secretHint !== undefined && !isNonEmptyText(entry.secretHint, 40)) {
      throw new BridgeStateValidationError('Invalid bridge secretHint.')
    }
    let secretRotationReceipt: StoredBridge['secretRotationReceipt']
    if (entry.secretRotationReceipt !== undefined) {
      if (
        !isRecord(entry.secretRotationReceipt) ||
        !isNonEmptyText(entry.secretRotationReceipt.id, 120) ||
        (entry.secretRotationReceipt.state !== 'applied' && entry.secretRotationReceipt.state !== 'cancelled')
      ) {
        throw new BridgeStateValidationError('Invalid bridge secretRotationReceipt.')
      }
      secretRotationReceipt = {
        id: entry.secretRotationReceipt.id,
        state: entry.secretRotationReceipt.state,
      }
    }
    const seenOfferings = new Set<string>()
    const offerings = entry.offerings.map((o) => {
      const parsed = parseBridgeOffering(o)
      if (seenOfferings.has(parsed.offeringId)) {
        throw new BridgeStateValidationError('Duplicate offeringId on bridge.')
      }
      seenOfferings.add(parsed.offeringId)
      return parsed
    })
    const offeringById = new Map(offerings.map((o) => [o.offeringId, o]))
    const seenProvisions = new Set<string>()
    const provisions: BridgeProvision[] = entry.provisions.map((p) => {
      if (!isRecord(p) || !isBridgeSlug(p.offeringId) || typeof p.provisioned !== 'boolean' || seenProvisions.has(p.offeringId)) {
        throw new BridgeStateValidationError('Invalid bridge provision row.')
      }
      const off = offeringById.get(p.offeringId)
      if (!off) throw new BridgeStateValidationError('Bridge provision references unknown offering.')
      seenProvisions.add(p.offeringId)
      const target = bridgeProjectedTarget(entry.id as string, off.offeringId, off.family)
      if (p.projectedKind !== target.projectedKind || p.projectedId !== target.projectedId) {
        throw new BridgeStateValidationError('Bridge provision target does not match canonical projection.')
      }
      return {
        offeringId: p.offeringId,
        provisioned: p.provisioned,
        projectedKind: target.projectedKind,
        projectedId: target.projectedId,
      }
    })
    return {
      id: entry.id,
      ...(entry.tenantId !== undefined ? { tenantId: entry.tenantId } : {}),
      ...(entry.ownerUserId !== undefined ? { ownerUserId: entry.ownerUserId } : {}),
      kind: entry.kind as BridgeKind,
      label: entry.label.trim(),
      host: entry.host.trim(),
      configurationRevision: entry.configurationRevision,
      secretRevision: entry.secretRevision,
      ...(entry.secretHash !== undefined ? { secretHash: entry.secretHash } : {}),
      ...(entry.secretHint !== undefined ? { secretHint: entry.secretHint } : {}),
      ...(secretRotationReceipt ? { secretRotationReceipt } : {}),
      ...(entry.creationKeyHash !== undefined ? { creationKeyHash: entry.creationKeyHash } : {}),
      capabilities: parseCapabilities(entry.capabilities),
      offerings,
      provisions,
    }
  })

  const retiredCreationIds = raw.retiredCreationIds.map((id) => {
    if (!isBridgeSlug(id) || seenIds.has(id)) {
      throw new BridgeStateValidationError('Invalid or live-colliding retired bridge creation id.')
    }
    return id
  })

  return { bridges, retiredCreationIds }
}

/** Deterministic structural hash of advertised offerings + capabilities so idle
 *  daemon polls with unchanged advertisements perform zero disk writes. */
export function offeringsStructuralHash(capabilities: readonly BridgeCapability[], offerings: readonly BridgeOffering[]): string {
  return createHash('sha256').update(JSON.stringify({ capabilities, offerings })).digest('hex')
}

export function bridgeCreationId(tenantId: string, logicalKey: string): string {
  const digest = createHash('sha256').update(JSON.stringify(['bridge-create', tenantId, logicalKey])).digest('hex')
  return `bridge-${digest.slice(0, 20)}`
}

export function bridgeCreationKeyHash(tenantId: string, logicalKey: string): string {
  return createHash('sha256').update(JSON.stringify(['bridge-create-key', tenantId, logicalKey])).digest('hex')
}

export function bridgeSecretRotationId(tenantId: string, bridgeId: string, logicalKey: string): string {
  const digest = createHash('sha256').update(JSON.stringify(['bridge-rotate', tenantId, bridgeId, logicalKey])).digest('hex')
  return `bridge-rot-${digest.slice(0, 20)}`
}

export function deriveBridgeCreationSecret(tenantId: string, logicalKey: string): string {
  const bytes = deriveServerSecret('bridge-creation-v1', `${tenantId}\0${logicalKey}`)
  return `${BRIDGE_SECRET_PREFIX}${bytes.toString('base64url')}`
}

export function deriveBridgeRotationSecret(
  tenantId: string,
  bridgeId: string,
  logicalKey: string,
  secretRevision: number,
): string {
  const bytes = deriveServerSecret(
    'bridge-rotation-v1',
    `${tenantId}\0${bridgeId}\0${logicalKey}\0${secretRevision}`,
  )
  return `${BRIDGE_SECRET_PREFIX}${bytes.toString('base64url')}`
}

export function mintRandomBridgeSecret(): string {
  return `${BRIDGE_SECRET_PREFIX}${randomBytes(24).toString('base64url')}`
}

export function hashBridgeSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

export function verifyBridgeSecretHash(secret: string, expectedHash: string): boolean {
  if (!secret.startsWith(BRIDGE_SECRET_PREFIX) || !HEX_64.test(expectedHash)) return false
  const actual = Buffer.from(hashBridgeSecret(secret), 'hex')
  const expected = Buffer.from(expectedHash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function bridgeSecretHint(secret: string): string {
  return `${BRIDGE_SECRET_PREFIX}••••${secret.slice(-4)}`
}

/** Portable restore fence: strips active pairing `secretHash`, `secretHint`,
 *  `creationKeyHash`, and `secretRotationReceipt` from restored non-co-located
 *  Bridges and advances `secretRevision` so pre-snapshot or previously rotated
 *  `br_live_…` secrets from an older backup can never regain daemon access. */
export function prepareBridgeRestoreState<T extends { bridges?: BridgeRegistryState }>(state: T): T {
  if (state.bridges === undefined) return state
  const parsed = parseBridgeRegistryState(state.bridges)
  const bridges: StoredBridge[] = parsed.bridges.map((row) => {
    if (
      row.kind === 'co-located' ||
      (row.secretHash === undefined &&
        row.creationKeyHash === undefined &&
        row.secretRotationReceipt === undefined)
    ) {
      return row
    }
    const {
      secretHash: _secretHash,
      secretHint: _secretHint,
      creationKeyHash: _creationKeyHash,
      secretRotationReceipt: _secretRotationReceipt,
      ...rest
    } = row
    return {
      ...rest,
      secretRevision: row.secretRevision + 1,
    }
  })
  return {
    ...state,
    bridges: {
      bridges,
      retiredCreationIds: [...parsed.retiredCreationIds],
    },
  }
}
