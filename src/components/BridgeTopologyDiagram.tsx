/** ── Visualized Two-Layer Bridge ↔ Resource Topology (`BridgeTopologyDiagram`) ──
 *  Renders the architectural relationship between:
 *   • Layer 1 (Foundational / Edge Custody): Connected Bridges (`This Device`,
 *     paired daemons, VPC service bridges) holding credentials and physical paths.
 *   • Layer 2 (Consumable / Workspace Surface): Typed resources provisioned into
 *     `Models`, `Contexts`, `File pickers`, and `Host compute`.
 *
 *  Accessibility & responsive rules (`UI-6`, `UI-9`, `UI-20`, `UI-27`):
 *   • Every node is real semantic HTML inside an `@container` grid — readable by
 *     keyboard and screen readers without consulting SVG coordinates.
 *   • At `@xl:` (≥ 576px container width), a decorative `aria-hidden="true"` SVG
 *     gutter draws smooth cubic Bezier curves measured via `ResizeObserver`,
 *     lighting active links on hover/focus. Below 576px (`320px` mobile and
 *     narrow split panes), the wire gutter hides cleanly and Layer 1 stacks
 *     above Layer 2 with zero horizontal scroll. */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Cable, Cpu, FolderOpen, GitBranch, HardDrive, Network, Server, Terminal } from 'lucide-react'
import type {
  Bridge,
  BridgeDeliveryMode,
  BridgeOffering,
  BridgeOfferingFamily,
  BridgeProjectedKind,
} from '../../contract/index.ts'
import { CARD_DOOR_CLASS, cardDoorClick } from '../lib/cardDoor'
import { DOOR_CLASS, STANDING_DOOR_CLASS } from '../lib/textDoor.ts'
import { QUIET_CARD_CLASS } from '../lib/ledger.ts'

export type TopologyViewMode = 'both' | 'layer1' | 'layer2'

export interface ProvisionedTopologyNode {
  readonly key: string
  readonly bridgeId: string
  readonly bridgeLabel: string
  readonly bridgeStatus: Bridge['status']
  readonly offering: BridgeOffering
  readonly provisioned: boolean
  readonly projectedKind: BridgeProjectedKind
  readonly projectedId: string
}

interface WirePath {
  readonly key: string
  readonly bridgeId: string
  readonly nodeKey: string
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
  readonly d: string
  readonly online: boolean
  readonly provisioned: boolean
}

const FAMILY_META: Record<
  BridgeOfferingFamily,
  { label: string; surfaceLabel: string; Icon: typeof Cpu }
> = {
  model: { label: 'Model', surfaceLabel: 'Models', Icon: Cpu },
  mcp: { label: 'MCP', surfaceLabel: 'Contexts', Icon: Cable },
  connector: { label: 'Connector', surfaceLabel: 'Contexts', Icon: Network },
  repo: { label: 'Repo', surfaceLabel: 'Contexts', Icon: GitBranch },
  filesystem: { label: 'Files', surfaceLabel: 'File picker', Icon: FolderOpen },
  compute: { label: 'Compute', surfaceLabel: 'Guarded host', Icon: Terminal },
}

const DELIVERY_LABEL: Record<BridgeDeliveryMode, string> = {
  live: 'live',
  snapshot: 'snapshot',
  'live-and-snapshot': 'live + snapshot',
}

const KIND_LABEL: Record<Bridge['kind'], string> = {
  'co-located': 'Co-located',
  paired: 'Paired daemon',
  service: 'Service bridge',
}

