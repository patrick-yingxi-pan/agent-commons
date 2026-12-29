/** ── Bridge capability execution runtime ────────────────────────────────────
 *  Enforces the Bridge's advertised host grant (D3) before fulfilling mediated
 *  capabilities. Mapped `fs.read` / `fs.list` hit the real confined filesystem
 *  under the Bridge's root; paired Bridges with an active daemon poll route live
 *  commands over the rendezvous queue, while co-located/demo stubs provide
 *  deterministic reviewable shapes. */
import type {
  Bridge,
  BridgeOffering,
  BridgeProvision,
  CapabilityRequest,
  CapabilityResult,
  CapabilityType,
} from '../contract/index.ts'
import type { FsReader } from './fs.ts'
import { bridgeFs } from './bridgeFs.ts'
import { scopeMatches } from './bridgeScopes.ts'
export { scopeMatches, isGranted } from './bridgeScopes.ts'

export type GrantableBridge = Pick<Bridge, 'id' | 'capabilities'> & {
  offerings?: readonly BridgeOffering[]
  provisions?: readonly BridgeProvision[]
}

export class CapabilityError extends Error {
  readonly code: 'capability_unavailable' | 'forbidden' | 'bad_request'
  constructor(code: 'capability_unavailable' | 'forbidden' | 'bad_request', message: string) {
    super(message)
    this.code = code
    this.name = 'CapabilityError'
  }
}

function fsRootEntries(reader: FsReader) {
  const catalog = reader.list()
  if (!catalog) return undefined
  const { files, photos, folders } = catalog
  return [
    ...folders.map((d) => ({ name: d.name, kind: 'doc' as const })),
    ...files.map((f) => ({ name: f.name, kind: f.kind })),
    ...photos.map((p) => ({ name: p.name, kind: 'image' as const })),
  ]
}

function fulfilLocal(bridge: Pick<Bridge, 'id' | 'capabilities'>, request: CapabilityRequest): unknown {
  switch (request.capability) {
    case 'fs.read': {
      const fs = bridgeFs(bridge)
      if (!fs) return { encoding: 'utf-8', content: `// mock contents of ${request.target}\n` }
      const rel = fs.relativeTarget(request.target)
      const got = rel === undefined ? undefined : fs.reader.readText(rel)
      if (got?.kind === 'text') return { encoding: 'utf-8', content: got.text ?? '' }
      if (got?.kind === 'image' || got?.kind === 'binary') {
        return { encoding: 'binary', contentType: got.contentType, note: 'use /fs/content for bytes' }
      }
      throw new CapabilityError('capability_unavailable', `Bridge '${bridge.id}' could not read '${request.target}'`)
    }
    case 'fs.list': {
      const fs = bridgeFs(bridge)
      const rel = fs?.relativeTarget(request.target)
      const entries =
        fs && rel !== undefined
          ? rel
            ? fs.reader.folderContents(rel)?.artifacts
            : fsRootEntries(fs.reader)
          : undefined
      if (fs && !entries) {
        throw new CapabilityError('capability_unavailable', `Bridge '${bridge.id}' could not list '${request.target}'`)
      }
      return { entries: entries?.map((a) => ({ name: a.name, kind: a.kind })) ?? [] }
    }
    case 'fs.write': {
      const content = typeof request.args?.content === 'string' ? request.args.content : ''
      return { written: true, bytes: content.length, target: request.target }
    }
    case 'terminal':
      return { stdout: `bridge$ ${request.target}\n(ran on bridge)\n`, exitCode: 0 }
    case 'process':
      return { started: true, target: request.target }
    case 'mcp.call':
      return { bridgedMcp: true, target: request.target, args: request.args ?? {} }
    case 'connector.call':
      return { bridgedConnector: true, target: request.target, args: request.args ?? {} }
    case 'model.generate':
      return { bridgedModel: true, target: request.target }
    case 'ocr':
      return { recognizedText: '', target: request.target }
    default:
      throw new CapabilityError('bad_request', `Unknown capability '${request.capability}'`)
  }
}

