import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { DeferredProjectWorkDraftPanel } from '../DeferredProjectWorkDraftPanel.tsx'
import { DeferredWorkItemContributionPanel } from '../DeferredWorkItemContributionPanel.tsx'
import { DeferredWorkItemMcpProposalPanel } from '../DeferredWorkItemMcpProposalPanel.tsx'
import { AlertCircle, CheckCircle2, Clock, MinusCircle, Pencil, Sparkles } from 'lucide-react'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { DOOR_CLASS } from '../../lib/textDoor'
import { SOFT_BUTTON_CLASS } from '../../lib/button'
import { ConfirmDialog } from '../ConfirmDialog'
import { mentionHint, workItemVoices } from '../../lib/mentionPicker'
import { useMentionPicker } from '../../lib/useMentionPicker'
import { ActorByline, AgentActor, OwnerLink } from '../PublicFace'
import { TextDiff } from '../TextDiff'
import { BackButton } from '../BackButton'
import { AtomicResourcePage, ResourcePageEmpty as PageEmpty, ResourcePageList as CardList, ResourcePageSection as FoldSection } from '../ResourcePage'
import type { NavLocation } from '../../lib/nav'
import { usePendingFocus, useFocusFlash, FOCUS_FLASH_CLASS } from '../../lib/focusContext'
import { relativeTime } from '../../lib/relativeTime'
import { countOr } from '../../lib/countLabel'
import type { Project } from '../../../contract/cowork.ts'
import { useMe, useOpenSubGoals, useContributions, useSocialProposals, useAttention, useContributionMcpEffectAttempt } from '../../api/hooks.ts'
import { invalidate } from '../../api/cache.ts'
import { keys } from '../../api/keys.ts'
import { heldProjectWorkDraftSelection, useDispatchMutationStatus } from '../../controller/dispatchMutations'
import { useDelegationRevocationStatus } from '../../controller/delegationRevocationMutations.ts'
import { useDelegationPolicyHolds } from '../../controller/delegationPolicyHolds.ts'
import { isDelegatedJudgmentHeld, useDelegatedJudgmentStatus } from '../../controller/delegatedJudgmentMutations.ts'
import { enqueueContributionLanding, isContributionLandingHeld, useContributionLandingStatus } from '../../controller/contributionLandingMutations.ts'
import { enqueueContributionEffectExecution, heldContributionEffectExecutionIntent, isContributionEffectExecutionHeld, useContributionEffectExecutionStatus } from '../../controller/contributionEffectExecutionMutations.ts'
import { enqueueContributionCrystallization, heldContributionCrystallizationIntent, isContributionCrystallizationHeld, useContributionCrystallizationStatus } from '../../controller/contributionCrystallizationMutations.ts'
import { enqueueContributionEnvelopeApproval, heldContributionEnvelopeApprovalIntent, isContributionEnvelopeApprovalHeld, useContributionEnvelopeApprovalStatus } from '../../controller/contributionEnvelopeApprovalMutations.ts'
import { enqueueContributionEnvelopeProposal, heldContributionEnvelopeProposalIntent, isContributionEnvelopeProposalHeld, useContributionEnvelopeProposalStatus } from '../../controller/contributionEnvelopeProposalMutations.ts'
import { enqueueContributionCommentCreation, heldContributionCommentIntent, useContributionCommentCreationStatus } from '../../controller/contributionCommentCreationMutations.ts'
import { isContributionReviewHeld, useContributionReviewStatus } from '../../controller/contributionReviewMutations.ts'
import { enqueueContributionReviewRequirement, isContributionReviewRequirementHeld, useContributionReviewRequirementStatus } from '../../controller/contributionReviewRequirementMutations.ts'
import { enqueueWorkItemCommentCreation, heldWorkItemCommentIntent, useWorkItemCommentCreationStatus } from '../../controller/workItemCommentCreationMutations.ts'
import { useAppliedWorkItemComment } from '../../controller/useAppliedWorkItemComment.ts'
import { WORK_ITEM_RETRACTION_SCOPE, enqueueWorkItemRetraction, isWorkItemRetractionHeld, useWorkItemRetractionStatus } from '../../controller/workItemRetractionMutations.ts'
import { WORK_ITEM_COMMENT_MAX, CONTRIBUTION_FIELD_MAX, CHANGE_ENTRY_KINDS, type ChangeEntryKind, type Contribution, type WorkItemComment } from '../../../contract/index.ts'
import { InlineOperationStatus } from '../InlineOperationStatus'
import { DeferredContributionReviewPanel } from '../DeferredContributionReviewPanel.tsx'
import { DeferredContributionEnvelopeCard } from '../DeferredContributionEnvelopeCard.tsx'
import { DeferredDelegatedJudgmentPanel } from '../DeferredDelegatedJudgmentPanel.tsx'
import { resolvedWorkKindLabel } from '../../lib/commissionTrackRecord'
import { useRelations } from '../../controller/useRelations'
import { SectionAction } from '../SectionAction'
import { renderCommentBody } from './sectionShared.tsx'

const TaskWorkDetail = lazy(() => import('../TaskWorkPage').then(module => ({default: module.TaskWorkDetail})))

/** ── A work item's OWN page (the issue-page analog) ──────────────────────────
 *  Surface follows the entity's nature (docs/design/surface-from-nature.md): an
 *  open-work item is a LIFECYCLE entity (posted → taken → done / retracted) that
 *  accumulates a THREAD, so it gets a dedicated page whose body is a **timeline**
 *  — the state transitions and the conversation interleaved in time order,
 *  GitHub-issue-style — not a row squeezed into the project sidebar (the backlog
 *  row remains as the compact list face; its title is the door here). One page
 *  for every viewer; capability shapes affordances (Retract renders for the
 *  likely-permitted — poster or project owner — and the server stays the gate).
 *  Reached by title-door, bell, or address (/projects/:id/work/:item). */
