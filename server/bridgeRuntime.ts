/** ── Bridge capability execution runtime ────────────────────────────────────
 *  Enforces the Bridge's advertised host grant (D3) before fulfilling mediated
 *  capabilities. Mapped `fs.read` / `fs.list` hit the real confined filesystem
 *  under the Bridge's root; paired Bridges with an active daemon poll route live
 *  commands over the rendezvous queue, while co-located/demo stubs provide
 *  deterministic reviewable shapes. */
import type { Bridge, CapabilityRequest, CapabilityResult } from '../contract/index.ts'
import type { FsReader } from './fs.ts'
import { bridgeFs } from './bridgeFs.ts'
import { scopeMatches } from './bridgeScopes.ts'
export { scopeMatches, isGranted } from './bridgeScopes.ts'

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

export function assertBridgeGrant(
  bridge: Pick<Bridge, 'id' | 'capabilities'>,
  request: Pick<CapabilityRequest, 'capability' | 'target'>,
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
}

export function runCapability(
  bridge: Pick<Bridge, 'id' | 'capabilities'>,
  request: CapabilityRequest,
): CapabilityResult {
  assertBridgeGrant(bridge, request)
  return {
    capability: request.capability,
    bridgeId: bridge.id,
    target: request.target,
    output: fulfilLocal(bridge, request),
  }
}
