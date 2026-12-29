import { Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { DeferredLoadBoundary } from '../DeferredLoadBoundary.tsx'
import { useScheduleDraftCommit } from '../../controller/useScheduleDraftCommit.ts'
import { namedIconProps } from '../../lib/namedIcon.ts'
import { canStopScheduleRun, SCHEDULE_RUN_STOP_LABEL, SCHEDULE_RUN_STOP_PENDING_LABEL, SCHEDULE_RUN_STOP_SCOPE } from '../../lib/scheduleRunStopPresentation.ts'
import { dispatchPresentation, dispatchStatusLabel } from '../../lib/dispatchPresentation.ts'
import { AlertCircle, Award, BarChart3, Bell, Box, Bug, Check, CheckCircle2, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, ChevronUp, Clock, ExternalLink, FileText, Folder, FolderOpen, FolderGit2, GitBranch, GitFork, GitMerge, Github, GitPullRequest, Globe, History, KeyRound, Lock, Mail, Maximize2, MessageSquare, MessageSquarePlus, MinusCircle, PauseCircle, Pencil, Play, PlayCircle, Plug, Plus, RefreshCw, Search, Square, SendHorizontal, Server, Sparkles, SquareKanban, ThumbsUp, Flag, Focus, Reply as ReplyIcon, Trash2, Unplug, X, type LucideIcon } from 'lucide-react'
import type { AddedContext, ApiToken, AppNotification, Connector, SavedContext, SavedContextKind, SectionId } from '../../types'
import { SECTION_META } from '../../lib/sections'
import { SECTION_DESCRIPTIONS } from '../../lib/sectionDescriptions'
import { SECTION_BODY_CLASS } from '../../lib/foldHeader'
import { audienceLabel } from '../../lib/audienceLabel'
import { collectionEmptyCopy } from '../../lib/collectionEmpty'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { identityTitleProps } from '../../lib/identityTitle'
import { connectorIconFor } from '../../lib/connectors'
import { CHIP_TONES, type ChipTone } from '../../lib/capabilities'
import { addedToProjectContexts, contextsToConnectors, projectContextTone } from '../../lib/projectContext'
import { resolveSavedContext } from '../../lib/savedContextIdentity.ts'
import { type CadenceSpec, TIMED_FREQS, WEEKDAY_NAMES, describeCadence, nextRunLabel, parseCadence } from '../../lib/cadence'
import { displayModelLabel, effortLevelsFor, pickedModel, pickedProvider, resolveEffort, type ModelPick } from '../../lib/models'
import { parseModelChoice } from '../../lib/legacyModelChoice.ts'
import { modelProviderAvailable, modelSetupRequired } from '../../lib/modelExecution'
import { routineAgentSelection } from '../../lib/routineAgentSelection'
import { updateModelPreferences, useModelPreferences } from '../../controller/modelPreferences'
import { ModelPickerMenu } from '../ModelPickerMenu'
import { STEP_TOOLS } from '../../lib/stepTools'
import { cleanSteps, moveStep, removeStep } from '../../lib/steps'
import { DeferredConnectorDetailBody as ConnectorDetailBody } from '../DeferredConnectorContextPanel'
import { AddContextButton } from '../AddContextButton'
import { INLINE_ACTION_CLASS } from '../../lib/inlineAction'
import { POST_ACT_CLASS } from '../../lib/discussionPostAction.ts'
import { useDisclosure } from '../../lib/useDisclosure'
import { NotificationRow, type NotificationDoors } from '../NotificationList'
import { doorFor, type FocusTarget } from '../../lib/notificationDoor'
import { DOOR_CLASS, STANDING_DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { ROW_DETAIL_CLASS } from '../../lib/rowDetail.ts'
import { LEDGER_LIST_CLASS, LEDGER_ROW_CLASS, LEDGER_RULE_CLASS, QUIET_CARD_CLASS } from '../../lib/ledger'
import { SOFT_BUTTON_CLASS, DANGER_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../lib/button'
import { composerRows, FIELD_BARE_CLASS, FIELD_SHELL_CLASS, FORM_INPUT_CLASS } from '../../lib/formInput'
import { AnchorThreadComposer } from '../AnchorThreadComposer'
import { LocusGutter } from '../LocusGutter'
import { GrantsPanel } from '../GrantsPanel'
import { FollowButton } from '../FollowButton'
import { MessageButton } from '../MessageButton'
import { DeferredProposalsPanel as ProposalsPanel } from '../DeferredProposalsPanel'
import { MentionText } from '../MentionText'
import { Tooltip } from '../Tooltip'
import { ConfirmDialog } from '../ConfirmDialog'
import { describeLocus, locusFocus, sectionForSocialKind, artifactBlockAnchorState } from '../../lib/anchorLocus'
import { useArtifactContent } from '../../api/hooks'
import { profileTagline, profileTitle } from '../../lib/publicFace'
import { mentionHint, squareVoices, workItemVoices } from '../../lib/mentionPicker'
import { useMentionPicker } from '../../lib/useMentionPicker'
import { buildReplyTree, descendantsOf, draftLine, foldAllRoots, foldableRoots, foldOthers, replyIndentClass, unfoldBranch, DISCARD_SLOT_CLASS, FOLD_GUTTER_CLASS, FOLDED_POST_CLASS } from '../../lib/replyTree'
import { ActorByline, AgentActor, Byline, CreditLine, OwnerLink, IdentityMark } from '../PublicFace'
import { TextDiff } from '../TextDiff'
import { CopyButton } from '../CopyButton'
import { RelayBadge } from '../RelaySecretPanel.tsx'
import { CheckboxRow, DefaultBadge } from '../Checkbox'
import { Spinner } from '../Spinner'
import { BackButton, PageBackContext } from '../BackButton'
import { PageActionButton } from '../PageActionButton'
import { AtomicResourcePage, CompositePageControls, CompositeResourcePage, FoldPairRow, MainCollectionTemplate, NarrowSectionTitle, ResourcePageActions as SectionActions, ResourcePageEmpty as PageEmpty, ResourcePageHeader as PageHeader, ResourcePageList as CardList, ResourcePageListPartition as ListPartition, ResourcePageSection as FoldSection, ResourcePageSynopsisRow as SynopsisRow, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { SectionFilterMenu } from '../SectionFilterMenu'
import { ScheduledFilterMenu } from '../ScheduledFilterMenu'
import { SessionFilterMenu } from '../SessionFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { DRAFT_ID } from '../../data/liveSession'
import { COMMONS_LENSES, SECTION_SUBVIEWS } from '../../lib/subviews'
import { AGENT_SECTION, AGENT_SECTIONS, agentSection, agentSectionForSubview, agentToolLabel, type AgentSectionId } from '../../lib/agentStructure'
import { ownerProfileSection, projectSection, scheduleSection, type OwnerProfileSectionId, type ProjectSectionId, type ScheduleSectionId } from '../../lib/compositeSections'
import { usePendingFocus, useFocusFlash, FOCUS_FLASH_CLASS } from '../../lib/focusContext'
import { useSectionFilter } from '../../lib/useSectionFilter'
import { useRoutineFilter } from '../../lib/useRoutineFilter'
import { useSessionFilter } from '../../lib/useSessionFilter'
import { sortSectionRows } from '../../lib/sectionFilter'
import { groupProjects, listArtifacts, listContexts, listDiscussions, listProjects, listProviders } from '../../lib/sectionLists'
import { collectionProjectionItems, flatCollectionProjection, partitionedCollectionProjection, structuralCollectionProjection } from '../../lib/collectionProjection'
import { ACCOUNT_MCP_SECTION, LOCAL_FOLDERS_SECTION, LOCAL_GIT_SECTION, localFolderCollectionSection, localGitCollectionSection, type LocalFolderContextRow, type LocalGitContextRow, type CollectionSection, artifactCollectionSections, collectionSectionLabel, contextCollectionSections, modelCollectionSections, ARTIFACT_TRASH_SECTION } from '../../lib/collectionSections'
import { LocalFolderConnect, LocalFolderDetail, LocalFolderRow, LocalFolderStatus } from '../DeferredLocalFolders.tsx'
import { LocalGitConnect, LocalGitDetail, LocalGitRow, LocalGitStatus } from '../DeferredLocalGit.tsx'
import { useLocalFolderConnections } from '../../controller/localFolderConnections.ts'
import { useLocalGitConnections } from '../../controller/localGitConnections.ts'
import { localFoldersAvailable } from '../../api/localFolderCapability.ts'
import { localGitAvailable } from '../../api/localGitCapability.ts'
import { isLocalConnectionId } from '../../../contract/localFolderCapture.ts'
import { isLocalGitConnectionId } from '../../../contract/localGitCapture.ts'
import { clampRoutineFilter, filterRoutines } from '../../lib/routineFilter'
import { clampSessionFilter, filterSessions } from '../../lib/sessionFilter'
import { relativeTime, shortRelativeTime } from '../../lib/relativeTime'
import { countLabel, countOr } from '../../lib/countLabel'
import { Chip } from '../Chip'
import { RowMenu, type RowMenuItem } from '../RowMenu'
import { ClaudeMark } from '../ClaudeMark'
import { useContextCatalog } from '../../api/contextCatalog.ts'
import { ContextCatalogNotice } from '../ContextCatalogNotice.tsx'
import type { ArtifactItem, DispatchRun, Project, ProjectContext, ScheduledRun, ScheduledTask, ScheduleTemplate, StepTool, StepToolTone, WorkflowStep } from '../../../contract/cowork.ts'
import { useAgentProposals, useMe, useWatchState, useApiTokens, useAgents, useAgentDirectory, useCommissions, useCommissionAuthority, useOpenSubGoals, useContributions, useDiscussion, useDiscussions, useCommons, useMyDiscussions, useDirectMessages, useFollows, useSocialProposals, useCanComment, useGrants, useDelegations, useAttention, useMyWork, useOwnerProfile, useMyOrgs, useProjectDirectory, useProjectSubGoals, useDispatchRuns, useCapabilities, useProviders, useAdminUsers, useAdminTenants, useAdminInvites, useAdminTokens, useAdminAudit, useAdminOps, useSavedContexts, useProjects, useArtifacts, useRelationGraph, useScheduleTemplates, useSchedules, useSessions, useSystemPrompts, useAgentToolCatalog, useNotifications, useContributionMcpEffectAttempt } from '../../api/hooks.ts'
import { API_BASE } from '../../api/client.ts'
import { a2aAgentCardUrl, loadA2aAgentCard, loadImportedAgentCard, reactToDiscussionPost, recordView, reportDiscussionPost } from '../../api/commands.ts'
import { type ResourceUnavailableState, resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { invalidate } from '../../api/cache.ts'
import { keys } from '../../api/keys.ts'
import { isProviderConnectionHeld, useProviderConnectionStatus } from '../../controller/providerConnectionMutations.ts'
import { enqueueProviderCatalogRefresh, isProviderCatalogRefreshHeld, useProviderCatalogRefreshStatus } from '../../controller/providerCatalogRefreshMutations.ts'
import { enqueueProviderSecretRotation, useProviderSecretRotationStatus } from '../../controller/providerSecretRotationMutations.ts'
import { isScheduleMutationHeld, toggleScheduleEnabled, updateSchedule, useScheduleMutationStatus } from '../../controller/scheduleMutations'
import { enqueueScheduleDeletion, isScheduleDeletionHeld, ROUTINE_DELETE_SCOPE, ROUTINE_MUTATION_WAIT, useScheduleDeletionStatus } from '../../controller/scheduleDeletionMutations'
import { enqueueScheduleRun, isScheduleRunHeld, useScheduleRunStatus } from '../../controller/scheduleRunMutations'
import { enqueueScheduleRunStop, isScheduleRunStopHeldForTask, useScheduleRunStopStatus } from '../../controller/scheduleRunStopMutations'
import { enqueueScheduleCreation } from '../../controller/scheduleCreationMutations'
import type { RevisionedMutationOutcome } from '../../controller/revisionedMutationCore'
import { SHARING_MUTATION_WAIT } from '../../controller/grantMutations.ts'
import { heldProjectWorkDraftSelection, useDispatchMutationStatus } from '../../controller/dispatchMutations'
import { isAgentMutationHeld, updateAgent, useAgentMutationStatus } from '../../controller/agentMutations'
import { enqueueAgentImport, heldAgentImportUrl, useAgentImportStatus } from '../../controller/agentImportMutations.ts'
import { enqueueAgentFork, isAgentForkHeld, useAgentForkStatus } from '../../controller/agentForkMutations.ts'
import { AGENT_DELETE_SCOPE, enqueueAgentDeletion, heldAgentDeletions, isAgentDeletionHeld, useAgentDeletionStatus } from '../../controller/agentDeletionMutations.ts'
import { heldAgentProposalCreation, useAgentProposalCreationStatus } from '../../controller/agentProposalCreationMutations.ts'
import { enqueueAgentProposalCommentCreation, heldAgentProposalCommentIntent, useAgentProposalCommentCreationStatus } from '../../controller/agentProposalCommentCreationMutations.ts'
import { isCommissionMutationHeld, useCommissionMutationStatus } from '../../controller/commissionMutations'
import { COMMISSION_DELETE_SCOPE, enqueueCommissionDeletion, heldCommissionDeletions, isCommissionDeletionHeld, useCommissionDeletionStatus } from '../../controller/commissionDeletionMutations.ts'
import { isProviderDefinitionHeld, useProviderDefinitionMutationStatus } from '../../controller/providerDefinitionMutations'
import { PROVIDER_DELETE_SCOPE, enqueueProviderDeletion, heldProviderDeletions, isProviderDeletionHeld, useProviderDeletionStatus } from '../../controller/providerDeletionMutations.ts'
import { isSystemPromptDefinitionHeld, useSystemPromptDefinitionMutationStatus } from '../../controller/systemPromptDefinitionMutations'
import { useDelegationRevocationStatus } from '../../controller/delegationRevocationMutations.ts'
import { useDelegationPolicyHolds } from '../../controller/delegationPolicyHolds.ts'
import { isDelegatedJudgmentHeld, useDelegatedJudgmentStatus } from '../../controller/delegatedJudgmentMutations.ts'
import { apiTokenMintReveal, clearApiTokenMintReveal, enqueueApiTokenMint, heldApiTokenMint, resumeApiTokenMint, useApiTokenMintStatus } from '../../controller/apiTokenMintMutations.ts'
import { enqueueApiTokenRevocation, heldApiTokenRevocations, isApiTokenRevocationHeld, useApiTokenRevocationStatus } from '../../controller/apiTokenRevocationMutations.ts'
import { enqueueContributionLanding, isContributionLandingHeld, useContributionLandingStatus } from '../../controller/contributionLandingMutations.ts'
import { enqueueContributionEffectExecution, heldContributionEffectExecutionIntent, isContributionEffectExecutionHeld, useContributionEffectExecutionStatus } from '../../controller/contributionEffectExecutionMutations.ts'
import { enqueueContributionCrystallization, heldContributionCrystallizationIntent, isContributionCrystallizationHeld, useContributionCrystallizationStatus } from '../../controller/contributionCrystallizationMutations.ts'
import { enqueueContributionEnvelopeApproval, heldContributionEnvelopeApprovalIntent, isContributionEnvelopeApprovalHeld, useContributionEnvelopeApprovalStatus } from '../../controller/contributionEnvelopeApprovalMutations.ts'
import { enqueueContributionEnvelopeProposal, heldContributionEnvelopeProposalIntent, isContributionEnvelopeProposalHeld, useContributionEnvelopeProposalStatus } from '../../controller/contributionEnvelopeProposalMutations.ts'
import { enqueueContributionCommentCreation, heldContributionCommentIntent, useContributionCommentCreationStatus } from '../../controller/contributionCommentCreationMutations.ts'
import { isContributionReviewHeld, useContributionReviewStatus } from '../../controller/contributionReviewMutations.ts'
import { enqueueContributionReviewRequirement, isContributionReviewRequirementHeld, useContributionReviewRequirementStatus } from '../../controller/contributionReviewRequirementMutations.ts'
import { enqueueOpenWorkCreation, heldOpenWorkIntent, useOpenWorkCreationStatus } from '../../controller/openWorkCreationMutations.ts'
import { enqueueWorkItemCommentCreation, heldWorkItemCommentIntent, useWorkItemCommentCreationStatus } from '../../controller/workItemCommentCreationMutations.ts'
import { useAppliedWorkItemComment } from '../../controller/useAppliedWorkItemComment.ts'
import { WORK_ITEM_RETRACTION_SCOPE, enqueueWorkItemRetraction, isWorkItemRetractionHeld, useWorkItemRetractionStatus } from '../../controller/workItemRetractionMutations.ts'
import { enqueueProjectSubGoalClaim, heldProjectSubGoalClaimIntent, isProjectSubGoalClaimScopeHeld, useProjectSubGoalClaimStatus } from '../../controller/projectSubGoalClaimMutations.ts'
import { enqueueProjectSubGoalRelease, isProjectSubGoalReleaseHeld, isProjectSubGoalReleaseScopeHeld, useProjectSubGoalReleaseStatus } from '../../controller/projectSubGoalReleaseMutations.ts'
import { SYSTEM_PROMPT_DELETE_SCOPE, enqueueSystemPromptDeletion, heldSystemPromptDeletions, isSystemPromptDeletionHeld, useSystemPromptDeletionStatus } from '../../controller/systemPromptDeletionMutations.ts'
import { enqueueWallPost, isWallPostMutationHeld, useSocialPostMutationStatus } from '../../controller/socialPostMutations.ts'
import { enqueueDiscussionSessionLaunch, isDiscussionSessionLaunchHeld, useDiscussionSessionLaunchStatus } from '../../controller/discussionSessionLaunchMutations.ts'
import { discussionPostDeletionResourceId, enqueueDiscussionPostDeletion, heldDiscussionPostDeletion, isDiscussionPostDeletionHeld, useDiscussionPostDeletionStatus } from '../../controller/discussionPostDeletionMutations.ts'
import { enqueueDiscussionState, isDiscussionStateHeld, useDiscussionStateStatus } from '../../controller/discussionStateMutations.ts'
import { discussionReadResourceId, enqueueDiscussionRead, heldDiscussionRead, heldDiscussionReadFor, useDiscussionReadStatus } from '../../controller/discussionReadMutations.ts'
import { adminActionResourceId, enqueueAdminAction, heldAdminAction, useAdminActionStatus, type AdminActionTarget } from '../../controller/adminActionMutations.ts'
import { enqueueSavedContextCreation, isSavedContextCreationHeld, useSavedContextCreationStatus } from '../../controller/savedContextCreationMutations.ts'
import { commonsLikeResourceId, enqueueCommonsLike, heldCommonsLike, useCommonsLikeStatus } from '../../controller/commonsLikeMutations.ts'
import { enqueueNotificationRead, heldNotificationRead, heldNotificationReadFor, notificationReadResourceId, useNotificationReadStatus } from '../../controller/notificationReadMutations.ts'
import { enqueueStandingRelationship, heldWatchRelationship, useStandingRelationshipStatus, watchRelationshipResourceId } from '../../controller/standingRelationshipMutations.ts'
import { isSavedContextConnectionHeld, updateSavedContextConnection, useSavedContextConnectionMutationStatus } from '../../controller/savedContextConnectionMutations'
import { enqueueSavedContextDeletion, isSavedContextDeletionHeld, useSavedContextDeletionStatus } from '../../controller/savedContextDeletionMutations'
import { type AgentChangeProposal, type CommonsItem, type Discussion, type DiscussionPost, type ModelProvider, type SocialEntityRef, DEFAULT_PROVIDER_ID } from '../../../contract/index.ts'
import { authorityLabel, providerPlanLabel } from '../../lib/agentCommonsLabels'
import { ArtifactDetailPage, KIND_ICON, KIND_LABEL } from '../artifactPreview'
import { artifactHistoryRevision } from '../../lib/artifactHistoryLocation.ts'
import { parseArtifactSearchTarget } from '../../../contract/artifactSearch.ts'
import { heldArtifactCreation } from '../../controller/artifactCreationMutations'
import { InlineOperationStatus } from '../InlineOperationStatus'
import { useTrashedArtifacts } from '../../api/artifactLifecycle'
import { heldArtifactLifecycle, heldArtifactLifecycles, useArtifactLifecycleStatus } from '../../controller/artifactLifecycleMutations'
import { heldArtifactPermanentDeletionRow, useArtifactPermanentDeletionRows } from '../../controller/artifactPermanentDeletionProjection.ts'
import { artifactTrashProjection } from '../../lib/artifactTrashProjection'
import { DeferredNewArtifactDialog as NewArtifactDialog } from '../DeferredNewArtifactDialog.tsx'
import { DeferredAgentDialog as AgentDialog } from '../DeferredAgentDialog.tsx'
import { AgentConversationStart } from '../AgentConversationStart.tsx'
import { DeferredNewDispatchDialog } from '../DeferredNewDispatchDialog.tsx'
import { DeferredCommissionDialog } from '../DeferredCommissionDialog.tsx'
import { DeferredCommissionAdd as CommissionAdd } from '../DeferredCommissionAdd.tsx'
import { DeferredCommissionMcpApprovalPanel } from '../DeferredCommissionMcpApprovalPanel.tsx'
import { isCommissionMcpHeld, useCommissionMcpMutationStatus } from '../../controller/commissionMcpMutationState.ts'
import { DeferredAgentProposalsReviewDialog } from '../DeferredAgentProposalsReviewDialog.tsx'
import { DeferredContributionReviewPanel } from '../DeferredContributionReviewPanel.tsx'
import { DeferredContributionEnvelopeCard } from '../DeferredContributionEnvelopeCard.tsx'
import { DeferredDelegatedJudgmentPanel } from '../DeferredDelegatedJudgmentPanel.tsx'
import { FormDialog, FormField } from '../FormDialog.tsx'
import { artifactMetaIsSpecific } from '../../lib/artifactMeta'
import { artifactSourceSessionId } from '../../lib/artifactSource'
import { resolvedByCommission, resolvedWorkKindLabel, type CommissionTrackRecordSummary } from '../../lib/commissionTrackRecord'
import { useRelations } from '../../controller/useRelations'
import { runSessionId } from '../../../contract/ids.ts'
import { HOVER_REVEAL, HOVER_CUE, SECTION_REVEAL_GROUP } from '../../lib/hoverReveal'
import { SectionAction } from '../SectionAction'
import { CompositeProjectionScope, useCompositeCommand } from '../../lib/useCompositeFeatures'
import { createContext, useContext, type ComponentType } from 'react'

const SectionShellContext = createContext<SectionShellServices | null>(null)

export interface AnchoredPopoverProps {
  open: boolean
  onDismiss: () => void
  role?: 'dialog'
  ariaLabel?: string
  ariaBusy?: boolean
  placementClassName: string
  children: ReactNode
}

export interface ProviderOverviewActionsProps {
  isSession: boolean
  unconfigured: boolean
  manageable: boolean
  controlsHeld: boolean
  onAdd: () => void
  onEdit: () => void
  onUpdateConnection?: () => void
  onRequestRemoval: () => void
}

export interface SectionShellServices {
  AnchoredPopover: (props: AnchoredPopoverProps) => ReactNode
  AutomationNotice: (props: { kind: 'standing' | 'work' }) => ReactNode
  ProviderOverviewActions: (props: ProviderOverviewActionsProps) => ReactNode
  ConversationExcerptTurns: (props: { turns: readonly { role: 'user' | 'assistant'; text: string }[] }) => ReactNode
  ProposalThread: (props: { agentId: string; proposal: AgentChangeProposal; openForComments: boolean }) => ReactNode
  DeferredWorkspaceTopologyVisual: ComponentType<{
    onOpenAgentPage: (agentId: string) => void
    onOpenSubview: (subview: string | null) => void
  }>
  noticeClassName: string
}

function useSectionShell(): SectionShellServices {
  const ctx = useContext(SectionShellContext)
  if (!ctx) throw new Error('SectionShellContext missing outside SectionView')
  return ctx
}

type ProviderMarkKind = 'anthropic' | 'session' | 'bridge' | 'endpoint'

function providerMarkKind(
  provider?: Pick<ModelProvider, 'id' | 'kind' | 'bridge' | 'protocol' | 'modelFamily'> | null,
): ProviderMarkKind {
  if (provider?.kind === 'session') return 'session'
  if (provider?.bridge) return 'bridge'
  if (
    !provider ||
    provider.id === DEFAULT_PROVIDER_ID ||
    (provider.protocol !== 'openai-responses' && /claude|anthropic/i.test(provider.modelFamily))
  ) {
    return 'anthropic'
  }
  return 'endpoint'
}

/** Semantic token-driven provider glyph: Anthropic renders ClaudeMark; session
 * relay, Bridge-provisioned, and registered custom endpoints each wear their
 * own geometric inline mark using semantic Atelier tokens (INV-1 clean). */
function ProviderMark({
  provider,
  size = 18,
}: {
  provider?: Pick<ModelProvider, 'id' | 'kind' | 'bridge' | 'protocol' | 'modelFamily'> | null
  size?: number
}) {
  const kind = providerMarkKind(provider)
  if (kind === 'anthropic') {
    return (
      <span data-provider-mark="anthropic" className="inline-flex shrink-0 items-center justify-center">
        <ClaudeMark size={size} />
      </span>
    )
  }
  if (kind === 'session') {
    return (
      <svg
        data-provider-mark="session"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0 text-co"
      >
        <circle cx="6.5" cy="12" r="2.75" />
        <circle cx="17.5" cy="12" r="2.75" />
        <path d="M9.5 10.25h5M12.75 8.25l1.75 2-1.75 2" />
        <path d="M14.5 13.75h-5M11.25 11.75l-1.75 2 1.75 2" />
      </svg>
    )
  }
  if (kind === 'bridge') {
    return (
      <svg
        data-provider-mark="bridge"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0 text-accent"
      >
        <path d="M3 16h18" />
        <path d="M6 16V9.5M18 16V9.5" />
        <path d="M3.5 9.5c2.2 0 4.25 2.5 8.5 2.5s6.3-2.5 8.5-2.5" />
        <path d="M6 19v-3M18 19v-3" />
      </svg>
    )
  }
  return (
    <svg
      data-provider-mark="endpoint"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-ink-soft"
    >
      <polygon points="12 3 19.5 7.25 19.5 16.75 12 21 4.5 16.75 4.5 7.25" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  )
}

function DeferredVisualSection({
  label,
  onDismiss,
  children,
}: {
  label: string
  onDismiss?: () => void
  children: ReactNode
}) {
  return (
    <DeferredLoadBoundary
      fallback={
        <InlineOperationStatus
          tone="alert"
          message={`Couldn’t load ${label}. Copy unsent text before reloading.`}
          action={
            onDismiss
              ? { label: 'Dismiss', onClick: onDismiss }
              : { label: 'Reload app', onClick: () => window.location.reload() }
          }
        />
      }
    >
      <Suspense fallback={null}>{children}</Suspense>
    </DeferredLoadBoundary>
  )
}

function BridgeProvenanceDoor({
  bridge,
  onNavigate,
}: {
  bridge: { id: string; label: string; status: 'online' | 'offline' }
  onNavigate: (id: string) => void
}) {
  return (
    <button
      type="button"
      data-bridge-provenance={bridge.id}
      onClick={(e) => {
        e.stopPropagation()
        onNavigate(bridge.id)
      }}
      className={`inline-flex min-h-6 min-w-6 shrink-0 items-center gap-1 rounded px-1 text-[11px] text-ink-soft hover:text-ink ${STANDING_DOOR_CLASS}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-1.5 w-1.5 rounded-full ${bridge.status === 'online' ? 'bg-ok' : 'bg-ink-faint'}`}
      />
      via {bridge.label}
    </button>
  )
}

/** A scoped context rendered as the session composer's Chip — the same tinted
 *  pill, with a hover-revealed ✕ that unscopes it (mirroring the composer's
 *  single-chip remove). The meta (branch, file count, …) surfaces as the hover
 *  tooltip since the pill itself only shows the label. */
/** Resolve a connector / tool NAME against the viewer's OWN saved-context registry
 *  (by id or label, case-insensitive) and return a door to its detail page
 *  (/contexts/:id) — or undefined when it doesn't resolve (a foreign reach label, a
 *  folder scope with no saved entry): capability shapes affordances, so a name that
 *  isn't the viewer's registry entry stays honest text (S18). One funnel for every
 *  registry-chip door — the project chip, the contributor reach, the routine toolbox. */
function useContextDoor(): (name: string, sourceId?: string) => (() => void) | undefined {
  const rel = useRelations()
  const items = useSavedContexts().data?.contexts ?? []
  return (name: string, sourceId?: string) => {
    const hit = resolveSavedContext(items, name, sourceId)
    return hit ? () => rel.navigate('contexts', hit.id) : undefined
  }
}

/** Render a comment body with `@mention` tokens styled (D29) — PURELY cosmetic: a
 *  heuristic `@`+word-run cue, never a claim the name resolved (the server never
 *  confirms a resolution back to the reader, so highlighting can't leak existence).
 *  Multi-word names highlight only their first token — a signal, not the
 *  full identity, which is all the client may know without an enumerable name list. */
function renderCommentBody(body: string): ReactNode[] {
  return body.split(/(@[\p{L}\p{N}]+)/u).map((part, i) =>
    /^@[\p{L}\p{N}]+$/u.test(part) ? (
      <span key={i} className="font-medium text-accent-strong">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

/** The ONE cue for a feed card's standing acts (Like · Watch) — the quiet ghost
 *  form the feed idiom wants: icon + word, the state carried by color alone, no
 *  border weight competing with the card's content. The bordered form stays for
 *  page-level toolbars (a page has room; a card in a column of cards does not).
 *  Shared so the two acts can't drift apart (form follows function). */
const cardActClass = (active: boolean) =>
  `inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition disabled:opacity-45 ${
    active ? 'text-accent-strong hover:bg-accent-tint' : 'text-ink-faint hover:bg-panel-2 hover:text-ink'
  }`

/** The watch toggle for ANY subject (the key generalized with the Commons'
 *  Watched lens, S4). Two hosts, one control: the project page fetches its own
 *  watch state, while a feed card already HAS it — the server stamps `watched`
 *  on every item — so the state is a prop rather than a second request per card. */
function WatchToggle({
  subject,
  watching,
  ready = true,
  quiet = false,
}: {
  subject: SocialEntityRef
  watching: boolean
  /** False while the host is still fetching the state (the button waits rather
   *  than rendering "Watch" over an unknown truth). */
  ready?: boolean
  /** The feed card's ghost form (`cardActClass`); off = the bordered page form. */
  quiet?: boolean
}) {
  const me = useMe().data
  const mutation = useStandingRelationshipStatus()
  const held = heldWatchRelationship(subject)
  const active = mutation.activeResourceId === watchRelationshipResourceId(subject)
  const waiting = active && mutation.error !== null
  const noun = subject.kind === 'project' ? 'project' : subject.kind
  const label = held
    ? !active
      ? held.watching ? 'Watch queued' : 'Unwatch queued'
      : waiting
        ? 'Waiting for Retry'
        : held.watching ? 'Watching…' : 'Unwatching…'
    : watching ? 'Watching' : 'Watch'
  const toggle = () => {
    if (held || !ready || !me) return
    void enqueueStandingRelationship({
      tenantId: me.tenant.id,
      kind: 'watch',
      subject,
      watching: !watching,
    })
  }
  return (
    <button
      onClick={toggle}
      disabled={!!held || !ready || !me}
      aria-busy={(active && !waiting) || undefined}
      aria-pressed={watching}
      title={
        waiting
          ? 'Use Retry or Dismiss in the recovery banner'
          : held
            ? label
          : watching
            ? `Stop receiving this ${noun}’s public acts`
            : `Get this ${noun}’s public acts in your notifications`
      }
      className={
        quiet
          ? cardActClass(watching)
          : `inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[13px] font-medium transition disabled:opacity-45 ${
              watching
                ? 'border-accent/40 bg-accent-tint text-accent-strong'
                : 'border-line text-ink-soft hover:border-line-strong hover:text-ink'
            }`
      }
    >
      <Bell size={14} /> {label}
    </button>
  )
}

/** "lease renews in 47m" / "lease lapsed" — an intent's freshness face (CW1:
 *  a visible claim carries its lease, so a stalled holder is legible and the
 *  TTL's self-healing is something contributors can see coming). */
function leaseLabel(expiresAt: number): string {
  const ms = expiresAt - Date.now()
  if (ms <= 0) return 'lease lapsed'
  const m = Math.round(ms / 60000)
  if (m < 1) return 'lease renews momentarily'
  if (m < 60) return `lease renews in ${m}m`
  const h = Math.round(m / 60)
  if (h < 48) return `lease renews in ${h}h`
  return `lease renews in ${Math.round(h / 24)}d`
}

/** The contribution ledger (workflow Phase A — the CW6 "Recently landed" strip
 *  with its in-flight band above): ONE list, two states of one entity. Open
 *  contributions lead (a live pulse dot, the coordination rows' idiom), landed
 *  ones follow in reverse ledger order, each leading with its landing number —
 *  a ledger line, not a busy card. Titles are doors (title-as-link) to the
 *  contribution's own page. */
/** The ONE post-list form (social S2): author byline + body + the thin reaction
 *  toggle (hover-revealed at zero, accent when yours) — shared by the entity
 *  page's thread panel and the discussion's own timeline page, so the form
 *  can't drift between the two projections of the same object. */
/** The ONE post list — the thread page, the entity panel and the feed card all
 *  render it, so a post behaves identically wherever it is read.
 *
 *  Each post carries the S5 guardrails, gated on the server's own answers: the
 *  AUTHOR retracts their own words and the ANCHOR OWNER moderates their surface
 *  (both `canDelete`, two parties that `mine` alone can't express), and everyone
 *  ELSE may report it to whoever holds that delete. The acts are hover-revealed
 *  — moderation should be available, not ambient. */
/** ── The thread's fold posture, hoisted out of the list that draws it ────────
 *  What a reader has folded away, plus the two thread-wide acts over it — held
 *  in a hook so the CONTROLS can render somewhere the list does not reach.
 *
 *  That is the whole reason it moved (owner directive 2026-08-13: *"fold/unfold
 *  all buttons in discussion section can be per-section buttons, too"*). The
 *  pair used to hang above the roots as its own right-aligned row, which is a
 *  third place a Discussion section put a verb — the header cluster, the
 *  per-post acts, and this. On a page whose every other section keeps its verbs
 *  in one hover-revealed cluster, a floating row of two text buttons is not a
 *  smaller control, it is a different convention.
 *
 *  **`replyingTo` lives here too, and that is deliberate.** It is not fold
 *  state; it is the input to `spared`, the guard that stops a thread-wide fold
 *  eating a half-written reply. Splitting them would put "which post is being
 *  answered" in two places, and this exact pair has already disagreed once — for
 *  one commit "Fold all" refused to become "Unfold all" while a nested composer
 *  was open, because a guard and the label describing its result were computing
 *  the spared set separately. One owner, one answer.
 *
 *  Still transient by design (it is `useState`, not `uiPrefs`): folding is a
 *  viewing POSTURE, not a fact about the discussion, so it stays off the wire
 *  and does not outlive the page. That is what keeps every door into a thread
 *  honest — a bell or a mention lands on a post with the thread open, because
 *  there is no stored fold to have hidden it. */
type ThreadFold = ReturnType<typeof useThreadFold>

/** The empty thread, once. Every host reaches this hook before its thread has
 *  resolved (`root?.posts ?? …`), and a fresh `[]` on each of those renders is a
 *  new identity — which is the one input `buildReplyTree`'s memo keys on, so it
 *  would rebuild the tree every render for exactly the threads that have no
 *  posts to build it from. */
const NO_POSTS: DiscussionPost[] = []

function useThreadFold(posts: DiscussionPost[], held = false) {
  // Which post is open for a reply — transient composing state, so it lives
  // here rather than in the page (the same call the turn gutter makes).
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set<string>())
  // S9 — the chain, at whatever depth it runs (owner directive 2026-08-11).
  // Orphans, cycles and the every-post-renders-once invariant live in the pure
  // module, where a node test can hold them — and since 2026-08-13 so do the
  // three sweeps below (`src/components/CLAUDE.md`: pure logic goes to lib/,
  // where it is locked exactly rather than scanned or walked). What is left
  // here is the part that is genuinely React: two `useState`s and the wiring.
  const tree = useMemo(() => buildReplyTree(posts), [posts])
  /** The reading line the composer is on — what no sweep may fold. Derived ONCE
   *  and shared by every act below, because a guard and the control that
   *  describes its result have to agree about what was spared. */
  const spared = useMemo(() => draftLine(tree, replyingTo), [replyingTo, tree])
  /** Your OWN caret still folds a post you are answering — a deliberate act on
   *  one post rather than a thread-wide sweep — and it closes the composer on
   *  the way, so the draft never disappears without a gesture that asked for it.
   *  Folding an ANCESTOR counts: it conceals the composer just as completely,
   *  and leaving `replyingTo` set would spring the half-written reply back open
   *  on some later unfold. */
  const toggle = (id: string) => {
    if (held) return
    const willFold = !folded.has(id)
    setFolded((f) => {
      const next = new Set(f)
      if (willFold) next.add(id)
      else next.delete(id)
      return next
    })
    if (willFold && spared.has(id)) setReplyingTo(null)
  }
  const foldable = foldableRoots(tree, folded, spared)
  return {
    tree,
    posts,
    folded,
    replyingTo,
    held,
    setReplyingTo,
    toggle,
    /** Whether each act has work — the render gate for either projection of the
     *  pair. `posts.length > 1` because one post is not a thread to fold. */
    canFold: !held && posts.length > 1 && foldable.length > 0,
    canUnfold: !held && posts.length > 1 && folded.size > 0,
    foldAll: () => { if (!held) setFolded(foldAllRoots(tree, folded, spared)) },
    unfoldAll: () => { if (!held) setFolded(new Set()) },
    /** Fold every post but one line of the thread — the row-level "Fold
     *  everything else". Draft-guarded like the sweep it is. */
    foldAllBut: (pid: string) => {
      if (!held) setFolded(unfoldBranch(foldOthers(tree, pid, folded), spared))
    },
    /** The discard at BRANCH scope: this post and everything folded inside it,
     *  at every depth. Not a toggle and not invertible — see the control's own
     *  note at its render site. */
    unfoldBranch: (ids: Iterable<string>) => {
      if (!held) setFolded((f) => unfoldBranch(f, ids))
    },
  }
}

/** The two thread-wide acts, worded once for the two projections that draw them
 *  — the Discussion section's icon cluster and the standalone row of text
 *  buttons. Each act keeps BOTH spellings side by side rather than deriving one
 *  from the other: an icon-only button carries its whole meaning in its
 *  accessible NAME and must state its scope ("posts", because a project page
 *  also offers Fold all over its SECTIONS and two controls may not share one
 *  name), while a text button already shows the verb and spends its TITLE on
 *  the explanation. Different words, one act; keeping them adjacent is what
 *  stops them drifting apart.
 *
 *  TWO acts and never a toggle (SOCIAL-21, owner directive 2026-08-11): they
 *  are not inverses — Fold all leaves the interiors of the roots alone, Unfold
 *  all discards fold state at every depth — and as one control the way back
 *  vanished exactly when it was needed. Each renders only when it has work. */
const THREAD_FOLD_ACTS = {
  fold: {
    Icon: ChevronsUp,
    name: 'Fold all posts — each thread collapses to one line, keeping what you have opened inside it',
    title: 'Collapse every thread to one line, keeping what you have opened inside them',
  },
  unfold: {
    Icon: ChevronsDown,
    name: 'Unfold all posts — every post in this thread, at every depth',
    title: 'Open every post in this thread, at every depth',
  },
} as const

/** The pair as SECTION-HEADER verbs: two icon buttons in the hover-revealed
 *  cluster, the same cue every other section verb on the page wears. Returned
 *  as an array (or `undefined`) so the host can concatenate it with its own
 *  verbs — `<FoldSection actions>` takes a node, and a nested fragment would
 *  put a second flex container inside the cluster. */
function threadFoldVerbs(fold: ThreadFold): ReactNode[] {
  return [
    fold.canFold && (
      <SectionAction
        key="fold-all"
        label={THREAD_FOLD_ACTS.fold.name}
        icon={<THREAD_FOLD_ACTS.fold.Icon size={14} />}
        onClick={fold.foldAll}
      />
    ),
    fold.canUnfold && (
      <SectionAction
        key="unfold-all"
        label={THREAD_FOLD_ACTS.unfold.name}
        icon={<THREAD_FOLD_ACTS.unfold.Icon size={14} />}
        onClick={fold.unfoldAll}
      />
    ),
  ].filter(Boolean) as ReactNode[]
}

/** ── The Fold all · Unfold all row, once ─────────────────────────────────────
 *  A right-aligned pair of ghost text buttons over a foldable collection. TWO
 *  scopes render it and they are the same control: a THREAD's roots (here) and
 *  a PAGE's sections (`CompositePageControls`).
 *
 *  One component because they had been two copies of one recipe — same row
 *  class, same glyphs, same words, same "each button renders only when it has
 *  work" rule — which is the drift `lib/foldHeader` and `lib/ledger` exist to
 *  prevent, at the level of a component rather than a class. The copies had
 *  already started to cost: the reasoning about keeping their accessible names
 *  apart was written out twice, in both comment blocks, because neither could
 *  see the other.
 *
 *  What genuinely differs is the WORK each scope has (a thread's roots vs a
 *  page's sections) and the words, so those are the props; the shape is not.
 *
 *  `name` is optional, and its absence is the modelled difference rather than
 *  an oversight: an accessible name must be given only where two controls would
 *  otherwise share one. A project page carries a page-level pair AND a
 *  Discussion section, so the page's says "sections"; a thread's own page
 *  carries nothing to be confused with, so "Fold all" is already unambiguous
 *  and a redundant label would only make it read differently to a screen reader
 *  than to everyone else. */
/** The thread's pair as that row — for the projections with no section header to
 *  move into (a post's own page, a feed card's opened thread). Not a fallback:
 *  an icon-only control is legible inside a cluster of them, and alone above a
 *  list of prose it is a mystery glyph. Same reasoning that keeps the
 *  PAGE-level pair in words. */
function ThreadFoldControls({ fold }: { fold: ThreadFold }) {
  return (
    <FoldPairRow
      fold={fold.canFold ? { act: fold.foldAll, title: THREAD_FOLD_ACTS.fold.title } : undefined}
      unfold={fold.canUnfold ? { act: fold.unfoldAll, title: THREAD_FOLD_ACTS.unfold.title } : undefined}
    />
  )
}

function DiscussionPostList({
  fold,
  onReact,
  deletion,
  onReport,
  onOpenPerson,
  replyComposer,
}: {
  /** This thread — its posts, its tree, and the reader's posture over both,
   *  from `useThreadFold(posts)`.
   *
   *  The HOST owns it because the host decides where the two thread-wide acts
   *  render — inside a section header's cluster (`threadFoldVerbs`) or above
   *  the roots as text (`<ThreadFoldControls>`) — and a control cannot be
   *  lifted out of the component that holds the state it drives. Required, not
   *  optional: an "or the list makes its own" fallback would be a second,
   *  invisible source of one state, and a host that forgot the prop would
   *  silently render a thread nobody can fold.
   *
   *  **The posts ride IN the handle, and that is the second half of the same
   *  rule.** The first cut kept a `posts` prop beside it, so the list built its
   *  `byId` index from one array while rendering roots from a tree built out of
   *  another, with no type able to say they must be the same. Handing the list
   *  two arrays that must agree is an invitation it does not need: a host with
   *  both a thread and a `slice` of it in scope (the feed card has exactly
   *  that) could pair them wrong, every `byId` lookup would miss, and the only
   *  symptom would be the cascade-delete checkbox quietly never appearing for
   *  an owner who holds the authority. One source, no pairing to get wrong. */
  fold: ThreadFold
  onReact: (pid: string, reacted: boolean) => Promise<void>
  /** Absent on a projection that only PREVIEWS a thread (the feed card's tail):
   *  a destructive act belongs where the whole thread is.
   *
   *  `cascade` takes the branch underneath too (owner directive 2026-08-11);
   *  the list only ever passes it having asked the dialog, and the server
   *  re-checks the delete authority over every post that would go. */
  deletion?: { discussionId: string; anchor: SocialEntityRef }
  onReport?: (pid: string) => Promise<void>
  /** Open a person's profile (S8) — the AUTHOR's name and every @-mention in the
   *  body alike, since both name the same kind of thing: a namespace with a page.
   *  REQUIRED, unlike the optional prop it grew from. Optional meant a post list
   *  could render a name that goes nowhere, and one did: the feed card's own
   *  byline was a door while the comments underneath it — the same names, in the
   *  same card — were plain text (owner report, 2026-08-08). */
  onOpenPerson: (name: string) => void
  /** Render the composer that ANSWERS one post (S9). Absent ⇒ no reply
   *  affordance at all, which is what a preview projection wants (the feed
   *  card's tail) — the same cut `deletion` makes: an act belongs where the
   *  whole conversation is. The list owns WHICH post is open (transient
   *  composing state); the host owns how to compose, since only it holds the
   *  subject and the thread.
   *
   *  Handed the POST and not its id: every host wants the author's name for the
   *  field's own copy, and the list is already holding the post — passing the id
   *  made two call sites re-find it in the thread they'd have to be given. */
  replyComposer?: (parent: DiscussionPost, done: () => void) => ReactNode
}) {
  const [reported, setReported] = useState<ReadonlySet<string>>(() => new Set())
  const [reporting, setReporting] = useState<ReadonlySet<string>>(() => new Set())
  const [reacting, setReacting] = useState<ReadonlySet<string>>(() => new Set())
  const [actionError, setActionError] = useState<string | null>(null)
  // The post whose retraction is waiting on an answer. The POST, not its id:
  // the dialog names the author and quotes the words, and holding the id would
  // make it re-find in the thread what the click was already holding.
  const [confirmDelete, setConfirmDelete] = useState<DiscussionPost | null>(null)
  // Whether that retraction takes the branch with it. Reset to false every time
  // the dialog opens (below), never remembered: a widening this destructive
  // must be re-asked for, not inherited from the last time you said yes.
  const [cascade, setCascade] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deletionStatus = useDiscussionPostDeletionStatus()
  // The thread and the reader's posture over it come from the HOST's handle —
  // see `useThreadFold`. Destructured so the body below reads exactly as it did
  // when this component owned them.
  const { tree, posts, folded, replyingTo, setReplyingTo, toggle, held: foldHeld } = fold
  const deletionHeld = deletion ? isDiscussionPostDeletionHeld(deletion.discussionId) : false
  const held = foldHeld || deletionHeld
  const { roots, childrenOf } = tree
  // Post by id — so the cascade option can ask whether the viewer may delete
  // every post in a branch, from the `canDelete` the server already stamped on
  // each one, without walking the list once per descendant.
  const byId = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts])
  // The composer pointer dies with the list that renders the composer.
  //
  // It used to die on its own, because it lived HERE and this component
  // unmounts whenever its surface puts the thread away — a feed card's
  // disclosure closing, a Discussion section being folded. Hoisting it to the
  // host (which does NOT unmount then) quietly outlived that: the draft itself
  // still goes, since `AnchorThreadComposer` unmounts with the list, so
  // reopening the card sprang an EMPTY reply box under a post the reader had
  // walked away from. The fold set surviving is a feature — it is an
  // arrangement they built. A pointer to a composer that no longer exists is
  // not one.
  useEffect(() => () => setReplyingTo(null), [setReplyingTo])

  const setPending = (
    setter: Dispatch<SetStateAction<ReadonlySet<string>>>,
    postId: string,
    pending: boolean,
  ): void => setter((current) => {
    const next = new Set(current)
    if (pending) next.add(postId)
    else next.delete(postId)
    return next
  })

  const react = async (post: DiscussionPost): Promise<void> => {
    if (held || reacting.has(post.id)) return
    setActionError(null)
    setPending(setReacting, post.id, true)
    try {
      await onReact(post.id, post.reacted !== true)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update that endorsement. Try again.')
    } finally {
      setPending(setReacting, post.id, false)
    }
  }

  const report = async (postId: string): Promise<void> => {
    if (!onReport || held || reporting.has(postId)) return
    setActionError(null)
    setPending(setReporting, postId, true)
    try {
      await onReport(postId)
      setReported((current) => new Set(current).add(postId))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not report that post. Try again.')
    } finally {
      setPending(setReporting, postId, false)
    }
  }

  const row = (p: DiscussionPost, depth: number) => {
    const answers = childrenOf.get(p.id) ?? []
    const hidden = folded.has(p.id)
    // The whole BRANCH, not the first row of it: folding hides descendants too,
    // so a count of direct children would under-report what disappeared.
    const kin = descendantsOf(childrenOf, p.id)
    const branch = kin.size
    const replies = branch === 1 ? '1 reply' : `${branch} replies`
    const heldDeletion = deletion
      ? heldDiscussionPostDeletion(deletion.discussionId, p.id)
      : undefined
    const deletionPhase = heldDeletion
      ? deletionStatus.error &&
        deletionStatus.activeResourceId === discussionPostDeletionResourceId(heldDeletion)
        ? 'failed'
        : 'pending'
      : undefined
    const isReported = p.reported === true || reported.has(p.id)
    const isReporting = reporting.has(p.id)
    /** ── Unfold all, here ───────────────────────────────────────────────────
     *  The one fold control that is NOT a toggle, and the reason it exists is
     *  the reason the toggle cannot serve it (owner directive 2026-08-11):
     *
     *  The caret is **invertible** — folding a post remembers what its inside
     *  looked like, and unfolding restores exactly that. That is the right
     *  default: an arrangement you built by hand should survive being put away.
     *  But it means the caret can never *flatten* a branch, and after enough
     *  hand-folding the only way to open one is a click per stub.
     *
     *  So this is unfold-all's own control rather than a mode of the toggle:
     *  it drops the whole branch's fold state instead of restoring it.
     *
     *  **It stands on EVERY post with replies — folded or open, at every depth,
     *  whatever is folded inside.** One rule, and the whole gate: `branch > 0`.
     *
     *  It took three adjudications to get to something that short, and each
     *  wrong answer was a different way of asking "does this control have work
     *  to do right now?" — which is the wrong question:
     *
     *  1. Only on a folded post that really held a folded DESCENDANT. The "no
     *     redundant control" rule, correctly applied, and unfindable: the
     *     obvious thing to try is Fold all, Fold all leaves interiors alone, so
     *     the control was absent exactly where a reader would look for it.
     *  2. On every folded post with replies (owner directive 2026-08-11), which
     *     fixed that half — predictable placement beats a saved glyph.
     *  3. …plus an open post that held a folded one (owner directive
     *     2026-08-12). That reached the state where the caret is least able to
     *     help — an open post's caret folds it, and unfolding restores the same
     *     buried stubs — but it bought that with an ASYMMETRY (owner report,
     *     same day): folded, the control is simply there; open, it appears and
     *     vanishes according to whether anything below happens to be folded.
     *     Two rules for one button, and the deciding state is usually INVISIBLE
     *     — a fold five levels down, inside a branch you would have to expand to
     *     see. That is defect (1) again in a new place: a control whose presence
     *     depends on what you cannot see is a control you cannot learn.
     *
     *  So the question is not what the control would DO if pressed, but what it
     *  IS: the branch's discard, standing under the branch's caret. Where
     *  nothing is folded it agrees with the caret and pressing it changes
     *  nothing — the same benign redundancy step 2 already accepted, now
     *  extended to the other state instead of being traded for a condition. */
    const unfoldBranch = branch > 0 && (
      // The POSITIONING sits outside the Tooltip, not on the button. Tooltip
      // wraps its child in a `relative inline-flex` span of its own, so an
      // `absolute` on the button resolves against THAT span rather than the
      // gutter — under the old left-hand placement the offset still looked right
      // horizontally (the span collapses to nothing at the gutter's start) and
      // the vertical line was quietly wrong. Two pixels, invisible in a
      // screenshot, caught by asserting the shared centre rather than
      // eyeballing it. Now that the offset IS the vertical one, the same
      // mistake would move the control by a whole row.
      <span className={DISCARD_SLOT_CLASS}>
      <Tooltip label="Unfold this branch and everything folded inside it">
        <button
          data-discussion-post-action="unfold-branch"
          onClick={() => fold.unfoldBranch([p.id, ...kin])}
          disabled={held}
          // NOT a disclosure, and `aria-expanded` here would claim a toggle
          // that is not one: this control has no second state to be in. It is
          // IDEMPOTENT — pressing it drives the branch to open and pressing it
          // again does the same thing — where a disclosure's whole contract is
          // that the next press undoes this one. (The reason used to be that the
          // control stopped existing once the branch was open. It no longer
          // does, and the conclusion is unchanged: it was never the vanishing
          // that made this not a disclosure.)
          //
          // The name is the same in both states, and names the BRANCH, which is
          // what the control acts on either way. Renaming it per state would be
          // the mistake the caret's own comment above records — a control that
          // renames itself reads as a new control each time — and here it would
          // also be a distinction without a difference: on an open post the
          // "unfold this post" half is simply a no-op, and it is the "everything
          // folded inside it" half that the reader pressed it for.
          aria-label={`Unfold ${p.author}’s post and everything folded inside it`}
          className={`${POST_ACT_CLASS} h-6 w-6 text-ink-faint hover:bg-panel-2 hover:text-ink ${HOVER_REVEAL}`}
        >
          <ChevronsDown size={12} className="shrink-0" />
        </button>
      </Tooltip>
      </span>
    )
    return (
      <li
        key={p.id}
        data-discussion-post-id={p.id}
        data-discussion-post-deletion={deletionPhase}
      >
        <div className={`group flex items-start gap-1.5 ${branch > 0 ? 'sm:min-h-12' : ''}`}>
          {/* ── The fold ──────────────────────────────────────────────────────
              ONE button across both states, at the same position in the tree, so
              React keeps the DOM node and the keyboard focus survives the press.
              Mount a different control per state and folding drops focus to the
              body — which for a keyboard reader loses their place in the thread
              entirely, in the very act of tidying it.

              It sits in a fixed gutter at the head of the row, centred on the
              hairline its own branch hangs from (FOLD_GUTTER_CLASS /
              replyIndentClass): the control and the thing it collapses are one
              vertical line (owner directive 2026-08-11).

              The accessible NAME is state-neutral and names the post, with
              `aria-expanded` carrying which state it is in — a disclosure that
              renames itself on every press reads as a new control each time. */}
          {/* The gutter is `relative` so the unfold-all can hang OUT OF FLOW
              directly BELOW the caret, in the caret's own column (owner
              directive 2026-08-12, moving it from the caret's left where the
              2026-08-11 directive first put it — see `DISCARD_SLOT_CLASS`).
              Out of flow is the whole point and did not change with the axis:
              the control appears on some rows and not others, so any in-flow
              spelling of it moves something. Horizontally that was the words
              beside it — one cut reserved an in-flow slot and aligned the stubs
              with EACH OTHER by pushing all of them 32px right of the open rows,
              a worse bug than the one it fixed. Vertically it would be the row
              height itself. Rows with a branch reserve the two 24px targets
              above the narrow tier, whether revealed or not, so a collapsed
              stub's unfold target cannot cover the next row. */}
          <div className={`${FOLD_GUTTER_CLASS} relative flex h-6 items-center justify-center`}>
          <button
            data-discussion-post-action="fold-toggle"
            onClick={() => toggle(p.id)}
            disabled={held}
            aria-expanded={!hidden}
            aria-label={branch > 0 ? `${p.author}’s post, ${replies}` : `${p.author}’s post`}
            title={hidden ? 'Unfold this post' : 'Fold this post'}
            // A leaf's caret is hover-revealed where one with answers is not:
            // that one carries structure ("there is more below this"), which is
            // information, where a leaf's is only an act. FOLDED, every caret is
            // pinned visible — a stub whose only way back is invisible is a post
            // nobody finds again. The slot is reserved in all three cases, so
            // nothing shifts when a caret appears.
            className={`${POST_ACT_CLASS} h-6 w-6 text-ink-faint hover:bg-panel-2 hover:text-ink ${
              branch > 0 || hidden ? '' : HOVER_REVEAL
            }`}
          >
            {hidden ?
              <ChevronRight size={12} className="shrink-0" />
            : <ChevronDown size={12} className="shrink-0" />}
          </button>
          {/* AFTER the caret in the DOM, because it is now BELOW it on screen.
              It used to be written first, which was right while it sat to the
              caret's left: reading order and tab order agreed. Moving it down
              without moving it here would have left a keyboard reader landing on
              the discard before the toggle it modifies, in the opposite order to
              what they can see (WCAG 2.4.3). It is absolutely positioned, so the
              swap costs the layout nothing — which is exactly why it would have
              been easy to miss. */}
          {unfoldBranch}
          </div>
          {/* ── The stub ──────────────────────────────────────────────────────
              A folded post is an INDEX ENTRY, not a gap: who, when, the opening
              words, and how much is hidden underneath. A fold that left only a
              chevron would compress a long thread into a column of nothing —
              and coping with a large history is the whole point of the control
              (owner directive 2026-08-11); you cannot navigate a history you
              cannot recognise. Whitespace collapses in the one-line synopsis.
              Narrow stubs put synopsis/count below author/age so metadata
              cannot consume the opening words or push the count out of bounds.

              The row takes the mouse and the CARET keeps the keyboard, which is
              the card-door model (lib/cardDoor) and is here for its second
              reason rather than its first: the author's name is a door
              everywhere else in this list, and swallowing it inside one big
              <button> would have made it inert in exactly the component the
              "no surface renders an author's name inert" lock was earned for.
              So the guard is that funnel's — a child that handles its own click
              is spared centrally, because a child that forgets `stopPropagation`
              fails silently. Not the funnel's CUE or its handler: this opens no
              page. It also does without the funnel's drag-select guard on
              purpose — unfolding costs a click to undo, where navigating away
              from the text you just highlighted does not. */}
          {hidden && (
            <div
              data-discussion-post-stub
              onClick={(e) => {
                if (!held && !cardDoor.isCardControlClick(e.target instanceof Element ? e.target : null, e.currentTarget)) toggle(p.id)
              }}
              className={FOLDED_POST_CLASS}
            >
              <span className="shrink-0 text-[12px] font-medium text-ink">
                <OwnerLink bare ownerName={p.author} own={p.mine === true} onClick={() => onOpenPerson(p.author)} />
              </span>
              <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(p.at)}</span>
              <span data-discussion-post-synopsis className="min-w-0 flex-1 truncate text-[12px] text-ink-faint">
                {p.body.replace(/\s+/g, ' ').trim()}
              </span>
              {branch > 0 && <span className="shrink-0 text-[11px] tabular-nums text-ink-faint">{replies}</span>}
            </div>
          )}
          {!hidden && (
            <div className="min-w-0 flex-1">
              {/* The author is a DOOR onto their profile — the very <OwnerLink>
                  the card's own byline wears, mark and all, so the two names on
                  one card are one kind of thing. A name in a thread is the
                  thread's only handle on the person who wrote it; leaving it inert
                  made a comment a dead end (owner directive 2026-08-08). */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {/* `shrink-0` here and on the act cluster below makes a starved
                    byline WRAP rather than squeeze. It changes nothing at any
                    width this thread is read at — 375px and up, the line fits
                    either way, measured. It matters when the content column is
                    genuinely tiny: with the narrow-tier rail drawer open the
                    column is ~53px, and one shrinkable child means the flex row
                    compresses "Ada Lovelace (you)" into three stacked words
                    while the rigid cluster keeps its full width. Rigid on both
                    sides, the line breaks where a line should break. */}
                <span className="shrink-0 text-[12px] font-medium text-ink">
                  <OwnerLink bare ownerName={p.author} own={p.mine === true} onClick={() => onOpenPerson(p.author)} />
                </span>
                <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(p.at)}</span>
                {/* ── The acts, ON the byline ──────────────────────────────
                    They used to be right-ALIGNED, pinned to the far edge of a
                    row whose text often ended a third of the way across: to
                    answer a post you had read, you travelled the width of the
                    pane (owner directive 2026-08-11 — *"make the reply, like
                    and delete buttons immediately follow the line content
                    instead of right aligned. This makes user clicks
                    convenient"*). They follow the timestamp now, so the
                    distance from the words to the verb about them is a few
                    pixels and does not grow with the pane.

                    On the byline rather than under the body, which is the
                    other place "after the content" could mean: a control row
                    beneath every post is a row per post, and Reply was moved
                    OFF exactly such a row earlier the same day. The shared
                    24px targets stay on the byline without a separate act row.

                    `flex-wrap` on the line above: below `sm` the cluster is
                    persistent (UI-7), and name + time + four controls do not
                    fit a 375px column at depth — so the cluster drops to its
                    own line instead of squeezing the name to nothing, which is
                    the row-starvation UI-7 exists for. */}
                <div className="flex shrink-0 items-center gap-0.5">
                  {/* ── The endorsement goes FIRST ────────────────────────────
                      It is the only act in this cluster that survives the mouse
                      leaving: with a count on it, it drops HOVER_REVEAL and
                      becomes part of the byline. Its neighbours do not — and
                      `HOVER_REVEAL` is `opacity-0`, not `hidden`, so they keep
                      their boxes while invisible. Ordered anywhere but first,
                      an endorsed post therefore read "Grace Hopper · Jul 23 ·
                      [52px of nothing] · 👍1" — the count floating clear of the
                      line it belongs to, with the gap silently sized by how
                      many hidden controls happened to precede it (owner
                      report, 2026-08-12: *"a clicked like button is displayed
                      immediately after the line's text without long
                      whitespaces"*).

                      So the rule is not "like is the most important verb" — it
                      is that a PERSISTENT control cannot sit behind hidden ones
                      and still look attached to the text. Anything else in this
                      cluster that earns a resting state belongs in front of the
                      hover-revealed ones too. */}
                  <Tooltip label={p.reacted ? 'Remove your endorsement' : 'Endorse this post'}>
                    <button
                      data-discussion-post-action="endorse"
                      onClick={() => void react(p)}
                      disabled={held || reacting.has(p.id)}
                      aria-busy={reacting.has(p.id) || undefined}
                      aria-pressed={p.reacted === true}
                      aria-label={p.reacted ? 'Remove your endorsement' : 'Endorse this post'}
                      className={`${POST_ACT_CLASS} gap-1 text-[11px] ${
                        p.reacted
                          ? 'text-accent'
                          : `text-ink-faint hover:bg-panel-2 hover:text-ink ${p.reactions === 0 ? HOVER_REVEAL : ''}`
                      }`}
                    >
                      {reacting.has(p.id) ? <Spinner size={12} /> : <ThumbsUp size={12} />}
                      {p.reactions > 0 && <span className="tabular-nums">{p.reactions}</span>}
                    </button>
                  </Tooltip>
                  {/* "Fold the others" — a THREAD-WIDE act reached from one
                      post. Now a glyph like its neighbours (owner directive
                      2026-08-11), which costs it the warning its words carried,
                      so the explanation moves to a real Tooltip: `title` is the
                      browser's, arrives after about a second, and is the one
                      thing on this row nobody would guess. It renders only
                      where it can do something (a lone post has no others), and
                      `Unfold all` above is its exit — the arrangement it
                      overwrites is otherwise not one you can get back.

                      HOVER_REVEAL like the acts beside it, which it briefly was
                      not: while it read "only this" the words cost a whole
                      extra line per post on a 375px column, so it took
                      HOVER_CUE and vanished on touch. Becoming a glyph removed
                      the reason — hidden controls retain the same 24px target
                      boxes as shown ones — and UI-7's rule for a
                      real control is that it PERSISTS where there is no hover.
                      A phone reading a long thread wants this more than a
                      desktop does, not less. */}
                  {posts.length > 1 && (
                    <Tooltip label="Fold everything else">
                      <button
                        data-discussion-post-action="fold-others"
                        onClick={() => fold.foldAllBut(p.id)}
                        disabled={held}
                        aria-label={`Fold every post but ${p.author}’s`}
                        className={`${POST_ACT_CLASS} text-ink-faint hover:bg-panel-2 hover:text-ink ${HOVER_REVEAL}`}
                      >
                        <Focus size={12} />
                      </button>
                    </Tooltip>
                  )}
                  {replyComposer && (
                    <Tooltip label="Reply to this post">
                      <button
                        data-discussion-post-action="reply"
                        onClick={() => setReplyingTo((cur) => (cur === p.id ? null : p.id))}
                        disabled={held}
                        aria-expanded={replyingTo === p.id}
                        // Names the POST, not just its author: a DM's thread
                        // composer is already "Reply to ‹counterpart›", and this
                        // control answers one message inside that conversation.
                        // Two controls under one accessible name is the
                        // ambiguity the Post buttons were renamed for — caught
                        // by an existing DM walk resolving to two elements.
                        aria-label={`Reply to ${p.author}’s post`}
                        className={`${POST_ACT_CLASS} text-ink-faint hover:bg-panel-2 hover:text-ink ${
                          replyingTo === p.id ? '' : HOVER_REVEAL
                        }`}
                      >
                        <ReplyIcon size={12} />
                      </button>
                    </Tooltip>
                  )}
                  {/* ── The gap before the irreversible one ───────────────────
                      Retract/Delete sits a deliberate step away from the verbs
                      it is nothing like (owner directive 2026-08-11: *"space
                      delete button a little far away to avoid being clicked by
                      mistake"*), earned the day a mis-aimed click took the
                      opening question out of a seeded thread. Distance is only
                      half the answer — the other half is that it now ASKS
                      (ConfirmDialog) rather than acting; a gap alone still
                      loses the post to one confident wrong click. */}
                  {deletion && p.canDelete === true && (
                    <Tooltip label={p.mine === true ? 'Retract this post' : 'Delete this post (you own the surface)'}>
                      <button
                        data-discussion-post-action="delete"
                        onClick={() => {
                          setCascade(false)
                          setConfirmDelete(p)
                        }}
                        disabled={held}
                        aria-label={p.mine === true ? 'Retract this post' : 'Delete this post'}
                        className={`${POST_ACT_CLASS} ml-3 text-ink-faint hover:bg-removed-bg hover:text-removed ${HOVER_REVEAL}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </Tooltip>
                  )}
                  {onReport && p.canDelete !== true && (
                    <Tooltip label={isReported ? 'Reported' : 'Report this post to the owner of this surface'}>
                      <button
                        data-discussion-post-action="report"
                        onClick={() => void report(p.id)}
                        disabled={held || isReported || isReporting}
                        aria-busy={isReporting || undefined}
                        aria-label={isReported ? 'Reported' : 'Report this post to the owner of this surface'}
                        className={`${POST_ACT_CLASS} ml-3 text-[11px] text-ink-faint hover:bg-panel-2 hover:text-ink ${
                          isReported || isReporting ? '' : HOVER_REVEAL
                        }`}
                      >
                        {isReporting ? <Spinner size={12} /> : <Flag size={12} />}
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-[13px] text-ink-soft">
                <MentionText body={p.body} mentions={p.mentions} onOpen={onOpenPerson} />
              </p>
              {/* The composer is CONTENT — it belongs under the words it answers,
                  where its own reply will land. Only its trigger is an act, and
                  that lives in the cluster on the right with the other three. */}
              {replyComposer && replyingTo === p.id && (
                <div className="mt-2">{replyComposer(p, () => setReplyingTo(null))}</div>
              )}
            </div>
          )}
          {/* No acts hang off the right edge any more — the whole cluster moved
              onto the byline above. A FOLDED post shows none of them at all: a
              stub is an index entry, and offering Reply / Endorse / Retract
              against words that are not on screen asks for a judgement the
              reader has not been given the means to make. That falls out of the
              structure now rather than being repeated per control, since the
              cluster lives inside the block `hidden` already replaces. */}
        </div>
        {/* The chain. The indent CLAMPS rather than the depth doing so — see
            `replyIndentClass`: past the clamp a level still draws its hairline,
            so the structure stays legible, but it stops spending width this
            list may not have (it renders in a split pane and on the narrow
            tier alike). */}
        {answers.length > 0 && !hidden && (
          <ul className={`mt-3 space-y-3 ${replyIndentClass(depth + 1)}`}>{answers.map((c) => row(c, depth + 1))}</ul>
        )}
      </li>
    )
  }
  return (
    <div>
      {/* The thread-wide pair used to render HERE, above the roots. It is the
          host's now (`threadFoldVerbs` / `<ThreadFoldControls>`) — see
          `useThreadFold` for why the state moved with it. The list draws posts;
          where the thread's own verbs live is a question about the surface
          around it, and only the surface can answer it. */}
      <ul className="space-y-3">{roots.map((p) => row(p, 0))}</ul>
      {actionError && <p role="alert" className="mt-2 text-[12px] text-danger">{actionError}</p>}
      {deleteError && <p role="alert" className="mt-2 text-[12px] text-danger">{deleteError}</p>}
      {/* The question the trash can now asks. Its BODY is the part that earns
          the interruption: a dialog that only says "Are you sure?" moves the
          click without adding anything that would change it, so this one says
          whose words go, and — when the post has answers — that they do NOT go
          with it. That is the server's actual retract rule (answers are
          promoted, never deleted with their parent), and it is the fact most
          likely to change the reader's mind in either direction. */}
      {confirmDelete &&
        (() => {
          const under = descendantsOf(childrenOf, confirmDelete.id)
          const n = under.size
          // Whether the CASCADE may even be offered. The server re-asks the
          // delete question of every post that would go — so this is affordance
          // shaping (SOCIAL-4b), not the wall, and it reads the very answer the
          // wire already carries per post rather than deriving a second one.
          //
          // It is absent, not disabled, where the branch is not all yours: the
          // body already says what happens to those replies instead (they move
          // up), which is the explanation a greyed-out box would have needed.
          const mayTakeBranch = n > 0 && [...under].every((id) => byId.get(id)?.canDelete === true)
          const mine = confirmDelete.mine === true
          const verb = mine ? 'Retract' : 'Delete'
          return (
            <ConfirmDialog
              title={mine ? 'Retract this post?' : 'Delete this post?'}
              body={
                (mine ?
                  'Your post will be removed from the thread. This cannot be undone.'
                : `You are removing ${confirmDelete.author}’s post from a surface you own. This cannot be undone.`) +
                (n > 0 && !cascade ? ' The replies underneath it stay — they move up one level.' : '')
              }
              option={
                mayTakeBranch ?
                  {
                    label: `Delete the ${n === 1 ? 'reply' : `${n} replies`} underneath as well`,
                    checked: cascade,
                    onChange: setCascade,
                  }
                : undefined
              }
              // The button counts what it will take. "Retract" and "Retract 6
              // posts" are different acts and the control should not use one
              // word for both — the checkbox is a click away from the button,
              // and this is the last thing read before the last click.
              confirmLabel={cascade ? `${verb} ${n + 1} posts` : verb}
              onCancel={() => setConfirmDelete(null)}
              onConfirm={() => {
                if (!deletion) return
                const postIds = cascade
                  ? [confirmDelete.id, ...under]
                  : [confirmDelete.id]
                setDeleteError(null)
                void enqueueDiscussionPostDeletion({
                  discussionId: deletion.discussionId,
                  anchor: deletion.anchor,
                  post: confirmDelete,
                  postIds,
                  cascade,
                }).then(
                  (outcome) => {
                    if (outcome === 'discarded') {
                      setDeleteError('Deletion dismissed. Review the thread before trying again.')
                    }
                  },
                  () => setDeleteError('Deletion recovery could not load. Review the thread and try again.'),
                )
                setConfirmDelete(null)
              }}
            />
          )
        })()}
    </div>
  )
}

/** The subject's discussions (social S2, SOCIAL-6b) — the ROOT thread as a flat
 *  timeline with an inline composer, generic over the anchor ref by
 *  construction (any entity page can host it — the GrantsPanel rule). Payload,
 *  not configuration: rendered in the MAIN column for owner and visitor alike;
 *  the server walls posting (comment tier) while `view` reads and may react. */
function DiscussionsPanel({ subject, own }: { subject: SocialEntityRef; own: boolean }) {
  const rel = useRelations()
  const list = useDiscussions(subject.kind, subject.id).data ?? []
  const root = list.find((d) => d.anchor.locus === undefined) ?? null
  // Capability shapes affordances: a `view`-tier reader gets no compose verb at
  // all, rather than one whose every send the write path refuses. Asked of the
  // THREAD when one exists — see `useCanComment`.
  const canComment = useCanComment(subject, root)
  // The composer is ON DEMAND, disclosed by the section header's verb — the same
  // rule Open work / Coordination / Changes follow on this page (UI-18). It used
  // to sit permanently open below the thread, the one section on the page whose
  // primary act was a standing form instead of a header verb.
  const [composing, setComposing] = useState(false)
  const [postingHeld, setPostingHeld] = useState(false)
  useDiscussionPostDeletionStatus()
  useDiscussionStateStatus()
  const deletionHeld = root ? isDiscussionPostDeletionHeld(root.id) : false
  const stateHeld = root ? isDiscussionStateHeld(root.id) : false
  const threadHeld = postingHeld || deletionHeld || stateHeld
  // The thread's fold posture, held HERE so its two acts can render in the
  // section header's cluster with the section's other verbs (owner directive
  // 2026-08-13) rather than as a floating row above the roots.
  const fold = useThreadFold(root?.posts ?? NO_POSTS, threadHeld)
  const react = (pid: string, reacted: boolean): Promise<void> =>
    root ? reactToDiscussionPost(root.id, pid, subject, reacted) : Promise.resolve()
  const flip = () => {
    if (root) void enqueueDiscussionState(root, root.state === 'open' ? 'resolved' : 'open')
  }
  const composeVerb = canComment ? (
    <SectionAction
      key="compose"
      label={root ? 'Reply to this discussion' : 'Start the discussion'}
      icon={<MessageSquarePlus size={14} />}
      onClick={() => { if (!threadHeld) setComposing((v) => !v) }}
      expanded={composing}
      disabled={threadHeld}
      disabledReason="Wait for this discussion action to be confirmed"
    />
  ) : null
  const resolveVerb =
    root && root.canResolve === true ? (
      <SectionAction
        key="resolve"
        label={root.state === 'open' ? 'Resolve this discussion' : 'Reopen this discussion'}
        icon={root.state === 'open' ? <CheckCircle2 size={14} /> : <MessageSquare size={14} />}
        onClick={flip}
        disabled={threadHeld}
        disabledReason="Wait for this discussion action to be confirmed"
      />
    ) : null
  const verbs = [...threadFoldVerbs(fold), composeVerb, resolveVerb].filter(Boolean)
  return (
    <FoldSection
      title="Discussion"
      heldOpen={threadHeld}
      summary={root === null ? 'No discussion yet' : countLabel(root.posts.length, 'post')}
      // Undefined, not an empty fragment: a view-tier reader on an unfoldable,
      // unresolvable thread has no verbs, and the header must render no cluster
      // for them.
      //
      // The fold pair comes FIRST — before compose and resolve — because it is
      // the one pair whose usefulness scales with the thread. On the long thread
      // where you actually reach for it, the cluster is the only thing on screen
      // that is not a post, and the act you want should not be at the end of it.
      actions={
        verbs.length > 0 ? verbs : undefined
      }
    >
      {root === null ? (
        // Names the verb, like Open work's empty state — with the form now
        // behind the header, the empty section is where its act is learned.
        <p className="text-[12px] text-ink-faint">
          {canComment
            ? `Nothing discussed yet. Start the discussion — the first post opens this ${subject.kind}’s public thread.`
            : `No discussion yet — the first post opens this ${subject.kind}’s public thread.`}
        </p>
      ) : (
        <div className="space-y-3">
          {root.state === 'resolved' && (
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">
              Resolved — the thread stays open for aftermath.
            </p>
          )}
          <DiscussionPostList
            fold={fold}
            onReact={react}
            deletion={{ discussionId: root.id, anchor: subject }}
            onReport={(pid) => reportDiscussionPost(root.id, pid)}
            onOpenPerson={(n) => rel.openOwner(n)}
            replyComposer={
              canComment ?
                (parent, done) => (
                  <AnchorThreadComposer
                    subject={subject}
                    thread={root}
                    replyTo={parent.id}
                    placeholder={`@${parent.author}`}
                    ariaLabel="Reply to this post"
                    autoFocus
                    onPosted={done}
                    onCancel={done}
                    onHeldChange={setPostingHeld}
                  />
                )
              : undefined
            }
          />
        </div>
      )}
      {composing && (
        <div className="mt-3">
          <RootThreadComposer
            subject={subject}
            root={root}
            autoFocus
            onPosted={() => setComposing(false)}
            onCancel={() => setComposing(false)}
            onHeldChange={setPostingHeld}
          />
        </div>
      )}
    </FoldSection>
  )
}

/* ─────────────────────────── The Commons (social S4) ─────────────────────── */

/** The root-thread composer is the shared `AnchorThreadComposer` with no locus
 *  — one component for every projection of a thread (the entity panel, the feed
 *  card, the discussion's own page, the conversation's turn gutter). */
const RootThreadComposer = ({
  subject,
  root,
  placeholder,
  ariaLabel,
  autoFocus,
  onPosted,
  onCancel,
  onHeldChange,
}: {
  subject: SocialEntityRef
  root: Discussion | null
  placeholder?: string
  /** A FEED of these exists — one composer per card — so a card names its own
   *  rather than letting every one of them announce "post to this principal's
   *  discussion" in the same words. */
  ariaLabel?: string
  /** Set by a DISCLOSED composer — the entity panel's, opened from the section
   *  header's verb, and the feed card's, opened by Reply: the caret lands where
   *  the verb promised. */
  autoFocus?: boolean
  onPosted?: () => void
  onCancel?: () => void
  onHeldChange?: (held: boolean) => void
}) => {
  // Capability shapes affordances: a `view`-tier reader reads the thread and
  // may not post to it, so they get no composer rather than a refusal.
  const canComment = useCanComment(subject, root)
  if (!canComment) return null
  return (
    <AnchorThreadComposer
      subject={subject}
      thread={root}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      autoFocus={autoFocus}
      onPosted={onPosted}
      onCancel={onCancel}
      onHeldChange={onHeldChange}
    />
  )
}

/** Record that this pane OPENED a subject's page — the ledger behind the
 *  Commons' "Recently viewed" lens (S4). One hook, so every entity page joins
 *  the same way and none of them knows a URL. Fires once per subject: an
 *  effect keyed on (kind, id), not on every render.
 *
 *  Deliberately NOT wired to conversations: a session you are inside is your
 *  own namespace, not something you browsed, and the Sessions resource is
 *  already that history. The lens complements it rather than repeating it. */
function useRecordView(kind: SocialEntityRef['kind'], id: string | undefined): void {
  useEffect(() => {
    if (id) void recordView({ kind, id })
  }, [kind, id])
}

function StatusPill({ tone, label }: { tone: 'ok' | 'warn' | 'bad' | 'neutral'; label: string }) {
  const dot =
    tone === 'ok'
      ? 'bg-ok'
      : tone === 'warn'
        ? 'bg-warn'
        : tone === 'bad'
          ? 'bg-danger'
          : 'bg-line-strong'
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-[11px] font-medium text-ink-soft">
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  )
}

/** Containment for an independent metric tile. Ordinary resource summaries use
 *  SynopsisRow instead; a box is reserved for a payload whose boundary conveys
 *  meaning, such as one independently comparable health measurement. */
function MetricTile({ children }: { children: ReactNode }) {
  return <div className={`${QUIET_CARD_CLASS} border-line p-4`}>{children}</div>
}

/** Hover-revealed edit / delete actions on a management row — the same idiom as the
 *  Contexts rows. Shared so every hub row exposes the same cue. */
function CardActions({
  onEdit,
  onDelete,
  disabled = false,
  disabledReason,
}: {
  onEdit?: () => void
  onDelete?: () => void
  disabled?: boolean
  disabledReason?: string
}) {
  return (
    <div className={`flex shrink-0 items-center gap-1 focus-within:opacity-100 ${HOVER_REVEAL}`}>
      {onEdit && (
        <button
          onClick={onEdit}
          disabled={disabled}
          title={disabled ? disabledReason : 'Edit'}
          aria-label="Edit"
          className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Pencil size={14} />
        </button>
      )}
      {onDelete && (
        <button
          onClick={onDelete}
          disabled={disabled}
          title={disabled ? disabledReason : 'Delete'}
          aria-label="Delete"
          className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-removed-bg hover:text-removed disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 size={14} />
        </button>
      )}
    </div>
  )
}

/* ─────────────────────────── Scheduled ───────────────────────────
   A scheduled task is a recurring agentic workflow: on a cadence Claude runs an
   ordered sequence of tool-bearing steps and delivers the result. The list drills
   into a detail page whose hero is the workflow rail — and selecting a past run
   re-lights that rail to show exactly how far the run got. */

/** Per-tool glyph for step chips, the row mini-pipeline, and delivery nodes.
 *  connectorIconFor only knows Github/Plug/Server, so scheduled tools carry their
 *  own (brand-ish) lucide marks; an unknown id falls back to a plug. */
const STEP_TOOL_ICON: Record<string, LucideIcon> = {
  web: Globe,
  claude: Sparkles,
  session: MessageSquare,
  linear: SquareKanban,
  slack: MessageSquare,
  github: Github,
  gmail: Mail,
  gdrive: FileText,
  notion: FileText,
  amplitude: BarChart3,
  sentry: Bug,
}

function stepToolIcon(id: string): LucideIcon {
  return STEP_TOOL_ICON[id] ?? Plug
}

/** Chip tint + text color for a step tool's tone. connector/mcp/repo/workspace use
 *  the shared capability palette; 'web' (a built-in tool) and 'claude' (a pure
 *  reasoning step) read neutral so the rail never has a colorless hole. */
function toneChip(tone: StepToolTone): { tint: string; color: string } {
  if (tone === 'claude') return { tint: 'bg-panel-2', color: 'text-accent' }
  if (tone === 'web') return { tint: 'bg-panel-2', color: 'text-ink-soft' }
  return CHIP_TONES[tone as ChipTone]
}

/** A bare tool icon, tinted by tone. */
function ToolGlyph({ tool, size = 16 }: { tool: StepTool; size?: number }) {
  const Icon = stepToolIcon(tool.id)
  return <Icon size={size} className={toneChip(tool.tone).color} />
}

/** A small rounded tool node for the row mini-pipeline. */
function PipeNode({ tool }: { tool: StepTool }) {
  return (
    <span className="flex h-5 w-5 items-center justify-center rounded bg-panel-2">
      <ToolGlyph tool={tool} size={12} />
    </span>
  )
}

/** The full step chip — icon + label, with an amber dot when the tool needs auth. */
function ToolChip({ tool }: { tool: StepTool }) {
  const { tint, color } = toneChip(tool.tone)
  const Icon = stepToolIcon(tool.id)
  return (
    <span className={`inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium ${tint} ${color}`}>
      <Icon size={11} />
      {tool.label}
      {tool.needsAuth && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-warn" />}
    </span>
  )
}

function ScheduleCreationFeedback({
  pendingTemplate,
  error,
}: {
  pendingTemplate: string | null
  error: string | null
}) {
  if (!pendingTemplate && !error) return null
  return (
    <div
      role="status"
      className={`mx-1 mb-2 rounded-md px-2 py-1.5 text-[11px] ${
        error ? 'bg-removed-bg text-removed' : 'bg-accent/10 text-accent'
      }`}
    >
      {pendingTemplate ? `Creating “${pendingTemplate}”… Keep this picker open until it is confirmed.` : error}
    </div>
  )
}

function NewScheduleRow({
  tpl,
  onAdd,
  disabled = false,
  busy = false,
}: {
  tpl: ScheduleTemplate
  onAdd: () => void
  disabled?: boolean
  busy?: boolean
}) {
  const lead = tpl.seed.steps[0]?.tool
  const blank = tpl.category === 'Start from scratch'
  return (
    <button
      onClick={onAdd}
      disabled={disabled}
      aria-label={tpl.name}
      className="group mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-ink-soft">
        {blank ? <Sparkles size={15} className="text-accent" /> : lead ? <ToolGlyph tool={lead} size={15} /> : <Clock size={15} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink">{tpl.name}</span>
        <span className="block truncate text-[11px] text-ink-faint">{tpl.preview}</span>
      </span>
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-faint transition group-hover:bg-accent-solid group-hover:text-on-solid">
        {busy ? <Spinner size={13} /> : <Plus size={14} />}
      </span>
    </button>
  )
}

/* ───────────────────────── shared bits ───────────────────────── */

function SearchBox({
  value,
  onChange,
  placeholder,
  mirrorsRailFor,
  inline = false,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  mirrorsRailFor?: SectionId
  inline?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  useCompositeCommand(mirrorsRailFor, 'focus-search', () => input.current?.focus())
  return (
    <div
      className={`${
        inline ? 'h-9 px-3' : 'mb-5 px-3.5 py-2.5'
      } flex items-center gap-2 rounded-md border border-line bg-surface transition focus-within:border-co`}
    >
      <Search size={15} className="shrink-0 text-ink-faint" />
      <input
        ref={input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-faint"
      />
    </div>
  )
}

/** A section with nothing in it — one quiet line, not a frame.
 *
 *  It was a dashed 12px-radius box with 48px of vertical padding, which made an
 *  EMPTY section the loudest thing on a page: a bigger, more decorated shape
 *  than the full sections around it, drawn to say that nothing is there. That
 *  inverts the whole point of the pass that removed the list boxes — and it was
 *  the more expensive of the two, at 39 call sites against 17.
 *
 *  Left-aligned rather than centred, because centring only reads as deliberate
 *  inside a box: with the frame gone, a centred line floats in the column with
 *  nothing explaining its position. Aligned to the column edge it sits exactly
 *  where the section's first row would have been, which is what it stands in
 *  for. */
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="py-1.5 text-[13px] text-ink-faint">
      {children}
    </div>
  )
}

/** A PAGE with nothing on it — a different role, and it kept its presence.
 *
 *  Found by asking where `<Empty>` actually renders: ten of its call sites are
 *  not a section's empty row but the page's whole content — "this work item no
 *  longer exists", "this console is for instance maintainers", the Commons feed
 *  with no posts. Collapsing those to a left-aligned line put a stray sentence
 *  under a heading on an otherwise blank screen, which reads as a rendering bug
 *  rather than as an answer.
 *
 *  So the two forms split, because they are two roles (form follows function):
 *  a section's empty state stands in for a ROW and belongs where that row would
 *  be; a page's empty state stands in for the PAGE and has to occupy it. Both
 *  lost the dashed frame — that was the noise, and neither role needs it. What
 *  a page keeps is the space and the centring, which only ever read as
 *  deliberate because something was holding them. */
function DispatchStatus({ status }: { status: DispatchRun['status'] }) {
  if (status === 'running')
    return <Spinner size={17} className="mt-0.5 shrink-0 text-accent" />
  if (status === 'failed') return <AlertCircle size={17} className="mt-0.5 shrink-0 text-danger" />
  return <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-ok" />
}

function Toggle({
  on,
  onToggle,
  ariaLabel,
  disabled = false,
}: {
  on: boolean
  onToggle: () => void
  ariaLabel?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      // A switch, announced as one: role + checked state so a screen reader says
      // "‹name›, switch, on/off" instead of an unnamed, stateless button (WCAG 4.1.2).
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      onClick={onToggle}
      disabled={disabled}
      className={`relative h-5 w-9 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'bg-accent' : 'bg-line-strong'}`}
      title={disabled ? ROUTINE_MUTATION_WAIT : on ? 'Enabled' : 'Disabled'}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-surface ring-1 ring-line-strong transition-all ${
          on ? 'left-[18px]' : 'left-0.5'
        }`}
      />
    </button>
  )
}

function Card({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <FoldSection title={title} summary={desc} persist={false}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* The label keeps a readable basis; a control that can't fit beside it
            wraps below instead of squeezing the text one word per line. */}
        <p className="min-w-0 flex-1 basis-56 text-[12px] text-ink-faint">{desc}</p>
        <div className="shrink-0">{children}</div>
      </div>
    </FoldSection>
  )
}

export type { ThreadFold }
export { SectionShellContext, useSectionShell, providerMarkKind, ProviderMark, DeferredVisualSection, BridgeProvenanceDoor, useContextDoor, renderCommentBody, cardActClass, WatchToggle, leaseLabel, NO_POSTS, useThreadFold, threadFoldVerbs, ThreadFoldControls, DiscussionPostList, DiscussionsPanel, RootThreadComposer, useRecordView, StatusPill, MetricTile, CardActions, stepToolIcon, toneChip, ToolGlyph, PipeNode, ToolChip, ScheduleCreationFeedback, NewScheduleRow, SearchBox, Empty, DispatchStatus, Toggle, Card }
