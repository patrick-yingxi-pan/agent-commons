import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { DeferredCadenceEditor } from '../DeferredCadenceEditor.tsx'
import { RoutineFusedTraceBand, RoutineRowRunGlyphs } from '../DeferredResourceVisuals.tsx'
import { useScheduleDraftCommit } from '../../controller/useScheduleDraftCommit.ts'
import { namedIconProps } from '../../lib/namedIcon.ts'
import { canStopScheduleRun, SCHEDULE_RUN_STOP_LABEL, SCHEDULE_RUN_STOP_PENDING_LABEL, SCHEDULE_RUN_STOP_SCOPE } from '../../lib/scheduleRunStopPresentation.ts'
import { AlertCircle, Bell, Check, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Clock, MinusCircle, PauseCircle, Pencil, Play, PlayCircle, Plus, Square, SendHorizontal, Trash2, X } from 'lucide-react'
import { audienceLabel } from '../../lib/audienceLabel'
import { collectionEmptyCopy } from '../../lib/collectionEmpty'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { identityTitleProps } from '../../lib/identityTitle'
import { type CadenceSpec, TIMED_FREQS, WEEKDAY_NAMES, describeCadence, nextRunLabel, parseCadence } from '../../lib/cadence'
import { effortLevelsFor, pickedModel, pickedProvider, resolveEffort, type ModelPick } from '../../lib/models'
import { parseModelChoice } from '../../lib/legacyModelChoice.ts'
import { routineAgentSelection } from '../../lib/routineAgentSelection'
import { ModelPickerMenu } from '../ModelPickerMenu'
import { STEP_TOOLS } from '../../lib/stepTools'
import { cleanSteps, moveStep, removeStep } from '../../lib/steps'
import { DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { SOFT_BUTTON_CLASS, DANGER_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../lib/button'
import { FORM_INPUT_CLASS } from '../../lib/formInput'
import { LocusGutter } from '../LocusGutter'
import { GrantsPanel } from '../GrantsPanel'
import { DeferredProposalsPanel as ProposalsPanel } from '../DeferredProposalsPanel'
import { Tooltip } from '../Tooltip'
import { ConfirmDialog } from '../ConfirmDialog'
import { CopyButton } from '../CopyButton'
import { Spinner } from '../Spinner'
import { BackButton } from '../BackButton'
import { PageActionButton } from '../PageActionButton'
import { CompositePageControls, CompositeResourcePage, MainCollectionTemplate, ResourcePageActions as SectionActions, ResourcePageHeader as PageHeader, ResourcePageList as CardList, ResourcePageSection as FoldSection, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { ScheduledFilterMenu } from '../ScheduledFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { scheduleSection, type ScheduleSectionId } from '../../lib/compositeSections'
import { usePendingFocus, useFocusFlash, FOCUS_FLASH_CLASS } from '../../lib/focusContext'
import { useRoutineFilter } from '../../lib/useRoutineFilter'
import { collectionProjectionItems, partitionedCollectionProjection } from '../../lib/collectionProjection'
import { clampRoutineFilter, filterRoutines } from '../../lib/routineFilter'
import { relativeTime } from '../../lib/relativeTime'
import { countLabel, countOr } from '../../lib/countLabel'
import type { ScheduledRun, ScheduledTask, ScheduleTemplate, StepTool, WorkflowStep } from '../../../contract/cowork.ts'
import { useMe, useAgents, useGrants, useProviders, useSavedContexts, useScheduleTemplates, useSchedules } from '../../api/hooks.ts'
import { resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { keys } from '../../api/keys.ts'
import { isScheduleMutationHeld, toggleScheduleEnabled, updateSchedule, useScheduleMutationStatus } from '../../controller/scheduleMutations'
import { enqueueScheduleDeletion, isScheduleDeletionHeld, ROUTINE_DELETE_SCOPE, ROUTINE_MUTATION_WAIT, useScheduleDeletionStatus } from '../../controller/scheduleDeletionMutations'
import { enqueueScheduleRun, isScheduleRunHeld, useScheduleRunStatus } from '../../controller/scheduleRunMutations'
import { enqueueScheduleRunStop, isScheduleRunStopHeldForTask, useScheduleRunStopStatus } from '../../controller/scheduleRunStopMutations'
import { enqueueScheduleCreation } from '../../controller/scheduleCreationMutations'
import type { RevisionedMutationOutcome } from '../../controller/revisionedMutationCore'
import { SHARING_MUTATION_WAIT } from '../../controller/grantMutations.ts'
import { DEFAULT_PROVIDER_ID } from '../../../contract/index.ts'
import { KIND_ICON, KIND_LABEL } from '../artifactPreview'
import { InlineOperationStatus } from '../InlineOperationStatus'
import { useRelations } from '../../controller/useRelations'
import { runSessionId } from '../../../contract/ids.ts'
import { HOVER_REVEAL, HOVER_CUE, SECTION_REVEAL_GROUP } from '../../lib/hoverReveal'
import { SectionAction } from '../SectionAction'
import { useSectionShell, ProviderMark, useContextDoor, DiscussionsPanel, useRecordView, StatusPill, stepToolIcon, toneChip, ToolGlyph, PipeNode, ToolChip, ScheduleCreationFeedback, NewScheduleRow, SearchBox, Toggle } from './sectionShared.tsx'

const DeferredRoutineMcpApprovalPanel = lazy(() => import('../RoutineMcpApprovalPanel.tsx').then(({ RoutineMcpApprovalPanel }) => ({ default: RoutineMcpApprovalPanel })))

/** The status pill for a task row / header: paused, failed, or "ran …". */
function taskPill(task: ScheduledTask): { tone: 'ok' | 'warn' | 'bad' | 'neutral'; label: string } {
  if (!task.enabled) return { tone: 'neutral', label: 'Paused' }
  if (task.lastStatus === 'failed') return { tone: 'bad', label: 'Failed' }
  if (task.lastStatus === 'cancelled') return { tone: 'ok', label: 'Active' }
  const last = task.runs[0]
  return { tone: 'ok', label: last ? `Ran ${relativeTime(last.at)}` : 'Active' }
}

/** The Routines section. Its main page and rail branch read the same live
 * routine filter, so the tree's head is an honest projection of this list. */
function ScheduledSection({
  scheduleId,
  scheduleSectionId,
  onOpenSchedule,
  onBack,
  backTo,
  onOpenSession,
}: {
  /** Which routine detail to show (null = the list) — the controlled source of
   *  truth, set by the controller however the detail was reached. */
  scheduleId: string | null
  scheduleSectionId?: string | null
  onOpenSchedule: (id: string) => void
  onBack: () => void
  backTo: NavLocation | null
  /** Open a run's session (the run-history rows + the rail both land here). */
  onOpenSession: (id: string) => void
}) {
  // The routines + their runs come straight from the server (one live source,
  // shared with the rail tree). Mutations are commands; the run.*
  // events invalidate the cache, so the list reflects run-now / the daemon live.
  const schedulesQ = useSchedules()
  const tenantId = useMe().data?.tenant.id
  useScheduleMutationStatus()
  useScheduleDeletionStatus()
  useScheduleRunStatus()
  useScheduleRunStopStatus()
  const items = schedulesQ.data ?? []
  const rel = useRelations()
  const projects = rel.allProjects()
  const projectIds = new Set(projects.map((project) => project.id))
  const [rawRoutineFilter, updateRoutineFilter] = useRoutineFilter()
  const routineFilter = clampRoutineFilter(rawRoutineFilter, projectIds)
  const [query, setQuery] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTask | null>(null)
  const scheduleIdRef = useRef(scheduleId)
  scheduleIdRef.current = scheduleId
  const scheduledSectionMountedRef = useRef(false)
  useEffect(() => {
    scheduledSectionMountedRef.current = true
    return () => { scheduledSectionMountedRef.current = false }
  }, [])
  const scheduleMutationHeld = (id: string) =>
    isScheduleMutationHeld(id) || isScheduleDeletionHeld(id) || isScheduleRunHeld(id) || isScheduleRunStopHeldForTask(id)
  const toggleEnabled = (id: string) => {
    const t = items.find((x) => x.id === id)
    // The toggle is always rendered from `items`, so `t` is present; guard rather
    // than send an unresolved state (the server applies an explicit value only).
    if (t && !scheduleMutationHeld(id)) void toggleScheduleEnabled(id, !t.enabled)
  }
  const requestDelete = (task: ScheduledTask) => {
    if (!scheduleMutationHeld(task.id)) setDeleteTarget(task)
  }
  const confirmDelete = () => {
    const task = deleteTarget
    if (!task || scheduleMutationHeld(task.id)) return
    setDeleteTarget(null)
    void enqueueScheduleDeletion(task.id, task.revision ?? 0).then((outcome) => {
      if (outcome === 'applied' && scheduleIdRef.current === task.id) onBack()
    })
  }
  const deletionDialog = deleteTarget ? (
    <ConfirmDialog
      title={`Delete “${deleteTarget.name}”?`}
      body={ROUTINE_DELETE_SCOPE}
      confirmLabel="Delete routine"
      onConfirm={confirmDelete}
      onCancel={() => setDeleteTarget(null)}
    />
  ) : null

  const runNow = (id: string) => {
    const task = items.find((schedule) => schedule.id === id)
    if (!task || scheduleMutationHeld(id) || task.runs.some((run) => run.status === 'running')) return
    void enqueueScheduleRun(id)
  }
  const stopRun = (scheduleId: string, runId: string) => {
    if (!scheduleMutationHeld(scheduleId)) void enqueueScheduleRunStop({ scheduleId, runId })
  }

  const addFromTemplate = async (tpl: ScheduleTemplate): Promise<RevisionedMutationOutcome> => {
    if (!tenantId) return 'discarded'
    const created = await enqueueScheduleCreation({ tenantId, seed: tpl.seed })
    if (
      created.outcome === 'applied' &&
      scheduledSectionMountedRef.current &&
      scheduleIdRef.current === null
    ) {
      onOpenSchedule(created.taskId)
    }
    return created.outcome
  }

  // Clicking a row drills into the task's workflow + run history.
  const open = scheduleId ? (items.find((t) => t.id === scheduleId) ?? null) : null
  if (open)
    return (
      <>
        <ScheduledDetail
          task={open}
          sectionId={scheduleSectionId}
          running={isScheduleRunHeld(open.id) || open.runs.some((run) => run.status === 'running')}
          mutationHeld={scheduleMutationHeld(open.id)}
          onBack={onBack}
          backTo={backTo}
          onToggleEnabled={() => toggleEnabled(open.id)}
          onRunNow={() => runNow(open.id)}
          onStopRun={(runId) => stopRun(open.id, runId)}
          onOpenSession={onOpenSession}
          onRemove={() => requestDelete(open)}
        />
        {deletionDialog}
      </>
    )
  if (scheduleId) {
    return (
      <UnavailableResourcePage
        title="Routine"
        state={resolveResourceUnavailable([schedulesQ])}
        message="This routine isn’t visible from this account (or no longer exists)."
        backTo={backTo ?? { kind: 'section', section: 'scheduled', projectId: null, scheduleId: null }}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.schedules])}
      />
    )
  }

  const needle = query.trim().toLowerCase()
  const matches = items.filter(
    (t) =>
      needle === '' ||
      t.name.toLowerCase().includes(needle) ||
      t.subtitle.toLowerCase().includes(needle) ||
      t.steps.some((s) => s.tool.label.toLowerCase().includes(needle)),
  )
  const filtered = filterRoutines(matches, routineFilter, {
    projectIdOfTask: rel.scheduleProjectId,
    projectName: (projectId) => projects.find((project) => project.id === projectId)?.name ?? 'Project',
  })
  const groups = filtered.groups
    .filter((group) => group.tasks.length > 0)
    .map((group) => ({
      key: group.key,
      label: group.label || 'Routines',
      items: group.tasks,
    }))
  const projection = partitionedCollectionProjection({
    section: 'scheduled',
    fallbackLabel: 'Routines',
    empty: collectionEmptyCopy('routines', items.length),
    itemNoun: 'routine',
    presentation: 'foldable',
    groups: groups.map((group) => ({
      key: group.key,
      label: group.label,
      tone: group.key === 'paused' ? 'muted' : undefined,
      items: collectionProjectionItems(
        group.items,
        (task) => task.id,
        (task) => task.name,
      ),
    })),
  })

  return (
    <>
    <CompositeResourcePage section="scheduled">
      <PageHeader
        title="Routines"
        subtitle="Recurring workflows your agents run on a cadence and deliver the result."
      >
        <NewScheduleControl onAdd={addFromTemplate} />
      </PageHeader>
      <CompositePageControls
        section="scheduled"
        filter={
          <ScheduledFilterMenu
            filter={routineFilter}
            onChange={updateRoutineFilter}
            projects={projects}
            placement="page"
          />
        }
        search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search routines…" mirrorsRailFor="scheduled" />}
      />

      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => (
          <ScheduledRow
            task={item.value}
            running={isScheduleRunHeld(item.value.id) || item.value.runs.some((run) => run.status === 'running')}
            mutationHeld={scheduleMutationHeld(item.value.id)}
            hidePausedPill={routineFilter.groupBy === 'status'}
            onOpen={() => onOpenSchedule(item.value.id)}
            onToggle={() => toggleEnabled(item.value.id)}
            onRunNow={() => runNow(item.value.id)}
            onStopRun={(runId) => stopRun(item.value.id, runId)}
            onRemove={() => requestDelete(item.value)}
          />
        )}
      />
    </CompositeResourcePage>
    {deletionDialog}
    </>
  )
}