export function BridgeTopologyDiagram({
  bridges,
  focusedBridgeId,
  embedded = false,
  onOpenBridge,
  onOpenLayer2,
}: {
  bridges: readonly Bridge[]
  /** When set (on `/bridges/:id`), renders single-Bridge fan-out including unprovisioned offerings. */
  focusedBridgeId?: string
  /** Frameless variant when seated inside a Plane-2 `FoldSection` so outer card chrome never nests box-in-box. */
  embedded?: boolean
  onOpenBridge?: (bridgeId: string) => void
  onOpenLayer2?: (target: { projectedKind: BridgeProjectedKind; projectedId: string; bridgeId: string }) => void
}) {
  const uid = useId()
  const summaryId = `bridge-topo-summary-${uid}`
  const duetGradientId = `bridge-duet-grad-${uid}`
  const [viewMode, setViewMode] = useState<TopologyViewMode>('both')
  const [activeHover, setActiveHover] = useState<{ kind: 'bridge' | 'node'; id: string } | null>(null)

  const gridRef = useRef<HTMLDivElement | null>(null)
  const svgWrapRef = useRef<HTMLDivElement | null>(null)
  const bridgeRefs = useRef(new Map<string, HTMLElement>())
  const nodeRefs = useRef(new Map<string, HTMLElement>())
  const [wires, setWires] = useState<WirePath[]>([])
  const [svgSize, setSvgSize] = useState<{ width: number; height: number }>({ width: 64, height: 120 })

  const isFocusedDetail = Boolean(focusedBridgeId)

  const layer2Nodes = useMemo<ProvisionedTopologyNode[]>(() => {
    const out: ProvisionedTopologyNode[] = []
    for (const bridge of bridges) {
      const provByOffering = new Map(bridge.provisions.map((p) => [p.offeringId, p]))
      for (const off of bridge.offerings) {
        const prov = provByOffering.get(off.offeringId)
        if (!prov) continue
        if (!isFocusedDetail && !prov.provisioned) continue
        out.push({
          key: `${bridge.id}:${off.offeringId}`,
          bridgeId: bridge.id,
          bridgeLabel: bridge.label,
          bridgeStatus: bridge.status,
          offering: off,
          provisioned: prov.provisioned,
          projectedKind: prov.projectedKind,
          projectedId: prov.projectedId,
        })
      }
    }
    return out
  }, [bridges, isFocusedDetail])

  const recomputeWires = useCallback(() => {
    const gutter = svgWrapRef.current
    if (!gutter || viewMode !== 'both') {
      setWires([])
      return
    }
    const gutterRect = gutter.getBoundingClientRect()
    if (gutterRect.width < 8 || gutterRect.height < 8) {
      setWires([])
      return
    }
    setSvgSize({ width: gutterRect.width, height: gutterRect.height })
    const nextWires: WirePath[] = []
    for (const node of layer2Nodes) {
      const bEl = bridgeRefs.current.get(node.bridgeId)
      const nEl = nodeRefs.current.get(node.key)
      if (!bEl || !nEl) continue
      const bRect = bEl.getBoundingClientRect()
      const nRect = nEl.getBoundingClientRect()
      const x1 = 0
      const y1 = bRect.top + bRect.height / 2 - gutterRect.top
      const x2 = gutterRect.width
      const y2 = nRect.top + nRect.height / 2 - gutterRect.top
      const cx1 = gutterRect.width * 0.54
      const cx2 = gutterRect.width * 0.46
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${y1.toFixed(1)}, ${cx2.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
      nextWires.push({
        key: node.key,
        bridgeId: node.bridgeId,
        nodeKey: node.key,
        x1,
        y1,
        x2,
        y2,
        d,
        online: node.bridgeStatus === 'online',
        provisioned: node.provisioned,
      })
    }
    setWires(nextWires)
  }, [layer2Nodes, viewMode])

  useLayoutEffect(() => {
    recomputeWires()
  }, [recomputeWires])

  useEffect(() => {
    const root = gridRef.current
    if (!root || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => recomputeWires())
    ro.observe(root)
    if (svgWrapRef.current) ro.observe(svgWrapRef.current)
    for (const el of bridgeRefs.current.values()) ro.observe(el)
    for (const el of nodeRefs.current.values()) ro.observe(el)
    return () => ro.disconnect()
  }, [recomputeWires, bridges, layer2Nodes, viewMode])

  const provisionedCount = bridges.reduce(
    (sum, b) => sum + b.provisions.filter((p) => p.provisioned).length,
    0,
  )

  const setBridgeRef = (id: string) => (el: HTMLElement | null) => {
    if (el) bridgeRefs.current.set(id, el)
    else bridgeRefs.current.delete(id)
  }

  const setNodeRef = (key: string) => (el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(key, el)
    else nodeRefs.current.delete(key)
  }

  const isBridgeHighlighted = (bridgeId: string): boolean => {
    if (!activeHover) return false
    if (activeHover.kind === 'bridge') return activeHover.id === bridgeId
    const match = layer2Nodes.find((n) => n.key === activeHover.id)
    return match?.bridgeId === bridgeId
  }

  const isNodeHighlighted = (node: ProvisionedTopologyNode): boolean => {
    if (!activeHover) return false
    if (activeHover.kind === 'node') return activeHover.id === node.key
    return node.bridgeId === activeHover.id
  }

  if (bridges.length === 0) {
    if (embedded) {
      return (
        <p data-bridge-topology="empty" className="py-1 text-[13px] text-ink-soft">
          No Bridges paired yet. Pair a machine or private VPC Bridge to provision local models, MCP servers, repositories, or folders into your workspace.
        </p>
      )
    }
    return (
      <div data-bridge-topology="empty" className={`${QUIET_CARD_CLASS} border-line bg-panel p-4`}>
        <p className="text-[13px] text-ink-soft">
          No Bridges paired yet. Pair a machine or private VPC Bridge to provision local models, MCP servers, repositories, or folders into your workspace.
        </p>
      </div>
    )
  }

  return (
    <div
      data-bridge-topology={isFocusedDetail ? 'detail' : viewMode}
      data-bridge-topology-embedded={embedded ? 'true' : undefined}
      aria-describedby={summaryId}
      className="@container space-y-3"
    >
      <ul id={summaryId} className="sr-only">
        {bridges.map((bridge) => {
          const bridgeNodes = layer2Nodes.filter((n) => n.bridgeId === bridge.id)
          const activeLabels = bridgeNodes
            .filter((n) => n.provisioned)
            .map((n) => `${n.offering.label} in ${FAMILY_META[n.offering.family].surfaceLabel}`)
          const inactiveLabels = bridgeNodes
            .filter((n) => !n.provisioned)
            .map((n) => n.offering.label)
          return (
            <li key={bridge.id}>
              {`Layer 1 Bridge ${bridge.label} (${bridge.status}, ${KIND_LABEL[bridge.kind]}): `}
              {activeLabels.length > 0
                ? `provisions ${activeLabels.join(', ')} into Layer 2`
                : 'no offerings currently provisioned into Layer 2'}
              {inactiveLabels.length > 0 ? `; unprovisioned offerings: ${inactiveLabels.join(', ')}` : ''}.
            </li>
          )
        })}
      </ul>

      {!isFocusedDetail && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Topology layer view"
            className="inline-flex flex-wrap items-center gap-1 rounded-md border border-line bg-panel-2/70 p-0.5"
          >
            {(
              [
                { id: 'both', label: 'Both layers' },
                { id: 'layer1', label: `Layer 1: Bridges (${bridges.length})` },
                { id: 'layer2', label: `Layer 2: Provisioned (${provisionedCount})` },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-topology-tab={tab.id}
                  aria-pressed={active}
                  onClick={() => setViewMode(tab.id)}
                  className={`min-h-6 min-w-6 rounded px-2.5 py-1 text-[12px] font-medium transition ${
                    active ? 'bg-surface text-ink ring-1 ring-line-strong' : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
          <span className="text-[11px] text-ink-faint">
            Edge credentials remain on Layer 1 · Workspace consumes Layer 2
          </span>
        </div>
      )}

      <div
        ref={gridRef}
        className={
          viewMode === 'both'
            ? 'grid grid-cols-1 gap-3 @xl:grid-cols-[minmax(0,1fr)_64px_minmax(0,1fr)] @xl:gap-0'
            : 'grid grid-cols-1 gap-2.5'
        }
      >
        {(viewMode === 'both' || viewMode === 'layer1') && (
          <div data-topology-layer="1" className="min-w-0 space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                Layer 1 · Edge Bridges
              </span>
              <span className="text-[11px] text-ink-faint">
                {bridges.filter((b) => b.status === 'online').length} of {bridges.length} online
              </span>
            </div>

            {bridges.map((bridge) => {
              const provCount = bridge.provisions.filter((p) => p.provisioned).length
              const highlighted = isBridgeHighlighted(bridge.id)
              const BridgeIcon = bridge.kind === 'co-located' ? HardDrive : Server
              const clickableBridge = Boolean(onOpenBridge && !isFocusedDetail)
              const baseCard = embedded ? 'rounded-lg border bg-panel/45 p-2.5' : `${QUIET_CARD_CLASS} bg-surface p-3`
              return (
                <div
                  key={bridge.id}
                  ref={setBridgeRef(bridge.id)}
                  data-topology-bridge={bridge.id}
                  onMouseEnter={() => setActiveHover({ kind: 'bridge', id: bridge.id })}
                  onMouseLeave={() => setActiveHover(null)}
                  onFocus={() => setActiveHover({ kind: 'bridge', id: bridge.id })}
                  onBlur={() => setActiveHover(null)}
                  onClick={clickableBridge ? cardDoorClick(() => onOpenBridge!(bridge.id)) : undefined}
                  className={`${baseCard} transition ${clickableBridge ? CARD_DOOR_CLASS : ''} ${
                    highlighted ? 'border-co bg-co-tint/30' : embedded ? 'border-line/75' : 'border-line'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-panel-2 text-co-strong">
                        <BridgeIcon size={14} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                              bridge.status === 'online' ? 'bg-co' : 'bg-ink-faint'
                            }`}
                          />
                          {onOpenBridge && !isFocusedDetail ? (
                            <button
                              type="button"
                              onClick={() => onOpenBridge(bridge.id)}
                              className={`inline-flex min-h-6 min-w-6 items-center truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
                            >
                              {bridge.label}
                            </button>
                          ) : (
                            <span className="truncate text-[13px] font-semibold text-ink">{bridge.label}</span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-ink-faint">
                          {bridge.host} · {KIND_LABEL[bridge.kind]}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-soft">
                      {provCount}/{bridge.offerings.length} provisioned
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {viewMode === 'both' && (
          <div
            ref={svgWrapRef}
            aria-hidden="true"
            className="relative hidden min-h-[80px] select-none @xl:block"
          >
            <svg
              width={svgSize.width}
              height={svgSize.height}
              viewBox={`0 0 ${svgSize.width} ${svgSize.height}`}
              className="pointer-events-none absolute inset-0 overflow-visible"
            >
              <defs>
                <linearGradient id={duetGradientId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="var(--color-co)" />
                  <stop offset="100%" stopColor="var(--color-accent)" />
                </linearGradient>
              </defs>
              {wires.map((wire) => {
                const active =
                  activeHover?.kind === 'bridge'
                    ? activeHover.id === wire.bridgeId
                    : activeHover?.kind === 'node'
                      ? activeHover.id === wire.nodeKey
                      : false
                // Bindery duet: --color-co signals Layer-1 machine/daemon runtime response;
                // --color-accent commits Layer-2 human-provisioned action onto workspace surfaces.
                const stroke = !wire.provisioned
                  ? 'var(--color-line)'
                  : !wire.online
                    ? 'var(--color-accent)'
                    : active
                      ? activeHover?.kind === 'bridge'
                        ? 'var(--color-co)'
                        : 'var(--color-accent)'
                      : `url(#${duetGradientId})`
                const runtimePortFill = wire.online ? 'var(--color-co)' : 'var(--color-line-strong)'
                const provisionPortFill = wire.provisioned ? 'var(--color-accent)' : 'var(--color-line-strong)'
                return (
                  <g key={wire.key} opacity={activeHover && !active ? 0.25 : 1}>
                    <path
                      d={wire.d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={active ? 2.1 : 1.45}
                      strokeDasharray={!wire.provisioned || !wire.online ? '3 3' : undefined}
                      opacity={active ? 1 : wire.provisioned && wire.online ? 0.72 : 0.55}
                    />
                    <circle cx={wire.x1} cy={wire.y1} r={active ? 2.5 : 2} fill={runtimePortFill} />
                    <circle cx={wire.x2} cy={wire.y2} r={active ? 2.5 : 2} fill={provisionPortFill} />
                  </g>
                )
              })}
            </svg>
          </div>
        )}

        {(viewMode === 'both' || viewMode === 'layer2') && (
          <div data-topology-layer="2" className="min-w-0 space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                {isFocusedDetail ? 'Layer 2 · Advertised Offerings' : 'Layer 2 · Provisioned Resources'}
              </span>
              <span className="text-[11px] text-ink-faint">
                {layer2Nodes.filter((n) => n.provisioned).length} active
              </span>
            </div>

            {layer2Nodes.length === 0 ? (
              embedded ? (
                <p className="py-1.5 text-[12px] leading-snug text-ink-faint">
                  No offerings are currently provisioned into Layer 2. Toggle individual offerings below to project them into your workspace.
                </p>
              ) : (
                <div className={`${QUIET_CARD_CLASS} border-line bg-panel p-3`}>
                  <p className="text-[12px] leading-snug text-ink-faint">
                    No offerings are currently provisioned into Layer 2. Open a Bridge to toggle individual offerings on.
                  </p>
                </div>
              )
            ) : (
              layer2Nodes.map((node) => {
                const meta = FAMILY_META[node.offering.family]
                const Icon = meta.Icon
                const highlighted = isNodeHighlighted(node)
                const navigable = Boolean(
                  node.provisioned &&
                    onOpenLayer2 &&
                    (node.projectedKind === 'provider' || node.projectedKind === 'context'),
                )
                const openTarget = () =>
                  onOpenLayer2!({
                    projectedKind: node.projectedKind,
                    projectedId: node.projectedId,
                    bridgeId: node.bridgeId,
                  })
                const baseNodeCard = embedded ? 'rounded-lg border p-2.5' : `${QUIET_CARD_CLASS} p-2.5`
                const restingProvisionedClass = embedded
                  ? 'border-line/75 bg-panel/45'
                  : 'border-line bg-surface'
                const unprovisionedClass = embedded
                  ? 'border-dashed border-line bg-panel/25 opacity-80'
                  : 'border-line bg-panel opacity-75'
                return (
                  <div
                    key={node.key}
                    ref={setNodeRef(node.key)}
                    data-topology-resource={node.projectedId}
                    data-topology-provisioned={node.provisioned ? 'true' : 'false'}
                    onMouseEnter={() => setActiveHover({ kind: 'node', id: node.key })}
                    onMouseLeave={() => setActiveHover(null)}
                    onFocus={() => setActiveHover({ kind: 'node', id: node.key })}
                    onBlur={() => setActiveHover(null)}
                    onClick={navigable ? cardDoorClick(openTarget) : undefined}
                    className={`${baseNodeCard} transition ${navigable ? CARD_DOOR_CLASS : ''} ${
                      !node.provisioned
                        ? unprovisionedClass
                        : highlighted
                          ? 'border-accent bg-accent-tint/30'
                          : restingProvisionedClass
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-panel-2 text-ink-soft">
                          <Icon size={13} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {navigable ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenLayer2!({
                                    projectedKind: node.projectedKind,
                                    projectedId: node.projectedId,
                                    bridgeId: node.bridgeId,
                                  })
                                }
                                className={`inline-flex min-h-6 min-w-6 items-center truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
                              >
                                {node.offering.label}
                              </button>
                            ) : (
                              <span className="truncate text-[13px] font-medium text-ink">
                                {node.offering.label}
                              </span>
                            )}
                            <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-soft">
                              {meta.surfaceLabel}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-ink-faint">
                            <span>
                              {meta.label} · {DELIVERY_LABEL[node.offering.deliveryMode]}
                            </span>
                            {!isFocusedDetail && onOpenBridge && (
                              <button
                                type="button"
                                onClick={() => onOpenBridge(node.bridgeId)}
                                className={`inline-flex min-h-6 min-w-6 items-center px-0.5 text-ink-soft hover:text-ink ${STANDING_DOOR_CLASS}`}
                              >
                                via {node.bridgeLabel}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          node.provisioned ? 'bg-accent-tint text-accent-strong' : 'bg-panel-2 text-ink-faint'
                        }`}
                      >
                        {node.provisioned ? 'Provisioned' : 'Unprovisioned'}
                      </span>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}
