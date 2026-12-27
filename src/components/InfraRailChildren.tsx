import { Fragment, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { discussionTitle } from '../../contract/social.ts'
import {
  useAgents,
  useAgentToolCatalog,
  useBridges,
  useMyDiscussions,
  useProviders,
  useSystemPrompts,
} from '../api'
import { useAgentRequests } from '../api/agentRequestList.ts'
import { AGENT_SECTIONS, agentSectionForSubview, agentToolLabel } from '../lib/agentStructure'
import { bridgeCollectionSections, modelCollectionSections } from '../lib/collectionSections'
import type { PaneSeed } from '../lib/paneNav'
import { railFoldAffects, type RailFoldSignal } from '../lib/railSplit'
import { listBridges, listDiscussions, listProviders } from '../lib/sectionLists'
import { sidebarEntryClass } from '../lib/sidebar'
import { useSectionFilter } from '../lib/useSectionFilter'
import {
  NoRowsRow,
  RailEntryLead,
  RailTreeBranch,
  RailTreeNode,
  ShowAllRow,
  SubNavRow,
  cappedWithActive,
  railNodeKey,
  useRailRootAncestorKeys,
  useRailRootPathKeys,
  type CollectionSectionRowsProps,
  type InstanceChildProps,
  type InstanceRowsProps,
} from './SectionTreeChildren.tsx'

export function InfraAgentTreeChildren({
  activeSubview,
  activeSeed,
  onOpenSubview,
  onOpenDetail,
  foldSignal,
}: {
  activeSubview: string | null
  activeSeed?: PaneSeed | null
  onOpenSubview: (id: string) => void
  onOpenDetail: InstanceChildProps['onOpenDetail']
  foldSignal?: RailFoldSignal | null
}) {
  const agents = useAgents().data ?? []
  const prompts = useSystemPrompts().data ?? []
  const tools = useAgentToolCatalog().data?.entries ?? []
  const ownsOpenAgent = !!activeSeed?.agentId && agents.some((agent) => agent.id === activeSeed.agentId)
  const activeTop = activeSeed?.agentId
    ? ownsOpenAgent
      ? 'ready-agents'
      : 'discover'
    : activeSeed?.agentRequestId
      ? 'coordination'
      : activeSeed?.promptId || activeSeed?.toolId
        ? 'building-blocks'
        : agentSectionForSubview(activeSubview)?.id ?? null
  const initiallyOpen: string[] = AGENT_SECTIONS.flatMap((section) => {
    const open: string[] = section.id === activeTop ? [section.id] : []
    if (section.children.some((child) => child.id === activeSubview)) open.push(section.id)
    if (activeSeed?.promptId) open.push('prompts')
    if (activeSeed?.toolId) open.push('tools')
    return open
  })
  const [open, setOpen] = useState<Set<string>>(() => new Set(initiallyOpen))
  const forcedAncestors = useRailRootAncestorKeys()
  useEffect(() => {
    setOpen((current) => {
      const next = new Set(current)
      let changed = false
      for (const id of initiallyOpen) {
        if (!next.has(id)) {
          next.add(id)
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [activeTop, activeSubview, activeSeed?.promptId, activeSeed?.toolId, activeSeed?.agentRequestId])
  useEffect(() => {
    if (!foldSignal) return
    const nodes = [
      ...AGENT_SECTIONS.map((section) => ({
        id: section.id,
        key: railNodeKey('section', 'agents', 'section', section.id),
      })),
      {
        id: 'prompts',
        key: railNodeKey('section', 'agents', 'section', 'building-blocks', 'material', 'prompts'),
      },
      {
        id: 'tools',
        key: railNodeKey('section', 'agents', 'section', 'building-blocks', 'material', 'tools'),
      },
    ]
    setOpen((current) => {
      const next = new Set(current)
      for (const node of nodes) {
        if (!railFoldAffects(foldSignal, node.key)) continue
        foldSignal.expanded ? next.add(node.id) : next.delete(node.id)
      }
      return next
    })
  }, [foldSignal])
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  return (
    <>
      {AGENT_SECTIONS.map((section) => {
        const hasChildren = section.id === 'ready-agents' || section.children.length > 0
        const count =
          section.id === 'ready-agents'
            ? agents.length
            : section.id === 'building-blocks'
              ? prompts.length + tools.length
              : undefined
        const pageActive =
          (activeSubview === section.id && !activeSeed?.agentId && !activeSeed?.promptId && !activeSeed?.toolId) ||
          (section.id === 'discover' && !!activeSeed?.agentId && !ownsOpenAgent)
        const sectionKey = railNodeKey('section', 'agents', 'section', section.id)
        const expanded = open.has(section.id) || forcedAncestors.has(sectionKey)
        return (
          <RailTreeNode key={section.id} nodeKey={sectionKey}>
            <AgentStructureRow
              label={section.label}
              count={count}
              active={pageActive}
              expanded={expanded}
              hasChildren={hasChildren}
              onToggle={() => toggle(section.id)}
              onOpen={() => onOpenSubview(section.id)}
            />
            {hasChildren && expanded && (
              <RailTreeBranch data-agent-section={section.id}>
                {section.id === 'ready-agents' ? (
                  <AgentLeafList
                    nodeKeyFor={(id) => railNodeKey('section', 'agents', 'section', section.id, 'item', id)}
                    rows={agents.map((agent) => ({ id: agent.id, label: agent.label }))}
                    empty="No ready agents yet."
                    activeId={activeSeed?.agentId ?? null}
                    onOpen={(id) => onOpenDetail('agents', { agentId: id })}
                  />
                ) : section.id === 'building-blocks' ? (
                  <>
                    <AgentMaterialBranch
                      nodeKey={railNodeKey('section', 'agents', 'section', section.id, 'material', 'prompts')}
                      id="prompts"
                      label="Prompts"
                      count={prompts.length}
                      active={activeSubview === 'prompts' && !activeSeed?.promptId}
                      expanded={
                        open.has('prompts') ||
                        forcedAncestors.has(railNodeKey('section', 'agents', 'section', section.id, 'material', 'prompts'))
                      }
                      onToggle={() => toggle('prompts')}
                      onOpen={() => onOpenSubview('prompts')}
                    >
                      <AgentLeafList
                        nodeKeyFor={(id) =>
                          railNodeKey('section', 'agents', 'section', section.id, 'material', 'prompts', 'item', id)
                        }
                        rows={prompts.map((prompt) => ({ id: prompt.id, label: prompt.label }))}
                        empty="No prompts yet."
                        activeId={activeSeed?.promptId ?? null}
                        onOpen={(id) => onOpenDetail('agents', { promptId: id })}
                      />
                    </AgentMaterialBranch>
                    <AgentMaterialBranch
                      nodeKey={railNodeKey('section', 'agents', 'section', section.id, 'material', 'tools')}
                      id="tools"
                      label="Tools"
                      count={tools.length}
                      active={activeSubview === 'tools' && !activeSeed?.toolId}
                      expanded={
                        open.has('tools') ||
                        forcedAncestors.has(railNodeKey('section', 'agents', 'section', section.id, 'material', 'tools'))
                      }
                      onToggle={() => toggle('tools')}
                      onOpen={() => onOpenSubview('tools')}
                    >
                      <AgentLeafList
                        nodeKeyFor={(id) =>
                          railNodeKey('section', 'agents', 'section', section.id, 'material', 'tools', 'item', id)
                        }
                        rows={tools.map((tool) => ({ id: tool.name, label: agentToolLabel(tool.name) }))}
                        empty="No tools available."
                        activeId={activeSeed?.toolId ?? null}
                        onOpen={(id) => onOpenDetail('agents', { toolId: id })}
                      />
                    </AgentMaterialBranch>
                  </>
                ) : section.id === 'coordination' ? (
                  section.children.map((child) =>
                    child.id === 'requests' ? (
                      <Fragment key={child.id}>
                        <SubNavRow
                          nodeKey={railNodeKey('section', 'agents', 'section', section.id, 'subview', child.id)}
                          label={child.label}
                          kind="view"
                          active={activeSubview === child.id && !activeSeed?.agentRequestId}
                          onClick={() => onOpenSubview(child.id)}
                        />
                        <AgentRequestsRail
                          activeId={activeSeed?.agentRequestId ?? null}
                          onOpen={(id) => onOpenDetail('agents', { agentRequestId: id })}
                        />
                      </Fragment>
                    ) : (
                      <SubNavRow
                        key={child.id}
                        nodeKey={railNodeKey('section', 'agents', 'section', section.id, 'subview', child.id)}
                        label={child.label}
                        kind="view"
                        active={activeSubview === child.id}
                        onClick={() => onOpenSubview(child.id)}
                      />
                    ),
                  )
                ) : null}
              </RailTreeBranch>
            )}
          </RailTreeNode>
        )
      })}
    </>
  )
}

function AgentRequestsRail({ activeId, onOpen }: {
  activeId: string | null
  onOpen: (id: string) => void
}) {
  const query = useAgentRequests()
  const rows = query.data ?? []
  if (query.status === 'loading' && !query.data) return <NoRowsRow>Loading requests…</NoRowsRow>
  if (query.status === 'error' && !query.data) return <NoRowsRow>Requests unavailable.</NoRowsRow>
  if (rows.length === 0) return <NoRowsRow>No Agent requests yet.</NoRowsRow>
  return (
    <RailTreeBranch data-agent-material="requests">
      {rows.map((row) => {
        const nodeKey = railNodeKey('section', 'agents', 'section', 'coordination', 'subview', 'requests', 'item', row.id)
        return (
          <SubNavRow
            key={row.id}
            nodeKey={nodeKey}
            label={row.task || 'Agent request'}
            title={row.task || 'Agent request'}
            active={activeId === row.id}
            onClick={() => onOpen(row.id)}
          />
        )
      })}
    </RailTreeBranch>
  )
}

function AgentStructureRow({
  label,
  count,
  active,
  expanded,
  hasChildren,
  onToggle,
  onOpen,
}: {
  label: string
  count?: number
  active: boolean
  expanded: boolean
  hasChildren: boolean
  onToggle: () => void
  onOpen: () => void
}) {
  return (
    <div data-rail-node-row data-rail-entry-kind="group" className={sidebarEntryClass('group', active)}>
      {hasChildren ? <RailEntryLead label={label} expanded={expanded} onToggle={onToggle} /> : <RailEntryLead />}
      <button data-rail-entry onClick={onOpen} aria-current={active ? 'page' : undefined} className="min-w-0 flex-1 truncate text-left">
        {label}
      </button>
      {count !== undefined && <span className="shrink-0 text-[10px] font-normal text-ink-faint">{count}</span>}
    </div>
  )
}

function AgentMaterialBranch({ nodeKey, id, label, count, active, expanded, onToggle, onOpen, children }: {
  nodeKey: string
  id: string
  label: string
  count: number
  active: boolean
  expanded: boolean
  onToggle: () => void
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <RailTreeNode nodeKey={nodeKey}>
      <AgentStructureRow label={label} count={count} active={active} expanded={expanded} hasChildren={count > 0} onToggle={onToggle} onOpen={onOpen} />
      {count > 0 && expanded && <RailTreeBranch data-agent-material={id}>{children}</RailTreeBranch>}
    </RailTreeNode>
  )
}

function AgentLeafList({ rows, empty, activeId, onOpen, nodeKeyFor }: {
  rows: { id: string; label: string }[]
  empty: string
  activeId: string | null
  onOpen: (id: string) => void
  nodeKeyFor: (id: string) => string
}) {
  const [showAll, setShowAll] = useState(false)
  const rootPath = useRailRootPathKeys()
  if (rows.length === 0) return <NoRowsRow>{empty}</NoRowsRow>
  const visible = cappedWithActive(
    rows,
    showAll,
    (row) => row.id === activeId || rootPath.has(nodeKeyFor(row.id)),
  )
  const hidden = rows.length - visible.length
  return (
    <>
      {visible.map((row) => (
        <SubNavRow nodeKey={nodeKeyFor(row.id)} key={row.id} label={row.label} title={row.label} active={activeId === row.id} onClick={() => onOpen(row.id)} />
      ))}
      {(showAll || hidden > 0) && <ShowAllRow hidden={hidden} open={showAll} onToggle={() => setShowAll((value) => !value)} />}
    </>
  )
}

export function InfraProviderChildren({
  renderRows: Rows,
  foldSignal,
  ...props
}: InstanceChildProps & {
  foldSignal?: RailFoldSignal | null
  renderRows: ComponentType<CollectionSectionRowsProps>
}) {
  const [filter] = useSectionFilter('models')
  const rows = listProviders(useProviders().data ?? [], filter)
  const groups = modelCollectionSections(rows).map((group) => ({
    ...group,
    items: group.items.map((provider) => ({
      id: provider.id,
      label: provider.label,
      seed: { providerId: provider.id },
    })),
  }))
  return (
    <Rows
      section="models"
      groups={groups}
      empty="No providers here yet."
      foldSignal={foldSignal}
      {...props}
    />
  )
}

export function InfraBridgeChildren({
  renderRows: Rows,
  foldSignal,
  ...props
}: InstanceChildProps & {
  foldSignal?: RailFoldSignal | null
  renderRows: ComponentType<CollectionSectionRowsProps>
}) {
  const [filter] = useSectionFilter('bridges')
  const rows = listBridges(useBridges().data ?? [], filter)
  const groups = bridgeCollectionSections(rows).map((group) => ({
    ...group,
    items: group.items.map((bridge) => ({
      id: bridge.id,
      label: bridge.label,
      seed: { bridgeId: bridge.id },
    })),
  }))
  return (
    <Rows
      section="bridges"
      groups={groups}
      empty="No bridges here yet."
      foldSignal={foldSignal}
      {...props}
    />
  )
}

export function InfraDiscussionChildren({
  renderRows: Rows,
  ...props
}: InstanceChildProps & {
  renderRows: ComponentType<InstanceRowsProps>
}) {
  const [filter] = useSectionFilter('discussions')
  const rows = listDiscussions(useMyDiscussions().data ?? [], filter)
  return (
    <Rows
      section="discussions"
      rows={rows.map((d) => ({ id: d.id, label: discussionTitle(d.posts[0]?.body, 60) }))}
      empty="No threads here yet."
      {...props}
    />
  )
}
