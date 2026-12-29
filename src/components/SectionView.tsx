import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, History, Pencil, Plug, Plus, Trash2 } from 'lucide-react'
import type { SectionId } from '../types'
import { DEFAULT_PROVIDER_ID, WORK_ITEM_COMMENT_MAX, type AgentChangeProposal } from '../../contract/index.ts'
import { SECTION_META } from '../lib/sections'
import { SECTION_DESCRIPTIONS } from '../lib/sectionDescriptions'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../lib/pageHeader'
import { INLINE_ACTION_CLASS } from '../lib/inlineAction'
import { POST_ACT_CLASS } from '../lib/discussionPostAction.ts'
import { namedIconProps } from '../lib/namedIcon.ts'
import { DOOR_CLASS } from '../lib/textDoor'
import { LEDGER_LIST_CLASS, LEDGER_ROW_CLASS, QUIET_CARD_CLASS } from '../lib/ledger'
import { SOFT_BUTTON_CLASS, DANGER_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../lib/button'
import { automationPresentation, AUTOMATION_NOTICE_CLASS } from '../lib/automationPresentation.ts'
import { dispatchPresentation, dispatchStatusLabel } from '../lib/dispatchPresentation.ts'
import { displayModelLabel, pickedProvider, type ModelPick } from '../lib/models'
import { relativeTime } from '../lib/relativeTime'
import type { FocusTarget } from '../lib/notificationDoor'
import type { NavLocation } from '../lib/nav'
import { useCapabilities, useDispatchRuns, useMe, useProviders } from '../api/hooks.ts'
import { keys } from '../api/keys.ts'
import { retryResourceQueries } from '../api/resourceRead.ts'
import { isAgentMutationHeld, updateAgent, useAgentMutationStatus } from '../controller/agentMutations'
import {
  enqueueAgentProposalCommentCreation,
  heldAgentProposalCommentIntent,
  useAgentProposalCommentCreationStatus,
} from '../controller/agentProposalCommentCreationMutations.ts'
import { updateModelPreferences, useModelPreferences } from '../controller/modelPreferences'
import { useRelations } from '../controller/useRelations'
import { useDismissable } from '../lib/useDismissable'
import { POPOVER_SURFACE } from '../lib/popover'
import { usePopoverShift } from '../lib/usePopoverShift'
import { CompositeProjectionScope } from '../lib/useCompositeFeatures'
import { DeferredLoadBoundary } from './DeferredLoadBoundary.tsx'
import { DeferredNewDispatchDialog } from './DeferredNewDispatchDialog.tsx'
import { DeferredAgentDialog as AgentDialog } from './DeferredAgentDialog.tsx'
import { DeferredConnectorDetailBody as ConnectorDetailBody } from './DeferredConnectorContextPanel'
import { DeferredProjectWorkDraftPanel } from './DeferredProjectWorkDraftPanel.tsx'
import { DeferredWorkItemMcpProposalPanel } from './DeferredWorkItemMcpProposalPanel.tsx'
import { DeferredProposalsPanel as ProposalsPanel } from './DeferredProposalsPanel'
import { DeferredCadenceEditor } from './DeferredCadenceEditor.tsx'
import { DeferredCommissionDialog } from './DeferredCommissionDialog.tsx'
import { DeferredAgentProposalsReviewDialog } from './DeferredAgentProposalsReviewDialog.tsx'
import { DeferredMcpConnectionDetail } from './DeferredMcpConnectionPanel.tsx'
import { DeferredMcpConnectionCreateDialog } from './DeferredMcpConnectionCreate.tsx'
import { AgentRequestsPage } from './AgentRequestsPage.tsx'
import { FormDialog, FormField } from './FormDialog.tsx'
import { InlineOperationStatus } from './InlineOperationStatus'
import { ModelPickerMenu } from './ModelPickerMenu'
import { ActorByline, AgentActor, Byline, IdentityMark } from './PublicFace'
import { CheckboxRow, DefaultBadge } from './Checkbox'
import { CopyButton } from './CopyButton'
import { BackButton, PageBackContext } from './BackButton'
import { PageActionButton } from './PageActionButton'
import { SectionAction } from './SectionAction'
import { SectionFilterMenu } from './SectionFilterMenu'
import { Spinner } from './Spinner'
import {
  CompositeResourcePage,
  MainCollectionTemplate,
  NarrowSectionTitle,
  ResourcePageHeader as PageHeader,
  ResourcePageSynopsisRow as SynopsisRow,
} from './ResourcePage'
import { collectionProjectionItems, flatCollectionProjection } from '../lib/collectionProjection'
import {
  Card,
  DeferredVisualSection,
  DispatchStatus,
  ProviderMark,
  SectionShellContext,
  type AnchoredPopoverProps,
  type ProviderOverviewActionsProps,
  type SectionShellServices,
} from './sections/sectionShared.tsx'
import { ProjectsSection, SessionsSection } from './sections/ProjectsSection.tsx'
import { ArtifactsSection } from './sections/ArtifactsSection.tsx'
import { ContextsSection } from './sections/ContextsAndBridgesSection.tsx'
import { AgentCommonsSection, ModelsSection } from './sections/AgentsAndCognitionSection.tsx'
import {
  CommonsSection,
  DiscussionsSection,
  MessagesSection,
  NotificationsSection,
  OwnerProfilePage,
} from './sections/SocialAndCommonsSection.tsx'
import { ScheduledSection } from './sections/RoutinesAndDispatchSection.tsx'

const AdminSection = lazy(() =>
  import('./sections/AdminSection.tsx').then((module) => ({ default: module.AdminSection })),
)

const DeferredWorkspaceTopologyVisual = lazy(() => import('./WorkspaceTopologyVisual.tsx'))
const DeferredAppearanceCard = lazy(() => import('./AppearanceCard.tsx'))
const DeferredSystemPromptCard = lazy(() =>
  import('./AppearanceCard.tsx').then((m) => ({ default: m.SystemPromptCard })),
)
const DeferredDesktopDataCard = lazy(() =>
  import('./DesktopDataCard').then(({ DesktopDataCard }) => ({ default: DesktopDataCard })),
)

class DesktopDataBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <InlineOperationStatus tone="alert" message="Couldn’t load backup controls. Your data was not changed. Copy unsent text before reloading." action={{ label: 'Reload app', onClick: () => window.location.reload() }} />
      : this.props.children
  }
}

