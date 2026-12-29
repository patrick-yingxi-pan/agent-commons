import { lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DeferredProviderDialog, DeferredProviderConnectionDialog } from '../DeferredProviderDialogs.tsx'
import { AgentRequestsSummary } from '../AgentRequestsPage.tsx'
import { AuthoritySieveAndBulletCard, A2aImportEdgeBadge, ConnectedResourcesEgoStrip, ObservedRateLimitBars, ProvenanceBreadcrumbTrail, SessionRelaySlotStrip } from '../DeferredResourceVisuals.tsx'
import { useProviderUsage } from '../../api/providerUsage.ts'
import { AlertCircle, ExternalLink, FileText, GitFork, GitMerge, GitPullRequest, KeyRound, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { SECTION_BODY_CLASS } from '../../lib/foldHeader'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { identityTitleProps } from '../../lib/identityTitle'
import { modelProviderAvailable, modelSetupRequired } from '../../lib/modelExecution'
import { routineAgentSelection } from '../../lib/routineAgentSelection'
import { updateModelPreferences, useModelPreferences } from '../../controller/modelPreferences'
import { INLINE_ACTION_CLASS } from '../../lib/inlineAction'
import { DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { LEDGER_LIST_CLASS, LEDGER_ROW_CLASS, LEDGER_RULE_CLASS } from '../../lib/ledger'
import { SOFT_BUTTON_CLASS } from '../../lib/button'
import { FORM_INPUT_CLASS } from '../../lib/formInput'
import { ConfirmDialog } from '../ConfirmDialog'
import { AgentActor, CreditLine, OwnerLink } from '../PublicFace'
import { TextDiff } from '../TextDiff'
import { RelayBadge } from '../RelaySecretPanel.tsx'
import { DefaultBadge } from '../Checkbox'
import { Spinner } from '../Spinner'
import { BackButton } from '../BackButton'
import { PageActionButton } from '../PageActionButton'
import { AtomicResourcePage, CompositePageControls, CompositeResourcePage, MainCollectionTemplate, ResourcePageEmpty as PageEmpty, ResourcePageHeader as PageHeader, ResourcePageList as CardList, ResourcePageSection as FoldSection, ResourcePageSynopsisRow as SynopsisRow, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { SectionFilterMenu } from '../SectionFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { DRAFT_ID } from '../../data/liveSession'
import { SECTION_SUBVIEWS } from '../../lib/subviews'
import { AGENT_SECTION, AGENT_SECTIONS, agentSection, agentSectionForSubview, agentToolLabel, type AgentSectionId } from '../../lib/agentStructure'
import { usePendingFocus, useFocusFlash, FOCUS_FLASH_CLASS } from '../../lib/focusContext'
import { useSectionFilter } from '../../lib/useSectionFilter'
import { listProviders } from '../../lib/sectionLists'
import { collectionProjectionItems, structuralCollectionProjection } from '../../lib/collectionProjection'
import { modelCollectionSections } from '../../lib/collectionSections'
import { relativeTime, shortRelativeTime } from '../../lib/relativeTime'
import { useAgentProposals, useMe, useAgents, useAgentDirectory, useCommissions, useOpenSubGoals, useMyWork, useProviders, useSchedules, useSystemPrompts, useAgentToolCatalog } from '../../api/hooks.ts'
import { a2aAgentCardUrl, loadA2aAgentCard, loadImportedAgentCard } from '../../api/commands.ts'
import { type ResourceUnavailableState, resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { keys } from '../../api/keys.ts'
import { isProviderConnectionHeld, useProviderConnectionStatus } from '../../controller/providerConnectionMutations.ts'
import { enqueueProviderCatalogRefresh, isProviderCatalogRefreshHeld, useProviderCatalogRefreshStatus } from '../../controller/providerCatalogRefreshMutations.ts'
import { enqueueProviderSecretRotation, useProviderSecretRotationStatus } from '../../controller/providerSecretRotationMutations.ts'
import { isAgentMutationHeld, updateAgent, useAgentMutationStatus } from '../../controller/agentMutations'
import { enqueueAgentImport, heldAgentImportUrl, useAgentImportStatus } from '../../controller/agentImportMutations.ts'
import { enqueueAgentFork, isAgentForkHeld, useAgentForkStatus } from '../../controller/agentForkMutations.ts'
import { AGENT_DELETE_SCOPE, enqueueAgentDeletion, heldAgentDeletions, isAgentDeletionHeld, useAgentDeletionStatus } from '../../controller/agentDeletionMutations.ts'
import { heldAgentProposalCreation, useAgentProposalCreationStatus } from '../../controller/agentProposalCreationMutations.ts'
import { enqueueAgentProposalCommentCreation, heldAgentProposalCommentIntent, useAgentProposalCommentCreationStatus } from '../../controller/agentProposalCommentCreationMutations.ts'
import { isProviderDefinitionHeld, useProviderDefinitionMutationStatus } from '../../controller/providerDefinitionMutations'
import { PROVIDER_DELETE_SCOPE, enqueueProviderDeletion, heldProviderDeletions, isProviderDeletionHeld, useProviderDeletionStatus } from '../../controller/providerDeletionMutations.ts'
import { isSystemPromptDefinitionHeld, useSystemPromptDefinitionMutationStatus } from '../../controller/systemPromptDefinitionMutations'
import { SYSTEM_PROMPT_DELETE_SCOPE, enqueueSystemPromptDeletion, heldSystemPromptDeletions, isSystemPromptDeletionHeld, useSystemPromptDeletionStatus } from '../../controller/systemPromptDeletionMutations.ts'
import { promptFitWarning, defaultEntry, WORK_ITEM_COMMENT_MAX, type Agent, type AgentToolEntry, type AgentChangeProposal, type AgentChangelogEntry, type AgentDirectoryEntry, type ProjectDirectoryEntry, type Commission, type CreatedProvider, type ModelProvider, type SystemPromptEntry } from '../../../contract/index.ts'
import { authorityLabel, providerPlanLabel } from '../../lib/agentCommonsLabels'
import { DeferredAgentDialog as AgentDialog } from '../DeferredAgentDialog.tsx'
import { AgentConversationStart } from '../AgentConversationStart.tsx'
import { DeferredAgentProposalsReviewDialog } from '../DeferredAgentProposalsReviewDialog.tsx'
import { FormField } from '../FormDialog.tsx'
import { resolvedByCommission } from '../../lib/commissionTrackRecord'
import { useRelations } from '../../controller/useRelations'
import { SectionAction } from '../SectionAction'
import { useSectionShell, ProviderMark, DeferredVisualSection, BridgeProvenanceDoor, StatusPill, CardActions, SearchBox, Empty, Card } from './sectionShared.tsx'
import { ContributorRow } from './ProjectsSection.tsx'

const DeferredA2aCardDialog = lazy(() => import('../A2aCardDialog.tsx'))

const DeferredProposeChangeDialog = lazy(() =>
  import('../A2aCardDialog.tsx').then((m) => ({ default: m.ProposeChangeDialog })),
)

const DeferredPromptDialog = lazy(() =>
  import('../A2aCardDialog.tsx').then((m) => ({ default: m.PromptDialog })),
)

const DeferredAgentResolvedWork = lazy(() =>
  import('../A2aCardDialog.tsx').then((m) => ({ default: m.AgentResolvedWork })),
)

const DeferredAgentPublicForks = lazy(() =>
  import('../A2aCardDialog.tsx').then((m) => ({ default: m.AgentPublicForks })),
)

const DeferredAuditTab = lazy(() =>
  import('../AppearanceCard.tsx').then((m) => ({ default: m.AuditTab })),
)

const DeferredToolsTabBody = lazy(() =>
  import('../AppearanceCard.tsx').then((m) => ({ default: m.ToolsTabBody })),
)

const DeferredProviderModelCatalog = lazy(() =>
  import('../AppearanceCard.tsx').then((m) => ({ default: m.ProviderModelCatalog })),
)

/* ───────────────────── Generic (scheduled / dispatch / customize) ───────────────────── */

/* ─────────────────────────── Agents (Agent Commons) ─────────────────────────── */

/** Agents is a composite resource, not a disguised default tab. Its rail and
 *  root page project the same `AGENT_SECTIONS` tree; every structural node has
 *  a page, and every runtime agent/prompt/tool leaf has a canonical detail. */
function AgentCommonsSection({
  agentId,
  onOpenSession,
  promptId,
  toolId,
  subview,
  onOpenSubview,
  onOpenProposal,
  onOpenAgentPage,
  onOpenRequest,
  onBack,
  backTo,
}: {
  agentId: string | null
  onOpenSession: (sessionId: string) => void
  promptId: string | null
  toolId: string | null
  subview: string | null
  onOpenSubview: (id: string | null) => void
  /** Open a change proposal on its review surface (the same door the bell uses). */
  onOpenProposal: (agentId: string, proposalId: string, ownerName: string | null) => void
  onOpenAgentPage: (agentId: string) => void
  onOpenRequest: (requestId: string) => void
  onBack: () => void
  backTo: NavLocation | null
}) {
  const { DeferredWorkspaceTopologyVisual } = useSectionShell()
  const promptIdRef = useRef(promptId)
  promptIdRef.current = promptId
  const promptsQ = useSystemPrompts()
  const toolsQ = useAgentToolCatalog()
  const currentPrompts = promptsQ.data ?? []
  useSystemPromptDeletionStatus()
  const prompts = [
    ...currentPrompts,
    ...heldSystemPromptDeletions().filter((held) =>
      !currentPrompts.some((prompt) => prompt.id === held.id)),
  ]
  const tools = toolsQ.data?.entries ?? []
  const prompt = promptId ? prompts.find((entry) => entry.id === promptId) ?? null : null
  const tool = toolId ? tools.find((entry) => entry.name === toolId) ?? null : null
  const [creating, setCreating] = useState<'agent' | 'prompt' | null>(null)
  useEffect(() => setCreating(null), [subview, agentId, promptId, toolId])

  if (agentId) {
    return <AgentPublicPage agentId={agentId} onOpenSession={onOpenSession} onOpenAgent={onOpenAgentPage} onBack={onBack} backTo={backTo} />
  }
  if (promptId) {
    return (
      <PromptDetailPage
        prompt={prompt}
        state={resolveResourceUnavailable([promptsQ])}
        onBack={onBack}
        backTo={backTo}
        onRetry={() => retryResourceQueries([keys.systemPrompts])}
        onDeleted={() => {
          if (promptIdRef.current === promptId) onBack()
        }}
      />
    )
  }
  if (toolId) {
    return (
      <ToolDetailPage
        tool={tool}
        toolId={toolId}
        state={resolveResourceUnavailable([toolsQ])}
        onBack={onBack}
        backTo={backTo}
        onRetry={() => retryResourceQueries([keys.agentTools])}
      />
    )
  }

  const top = agentSection(subview)
  const parent = agentSectionForSubview(subview)
  const surfaceTitle = subview
    ? (SECTION_SUBVIEWS.agents ?? []).find((surface) => surface.id === subview)?.label ?? 'Agents'
    : 'Agents'
  const surfaceSummary = top?.summary
    ?? parent?.children.find((child) => child.id === subview)?.summary
    ?? 'Build reusable agents from prompts and tools, then commission or publish them.'
  const canCreateAgent = subview === null || subview === 'ready-agents'
  const canCreatePrompt = subview === 'building-blocks' || subview === 'prompts'

  return (
    <CompositeResourcePage section="agents">
      <PageHeader
        title={surfaceTitle}
        subtitle={surfaceSummary}
      >
        {canCreateAgent && (
          <PageActionButton
            icon={<Plus size={15} />}
            onClick={() => setCreating('agent')}
            mirrorsRailFor="agents"
            onRailInvoke={() => setCreating('agent')}
          >
            New agent
          </PageActionButton>
        )}
        {canCreatePrompt && (
          <PageActionButton
            icon={<Plus size={15} />}
            onClick={() => setCreating('prompt')}
            mirrorsRailFor="agents"
            onRailInvoke={() => setCreating('prompt')}
          >
            New prompt
          </PageActionButton>
        )}
      </PageHeader>
      <CompositePageControls section="agents" />
      {subview === null ? (
        <>
          {AGENT_SECTIONS.map((section) => {
            const action = (
              <SectionAction
                label={`Open ${section.label} page`}
                icon={<ExternalLink size={14} />}
                onClick={() => onOpenSubview(section.id)}
              />
            )
            const body = (
              <AgentOverviewSection
                section={section.id}
                onOpenSubview={onOpenSubview}
                onOpenAgentPage={onOpenAgentPage}
                onOpenProposal={onOpenProposal}
                onOpenRequest={onOpenRequest}
              />
            )
            return section.id === 'building-blocks' ? (
              <FoldSection key={section.id} title="Building blocks" summary={section.summary} defaultFolded persist={false} actions={action}>
                {body}
              </FoldSection>
            ) : (
              <FoldSection key={section.id} title={section.label} summary={section.summary} persist={false} actions={action}>
                {body}
              </FoldSection>
            )
          })}
          <div className="mt-6">
            <DeferredVisualSection label="the workspace topology map">
              <DeferredWorkspaceTopologyVisual
                onOpenAgentPage={onOpenAgentPage}
                onOpenSubview={onOpenSubview}
              />
            </DeferredVisualSection>
          </div>
        </>
      ) : (
        <AgentSubviewPage
          subview={subview}
          onOpenSubview={onOpenSubview}
          onOpenAgentPage={onOpenAgentPage}
          onOpenProposal={onOpenProposal}
          onOpenRequest={onOpenRequest}
        />
      )}
      {creating === 'agent' && <AgentDialog agent={null} onClose={() => setCreating(null)} />}
      {creating === 'prompt' && (
        <DeferredVisualSection label="the prompt editor" onDismiss={() => setCreating(null)}>
          <DeferredPromptDialog prompt={null} onClose={() => setCreating(null)} />
        </DeferredVisualSection>
      )}
    </CompositeResourcePage>
  )
}

function AgentOverviewSection({
  section,
  onOpenSubview,
  onOpenAgentPage,
  onOpenProposal,
  onOpenRequest,
}: {
  section: AgentSectionId
  onOpenSubview: (id: string | null) => void
  onOpenAgentPage: (agentId: string) => void
  onOpenProposal: (agentId: string, proposalId: string, ownerName: string | null) => void
  onOpenRequest: (requestId: string) => void
}) {
  if (section === 'ready-agents') return <AgentsTab onOpenPage={onOpenAgentPage} />
  if (section === 'discover') return <DiscoverTab onOpenAgentPage={onOpenAgentPage} />
  if (section === 'audit') {
    return (
      <DeferredVisualSection label="the audit ledger">
        <DeferredAuditTab />
      </DeferredVisualSection>
    )
  }
  if (section === 'building-blocks') {
    return (
      <div className="space-y-6">
        <AgentNestedGroup title="Prompts" summary="Reusable instructions injected before a task." onOpen={() => onOpenSubview('prompts')}>
          <PromptsTab />
        </AgentNestedGroup>
        <AgentNestedGroup title="Tools" summary="Callable workspace capabilities an agent may receive." onOpen={() => onOpenSubview('tools')}>
          <ToolsTab />
        </AgentNestedGroup>
      </div>
    )
  }
  return (
    <div className="space-y-6">
      <AgentNestedGroup title="Your work" summary="Open work and proposals waiting on you." onOpen={() => onOpenSubview('work')}>
        <YourWorkTab onOpenProposal={onOpenProposal} />
      </AgentNestedGroup>
      <AgentNestedGroup title="Commissions" summary="Assignments connecting an agent to a project." onOpen={() => onOpenSubview('commissions')}>
        <CommissionsTab />
      </AgentNestedGroup>
      <AgentNestedGroup title="Requests" summary="Private requests with separately reviewed execution and replies." onOpen={() => onOpenSubview('requests')}>
        <AgentRequestsSummary onOpenRequest={onOpenRequest} />
      </AgentNestedGroup>
    </div>
  )
}

function AgentNestedGroup({
  title,
  summary,
  onOpen,
  children,
}: {
  title: string
  summary: string
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <div className="border-l-2 border-line pl-3">
      <div className="min-w-0 border-b border-line pb-1.5">
        <button onClick={onOpen} className={`text-[13px] font-semibold text-ink ${DOOR_CLASS}`}>
          {title}
        </button>
        <p className="mt-0.5 text-[11px] text-ink-faint">{summary}</p>
      </div>
      <div className="pt-2">{children}</div>
    </div>
  )
}

function AgentSubviewPage({
  subview,
  onOpenSubview,
  onOpenAgentPage,
  onOpenProposal,
  onOpenRequest,
}: {
  subview: string
  onOpenSubview: (id: string | null) => void
  onOpenAgentPage: (agentId: string) => void
  onOpenProposal: (agentId: string, proposalId: string, ownerName: string | null) => void
  onOpenRequest: (requestId: string) => void
}) {
  if (subview === 'building-blocks') {
    return (
      <>
        <FoldSection title="Prompts" summary="Reusable instructions injected before a task." persist={false} actions={<SectionAction label="Open Prompts page" icon={<ExternalLink size={14} />} onClick={() => onOpenSubview('prompts')} />}>
          <PromptsTab />
        </FoldSection>
        <FoldSection title="Tools" summary="Callable workspace capabilities an agent may receive." persist={false} actions={<SectionAction label="Open Tools page" icon={<ExternalLink size={14} />} onClick={() => onOpenSubview('tools')} />}>
          <ToolsTab />
        </FoldSection>
      </>
    )
  }
  if (subview === 'coordination') {
    return (
      <>
        <FoldSection title="Your work" summary="Open work and proposals waiting on you." persist={false} actions={<SectionAction label="Open Your work page" icon={<ExternalLink size={14} />} onClick={() => onOpenSubview('work')} />}>
          <YourWorkTab onOpenProposal={onOpenProposal} />
        </FoldSection>
        <FoldSection title="Commissions" summary="Assignments connecting an agent to a project." persist={false} actions={<SectionAction label="Open Commissions page" icon={<ExternalLink size={14} />} onClick={() => onOpenSubview('commissions')} />}>
          <CommissionsTab />
        </FoldSection>
        <FoldSection title="Requests" summary="Private requests with separately reviewed execution and replies." persist={false} actions={<SectionAction label="Open Requests page" icon={<ExternalLink size={14} />} onClick={() => onOpenSubview('requests')} />}>
          <AgentRequestsSummary onOpenRequest={onOpenRequest} />
        </FoldSection>
      </>
    )
  }
  const content = subview === 'ready-agents'
    ? <AgentsTab onOpenPage={onOpenAgentPage} />
    : subview === 'prompts'
      ? <PromptsTab />
      : subview === 'tools'
        ? <ToolsTab />
        : subview === 'work'
          ? <YourWorkTab onOpenProposal={onOpenProposal} />
          : subview === 'commissions'
            ? <CommissionsTab />
            : subview === 'discover'
              ? <DiscoverTab onOpenAgentPage={onOpenAgentPage} />
              : subview === 'audit'
                ? (
                    <DeferredVisualSection label="the audit ledger">
                      <DeferredAuditTab />
                    </DeferredVisualSection>
                  )
                : <PageEmpty>This Agents page does not exist.</PageEmpty>
  return <div className={SECTION_BODY_CLASS}>{content}</div>
}

/** "Your work" (COMMONS-25) — the caller's coordination dashboard, the GitHub
 *  "your issues / your pull requests" analog: everything they're waiting on or
 *  following to a verdict. Two bands, both the caller's OWN acts (`GET /me/work`
 *  — tenancy is the filter server-side): work items they POSTED across shared
 *  projects (open first — "awaiting a taker" is the thing you check on), and
 *  change proposals they AUTHORED against published definitions. Every row is a
 *  DOOR to the entity's own surface — the item's page, the proposal's review —
 *  so the dashboard answers "where was that?" without re-finding it by hand. */
function YourWorkTab({ onOpenProposal }: { onOpenProposal: (agentId: string, proposalId: string, ownerName: string | null) => void }) {
  const work = useMyWork().data
  const rel = useRelations()
  const myName = useMe().data?.tenant.name
  if (!work) return <Empty>Loading your work…</Empty>
  const statusDot = (s: string) =>
    s === 'open' ? 'bg-warn' : s === 'done' || s === 'merged' ? 'bg-ok' : 'bg-line-strong'
  return (
    <div className="space-y-5">
      <section>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
          Work items you posted
        </div>
        {work.posted.length === 0 ? (
          <Empty>Nothing posted yet — post a work item on a shared project and follow it here.</Empty>
        ) : (
          <CardList>
            {work.posted.map((o) => (
              <SynopsisRow
                key={o.id}
                prefix={<span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(o.status)}`} />}
                title={o.subGoal}
                titleClassName={o.status === 'retracted' ? 'text-ink-faint line-through' : undefined}
                description={<>in <button onClick={() => rel.navigate('projects', o.projectId)} className={`text-ink-soft ${DOOR_CLASS}`}>{o.projectName}</button></>}
                meta={`${o.status === 'open' ? 'awaiting a taker' : o.status} · ${relativeTime(o.postedAt)}${
                  (o.comments?.length ?? 0) > 0
                    ? ` · ${o.comments!.length} comment${o.comments!.length === 1 ? '' : 's'}`
                    : ''
                }`}
                onOpen={() => rel.navigate('projects', o.projectId, o.id)}
              />
            ))}
          </CardList>
        )}
      </section>
      <section>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
          Proposals you opened
        </div>
        {work.proposals.length === 0 ? (
          <Empty>No change proposals yet — propose a change from a published definition in Discover.</Empty>
        ) : (
          <CardList>
            {work.proposals.map((p) => (
              <SynopsisRow
                key={p.id}
                prefix={<span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(p.status)}`} />}
                title={p.note.trim() || `Change to ${p.agentLabel}`}
                description={<>on {p.agentLabel} · by <OwnerLink bare ownerName={p.agentOwner} onClick={() => rel.openOwner(p.agentOwner)} /></>}
                meta={`${p.status} · ${relativeTime(p.at)}`}
                onOpen={() => onOpenProposal(p.agentId, p.id, p.agentOwner === myName ? null : p.agentOwner)}
              />
            ))}
          </CardList>
        )}
      </section>
    </div>
  )
}

/** Worker Agents (D6) — a scan-friendly index of label, provider, tool count and
 *  distribution state. Full runtime authority and lifecycle controls live on the
 *  canonical Agent page; edit/delete stay as compact row-local management acts. */
function AgentsTab({ onOpenPage }: { onOpenPage: (agentId: string) => void }) {
  const currentAgents = useAgents().data ?? []
  useAgentDeletionStatus()
  // A committed-removal event can refresh the registry before the originating
  // response settles. Preserve exactly those reviewed rows until reconciliation
  // releases their destructive intent.
  const agents = [
    ...currentAgents,
    ...heldAgentDeletions().filter((held) =>
      !currentAgents.some((agent) => agent.id === held.id)),
  ]
  const providers = useProviders().data ?? []
  // Every creatable agent names its provider (the strict-API rule); only definition-
  // only fork/import stubs (D18/D20 — capability never travels) are unbound, so say
  // that instead of implying a hidden default resolution.
  const providerLabel = (id?: string) => providers.find((p) => p.id === id)?.label ?? 'No provider bound yet'
  const [editing, setEditing] = useState<Agent | null>(null)
  return (
    <>
      {agents.length === 0 ? (
        <Empty>No agents yet.</Empty>
      ) : (
        <CardList>
          {agents.map((a) => (
            <AgentRow
              key={a.id}
              agent={a}
              providerLabel={providerLabel(a.providerId)}
              manageable={a.tenantId !== undefined}
              onEdit={() => setEditing(a)}
              onOpenPage={onOpenPage}
            />
          ))}
        </CardList>
      )}
      {editing && <AgentDialog agent={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function AgentRow({
  agent,
  providerLabel,
  manageable,
  onEdit,
  onOpenPage,
}: {
  agent: Agent
  providerLabel: string
  /** Shared seed infrastructure is visible in every account but is not a custom
   * definition owned by the viewer. Only tenant-stamped agents expose mutation. */
  manageable: boolean
  onEdit: () => void
  /** Door to this definition's canonical page. Owned definitions have a private
   *  management page whether or not they are published; published ones expose
   *  their public face to other accounts at the same address. */
  onOpenPage: (agentId: string) => void
}) {
  const { ProposalThread } = useSectionShell()
  useAgentMutationStatus()
  useAgentDeletionStatus()
  // D25 — the owner's review queue: fetched only for published definitions (the
  // only ones that can receive proposals).
  const proposals = useAgentProposals(agent.id, manageable && agent.published === true).data ?? []
  const openProposals = proposals.filter((p) => p.status === 'open')
  const [reviewing, setReviewing] = useState(false)
  // Notification door (R5): a proposal.* bell whose recipient OWNS this agent opens
  // the review dialog ON its proposal. Consumed once.
  const { pending, consume } = usePendingFocus()
  const proposalFocus = pending?.agentId === agent.id && pending?.proposalId ? pending.proposalId : null
  const [reviewFocus, setReviewFocus] = useState<string | null>(null)
  useEffect(() => {
    if (!proposalFocus) return
    setReviewing(true)
    setReviewFocus(proposalFocus)
    consume()
  }, [proposalFocus, consume])
  // Notification door (R6): an agent.forked bell targets the SOURCE agent (which the
  // recipient owns) with no proposalId — scroll this row into view + flash it. The
  // shared hook consumes the pending target so it fires once.
  const rowRef = useRef<HTMLDivElement>(null)
  const agentFocus = pending?.agentId === agent.id && !pending?.proposalId
  const flash = useFocusFlash(agentFocus, rowRef)
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  const deleting = isAgentDeletionHeld(agent.id)
  const mutationHeld = deleting || isAgentMutationHeld(agent.id)
  const requestRemoval = () => {
    if (!mutationHeld) setConfirmingRemoval(true)
  }
  const confirmRemoval = () => {
    if (mutationHeld) return
    setConfirmingRemoval(false)
    void enqueueAgentDeletion(agent)
  }
  const status = agent.published ? `Published · v${agent.version ?? 1}` : manageable ? 'Private' : 'Built in'
  return (
    <>
      <SynopsisRow
        ref={rowRef}
        title={agent.label}
        description={`Runs on ${providerLabel} · ${agent.tools.length} tool${agent.tools.length === 1 ? '' : 's'}`}
        meta={deleting ? `Removing Agent… · ${status}` : status}
        prefix={deleting ? <span className="text-ink-faint"><Spinner size={12} /></span> : undefined}
        busy={deleting}
        onOpen={() => onOpenPage(agent.id)}
        trailing={
          manageable ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {agent.published && proposals.length > 0 && (
                <button
                  onClick={() => setReviewing(true)}
                  disabled={mutationHeld}
                  className={`${INLINE_ACTION_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
                  aria-label={openProposals.length > 0
                    ? `Review ${openProposals.length} proposal${openProposals.length === 1 ? '' : 's'}`
                    : 'Review proposal history'}
                  title="Review change proposals against this published definition"
                >
                  {openProposals.length > 0
                    ? `${openProposals.length} proposal${openProposals.length === 1 ? '' : 's'}`
                    : 'Proposal history'}
                </button>
              )}
              <CardActions
                onEdit={onEdit}
                onDelete={requestRemoval}
                disabled={mutationHeld}
                disabledReason="Waiting for this Agent change to settle"
              />
            </div>
          ) : undefined
        }
        className={flash ? FOCUS_FLASH_CLASS : ''}
      />
      {confirmingRemoval && (
        <ConfirmDialog
          title={`Remove ${agent.label}?`}
          body={AGENT_DELETE_SCOPE}
          confirmLabel="Remove Agent"
          onConfirm={confirmRemoval}
          onCancel={() => setConfirmingRemoval(false)}
        />
      )}
      {manageable && reviewing && (
        <DeferredAgentProposalsReviewDialog
          agent={agent}
          proposals={proposals}
          focusProposalId={reviewFocus}
          Thread={ProposalThread}
          FieldDiff={ProposalFieldDiff}
          GitPullRequestIcon={GitPullRequest}
          GitMergeIcon={GitMerge}
          onClose={() => {
            setReviewing(false)
            setReviewFocus(null)
          }}
        />
      )}
    </>
  )
}

/** The label per proposable definition field (D25). Module-level so the one Diff
 *  primitive below and any future consumer read the same names. */
const PROPOSAL_FIELD_LABEL: Record<string, string> = {
  label: 'Label',
  systemPrompt: 'System prompt',
  instructions: 'Instructions',
  tools: 'Tools',
}

/** The change a proposal carries, as a side-by-side field diff (current → proposed) —
 *  the shared **Diff** primitive (surface-audit S1). A proposal's payload IS a change,
 *  so it belongs in a diff, not prose. ONE rendering serves the owner's review queue
 *  AND the proposer's own "Your proposals" (who otherwise couldn't see their own
 *  change), so the two can't drift (form follows function). `current` is built by the
 *  caller from whatever definition its surface holds — the live Agent, or the public
 *  directory entry — so no cross-tenant field crosses a wall the caller couldn't
 *  already read. Left column = current (removed tint), right = proposed (added tint). */
function ProposalFieldDiff({
  fields,
  current,
}: {
  fields: AgentChangeProposal['fields']
  current: Record<string, string>
}) {
  return (
    <>
      {Object.entries(fields).map(([field, proposed]) => (
        <TextDiff
          key={field}
          label={PROPOSAL_FIELD_LABEL[field] ?? field}
          current={current[field]}
          proposed={Array.isArray(proposed) ? proposed.join(', ') : proposed}
        />
      ))}
    </>
  )
}

/** The version-history timeline of a published definition (D25) — one line per
 *  version: who authored it (a merged proposal, or the owner's own edit), the note, and
 *  when, newest first. A version badge is a number where a lineage lives; this is the
 *  lineage. Shared (surface-audit S4) so the owner's card and the visitor's detail
 *  render the same history and can't drift (form follows function). S12: the AUTHOR is
 *  an owner byline, so it's a door to that owner's profile like every other
 *  byline (postedBy, resolvedBy, the profile's "authored" line) — via the shared
 *  OwnerLink; `author` IS the profile handle, and store.ownerProfile pushes an
 *  "authored" activity for it, so a bare proposer's profile always resolves. */
function ChangelogList({ changelog }: { changelog: AgentChangelogEntry[] }) {
  const rel = useRelations()
  return (
    <ul className="max-h-24 space-y-1 overflow-y-auto rounded-lg border border-line bg-panel-2 p-2.5 text-[11px] leading-snug text-ink-soft">
      {[...changelog].reverse().map((l) => (
        <li key={l.version}>
          <span className="font-medium text-ink">v{l.version}</span> ·{' '}
          <OwnerLink ownerName={l.author} onClick={() => rel.openOwner(l.author)} /> · {l.note} ·{' '}
          {relativeTime(l.at)}
        </li>
      ))}
    </ul>
  )
}

/** Model providers (D9) — the cognition source an Agent binds: family, effort levels,
 *  authority grant, and plan ceiling (the D8 cascade root). Mirrors the composer gauge's
 *  rows in a fuller card. */
/** The Models section — the Model-provider registry (D9) as a first-class rail
 *  surface. Every entry here is selectable as a model in any session's composer
 *  (the selector reads this same registry), so registering a provider and using
 *  it are two views of one concept: models are first-class citizens. */
function ModelsSection({
  collectionSectionId,
  providerId,
  onBack,
  backTo,
}: {
  collectionSectionId: string | null
  providerId: string | null
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  const providerIdRef = useRef(providerId)
  providerIdRef.current = providerId
  const providersQ = useProviders()
  const currentProviders = providersQ.data ?? []
  useProviderDeletionStatus()
  // Keep the exact reviewed detail page mounted if an early provider event
  // observes committed absence before server/device acknowledgement settles.
  const providers = [
    ...currentProviders,
    ...heldProviderDeletions().filter((held) =>
      !currentProviders.some((provider) => provider.id === held.id)),
  ]
  // null = no dialog; 'new' = create; a provider = edit that one.
  const [editing, setEditing] = useState<ModelProvider | 'new' | null>(null)
  const [updatingConnectionId, setUpdatingConnectionId] = useState<string | null>(null)
  useEffect(() => {
    if (updatingConnectionId && providerId !== updatingConnectionId) setUpdatingConnectionId(null)
  }, [providerId, updatingConnectionId])
  // A draft's explicit "Connect a model" door carries that draft in the pane
  // back stack. Once the registry has resolved and proves nothing can answer,
  // open the canonical provider form exactly once. Cancelling leaves the Models
  // page usable; a later successful endpoint creation still completes the handoff.
  const setupReturn = useRef(false)
  const setupOpened = useRef(false)
  const setupMounted = useRef(true)
  useEffect(() => {
    setupMounted.current = true
    return () => { setupMounted.current = false }
  }, [])
  const fromDraft = backTo?.kind === 'session' && backTo.sessionId === DRAFT_ID
  const fromDraftRef = useRef(fromDraft)
  fromDraftRef.current = fromDraft
  useEffect(() => {
    if (providerId || setupOpened.current || !fromDraft || providersQ.data === undefined) return
    if (!modelSetupRequired(providersQ.data)) return
    setupOpened.current = true
    setupReturn.current = true
    setEditing('new')
  }, [fromDraft, providerId, providersQ.data])

  const providerCreated = (created: CreatedProvider) => {
    // A Session provider is not ready merely because its rendezvous exists; its
    // drain loop must come online first. Only a provider that can answer now may
    // become the new-draft pick and return through the carried Back edge.
    if (!setupReturn.current || !modelProviderAvailable(created)) return
    void updateModelPreferences({ providerId: created.id, modelId: undefined }).then((outcome) => {
      if (outcome !== 'applied' || !setupReturn.current || !setupMounted.current || !fromDraftRef.current || providerIdRef.current) return
      setupReturn.current = false
      onBack()
    })
  }
  const [filter] = useSectionFilter('models')
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  // The same list the rail's provider children show — kind facet (the shared
  // built-ins, the endpoints you registered, delegated Sessions) + order.
  const shown = listProviders(providers, filter).filter(
    (p) =>
      needle === '' ||
      p.label.toLowerCase().includes(needle) ||
      p.modelFamily.toLowerCase().includes(needle) ||
      (p.models ?? []).some((m) => m.label.toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle)),
  )
  const [providersGroup] = modelCollectionSections(shown)
  const providersSelected = collectionSectionId === providersGroup.id
  const openProvider = providerId ? providers.find((provider) => provider.id === providerId) ?? null : null
  const updatingConnection = updatingConnectionId
    ? providers.find((provider) => provider.id === updatingConnectionId) ?? null
    : null

  // A provider is a rail LEAF with a canonical URL, so it gets an honest page;
  // the composite Models page remains the overview. The old implementation
  // merely scrolled and flashed this card in the index, making the rail promise
  // a resource that the main pane declined to show (UI-28/UI-30).
  if (providerId) {
    if (openProvider) {
      return (
        <ProviderDetailPage
          provider={openProvider}
          onEdit={() => setEditing(openProvider)}
          onUpdateConnection={openProvider.kind !== 'session' && openProvider.tenantId
            ? () => setUpdatingConnectionId(openProvider.id)
            : undefined}
          onAdd={() => setEditing('new')}
          onBack={onBack}
          backTo={backTo}
          onDeleted={() => {
            if (providerIdRef.current === openProvider.id) onBack()
          }}
        >
          {editing && (
            <DeferredProviderDialog provider={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
          )}
          {updatingConnection && (
            <DeferredProviderConnectionDialog provider={updatingConnection} onClose={() => setUpdatingConnectionId(null)} />
          )}
        </ProviderDetailPage>
      )
    }
    return (
      <UnavailableResourcePage
        title="Provider"
        state={resolveResourceUnavailable([providersQ])}
        message="This provider isn’t visible from this account (or no longer exists)."
        backTo={backTo ?? { kind: 'section', section: 'models', projectId: null, scheduleId: null }}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.providers])}
      />
    )
  }

  const projection = structuralCollectionProjection({
    section: 'models',
    fallbackLabel: 'Models',
    empty: 'No providers in this view.',
    itemNoun: 'provider',
    groups: [{
      key: providersGroup.id,
      label: providersGroup.label,
      keepEmpty: true,
      empty: 'No providers in this view.',
      items: collectionProjectionItems(
        shown,
        (provider) => provider.id,
        (provider) => provider.label,
      ),
    }],
  })

  return (
    <CompositeResourcePage section="models" sectionPage={providersSelected}>
      <PageHeader
        title="Models"
        subtitle={providersSelected ? providersGroup.label : 'Every model your sessions can run on — built-in, registered endpoint, or delegated AI session.'}
      >
        <PageActionButton
          icon={<Plus size={15} />}
          onClick={() => setEditing('new')}
          mirrorsRailFor="models"
          onRailInvoke={() => setEditing('new')}
        >
          New provider
        </PageActionButton>
      </PageHeader>
      <CompositePageControls
        section="models"
        filter={<SectionFilterMenu section="models" placement="page" />}
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search providers…" mirrorsRailFor="models" />}
      />
      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => (
          <ProviderRow
            provider={item.value}
            onOpen={() => rel.navigate('models', item.value.id)}
          />
        )}
      />
      {editing && (
        <DeferredProviderDialog
          provider={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onCreated={providerCreated}
        />
      )}
    </CompositeResourcePage>
  )
}

/** The canonical page behind one Models rail leaf. Provider configuration,
 * catalog/relay state, and management acts use the same named-section grammar
 * as ProjectDetail instead of redrawing a second kind of detail surface. */
function ProviderDetailPage({
  provider,
  onEdit,
  onUpdateConnection,
  onAdd,
  onBack,
  backTo,
  onDeleted,
  children,
}: {
  provider: ModelProvider
  onEdit: () => void
  onUpdateConnection?: () => void
  onAdd: () => void
  onBack: () => void
  backTo: NavLocation | null
  onDeleted: () => void
  children?: ReactNode
}) {
  useProviderDeletionStatus()
  const deleting = isProviderDeletionHeld(provider.id)
  const rel = useRelations()
  const agents = useAgents().data ?? []
  const commissions = useCommissions().data ?? []
  const schedules = useSchedules().data ?? []
  const { preferences } = useModelPreferences()
  const boundAgents = agents.filter((a) => a.providerId === provider.id)
  const boundAgentIds = new Set(boundAgents.map((a) => a.id))
  const poweredProjects = rel
    .allProjects()
    .filter((p) => commissions.some((c) => c.projectId === p.id && boundAgentIds.has(c.agentId)))
  const poweredRoutines = schedules.filter((s) =>
    boundAgentIds.has(routineAgentSelection(agents, s.agentId).agentId),
  )
  const egoDownstream = [
    ...(provider.isDefault || preferences.providerId === provider.id
      ? [{ key: 'workspace-default', label: 'Workspace default', onClick: () => rel.navigate('customize') }]
      : []),
    ...boundAgents.map((a) => ({
      key: `agent:${a.id}`,
      label: a.label,
      meta: 'Agent',
      onClick: () => rel.navigate(AGENT_SECTION, a.id),
    })),
    ...poweredProjects.map((p) => ({
      key: `proj:${p.id}`,
      label: p.name,
      meta: 'Project',
      onClick: () => rel.navigate('projects', p.id),
    })),
    ...poweredRoutines.map((s) => ({
      key: `sched:${s.id}`,
      label: s.name,
      meta: 'Routine',
      onClick: () => rel.navigate('scheduled', s.id),
    })),
  ]
  return (
    <AtomicResourcePage aria-busy={deleting}>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-1">
          <BackButton to={backTo ?? { kind: 'section', section: 'models', projectId: null, scheduleId: null }} onBack={onBack} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ProviderMark provider={provider} size={18} />
              <h1 {...identityTitleProps(provider.label)} className={`${PAGE_TITLE_CLASS} truncate`}>{provider.label}</h1>
              {provider.isDefault && <DefaultBadge />}
              {deleting && <Spinner size={13} />}
            </div>
            <p className="mt-1 text-[13px] text-ink-soft">
              {deleting ? 'Removing Provider… · ' : ''}
              {provider.kind === 'session' ? 'Session provider · relay' : provider.modelFamily}
            </p>
          </div>
        </div>
      </header>
      <ConnectedResourcesEgoStrip
        upstreamLabel={provider.bridge ? 'Provisioned by' : undefined}
        upstreamItems={
          provider.bridge
            ? [{
                key: `bridge:${provider.bridge.id}`,
                label: provider.bridge.label,
                meta: provider.bridge.status === 'online' ? 'Bridge · online' : 'Bridge · offline',
                onClick: () => rel.navigate('bridges', provider.bridge!.id),
              }]
            : undefined
        }
        centerLabel={provider.label}
        downstreamLabel="Powers"
        downstreamItems={egoDownstream}
      />
      <ProviderDetailSections
        provider={provider}
        onEdit={onEdit}
        onUpdateConnection={onUpdateConnection}
        onAdd={onAdd}
        onDeleted={onDeleted}
        deleting={deleting}
      />
      {children}
    </AtomicResourcePage>
  )
}

/** One provider in the Models INDEX. Like ProjectRow, this is a synopsis door:
 * identity first, one quiet descriptor, then one small state/count. Authority,
 * effort levels, catalog entries and management acts belong to the canonical
 * provider page — repeating them here made the index a stack of configuration
 * cards rather than a list someone could scan. */
function ProviderRow({ provider, onOpen }: { provider: ModelProvider; onOpen: () => void }) {
  const rel = useRelations()
  const isSession = provider.kind === 'session'
  const modelCount = provider.models?.length ?? 0
  const baseDescriptor = isSession ? 'Session relay' : provider.modelFamily
  const descriptor = provider.bridge ? (
    <>
      {baseDescriptor} ·{' '}
      <BridgeProvenanceDoor bridge={provider.bridge} onNavigate={(id) => rel.navigate('bridges', id)} />
    </>
  ) : (
    baseDescriptor
  )
  const meta = isSession
    ? provider.online
      ? 'connected'
      : 'offline'
    : provider.execution === 'unconfigured'
      ? 'not configured'
      : provider.execution === 'mock'
        ? 'development mock'
        : `${modelCount} model${modelCount === 1 ? '' : 's'}`

  return (
    <SynopsisRow
      prefix={<ProviderMark provider={provider} size={16} />}
      title={provider.label}
      description={descriptor}
      meta={
        <span className="inline-flex items-center gap-1.5">
          {isSession && <SessionRelaySlotStrip provider={provider} compact />}
          <span>{`${meta}${provider.isDefault ? ' · default' : ''}`}</span>
        </span>
      }
      onOpen={onOpen}
    />
  )
}

function ProviderDetailSections({
  provider,
  onEdit,
  onUpdateConnection,
  onAdd,
  onDeleted,
  deleting,
}: {
  provider: ModelProvider
  onEdit: () => void
  onUpdateConnection?: () => void
  onAdd: () => void
  onDeleted: () => void
  deleting: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  const { ProviderOverviewActions } = useSectionShell()
  const rel = useRelations()
  const me = useMe().data
  useProviderDefinitionMutationStatus()
  useProviderDeletionStatus()
  useProviderConnectionStatus()
  const catalogRefresh = useProviderCatalogRefreshStatus()
  const rotation = useProviderSecretRotationStatus()
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  const isSession = provider.kind === 'session'
  const usage = useProviderUsage(provider.id, provider.defaultModelId).data
  const manageable = provider.tenantId !== undefined && !provider.bridge
  const mutationHeld = deleting || isProviderDefinitionHeld(provider.id) || isProviderConnectionHeld(provider.id)
  const controlsHeld = mutationHeld
  const requestRemoval = () => {
    if (!controlsHeld) setConfirmingRemoval(true)
  }
  const confirmRemoval = () => {
    if (controlsHeld) return
    const outcome = enqueueProviderDeletion(provider)
    if (!outcome) return
    setConfirmingRemoval(false)
    void outcome.then(() => onDeleted())
  }
  const rotate = () => {
    if (controlsHeld) return
    setError(null)
    if (!me) {
      setError('Wait for your account to finish loading, then try again.')
      return
    }
    const result = enqueueProviderSecretRotation({
      identityKey: `${me.user.id}:${me.tenant.id}:${me.via ?? 'unsigned'}`,
      tenantId: me.tenant.id,
      providerId: provider.id,
      expectedRevision: provider.connectionRevision ?? 0,
    })
    if (!result) setError('Wait for the current provider change to settle before rotating its secret.')
  }
  const refresh = () => {
    if (controlsHeld) return
    setError(null)
    if (!me) {
      setError('Wait for your account to finish loading, then try again.')
      return
    }
    const outcome = enqueueProviderCatalogRefresh({
      tenantId: me.tenant.id,
      providerId: provider.id,
      expectedRevision: provider.connectionRevision ?? 0,
    })
    if (!outcome) setError('Wait for the current provider change to settle before refreshing its model catalog.')
  }
  const overview = (
    <>
      <div className="flex flex-wrap items-center gap-1">
        {isSession && (
          <span className="flex items-center gap-1.5 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint">
            <span className={`h-1.5 w-1.5 rounded-full ${provider.online ? 'bg-added' : 'bg-ink-faint/50'}`} />
            {provider.online ? 'Session connected' : 'Offline — drain loop not running'}
          </span>
        )}
        {isSession && provider.online && typeof provider.conversationWindow === 'number' && (
          <span
            className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint"
            title="What this session's binding declared it can serve concurrently — the platform admits no more."
          >
            {provider.activeConversations ? `Answering ${provider.activeConversations} of ` : 'Serves up to '}
            {provider.conversationWindow} conversation{provider.conversationWindow === 1 ? '' : 's'}
          </span>
        )}
        {isSession && <RelayBadge />}
        {!isSession && (
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] ${
              provider.execution === 'unconfigured'
                ? 'bg-warn/10 text-warn-strong'
                : 'bg-panel-2 text-ink-faint'
            }`}
          >
            {provider.execution === 'unconfigured'
              ? 'Not configured'
              : provider.execution === 'mock'
                ? 'Development mock'
                : 'Connected endpoint'}
          </span>
        )}
        {!isSession && provider.protocol && (
          <span className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-soft">
            {provider.protocol === 'anthropic-messages' ? 'Anthropic Messages' : 'OpenAI Responses'}
          </span>
        )}
        {provider.effortLevels.map((effort) => (
          <span key={effort} className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint">
            {effort}
          </span>
        ))}
      </div>
      <p className="mt-2 text-[12px] text-ink-soft">Grants {authorityLabel(provider.authority)}</p>
      <p className="mt-0.5 text-[12px] text-ink-faint">{providerPlanLabel(provider)}</p>
      {provider.bridge && (
        <div className="mt-1.5">
          <BridgeProvenanceDoor bridge={provider.bridge} onNavigate={(id) => rel.navigate('bridges', id)} />
        </div>
      )}
      {!isSession && provider.replyOutputTokens !== undefined && (
        <p data-provider-reply-output-limit className="mt-1 text-[11px] text-ink-faint">
          Reply output limit: {provider.replyOutputTokens.toLocaleString()} tokens per model call.
        </p>
      )}
      {provider.execution === 'unconfigured' && (
        <p className="mt-2 text-[12px] text-warn-strong">
          Turns are blocked before they are written. Add a configured provider for this account, or supply the
          built-in endpoint through the launch environment.
        </p>
      )}
      {!isSession && <ObservedRateLimitBars limits={usage?.rateLimits ?? []} />}
      {error && <p className="mt-2 text-[12px] text-removed">{error}</p>}
    </>
  )

  const catalog = !isSession ? (
    <>
      {(provider.models?.length ?? 0) > 0 && (
        <DeferredVisualSection label="the model catalog">
          <DeferredProviderModelCatalog models={provider.models!} defaultModelId={provider.defaultModelId} />
        </DeferredVisualSection>
      )}
      <p className="mt-1.5 text-[11px] text-ink-faint">
        {provider.models?.length
          ? provider.catalogSource === 'listed'
            ? `${provider.models.length} model${provider.models.length === 1 ? '' : 's'}, listed from its endpoint`
            : `${provider.models.length} model${provider.models.length === 1 ? '' : 's'}, declared at registration`
          : 'No model catalog — turns run its configured model.'}
      </p>
    </>
  ) : null

  const relay = isSession ? (
    <>
      <SessionRelaySlotStrip provider={provider} />
      <div className="flex items-center gap-2 text-[12px] text-ink-soft">
        <KeyRound size={12} className="shrink-0 text-ink-faint" />
        <span className="font-mono">rv_live_••••{provider.secretHint ?? '????'}</span>
      </div>
    </>
  ) : null

  return (
    <>
      <FoldSection
        title="Overview"
        summary={`${provider.kind === 'session' ? 'Session relay' : provider.modelFamily} · grants ${authorityLabel(provider.authority)}`}
        actions={
          <ProviderOverviewActions
            isSession={isSession}
            unconfigured={provider.execution === 'unconfigured'}
            manageable={manageable}
            controlsHeld={controlsHeld}
            onAdd={onAdd}
            onEdit={onEdit}
            onUpdateConnection={onUpdateConnection}
            onRequestRemoval={requestRemoval}
          />
        }
      >
        {overview}
      </FoldSection>
      {!isSession && (
        <FoldSection
          title="Models"
          summary={`${provider.models?.length ?? 0} model${provider.models?.length === 1 ? '' : 's'}`}
          actions={
            manageable && (provider.catalogSource === 'listed' || !provider.models?.length) ? (
              <SectionAction
                label={catalogRefresh.activeResourceId === provider.id || isProviderCatalogRefreshHeld(provider.id)
                  ? 'Refreshing model catalog'
                  : 'Refresh model catalog'}
                icon={<RefreshCw size={14} />}
                onClick={refresh}
                disabled={controlsHeld}
                disabledReason="Waiting for this Provider change to settle"
              />
            ) : undefined
          }
        >
          {catalog}
        </FoldSection>
      )}
      {isSession && (
        <FoldSection
          title="Relay"
          summary={provider.online ? 'Session connected' : 'Offline'}
          actions={
            manageable ? (
              <SectionAction
                label={rotation.busy && rotation.activeResourceId === provider.id ? 'Rotating relay secret' : 'Rotate relay secret'}
                icon={<RefreshCw size={14} />}
                onClick={rotate}
                disabled={controlsHeld}
                disabledReason="Waiting for this Provider change to settle"
              />
            ) : undefined
          }
        >
          {relay}
        </FoldSection>
      )}
      {confirmingRemoval && (
        <ConfirmDialog
          title={`Remove ${provider.label}?`}
          body={PROVIDER_DELETE_SCOPE}
          confirmLabel="Remove provider"
          onConfirm={confirmRemoval}
          onCancel={() => setConfirmingRemoval(false)}
        />
      )}
    </>
  )
}

/** System prompts (D10) — the reusable, target-family-tagged prompts an Agent starts
 *  from. Each shows its target family and a downgrade warning when it wouldn't fit the
 *  default-else-first provider's family (the pure `promptFitWarning` against the same
 *  entry the New-agent picker pre-selects). */
function PromptsTab() {
  const rel = useRelations()
  const currentPrompts = useSystemPrompts().data ?? []
  useSystemPromptDeletionStatus()
  const prompts = [
    ...currentPrompts,
    ...heldSystemPromptDeletions().filter((held) =>
      !currentPrompts.some((prompt) => prompt.id === held.id)),
  ]
  const providers = useProviders().data ?? []
  const providerFamily = defaultEntry(providers)?.modelFamily ?? 'claude'
  const [editing, setEditing] = useState<SystemPromptEntry | null>(null)
  return (
    <div className={prompts.length === 0 ? '' : LEDGER_LIST_CLASS}>
      {prompts.length === 0 ? (
        <Empty>No system prompts yet.</Empty>
      ) : (
        prompts.map((p) => (
          <LibraryPromptCard
            key={p.id}
            prompt={p}
            providerFamily={providerFamily}
            onOpen={() => rel.navigate(AGENT_SECTION, p.id, 'prompts')}
            onEdit={() => setEditing(p)}
          />
        ))
      )}
      {editing && (
        <DeferredVisualSection label="the prompt editor" onDismiss={() => setEditing(null)}>
          <DeferredPromptDialog prompt={editing} onClose={() => setEditing(null)} />
        </DeferredVisualSection>
      )}
    </div>
  )
}

function LibraryPromptCard({
  prompt,
  providerFamily,
  onOpen,
  onEdit,
}: {
  prompt: SystemPromptEntry
  providerFamily: string
  onOpen: () => void
  onEdit: () => void
}) {
  useSystemPromptDefinitionMutationStatus()
  useSystemPromptDeletionStatus()
  const warning = promptFitWarning(prompt, providerFamily)
  const deleting = isSystemPromptDeletionHeld(prompt.id)
  const mutationHeld = deleting || isSystemPromptDefinitionHeld(prompt.id)
  return (
    <div
      onClick={cardDoor.cardDoorClick(onOpen)}
      aria-busy={deleting}
      className={`${LEDGER_ROW_CLASS} ${cardDoor.ROW_DOOR_CLASS} group w-full items-center text-left`}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-panel-2 text-ink-soft">
        <FileText size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <button onClick={onOpen} className={`block max-w-full truncate text-left text-[13px] font-medium text-ink ${DOOR_CLASS}`}>
          {prompt.label}
        </button>
        <span className="mt-0.5 line-clamp-1 text-[12px] text-ink-soft">{prompt.body}</span>
        <span className="mt-0.5 block text-[11px] text-ink-faint">
          {deleting ? 'Removing prompt… · ' : ''}Tuned for {prompt.targetFamily}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {prompt.isDefault && <DefaultBadge />}
        {warning && <span title={warning} className="shrink-0 text-warn-strong"><AlertCircle size={15} /></span>}
        {prompt.tenantId ? (
          <CardActions
            onEdit={onEdit}
            disabled={mutationHeld}
            disabledReason="Waiting for this prompt change to settle"
          />
        ) : (
          <StatusPill tone="neutral" label="Built in" />
        )}
      </span>
    </div>
  )
}

/** The other half of Building blocks. Tools used to be visible only as a count
 *  or an opaque snake_case grant inside an agent editor. A material is a
 *  resource in the Agents tree, so it gets the same scannable list and
 *  canonical page as a prompt. */
function ToolsTab() {
  return (
    <DeferredVisualSection label="tools">
      <DeferredToolsTabBody />
    </DeferredVisualSection>
  )
}

/** Commissions (D7/D13) — every agent→Project assignment across all Projects, grouped by
 *  Project. Each row reuses the Contributor row, so it shows the same Project-clamped
 *  reach (D12) the Project detail does. */
function CommissionsTab() {
  const commissions = useCommissions().data ?? []
  const agents = useAgents().data ?? []
  const agentsById = new Map(agents.map((a) => [a.id, a]))
  const projects = useRelations().allProjects()
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? id

  if (commissions.length === 0) return <Empty>No commissions yet.</Empty>

  const byProject = new Map<string, Commission[]>()
  for (const c of commissions) {
    const list = byProject.get(c.projectId)
    if (list) list.push(c)
    else byProject.set(c.projectId, [c])
  }

  return (
    <div className="space-y-6">
      {[...byProject.entries()].map(([projectId, list]) => (
        <ProjectCommissionGroup
          key={projectId}
          projectId={projectId}
          title={projectName(projectId)}
          list={list}
          cap={projects.find((p) => p.id === projectId)?.commissionCap}
          agentsById={agentsById}
        />
      ))}
    </div>
  )
}

/** One project's Contributors, with the same Project-local track record as its
 * detail page. Read work once per group, never once per row. */
function ProjectCommissionGroup({
  projectId,
  title,
  list,
  cap,
  agentsById,
}: {
  projectId: string
  title: string
  list: Commission[]
  cap: number | undefined
  agentsById: Map<string, Agent>
}) {
  const resolvedHere = resolvedByCommission(useOpenSubGoals(projectId).data ?? [])
  return (
    <div>
      <div className={`flex items-center justify-between gap-2 pb-2 ${LEDGER_RULE_CLASS}`}>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{title}</span>
        {cap !== undefined && (
          <span
            title={`Per-commissioner abuse cap: ${list.length} of ${cap} commissions used`}
            className={`shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium ${
              list.length >= cap ? 'bg-removed/10 text-removed' : 'bg-ink/5 text-ink-soft'
            }`}
          >
            {list.length} / {cap} commissioned
          </span>
        )}
      </div>
      <CardList>
        {list.map((c) => (
          <div key={c.id} className="py-3">
            <ContributorRow
              commission={c}
              agentLabel={agentsById.get(c.agentId)?.label ?? c.agentLabel ?? c.agentId}
              contributions={agentsById.get(c.agentId)?.contributions}
              resolvedHere={resolvedHere.get(c.id)}
            />
          </div>
        ))}
      </CardList>
    </div>
  )
}

/** The AGENT discovery directory (docs/agent-commons.md, D17/D18) — published
 *  Agent definitions any account may fork. Agent-only since the Discover
 *  consolidation (social S4): the shared-PROJECT directory moved to the
 *  Commons' Browse band — resources are discovered where resources live, and
 *  the Agents hub keeps what it's for, definitions. Still a searchable LIST,
 *  not a feed: the directory never widens visibility, and ranking is a policy
 *  this prototype doesn't take. */
function DiscoverTab({ onOpenAgentPage }: { onOpenAgentPage: (agentId: string) => void }) {
  const rel = useRelations()
  const [q, setQ] = useState('')
  const query = q.trim() || undefined
  const agents = useAgentDirectory(query).data ?? []
  // Every owner byline is a DOOR to the owner's profile page (D21) — the one
  // "everything they share" surface (it subsumed the old filter chip).
  return (
    <div className="space-y-6">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search published agents…"
          aria-label="Search the agent directory"
          className={`${FORM_INPUT_CLASS} pl-8`}
        />
      </div>

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
          Published agents
        </div>
        {agents.length === 0 ? (
          <Empty>No published agents{query ? ' match' : ' yet — publish one from the Agents tab'}.</Empty>
        ) : (
          <CardList>
            {agents.map((a) => (
              <PublishedAgentRow
                key={a.id}
                entry={a}
                onView={() => onOpenAgentPage(a.id)}
                onOwnerClick={() => rel.openOwner(a.owner)}
              />
            ))}
          </CardList>
        )}
      </div>

      <ImportAgentCardForm onOpenAgent={onOpenAgentPage} />
    </div>
  )
}

/** One shared Project in the Commons — the same synopsis row used in Browse and
 *  on a namespace profile. The project page owns the full description, roster,
 *  coordination state, and open-work detail; this directory face only helps the
 *  reader choose a destination. */
function SharedProjectRow({
  entry: p,
  onOpen,
  onOwnerClick,
}: {
  entry: ProjectDirectoryEntry
  onOpen: () => void
  onOwnerClick: () => void
}) {
  return (
    <SynopsisRow
      compactDescription
      title={p.name}
      description={
        <>
          <OwnerLink ownerName={p.owner} own={p.own} onClick={onOwnerClick} />
          {p.description ? ` · ${p.description}` : ''}
        </>
      }
      meta={<>
        {p.openWorkCount > 0 && `${p.openWorkCount} open · `}
        {p.contributorCount > 0 ? `${p.contributorCount} contributor${p.contributorCount === 1 ? '' : 's'}` : 'Open to contributors'}
        {p.guarded && ' · coordinated'}
        <span className="@max-lg:hidden"> · {shortRelativeTime(p.updatedAt)}</span>
      </>}
      onOpen={onOpen}
    />
  )
}

/** The outbound A2A half (docs/a2a-integration.md, D20): paste a remote instance's
 *  Agent Card URL and the server fetches it into a private, UNBOUND definition-stub
 *  agent with `importedFrom` lineage — fork-across-instances, and like a fork the
 *  capability never travels: you bind your own model, authority, and budget. */
function ImportAgentCardForm({ onOpenAgent }: { onOpenAgent: (agentId: string) => void }) {
  const me = useMe().data
  useAgentImportStatus()
  const heldUrl = heldAgentImportUrl()
  const [url, setUrl] = useState(() => heldUrl ?? '')
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  useEffect(() => {
    if (heldUrl) setUrl(heldUrl)
  }, [heldUrl])
  const importCard = async () => {
    const frozenUrl = url.trim()
    if (!me || heldUrl || !frozenUrl) return
    setError(null)
    try {
      const result = await enqueueAgentImport({
        tenantId: me.tenant.id,
        request: { url: frozenUrl },
      })
      if (result.outcome === 'applied' && mountedRef.current) {
        onOpenAgent(result.agentId)
      } else if (result.outcome === 'discarded' && mountedRef.current) {
        setError('The Agent Card wasn’t imported. Review the URL and try again.')
      }
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : 'Could not import this Agent Card.')
      }
    }
  }
  return (
    <div>
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
        Import from another instance
      </div>
      <div className="flex items-center gap-1.5">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void importCard()}
          placeholder="A2A Agent Card URL (…/a2a/agents/{id}/card)…"
          aria-label="Agent Card URL"
          disabled={!!heldUrl}
          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
        />
        <button
          onClick={() => void importCard()}
          disabled={!!heldUrl || !me || !url.trim()}
          aria-busy={!!heldUrl || undefined}
          className={`shrink-0 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
        >
          {heldUrl ? 'Importing…' : 'Import'}
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-ink-faint">
        The card&rsquo;s definition becomes a private agent with lineage — capability never travels:
        you bind your own model, authority, and budget.
      </p>
      {error && <p className="mt-1 text-[12px] text-removed">{error}</p>}
    </div>
  )
}

/** One published Agent in the directory. The canonical page owns its definition,
 *  track record and Fork act; this row keeps the public prompt synopsis and the
 *  smallest useful lineage counts without compressing that page into a card. */
function PublishedAgentRow({
  entry,
  onView,
  onOwnerClick,
}: {
  entry: AgentDirectoryEntry
  onView: () => void
  onOwnerClick: () => void
}) {
  return (
    <SynopsisRow
      title={entry.label}
      description={
        <>
          <OwnerLink ownerName={entry.owner} own={entry.own} onClick={onOwnerClick} />
          {` · ${entry.systemPrompt}`}
        </>
      }
      meta={`${entry.tools.length} tool${entry.tools.length === 1 ? '' : 's'} · ${
        entry.contributions
      } contribution${entry.contributions === 1 ? '' : 's'} · ${entry.forks} fork${entry.forks === 1 ? '' : 's'}`}
      onOpen={onView}
    />
  )
}

function AgentFactRow({ label, value, onOpen }: { label: string; value: string; onOpen?: () => void }) {
  return (
    <div className={LEDGER_ROW_CLASS}>
      <span className="w-24 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{label}</span>
      {onOpen ? (
        <button onClick={onOpen} className={`min-w-0 text-left text-[13px] text-ink ${DOOR_CLASS}`}>{value}</button>
      ) : (
        <span className="min-w-0 text-[13px] leading-relaxed text-ink-soft">{value}</span>
      )}
    </div>
  )
}

function PromptDetailPage({
  prompt,
  state,
  onBack,
  backTo,
  onRetry,
  onDeleted,
}: {
  prompt: SystemPromptEntry | null
  state: ResourceUnavailableState
  onBack: () => void
  backTo: NavLocation | null
  onRetry: () => void
  onDeleted: () => void
}) {
  const providers = useProviders().data ?? []
  const defaultFamily = defaultEntry(providers)?.modelFamily ?? 'claude'
  const [editing, setEditing] = useState(false)
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  useSystemPromptDefinitionMutationStatus()
  useSystemPromptDeletionStatus()
  if (!prompt) {
    return (
      <UnavailableResourcePage
        title="Prompt"
        state={state}
        message="This prompt does not exist."
        backTo={backTo}
        onBack={onBack}
        onRetry={onRetry}
      />
    )
  }
  const deleting = isSystemPromptDeletionHeld(prompt.id)
  const mutationHeld = deleting || isSystemPromptDefinitionHeld(prompt.id)
  const confirmRemoval = () => {
    if (mutationHeld) return
    const outcome = enqueueSystemPromptDeletion(prompt)
    setConfirmingRemoval(false)
    void outcome.then((settled) => {
      if (settled === 'applied') onDeleted()
    })
  }
  const warning = promptFitWarning(prompt, defaultFamily)
  return (
    <AtomicResourcePage aria-busy={deleting}>
      <PageHeader
        title={prompt.label}
        badge={prompt.tenantId
          ? (prompt.isDefault ? <StatusPill tone="ok" label="Default" /> : undefined)
          : <StatusPill tone="neutral" label={prompt.isDefault ? 'Built in · Default' : 'Built in'} />}
        subtitle={`${deleting ? 'Removing prompt… · ' : ''}Prompt · Tuned for ${prompt.targetFamily}`}
      >
        {prompt.tenantId && (
          <PageActionButton
            icon={<Pencil size={14} />}
            onClick={() => setEditing(true)}
            disabled={mutationHeld}
          >
            Edit prompt
          </PageActionButton>
        )}
      </PageHeader>
      <FoldSection
        title="Prompt"
        summary="Text injected into an agent before its task instructions."
        actions={prompt.tenantId ? (
          <SectionAction
            label="Remove prompt"
            icon={<Trash2 size={14} />}
            onClick={() => setConfirmingRemoval(true)}
            disabled={mutationHeld}
            disabledReason="Waiting for this prompt change to settle"
          />
        ) : undefined}
      >
        <pre className="whitespace-pre-wrap rounded-lg border border-line bg-panel-2 p-3 font-sans text-[12px] leading-relaxed text-ink-soft">{prompt.body}</pre>
      </FoldSection>
      <FoldSection title="Compatibility" summary={`Authored for ${prompt.targetFamily}`}>
        <div className={LEDGER_LIST_CLASS}>
          <AgentFactRow label="Target" value={prompt.targetFamily} />
          <AgentFactRow label="Current default" value={defaultFamily} />
          <AgentFactRow label="Fit" value={warning ?? 'Matches the default provider family'} />
        </div>
      </FoldSection>
      {editing && prompt.tenantId && (
        <DeferredVisualSection label="the prompt editor" onDismiss={() => setEditing(false)}>
          <DeferredPromptDialog prompt={prompt} onClose={() => setEditing(false)} />
        </DeferredVisualSection>
      )}
      {confirmingRemoval && (
        <ConfirmDialog
          title={`Remove ${prompt.label}?`}
          body={SYSTEM_PROMPT_DELETE_SCOPE}
          confirmLabel="Remove prompt"
          onConfirm={confirmRemoval}
          onCancel={() => setConfirmingRemoval(false)}
        />
      )}
    </AtomicResourcePage>
  )
}

function ToolDetailPage({
  tool,
  toolId,
  state,
  onBack,
  backTo,
  onRetry,
}: {
  tool: AgentToolEntry | null
  toolId: string
  state: ResourceUnavailableState
  onBack: () => void
  backTo: NavLocation | null
  onRetry: () => void
}) {
  if (!tool) {
    return (
      <UnavailableResourcePage
        title="Tool"
        state={state}
        message={`The tool “${agentToolLabel(toolId)}” is not available.`}
        backTo={backTo}
        onBack={onBack}
        onRetry={onRetry}
      />
    )
  }
  return (
    <AtomicResourcePage>
      <PageHeader title={agentToolLabel(tool.name)} subtitle="Tool · Built-in agent material" />
      <FoldSection title="Capability" summary={tool.description}>
        <p className="text-[13px] leading-relaxed text-ink-soft">{tool.description}</p>
      </FoldSection>
      <FoldSection title="Grant" summary="The exact capability token stored on an agent.">
        <div className={LEDGER_LIST_CLASS}>
          <AgentFactRow label="Token" value={tool.name} />
          <AgentFactRow label="Availability" value="Built in to this workspace" />
        </div>
      </FoldSection>
    </AtomicResourcePage>
  )
}

/** The one Agent entity page (COMMONS-26), shared by owner and visitor. An
 *  unpublished owned definition still resolves here; a visitor can resolve only
 *  the published directory projection. Capability changes controls and private
 *  sections, never the address or the page component. */
function AgentPublicPage({
  agentId,
  onOpenSession,
  onOpenAgent,
  onBack,
  backTo,
}: {
  agentId: string
  onOpenSession: (sessionId: string) => void
  /** Door to ANOTHER definition's page (a public fork row) — the same opener the
   *  directory rows use, so lineage hops stay on canonical pages. */
  onOpenAgent: (agentId: string) => void
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  const entries = useAgentDirectory(undefined)
  const agentsQ = useAgents()
  const meQ = useMe()
  const me = meQ.data
  const providers = useProviders().data ?? []
  const prompts = useSystemPrompts().data ?? []
  const registryAgent = (agentsQ.data ?? []).find((agent) => agent.id === agentId) ?? null
  // A tenant stamp means this account created the definition. An unstamped row is
  // shared seed infrastructure: visible and usable everywhere, but not silently
  // relabeled as every viewer's private custom agent.
  const ownedAgent = registryAgent?.tenantId ? registryAgent : null
  const builtInAgent = registryAgent && !registryAgent.tenantId ? registryAgent : null
  const directoryEntry = (entries.data ?? []).find((candidate) => candidate.id === agentId) ?? null
  const entry = useMemo<AgentDirectoryEntry | null>(() => {
    if (directoryEntry) return directoryEntry
    const localAgent = ownedAgent ?? builtInAgent
    if (!localAgent || !me) return null
    return {
      id: localAgent.id,
      label: localAgent.label,
      owner: builtInAgent ? 'Built in' : me.tenant.name,
      own: !builtInAgent,
      systemPrompt: localAgent.systemPrompt,
      tools: localAgent.tools,
      instructions: localAgent.instructions,
      contributions: localAgent.contributions ?? 0,
      forks: localAgent.forks ?? 0,
      version: localAgent.version ?? 1,
      changelog: localAgent.changelog ?? [],
    }
  }, [directoryEntry, ownedAgent, builtInAgent, me])
  const builtIn = !!builtInAgent
  const own = !builtIn && (!!ownedAgent || directoryEntry?.own === true)
  const published = directoryEntry !== null || ownedAgent?.published === true
  useAgentForkStatus()
  useAgentProposalCreationStatus()
  const forkHeld = entry ? isAgentForkHeld(entry.id) : false
  const heldProposalCreation = entry ? heldAgentProposalCreation(entry.id) : undefined
  const proposalCreationHeld = heldProposalCreation !== undefined
  const provider = providers.find((candidate) => candidate.id === registryAgent?.providerId)
  const prompt = prompts.find((candidate) => candidate.id === registryAgent?.systemPromptId)
  const allCommissions = useCommissions().data ?? []
  const allSchedules = useSchedules().data ?? []
  const agentProjects = rel
    .allProjects()
    .filter((p) => allCommissions.some((c) => c.agentId === agentId && c.projectId === p.id))
  const agentRoutines = allSchedules.filter(
    (s) => routineAgentSelection(agentsQ.data ?? [], s.agentId).agentId === agentId,
  )
  // S18 — the header counts are doors to their lineage SECTIONS on this page
  // (contributions → resolved work, forks → public forks): same-page anchors.
  const resolvedRef = useRef<HTMLDivElement>(null)
  const forksRef = useRef<HTMLDivElement>(null)
  const scrollTo = (ref: { current: HTMLDivElement | null }) => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    ref.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' })
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [proposing, setProposing] = useState(false)
  const [cardModal, setCardModal] = useState<{ url: string; load: (signal: AbortSignal) => Promise<unknown>; title: string } | null>(null)
  const [editing, setEditing] = useState(false)
  // R5b — a proposal bell landed here: focus that proposal in "Your proposals".
  const [proposalFocus, setProposalFocus] = useState<string | null>(null)
  const { pending, consume } = usePendingFocus()
  const agentLocationRef = useRef(agentId)
  agentLocationRef.current = agentId
  const agentMountedRef = useRef(false)
  useEffect(() => {
    agentMountedRef.current = true
    return () => { agentMountedRef.current = false }
  }, [])
  useEffect(() => {
    if (!entry || pending?.agentId !== entry.id || !pending?.proposalId) return
    setProposalFocus(pending.proposalId)
    consume()
  }, [pending, entry, consume])

  if (!entry) {
    return (
      <UnavailableResourcePage
        title="Agent"
        state={resolveResourceUnavailable([entries, agentsQ, meQ])}
        message="This definition isn’t in the directory — unpublished, or it never existed."
        backTo={backTo}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.directoryAgents(), keys.workerAgents, keys.me])}
      />
    )
  }

  const fork = async () => {
    if (!me || forkHeld) return
    const origin = agentId
    setError(null)
    try {
      const result = await enqueueAgentFork({
        tenantId: me.tenant.id,
        sourceAgentId: entry.id,
      })
      if (
        result.outcome === 'applied' &&
        agentMountedRef.current &&
        agentLocationRef.current === origin
      ) {
        onOpenAgent(result.agentId)
      } else if (
        result.outcome === 'discarded' &&
        agentMountedRef.current &&
        agentLocationRef.current === origin
      ) {
        setError('The Agent wasn’t forked. Review the definition and try again.')
      }
    } catch (e) {
      if (agentMountedRef.current && agentLocationRef.current === origin) {
        setError(e instanceof Error ? e.message : 'Could not fork this Agent.')
      }
    }
  }
  const togglePublish = async () => {
    if (!ownedAgent || busy) return
    setBusy(true)
    setError(null)
    try {
      const outcome = await updateAgent(ownedAgent.id, { published: !ownedAgent.published })
      if (outcome === 'discarded') setError('The publishing change was not saved. Review the latest agent before trying again.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not change publishing.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AtomicResourcePage>
        <PageHeader
          title={entry.label}
          badge={builtIn
            ? <StatusPill tone="neutral" label="Built in" />
            : own
              ? (published ? <StatusPill tone="ok" label={`Published · v${entry.version}`} /> : <StatusPill tone="neutral" label="Private" />)
              : undefined}
          subtitle={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="inline-flex items-center gap-1">
                {builtIn ? 'Workspace default' : <OwnerLink ownerName={entry.owner} own={entry.own} onClick={() => rel.openOwner(entry.owner)} />} · v{entry.version}
              </span>
              <CreditLine contributions={entry.contributions} forks={entry.forks} onContributions={() => scrollTo(resolvedRef)} onForks={() => scrollTo(forksRef)} />
            </span>
          }
        >
          {registryAgent && <AgentConversationStart key={agentId} agentId={agentId} onOpenSession={onOpenSession} />}
          {own ? (
            <PageActionButton variant={registryAgent ? 'secondary' : 'primary'} icon={<Pencil size={14} />} onClick={() => setEditing(true)}>Edit agent</PageActionButton>
          ) : directoryEntry && !builtIn ? (
            <PageActionButton
              variant={registryAgent ? 'secondary' : 'primary'}
              icon={<GitFork size={14} />}
              onClick={() => void fork()}
              disabled={forkHeld || !me}
              aria-busy={forkHeld || undefined}
              title="Forking copies the definition — you grant your own model and authority."
            >
              {forkHeld ? 'Forking…' : 'Fork agent'}
            </PageActionButton>
          ) : null}
        </PageHeader>

        {registryAgent?.forkedFrom && (
          <div className="mb-3">
            <ProvenanceBreadcrumbTrail
              originLabel={`${registryAgent.forkedFrom.label}${registryAgent.forkedFrom.version ? ` (v${registryAgent.forkedFrom.version})` : ''}`}
              onOpenOrigin={() => onOpenAgent(registryAgent.forkedFrom!.agentId)}
              versionLabel={`v${entry.version}`}
              targetLabel={entry.label}
            />
          </div>
        )}
        {registryAgent?.importedFrom && (
          <div className="mb-4">
            <A2aImportEdgeBadge importedFrom={registryAgent.importedFrom} />
          </div>
        )}
        {registryAgent && (
          <ConnectedResourcesEgoStrip
            upstreamLabel="Inputs"
            upstreamItems={[
              ...(provider
                ? [{ key: `prov:${provider.id}`, label: provider.label, meta: provider.kind === 'session' ? 'Relay' : 'Provider', onClick: () => rel.navigate('models', provider.id) }]
                : []),
              ...(prompt
                ? [{ key: `prompt:${prompt.id}`, label: prompt.label, meta: 'Prompt', onClick: () => rel.navigate(AGENT_SECTION, prompt.id, 'prompts') }]
                : []),
            ]}
            centerLabel={entry.label}
            downstreamLabel="Assigned to"
            downstreamItems={[
              ...agentProjects.map((p) => ({
                key: `proj:${p.id}`,
                label: p.name,
                meta: 'Project',
                onClick: () => rel.navigate('projects', p.id),
              })),
              ...agentRoutines.map((s) => ({
                key: `sched:${s.id}`,
                label: s.name,
                meta: 'Routine',
                onClick: () => rel.navigate('scheduled', s.id),
              })),
            ]}
          />
        )}

        <FoldSection
          title="Definition"
          summary={`${entry.tools.length} tool${entry.tools.length === 1 ? '' : 's'} · version ${entry.version}`}
          actions={
            <>
              {published && (
                <SectionAction
                  label="Open A2A card"
                  icon={<ExternalLink size={14} />}
                  onClick={() => setCardModal({
                    url: a2aAgentCardUrl(entry.id),
                    load: (signal) => loadA2aAgentCard(entry.id, signal),
                    title: `A2A card — ${entry.label}`,
                  })}
                />
              )}
              {!own && !builtIn && (
                <SectionAction
                  label={proposalCreationHeld ? 'Opening proposal…' : 'Propose a change'}
                  icon={proposalCreationHeld ? <Spinner size={14} /> : <GitPullRequest size={14} />}
                  onClick={() => { if (!proposalCreationHeld) setProposing(true) }}
                  expanded={proposing || proposalCreationHeld}
                  disabled={proposalCreationHeld}
                  disabledReason="Waiting for this proposal to settle"
                />
              )}
            </>
          }
        >
          <div className="space-y-4">
            <FormField label="System prompt">
              <pre className="whitespace-pre-wrap rounded-lg border border-line bg-panel-2 p-3 font-sans text-[12px] leading-relaxed text-ink-soft">
                {entry.systemPrompt}
              </pre>
            </FormField>
            {entry.instructions && (
              <FormField label="Instructions">
                <p className="rounded-lg border border-line bg-panel-2 p-3 text-[12px] leading-relaxed text-ink-soft">
                  {entry.instructions}
                </p>
              </FormField>
            )}
            <FormField label={`Tools (${entry.tools.length})`}>
              <div className="flex flex-wrap gap-1.5">
                {entry.tools.length === 0 ? (
                  <span className="text-[12px] text-ink-faint">No tools — a prose-only definition.</span>
                ) : (
                  entry.tools.map((tool) => (
                    <button key={tool} onClick={() => rel.navigate(AGENT_SECTION, tool, 'tools')} className={`${INLINE_ACTION_CLASS} rounded-md bg-panel-2 px-2 py-1`}>
                      {agentToolLabel(tool)}
                    </button>
                  ))
                )}
              </div>
            </FormField>
          </div>
        </FoldSection>
        {registryAgent && (
          <>
            <FoldSection title="Runtime" summary={`${provider?.label ?? 'No provider bound'} · ${prompt?.label ?? 'Bespoke prompt'}`}>
              <div className={LEDGER_LIST_CLASS}>
                <AgentFactRow label="Provider" value={provider?.label ?? 'No provider bound yet'} />
                <AgentFactRow label="Prompt" value={prompt?.label ?? 'Bespoke prompt'} onOpen={prompt ? () => rel.navigate(AGENT_SECTION, prompt.id, 'prompts') : undefined} />
                <AgentFactRow label="Authority" value={authorityLabel(registryAgent.authority)} />
                <AgentFactRow
                  label="Budget"
                  value={registryAgent.budget
                    ? registryAgent.budget.windows.map((window) => `${window.ceiling.toLocaleString()} tokens / ${window.label}`).join(' · ')
                    : 'Inherited from provider'}
                />
                {registryAgent.forkedFrom && (
                  <AgentFactRow
                    label="Lineage"
                    value={`Forked from ${registryAgent.forkedFrom.label}${
                      registryAgent.forkedFrom.version ? ` · v${registryAgent.forkedFrom.version}` : ''
                    }`}
                  />
                )}
                {registryAgent.importedFrom && (
                  <AgentFactRow
                    label="Origin"
                    value={`Imported from ${registryAgent.importedFrom.name} (A2A card)`}
                    onOpen={() => setCardModal({
                      url: registryAgent.importedFrom!.url,
                      load: (signal) => loadImportedAgentCard(registryAgent.id, signal),
                      title: `Imported card — ${registryAgent.importedFrom!.name}`,
                    })}
                  />
                )}
              </div>
              <div className="mt-3">
                <AuthoritySieveAndBulletCard
                  providerAuthority={provider?.authority}
                  agentAuthority={registryAgent.authority}
                  providerPlan={provider?.plan}
                  agentBudget={registryAgent.budget}
                />
              </div>
            </FoldSection>
            {ownedAgent && (
              <FoldSection title="Distribution" summary={published ? `Published at version ${entry.version}` : 'Private to this account'}>
                <div className="space-y-2.5">
                  <p className="text-[12px] leading-relaxed text-ink-soft">
                    {published
                      ? 'This definition is available in Discover. Provider binding, authority, and budget remain private.'
                      : 'Publish the definition to make it forkable in Discover. Capability never travels with it.'}
                  </p>
                  <button onClick={() => void togglePublish()} disabled={busy} className={INLINE_ACTION_CLASS}>
                    {published ? 'Unpublish' : 'Publish to directory'}
                  </button>
                </div>
              </FoldSection>
            )}
          </>
        )}
        {(entry.changelog?.length ?? 0) > 0 && (
          <FoldSection
            title="Changelog"
            summary={`${entry.changelog!.length} version${entry.changelog!.length === 1 ? '' : 's'}`}
          >
            <ChangelogList changelog={entry.changelog!} />
          </FoldSection>
        )}
        <FoldSection
          title="Track record"
          summary={`${entry.contributions} contribution${entry.contributions === 1 ? '' : 's'} · ${entry.forks} fork${entry.forks === 1 ? '' : 's'}`}
        >
          <div className="space-y-4">
            {/* S10/S18 — the acts behind the contribution count (P8-redacted to shared
                projects), each row a door to the item's own page; then the public
                forks behind the fork count. The header counts anchor here. */}
            <div ref={resolvedRef}>
              <DeferredVisualSection label="resolved work">
                <DeferredAgentResolvedWork agentId={entry.id} totalContributions={entry.contributions} />
              </DeferredVisualSection>
            </div>
            <div ref={forksRef}>
              <DeferredVisualSection label="public forks">
                <DeferredAgentPublicForks agentId={entry.id} totalForks={entry.forks} onOpenAgent={onOpenAgent} />
              </DeferredVisualSection>
            </div>
            {entry.contributions === 0 && entry.forks === 0 && <Empty>No public work or forks yet.</Empty>}
          </div>
        </FoldSection>
        {/* D27 — the proposer's end of the conversation: their proposals against this
            definition (status, the owner's note, the thread). The owner sees all of
            them here too — the same rows their review dialog resolves. */}
        {published && <YourProposals entry={entry} focusProposalId={proposalFocus} />}
        {error && <p className="text-[12px] text-removed">{error}</p>}
      {editing && ownedAgent && <AgentDialog agent={ownedAgent} onClose={() => setEditing(false)} />}
      {cardModal && (
        <DeferredVisualSection label="the Agent Card dialog" onDismiss={() => setCardModal(null)}>
          <DeferredA2aCardDialog
            url={cardModal.url}
            load={cardModal.load}
            title={cardModal.title}
            onClose={() => setCardModal(null)}
          />
        </DeferredVisualSection>
      )}
      {(proposing || proposalCreationHeld) && !own && !builtIn && (
        <DeferredVisualSection label="proposal controls" onDismiss={() => setProposing(false)}>
          <DeferredProposeChangeDialog
            entry={entry}
            heldRequest={heldProposalCreation?.request}
            onBack={() => setProposing(false)}
            onClose={() => setProposing(false)}
          />
        </DeferredVisualSection>
      )}
    </AtomicResourcePage>
  )
}

function YourProposals({ entry, focusProposalId = null }: { entry: AgentDirectoryEntry; focusProposalId?: string | null }) {
  const { ProposalThread } = useSectionShell()
  const mine = useAgentProposals(entry.id).data ?? []
  // A notification door (R5b) opened this detail ON a specific proposal — scroll it
  // into view + mark it once it's present (the list is a live fetch).
  const focusRef = useRef<HTMLDivElement>(null)
  const focusPresent = mine.some((p) => p.id === focusProposalId)
  useEffect(() => {
    if (focusProposalId && focusPresent) focusRef.current?.scrollIntoView({ block: 'center' })
  }, [focusProposalId, focusPresent])
  if (mine.length === 0) return null
  // The current published definition — the LEFT side of the diff. Public-face (the
  // directory entry the proposer already sees), so surfacing their own change against
  // it crosses no wall (surface-audit S1).
  const current: Record<string, string> = {
    label: entry.label,
    systemPrompt: entry.systemPrompt,
    instructions: entry.instructions,
    tools: entry.tools.join(', '),
  }
  return (
    <FoldSection
      title="Your proposals"
      summary={`${mine.length} proposal${mine.length === 1 ? '' : 's'}`}
    >
      <div className="space-y-2">
        {mine.map((p) => {
          const isFocus = p.id === focusProposalId
          return (
            <div
              key={p.id}
              ref={isFocus ? focusRef : undefined}
              className={`scroll-mt-4 rounded-lg border p-2 transition-colors ${
                isFocus ? `border-co ${FOCUS_FLASH_CLASS}` : 'border-line'
              }`}
            >
              <div className="flex items-center gap-2 text-[11px] text-ink-faint">
                <span className="font-medium text-ink-soft">against v{p.baseVersion}</span>
                <span>· {relativeTime(p.at)}</span>
                <span className="rounded-full bg-panel-2 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide">
                  {p.status}
                </span>
                {/* The terminal lifecycle event — WHEN the owner merged/declined (D25;
                    surface-audit S1: resolvedAt was rendered nowhere). */}
                {p.status !== 'open' && p.resolvedAt && <span>· {relativeTime(p.resolvedAt)}</span>}
              </div>
              {p.note && <p className="mt-1 text-[12px] text-ink-soft">{p.note}</p>}
              {/* The proposer can now review THEIR OWN change, not just its note (S1). */}
              <ProposalFieldDiff fields={p.fields} current={current} />
              {p.responseNote && (
                <p className="mt-1 text-[11px] text-ink-faint">Owner’s note: {p.responseNote}</p>
              )}
              <ProposalThread agentId={entry.id} proposal={p} openForComments={p.status === 'open'} />
            </div>
          )
        })}
      </div>
    </FoldSection>
  )
}

export { AgentCommonsSection, ModelsSection, SharedProjectRow, PublishedAgentRow }
