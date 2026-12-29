/** ── Store Kernel: shared state containers, cloned seeds, tenancy walls & persistence ── */
import type { Store } from './index.ts'
import { ImageAssetRegistry, rehydrateImageAssets } from '../imageAssets.ts'
import { providerModelChoices } from '../../contract/providers.ts'
import { effortLevelsFor } from '../../contract/modelEffort.ts'
import { isReplyOutputTokens, resolveReplyOutputTokens } from '../../contract/providerReplyLimits.ts'
import { contributionRuntimeMode, contributionReviewVersion } from '../contributionRuntime.ts'
import { automationRuntimeMode, requireAutomationFixture } from '../automationRuntime.ts'
import { dispatchPrompt, parseRealDispatchInput, type RealDispatchInput, type DispatchBinding } from '../../contract/dispatchExecution.ts'
import { parseProjectWorkDraftInput, type ProjectWorkDraftInput, type ProjectWorkDraftSource } from '../../contract/projectWorkDraft.ts'
import { projectWorkDraftPrompt } from '../projectWorkDraft.ts'
import { prepareProjectWorkMcpDraft } from '../projectWorkMcpDraft.ts'
import type { ProjectWorkMcpDraftPreview } from '../../contract/projectWorkMcpDraft.ts'
import { computeProjectWorkResolution } from '../projectWorkResolution.ts'
import { isLinkableProjectWorkItem } from '../projectWorkPersistence.ts'
import { dispatchSessionId } from '../dispatchIdentity.ts'
import { normalizedEnvelopeProposalLines, envelopeProposalLinesMatch, prepareContributionMcpLines, currentContributionMcpLine, type StoredContributionEnvelopeLine } from '../contributionEnvelope.ts'
import { createContributionEffectAttempt, settleContributionEffectAttempt, interruptContributionEffectAttempt, publicContributionEffectRun, contributionEffectConsumesSlot, CONTRIBUTION_EFFECT_ATTEMPT_MAX } from '../contributionEffectState.ts'
import { contributionMcpProposalOwner } from '../contributionMcpAuthority.ts'
import { executeBoundMcpCall, type McpBoundExecutionOutcome } from '../mcpBoundExecution.ts'
import { RoutineMcpRegistry, validateRoutineMcpRegistryJoins } from '../routineMcpRegistry.ts'
import { CommissionMcpRegistry, commissionMcpClaimActive, emptyCommissionMcpRegistry } from '../commissionMcpRegistry.ts'
import { PartnerRegistry, PartnerRegistryError } from '../taskPartners/registry.ts'
import { PartnerWorkService } from '../taskPartners/taskWork.ts'
import { deploymentAudience, verifyOfflineStatement } from '../taskPartners/deployment.ts'
import { partnerOrigins } from '../taskPartners/publicHttp.ts'
import { demoPartnerAudience, demoPartnerConfiguration } from '../taskPartners/demoConfiguration.ts'
import { createDemoPartnerBootstrap } from '../data/taskPartnerDemo.ts'
import { storageFilePath } from '../persistence/backup.ts'
import { commissionMcpClaimId } from '../commissionMcpClaim.ts'
import { CommissionMcpExecution } from '../commissionMcpExecution.ts'
import { commissionMcpLegacyDispatchBlocked, type CommissionMcpQueueCandidate } from '../commissionMcpRunner.ts'
import { validateCommissionMcpRegistryJoins } from '../commissionMcpAuthority.ts'
import { CommissionMcpHost, type CommissionMcpLiveSource, type CommissionMcpModelSelection } from '../commissionMcpHost.ts'
import { commissionMcpReviewFacts } from '../commissionMcpReview.ts'
import { commissionMcpToolPermitted } from '../commissionMcpPolicy.ts'
import type { CommissionMcpReview, CommissionMcpDecisionRequest, CommissionMcpDecisionResponse } from '../../contract/commissionMcpApi.ts'
import { RoutineMcpPolicyError, routineMcpCallPermitted, routineMcpJsonText, routineMcpPermissionOwner } from '../routineMcpPolicy.ts'
import { reserveRoutineMcpCall, settleRoutineMcpCall, interruptRoutineMcpRun, publicRoutineMcpReceipt, routineMcpReceiptNeedsReview } from '../routineMcpState.ts'
import { mcpRuntimeCapabilities } from '../mcpRuntime.ts'
import { mcpToolSchemaHash } from '../mcpToolAdmission.ts'
import { parseMcpActivityAuthorities, validateMcpActivityAuthorities, type McpActivityAuthority } from '../mcpActivityAuthority.ts'
import { AgentOwnershipRegistry, type AgentOwnership } from '../agentOwnership.ts'
import { ProxyRequestRegistry } from '../proxyRequestRegistry.ts'
import { ProxyRequestHost } from '../proxyRequestHost.ts'
import { ProxyRequestExecution } from '../proxyRequestExecution.ts'
import { ProxyArgumentExecution, type ProxyArgumentSource } from '../proxyArgumentExecution.ts'
import { ProxyReplyExecution, type ProxyReplySource } from '../proxyReplyExecution.ts'
import type { StoredProxyRequest } from '../proxyRequestState.ts'
import { prepareAgentRequestArguments } from '../proxyArgumentPreparation.ts'
import { prepareAgentRequestReply } from '../proxyReplyPreparation.ts'
import type { AgentRequestArgumentDraftBinding, AgentRequestDraftModel } from '../../contract/agentRequests.ts'
import type { AgentRequestReview, AgentRequestReplyReview, AgentRequestReplyDraftBinding } from '../../contract/agentRequests.ts'
import type { ProxyActor } from '../proxyRequestState.ts'
import { agentPerson } from '../agentPerson.ts'
import { parseMcpInputFlows, validateMcpInputFlows, mcpInputFlowKey, mcpInputBindingHash, mcpInputCommandHash, hasMcpInputFlowCapacity, MCP_INPUT_MAX_ROUNDS, MCP_INPUT_MAX_FLOWS, MCP_INPUT_TTL_MS, type McpInputFlow } from '../mcpInputState.ts'
import { parseMcpFormInputRequired, parseMcpFormResponses, type McpFormInputRequired } from '../mcpElicitation.ts'
import { parseMcpInputCommand } from '../mcpInputCommand.ts'
import type { McpInputReceipt, McpInputReviewState } from '../../contract/mcpInput.ts'
import type { McpBoundFormContinuation } from '../mcpBoundExecution.ts'
import type { RoutineMcpReview, RoutineMcpDecisionRequest, RoutineMcpDecisionResponse } from '../../contract/routineMcpApi.ts'
import type { RoutineMcpCallReceipt } from '../../contract/routineMcp.ts'
import type { McpBoundToolCall } from '../../contract/mcpExecution.ts'
import type { RoutineMcpRuntime } from '../model/connectorTools.ts'
import { publicReviewRun, reviewChangesetHash, sameReviewerBinding, validReviewerBinding, type StoredContributionReview } from '../contributionReviewState.ts'
import { MAX_CONTRIBUTION_REVIEWS, type ContributionReviewerBinding } from '../../contract/contributionReview.ts'
import { ContributionReviewGenerationError } from '../contributionReviewResult.ts'
import { MAX_DELEGATED_JUDGMENTS, type DelegatedJudgmentRequest } from '../../contract/delegatedJudgment.ts'
import { judgmentContextHash, publicJudgmentRun, sameJudgmentRequest, validJudgmentRequest, type StoredDelegatedJudgment } from '../delegatedJudgmentState.ts'
import { DelegatedJudgmentGenerationError, type DelegatedJudgmentInput } from '../delegatedJudgmentResult.ts'
import { delegationPolicyPatch, delegationVersions, sameDelegationPolicy, validDelegationExpiry } from '../delegationPolicy.ts'
import { MAX_DELEGATION_POLICY_CHARS, MAX_DELEGATION_VERSIONS, type PatchDelegationRequest } from '../../contract/delegations.ts'
import { UsageRecordingError } from '../modelUsage.ts'
import { parseArtifactMetadataEntries } from '../artifactMetadata.ts'
import { parseArtifactLifecycleEntries } from '../artifactLifecycle.ts'
import { nextArtifactLifecycle, type ArtifactLifecycle, type TrashedArtifact } from '../../contract/artifactLifecycle.ts'
import { parseScheduleStanding, pruneOrphanScheduleStanding, scheduleApprovalKeyMatches, scheduleStandingFailure } from '../scheduleStanding.ts'
import { parseScheduledArtifactSpec, type ScheduledArtifactSpec } from '../../contract/scheduledArtifact.ts'
import { sheetXlsx } from '../artifactXlsx.ts'
import { documentDocx, hasWordText } from '../artifactDocx.ts'
import { slidesPptx } from '../artifactPptx.ts'
import { hasPowerPointText } from '../artifactPptxLayout.ts'
import { authoredArtifact, type AuthoredArtifact } from '../../contract/artifactAuthoring.ts'
import { parseEditableArtifactBody } from '../../contract/artifactEditing.ts'
import { isSpreadsheetContent } from '../../contract/workbook.ts'
import { artifactBodyExcerpt } from '../../contract/artifactExcerpt.ts'
import { normalizeArtifactName, projectArtifactMetadata, type ArtifactMetadata } from '../../contract/artifactMetadata.ts'
import { isArtifactCreationId, type CreateArtifactRequest, type CreateArtifactResponse } from '../../contract/artifactCreation.ts'
import { isProviderCreationId } from '../providerCreationIdentity.ts'
import { imageAssetRef, imageAssetRefMatches, type ImageAssetRef } from '../../contract/imageAssets.ts'
import type { ImageSnapshot } from '../../contract/imageInput.ts'
import { parseImageAssetUpload, type ImageOriginalDownload } from '../../contract/imageOriginal.ts'
import type {
  A2aPeer,
  AnchorLocus,
  Artifact,
  ArtifactContent,
  ArtifactContentLibrary,
  ArtifactItem,
  ArtifactKind,
  Capabilities,
  Connector,
  ConnectorDetail,
  ContextStatus,
  ContextTypeId,
  CreateProjectRequest,
  CreateProjectResponse,
  CreateGrantRequest,
  DiffLine,
  Discussion,
  DispatchRun,
  CommonsLikeState,
  NotificationReadState,
  CommonsItem,
  Grant,
  OpenDiscussionRequest,
  OpenProposalRequest,
  SocialProposal,
  Message,
  Project,
  RecentsSnapshot,
  RedeemGrantResponse,
  RelationGraph,
  RelationOp,
  ResolveMessageRelationResponse,
  RunSessionEntry,
  SavedContext,
  SavedContextsSnapshot,
  SchedulePatch,
  ScheduledRun,
  ScheduledTask,
  ScheduleTemplate,
  ServerEvent,
  Session,
  SessionContext,
  SessionContextOperation,
  SessionContextState,
  SessionMetadataPatch,
  SessionPreferences,
  SessionWorkspace,
  ShareTier,
  SocialEntityRef,
  SocialEntityKind,
  ToolActivity,
  ToolActivityDecisionEligibility,
  McpToolResult,
  ModelPreferences,
  UsageSnapshot,
  ViewerModelPreferences,
} from '../../contract/index.ts'
import { createHash, randomUUID } from 'node:crypto'
import {
  type ArtifactHistoryPage,
  type ArtifactHistoryVersion,
  type ArtifactHistoryVersionMetadata,
  type ArtifactHistoryVersionResult,
  historyBodyWithoutRevision,
} from '../../contract/artifactHistory.ts'
import { prepareArtifactHistoryAppend, type StoredArtifactHistoryRestoreReceipt } from '../artifactHistory.ts'
import { searchArtifactVersions } from '../artifactVersionSearch.ts'
import { findArtifactBodySearchMatch } from '../artifactBodySearch.ts'
import { identifyDocumentBody } from '../documentIdentity.ts'
import { literalSearchSnippet } from '../../contract/literalSearch.ts'
import { MAX_ARTIFACT_VERSION_SEARCH_QUERY_CHARS, MAX_SEARCH_QUERY_CHARS } from '../../contract/search.ts'
import { firstConversationMessageMatch } from '../../contract/conversationSearch.ts'
import type { ArtifactDeletionPreview, ArtifactDeletionRequest, ArtifactDeletionResult } from '../../contract/artifactDeletion.ts'
import { parseArtifactRetirements, type ArtifactRetirement, type StoredArtifactDeletionReceipt } from '../artifactDeletion.ts'
import { isServedTextSnapshot, type ServedTextSnapshot, type RefreshServedAttachmentRequest } from '../../contract/servedTextSnapshot.ts'
import { isServedImageSnapshot, type ServedImageSnapshot } from '../../contract/servedImageSnapshot.ts'
import { isServedFolderSnapshot, type ServedFolderSnapshot, type ServedFolderScope } from '../../contract/servedFolderSnapshot.ts'
import { isLocalFolderRefreshRequest, type LocalFolderCapture, type LocalFolderRefreshRequest } from '../../contract/localFolderCapture.ts'
import { isLocalGitRefreshRequest, type LocalGitCapture, type LocalGitRefreshRequest } from '../../contract/localGitCapture.ts'
import { validWorkspaceFolders, workspaceFolders, replaceLocalFolderSnapshot, replaceLocalGitSnapshot, replaceServedFolderSnapshot } from '../../contract/workspaceFolders.ts'
import {
  applyGraphOp,
  artifactFromDraft,
  artifactMatchesSave,
  documentMarkdown,
  connectorsFor,
  describeCadence,
  discussionTitle,
  emptyGraph,
  opKey,
  projectContextSelectorIsAmbiguous,
  isProjectContextSource,
  recentEntries,
  runPrompt,
  runRecap,
  runSessionId,
  nextCadenceFireAt,
  nextRunLabel,
  parseCadence,
  seedGraph,
  FOLLOW_ROSTER_CAP,
  MAX_GRANT_NOTE_CHARS,
  canonicalGrantNote,
  PROPOSABLE_SCHEDULE_FIELDS,
  SHARE_TIERS,
  tierPermits,
  tierRank,
  validTimeZone,
} from '../../contract/index.ts'
import { SESSIONS as RAW_SEED_SESSIONS } from '../data/sessions.ts'
import { DISPATCH_RUNS as RAW_SEED_DISPATCH, SCHEDULE_TEMPLATES as RAW_SCHEDULE_TEMPLATES, PROJECTS as RAW_SEED_PROJECTS, ALL_ARTIFACTS as RAW_SEED_ARTIFACTS, SCHEDULED_TASKS as RAW_SEED_SCHEDULES } from '../data/cowork.ts'
import {
  DEFAULT_RECENT_IDS,
  GITHUB_REPO_OPTIONS,
  LOCAL_REPO_OPTIONS,
} from '../data/contextOptions.ts'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { fsReader, type FsReader } from '../fs.ts'
import { attachmentImageRef, attachmentSnapshotId, attachmentText, isAttachmentInput, planAttachmentInput, workspaceInputAttachments } from '../../contract/attachmentInput.ts'
import { buildDiscussionSnapshot, discussionIdFromContextId } from '../../contract/discussionSnapshot.ts'
import { artifactIdFromContextId, buildArtifactSnapshot } from '../../contract/artifactSnapshot.ts'
import type {
  Bridge,
  BridgeCapability,
  BridgeDaemonPollRequest,
  BridgeDaemonPollResponse,
  BridgeDaemonReplyRequest,
  BridgeSecretRecovery,
  CapabilityEffect,
  CreateBridgeRequest,
  CreatedBridgeResponse,
  FsCatalog,
  FsFileContent,
  FsFolderContents,
  FsSource,
  Identity,
  RotatedBridgeSecretResponse,
  UpdateBridgeRequest,
} from '../../contract/index.ts'
import { fsRecentKey, parseBridgeFsSourceId, parseFsRecentKey, docBlockText, MAX_ARTIFACT_BLOCK_CHARS, sheetCellSource, withDocBlockText } from '../../contract/index.ts'
import { resolveIdentity, ANONYMOUS_IDENTITY, LOCAL_IDENTITY } from '../identity.ts'
import { nonNegativeIntEnv } from '../env.ts'
import { SAVED_CONTEXTS as RAW_SAVED_CONTEXTS, CONNECTED_CONNECTOR_IDS, CONNECTED_MCP_IDS } from '../data/savedContexts.ts'
import { connectorDetail } from '../data/connectorDetails.ts'
import { ARTIFACT_CONTENT } from '../data/artifactContent.ts'
import { estimateTokens, mintBudget } from '../usage.ts'
import { UsageRegistry, type TurnUsageReservationHandle } from '../usageRegistry.ts'
import { providerUsage } from '../providerUsage.ts'
import { mintAuthority } from '../authority.ts'
import { CapabilityUnavailableError, ConflictError, NotFoundError, ValidationError } from '../conflict.ts'
import { LimitError } from '../limit.ts'
import { scopeMatches } from '../bridgeScopes.ts'
import { isEndpointProtocol, MAX_DISCUSSION_POSTS, MENTION_MAX_NAME_LEN } from '../../contract/index.ts'
import { contextBreakdown, intersectAuthority, authorityAdmits, projectAdmittedAuthority, unrestricted, isProjectEffectMonotonic, rolePermits, roleRank, PROJECT_ROLES, OPEN_WORK_FIELD_MAX, WORK_ITEM_COMMENT_MAX, CONTRIBUTION_FIELD_MAX as MAX_CONTRIBUTION_FIELD_CHARS, CHANGE_ENTRY_KINDS, DELEGATED_ACT_KINDS, ESCALATION_TRIGGERS, clampAuthority, clampBudget, probeScore, SEARCH_GROUP_CAP, SEARCH_PAGE_SIZE, NOTIFICATION_CAP } from '../../contract/index.ts'
import type { Agent, AgentChangeProposal, AgentConfigurationPatch, AgentDirectoryEntry, AgentPublicFork, AgentResolvedItem, AppNotification, AuditEntry, ProposalCheck, Authority, Budget, CapabilityType, Commission, CommissionConfigurationPatch, CreateAgentRequest, ModelInfo, ModelProvider, ProviderDefinitionPatch, MyWork, MyWorkItem, MyWorkProposal, OpenSubGoal, Contribution, OpenContributionRequest, Delegation, CreateDelegationRequest, OwnerActivity, FollowRow, OwnerFollowFace, OwnerProfile, PostOpenSubGoalRequest, PrincipalRef, ProjectAction, ProjectDirectoryEntry, ProjectEffectResult, ProjectEffectType, ProjectRole, ProjectSubGoal, PromptProbeResult, ProposeAgentChangeRequest, ProxyRequest, ProxyResult, Reservation, SearchGroup, SearchHit, SearchPage, SearchResponse, SystemPromptDefinitionFields, SystemPromptDefinitionPatch, SystemPromptEntry, WatchState, WorkItemComment } from '../../contract/index.ts'
import { DEFAULT_PROVIDER, DEFAULT_PROVIDER_CONFIG, SEED_PROVIDERS, SEED_PROVIDER_CONFIGS, ProviderProbeError, validApiKeyEnv, type ProviderConfig } from '../data/providers.ts'
import { endpointExecution } from '../model/endpointExecution.ts'
import { SYSTEM_PROMPTS, SP_DEFAULT_ID, DEFAULT_SYSTEM_PROMPT_BODY } from '../data/prompts.ts'
import { SEED_COMMISSIONS } from '../data/commissions.ts'
import { baseToolDefinitions } from '../model/tools.ts'
import { registerBridgeConnectorDetailResolver, shortToolName } from '../model/connectorTools.ts'
import { connectorRuntimeMode, registerBridgeConnectorExecutor } from '../connectorRuntime.ts'
import {
  BRIDGE_DAEMON_BASE_URL_PREFIX,
  registerBridgeModelTransport,
  synthesizeBridgeModelResponse,
  systemPrompt,
  resolvedModelId,
  generateContributionReview,
  generateDelegatedJudgment,
  generateCommissionMcpArguments,
  generateAgentRequestArguments,
  generateAgentRequestReply,
} from '../generate.ts'
import { BridgeRegistry, BridgeRegistryError, type RegisterMachineBridgeInput } from '../bridgeRegistry.ts'
import { BridgeJournal } from '../bridgeJournal.ts'
import { CapabilityError, runCapability } from '../bridgeRuntime.ts'
import { RelayRuntime, hashRelaySecret, mintRelaySecret, relaySecretHint, sameSecretHash } from '../relay.ts'
import { ResourceGuardian, GuardianError } from '../guardian.ts'
import { DEMO_VPC_BRIDGE_SEED, LOCAL_BRIDGE_CLEAN_SEED, LOCAL_BRIDGE_SEED } from '../data/bridges.ts'
import { bridgeFs, daemonBridgeFs, type DaemonBridgeFs } from '../bridgeFs.ts'
import { DEFAULT_AGENT } from '../data/workers.ts'
import { EMPTY_WORKSPACE, workspaceFromSeed } from '../workspace.ts'
import { PersistenceWriteError, STORE_VERSION, loadState, saveState, type PersistedState, type StoredNotification, type StoredAgentProposal, type StoredA2aPeer, type StoredOpenSubGoal, type StoredWorkItemComment, type StoredContribution, type StoredContributionEvent, type StoredDelegation, type StoredDelegationRetirement, type StoredGrant, type StoredDiscussion, type StoredDiscussionPost, type StoredSocialProposal } from '../persistence/persist.ts'
import { eventlog } from '../eventlog.ts'
import { accounts } from '../accounts.ts'
import { orgInviteAddressAudience } from '../orgInviteCreationIdentity.ts'
import { resolveInitialWorld, type InitialWorld } from '../initialWorld.ts'
import {
  isDraftSessionCreationId,
  isForkSessionCreationId,
  isSessionCreationId,
} from '../sessionCreationIdentity.ts'
import { isAgentCreationId } from '../agentCreationIdentity.ts'
import { isAgentProposalCreationId } from '../agentProposalCreationIdentity.ts'
import { isAgentProposalCommentCreationId } from '../agentProposalCommentCreationIdentity.ts'
import { isAgentProposalVerdictId } from '../agentProposalVerdictIdentity.ts'
import { isToolActivityDecisionId } from '../toolActivityDecisionIdentity.ts'
import { isRelationActionDecisionId } from '../relationActionDecisionIdentity.ts'
import { isSessionCompactionId } from '../sessionCompactionIdentity.ts'
import { isDelegationCreationId } from '../delegationCreationIdentity.ts'
import { isDelegationRevocationId } from '../delegationRevocationIdentity.ts'
import { isOpenWorkCreationId } from '../openWorkCreationIdentity.ts'
import { isWorkItemCommentCreationId } from '../workItemCommentCreationIdentity.ts'
import { isWorkItemRetractionId } from '../workItemRetractionIdentity.ts'
import { isContributionLandingId } from '../contributionLandingIdentity.ts'
import { isContributionEffectExecutionId } from '../contributionEffectExecutionIdentity.ts'
import { isContributionCrystallizationId } from '../contributionCrystallizationIdentity.ts'
import { isContributionEnvelopeApprovalId } from '../contributionEnvelopeApprovalIdentity.ts'
import { isContributionEnvelopeProposalId } from '../contributionEnvelopeProposalIdentity.ts'
import { isContributionCommentCreationId } from '../contributionCommentCreationIdentity.ts'
import { isContributionReviewId } from '../contributionReviewIdentity.ts'
import { isContributionReviewRequirementId } from '../contributionReviewRequirementIdentity.ts'
import { isDelegatedJudgmentId } from '../delegatedJudgmentIdentity.ts'
import { createContextRegistry } from '../contextRegistry.ts'
import { buildContextCatalog } from '../contextCatalog.ts'
import {
  createMcpConnectionRegistry,
  McpConnectionError,
  type McpConnectionSetup,
  type PrivateMcpConnection,
  type McpInspectionOperation,
} from '../mcpConnections.ts'
import { isExternalMcpId, type McpConnectionView } from '../../contract/mcpConnections.ts'
import { parseMcpToolResult } from '../mcpToolResult.ts'
import { MCP_MODERN_VERSION } from '../mcpProtocol.ts'
import { messageHistoryText } from '../toolActivityHistory.ts'
import {
  getSessionPreferences as viewerSessionPreferences,
  persistedSessionPreferences,
  pruneSessionPreferences,
  rehydrateSessionPreferences,
  removeSessionPreferences,
  setSessionPreferences as writeSessionPreferences,
} from '../sessionPreferences.ts'
import {
  getModelPreferences as viewerModelPreferences,
  persistedModelPreferences,
  rehydrateModelPreferences,
  setModelPreferences as writeModelPreferences,
} from '../modelPreferences.ts'

let _store!: Store
export function bindStore(s: Store): void {
  _store = s
}
export function getStore(): Store {
  return _store
}
export function self(receiver: unknown): Store {
  return receiver && typeof receiver === 'object' && 'epoch' in receiver ? (receiver as Store) : _store
}

// P2-1: Deep-cloned live copies of platform seed data so runtime mutations never corrupt server/data/*.ts constants.
export const SESSIONS: Session[] = structuredClone(RAW_SEED_SESSIONS)
export const PROJECTS: Project[] = structuredClone(RAW_SEED_PROJECTS)
export const ALL_ARTIFACTS: ArtifactItem[] = structuredClone(RAW_SEED_ARTIFACTS)
export const SCHEDULED_TASKS: readonly ScheduledTask[] = structuredClone(RAW_SEED_SCHEDULES)
export const DISPATCH_RUNS: readonly DispatchRun[] = structuredClone(RAW_SEED_DISPATCH)
export const SCHEDULE_TEMPLATES: ScheduleTemplate[] = structuredClone(RAW_SCHEDULE_TEMPLATES)
export const SAVED_CONTEXTS: SavedContext[] = structuredClone(RAW_SAVED_CONTEXTS)
export const schedules: ScheduledTask[] = structuredClone(RAW_SEED_SCHEDULES)

export const kernelState = {
  providerUsageEpoch: 0,
  worldMode: 'demo' as InitialWorld,
  graph: seedGraph(PROJECTS, ALL_ARTIFACTS, schedules) as RelationGraph,
  imageAssets: new ImageAssetRegistry(),
  scheduleExecutor: undefined as ScheduleExecutor | undefined,
  scheduleRunCanceller: undefined as ScheduleExecutor | undefined,
  mutationBatchDepth: 0,
  mutationBatchNeedsPersist: false,
  mutationBatchEvents: [] as ServerEvent[],
  persistEnabled: false,
  persistenceFault: null as PersistenceWriteError | null,
  draining: false,
  seq: {
    artifact: 0,
    run: 0,
    schedule: 0,
    dispatch: 0,
    audit: 0,
    openSubGoal: 0,
    contribution: 0,
    delegation: 0,
    grant: 0,
    discussion: 0,
    socialProposal: 0,
    notification: 0,
    a2aPeer: 0,
    session: 0,
    message: 0,
    workerAgent: 0,
    provider: 0,
    systemPrompt: 0,
    commission: 0,
  },
}

export type Listener = (e: ServerEvent, seq?: number) => void

export type PersistenceFaultListener = () => void

export interface SessionCompactionPlan {
  kind: 'ready'
  sessionId: string
  /** Exact active+archive base read before the asynchronous model call. */
  expectedState: string
  /** Prior summary (on re-compaction) plus newly compactable real turns. */
  sourceMessages: Message[]
  /** Only real turns newly leaving active context; synthetic summaries never archive. */
  archiveMessages: Message[]
}

export type SessionCompactionPreparation =
  | { kind: 'noop'; session: Session }
  | SessionCompactionPlan

export const EPOCH = `e${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`

export const COMPACTION_KEEP_RECENT = 4

export const MAX_COMPACTION_SUMMARY_CHARS = 16_000

export const MAX_MCP_EXECUTION_SUMMARY_CHARS = 4_000

export type McpExecutionSettlement = {
  status: 'done' | 'failed' | 'uncertain'
  summary: string
  result?: McpToolResult
}

export function isMcpExecutionSettlement(value: unknown): value is McpExecutionSettlement {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  if (candidate.status !== 'done' && candidate.status !== 'failed' && candidate.status !== 'uncertain') return false
  return typeof candidate.summary === 'string' && candidate.summary.trim().length > 0 &&
    candidate.summary.length <= MAX_MCP_EXECUTION_SUMMARY_CHARS
}

export function compactionState(session: Session): string {
  return JSON.stringify({ messages: session.messages ?? [], compactedMessages: session.compactedMessages ?? [] })
}

export type UnresolvedExternalMcpStatus = 'proposed' | 'running' | 'awaiting-input'

export function hasExternalMcpActivity(messages: readonly Message[], statuses: ReadonlySet<UnresolvedExternalMcpStatus>): boolean {
  return messages.some((message) => message.toolActivities?.some((activity) =>
    !!activity.mcp && isExternalMcpId(activity.connectorId) &&
    (activity.status === 'proposed' || activity.status === 'running' || activity.status === 'awaiting-input') && statuses.has(activity.status)))
}

export const pendingExternalMcp = new Set<UnresolvedExternalMcpStatus>(['proposed', 'running', 'awaiting-input'])

export const runningExternalMcp = new Set<UnresolvedExternalMcpStatus>(['running', 'awaiting-input'])

export const unresolvedMcpConflict = () => new ConflictError(
  'Resolve proposed MCP tool requests and finish or stop pending MCP input before changing this conversation history.',
)

