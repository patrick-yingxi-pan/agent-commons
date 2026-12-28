/** Pure, framework-free presentation derivations for Layer-1 Bridges (`contract/bridges.ts`).
 *  Kept outside the cold graph (imported only by deferred `BridgesSection.tsx` and
 *  colocated Node tests) so every discriminated `BridgeOfferingDescriptor`, CALM
 *  monotonicity boundary, recency state, and effect receipt status can be locked
 *  without a DOM (UILIB-V1). */
import {
  isMonotonic,
  type Bridge,
  type BridgeCapability,
  type BridgeEffectStatus,
  type BridgeOffering,
} from '../../contract/bridges.ts'

export function bridgeRecencyLabel(
  bridge: Pick<Bridge, 'kind' | 'status' | 'lastSeen'>,
  formatAgo: (epochMs: number) => string,
): string {
  if (bridge.lastSeen == null) {
    return bridge.kind === 'co-located' ? 'Built-in local runtime' : 'Awaiting first daemon poll'
  }
  return bridge.status === 'online'
    ? `Active ${formatAgo(bridge.lastSeen)}`
    : `Last seen ${formatAgo(bridge.lastSeen)}`
}

export function bridgeMonotonicityBadge(monotonic: boolean): {
  label: string
  guarded: boolean
} {
  return monotonic
    ? { label: 'CALM read', guarded: false }
    : { label: 'Guarded effect', guarded: true }
}

export function bridgeCapabilitySummary(cap: BridgeCapability): {
  type: BridgeCapability['type']
  monotonic: boolean
  postureLabel: string
  scopesLabel: string
} {
  const mono = isMonotonic(cap.type)
  return {
    type: cap.type,
    monotonic: mono,
    postureLabel: mono ? 'CALM read' : 'Guardian-serialized',
    scopesLabel: cap.scopes.length > 0 ? cap.scopes.join(', ') : '*',
  }
}

export function bridgeOfferingDescriptorChips(offering: BridgeOffering): string[] {
  const d = offering.descriptor
  switch (d.family) {
    case 'model': {
      const protocolLabel =
        d.protocol === 'session-relay'
          ? 'Session relay'
          : d.protocol === 'openai-responses'
            ? 'OpenAI Responses'
            : 'Anthropic Messages'
      const chips = [protocolLabel, d.modelFamily]
      if (d.models && d.models.length > 0) {
        chips.push(`${d.models.length} model${d.models.length === 1 ? '' : 's'}`)
      } else if (d.defaultModelId) {
        chips.push(d.defaultModelId)
      }
      if (d.effortLevels && d.effortLevels.length > 0) {
        chips.push(`effort ${d.effortLevels.join('/')}`)
      }
      return chips
    }
    case 'mcp': {
      const transportLabel = d.transport === 'stdio' ? 'stdio · local OS' : 'HTTP'
      return [
        transportLabel,
        `${d.tools.length} tool${d.tools.length === 1 ? '' : 's'}`,
      ]
    }
    case 'connector': {
      const chips: string[] = []
      if (d.connectorKind) chips.push(d.connectorKind)
      if (d.access && d.access.length > 0) chips.push(`access: ${d.access.join(', ')}`)
      if (d.items && d.items.length > 0) {
        chips.push(`${d.items.length} ${d.itemsLabel ?? 'items'}`)
      }
      return chips
    }
    case 'repo': {
      const chips = [`branch ${d.branch}`]
      if (d.remote) chips.push(d.remote)
      else if (d.origin === 'local') chips.push('local working tree')
      return chips
    }
    case 'filesystem':
      return [
        `root ${d.rootLabel}`,
        d.writable ? 'read/write' : 'read-only',
      ]
    case 'compute':
      return [`capability ${d.capability}`]
  }
}

export function bridgeOfferingToolNames(offering: BridgeOffering, limit = 5): {
  shown: string[]
  hiddenCount: number
} {
  if (offering.descriptor.family !== 'mcp') return { shown: [], hiddenCount: 0 }
  const names = offering.descriptor.tools.map((t) => t.name).filter(Boolean)
  const cap = Math.max(0, limit)
  return {
    shown: names.slice(0, cap),
    hiddenCount: Math.max(0, names.length - cap),
  }
}

export function bridgeEffectStatusVisual(status?: BridgeEffectStatus): {
  glyph: string
  label: string
  chipClass: string
} {
  if (status === 'failed') {
    return {
      glyph: '✗',
      label: 'Failed',
      chipClass: 'border-danger/40 bg-danger-tint text-danger-text',
    }
  }
  if (status === 'uncertain') {
    return {
      glyph: '?',
      label: 'Uncertain',
      chipClass: 'border-warn/45 bg-warn-tint text-warn-text',
    }
  }
  return {
    glyph: '✓',
    label: 'Fulfilled',
    chipClass: 'border-ok/40 bg-ok-tint text-ok-text',
  }
}