function ScheduledRow({
  task,
  running,
  mutationHeld,
  hidePausedPill,
  onOpen,
  onToggle,
  onRunNow,
  onStopRun,
  onRemove,
}: {
  task: ScheduledTask
  running: boolean
  mutationHeld: boolean
  hidePausedPill: boolean
  onOpen: () => void
  onToggle: () => void
  onRunNow: () => void
  onStopRun: (runId: string) => void
  onRemove: () => void
}) {
  const lead = task.steps[0]?.tool ?? task.delivery.tool
  const pill = running ? { tone: 'warn' as const, label: 'Running…' } : taskPill(task)
  const lastRun = task.runs[0]
  return (
    // The row is a @container: its metadata is gated on the row's OWN width,
    // not the viewport (UI-9, docs/ui-invariants.md) — at 768px the viewport
    // is `md:` but the rail leaves this row ~450px, which can't afford what
    // `md:` promises; the rail/panel resize the row independently of the
    // window. Fixed-width blocks yield in order (next-run info, then the
    // pill) so the flex-1 name column — the row's identity — never collapses.
    <div
      onClick={cardDoor.cardDoorClick(onOpen)}
      className={`group @container flex items-center gap-3 ${cardDoor.ROW_DOOR_CLASS}`}
    >
      {/* The WHOLE row drills into the detail (UI-17) — see ContextRow: the hover
          wash covered the row while only this region took the click. The trailing
          controls (run, delete, the enabled switch) keep their own handlers.
          Dividers come from the ledger container's divide-y (lib/ledger). */}
      <div className="flex min-w-0 flex-1 items-center gap-3 py-3">
        <span data-routine-lead className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-panel-2">
          <ToolGlyph tool={lead} size={16} />
        </span>

        <div className="min-w-0 flex-1 overflow-hidden">
          <button
            onClick={onOpen}
            className={`block max-w-full truncate text-left text-[13px] text-ink hover:text-co ${DOOR_CLASS}`}
          >
            {task.name}
          </button>
          <MiniPipeline task={task} />
          <div className="truncate text-[12px] text-ink-faint @2xl:hidden">
            {task.steps.length} step{task.steps.length === 1 ? '' : 's'} · {task.subtitle}
          </div>
        </div>

        <div className="hidden shrink-0 pr-1 text-right @2xl:block">
          <div className="text-[12px] text-ink-soft">next {task.next}</div>
          <div className="text-[11px] text-ink-faint">{lastRun ? `ran ${relativeTime(lastRun.at)}` : 'no runs yet'}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <RoutineRowRunGlyphs runs={task.runs} />
        {/* In a tight row the pill yields its width to the name column. Avoid
            repeating "Paused" only when the routine already sits in the Paused group. */}
        {(running || task.enabled || !hidePausedPill) && (
          <span className="hidden @sm:block">
            <StatusPill tone={pill.tone} label={pill.label} />
          </span>
        )}

        <div className={`flex items-center gap-1 focus-within:opacity-100 ${HOVER_REVEAL}`}>
          {running ? (canStopScheduleRun(task.own) ? <Tooltip label={SCHEDULE_RUN_STOP_SCOPE}>
            <button onClick={() => { const active = task.runs.find((run) => run.status === 'running'); if (active) onStopRun(active.id) }} disabled={mutationHeld} aria-label={SCHEDULE_RUN_STOP_LABEL} title={SCHEDULE_RUN_STOP_SCOPE} className="flex h-7 w-7 items-center justify-center rounded-md text-danger hover:bg-panel-2 disabled:opacity-40"><Square size={14} /></button>
          </Tooltip> : <span className="text-[11px] text-ink-faint">Running</span>) : <Tooltip label={mutationHeld ? ROUTINE_MUTATION_WAIT : 'Run now'}>
            <button
              onClick={onRunNow}
              disabled={mutationHeld}
              aria-label={`Run ${task.name} now`}
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play size={14} />
            </button>
          </Tooltip>}
          <button
            onClick={onRemove}
            disabled={mutationHeld}
            title={mutationHeld ? ROUTINE_MUTATION_WAIT : 'Delete routine'}
            aria-label={`Delete ${task.name}`}
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-removed-bg hover:text-removed disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={14} />
          </button>
        </div>

        <Toggle on={task.enabled} onToggle={onToggle} ariaLabel={`${task.name} enabled`} disabled={mutationHeld} />
      </div>
    </div>
  )
}

/** The row's at-a-glance pipeline: the step tools joined by chevrons, capped by
 *  the delivery target. Collapses the middle to "+N" past four steps. */