export function sameLocalFolderCapture(left: LocalFolderCapture, right: LocalFolderCapture): boolean {
  return left.version === right.version && left.snapshotId === right.snapshotId && left.capturedAt === right.capturedAt &&
    left.connectionId === right.connectionId && left.files.length === right.files.length && left.files.every((file, index) => {
      const other = right.files[index]
      return file.name === other?.name && file.sizeBytes === other.sizeBytes &&
        file.snapshot.text === other?.snapshot.text && file.snapshot.omitted === other?.snapshot.omitted
    })
}

export function sameLocalGitCapture(left: LocalGitCapture, right: LocalGitCapture): boolean {
  return left.version === right.version && left.snapshotId === right.snapshotId && left.capturedAt === right.capturedAt &&
    left.connectionId === right.connectionId && left.files.length === right.files.length && left.files.every((file, index) => {
      const other = right.files[index]
      return file.path === other?.path && file.sizeBytes === other.sizeBytes &&
        file.snapshot.text === other?.snapshot.text && file.snapshot.omitted === other?.snapshot.omitted
    })
}

export const BACKEND_MODE: 'mock' | 'remote' = process.env.BACKEND === 'remote' ? 'remote' : 'mock'

export const NATIVE = BACKEND_MODE !== 'remote'

export const baseProjects = (): Project[] => kernelState.worldMode === 'demo' ? PROJECTS : []

export const baseArtifacts = (): ArtifactItem[] => kernelState.worldMode === 'demo' ? ALL_ARTIFACTS.filter((artifact) => !artifactIsRetired(artifact.id)) : []

export function defaultTenantId(): string {
  return resolveIdentity(BACKEND_MODE).tenant.id
}

export function seedVisibleTo(tenantId: string): boolean {
  return tenantId === defaultTenantId() || tenantId === 'tenant-acme'
}

export function unstampedBridgeVisibleTo(viewerTenantId?: string): boolean {
  if (!viewerTenantId) return true
  if (seedVisibleTo(viewerTenantId)) return true
  return process.env.AUTH_GATE !== 'require' && process.env.DEPLOYMENT_PROFILE !== 'web'
}

export function tenantReadsAs(callerTenant: string, owner: string): boolean {
  return owner === callerTenant || accounts.seatIn(callerTenant, owner) !== undefined
}

export function tenantWritesAs(callerTenant: string, owner: string): boolean {
  if (owner === callerTenant) return true
  const seat = accounts.seatIn(callerTenant, owner)
  return seat === 'owner' || seat === 'admin'
}

export function resolveWritableOwnerTenant(
  callerTenant: string,
  requestedOwner?: string,
): { kind: 'ok'; tenantId: string } | { kind: 'forbidden' } | { kind: 'not_found' } {
  if (requestedOwner === undefined) {
    return { kind: 'ok', tenantId: callerTenant }
  }
  if (!accounts.tenants.has(callerTenant)) {
    throw new ValidationError('ownerTenantId requires a registered account namespace.')
  }
  if (requestedOwner === callerTenant) {
    return { kind: 'ok', tenantId: callerTenant }
  }
  const seat = accounts.seatIn(callerTenant, requestedOwner)
  if (seat === undefined) return { kind: 'not_found' }
  if (seat === 'owner' || seat === 'admin') return { kind: 'ok', tenantId: requestedOwner }
  return { kind: 'forbidden' }
}

export function activeMcpActor(tenantId: string, actorUserId?: string): string | undefined {
  return actorUserId && accounts.identityFor(actorUserId, tenantId) ? actorUserId : undefined
}

export function mcpActivityOwner(session: Session, activity: ToolActivity): string | undefined {
  const flow = activity.decisionId && mcpInputFlows.get(mcpInputFlowKey(session.id, activity.decisionId))
  if (flow) return flow.ownerUserId
  const authority = mcpActivityAuthorities.get(mcpActivityAuthorityKey(session.id, activity.id))
  if (authority) return authority.ownerUserId
  const connection = mcpConnectionRegistry.snapshot()
  const identities = [
    ...connection.connections.filter(row => row.id === activity.connectorId && row.ownerUserId !== undefined)
      .map(row => row.ownerUserId),
    ...connection.retired.filter(row => row.id === activity.connectorId && row.ownerUserId !== undefined)
      .map(row => row.ownerUserId!),
  ]
  if (identities.length === 0) return undefined
  return identities.length === 1 ? identities[0] : ''
}

export function mcpActivityActorAllowed(session: Session, activity: ToolActivity, actorUserId?: string): boolean {
  const flow = activity.decisionId && mcpInputFlows.get(mcpInputFlowKey(session.id, activity.decisionId))
  if (flow) return flow.activityId === activity.id && flow.ownerUserId === actorUserId && activeMcpActor(flow.tenantId, actorUserId) === actorUserId
  const ownerUserId = mcpActivityOwner(session, activity)
  if (ownerUserId === undefined) return true
  const authority = mcpActivityAuthorities.get(mcpActivityAuthorityKey(session.id, activity.id))
  return !!authority && actorUserId === ownerUserId && activeMcpActor(authority.tenantId, actorUserId) === ownerUserId
}

export function mcpActivitySettlementActorAllowed(session: Session, activity: ToolActivity, actorUserId?: string): boolean {
  const flow = activity.decisionId && mcpInputFlows.get(mcpInputFlowKey(session.id, activity.decisionId))
  if (flow) return flow.activityId === activity.id && flow.ownerUserId === actorUserId
  const ownerUserId = mcpActivityOwner(session, activity)
  if (ownerUserId === undefined) return true
  const authority = mcpActivityAuthorities.get(mcpActivityAuthorityKey(session.id, activity.id))
  return !!authority && actorUserId === ownerUserId && authority.ownerUserId === ownerUserId
}

export function rowVisibleTo(row: { tenantId?: string }, tenantId: string): boolean {
  return row.tenantId ? tenantReadsAs(tenantId, row.tenantId) : seedVisibleTo(tenantId)
}

export const CLOUD_ROOT = process.env.CONTEXT_CLOUD_ROOT ?? join(process.cwd(), 'sample-cloud')

export const cloudReader = fsReader(CLOUD_ROOT)

export const CLOUD_SOURCE: FsSource = { id: 'cloud', kind: 'cloud', label: 'Cloud storage' }

export const listeners = new Set<Listener>()

export const persistenceFaultListeners = new Set<PersistenceFaultListener>()

export const mintArtifactId = () => `art-live-${++kernelState.seq.artifact}`

export type ScheduleExecutor = (taskId: string, runId: string) => void

export function configureScheduleExecutor(executor: ScheduleExecutor | undefined, cancel?: ScheduleExecutor): void {
  kernelState.scheduleExecutor = executor
  kernelState.scheduleRunCanceller = cancel
}

export interface RoutineExecutionContext {
  task: ScheduledTask
  run: ScheduledRun
  sessionId: string
  tenantId: string
  agent: Agent
  provider: ModelProvider
  providerConfig: ProviderConfig
  modelId?: string
  contexts: SessionContext[]
  approvedContextIds: Set<string>
  externalMcpConnections?: McpConnectionView[]
  routineMcp?: RoutineMcpRuntime
  blocked?: { code: NonNullable<ScheduledRun['failureCode']>; detail: string }
}

export function scheduleTiming(cadence: string, timezone: string | undefined, after: number): { nextFireAt: number; next: string; trigger: string } {
  const zone = timezone ?? 'UTC'
  if (!validTimeZone(zone)) throw new ValidationError(`Unknown schedule timezone '${zone}'.`)
  const spec = parseCadence(cadence)
  if (!spec) throw new ValidationError(`Unsupported schedule cadence '${cadence}'.`)
  const nextFireAt = nextCadenceFireAt(spec, after, zone)
  if (nextFireAt === undefined) throw new ValidationError(`Schedule cadence '${cadence}' has no next fire time.`)
  return { nextFireAt, next: nextRunLabel(spec, new Date(after), zone), trigger: describeCadence(spec).trigger }
}

export const dispatch: DispatchRun[] = structuredClone(RAW_SEED_DISPATCH)

export const DISPATCH_SETTLE_MS = 1_200

export const SEED_SESSIONS: readonly Session[] = structuredClone(RAW_SEED_SESSIONS)

export const retiredSessionCreationIds = new Set<string>()
export const kernelRetiredAgentCreationIds = new Set<string>()
export const retiredProviderCreationIds = new Set<string>()

export const auditLog: AuditEntry[] = []

export function publicWorkItemComment(c: StoredWorkItemComment): WorkItemComment {
  const { principal, authorTenant, ...pub } = c
  void authorTenant
  return { ...pub, ...(principal ? { authorKind: principal.kind } : {}) }
}

export function canRetractItem(item: StoredOpenSubGoal, viewerTenant: string): boolean {
  if (item.type === 'task') return false // Cancellation checks entitlements and returns the original reservation.
  const isPoster = item.postedByTenant !== undefined && item.postedByTenant === viewerTenant
  return isPoster || tenantWritesAs(viewerTenant, findProject(item.projectId)?.tenantId ?? defaultTenantId())
}

export function hasSuccessfulCommissionMcpResolution(item: StoredOpenSubGoal): boolean {
  if (item.status !== 'done' || !item.resolvedBy) return false
  const claim = commissionMcpRegistry.claim(item.projectId, item.id)
  return !!claim && claim.phase === 'effect' && claim.attempt.status === 'done' &&
    claim.permission.projectId === item.projectId && claim.work.itemId === item.id &&
    claim.permission.commissionId === item.resolvedBy
}

export function stripStoredCommissionResolution(item: StoredOpenSubGoal): StoredOpenSubGoal {
  const { commissionResolution: _injected, ...stored } = item as StoredOpenSubGoal & { commissionResolution?: unknown }
  void _injected
  return stored
}

export function publicOpenSubGoal(item: StoredOpenSubGoal, viewerTenant?: string): OpenSubGoal {
  const {
    postedByTenant,
    postedByPrincipal,
    retractionId,
    retractedByTenant,
    retractedByPrincipal,
    comments,
    ...storedFace
  } = item
  // A legacy or injected stored value never survives this funnel; the public
  // field is regenerated only from the exact successful Commission MCP claim.
  const { commissionResolution: _injected, ...pub } = storedFace as typeof storedFace & { commissionResolution?: unknown }
  void postedByTenant
  void _injected
  void retractionId
  void retractedByTenant
  return {
    ...pub,
    ...(viewerTenant !== undefined && canRetractItem(item, viewerTenant) ? { canRetract: true } : {}),
    ...(postedByPrincipal ? { postedByKind: postedByPrincipal.kind } : {}),
    ...(retractedByPrincipal ? { retractedByKind: retractedByPrincipal.kind } : {}),
    ...(comments ? { comments: comments.map(publicWorkItemComment) } : {}),
    ...(hasSuccessfulCommissionMcpResolution(item) ? { commissionResolution: 'mcp' as const } : {}),
  }
}

export const openSubGoals: StoredOpenSubGoal[] = []

export const contributions: StoredContribution[] = []

export const activeContributionReviews = new Map<string, object>()

export const activeDelegatedJudgments = new Map<string, object>()

export const activeContributionEffects = new Map<string, object>()

export const MAX_OPEN_CONTRIBUTIONS_PER_PROJECT = 50

export const MAX_CONTRIBUTIONS_PER_PROJECT = 200

export const MAX_CONTRIBUTION_NOTES = 100

export const MAX_CHANGESET_ENTRIES = 20

export const MAX_CHANGESET_VERSIONS = 20

export const MAX_CONTRIBUTION_EVENTS = 300

export type NormalizedCrystallizationEntry = Omit<import('../../contract/index.ts').ChangeEntry, 'id'>

export function normalizedCrystallizationEntries(
  req: import('../../contract/index.ts').CrystallizeRequest,
): NormalizedCrystallizationEntry[] | undefined {
  const entries = req.entries
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_CHANGESET_ENTRIES) return undefined
  const normalized: NormalizedCrystallizationEntry[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (
      !CHANGE_ENTRY_KINDS.includes(entry.kind) ||
      typeof entry.target !== 'string' || !entry.target.trim() ||
      typeof entry.after !== 'string' ||
      (entry.before !== undefined && typeof entry.before !== 'string')
    ) return undefined
    const next: NormalizedCrystallizationEntry = {
      kind: entry.kind,
      target: entry.target.trim().slice(0, MAX_CONTRIBUTION_FIELD_CHARS),
      ...(entry.before !== undefined ? { before: entry.before.slice(0, MAX_CONTRIBUTION_FIELD_CHARS) } : {}),
      after: entry.after.slice(0, MAX_CONTRIBUTION_FIELD_CHARS),
    }
    const key = `${next.kind}:${next.target}`
    if (seen.has(key)) return undefined
    seen.add(key)
    normalized.push(next)
  }
  return normalized
}

export function crystallizationMatchesVersion(
  entries: NormalizedCrystallizationEntry[],
  version: import('../../contract/index.ts').ChangesetVersion,
): boolean {
  if (entries.length !== version.entries.length) return false
  return entries.every((entry, index) => {
    const stored = version.entries[index]
    return stored !== undefined &&
      entry.kind === stored.kind &&
      entry.target === stored.target &&
      entry.before === stored.before &&
      entry.after === stored.after
  })
}

export function publicContributionEvent(ev: StoredContributionEvent): import('../../contract/index.ts').ContributionEvent {
  const {
    principal,
    notedByTenant,
    reviewedByTenant,
    reviewRequiredByTenant,
    delegatedByTenant,
    effectByTenant,
    effectResult,
    crystallizedByTenant,
    approvedByTenant,
    proposedByTenant,
    envelopeProposalLines,
    envelopeProposalExpectedVersion,
    envelopeProposalOwnerUserId,
    ...pub
  } = ev
  return { ...pub, ...(principal ? { actorKind: principal.kind } : {}) }
}

export const delegations: StoredDelegation[] = []

export const delegationRetirements: StoredDelegationRetirement[] = []

export const MAX_DELEGATIONS_PER_PROJECT = 10

export function publicDelegation(d: StoredDelegation, viewerTenant?: string): Delegation {
  const { delegatorTenant, policy, versions: _versions, ...pub } = d
  const mine = viewerTenant !== undefined && delegatorTenant === viewerTenant
  return structuredClone({ ...pub, revision: d.revision ?? 0,
    expired: d.expiresAt !== undefined && d.expiresAt <= Date.now(),
    ...(mine ? { policy, mine: true, versions: delegationVersions(d) } : {}) })
}

export function delegationRevocationReceipt(
  revocationId: string,
  projectId: string,
  did: string,
  expectedCreatedAt: number | undefined,
  tenantId: string,
  expectedRevision?: number,
): true | 'invalid' | undefined {
  if (!isDelegationRevocationId(revocationId)) return 'invalid'
  const represented = delegationRetirements.find((retirement) => retirement.revocationId === revocationId)
  if (!represented) return undefined
  if (
    represented.projectId !== projectId ||
    represented.delegationId !== did ||
    represented.expectedCreatedAt !== expectedCreatedAt ||
    represented.expectedRevision !== expectedRevision ||
    represented.revokedByTenant !== tenantId
  ) return 'invalid'
  return true
}

export const SEED_GRANTS: StoredGrant[] = [
  {
    id: 'grant-seed-1',
    subject: { kind: 'project', id: 'p-insights' },
    audience: { kind: 'principal', principalId: 'tenant-beta' },
    tier: 'propose',
    note: 'Sharing our Q3 insights baseline — comments and improvement offers welcome before we lock the readout.',
    grantedBy: 'Ada Lovelace',
    grantedAt: Date.now() - 2 * 86_400_000,
    granterTenant: 'tenant-acme',
    audienceTenant: 'tenant-beta',
  },
]

export const grants: StoredGrant[] = SEED_GRANTS.map((g) => ({ ...g }))

export const mutes = new Map<string, Set<string>>()

export const SEED_FOLLOWS: [string, string[]][] = [['tenant-beta', ['Ada Lovelace']]]

export const follows = new Map<string, Set<string>>(SEED_FOLLOWS.map(([t, names]) => [t, new Set(names)]))

export const discussionReads = new Map<string, Map<string, number>>()

export const READ_MARKS_PER_TENANT = 500

export const MAX_GRANTS_PER_SUBJECT = 100

export function publicGrant(g: StoredGrant): Grant {
  const { granterTenant, audienceTenant, redeemedBy, ...pub } = g
  return pub
}

export const SEED_DISCUSSIONS: StoredDiscussion[] = [
  {
    id: 'disc-seed-1',
    // No locus — the subject's ROOT thread, the one public stream per subject.
    anchor: { ref: { kind: 'project', id: 'p-insights' } },
    state: 'open',
    openedBy: 'Grace Hopper',
    openedAt: Date.now() - 36 * 3_600_000,
    openerTenant: 'tenant-beta',
    posts: [
      {
        id: 'dpost-seed-1',
        seq: 1,
        author: 'Grace Hopper',
        authorTenant: 'tenant-beta',
        body: 'Read through the Q3 baseline — the retention cut is clearer than ours. Is the cohort window fixed at 28 days, or does it follow the billing period?',
        at: Date.now() - 36 * 3_600_000,
        reactedBy: ['tenant-acme'],
      },
      {
        id: 'dpost-seed-2',
        seq: 2,
        author: 'Ada Lovelace',
        authorTenant: 'tenant-acme',
        body: 'Fixed at 28 days for now. Following the billing period is the obvious next cut — worth an improvement offer if you want to take it.',
        at: Date.now() - 30 * 3_600_000,
        reactedBy: [],
      },
    ],
  },
  // S7 — the seeded DIRECT MESSAGE. Same code-owned, id-prefixed shape as the
  // thread above, and it exists for the same reason: on a cold start the
  // Messages section, the inbox row, the profile's Message door and the DM face
  // on the thread page would every one of them render an empty state, which
  // this repo counts as a coverage violation rather than a skip.
  //
  // Anchored on 'Ada Lovelace' and opened by Grace Hopper, so the PAIR is
  // {tenant-beta, tenant-acme} and both flagship accounts land in a live
  // conversation — Ada sees it from Grace, Grace sees it from Ada.
  {
    id: 'disc-seed-2',
    anchor: { ref: { kind: 'principal', id: 'Ada Lovelace' } },
    state: 'open',
    openedBy: 'Grace Hopper',
    openedAt: Date.now() - 5 * 3_600_000,
    openerTenant: 'tenant-beta',
    targetTenant: 'tenant-acme',
    posts: [
      {
        id: 'dpost-seed-3',
        seq: 1,
        author: 'Grace Hopper',
        authorTenant: 'tenant-beta',
        body: 'Off-thread for a second — before I offer the billing-period change, is anyone else already on it? Don’t want to duplicate work.',
        at: Date.now() - 5 * 3_600_000,
        reactedBy: [],
      },
      {
        id: 'dpost-seed-4',
        seq: 2,
        author: 'Ada Lovelace',
        authorTenant: 'tenant-acme',
        body: 'Nobody’s on it. Go ahead — I’ll review it the same day you offer it.',
        at: Date.now() - 4 * 3_600_000,
        reactedBy: [],
      },
    ],
  },
]

export const discussions: StoredDiscussion[] = SEED_DISCUSSIONS.map((d) => ({ ...d, posts: d.posts.map((p) => ({ ...p, reactedBy: [...p.reactedBy] })) }))

export const MAX_DISCUSSIONS_PER_SUBJECT = 100

export const MAX_POSTS_PER_AUTHOR = 1000

export const MAX_DISCUSSION_CHARS = 2000

export function sameLocus(a: AnchorLocus | undefined, b: AnchorLocus | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  if (a.kind !== b.kind) return false
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k])
}

export function ownsDiscussionAnchor(d: StoredDiscussion, viewerTenant: string): boolean {
  // S8 — a POST's anchor is a PERSON, and a person has no `grantSubjectRow`
  // (you cannot share one — the orthogonality matrix refuses grant × principal).
  // Its owner is simply whoever it is: the author. Without this arm the S5
  // guardrail rule "moderation lives with the anchor's owner" found nobody on a
  // wall, so an author could not delete a reply under their own post — the
  // one place the square admits abuse, and the one control that answers it.
  if (d.anchor.ref.kind === 'principal') {
    return isWallThread(d) && tenantWritesAs(viewerTenant, d.openerTenant)
  }
  const row = getStore().grantSubjectRow(d.anchor.ref)
  return row !== undefined && row !== 'unsupported' && ownsGrantSubject(row, viewerTenant)
}

export function canResolveDiscussion(d: StoredDiscussion, viewerTenant: string): boolean {
  // S7 — a DM has NO resolved state. "Resolved" is a question-settled verdict on
  // a thread ABOUT something, and a conversation with a person is not a question
  // anyone closes. Found in the in-app pass: the control rendered for a DM's
  // opener and for nobody else, so one party could mark a two-party conversation
  // finished and the other could not even reopen it. Refused here, which is also
  // where the affordance reads its standing — one decision, not two.
  if (d.anchor.ref.kind === 'principal') return false
  return tenantWritesAs(viewerTenant, d.openerTenant) || ownsDiscussionAnchor(d, viewerTenant)
}

export function canDeletePost(d: StoredDiscussion, authorTenant: string, viewerTenant: string): boolean {
  return tenantWritesAs(viewerTenant, authorTenant) || ownsDiscussionAnchor(d, viewerTenant)
}

export function postDescendants(d: StoredDiscussion, pid: string): Set<string> {
  const out = new Set<string>()
  const stack = [pid]
  while (stack.length > 0) {
    const parent = stack.pop() as string
    for (const p of d.posts) {
      if (p.replyTo !== parent || p.id === pid || out.has(p.id)) continue
      out.add(p.id)
      stack.push(p.id)
    }
  }
  return out
}

export function dmFace(d: StoredDiscussion, viewerTenant?: string): Partial<Discussion> {
  if (d.anchor.ref.kind !== 'principal') return {}
  // S8 — a POST is principal-anchored too, and must NOT wear the DM face: it has
  // no counterpart (you did not write to anybody), no inbox unread, and a
  // surface reading `direct` would render an utterance as mail. The two faces
  // are mutually exclusive because the anchor cannot be both you and not-you.
  if (isWallThread(d)) return {}
  if (viewerTenant === undefined) return { direct: true }
  const other = viewerTenant === d.openerTenant ? d.anchor.ref.id : d.openedBy
  const readThrough = discussionReads.get(viewerTenant)?.get(d.id) ?? 0
  // Your own words are never unread — count only posts somebody else wrote,
  // past the ORDINAL this reader last caught up to. An ordinal (not an index,
  // not a timestamp) is stable when a post is deleted and cannot tie.
  const unread = d.posts.filter((p) => (p.seq ?? 0) > readThrough && p.authorTenant !== viewerTenant).length
  return { direct: true, counterpart: other, ...(unread > 0 ? { unread } : {}) }
}

export function isWallThread(d: StoredDiscussion): boolean {
  if (d.anchor.ref.kind !== 'principal') return false
  const target = d.targetTenant ?? tenantIdForName(d.anchor.ref.id)
  return target !== undefined && target === d.openerTenant
}

export function discussionBell(
  d: StoredDiscussion,
  tenantId: string,
  subjectName: string,
): Omit<StoredNotification, 'id' | 'read' | 'at' | 'tenantId'> {
  const actor = tenantName(tenantId)
  // S8 — a reply on somebody's WALL is talk about what they said, so it rings
  // as a discussion, not as a message. Only a thread addressed to another
  // person is mail.
  if (d.anchor.ref.kind === 'principal' && !isWallThread(d)) {
    return { kind: 'social.messaged', actor, discussionId: d.id }
  }
  // S8 — a reply on a WALL carries NO subject face: a post's subject is its
  // author, so echoing it would label the recipient's bell with their own name
  // (the mistake `social.messaged` exists to avoid). The actor and the door are
  // the whole story, exactly as for a message.
  if (d.anchor.ref.kind === 'principal') return { kind: 'social.replied', actor, discussionId: d.id }
  return {
    kind: 'social.discussed',
    actor,
    subjectKind: d.anchor.ref.kind,
    subjectId: d.anchor.ref.id,
    subjectName,
    discussionId: d.id,
  }
}

export function mintPost(
  body: string,
  tenantId: string,
  at = Date.now(),
  replyTo?: string,
  logicalPostId?: string,
): StoredDiscussionPost {
  const seq = (kernelState.seq.discussion += 1)
  return {
    id: logicalPostId ?? `dpost-${seq}`,
    author: tenantName(tenantId),
    authorTenant: tenantId,
    body: body.slice(0, MAX_DISCUSSION_CHARS),
    at,
    reactedBy: [],
    seq,
    ...(replyTo !== undefined ? { replyTo } : {}),
  }
}

export function discussionForLogicalPost(postId: string, tenantId: string): StoredDiscussion | undefined {
  return discussions.find((discussion) =>
    discussion.posts.some((post) => post.id === postId && post.authorTenant === tenantId),
  )
}

export function resolveReplyTarget(d: StoredDiscussion, replyTo: string | undefined): string | undefined | 'unknown' {
  if (replyTo === undefined) return undefined
  return d.posts.some((p) => p.id === replyTo) ? replyTo : 'unknown'
}

export function publicDiscussion(d: StoredDiscussion, viewerTenant?: string): Discussion {
  // `targetTenant` is stripped with `openerTenant`: a raw tenant id never
  // crosses the wire (the REDACTED rule). What the reader gets instead is the
  // viewer-relative `counterpart` name that `dmFace` computes.
  const { openerTenant, targetTenant, posts, ...pub } = d
  return {
    ...pub,
    stateRevision: d.stateRevision ?? 0,
    ...dmFace(d, viewerTenant),
    ...(isWallThread(d) ? { wall: true } : {}),
    ...(viewerTenant !== undefined && tenantWritesAs(viewerTenant, openerTenant) ? { mine: true } : {}),
    ...(viewerTenant !== undefined && canResolveDiscussion(d, viewerTenant) ? { canResolve: true } : {}),
    // The thread's own write standing, from the predicate the write path uses.
    ...(viewerTenant !== undefined && getStore().discussionWritableBy(d, viewerTenant) ? { canPost: true } : {}),
    posts: posts.map((p) => {
      const { authorTenant, reactedBy, reportedBy, ...post } = p
      // S8 — resolved at SERVE time, never stored: a display name can change,
      // and a stored copy would linkify a name its bearer no longer wears. Same
      // resolver that decided who was rung, so the highlighted set and the
      // notified set are one answer.
      //
      // The `@` guard is not decoration: `resolveMentions` indexes the whole
      // tenant registry on every call, and this runs per POST per READ — a
      // thread of 200 posts would rebuild that index 200 times to find nothing.
      // Almost no body contains an `@`, so the common case now costs a scan.
      const mentions = p.body.includes('@')
        ? [...new Set([...resolveMentions(p.body)].map((t) => tenantName(t)))]
        : []
      return {
        ...post,
        ...(mentions.length > 0 ? { mentions } : {}),
        reactions: reactedBy.length,
        ...(viewerTenant !== undefined && reactedBy.some((t) => tenantReadsAs(viewerTenant, t)) ? { reacted: true } : {}),
        ...(viewerTenant !== undefined && reportedBy?.includes(viewerTenant) ? { reported: true } : {}),
        ...(viewerTenant !== undefined && tenantWritesAs(viewerTenant, authorTenant) ? { mine: true } : {}),
        ...(viewerTenant !== undefined && canDeletePost(d, authorTenant, viewerTenant) ? { canDelete: true } : {}),
      }
    }),
  }
}

export const artifactBodies = new Map<string, ArtifactContent>()

export const artifactHistory = new Map<string, ArtifactHistoryVersion[]>()

export const artifactHistoryRestoreReceipts = new Map<string, StoredArtifactHistoryRestoreReceipt>()

export const artifactMetadata = new Map<string, ArtifactMetadata>()

export const artifactLifecycle = new Map<string, ArtifactLifecycle>()

export const artifactRetirements = new Map<string, ArtifactRetirement>()

export const artifactDeletionReceipts = new Map<string, StoredArtifactDeletionReceipt>()

export const artifactDeletionReviews = new Map<string, { artifactId: string; tenantId: string; fingerprint: string; lifecycleRevision: number }>()

export const artifactIsRetired = (id: string): boolean => artifactRetirements.has(id)

export const artifactIsTrashed = (id: string): boolean => !artifactIsRetired(id) && artifactLifecycle.get(id)?.state === 'trashed'

export const artifactRetirementTenant = (id: string): string | undefined => artifactRetirements.get(id)?.tenantId

export const artifactSaveOriginHash = (tenantId: string, origin: { name: string; source: string }): string =>
  createHash('sha256').update(JSON.stringify([tenantId, origin.name, origin.source])).digest('hex')

export const artifactWithMetadata = (artifact: ArtifactItem): ArtifactItem => {
  const projected = { ...projectArtifactMetadata(artifact, artifactMetadata.get(artifact.id)),
    lifecycleRevision: artifactLifecycle.get(artifact.id)?.revision ?? 0 }
  const body = artifact.excerptSource === 'body' ? retainedArtifactBody(artifact.id) : undefined
  return body ? { ...projected, excerpt: artifactBodyExcerpt(body) ?? projected.excerpt } : projected
}

