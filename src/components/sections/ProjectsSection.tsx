import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DeferredChangesPanel } from '../DeferredChangesPanel.tsx'
import { AuthoritySieveAndBulletCard, CoordinationGovernanceStrip, ProjectPulseBand, SubGoalLeaseHorizonBar } from '../DeferredResourceVisuals.tsx'
import { canStopScheduleRun, SCHEDULE_RUN_STOP_LABEL, SCHEDULE_RUN_STOP_SCOPE } from '../../lib/scheduleRunStopPresentation.ts'
import { AlertCircle, Award, Box, Check, ChevronRight, FileText, Folder, FolderGit2, Globe, Lock, MessageSquare, MinusCircle, Pencil, Play, Plug, Plus, Square, Trash2, X } from 'lucide-react'
import type { AddedContext } from '../../types'
import { SECTION_DESCRIPTIONS } from '../../lib/sectionDescriptions'
import { audienceLabel } from '../../lib/audienceLabel'
import { collectionEmptyCopy } from '../../lib/collectionEmpty'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { addedToProjectContexts, contextsToConnectors, projectContextTone } from '../../lib/projectContext'
import { AddContextButton } from '../AddContextButton'
import { INLINE_ACTION_CLASS } from '../../lib/inlineAction'
import { useDisclosure } from '../../lib/useDisclosure'
import { DOOR_CLASS } from '../../lib/textDoor'
import { ROW_DETAIL_CLASS } from '../../lib/rowDetail.ts'
import { SOFT_BUTTON_CLASS } from '../../lib/button'
import { FORM_INPUT_CLASS } from '../../lib/formInput'
import { GrantsPanel } from '../GrantsPanel'
import { Tooltip } from '../Tooltip'
import { ConfirmDialog } from '../ConfirmDialog'
import { mentionHint, workItemVoices } from '../../lib/mentionPicker'
import { useMentionPicker } from '../../lib/useMentionPicker'
import { ActorByline, AgentActor, Byline, OwnerLink } from '../PublicFace'
import { Spinner } from '../Spinner'
import { BackButton } from '../BackButton'
import { PageActionButton } from '../PageActionButton'
import { CompositePageControls, CompositeResourcePage, MainCollectionTemplate, ResourcePageActions as SectionActions, ResourcePageHeader as PageHeader, ResourcePageList as CardList, ResourcePageSection as FoldSection, ResourcePageSynopsisRow as SynopsisRow, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { SectionFilterMenu } from '../SectionFilterMenu'
import { SessionFilterMenu } from '../SessionFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { projectSection, type ProjectSectionId } from '../../lib/compositeSections'
import { usePendingFocus, useFocusFlash, FOCUS_FLASH_CLASS } from '../../lib/focusContext'
import { useSectionFilter } from '../../lib/useSectionFilter'
import { useSessionFilter } from '../../lib/useSessionFilter'
import { groupProjects, listProjects } from '../../lib/sectionLists'
import { collectionProjectionItems, partitionedCollectionProjection } from '../../lib/collectionProjection'
import { clampSessionFilter, filterSessions } from '../../lib/sessionFilter'
import { relativeTime, shortRelativeTime } from '../../lib/relativeTime'
import { countOr } from '../../lib/countLabel'
import { Chip } from '../Chip'
import { RowMenu, type RowMenuItem } from '../RowMenu'
import { useContextCatalog } from '../../api/contextCatalog.ts'
import type { Project, ProjectContext, ScheduledTask, ScheduleTemplate } from '../../../contract/cowork.ts'
import { useMe, useWatchState, useAgents, useCommissions, useCommissionAuthority, useOpenSubGoals, useContributions, useSocialProposals, useGrants, useDelegations, useAttention, useMyOrgs, useProjectSubGoals, useProviders, useProjects, useRelationGraph, useScheduleTemplates, useSchedules, useSessions } from '../../api/hooks.ts'
import { resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { keys } from '../../api/keys.ts'
import { isScheduleMutationHeld, toggleScheduleEnabled, useScheduleMutationStatus } from '../../controller/scheduleMutations'
import { enqueueScheduleDeletion, isScheduleDeletionHeld, ROUTINE_DELETE_SCOPE, ROUTINE_MUTATION_WAIT, useScheduleDeletionStatus } from '../../controller/scheduleDeletionMutations'
import { enqueueScheduleRun, isScheduleRunHeld, useScheduleRunStatus } from '../../controller/scheduleRunMutations'
import { enqueueScheduleRunStop, isScheduleRunStopHeldForTask, useScheduleRunStopStatus } from '../../controller/scheduleRunStopMutations'
import { enqueueScheduleCreation } from '../../controller/scheduleCreationMutations'
import type { RevisionedMutationOutcome } from '../../controller/revisionedMutationCore'
import { SHARING_MUTATION_WAIT } from '../../controller/grantMutations.ts'
import { isCommissionMutationHeld, useCommissionMutationStatus } from '../../controller/commissionMutations'
import { COMMISSION_DELETE_SCOPE, enqueueCommissionDeletion, heldCommissionDeletions, isCommissionDeletionHeld, useCommissionDeletionStatus } from '../../controller/commissionDeletionMutations.ts'
import { enqueueOpenWorkCreation, heldOpenWorkIntent, useOpenWorkCreationStatus } from '../../controller/openWorkCreationMutations.ts'
import { enqueueWorkItemCommentCreation, heldWorkItemCommentIntent, useWorkItemCommentCreationStatus } from '../../controller/workItemCommentCreationMutations.ts'
import { useAppliedWorkItemComment } from '../../controller/useAppliedWorkItemComment.ts'
import { WORK_ITEM_RETRACTION_SCOPE, enqueueWorkItemRetraction, isWorkItemRetractionHeld, useWorkItemRetractionStatus } from '../../controller/workItemRetractionMutations.ts'
import { enqueueProjectSubGoalClaim, heldProjectSubGoalClaimIntent, isProjectSubGoalClaimScopeHeld, useProjectSubGoalClaimStatus } from '../../controller/projectSubGoalClaimMutations.ts'
import { enqueueProjectSubGoalRelease, isProjectSubGoalReleaseHeld, isProjectSubGoalReleaseScopeHeld, useProjectSubGoalReleaseStatus } from '../../controller/projectSubGoalReleaseMutations.ts'
import { PROJECT_ROLES, PROJECT_EFFECT_TYPES, OPEN_WORK_FIELD_MAX, WORK_ITEM_COMMENT_MAX, SELF_PROJECT_HOLDER, type MyOrg, type OpenSubGoal, type Commission, type ProjectEffectType, type ProjectRole } from '../../../contract/index.ts'
import { InlineOperationStatus } from '../InlineOperationStatus'
import { DeferredCommissionDialog } from '../DeferredCommissionDialog.tsx'
import { DeferredCommissionAdd as CommissionAdd } from '../DeferredCommissionAdd.tsx'
import { DeferredCommissionMcpApprovalPanel } from '../DeferredCommissionMcpApprovalPanel.tsx'
import { isCommissionMcpHeld, useCommissionMcpMutationStatus } from '../../controller/commissionMcpMutationState.ts'
import { FormDialog, FormField } from '../FormDialog.tsx'
import { resolvedByCommission, resolvedWorkKindLabel, type CommissionTrackRecordSummary } from '../../lib/commissionTrackRecord'
import { useRelations } from '../../controller/useRelations'
import { HOVER_REVEAL, SECTION_REVEAL_GROUP } from '../../lib/hoverReveal'
import { SectionAction } from '../SectionAction'
import { useSectionShell, useContextDoor, renderCommentBody, WatchToggle, leaseLabel, DiscussionsPanel, useRecordView, CardActions, ToolGlyph, ScheduleCreationFeedback, NewScheduleRow, SearchBox, Empty, Toggle } from './sectionShared.tsx'
import { WorkItemPage, ContributionPage, AttentionPanel } from './ProjectContributionsSection.tsx'

const DeferredDelegationPanel = lazy(() => import('../DelegationPanel').then(({ DelegationPanel }) => ({ default: DelegationPanel })))

/** Keep the shared section anatomy while its controls load. A bare status row
 * moved the neighboring Land button between pointer-down and pointer-up. */
function DelegationPanelPlaceholder({ failed = false }: { failed?: boolean }) {
  return (
    <FoldSection
      title="Delegation"
      defaultFolded
      summary={<span role={failed ? 'alert' : 'status'}>{failed ? 'Couldn’t load Delegation controls. Open for recovery.' : 'Loading Delegation controls…'}</span>}
    >
      {failed
        ? <InlineOperationStatus tone="alert" message="Couldn’t load Delegation controls. Opening the panel does not send changes. Held edits remain available in recovery. Reloading clears unsent drafts and in-memory recovery; copy your draft and check saved versions afterward." action={{ label: 'Reload app', onClick: () => window.location.reload() }} />
        : <InlineOperationStatus tone="status" message="Loading Delegation controls…" />}
    </FoldSection>
  )
}

class DelegationPanelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <DelegationPanelPlaceholder failed />
      : this.props.children
  }
}

const TaskWorkList = lazy(() => import('../TaskWorkPage').then(module => ({default: module.TaskWorkList})))

/* The dynamic back button — returns to the previous page in navigation history
 * (not a fixed structural parent) and names that destination — now lives in
 * src/components/BackButton.tsx (ADAPT-18): the conversation title bar wears
 * the same control for a session opened from a page, so it left this file. */

/* ─────────────────────────── Projects ─────────────────────────── */

function SessionsSection({
  onOpenSession,
  onNewSession,
}: {
  onOpenSession: (id: string) => void
  onNewSession: () => void
}) {
  const sessions = useSessions().data ?? []
  const relations = useRelations()
  const projects = relations.allProjects()
  const projectIds = new Set(projects.map((project) => project.id))
  const [rawFilter, setFilter] = useSessionFilter()
  const filter = clampSessionFilter(rawFilter, projectIds)
  const projectName = (projectId: string) =>
    projects.find((project) => project.id === projectId)?.name ?? 'Project'
  const { groups } = filterSessions(sessions, filter, {
    projectIdOf: relations.projectIdForSession,
    projectName,
    now: Date.now(),
  })
  const projection = partitionedCollectionProjection({
    section: 'sessions',
    fallbackLabel: 'Sessions',
    empty: collectionEmptyCopy('sessions', sessions.length),
    itemNoun: 'session',
    presentation: 'static',
    groups: groups.map((group) => ({
      key: group.key,
      label: group.label,
      items: collectionProjectionItems(
        group.sessions,
        (session) => session.id,
        (session) => session.title,
      ),
    })),
  })

  return (
    <CompositeResourcePage section="sessions">
      <PageHeader title="Sessions" subtitle={SECTION_DESCRIPTIONS.sessions}>
        <PageActionButton
          icon={<Plus size={15} />}
          onClick={onNewSession}
          mirrorsRailFor="sessions"
          onRailInvoke={onNewSession}
        >
          New session
        </PageActionButton>
      </PageHeader>
      <CompositePageControls
        section="sessions"
        filter={<SessionFilterMenu filter={filter} onChange={setFilter} projects={projects} placement="page" />}
      />
      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => (
          <SynopsisRow
            title={item.value.title}
            description={item.value.preview}
            meta={`${item.value.pinned ? 'Pinned · ' : ''}${relativeTime(item.value.updatedAt ?? item.value.createdAt)}`}
            onOpen={() => onOpenSession(item.value.id)}
          />
        )}
      />
    </CompositeResourcePage>
  )
}