function MiniPipeline({ task }: { task: ScheduledTask }) {
  const rel = useRelations()
  const tools = task.steps.map((s) => s.tool)
  const shown = tools.length > 4 ? tools.slice(0, 3) : tools
  const overflow = tools.length - shown.length
  const artifactDelivery = rel.scheduleArtifactFor(task.id)
  const sessionDelivery = rel.scheduleSessionFor(task.id)
  const deliveryTarget = artifactDelivery?.name ?? sessionDelivery
  const ArtifactDeliveryIcon = artifactDelivery ? KIND_ICON[artifactDelivery.kind] : null
  return (
    <div className="mt-1 hidden items-center gap-1 @sm:flex">
      {shown.map((t, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <ChevronRight size={11} className="text-ink-faint" />}
          <PipeNode tool={t} />
        </span>
      ))}
      {overflow > 0 && (
        <>
          <ChevronRight size={11} className="text-ink-faint" />
          <span className="rounded bg-panel-2 px-1 text-[10px] font-medium text-ink-soft">+{overflow}</span>
        </>
      )}
      <ChevronRight size={11} className="text-ink-faint" />
      {artifactDelivery && ArtifactDeliveryIcon ? (
        <span
          title={`${KIND_LABEL[artifactDelivery.kind]} · ${deliveryTarget}`}
          aria-label={`${KIND_LABEL[artifactDelivery.kind]} · ${deliveryTarget}`}
          className="flex h-5 min-w-0 max-w-40 items-center gap-1 rounded bg-panel-2 px-1 text-[10px] font-medium text-ink-soft"
        >
          <ArtifactDeliveryIcon size={12} className="shrink-0" />
          <span className="truncate">{KIND_LABEL[artifactDelivery.kind]} · {deliveryTarget}</span>
        </span>
      ) : (
        <PipeNode tool={task.delivery.tool} />
      )}
    </div>
  )
}

/** "New routine" — a template picker cloned from AddContextControl. Picking a
 *  template seeds a fully-formed (paused) task into local state and drills straight
 *  into its detail, so the user lands on a populated workflow rather than a form. */
function NewScheduleControl({
  onAdd,
}: {
  onAdd: (tpl: ScheduleTemplate) => Promise<RevisionedMutationOutcome>
}) {
  const [open, setOpen] = useState(false)
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null)
  const [creationError, setCreationError] = useState<string | null>(null)
  const held = pendingTemplate !== null
  const { AnchoredPopover } = useSectionShell()
  const dismiss = () => { if (!held) setOpen(false) }
  const templates = useScheduleTemplates().data ?? []

  // Group templates by category, preserving first-seen order.
  const cats: { label: string; items: ScheduleTemplate[] }[] = []
  for (const t of templates) {
    let c = cats.find((x) => x.label === t.category)
    if (!c) {
      c = { label: t.category, items: [] }
      cats.push(c)
    }
    c.items.push(t)
  }

  const createFromTemplate = async (tpl: ScheduleTemplate) => {
    if (pendingTemplate) return
    setPendingTemplate(tpl.name)
    setCreationError(null)
    const outcome = await onAdd(tpl)
    if (outcome === 'applied') setOpen(false)
    else setCreationError('The routine was not created. Your template choice is still here.')
    setPendingTemplate(null)
  }
  const togglePicker = () => setOpen((current) => !current)
  const openFromRail = () => { if (!held) setOpen(true) }

  return (
    <div className="relative">
      <PageActionButton
        icon={<Plus size={15} />}
        onClick={togglePicker}
        disabled={held}
        mirrorsRailFor="scheduled"
        onRailInvoke={openFromRail}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        New routine
      </PageActionButton>

      <AnchoredPopover
        open={open}
        onDismiss={dismiss}
        role="dialog"
        ariaLabel="New routine"
        ariaBusy={held || undefined}
        placementClassName="right-0 z-30 mt-2 w-[340px] overflow-hidden"
      >
          <div className="max-h-[min(60dvh,440px)] overflow-y-auto p-2">
            <ScheduleCreationFeedback pendingTemplate={pendingTemplate} error={creationError} />
            {cats.map((c) => (
              <div key={c.label} className="pb-1">
                <p className="px-1.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                  {c.label}
                </p>
                {c.items.map((t) => (
                  <NewScheduleRow
                    key={t.name}
                    tpl={t}
                    onAdd={() => void createFromTemplate(t)}
                    disabled={held}
                    busy={pendingTemplate === t.name}
                  />
                ))}
              </div>
            ))}
          </div>
      </AnchoredPopover>
    </div>
  )
}

/** Drill-down for one scheduled task: the instruction, the workflow rail (lit by
 *  whichever run is selected), recent runs, and the schedule / delivery / tools /
 *  model side panels. */