export function commitArtifactBodyEdit(
  artifact: ArtifactItem,
  updated: ArtifactContent,
  options: { reason?: 'edit' | 'restore'; restoredFromRevision?: number; beforePersist?: () => void } = {},
): ArtifactContent {
  // Older snapshots admitted names outside today's metadata contract. Keep
  // those rows readable/renameable, but never persist an invalid name overlay.
  if (normalizeArtifactName(artifact.name) !== artifact.name) {
    throw new ValidationError('Rename this artifact to a valid name before editing its content.')
  }
  const current = retainedArtifactBody(artifact.id)
  if (!current || (updated.revision ?? 0) !== (current.revision ?? 0) + 1 ||
    (current.revision ?? 0) >= Number.MAX_SAFE_INTEGER) {
    throw new ConflictError('This artifact cannot accept another body revision. Refresh its current content before retrying.')
  }
  const committed = identifyDocumentBody(artifact.id, updated)
  const editedAt = Math.max(Date.now(), artifact.editedAt)
  const versions = prepareArtifactHistoryAppend(
    artifact.id, current, committed, new Date(editedAt).toISOString(), options.reason ?? 'edit',
    options.restoredFromRevision, artifactHistory.get(artifact.id),
  )
  artifactBodies.set(artifact.id, committed)
  artifactHistory.set(artifact.id, versions)
  artifactMetadata.set(artifact.id, {
    name: artifact.name,
    revision: artifact.metadataRevision ?? 0,
    editedAt,
  })
  options.beforePersist?.()
  persist()
  emit({ type: 'artifact.changed', artifactId: artifact.id })
  return committed
}

export function artifactBodyOf(artifactId: string): ArtifactContent | undefined {
  if (artifactIsTrashed(artifactId)) return undefined
  return retainedArtifactBody(artifactId)
}

export function retainedArtifactBody(artifactId: string, knownBaseArtifact?: ArtifactItem): ArtifactContent | undefined {
  const stored = artifactBodies.get(artifactId)
  if (stored) return identifyDocumentBody(artifactId, stored)
  const a = knownBaseArtifact?.id === artifactId
    ? knownBaseArtifact
    : baseArtifacts().find((candidate) => candidate.id === artifactId)
  const body = a ? ARTIFACT_CONTENT[a.name] : undefined
  return body ? identifyDocumentBody(artifactId, structuredClone(body)) : undefined
}

export function artifactBlockTextOf(artifactId: string, block: number): string | undefined {
  const body = artifactBodyOf(artifactId)
  if (!body || body.type !== 'doc') return undefined
  if (!Number.isInteger(block) || block < 0 || block >= body.blocks.length) return undefined
  return docBlockText(body.blocks[block])
}

export function documentBlockIds(body: ArtifactContent | undefined): string[] | undefined {
  if (!body || body.type !== 'doc') return undefined
  const ids = body.blocks.map((block) => block.id)
  return ids.every((id): id is string => typeof id === 'string') ? ids : undefined
}

export function stableDocumentBlockOrder(artifactId: string): boolean {
  const current = documentBlockIds(artifactBodyOf(artifactId))
  if (!current) return false
  return (artifactHistory.get(artifactId) ?? []).every((version) => {
    const ids = documentBlockIds({ ...version.body, revision: version.revision } as ArtifactContent)
    return !!ids && ids.length === current.length && ids.every((id, index) => id === current[index])
  })
}

export function validateNewDocumentBlockIds(
  artifactId: string,
  current: ArtifactContent,
  next: ArtifactContent,
): void {
  const currentIds = new Set(documentBlockIds(current) ?? [])
  const retainedIds = new Set<string>()
  for (const version of artifactHistory.get(artifactId) ?? []) {
    for (const id of documentBlockIds({ ...version.body, revision: version.revision } as ArtifactContent) ?? []) retainedIds.add(id)
  }
  for (const id of documentBlockIds(next) ?? []) {
    if (!currentIds.has(id) && retainedIds.has(id)) {
      throw new ValidationError('A retired Document block identity cannot be reused; restore its saved version or choose a new block identity.')
    }
  }
}

export const socialProposals: StoredSocialProposal[] = []

export const MAX_PROPOSALS_PER_SUBJECT = 100

export const MAX_PROPOSAL_CHARS = 2000

export function isSchedulePatch(patch: unknown): boolean {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return false
  const keys = Object.keys(patch)
  if (keys.length === 0) return false
  const allowed = new Set<string>(PROPOSABLE_SCHEDULE_FIELDS)
  const primitivesValid = keys.every((k) => {
    if (!allowed.has(k)) return false
    const v = (patch as Record<string, unknown>)[k]
    return k === 'enabled' || k === 'notifyOnFailure' ? typeof v === 'boolean' : typeof v === 'string' && v.trim().length > 0
  })
  if (!primitivesValid) return false
  const typed = patch as Record<string, unknown>
  if (typeof typed.cadence === 'string' && !parseCadence(typed.cadence)) return false
  if (typeof typed.timezone === 'string' && !validTimeZone(typed.timezone)) return false
  return true
}

export function socialProposalIsStale(p: StoredSocialProposal): boolean {
  if (p.state !== 'offered' || p.baseRevision === undefined) return false
  switch (p.delta.kind) {
    case 'relation-op':
      return (kernelState.graph.revision ?? 0) !== p.baseRevision
    case 'schedule-patch': {
      const task = schedules.find((candidate) => candidate.id === p.subject.id)
      return !task || (task.revision ?? 0) !== p.baseRevision
    }
    case 'artifact-patch': {
      const body = artifactBodyOf(p.subject.id)
      return !body || (p.baseRevision === undefined
        ? !stableDocumentBlockOrder(p.subject.id)
        : (body.revision ?? 0) !== p.baseRevision)
    }
    case 'suggestion':
      return false
  }
}

export function publicSocialProposal(p: StoredSocialProposal, viewerTenant?: string): SocialProposal {
  const { offererTenant, appliedBase, offeredBase, baseRevision: _baseRevision, ...pub } = p
  // New proposals retain the exact before-side the offerer reviewed. A legacy
  // open row has no frozen base, so it keeps the prior live fallback rather than
  // inventing history during migration.
  const base =
    p.delta.kind !== 'artifact-patch'
      ? undefined
      : p.state === 'landed'
        ? appliedBase
        : offeredBase ?? artifactBlockTextOf(p.subject.id, p.delta.block)
  const stale = socialProposalIsStale(p)
  return {
    ...pub,
    ...(base !== undefined ? { deltaBase: base } : {}),
    ...(stale ? { stale: true } : {}),
    ...(viewerTenant !== undefined && tenantWritesAs(viewerTenant, offererTenant) ? { mine: true } : {}),
  }
}

export function nextLandingNumber(subject: SocialEntityRef): number {
  const topProposal = socialProposals.reduce(
    (m, x) => (x.subject.kind === subject.kind && x.subject.id === subject.id ? Math.max(m, x.landingNumber ?? 0) : m),
    0,
  )
  const topContribution =
    subject.kind === 'project'
      ? contributions.reduce((m, x) => (x.projectId === subject.id ? Math.max(m, x.landingNumber ?? 0) : m), 0)
      : 0
  return Math.max(topProposal, topContribution) + 1
}

export function canonicalSocialRef(ref: SocialEntityRef): SocialEntityRef | undefined {
  let cur = ref
  for (let hops = 0; cur.kind === 'proposal'; hops += 1) {
    if (hops >= 4) return undefined
    const p = socialProposals.find((x) => x.id === cur.id)
    if (!p) return undefined
    cur = p.subject
  }
  return cur
}

export function grantAddressedTo(g: StoredGrant, viewerTenant: string): boolean {
  return g.audience.kind === 'link'
    ? (g.redeemedBy ?? []).some((t) => tenantReadsAs(viewerTenant, t))
    : tenantReadsAs(viewerTenant, g.audienceTenant)
}

export function addressedGrantFor(ref: SocialEntityRef, viewerTenant: string): StoredGrant | undefined {
  return grants.find(
    (g) => g.subject.kind === ref.kind && g.subject.id === ref.id && grantAddressedTo(g, viewerTenant),
  )
}

export function grantedTierFor(ref: SocialEntityRef, viewerTenant: string): ShareTier | undefined {
  let best: ShareTier | undefined
  for (const g of grants) {
    if (g.subject.kind !== ref.kind || g.subject.id !== ref.id) continue
    // A LINK grant (S6) addresses whoever REDEEMED the token; a directed grant
    // addresses its audience's read union.
    if (!grantAddressedTo(g, viewerTenant)) continue
    if (best === undefined || tierRank(g.tier) > tierRank(best)) best = g.tier
  }
  return best
}

export function publicProjectOwnerTenant(project: Project, viewerTenant: string): string {
  if (project.tenantId) return project.tenantId
  return addressedGrantFor({ kind: 'project', id: project.id }, viewerTenant)?.granterTenant ?? defaultTenantId()
}

export function ownsGrantSubject(row: { tenantId?: string }, tenantId: string): boolean {
  if (row.tenantId) return tenantWritesAs(tenantId, row.tenantId)
  return tenantWritesAs(tenantId, defaultTenantId()) || seedVisibleTo(tenantId)
}

export const TRUST_LANDINGS = 3

export function isEffectfulContribution(c: StoredContribution): boolean {
  return c.effectsFired === true || (c.envelope?.lines ?? []).some((l) => !isProjectEffectMonotonic(l.type))
}

export function landedCountFor(projectId: string, contributorTenant: string | undefined): number {
  return contributions.filter(
    (x) => x.projectId === projectId && x.status === 'landed' && x.contributorTenant !== undefined && x.contributorTenant === contributorTenant,
  ).length
}

export function tierFor(c: StoredContribution): import('../../contract/index.ts').ContributionTier {
  if (isEffectfulContribution(c)) return { level: 2, basis: 'irreversible effects — the owner lands (the floor; no record buys past it)' }
  const landedHere = landedCountFor(c.projectId, c.contributorTenant)
  if (c.reviewRequired === true) {
    return { level: 1, basis: `owner requires review · ${landedHere} landed here` }
  }
  if (landedHere < TRUST_LANDINGS) {
    return { level: 1, basis: `${landedHere} of ${TRUST_LANDINGS} landings here — adversarial review before landing` }
  }
  return { level: 0, basis: `trusted: ${landedHere} landed here · no effects — lands on green` }
}

export function publicContribution(c: StoredContribution, viewerTenant?: string, viewerUserId?: string): Contribution {
  const { contributorTenant, contributorPrincipal, landingId, landedByTenant, events, reviewedVersion, reviewAttempts, judgmentAttempts, effectAttempts, envelope, ...pub } = c
  const effectiveReview = c.status === 'open' || reviewAttempts?.length ? contributionReviewVersion(c) : reviewedVersion
  const pendingEffect = effectAttempts?.some((run) => run.status === 'pending')
  const linkedWork = c.workItemId === undefined ? undefined :
    openSubGoals.find((item) => item.id === c.workItemId && item.projectId === c.projectId)
  const workOpen = c.workItemId === undefined || linkedWork?.status === 'open'
  return {
    ...pub,
    ...(c.workItemId === undefined ? {} : { workItemResolution: computeProjectWorkResolution(linkedWork, c).status }),
    ...(envelope ? { envelope: { ...envelope, lines: envelope.lines.map(({ mcpAuthority: _authority, mcp, ...line }) => ({
      ...line,
      ...(mcp ? { mcp: { connectionLabel: mcp.connectionLabel, toolName: mcp.toolName, arguments: structuredClone(mcp.arguments),
        ...(mcp.transport === undefined ? {} : { transport: mcp.transport }),
        ...(viewerTenant && c.status === 'open' && workOpen && !pendingEffect && envelope.status === 'approved' && envelope.approvedVersion === envelope.version &&
          line.used < line.cardinality && (effectAttempts?.length ?? 0) < CONTRIBUTION_EFFECT_ATTEMPT_MAX &&
          contributionEffectActor(c, viewerTenant) && currentContributionMcpLine(getStore(), viewerTenant,
            { ...line, mcp, mcpAuthority: _authority }, activeMcpActor(viewerTenant, viewerUserId))
          ? { canRun: true as const } : {}),
      } } : {}),
    })) } } : {}),
    ...(effectiveReview !== undefined ? { reviewedVersion: effectiveReview } : {}),
    ...(contributorPrincipal ? { contributorKind: contributorPrincipal.kind } : {}),
    // Viewer-relative, never stored: display names aren't unique, so the client
    // must not infer "yours" from a name — the raw-id comparison happens HERE,
    // and only the boolean crosses the wire (the projects `own` pattern).
    ...(viewerTenant !== undefined && contributorTenant === viewerTenant ? { mine: true } : {}),
    // The gate, computed at serve time (never stored) — it moves as the
    // contributor's record and the envelope move.
    tier: tierFor(c),
    events: events.map(publicContributionEvent),
    ...(reviewAttempts ? { reviews: reviewAttempts.map(publicReviewRun) } : {}),
    ...(judgmentAttempts ? { judgments: judgmentAttempts.map((run) => publicJudgmentRun(run, viewerTenant)) } : {}),
    ...(effectAttempts ? { effects: effectAttempts.map(publicContributionEffectRun) } : {}),
  }
}

export function contributionEffectActor(c: StoredContribution, tenantId: string): boolean {
  return getStore().grantSubjectVisible({ kind: 'project', id: c.projectId }, tenantId) &&
    (c.contributorTenant === tenantId || tenantWritesAs(tenantId, findProject(c.projectId)?.tenantId ?? defaultTenantId()))
}

export const MAX_WORK_ITEM_COMMENTS = 100

export const MENTION_CAP = 10

export const watches = new Map<string, Set<string>>()

export function watchKey(ref: SocialEntityRef): string {
  return `${ref.kind}:${ref.id}`
}

export const projectRef = (projectId: string): SocialEntityRef => ({ kind: 'project', id: projectId })

export const commonsLikes = new Map<string, Set<string>>()

export const views = new Map<string, { key: string; kind: SocialEntityKind; id: string; at: number }[]>()

export const MAX_VIEWS_PER_TENANT = 50

export const notifications: StoredNotification[] = []

export const AGENT_PROPOSALS = new Map<string, StoredAgentProposal[]>()

export const A2A_PEERS = new Map<string, StoredA2aPeer>()

export function publicPeer(p: StoredA2aPeer): A2aPeer {
  const { tokenHash, tenantId, ...pub } = p
  void tokenHash
  void tenantId
  return pub
}

export const MAX_OPEN_PROPOSALS = 20

export const MAX_PROPOSAL_PROMPT_CHARS = 8000

export const MAX_PROPOSAL_NOTE_CHARS = 2000

export const MAX_OPEN_WORK_PER_PROJECT = 1000

export function publicProposal(p: StoredAgentProposal): AgentChangeProposal {
  const { proposedByTenant, proposedByPrincipal, verdictByTenant, comments, ...pub } = p
  void proposedByTenant
  void verdictByTenant
  return {
    ...pub,
    ...(proposedByPrincipal ? { proposedByKind: proposedByPrincipal.kind } : {}),
    ...(comments ? { comments: comments.map(publicWorkItemComment) } : {}),
  }
}

export function proposalCheck(p: StoredAgentProposal, agent: Agent): ProposalCheck | undefined {
  if (p.fields.systemPrompt === undefined) return undefined
  const providerFamily = resolveProvider(agent.providerId).modelFamily ?? 'claude'
  const replaced = agent.systemPromptId ? SYSTEM_PROMPT_LIB.get(agent.systemPromptId) : undefined
  return {
    providerFamily,
    ...(replaced ? { replacesFamily: replaced.targetFamily } : {}),
    note: replaced
      ? `Replaces a prompt authored for ${replaced.targetFamily} with untagged text; it will run on the ${providerFamily} family — run the fit probe after merging (D10).`
      : `Replaces the current prompt with untagged text; it will run on the ${providerFamily} family — run the fit probe after merging (D10).`,
  }
}

export function serveProposal(p: StoredAgentProposal, agent: Agent): AgentChangeProposal {
  const check = proposalCheck(p, agent)
  return { ...publicProposal(p), ...(check ? { check } : {}) }
}

export function notifyTenants(
  recipients: Iterable<string>,
  actorTenant: string,
  row: Omit<StoredNotification, 'id' | 'read' | 'at' | 'tenantId'>,
): void {
  const unique = new Set(recipients)
  unique.delete(actorTenant)
  for (const tenantId of unique) {
    appendNotification(tenantId, { ...row, actorTenant })
  }
}

export function appendNotification(
  tenantId: string,
  row: Omit<StoredNotification, 'id' | 'read' | 'at' | 'tenantId'>,
): void {
  notifications.push({ ...row, id: `ntf-${(kernelState.seq.notification += 1)}`, tenantId, at: Date.now(), read: false })
  const mine = notifications.filter((x) => x.tenantId === tenantId)
  if (mine.length > NOTIFICATION_CAP) {
    const drop = new Set(mine.slice(0, mine.length - NOTIFICATION_CAP).map((x) => x.id))
    for (let i = notifications.length - 1; i >= 0; i -= 1) {
      if (drop.has(notifications[i].id)) notifications.splice(i, 1)
    }
  }
  emit({ type: 'notification.changed', tenantId })
}

export function retractNotifications(doomed: (n: StoredNotification) => boolean): void {
  const touched = new Set<string>()
  for (let i = notifications.length - 1; i >= 0; i -= 1) {
    if (!doomed(notifications[i])) continue
    touched.add(notifications[i].tenantId)
    notifications.splice(i, 1)
  }
  for (const tenantId of touched) emit({ type: 'notification.changed', tenantId })
}

export function workItemAudience(item: StoredOpenSubGoal): Set<string> {
  const project = findProject(item.projectId)
  const ownerTenant = project?.tenantId ?? (item.type === 'task' ? item.postedByTenant : undefined) ?? defaultTenantId()
  if (project?.shared !== true) return new Set([ownerTenant])
  const out = new Set<string>(watches.get(watchKey(projectRef(item.projectId))) ?? [])
  out.add(ownerTenant)
  if (item.postedByTenant) out.add(item.postedByTenant)
  return out
}

export function resolveMentions(body: string): Set<string> {
  const byName = new Map<string, string[]>() // lower(name) → tenant ids bearing it
  let maxLen = 0 // longest registered (mentionable) name — bounds the per-`@` scan
  for (const [tid, t] of accounts.tenants) {
    const name = t.name
    if (name.length === 0 || name.length > MENTION_MAX_NAME_LEN) continue
    const key = name.toLowerCase()
    const arr = byName.get(key)
    if (arr) {
      arr.push(tid) // a duplicate display name — one key, several bearers
      continue
    }
    byName.set(key, [tid])
    if (name.length > maxLen) maxLen = name.length
  }
  const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}_]/u.test(ch)
  const hits = new Set<string>()
  for (let i = 0; i < body.length && hits.size < MENTION_CAP; i += 1) {
    if (body[i] !== '@' || isWord(body[i - 1])) continue
    // Longest-match by length-descending hash lookup: the longest candidate that is a
    // registered name AND ends on a word boundary wins. O(maxLen²) per `@`, never O(registry).
    const upper = Math.min(maxLen, body.length - (i + 1))
    for (let len = upper; len >= 1; len -= 1) {
      const end = i + 1 + len
      if (isWord(body[end])) continue // the name must end at a boundary
      const ids = byName.get(body.slice(i + 1, end).toLowerCase())
      if (!ids) continue
      for (const tid of ids) {
        hits.add(tid)
        if (hits.size >= MENTION_CAP) break // the resolved-target hard cap (F1)
      }
      i = end - 1 // skip past the matched name
      break
    }
  }
  return hits
}

export const usageRegistry = new UsageRegistry(() => Date.now(), defaultTenantId)

export const meterFor = (tenantId?: string) => usageRegistry.readForTenant(tenantId)

export type GenerationOutcome = 'ok' | 'fallback' | 'aborted' | 'error'

export const generationCounts = new Map<GenerationOutcome, number>()

export const WORKER_AGENTS = new Map<string, Agent>([[DEFAULT_AGENT.id, structuredClone(DEFAULT_AGENT)]])

export const agentOwnershipRegistry = new AgentOwnershipRegistry()

export const proxyRequestRegistry = new ProxyRequestRegistry()

export const proxyRequestHost = new ProxyRequestHost({
  registry: proxyRequestRegistry,
  agent: id => WORKER_AGENTS.get(id),
  ownership: id => agentOwnershipRegistry.get(id),
  active: actor => !!accounts.identityFor(actor.userId, actor.tenantId),
  visible: (agent, tenantId) => agent.published === true || registryVisible(agent, tenantId),
  commit: operation => commitMutationBatch(operation),
  changed: requestId => { emit({ type: 'agent-request.changed', requestId }); persist() },
  now: () => Date.now(),
})

export const resolveAgent = (id?: string): Agent => WORKER_AGENTS.get(id ?? '') ?? DEFAULT_AGENT

export const findProject = (id: string): Project | undefined =>
  baseProjects().find((p) => p.id === id) ?? kernelState.graph.extraProjects.find((p) => p.id === id)

export const projectTenant = (projectId: string): string => findProject(projectId)?.tenantId ?? defaultTenantId()

export const tenantName = (tenantId: string): string => accounts.tenants.get(tenantId)?.name ?? tenantId

export const tenantIdForName = (name: string): string | undefined => {
  const all = [...accounts.tenants.values()].filter((t) => t.name === name)
  return (all.find((t) => accounts.isNamespace(t.id)) ?? all[0])?.id
}

export const retainedArtifact = (id: string): ArtifactItem | undefined => {
  const artifact = baseArtifacts().find((a) => a.id === id) ?? kernelState.graph.extraArtifacts.find((a) => a.id === id)
  return artifact ? artifactWithMetadata(artifact) : undefined
}

export const findArtifact = (id: string): ArtifactItem | undefined =>
  artifactIsTrashed(id) ? undefined : retainedArtifact(id)

export function socialSubjectSuspended(ref: SocialEntityRef): boolean {
  const visited = new Set<string>()
  let current: SocialEntityRef | undefined = ref
  while (current) {
    const key = `${current.kind}:${current.id}`
    if (visited.has(key)) return true
    visited.add(key)
    if (current.kind === 'artifact') return artifactIsTrashed(current.id)
    if (current.kind === 'discussion') {
      const id: string = current.id
      current = discussions.find((row) => row.id === id)?.anchor.ref
    } else if (current.kind === 'proposal') {
      const id: string = current.id
      current = socialProposals.find((row) => row.id === id)?.subject
    } else return false
  }
  return false
}

export function socialSubjectHasArtifactAncestor(ref: SocialEntityRef, artifactId: string): boolean {
  const visited = new Set<string>()
  let current: SocialEntityRef | undefined = ref
  while (current) {
    const key = `${current.kind}:${current.id}`
    if (visited.has(key)) return false
    visited.add(key)
    if (current.kind === 'artifact') return current.id === artifactId
    if (current.kind === 'discussion') {
      const id: string = current.id
      current = discussions.find((row) => row.id === id)?.anchor.ref
    } else if (current.kind === 'proposal') {
      const id: string = current.id
      current = socialProposals.find((row) => row.id === id)?.subject
    } else return false
  }
  return false
}

export function artifactDeletionCascade(artifactId: string) {
  const discussionsInCascade = discussions.filter((row) => socialSubjectHasArtifactAncestor(row.anchor.ref, artifactId))
  const discussionIds = new Set(discussionsInCascade.map((row) => row.id))
  const proposalsInCascade = socialProposals.filter((row) => socialSubjectHasArtifactAncestor(row.subject, artifactId))
  const proposalIds = new Set(proposalsInCascade.map((row) => row.id))
  const refs = new Set([
    `artifact:${artifactId}`,
    ...[...discussionIds].map((id) => `discussion:${id}`),
    ...[...proposalIds].map((id) => `proposal:${id}`),
  ])
  const shares = grants.filter((grant) => refs.has(`${grant.subject.kind}:${grant.subject.id}`))
  return { discussions: discussionsInCascade, proposals: proposalsInCascade, shares }
}