function WorkItemPage({
  project,
  workItemId,
  onBack,
  backTo,
  onOpenSession,
}: {
  project: Project
  workItemId: string
  onBack: () => void
  backTo: NavLocation | null
  onOpenSession: (id: string) => void
}) {
  const items = useOpenSubGoals(project.id).data ?? []
  const contributions = useContributions(project.id).data ?? []
  const o = items.find((i) => i.id === workItemId) ?? null
  const me = useMe().data
  const tenantId = me?.tenant.id
  const myName = me?.tenant.name
  const rel = useRelations()
  const [draft, setDraft] = useState('')
  const [showProjectWorkDraft, setShowProjectWorkDraft] = useState(false)
  const [confirmingRetract, setConfirmingRetract] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useWorkItemCommentCreationStatus()
  useWorkItemRetractionStatus()
  useDispatchMutationStatus()
  const heldComment = heldWorkItemCommentIntent(project.id, workItemId)
  const commentHeld = heldComment !== null
  const retractionHeld = isWorkItemRetractionHeld(project.id, workItemId)
  const heldDraftSelection = heldProjectWorkDraftSelection(project.id, workItemId)
  const heldMcpDraftSelection = heldDraftSelection?.mcpProposal ? heldDraftSelection : null
  const heldProseDraftSelection = heldDraftSelection && !heldDraftSelection.mcpProposal ? heldDraftSelection : null
  const projectWorkDraftHeld = !!heldProseDraftSelection || commentHeld || retractionHeld
  const projectWorkDraftOpen = !heldMcpDraftSelection && (showProjectWorkDraft || projectWorkDraftHeld)
  useEffect(() => {
    if (!heldComment) return
    setDraft(heldComment.body)
  }, [heldComment])

  // A bell's comment anchor (docs/notification-routing.md): flash the named
  // comment on arrival — the page-level face of the backlog row's same behavior.
  // The target id is SNAPSHOT into state via onActivate (like WorkItemRow), NOT
  // read from `pending` at render: useFocusFlash consumes `pending` in the same
  // effect that lights the flash, so by the paint that would highlight, `pending`
  // is already null — reading it there yields null and the highlight never shows.
  const { pending } = usePendingFocus()
  const isFocus = !!o && pending?.projectId === project.id && pending?.workItemId === o.id
  const focusCommentId = isFocus ? (pending?.commentId ?? null) : null
  const [anchorComment, setAnchorComment] = useState<string | null>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const flash = useFocusFlash(isFocus, anchorRef, () => setAnchorComment(focusCommentId))

  // Declared ABOVE the missing-item return, with the rest of the hooks: the
  // picker's roster is this item's own participants, and both it and `send`
  // have to exist before the early exit that only some renders take.
  const send = async () => {
    if (!o || commentHeld || retractionHeld || !me || !draft.trim()) return
    setError(null)
    try {
      const result = await enqueueWorkItemCommentCreation({
        tenantId: me.tenant.id,
        projectId: project.id,
        itemId: o.id,
        body: draft,
      })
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
  // Walled to a shared Project for the same reason the backlog row's is: on a
  // private one COMMONS-22 rings nobody, so neither the hint nor the completion
  // it teaches belongs there.
  const voices = useMemo(() => (project.shared === true ? workItemVoices(o, myName) : []), [project.shared, o, myName])
  const mention = useMentionPicker<HTMLInputElement>({
    roster: voices,
    draft,
    setDraft,
    onKeyDown: (e) => {
      if (e.key === 'Enter') void send()
    },
  })
  useAppliedWorkItemComment(tenantId, project.id, workItemId, draft, () => {
    setDraft('')
    mention.close()
  })

  if (!o && /^task-[0-9a-f]{32}$/.test(workItemId)) {
    return <Suspense fallback={<p role="status">Loading task offer…</p>}><TaskWorkDetail key={workItemId} projectId={project.id} workId={workItemId} onBack={onBack} /></Suspense>
  }
  if (!o) {
    return (
      <AtomicResourcePage>
        <div className="mb-4">
          <BackButton to={backTo} onBack={onBack} />
        </div>
        <PageEmpty>This work item no longer exists on “{project.name}”.</PageEmpty>
      </AtomicResourcePage>
    )
  }

  const comments = o.comments ?? []
  const mayRetract = o.status === 'open' && o.canRetract === true

  const confirmRetract = () => {
    if (commentHeld || retractionHeld || !me) return
    setConfirmingRetract(false)
    setError(null)
    void enqueueWorkItemRetraction({ tenantId: me.tenant.id, projectId: project.id, itemId: o.id }).then((outcome) => {
      if (outcome === 'discarded') setError('The item wasn’t retracted. Review its current state before trying again.')
    })
  }

  // The timeline: every event the item accumulated, in time order — the opening
  // post (its note is the body, GitHub's issue description), each comment, and
  // the terminal transition when one occurred.
  type TimelineEvent =
    | { at: number; key: string; kind: 'posted' }
    | { at: number; key: string; kind: 'comment'; comment: WorkItemComment }
    | { at: number; key: string; kind: 'done' }
    | { at: number; key: string; kind: 'retracted' }
  const events: TimelineEvent[] = [
    { at: o.postedAt, key: 'posted', kind: 'posted' as const },
    ...comments.map((c) => ({ at: c.at, key: c.id, kind: 'comment' as const, comment: c })),
    ...(o.status === 'done' ? [{ at: o.resolvedAt ?? o.postedAt, key: 'done', kind: 'done' as const }] : []),
    ...(o.status === 'retracted'
      ? [{ at: o.retractedAt ?? o.postedAt, key: 'retracted', kind: 'retracted' as const }]
      : []),
  ].sort((a, b) => a.at - b.at)

  const badge =
    o.status === 'done' ? (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-solid px-2.5 py-0.5 text-[12px] font-medium text-on-solid">
        <CheckCircle2 size={13} /> Done
      </span>
    ) : o.status === 'retracted' ? (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-solid px-2.5 py-0.5 text-[12px] font-medium text-on-solid">
        <MinusCircle size={13} /> Retracted
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-solid px-2.5 py-0.5 text-[12px] font-medium text-on-solid">
        <Clock size={13} /> Open
      </span>
    )

  return (
    <AtomicResourcePage>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-3">
          <BackButton to={backTo} onBack={onBack} />
          <div className="min-w-0">
            <h1 className={PAGE_TITLE_CLASS}>{o.subGoal}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-faint">
              {badge}
              <span>
                posted by <OwnerLink bare ownerName={o.postedBy} onClick={() => rel.openOwner(o.postedBy)} /> ·{' '}
                {relativeTime(o.postedAt)}
              </span>
              <span>
                · {o.type === 'task' ? 'Task offer · ' : `${o.type} → `}{o.target}
                {o.via === 'a2a' ? (o.verifiedPeer ? ` · via A2A · ${o.verifiedPeer} ✓` : ' · via A2A') : ''}
              </span>
              <span>
                · in{' '}
                <button
                  onClick={() => rel.navigate('projects', project.id)}
                  className={`text-ink-soft ${DOOR_CLASS}`}
                >
                  {project.name}
                </button>
              </span>
            </div>
          </div>
        </div>
        {mayRetract && (
          <button
            onClick={() => setConfirmingRetract(true)}
            disabled={commentHeld || retractionHeld}
            title="Permanently close this item unresolved (poster or project owner)"
            className="shrink-0 rounded-md border border-line px-2.5 py-1 text-[12px] font-medium text-ink-soft transition hover:border-line-strong hover:text-ink disabled:opacity-45"
          >
            {retractionHeld ? 'Retracting…' : 'Retract'}
          </button>
        )}
      </header>

      {o.type === 'task' && <Suspense fallback={<p role="status">Loading task terms…</p>}><TaskWorkDetail key={workItemId} projectId={project.id} workId={workItemId} onBack={onBack} embedded /></Suspense>}

      {/* The timeline — transitions + conversation, interleaved in time order. */}
      <div className="space-y-3 border-l-2 border-line pl-4">
        {events.map((ev) =>
          ev.kind === 'posted' ? (
              <div key={ev.key} className="rounded-lg border border-line bg-surface px-3 py-2">
                <div className="text-[12px] text-ink-faint">
                  <OwnerLink bare ownerName={o.postedBy} onClick={() => rel.openOwner(o.postedBy)} /> posted this
                  {o.postedByKind === 'agent' ? ' (agent)' : ''} · {relativeTime(o.postedAt)}
                </div>
                <div className="mt-1 whitespace-pre-wrap text-[13px] leading-snug text-ink">
                  {o.type === 'task' && o.note === o.subGoal ? null : o.note?.trim() ? o.note : o.type === 'task' ? null : <span className="text-ink-faint">No description given.</span>}
                </div>
              </div>
            ) : ev.kind === 'comment' ? (
              <div
                key={ev.key}
                ref={ev.comment.id === anchorComment ? anchorRef : undefined}
                className={`rounded-lg border border-line bg-surface px-3 py-2 transition-colors ${
                  flash && ev.comment.id === anchorComment ? FOCUS_FLASH_CLASS : ''
                }`}
              >
                <div className="text-[12px] text-ink-faint">
                  <ActorByline
                    name={ev.comment.author}
                    kind={ev.comment.authorKind}
                    onOwnerClick={() => rel.openOwner(ev.comment.author)}
                  />
                  <span> · {relativeTime(ev.comment.at)}</span>
                </div>
                <div className="mt-1 whitespace-pre-wrap text-[13px] leading-snug text-ink-soft">
                  {renderCommentBody(ev.comment.body)}
                </div>
              </div>
            ) : ev.kind === 'done' ? (
              <div key={ev.key} data-work-item-resolution className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <CheckCircle2 size={14} className="shrink-0 text-ok-strong" />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" title={o.resolvedBy ? `Resolved under commission ${o.resolvedBy}` : undefined}>
                  {o.contributionResolution ? (
                    <>
                      done by{' '}
                      <button
                        type="button"
                        onClick={() => rel.navigate('projects', project.id, `changes/${o.contributionResolution!.contributionId}`)}
                        className={`max-w-full text-left [overflow-wrap:anywhere] text-ink-soft ${DOOR_CLASS}`}
                      >
                        {contributions.find((contribution) => contribution.id === o.contributionResolution!.contributionId)?.title ?? 'Contribution'}
                      </button>
                      {' '}· landed by{' '}
                      <OwnerLink bare ownerName={o.contributionResolution.by} onClick={() => rel.openOwner(o.contributionResolution!.by)} />
                    </>
                  ) : o.type === 'task' ? 'Task closed' : (
                    <>
                      {resolvedWorkKindLabel(o)} · done by <AgentActor label={o.resolvedByLabel} />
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
              </div>
            ) : (
              <div key={ev.key} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <MinusCircle size={14} className="shrink-0" />
                <span>
                  retracted by{' '}
                  <OwnerLink
                    bare
                    ownerName={o.retractedBy ?? o.postedBy}
                    onClick={() => rel.openOwner(o.retractedBy ?? o.postedBy)}
                  />
                  {o.retractedAt ? ` · ${relativeTime(o.retractedAt)}` : ''} — closed unresolved
                </span>
              </div>
          ),
        )}
      </div>

      {o.type === 'mcp.mutate' && <DeferredWorkItemMcpProposalPanel
        project={project}
        item={o}
        onOpenSession={onOpenSession}
        onOpenContribution={(contributionId) => rel.navigate('projects', project.id, `changes/${contributionId}`)}
      />}

      {o.type !== 'task' && <FoldSection
        title="Draft response"
        summary="Choose your Commission and an endpoint model to prepare a private first reply."
        heldOpen={projectWorkDraftOpen}
        actions={<SectionAction
          label="Draft a response"
          icon={<Sparkles size={14} />}
          onClick={() => setShowProjectWorkDraft((open) => !open)}
          expanded={projectWorkDraftOpen}
          disabled={projectWorkDraftHeld}
          disabledReason={heldProseDraftSelection ? 'A private draft is being resolved.' : 'A comment or retraction is being resolved.'}
        />}
      >
        {projectWorkDraftOpen && <DeferredProjectWorkDraftPanel project={project} item={o} onOpenSession={onOpenSession} onCommentPosted={() => { setDraft(''); mention.close() }} />}
        {!projectWorkDraftOpen && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-soft">
            <span>Prepare a private first draft using one of your commissioned agents and an endpoint model — nothing is shared until you review and post it.</span>
            <button
              type="button"
              disabled={projectWorkDraftHeld}
              onClick={() => setShowProjectWorkDraft(true)}
              className={`shrink-0 ${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
            >
              Open draft studio
            </button>
          </div>
        )}
      </FoldSection>}

      {o.type === 'mcp.mutate' && <DeferredWorkItemContributionPanel
        projectId={project.id}
        item={o}
        onOpenContribution={(contributionId) => rel.navigate('projects', project.id, `changes/${contributionId}`)}
      />}

      {/* The conversation continues below the timeline — same funnel as the
          backlog row's composer (anyone who can see the project may comment),
          and the same mention picker: the two composers post to one route, so
          they must offer one thing. */}
      <div
        data-work-item-comment-form
        aria-busy={commentHeld || undefined}
        className="mt-4 flex items-center gap-1.5"
      >
        <input
          {...mention.fieldProps}
          value={draft}
          placeholder={mentionHint(project.shared === true)}
          aria-label={`Comment on ${o.subGoal}`}
          maxLength={WORK_ITEM_COMMENT_MAX}
          disabled={commentHeld || retractionHeld}
          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
        />
        <button
          onClick={() => void send()}
          disabled={commentHeld || retractionHeld || !me || !draft.trim()}
          className={`shrink-0 ${SOFT_BUTTON_CLASS} px-3 py-1.5 text-[13px] disabled:opacity-45`}
        >
          {commentHeld ? 'Posting…' : 'Post'}
        </button>
        {mention.list}
      </div>
      {error && <p className="mt-1.5 text-[12px] text-removed">{error}</p>}
      {confirmingRetract && (
        <ConfirmDialog
          title={`Retract ${o.subGoal}?`}
          body={WORK_ITEM_RETRACTION_SCOPE}
          confirmLabel="Retract work item"
          onConfirm={confirmRetract}
          onCancel={() => setConfirmingRetract(false)}
        />
      )}
    </AtomicResourcePage>
  )
}

/** A contribution's own page (`/projects/:id/changes/:cid`) — the PR-page
 *  analog and the work-item page's sibling (form follows function: same role,
 *  same look — header + status + provenance meta, then the timeline with the
 *  conversation folded in, then the composer). The landing act lives HERE, on
 *  the durable surface (the gate and the act are one moment, CW6). */
function ContributionPage({
  project,
  contributionId,
  onBack,
  backTo,
  onOpenSession,
}: {
  project: Project
  contributionId: string
  onBack: () => void
  backTo: NavLocation | null
  onOpenSession: (id: string) => void
}) {
  const contributionsQuery = useContributions(project.id)
  const workItemsQuery = useOpenSubGoals(project.id)
  const list = contributionsQuery.data ?? []
  const workItems = workItemsQuery.data ?? []
  const c = list.find((x) => x.id === contributionId) ?? null
  // Hook order: read before any early return (the missing-contribution page).
  useDelegationRevocationStatus()
  useDelegationPolicyHolds()
  const me = useMe().data
  useContributionLandingStatus()
  useContributionEffectExecutionStatus()
  useContributionCrystallizationStatus()
  useContributionEnvelopeApprovalStatus()
  useContributionEnvelopeProposalStatus()
  useContributionCommentCreationStatus()
  useContributionReviewStatus()
  useContributionReviewRequirementStatus()
  useDelegatedJudgmentStatus()
  useDispatchMutationStatus()
  const localMcpAttempt = useContributionMcpEffectAttempt(project.id, contributionId)
  // The ONE landing ledger: the next-L# preview must span BOTH landing paths
  // (contributions + social proposals — the consolidation), or the label
  // promises a number the server won't assign.
  const proposalLandings = useSocialProposals('project', project.id).data ?? []
  const rel = useRelations()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const heldComment = heldContributionCommentIntent(project.id, contributionId)
  const commentHeld = heldComment !== null
  const reviewHeld = isContributionReviewHeld(project.id, contributionId)
  const reviewRequirementHeld = isContributionReviewRequirementHeld(project.id, contributionId)
  const delegatedJudgmentHeld = isDelegatedJudgmentHeld(project.id, contributionId)
  const delegatedJudgmentPending = c?.judgments?.some((run) => run.status === 'pending') === true
  const landingHeld = isContributionLandingHeld(project.id, contributionId)
  const effectExecutionHeld = isContributionEffectExecutionHeld(project.id, contributionId)
  const crystallizationHeld = isContributionCrystallizationHeld(project.id, contributionId)
  const envelopeApprovalHeld = isContributionEnvelopeApprovalHeld(project.id, contributionId)
  const envelopeProposalHeld = isContributionEnvelopeProposalHeld(project.id, contributionId)
  const lifecycleHeld = landingHeld || effectExecutionHeld || crystallizationHeld || envelopeApprovalHeld || envelopeProposalHeld || reviewHeld || reviewRequirementHeld || delegatedJudgmentHeld || delegatedJudgmentPending
  const mcpEffectPending = c?.effects?.some((effect) => effect.status === 'pending') === true ||
    (localMcpAttempt !== null && (localMcpAttempt.state !== 'receipt' || localMcpAttempt.receipt?.status === 'pending'))
  const contributionActionHeld = lifecycleHeld || mcpEffectPending
  useEffect(() => {
    if (!heldComment) return
    setDraft(heldComment.body)
  }, [heldComment])

  if (!c) {
    const unavailable = contributionsQuery.status === 'error'
    return (
      <AtomicResourcePage>
        <div className="mb-4">
          <BackButton to={backTo} onBack={onBack} />
        </div>
        {unavailable ? (
          <InlineOperationStatus tone="alert" message="Couldn’t read this Project’s Contributions. Its absence is not confirmed." action={{ label: 'Retry', onClick: () => invalidate(keys.contributions(project.id)) }} />
        ) : contributionsQuery.status === 'success' ? (
          <PageEmpty>This contribution no longer exists on “{project.name}”.</PageEmpty>
        ) : (
          <p role="status" className="text-[13px] text-ink-faint">Loading this Project’s Contributions…</p>
        )}
      </AtomicResourcePage>
    )
  }

  const heldMcpDraft = c.workItemId ? heldProjectWorkDraftSelection(project.id, c.workItemId) : null

  // CW5 (Phase E): the OFFER mirrors the server's tier gate — the owner may
  // always land; the contributor only when the arithmetic admits it (Tier 0,
  // or Tier 1 with the review covering the latest version). The server
  // enforces on raw tenant ids either way.
  const latestVersion = c.changeset?.length ?? 0
  const linkedWorkItem = c.workItemId !== undefined
  const linkedItem = linkedWorkItem ? workItems.find((item) => item.id === c.workItemId) : undefined
  const linkedItemRead = workItemsQuery.status === 'success' && linkedItem !== undefined
  const contributorMayLand =
    c.mine === true &&
    (c.tier?.level === 0 || (c.tier?.level === 1 && c.reviewedVersion === latestVersion && latestVersion > 0))
  const mayLand = c.status === 'open' && (linkedWorkItem || project.own !== false || contributorMayLand)
  const linkedLandingReason = project.own !== true
    ? 'Only the Project owner can land a linked Contribution and resolve its work item.'
    : workItemsQuery.status === 'error'
      ? 'Couldn’t refresh the linked work item. Retry that read before resolving it.'
      : !linkedItemRead
        ? 'Loading the linked work item before confirming its resolution state.'
    : c.workItemResolution === 'needs-result'
      ? 'A matching successful saved MCP result is required before this work item can be resolved.'
      : c.workItemResolution === 'uncertain'
        ? 'The MCP result is uncertain. Check or resolve its saved receipt before landing.'
        : c.workItemResolution === 'closed'
          ? 'The linked work item is already closed; this Contribution will not resolve it.'
          : c.workItemResolution === 'ready'
            ? 'The matching successful MCP result is saved. Landing resolves this work item.'
            : 'The linked MCP result has not been confirmed as ready.'
  // Offered at Tier 0 AND Tier 1: trust is live arithmetic, so an open Tier-1
  // contribution can drift to Tier 0 as the contributor's other landings
  // accrue — the owner must be able to PIN the review before that happens
  // (review finding, Phase E pass).
  const mayRequire =
    c.status === 'open' && project.own !== false && (c.tier?.level === 0 || c.tier?.level === 1) && c.reviewRequired !== true

  const send = async () => {
    if (commentHeld || !me || !draft.trim()) return
    setError(null)
    try {
      const outcome = await enqueueContributionCommentCreation({
        tenantId: me.tenant.id,
        projectId: project.id,
        contributionId: c.id,
        body: draft,
      })
      if (outcome === 'applied') setDraft('')
      else setError('The comment wasn’t posted. Review it and try again when ready.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post this comment.')
    }
  }
  const land = () => {
    if (contributionActionHeld || !me || (linkedWorkItem && (project.own !== true || !linkedItemRead || c.workItemResolution !== 'ready'))) return
    setError(null)
    void enqueueContributionLanding({
      tenantId: me.tenant.id,
      projectId: project.id,
      contributionId: c.id,
    }).then((outcome) => {
      if (outcome === 'discarded') setError('Landing was dismissed. Review the current gate before trying again.')
    })
  }
  const tighten = () => {
    if (contributionActionHeld || !me) return
    setError(null)
    void enqueueContributionReviewRequirement({
      tenantId: me.tenant.id,
      projectId: project.id,
      contributionId: c.id,
    }).then((outcome) => {
      if (outcome === 'discarded') setError('The review requirement was dismissed. Inspect the current gate before trying again.')
    })
  }
  const badge =
    c.status === 'landed' ? (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-solid px-2.5 py-0.5 text-[12px] font-medium text-on-solid">
        <CheckCircle2 size={13} /> Landed · L{c.landingNumber}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-solid px-2.5 py-0.5 text-[12px] font-medium text-on-solid">
        <Clock size={13} /> Open
      </span>
    )

  return (
    <AtomicResourcePage>
      <div>
        <header className={PAGE_HEADER_CLASS}>
          <div className="flex min-w-0 items-start gap-3">
            <BackButton to={backTo} onBack={onBack} />
            <div className="min-w-0">
              <h1 className={`${PAGE_TITLE_CLASS} break-words [overflow-wrap:anywhere]`}>{c.title}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-faint">
                {badge}
                {/* CW5 — the gate as VISIBLE arithmetic: the level and its basis in
                    plain words, never a black box. */}
                {c.status === 'open' && c.tier && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-soft"
                    title="The landing gate, computed from risk × trust × the owner's tightening"
                  >
                    Tier {c.tier.level} · {c.tier.basis}
                  </span>
                )}
                <span>
                  by <OwnerLink bare ownerName={c.contributor} onClick={() => rel.openOwner(c.contributor)} /> ·{' '}
                  {relativeTime(c.openedAt)}
                </span>
                {c.subGoal && <span>· {c.subGoal}</span>}
                {linkedWorkItem && (
                  <span>
                    · linked work:{' '}
                    <button
                      type="button"
                      onClick={() => rel.navigate('projects', project.id, c.workItemId!)}
                      className={`text-ink-soft ${DOOR_CLASS}`}
                    >
                      {linkedItem?.subGoal ?? 'Open work item'}
                    </button>
                  </span>
                )}
                <span>
                  · in{' '}
                  <button
                    onClick={() => rel.navigate('projects', project.id)}
                    className={`text-ink-soft ${DOOR_CLASS}`}
                  >
                    {project.name}
                  </button>
                </span>
                {/* The trace door — only offered to its owner (sessions are
                    tenant-walled; a door that can never open is worse than none). */}
                {c.sessionId && c.mine === true && (
                  <span>
                    ·{' '}
                    <button onClick={() => onOpenSession(c.sessionId!)} className={`text-ink-soft ${DOOR_CLASS}`}>
                      View the work
                    </button>
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {mayRequire && (
              <button
                onClick={() => tighten()}
                disabled={contributionActionHeld}
                title="Tighten the gate: force adversarial review before this can land (there is no un-require)"
                className="rounded-md border border-line px-2.5 py-1 text-[12px] font-medium text-ink-soft transition hover:border-line-strong hover:text-ink disabled:opacity-45"
              >
                {reviewRequirementHeld ? 'Requiring review…' : 'Require review'}
              </button>
            )}
            {mayLand && (
              <button
                onClick={() => void land()}
                disabled={lifecycleHeld || mcpEffectPending || !me || (linkedWorkItem && (project.own !== true || !linkedItemRead || c.workItemResolution !== 'ready'))}
                title={mcpEffectPending
                  ? 'Resolve the pending MCP receipt before landing this Contribution'
                  : linkedWorkItem
                    ? linkedLandingReason
                    : `Land this contribution — it becomes L${
                    Math.max(
                      list.reduce((m, x) => Math.max(m, x.landingNumber ?? 0), 0),
                      proposalLandings.reduce((m, x) => Math.max(m, x.landingNumber ?? 0), 0),
                    ) + 1
                  } in ${project.name}’s history`}
                className={`${SOFT_BUTTON_CLASS} px-3 py-1 text-[12px] disabled:opacity-45`}
              >
                {landingHeld ? 'Landing…' : linkedWorkItem ? 'Land and resolve work' : 'Land'}
              </button>
            )}
          </div>
        </header>

        {linkedWorkItem && (
          <p data-linked-work-item-resolution className="mb-4 text-[12px] leading-relaxed text-ink-faint">
            {c.workItemResolution === 'closed'
              ? workItemsQuery.status === 'error'
                ? 'Couldn’t refresh the linked work item; its resolution by this Contribution is not confirmed.'
                : workItemsQuery.status !== 'success'
                  ? 'Loading the linked work item’s resolution…'
                  : linkedItem?.contributionResolution?.contributionId === c.id
                ? 'This Contribution landed and resolved the linked work item.'
                : 'The linked work item is already closed; this Contribution did not resolve it.'
              : `Only the Project owner can resolve this work item by landing this Contribution after its MCP effect has a successful saved result matching the exact tool name “${linkedItem?.target ?? 'shown on the work item'}”. ${linkedLandingReason}`}
          </p>
        )}

        {/* The changeset (CW3/CW4, Phase D) — the work's mergeable payload as
            before→after diffs, versioned append-only. */}
        <ChangesetCard project={project} c={c} lifecycleHeld={contributionActionHeld} />

        {/* The effect envelope (CW1, Phase C) — the plan's authorization,
            visually its own block: an external act must never hide inside the
            prose/diff idiom (CW3). */}
        <DeferredContributionEnvelopeCard
          project={project}
          c={c}
          lifecycleHeld={contributionActionHeld}
          me={me}
          heldExecution={heldContributionEffectExecutionIntent(project.id, c.id)}
          heldApproval={heldContributionEnvelopeApprovalIntent(project.id, c.id)}
          heldProposal={heldContributionEnvelopeProposalIntent(project.id, c.id)}
          heldMcpDraft={heldMcpDraft}
          onRun={enqueueContributionEffectExecution}
          onApprove={enqueueContributionEnvelopeApproval}
          onPropose={enqueueContributionEnvelopeProposal}
          onOpenSession={onOpenSession}
        />
        {mcpEffectPending && (
          <p role="status" className="mt-2 rounded-md border border-warn-strong/30 bg-warn-strong/5 px-3 py-2 text-[11px] leading-relaxed text-warn-text">
            An MCP call is still pending or its acknowledgement is unresolved. Check its saved receipt before amending or landing this Contribution.
          </p>
        )}

        <DeferredContributionReviewPanel
          project={project}
          contribution={c}
          latestVersion={latestVersion}
          lifecycleHeld={contributionActionHeld}
        />

        <DeferredDelegatedJudgmentPanel
          project={project}
          contribution={c}
          lifecycleHeld={contributionActionHeld}
        />

        {/* The timeline — lifecycle transitions + the conversation, one record
            in time order (append-only, CW4; it keeps accruing after landing, CW7). */}
        <div className="mt-5 space-y-3 border-l-2 border-line pl-4">
          {c.events.map((ev) =>
            ev.kind === 'opened' ? (
              <div key={ev.id} className="rounded-lg border border-line bg-surface px-3 py-2">
                <div className="text-[12px] text-ink-faint">
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> opened this
                  {ev.actorKind === 'agent' ? ' (agent)' : ''} · {relativeTime(ev.at)}
                </div>
                <div className="mt-1 whitespace-pre-wrap text-[13px] leading-snug text-ink">
                  {c.summary.trim() ? c.summary : <span className="text-ink-faint">No summary given.</span>}
                </div>
              </div>
            ) : ev.kind === 'note' ? (
              <div key={ev.id} className="rounded-lg border border-line bg-surface px-3 py-2">
                <div className="text-[12px] text-ink-faint">
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} />
                  <span> · {relativeTime(ev.at)}</span>
                </div>
                <div className="mt-1 whitespace-pre-wrap text-[13px] leading-snug text-ink-soft">{ev.body}</div>
              </div>
            ) : ev.kind === 'landed' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <CheckCircle2 size={14} className="shrink-0 text-ok-strong" />
                <span>
                  landed as <span className="font-semibold text-ink-soft">L{c.landingNumber}</span> by{' '}
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'delegated-decision' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <CheckCircle2 size={14} className="shrink-0 text-accent" />
                <span>
                  {/* The dual stamp IS the actor (the conservation law) — plain
                      text, never an owner door: it names delegate + human. */}
                  {ev.actor}: {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'delegated-draft' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <Pencil size={14} className="shrink-0 text-ink-faint" />
                <span>
                  {ev.actor} drafted: {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'delegated-decline' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <MinusCircle size={14} className="shrink-0" />
                <span>{ev.actor} declined within policy · {relativeTime(ev.at)}</span>
              </div>
            ) : ev.kind === 'delegated-escalation' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-warn-text">
                <AlertCircle size={14} className="shrink-0" />
                <span>
                  {ev.actor}: {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'review-passed' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <CheckCircle2 size={14} className="shrink-0 text-accent" />
                <span>
                  {ev.actor}: {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'review-required' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <AlertCircle size={14} className="shrink-0 text-warn-strong" />
                <span>
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> tightened the gate —
                  adversarial review required before landing · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'crystallized' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <Pencil size={14} className="shrink-0 text-ink-faint" />
                <span>
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> crystallized{' '}
                  {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'envelope-proposed' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <AlertCircle size={14} className="shrink-0 text-warn-strong" />
                <span>
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> proposed the effect
                  envelope {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'envelope-approved' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <CheckCircle2 size={14} className="shrink-0 text-ok-strong" />
                <span>
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> approved the envelope{' '}
                  {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ) : ev.kind === 'effect-executed' ? (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-ink-faint">
                <span className="ml-0.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
                <span>
                  <OwnerLink bare ownerName={ev.actor} onClick={() => rel.openOwner(ev.actor)} /> ran {ev.body} ·{' '}
                  {relativeTime(ev.at)}
                </span>
              </div>
            ) : (
              <div key={ev.id} className="flex items-center gap-2 py-0.5 text-[12px] text-removed">
                <MinusCircle size={14} className="shrink-0" />
                <span>
                  refused: {ev.body} · {relativeTime(ev.at)}
                </span>
              </div>
            ),
          )}
        </div>

        {/* The conversation continues below — after landing too (CW7: the page
            keeps accruing; a landed contribution's story includes its aftermath). */}
        <div
          data-contribution-comment-form
          aria-busy={commentHeld || undefined}
          className="mt-4 flex items-center gap-1.5"
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void send()}
            maxLength={CONTRIBUTION_FIELD_MAX}
            disabled={commentHeld}
            placeholder="Add a comment…"
            aria-label={`Comment on ${c.title}`}
            className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
          />
          <button
            onClick={() => void send()}
            disabled={commentHeld || !me || !draft.trim()}
            className={`shrink-0 ${SOFT_BUTTON_CLASS} px-3 py-1.5 text-[13px] disabled:opacity-45`}
          >
            {commentHeld ? 'Posting…' : 'Post'}
          </button>
        </div>
        {error && <p className="mt-1.5 text-[12px] text-removed">{error}</p>}
      </div>
    </AtomicResourcePage>
  )
}

/** The attention panel (CW9, Phase G) — the caller's triaged asks on this
 *  project, each labeled with the approval FUNCTION it serves (Foundations:
 *  liability vs error-catching), plus the acts ledger and the mechanically
 *  self-proposed optimization. Renders nothing when there's nothing to say —
 *  an interrupt must justify itself, and so must a panel. */
function AttentionPanel({ project, standalone = false }: { project: Project; standalone?: boolean }) {
  const rel = useRelations()
  const ledger = useAttention(project.id).data
  if (!ledger)
    return standalone ? (
      <FoldSection title="Attention" summary="Nothing needs you">
        <p className="text-[12px] text-ink-faint">Nothing needs you right now.</p>
      </FoldSection>
    ) : null
  const total = ledger.humanActs + ledger.delegatedActs + ledger.machineActs + ledger.escalations
  if (ledger.asks.length === 0 && !ledger.proposal && total === 0 && !standalone) return null
  const openAsk = (cid: string) => rel.navigate('projects', project.id, `changes/${cid}`)
  return (
    <FoldSection title="Attention" summary={countOr(ledger.asks.length, 'ask', 'asks', 'Nothing needs you')}>
      {ledger.asks.length === 0 ? (
        <p className="text-[12px] text-ink-faint">Nothing needs you right now.</p>
      ) : (
        <CardList>
          {ledger.asks.map((a) => (
            <div key={`${a.contributionId}-${a.label}`} className="flex items-center gap-2.5 py-3">
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  a.function === 'liability' ? 'bg-warn-strong/10 text-warn-text' : 'border border-line text-ink-faint'
                }`}
                title={
                  a.function === 'liability'
                    ? 'Human accountability — requires explicit human ownership'
                    : 'Quality check — can be delegated once your review rule is tuned'
                }
              >
                {a.function === 'liability' ? 'Human sign-off' : 'Quality check'}
              </span>
              <div className="min-w-0 flex-1">
                <button
                  onClick={() => openAsk(a.contributionId)}
                  className={`block max-w-full truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}
                >
                  {a.title}
                </button>
                <div className="truncate text-[11px] text-ink-faint">{a.label}</div>
              </div>
            </div>
          ))}
        </CardList>
      )}
      {(total > 0 || ledger.proposal) && (
        <div className="mt-2 space-y-1">
          {total > 0 && (
            <p className="text-[11px] tabular-nums text-ink-faint">
              This ledger so far: {ledger.humanActs} human · {ledger.delegatedActs} delegated ·{' '}
              {ledger.machineActs} machine · {ledger.escalations} escalation{ledger.escalations === 1 ? '' : 's'}
            </p>
          )}
          {ledger.proposal && (
            <p className="text-[11px] italic text-ink-soft" title="A mechanical pattern-match over your own acts — never fabricated cognition">
              {ledger.proposal}
            </p>
          )}
        </div>
      )}
    </FoldSection>
  )
}

/** The changeset card (CW3/CW4, Phase D) — the contribution page's payload
 *  block: the LATEST crystallized version's entries, each a real before→after
 *  through the shared TextDiff (a change is a diff, never prose). Versions are
 *  append-only; earlier ones survive as timeline events carrying the review
 *  delta. The composer accumulates entries locally, then crystallizes one
 *  version — revision is a new version, never an edit (no force-push). */
function ChangesetCard({ project, c, lifecycleHeld }: { project: Project; c: Contribution; lifecycleHeld: boolean }) {
  const mayAct = c.mine === true || project.own !== false
  const me = useMe().data
  const versions = c.changeset ?? []
  const latest = versions.at(-1)
  const [composing, setComposing] = useState(false)
  const [kind, setKind] = useState<ChangeEntryKind>('note')
  const [target, setTarget] = useState('')
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  const [pending, setPending] = useState<{ kind: ChangeEntryKind; target: string; before?: string; after: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const heldCrystallization = heldContributionCrystallizationIntent(project.id, c.id)
  if (!latest && (c.status !== 'open' || !mayAct)) return null

  const addEntry = () => {
    if (lifecycleHeld || !target.trim() || !after.trim()) return
    setPending((p) => [...p, { kind, target: target.trim(), ...(before.trim() ? { before } : {}), after }])
    setTarget('')
    setBefore('')
    setAfter('')
  }
  // A valid entry still sitting in the fields folds into the crystallize —
  // "Add change" is for accumulating MORE entries, never a required step a
  // first-time author can trip on (review finding: no silently-dropped draft).
  const draftEntry = () =>
    target.trim() && after.trim()
      ? [{ kind, target: target.trim(), ...(before.trim() ? { before } : {}), after }]
      : []
  const crystallize = async () => {
    const entries = [...pending, ...draftEntry()]
    if (lifecycleHeld || entries.length === 0 || !me) return
    setError(null)
    try {
      const outcome = await enqueueContributionCrystallization({
        tenantId: me.tenant.id,
        projectId: project.id,
        contributionId: c.id,
        entries,
      })
      if (outcome === 'applied') {
        setPending([])
        setTarget('')
        setBefore('')
        setAfter('')
        setComposing(false)
      } else {
        setError('Crystallization was dismissed. Your draft is still here for review.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not prepare this crystallization for recovery.')
    }
  }

  return (
    <div
      data-contribution-changeset-version={latest?.version ?? 0}
      className="mt-5 rounded-xl border border-line bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
          Changeset{latest ? ` · v${latest.version}` : ''}
          {latest && (
            <span className="ml-1.5 font-normal normal-case tracking-normal">
              crystallized by {latest.by} · {relativeTime(latest.at)}
            </span>
          )}
        </div>
        {c.status === 'open' && mayAct && (
          <button
            onClick={() => setComposing((v) => !v)}
            disabled={lifecycleHeld}
            className="rounded-md border border-line px-2 py-0.5 text-[11px] font-medium text-ink-soft transition hover:border-line-strong hover:text-ink"
          >
            {heldCrystallization ? 'Crystallizing…' : latest ? 'Revise' : 'Crystallize'}
          </button>
        )}
      </div>
      {latest ? (
        latest.entries.map((e) => (
          <div key={e.id} className="border-b border-line px-3 py-2 last:border-b-0">
            <div className="text-[12px] text-ink-faint">
              <span className="font-medium text-ink-soft">{e.kind}</span> · {e.target}
            </div>
            <TextDiff current={e.before} proposed={e.after} />
          </div>
        ))
      ) : (
        <p className="px-3 py-2 text-[12px] text-ink-faint">
          Nothing crystallized yet. When the work is ready, its changes crystallize here as
          before → after — a change is a diff, never a description of one.
        </p>
      )}
      {versions.length > 1 && (
        <p className="border-t border-line px-3 py-1.5 text-[11px] text-ink-faint">
          {versions.length} versions, append-only — each revision's delta is on the timeline.
        </p>
      )}
      {heldCrystallization ? (
        <div
          data-contribution-crystallization-draft
          aria-busy="true"
          className="space-y-2 border-t border-line px-3 py-2"
        >
          <p className="text-[11px] text-ink-faint">
            Crystallizing {heldCrystallization.entries.length} exact change{heldCrystallization.entries.length === 1 ? '' : 's'} — order is assigned only after acknowledgement.
          </p>
          {heldCrystallization.entries.map((entry, index) => (
            <div key={`${entry.kind}:${entry.target}:${index}`} className="rounded-lg border border-line bg-panel-2 px-2.5 py-2">
              <div className="text-[11px] text-ink-faint">
                <span className="font-medium text-ink-soft">{entry.kind}</span> · {entry.target}
              </div>
              <TextDiff current={entry.before} proposed={entry.after} />
            </div>
          ))}
        </div>
      ) : composing && (
        <div className="space-y-1.5 border-t border-line px-3 py-2">
          {pending.length > 0 && (
            <div className="text-[11px] text-ink-faint">
              Pending v{versions.length + 1}: {pending.map((p, i) => `${p.kind}·${p.target}${i < pending.length - 1 ? ', ' : ''}`)}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as ChangeEntryKind)}
              disabled={lifecycleHeld}
              aria-label="Change kind"
              className="rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none focus:border-line-strong"
            >
              {CHANGE_ENTRY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={lifecycleHeld}
              placeholder="Target (path / name / surface)…"
              aria-label="Change target"
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
            />
          </div>
          <textarea
            value={before}
            onChange={(e) => setBefore(e.target.value)}
            disabled={lifecycleHeld}
            rows={2}
            placeholder="Before (leave empty for a create)…"
            aria-label="Before text"
            className="w-full resize-none rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
          />
          <textarea
            value={after}
            onChange={(e) => setAfter(e.target.value)}
            disabled={lifecycleHeld}
            rows={2}
            placeholder="After…"
            aria-label="After text"
            className="w-full resize-none rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-line-strong"
          />
          <div className="flex items-center justify-end gap-1.5">
            <button
              onClick={addEntry}
              disabled={lifecycleHeld || !target.trim() || !after.trim()}
              className="rounded-md border border-line px-2.5 py-1 text-[12px] font-medium text-ink-soft transition enabled:hover:border-line-strong enabled:hover:text-ink disabled:opacity-45"
            >
              Add change
            </button>
            <button
              onClick={() => void crystallize()}
              disabled={lifecycleHeld || !me || (pending.length === 0 && !(target.trim() && after.trim()))}
              className={`${SOFT_BUTTON_CLASS} px-2.5 py-1 text-[12px] disabled:opacity-45`}
            >
              Crystallize v{versions.length + 1}
            </button>
          </div>
          {error && <p className="text-[11px] text-removed">{error}</p>}
        </div>
      )}
    </div>
  )
}

export { WorkItemPage, ContributionPage, AttentionPanel }