function ScheduledDetail({
  task,
  sectionId,
  running,
  mutationHeld,
  onBack,
  backTo,
  onToggleEnabled,
  onRunNow,
  onStopRun,
  onOpenSession,
  onRemove,
}: {
  task: ScheduledTask
  sectionId?: string | null
  running: boolean
  mutationHeld: boolean
  onBack: () => void
  backTo: NavLocation | null
  onToggleEnabled: () => void
  onRunNow: () => void
  onStopRun: (runId: string) => void
  /** Open a run's session — the run-history rows link here, same destination as
   *  clicking the routine in the left rail. */
  onOpenSession: (id: string) => void
  onRemove: () => void
}) {
  useRecordView('schedule', task.id)
  const { noticeClassName } = useSectionShell()
  const rel = useRelations()
  // Editing the routine name is a per-action entity edit; the delivery + notify
  // settings live in DeliveryPanel below.
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(task.name)
  const nameBaseRevision = useRef(task.revision ?? 0)
  const {
    busy: nameBusy,
    error: nameError,
    clearError: clearNameError,
    commit,
  } = useScheduleDraftCommit(updateSchedule, task.id, 'name', () => setEditingName(false))
  const cancelName = () => {
    if (nameBusy) return
    setNameDraft(task.name)
    clearNameError()
    setEditingName(false)
  }
  const saveName = async () => {
    const next = nameDraft.trim()
    if (!next || next === task.name || nameBusy) return
    await commit({ name: next }, nameBaseRevision.current)
  }

  // The rail reflects the freshest run (a live "Run now" overrides it with an
  // in-flight state until the new run resolves). Inspecting an *older* run is now
  // done by opening its session from the run history, which carries the full
  // thread + its own run switcher.
  const shownRun = running ? null : (task.runs[0] ?? null)
  const artifactDelivery = rel.scheduleArtifactFor(task.id)
  const artifactDeliveryTarget = artifactDelivery?.name
  const DeliveryIcon = artifactDelivery
    ? KIND_ICON[artifactDelivery.kind]
    : stepToolIcon(task.delivery.tool.id)
  const deliveryLabel = artifactDelivery
    ? `${KIND_LABEL[artifactDelivery.kind]} · ${artifactDeliveryTarget}`
    : task.delivery.tool.label

  // The Sharing stub's source — the roster the section itself renders, never a
  // second fact about it (the project page's stub got that wrong first).
  const scheduleGrants = useGrants('schedule', task.id).data ?? []
  // …and its grant composer's disclosure, the same as the project page's.
  const [sharingSchedule, setSharingSchedule] = useState(false)
  const [sharingHeld, setSharingHeld] = useState(false)
  const selectedSection = scheduleSection(sectionId)
  // A direct Sharing address is the share act itself, not an overview section
  // waiting for a second disclosure click (UI-18's host-vs-payload distinction).
  const sharingPage = selectedSection?.id === 'sharing'
  const own = task.own !== false
  const sectionAllowed = selectedSection?.visibility !== 'owner' || own
  const showScheduleSection = (id: ScheduleSectionId) =>
    sectionAllowed && (!selectedSection || selectedSection.id === id)

  return (
    <CompositeResourcePage section="scheduled" sectionPage={selectedSection !== undefined}>
      {/* A routine is a composite resource: instruction + workflow + execution
          history + its standing configuration. ProjectDetail established the
          page form for that nature, so routines use the same discoverable fold
          scope rather than a payload column plus a configuration sidebar. */}
      <header className={`${PAGE_HEADER_CLASS} ${SECTION_REVEAL_GROUP}`}>
        <div className="flex min-w-0 items-start gap-3">
          <BackButton to={backTo} onBack={onBack} />
          <span
            data-routine-delivery-icon
            title={deliveryLabel}
            {...namedIconProps(deliveryLabel)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-panel-2 text-ink-soft"
          >
            <DeliveryIcon size={20} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {editingName ? (
                <>
                  <h1 className="sr-only">{task.name}</h1>
                  <div className="flex min-w-0 items-center gap-1" aria-busy={nameBusy}>
                    <input
                      autoFocus
                      disabled={nameBusy}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') cancelName()
                        if (e.key === 'Enter') void saveName()
                      }}
                      aria-label="Routine name"
                      className={`${PAGE_TITLE_CLASS} min-w-0 max-w-full rounded-md border border-accent bg-surface px-1.5 py-0.5 outline-none disabled:opacity-60`}
                    />
                    <button
                      onClick={() => void saveName()}
                      disabled={nameBusy || !nameDraft.trim() || nameDraft.trim() === task.name}
                      aria-label={nameBusy ? 'Saving routine name…' : 'Save routine name'}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-accent transition hover:bg-accent-tint disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {nameBusy ? <Spinner size={13} /> : <Check size={13} />}
                    </button>
                    <button
                      onClick={cancelName}
                      disabled={nameBusy}
                      aria-label="Cancel routine rename"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </>
              ) : task.own !== false ? (
                <button
                  disabled={mutationHeld}
                  onClick={() => {
                    setNameDraft(task.name)
                    nameBaseRevision.current = task.revision ?? 0
                    clearNameError()
                    setEditingName(true)
                  }}
                  title={mutationHeld ? ROUTINE_MUTATION_WAIT : 'Rename routine'}
                  className="group flex min-w-0 items-center gap-1.5 rounded-md text-left transition hover:bg-panel-2/60 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <h1 {...identityTitleProps(task.name)} className={`${PAGE_TITLE_CLASS} truncate`}>{task.name}</h1>
                  <Pencil size={14} className={`shrink-0 text-ink-faint ${HOVER_CUE}`} />
                </button>
              ) : (
                // A visitor reads the name; renaming is the owner's act.
                <h1 {...identityTitleProps(task.name)} className={`${PAGE_TITLE_CLASS} truncate`}>{task.name}</h1>
              )}
              {running ? (
                <StatusPill tone="warn" label="Running…" />
              ) : !task.enabled ? (
                <StatusPill tone="neutral" label="Paused" />
              ) : task.lastStatus === 'failed' ? (
                <StatusPill tone="bad" label="Failed" />
              ) : (
                <StatusPill tone="ok" label="Active" />
              )}
            </div>
            <p className="mt-0.5 truncate text-[13px] text-ink-soft">{task.subtitle}</p>
            {nameError && <p role="status" className="mt-1 text-[12px] text-removed">{nameError}</p>}
            {selectedSection && (
              <p className="mt-0.5 text-[13px] font-medium text-ink-soft">{selectedSection.label}</p>
            )}
          </div>
        </div>

        {/* Run / Pause / Delete are the OWNER's acts — the routine's write routes
            gate on ownership, not the (now grant-widened) read. A visitor who was
            shared this routine reads it, discusses it and offers improvements;
            they never see a control that would 404. */}
        {task.own !== false && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <SectionActions>
              <SectionAction label="Delete routine" icon={<Trash2 size={14} />} onClick={onRemove} disabled={mutationHeld} disabledReason={mutationHeld ? ROUTINE_MUTATION_WAIT : undefined} />
            </SectionActions>
            {canStopScheduleRun(task.own) && task.runs.filter((run) => run.status === 'running').map((run) => (
              <button
                key={`stop-${run.id}`}
                type="button"
                onClick={() => onStopRun(run.id)}
                disabled={mutationHeld}
                title={mutationHeld ? ROUTINE_MUTATION_WAIT : SCHEDULE_RUN_STOP_SCOPE}
                className={`inline-flex items-center gap-1.5 ${DANGER_BUTTON_CLASS} px-2.5 py-1.5 text-[12px] disabled:opacity-45`}
              >
                <Square size={13} aria-hidden="true" />
                {isScheduleRunStopHeldForTask(task.id) ? SCHEDULE_RUN_STOP_PENDING_LABEL : SCHEDULE_RUN_STOP_LABEL}
              </button>
            ))}
            {!running && (
              <button
                type="button"
                onClick={onRunNow}
                disabled={mutationHeld}
                title={mutationHeld ? ROUTINE_MUTATION_WAIT : undefined}
                className={`inline-flex items-center gap-1.5 ${SOFT_BUTTON_CLASS} px-2.5 py-1.5 text-[12px] disabled:opacity-45`}
              >
                <Play size={13} aria-hidden="true" />
                Run now
              </button>
            )}
            <button
              type="button"
              onClick={onToggleEnabled}
              disabled={mutationHeld}
              title={mutationHeld ? ROUTINE_MUTATION_WAIT : undefined}
              className={`inline-flex items-center gap-1.5 ${SECONDARY_BUTTON_CLASS} px-2.5 py-1.5 text-[12px] disabled:opacity-45`}
            >
              {task.enabled ? <PauseCircle size={13} aria-hidden="true" /> : <PlayCircle size={13} aria-hidden="true" />}
              {task.enabled ? 'Pause routine' : 'Resume routine'}
            </button>
          </div>
        )}
      </header>

      {canStopScheduleRun(task.own) && running && <p data-routine-stop-scope className={noticeClassName}>{SCHEDULE_RUN_STOP_SCOPE}</p>}

      {!selectedSection && <CompositePageControls section="scheduled" />}
      {selectedSection?.id === 'recent-runs' && (running || task.runs.length > 0) && (
        <RoutineFusedTraceBand
          task={task}
          deliveryLabel={deliveryLabel}
          running={running}
          onOpenRun={(runId) => onOpenSession(runSessionId(task.id, runId))}
        />
      )}
        <div>
          {!sectionAllowed && selectedSection && (
            <div className="border-t border-line-strong py-6">
              <h2 className="text-[15px] font-semibold text-ink">{selectedSection.label}</h2>
              <p className="mt-1 text-[13px] text-ink-soft">This routine section is private to its owner.</p>
            </div>
          )}
          {showScheduleSection('instruction') && (
            <PromptCard task={task} editable={own} />
          )}
          {showScheduleSection('workflow') && <WorkflowCard task={task} run={shownRun} running={running} />}

        {/* The bounded definition comes first. The owner's standing
            configuration follows as folded index rows, then the histories that
            can grow forever. This is the exact bounded → configuration → history
            ordering the project page established for composite resources. */}
        {own && (
        <>
          {/* Sharing — the OWNER's audience configuration, as on a project.
              Without it the routine's social surface was unreachable: it could be
              discussed and improved, but never shared with anyone to discuss or
              improve it.

              `defaultFolded` here is not decoration — it is REQUIRED to agree with
              the project page's Sharing, because the fold posture is keyed by
              TITLE (`lib/sectionFold.ts`: one preference about a kind of content,
              which is what keeps the key space bounded). Two same-named sections
              declaring different defaults would differ until the reader touched
              either one and then agree forever, which is a state nobody designed.
              The constraint the key imposes is now a lock —
              `main-column-sections.test.ts`. */}
          {showScheduleSection('sharing') && <FoldSection
            title="Sharing"
            defaultFolded
            heldOpen={sharingHeld}
            summary={
              scheduleGrants.length > 0 ? scheduleGrants.map((g) => audienceLabel(g.audience)).join(' · ') : 'Not shared'
            }
            // The same verb the project page's Sharing carries (UI-18). This
            // section was left standing-open when that one was fixed, which is
            // the shape of miss the FIRST lock could not see: it asked whether
            // SOME disclosure gate appeared before the field, and this component
            // has an unrelated one (the name editor) hundreds of lines earlier.
            // A gate is not a gate for every field in the file.
            actions={!sharingPage ?
              <SectionAction
                label="Share with an audience"
                icon={<Plus size={14} />}
                onClick={() => setSharingSchedule((v) => !v)}
                expanded={sharingSchedule}
                disabled={sharingHeld}
                disabledReason={sharingHeld ? SHARING_MUTATION_WAIT : undefined}
              />
              : undefined
            }
          >
            <GrantsPanel
              subject={{ kind: 'schedule', id: task.id }}
              composing={sharingPage || sharingSchedule}
              onHeldChange={setSharingHeld}
            />
          </FoldSection>}

          {showScheduleSection('schedule') && <SchedulePanel task={task} />}

          {showScheduleSection('delivery') && <DeliveryPanel task={task} />}

          {showScheduleSection('context-tools') && <ContextToolsPanel task={task} />}

          {showScheduleSection('external-mcp') && (
            <FoldSection
              title="External MCP"
              defaultFolded
              summary="Unattended external tool calls"
            >
              <Suspense fallback={<InlineOperationStatus tone="status" message="Loading External MCP review…" />}>
                <DeferredRoutineMcpApprovalPanel routineId={task.id} routineName={task.name} />
              </Suspense>
            </FoldSection>
          )}

          {showScheduleSection('model') && <ModelPanel task={task} />}
        </>
        )}

          {showScheduleSection('recent-runs') && (
            <RunHistoryCard task={task} onOpenRun={(runId) => onOpenSession(runSessionId(task.id, runId))} />
          )}
          {/* A routine is a social subject like any other: it can be shared,
              discussed, and IMPROVED. Landing a routine change runs the same
              `updateSchedule` the owner's own editor calls. */}
          {showScheduleSection('improvements') && (
            <ProposalsPanel subject={{ kind: 'schedule', id: task.id }} own={own} Section={FoldSection} />
          )}
          {showScheduleSection('discussion') && <DiscussionsPanel subject={{ kind: 'schedule', id: task.id }} own={own} />}
        </div>
    </CompositeResourcePage>
  )
}

/** The verbatim instruction every run executes against. A granted visitor sees
 * the payload; an owner edits one retained draft whose Save does not close the
 * section until the revisioned write is acknowledged. */