function ProjectsSection({
  projectId,
  projectSectionId,
  workItemId,
  contributionId,
  onOpenProject,
  onBack,
  backTo,
  onOpenSession,
  onNewSession,
}: {
  /** Which project detail to show (null = the list) — the controlled source of
   *  truth, set by the controller however the detail was reached. */
  projectId: string | null
  /** One addressable section inside the Project (null = the overview). */
  projectSectionId?: string | null
  /** A work item's own page inside that project (null = the project page). */
  workItemId?: string | null
  /** A contribution's own page inside that project (null = the project page). */
  contributionId?: string | null
  onOpenProject: (id: string) => void
  onBack: () => void
  backTo: NavLocation | null
  onOpenSession: (id: string) => void
  onNewSession: () => void
}) {
  const [query, setQuery] = useState('')
  // Ownership band + order come from one live Filter & sort value (UI-19/UI-37),
  // projected in both the rail row and this composite page. The controls are
  // synchronized views, never the old independent page-sort / rail-facet split.
  const [filter] = useSectionFilter('projects')
  const [creating, setCreating] = useState(false)
  const [creatingProject, setCreatingProject] = useState(false)
  const rel = useRelations()
  const projectsQ = useProjects()
  const relationsQ = useRelationGraph()
  // FWD-6: the caller's org seats — the New-project owner picker's options and
  // the "Your organizations" band's membership test (matched by tenant id; the
  // projection keeps `tenantId` on every seat-visible row).
  const myOrgs = useMyOrgs().data ?? []
  const myOrgIds = new Set(myOrgs.map((o) => o.tenant.id))
  // Includes projects created mid-conversation (the relation graph's extras), so a freshly
  // created project shows in the list and opens to its detail like any seed one.
  const projects = rel.allProjects()

  // Create a project from the dialog without inventing identity in the browser:
  // the server returns the addressed Project plus its acknowledged graph, then
  // this pane opens that exact id. The shared relation queue retains the request
  // and idempotency key across Retry, so an uncertain response cannot duplicate.
  // `ownerTenantId` (FWD-6 O-D4): undefined = the caller's own namespace (the
  // fixed absence, INV-9); an org id = the picker's explicit, validated choice.
  const createProject = (name: string, description: string, ownerTenantId?: string) => {
    if (creatingProject) return
    setCreatingProject(true)
    void rel.createProject({
      name,
      description,
      ...(ownerTenantId ? { ownerTenantId } : {}),
    }).then((outcome) => {
      setCreatingProject(false)
      if (outcome.kind !== 'created') {
        setCreating(false)
        return
      }
      setCreating(false)
      onOpenProject(outcome.resource.id)
    })
  }

  const open = projectId ? (projects.find((p) => p.id === projectId) ?? null) : null
  if (open && workItemId)
    return <WorkItemPage project={open} workItemId={workItemId} onBack={onBack} backTo={backTo} onOpenSession={onOpenSession} />
  if (open && contributionId)
    return (
      <ContributionPage
        // Keyed so per-page composer state (the envelope form, the note draft)
        // can never leak from one contribution to another at the same pane
        // position — the propose composer is authorization-bearing.
        key={contributionId}
        project={open}
        contributionId={contributionId}
        onBack={onBack}
        backTo={backTo}
        onOpenSession={onOpenSession}
      />
    )
  if (open)
    return (
      <ProjectDetail
        project={open}
        sectionId={projectSectionId}
        onBack={onBack}
        backTo={backTo}
        onOpenSession={onOpenSession}
        onNewSession={onNewSession}
      />
    )
  if (projectId) {
    return (
      <UnavailableResourcePage
        title="Project"
        state={resolveResourceUnavailable([projectsQ, relationsQ])}
        message="This project isn’t visible from this account (or no longer exists)."
        backTo={backTo ?? { kind: 'section', section: 'projects', projectId: null, scheduleId: null }}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.projects, keys.relations])}
      />
    )
  }

  const needle = query.trim().toLowerCase()
  // The SAME list the rail's project children show, through the same function —
  // facet applied, then ordered — narrowed further by this page's own search
  // (search is not a facet: it's a transient query, not a standing choice).
  const sorted = listProjects(projects, filter, myOrgIds).filter(
    (p) =>
      needle === '' ||
      p.name.toLowerCase().includes(needle) ||
      p.description.toLowerCase().includes(needle),
  )
  // Yours vs your orgs vs the commons (shared-surface UI model): an ORG-owned
  // project is reached through a seat (FWD-6 — banded under "Your organizations",
  // whatever your role); a FOREIGN shared project is a different relationship —
  // browsable, not yours; explicit read grants need not admit contributors.
  // Neither interleaves with your own. The bands
  // survive the filter move: picking one facet leaves exactly one band standing,
  // and the all view still shows the three in order.
  const projectGroups = groupProjects(sorted, myOrgIds)
  const projectEmpty = query.trim()
    ? `No projects match “${query.trim()}”.`
    : filter.facet === 'shared'
      ? 'No projects shared with you yet — projects other people share with you show here.'
      : filter.facet === 'org'
        ? 'No organization projects yet — a project owned by an org you have a seat in shows here.'
        : 'No projects yet — create one to group related work.'
  const projection = partitionedCollectionProjection({
    section: 'projects',
    fallbackLabel: 'Projects',
    empty: projectEmpty,
    itemNoun: 'project',
    presentation: 'foldable',
    groups: projectGroups.map((group) => ({
      key: group.key,
      label: group.label,
      description: group.key === 'org'
        ? "Projects owned by organizations you belong to — a seat, not a switch (the byline is the org's page)."
        : group.key === 'shared'
          ? 'Projects shared with you — open a project to see its content and available actions.'
          : undefined,
      items: collectionProjectionItems(
        group.projects,
        (project) => project.id,
        (project) => project.name,
      ),
    })),
  })

  return (
    <CompositeResourcePage section="projects">
      <PageHeader title="Projects">
        <PageActionButton
          icon={<Plus size={15} />}
          onClick={() => setCreating(true)}
          mirrorsRailFor="projects"
          onRailInvoke={() => setCreating(true)}
        >
          New project
        </PageActionButton>
      </PageHeader>
      <CompositePageControls
        section="projects"
        filter={<SectionFilterMenu section="projects" placement="page" />}
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search projects…" mirrorsRailFor="projects" />}
      />
      {/* Relationship bands and their row placement are instantiated by the
          same projection grammar the rail consumes. */}
      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => {
          const realSchedules = rel.schedulesForProject(item.value.id)
          const realNames = new Set(realSchedules.map((t) => t.name))
          const staticCount = item.value.scheduled.filter((s) => !realNames.has(s.name)).length
          return (
            <ProjectRow
              project={item.value}
              routineCount={realSchedules.length + staticCount}
              sessionCount={rel.sessionsForProject(item.value.id).length}
              onOpen={() => onOpenProject(item.value.id)}
            />
          )
        }}
      />
      {creating && (
        <NewProjectDialog
          orgs={myOrgs}
          busy={creatingProject}
          waitingForRecovery={creatingProject && !!rel.mutation.error}
          onCreate={createProject}
          onClose={() => setCreating(false)}
        />
      )}
    </CompositeResourcePage>
  )
}

/** The "New project" form — a centered modal for the transient create act: a
 *  required name, an optional description, and — when the caller holds org
 *  seats (FWD-6 O-D4) — an OWNER picker: "You" (the default pre-selection; the
 *  request then omits ownerTenantId, the fixed INV-9 absence) or one of your
 *  orgs (the request carries the concrete, validated id). */
function NewProjectDialog({
  orgs,
  busy,
  waitingForRecovery,
  onCreate,
  onClose,
}: {
  orgs: MyOrg[]
  busy: boolean
  waitingForRecovery: boolean
  onCreate: (name: string, description: string, ownerTenantId?: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [owner, setOwner] = useState('') // '' = You (the person namespace)

  const canCreate = name.trim().length > 0 && !busy
  const submit = () => {
    if (canCreate) onCreate(name.trim(), description.trim(), owner || undefined)
  }

  return (
    <FormDialog
      title="New project"
      icon={<Box size={18} className="text-cap-workspace" />}
      submitLabel={waitingForRecovery ? 'Waiting for recovery…' : busy ? 'Creating…' : 'Create project'}
      submitIcon={<Plus size={15} />}
      canSubmit={canCreate}
      onSubmit={submit}
      onClose={busy ? () => {} : onClose}
      busy={busy}
    >
      <FormField label="Name">
        <input
          value={name}
          disabled={busy}
          maxLength={160}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
          }}
          placeholder="e.g. Insights dashboard"
          className={FORM_INPUT_CLASS}
        />
      </FormField>
      {/* This field IS the project's About section (2026-08-13) — one text, not
          a subtitle that a longer "readme" would later replace. So the copy has
          to ask for what it now gets: the placeholder is the one the About
          editor uses, because they are the same editor at two moments. Left
          `optional`, which stays true — but a field labelled "what this groups
          together" collects a subtitle, and a subtitle is what About was full
          of before the merge. */}
      <FormField label="Description" optional>
        <textarea
          value={description}
          disabled={busy}
          maxLength={10_000}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          placeholder="What is this project, and how does one contribute? (public — every viewer reads this)"
          className={`${FORM_INPUT_CLASS} resize-none leading-relaxed`}
        />
      </FormField>
      {orgs.length > 0 && (
        <FormField label="Owner">
          <select
            aria-label="Project owner"
            value={owner}
            disabled={busy}
            onChange={(e) => setOwner(e.target.value)}
            className={FORM_INPUT_CLASS}
          >
            <option value="">You (your namespace)</option>
            {orgs.map((o) => (
              <option key={o.tenant.id} value={o.tenant.id}>
                {o.tenant.name}
              </option>
            ))}
          </select>
        </FormField>
      )}
    </FormDialog>
  )
}

function ProjectRow({
  project,
  routineCount,
  sessionCount,
  onOpen,
}: {
  project: Project
  routineCount: number
  sessionCount: number
  onOpen: () => void
}) {
  return (
    <SynopsisRow
      compactDescription
      title={project.name}
      description={
        <>
          {project.own === false && <><Byline ownerName={project.ownerName} own={false} /> · </>}
          {project.guardianId && <span className="font-medium text-ink-soft">Guarded · </span>}
          {project.description}
        </>
      }
      meta={<>
        {routineCount > 0 && <span className="@max-xl:hidden">{routineCount} routine{routineCount === 1 ? '' : 's'} · </span>}
        <span className="@max-lg:hidden">{shortRelativeTime(project.updatedAt)} · </span>
        <span className={sessionCount === 0 ? '@max-lg:hidden' : undefined}>{sessionCount} session{sessionCount === 1 ? '' : 's'}</span>
      </>}
      onOpen={onOpen}
    />
  )
}

const CONTEXT_ICON: Record<ProjectContext['kind'], typeof Folder> = {
  folder: Folder,
  repo: FolderGit2,
  connector: Plug,
  doc: FileText,
}