export function offeringCoversCapability(
  off: BridgeOffering,
  capability: CapabilityType,
  target: string,
): boolean {
  const effectiveScopes = off.scopes.length > 0 ? off.scopes : ['*']
  const inScope = () => effectiveScopes.some((s) => scopeMatches(s, target))
  switch (capability) {
    case 'fs.read':
    case 'fs.list':
      return (off.family === 'filesystem' || off.family === 'repo') && inScope()
    case 'fs.write':
      return (
        ((off.family === 'filesystem' && off.descriptor.family === 'filesystem' && off.descriptor.writable === true) ||
          (off.family === 'compute' && off.descriptor.family === 'compute' && off.descriptor.capability === 'fs.write')) &&
        inScope()
      )
    case 'terminal':
    case 'process':
    case 'ocr':
      return (
        off.family === 'compute' &&
        off.descriptor.family === 'compute' &&
        off.descriptor.capability === capability &&
        inScope()
      )
    case 'mcp.call':
      return (
        off.family === 'mcp' &&
        (inScope() ||
          (off.descriptor.family === 'mcp' && off.descriptor.tools.some((t) => t.name === target)))
      )
    case 'connector.call':
      return off.family === 'connector' && (inScope() || target === off.offeringId)
    case 'model.generate':
      return (
        off.family === 'model' &&
        (inScope() ||
          (off.descriptor.family === 'model' &&
            (off.descriptor.defaultModelId === target ||
              off.descriptor.models?.some((m) => m.id === target) === true)))
      )
    default:
      return false
  }
}

/** Least-privilege provisioning gate (`A3-1`): when a Bridge advertises `offerings`,
 *  invoking any capability requires at least one matching **provisioned** offering
 *  covering that family and target scope. Legacy/custom capability-only Bridges
 *  without `offerings` continue honoring their raw capability grants. */
export function isCapabilityProvisioned(
  bridge: {
    offerings?: readonly BridgeOffering[]
    provisions?: readonly BridgeProvision[]
  },
  capability: CapabilityType,
  target: string,
  offeringId?: string,
): boolean {
  if (!bridge.offerings || bridge.offerings.length === 0) return true
  const provisions = bridge.provisions ?? []
  const provisionedIds = new Set(
    provisions.filter((p) => p.provisioned === true).map((p) => p.offeringId),
  )
  return bridge.offerings.some((off) => {
    if (!provisionedIds.has(off.offeringId)) return false
    if (offeringId !== undefined && off.offeringId !== offeringId) return false
    return offeringCoversCapability(off, capability, target)
  })
}

export function assertBridgeGrant(
  bridge: GrantableBridge,
  request: Pick<CapabilityRequest, 'capability' | 'target'> & { offeringId?: string },
): void {
  const cap = bridge.capabilities.find((c) => c.type === request.capability)
  if (!cap) {
    throw new CapabilityError(
      'capability_unavailable',
      `Bridge '${bridge.id}' does not offer '${request.capability}'`,
    )
  }
  if (!cap.scopes.some((s) => scopeMatches(s, request.target))) {
    throw new CapabilityError(
      'forbidden',
      `'${request.target}' is outside the granted scope for '${request.capability}' on '${bridge.id}'`,
    )
  }
  if (!isCapabilityProvisioned(bridge, request.capability, request.target, request.offeringId)) {
    throw new CapabilityError(
      'forbidden',
      `Capability '${request.capability}' for '${request.target}' is not provisioned on Bridge '${bridge.id}'`,
    )
  }
}

export function runCapability(
  bridge: GrantableBridge,
  request: CapabilityRequest & { offeringId?: string },
): CapabilityResult {
  assertBridgeGrant(bridge, request)
  return {
    capability: request.capability,
    bridgeId: bridge.id,
    target: request.target,
    output: fulfilLocal(bridge, request),
  }
}