function PromptCard({ task, editable }: { task: ScheduledTask; editable: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.prompt)
  const baseRevision = useRef(task.revision ?? 0)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const { busy, error, clearError, commit } = useScheduleDraftCommit(
    updateSchedule,
    task.id,
    'instruction',
    () => setEditing(false),
  )

  const startEdit = () => {
    setDraft(task.prompt)
    baseRevision.current = task.revision ?? 0
    clearError()
    setEditing(true)
  }
  const close = () => {
    if (busy) return
    clearError()
    setEditing(false)
  }
  const save = async () => {
    const next = draft.trim()
    if (!next || busy) return
    if (next === task.prompt) {
      close()
      return
    }
    await commit({ prompt: next }, baseRevision.current)
  }
  useEffect(() => {
    if (editing) taRef.current?.focus()
  }, [editing])

  return (
    <FoldSection
      title="Instruction"
      heldOpen={busy}
      summary={task.prompt}
      actions={
        !editing ? (
          <>
            {editable && <SectionAction label="Edit instruction" icon={<Pencil size={13} />} onClick={startEdit} />}
            <CopyButton text={task.prompt} ariaLabel="Copy instruction" variant="section" />
          </>
        ) : undefined
      }
    >
      {editing ? (
        <fieldset disabled={busy} className="contents">
          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close()
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save()
            }}
            rows={5}
            placeholder="What should this routine do each time it runs?"
            className="w-full resize-none rounded-md border border-line bg-surface px-3 py-2.5 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-ink-faint focus:border-co disabled:opacity-60"
          />
          {error && <p role="status" className="mt-2 text-[12px] text-removed">{error}</p>}
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              onClick={close}
              disabled={busy}
              className="rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={() => void save()}
              disabled={busy || !draft.trim()}
              className={`flex items-center gap-1 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {busy ? <Spinner size={13} /> : <Check size={13} />}
              {busy ? 'Saving instruction…' : 'Save'}
            </button>
          </div>
        </fieldset>
      ) : (
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
          {task.prompt}
        </p>
      )}
    </FoldSection>
  )
}

type RailState = 'idle' | 'done' | 'fail' | 'running'

// Backgrounds are opaque (not a /10 alpha) so the rail line stays hidden behind
// the marker; the tint still reads as a soft fill for done / failed steps.
function railMarkerClasses(state: RailState): string {
  if (state === 'done') return 'border-ok bg-ok-tint text-ok-text'
  if (state === 'fail') return 'border-danger bg-danger-tint text-danger'
  if (state === 'running') return 'border-accent bg-surface text-accent'
  return 'border-line bg-surface text-ink-soft'
}

/** One node on the workflow rail. The vertical connector below the marker turns
 *  green once this node is complete, so a finished run's green "flows down" the
 *  rail to exactly the step it reached. */
function RailRow({
  state,
  connect,
  marker,
  delivery = false,
  children,
}: {
  state: RailState
  connect: boolean
  marker: ReactNode
  delivery?: boolean
  children: ReactNode
}) {
  const content =
    !delivery && state === 'done' ? (
      <Check size={14} />
    ) : !delivery && state === 'fail' ? (
      <AlertCircle size={14} />
    ) : !delivery && state === 'running' ? (
      <Spinner size={13} />
    ) : (
      marker
    )
  return (
    <div className="relative flex gap-3">
      {connect && (
        <span
          className={`absolute bottom-0 left-[13px] top-7 w-0.5 ${state === 'done' ? 'bg-ok' : 'bg-line'}`}
        />
      )}
      <span
        className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 bg-surface text-[12px] font-semibold ${railMarkerClasses(
          state,
        )}`}
      >
        {content}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/** The hero: the WHEN trigger, the numbered step rail, and the DELIVER terminus —
 *  all lit to reflect the selected run. */
function WorkflowCard({ task, run, running }: { task: ScheduledTask; run: ScheduledRun | null; running: boolean }) {
  const rel = useRelations()
  const [editing, setEditing] = useState(false)
  const [draftHeld, setDraftHeld] = useState(false)
  const recentRuns = task.runs.slice(0, 6)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const inspectedRun = running ? null : (recentRuns.find((r) => r.id === selectedRunId) ?? run)
  const reached = inspectedRun ? inspectedRun.reachedStep : 0
  const failedAt = inspectedRun && inspectedRun.status === 'failed' ? inspectedRun.reachedStep : -1
  // A standing "save X / open a session each run" edit overrides where the
  // terminal node delivers, so the rail matches the "Delivers to" panel. An
  // artifact carries its own format: never label or draw it as the base
  // connector merely because that connector remains in the routine definition.
  const artifactDelivery = rel.scheduleArtifactFor(task.id)
  const sessionDelivery = rel.scheduleSessionFor(task.id)
  const overrideTarget = artifactDelivery?.name ?? sessionDelivery
  const deliveryTarget = overrideTarget ?? task.delivery.target
  const deliveryLabel = artifactDelivery ? KIND_LABEL[artifactDelivery.kind] : task.delivery.tool.label
  const ArtifactDeliveryIcon = artifactDelivery ? KIND_ICON[artifactDelivery.kind] : null

  const stepState = (i: number): RailState => {
    if (running) return 'running'
    if (!inspectedRun) return 'idle'
    if (i < reached) return 'done'
    if (i === failedAt) return 'fail'
    return 'idle'
  }
  const deliveredState: RailState = running
    ? 'running'
    : inspectedRun && inspectedRun.status === 'ok' && inspectedRun.reachedStep >= task.steps.length
      ? 'done'
      : 'idle'

  return (
    <FoldSection
      title="Workflow"
      heldOpen={draftHeld}
      summary={`${countLabel(task.steps.length, 'step')} · ${task.trigger}`}
      actions={
        task.own === true && !editing ? (
          <SectionAction label="Edit steps" icon={<Pencil size={13} />} onClick={() => setEditing(true)} />
        ) : undefined
      }
    >
        {editing && task.own === true ? (
          <StepsEditor task={task} onHeldChange={setDraftHeld} onClose={() => setEditing(false)} />
        ) : (
          <div data-workflow-pipeline className="relative">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel-2/40 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <Clock size={14} className="shrink-0 text-ink-soft" aria-hidden="true" />
                <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">When</span>
                <span className="min-w-0 truncate text-[13px] text-ink">{task.trigger}</span>
              </div>
              {recentRuns.length > 0 && (
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Inspect run on workflow">
                  {recentRuns.map((candidate, idx) => {
                    const active = !running && inspectedRun?.id === candidate.id
                    const glyph = candidate.status === 'ok' ? '✓' : candidate.status === 'failed' ? '✗' : candidate.status === 'cancelled' ? '■' : candidate.status === 'running' ? '●' : '–'
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => setSelectedRunId(candidate.id)}
                        aria-pressed={active}
                        title={candidate.summary}
                        className={`inline-flex h-6 min-h-6 min-w-6 items-center gap-1 rounded-md border px-2 font-mono text-[11px] transition ${active ? 'border-co bg-co-tint text-co-strong' : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:text-ink'}`}
                      >
                        <span aria-hidden="true">{glyph}</span>
                        <span>#{task.runs.length - idx}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            {task.steps.map((s, i) => (
              <RailRow key={s.id} state={stepState(i)} connect marker={i + 1}>
                <div className="pb-5">
                  <ToolChip tool={s.tool} />
                  <p className="mt-1 text-[13px] text-ink">{s.action}</p>
                </div>
              </RailRow>
            ))}

            <RailRow
              state={deliveredState}
              connect={false}
              delivery
              marker={ArtifactDeliveryIcon
                ? <ArtifactDeliveryIcon size={14} />
                : <ToolGlyph tool={task.delivery.tool} size={14} />}
            >
              <div className="rounded-lg bg-accent-tint px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-accent-strong">
                  <SendHorizontal size={12} />
                  Deliver
                </div>
                <div className="mt-1 text-[13px] font-medium text-ink">
                  {deliveryLabel} · {deliveryTarget}
                </div>
                {!overrideTarget && task.delivery.note && (
                  <p className="mt-0.5 text-[12px] text-ink-soft">{task.delivery.note}</p>
                )}
              </div>
            </RailRow>
          </div>
        )}
    </FoldSection>
  )
}

/** The workflow step editor — a draft of the ordered steps you can reorder, edit
 *  (action text + tool), add to, and remove from, committed as one
 *  updateSchedule({ steps }) on Save (an entity field edit; the standing
 *  scheduleExtraTools overlay is a separate relation surface and is untouched). */
function StepsEditor({
  task,
  onHeldChange,
  onClose,
}: {
  task: ScheduledTask
  onHeldChange: (held: boolean) => void
  onClose: () => void
}) {
  const [steps, setSteps] = useState<WorkflowStep[]>(() => task.steps.map((s) => ({ ...s })))
  const [picking, setPicking] = useState<string | null>(null)
  const baseRevision = useRef(task.revision ?? 0)
  const { busy, error, commit } = useScheduleDraftCommit(updateSchedule, task.id, 'workflow', onClose, onHeldChange)

  const setAction = (i: number, action: string) =>
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, action } : x)))
  const setTool = (i: number, tool: StepTool) => {
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, tool } : x)))
    setPicking(null)
  }
  const add = () =>
    setSteps((s) => [...s, { id: crypto.randomUUID(), action: '', tool: STEP_TOOLS[0] }])
  const save = async () => {
    await commit({ steps: cleanSteps(steps) }, baseRevision.current)
  }

  return (
    <div aria-busy={busy}>
      <fieldset disabled={busy} className="contents">
        <div className="space-y-2">
          {steps.map((s, i) => (
            <div key={s.id} className="flex items-start gap-2 rounded-lg border border-line bg-panel-2/25 p-2">
              <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-[11px] font-semibold text-ink-soft">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="relative inline-block">
                  <button
                    onClick={() => setPicking((p) => (p === s.id ? null : s.id))}
                    aria-haspopup="dialog"
                    aria-expanded={picking === s.id}
                    className="inline-flex min-h-6 items-center gap-1 rounded-md bg-surface px-2 py-0.5 text-[11px] font-medium text-ink ring-1 ring-line-strong transition hover:ring-accent"
                  >
                    <ToolGlyph tool={s.tool} size={12} />
                    {s.tool.label}
                    {s.tool.needsAuth && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-warn" />}
                    <ChevronDown size={11} className="text-ink-faint" />
                  </button>
                  {picking === s.id && <StepToolPicker onPick={(t) => setTool(i, t)} onClose={() => setPicking(null)} />}
                </div>
                <textarea
                  value={s.action}
                  onChange={(e) => setAction(i, e.target.value)}
                  rows={2}
                  placeholder="What this step does…"
                  className="mt-1.5 w-full resize-none rounded-md border border-line bg-surface px-2 py-1.5 text-[13px] leading-snug text-ink outline-none transition placeholder:text-ink-faint focus:border-co"
                />
              </div>
              <div className="flex shrink-0 flex-col items-center gap-0.5">
                <button
                  onClick={() => setSteps((cur) => moveStep(cur, i, -1))}
                  disabled={i === 0}
                  title="Move up"
                  aria-label={`Move step ${i + 1} up`}
                  className="flex h-6 w-6 min-h-6 min-w-6 items-center justify-center rounded text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:opacity-30"
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  onClick={() => setSteps((cur) => moveStep(cur, i, 1))}
                  disabled={i === steps.length - 1}
                  title="Move down"
                  aria-label={`Move step ${i + 1} down`}
                  className="flex h-6 w-6 min-h-6 min-w-6 items-center justify-center rounded text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:opacity-30"
                >
                  <ChevronDown size={13} />
                </button>
                <button
                  onClick={() => setSteps((cur) => removeStep(cur, i))}
                  title="Remove step"
                  aria-label={`Remove step ${i + 1}`}
                  className="flex h-6 w-6 min-h-6 min-w-6 items-center justify-center rounded text-ink-faint transition hover:bg-removed-bg hover:text-removed"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
          {steps.length === 0 && (
            <p className="rounded-lg border border-dashed border-line py-4 text-center text-[12px] text-ink-faint">
              No steps yet — add the first one.
            </p>
          )}
        </div>

        <button
          onClick={add}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong py-2 text-[12px] font-medium text-ink-soft transition hover:border-accent hover:text-ink"
        >
          <Plus size={14} />
          Add step
        </button>

        {error && <p role="status" className="mt-2 text-[12px] text-removed">{error}</p>}

        <div className="mt-3 flex items-center justify-end gap-2 border-t border-line pt-3">
          <button onClick={onClose} disabled={busy} className="rounded-md px-2.5 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-50">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={busy}
            className={`flex items-center gap-1 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {busy ? <Spinner size={13} /> : <Check size={13} />}
            {busy ? 'Saving workflow…' : 'Save workflow'}
          </button>
        </div>
      </fieldset>
    </div>
  )
}

/** A tool picker popover — by default the whole STEP_TOOLS catalog (the step
 *  editor), or a caller-narrowed list (e.g. the Context-&-tools panel offers only
 *  connectors not already present). Tinted by tone. */
function StepToolPicker({
  onPick,
  onClose,
  tools = STEP_TOOLS,
  align = 'left',
}: {
  onPick: (tool: StepTool) => void
  onClose: () => void
  tools?: StepTool[]
  /** Which trigger edge the drop hugs: 'left' under an in-content trigger,
   *  'right' under a header-cluster verb at the panel's right edge (else the
   *  200px list floats off into the page gutter beside the panel). */
  align?: 'left' | 'right'
}) {
  const { AnchoredPopover } = useSectionShell()
  const savedContexts = useSavedContexts().data?.contexts ?? []
  const expiredConnector = (tool: StepTool) => {
    if (tool.tone !== 'connector') return false
    const match = savedContexts.find(
      (c) => c.kind === 'connector' && (c.id === tool.id || c.label.toLowerCase() === tool.label.toLowerCase()),
    )
    return match?.status === 'needs-auth'
  }

  return (
    <AnchoredPopover
      open
      onDismiss={onClose}
      role="dialog"
      ariaLabel="Pick a tool"
      placementClassName={`top-full z-30 mt-1 max-h-[240px] w-[200px] overflow-y-auto p-1 ${align === 'right' ? 'right-0' : 'left-0'}`}
    >
      {tools.length === 0 && (
        <div className="px-2 py-3 text-center text-[12px] text-ink-faint">Every tool is already here.</div>
      )}
      {tools.map((t) => {
        const needsAuth = expiredConnector(t)
        return (
          <button
            key={t.id}
            onClick={() => onPick(needsAuth ? { ...t, needsAuth: true } : t)}
            className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-panel-2"
          >
            <ToolGlyph tool={t} size={14} />
            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">{t.label}</span>
            {needsAuth && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" title="Needs auth" />}
          </button>
        )
      })}
    </AnchoredPopover>
  )
}

function RunStatusIcon({ status }: { status: ScheduledRun['status'] }) {
  if (status === 'running') return <Spinner size={16} className="mt-0.5 shrink-0 text-accent" />
  if (status === 'failed') return <AlertCircle size={16} className="mt-0.5 shrink-0 text-danger" />
  if (status === 'cancelled') return <Square size={16} className="mt-0.5 shrink-0 text-ink-faint" />
  if (status === 'skipped') return <MinusCircle size={16} className="mt-0.5 shrink-0 text-ink-faint" />
  return <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-ok" />
}

/** A GitHub-streak-style strip of the last seven runs, newest on the right. */
function WeekStrip({ runs }: { runs: ScheduledRun[] }) {
  const recent = runs.slice(0, 7).reverse()
  const pad = Math.max(0, 7 - recent.length)
  const cells: (ScheduledRun['status'] | null)[] = [...Array(pad).fill(null), ...recent.map((r) => r.status)]
  return (
    <div className="flex items-center gap-1" title="Last 7 runs">
      {cells.map((s, i) => (
        <span
          key={i}
          className={`h-4 w-1.5 rounded-sm ${
            s === 'ok'
              ? 'bg-ok'
              : s === 'failed'
                ? 'bg-danger'
                : s === 'running'
                  ? 'bg-accent'
                  : s === 'skipped'
                    ? 'bg-line-strong'
                    : s === 'cancelled' ? 'bg-ink-faint' : 'bg-line'
          }`}
        />
      ))}
    </div>
  )
}

/** Recent runs — a 7-day reliability strip plus the run list; each row opens that
 *  run's own session (its full thread + run switcher), the same destination as
 *  clicking the routine in the left rail. */
function RunHistoryCard({
  task,
  onOpenRun,
}: {
  task: ScheduledTask
  onOpenRun: (id: string) => void
}) {
  return (
    <FoldSection
      title="Recent runs"
      summary={countOr(task.runs.length, 'run', 'runs', 'No runs')}
    >
      {task.runs.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-ink-faint">No runs yet — Run now to try it.</p>
      ) : (
        <>
          <div className="mb-2 flex justify-end">
            <WeekStrip runs={task.runs} />
          </div>
          <CardList>
            {task.runs.map((r) => <RunRow key={r.id} run={r} taskId={task.id} onOpen={() => onOpenRun(r.id)} />)}
          </CardList>
        </>
      )}
    </FoldSection>
  )
}

/** One run of a routine — an addressable POSITION inside it (SOCIAL-6b), so it
 *  hosts the locus gutter and can be landed on by a `schedule-run` anchor.
 *
 *  The whole row used to BE the button. It can't stay one: a gutter control
 *  nested inside a button is invalid HTML and steals the row's click. So the row
 *  becomes a container and its TITLE is the door — which is this repo's rule
 *  anyway (titles are doors, src/CLAUDE.md; the whole-row button predated it). */
function RunRow({
  run,
  taskId,
  onOpen,
}: {
  run: ScheduledRun
  taskId: string
  onOpen: () => void
}) {
  const { pending } = usePendingFocus()
  const rowRef = useRef<HTMLDivElement>(null)
  const flash = useFocusFlash(pending?.runId === run.id, rowRef)
  return (
    <div
      ref={rowRef}
      onClick={cardDoor.cardDoorClick(onOpen)}
      // The whole row opens the run's session (UI-17); the chevron beside the
      // duration was already a hint, not a control. The flash owns the background
      // while it lasts — see CommonsCard for why the two can't be worn together.
      // Dividers come from the ledger container's divide-y (lib/ledger).
      className={`group flex items-start gap-3 py-3 transition ${
        flash ? FOCUS_FLASH_CLASS : cardDoor.ROW_DOOR_CLASS
      }`}
    >
      <RunStatusIcon status={run.status} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <button
            onClick={onOpen}
            title="Open this run’s session"
            className={`truncate text-left text-[13px] text-ink hover:text-co ${DOOR_CLASS}`}
          >
            {relativeTime(run.at)}
          </button>
          <div className="flex shrink-0 items-baseline gap-1.5">
            {run.duration !== '—' && <span className="text-[11px] text-ink-faint">ran in {run.duration}</span>}
            <ChevronRight size={15} className={`text-ink-faint ${HOVER_CUE}`} />
          </div>
        </div>
        <p className={`mt-0.5 text-[12px] ${run.status === 'failed' ? 'text-danger-strong' : 'text-ink-soft'}`}>
          {run.summary}
        </p>
        {/* A failed run is exactly the thing a team talks about — and now the
            talk hangs on THAT run, not the whole routine. */}
        <LocusGutter
          subject={{ kind: 'schedule', id: taskId }}
          locus={{ kind: 'schedule-run', runId: run.id }}
          noun="run"
        />
      </div>
    </div>
  )
}

/** The distinct connectors / tools the workflow touches (the pure-reasoning Claude
 *  steps are omitted), each with its auth status — so a "Needs auth" tool explains
 *  at a glance why a run might fail. */
/** The "Delivers to" panel — where each run's output lands. The base destination
 *  (tool + target) is an entity field, editable here via updateSchedule({delivery}).
 *  A STANDING relation override (set-schedule-artifact / -session) wins on display
 *  and is shown read-only with its pre-approved badge — that's a separate relation
 *  surface (the consent boundary), so the base editor steps aside when one is set.
 *  The notify-on-failure toggle (also a routine field) lives here too. */
function DeliveryPanel({ task }: { task: ScheduledTask }) {
  const rel = useRelations()
  const artifactDelivery = rel.scheduleArtifactFor(task.id)
  const sessionDelivery = rel.scheduleSessionFor(task.id)
  const override = artifactDelivery?.name ?? sessionDelivery
  const preApproved = !!override
  const notifyOnFail = task.notifyOnFailure ?? true

  const [editing, setEditing] = useState(false)
  const [tool, setTool] = useState<StepTool>(task.delivery.tool)
  const [target, setTarget] = useState(task.delivery.target)
  const [picking, setPicking] = useState(false)
  const baseRevision = useRef(task.revision ?? 0)
  const { busy, error, clearError, commit } = useScheduleDraftCommit(
    updateSchedule,
    task.id,
    'delivery',
    () => setEditing(false),
  )

  const startEdit = () => {
    setTool(task.delivery.tool)
    setTarget(task.delivery.target)
    baseRevision.current = task.revision ?? 0
    clearError()
    setEditing(true)
  }
  const close = () => {
    if (busy) return
    clearError()
    setPicking(false)
    setEditing(false)
  }
  const save = async () => {
    const t = target.trim()
    if (!t || busy) return
    if (tool.id === task.delivery.tool.id && t === task.delivery.target) {
      close()
      return
    }
    await commit(
      { delivery: { tool, target: t, note: task.delivery.note } },
      baseRevision.current,
    )
  }

  const DeliveryIcon = artifactDelivery
    ? KIND_ICON[artifactDelivery.kind]
    : stepToolIcon(task.delivery.tool.id)
  const deliveryLabel = artifactDelivery
    ? KIND_LABEL[artifactDelivery.kind]
    : task.delivery.tool.label
  const displayTarget = override ?? task.delivery.target

  return (
    <FoldSection
      title="Delivers to"
      heldOpen={busy}
      defaultFolded
      summary={displayTarget}
      actions={
        !editing && !preApproved ? (
          <SectionAction label="Edit destination" icon={<Pencil size={13} />} onClick={startEdit} />
        ) : undefined
      }
    >
      {editing ? (
        <fieldset disabled={busy} className="contents">
          <div className="relative inline-block">
            <button
              onClick={() => setPicking((p) => !p)}
              aria-haspopup="dialog"
              aria-expanded={picking}
              className="inline-flex items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink ring-1 ring-line-strong transition hover:ring-accent"
            >
              <ToolGlyph tool={tool} size={12} />
              {tool.label}
              <ChevronDown size={11} className="text-ink-faint" />
            </button>
            {picking && (
              <StepToolPicker
                onPick={(t) => {
                  setTool(t)
                  setPicking(false)
                }}
                onClose={() => setPicking(false)}
              />
            )}
          </div>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close()
              if (e.key === 'Enter') void save()
            }}
            placeholder="Where each run delivers…"
            aria-label="Delivery target"
            className="mt-1.5 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-[13px] text-ink outline-none transition placeholder:text-ink-faint focus:border-co"
          />
          {error && <p role="status" className="mt-2 text-[12px] text-removed">{error}</p>}
          <div className="mt-2 flex items-center justify-end gap-2">
            <button onClick={close} disabled={busy} className="rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-50">
              Cancel
            </button>
            <button
              onClick={() => void save()}
              disabled={busy || !target.trim()}
              className={`flex items-center gap-1 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {busy ? <Spinner size={13} /> : <Check size={13} />}
              {busy ? 'Saving delivery…' : 'Save'}
            </button>
          </div>
        </fieldset>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-panel-2">
              <DeliveryIcon size={15} className={toneChip(task.delivery.tool.tone).color} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-ink">{displayTarget}</div>
              <div className="truncate text-[11px] text-ink-faint">{deliveryLabel}</div>
            </div>
          </div>
          {preApproved ? (
            <>
              <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-ok-tint px-1.5 py-0.5 text-[11px] font-medium text-ok-text">
                <Check size={11} />
                Pre-approved · runs unprompted
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-faint">
                A standing approval routes delivery here each run — it overrides the base destination.
              </p>
            </>
          ) : (
            task.delivery.note && <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">{task.delivery.note}</p>
          )}
        </>
      )}
      <label className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
        <span className="flex items-center gap-1.5 text-[12px] text-ink-soft">
          <Bell size={13} />
          Notify me on failure
        </span>
        <Toggle
          on={notifyOnFail}
          onToggle={() => void updateSchedule(task.id, { notifyOnFailure: !notifyOnFail })}
          ariaLabel="Notify me on failure"
          disabled={busy}
        />
      </label>
    </FoldSection>
  )
}

/** The "Context & tools" panel — the connectors a routine's runs lean on (its
 *  steps + delivery + any standing-added extras), and an "Add tool" that approves
 *  a new one for every run. Adding is the `schedule-add-tool` STANDING relation op
 *  (a recurring effect, approved once) — the cross-entity surface, distinct from
 *  the routine's own fields. */
function ContextToolsPanel({ task }: { task: ScheduledTask }) {
  const rel = useRelations()
  const contextDoor = useContextDoor()
  const savedContexts = useSavedContexts().data?.contexts ?? []
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState(false)
  const seen = new Set<string>()
  const tools: StepTool[] = []
  // Steps + delivery, plus any tool-context a "let it use X each run" edit added
  // (standing-approved, so they belong in the run's toolbox).
  for (const t of [...task.steps.map((s) => s.tool), task.delivery.tool, ...rel.scheduleExtraToolsFor(task.id)]) {
    if (t.tone === 'claude' || t.tone === 'web' || seen.has(t.id)) continue
    seen.add(t.id)
    tools.push(t)
  }
  // Offer only connectors not already present (claude/web aren't context tools).
  const addable = STEP_TOOLS.filter((t) => t.tone !== 'claude' && t.tone !== 'web' && !seen.has(t.id))
  const addTool = (tool: StepTool) => {
    if (adding) return
    setAdding(true)
    void rel.applyOp({ kind: 'schedule-add-tool', scheduleId: task.id, scheduleName: task.name, cadence: task.cadence, tool }).then((outcome) => {
      setAdding(false)
      if (outcome === 'applied') setPicking(false)
    })
  }

  return (
    <FoldSection
      title="Context & tools"
      defaultFolded
      summary={tools.length === 0 ? 'No connectors' : tools.map((t) => t.label).join(' · ')}
      actions={
        <div className="relative">
          <SectionAction
            label="Add tool"
            icon={<Plus size={14} />}
            onClick={() => setPicking((p) => !p)}
            open={picking}
          />
          {picking && (
            <StepToolPicker align="right" tools={addable} onPick={addTool} onClose={() => setPicking(false)} />
          )}
        </div>
      }
    >
      {tools.length === 0 ? (
        <p className="text-[12px] text-ink-faint">No connectors yet.</p>
      ) : (
        <div className="space-y-2">
          {tools.map((t) => {
            // The connector's name is a door to its own Contexts page when it
            // resolves in the viewer's registry (S18); otherwise plain text.
            const door = contextDoor(t.id) ?? contextDoor(t.label)
            const compatible = savedContexts.filter((context) =>
              t.tone === 'mcp' ? context.kind === 'mcp' : context.kind === 'connector')
            const saved = compatible.find((context) =>
              context.id === t.id || context.label.toLocaleLowerCase() === t.label.toLocaleLowerCase())
            const status = saved?.status
            return (
              <div key={t.id} className="flex items-center gap-2">
                <ToolGlyph tool={t} size={15} />
                {door ? (
                  // Titles-are-doors styling (hover underline), keeping the row's
                  // own type scale rather than the inline-action one.
                  <button
                    onClick={door}
                    className={`min-w-0 flex-1 truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
                    title={`Open ${t.label} in Contexts`}
                  >
                    {t.label}
                  </button>
                ) : (
                  // Matches the door's weight: whether a tool resolves in your
                  // registry decides if the name is CLICKABLE, and must not also
                  // restyle it (the synopsis-row title pair is the precedent).
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{t.label}</span>
                )}
                <StatusPill
                  tone={status === 'connected' ? 'ok' : status === 'needs-auth' ? 'warn' : 'bad'}
                  label={status === 'connected' ? 'Connected' : status === 'needs-auth' ? 'Needs auth' : 'Not connected'}
                />
              </div>
            )
          })}
        </div>
      )}
    </FoldSection>
  )
}

/** The Schedule side panel — cadence / next-run / timezone, now editable. The
 *  cadence chip, the WHEN sentence (task.trigger), and the next-run estimate are
 *  all DERIVED from one structured pick (lib/cadence), so editing the frequency
 *  keeps the three coherent. These are entity fields → a per-action updateSchedule. */
function SchedulePanel({ task }: { task: ScheduledTask }) {
  const [editing, setEditing] = useState(false)
  const { busy, error, clearError, commit } = useScheduleDraftCommit(
    updateSchedule, task.id, 'schedule', () => setEditing(false),
  )
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let handle: ReturnType<typeof setTimeout>
    const tick = () => {
      setNow(Date.now())
      handle = setTimeout(tick, 60_000)
    }
    handle = setTimeout(tick, Math.max(1, 60_000 - (Date.now() % 60_000)))
    return () => clearTimeout(handle)
  }, [])
  const parsedCadence = parseCadence(task.cadence)
  const initialSpec: CadenceSpec = parsedCadence ?? { freq: 'daily', time: '09:00' }
  const nextLabel = !task.enabled
    ? 'Paused'
    : Number.isFinite(task.nextFireAt) && (task.nextFireAt as number) <= now
      ? 'Due now'
      : parsedCadence && Number.isFinite(task.nextFireAt)
        ? nextRunLabel(parsedCadence, new Date(now), task.timezone ?? 'UTC')
        : task.next
  return (
    <FoldSection
      title="Schedule"
      heldOpen={busy}
      defaultFolded
      summary={task.cadence}
      actions={
        <div className="relative">
          <SectionAction
            label="Edit schedule"
            icon={<Pencil size={13} />}
            onClick={() => { if (!editing) clearError(); setEditing((v) => !v) }}
            open={editing}
            disabled={busy}
            disabledReason={busy ? ROUTINE_MUTATION_WAIT : undefined}
          />
          {editing && <DeferredCadenceEditor
            task={task}
            busy={busy}
            error={error}
            commit={commit}
            initialSpec={initialSpec}
            timedFreqs={TIMED_FREQS}
            weekdayNames={WEEKDAY_NAMES}
            describe={describeCadence}
            nextLabel={nextRunLabel}
            busyIndicator={<Spinner size={13} />}
            doneIndicator={<Check size={13} />}
            onClose={busy ? () => {} : () => setEditing(false)}
          />}
        </div>
      }
    >
      <div className="space-y-2 text-[13px] text-ink">
        {[
          ['Cadence', task.cadence],
          ['Next run', nextLabel],
          ['Timezone', task.timezone ?? 'UTC'],
          ['After downtime', (task.missedFirePolicy ?? 'skip') === 'skip' ? 'Skip missed run' : 'Run once when back'],
        ].map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-2">
            <span className="text-ink-soft">{label}</span>
            <span className="text-right font-medium">{value}</span>
          </div>
        ))}
      </div>
      {task.startedLabel && (
        <div className="mt-2.5 truncate border-t border-line pt-2.5 text-[11px] text-ink-faint">
          {task.startedLabel}
        </div>
      )}
    </FoldSection>
  )
}

/** One explicit unattended identity + cognition binding. The Agent and endpoint
 *  model remain orthogonal: changing one never silently rewrites the other. */
function ModelPanel({ task }: { task: ScheduledTask }) {
  const [editing, setEditing] = useState(false)
  const [draftHeld, setDraftHeld] = useState(false)
  const agents = useAgents().data ?? []
  const providers = useProviders().data ?? []
  const { agent, agentId } = routineAgentSelection(agents, task.agentId)
  const routineProvider = task.providerId
    ? providers.find((candidate) => candidate.id === task.providerId)
    : pickedProvider(providers, parseModelChoice(task.model, providers).pick)
  return (
    <FoldSection
      title="Agent & model"
      heldOpen={draftHeld}
      defaultFolded
      summary={`${agent?.label ?? 'Unavailable Agent'} · ${task.model}`}
    >
      <div className="relative">
        <button
          data-routine-agent={agentId}
          data-routine-agent-state={agent ? 'available' : 'unavailable'}
          onClick={() => setEditing((v) => !v)}
          disabled={draftHeld}
          title="Change Agent, model & effort"
          aria-haspopup="dialog"
          aria-expanded={editing}
          className="group inline-flex max-w-full items-center gap-1.5 rounded-lg bg-panel-2 px-3 py-1 text-[12px] font-medium text-ink ring-1 ring-transparent transition hover:ring-line-strong disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ProviderMark provider={routineProvider} size={13} />
          <span className="truncate">{agent?.label ?? 'Unavailable Agent'} · {task.model}</span>
          <ChevronDown size={12} className="shrink-0 text-ink-faint transition group-hover:text-ink-soft" />
        </button>
        {editing && (
          <ScheduleModelPicker
            task={task}
            onHeldChange={setDraftHeld}
            onClose={() => setEditing(false)}
          />
        )}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
        {agent ? 'Runs headless under this Agent’s tool, authority, and budget limits.' : 'This Routine’s Agent is unavailable. Choose an available Agent before running it.'}
      </p>
    </FoldSection>
  )
}

/** The model + effort picker for a routine — endpoint providers only because a
 * Session provider has no unattended drain loop. Agent, provider, model, and
 * effort form one staged execution binding and land in one revisioned write. */
function ScheduleModelPicker({
  task,
  onHeldChange,
  onClose,
}: {
  task: ScheduledTask
  onHeldChange: (held: boolean) => void
  onClose: () => void
}) {
  const { AnchoredPopover } = useSectionShell()
  const providers = useProviders().data ?? []
  const agents = useAgents().data ?? []
  const legacy = parseModelChoice(task.model, providers)
  const init = task.providerId || task.modelId
    ? {
        pick: {
          ...(task.providerId && task.providerId !== DEFAULT_PROVIDER_ID ? { providerId: task.providerId } : {}),
          ...(task.modelId ? { modelId: task.modelId } : {}),
        },
        effort: task.effort,
      }
    : legacy
  const [agentId, setAgentId] = useState(() => routineAgentSelection(agents, task.agentId).agentId)
  const selectedAgent = routineAgentSelection(agents, agentId).agent
  const [pick, setPick] = useState<ModelPick>(init.pick)
  const [effort, setEffort] = useState<string | undefined>(init.effort)
  const baseRevision = useRef(task.revision ?? 0)
  const { busy, error, commit } = useScheduleDraftCommit(
    updateSchedule,
    task.id,
    'Agent and model',
    onClose,
    onHeldChange,
  )
  const close = busy ? () => {} : onClose

  const stageModel = (nextPick: ModelPick, nextEffort?: string) => {
    setPick(nextPick)
    setEffort(nextEffort)
  }
  const pickProvider = (providerId?: string) => {
    const nextPick: ModelPick = { ...(providerId ? { providerId } : {}) }
    const provider = pickedProvider(providers, nextPick)
    const model = pickedModel(provider, nextPick)
    stageModel(nextPick, resolveEffort(effortLevelsFor(provider, model), undefined))
  }
  const apply = async () => {
    if (!selectedAgent || busy) return
    await commit(
      {
        agentId,
        providerId: pick.providerId ?? DEFAULT_PROVIDER_ID,
        modelId: pick.modelId ?? null,
        effort: effort ?? null,
      },
      baseRevision.current,
    )
  }

  return (
    <AnchoredPopover
      open
      onDismiss={close}
      role="dialog"
      ariaLabel="Model and effort"
      ariaBusy={busy}
      placementClassName="bottom-full right-0 z-30 mb-1.5 w-[300px] overflow-hidden"
    >
      <fieldset disabled={busy} className="contents">
        <label className="block px-3 pt-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Agent</span>
          <select
            aria-label="Routine agent"
            value={agentId}
            disabled={busy || agents.length === 0}
            onChange={(event) => setAgentId(event.currentTarget.value)}
            className={`${FORM_INPUT_CLASS} mt-1 w-full`}
          >
            {!selectedAgent && <option value={agentId} disabled>Unavailable Agent</option>}
            {agents.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
          </select>
        </label>
        <ModelPickerMenu
          endpointOnly
          pick={pick}
          effort={effort}
          onPickModel={(next) => stageModel(next, effort)}
          onPickEffort={(nextEffort) => stageModel(pick, nextEffort)}
          onPickProvider={pickProvider}
        />
        {error && <p role="status" className="px-3 pb-2 text-[12px] text-removed">{error}</p>}
        <div className="flex justify-end gap-2 px-3 pb-2">
          <button
            onClick={close}
            disabled={busy}
            className="rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={() => void apply()}
            disabled={busy || !selectedAgent}
            title={!selectedAgent ? 'Choose an available Agent before applying this binding.' : undefined}
            className={`flex items-center gap-1 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {busy ? <Spinner size={13} /> : <Check size={13} />}
            {busy ? 'Applying…' : 'Apply'}
          </button>
        </div>
      </fieldset>
    </AnchoredPopover>
  )
}

export { ScheduledSection }