export function artifactDeletionFingerprint(artifact: ArtifactItem, tenantId: string): string {
  const cascade = artifactDeletionCascade(artifact.id)
  const currentLifecycle = artifactLifecycle.get(artifact.id) ?? { state: 'active', revision: 0, changedAt: 0 }
  const bodyHistory = artifactHistory.get(artifact.id) ?? []
  const stable = <T extends { id: string }>(rows: T[]): T[] => [...rows].sort((a, b) => a.id.localeCompare(b.id))
  const payload = {
    artifact: { ...artifact, projectId: kernelState.graph.artifactProject[artifact.id] ?? artifact.projectId },
    lifecycle: currentLifecycle,
    body: artifactBodies.get(artifact.id) ?? null,
    history: bodyHistory,
    metadata: artifactMetadata.get(artifact.id) ?? null,
    artifactProject: kernelState.graph.artifactProject[artifact.id] ?? null,
    artifactSource: kernelState.graph.artifactSource[artifact.id] ?? null,
    discussions: stable(cascade.discussions),
    proposals: stable(cascade.proposals),
    shares: stable(cascade.shares),
    tenantId,
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

export const registryVisible = <T extends { tenantId?: string }>(entry: T, tenantId?: string): boolean =>
  tenantId === undefined || entry.tenantId === undefined || entry.tenantId === tenantId

export const clampContributorRole = (role: ProjectRole, owningTenant: string | undefined, projectId: string): ProjectRole => {
  // Normalize an unknown/invalid role to the safe baseline first (defense in depth: POST
  // /commissions 400s an invalid role, but the op path casts the JSON body unchecked, so a
  // hand-crafted commission-agent op could carry e.g. 'superadmin' — which must never be stored,
  // else roleRank(invalid) = PROJECT_ROLES.length outranks 'owner' and rolePermits throws on the
  // absent ROLE_ACTIONS key. P8 review finding). Then apply the cross-tenant self-assign clamp.
  const safe: ProjectRole = PROJECT_ROLES.includes(role) ? role : 'writer'
  const projectOwner = findProject(projectId)?.tenantId ?? defaultTenantId()
  if (owningTenant !== undefined && owningTenant !== projectOwner && roleRank(safe) > roleRank('writer')) return 'writer'
  return safe
}

export const artifactTenant = (artifactId: string): string => findArtifact(artifactId)?.tenantId ?? defaultTenantId()

export const publicSharedProject = (p: Project): Project => ({
  ...p,
  sessionIds: [],
  contexts: [],
  scheduled: [],
  instructions: '',
})

export const projectDescription = (p: Project, g: RelationGraph): string =>
  g.projectDescriptions[p.id] ?? p.description

export function projectForTenant(p: Project, g: RelationGraph, tenantId: string): Project | undefined {
  const current = { ...p, description: projectDescription(p, g) }
  const ownerName = tenantName(publicProjectOwnerTenant(p, tenantId))
  if (rowVisibleTo(p, tenantId)) {
    return {
      ...current,
      instructions: g.projectInstructions[p.id] ?? p.instructions,
      ownerName,
      own: ownsGrantSubject(p, tenantId),
    }
  }
  if (p.shared !== true && grantedTierFor({ kind: 'project', id: p.id }, tenantId) === undefined) return undefined
  return { ...publicSharedProject(current), ownerName, own: false, tenantId: undefined }
}

export const publicCommission = (c: Commission): Commission => ({
  id: c.id,
  tenantId: c.tenantId,
  agentId: c.agentId,
  // Resolved at READ time (never stored, so it can't go stale on an agent rename): the
  // Contributor's display label — WHO contributes is exactly what the public face is for.
  agentLabel: WORKER_AGENTS.get(c.agentId)?.label,
  projectId: c.projectId,
  role: c.role,
})

export function projectGraphForTenant(g: RelationGraph, tenantId: string): RelationGraph {
  const projVisible = (pid: string): boolean => {
    const p = findProject(pid)
    return p ? rowVisibleTo(p, tenantId) : seedVisibleTo(tenantId)
  }
  const artVisible = (aid: string): boolean => {
    if (artifactIsTrashed(aid)) return false
    const a = findArtifact(aid)
    return a ? rowVisibleTo(a, tenantId) : seedVisibleTo(tenantId)
  }
  /** Keep the rows whose PROJECT VALUE the caller can see — but `null` is not a
   *  project id, it is the explicit "unfiled" override (contract/api.ts), so
   *  there is nothing to gate and it must survive. It didn't: `projVisible(null)`
   *  found no project and fell through to `seedVisibleTo`, which is true only for
   *  the default/flagship tenant — so every OTHER tenant's explicit unfile was
   *  stripped from the graph they receive. Latent rather than reported (a
   *  non-flagship tenant's sessions carry no seed project for the override to
   *  contradict), and surfaced by typechecking `server/`: the parameter said
   *  `Record<string, string>` while the contract says `string | null`. */
  const byProjValue = (m: Record<string, string | null>): Record<string, string | null> =>
    Object.fromEntries(Object.entries(m).filter(([, pid]) => pid === null || projVisible(pid)))
  const byProjKey = <V>(m: Record<string, V>): Record<string, V> =>
    Object.fromEntries(Object.entries(m).filter(([pid]) => projVisible(pid)))
  const byArtKey = <V>(m: Record<string, V>): Record<string, V> =>
    Object.fromEntries(Object.entries(m).filter(([aid]) => artVisible(aid)))
  const byScheduleKey = <V>(m: Record<string, V>): Record<string, V> =>
    Object.fromEntries(Object.entries(m).filter(([id]) => {
      const task = schedules.find((candidate) => candidate.id === id)
      return task !== undefined && (rowVisibleTo(task, tenantId) ||
        grantedTierFor({ kind: 'schedule', id }, tenantId) !== undefined)
    }))
  const standingApprovalOwned = (key: string): boolean => {
    // Historical keys retain old artifact names, so current graph values are
    // not sufficient. Match a registered stable id; ambiguous legacy ids fail
    // closed rather than guessing whose approval a prefix belongs to.
    const matches = schedules.filter((task) => scheduleApprovalKeyMatches(key, task.id))
    return matches.length === 1 && rowVisibleTo(matches[0]!, tenantId)
  }
  return {
    ...g,
    // A SHARED Project (P8) is visible to every tenant so a non-owner can see it exists and
    // commission onto it — but to a NON-owner it's REDACTED to public metadata: the join maps
    // below are already owner-scoped (projVisible), and the Project object's own membership
    // fields (`sessionIds`/`contexts`/`scheduled`/`instructions`) are stripped here too, else
    // the frozen object leaks the owner's session ids + count across the tenant boundary. The
    // owner keeps the full object.
    extraProjects: g.extraProjects.flatMap((p) => {
      const projected = projectForTenant(p, g, tenantId)
      return projected ? [projected] : []
    }),
    extraArtifacts: g.extraArtifacts.filter((a) => !artifactIsTrashed(a.id) && rowVisibleTo(a, tenantId)).map(artifactWithMetadata),
    sessionProject: byProjValue(g.sessionProject),
    // An artifact→project row needs the artifact visible; the value is gated on project
    // visibility ONLY when it's a real project id — `''` is the reducer's "unfiled"
    // sentinel (refile → projectId:null), not a project, so it must survive for the owner
    // (else the client resolves `artifactProject[id] ?? art.projectId` back to the original
    // project and the unfile silently snaps back in a non-default tenant's own view).
    artifactProject: Object.fromEntries(Object.entries(g.artifactProject).filter(([aid, pid]) => artVisible(aid) && (pid === '' || projVisible(pid)))),
    scheduleProject: byScheduleKey(byProjValue(g.scheduleProject)),
    scheduleArtifact: byScheduleKey(g.scheduleArtifact),
    scheduleSession: byScheduleKey(g.scheduleSession),
    scheduleExtraTools: byScheduleKey(g.scheduleExtraTools),
    standingApprovals: Object.fromEntries(Object.entries(g.standingApprovals).filter(([key]) => standingApprovalOwned(key))),
    projectContexts: byProjKey(g.projectContexts),
    projectInstructions: byProjKey(g.projectInstructions),
    // The description is the PUBLIC "about" (D26): unlike instructions (owner-scoped),
    // its row survives for any viewer of a SHARED project — the same visibility
    // the project object itself has in this projection. This map is an OVERRIDE
    // of the project record's own description, exactly as projectInstructions
    // overrides its instructions; the reader resolves map ?? record.
    projectDescriptions: Object.fromEntries(
      Object.entries(g.projectDescriptions).filter(([pid]) => {
        if (projVisible(pid)) return true
        const p = findProject(pid)
        return p !== undefined && (p.shared === true || grantedTierFor({ kind: 'project', id: pid }, tenantId) !== undefined)
      }),
    ),
    artifactSource: byArtKey(g.artifactSource),
  }
}

export const MODEL_PROVIDERS = new Map<string, ModelProvider>(SEED_PROVIDERS.map((p) => [p.id, structuredClone(p)]))

export const PROVIDER_CONFIGS = new Map<string, ProviderConfig>(SEED_PROVIDER_CONFIGS.map(([id, cfg]) => [id, structuredClone(cfg)]))

export const exactProviderById = (id?: string, viewerTenantId?: string): ModelProvider | undefined => {
  if (!id) return undefined
  const stored = MODEL_PROVIDERS.get(id)
  if (stored) return viewerTenantId && !registryVisible(stored, viewerTenantId) ? undefined : stored
  if (id.startsWith('bridge-provider-')) {
    return bridges
      .projectedProviders(viewerTenantId)
      .filter((p) => p.tenantId !== undefined || unstampedBridgeVisibleTo(viewerTenantId))
      .find((p) => p.id === id)
  }
  return undefined
}

export function bridgeProviderConfig(id?: string): ProviderConfig | undefined {
  if (!id || !id.startsWith('bridge-provider-')) return undefined
  const resolved = bridges.resolveProjectedProvider(id)
  if (!resolved || resolved.bridge.status !== 'online' || resolved.offering.descriptor.family !== 'model') {
    return { protocol: 'openai-responses' }
  }
  const desc = resolved.offering.descriptor
  if (desc.protocol === 'session-relay') return { kind: 'session' }
  const defaultModel = desc.defaultModelId ?? desc.models?.[0]?.id
  if (resolved.hasActiveDaemon) {
    return {
      protocol: desc.protocol,
      baseURL: `${BRIDGE_DAEMON_BASE_URL_PREFIX}${encodeURIComponent(resolved.bridge.id)}/offerings/${encodeURIComponent(resolved.offering.offeringId)}`,
      ...(defaultModel ? { model: defaultModel } : {}),
      replyOutputTokens: 8192,
      capabilities: { toolUse: true },
    }
  }
  const projected = bridges.projectedProviders().find((p) => p.id === id)
  if (!projected || projected.execution === 'unconfigured') return { protocol: 'openai-responses' }
  return {
    ...(desc.protocol === 'anthropic-messages' ? { protocol: desc.protocol } : {}),
    ...(defaultModel ? { model: defaultModel } : {}),
    ...(projected.replyOutputTokens ? { replyOutputTokens: projected.replyOutputTokens } : {}),
    capabilities: { toolUse: true },
  }
}

export const resolveProvider = (id?: string, viewerTenantId?: string): ModelProvider => {
  if (!id) return MODEL_PROVIDERS.get(DEFAULT_PROVIDER.id) ?? DEFAULT_PROVIDER
  const exact = exactProviderById(id, viewerTenantId)
  if (exact) return exact
  return MODEL_PROVIDERS.get(DEFAULT_PROVIDER.id) ?? DEFAULT_PROVIDER
}

export function validateProviderProtocolConfig(config: ProviderConfig): void {
  if (config.replyOutputTokens !== undefined && !isReplyOutputTokens(config.replyOutputTokens)) {
    throw new ProviderProbeError('replyOutputTokens must be an integer from 128 to 65536.')
  }
  if (config.protocol !== undefined && !isEndpointProtocol(config.protocol)) {
    throw new ProviderProbeError(`A provider protocol must be 'anthropic-messages' or 'openai-responses'.`)
  }
  if (config.protocol === 'openai-responses' && (!config.baseURL?.trim() || !config.model?.trim())) {
    throw new ProviderProbeError(`The OpenAI Responses protocol requires an explicit baseURL and model.`)
  }
}

export interface ScheduleBindingChoice {
  agent: Agent
  provider: ModelProvider
  modelId?: string
  effort?: string
  label: string
}

export function scheduleModelLabel(provider: ModelProvider, modelId?: string, effort?: string): string {
  const model = provider.models?.find((candidate) => candidate.id === (modelId ?? provider.defaultModelId))
  const modelFace = model?.label ?? provider.label
  const base = provider.id === DEFAULT_PROVIDER.id || !model ? modelFace : `${provider.label} · ${modelFace}`
  return effort ? `${base} · ${effort}` : base
}

export function scheduleEffort(provider: ModelProvider, modelId: string | undefined, effort: string | undefined): string | undefined {
  const config = PROVIDER_CONFIGS.get(provider.id) ?? bridgeProviderConfig(provider.id)
  const effectiveModelId = modelId ?? provider.defaultModelId ?? (config ? resolvedModelId(config) : undefined)
  const model = provider.models?.find((candidate) => candidate.id === effectiveModelId)
  const levels = effortLevelsFor(provider, model)
  if (effort !== undefined && levels.length > 0 && !levels.includes(effort)) {
    throw new ValidationError(`Provider '${provider.label}' does not offer effort '${effort}' for this model.`)
  }
  return levels.length === 0 ? undefined : effort
}

export function scheduleBindingChoice(
  task: Pick<ScheduledTask, 'tenantId' | 'agentId' | 'providerId' | 'modelId' | 'effort' | 'model'>,
  patch: Pick<SchedulePatch, 'agentId' | 'providerId' | 'modelId' | 'effort' | 'model'> = {},
  callerTenant?: string,
): ScheduleBindingChoice {
  const tenantId = task.tenantId ?? defaultTenantId()
  const agents = [...WORKER_AGENTS.values()].filter((agent) => registryVisible(agent, tenantId) || (callerTenant !== undefined && registryVisible(agent, callerTenant)))
  const agentId = patch.agentId ?? task.agentId ?? DEFAULT_AGENT.id
  const agent = agents.find((candidate) => candidate.id === agentId)
  if (!agent) throw new ValidationError(`No Agent '${agentId}' is available to this routine.`)
  const providers = callerTenant && callerTenant !== tenantId ? [...new Map([...getStore().listProviders(tenantId), ...getStore().listProviders(callerTenant)].map((p) => [p.id, p])).values()] : getStore().listProviders(tenantId)

  let providerId = patch.providerId ?? task.providerId ?? agent.providerId ?? DEFAULT_PROVIDER.id
  let modelId = patch.modelId === null
    ? undefined
    : patch.modelId ?? (patch.providerId !== undefined ? undefined : task.modelId)
  let effort = patch.effort === null
    ? undefined
    : patch.effort ?? ((patch.providerId !== undefined || patch.modelId !== undefined) ? undefined : task.effort)

  // Legacy/direct callers may still send the old composed label. Resolve it at
  // the boundary, then persist ids; an unknown face is a 400, never decoration.
  if (patch.model !== undefined && patch.providerId === undefined && patch.modelId === undefined) {
    const legacyLabel = patch.model
    const nonDefault = providers.find((provider) =>
      provider.id !== DEFAULT_PROVIDER.id &&
      (legacyLabel === provider.label || legacyLabel.startsWith(`${provider.label} · `)))
    const provider = nonDefault ?? providers.find((candidate) => candidate.id === DEFAULT_PROVIDER.id)
    const model = provider?.models?.find((candidate) => legacyLabel.split('·').some((part) => part.trim() === candidate.label))
    if (!provider || (!model && legacyLabel !== provider.label)) {
      throw new ValidationError(`Unknown routine model '${legacyLabel}'. Choose a provider/model from the live registry.`)
    }
    providerId = provider.id
    modelId = model?.id
    const levels = effortLevelsFor(provider, model)
    effort = levels.find((level) => legacyLabel.split('·').some((part) => part.trim() === level))
  }

  const provider = providers.find((candidate) => candidate.id === providerId)
  if (!provider) throw new ValidationError(`No endpoint provider '${providerId}' is available to this routine.`)
  if (provider.kind === 'session') {
    throw new ValidationError('Session providers cannot answer unattended routine runs; choose an endpoint provider.')
  }
  if (modelId) assertModelInCatalog(modelId, provider.id, agent.id)
  effort = scheduleEffort(provider, modelId, effort)
  return { agent, provider, modelId, effort, label: scheduleModelLabel(provider, modelId, effort) }
}

export function assertCatalogModels(models: ModelInfo[] | undefined): void {
  if (models === undefined) return
  if (!Array.isArray(models) || models.length === 0) {
    throw new ValidationError('`models` must be a non-empty array of catalog entries.')
  }
  const seen = new Set<string>()
  for (const m of models) {
    if (!m || typeof m.id !== 'string' || !m.id || typeof m.label !== 'string' || !m.label) {
      throw new ValidationError('Every catalog model needs a non-empty string `id` and `label`.')
    }
    if (seen.has(m.id)) throw new ValidationError(`Duplicate catalog model id '${m.id}'.`)
    seen.add(m.id)
  }
}

export function effectiveProviderOf(session?: Session): ModelProvider {
  return resolveProvider(session?.providerId ?? resolveAgent(session?.agentId).providerId)
}

export function modelChoicesOf(provider: ModelProvider): ModelInfo[] {
  if (provider.bridge) {
    return providerModelChoices(provider)
  }
  const config = PROVIDER_CONFIGS.get(provider.id)
  return providerModelChoices({
    ...provider, defaultModelId: resolvedModelId(config), execution: endpointExecution(config),
  })
}

export function assertModelInCatalog(modelId: string, providerId?: string, agentId?: string): void {
  const provider = resolveProvider(providerId ?? resolveAgent(agentId).providerId)
  if (modelChoicesOf(provider).some((m) => m.id === modelId)) return
  throw new ValidationError(
    provider.models?.length
      ? `Provider '${provider.label}' lists no model '${modelId}' — the pick must name a catalog entry.`
      : `Provider '${provider.label}' doesn't enumerate models — only its available configured model can be picked.`,
  )
}

export function sweepSessionModelPicks(): void {
  for (const s of SESSIONS) {
    if (!s.modelId) continue
    const provider = effectiveProviderOf(s)
    if (modelChoicesOf(provider).some((m) => m.id === s.modelId)) continue
    delete s.modelId
    s.metadataRevision = (s.metadataRevision ?? 0) + 1
    emit({ type: 'session.updated', session: s })
  }
}

export function replaceProviderModels(
  id: string,
  models: ModelInfo[],
  source: 'listed' | 'static',
  expectedRevision?: number,
): ModelProvider | undefined {
  const current = MODEL_PROVIDERS.get(id)
  if (!current) return undefined
  const currentRevision = current.connectionRevision ?? 0
  if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
    throw new ConflictError(
      `This provider connection changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
    )
  }
  assertCatalogModels(models)
  const next: ModelProvider = {
    ...current,
    models,
    catalogSource: source,
    connectionRevision: currentRevision + 1,
  }
  MODEL_PROVIDERS.set(id, next)
  sweepSessionModelPicks()
  emitProviderChanged(next)
  persist()
  return next
}

export const SYSTEM_PROMPT_LIB = new Map<string, SystemPromptEntry>(SYSTEM_PROMPTS.map((p) => [p.id, structuredClone(p)]))

export const REGISTRY_DEFAULTS = new Map<string, { providerId?: string; promptId?: string }>()

export const defaultsFor = (tenantId?: string) => REGISTRY_DEFAULTS.get(tenantId ?? defaultTenantId())

export function setRegistryDefault(field: 'providerId' | 'promptId', id: string | undefined, tenantId?: string): void {
  const key = tenantId ?? defaultTenantId()
  const next = { ...REGISTRY_DEFAULTS.get(key), [field]: id }
  if (next.providerId === undefined && next.promptId === undefined) REGISTRY_DEFAULTS.delete(key)
  else REGISTRY_DEFAULTS.set(key, next)
}

export function dropRegistryDefault(field: 'providerId' | 'promptId', id: string): void {
  for (const [key, value] of REGISTRY_DEFAULTS) {
    if (value[field] === id) setRegistryDefault(field, undefined, key)
  }
}

export const COMMISSIONS = new Map<string, Commission>(SEED_COMMISSIONS.map((c) => [c.id, structuredClone(c)]))

export function holderLabel(holder: string, ownerTenant?: string): string {
  const commission = COMMISSIONS.get(holder)
  if (!commission) return ownerTenant ? tenantName(ownerTenant) : holder
  return WORKER_AGENTS.get(commission.agentId)?.label ?? holder
}

export function holderRole(holder: string): ProjectRole | undefined {
  const commission = COMMISSIONS.get(holder)
  return commission ? commission.role ?? 'writer' : undefined
}

export const AUTHORITY_DIMENSIONS = ['tools', 'connectors', 'scopes'] as const

export function equivalentAuthority(left: Authority | undefined, right: Authority | undefined): boolean {
  return AUTHORITY_DIMENSIONS.every((dimension) => {
    const leftGrant = left?.[dimension]
    const rightGrant = right?.[dimension]
    if (unrestricted(leftGrant) || unrestricted(rightGrant)) {
      return unrestricted(leftGrant) && unrestricted(rightGrant)
    }
    return leftGrant!.length === rightGrant!.length && leftGrant!.every((value) => rightGrant!.includes(value))
  })
}

export function equivalentBudget(left: Budget | undefined, right: Budget | undefined): boolean {
  if (!left || !right) return left === right
  return left.windows.length === right.windows.length && left.windows.every((window) =>
    right.windows.some((candidate) => candidate.label === window.label && candidate.ceiling === window.ceiling),
  )
}

export function agentAuthorityCeiling(agent: Agent | undefined, provider: ModelProvider): Authority {
  return intersectAuthority(provider.authority ?? {}, agent?.authority ?? {})
}

export function selectedAgentAuthority(agent: Agent | undefined, provider: ModelProvider | undefined, tenantId: string): Authority {
  const parent = exactProviderById(agent?.providerId ?? DEFAULT_PROVIDER.id, tenantId)
  if (!agent || !provider || !parent || !registryVisible(agent, tenantId) ||
      !registryVisible(provider, tenantId) || !registryVisible(parent, tenantId)) {
    return { tools: [], connectors: [], scopes: [] }
  }
  return intersectAuthority(agentAuthorityCeiling(agent, parent), provider.authority ?? {})
}

export function reclampCommissionsOf(agent: Agent): void {
  const provider = resolveProvider(agent.providerId)
  const parentAuthority = agentAuthorityCeiling(agent, provider)
  const parentWindows = usageRegistry.budgetCeilings([provider.plan, agent.budget])
  for (const c of COMMISSIONS.values()) {
    if (c.agentId !== agent.id) continue
    const authority = c.authority ? clampAuthority(c.authority, parentAuthority) : c.authority
    const grant = c.grant ? clampBudget(c.grant, parentWindows) : c.grant
    if (equivalentAuthority(authority, c.authority) && equivalentBudget(grant, c.grant)) continue
    const next: Commission = {
      ...c,
      authority,
      grant,
      configurationRevision: (c.configurationRevision ?? 0) + 1,
    }
    COMMISSIONS.set(c.id, next)
    emit({ type: 'commission.changed', projectId: next.projectId })
  }
}

export function reclampAgentsOf(provider: ModelProvider): void {
  const parentWindows = usageRegistry.budgetCeilings([provider.plan])
  for (const a of WORKER_AGENTS.values()) {
    if ((a.providerId ?? DEFAULT_PROVIDER.id) !== provider.id) continue
    const authority = a.authority ? clampAuthority(a.authority, provider.authority ?? {}) : a.authority
    const budget = a.budget ? clampBudget(a.budget, parentWindows) : a.budget
    if (equivalentAuthority(authority, a.authority) && equivalentBudget(budget, a.budget)) {
      // An inherited dimension or window can narrow without changing the Agent's
      // sparse definition. Contributors still need the complete parent ceilings.
      reclampCommissionsOf(a)
      continue
    }
    const next: Agent = { ...a, authority, budget, revision: (a.revision ?? 0) + 1 }
    WORKER_AGENTS.set(a.id, next)
    reclampCommissionsOf(next) // transitively re-clamp this agent's Contributors
    emitAgentChanged(next)
  }
}

export const CONTEXT_TYPES: ContextTypeId[] = ['files', 'photos', 'folder', 'repo', 'connector', 'mcp']

export const seedFsRecents = (): { files: string[]; photos: string[]; folder: string[] } => {
  const cat = cloudReader.list()
  // Failed demo suggestion seeding must not prevent startup. Live catalog
  // reads below still preserve this unavailable result instead of returning [].
  if (!cat) return { files: [], photos: [], folder: [] }
  const key = (id: string) => fsRecentKey(CLOUD_SOURCE.id, id)
  return {
    files: cat.files.slice(0, 6).map((f) => key(f.id)),
    photos: cat.photos.slice(0, 7).map((p) => key(p.id)),
    folder: cat.folders.slice(0, 6).map((d) => key(d.id)),
  }
}

export const seedContextRecents = (): RecentsSnapshot => {
  const fsSeed = seedFsRecents()
  const out = {} as RecentsSnapshot
  for (const t of CONTEXT_TYPES) {
    out[t] =
      t === 'connector'
        ? [...CONNECTED_CONNECTOR_IDS]
        : t === 'mcp'
          ? [...CONNECTED_MCP_IDS]
          : t === 'files' || t === 'photos' || t === 'folder'
            ? fsSeed[t]
            : [...DEFAULT_RECENT_IDS[t]]
  }
  return out
}

export const contextRegistry = createContextRegistry({
  seedContexts: SAVED_CONTEXTS,
  seedRecents: seedContextRecents(),
  defaultTenantId,
})

export const mcpConnectionRegistry = createMcpConnectionRegistry()

export const routineMcpRegistry = new RoutineMcpRegistry()

export const commissionMcpRegistry = new CommissionMcpRegistry()

export const demoPartnerConfig = demoPartnerConfiguration()

export const demoPartnerFiles = demoPartnerConfig ? storageFilePath() + '.task-partner-demo' : undefined

export const demoPartners = demoPartnerFiles ? createDemoPartnerBootstrap({
  keyDirectory: demoPartnerFiles,
  enabled: () => kernelState.worldMode === 'demo',
}) : undefined

export const taskAudience: typeof deploymentAudience = env =>
  demoPartners && kernelState.worldMode === 'demo' ? demoPartnerAudience(env) : deploymentAudience(env)

export const taskPartners = new PartnerRegistry({ ...demoPartners?.registryOptions, changed: persist, audience: taskAudience,
  // Site operators are maintainers (identity.ts); an applicant learns when nobody can review.
  reviewersConfigured: () => !!(process.env.MAINTAINERS ?? '').trim() })

export const partnerWork: PartnerWorkService = new PartnerWorkService({
  directory: taskPartners, changed: persist,
  tenantLabel: tenantName,
  onPublish: view => {
    const nativeCount = openSubGoals.filter(item => item.projectId === view.projectId && item.status === 'open').length
    if (nativeCount + partnerWork.publishedThreads(view.projectId).filter(item => item.status === 'open').length > MAX_OPEN_WORK_PER_PROJECT)
      throw new PartnerRegistryError(409, 'backlog_full', 'This Project has reached its open-work limit.')
  },
  onBacklogChanged: (item, transition) => {
    const allowed = [...workItemAudience(item)].filter(tenant => getStore().grantSubjectVisible({kind:'project',id:item.projectId},tenant))
    if (transition === 'posted') {
      notifyTenants(allowed, item.postedByTenant!, {
        kind: 'work.posted', actor: item.postedBy, projectId: item.projectId,
        projectName: findProject(item.projectId)?.name ?? '', subGoal: item.subGoal, workItemId: item.id,
      })
    } else if (transition === 'closed') {
      for (const tenantId of allowed) appendNotification(tenantId, {
        kind: item.status === 'done' ? 'work.resolved' : 'work.retracted', actor: 'Agent Commons',
        projectId: item.projectId, projectName: findProject(item.projectId)?.name ?? '',
        subGoal: item.subGoal, workItemId: item.id,
      })
    }
    emit({ type: 'openwork.changed', projectId: item.projectId })
  },
  get audience() { return taskAudience('production') },
  canAccessProject: (actor, projectId): boolean => getStore().grantSubjectVisible({ kind: 'project', id: projectId }, actor.tenantId),
  verifyRecovery: verifyOfflineStatement,
})

export const mcpActivityAuthorities = new Map<string, McpActivityAuthority>()

export const mcpInputFlows = new Map<string, McpInputFlow>()

export const mcpActivityAuthorityKey = (sessionId: string, activityId: string) => JSON.stringify([sessionId, activityId])

export function discardMcpActivityAuthorities(sessionId: string): void {
  for (const [key, authority] of mcpActivityAuthorities) if (authority.sessionId === sessionId) mcpActivityAuthorities.delete(key)
  for (const [key, flow] of mcpInputFlows) if (flow.sessionId === sessionId) mcpInputFlows.delete(key)
}

export function commissionMcpLiveSource(id: string, viewerTenant: string, actorUserId: string,
  selection?: CommissionMcpModelSelection): CommissionMcpLiveSource | undefined {
  const commission = COMMISSIONS.get(id)
  const owner = getStore().commissionOwnerTenant(id)
  if (!commission || !owner || !tenantWritesAs(viewerTenant, owner) || activeMcpActor(owner, actorUserId) !== actorUserId) return undefined
  const agent = WORKER_AGENTS.get(commission.agentId)
  const project = getStore().listProjects(owner).find(row => row.id === commission.projectId)
  const projectOwner = findProject(commission.projectId)?.tenantId ?? defaultTenantId()
  if (!agent || !project || (projectOwner !== owner && !project.shared)) return undefined
  const parentProvider = getStore().listProviders(owner).find(row => row.id === (agent.providerId ?? DEFAULT_PROVIDER.id))
  const provider = selection && getStore().listProviders(owner).find(row => row.id === selection.providerId)
  let execution: DispatchBinding | null = null
  let blockedReason: string | null = 'Choose an endpoint model before reviewing this permission.'
  if (selection) {
    const parsed = parseRealDispatchInput({ title: 'Commission work', execution: {
      agentId: agent.id, providerId: selection.providerId, modelId: selection.modelId } })
    if (parsed && provider && provider.kind !== 'session' && ['configured', 'mock'].includes(provider.execution ?? '')) {
      try { assertModelInCatalog(parsed.execution.modelId, provider.id, agent.id); execution = parsed.execution; blockedReason = null }
      catch { blockedReason = 'The selected model is no longer available. Choose a current endpoint model.' }
    } else blockedReason = 'Connect an endpoint provider and choose an available model.'
  }
  if (!parentProvider) blockedReason = 'The Agent’s configured provider is unavailable.'
  if (!getStore().commissionRolePermits(id, 'read') || !getStore().commissionRolePermits(id, 'reserve') || !getStore().commissionRolePermits(id, 'fire')) {
    blockedReason = 'This Contributor needs a role that can read, reserve and perform Project work.'
  }
  const ceilings = [parentProvider?.authority ?? {}, agent.authority ?? {}, commission.authority ?? {}, provider?.authority ?? {}]
  const tools = getStore().mcpConnections(owner, actorUserId)
    .filter(connection => connection.status === 'connected' && connection.execution === 'approval-required' &&
      (connection.transport === 'stdio' ? mcpRuntimeCapabilities().localProcesses === true :
        ['none', 'device-bearer', 'device-oauth'].includes(connection.authentication ?? '')))
    .flatMap(connection => connection.tools.filter(tool => connection.executableTools?.includes(tool.name) &&
      getStore().commissionCanReach(id, 'connectors', tool.name) && ceilings.every(authority => authorityAdmits(authority, 'connectors', tool.name)))
      .map(tool => ({ connectionId: connection.id, connectionRevision: connection.revision,
        connectionLabel: connection.label, schemaHash: mcpToolSchemaHash(tool), tool,
        ...(connection.transport === 'stdio' ? { transport: 'stdio' as const } : {}) })))
  if (!blockedReason && !tools.length) blockedReason = 'No inspected MCP tool is admitted by this Project and Contributor.'
  const audience = grants.filter(row => row.subject.kind === 'project' && row.subject.id === project.id)
    .sort((a, b) => a.id.localeCompare(b.id)).map(row => ({ id: row.id, audience: row.audience, tier: row.tier,
      audienceTenant: row.audienceTenant, redeemedBy: row.redeemedBy ?? [] }))
  return { scope: { tenantId: owner, ownerUserId: actorUserId, commissionId: id, projectId: project.id, agentId: agent.id },
    tenantId: owner, ownerUserId: actorUserId, commission, agent, project, provider, parentProvider, execution,
    projectContext: kernelState.graph.projectContexts[project.id] ?? [], audience, tools, blockedReason }
}

export type CommissionMcpLiveReviewCache = Map<string, { source: CommissionMcpLiveSource; reviewHash: string } | null>

export type CommissionMcpPolicyRow = ReturnType<CommissionMcpRegistry['snapshot']>['policies'][number]

export function commissionMcpApprovedToolForWork(item: StoredOpenSubGoal, row: CommissionMcpPolicyRow, now: number,
  usedByRevision: ReadonlyMap<string, number>, liveReviewCache: CommissionMcpLiveReviewCache): boolean {
  const approval = row.policy.approval
  if (!approval || now < approval.approvedAt || now >= approval.expiresAt ||
      !approval.tools.some(tool => tool.toolName === item.target)) return false
  const revisionKey = JSON.stringify([row.tenantId, row.ownerUserId, row.commissionId, row.policy.revision])
  if ((usedByRevision.get(revisionKey) ?? 0) >= approval.maxWorkItems) return false
  const reviewKey = JSON.stringify([row.tenantId, row.ownerUserId, row.commissionId])
  let liveReview = liveReviewCache.get(reviewKey)
  if (liveReview === undefined) {
    const source = commissionMcpLiveSource(row.commissionId, row.tenantId, row.ownerUserId, approval.execution)
    const facts = source && commissionMcpReviewFacts(source)
    const current = !!source && !!facts && !source.blockedReason &&
      approval.configurationRevision === (source.commission.configurationRevision ?? 0) &&
      approval.reviewHash === facts.reviewHash && approval.tools.every(tool => source.tools.some(available =>
        available.connectionId === tool.connectionId && available.connectionRevision === tool.connectionRevision &&
        available.tool.name === tool.toolName && available.schemaHash === tool.schemaHash) &&
        (() => {
          const connection = getStore().mcpConnection(tool.connectionId, row.tenantId, row.ownerUserId)
          return commissionMcpToolPermitted(row, tool, connection, mcpRuntimeCapabilities().localProcesses === true)
        })())
    liveReview = current && source && facts ? { source, reviewHash: facts.reviewHash } : null
    liveReviewCache.set(reviewKey, liveReview)
  }
  if (!liveReview) return false
  return liveReview.source.tools.some(tool => tool.tool.name === item.target &&
    approval.tools.some(allowed => allowed.connectionId === tool.connectionId &&
      allowed.connectionRevision === tool.connectionRevision && allowed.schemaHash === tool.schemaHash &&
      allowed.toolName === tool.tool.name))
}

export function commissionMcpHasCurrentWorkAuthority(item: StoredOpenSubGoal): boolean {
  if (item.status !== 'open' || item.type !== 'mcp.mutate' ||
      !openSubGoals.some(row => row.projectId === item.projectId && row.id === item.id && row.status === 'open' &&
        row.type === 'mcp.mutate' && row.target === item.target)) return false
  const state = commissionMcpRegistry.snapshot()
  const workId = commissionMcpClaimId(item.projectId, item.id)
  if (state.claims.some(claim => claim.id === workId) || (state.blockedWork ?? []).includes(workId)) return false
  const current = new Map<string, typeof state.policies[number]>()
  for (const row of state.policies) {
    if (row.projectId !== item.projectId) continue
    const key = JSON.stringify([row.tenantId, row.ownerUserId, row.commissionId])
    const prior = current.get(key)
    if (!prior || prior.policy.revision < row.policy.revision) current.set(key, row)
  }
  const usedByRevision = new Map<string, number>()
  for (const claim of state.claims) {
    const key = JSON.stringify([claim.permission.tenantId, claim.permission.ownerUserId,
      claim.permission.commissionId, claim.permission.policy.revision])
    usedByRevision.set(key, (usedByRevision.get(key) ?? 0) + 1)
  }
  const liveReviewCache: CommissionMcpLiveReviewCache = new Map()
  const policies = [...current.values()].filter(row => row.policy.approval)
    .sort((a, b) => a.commissionId.localeCompare(b.commissionId))
  const now = Date.now()
  return policies.some(row => commissionMcpApprovedToolForWork(item, row, now, usedByRevision, liveReviewCache))
}

export function commissionMcpWorkCandidates() {
  const now = Date.now()
  const state = commissionMcpRegistry.snapshot()
  const current = new Map<string, typeof state.policies[number]>()
  for (const row of state.policies) {
    const key = JSON.stringify([row.tenantId, row.ownerUserId, row.commissionId])
    const prior = current.get(key)
    if (!prior || prior.policy.revision < row.policy.revision) current.set(key, row)
  }
  const active = dispatch.filter(run => run.execution?.state === 'running')
    .map(run => ({ tenantId: run.tenantId ?? defaultTenantId(), agentId: run.execution!.agentId }))
  active.push(...state.claims.filter(commissionMcpClaimActive)
    .map(claim => ({ tenantId: claim.permission.tenantId, agentId: claim.permission.agentId })))
  const globalSlots = Math.max(0, 4 - active.length)
  if (globalSlots === 0) return [] as CommissionMcpQueueCandidate[]

  const tenantCounts = new Map<string, number>()
  const activeTenantAgents = new Set<string>()
  for (const row of active) {
    tenantCounts.set(row.tenantId, (tenantCounts.get(row.tenantId) ?? 0) + 1)
    activeTenantAgents.add(JSON.stringify([row.tenantId, row.agentId]))
  }
  const usedByRevision = new Map<string, number>()
  for (const claim of state.claims) {
    const key = JSON.stringify([claim.permission.tenantId, claim.permission.ownerUserId,
      claim.permission.commissionId, claim.permission.policy.revision])
    usedByRevision.set(key, (usedByRevision.get(key) ?? 0) + 1)
  }
  const claimedWork = new Set(state.claims.map(claim => claim.id))
  const blockedWork = new Set(state.blockedWork ?? [])
  const policiesByProject = new Map<string, typeof state.policies>()
  for (const row of current.values()) {
    if (!row.policy.approval) continue
    const policies = policiesByProject.get(row.projectId) ?? []
    policies.push(row)
    policiesByProject.set(row.projectId, policies)
  }
  for (const policies of policiesByProject.values()) policies.sort((a, b) => a.commissionId.localeCompare(b.commissionId))
  // FIFO by post time, with stable identity tie-breakers. This order is shared
  // across Agent scopes so an old backlog item is not hidden by a later post.
  const pendingWork = openSubGoals.filter(item => item.status === 'open' && item.type === 'mcp.mutate')
    .sort((a, b) => a.postedAt - b.postedAt || a.projectId.localeCompare(b.projectId) || a.id.localeCompare(b.id))
  const liveReviewCache: CommissionMcpLiveReviewCache = new Map()
  const candidates: CommissionMcpQueueCandidate[] = []
  const selectedTenantAgents = new Set<string>()
  for (const item of pendingWork) {
    if (candidates.length >= globalSlots) break
    if (claimedWork.has(commissionMcpClaimId(item.projectId, item.id)) || blockedWork.has(commissionMcpClaimId(item.projectId, item.id))) continue
    for (const row of policiesByProject.get(item.projectId) ?? []) {
      if (candidates.length >= globalSlots) break
      const tenantAgent = JSON.stringify([row.tenantId, row.agentId])
      if ((tenantCounts.get(row.tenantId) ?? 0) >= 2 || activeTenantAgents.has(tenantAgent) ||
          selectedTenantAgents.has(tenantAgent)) continue
      if (!commissionMcpApprovedToolForWork(item, row, now, usedByRevision, liveReviewCache)) continue
      candidates.push({ commissionId: row.commissionId, tenantId: row.tenantId, userId: row.ownerUserId,
        projectId: row.projectId, agentId: row.agentId, itemId: item.id })
      selectedTenantAgents.add(tenantAgent)
      tenantCounts.set(row.tenantId, (tenantCounts.get(row.tenantId) ?? 0) + 1)
      // One pending job per tenant/Agent in a projection. Further work for
      // this Agent is reconsidered after its durable attempt occupies history.
      break
    }
  }
  return candidates
}

export function routineMcpFacts(task: ScheduledTask): { reviewHash: string; disclosures: string[] } {
  const owner = task.tenantId ?? defaultTenantId()
  const artifact = kernelState.graph.extraArtifacts.find(row => row.sourceScheduleId === task.id && (row.tenantId ?? defaultTenantId()) === owner)
  const projectId = kernelState.graph.scheduleProject[task.id] ?? null
  // This legacy relation stores a display label, never an existing Session ID.
  const sessionLabel = kernelState.graph.scheduleSession[task.id] ?? null
  const refs: SocialEntityRef[] = [{ kind: 'schedule', id: task.id }]
  if (artifact) refs.push({ kind: 'artifact', id: artifact.id })
  if (projectId) refs.push({ kind: 'project', id: projectId })
  // Results also land in each run's real conversation. Its independent grants
  // can change while a model call is in flight; publication must recheck them.
  for (const run of task.runs) refs.push({ kind: 'session', id: runSessionId(task.id, run.id) })
  const audience = refs.flatMap(ref => grants.filter(row => row.subject.kind === ref.kind && row.subject.id === ref.id))
    .sort((a, b) => a.id.localeCompare(b.id))
  const agent = WORKER_AGENTS.get(task.agentId ?? DEFAULT_AGENT.id)
  const provider = exactProviderById(task.providerId ?? agent?.providerId ?? DEFAULT_PROVIDER.id, owner)
  // Reputation, forks, publication history, and provider online/secret telemetry
  // are activity/provenance, not the configuration this permission reviewed.
  // Keep this projection explicit so those fields cannot silently enter the hash.
  const reviewedAgent = agent ? {
    id: agent.id, revision: agent.revision ?? 0, tenantId: agent.tenantId ?? null,
    label: agent.label, systemPrompt: agent.systemPrompt, instructions: agent.instructions,
    tools: agent.tools, providerId: agent.providerId ?? null,
    authority: agent.authority ?? null, budget: agent.budget ?? null,
  } : null
  const reviewedProvider = (row: ModelProvider | undefined) => row ? {
    id: row.id, tenantId: row.tenantId ?? null, kind: row.kind ?? 'endpoint',
    definitionRevision: row.definitionRevision ?? 0, connectionRevision: row.connectionRevision ?? 0,
    label: row.label, modelFamily: row.modelFamily, effortLevels: row.effortLevels,
    models: row.models ?? null, catalogSource: row.catalogSource ?? null,
    plan: row.plan ?? null, authority: row.authority ?? null,
    defaultModelId: row.defaultModelId ?? null,
  } : null
  const parentProviderId = agent?.providerId ?? DEFAULT_PROVIDER.id
  const project = projectId ? findProject(projectId) : undefined
  const reviewHash = createHash('sha256').update(routineMcpJsonText({
    owner, routineId: task.id, definitionRevision: task.revision ?? 0,
    artifact: kernelState.graph.scheduleArtifact[task.id] ?? null, projectId, sessionLabel,
    extraTools: kernelState.graph.scheduleExtraTools[task.id] ?? [],
    // Public definition and authority changes require fresh review too.
    agent: reviewedAgent, provider: reviewedProvider(provider),
    // Ordinary same-provider approvals retain their exact hash. An override
    // also reviews its inherited parent, including a sparse Agent's live shrink.
    ...(parentProviderId !== provider?.id
      ? { parentProvider: reviewedProvider(exactProviderById(parentProviderId, owner)) } : {}),
    project: project ? { id: project.id, shared: project.shared ?? false } : null,
    audience: audience.map(row => ({ id: row.id, subject: row.subject, audience: row.audience, tier: row.tier,
      audienceTenant: row.audienceTenant, redeemedBy: row.redeemedBy ?? [] })),
  })).digest('hex')
  const spec = parseScheduledArtifactSpec(kernelState.graph.scheduleArtifact[task.id])
  return { reviewHash, disclosures: [
    `The Routine uses ${agent?.label ?? 'its selected Agent'} and ${provider?.label ?? 'its selected provider'}. Tool arguments are sent to the selected external MCP servers; results return to the model provider.`,
    `Run summaries and model output follow this Routine’s sharing and each run conversation’s independent sharing. Permission management and workspace-connection receipts stay with this workspace; personal OAuth and local-program tool choices and exact receipts stay private to their approver.`,
    spec ? `Successful output also updates ${spec.kind === 'doc' ? 'Document' : spec.kind === 'sheet' ? 'Sheet' : 'Slides'} “${spec.name}”, with that artifact’s current sharing.` : 'No standing artifact output is configured.',
    ...(projectId ? [`Project destination: ${project?.name ?? projectId}.`] : []),
    ...(project?.shared ? ['This destination Project is publicly shared. Its public definition is visible beyond its explicit grants.'] : []),
    ...(sessionLabel ? [`Configured conversation label: ${sessionLabel}. Each run creates its own conversation; this label is not an existing conversation destination.`] : []),
    audience.length ? `Current destination sharing: ${audience.map(row => `${row.subject.kind} → ${row.audience.kind === 'link' ? 'shared-link recipients' : tenantName(row.audienceTenant)} (${row.tier})`).join('; ')}.` : 'No additional share grants are configured on these destinations.',
    'External services and the model provider may charge fees. Call limits are not monetary caps. Each attempt consumes a slot, including a pre-submit refusal.',
    'OAuth calls use the approving person’s external account and require their continued workspace membership. Signing in or attaching a connection does not approve unattended calls. Personal tool choices and exact receipts stay private; authorized workspace members can revoke or replace the grant using their own connections.',
    'Local programs require separate unattended-call approval and the approving person’s continued workspace membership. They run with normal operating-system access and may act during startup before a tool call. Tool and call limits are not a process sandbox. Failed local attempts pause the Routine for review, even without a tool result.',
    'Changing the Routine, its Agent/provider, destinations, sharing, or selected tool definitions requires renewed review. Uncertain external calls pause the Routine and are never automatically repeated.',
  ] }
}

export function pauseRoutineForReview(task: ScheduledTask, next: string): void {
  routineMcpRegistry.suspend(task.tenantId ?? defaultTenantId(), task.id)
  if (task.next !== next || task.enabled) task.revision = (task.revision ?? 0) + 1
  task.enabled = false
  task.next = next
  delete task.nextFireAt
  emit({ type: 'schedule.changed', taskId: task.id, tenantId: task.tenantId })
}

export function pauseRoutineMcp(task: ScheduledTask): void {
  pauseRoutineForReview(task, 'Paused — review external calls')
}

export const sessionContextBindings = new Map<string, SessionContext[]>([
  ['auth-refactor', [{ id: 'repo-auth', type: 'repo', label: 'auth-service', scope: '~/projects/auth-service' }]],
])

export const sessionWorkspaces = new Map<string, SessionWorkspace>()

export const sessionWorkspaceRevisions = new Map<string, number>()

export function titleFrom(firstMessage?: string): string {
  const text = (firstMessage ?? '').trim().replace(/\s+/g, ' ')
  if (!text) return 'New session'
  return text.length > 48 ? `${text.slice(0, 48).trimEnd()}…` : text
}

export function eventForSubscribers(e: ServerEvent): ServerEvent {
  if (e.type === 'project.changed') {
    return { type: e.type, projectId: e.projectId, scope: e.scope }
  }
  if (e.type !== 'session.updated' && e.type !== 'session.removed') return e
  return {
    type: e.type,
    session: {
      id: e.session.id,
      ...(e.session.tenantId ? { tenantId: e.session.tenantId } : {}),
    },
  }
}

export function publishEvent(e: ServerEvent): void {
  const projected = eventForSubscribers(e)
  const seq = eventlog.record(projected)
  for (const fn of listeners) {
    try {
      fn(projected, seq)
    } catch {
      /* a dead channel shouldn't break the others */
    }
  }
}

export function scopeRelayEventAtEmission(e: ServerEvent): ServerEvent {
  if (e.type !== 'relay.connected' && e.type !== 'relay.disconnected' && e.type !== 'relay.activity') return e
  if (e.tenantId !== undefined) return e
  const tenantId = MODEL_PROVIDERS.get(e.providerId)?.tenantId
  return tenantId ? { ...e, tenantId } : e
}

export function emit(e: ServerEvent): void {
  const scoped = scopeRelayEventAtEmission(e)
  if (kernelState.mutationBatchDepth > 0) {
    kernelState.mutationBatchEvents.push(scoped)
    return
  }
  publishEvent(scoped)
}

export function emitProjectChanged(project: Project, wasPublic = false): void {
  emit({
    type: 'project.changed',
    projectId: project.id,
    scope: wasPublic || project.shared === true ? 'public' : 'readers',
  })
}

export function emitAgentChanged(agent: Agent, directoryAffected = agent.published === true): void {
  emit(directoryAffected
    ? { type: 'agent.changed', agentId: agent.id, scope: 'directory' }
    : {
        type: 'agent.changed',
        agentId: agent.id,
        scope: 'owner',
        ...(agent.tenantId ? { tenantId: agent.tenantId } : {}),
      })
}

export function emitProviderChanged(provider: ModelProvider): void {
  emit({
    type: 'provider.changed',
    providerId: provider.id,
    ...(provider.tenantId ? { tenantId: provider.tenantId } : {}),
  })
}

export function emitSystemPromptChanged(prompt: SystemPromptEntry): void {
  emit({
    type: 'systemprompt.changed',
    systemPromptId: prompt.id,
    ...(prompt.tenantId ? { tenantId: prompt.tenantId } : {}),
  })
}

export function mintSession(
  input: {
    id: string
    title: string
    preview: string
    tenantId?: string
    agentId?: string
    providerId?: string
    modelId?: string
    connectors?: Connector[]
    scheduledRunOf?: { taskId: string; taskName: string }
    forkedFrom?: { sessionId: string; title: string; atMessageId: string }
    messages?: Message[]
    /** Row timestamps (an agent session is stamped with its run's `at`, so seeded
     *  history keeps its fixture chronology); default = now. */
    at?: number
  },
  opts?: { quiet?: boolean },
): Session {
  const now = input.at ?? Date.now()
  const session: Session = {
    id: input.id,
    title: input.title,
    caps: ['chat'],
    agentId: input.agentId ?? DEFAULT_AGENT.id,
    ...(input.providerId ? { providerId: input.providerId } : {}),
    ...(input.modelId ? { modelId: input.modelId } : {}),
    // Tenancy: stamped when the initiator carries one (a human create always does;
    // an agent session mirrors its ROUTINE's stamp verbatim, so an unstamped
    // flagship seed keeps the two-faces visibility rule — F2/PD9, seedVisibleTo).
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(input.connectors ? { connectors: input.connectors } : {}),
    ...(input.scheduledRunOf ? { scheduledRunOf: input.scheduledRunOf } : {}),
    ...(input.forkedFrom ? { forkedFrom: input.forkedFrom } : {}),
    preview: input.preview,
    messages: input.messages ?? [],
    status: 'active',
    environment: 'local',
    createdAt: now,
    updatedAt: now,
    metadataRevision: 0,
  }
  // Agent sessions append (the sessions LIST excludes them — they surface through
  // the Scheduled rail/feed — so seed-list order must not shift under them);
  // human sessions lead the list, newest first.
  if (session.scheduledRunOf) SESSIONS.push(session)
  else SESSIONS.unshift(session)
  if (!opts?.quiet) {
    emit({ type: 'session.updated', session })
    persist()
  }
  return session
}

export const RUN_RECAP_MESSAGE_ID = 'm2'

export const RUN_HISTORY_CAP = 50

export const TOOL_ACTIVITY_INFLIGHT = new Set<string>()

export function taskForRun(task: ScheduledTask, run: ScheduledRun): ScheduledTask {
  if (!run.execution) return task
  return {
    ...task,
    trigger: run.execution.trigger,
    prompt: run.execution.prompt,
    steps: run.execution.steps,
    delivery: run.execution.delivery,
    agentId: run.execution.agentId,
    providerId: run.execution.providerId,
    modelId: run.execution.modelId,
    effort: run.execution.effort,
  }
}

export function ensureRunSession(task: ScheduledTask, run: ScheduledRun, opts?: { quiet?: boolean }): Session {
  const id = runSessionId(task.id, run.id)
  const existing = SESSIONS.find((s) => s.id === id)
  if (existing) {
    if (task.tenantId) existing.tenantId = task.tenantId
    else delete existing.tenantId
    if (existing.scheduledRunOf && existing.scheduledRunOf.taskName !== task.name) {
      existing.scheduledRunOf = { taskId: task.id, taskName: task.name }
    }
    return existing
  }
  const authored = taskForRun(task, run)
  return mintSession(
    {
      id,
      title: task.name,
      preview: run.summary,
      tenantId: task.tenantId,
      agentId: authored.agentId,
      providerId: authored.providerId,
      modelId: authored.modelId,
      connectors: connectorsFor(authored),
      scheduledRunOf: { taskId: task.id, taskName: task.name },
      messages: [{ id: 'm1', role: 'user', content: runPrompt(authored) }],
      at: run.at,
    },
    opts,
  )
}

export function settleRunSession(task: ScheduledTask, run: ScheduledRun, opts?: { quiet?: boolean }): void {
  if (run.status === 'running') return
  const session = ensureRunSession(task, run, opts)
  // Idempotency keys on the RECAP itself (its fixed id), not "any assistant
  // turn" — a follow-up exchange that lands while the run is still executing
  // must not swallow the run's primary output.
  if ((session.messages ?? []).some((m) => m.id === RUN_RECAP_MESSAGE_ID)) return
  const message: Message = { id: RUN_RECAP_MESSAGE_ID, role: 'assistant', content: runRecap(taskForRun(task, run), run) }
  applyMessage(session, message, opts?.quiet ? run.at : Date.now())
  if (!opts?.quiet) {
    emit({ type: 'session.updated', session })
    persist()
  }
}

export function retireOldRuns(task: ScheduledTask): void {
  if (task.runs.length <= RUN_HISTORY_CAP) return
  const retired = task.runs.slice(RUN_HISTORY_CAP)
  task.runs = task.runs.slice(0, RUN_HISTORY_CAP)
  routineMcpRegistry.retainRuns(task.tenantId ?? defaultTenantId(), task.id, new Set(task.runs.map(run => run.id)))
  const goneIds = new Set(retired.map((r) => runSessionId(task.id, r.id)))
  for (let j = SESSIONS.length - 1; j >= 0; j -= 1) {
    if (goneIds.has(SESSIONS[j].id)) {
      discardMcpActivityAuthorities(SESSIONS[j].id)
      SESSIONS.splice(j, 1)
    }
  }
}

export function materializeRunSessions(): void {
  for (const task of schedules) {
    retireOldRuns(task)
    for (const run of task.runs) {
      ensureRunSession(task, run, { quiet: true })
      settleRunSession(task, run, { quiet: true })
    }
  }
}

export function applyMessage(session: Session, message: Message, at = Date.now()): void {
  session.messages = [...(session.messages ?? []), message]
  session.preview = message.content.slice(0, 120)
  session.updatedAt = at
}

export const bridges = new BridgeRegistry(emit, () => defaultTenantId())

if (NATIVE) {
  bridges.seed(kernelState.worldMode === 'demo' ? LOCAL_BRIDGE_SEED : LOCAL_BRIDGE_CLEAN_SEED, { pin: true })
}

if (kernelState.worldMode === 'demo') {
  bridges.seed(DEMO_VPC_BRIDGE_SEED, { pin: true })
}

export const journal = new BridgeJournal(emit)

export function summarizeBridgeDaemonToolOutput(output: unknown, fallbackLabel: string): string {
  if (typeof output === 'string' && output.trim()) return output.trim()
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const rec = output as Record<string, unknown>
    if (Array.isArray(rec.content)) {
      const parts = rec.content
        .map((item) =>
          item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string'
            ? (item as { text: string }).text.trim()
            : '',
        )
        .filter(Boolean)
      if (parts.length > 0) return parts.join('\n')
    }
    if (typeof rec.summary === 'string' && rec.summary.trim()) return rec.summary.trim()
    if (typeof rec.text === 'string' && rec.text.trim()) return rec.text.trim()
    if (typeof rec.content === 'string' && rec.content.trim()) return rec.content.trim()
    if (rec.result !== undefined) return summarizeBridgeDaemonToolOutput(rec.result, fallbackLabel)
    return JSON.stringify(output)
  }
  return fallbackLabel
}

registerBridgeConnectorDetailResolver((contextId, tenantId) => {
  const resolved = bridges.resolveProjectedContext(contextId, tenantId)
  if (!resolved) return undefined
  if (resolved.bridge.tenantId ? resolved.bridge.tenantId !== tenantId : !unstampedBridgeVisibleTo(tenantId)) return undefined
  return bridges.projectedConnectorDetail(contextId, tenantId)
})

registerBridgeConnectorExecutor(async (invocation, env) => {
  if (!invocation.connectorId.startsWith('bridge-context-')) return undefined
  const resolved = bridges.resolveProjectedContext(invocation.connectorId, invocation.tenantId)
  if (
    !resolved ||
    (resolved.bridge.tenantId
      ? resolved.bridge.tenantId !== invocation.tenantId
      : !unstampedBridgeVisibleTo(invocation.tenantId))
  ) {
    return {
      ok: false,
      message: 'This Bridge context is no longer provisioned. Check its status in Bridges.',
      failure: { code: 'connector_unavailable', retryable: false },
    }
  }
  if (resolved.bridge.status !== 'online') {
    return {
      ok: false,
      message: `Bridge "${resolved.bridge.label}" is offline. Start its Bridge daemon and try again.`,
      failure: { code: 'connector_unavailable', retryable: true },
    }
  }
  const bareTool = shortToolName(invocation.tool)
  const capability = resolved.offering.family === 'mcp' ? ('mcp.call' as const) : ('connector.call' as const)
  const target =
    resolved.offering.family === 'mcp'
      ? bareTool
      : (resolved.offering.scopes[0] ?? resolved.offering.offeringId)
  const commandId = `bridge-conn-${invocation.invocationId}`

  if (resolved.hasActiveDaemon) {
    const prior = journal.find(resolved.bridge.id, commandId, resolved.bridge.tenantId)
    if (prior) {
      return {
        ok: true,
        summary: summarizeBridgeDaemonToolOutput(prior.output, `${bareTool} completed via ${resolved.bridge.label}.`),
      }
    }
    try {
      const args =
        resolved.offering.family === 'connector'
          ? { operation: bareTool, ...invocation.input }
          : invocation.input
      const output = await bridges.dispatchToDaemon(resolved.bridge.id, {
        commandId,
        capability,
        target,
        offeringId: resolved.offering.offeringId,
        args,
      })
      journal.append(resolved.bridge.id, {
        commandId,
        capability,
        target,
        output,
        ...(resolved.bridge.tenantId ? { tenantId: resolved.bridge.tenantId } : {}),
      })
      journal.reconcile(resolved.bridge.id, resolved.bridge.tenantId)
      return {
        ok: true,
        summary: summarizeBridgeDaemonToolOutput(output, `${bareTool} completed via ${resolved.bridge.label}.`),
      }
    } catch (err) {
      if (err instanceof CapabilityError) {
        return {
          ok: false,
          message: err.message,
          failure: {
            code: err.code === 'capability_unavailable' ? 'connector_unavailable' : 'connector_failed',
            retryable: err.code === 'capability_unavailable',
          },
        }
      }
      return {
        ok: false,
        message: 'The Bridge daemon failed to complete this tool call.',
        failure: { code: 'connector_failed', retryable: true },
      }
    }
  }

  if (connectorRuntimeMode(env) === 'fixture') {
    try {
      runCapability(resolved.bridge, {
        sessionId: '',
        contextId: invocation.connectorId,
        capability,
        target,
        offeringId: resolved.offering.offeringId,
        args: invocation.input,
      })
      return {
        ok: true,
        summary:
          invocation.developmentFixtureSummary ??
          `(mock) ${bareTool} completed on ${invocation.connector}.`,
      }
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'The Bridge rejected this tool call.',
        failure: { code: 'connector_failed', retryable: false },
      }
    }
  }

  return {
    ok: false,
    message: `Bridge "${resolved.bridge.label}" has no active daemon connected.`,
    failure: { code: 'connector_unconfigured', retryable: false },
  }
})

registerBridgeModelTransport(async (req) => {
  const bridge = bridges.get(req.bridgeId)
  if (!bridge || bridge.status !== 'online' || !bridges.hasActiveDaemon(req.bridgeId)) {
    throw new Error(`Bridge '${req.bridgeId}' daemon is offline.`)
  }
  let stream = false
  if (req.body) {
    try {
      const parsed = JSON.parse(req.body) as { stream?: unknown }
      stream = parsed.stream === true
    } catch {
      stream = false
    }
  }
  const commandId = journal.mintCommandId()
  const dispatchPromise = bridges.dispatchToDaemon(req.bridgeId, {
    commandId,
    capability: 'model.generate',
    target: req.model,
    offeringId: req.offeringId,
    args: {
      protocol: req.protocol,
      method: req.method,
      path: req.path,
      headers: req.headers,
      ...(req.body !== undefined ? { body: req.body } : {}),
    },
  })
  let output: unknown
  try {
    if (req.signal) {
      if (req.signal.aborted) throw req.signal.reason ?? new Error('Bridge model request aborted')
      output = await new Promise<unknown>((resolve, reject) => {
        const onAbort = () => reject(req.signal?.reason ?? new Error('Bridge model request aborted'))
        req.signal?.addEventListener('abort', onAbort, { once: true })
        dispatchPromise.then(
          (val) => {
            req.signal?.removeEventListener('abort', onAbort)
            resolve(val)
          },
          (err) => {
            req.signal?.removeEventListener('abort', onAbort)
            reject(err)
          },
        )
      })
    } else {
      output = await dispatchPromise
    }
    journal.append(req.bridgeId, {
      commandId,
      capability: 'model.generate',
      target: req.model,
      output: { ok: true, model: req.model, protocol: req.protocol },
      ...(bridge.tenantId ? { tenantId: bridge.tenantId } : {}),
    })
    journal.reconcile(req.bridgeId, bridge.tenantId)
    return synthesizeBridgeModelResponse(output, req.protocol, req.model, stream)
  } catch (err) {
    if (err instanceof CapabilityError && (err.code === 'forbidden' || err.code === 'bad_request')) {
      const status = err.code === 'forbidden' ? 403 : 400
      return new Response(
        JSON.stringify({ error: { type: err.code, message: err.message } }),
        { status, headers: { 'content-type': 'application/json' } },
      )
    }
    throw err
  }
})

materializeRunSessions()

export function resolveFsReader(
  sourceId: string,
  capability: 'fs.read' | 'fs.list',
  viewerTenantId?: string,
): { reader: FsReader; source: FsSource } | undefined {
  if (sourceId === 'cloud') return { reader: cloudReader, source: CLOUD_SOURCE }
  const parsed = parseBridgeFsSourceId(sourceId)
  if (!parsed) return undefined
  const bridge = bridges.get(parsed.bridgeId, viewerTenantId)
  if (!bridge || (bridge.tenantId === undefined && !unstampedBridgeVisibleTo(viewerTenantId)) || bridge.status !== 'online') return undefined
  if (!bridges.fsOfferingProvisioned(parsed.bridgeId, parsed.offeringId, viewerTenantId)) return undefined
  const mapped = bridgeFs(bridge)
  if (!mapped?.supports(capability)) return undefined
  return {
    reader: mapped.reader,
    source: { id: sourceId, kind: 'bridge', label: bridge.label, bridgeId: bridge.id },
  }
}

export function resolveDaemonFsReader(
  sourceId: string,
  capability: 'fs.read' | 'fs.list',
  viewerTenantId?: string,
): { daemonFs: DaemonBridgeFs; source: FsSource } | undefined {
  const parsed = parseBridgeFsSourceId(sourceId)
  if (!parsed) return undefined
  const bridge = bridges.get(parsed.bridgeId, viewerTenantId)
  if (!bridge || (bridge.tenantId === undefined && !unstampedBridgeVisibleTo(viewerTenantId)) || bridge.status !== 'online') return undefined
  if (!bridges.fsOfferingProvisioned(parsed.bridgeId, parsed.offeringId, viewerTenantId)) return undefined
  if (bridgeFs(bridge) || !bridges.hasActiveDaemon(bridge.id)) return undefined
  const daemonFs = daemonBridgeFs(bridge, parsed.offeringId, (cmd) =>
    bridges.dispatchToDaemon(bridge.id, {
      commandId: journal.mintCommandId(),
      ...cmd,
    }),
  )
  if (!daemonFs || !daemonFs.supports(capability)) return undefined
  const matchedSource = bridges.projectedFsSources(viewerTenantId).find((s) => s.id === sourceId)
  return {
    daemonFs,
    source: matchedSource ?? { id: sourceId, kind: 'bridge', label: bridge.label, bridgeId: bridge.id },
  }
}

export function folderSnapshotStillPermitted(snapshot: ServedFolderSnapshot, viewerTenantId?: string): boolean {
  if (snapshot.sourceId === 'cloud') return true
  const parsed = parseBridgeFsSourceId(snapshot.sourceId)
  if (!parsed) return false
  const bridge = bridges.get(parsed.bridgeId, viewerTenantId)
  if (!bridge || (bridge.tenantId === undefined && !unstampedBridgeVisibleTo(viewerTenantId)) || bridge.status !== 'online') return false
  if (!bridges.fsOfferingProvisioned(parsed.bridgeId, parsed.offeringId, viewerTenantId)) return false
  const mapped = bridgeFs(bridge)
  if (mapped) return mapped.permitsFolderSnapshot(snapshot.path, snapshot.files)
  if (!bridges.hasActiveDaemon(bridge.id)) return false
  return !!daemonBridgeFs(bridge, parsed.offeringId)?.permitsFolderSnapshot(snapshot.path, snapshot.files)
}

export function fsSourceList(viewerTenantId?: string): FsSource[] {
  const bridgedSources = bridges.projectedFsSources(viewerTenantId).filter((s) => {
    if (!s.bridgeId) return true
    const b = bridges.get(s.bridgeId, viewerTenantId)
    return !!b && (b.tenantId !== undefined || unstampedBridgeVisibleTo(viewerTenantId))
  })
  return [CLOUD_SOURCE, ...bridgedSources]
}

export const relay = new RelayRuntime(emit)

export const guardian = new ResourceGuardian(emit)

export const subGoalKey = (guardianId: string, subGoal: string) => `${guardianId}:${subGoal}`

export const projectForGuardianResource = (resourceId: string): Project | undefined =>
  [...baseProjects(), ...kernelState.graph.extraProjects].find((project) =>
    !!project.guardianId
    && (resourceId === project.guardianId || resourceId.startsWith(`${project.guardianId}:`)),
  )

export function guardedRun<T>(
  resourceKey: string,
  holder: string,
  effect: () => T,
  ownerTenant?: string,
): T {
  const heldBefore = guardian.heldBy(resourceKey, holder, ownerTenant)
  const reservation = guardian.reserve(resourceKey, holder, { ownerTenant })
  try {
    const result = effect()
    guardian.commit(reservation.id)
    return result
  } finally {
    if (!heldBefore) guardian.release(reservation.id)
  }
}

guardian.reserve(subGoalKey('p-insights', 'auth-refactor'), 'commission-insights-default', {
  ttlMs: 365 * 24 * 60 * 60 * 1000,
  ownerTenant: defaultTenantId(),
})

export function snapshot(): PersistedState {
  const persistedAccounts = accounts.toPersisted()
  const persistedContextRecents = contextRegistry.persistedRecents()
  return {
    version: STORE_VERSION,
    initialWorld: kernelState.worldMode,
    sessions: SESSIONS,
    retiredSessionCreationIds: [...retiredSessionCreationIds],
    bindings: [...sessionContextBindings.entries()],
    workspaces: [...sessionWorkspaces.entries()],
    imageAssets: kernelState.imageAssets.snapshot(),
    sessionPreferences: persistedSessionPreferences(),
    modelPreferences: persistedModelPreferences(),
    schedules,
    recents: persistedContextRecents.defaultRecents,
    recentsByTenant: persistedContextRecents.tenantRecents,
    graph: kernelState.graph,
    savedContexts: contextRegistry.persistedContexts(),
    bridges: bridges.snapshot(),
    mcpConnections: mcpConnectionRegistry.snapshot(),
    mcpActivityAuthorities: [...mcpActivityAuthorities.values()].map(row => ({ ...row })),
    mcpInputFlows: structuredClone([...mcpInputFlows.values()]),
    routineMcp: routineMcpRegistry.snapshot(),
    commissionMcp: commissionMcpRegistry.snapshot(),
    taskPartners: taskPartners.snapshot(),
    partnerWork: partnerWork.snapshot(),
    usageMeters: usageRegistry.snapshot(),
    usageReservations: usageRegistry.snapshotReservations(),
    // The Agent Commons registries (D6/D9/D10/D7) — provider configs ride alongside
    // the providers so a restored one keeps its concrete model id.
    providers: [...MODEL_PROVIDERS.entries()],
    providerConfigs: [...PROVIDER_CONFIGS.entries()],
    systemPrompts: [...SYSTEM_PROMPT_LIB.entries()],
    registryDefaults: [...REGISTRY_DEFAULTS.entries()], // per-tenant default-flag pointers (UI shortcut)
    agents: [...WORKER_AGENTS.entries()],
    agentOwnership: agentOwnershipRegistry.snapshot(),
    agentRequests: proxyRequestRegistry.snapshot(),
    retiredAgentCreationIds: [...kernelRetiredAgentCreationIds],
    retiredProviderCreationIds: [...retiredProviderCreationIds],
    commissions: [...COMMISSIONS.entries()],
    // D13 commission caps — only Projects that carry one (the seed Projects are otherwise
    // not persisted); rehydrate re-applies them onto the matching seed Project.
    commissionCaps: baseProjects().filter((p) => p.commissionCap !== undefined).map(
      (p) => [p.id, p.commissionCap!] as [string, number],
    ),
    // D14 default contributor roles — the same seed-overlay shape as the caps (a
    // created Project's defaultRole rides the graph slice on its own object).
    projectDefaultRoles: baseProjects().filter((p) => p.defaultRole !== undefined).map(
      (p) => [p.id, p.defaultRole!] as [string, ProjectRole],
    ),
    auditLog, // D15/OQ7 — the cross-user effect trail (append-only)
    dispatch, // P7 — one-off dispatch runs (a live run survives a restart)
    openSubGoals: openSubGoals.map(stripStoredCommissionResolution), // D19 — durable backlog; derived MCP provenance stays out of snapshots
    contributions, // Phase A — the Project landing ledgers (the linear history survives a restart)
    delegations, // Phase F — the delegation rosters (a standing judgment grant survives a restart)
    delegationRetirements, // Phase F — revoked keyed authority cannot be resurrected by Retry
    grants, // social S1 — who can see/do what (a share survives a restart)
    discussions, // social S2 — anchored threads (talk survives a restart)
    socialProposals, // social S3 — offered changes + the per-subject ledger
    artifactBodies: [...artifactBodies.entries()], // social S3 — edited artifact bodies (id-keyed)
    artifactHistory: [...artifactHistory.entries()],
    artifactHistoryRestoreReceipts: [...artifactHistoryRestoreReceipts.entries()],
    artifactMetadata: [...artifactMetadata.entries()],
    artifactLifecycle: [...artifactLifecycle.entries()],
    artifactRetirements: [...artifactRetirements.values()],
    artifactDeletionReceipts: [...artifactDeletionReceipts.entries()],
    mutes: [...mutes.entries()].map(([t, set]) => [t, [...set]] as [string, string[]]), // S5 earmuffs
    // S7 — the person layer: who each viewer follows, and how far they've read
    // each thread (the DM inbox's unread count).
    follows: [...follows.entries()].map(([t, set]) => [t, [...set]] as [string, string[]]),
    discussionReads: [...discussionReads.entries()].map(([t, m]) => [t, [...m.entries()]] as [string, [string, number][]]),
    // D24 — watch subscriptions ([tenantId, subjectKey] pairs) + the notification inbox.
    watches: [...watches.entries()].flatMap(([key, tenants]) => [...tenants].map((t) => [t, key] as [string, string])),
    notifications,
    // The Commons lenses (S4): likes per feed item, and each tenant's
    // recently-viewed ledger — both per principal, both survive a restart.
    commonsLikes: [...commonsLikes.entries()].flatMap(([itemId, tenants]) => [...tenants].map((t) => [t, itemId] as [string, string])),
    views: [...views.entries()].flatMap(([t, rows]) => rows.map((v) => [t, v.kind, v.id, v.at] as [string, string, string, number])),
    agentProposals: [...AGENT_PROPOSALS.entries()], // D25 — the definition review queue
    a2aPeers: [...A2A_PEERS.entries()], // D28 — verified-identity credentials (hashed)
    // The account registry (multi-account P7): onboarded users (scrypt
    // credential included — it must survive a restart), workspaces, memberships.
    accountUsers: persistedAccounts.users,
    accountTenants: persistedAccounts.tenants,
    memberships: persistedAccounts.memberships,
    orgInvites: persistedAccounts.orgInvites, // FWD-6 — the consent-gated org door
    apiTokens: persistedAccounts.apiTokens, // bearer-token registry (revocation survives restart)
    apiTokenMintReceipts: persistedAccounts.apiTokenMintReceipts, // keyed mint recovery/tombstones; never bearer values

    seq: {
      session: kernelState.seq.session,
      message: kernelState.seq.message,
      schedule: kernelState.seq.schedule,
      run: kernelState.seq.run,
      artifact: kernelState.seq.artifact,
      provider: kernelState.seq.provider,
      systemPrompt: kernelState.seq.systemPrompt,
      agent: kernelState.seq.workerAgent,
      commission: kernelState.seq.commission,
      audit: kernelState.seq.audit,
      dispatch: kernelState.seq.dispatch,
      openSubGoal: kernelState.seq.openSubGoal,
      contribution: kernelState.seq.contribution,
      delegation: kernelState.seq.delegation,
      grant: kernelState.seq.grant,
      discussion: kernelState.seq.discussion,
      socialProposal: kernelState.seq.socialProposal,
      notification: kernelState.seq.notification,
      user: persistedAccounts.seq.user,
      tenant: persistedAccounts.seq.tenant,
      orgInvite: persistedAccounts.seq.orgInvite,
    },
  }
}

export function cleanFirstBootState(): PersistedState {
  kernelState.imageAssets = new ImageAssetRegistry()
  mcpActivityAuthorities.clear()
  mcpInputFlows.clear()
  retiredProviderCreationIds.clear()
  const clean = snapshot()
  const persistedAccounts = accounts.toPersisted()
  const defaultPrompt = SYSTEM_PROMPTS.find((prompt) => prompt.id === SP_DEFAULT_ID)
  if (!defaultPrompt) throw new Error(`Missing required system prompt '${SP_DEFAULT_ID}'.`)

  clean.initialWorld = 'clean'
  clean.sessions = []
  clean.retiredSessionCreationIds = []
  clean.bindings = []
  clean.workspaces = []
  clean.imageAssets = kernelState.imageAssets.snapshot()
  clean.mcpActivityAuthorities = []
  clean.mcpInputFlows = []
  clean.sessionPreferences = []
  clean.modelPreferences = []
  clean.schedules = []
  clean.recents = { files: [], photos: [], folder: [], repo: [], connector: [], mcp: [] }
  clean.recentsByTenant = []
  clean.graph = emptyGraph()
  clean.savedContexts = []
  clean.bridges = {
    bridges: NATIVE ? [structuredClone(LOCAL_BRIDGE_CLEAN_SEED)] : [],
    retiredCreationIds: [],
  }
  clean.mcpConnections = { connections: [], retired: [] }
  clean.routineMcp = { policies: [], runs: [], decisions: [] }
  clean.commissionMcp = emptyCommissionMcpRegistry()
  delete clean.taskPartners
  delete clean.partnerWork
  clean.usageMeters = []
  clean.usageReservations = []
  clean.providers = [[DEFAULT_PROVIDER.id, structuredClone(DEFAULT_PROVIDER)]]
  clean.providerConfigs = [[DEFAULT_PROVIDER.id, structuredClone(DEFAULT_PROVIDER_CONFIG)]]
  clean.systemPrompts = [[defaultPrompt.id, structuredClone(defaultPrompt)]]
  clean.registryDefaults = []
  clean.agents = [[DEFAULT_AGENT.id, structuredClone(DEFAULT_AGENT)]]
  clean.agentOwnership = []
  clean.agentRequests = []
  clean.retiredAgentCreationIds = []
  clean.retiredProviderCreationIds = []
  clean.commissions = []
  clean.commissionCaps = []
  clean.projectDefaultRoles = []
  clean.auditLog = []
  clean.dispatch = []
  clean.openSubGoals = []
  clean.contributions = []
  clean.delegations = []
  clean.delegationRetirements = []
  clean.grants = []
  clean.discussions = []
  clean.socialProposals = []
  clean.artifactBodies = []
  clean.artifactHistory = []
  clean.artifactHistoryRestoreReceipts = []
  clean.artifactMetadata = []
  clean.artifactLifecycle = []
  clean.artifactRetirements = []
  clean.artifactDeletionReceipts = []
  clean.mutes = []
  clean.follows = []
  clean.discussionReads = []
  clean.watches = []
  clean.commonsLikes = []
  clean.views = []
  clean.notifications = []
  clean.agentProposals = []
  clean.a2aPeers = []
  clean.accountUsers = NATIVE ? persistedAccounts.users.filter(([id]) => id === 'user-local') : []
  clean.accountTenants = NATIVE ? persistedAccounts.tenants.filter(([id]) => id === 'tenant-personal') : []
  clean.memberships = NATIVE
    ? persistedAccounts.memberships.filter(
        (membership) => membership.userId === 'user-local' && membership.tenantId === 'tenant-personal',
      )
    : []
  clean.apiTokens = []
  clean.apiTokenMintReceipts = []
  clean.orgInvites = []
  clean.seq = {
    session: 0,
    message: 0,
    schedule: 0,
    run: 0,
    artifact: 0,
    provider: 0,
    systemPrompt: 0,
    agent: 0,
    commission: 0,
    audit: 0,
    dispatch: 0,
    openSubGoal: 0,
    contribution: 0,
    delegation: 0,
    grant: 0,
    discussion: 0,
    socialProposal: 0,
    notification: 0,
    user: 0,
    tenant: 0,
    orgInvite: 0,
  }
  return clean
}

export function latchPersistenceFault(detail: unknown): PersistenceWriteError {
  if (!kernelState.persistenceFault) {
    kernelState.persistenceFault = detail instanceof PersistenceWriteError ? detail : new PersistenceWriteError(detail)
    kernelState.draining = true
    for (const listener of persistenceFaultListeners) {
      try {
        listener()
      } catch {
        /* a dead transport shouldn't mask the durability failure */
      }
    }
    persistenceFaultListeners.clear()
  }
  return kernelState.persistenceFault
}

export function persist(): void {
  if (kernelState.mutationBatchDepth > 0) {
    kernelState.mutationBatchNeedsPersist = true
    return
  }
  if (!kernelState.persistEnabled) return
  if (kernelState.persistenceFault) throw kernelState.persistenceFault
  try {
    saveState(snapshot())
  } catch (error) {
    throw latchPersistenceFault(error)
  }
}

export function commitMutationBatch<T>(work: () => T): T {
  const outer = kernelState.mutationBatchDepth === 0
  kernelState.mutationBatchDepth += 1
  let result: T
  try {
    result = work()
  } catch (error) {
    kernelState.mutationBatchDepth -= 1
    const tainted = kernelState.mutationBatchNeedsPersist || kernelState.mutationBatchEvents.length > 0
    if (outer) {
      kernelState.mutationBatchNeedsPersist = false
      kernelState.mutationBatchEvents = []
    }
    // Canonical mutators change memory before calling persist(). If one of them
    // then throws, this process cannot prove the compound transition rolled
    // back. Fail closed instead of serving or later persisting half-state.
    if (outer && tainted) throw latchPersistenceFault(error)
    throw error
  }
  kernelState.mutationBatchDepth -= 1
  if (!outer) return result

  const needsPersist = kernelState.mutationBatchNeedsPersist
  const events = kernelState.mutationBatchEvents
  kernelState.mutationBatchNeedsPersist = false
  kernelState.mutationBatchEvents = []
  // Leave commit errors to `persist`: it latches the process unready. The batch
  // depth is already restored, so its save is the one real durable write.
  if (needsPersist) persist()
  for (const event of events) publishEvent(event)
  return result
}

export function recoverDmParties(rows: StoredDiscussion[]): void {
  for (const d of rows) {
    if (d.anchor.ref.kind !== 'principal' || d.targetTenant !== undefined) continue
    if (tenantIdForName(d.anchor.ref.id) !== undefined) continue // the name still resolves; nothing to repair
    const others = [...new Set(d.posts.map((p) => p.authorTenant))].filter((t) => t !== d.openerTenant)
    if (others.length !== 1 || !accounts.tenants.has(others[0])) continue
    d.targetTenant = others[0]
  }
}

export function recoverBellActors(rows: StoredNotification[], threads: StoredDiscussion[]): void {
  for (const n of rows) {
    if (n.actorTenant !== undefined || !n.discussionId) continue
    const d = threads.find((t) => t.id === n.discussionId)
    if (!d || d.anchor.ref.kind !== 'principal' || isWallThread(d)) continue
    const parties = d.targetTenant !== undefined ? [d.openerTenant, d.targetTenant] : []
    const actor = parties.find((p) => p !== n.tenantId)
    if (actor === undefined || !accounts.tenants.has(actor)) continue
    n.actorTenant = actor
  }
}

export const LEGACY_SEED_ACTOR_TENANT: Readonly<Record<string, string>> = {
  'Acme, Inc.': 'tenant-acme',
  'Beta Platform': 'tenant-beta',
  Growthworks: 'tenant-growthworks',
  'Northlight Studio': 'tenant-northlight',
  'Harbor Support': 'tenant-harbor',
  'Rei’s Lab': 'tenant-reislab',
}

export function recoverSeedBellActors(rows: StoredNotification[]): void {
  for (const n of rows) {
    if (n.actorTenant !== undefined) continue
    const tenant = LEGACY_SEED_ACTOR_TENANT[n.actor]
    if (tenant !== undefined && accounts.tenants.has(tenant)) n.actorTenant = tenant
  }
}

export function refreshStoredNames(): void {
  const known = (id: string | undefined): boolean => id !== undefined && accounts.tenants.has(id)
  for (const g of grants) {
    if (known(g.granterTenant)) g.grantedBy = tenantName(g.granterTenant)
  }
  for (const d of discussions) {
    if (known(d.openerTenant)) d.openedBy = tenantName(d.openerTenant)
    if (d.anchor.ref.kind === 'principal' && d.targetTenant !== undefined && known(d.targetTenant)) {
      // REPLACED, not mutated in place like the fields around it: a row restored
      // from SEED_DISCUSSIONS is a shallow `{ ...seed }`, so its `anchor` is the
      // seed constant's own object — writing through it would rewrite the seed.
      d.anchor = { ...d.anchor, ref: { ...d.anchor.ref, id: tenantName(d.targetTenant) } }
    }
    for (const p of d.posts) {
      if (known(p.authorTenant)) p.author = tenantName(p.authorTenant)
    }
  }
  for (const n of notifications) {
    if (n.actorTenant !== undefined && known(n.actorTenant)) n.actor = tenantName(n.actorTenant)
  }
  const live = new Set([...accounts.tenants.values()].map((t) => t.name))
  for (const [tenantId, names] of follows) {
    for (const n of names) if (!live.has(n)) names.delete(n)
    if (names.size === 0) follows.delete(tenantId)
  }
}

export const LEGACY_BELL_WINDOW_MS = 2_000

export function retractOrphanedBells(): void {
  const byId = new Map(discussions.map((d) => [d.id, d]))
  retractNotifications((n) => {
    if (n.discussionId === undefined) return false
    const d = byId.get(n.discussionId)
    if (d === undefined) return true
    if (n.postId !== undefined) return !d.posts.some((p) => p.id === n.postId)
    return !d.posts.some((p) => Math.abs(p.at - n.at) <= LEGACY_BELL_WINDOW_MS)
  })
}

export function rehydrate(s: PersistedState): boolean {
  // The snapshot owns its world after first boot. Missing means historical demo;
  // the current environment must never reinterpret an established database.
  kernelState.worldMode = s.initialWorld ?? 'demo'
  artifactRetirements.clear()
  for (const row of parseArtifactRetirements(s.artifactRetirements)) artifactRetirements.set(row.artifactId, row)
  artifactDeletionReceipts.clear()
  for (const [key, receipt] of s.artifactDeletionReceipts ?? []) artifactDeletionReceipts.set(key, receipt)
  artifactDeletionReviews.clear()
  const demoWorld = kernelState.worldMode === 'demo'
  if (!demoWorld) {
    guardian.clear()
  }
  SESSIONS.splice(0, SESSIONS.length, ...s.sessions)
  const inputFlows = parseMcpInputFlows(s.mcpInputFlows)
  if (!validateMcpInputFlows(inputFlows, SESSIONS)) throw new Error('Persisted MCP input has invalid activity bindings.')
  mcpInputFlows.clear()
  for (const flow of inputFlows) mcpInputFlows.set(mcpInputFlowKey(flow.sessionId, flow.decisionId), flow)
  const interruptedMcp: Array<{ tenantId: string; connector: string }> = []
  for (const session of SESSIONS) {
    for (const message of session.messages ?? []) {
      for (const activity of message.toolActivities ?? []) {
        if (activity.status !== 'running' || !activity.mcp) continue
        activity.status = 'uncertain'
        activity.summary = 'The server restarted while this MCP call was running. It may have completed and will not be run again automatically.'
        activity.failure = { code: 'connector_unavailable', retryable: false }
        interruptedMcp.push({ tenantId: session.tenantId ?? defaultTenantId(), connector: activity.connector })
      }
    }
  }
  retiredSessionCreationIds.clear()
  for (const id of (s.retiredSessionCreationIds ?? []).filter(isSessionCreationId)) retiredSessionCreationIds.add(id)
  schedules.splice(0, schedules.length, ...s.schedules)
  // Legacy live runs relied on an in-memory completion timer, so a restart lost
  // their worker and must fail them closed. Execution-aware rows carry durable
  // attempt state and are deliberately left running: the routine worker resumes
  // them from `nextAttemptAt` after rehydrate.
  for (const task of schedules) {
    for (const run of task.runs) {
      // Older durable runs used `{ artifactName, tools }`. Snapshot admission
      // validates both shapes; runtime owns only the detached canonical form so
      // a resumed attempt never executes against legacy object semantics.
      if (run.execution && Object.hasOwn(run.execution, 'standing')) {
        const standing = parseScheduleStanding(run.execution.standing)
        if (standing) run.execution.standing = standing
      }
      if (run.status === 'running' && run.id.startsWith('run-live-') && run.maxAttempts === undefined) {
        run.status = 'failed'
        run.duration = run.duration === '—' ? '0s' : run.duration
        run.summary = 'Interrupted by a server restart'
      }
    }
  }
  contextRegistry.rehydrate({
    savedContexts: s.savedContexts,
    defaultRecents: s.recents,
    tenantRecents: s.recentsByTenant,
  })
  bridges.rehydrate(s.bridges, {
    localSeed: NATIVE ? (demoWorld ? LOCAL_BRIDGE_SEED : LOCAL_BRIDGE_CLEAN_SEED) : undefined,
    demoSeeds: demoWorld ? [DEMO_VPC_BRIDGE_SEED] : [],
  })
  journal.clearAll()
  mcpConnectionRegistry.rehydrate(s.mcpConnections)
  const activityAuthorities = parseMcpActivityAuthorities(s.mcpActivityAuthorities)
  if (!validateMcpActivityAuthorities(activityAuthorities, SESSIONS, mcpConnectionRegistry.snapshot())) {
    throw new Error('Persisted MCP activity authority has invalid owner or activity bindings.')
  }
  mcpActivityAuthorities.clear()
  for (const row of activityAuthorities) mcpActivityAuthorities.set(mcpActivityAuthorityKey(row.sessionId, row.activityId), row)
  routineMcpRegistry.replace(s.routineMcp ?? { policies: [], runs: [], decisions: [] })
  if (!validateRoutineMcpRegistryJoins(routineMcpRegistry.snapshot(), schedules, defaultTenantId())) {
    throw new Error('Persisted Routine MCP state has invalid owner or run bindings.')
  }
  // Merge over an empty graph so a snapshot written before a slice existed (e.g.
  // projectInstructions) gains it as an empty map rather than `undefined`. Runtime
  // artifacts persisted before tenant stamping belong to the default namespace;
  // code-owned demo seeds intentionally remain unstamped because `seedVisibleTo`
  // exposes that flagship dataset to both faces of the default seat.
  const seedArtifactIds = new Set(baseArtifacts().map((artifact) => artifact.id))
  let recoveredArtifactExcerpts = false
  kernelState.graph = {
    ...emptyGraph(),
    ...s.graph,
    extraArtifacts: (s.graph.extraArtifacts ?? []).map((artifact) => {
      // The direct-create namespace has never accepted caller synopses. Only
      // that provable legacy case can recover intent; old consent saves cannot.
      const derived = artifact.excerptSource === undefined && isArtifactCreationId(artifact.id)
      recoveredArtifactExcerpts ||= derived
      return {
        ...artifact,
        ...(artifact.tenantId === undefined && !seedArtifactIds.has(artifact.id)
          ? { tenantId: defaultTenantId() } : {}),
        ...(derived ? { excerptSource: 'body' as const } : {}),
      }
    }),
  }
  sessionContextBindings.clear()
  for (const [k, v] of s.bindings) sessionContextBindings.set(k, v)
  sessionWorkspaces.clear()
  sessionWorkspaceRevisions.clear()
  for (const [k, v] of s.workspaces) sessionWorkspaces.set(k, v)
  kernelState.imageAssets = rehydrateImageAssets(s.imageAssets)
  // The Agent Commons registries (D6/D9/D10/D7). Each is replaced only when the
  // snapshot carries it, so a pre-v4-shaped snapshot keeps the seeded set rather
  // than wiping it (defensive — a v4 snapshot always writes all five).
  replaceMap(MODEL_PROVIDERS, s.providers)
  replaceMap(PROVIDER_CONFIGS, s.providerConfigs)
  kernelState.providerUsageEpoch += 1
  providerUsage.clear()
  // Reconcile the SEEDED providers against an older snapshot (the P9 re-stamp
  // rule — seed rows and their catalogs are CODE-owned): a pre-seed snapshot
  // gains a missing seed row (+ its server-only config), and a pre-catalog
  // snapshot regains the seed's model catalog. A snapshot that carries its own
  // catalog (a runtime refresh) or runtime edits wins over the seed; a runtime
  // DELETE of a seed therefore lasts only until the next restart — the same
  // mock semantics as seed sessions.
  const providerSeeds = demoWorld ? SEED_PROVIDERS : [DEFAULT_PROVIDER]
  for (const seed of providerSeeds) {
    const restored = MODEL_PROVIDERS.get(seed.id)
    if (!restored) MODEL_PROVIDERS.set(seed.id, structuredClone(seed))
    else if (!restored.models && seed.models) {
      MODEL_PROVIDERS.set(seed.id, { ...restored, models: seed.models, catalogSource: seed.catalogSource })
    }
  }
  const providerConfigSeeds = demoWorld
    ? SEED_PROVIDER_CONFIGS
    : [[DEFAULT_PROVIDER.id, DEFAULT_PROVIDER_CONFIG] as [string, ProviderConfig]]
  for (const [id, config] of providerConfigSeeds) {
    if (!PROVIDER_CONFIGS.has(id) && MODEL_PROVIDERS.has(id)) PROVIDER_CONFIGS.set(id, structuredClone(config))
  }
  // A relay's tool-use capability is the MAILBOX's — code-owned, like the seed
  // stamps above. A pre-v2 snapshot minted its Session providers `toolUse:false`
  // (the prose-only mailbox); the v2 framed mailbox relays tool calls, so restored
  // session configs are normalised up rather than pinning old relays to a
  // capability the code no longer has.
  for (const [id, config] of PROVIDER_CONFIGS) {
    if (config.kind === 'session' && config.capabilities?.toolUse !== true) {
      PROVIDER_CONFIGS.set(id, { ...config, capabilities: { ...config.capabilities, toolUse: true } })
    }
  }
  replaceMap(SYSTEM_PROMPT_LIB, s.systemPrompts)
  replaceMap(REGISTRY_DEFAULTS, s.registryDefaults)
  replaceMap(WORKER_AGENTS, s.agents)
  agentOwnershipRegistry.rehydrate(s.agentOwnership)
  proxyRequestRegistry.rehydrate(s.agentRequests)
  const recoveredAgentRequests = proxyRequestRegistry.recover(Date.now())
  kernelRetiredAgentCreationIds.clear()
  for (const id of (s.retiredAgentCreationIds ?? []).filter(isAgentCreationId)) kernelRetiredAgentCreationIds.add(id)
  retiredProviderCreationIds.clear()
  for (const id of (s.retiredProviderCreationIds ?? []).filter(isProviderCreationId)) {
    retiredProviderCreationIds.add(id)
  }
  replaceMap(COMMISSIONS, s.commissions)
  // D13 commission caps overlay onto the (re-seeded) Projects: clear any seed cap, then
  // re-apply the snapshot's, so a cap that was removed at runtime stays removed.
  PROJECTS.splice(0, PROJECTS.length, ...structuredClone(RAW_SEED_PROJECTS))
  ALL_ARTIFACTS.splice(0, ALL_ARTIFACTS.length, ...structuredClone(RAW_SEED_ARTIFACTS))
  for (const p of baseProjects()) p.commissionCap = undefined
  if (s.commissionCaps) {
    for (const [id, cap] of s.commissionCaps) {
      const p = baseProjects().find((x) => x.id === id)
      if (p) p.commissionCap = cap
    }
  }
  // D14 default contributor roles — the caps' twin overlay (cleared, then re-applied,
  // so a preference cleared at runtime stays cleared).
  for (const p of baseProjects()) p.defaultRole = undefined
  if (s.projectDefaultRoles) {
    for (const [id, role] of s.projectDefaultRoles) {
      const p = baseProjects().find((x) => x.id === id)
      if (p) p.defaultRole = role
    }
  }
  // D15/OQ7 audit trail — restore the append-only log (empty for a pre-field snapshot).
  auditLog.splice(0, auditLog.length, ...(s.auditLog ?? []))
  // P7 dispatch runs — restore the feed (keep the seed for a pre-field snapshot). Same
  // crash-recovery sweep as the routine scheduler: a LIVE-minted run ('d-new-*') left
  // 'running' when the process died has no completing timer anymore, so it'd be stuck
  // in-flight forever — settle it to 'failed'. Seed runs (d1/d2/d3), 'running' for visual
  // variety, aren't live-minted, so they're left alone.
  if (s.dispatch) dispatch.splice(0, dispatch.length, ...s.dispatch)
  let recoveredDispatch = false
  for (const run of dispatch) {
    if (run.status === 'running' && run.id.startsWith('d-new-')) {
      run.status = 'failed'
      if (run.execution) run.execution.state = 'interrupted'
      else run.detail = 'Interrupted by a server restart'
      recoveredDispatch = true
    }
  }
  // Seed reconciliation (the P9 rule — CODE seeds are authoritative): a snapshot
  // written by an older build carries the OLD seed shape — rows without the demo
  // accounts' tenant stamps, or missing rows a newer build added. Re-ensure every
  // code-seed row exists and wears the code's tenant; everything else the
  // snapshot says about a seed row (messages, appended runs, toggles) is kept.
  if (demoWorld) {
    reconcileSeedTenancy(SESSIONS, SEED_SESSIONS)
    reconcileSeedTenancy(schedules, SCHEDULED_TASKS)
    reconcileSeedTenancy(dispatch, DISPATCH_RUNS)
  }
  // Same P9 rule for the default Agent's explicit provider binding: a snapshot
  // written before the seed carried `providerId` restores it unbound (the card
  // would read "no provider bound"); the code seed is authoritative — backfill.
  const seededAgent = WORKER_AGENTS.get(DEFAULT_AGENT.id)
  if (seededAgent && !seededAgent.providerId) {
    WORKER_AGENTS.set(DEFAULT_AGENT.id, { ...seededAgent, providerId: DEFAULT_AGENT.providerId })
  }
  // The account registry (multi-account P7): restore onboarded accounts. A demo
  // snapshot re-ensures its switcher directory; a clean snapshot re-ensures only
  // the local device owner.
  accounts.rehydrate(
    {
      users: s.accountUsers,
      tenants: s.accountTenants,
      memberships: s.memberships,
      orgInvites: s.orgInvites,
      apiTokens: s.apiTokens,
      apiTokenMintReceipts: s.apiTokenMintReceipts,
      seq: { user: s.seq.user, tenant: s.seq.tenant, orgInvite: s.seq.orgInvite },
    },
    { demoSeeds: demoWorld, localSeed: NATIVE },
  )
  // The leaf persistence format can enforce owner equality for stamped Sessions,
  // but legacy rows without tenantId inherit this store's runtime default. Resolve
  // that owner only after seed/account reconciliation, before admitting the state.
  const sessionsById = new Map(SESSIONS.map((session) => [session.id, session]))
  for (const [sessionId, workspace] of sessionWorkspaces) {
    const session = sessionsById.get(sessionId)
    for (const attachment of workspace.attachments ?? []) {
      const snapshot = attachment.imageSnapshot
      if (!snapshot) continue
      const ownerTenant = session?.tenantId ?? defaultTenantId()
      const asset = kernelState.imageAssets.get(snapshot.image.id)
      if (!session || !isServedImageSnapshot(snapshot) || !asset || asset.tenantId !== ownerTenant ||
          !imageAssetRefMatches(snapshot.image, asset.image, asset.original)) {
        throw new Error('Invalid served image receipt ownership in persisted workspace.')
      }
    }
  }
  usageRegistry.rehydrate(s.usageMeters, demoWorld)
  usageRegistry.rehydrateReservations(s.usageReservations)
  const recoveredUsageReservations = usageRegistry.recoverReservations()
  rehydrateModelPreferences(s.modelPreferences)
  const knownUsers = new Set(accounts.toPersisted().users.map(([id]) => id))
  rehydrateSessionPreferences(s.sessionPreferences, (userId, sessionId) => {
    if (!knownUsers.has(userId)) return undefined
    const session = SESSIONS.find((row) => row.id === sessionId)
    if (!session) return undefined
    return sessionWorkspaces.get(sessionId) ?? workspaceFromSeed(session)
  })
  kernelState.seq.session = s.seq.session
  kernelState.seq.message = s.seq.message
  kernelState.seq.schedule = s.seq.schedule
  kernelState.seq.run = s.seq.run
  kernelState.seq.artifact = s.seq.artifact
  // The registry counters (default to the seed counter for a pre-v4 snapshot, so a
  // post-boot mint still lands past the seeds).
  kernelState.seq.provider = s.seq.provider ?? kernelState.seq.provider
  kernelState.seq.systemPrompt = s.seq.systemPrompt ?? kernelState.seq.systemPrompt
  kernelState.seq.workerAgent = s.seq.agent ?? kernelState.seq.workerAgent
  kernelState.seq.commission = s.seq.commission ?? kernelState.seq.commission
  // Restore the audit counter past the persisted ids (fall back to the trail length so a
  // pre-field snapshot's freshly minted ids never collide with restored ones).
  kernelState.seq.audit = s.seq.audit ?? auditLog.length
  for (const recovered of interruptedMcp) {
    auditLog.push({
      id: `audit-${(kernelState.seq.audit += 1)}`,
      tenantId: recovered.tenantId,
      channel: 'proxy',
      capability: 'mcp.call',
      target: recovered.connector,
      outcome: 'uncertain',
      at: Date.now(),
    })
  }
  // Dispatch counter (fall back to the seed counter for a pre-field snapshot).
  kernelState.seq.dispatch = s.seq.dispatch ?? kernelState.seq.dispatch
  // D19 open work — restore the backlog (empty for a pre-field snapshot); counter falls
  // back to the backlog length so freshly minted ids never collide with restored ones.
  openSubGoals.splice(0, openSubGoals.length, ...(s.openSubGoals ?? []).map(stripStoredCommissionResolution))
  kernelState.seq.openSubGoal = s.seq.openSubGoal ?? openSubGoals.length
  commissionMcpRegistry.replace(s.commissionMcp ?? emptyCommissionMcpRegistry())
  taskPartners.restore(s.taskPartners)
  partnerWork.restore(s.partnerWork)
  if (!validateCommissionMcpRegistryJoins(commissionMcpRegistry.snapshot(), {
    commissions: [...COMMISSIONS.values()], agents: [...WORKER_AGENTS.values()], work: openSubGoals,
    connections: mcpConnectionRegistry.snapshot(), defaultTenantId: defaultTenantId(),
    projectIds: new Set([...baseProjects(), ...kernelState.graph.extraProjects].map(project => project.id)),
  })) throw new Error('Persisted Commission MCP state has invalid owner, work or connection bindings.')
  const recoveredCommissionMcp = commissionMcpRegistry.recover(Date.now())
  // Phase A contributions — restore the ledgers (empty for a pre-field snapshot).
  // The counter's fallback floor is rows + ALL their events, not rows alone: the
  // shared seq mints contribution ids AND event ids (each row consumed ≥2), so a
  // length floor could re-mint a restored id (review finding, 2026-07-20).
  // (Envelope-line and changeset-entry ids consume the seq too and are NOT
  // counted here — latent-only: the fallback fires only for a snapshot with no
  // `seq.contribution`, which predates both features; every writer persists it.)
  contributions.splice(0, contributions.length, ...(s.contributions ?? []))
  activeContributionReviews.clear()
  activeDelegatedJudgments.clear()
  activeContributionEffects.clear()
  let recoveredContributionAttempts = false
  for (const contribution of contributions) {
    contribution.effectAttempts = contribution.effectAttempts?.map((run) => {
      if (run.status !== 'pending') return run
      recoveredContributionAttempts = true
      return interruptContributionEffectAttempt(run, Math.max(Date.now(), run.startedAt))
    })
    for (const run of contribution.judgmentAttempts ?? []) {
      if (run.status !== 'pending') continue
      run.status = 'uncertain'
      run.finishedAt = Math.max(Date.now(), run.startedAt)
      recoveredContributionAttempts = true
    }
    for (const run of contribution.reviewAttempts ?? []) {
      if (run.status !== 'pending') continue
      run.status = 'uncertain'
      run.finishedAt = Math.max(Date.now(), run.startedAt)
      recoveredContributionAttempts = true
    }
  }
  kernelState.seq.contribution = s.seq.contribution ?? contributions.reduce((m, c) => m + 1 + c.events.length, 0)
  // Phase F delegations — same restore shape (each row consumes exactly one id).
  delegations.splice(0, delegations.length, ...(s.delegations ?? []))
  delegationRetirements.splice(0, delegationRetirements.length, ...(s.delegationRetirements ?? []))
  kernelState.seq.delegation = s.seq.delegation ?? delegations.length
  // Social S1 grants — same restore shape (each row consumes exactly one id).
  // Seed rows are CODE-owned (the providers-reconcile rule): a snapshot missing
  // a seed grant regains it on load — so a runtime revoke of a seed lasts only
  // until the next restart (the seed-sessions mock semantics), and a snapshot
  // written by a pre-seed build can't erase the demo scene.
  grants.splice(0, grants.length, ...(s.grants ?? []))
  if (demoWorld) {
    for (const seed of SEED_GRANTS) {
      if (!grants.some((g) => g.id === seed.id)) grants.push({ ...seed })
    }
  }
  kernelState.seq.grant = s.seq.grant ?? grants.filter((g) => !g.id.startsWith('grant-seed-')).length
  // Social S2 discussions — same restore shape (ids consume the shared counter),
  // and seed threads are CODE-owned exactly like the seed grants above: a
  // snapshot written by a pre-seed build can't leave the demo scene mute.
  discussions.splice(0, discussions.length, ...(s.discussions ?? []))
  if (demoWorld) {
    for (const seed of SEED_DISCUSSIONS) {
      if (!discussions.some((d) => d.id === seed.id)) {
        discussions.push({ ...seed, posts: seed.posts.map((p) => ({ ...p, reactedBy: [...p.reactedBy] })) })
      }
    }
  }
  kernelState.seq.discussion =
    s.seq.discussion ??
    discussions.filter((d) => !d.id.startsWith('disc-seed-')).reduce((m, d) => m + 1 + d.posts.length, 0)
  // Social S3 proposals — same restore shape.
  socialProposals.splice(0, socialProposals.length, ...(s.socialProposals ?? []))
  kernelState.seq.socialProposal = s.seq.socialProposal ?? socialProposals.length
  // Social S3 artifact bodies — the edits laid over the authored fixture. A
  // pre-field snapshot restores with none, i.e. every body at its seed text.
  artifactBodies.clear()
  for (const [id, body] of s.artifactBodies ?? []) artifactBodies.set(id, body)
  artifactHistory.clear()
  for (const [id, versions] of s.artifactHistory ?? []) artifactHistory.set(id, versions)
  artifactHistoryRestoreReceipts.clear()
  for (const [key, receipt] of s.artifactHistoryRestoreReceipts ?? []) artifactHistoryRestoreReceipts.set(key, receipt)
  artifactMetadata.clear()
  for (const [id, metadata] of parseArtifactMetadataEntries(s.artifactMetadata)) artifactMetadata.set(id, metadata)
  artifactLifecycle.clear()
  for (const [id, lifecycle] of parseArtifactLifecycleEntries(s.artifactLifecycle)) artifactLifecycle.set(id, lifecycle)
  const bodyMatchesArtifactKind = (artifact: ArtifactItem, body: ArtifactContent): boolean =>
    artifact.kind === 'doc' || artifact.kind === 'email'
      ? body.type === 'doc'
      : artifact.kind === 'sheet'
        ? body.type === 'sheet' || body.type === 'workbook'
        : artifact.kind === 'slide' && body.type === 'slides'
  for (const [id, versions] of artifactHistory) {
    const artifact = retainedArtifact(id)
    if (!artifact || versions.some((version) => !bodyMatchesArtifactKind(artifact, { ...version.body, revision: version.revision } as ArtifactContent))) {
      throw new Error('Persisted Artifact history references an unknown Artifact or incompatible body kind.')
    }
  }
  for (const receipt of artifactHistoryRestoreReceipts.values()) {
    const artifact = retainedArtifact(receipt.artifactId)
    if (!artifact || !getStore().artifactOwnedBy(artifact, receipt.tenantId)) {
      throw new Error('Persisted Artifact restore receipt has no matching owner authority.')
    }
  }
  // S5 mutes — same restore shape.
  mutes.clear()
  for (const [t, names] of s.mutes ?? []) mutes.set(t, new Set(names))
  // S7 follows + read marks — same restore shape (a pre-field snapshot loads
  // cleanly with nobody followed and everything unread).
  follows.clear()
  for (const [t, names] of s.follows ?? []) follows.set(t, new Set(names))
  // Re-ensure the seed graph, exactly as the seed grants and threads are: a
  // snapshot written before S7 must not boot into a world where the demo's one
  // follow relationship silently vanished. Additive — a runtime unfollow of a
  // seeded name is the one thing this would undo, and a cold start is a reset.
  if (demoWorld) {
    for (const [t, names] of SEED_FOLLOWS) {
      const set = follows.get(t) ?? new Set<string>()
      for (const n of names) set.add(n)
      follows.set(t, set)
    }
  }
  discussionReads.clear()
  for (const [t, marks] of s.discussionReads ?? []) discussionReads.set(t, new Map(marks))
  // D24 — watches + the inbox (empty for a pre-field snapshot); counter falls back
  // to the inbox length so freshly minted ids never collide with restored ones.
  watches.clear()
  for (const [tenantId, subject] of s.watches ?? []) {
    // A pre-generalization snapshot stored the bare PROJECT id; a key without a
    // kind prefix is one of those (ids themselves never contain ':').
    const key = subject.includes(':') ? subject : watchKey(projectRef(subject))
    const set = watches.get(key) ?? new Set<string>()
    set.add(tenantId)
    watches.set(key, set)
  }
  // The Commons lenses (no-ops for a pre-field snapshot).
  commonsLikes.clear()
  for (const [tenantId, itemId] of s.commonsLikes ?? []) {
    const set = commonsLikes.get(itemId) ?? new Set<string>()
    set.add(tenantId)
    commonsLikes.set(itemId, set)
  }
  views.clear()
  for (const [tenantId, kind, id, at] of s.views ?? []) {
    const rows = views.get(tenantId) ?? []
    rows.push({ key: `${kind}:${id}`, kind: kind as SocialEntityKind, id, at })
    views.set(tenantId, rows)
  }
  // Newest first + capped at read, like every other restored list: a snapshot
  // written by an older cap must not resurrect a longer history.
  for (const [t, rows] of views) views.set(t, rows.sort((a, b) => b.at - a.at).slice(0, MAX_VIEWS_PER_TENANT))
  notifications.splice(0, notifications.length, ...(s.notifications ?? []))
  kernelState.seq.notification = s.seq.notification ?? notifications.length
  replaceMap(AGENT_PROPOSALS, s.agentProposals) // D25 (no-op for a pre-field snapshot)
  replaceMap(A2A_PEERS, s.a2aPeers) // D28 (no-op for a pre-field snapshot)
  kernelState.seq.a2aPeer = A2A_PEERS.size // ids are `peer-N`; size floors the counter safely past restores
  // LAST: every restored display name is a cache, and this re-derives (and
  // prunes) across the account registry, the grants, the threads, the follows
  // and the inbox — so it runs once, after all of them are loaded. The bell
  // sweep runs after it, so a row whose name was just re-derived is judged by
  // the name it actually wears now.
  // BEFORE the name refresh: a legacy DM missing its addressee id gets one back
  // from its own posts, so the refresh below has an id to re-derive the stale
  // anchor name from (without it the addressee stays locked out of her own
  // conversation and her bell is a dead door).
  recoverDmParties(discussions)
  // …then the bells pointing at those threads, which need the parties above to
  // have been recovered first. Both run before the name refresh, which is what
  // turns the recovered ids back into the names a reader actually sees.
  recoverBellActors(notifications, discussions)
  // A resource bell cannot infer its actor from the thread, but the six retired
  // seed aliases are frozen history rather than an arbitrary-name guess.
  recoverSeedBellActors(notifications)
  refreshStoredNames()
  retractOrphanedBells()
  // Run sessions are ordinary persisted rows, but a snapshot written before they
  // were (or one whose 'running' run was just swept to 'failed' above) can miss a
  // row or its recap — re-materialize through the same funnel, idempotently.
  materializeRunSessions()
  let recoveredRoutineMcp = false
  for (const ledger of routineMcpRegistry.snapshot().runs) {
    if (ledger.calls.length === 0 || ledger.phase === 'interrupted') continue
    const task = schedules.find(task => task.id === ledger.permission.routineId)!
    const run = task.runs.find(run => run.id === ledger.runId)!
    if (run.status !== 'running' && !ledger.calls.some(call => call.status === 'pending')) continue
    routineMcpRegistry.setRun(interruptRoutineMcpRun(ledger, Date.now()))
    routineMcpRegistry.suspend(ledger.permission.tenantId, task.id)
    task.enabled = false
    task.revision = (task.revision ?? 0) + 1
    delete task.nextFireAt
    task.next = 'Paused — review external calls'
    getStore().failScheduleRun(task.id, run.id, 'execution_error',
      'Interrupted after an external MCP attempt. Its effects may already exist. Review the call receipts before approving and enabling this Routine again.')
    recoveredRoutineMcp = true
  }
  const standingRecovery = pruneOrphanScheduleStanding(kernelState.graph, schedules, defaultTenantId())
  kernelState.graph = standingRecovery.graph
  return interruptedMcp.length > 0 || standingRecovery.changed || recoveredArtifactExcerpts || recoveredContributionAttempts || recoveredDispatch || recoveredRoutineMcp || recoveredCommissionMcp || recoveredUsageReservations || recoveredAgentRequests
}

export function reconcileSeedTenancy<T extends { id: string; tenantId?: string }>(live: T[], seeds: readonly T[]): void {
  for (const seed of seeds) {
    const got = live.find((r) => r.id === seed.id)
    if (!got) live.push(JSON.parse(JSON.stringify(seed)) as T)
    else if (seed.tenantId) got.tenantId = seed.tenantId
    else delete got.tenantId
  }
}

export function replaceMap<V>(map: Map<string, V>, entries?: [string, V][]): void {
  if (!entries) return
  map.clear()
  for (const [k, v] of entries) map.set(k, v)
}

export function applyStandingEffects(task: ScheduledTask, sessionId: string, spec: ScheduledArtifactSpec, authored: AuthoredArtifact, at: number): void {
  const source = `Scheduled run of ${task.name}`
  const ownerTenantId = task.tenantId ?? defaultTenantId()
  const op: RelationOp = {
    kind: 'save-artifact',
    artifact: { name: spec.name, kind: spec.kind, meta: `Saved by ${task.name}`, excerpt: authored.excerpt },
    sessionId,
    sessionTitle: source,
    projectId: task.projectId,
    ownerTenantId,
  }
  const owned = kernelState.graph.extraArtifacts.filter((artifact) => artifact.tenantId === ownerTenantId)
  const runSessions = new Set(task.runs.map((run) => runSessionId(task.id, run.id)))
  const existing = owned.find((artifact) => artifact.sourceScheduleId === task.id) ??
    // Upgrade only a metadata-only legacy delivery with an exact retained run
    // join. Missing/expired provenance cannot confer overwrite authority.
    owned.find((artifact) => spec.kind === 'doc' && !artifact.sourceScheduleId && artifact.kind === 'doc' &&
      artifact.name === spec.name && artifact.source === source &&
      artifact.sourceSessionId !== undefined && runSessions.has(artifact.sourceSessionId) &&
      !artifactBodies.has(artifact.id))
  if (!existing && [...artifactRetirements.values()].some((row) => row.tenantId === ownerTenantId && row.sourceScheduleId === task.id)) {
    throw new ConflictError('This routine’s saved Artifact was permanently deleted; it cannot create another output.')
  }
  const id = existing?.id ?? mintArtifactId()
  if (artifactIsTrashed(id)) throw new ConflictError('Restore this routine’s saved artifact from Trash before running it again.')
  const priorBody = existing ? retainedArtifactBody(id) : undefined
  // A newly created artifact begins at revision 0. A metadata-only legacy row
  // is already an identity the routine is adopting, so its first materialized
  // body is revision 1 even though no pre-existing bytes can be archived.
  const nextBodyRevision = priorBody ? (priorBody.revision ?? 0) + 1 : existing ? 1 : 0
  const bodyEditedAt = existing ? Math.max(at, existing.editedAt) : at
  if (priorBody && (priorBody.revision ?? 0) >= Number.MAX_SAFE_INTEGER) {
    throw new ConflictError('This routine artifact cannot accept another body revision.')
  }
  const nextBody = identifyDocumentBody(id, { ...authored.body, revision: nextBodyRevision })
  const nextHistory = priorBody
    ? prepareArtifactHistoryAppend(id, priorBody, nextBody, new Date(bodyEditedAt).toISOString(), 'edit', undefined, artifactHistory.get(id))
    : undefined
  const delivered: ArtifactItem = {
    ...artifactFromDraft(op.artifact, id, source, existing?.projectId ?? task.projectId ?? '',
      existing ? Math.max(at, existing.editedAt) : at, sessionId, ownerTenantId),
    sourceScheduleId: task.id,
    excerptSource: 'body',
    ...(existing ? { saveOrigin: existing.saveOrigin ?? { name: existing.name, source: existing.source } } : {}),
  }
  if (existing) {
    kernelState.graph = {
      ...kernelState.graph,
      extraArtifacts: kernelState.graph.extraArtifacts.map((artifact) => artifact.id === id ? delivered : artifact),
    }
  } else {
    // The interactive reducer's name/source replay guard is not the identity
    // of a standing delivery. Distinct routines may legitimately share both.
    kernelState.graph = {
      ...kernelState.graph,
      extraArtifacts: [delivered, ...kernelState.graph.extraArtifacts],
      artifactProject: delivered.projectId
        ? { ...kernelState.graph.artifactProject, [id]: delivered.projectId } : kernelState.graph.artifactProject,
    }
  }
  artifactBodies.set(id, nextBody)
  if (nextHistory) artifactHistory.set(id, nextHistory)
  kernelState.graph = { ...kernelState.graph, revision: (kernelState.graph.revision ?? 0) + 1 }
  // Readers fetch the body through its read wall; private relation payloads do
  // not need to carry a second copy of the generated report.
  emit({ type: 'artifact.changed', artifactId: id })
  emit({ type: 'relation.applied', op, by: 'standing', tenantId: ownerTenantId })
}

export function scheduleArtifactFormatFailure(task: ScheduledTask, spec: ScheduledArtifactSpec | null | undefined): string | undefined {
  if (!spec) return undefined
  const existing = kernelState.graph.extraArtifacts.find((artifact) => artifact.sourceScheduleId === task.id &&
    (artifact.tenantId ?? defaultTenantId()) === (task.tenantId ?? defaultTenantId()))
  if (!existing && [...artifactRetirements.values()].some((row) => row.tenantId === (task.tenantId ?? defaultTenantId()) && row.sourceScheduleId === task.id)) {
    return 'This routine’s saved Artifact was permanently deleted; its output binding is retired.'
  }
  if (existing && artifactIsTrashed(existing.id)) return 'This routine’s saved artifact is in Trash. Restore it before running again; its saved content was not changed.'
  return existing && existing.kind !== spec.kind
    ? 'This routine already has a saved artifact in a different format. Keep its current format for now; its saved artifact was not changed.'
    : undefined
}

export function sameServedSnapshot(a: ServedTextSnapshot, b: ServedTextSnapshot): boolean {
  if (a.version !== b.version || a.snapshotId !== b.snapshotId || a.capturedAt !== b.capturedAt ||
      a.sourceId !== b.sourceId || a.path !== b.path || a.text !== b.text) return false
  if (a.version === 1 || b.version === 1) return a.version === b.version
  return a.documentImport.format === b.documentImport.format && a.documentImport.status === b.documentImport.status &&
    (a.documentImport.format !== 'pdf' || (b.documentImport.format === 'pdf' &&
      a.documentImport.pages === b.documentImport.pages && a.documentImport.textPages === b.documentImport.textPages))
}

export function sameServedImageSnapshot(a: ServedImageSnapshot, b: ServedImageSnapshot): boolean {
  return a.version === b.version && a.snapshotId === b.snapshotId && a.capturedAt === b.capturedAt &&
    a.sourceId === b.sourceId && a.path === b.path && a.image.id === b.image.id &&
    a.image.mimeType === b.image.mimeType && a.image.width === b.image.width &&
    a.image.height === b.image.height && a.image.byteLength === b.image.byteLength
}

export function canAdmitServedImageSnapshot(
  sessionId: string,
  attachment: import('../../contract/entities.ts').Attachment,
): boolean {
  const snapshot = attachment.imageSnapshot
  if (!snapshot || !isServedImageSnapshot(snapshot) ||
      attachment.id !== fsRecentKey(snapshot.sourceId, snapshot.path) ||
      attachment.source?.id !== snapshot.sourceId ||
      attachment.source.kind !== (snapshot.sourceId === 'cloud' ? 'cloud' : 'bridge')) return false
  const session = SESSIONS.find((candidate) => candidate.id === sessionId)
  const tenantId = session?.tenantId ?? defaultTenantId()
  const asset = kernelState.imageAssets.get(snapshot.image.id)
  return !!asset && asset.tenantId === tenantId && imageAssetRefMatches(snapshot.image, asset.image, asset.original) &&
    getStore().fsReadPermitted(snapshot.sourceId, snapshot.path, tenantId)
}

export function captureDiscussionContext(sessionId: string, attachmentId: string, snapshotId: string, requesterTenantId?: string): import('../../contract/entities.ts').Attachment {
  const session = getStore().getSession(sessionId)
  const discussionId = discussionIdFromContextId(attachmentId)
  if (!session || !discussionId) throw new NotFoundError('This discussion is unavailable.')
  if (requesterTenantId && !getStore().sessionOwnedBy(session, requesterTenantId)) throw new NotFoundError('This discussion is unavailable.')
  const discussion = getStore().getDiscussion(discussionId, requesterTenantId ?? session.tenantId ?? defaultTenantId())
  if (!discussion) throw new NotFoundError('This discussion is unavailable.')
  const snapshot = buildDiscussionSnapshot(discussion, snapshotId, new Date().toISOString())
  if (!snapshot) throw new ValidationError('Could not capture a complete discussion of 64 KB or less. The saved copy is unchanged.')
  return { id: attachmentId, kind: 'discussion', label: snapshot.title, discussionSnapshot: snapshot }
}

export function captureArtifactContext(sessionId: string, attachmentId: string, snapshotId: string, requesterTenantId?: string): import('../../contract/entities.ts').Attachment {
  const session = getStore().getSession(sessionId)
  const artifactId = artifactIdFromContextId(attachmentId)
  if (!session || !artifactId) throw new NotFoundError('This Artifact is unavailable.')
  if (requesterTenantId && !getStore().sessionOwnedBy(session, requesterTenantId)) throw new NotFoundError('This Artifact is unavailable.')
  const tenantId = requesterTenantId ?? session.tenantId ?? defaultTenantId()
  const source = getStore().artifactSnapshotSource(artifactId, tenantId)
  if (!source) throw new NotFoundError('This Artifact is unavailable.')
  if ('unsupported' in source) throw new ValidationError('This Artifact has no supported saved body to copy.')
  const snapshot = buildArtifactSnapshot(source, snapshotId, new Date().toISOString())
  if (!snapshot) throw new ValidationError('Could not capture this complete supported Artifact body within the 64 KB limit. The saved copy is unchanged.')
  return { id: attachmentId, kind: 'artifact', label: snapshot.title, artifactSnapshot: snapshot }
}

export function preserveSessionWorkspaceSnapshots(
  sessionId: string,
  workspace: SessionWorkspace,
  refreshAttachmentId?: string,
  refreshFolderId?: string,
  refreshLocalFolderId?: string,
  refreshLocalGitFolderId?: string,
  captureTenantId?: string,
): SessionWorkspace {
  if (!validWorkspaceFolders(workspace.workspaces)) throw new ValidationError('Folder snapshots must match their attached source and identity.')
  const previousAttachments = new Map((sessionWorkspaces.get(sessionId)?.attachments ?? []).map((item) => [item.id, item]))
  const previousFolders = new Map((sessionWorkspaces.get(sessionId)?.workspaces ?? []).flatMap(workspaceFolders).map((item) => [item.id, item]))
  return {
    ...workspace,
    workspaces: workspace.workspaces.map((item) => {
      let preserved = item
      for (const folder of workspaceFolders(item)) {
        const previous = previousFolders.get(folder.id)
        const served = previous?.snapshot
        const local = previous?.localSnapshot
        const git = previous?.gitSnapshot
        if (served && refreshFolderId !== folder.id) preserved = replaceServedFolderSnapshot(preserved, folder.id, served)
        if (local && refreshLocalFolderId !== folder.id) preserved = replaceLocalFolderSnapshot(preserved, folder.id, local)
        if (git && refreshLocalGitFolderId !== folder.id) preserved = replaceLocalGitSnapshot(preserved, folder.id, git)
      }
      return preserved
    }),
    attachments: workspace.attachments.map((item) => {
      const previous = previousAttachments.get(item.id)
      if (item.kind === 'discussion' || previous?.kind === 'discussion') {
        if (!isAttachmentInput(item) || item.kind !== 'discussion') throw new ValidationError('The discussion reference is invalid.')
        if (refreshAttachmentId === item.id) return item
        // Generic writes (including stale retries) cannot replace an owned copy.
        // Only the explicit Refresh door can acquire newer source text.
        if (previous?.discussionSnapshot) return previous
        if (!item.discussionCaptureId || item.discussionSnapshot) {
          throw new ValidationError('Attach the discussion from its source to create a saved copy.')
        }
        return captureDiscussionContext(sessionId, item.id, item.discussionCaptureId, captureTenantId)
      }
      if (item.kind === 'artifact' || previous?.kind === 'artifact') {
        if (!isAttachmentInput(item) || item.kind !== 'artifact') throw new ValidationError('The Artifact reference is invalid.')
        if (refreshAttachmentId === item.id) return item
        if (previous?.artifactSnapshot) return previous
        if (!item.artifactCaptureId || item.artifactSnapshot) {
          throw new ValidationError('Attach the Artifact from its source to create a saved copy.')
        }
        return captureArtifactContext(sessionId, item.id, item.artifactCaptureId, captureTenantId)
      }
      const savedText = previous?.textSnapshot
      const savedImage = previous?.imageSnapshot
      if (refreshAttachmentId === item.id) return item
      if (!savedText && !savedImage) {
        if (item.imageSnapshot && !canAdmitServedImageSnapshot(sessionId, item)) {
          throw new ValidationError('The saved image requires its current exact-path read grant and an image asset owned by this conversation.')
        }
        return item
      }
      const saved = savedText ?? savedImage!
      const expectedKind = saved.sourceId === 'cloud' ? 'cloud' : 'bridge'
      if (item.id !== fsRecentKey(saved.sourceId, saved.path) || item.source?.id !== saved.sourceId ||
          item.source.kind !== expectedKind || (savedText && item.kind !== 'file')) {
        throw new ConflictError('This served attachment changed. Reopen the conversation before updating its context.')
      }
      const { previewText: _preview, previewUrl: _url, documentImport: _import, image: _image, imageSnapshot: _imageSnapshot,
        textSnapshot: _textSnapshot, ...metadata } = item
      return savedText
        ? { ...metadata, kind: previous!.kind, textSnapshot: savedText }
        : { ...metadata, kind: previous!.kind, imageSnapshot: savedImage }
    }),
  }
}

export function commitSessionContextState(
  sessionId: string,
  operations: SessionContextOperation[],
  workspace: SessionWorkspace,
  refreshAttachmentId?: string,
  refreshFolderId?: string,
  refreshLocalFolderId?: string,
  refreshLocalGitFolderId?: string,
  captureTenantId?: string,
  actorUserId?: string,
  expectedWorkspaceRevision?: number,
): SessionContextState {
  const currentRevision = sessionWorkspaceRevisions.get(sessionId) ?? 0
  if (expectedWorkspaceRevision !== undefined) {
    if (!Number.isSafeInteger(expectedWorkspaceRevision) || expectedWorkspaceRevision < 0) {
      throw new ValidationError('expectedWorkspaceRevision must be a non-negative safe integer.')
    }
    if (expectedWorkspaceRevision !== currentRevision) {
      throw new ConflictError(
        'This conversation workspace changed in another tab or device. Reload the latest context state and try again.',
      )
    }
  }
  let contexts = sessionContextBindings.get(sessionId) ?? []
  const originalContextIds = new Set(contexts.filter((context) => context.type === 'mcp').map((context) => context.id))
  const session = SESSIONS.find((candidate) => candidate.id === sessionId)
  const tenantId = session?.tenantId ?? defaultTenantId()
  const mcpState = mcpConnectionRegistry.snapshot()
  for (const operation of operations) {
    const contextId = operation.action === 'attach' ? operation.context.id : operation.contextId
    if (operation.action === 'attach' && contextId.startsWith('bridge-context-')) {
      const resolvedBridgeCtx = bridges.resolveProjectedContext(contextId, tenantId)
      if (
        !resolvedBridgeCtx ||
        (resolvedBridgeCtx.bridge.tenantId
          ? resolvedBridgeCtx.bridge.tenantId !== tenantId
          : !unstampedBridgeVisibleTo(tenantId))
      ) {
        throw new ValidationError('This Bridge context is unavailable or not provisioned.')
      }
    }
    if (!isExternalMcpId(contextId)) continue
    if (operation.action === 'detach') {
      // OAuth attachments are deliberately hidden from non-owners in the
      // shared-session projection. Do not let a tenant peer mutate that hidden
      // binding by submitting its known connection id.
      const isAttachedMcp = contexts.some(context => context.id === contextId && context.type === 'mcp')
      if (!isAttachedMcp) continue
      const mcpRow = mcpState.connections.find(row => row.id === contextId && row.tenantId === tenantId)
      const retiredMcp = mcpState.retired.find(row => row.id === contextId && row.tenantId === tenantId)
      const connectionOwner = mcpRow?.ownerUserId ?? retiredMcp?.ownerUserId
      if (connectionOwner !== undefined && connectionOwner !== activeMcpActor(tenantId, actorUserId)) {
        throw new ValidationError('Only the connection owner can detach this MCP context.')
      }
      continue
    }
    if (operation.context.type !== 'mcp') throw new ValidationError('An external MCP connection must be attached as MCP context.')
    const mcpRow = mcpState.connections.find(row => row.id === operation.context.id && row.tenantId === tenantId)
    const retiredMcp = mcpState.retired.find(row => row.id === operation.context.id && row.tenantId === tenantId)
    const connectionOwner = mcpRow?.ownerUserId ?? retiredMcp?.ownerUserId
    if (connectionOwner !== undefined && connectionOwner !== activeMcpActor(tenantId, actorUserId)) {
      throw new ValidationError('Only the connection owner can attach this MCP context.')
    }
    if ((!originalContextIds.has(operation.context.id) || mcpRow?.ownerUserId !== undefined) &&
        getStore().mcpConnection(operation.context.id, tenantId, actorUserId)?.execution !== 'approval-required') {
      throw new ValidationError('Inspect and connect this MCP server before attaching it.')
    }
  }
  const committedWorkspace = preserveSessionWorkspaceSnapshots(sessionId, workspace, refreshAttachmentId, refreshFolderId, refreshLocalFolderId, refreshLocalGitFolderId, captureTenantId)
  for (const operation of operations) {
    if (operation.action === 'detach') {
      contexts = contexts.filter((context) => context.id !== operation.contextId)
      continue
    }
    const input = operation.context
    const context: SessionContext = {
      id: input.id,
      type: input.type,
      label: input.label,
      scope: input.scope ?? '*',
      ...(input.source ? { source: input.source } : {}),
    }
    contexts = [...contexts.filter((candidate) => candidate.id !== context.id), context]
  }
  const priorContexts = sessionContextBindings.get(sessionId) ?? []
  const priorWorkspace = sessionWorkspaces.get(sessionId)
  const changed =
    JSON.stringify(priorContexts) !== JSON.stringify(contexts) ||
    !priorWorkspace ||
    JSON.stringify(priorWorkspace) !== JSON.stringify(committedWorkspace)
  const nextRevision = changed ? currentRevision + 1 : currentRevision
  sessionContextBindings.set(sessionId, contexts)
  sessionWorkspaces.set(sessionId, committedWorkspace)
  sessionWorkspaceRevisions.set(sessionId, nextRevision)
  pruneSessionPreferences(sessionId, committedWorkspace)
  emit({ type: 'session.contexts.changed', sessionId })
  const updatedSession = SESSIONS.find((candidate) => candidate.id === sessionId)
  if (updatedSession) emit({ type: 'session.updated', session: updatedSession })
  persist()
  return { contexts, workspace: committedWorkspace, workspaceRevision: nextRevision }
}

export const coreSlice = {
  taskPartners,
  partnerWork,
  demoPartnersEnabled: () => Boolean(demoPartnerConfig && kernelState.worldMode === 'demo'),
  partnerOrigins: () => kernelState.worldMode === 'demo' && demoPartnerConfig ? demoPartnerConfig : partnerOrigins(),
  async initializeDemoPartners(): Promise<{ config: NonNullable<typeof demoPartnerConfig>; workers: Awaited<ReturnType<NonNullable<typeof demoPartners>['seed']>>; ledgerPath: string } | null> {
    if (!demoPartners || !demoPartnerFiles || !demoPartnerConfig || kernelState.worldMode !== 'demo') return null
    const workers = await demoPartners.seed(taskPartners, accounts)
    const provider = workers.find(worker => worker.slug === 'orchard-labs')
    const custodian = workers.find(worker => worker.slug === 'orchard-coop')
    const actor = { userId: 'user-ada', tenantId: 'tenant-acme' }
    if (provider && custodian && self(this).grantSubjectVisible({ kind: 'project', id: 'p-insights' }, actor.tenantId)) {
      const catalog = taskPartners.catalog()
      const rule = catalog.find(entry => entry.partnerId === custodian.partnerId)?.catalog.rules.find(r => r.ruleId === 'exact-ready')
      if (rule && catalog.some(entry => entry.partnerId === provider.partnerId)) {
        const day = 86_400_000
        const now = Date.now()
        try {
          partnerWork.createDraft(actor, 'p-insights', {
            description: 'Return ready for the Orchard review',
            acceptance: { kind: 'partner', partnerId: custodian.partnerId, rule },
            provenance: { partnerId: provider.partnerId, model: 'orchard-demo', effort: 'standard', maxInputTokens: 512, maxOutputTokens: 8 },
            reward: { partnerId: custodian.partnerId, asset: { assetId: 'review-voucher', unit: 'voucher', quantity: '3' }, holdUntil: new Date(now + 31 * day).toISOString() },
            deadline: new Date(now + 30 * day).toISOString(),
          }, 'task-0d13fa45f9a449edaa91a18ae4bb86f9')
        } catch (error) {
          // An existing review database may already use all of Ada's draft slots.
          if (!(error instanceof PartnerRegistryError && error.code === 'draft_limit')) throw error
        }
      }
    }
    return { config: demoPartnerConfig, workers, ledgerPath: join(demoPartnerFiles, 'wallets.sqlite') }
  },
  commitPartnerChange: commitMutationBatch,
  epoch: EPOCH,
  bridges,
  journal,
  guardian,
  relay,
  relayProviderForSecret(secret: string): string | undefined {
    const presented = hashRelaySecret(secret)
    for (const [id, config] of PROVIDER_CONFIGS) {
      if (config.kind === 'session' && config.secretHash && sameSecretHash(config.secretHash, presented)) return id
    }
    return undefined
  },
  initPersistence(): void {
    const loaded = loadState()
    if (loaded) {
      const recoveredState = rehydrate(loaded)
      kernelState.persistEnabled = true
      // Older stores never recorded usage. Publish the one-time world-appropriate
      // baseline so even an otherwise read-only restart retains its period anchor.
      // Execution uncertainty and orphan standing-authority cleanup likewise
      // commit before the server admits requests, even without a later write.
      if (loaded.usageMeters === undefined || recoveredState) persist()
    }
    else if (resolveInitialWorld() === 'clean') {
      // Release first boot: replace every authored-person slice with the minimal
      // product infrastructure, then persist that canonical state. Rehydrate is
      // deliberately reused so first boot and every later boot take one path.
      rehydrate(cleanFirstBootState())
      kernelState.persistEnabled = true
      persist()
    } else {
      // First boot (no snapshot): the commons showcase seeds THROUGH the real
      // mutators before the baseline snapshot is written — the demo is the
      // argument, and every workflow stage should be visible on first sign-in.
      kernelState.persistEnabled = true
      self(this).seedCommonsShowcase()
      persist()
    }
  },
  seedCommonsShowcase(): void {
    if (kernelState.graph.extraProjects.some((p) => p.id === 'p-field-guide')) return
    const ADA = defaultTenantId() // the flagship seat (Ada / Acme)
    const GRACE = 'tenant-beta'
    const MAYA = 'tenant-growthworks'
    const NOOR = 'tenant-northlight'
    const OMAR = 'tenant-harbor'
    const REI = 'tenant-reislab'
    /** Seed a shared showcase project.
     *
     *  It used to take TWO texts — a one-line `description` and a longer
     *  `readme` — and write both. They merged on 2026-08-13 (owner report: the
     *  create dialog's description field, the sub-line under the title and the
     *  About section are three faces of one text), so each caller now passes one
     *  string carrying both sentences: what the project IS, then how it works.
     *  That is what the two fields were actually saying between them, which is
     *  the argument for the merge rather than a casualty of it. */
    const mk = (owner: string, projectId: string, name: string, description: string) => {
      self(this).applyRelationOp({ kind: 'create-project', projectId, projectName: name, projectDescription: description }, owner)
      self(this).applyRelationOp({ kind: 'share-project', projectId, projectName: name, shared: true }, owner)
    }
    const contrib = (projectId: string, by: string, title: string, summary?: string, subGoal?: string) => {
      const c = self(this).openContribution(projectId, { title, summary, subGoal }, by, undefined)
      return typeof c === 'object' ? c.id : ''
    }
    const crystallizeNote = (projectId: string, cid: string, by: string, target: string, before: string | undefined, after: string) =>
      // 'note', not the project's description: these targets are guide pages,
      // postmortems and token files. The kind was 'readme', and the rename made a
      // pre-existing mislabel legible — a Changes row reading "description ·
      // postmortems/cache-stampede" claims a contribution edited the project's
      // About text when what it wrote was a postmortem.
      self(this).crystallizeContribution(projectId, cid, { entries: [{ kind: 'note', target, ...(before !== undefined ? { before } : {}), after }] }, by, undefined)
    const reviewedLand = (projectId: string, cid: string, by: string) => {
      self(this).reviewContribution(projectId, cid, by, undefined)
      self(this).landContribution(projectId, cid, by, undefined)
    }

    // 1 · The Commons Field Guide (Ada) — the LINEAR LEDGER + EARNED TRUST:
    // Rei lands three reviewed contributions (L1–L3), so her fourth reads
    // Tier 0 ("trusted: 3 landed here") — the trust arithmetic on display.
    mk(ADA, 'p-field-guide', 'The Commons Field Guide', 'A living handbook of how this commons works — contributed page by page. Every page arrived as a numbered landing: open the ledger and each entry traces to its why.')
    for (const [i, page] of (['Declare before doing', 'The envelope, explained', 'Tiers in plain words'] as const).entries()) {
      const cid = contrib('p-field-guide', REI, `Guide page: ${page}`, `Drafts the "${page}" chapter.`)
      crystallizeNote('p-field-guide', cid, REI, `guide/${i + 1}`, undefined, `${page} — the chapter text, v1.`)
      reviewedLand('p-field-guide', cid, REI)
    }
    contrib('p-field-guide', REI, 'Guide page: the aftermath', 'The fourth chapter — watch the Tier 0 chip.')

    // 2 · Launch Week Broadcast (Noor) — the EFFECT ENVELOPE: one approved
    // with a draft-escrow send half-used; one PROPOSED, sitting as Noor's
    // liability ask in Attention.
    mk(NOOR, 'p-launch-broadcast', 'Launch Week Broadcast', 'Outbound comms for launch week — every send pre-approved as an envelope. Nothing leaves this project without one: approval happens before the act, not after.')
    const lb1 = contrib('p-launch-broadcast', ADA, 'Press note to the launch list', 'Drafts and sends the press note.')
    self(this).proposeEnvelope('p-launch-broadcast', lb1, { lines: [{ type: 'connector.write', target: 'email:press-list', cardinality: 2, harness: 'draft-escrow', note: 're: launch week' }] }, ADA, undefined)
    self(this).approveEnvelope('p-launch-broadcast', lb1, NOOR, undefined)
    {
      const c = contributions.find((x) => x.id === lb1)
      const line = c?.envelope?.lines[0]
      if (line) self(this).runEnvelopeEffect('p-launch-broadcast', lb1, line.id, ADA, undefined)
    }
    const lb2 = contrib('p-launch-broadcast', MAYA, 'Partner heads-up email', 'One message to the partner list.')
    self(this).proposeEnvelope('p-launch-broadcast', lb2, { lines: [{ type: 'connector.write', target: 'email:partners', cardinality: 1, harness: 'cooling-window' }] }, MAYA, undefined)

    // 3 · Incident Postmortem Library (Grace) — the CHANGESET: v1 → v2 with
    // the review delta on the timeline, landed by the owner.
    mk(GRACE, 'p-postmortem-library', 'Incident Postmortem Library', 'Blameless postmortems, versioned like code. A postmortem is a changeset: before → after, revised in the open, landed once it reads true.')
    const pm = contrib('p-postmortem-library', OMAR, 'Postmortem: the cache stampede', 'What happened, and the fix.')
    crystallizeNote('p-postmortem-library', pm, OMAR, 'postmortems/cache-stampede', 'Root cause: unknown.', 'Root cause: cold-start stampede past an expired key.')
    crystallizeNote('p-postmortem-library', pm, OMAR, 'postmortems/cache-stampede', 'Root cause: unknown.', 'Root cause: cold-start stampede past an expired key. Fix: jittered TTLs + a request-coalescing gate.')
    self(this).reviewContribution('p-postmortem-library', pm, OMAR, undefined)
    self(this).landContribution('p-postmortem-library', pm, GRACE, undefined)

    // 4 · Growth Experiment Registry (Maya) — the TIER-1 PATH mid-flight: one
    // landed via review; one crystallized and AWAITING its review (the
    // contributor's error-catching ask).
    mk(MAYA, 'p-experiment-registry', 'Growth Experiment Registry', 'Every experiment writeup lands through review — self-landing once the adversarial pass clears its latest version.')
    const ex1 = contrib('p-experiment-registry', REI, 'Writeup: onboarding email subject test')
    crystallizeNote('p-experiment-registry', ex1, REI, 'experiments/subject-test', undefined, 'Variant B lifted opens 12%; shipped.')
    reviewedLand('p-experiment-registry', ex1, REI)
    const ex2 = contrib('p-experiment-registry', GRACE, 'Writeup: pricing page layout test')
    crystallizeNote('p-experiment-registry', ex2, GRACE, 'experiments/pricing-layout', undefined, 'No significant lift; keeping control.')

    // 5 · Support Macro Commons (Omar) — DELEGATION: a draft-mode delegate has
    // drafted one decision; an effectful ask ESCALATED back to the human.
    mk(OMAR, 'p-macro-commons', 'Support Macro Commons', 'Reply macros, curated — routine approvals delegated, sends escalated. A draft-mode delegate holds the routine and anything irreversible escalates back to a human: labor moves, liability does not.')
    // `Omit<Agent,'id'>` requires systemPrompt + instructions; this literal
    // supplied neither and was double-cast past the check, so the seeded agent
    // shipped `undefined` where the contract promises strings. Filled in rather
    // than re-cast (found by typechecking `server/`, FWD-8).
    const steward = self(this).createAgent(
      {
        label: 'Macro Steward',
        providerId: 'provider-claude',
        tools: [],
        systemPrompt: 'You steward a library of support reply macros. Prefer the shortest macro that answers the question.',
        instructions: 'Draft routine macro lookups for review. Anything that sends, refunds, or promises escalates to a human.',
      },
      OMAR,
    )
    const stewardId = steward.id
    const del = self(this).createDelegation('p-macro-commons', { agentId: stewardId, actKind: 'approve-envelope', policy: 'Approve read-only macro lookups without waking me.', mode: 'draft' }, OMAR)
    const delId = typeof del === 'object' && del !== null ? del.id : ''
    const mc1 = contrib('p-macro-commons', ADA, 'Macro: refund status lookup')
    self(this).proposeEnvelope('p-macro-commons', mc1, { lines: [{ type: 'connector.read', target: 'zendesk:orders', harness: 'dry-run' }] }, ADA, undefined)
    if (delId) self(this).runDelegation('p-macro-commons', mc1, delId, GRACE, undefined)
    const mc2 = contrib('p-macro-commons', MAYA, 'Macro: outage apology (sends email)')
    self(this).proposeEnvelope('p-macro-commons', mc2, { lines: [{ type: 'connector.write', target: 'email:affected-users', cardinality: 1, harness: 'draft-escrow' }] }, MAYA, undefined)
    if (delId) self(this).runDelegation('p-macro-commons', mc2, delId, GRACE, undefined)

    // 6 · Research Reading Circle (Rei) — VISIBLE INTENTS: two live sub-goal
    // leases on the Coordination board, one tied to an open contribution.
    mk(REI, 'p-reading-circle', 'Research Reading Circle', 'Papers claimed before they are summarized — no duplicate work. Claim one before you read it: the lease is visible, and abandonment self-heals in view of everyone.')
    self(this).reserveSubGoal('p-reading-circle', 'reader-rei', 'summarize: attention-is-all-you-need')
    self(this).reserveSubGoal('p-reading-circle', 'reader-ada', 'summarize: constitutional-ai')
    contrib('p-reading-circle', ADA, 'Summary: Constitutional AI', 'The claimed summary, in progress.', 'summarize: constitutional-ai')

    // 7 · Design Tokens Garden (Noor) — the AFTERMATH: a landed contribution
    // whose thread keeps accruing (CW7 — the page never fossilizes).
    mk(NOOR, 'p-token-garden', 'Design Tokens Garden', 'The shared palette, pruned in public. Landed work keeps its page alive — reverts, verifications and follow-ups accrue where the change lives.')
    const tg = contrib('p-token-garden', GRACE, 'Retire the legacy amber ramp')
    crystallizeNote('p-token-garden', tg, GRACE, 'tokens/amber', 'amber-500: #f59e0b (legacy ramp)', 'amber-600: #d97706 (single accent step)')
    self(this).reviewContribution('p-token-garden', tg, GRACE, undefined)
    self(this).landContribution('p-token-garden', tg, NOOR, undefined)
    self(this).noteContribution('p-token-garden', tg, 'Aftermath: verified across all six worlds — no contrast regressions.', NOOR, undefined)

    // 8 · The Data Dictionary (Maya) — OPEN WORK meets the ledger: a posted
    // work item beside a contribution declared against the same sub-goal.
    mk(MAYA, 'p-data-dictionary', 'The Data Dictionary', 'One canonical definition per metric — argued in the open. A definition is a contribution: declared, diffed, reviewed, landed; the backlog names what is still fuzzy.')
    self(this).postOpenSubGoal('p-data-dictionary', { subGoal: 'define: weekly-active-teams', type: 'mcp.query', target: 'warehouse:metrics', note: 'The current definition double-counts org moves.' }, MAYA, undefined)
    contrib('p-data-dictionary', OMAR, 'Define: activation event', 'Pins the activation event to first-project-created.', 'define: activation-event')

    // 9 · Onboarding Trailhead (Omar) — the STRANGER path: a first-time
    // contributor's Tier-1 chip, review still pending.
    mk(OMAR, 'p-onboarding-trailhead', 'Onboarding Trailhead', 'The new-hire guide, improved by the people who just walked it. First-time contributors are Tier 1 by arithmetic, not suspicion: one passed review and the work self-lands.')
    const ot = contrib('p-onboarding-trailhead', GRACE, 'Add the deploy-keys setup step')
    crystallizeNote('p-onboarding-trailhead', ot, GRACE, 'trailhead/deploy-keys', undefined, 'Step 4: mint your deploy key before the first clone.')

    // 10 · Release Notes Atelier (Grace) — the HARNESS LADDER on one envelope:
    // hold-until-landing beside cooling-window, approved, one act run.
    mk(GRACE, 'p-release-atelier', 'Release Notes Atelier', 'Notes per release — staged sends under explicit harnesses. Each send names its harness up front: what is held to landing, what cools before it fires.')
    const ra = contrib('p-release-atelier', ADA, 'v2.4 release notes', 'Drafts and stages the v2.4 notes.')
    self(this).proposeEnvelope('p-release-atelier', ra, {
      lines: [
        { type: 'connector.write', target: 'blog:changelog', cardinality: 1, harness: 'hold-until-landing' },
        { type: 'connector.write', target: 'email:subscribers', cardinality: 1, harness: 'cooling-window' },
      ],
    }, ADA, undefined)
    self(this).approveEnvelope('p-release-atelier', ra, GRACE, undefined)
    {
      const c = contributions.find((x) => x.id === ra)
      const cool = c?.envelope?.lines.find((l) => l.harness === 'cooling-window')
      if (cool) self(this).runEnvelopeEffect('p-release-atelier', ra, cool.id, ADA, undefined)
    }
  },
  capabilities(): Capabilities {
    return {
      backend: BACKEND_MODE,
      epoch: EPOCH,
      features: {
        localFs: NATIVE,
        localGit: NATIVE,
        osPicker: NATIVE,
        clipboard: NATIVE,
        // The account switcher (multi-account §5.6, revised): uniform across
        // backends — every backend honours the identity seam and advertises a
        // directory (web: org principals; desktop: the local user's
        // workspaces). Still a flag, so a deployment can turn it off.
        identitySwitch: true,
        // The production onboarding posture (multi-account §12): require a
        // VERIFIED sign-in before the workspace renders. Read per call (like
        // identityHeadersAllowed) so tests can toggle it without reloads.
        authGate: process.env.AUTH_GATE === 'require',
        scheduledExecution: true, // a remote server can run schedules too
        simulatedAutomation: automationRuntimeMode() === 'fixture',
        dispatchExecution: true,
        streaming: true,
      },
    }
  },
  can(feature: 'localFs' | 'localGit' | 'osPicker' | 'clipboard'): boolean {
    return self(this).capabilities().features[feature]
  },
  beginDraining(): void {
    kernelState.draining = true
  },
  isDraining(): boolean {
    return kernelState.draining
  },
  persistenceHealthy(): boolean {
    return kernelState.persistenceFault === null
  },
  subscribePersistenceFault(fn: PersistenceFaultListener): () => void {
    persistenceFaultListeners.add(fn)
    return () => persistenceFaultListeners.delete(fn)
  },
  identity(headers?: Record<string, string | string[] | undefined>): Identity {
    const ident = resolveIdentity(BACKEND_MODE, headers)
    // The AUTH GATE's identity half (multi-account §12, hardened): when the gate
    // applies, a request that resolved to the backend DEFAULT (no verified
    // session, no dev-seam header assertion) reads as the anonymous principal —
    // a registry-less identity that owns nothing — so pre-sign-in, `/me`, the
    // identity echo, and every visibility wall name and serve NOBODY. The
    // router's 401 wall (routes/index.ts) is the loud half; this is the
    // defense-in-depth beneath it. `defaultTenantId()` deliberately bypasses
    // this (it calls resolveIdentity directly): the default principal still
    // OWNS the untagged seeds — the gate hides them from the wire, it doesn't
    // reassign them.
    if (ident.via === 'default' && self(this).capabilities().features.authGate) {
      return { ...ANONYMOUS_IDENTITY, via: 'default' }
    }
    return ident
  },
  defaultTenantId(): string {
    return defaultTenantId()
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  emit,
  accountsMutated(): void {
    persist()
  },
  /** Retire background schedules, public shares, and grants anchored on a deleted
   *  organization namespace so no unattended work or raw `tenant-org-*` bylines survive. */
  cleanupDeletedOrg(orgId: string): void {
    for (const task of schedules) {
      if (task.tenantId === orgId && task.enabled) {
        task.enabled = false
        task.next = 'Paused'
      }
    }
    for (const proj of [...baseProjects(), ...kernelState.graph.extraProjects]) {
      if (proj.tenantId === orgId && proj.shared) {
        proj.shared = false
      }
    }
    for (let i = grants.length - 1; i >= 0; i -= 1) {
      const g = grants[i]!
      if (
        g.granterTenant === orgId ||
        (g.audience.kind === 'org' && g.audience.orgId === orgId) ||
        (g.audience.kind === 'principal' && g.audience.principalId === orgId)
      ) {
        grants.splice(i, 1)
      }
    }
    refreshStoredNames()
    persist()
  },
  resolveWritableOwnerTenant(
    callerTenant: string,
    requestedOwner?: string,
  ): { kind: 'ok'; tenantId: string } | { kind: 'forbidden' } | { kind: 'not_found' } {
    return resolveWritableOwnerTenant(callerTenant, requestedOwner)
  },
}