function ProjectDetail({
  project,
  sectionId,
  onBack,
  backTo,
  onOpenSession,
  onNewSession,
}: {
  project: Project
  sectionId?: string | null
  onBack: () => void
  backTo: NavLocation | null
  onOpenSession: (id: string) => void
  onNewSession: () => void
}) {
  const { AutomationNotice } = useSectionShell()
  const rel = useRelations()
  const tenantId = useMe().data?.tenant.id
  const projectLocationRef = useRef(`${project.id}\0${sectionId ?? ''}`)
  projectLocationRef.current = `${project.id}\0${sectionId ?? ''}`
  const projectMountedRef = useRef(false)
  useEffect(() => {
    projectMountedRef.current = true
    return () => { projectMountedRef.current = false }
  }, [])
  useRecordView('project', project.id)
  useScheduleMutationStatus()
  useScheduleDeletionStatus()
  useScheduleRunStatus()
  useScheduleRunStopStatus()
  const convs = rel.sessionsForProject(project.id)
  const artifacts = rel.artifactsForProject(project.id)
  const contexts = rel.contextsForProject(project.id)

  // The project's recurring runs split two ways: the *real* routines the relation
  // graph links here (full ScheduledTask — togglable, runnable, openable) and the
  // hand-authored seed cadences that aren't backed by a real task (shown static).
  const realSchedules = rel.schedulesForProject(project.id)
  const realNames = new Set(realSchedules.map((t) => t.name))
  const staticSchedules = project.scheduled.filter((s) => !realNames.has(s.name))
  const hasSchedules = realSchedules.length > 0 || staticSchedules.length > 0

  const scheduleMutationHeld = (id: string) =>
    isScheduleMutationHeld(id) || isScheduleDeletionHeld(id) || isScheduleRunHeld(id) || isScheduleRunStopHeldForTask(id)
  const toggleEnabled = (id: string, enabled: boolean) => {
    if (!scheduleMutationHeld(id)) void toggleScheduleEnabled(id, !enabled)
  }
  const runNow = (id: string) => {
    const task = realSchedules.find((schedule) => schedule.id === id)
    if (!task || scheduleMutationHeld(id) || task.runs.some((run) => run.status === 'running')) return
    void enqueueScheduleRun(id)
  }
  const stopRun = (scheduleId: string, runId: string) => {
    if (scheduleMutationHeld(scheduleId)) return
    void enqueueScheduleRunStop({ scheduleId, runId })
  }

  // ── Scheduled-run CRUD — all on existing primitives, no new backend op ──
  // Create: mint a routine from a template (lands paused), link it to this project,
  // then drill into its detail to edit cadence/steps (the Scheduled section's own
  // "new schedule" path). Link/unlink move only the project↔schedule edge in the
  // relation graph; delete destroys the routine globally.
  const createSchedule = async (tpl: ScheduleTemplate): Promise<ProjectScheduleCreateOutcome> => {
    if (!tenantId) return 'discarded'
    const origin = projectLocationRef.current
    const created = await enqueueScheduleCreation({ tenantId, seed: tpl.seed })
    if (created.outcome === 'discarded') return 'discarded'
    const outcome = await linkSchedule({ id: created.taskId, name: tpl.seed.name })
    if (outcome === 'applied') {
      if (projectMountedRef.current && projectLocationRef.current === origin) {
        rel.navigate('scheduled', created.taskId)
      }
      return 'applied'
    }
    return 'created-unlinked'
  }
  const linkSchedule = (task: Pick<ScheduledTask, 'id' | 'name'>) =>
    rel.applyOp({ kind: 'link-schedule-project', scheduleId: task.id, scheduleName: task.name, projectId: project.id, projectName: project.name })
  const unlinkSchedule = (task: ScheduledTask) =>
    rel.applyOp({ kind: 'link-schedule-project', scheduleId: task.id, scheduleName: task.name, projectId: null, projectName: project.name })
  const deleteSchedule = (task: ScheduledTask) => {
    if (!scheduleMutationHeld(task.id)) void enqueueScheduleDeletion(task.id, task.revision ?? 0)
  }

  // Remove a session from this project — the file-session op with a null project
  // (the graph patch drops it from sessionsForProject, so the row disappears).
  const unfileSession = (id: string, title: string) =>
    rel.applyOp({ kind: 'file-session', sessionId: id, sessionTitle: title, projectId: null, projectName: project.name })

  // Scope / unscope context — both server-owned relation edits. Adding reuses the
  // session composer's full Add-context picker (mapping each AddedContext to the
  // project's ProjectContext shape); removal carries the stable MCP source when
  // present, so a mutable display label can never select the wrong connection.
  const addContext = (ctx: ProjectContext) =>
    rel.applyOp({ kind: 'scope-context', projectId: project.id, projectName: project.name, context: ctx })
  const removeContext = (ctx: ProjectContext) =>
    rel.applyOp({
      kind: 'unscope-context',
      projectId: project.id,
      projectName: project.name,
      contextLabel: ctx.label,
      ...(ctx.source ? { contextSource: ctx.source } : {}),
    })
  const attachToProject = (ctx: AddedContext) => {
    for (const pc of addedToProjectContexts(ctx)) addContext(pc)
  }

  // The permission split (shared-surface UI model): this ONE page serves owner and
  // visitor alike — what changes is which affordances exist, never the location.
  // `own !== false` covers legacy/seed rows whose projection predates the stamp.
  const own = project.own !== false
  const selectedSection = projectSection(sectionId)
  // The composite overview DISCLOSES its grant form; the canonical Sharing
  // subpage IS that act surface and therefore opens the same form immediately.
  // Reusing the overview's closed state on the subpage produced a real blank
  // page: title + rule, with the only useful control hidden until hover.
  const sharingPage = selectedSection?.id === 'sharing'
  const sectionAllowed = selectedSection?.visibility !== 'owner' || own
  const showProjectSection = (id: ProjectSectionId) =>
    sectionAllowed && (!selectedSection || selectedSection.id === id)

  // The Sharing section's stub reads the SAME roster the section renders
  // (`GrantsPanel` → `useGrants`), not `project.shared`. Those are two different
  // facts and the first cut used the wrong one: a seeded project carrying a live
  // `tenant-beta · published` grant has `shared !== true`, so the folded section
  // said "Not shared" over an audience that could read it. A summary is an index
  // entry into content the reader cannot currently see, which is exactly the
  // position where being wrong costs the most — the thread's stub quotes the
  // post's own words for the same reason.
  // Gated on `own`, the way this file's other conditional reads are: the grants
  // roster is owner-only (P8 redacts it, and existence-hiding means a visitor
  // probing it gets the same 404 as a missing project), and the only thing this
  // read feeds is the Sharing stub — which lives inside the owner-only run. An
  // ungated call fires a request every visitor page load that is refused by
  // design, which is not a bug you would ever see and not one you should ship.
  const grants = useGrants('project', project.id, own).data ?? []
  const pulseOpenWork = useOpenSubGoals(project.id).data ?? []
  const pulseContributions = useContributions(project.id).data ?? []
  const pulseProposals = useSocialProposals('project', project.id).data ?? []
  const pulseAttention = useAttention(project.id).data
  const openWorkCount = pulseOpenWork.filter((item) => item.status === 'open').length
  const inReviewCount =
    pulseContributions.filter((c) => c.status === 'open').length +
    pulseProposals.filter((p) => p.state === 'offered').length
  const landedCount =
    pulseContributions.filter((c) => c.landingNumber != null).length +
    pulseProposals.filter((p) => p.state === 'landed').length
  const detailSectionsRef = useRef<HTMLDivElement>(null)
  const jumpToProjectSection = (sectionTitle: string) => {
    const target =
      detailSectionsRef.current?.querySelector<HTMLElement>(
        `[data-resource-section="${sectionTitle}"]`,
      ) ??
      (sectionTitle === 'Attention'
        ? detailSectionsRef.current?.querySelector<HTMLElement>('[data-resource-section="Open work"]')
        : null)
    if (!target) return
    const foldToggle = target.querySelector<HTMLButtonElement>(
      ':scope > [data-theme-rule] > button[aria-expanded]',
    )
    if (foldToggle?.getAttribute('aria-expanded') === 'false') {
      foldToggle.click()
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    foldToggle?.focus({ preventScroll: true })
  }
  const projectContextCatalog = useContextCatalog(
    own && contexts.some((c) => c.kind === 'connector'),
  ).data

  // The About editor's disclosure. It lives up here because its VERB does — the
  // description is what the project is, so editing it is a project-level act,
  // not one of the About section's (owner directive 2026-08-13). The section
  // takes the flag; the header owns the button.
  const [editingAbout, setEditingAbout] = useState(false)
  // The Sharing section's grant composer — disclosed by its header verb like
  // every other section's form (UI-18). Held here rather than in `GrantsPanel`
  // for the reason that keeps recurring: the verb lives in the section header,
  // so the state it drives has to live where the header can reach it.
  const [sharing, setSharing] = useState(false)
  const [sharingHeld, setSharingHeld] = useState(false)
  const projectVerbs =
    own && !editingAbout ? (
      <SectionAction
        label="Edit description — the public “about”, read by every viewer"
        icon={<Pencil size={13} />}
        onClick={() => setEditingAbout(true)}
      />
    ) : null

  return (
    <CompositeResourcePage section="projects" sectionPage={selectedSection !== undefined}>
      {/* ── The page header IS a section header, one level up ─────────────
          (Owner directive 2026-08-13: *"the reveal action buttons can be placed
          at the same row of the title, effectively becoming project-level
          actions, similar idea to section actions."*)

          So it wears the section cue, `group/section`, and the name is about
          the CUE rather than the element — this is a `<header>`, and reusing
          the primitive is what keeps a project's verbs and a section's verbs
          from being two conventions. What makes something belong here rather
          than in a section is SCOPE: Watch is a relation between the reader and
          the whole project, editing the description is a change to what the
          project IS, and neither belongs to any one section below. "New
          session" failed that test this morning and moved down. */}
      <header className={`${PAGE_HEADER_CLASS} ${SECTION_REVEAL_GROUP}`}>
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <BackButton to={backTo} onBack={onBack} />
          <div className="min-w-0 flex-1">
          <h1 className={PAGE_TITLE_CLASS}>{project.name}</h1>
          {selectedSection && (
            <p className="mt-0.5 text-[13px] font-medium text-ink-soft">{selectedSection.label}</p>
          )}
          {(project.shared === true || !own) && (
            <div className="mt-1">
              {/* The owner name is a DOOR to the owner's profile page (D21) —
                  when the projection stamped one (seed rows carry none). */}
              <Byline
                ownerName={project.ownerName}
                own={project.own}
                onOwnerClick={
                  project.ownerName ? () => rel.openOwner(project.ownerName!) : undefined
                }
              />
            </div>
          )}
          {/* The description used to render HERE as a sub-line, and moved into
              the About section (same directive). It was the same text About was
              asking for two rows below — see `ProjectAbout` for the field merge
              that made "same text" literally true rather than nearly. */}
          </div>
        </div>
        {/* The verbs, hover-revealed, then Watch, always visible.
            THAT ORDER, and it is not cosmetic: `justify-between` pins this
            cluster to the right edge, so the persistent control has to be the
            outermost one. Reversed, Watch would sit an invisible button's width
            in from the edge — the layout would read as though something were
            missing beside it, which is the UI-7 corollary about a persistent
            control standing behind hover-revealed ones.
            Watch (D24) shows on shared projects for owner and visitor alike:
            watching needs only visibility (capability shapes affordances, not
            location). And it stays VISIBLE where the verbs hide, because it
            carries state — hidden until hover, "am I watching this?" becomes a
            question you have to go looking for. */}
        {(projectVerbs !== null || project.shared === true) && (
          <div className="flex shrink-0 items-center gap-2">
            {projectVerbs && <SectionActions>{projectVerbs}</SectionActions>}
            {project.shared === true && <WatchButton projectId={project.id} />}
          </div>
        )}
      </header>

      {/* ── ONE column of foldable sections ──────────────────────────────────
          (Owner directive 2026-08-12: *"two columns and a lot of frames … make
          it one column of foldable sections"*.)

          The merge is smaller than it looks, because the second column was
          already conditional: `{own && <aside>}` meant a VISITOR has always
          been served this exact shape. What changed is that the owner's
          configuration now sits in the same flow as the content, folded, rather
          than beside it — see `lib/sectionFold.ts` for why folded is what makes
          that bearable.

          The resource-page template caps the header and every section at one
          READING column (owner decision, 2026-08-12). Two columns could spend
          a wider surface because neither one was prose; one column cannot —
          About and Discussion are prose, and a 1200px line is unreadable. */}
      {!selectedSection && <CompositePageControls section="projects" />}
      {!selectedSection && (
        <ProjectPulseBand
          openWorkCount={openWorkCount}
          inReviewCount={inReviewCount}
          landedCount={landedCount}
          sessionCount={convs.length}
          guarded={Boolean(project.guardianId)}
          own={own}
          ledger={pulseAttention}
          onStartSession={own ? onNewSession : undefined}
          onJumpToSection={jumpToProjectSection}
        />
      )}
      <div ref={detailSectionsRef}>
          {!sectionAllowed && selectedSection && (
            <div className="border-t border-line-strong py-6">
              <h2 className="text-[15px] font-semibold text-ink">{selectedSection.label}</h2>
              <p className="mt-1 text-[13px] text-ink-soft">This Project section is private to its owner.</p>
            </div>
          )}
          {/* About (D26) — the project's ONE description, read by owner and
              visitor alike; only the owner gets the edit affordance, and it is
              in the page header (capability shapes affordances). */}
          {showProjectSection('about') && <ProjectAbout
            project={project}
            own={own}
            editing={editingAbout}
            onDone={() => setEditingAbout(false)}
          />}
          {/* Every section is the same thing now (S17): a bare uppercase heading
              with its content below, folded or not. Three nested wrappers became
              one — the outer was the two-column flex row, the middle was the main
              column's flex-1, and only the third had a job left (the rhythm).

              ── The order: BOUNDED before GROWING ──────────────────────────────
              (Owner directive 2026-08-13 — *"reorder the sections into logical
              order and fixed-length before elongating ones like discussion and
              recent sessions"*.)

              Three bands, and the rule that separates them is how a section
              behaves after a year of use, not what it is about:

                1. STATE — About · Attention · Contributors · Coordination ·
                   Open work. Each answers a question with a bounded answer, so
                   each is roughly as tall on a year-old project as on a new one.
                2. CONFIGURATION — the owner's run, every section `defaultFolded`
                   and therefore one line each.
                3. HISTORIES — Changes · Recent sessions · Discussion. These
                   accumulate without limit, and reading them is a scroll you
                   opt into.

              The one that was NOT obvious: Open work stays in band 1, beside
              Coordination, though it is a list that grows. It is a QUEUE — items
              are taken and leave it — where the three in band 3 are LEDGERS that
              only ever get longer. Placement follows the steady-state length,
              which is the whole point of the ordering, and it keeps the pair
              that reads as one thought (what is claimed / what is unclaimed)
              from being split by five configuration stubs.

              This reverses the 2026-08-12 decision that put configuration at the
              tail — deliberately, because that decision's premise is gone. Config
              went last while it was HEAVY (the Sharing form was five stacked
              bordered controls, the tallest block on the page). Folding it made
              each section one line, and one-line sections cost nothing to pass
              on the way down; what they cannot survive is sitting BEHIND a
              discussion, where five lines end up three screens from the top. */}
          {/* Attention (CW9, Phase G): what needs YOU, each ask naming which
              approval function it serves — the interrupt justifies itself.
              Renders only when there is something to say (no empty noise).
              Second only to About: an interrupt that arrives below the fold has
              not interrupted anything. */}
          {showProjectSection('attention') && <AttentionPanel project={project} standalone />}

          {/* The commons panels live in the MAIN column, not the rail: Contributors
              and Coordination/Open work are the page's PAYLOAD (for a visitor, the
              entire point — the earlier aside squeezed the issues-tray analog to
              288px behind an empty "sessions are private" note), while the rail
              keeps what a rail is for: the owner's configuration. */}
          {showProjectSection('contributors') && <ContributorsPanel project={project} />}
          {showProjectSection('coordination') && <CoordinationPanel project={project} />}
          {showProjectSection('open-work') && (
            <OpenWorkList projectId={project.id} shared={project.shared === true} guarded={Boolean(project.guardianId)} />
          )}

          {/* An artifact filed to this project is one of the resources that
              COMPOSES it, not merely a gallery row elsewhere. The project page
              therefore projects the same child here that the rail nests under
              the project. Its title remains the canonical door to the artifact
              page; this page summarizes the composition, it does not mint a
              second artifact surface. */}
          {showProjectSection('artifacts') && <FoldSection
            title="Artifacts"
            summary={countOr(artifacts.length, 'artifact', 'artifacts', 'No artifacts')}
          >
            {artifacts.length === 0 ? (
              <p className="text-[12px] text-ink-faint">No artifacts filed here yet.</p>
            ) : (
              <CardList>
                {artifacts.map((artifact) => (
                  <div key={artifact.id} className="flex items-center gap-3 py-3">
                    <FileText size={15} className="shrink-0 text-ink-faint" />
                    <div className="min-w-0 flex-1">
                      <button
                        onClick={() => rel.navigate('artifacts', artifact.id)}
                        className={`block max-w-full truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
                      >
                        {artifact.name}
                      </button>
                      <div className="truncate text-[11px] text-ink-faint">
                        {artifact.meta} · from {artifact.source}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(artifact.editedAt)}</span>
                  </div>
                ))}
              </CardList>
            )}
          </FoldSection>}

          {/* ── Band 2 · the OWNER's configuration ────────────────────────────
              Instructions, attached context, sharing, delegation, scheduled runs.
              A visitor's projection redacts all of it (P8), so this whole run is
              owner-only, and every section declares `defaultFolded` because
              configuration is not what you opened a project to read.

              Ordered as a sentence about one run of work: what to do
              (Instructions) · with what (Context) · who may read it (Sharing) ·
              who may decide (Delegation) · when it happens (Scheduled). */}
          {own && (
          <>
          {showProjectSection('instructions') && <ProjectInstructions project={project} />}

          {showProjectSection('context') && <FoldSection
            title="Context"
            defaultFolded
            summary={contexts.length === 0 ? 'Nothing attached' : contexts.map((c) => c.label).join(' · ')}
            actions={
              <AddContextButton
                variant="section"
                onAttach={attachToProject}
                referenceCopiesEnabled={false}
                connectors={contextsToConnectors(contexts, projectContextCatalog)}
                repos={[]}
                attachments={[]}
                workspaces={[]}
              />
            }
          >
            {contexts.length === 0 ? (
              <p className="text-[12px] text-ink-faint">No context attached yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                  {contexts.map((ctx, i) => (
                    <ProjectContextChip key={`${ctx.label}-${i}`} ctx={ctx} onRemove={() => removeContext(ctx)} />
                ))}
              </div>
            )}
          </FoldSection>}

          {/* Sharing — the owner's audience/onboarding CONFIGURATION (S17): it used
              to hide inside the Contributors payload, and configuration is its
              own section (the rule survives the rail it was first written for).
              Seed projects can't toggle share (the server refuses), so the switch
              gates on isCreatedProject; the role pre-selection applies either way. */}
          {showProjectSection('sharing') && <FoldSection
            title="Sharing"
            defaultFolded
            heldOpen={sharingHeld}
            summary={
              grants.length > 0 ? grants.map((g) => audienceLabel(g.audience)).join(' · ')
              : project.shared === true ? 'Shared — no audiences yet'
              : 'Not shared'
            }
            // UI-18, arriving here last. Opened, this section measured 346px on
            // a page whose median section is 97, and it was the only one holding
            // a form field at all — five of them, where every other section held
            // zero. The grant composer stood permanently open; every other
            // section's form hangs off its header verb.
            actions={!sharingPage ?
              <SectionAction
                label="Share with an audience"
                icon={<Plus size={14} />}
                onClick={() => setSharing((v) => !v)}
                expanded={sharing}
                disabled={sharingHeld}
                disabledReason={sharingHeld ? SHARING_MUTATION_WAIT : undefined}
              />
              : undefined
            }
          >
            {rel.isCreatedProject(project.id) && <ShareToggle project={project} />}
            {/* The grants roster (social S1) — audience-scoped shares over the
                generic subject ref; org-wide `shared` above stays the legacy
                everyone-switch. */}
            <GrantsPanel
              subject={{ kind: 'project', id: project.id }}
              composing={sharingPage || sharing}
              onHeldChange={setSharingHeld}
            />
            <DefaultRolePicker project={project} />
          </FoldSection>}

          </>
          )}

          {/* Shared governance; editing additionally requires current ownership. */}
          {showProjectSection('delegation') && <DelegationPanelBoundary><Suspense fallback={<DelegationPanelPlaceholder />}><DeferredDelegationPanel project={project} /></Suspense></DelegationPanelBoundary>}

          {project.own !== false && showProjectSection('scheduled') && <FoldSection
            title="Routines"
            defaultFolded
            summary={
              hasSchedules ?
                `${realSchedules.length + staticSchedules.length} routine${realSchedules.length + staticSchedules.length === 1 ? '' : 's'}`
              : 'No routines'
            }
            actions={
              <ProjectScheduleAdd
                linkedIds={new Set(realSchedules.map((t) => t.id))}
                onCreate={createSchedule}
                onLink={linkSchedule}
              />
            }
          >
            {!hasSchedules ? (
              <p className="text-[12px] text-ink-faint">No routines yet.</p>
            ) : (
              <div className="space-y-2.5">
                {realSchedules.map((t) => (
                  <ProjectScheduleRow
                    key={t.id}
                    task={t}
                    running={isScheduleRunHeld(t.id) || t.runs.some((run) => run.status === 'running')}
                    mutationHeld={scheduleMutationHeld(t.id)}
                    onToggle={() => toggleEnabled(t.id, t.enabled)}
                    onRun={() => runNow(t.id)}
                    onStop={() => { const run = t.runs.find((item) => item.status === 'running'); if (run) stopRun(t.id, run.id) }}
                    onOpen={() => rel.navigate('scheduled', t.id)}
                    onUnlink={() => unlinkSchedule(t)}
                    onDelete={() => deleteSchedule(t)}
                  />
                ))}
                {staticSchedules.map((s, i) => (
                  <div key={`static-${i}`} className="flex items-start gap-2.5">
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        s.enabled ? 'bg-ok' : 'bg-line-strong'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink">{s.name}</div>
                      <div className="text-[11px] text-ink-faint">
                        {s.cadence}
                        {s.enabled ? '' : ' · paused'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FoldSection>}

          {/* ── Band 3 · the HISTORIES ────────────────────────────────────────
              What accumulates. Each of these three is as long as the project is
              old, so they go last — everything a reader can answer at a glance
              sits above them, and reaching one is a scroll they chose.

              Within the band, the work's own order: what landed (Changes) · how
              it was done (Recent sessions) · what was said about it
              (Discussion). Discussion is last of the last on purpose: it is the
              only one with no upper bound at all, growing by replies to replies
              where the other two grow one row per event. */}
          {/* The ONE landing ledger (the Changes/Improvements consolidation,
              2026-07-21): contributions (workflow Phase A) and social proposals
              (S3) are two paths into the same history, so they render as one
              panel over one L# sequence — what's in flight now, then the linear
              history of what landed. Payload for owner and visitor alike. */}
          {showProjectSection('changes') && <DeferredChangesPanel project={project} own={own} onOpenSession={onOpenSession} onOpenContribution={(id) => rel.navigate('projects', project.id, `changes/${id}`)} onOpenDiscussion={(id) => rel.navigate('discussions', id)} />}

          {showProjectSection('recent-sessions') && <FoldSection
            title="Recent sessions"
            summary={countOr(convs.length, 'session', 'sessions', 'No sessions')}
            actions={
              own ? (
                // The page header's solid button, demoted to a section verb
                // (owner directive 2026-08-13). What it starts is a row in THIS
                // list; the header keeps only what belongs to the whole project.
                <SectionAction label="New session" icon={<Plus size={14} />} onClick={onNewSession} />
              ) : undefined
            }
          >
          {convs.length === 0 ? (
            <Empty>
              {own
                ? 'No sessions in this project yet.'
                : 'The owner’s sessions are private — the shared surfaces are above: commission your agent, claim a sub-goal, or take open work.'}
            </Empty>
          ) : (
            <CardList>
              {convs.map((c) => (
                <div
                  key={c.id}
                  className="group flex items-center transition hover:bg-panel-2/60"
                >
                  <button
                    onClick={() => onOpenSession(c.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
                  >
                    <MessageSquare size={16} className="shrink-0 text-ink-faint" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{c.title}</div>
                      <div className="truncate text-[12px] text-ink-faint">{c.preview}</div>
                    </div>
                    <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(c.updatedAt)}</span>
                  </button>
                  <Tooltip label="Remove from project">
                    <button
                      onClick={() => unfileSession(c.id, c.title)}
                      aria-label={`Remove ${c.title} from ${project.name}`}
                      className={`mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-removed-bg hover:text-removed focus-visible:opacity-100 ${HOVER_REVEAL}`}
                    >
                      <MinusCircle size={15} />
                    </button>
                  </Tooltip>
                </div>
              ))}
            </CardList>
          )}
          </FoldSection>}

          {/* The public thread (social S2): the same root discussion the Commons
              card will project under its feed post — one conversation, two
              projections. */}
          {showProjectSection('discussion') && <DiscussionsPanel subject={{ kind: 'project', id: project.id }} own={own} />}
      </div>
    </CompositeResourcePage>
  )
}

/** ── About: the project's ONE description (D26) ──────────────────────────────
 *  The GitHub-parity "about" — the PUBLIC landing text of a shared project,
 *  distinct from `instructions` (private owner context the projection strips for
 *  visitors). Rendered for every viewer when non-empty.
 *
 *  **It used to be a second field.** `readme` sat beside `Project.description`,
 *  and the page showed both: the description as a sub-line under the title, the
 *  readme here — empty on every project a user had ever created, because the
 *  create dialog only ever asked for the description (owner report, 2026-08-13:
 *  *"the description texts when creating a project, the sub-line under project
 *  title, and the about section, all three are actually the same thing"*). They
 *  are one field now, resolved the way instructions are (`descriptionForProject`
 *  = the override map over the project record), so the words you type into the
 *  New project dialog ARE this section, and editing this section is what every
 *  list fronting the project shows.
 *
 *  **The verb is not here.** Editing the description is a PROJECT-level act, so
 *  it lives in the page header's cluster beside Watch; this component takes
 *  `editing` as a prop. Same rule the thread's fold pair was moved under: a
 *  control cannot be lifted out of the component that owns the state it drives,
 *  so the state came up with it. */
function ProjectAbout({
  project,
  own,
  editing,
  onDone,
}: {
  project: Project
  own: boolean
  /** Driven by the header's Edit verb — see `ProjectDetail`. */
  editing: boolean
  onDone: () => void
}) {
  const rel = useRelations()
  // `project.description`, not a by-id resolver: `allProjects()` applies the
  // edit overlay at the merge point, so the Project this page was handed is
  // already the resolved one — and so is the row in the Projects hub, and so is
  // what hub search matches. One read, one value, everywhere.
  const current = project.description
  const [draft, setDraft] = useState(current)
  const [reviewed, setReviewed] = useState(current)
  const [saving, setSaving] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const wasEditing = useRef(false)
  // The draft is seeded when the EDITOR opens, not when this mounts: the verb
  // that opens it is a page away now, so "on mount" would capture a stale value
  // for the whole life of the page.
  useEffect(() => {
    if (editing && !wasEditing.current) {
      setDraft(current)
      setReviewed(current)
      taRef.current?.focus()
    }
    wasEditing.current = editing
  }, [editing, current])
  if (!current && !own) return null
  const save = () => {
    if (saving) return
    setSaving(true)
    void rel.applyOp({
      kind: 'set-project-description',
      projectId: project.id,
      projectName: project.name,
      description: draft.trim(),
      expectedDescription: reviewed,
    }).then((outcome) => {
      setSaving(false)
      if (outcome === 'applied') onDone()
    })
  }
  return (
    <div>
      <FoldSection
        title="About"
        summary={current ? current.replace(/\s+/g, ' ').trim() : 'No description yet'}
      >
      {editing ? (
        <div>
          <textarea
            ref={taRef}
            value={draft}
            disabled={saving}
            maxLength={10_000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onDone()
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
            }}
            rows={6}
            placeholder="What is this project, and how does one contribute? (public — every viewer reads this)"
            aria-label="Project description"
            className="w-full resize-none rounded-md border border-line bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-ink-faint focus:border-co"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              onClick={onDone}
              disabled={saving}
              className="rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={saving}
              className={`flex items-center gap-1 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] `}
            >
              <Check size={13} />
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      ) : current ? (
        // Plain prose. It wore `rounded-xl border bg-surface p-4` until now — a
        // CARD, the last one on this page, missed by the de-boxing pass because
        // that pass scanned `FoldSection` and `CardList` and this box was
        // hand-written here. A box around the one paragraph that says what the
        // project IS was the loudest possible place to keep one.
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">{current}</p>
      ) : (
        <p className="text-[12px] text-ink-faint">
          No description yet — the public “about” a visitor reads first.
        </p>
      )}
      </FoldSection>
    </div>
  )
}

/** The project's "Instructions" card — a static paragraph until you click Edit,
 *  which swaps in a textarea. Saving applies a `set-project-instructions` op
 *  (server-owned, persisted, broadcast); the read falls back to the project's
 *  seed when no edit has been made. An empty save clears the instructions. */
function ProjectInstructions({ project }: { project: Project }) {
  const rel = useRelations()
  const current = rel.instructionsForProject(project.id) ?? project.instructions
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(current)
  const [reviewed, setReviewed] = useState(current)
  const [saving, setSaving] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)

  const startEdit = () => {
    setDraft(current)
    setReviewed(current)
    setEditing(true)
  }
  const save = () => {
    if (saving) return
    setSaving(true)
    void rel.applyOp({
      kind: 'set-project-instructions',
      projectId: project.id,
      projectName: project.name,
      instructions: draft.trim(),
      expectedInstructions: reviewed,
    }).then((outcome) => {
      setSaving(false)
      if (outcome === 'applied') setEditing(false)
    })
  }

  useEffect(() => {
    if (editing) taRef.current?.focus()
  }, [editing])

  return (
    <FoldSection
      title="Instructions"
      defaultFolded
      summary={current ? (current.trim().split(/\r?\n/)[0] ?? '') : 'None yet'}
      actions={
        !editing ? (
          <SectionAction
            label={current ? 'Edit instructions' : 'Add instructions'}
            icon={<Pencil size={13} />}
            onClick={startEdit}
          />
        ) : undefined
      }
    >
      {editing ? (
        <div>
          <textarea
            ref={taRef}
            value={draft}
            disabled={saving}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
            }}
            rows={7}
            placeholder="How should agents work inside this project?"
            className="w-full resize-none rounded-md border border-line bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-ink-faint focus:border-co"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              onClick={() => setEditing(false)}
              disabled={saving}
              className="rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={saving}
              className={`flex items-center gap-1 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] `}
            >
              <Check size={13} />
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      ) : (
        <div>
          {current ? (
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">{current}</p>
          ) : (
            <p className="text-[12px] text-ink-faint">No custom instructions yet.</p>
          )}
        </div>
      )}
    </FoldSection>
  )
}

/** A real project routine in the Scheduled card — a click-through into the
 *  routine's full detail, a Run-now with a spinner, a live enable toggle, and a
 *  ⋯ menu for project membership (unlink) and deletion. The dot echoes its last
 *  run's status, like the Scheduled section's own rows. */
function ProjectScheduleRow({
  task,
  running,
  mutationHeld,
  onToggle,
  onRun,
  onStop,
  onOpen,
  onUnlink,
  onDelete,
}: {
  task: ScheduledTask
  running: boolean
  mutationHeld: boolean
  onToggle: () => void
  onRun: () => void
  onStop: () => void
  onOpen: () => void
  onUnlink: () => void
  onDelete: () => void
}) {
  const dot =
    task.lastStatus === 'ok' ? 'bg-ok' : task.lastStatus === 'failed' ? 'bg-danger' : 'bg-line-strong'
  const menu: RowMenuItem[] = [
    { kind: 'action', key: 'open', label: 'Open in Routines', icon: <ChevronRight size={14} />, onSelect: onOpen },
    { kind: 'divider', key: 'd1' },
    { kind: 'action', key: 'unlink', label: 'Remove from project', icon: <MinusCircle size={14} />, onSelect: onUnlink },
    {
      kind: 'action',
      key: 'delete',
      label: 'Delete routine',
      icon: <Trash2 size={14} />,
      danger: true,
      confirm: `Delete “${task.name}”? ${ROUTINE_DELETE_SCOPE}`,
      onSelect: onDelete,
    },
  ]
  return (
    <div className="group flex items-center gap-1">
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-start gap-2.5 text-left" title="Open in Routines">
        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${task.enabled ? dot : 'bg-line-strong'}`} />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-ink transition group-hover:text-accent-strong">
            {task.name}
          </div>
          <div className="truncate text-[11px] text-ink-faint">
            {task.cadence}
            {task.enabled ? '' : ' · paused'}
          </div>
        </div>
      </button>
      <div className="flex shrink-0 items-center gap-0.5">
        {running ? (canStopScheduleRun(task.own) ? (
        <Tooltip label={mutationHeld ? ROUTINE_MUTATION_WAIT : SCHEDULE_RUN_STOP_SCOPE}>
          <button onClick={onStop} disabled={mutationHeld} aria-label={SCHEDULE_RUN_STOP_LABEL} title={SCHEDULE_RUN_STOP_SCOPE} className={`flex h-6 w-6 items-center justify-center rounded-md text-danger hover:bg-panel-2 disabled:opacity-40 ${HOVER_REVEAL}`}>
            <Square size={13} />
          </button>
        </Tooltip>
        ) : <span className="px-1 text-[11px] text-ink-faint">Running</span>) : <Tooltip label={mutationHeld ? ROUTINE_MUTATION_WAIT : 'Run now'}>
          <button
            onClick={onRun}
            disabled={mutationHeld}
            aria-label={`Run ${task.name} now`}
            className={`flex h-6 w-6 items-center justify-center rounded-md text-ink-faint hover:bg-panel-2 hover:text-ink focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 ${HOVER_REVEAL}`}
          >
            <Play size={13} />
          </button>
        </Tooltip>}
        <RowMenu ariaLabel={`Actions for ${task.name}`} items={menu} disabled={mutationHeld} />
        <Toggle on={task.enabled} onToggle={onToggle} ariaLabel={`${task.name} enabled`} disabled={mutationHeld} />
      </div>
    </div>
  )
}

function ProjectContextChip({ ctx, onRemove }: { ctx: ProjectContext; onRemove: () => void }) {
  const CIcon = CONTEXT_ICON[ctx.kind]
  // The chip is a DOOR to the context's own page when it resolves in the viewer's
  // registry (S18); otherwise Chip renders its display-only, non-interactive form.
  const door = useContextDoor()(ctx.label, ctx.source?.id)
  return (
    <div className="group/chip relative inline-flex">
      <Chip
        icon={<CIcon size={12} />}
        tone={projectContextTone(ctx.kind)}
        active={false}
        hint={door ? `Open ${ctx.label} in Contexts` : ctx.meta || ctx.label}
        onClick={door}
      >
        {ctx.label}
      </Chip>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${ctx.label} from project`}
        title="Remove from project"
        className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-line-strong bg-surface text-ink-faint opacity-0 transition hover:bg-removed-bg hover:text-removed focus-visible:opacity-100 group-hover/chip:opacity-100"
      >
        <X size={10} strokeWidth={2.5} />
      </button>
    </div>
  )
}

/** The Scheduled card's create / link control — the header's "Add routine" verb,
 *  whose popover offers a template to spin up a NEW routine (pre-linked to this
 *  project) or an existing unlinked routine to LINK in. Both run on existing
 *  primitives: create = acknowledged schedule creation → link-schedule-project; link =
 *  link-schedule-project. */
type ProjectScheduleCreateOutcome = RevisionedMutationOutcome | 'created-unlinked'

function ProjectScheduleAdd({
  linkedIds,
  onCreate,
  onLink,
}: {
  linkedIds: Set<string>
  onCreate: (tpl: ScheduleTemplate) => Promise<ProjectScheduleCreateOutcome>
  onLink: (task: ScheduledTask) => void
}) {
  const [open, setOpen] = useState(false)
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null)
  const [creationError, setCreationError] = useState<string | null>(null)
  const held = pendingTemplate !== null
  const { AnchoredPopover } = useSectionShell()
  const dismiss = () => { if (!held) setOpen(false) }
  const templates = useScheduleTemplates().data ?? []
  const allSchedules = useSchedules().data ?? []
  const linkable = allSchedules.filter((t) => !linkedIds.has(t.id))
  const createFromTemplate = async (tpl: ScheduleTemplate) => {
    if (pendingTemplate) return
    setPendingTemplate(tpl.name)
    setCreationError(null)
    const outcome = await onCreate(tpl)
    if (outcome === 'applied') {
      setOpen(false)
    } else if (outcome === 'created-unlinked') {
      setCreationError('The routine was created but not linked. It remains available under Link existing.')
    } else {
      setCreationError('The routine was not created. Your template choice is still here.')
    }
    setPendingTemplate(null)
  }
  return (
    <div className="relative">
      <SectionAction
        label="Add routine"
        icon={<Plus size={14} />}
        onClick={() => setOpen((o) => !o)}
        open={open}
        disabled={pendingTemplate !== null}
        disabledReason="Routine creation is awaiting confirmation"
      />

      <AnchoredPopover
        open={open}
        onDismiss={dismiss}
        role="dialog"
        ariaLabel="Add a scheduled routine"
        ariaBusy={pendingTemplate !== null || undefined}
        placementClassName="right-0 top-full z-30 mt-1.5 max-h-[360px] w-[300px] overflow-y-auto p-2"
      >
          <p className="px-1.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
            New routine
          </p>
          <ScheduleCreationFeedback pendingTemplate={pendingTemplate} error={creationError} />
          {templates.map((tpl) => (
            <NewScheduleRow
              key={tpl.name}
              tpl={tpl}
              onAdd={() => void createFromTemplate(tpl)}
              disabled={pendingTemplate !== null}
              busy={pendingTemplate === tpl.name}
            />
          ))}
          {linkable.length > 0 && (
            <>
              <p className="px-1.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                Link existing
              </p>
              {linkable.map((t) => {
                const lead = t.steps[0]?.tool ?? t.delivery.tool
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      onLink(t)
                      setOpen(false)
                    }}
                    disabled={pendingTemplate !== null}
                    className="group mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-ink-soft">
                      <ToolGlyph tool={lead} size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{t.name}</span>
                      <span className="block truncate text-[11px] text-ink-faint">{t.cadence}</span>
                    </span>
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-faint transition group-hover:bg-accent-solid group-hover:text-on-solid">
                      <Plus size={13} />
                    </span>
                  </button>
                )
              })}
            </>
          )}
      </AnchoredPopover>
    </div>
  )
}

/** The project's "Contributors" card (docs/agent-commons.md, D7/D13) — the Agents
 *  commissioned onto it. Reads the Project's commissions + the worker-Agent registry
 *  (to resolve each Contributor's label), and offers a picker to commission another
 *  Agent. A commission is the leaf of the D8 cascade; the server funnel rejects an
 *  over-grant, so the picker only ever creates valid (inheriting) commissions here. */
/** Cross-tenant share control (P8) — a Project's owner opens it to Contributors from OTHER
 *  namespaces (tenants). Only CREATED Projects are shareable (the `share-project` op no-ops on a
 *  seed id), so the toggle is offered only for those (ContributorsPanel gates it). Applies the
 *  owner-only `share-project` relation op BY HAND — the same op the model proposes
 *  conversationally (`share_project` tool), through the one relation-edit gate. A shared Project
 *  accepts a different tenant's own agent as a Contributor (owner-pays), clamped to what the
 *  Project admits; un-sharing revokes that cross-namespace effect access. */
function ShareToggle({ project }: { project: Project }) {
  const rel = useRelations()
  const shared = project.shared === true
  const toggle = () =>
    rel.applyOp({ kind: 'share-project', projectId: project.id, projectName: project.name, shared: !shared })
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={shared}
      aria-label={shared ? 'Make project private' : 'Share project with others'}
      data-testid="share-toggle"
      className="mb-3 flex w-full items-start gap-2.5 rounded-lg border border-line bg-ink/[0.02] px-2.5 py-2 text-left transition hover:border-ink/20"
    >
      <span className={`mt-0.5 shrink-0 ${shared ? 'text-ok-strong' : 'text-ink-faint'}`}>
        {shared ? <Globe size={14} /> : <Lock size={14} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-medium text-ink">
          {shared ? 'Shared — others can contribute' : 'Private — only you can contribute'}
        </span>
        <span className="block text-[11px] text-ink-faint">
          {shared
            ? 'The people you share with can commission their own agents here (owner-pays).'
            : 'Share to accept other people’s agents on this project.'}
        </span>
      </span>
      <span
        className={`mt-0.5 flex h-4 w-7 shrink-0 items-center rounded-full px-0.5 transition ${shared ? 'justify-end bg-ok' : 'justify-start bg-ink/15'}`}
      >
        <span className="h-3 w-3 rounded-full bg-surface ring-1 ring-line-strong" />
      </span>
    </button>
  )
}

/** The project's Contributors — pure PAYLOAD now (S17): the owner's sharing config
 *  (share switch, default role) moved to the rail's Sharing panel, so this section
 *  reads the same for owner and visitor — the commissioned agents, carded. */
function ContributorsPanel({ project }: { project: Project }) {
  const currentCommissions = useCommissions(project.id).data ?? []
  const resolvedHere = resolvedByCommission(useOpenSubGoals(project.id).data ?? [])
  useCommissionDeletionStatus()
  // The server may broadcast committed absence before the originating DELETE
  // response settles. Retain exactly those reviewed rows until reconciliation
  // releases their destructive intent.
  const commissions = [
    ...currentCommissions,
    ...heldCommissionDeletions(project.id).filter((held) =>
      !currentCommissions.some((commission) => commission.id === held.id)),
  ]
  const agents = useAgents().data ?? []
  const agentsById = new Map(agents.map((a) => [a.id, a]))
  const commissionedIds = new Set(commissions.map((c) => c.agentId))
  const available = agents.filter((a) => !commissionedIds.has(a.id))

  return (
    <FoldSection
      title="Contributors"
      // The NAMES, not a count: this section answers "who is here", and the
      // roster is short by construction. Sharing's stub reads the same way.
      //
      // Resolved through the SAME fallback chain the row below uses, and that
      // is the whole point of writing it out rather than reaching for
      // `agentLabel`: the server stamps that field only on the public
      // cross-tenant face, so an owner reading their own project got "Agent"
      // in the summary and "Default agent" in the row — a stub disagreeing with
      // the content it stands for, which is the exact defect the Sharing stub
      // was fixed for a day earlier.
      summary={
        commissions.length === 0 ? 'No agents commissioned'
        : commissions.map((c) => agentsById.get(c.agentId)?.label ?? c.agentLabel ?? c.agentId).join(' · ')
      }
      actions={
        <CommissionAdd projectId={project.id} available={available} joinRole={project.defaultRole ?? 'writer'} />
      }
    >
      {commissions.length === 0 ? (
        <p className="text-[12px] text-ink-faint">No agents commissioned yet.</p>
      ) : (
        <CardList>
          {commissions.map((c) => (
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
      )}
    </FoldSection>
  )
}

/** The Project's **default contributor role** (D14) — the pre-selection every
 *  commissioning surface uses for this Project (INV-9: a pure UI shortcut — the
 *  commission request still names its role explicitly; the API never resolves to
 *  this). Owner-only, applied through the same one relation-edit gate as the share
 *  toggle (`set-project-default-role`); "no preference" clears it and pickers fall
 *  back to the writer baseline. */
function DefaultRolePicker({ project }: { project: Project }) {
  const rel = useRelations()
  const set = (value: string) =>
    rel.applyOp({
      kind: 'set-project-default-role',
      projectId: project.id,
      projectName: project.name,
      ...(value ? { role: value as ProjectRole } : {}),
    })
  return (
    <div>
      <label htmlFor="project-default-role" className="mb-1 block text-[11px] font-medium text-ink-soft">
        Default role for new contributors
      </label>
      <select
        id="project-default-role"
        value={project.defaultRole ?? ''}
        onChange={(e) => set(e.target.value)}
        className={FORM_INPUT_CLASS}
      >
        <option value="">No preference (writer)</option>
        {PROJECT_ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      <p className="mt-1 text-[11px] text-ink-faint">
        Pre-selected when an agent is commissioned here — a shortcut only; every commission still
        states its role.
      </p>
    </div>
  )
}

/** One Contributor row — the Agent's label + its **effective, Project-clamped reach**
 *  (D12): the connectors this Contributor can actually touch on the Project, which is
 *  its granted authority intersected with what the Project admits — never the owner's
 *  ambient set. Default-deny: an Agent granted everything still reaches only the
 *  Project's connectors. */
function ContributorRow({
  commission,
  agentLabel,
  contributions,
  resolvedHere,
}: {
  commission: Commission
  agentLabel: string
  /** The Contributor Agent's D13 reputation — successful commissioned effects (OQ1). */
  contributions?: number
  /** Project-local results distinguish verified MCP calls from legacy simulation. */
  resolvedHere?: CommissionTrackRecordSummary
}) {
  const { AutomationNotice } = useSectionShell()
  useCommissionMutationStatus()
  useCommissionDeletionStatus()
  useCommissionMcpMutationStatus()
  const reach = useCommissionAuthority(commission.id).data
  // Post-clamp the connectors are always a concrete set (the Project admits a concrete
  // list); show them as the visible isolation boundary. Each connector that resolves
  // in the VIEWER's registry is a door to its context page (S18); a foreign name
  // stays text — capability shapes affordances.
  const connectors = reach?.connectors ?? []
  const contextDoor = useContextDoor()
  // The Project backs the re-grant editor (its admitted connectors are the D12 wall).
  const project = useRelations()
    .allProjects()
    .find((p) => p.id === commission.projectId)
  const ownAgent = useAgents().data?.find((a) => a.id === commission.agentId)
  const providerForAgent = useProviders().data?.find((p) => p.id === ownAgent?.providerId)
  const [editing, setEditing] = useState(false)
  const [mcpOpen, setMcpOpen] = useState(false)
  const [sieveOpen, setSieveOpen] = useState(false)
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  const deleting = isCommissionDeletionHeld(commission.id)
  const mutationHeld = deleting || isCommissionMutationHeld(commission.id) || isCommissionMcpHeld(commission.id)
  const requestRemoval = () => {
    if (!mutationHeld) setConfirmingRemoval(true)
  }
  const confirmRemoval = () => {
    if (mutationHeld) return
    setConfirmingRemoval(false)
    void enqueueCommissionDeletion(commission)
  }
  const hasSieve = reach !== undefined || ownAgent !== undefined
  const sieveToggle = hasSieve ? (
    <button type="button" aria-expanded={sieveOpen} onClick={() => setSieveOpen(open => !open)} className={INLINE_ACTION_CLASS}>
      <ChevronRight size={12} className={`shrink-0 transition ${sieveOpen ? 'rotate-90' : ''}`} aria-hidden />
      {sieveOpen ? 'Hide authority sieve' : 'Authority & ceilings…'}
    </button>
  ) : null
  const sieveCard = hasSieve && sieveOpen ? (
    <div className="mt-2">
      <AuthoritySieveAndBulletCard
        providerAuthority={providerForAgent?.authority}
        agentAuthority={ownAgent?.authority}
        projectAdmittedConnectors={connectors}
        effectiveAuthority={reach}
        providerPlan={providerForAgent?.plan}
        agentBudget={ownAgent?.budget}
        commissionGrant={commission.grant}
      />
    </div>
  ) : null
  return (
    <div
      className="group grid grid-cols-[10px_minmax(0,1fr)_auto] items-start gap-x-2.5"
      aria-busy={deleting}
      data-contributor-row={commission.id}
      data-commission-removal={deleting || undefined}
    >
      <span className="mt-1 flex h-2.5 w-2.5 shrink-0 items-center justify-center text-ok">
        {deleting ? <Spinner size={10} /> : <span className="h-1.5 w-1.5 rounded-full bg-ok" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-ink">{agentLabel}</span>
          <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-ink-soft">
            {commission.role ?? 'writer'}
          </span>
          {commission.standing && (
            <span
              title="Legacy Standing: development simulation only. Real MCP work requires separate approval."
              className="shrink-0 rounded-full bg-accent/10 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-accent"
            >
              standing
            </span>
          )}
          {contributions ? (
            <span
              title={`${contributions} commissioned ${contributions === 1 ? 'contribution' : 'contributions'} on the Commons`}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-ok/10 px-1.5 py-px text-[10px] font-medium text-ok-text"
            >
              <Award size={9} /> {contributions}
            </span>
          ) : null}
        </div>
        <div className="text-[11px] text-ink-faint">
          {reach === undefined ? (
            'Resolving reach…'
          ) : connectors.length === 0 ? (
            'Reaches no connectors on this project'
          ) : (
            <>
              Reaches{' '}
              {connectors.map((name, i) => {
                const door = contextDoor(name)
                return (
                  <span key={name}>
                    {i > 0 && ' · '}
                    {door ? (
                      <button onClick={door} className={INLINE_ACTION_CLASS} title={`Open ${name} in Contexts`}>
                        {name}
                      </button>
                    ) : (
                      name
                    )}
                  </span>
                )
              })}
            </>
          )}
        </div>
        {(resolvedHere || commission.standing) && (
          <div
            className="text-[11px] text-ink-faint"
            title="Completed items on this Project. Real MCP counts verified calls; simulated items did not run an Agent or tools."
          >
            {resolvedHere
              ? `Real MCP: ${resolvedHere.realCount} · Simulated: ${resolvedHere.simulatedCount} here · last ${relativeTime(resolvedHere.lastAt)}`
              : 'No completed items here yet'}
          </div>
        )}
        {deleting && <div className="text-[11px] text-ink-faint">Removing Contributor…</div>}
      </div>
      <CardActions
        onEdit={project && commission.mine !== false ? () => setEditing(true) : undefined}
        onDelete={commission.mine !== false ? requestRemoval : undefined}
        disabled={mutationHeld}
        disabledReason="Waiting for this Contributor change to settle"
      />
      {commission.mine === true && <div className={ROW_DETAIL_CLASS}>
        <div className="mt-1.5 flex flex-wrap items-center gap-3">
          <button type="button" aria-expanded={mcpOpen} onClick={() => setMcpOpen(open => !open)} className={INLINE_ACTION_CLASS}>
            <ChevronRight size={12} className={`shrink-0 transition ${mcpOpen ? 'rotate-90' : ''}`} aria-hidden />
            {mcpOpen ? 'Hide unattended MCP' : 'Unattended MCP…'}
          </button>
          {sieveToggle}
        </div>
        {mcpOpen && <DeferredCommissionMcpApprovalPanel commissionId={commission.id} agentLabel={agentLabel} />}
        {sieveCard}
      </div>}
      {commission.mine !== true && (reach !== undefined || ownAgent !== undefined) && (
        <div className={ROW_DETAIL_CLASS}>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">{sieveToggle}</div>
          {sieveCard}
        </div>
      )}
      {editing && project && (
        <DeferredCommissionDialog
          commission={commission}
          project={project}
          standingNotice={<AutomationNotice kind="standing" />}
          onClose={() => setEditing(false)}
        />
      )}
      {confirmingRemoval && (
        <ConfirmDialog
          title={`Remove ${agentLabel}?`}
          body={COMMISSION_DELETE_SCOPE}
          confirmLabel="Remove Contributor"
          onConfirm={confirmRemoval}
          onCancel={() => setConfirmingRemoval(false)}
        />
      )}
    </div>
  )
}

/** The project's "Coordination" card (docs/agent-commons.md, D11) — the in-flight
 *  sub-goals different Contributors are handling, reserved at the Project's Guardian.
 *  Claiming a sub-goal already held by another Contributor is refused (409) and surfaced
 *  as a re-reason prompt — "conflict is a question, not an abort". Only meaningful for a
 *  guarded Project; an unguarded one reserves nothing. */
function CoordinationPanel({ project }: { project: Project }) {
  const tenantId = useMe().data?.tenant.id
  const subGoals = useProjectSubGoals(project.id).data ?? []
  const guarded = !!project.guardianId
  const [draft, setDraft] = useState('')
  const [claimError, setClaimError] = useState<string | null>(null)
  const [releaseError, setReleaseError] = useState<string | null>(null)
  useProjectSubGoalClaimStatus()
  useProjectSubGoalReleaseStatus()
  // Claim AS a principal you control: yourself, or one of YOUR agents commissioned on
  // this Project (P8 cross-tenant cooperation: an agent's sub-goal claim is how it
  // "works" here). A FOREIGN Contributor's agent never resolves in this tenant's
  // registry, so it can't be picked — the same caller-identity wall the route enforces
  // (`commissionActorDenied`), mirrored in the affordance.
  const commissions = useCommissions(project.id).data ?? []
  const delegations = useDelegations(project.id).data ?? []
  const agents = useAgents().data ?? []
  const ownAgentById = new Map(agents.map((a) => [a.id, a]))
  const agentLabelsById = new Map(agents.map((a) => [a.id, a.label]))
  const ownCommissions = commissions.filter((c) => ownAgentById.has(c.agentId))
  const [holder, setHolder] = useState<string>(SELF_PROJECT_HOLDER)
  // The claim form is ON DEMAND — the section header's verb discloses it (the
  // always-open form read as noise on a page you're only reading).
  const [claiming, setClaiming] = useState(false)
  const heldIntent = heldProjectSubGoalClaimIntent(project.id)
  const claimHeld = heldIntent !== null
  const observedHeld = useRef(false)
  useEffect(() => {
    if (heldIntent) {
      observedHeld.current = true
      setDraft(heldIntent.subGoal)
      setHolder(heldIntent.holder)
      setClaiming(true)
      return
    }
    if (!observedHeld.current) return
    observedHeld.current = false
    if (subGoals.some((claim) =>
      claim.subGoal === draft.trim() && claim.holder === holder && claim.canRelease === true,
    )) {
      setDraft('')
      setClaiming(false)
      setClaimError(null)
    }
  }, [draft, heldIntent, holder, subGoals])

  const claim = async () => {
    const subGoal = draft.trim()
    if (!tenantId || !subGoal || claimHeld || isProjectSubGoalReleaseScopeHeld(project.id, subGoal)) return
    setClaimError(null)
    setReleaseError(null)
    // An unknown (deleted) commission still selected falls back to claiming as yourself.
    const commission = ownCommissions.find((candidate) => candidate.id === holder)
    const as = holder === SELF_PROJECT_HOLDER || commission ? holder : SELF_PROJECT_HOLDER
    const holderLabel = as === SELF_PROJECT_HOLDER
      ? 'You'
      : ownAgentById.get(commission!.agentId)?.label ?? as
    const outcome = await enqueueProjectSubGoalClaim({
      tenantId,
      projectId: project.id,
      holder: as,
      holderLabel,
      subGoal,
    })
    if (outcome === 'applied') {
      setDraft('')
      setClaiming(false)
    } else {
      // A represented 409 releases immediately into this re-reason prompt;
      // uncertain failures remain frozen behind the shell's Retry/Dismiss.
      setClaimError(`"${subGoal}" is held by another Contributor — pick a different sub-goal.`)
    }
  }

  const releaseClaim = (reservationId: string, subGoal: string) => {
    if (
      !tenantId ||
      isProjectSubGoalReleaseHeld(reservationId) ||
      isProjectSubGoalClaimScopeHeld(project.id, subGoal)
    ) return
    setReleaseError(null)
    void enqueueProjectSubGoalRelease({ tenantId, projectId: project.id, reservationId, subGoal }).then((outcome) => {
      if (outcome === 'discarded') {
        setReleaseError(`“${subGoal}” may still be claimed. Review Coordination before trying again.`)
      }
    })
  }

  return (
    <FoldSection
        title="Coordination"
        summary={
          !guarded ? 'Open collaboration (unguarded)'
          : countOr(subGoals.length, 'claim', 'claims', 'Nothing claimed')
        }
        actions={
          guarded ? (
            <SectionAction
              label={claimHeld ? 'Claiming sub-goal…' : 'Claim a sub-goal'}
              icon={<Plus size={14} />}
              onClick={() => { if (!claimHeld) setClaiming((v) => !v) }}
              expanded={claiming}
              disabled={claimHeld}
              disabledReason="Waiting for this claim to settle"
            />
          ) : undefined
        }
      >
        {!guarded ? (
          <p className="text-[12px] text-ink-faint">Sub-goal locks activate once this project is shared or assigned a guardian.</p>
        ) : (
          <>
            {subGoals.length === 0 ? (
              <p className="text-[12px] text-ink-faint">No sub-goals in flight.</p>
            ) : (
              <CardList>
                {subGoals.map((s) => {
                  const releaseHeld = isProjectSubGoalReleaseHeld(s.reservationId)
                  const acquisitionHeld = isProjectSubGoalClaimScopeHeld(project.id, s.subGoal)
                  const rowHeld = releaseHeld || acquisitionHeld
                  return (
                    <div key={s.reservationId} className="group flex items-start gap-2.5 py-3">
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          s.status === 'committed' ? 'bg-accent' : 'bg-ok'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-ink">{s.subGoal}</div>
                        <div className="text-[11px] text-ink-faint">
                          held by {s.holderLabel}
                          {s.at ? ` · claimed ${relativeTime(s.at)}` : ''}
                          {s.expiresAt ? ` · ${leaseLabel(s.expiresAt)}` : ''}
                        </div>
                        <SubGoalLeaseHorizonBar at={s.at} expiresAt={s.expiresAt} status={s.status} />
                      </div>
                      {s.canRelease === true && (
                        <button
                          onClick={() => releaseClaim(s.reservationId, s.subGoal)}
                          disabled={rowHeld}
                          aria-label={`${releaseHeld ? 'Releasing' : acquisitionHeld ? 'Claiming' : 'Release'} ${s.subGoal}`}
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-removed-bg hover:text-removed focus-visible:opacity-100 disabled:opacity-60 ${rowHeld ? 'opacity-100' : HOVER_REVEAL}`}
                        >
                          {rowHeld ? <Spinner size={12} /> : <X size={13} />}
                        </button>
                      )}
                    </div>
                  )
                })}
              </CardList>
            )}
            <CoordinationGovernanceStrip
              commissions={commissions}
              subGoals={subGoals}
              delegations={delegations}
              agentLabels={agentLabelsById}
            />

            {releaseError && (
              <p role="alert" className="mt-1.5 flex items-start gap-1 text-[11px] leading-snug text-warn-text">
                <AlertCircle size={12} className="mt-0.5 shrink-0" />
                {releaseError}
              </p>
            )}

            {claiming && (
              <div data-subgoal-claim-form aria-busy={claimHeld || undefined} className="mt-2.5">
                {(ownCommissions.length > 0 ||
                  (heldIntent !== null && heldIntent.holder !== SELF_PROJECT_HOLDER)) && (
                  <select
                    value={holder}
                    onChange={(e) => setHolder(e.target.value)}
                    aria-label="Claim as"
                    data-testid="claim-as"
                    disabled={claimHeld}
                    className="mb-1.5 w-full rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none focus:border-line-strong disabled:opacity-60"
                  >
                    <option value={SELF_PROJECT_HOLDER}>Claim as: You</option>
                    {heldIntent &&
                      heldIntent.holder !== SELF_PROJECT_HOLDER &&
                      !ownCommissions.some((candidate) => candidate.id === heldIntent.holder) && (
                        <option value={heldIntent.holder}>Claim as: {heldIntent.holderLabel}</option>
                      )}
                    {ownCommissions.map((c) => (
                      <option key={c.id} value={c.id}>
                        Claim as: {ownAgentById.get(c.agentId)?.label ?? c.agentId}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value)
                      setClaimError(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void claim()
                      if (e.key === 'Escape' && !claimHeld) setClaiming(false)
                    }}
                    placeholder="Claim a sub-goal…"
                    disabled={claimHeld || isProjectSubGoalReleaseScopeHeld(project.id, draft.trim())}
                    className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong disabled:opacity-60"
                  />
                  <button
                    onClick={() => void claim()}
                    disabled={claimHeld || !draft.trim() || isProjectSubGoalReleaseScopeHeld(project.id, draft.trim())}
                    aria-busy={claimHeld || undefined}
                    className={`shrink-0 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
                  >
                    {claimHeld ? 'Claiming…' : 'Claim'}
                  </button>
                </div>
                {claimError && (
                  <p className="mt-1.5 flex items-start gap-1 text-[11px] leading-snug text-warn-text">
                    <AlertCircle size={12} className="mt-0.5 shrink-0" />
                    {claimError}
                  </p>
                )}
              </div>
            )}
          </>
        )}
    </FoldSection>
  )
}

/** The project's open-work backlog (docs/agent-commons.md, D19) — the issues-tray
 *  analog, its own main-column section (S17): posted items awaiting a taker, resolved
 *  items with their credit line, and the post form. Posting dispatches synchronously to the
 *  project's STANDING contributors (through the same role/reach/guardian walls as a
 *  prompted effect); the returned item is already done when one took it. Live on
 *  `openwork.changed`. */
const OPEN_WORK_ACTION_LABELS: Record<ProjectEffectType, string> = {
  'connector.read': 'Read from a connector',
  'connector.write': 'Write through a connector',
  'mcp.query': 'Query an MCP tool',
  'mcp.mutate': 'Change something with an MCP tool',
  charge: 'Record a charge',
}

const openWorkTargetPlaceholder = (type: ProjectEffectType | ''): string => {
  if (type.startsWith('connector.')) return 'Connector or resource…'
  if (type.startsWith('mcp.')) return 'MCP server or tool…'
  if (type === 'charge') return 'Budget or charge description…'
  return 'Choose an action first…'
}

function OpenWorkList({ projectId, shared, guarded }: { projectId: string; shared: boolean; guarded: boolean }) {
  const { AutomationNotice } = useSectionShell()
  const items = useOpenSubGoals(projectId).data ?? []
  // Read once here rather than per row: every row's mention roster drops the
  // caller, and this is one cached query either way.
  const me = useMe().data
  const myName = me?.tenant.name
  useOpenWorkCreationStatus()
  const heldIntent = heldOpenWorkIntent(projectId)
  const held = heldIntent !== null
  const [subGoal, setSubGoal] = useState('')
  const [type, setType] = useState<ProjectEffectType | ''>('')
  const [target, setTarget] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  // The post form is ON DEMAND, disclosed by the section header's verb — the
  // backlog reads as a backlog, not as a permanently-open form.
  const [composing, setComposing] = useState(false)
  useEffect(() => {
    if (!heldIntent) return
    setSubGoal(heldIntent.request.subGoal)
    setType(heldIntent.request.type)
    setTarget(heldIntent.request.target)
    setNote(heldIntent.request.note ?? '')
    setComposing(true)
  }, [heldIntent])

  const post = async () => {
    if (held || !me || !subGoal.trim() || !type || !target.trim()) return
    setError(null)
    try {
      const result = await enqueueOpenWorkCreation({
        tenantId: me.tenant.id,
        projectId,
        request: { subGoal, type, target, ...(note.trim() ? { note } : {}) },
      })
      if (result.outcome === 'applied') {
        setSubGoal('')
        setType('')
        setTarget('')
        setNote('')
        setComposing(false)
      } else {
        setError('The work item wasn’t posted. Review it and try again when ready.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post this work item.')
    }
  }

  return (
    <FoldSection
      title="Open work"
      heldOpen={held}
      summary={countOr(items.length, 'item', 'items', 'Nothing posted')}
      actions={
        <SectionAction
          label="Post a work item"
          icon={<Plus size={14} />}
          onClick={() => { if (!held) setComposing((v) => !v) }}
          expanded={composing}
          disabled={held || !me}
          disabledReason={held ? 'Waiting for server acknowledgement' : 'Waiting for your account'}
        />
      }
    >
      {guarded ? (
        <AutomationNotice kind="work" />
      ) : (
        <p role="note" className="mb-3 text-[12px] text-ink-faint">
          Posting and reading the backlog does not claim an item or require Guardian coordination. Reservations and standing coordination are unavailable until this Project has a Guardian.
        </p>
      )}
      {items.length === 0 ? (
        <p className="text-[12px] text-ink-faint">
          No published work items on this project.
        </p>
      ) : (
        <CardList>
          {items.map((o) => (
            <div key={o.id} className="py-3">
              <WorkItemRow
                item={o}
                projectId={projectId}
                shared={shared}
                myName={myName}
                tenantId={me?.tenant.id}
              />
            </div>
          ))}
        </CardList>
      )}
      {composing && (
      <div
        data-open-work-creation-form
        aria-busy={held || undefined}
        className="mt-2 space-y-1.5"
      >
        <input
          autoFocus
          value={subGoal}
          onChange={(e) => setSubGoal(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && !held && setComposing(false)}
          placeholder="What needs doing?"
          aria-label="Work item sub-goal"
          maxLength={OPEN_WORK_FIELD_MAX}
          disabled={held}
          className="w-full rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as ProjectEffectType)}
            aria-label="Effect type"
            disabled={held}
            className="rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none focus:border-line-strong"
          >
            <option value="" disabled>Choose an action…</option>
            {PROJECT_EFFECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {OPEN_WORK_ACTION_LABELS[t]}
              </option>
            ))}
          </select>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void post()
              if (e.key === 'Escape' && !held) setComposing(false)
            }}
            placeholder={openWorkTargetPlaceholder(type)}
            aria-label="Effect target"
            maxLength={OPEN_WORK_FIELD_MAX}
            disabled={held || !type}
            className="min-w-44 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
          />
          <button
            onClick={() => void post()}
            disabled={held || !me || !subGoal.trim() || !type || !target.trim()}
            aria-busy={held || undefined}
            // Named, because the project page carries a SECOND "Post" (the
            // discussion composer): identical accessible names on two buttons
            // that do different things is ambiguous to a screen reader, and it
            // made the notifications e2e's selector ambiguous too.
            aria-label="Post work item"
            className={`shrink-0 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
          >
            {held ? 'Posting…' : 'Post work'}
          </button>
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && !held && setComposing(false)}
          placeholder="Helpful context (optional)"
          aria-label="Work item context"
          maxLength={OPEN_WORK_FIELD_MAX}
          disabled={held}
          className="w-full rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
        />
        {error && <p className="text-[11px] text-removed">{error}</p>}
      </div>
      )}
      <Suspense fallback={<p role="status">Loading coordinated tasks…</p>}>
        <TaskWorkList projectId={projectId} />
      </Suspense>
    </FoldSection>
  )
}

/** The watch toggle (D24) — subscribe to a shared Project's public acts (work
 *  posted / resolved / commented / retracted land in your bell). Reads and writes
 *  the caller's own subscription; the server walls it on visibility. */
function WatchButton({ projectId }: { projectId: string }) {
  const state = useWatchState(projectId).data
  return <WatchToggle subject={{ kind: 'project', id: projectId }} watching={state?.watching === true} ready={!!state} />
}

/** One work item on the backlog (D19), now a CONVERSATION (D23): the status line,
 *  a flat comment thread (anyone who can see the project may comment — the
 *  issue-thread analog), and the honest close (Retract — shown to the likely-
 *  permitted: the poster or the project owner; the server is the gate either way). */
function WorkItemRow({
  item: o,
  projectId,
  shared,
  myName,
  tenantId,
}: {
  item: OpenSubGoal
  projectId: string
  /** Whether the Project is shared — the wall COMMONS-22 puts on the mention
   *  fan-out, and therefore the wall on the hint that promises it. */
  shared: boolean
  myName?: string
  tenantId?: string
}) {
  const comments = o.comments ?? []
  // Remembered across a trip out of this page (`lib/disclosure`), for the same
  // reason the feed card's is: the authors in this thread are doors, and an
  // opened thread that re-folds while you follow one is a reading position the
  // UI threw away.
  const [threadOpen, setThreadOpen] = useDisclosure('work-item-thread', o.id)
  const [draft, setDraft] = useState('')
  const [confirmingRetract, setConfirmingRetract] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useWorkItemCommentCreationStatus()
  useWorkItemRetractionStatus()
  const heldComment = heldWorkItemCommentIntent(projectId, o.id)
  const commentHeld = heldComment !== null
  const retractionHeld = isWorkItemRetractionHeld(projectId, o.id)
  const effectiveThreadOpen = threadOpen || commentHeld
  useEffect(() => {
    if (!heldComment) return
    setDraft(heldComment.body)
  }, [heldComment])
  // The SERVER's answer, not a display-name comparison: standing is compared by
  // raw tenant id (names are attacker-controlled and renameable), and those ids
  // are stripped from the wire face — so the client cannot derive this. Gating
  // on the name was wrong both ways: a renamed owner lost the retract it
  // holds, and a colliding name was shown one that 403s.
  const mayRetract = o.status === 'open' && o.canRetract === true
  // S13 — the poster / retractedBy / comment author are public identities, so
  // each is a door to that owner's profile (the shared OwnerLink), like every other
  // byline. Theme #3's work-item-poster RefLink target, finally built.
  const rel = useRelations()

  // Notification door (docs/notification-routing.md, R4): when a work.* / mentioned
  // bell targets THIS item, scroll to it, flash a highlight, open its thread, and
  // (if the bell was a comment) anchor that comment. Consumed once so Back / an
  // unrelated re-render never re-fires the flash.
  const { pending } = usePendingFocus()
  const isFocus = pending?.projectId === projectId && pending?.workItemId === o.id
  const focusCommentId = isFocus ? pending?.commentId ?? null : null
  const rowRef = useRef<HTMLDivElement>(null)
  const [anchorComment, setAnchorComment] = useState<string | null>(null)
  // The shared focus-flash (scroll + highlight + consume-once). A comment / mention
  // bell points INTO the thread → open it and anchor that comment; a posted /
  // resolved / retracted bell just scrolls + flashes the row (no noisy composer).
  const flash = useFocusFlash(isFocus, rowRef, () => {
    if (focusCommentId) {
      setThreadOpen(true)
      setAnchorComment(focusCommentId)
    }
  })

  // The mention picker (COMMONS-22's write side). Its roster is this item's own
  // participants — every one of them a byline already on this row — and it
  // renders only where a mention can RING: the fan-out is walled to a shared
  // Project, so on a private one the hint below would promise a notification
  // that cannot happen.
  const voices = useMemo(() => (shared ? workItemVoices(o, myName) : []), [shared, o, myName])
  const mention = useMentionPicker<HTMLInputElement>({
    roster: voices,
    draft,
    setDraft,
    onKeyDown: (e) => {
      if (e.key === 'Enter') void send()
    },
  })
  useAppliedWorkItemComment(tenantId, projectId, o.id, draft, () => {
    setDraft('')
    mention.close()
  })
  const send = async () => {
    if (commentHeld || retractionHeld || !tenantId || !draft.trim()) return
    setError(null)
    try {
      const result = await enqueueWorkItemCommentCreation({ tenantId, projectId, itemId: o.id, body: draft })
      if (result.outcome === 'applied') {
        setDraft('')
        mention.close()
      } else {
        setError('The comment wasn’t posted. Review it and try again when ready.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post this comment.')
    }
  }
  const confirmRetract = () => {
    if (commentHeld || retractionHeld || !tenantId) return
    setConfirmingRetract(false)
    setError(null)
    void enqueueWorkItemRetraction({ tenantId, projectId, itemId: o.id }).then((outcome) => {
      if (outcome === 'discarded') setError('The item wasn’t retracted. Review its current state before trying again.')
    })
  }

  return (
    <div
      ref={rowRef}
      className={`flex items-start gap-2.5 scroll-mt-6 rounded-lg -mx-2 px-2 py-1 transition-colors ${
        flash ? FOCUS_FLASH_CLASS : 'ring-1 ring-transparent'
      }`}
    >
      <span
        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
          o.status === 'done' ? 'bg-ok' : o.status === 'retracted' ? 'bg-line-strong' : 'bg-warn'
        }`}
      />
      <div className="min-w-0 flex-1">
        {/* The title is the door to the item's OWN page (GitHub's issue-title-as-link);
            the comment-count link below stays the inline quick-thread. */}
        <button
          onClick={() => rel.navigate('projects', projectId, o.id)}
          className={`block max-w-full text-left text-[13px] ${DOOR_CLASS} ${
            o.status === 'retracted' ? 'text-ink-faint line-through' : 'text-ink'
          }`}
        >
          {o.subGoal}
        </button>
        {/* S3 — the prose written to help a taker decide (server-stamped; empty for a
            native post today, carried on A2A/seeded items). Revealed, not hidden. */}
        {o.note && (o.type !== 'task' || o.note !== o.subGoal) && <p className="mt-0.5 text-[12px] leading-snug text-ink-soft">{o.note}</p>}
        <div className="text-[11px] text-ink-faint">
          {o.type === 'task' ? 'Task offer · ' : `${o.type} → `}{o.target}
          {/* Provenance, not authority (D20): an A2A-posted item passed the same walls.
              A verified peer credential (D28) upgrades the stamp with its registered name. */}
          {o.via === 'a2a' ? (o.verifiedPeer ? ` · via A2A · ${o.verifiedPeer} ✓` : ' · via A2A') : ''}
          {/* S3 — the lifecycle is three timestamped transitions, not just a status
              word: carry WHEN on the terminus. S13/FWD-5 Phase 3 — done-by is the
              attribution CHAIN: the agent (Bot badge, text — an agent has no page)
              + its owner namespace (a door), the grant on the tooltip. */}
          {o.status === 'done' ? (
            <span title={o.resolvedBy ? `Resolved under commission ${o.resolvedBy}` : undefined}>
              {o.contributionResolution ? (
                <>
                  {' · '}done by{' '}
                  <button
                    type="button"
                    onClick={() => rel.navigate('projects', projectId, `changes/${o.contributionResolution!.contributionId}`)}
                    className={`text-ink-soft ${DOOR_CLASS}`}
                  >
                    Contribution
                  </button>
                  {' '}· landed by{' '}
                  <OwnerLink bare ownerName={o.contributionResolution.by} onClick={() => rel.openOwner(o.contributionResolution!.by)} />
                </>
              ) : o.type === 'task' ? ' · Closed' : (
                <>
                  {' · '}{resolvedWorkKindLabel(o)} · done by <AgentActor label={o.resolvedByLabel} />
                  {o.resolvedByOwner ? (
                    <>
                      {' '}· agent of{' '}
                      <OwnerLink bare ownerName={o.resolvedByOwner} onClick={() => rel.openOwner(o.resolvedByOwner!)} />
                    </>
                  ) : null}
                </>
              )}
              {o.resolvedAt ? ` · ${relativeTime(o.resolvedAt)}` : ''}
            </span>
          ) : o.status === 'retracted' ? (
            <>
              {' · '}retracted by{' '}
              <OwnerLink bare ownerName={o.retractedBy ?? o.postedBy} onClick={() => rel.openOwner(o.retractedBy ?? o.postedBy)} />
              {o.retractedAt ? ` · ${relativeTime(o.retractedAt)}` : ''}
            </>
          ) : (
            <>
              {' · '}posted by <OwnerLink bare ownerName={o.postedBy} onClick={() => rel.openOwner(o.postedBy)} /> ·{' '}
              {relativeTime(o.postedAt)} — awaiting a taker
            </>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-3 text-[11px]">
          <button
            onClick={() => { if (!commentHeld) setThreadOpen(!effectiveThreadOpen) }}
            aria-expanded={effectiveThreadOpen}
            aria-disabled={commentHeld || undefined}
            disabled={commentHeld}
            className={INLINE_ACTION_CLASS}
          >
            {comments.length === 0
              ? 'Comment'
              : `${comments.length} comment${comments.length === 1 ? '' : 's'}`}
          </button>
          {mayRetract && (
            <button
              onClick={() => setConfirmingRetract(true)}
              disabled={commentHeld || retractionHeld}
              className={INLINE_ACTION_CLASS}
              title="Permanently close this item unresolved (poster or project owner)"
            >
              {retractionHeld ? 'Retracting…' : 'Retract'}
            </button>
          )}
        </div>
        {effectiveThreadOpen && (
          <div className="mt-1.5 space-y-1.5 border-l-2 border-line pl-2.5">
            {comments.map((c) => (
              <div
                key={c.id}
                className={`rounded text-[12px] leading-snug text-ink-soft transition-colors ${
                  c.id === anchorComment ? 'bg-accent-tint -mx-1 px-1' : ''
                }`}
              >
                {/* S13/FWD-5 — the comment author renders by principal KIND: a human is
                    an owner door; an agent wears the Bot badge (one funnel). */}
                <ActorByline name={c.author} kind={c.authorKind} onOwnerClick={() => rel.openOwner(c.author)} />
                <span className="text-ink-faint"> · {relativeTime(c.at)}</span>
                <div className="whitespace-pre-wrap">{renderCommentBody(c.body)}</div>
              </div>
            ))}
            <div
              data-work-item-comment-form
              aria-busy={commentHeld || undefined}
              className="flex items-center gap-1.5"
            >
              <input
                {...mention.fieldProps}
                value={draft}
                placeholder={mentionHint(shared)}
                aria-label={`Comment on ${o.subGoal}`}
                maxLength={WORK_ITEM_COMMENT_MAX}
                disabled={commentHeld || retractionHeld}
                className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
              />
              <button
                onClick={() => void send()}
                disabled={commentHeld || retractionHeld || !tenantId || !draft.trim()}
                className={`shrink-0 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
              >
                {commentHeld ? 'Posting…' : 'Post'}
              </button>
              {mention.list}
            </div>
          </div>
        )}
        {error && <p className="mt-1 text-[11px] text-removed">{error}</p>}
        {confirmingRetract && (
          <ConfirmDialog
            title={`Retract ${o.subGoal}?`}
            body={WORK_ITEM_RETRACTION_SCOPE}
            confirmLabel="Retract work item"
            onConfirm={confirmRetract}
            onCancel={() => setConfirmingRetract(false)}
          />
        )}
      </div>
    </div>
  )
}

export { SessionsSection, ProjectsSection, ProjectRow, ContributorRow }
