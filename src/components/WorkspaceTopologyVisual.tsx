import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Bot, Cpu, FolderKanban, Layers, Plug, Radio, Server } from 'lucide-react'
import { authorityAdmits, intersectAuthority, type Commission } from '../../contract/index.ts'
import { useAgents, useBridges, useCommissions, useProjects, useProviders, useSchedules } from '../api/hooks.ts'
import { useMcpConnections } from '../api/mcpConnectionHooks.ts'
import { useContextRegistryProjection } from '../controller/useContextRegistryProjection.ts'
import { useModelPreferences } from '../controller/modelPreferences.ts'
import { useRelations } from '../controller/useRelations.tsx'
import { routineAgentSelection } from '../lib/routineAgentSelection.ts'
import { resolveSavedContext } from '../lib/savedContextIdentity.ts'
import { STANDING_DOOR_CLASS } from '../lib/textDoor.ts'

type TopoNode = {
  id: string
  tier: 0 | 1 | 2
  kind: 'provider' | 'relay' | 'mcp' | 'context' | 'agent' | 'project' | 'routine'
  label: string
  sublabel: string
  statusTone: 'ok' | 'warn' | 'co' | 'muted'
  onOpen: () => void
}

type TopoEdge = {
  from: string
  to: string
  kind: 'cognition' | 'capability' | 'commission' | 'routine'
}

type MeasuredBox = { left: number; right: number; centerY: number }