const TaskPartnersPage = lazy(() => import('./TaskPartnersPage'))
const BridgesSection = lazy(() => import('./BridgesSection.tsx').then((module) => ({ default: module.BridgesSection })))

function AutomationNotice({ kind }: { kind: 'standing' | 'work' }) {
  const capabilities = useCapabilities()
  const posture = automationPresentation(capabilities.status === 'error' ? undefined : capabilities.data?.features.simulatedAutomation)
  return <p role="note" data-automation-posture={posture.state} className={AUTOMATION_NOTICE_CLASS}>{posture[kind]}</p>
}

function DispatchNotice() {
  const capabilities = useCapabilities()
  const posture = dispatchPresentation(capabilities.status === 'error' ? undefined : capabilities.data?.features.dispatchExecution)
  return <p role="note" data-dispatch-posture={posture.state} className={AUTOMATION_NOTICE_CLASS}>{posture.note}</p>
}

function DispatchView({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const query = useDispatchRuns()
  const runs = query.data ?? []
  const projection = flatCollectionProjection({
    section: 'dispatch',
    fallbackLabel: 'Dispatch',
    empty: 'No dispatch runs yet.',
    items: collectionProjectionItems(runs, (run) => run.id, (run) => run.title),
  })
  return (
    <>
      <DispatchNotice />
      <p className="mb-3 text-[12px] text-ink-soft">Reply ready means a reply was saved, not that proposed actions were performed. Interrupted runs are never restarted automatically.</p>
      {query.status === 'error' && <InlineOperationStatus tone="alert" message="Couldn’t refresh Dispatch. Previously loaded runs may be out of date." action={{ label: 'Retry', onClick: () => retryResourceQueries([keys.dispatch]) }} />}
      {!query.data && query.status !== 'error' && <p role="status" className="text-[12px] text-ink-soft">Loading Dispatch…</p>}
      {query.data && (
        <MainCollectionTemplate
          projection={projection}
          renderItem={(item) => {
            const r = item.value
            return (
              <SynopsisRow
                prefix={r.execution ? <DispatchStatus status={r.status} /> : <History size={17} className="shrink-0 text-ink-faint" />}
                title={r.title}
                description={r.detail}
                meta={<span title={`${dispatchStatusLabel(r)} · ${relativeTime(r.startedAt)}`}>{dispatchStatusLabel(r)}</span>}
                onOpen={r.execution ? () => onOpenSession(r.execution!.sessionId) : undefined}
              />
            )
          }}
        />
      )}
    </>
  )
}

function CustomizeView() {
  return (
    <div>
      <DeferredVisualSection label="appearance controls">
        <DeferredAppearanceCard />
      </DeferredVisualSection>
      <DefaultModelCard />
      <DeferredVisualSection label="system prompt controls">
        <DeferredSystemPromptCard />
      </DeferredVisualSection>
      <DesktopDataBoundary><Suspense fallback={<p role="status" className="text-[12px] text-ink-faint">Loading backup controls…</p>}>
        <DeferredDesktopDataCard />
      </Suspense></DesktopDataBoundary>
    </div>
  )
}

/** Customize and the composer share one personal, server-durable default.
 *  Saved references are intent, not execution authority: the existing live
 *  registry and send-time policy still resolve or refuse stale selections. */
function DefaultModelCard() {
  const { preferences: prefs, held } = useModelPreferences()
  const [open, setOpen] = useState(false)
  const ref = useDismissable<HTMLDivElement>(open, () => setOpen(false))
  const popRef = usePopoverShift<HTMLDivElement>(open)
  const providers = useProviders().data ?? []
  const pick: ModelPick = { providerId: prefs.providerId, modelId: prefs.modelId }
  const selectedProvider = prefs.providerId
    ? providers.find((candidate) => candidate.id === prefs.providerId) ?? pickedProvider(providers, pick)
    : providers.find((candidate) => candidate.id === DEFAULT_PROVIDER_ID) ?? pickedProvider(providers, pick)

  return (
    <Card title="Default model" desc="Your starting model for new sessions in this workspace. Saved across app restarts.">
      <div ref={ref} className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="group inline-flex items-center gap-1.5 rounded-lg bg-panel-2 px-3 py-1 text-[12px] font-medium text-ink ring-1 ring-transparent transition hover:ring-line-strong"
        >
          <ProviderMark provider={selectedProvider} size={13} />
          <span>{displayModelLabel(providers, pick, prefs.providerId ? undefined : prefs.effort)}</span>
          <ChevronDown size={12} className="text-ink-faint transition group-hover:text-ink-soft" />
        </button>
        {open && (
          <div
            ref={popRef}
            role="dialog"
            aria-label="Default model and effort"
            className={`absolute right-0 top-full z-30 mt-1.5 w-[300px] overflow-hidden ${POPOVER_SURFACE}`}
          >
            <ModelPickerMenu
              pick={pick}
              effort={prefs.effort}
              disabled={held}
              onPickModel={(next) =>
                void updateModelPreferences({
                  providerId: next.providerId,
                  modelId: next.modelId,
                })
              }
              onPickEffort={(effort) => { void updateModelPreferences({ effort }) }}
              onPickProvider={(providerId) => { void updateModelPreferences({ providerId, modelId: undefined }) }}
            />
          </div>
        )}
      </div>
    </Card>
  )
}

function SectionAnchoredPopover({
  open,
  onDismiss,
  role = 'dialog',
  ariaLabel,
  ariaBusy,
  placementClassName,
  children,
}: AnchoredPopoverProps) {
  const ref = useDismissable<HTMLDivElement>(open, onDismiss)
  const popRef = usePopoverShift<HTMLDivElement>(open)
  if (!open) return null
  return (
    <div
      ref={(el) => {
        ref.current = el
        popRef.current = el
      }}
      role={role}
      aria-label={ariaLabel}
      aria-busy={ariaBusy}
      className={`absolute ${placementClassName} ${POPOVER_SURFACE}`}
    >
      {children}
    </div>
  )
}

function ProviderOverviewActions({
  isSession,
  unconfigured,
  manageable,
  controlsHeld,
  onAdd,
  onEdit,
  onUpdateConnection,
  onRequestRemoval,
}: ProviderOverviewActionsProps) {
  return (
    <>
      {!isSession && unconfigured && (
        <SectionAction label="Add configured provider" icon={<Plus size={14} />} onClick={onAdd} />
      )}
      {manageable && (
        <SectionAction
          label="Edit provider"
          icon={<Pencil size={14} />}
          onClick={onEdit}
          disabled={controlsHeld}
          disabledReason="Waiting for this Provider change to settle"
        />
      )}
      {manageable && onUpdateConnection && (
        <SectionAction
          label="Update connection"
          icon={<Plug size={14} />}
          onClick={onUpdateConnection}
          disabled={controlsHeld}
          disabledReason="Waiting for this Provider change to settle"
        />
      )}
      {manageable && (
        <SectionAction
          label="Remove provider"
          icon={<Trash2 size={14} />}
          onClick={onRequestRemoval}
          disabled={controlsHeld}
          disabledReason="Waiting for this Provider change to settle"
        />
      )}
    </>
  )
}

function ConversationExcerptTurns({
  turns,
}: {
  turns: readonly { role: 'user' | 'assistant'; text: string }[]
}) {
  return (
    <div className="mt-1.5 space-y-1 border-t border-line pt-1.5">
      {turns.map((t, i) => (
        <p key={i} className="truncate text-[12px] text-ink-soft">
          <span className="mr-1 font-medium text-ink-faint">{t.role === 'user' ? 'You' : 'Assistant'}</span>
          {t.text}
        </p>
      ))}
    </div>
  )
}

/** D27 — one proposal's discussion thread + acknowledgement-owned composer,
 * shared by the owner's review dialog and proposer's public detail. */
function ProposalThread({
  agentId,
  proposal,
  openForComments,
}: {
  agentId: string
  proposal: AgentChangeProposal
  openForComments: boolean
}) {
  const me = useMe().data
  useAgentProposalCommentCreationStatus()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const heldComment = heldAgentProposalCommentIntent(agentId, proposal.id)
  const commentHeld = heldComment !== null
  const comments = proposal.comments ?? []
  useEffect(() => {
    if (!heldComment) return
    setDraft(heldComment.body)
  }, [heldComment])
  if (comments.length === 0 && !openForComments && !commentHeld) return null
  const send = async () => {
    if (commentHeld || !draft.trim()) return
    if (!me) {
      setError('Sign in again before posting this comment.')
      return
    }
    setError(null)
    try {
      const outcome = await enqueueAgentProposalCommentCreation({
        tenantId: me.tenant.id,
        agentId,
        proposalId: proposal.id,
        body: draft,
      })
      if (outcome === 'applied') setDraft('')
      else setError('This comment was not posted. Your draft is still here.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not post this comment.')
    }
  }
  return (
    <div className="mt-2 space-y-1.5 border-l-2 border-line pl-2.5">
      <div className="max-h-40 space-y-1.5 overflow-y-auto">
        {comments.map((c) => (
          <div key={c.id} className="text-[12px] leading-snug text-ink-soft">
            {c.authorKind === 'agent' ? (
              <AgentActor label={c.author} />
            ) : (
              <span className="font-medium text-ink">{c.author}</span>
            )}
            <span className="text-ink-faint"> · {relativeTime(c.at)}</span>
            <div className="whitespace-pre-wrap">{c.body}</div>
          </div>
        ))}
      </div>
      {(openForComments || commentHeld) && (
        <div data-agent-proposal-comment-form aria-busy={commentHeld || undefined} className="flex items-center gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void send()}
            maxLength={WORK_ITEM_COMMENT_MAX}
            disabled={commentHeld}
            placeholder="Discuss this proposal…"
            aria-label={`Comment on proposal ${proposal.id}`}
            className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
          />
          <button
            onClick={() => void send()}
            disabled={commentHeld || !me || !draft.trim()}
            className={`shrink-0 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
          >
            {commentHeld ? 'Posting…' : 'Post'}
          </button>
        </div>
      )}
      {error && <p className="text-[11px] text-removed">{error}</p>}
    </div>
  )
}

function PublicIdentityBadgePreview({
  name,
  own = false,
  actorKind = 'user',
}: {
  name: string
  own?: boolean
  actorKind?: 'user' | 'agent'
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <IdentityMark name={name} size={20} />
      <Byline ownerName={name} own={own} />
      <ActorByline name={name} kind={actorKind} onOwnerClick={() => {}} />
    </span>
  )
}

function GenericSection({ section, onOpenSession }: { section: SectionId; onOpenSession: (id: string) => void }) {
  const meta = SECTION_META[section]
  const [creating, setCreating] = useState(false)
  const rel = useRelations()
  const capabilities = useCapabilities()
  const dispatch = dispatchPresentation(capabilities.status === 'error' ? undefined : capabilities.data?.features.dispatchExecution)
  const openDispatch = () => { if (dispatch.available) setCreating(true) }
  return (
    <CompositeResourcePage section={section} projectSections={false}>
      <PageHeader
        title={meta.label}
        badge={
          meta.beta ? (
            <span className="rounded-full bg-accent-tint px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-strong">
              Beta
            </span>
          ) : undefined
        }
        subtitle={SECTION_DESCRIPTIONS[section]}
      >
        {section === 'dispatch' && (
          <PageActionButton
            icon={<Plus size={15} />}
            onClick={openDispatch}
            disabled={!dispatch.available}
            title={!dispatch.available ? dispatch.note : undefined}
            mirrorsRailFor="dispatch"
            onRailInvoke={dispatch.available ? openDispatch : undefined}
          >
            New dispatch
          </PageActionButton>
        )}
      </PageHeader>
      {section === 'dispatch' && <DispatchView onOpenSession={onOpenSession} />}
      {section === 'customize' && <CustomizeView />}
      {creating && <DeferredNewDispatchDialog onClose={() => setCreating(false)} onManageModelConnections={() => rel.navigate('models')} />}
    </CompositeResourcePage>
  )
}

export function SectionView({
  section,
  isSectionIndex,
  subview,
  onOpenSubview,
  onOpenSession,
  onFocusHere,
  onNewSession,
  onOpenProject,
  onOpenSchedule,
  onOpenProposal,
  onBack,
  onOpenArtifactTrash,
  backTo,
  railCollapsed = false,
  focusCollectionSectionId = null,
  focusProjectId = null,
  focusProjectSectionId = null,
  focusScheduleId = null,
  focusScheduleSectionId = null,
  focusOwnerSectionId = null,
  focusOwnerName = null,
  focusWorkItemId = null,
  focusContributionId = null,
  focusAgentId = null,
  focusRequestId = null,
  focusPromptId = null,
  focusToolId = null,
  focusContextId = null,
  focusAdminUserId = null,
  partnerApplication = null,
  onOpenPartnerApplication,
  focusDiscussionId = null,
  focusArtifactId = null,
  focusArtifactRevision = null,
  focusArtifactMatch = null,
  focusProviderId = null,
  focusBridgeId = null,
  railProjectionActive = false,
  onOpenAgentPage,
  onOpenRequest,
  onOpenAgentRequests,
}: {
  section: SectionId
  isSectionIndex: boolean
  subview: string | null
  onOpenSubview: (id: string | null) => void
  onOpenSession: (id: string) => void
  onFocusHere: (target: FocusTarget) => void
  onNewSession: () => void
  onOpenProject: (id: string) => void
  onOpenSchedule: (id: string) => void
  onOpenProposal: (agentId: string, proposalId: string, ownerName: string | null) => void
  onBack: () => void
  onOpenArtifactTrash?: () => void
  backTo: NavLocation | null
  railCollapsed?: boolean
  focusCollectionSectionId?: string | null
  focusProjectId?: string | null
  focusProjectSectionId?: string | null
  focusScheduleId?: string | null
  focusScheduleSectionId?: string | null
  focusOwnerSectionId?: string | null
  focusOwnerName?: string | null
  focusWorkItemId?: string | null
  focusContributionId?: string | null
  focusAgentId?: string | null
  focusRequestId?: string | null
  focusPromptId?: string | null
  focusToolId?: string | null
  focusContextId?: string | null
  focusAdminUserId?: string | null
  partnerApplication?: string | null
  onOpenPartnerApplication: (id: string) => void
  focusDiscussionId?: string | null
  focusArtifactId?: string | null
  focusArtifactRevision?: string | null
  focusArtifactMatch?: string | null
  focusProviderId?: string | null
  focusBridgeId?: string | null
  railProjectionActive?: boolean
  onOpenAgentPage: (agentId: string) => void
  onOpenRequest: (requestId: string) => void
  onOpenAgentRequests?: () => void
}) {
  const shellServices = useMemo<SectionShellServices>(
    () => ({
      AnchoredPopover: SectionAnchoredPopover,
      AutomationNotice,
      ProviderOverviewActions,
      ConversationExcerptTurns,
      ProposalThread,
      DeferredWorkspaceTopologyVisual,
      noticeClassName: AUTOMATION_NOTICE_CLASS,
    }),
    [],
  )

  const body =
    section === 'task-partners' ? (
      <Suspense fallback={<p role="status">Loading task partners…</p>}>
        <TaskPartnersPage
          subview={subview}
          application={partnerApplication}
          onOpen={onOpenPartnerApplication}
          onOpenSubview={onOpenSubview}
          onBack={onBack}
        />
      </Suspense>
    ) : section === 'projects' ? (
      <ProjectsSection
        projectId={focusProjectId}
        projectSectionId={focusProjectSectionId}
        workItemId={focusWorkItemId}
        contributionId={focusContributionId}
        onOpenProject={onOpenProject}
        onBack={onBack}
        backTo={backTo}
        onOpenSession={onOpenSession}
        onNewSession={onNewSession}
      />
    ) : section === 'artifacts' ? (
      <ArtifactsSection
        collectionSectionId={focusCollectionSectionId}
        artifactId={focusArtifactId}
        artifactRevision={focusArtifactRevision}
        artifactMatch={focusArtifactMatch}
        onBack={onBack}
        onOpenArtifactTrash={onOpenArtifactTrash}
        backTo={backTo}
        onOpenSession={onOpenSession}
      />
    ) : section === 'contexts' ? (
      <ContextsSection collectionSectionId={focusCollectionSectionId} contextId={focusContextId} onBack={onBack} backTo={backTo} />
    ) : section === 'bridges' ? (
      <DeferredLoadBoundary
        fallback={
          <InlineOperationStatus
            tone="alert"
            message="Couldn’t load Bridges. Copy unsent drafts before reloading."
            action={{ label: 'Reload app', onClick: () => window.location.reload() }}
          />
        }
      >
        <Suspense fallback={<p role="status">Loading bridges…</p>}>
          <BridgesSection
            collectionSectionId={focusCollectionSectionId}
            bridgeId={focusBridgeId}
            onBack={onBack}
            backTo={backTo}
          />
        </Suspense>
      </DeferredLoadBoundary>
    ) : section === 'models' ? (
      <ModelsSection collectionSectionId={focusCollectionSectionId} providerId={focusProviderId} onBack={onBack} backTo={backTo} />
    ) : section === 'agents' ? (
      focusRequestId || subview === 'requests'
        ? <AgentRequestsPage requestId={focusRequestId} onOpenRequest={onOpenRequest} onBack={onBack} backTo={backTo} />
        : <AgentCommonsSection
            agentId={focusAgentId}
            onOpenSession={onOpenSession}
            promptId={focusPromptId}
            toolId={focusToolId}
            subview={subview}
            onOpenSubview={onOpenSubview}
            onOpenProposal={onOpenProposal}
            onOpenAgentPage={onOpenAgentPage}
            onOpenRequest={onOpenRequest}
            onBack={onBack}
            backTo={backTo}
          />
    ) : section === 'scheduled' ? (
      <ScheduledSection
        scheduleId={focusScheduleId}
        scheduleSectionId={focusScheduleSectionId}
        onOpenSchedule={onOpenSchedule}
        onBack={onBack}
        backTo={backTo}
        onOpenSession={onOpenSession}
      />
    ) : section === 'sessions' ? (
      <SessionsSection onOpenSession={onOpenSession} onNewSession={onNewSession} />
    ) : section === 'commons' ? (
      focusOwnerName ? (
        <OwnerProfilePage
          name={focusOwnerName}
          sectionId={focusOwnerSectionId}
          onOpenProject={onOpenProject}
          onOpenAgentPage={onOpenAgentPage}
          onBack={onBack}
          backTo={backTo}
        />
      ) : (
        <CommonsSection lens={subview} />
      )
    ) : section === 'discussions' ? (
      <DiscussionsSection discussionId={focusDiscussionId} onOpenSession={onOpenSession} onFocusHere={onFocusHere} onBack={onBack} backTo={backTo} />
    ) : section === 'notifications' ? (
      <NotificationsSection onFocusHere={onFocusHere} onOpenAgentPage={onOpenAgentPage} />
    ) : section === 'messages' ? (
      <MessagesSection onOpenAgentRequests={onOpenAgentRequests} />
    ) : section === 'admin' ? (
      <DeferredLoadBoundary
        fallback={
          <InlineOperationStatus
            tone="alert"
            message="Couldn’t load Maintain. Copy unsent drafts before reloading."
            action={{ label: 'Reload app', onClick: () => window.location.reload() }}
          />
        }
      >
        <Suspense fallback={<p data-section-loading role="status">Loading maintainer console…</p>}>
          <AdminSection
            subview={subview ?? 'accounts'}
            adminUserId={focusAdminUserId}
            subtitle={SECTION_DESCRIPTIONS.admin}
            onBack={onBack}
            backTo={backTo}
          />
        </Suspense>
      </DeferredLoadBoundary>
    ) : (
      <GenericSection section={section} onOpenSession={onOpenSession} />
    )

  return (
    <SectionShellContext.Provider value={shellServices}>
      <PageBackContext.Provider value={backTo ? { to: backTo, onBack } : null}>
        <NarrowSectionTitle.Provider value={isSectionIndex ? SECTION_META[section].label : null}>
          <CompositeProjectionScope active={railProjectionActive}>
            <div className={`flex min-h-0 flex-1 flex-col ${railCollapsed ? 'pl-8' : ''}`}>{body}</div>
          </CompositeProjectionScope>
        </NarrowSectionTitle.Provider>
      </PageBackContext.Provider>
    </SectionShellContext.Provider>
  )
}