export default function WorkspaceTopologyVisual({
  onOpenAgentPage,
  onOpenSubview,
}: {
  onOpenAgentPage: (agentId: string) => void
  onOpenSubview: (subview: string | null) => void
}) {
  const rel = useRelations()
  const providers = useProviders().data ?? []
  const bridges = useBridges().data ?? []
  const savedContexts = useContextRegistryProjection().data?.contexts ?? []
  const mcpConnections = useMcpConnections().data?.connections ?? []
  const agents = useAgents().data ?? []
  const commissions = useCommissions().data ?? []
  const schedules = useSchedules().data ?? []
  const rawProjects = useProjects().data ?? []
  const projects = rel.allProjects().length > 0 ? rel.allProjects() : rawProjects
  const { preferences } = useModelPreferences()

  const [mode, setMode] = useState<'wiring' | 'matrix'>('wiring')
  const [expanded, setExpanded] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [geom, setGeom] = useState<{
    width: number
    height: number
    boxes: ReadonlyMap<string, MeasuredBox>
  }>({ width: 0, height: 0, boxes: new Map() })

  const { tier0, tier1, tier2, totals, hiddenTotal, edges, connectedSet } = useMemo(() => {
    const t0: TopoNode[] = []
    const t1: TopoNode[] = []
    const t2: TopoNode[] = []
    const eList: TopoEdge[] = []

    const mcpById = new Map(mcpConnections.map((c) => [c.id, c]))
    const providerSlice = expanded ? providers : providers.slice(0, 5)
    const contextSlice = expanded ? savedContexts : savedContexts.slice(0, 4)
    const agentSlice = expanded ? agents : agents.slice(0, 6)

    // Tier 0: Model endpoints, Session-Relay bridges, MCP servers, and key connectors
    for (const p of providerSlice) {
      const isRelay = p.kind === 'session'
      const isDef = p.isDefault || preferences.providerId === p.id
      const online = isRelay ? p.online === true : p.execution !== 'unconfigured'
      const defTag = isDef ? ' · default' : ''
      const bridgeTag = p.bridge ? ` · via ${p.bridge.label}` : ''
      t0.push({
        id: `prov:${p.id}`,
        tier: 0,
        kind: isRelay ? 'relay' : 'provider',
        label: p.label,
        sublabel: isRelay
          ? p.online
            ? `${p.activeConversations ?? 0}/${p.conversationWindow ?? 1} relay slots${defTag}${bridgeTag}`
            : `Relay offline${defTag}${bridgeTag}`
          : p.execution === 'mock'
            ? `${p.models?.length ?? 1} models · mock${defTag}${bridgeTag}`
            : `${p.models?.length ?? 1} models${defTag}${bridgeTag}`,
        statusTone: online ? (isRelay ? 'co' : 'ok') : 'muted',
        onOpen: () => rel.navigate('models', p.id),
      })
    }

    for (const ctx of contextSlice) {
      const mcp = mcpById.get(ctx.id)
      const isMcp = ctx.kind === 'mcp' || mcp !== undefined
      const connected = ctx.status === 'connected'
      const bridgeTag = ctx.bridge ? ` · via ${ctx.bridge.label}` : ''
      t0.push({
        id: `ctx:${ctx.id}`,
        tier: 0,
        kind: isMcp ? 'mcp' : 'context',
        label: ctx.label,
        sublabel: mcp
          ? `${mcp.transport === 'stdio' ? 'stdio · OS' : 'HTTP'} · ${mcp.executableTools?.length ?? 0}/${mcp.tools.length} tools${bridgeTag}`
          : `${ctx.kind} · ${connected ? 'connected' : 'needs auth'}${bridgeTag}`,
        statusTone: mcp?.transport === 'stdio' ? 'warn' : connected ? 'ok' : 'muted',
        onOpen: () => rel.navigate('contexts', ctx.id),
      })
    }

    // Precompute which saved contexts are attached to projects each agent is commissioned on,
    // using canonical UILIB-D2 resolution (`resolveSavedContext`) and intersecting Commission authority.
    const commissionedContextIdsByAgent = new Map<string, Set<string>>()
    const agentById = new Map(agents.map((a) => [a.id, a]))
    for (const c of commissions) {
      const agentRow = agentById.get(c.agentId)
      const effAuth = intersectAuthority(agentRow?.authority ?? {}, c.authority ?? {})
      for (const pc of rel.contextsForProject(c.projectId)) {
        const hit = resolveSavedContext(savedContexts, pc.label, pc.source?.id)
        if (!hit) continue
        const admitted =
          authorityAdmits(effAuth, 'connectors', hit.id) ||
          authorityAdmits(effAuth, 'connectors', hit.label)
        if (!admitted) continue
        let set = commissionedContextIdsByAgent.get(c.agentId)
        if (!set) {
          set = new Set()
          commissionedContextIdsByAgent.set(c.agentId, set)
        }
        set.add(hit.id)
      }
    }

    // Tier 1: Configured Worker & Imported A2A Agents
    for (const a of agentSlice) {
      const boundProv = providers.find((p) => p.id === a.providerId)
      const originTag = a.importedFrom ? ' · A2A' : a.published ? ` · v${a.version ?? 1}` : ''
      t1.push({
        id: `agent:${a.id}`,
        tier: 1,
        kind: 'agent',
        label: a.label,
        sublabel: `${boundProv?.label ?? 'Unbound'} · ${a.tools.length} tool${a.tools.length === 1 ? '' : 's'}${originTag}`,
        statusTone: boundProv ? 'co' : 'warn',
        onOpen: () => onOpenAgentPage(a.id),
      })
      if (a.providerId && t0.some((n) => n.id === `prov:${a.providerId}`)) {
        eList.push({ from: `prov:${a.providerId}`, to: `agent:${a.id}`, kind: 'cognition' })
      }
      const permitted = a.authority?.connectors
      const commissionedCtxs = commissionedContextIdsByAgent.get(a.id)
      for (const ctx of contextSlice) {
        const explicitlyScoped =
          permitted !== undefined &&
          permitted.some((c) => c !== '*' && (c.toLowerCase() === ctx.label.toLowerCase() || c === ctx.id))
        const wiredViaCommission = commissionedCtxs?.has(ctx.id) === true
        if (explicitlyScoped || wiredViaCommission) {
          eList.push({ from: `ctx:${ctx.id}`, to: `agent:${a.id}`, kind: 'capability' })
        }
      }
    }

    // Tier 2: Wired Projects (commissioned or context-attached) & Active Routines
    const wiredProjects = projects.filter(
      (p) =>
        commissions.some((c) => c.projectId === p.id) || rel.contextsForProject(p.id).length > 0,
    )
    const candidateProjects = wiredProjects.length > 0 ? wiredProjects : projects.slice(0, 2)
    const shownProjects = expanded ? candidateProjects : candidateProjects.slice(0, 3)

    for (const p of shownProjects) {
      const pComms = commissions.filter((c) => c.projectId === p.id)
      const pContexts = rel.contextsForProject(p.id)
      const guardTag = p.guardianId ? ' · guarded' : ''
      t2.push({
        id: `proj:${p.id}`,
        tier: 2,
        kind: 'project',
        label: p.name,
        sublabel: `${pComms.length} agent${pComms.length === 1 ? '' : 's'} · ${pContexts.length} ctx${guardTag}`,
        statusTone: p.guardianId ? 'ok' : 'muted',
        onOpen: () => rel.navigate('projects', p.id),
      })
      for (const c of pComms) {
        if (t1.some((n) => n.id === `agent:${c.agentId}`)) {
          eList.push({
            from: `agent:${c.agentId}`,
            to: `proj:${p.id}`,
            kind: 'commission',
          })
        }
      }
    }

    const scheduleSlice = expanded ? schedules : schedules.slice(0, 3)
    for (const s of scheduleSlice) {
      const resolvedAgentId = routineAgentSelection(agents, s.agentId).agentId
      const targetAgent = t1.find((n) => n.id === `agent:${resolvedAgentId}`)
      t2.push({
        id: `sched:${s.id}`,
        tier: 2,
        kind: 'routine',
        label: s.name,
        sublabel: `Routine · ${s.steps.length} steps · ${s.enabled ? s.cadence : 'paused'}`,
        statusTone: !s.enabled ? 'muted' : s.lastStatus === 'failed' ? 'warn' : 'ok',
        onOpen: () => rel.navigate('scheduled', s.id),
      })
      if (targetAgent) {
        eList.push({ from: targetAgent.id, to: `sched:${s.id}`, kind: 'routine' })
      }
    }

    const t0Total = providers.length + savedContexts.length
    const t1Total = agents.length
    const t2Total = candidateProjects.length + schedules.length
    const hidden =
      Math.max(0, t0Total - t0.length) +
      Math.max(0, t1Total - t1.length) +
      Math.max(0, t2Total - t2.length)

    // Transitive upstream + downstream reachability from hoveredId
    const connected = new Set<string>()
    if (hoveredId) {
      connected.add(hoveredId)
      let frontier = [hoveredId]
      while (frontier.length > 0) {
        const next: string[] = []
        for (const cur of frontier) {
          for (const edge of eList) {
            if (edge.to === cur && !connected.has(edge.from)) {
              connected.add(edge.from)
              next.push(edge.from)
            }
          }
        }
        frontier = next
      }
      frontier = [hoveredId]
      while (frontier.length > 0) {
        const next: string[] = []
        for (const cur of frontier) {
          for (const edge of eList) {
            if (edge.from === cur && !connected.has(edge.to)) {
              connected.add(edge.to)
              next.push(edge.to)
            }
          }
        }
        frontier = next
      }
    }

    return {
      tier0: t0,
      tier1: t1,
      tier2: t2,
      totals: { tier0: t0Total, tier1: t1Total, tier2: t2Total },
      hiddenTotal: hidden,
      edges: eList,
      connectedSet: connected,
    }
  }, [providers, savedContexts, mcpConnections, agents, commissions, schedules, projects, preferences.providerId, hoveredId, expanded, rel, onOpenAgentPage])

  const measureNodes = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const cRect = el.getBoundingClientRect()
    if (cRect.width === 0 || cRect.height === 0) return
    const nextBoxes = new Map<string, MeasuredBox>()
    for (const nodeEl of el.querySelectorAll<HTMLElement>('[data-topo-node]')) {
      const id = nodeEl.getAttribute('data-topo-node')
      if (!id) continue
      const r = nodeEl.getBoundingClientRect()
      nextBoxes.set(id, {
        left: r.left - cRect.left,
        right: r.right - cRect.left,
        centerY: r.top - cRect.top + r.height / 2,
      })
    }
    setGeom({
      width: Math.round(cRect.width),
      height: Math.round(cRect.height),
      boxes: nextBoxes,
    })
  }, [])

  useLayoutEffect(() => {
    if (mode !== 'wiring') return
    measureNodes()
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measureNodes())
    ro.observe(el)
    return () => ro.disconnect()
  }, [mode, tier0.length, tier1.length, tier2.length, measureNodes])

  if (providers.length === 0 && agents.length === 0) return null

  const iconFor = (kind: TopoNode['kind']) => {
    if (kind === 'relay') return <Radio size={12} className="shrink-0 text-co-strong" aria-hidden="true" />
    if (kind === 'provider') return <Cpu size={12} className="shrink-0 text-ok-text" aria-hidden="true" />
    if (kind === 'mcp') return <Server size={12} className="shrink-0 text-warn-text" aria-hidden="true" />
    if (kind === 'context') return <Plug size={12} className="shrink-0 text-ink-soft" aria-hidden="true" />
    if (kind === 'agent') return <Bot size={12} className="shrink-0 text-co-strong" aria-hidden="true" />
    if (kind === 'routine') return <Layers size={12} className="shrink-0 text-ink-soft" aria-hidden="true" />
    return <FolderKanban size={12} className="shrink-0 text-ok-text" aria-hidden="true" />
  }

  const dotClass = (tone: TopoNode['statusTone']) =>
    tone === 'ok'
      ? 'bg-ok'
      : tone === 'co'
        ? 'bg-co'
        : tone === 'warn'
          ? 'bg-warn'
          : 'bg-line-strong'

  const renderNodeCard = (node: TopoNode) => {
    const dimmed = hoveredId !== null && !connectedSet.has(node.id)
    const active = hoveredId === node.id || (hoveredId !== null && connectedSet.has(node.id))
    return (
      <button
        key={node.id}
        type="button"
        data-topo-node={node.id}
        title={`${node.label} — ${node.sublabel}`}
        onClick={node.onOpen}
        onMouseEnter={() => setHoveredId(node.id)}
        onMouseLeave={() => setHoveredId(null)}
        onFocus={() => setHoveredId(node.id)}
        onBlur={() => setHoveredId(null)}
        className={`flex w-full items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left transition ${
          active
            ? 'border-co bg-co-tint/45 text-ink'
            : 'border-line bg-panel/45 text-ink hover:border-line-strong'
        } ${dimmed ? 'opacity-35' : 'opacity-100'}`}
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass(node.statusTone)}`} aria-hidden="true" />
        {iconFor(node.kind)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium text-ink">{node.label}</span>
          <span className="block truncate text-[10px] text-ink-faint">{node.sublabel}</span>
        </span>
      </button>
    )
  }

  // Matrix projects: prioritize commissioned projects, cap at 3 columns so narrow/reading panes never clip
  const commByPair = new Map<string, Commission>()
  for (const c of commissions) commByPair.set(`${c.agentId}::${c.projectId}`, c)
  const orderedMatrixProjects = [
    ...projects.filter((p) => commissions.some((c) => c.projectId === p.id)),
    ...projects.filter((p) => !commissions.some((c) => c.projectId === p.id)),
  ]
  const matrixProjects = orderedMatrixProjects.slice(0, 3)
  const shownMatrixAgents = expanded ? agents : agents.slice(0, 6)
  const hiddenMatrixAgents = Math.max(0, agents.length - shownMatrixAgents.length)
  const hiddenMatrixProjects = Math.max(0, orderedMatrixProjects.length - matrixProjects.length)
  const nodeById = new Map<string, TopoNode>([...tier0, ...tier1, ...tier2].map((n) => [n.id, n]))

  return (
    <section
      aria-label="Workspace resource wiring and commission map"
      data-workspace-topology
      className="@container mb-6 space-y-3 rounded-xl border border-line bg-surface p-3.5"
    >
      <div className="flex flex-col gap-2 border-b border-line/70 pb-2.5 @md:flex-row @md:items-center @md:justify-between">
        <div>
          <div className="text-[12px] font-semibold text-ink">
            {mode === 'wiring'
              ? 'Resource Wiring Topology (Substrates → Agents → Targets)'
              : 'Agent ──▸ Project Commission Matrix'}
          </div>
          <p className="text-[11px] text-ink-faint">
            {mode === 'wiring'
              ? 'Hover or focus any provider, session-relay, MCP server, agent, or project to trace its blast radius; click to open.'
              : 'Bipartite assignment of configured worker agents across projects, roles, and standing pools.'}
          </p>
        </div>

        <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-line bg-panel-2/70 p-0.5 text-[11px]">
          <button
            type="button"
            aria-pressed={mode === 'wiring'}
            onClick={() => setMode('wiring')}
            className={`inline-flex min-h-6 items-center rounded-md px-2.5 py-1 font-medium transition ${
              mode === 'wiring' ? 'bg-surface text-ink ring-1 ring-line-strong' : 'text-ink-soft hover:text-ink'
            }`}
          >
            Wiring DAG
          </button>
          <button
            type="button"
            aria-pressed={mode === 'matrix'}
            onClick={() => setMode('matrix')}
            className={`inline-flex min-h-6 items-center rounded-md px-2.5 py-1 font-medium transition ${
              mode === 'matrix' ? 'bg-surface text-ink ring-1 ring-line-strong' : 'text-ink-soft hover:text-ink'
            }`}
          >
            Commissions ({commissions.length})
          </button>
        </div>
      </div>

      {mode === 'wiring' ? (
        <>
          <div className="sr-only" data-workspace-topology-summary>
            {edges.length === 0 ? (
              <p>No active wiring edges between visible substrates, agents, and targets.</p>
            ) : (
              <>
                <p>Connected workspace topology edges ({edges.length}):</p>
                <ul>
                  {edges.map((edge, idx) => {
                    const fromNode = nodeById.get(edge.from)
                    const toNode = nodeById.get(edge.to)
                    if (!fromNode || !toNode) return null
                    const verb =
                      edge.kind === 'cognition'
                        ? 'powers agent'
                        : edge.kind === 'capability'
                          ? 'grants context capability to'
                          : edge.kind === 'commission'
                            ? 'is commissioned on project'
                            : 'runs routine'
                    return (
                      <li key={`sr-${edge.from}-${edge.to}-${idx}`}>
                        {`${fromNode.label} ${verb} ${toNode.label}`}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>

          <div ref={containerRef} className="relative">
            {geom.width > 0 && geom.height > 0 && (
              <svg
                aria-hidden="true"
                viewBox={`0 0 ${geom.width} ${geom.height}`}
                className="pointer-events-none absolute inset-0 hidden h-full w-full @md:block"
              >
                {edges.map((edge, idx) => {
                  const fromBox = geom.boxes.get(edge.from)
                  const toBox = geom.boxes.get(edge.to)
                  if (!fromBox || !toBox || toBox.left <= fromBox.right - 4) return null
                  const x1 = fromBox.right
                  const y1 = fromBox.centerY
                  const x2 = toBox.left
                  const y2 = toBox.centerY
                  const dx = Math.max(12, x2 - x1)
                  const pull = Math.max(16, Math.round(dx * 0.56))
                  const cx1 = x1 + pull
                  const cx2 = x2 - pull
                  const highlighted =
                    hoveredId !== null && connectedSet.has(edge.from) && connectedSet.has(edge.to)
                  const dimmed = hoveredId !== null && !highlighted
                  const strokeColor = highlighted ? 'var(--color-co)' : 'var(--color-ink-faint)'
                  return (
                    <g
                      key={`${edge.from}-${edge.to}-${idx}`}
                      opacity={dimmed ? 0.16 : highlighted ? 1 : 0.58}
                    >
                      <path
                        d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={highlighted ? 2.1 : 1.35}
                        strokeDasharray={edge.kind === 'capability' ? '4 2.5' : undefined}
                      />
                      <circle cx={x1} cy={y1} r={highlighted ? 2.2 : 1.6} fill={strokeColor} />
                      <circle cx={x2} cy={y2} r={highlighted ? 2.2 : 1.6} fill={strokeColor} />
                    </g>
                  )
                })}
              </svg>
            )}

            <div className="relative grid grid-cols-1 gap-3 @md:grid-cols-3 @md:gap-x-9 @xl:gap-x-12">
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                  <span>1. Models, Relays &amp; MCP</span>
                  <span>
                    {tier0.length < totals.tier0 ? `${tier0.length} of ${totals.tier0}` : tier0.length}
                  </span>
                </div>
                <div className="space-y-1.5">{tier0.map(renderNodeCard)}</div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                  <span>2. Configured Agents</span>
                  <span>
                    {tier1.length < totals.tier1 ? `${tier1.length} of ${totals.tier1}` : tier1.length}
                  </span>
                </div>
                <div className="space-y-1.5">{tier1.map(renderNodeCard)}</div>
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                  <span>3. Projects &amp; Routines</span>
                  <span>
                    {tier2.length < totals.tier2 ? `${tier2.length} of ${totals.tier2}` : tier2.length}
                  </span>
                </div>
                <div className="space-y-1.5">{tier2.map(renderNodeCard)}</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[11px] text-ink-faint">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-ok" aria-hidden="true" /> Endpoint / Guarded
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-co" aria-hidden="true" /> Session-Relay / Bound Agent
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" /> Local stdio OS / Attention
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              {(hiddenTotal > 0 || expanded) && (
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                  className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}
                >
                  {expanded ? 'Show compact' : `Show all (+${hiddenTotal})`}
                </button>
              )}
              <button type="button" onClick={() => rel.navigate('bridges')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
                Bridges ({bridges.length})
              </button>
              <button type="button" onClick={() => rel.navigate('models')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
                Models
              </button>
              <button type="button" onClick={() => rel.navigate('contexts')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
                Contexts
              </button>
              <button type="button" onClick={() => onOpenSubview('requests')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
                Cross-agent requests
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          {agents.length === 0 || matrixProjects.length === 0 ? (
            <p className="py-2 text-[12px] text-ink-faint">
              Create an agent and commission it onto a project to populate the matrix.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-line text-ink-faint">
                    <th className="w-1/4 py-1.5 pr-2 font-semibold">Agent</th>
                    {matrixProjects.map((p) => (
                      <th key={p.id} className="px-2 py-1.5 font-semibold">
                        <button
                          type="button"
                          onClick={() => rel.navigate('projects', p.id)}
                          title={p.name}
                          className={`inline-flex min-h-6 max-w-full items-center truncate text-left ${STANDING_DOOR_CLASS}`}
                        >
                          {p.name}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {shownMatrixAgents.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-2 font-medium text-ink">
                        <button
                          type="button"
                          onClick={() => onOpenAgentPage(a.id)}
                          className={`inline-flex min-h-6 max-w-full items-center gap-1 ${STANDING_DOOR_CLASS}`}
                        >
                          <span className="truncate">{a.label}</span>
                          <ArrowRight size={10} className="shrink-0" aria-hidden="true" />
                        </button>
                      </td>
                      {matrixProjects.map((p) => {
                        const comm = commByPair.get(`${a.id}::${p.id}`)
                        return (
                          <td key={p.id} className="px-2 py-2">
                            {comm ? (
                              <button
                                type="button"
                                onClick={() => rel.navigate('projects', p.id)}
                                className="inline-flex min-h-6 max-w-full flex-wrap items-center gap-1 rounded-md border border-ok/40 bg-ok-tint px-2 py-0.5 font-medium text-ok-text transition hover:border-ok"
                              >
                                <span className="truncate">{comm.role ?? 'writer'}</span>
                                {comm.standing && (
                                  <span className="font-mono text-[10px] opacity-80" title="Dev-simulated standing pool (MOCK-9)">
                                    · standing
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span className="font-mono text-ink-faint">—</span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[11px] text-ink-faint">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {(hiddenMatrixAgents > 0 || (expanded && agents.length > 6)) && (
                <button
                  type="button"
                  data-matrix-overflow-agents
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                  className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}
                >
                  {expanded
                    ? 'Show compact rows'
                    : `+${hiddenMatrixAgents} more agent${hiddenMatrixAgents === 1 ? '' : 's'}`}
                </button>
              )}
              {hiddenMatrixProjects > 0 && (
                <button
                  type="button"
                  data-matrix-overflow-projects
                  onClick={() => onOpenSubview('commissions')}
                  className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}
                >
                  {`+${hiddenMatrixProjects} more project${hiddenMatrixProjects === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
            <button type="button" onClick={() => onOpenSubview('commissions')} className={`ml-auto inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
              Manage all commissions →
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
