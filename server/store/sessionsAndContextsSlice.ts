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
import { imageAssetRef, imageAssetRefMatches, type ImageAssetRef } from '../../contract/imageAssets.ts'
import type { ImageSnapshot } from '../../contract/imageInput.ts'
import { parseImageAssetUpload, type ImageOriginalDownload } from '../../contract/imageOriginal.ts'
import type { A2aPeer, AnchorLocus, Artifact, ArtifactContent, ArtifactContentLibrary, ArtifactItem, ArtifactKind, Capabilities, Connector, ConnectorDetail, ContextStatus, ContextTypeId, CreateProjectRequest, CreateProjectResponse, CreateGrantRequest, DiffLine, Discussion, DispatchRun, CommonsLikeState, NotificationReadState, CommonsItem, Grant, OpenDiscussionRequest, OpenProposalRequest, SocialProposal, Message, Project, RecentsSnapshot, RedeemGrantResponse, RelationGraph, RelationOp, ResolveMessageRelationResponse, RunSessionEntry, SavedContext, SavedContextsSnapshot, SchedulePatch, ScheduledRun, ScheduledTask, ScheduleTemplate, ServerEvent, Session, SessionContext, SessionContextOperation, SessionContextState, SessionMetadataPatch, SessionPreferences, SessionWorkspace, ShareTier, SocialEntityRef, SocialEntityKind, ToolActivity, ToolActivityDecisionEligibility, McpToolResult, ModelPreferences, UsageSnapshot, ViewerModelPreferences } from '../../contract/index.ts'
import { createHash, randomUUID } from 'node:crypto'
import { type ArtifactHistoryPage, type ArtifactHistoryVersion, type ArtifactHistoryVersionMetadata, type ArtifactHistoryVersionResult, historyBodyWithoutRevision } from '../../contract/artifactHistory.ts'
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
import { applyGraphOp, artifactFromDraft, artifactMatchesSave, documentMarkdown, connectorsFor, describeCadence, discussionTitle, emptyGraph, opKey, projectContextSelectorIsAmbiguous, isProjectContextSource, recentEntries, runPrompt, runRecap, runSessionId, nextCadenceFireAt, nextRunLabel, parseCadence, seedGraph, FOLLOW_ROSTER_CAP, MAX_GRANT_NOTE_CHARS, canonicalGrantNote, PROPOSABLE_SCHEDULE_FIELDS, SHARE_TIERS, tierPermits, tierRank, validTimeZone } from '../../contract/index.ts'
import { SESSIONS as RAW_SEED_SESSIONS } from '../data/sessions.ts'
import { DISPATCH_RUNS as RAW_SEED_DISPATCH, SCHEDULE_TEMPLATES as RAW_SCHEDULE_TEMPLATES, PROJECTS as RAW_SEED_PROJECTS, ALL_ARTIFACTS as RAW_SEED_ARTIFACTS, SCHEDULED_TASKS as RAW_SEED_SCHEDULES } from '../data/cowork.ts'
import { DEFAULT_RECENT_IDS, GITHUB_REPO_OPTIONS, LOCAL_REPO_OPTIONS } from '../data/contextOptions.ts'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { fsReader, type FsReader } from '../fs.ts'
import { attachmentImageRef, attachmentSnapshotId, attachmentText, isAttachmentInput, planAttachmentInput, workspaceInputAttachments } from '../../contract/attachmentInput.ts'
import { buildDiscussionSnapshot, discussionIdFromContextId } from '../../contract/discussionSnapshot.ts'
import { artifactIdFromContextId, buildArtifactSnapshot } from '../../contract/artifactSnapshot.ts'
import type { Bridge, BridgeCapability, BridgeDaemonPollRequest, BridgeDaemonPollResponse, BridgeDaemonReplyRequest, BridgeSecretRecovery, CapabilityEffect, CreateBridgeRequest, CreatedBridgeResponse, FsCatalog, FsFileContent, FsFolderContents, FsSource, Identity, RotatedBridgeSecretResponse, UpdateBridgeRequest } from '../../contract/index.ts'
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
import { BRIDGE_DAEMON_BASE_URL_PREFIX, registerBridgeModelTransport, synthesizeBridgeModelResponse, systemPrompt, resolvedModelId, generateContributionReview, generateDelegatedJudgment, generateCommissionMcpArguments, generateAgentRequestArguments, generateAgentRequestReply } from '../generate.ts'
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
import { isDraftSessionCreationId, isForkSessionCreationId, isSessionCreationId } from '../sessionCreationIdentity.ts'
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
import { createMcpConnectionRegistry, McpConnectionError, type McpConnectionSetup, type PrivateMcpConnection, type McpInspectionOperation } from '../mcpConnections.ts'
import { isExternalMcpId, type McpConnectionView } from '../../contract/mcpConnections.ts'
import { parseMcpToolResult } from '../mcpToolResult.ts'
import { MCP_MODERN_VERSION } from '../mcpProtocol.ts'
import { messageHistoryText } from '../toolActivityHistory.ts'
import { getSessionPreferences as viewerSessionPreferences, persistedSessionPreferences, pruneSessionPreferences, rehydrateSessionPreferences, removeSessionPreferences, setSessionPreferences as writeSessionPreferences } from '../sessionPreferences.ts'
import { getModelPreferences as viewerModelPreferences, persistedModelPreferences, rehydrateModelPreferences, setModelPreferences as writeModelPreferences } from '../modelPreferences.ts'
import { COMPACTION_KEEP_RECENT, MAX_COMPACTION_SUMMARY_CHARS, SESSIONS, type SessionCompactionPlan, type SessionCompactionPreparation, TOOL_ACTIVITY_INFLIGHT, WORKER_AGENTS, activeMcpActor, applyMessage, assertModelInCatalog, bridges, canAdmitServedImageSnapshot, commitMutationBatch, commitSessionContextState, compactionState, contextRegistry, defaultTenantId, discardMcpActivityAuthorities, dispatch, emit, hasExternalMcpActivity, isMcpExecutionSettlement, kernelState, mcpActivityActorAllowed, mcpActivityAuthorities, mcpActivityAuthorityKey, mcpActivityOwner, mcpActivitySettlementActorAllowed, mcpConnectionRegistry, mcpInputFlows, mintSession, modelChoicesOf, pendingExternalMcp, persist, preserveSessionWorkspaceSnapshots, resolveAgent, resolveProvider, retiredSessionCreationIds, rowVisibleTo, runningExternalMcp, schedules, self, sessionContextBindings, sessionWorkspaceRevisions, sessionWorkspaces, snapshot, sweepSessionModelPicks, titleFrom, unresolvedMcpConflict, unstampedBridgeVisibleTo } from './kernel.ts'

export const sessionsAndContextsSlice = {
  listSessions(tenantId?: string): Session[] {
    // Tenant-scoped enumeration (F2 / PD9): a tenant lists only its own sessions. A
    // seed/legacy session (no tenantId) belongs to the backend's default tenant, so it's
    // visible to the default reader on both backends. No arg ⇒ unscoped (internal use).
    // Agent-initiated (run) sessions are the same rows behind the same by-id routes,
    // but they surface through the Scheduled rail + `/runs/recent` — one row per
    // routine, not per run — so this list (Recents/search) scopes to human-initiated
    // conversations. A pure view rule, not a separate code path.
    const rows = SESSIONS.filter((s) => !s.scheduledRunOf)
    const within = tenantId
      ? rows.filter((s) => rowVisibleTo(s, tenantId))
      : rows
    return within.map((s) => ({
      id: s.id,
      title: s.title,
      caps: s.caps,
      preview: s.preview,
      tenantId: s.tenantId,
      // Viewer-relative ownership, matching the by-id read. When the call is
      // tenant-SCOPED, `rowVisibleTo` already filtered to the reader's own rows,
      // so every row here is owned — a fact, not an inference. An unscoped call
      // (internal use) has no reader, so it asserts nothing (absent = not owned).
      ...(tenantId ? { own: true } : {}),
      // Sidebar filter/sort backing — cheap scalars, safe to ship in the list rows.
      status: s.status,
      environment: s.environment,
      updatedAt: s.updatedAt,
      createdAt: s.createdAt,
      pinned: s.pinned,
      metadataRevision: s.metadataRevision ?? 0,
      // The driving Agent (D16 current-driver binding) — the client resolves it to a
      // provider kind for the relay affordances ("Waiting on your session…", §7.8).
      agentId: s.agentId,
      // The session's two-level model pick (the composer selector reads its
      // current value here — provider + concrete catalog model).
      providerId: s.providerId,
      modelId: s.modelId,
      ...(s.forkedFrom ? { forkedFrom: s.forkedFrom } : {}),
    }))
  },
  sessionVisibleToTenant(session: Pick<Session, 'id' | 'tenantId'>, tenantId: string): boolean {
    // Social S1: a grant opens the subject — the session share is the flagship
    // (replayable at `view`). Ownership stays strict; only READ widens.
    return rowVisibleTo(session, tenantId) || self(this).grantedTier({ kind: 'session', id: session.id }, tenantId) !== undefined
  },
  sessionOwnedBy(session: Session, tenantId: string): boolean {
    return rowVisibleTo(session, tenantId)
  },
  getSession(id: string, actorUserId?: string): Session | undefined {
    const session = SESSIONS.find((s) => s.id === id)
    if (!session) return undefined
    return { ...session, workspace: self(this).sessionWorkspace(id), contexts: self(this).sessionContexts(id, actorUserId) }
  },
  getSessionCreation(id: string, tenantId: string): Session | 'invalid' | 'retired' | undefined {
    if (retiredSessionCreationIds.has(id)) return 'retired'
    const session = SESSIONS.find((candidate) => candidate.id === id)
    if (!session) return undefined
    if ((session.tenantId ?? defaultTenantId()) !== tenantId || session.scheduledRunOf) return 'invalid'
    return self(this).getSession(id)
  },
  getToolActivity(sessionId: string, activityId: string): ToolActivity | undefined {
    const session = SESSIONS.find((s) => s.id === sessionId)
    const matches = (session?.messages ?? [])
      .flatMap((message) => message.toolActivities ?? [])
      .filter((activity) => activity.id === activityId)
    return matches.length === 1 ? matches[0] : undefined
  },
  toolActivityActorPermitted(sessionId: string, activityId: string, tenantId: string, actorUserId?: string): boolean {
    const session = SESSIONS.find(candidate => candidate.id === sessionId)
    if (!session || !self(this).sessionOwnedBy(session, tenantId)) return false
    const candidates = [
      ...(session.messages ?? []).flatMap(message => message.toolActivities ?? []),
      ...(session.compactedMessages ?? []).flatMap(message => message.toolActivities ?? []),
    ].filter(activity => activity.id === activityId)
    // A stable id may be reused after compaction. Exact historical receipts
    // are resolved by getToolActivityDecision(), which checks the selected
    // receipt's actor before returning it. This preliminary gate must not hide
    // an authorized archived receipt merely because a later row reused its id;
    // fresh ambiguous decisions are still rejected by the receipt lookup.
    return candidates.some(activity => mcpActivityActorAllowed(session, activity, actorUserId))
  },
  toolActivityDecisionEligibility(sessionId: string, tenantId: string, actorUserId?: string): ToolActivityDecisionEligibility {
    const session = SESSIONS.find(candidate => candidate.id === sessionId)
    if (!session || !self(this).sessionOwnedBy(session, tenantId)) {
      return { decisionActivityIds: [], confirmActivityIds: [] }
    }
    const allCandidates = [
      ...(session.messages ?? []).flatMap(message => message.toolActivities ?? []),
      ...(session.compactedMessages ?? []).flatMap(message => message.toolActivities ?? [])
        .filter(activity => !!activity.mcp && isExternalMcpId(activity.connectorId)),
    ]
    const counts = new Map<string, number>()
    for (const activity of allCandidates) counts.set(activity.id, (counts.get(activity.id) ?? 0) + 1)
    // Archives can disambiguate exact receipts, but cannot accept a fresh act.
    const candidates = (session.messages ?? []).flatMap(message => message.toolActivities ?? [])
      .filter(activity => activity.kind === 'action' && activity.status === 'proposed')
    const decisionActivityIds: string[] = []
    const confirmActivityIds: string[] = []
    for (const activity of candidates) {
      if (counts.get(activity.id) !== 1 || !mcpActivityActorAllowed(session, activity, actorUserId)) continue
      decisionActivityIds.push(activity.id)
      if (activity.mcp) {
        const connection = self(this).mcpConnection(activity.connectorId, tenantId, actorUserId)
        if (mcpActivityOwner(session, activity) === undefined) {
          confirmActivityIds.push(activity.id)
          continue
        }
        if (!connection) continue
        const tool = connection.tools.find(candidate => candidate.name === activity.mcp!.toolName)
        const exactCurrentBinding = connection.status === 'connected' &&
          connection.revision === activity.mcp.connectionRevision &&
          connection.executableTools?.includes(activity.mcp.toolName) === true &&
          !!tool && mcpToolSchemaHash(tool) === activity.mcp.schemaHash
        if (exactCurrentBinding) confirmActivityIds.push(activity.id)
      } else {
        confirmActivityIds.push(activity.id)
      }
    }
    return { decisionActivityIds, confirmActivityIds }
  },
  settleMcpToolActivityExecution(
    sessionId: string,
    activityId: string,
    decisionId: string,
    tenantId: string,
    outcome: unknown,
    actorUserId?: string,
    expectedRound = 0,
  ): ToolActivity | 'invalid' | undefined {
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session || !self(this).sessionOwnedBy(session, tenantId)) return undefined
    const exactRunning = (session.messages ?? [])
      .flatMap((message) => message.toolActivities ?? [])
      .filter((activity) => activity.id === activityId && activity.decisionId === decisionId &&
        activity.kind === 'action' && !!activity.mcp && activity.status === 'running')
    if (exactRunning.length !== 1 || !isToolActivityDecisionId(decisionId)) return 'invalid'
    const activity = exactRunning[0]!
    // Settlement is worker completion, not fresh consent: preserve a known
    // result if membership was revoked during the already-authorized call, but
    // still require the exact frozen owner identity for OAuth-backed work.
    if (!mcpActivitySettlementActorAllowed(session, activity, actorUserId)) return undefined
    const flow = mcpInputFlows.get(mcpInputFlowKey(sessionId, decisionId))
    if (flow && (flow.round !== expectedRound || flow.bindingHash !== mcpInputBindingHash(activity))) return 'invalid'
    if (flow && outcome && typeof outcome === 'object' && 'status' in outcome && outcome.status === 'awaiting-input') {
      let pending: McpFormInputRequired
      try { pending = parseMcpFormInputRequired('pending' in outcome ? outcome.pending : undefined) }
      catch { return 'invalid' }
      if (flow.round < MCP_INPUT_MAX_ROUNDS && flow.expiresAt > Date.now() && activeMcpActor(flow.tenantId, actorUserId)) {
        return commitMutationBatch(() => {
          flow.round += 1
          flow.pending = pending
          activity.status = 'awaiting-input'
          activity.summary = 'Waiting for private input from the person who approved this MCP call.'
          delete activity.failure
          delete activity.mcpResult
          persist()
          emit({ type: 'session.updated', session })
          return activity
        })
      }
      outcome = { status: 'uncertain', summary: 'This MCP input review ended because its limit or current person authority was lost. Earlier remote effects may have occurred; no follow-up was sent.' }
    }
    if (!isMcpExecutionSettlement(outcome)) return 'invalid'
    // A refused continuation cannot erase the fact that an earlier round ran.
    if (flow && flow.round > 0 && outcome.status === 'failed' && outcome.result === undefined) {
      outcome = { status: 'uncertain', summary: 'The follow-up could not be sent. Earlier remote effects may have occurred; the final outcome is unknown.' }
    }
    if (!isMcpExecutionSettlement(outcome)) return 'invalid'
    let result: McpToolResult | undefined
    try { result = outcome.result === undefined ? undefined : parseMcpToolResult(outcome.result, MCP_MODERN_VERSION) }
    catch { return 'invalid' }
    if (outcome.status === 'done' && (!result || result.isError)) return 'invalid'
    if (outcome.status === 'failed' && result !== undefined && !result.isError) return 'invalid'
    if (outcome.status === 'uncertain' && result !== undefined) return 'invalid'
    return commitMutationBatch(() => {
      if (flow) delete flow.pending
      activity.status = outcome.status
      activity.summary = outcome.summary
      if (result) activity.mcpResult = result
      else delete activity.mcpResult
      activity.failure = outcome.status === 'failed'
        ? { code: 'connector_failed', retryable: false }
        : outcome.status === 'uncertain'
          ? { code: 'connector_unavailable', retryable: false }
          : undefined
      self(this).recordAudit({
        tenantId,
        channel: 'proxy',
        capability: 'mcp.call',
        target: activity.connector,
        outcome: outcome.status === 'done' ? 'fulfilled' : outcome.status,
      })
      persist()
      emit({ type: 'session.updated', session })
      return activity
    })
  },
  mcpInputReview(sessionId: string, activityId: string, tenantId: string, actorUserId?: string, decisionId?: string): McpInputReviewState | undefined {
    const session = SESSIONS.find(row => row.id === sessionId)
    if (!session || !self(this).sessionVisibleToTenant(session, tenantId)) return undefined
    const exact = decisionId === undefined ? [] : [...session.messages ?? [], ...session.compactedMessages ?? []]
      .flatMap(row => row.toolActivities ?? []).filter(row => row.id === activityId && row.decisionId === decisionId)
    const activity = decisionId === undefined ? self(this).getToolActivity(sessionId, activityId) : exact.length === 1 ? exact[0] : undefined
    if (!activity?.mcp) return undefined
    const flow = activity.decisionId && mcpInputFlows.get(mcpInputFlowKey(sessionId, activity.decisionId))
    if (!flow || flow.activityId !== activityId || flow.tenantId !== tenantId ||
        flow.ownerUserId !== activeMcpActor(tenantId, actorUserId) || !self(this).sessionOwnedBy(session, tenantId) ||
        activity.status !== 'awaiting-input' || !flow.pending) return { activity: structuredClone(activity), review: null }
    const refusal = self(this).mcpInputRefusal(flow, activity)
    return { activity: structuredClone(activity), review: {
      decisionId: flow.decisionId, round: flow.round, expiresAt: flow.expiresAt,
      connectionLabel: activity.connector, toolName: activity.mcp.toolName,
      inputRequests: structuredClone(flow.pending.inputRequests), canContinue: !refusal,
      ...(refusal ? { refusal } : {}),
    } }
  },
  mcpInputRefusal(flow: McpInputFlow, activity: ToolActivity): string | undefined {
    if (flow.expiresAt <= Date.now()) return 'This private input review expired. Stop locally; earlier remote effects may have occurred.'
    if (flow.bindingHash !== mcpInputBindingHash(activity)) return 'The original approved call changed. No follow-up can be sent.'
    const view = self(this).mcpConnection(activity.connectorId, flow.tenantId, flow.ownerUserId)
    const tool = view?.tools.find(row => row.name === activity.mcp?.toolName)
    if (!view || view.status !== 'connected' || view.protocolVersion !== MCP_MODERN_VERSION ||
        view.revision !== activity.mcp?.connectionRevision || !tool || mcpToolSchemaHash(tool) !== activity.mcp?.schemaHash ||
        !view.executableTools?.includes(tool.name) ||
        !self(this).sessionContexts(flow.sessionId, flow.ownerUserId).some(row => row.id === activity.connectorId && row.type === 'mcp')) {
      return 'The approved connection or attached tool is no longer available. Stop locally; no follow-up will be sent.'
    }
    return undefined
  },
  mcpInputExecutionPermitted(sessionId: string, activityId: string, decisionId: string, tenantId: string,
    actorUserId?: string): boolean {
    const flow = mcpInputFlows.get(mcpInputFlowKey(sessionId, decisionId))
    const activity = self(this).getToolActivity(sessionId, activityId)
    const session = SESSIONS.find(row => row.id === sessionId)
    return !!flow && !!activity && !!session && flow.activityId === activityId && flow.tenantId === tenantId &&
      self(this).sessionOwnedBy(session, tenantId) && flow.ownerUserId === activeMcpActor(tenantId, actorUserId) &&
      activity.decisionId === decisionId && activity.status === 'running' && !self(this).mcpInputRefusal(flow, activity)
  },
  mcpInputReceipt(sessionId: string, activityId: string, decisionId: string, responseId: string,
    tenantId: string, actorUserId?: string): McpInputReceipt | undefined {
    const session = SESSIONS.find(row => row.id === sessionId)
    const flow = mcpInputFlows.get(mcpInputFlowKey(sessionId, decisionId))
    if (!session || !flow || flow.activityId !== activityId || flow.tenantId !== tenantId ||
        !self(this).sessionOwnedBy(session, tenantId) || flow.ownerUserId !== activeMcpActor(tenantId, actorUserId)) return undefined
    const saved = flow.receipts.find(row => row.responseId === responseId)
    const matches = [...session.messages ?? [], ...session.compactedMessages ?? []].flatMap(row => row.toolActivities ?? [])
      .filter(row => row.id === activityId && row.decisionId === decisionId)
    if (!saved || matches.length !== 1) return undefined
    return { responseId, decisionId, round: saved.round, action: saved.action, activity: structuredClone(matches[0]!) }
  },
  beginMcpInputResponse(sessionId: string, activityId: string, tenantId: string, actorUserId: string, input: unknown):
    { kind: 'execute'; activity: ToolActivity; continuation: McpBoundFormContinuation } |
    { kind: 'receipt'; receipt: McpInputReceipt } | 'invalid' | undefined {
    const command = parseMcpInputCommand(input)
    if (!command) return 'invalid'
    const session = SESSIONS.find(row => row.id === sessionId)
    const flow = mcpInputFlows.get(mcpInputFlowKey(sessionId, command.decisionId))
    if (!session || !flow || flow.activityId !== activityId || flow.tenantId !== tenantId ||
        !self(this).sessionOwnedBy(session, tenantId) || flow.ownerUserId !== activeMcpActor(tenantId, actorUserId)) return undefined
    const payloadHash = mcpInputCommandHash(command)
    const saved = flow.receipts.find(row => row.responseId === command.responseId)
    if (saved) {
      if (saved.payloadHash !== payloadHash) return 'invalid'
      const receipt = self(this).mcpInputReceipt(sessionId, activityId, command.decisionId, command.responseId, tenantId, actorUserId)
      return receipt ? { kind: 'receipt', receipt } : undefined
    }
    const activity = self(this).getToolActivity(sessionId, activityId)
    if (!activity || activity.decisionId !== command.decisionId || activity.status !== 'awaiting-input' ||
        !flow.pending || flow.round !== command.round || flow.bindingHash !== mcpInputBindingHash(activity)) return 'invalid'
    let continuation: McpBoundFormContinuation | undefined
    if (command.action === 'respond') {
      if (self(this).mcpInputRefusal(flow, activity)) return 'invalid'
      try { continuation = { pending: structuredClone(flow.pending), responses: parseMcpFormResponses(flow.pending, command.responses) } }
      catch { return 'invalid' }
    }
    return commitMutationBatch(() => {
      flow.receipts.push({ responseId: command.responseId, payloadHash, round: command.round, action: command.action })
      delete flow.pending
      activity.status = command.action === 'stop' ? 'uncertain' : 'running'
      activity.summary = command.action === 'stop'
        ? 'Stopped locally. No follow-up was sent; earlier remote effects may have occurred and their final outcome is unknown.'
        : 'Sending the privately reviewed MCP response…'
      activity.failure = command.action === 'stop' ? { code: 'connector_unavailable', retryable: false } : undefined
      persist()
      emit({ type: 'session.updated', session })
      if (continuation) return { kind: 'execute', activity, continuation }
      return { kind: 'receipt', receipt: self(this).mcpInputReceipt(sessionId, activityId, command.decisionId, command.responseId, tenantId, actorUserId)! }
    })
  },
  expireMcpInputReviews(now = Date.now()): number {
    let count = 0
    return commitMutationBatch(() => {
      for (const flow of mcpInputFlows.values()) {
        if (!flow.pending || (flow.expiresAt > now && activeMcpActor(flow.tenantId, flow.ownerUserId))) continue
        const activity = self(this).getToolActivity(flow.sessionId, flow.activityId)
        const session = SESSIONS.find(row => row.id === flow.sessionId)
        if (!session || !activity || activity.decisionId !== flow.decisionId || activity.status !== 'awaiting-input') continue
        delete flow.pending
        activity.status = 'uncertain'
        activity.summary = 'The private MCP input review expired or its person lost access. No follow-up was sent; earlier remote effects may have occurred.'
        activity.failure = { code: 'connector_unavailable', retryable: false }
        count += 1
        emit({ type: 'session.updated', session })
      }
      if (count) persist()
      return count
    })
  },
  claimToolActivity(sessionId: string, activityId: string, actorUserId?: string): boolean {
    const act = self(this).getToolActivity(sessionId, activityId)
    if (!act || act.kind !== 'action' || act.status !== 'proposed') return false
    const session = SESSIONS.find(candidate => candidate.id === sessionId)
    if (!session || !mcpActivityActorAllowed(session, act, actorUserId)) return false
    const key = `${sessionId}/${activityId}`
    if (TOOL_ACTIVITY_INFLIGHT.has(key)) return false
    TOOL_ACTIVITY_INFLIGHT.add(key)
    return true
  },
  releaseToolActivity(sessionId: string, activityId: string): void {
    TOOL_ACTIVITY_INFLIGHT.delete(`${sessionId}/${activityId}`)
  },
  sessionWorkspace(id: string): SessionWorkspace {
    const stored = sessionWorkspaces.get(id)
    if (stored) return stored
    const session = SESSIONS.find((s) => s.id === id)
    const seeded = session ? workspaceFromSeed(session) : { ...EMPTY_WORKSPACE }
    sessionWorkspaces.set(id, seeded)
    return seeded
  },
  putImageAsset(tenantId: string, input: unknown) {
    const parsed = parseImageAssetUpload(input)
    if (!parsed) throw new ValidationError('Choose a valid image snapshot up to 3 MB and an original up to 8 MB.')
    const referenced = new Set([...sessionWorkspaces.values()].flatMap((workspace) => workspace.attachments.flatMap((item) => {
      const image = attachmentImageRef(item)
      return image ? [image.id] : []
    })))
    const cutoff = Date.now() - 60 * 60 * 1000
    // Garbage collection is its own committed transition; a later quota refusal
    // must not leave an uncommitted removal or poison the compound-mutation wall.
    if (kernelState.imageAssets.remove(kernelState.imageAssets.snapshot().filter((row) => row.createdAt < cutoff && !referenced.has(row.id)).map((row) => row.id))) persist()
    const row = kernelState.imageAssets.put(tenantId, parsed.image, Date.now(), parsed.original)
    persist()
    return imageAssetRef(row.id, row.image, row.original)
  },
  imageOriginalForTenant(id: string, tenantId: string): ImageOriginalDownload | undefined {
    const row = kernelState.imageAssets.get(id)
    return row?.tenantId === tenantId && row.original ? { id, original: row.original } : undefined
  },
  imageAssetForTenant(id: string, tenantId: string): ImageSnapshot | undefined {
    const row = kernelState.imageAssets.get(id)
    if (!row) return undefined
    const visible = row.tenantId === tenantId || SESSIONS.some((session) =>
      self(this).sessionVisibleToTenant(session, tenantId) &&
      sessionWorkspaces.get(session.id)?.attachments.some((item) => attachmentImageRef(item)?.id === id))
    return visible ? row.image : undefined
  },
  imageReferencesAttachable(attachments: readonly import('../../contract/entities.ts').Attachment[], sessionId: string, tenantId: string): boolean {
    const current = self(this).sessionWorkspace(sessionId).attachments
    return attachments.every((item) => {
      const image = attachmentImageRef(item)
      if (!image) return true
      const row = kernelState.imageAssets.get(image.id)
      if (!row || !imageAssetRefMatches(image, row.image, row.original)) return false
      if (item.imageSnapshot) {
        const represented = current.find((old) => old.id === item.id)?.imageSnapshot
        if (!represented &&
            (row.tenantId !== tenantId || !canAdmitServedImageSnapshot(sessionId, item))) return false
      }
      return row.tenantId === tenantId || self(this).sessionWorkspace(sessionId).attachments.some((old) => attachmentImageRef(old)?.id === row.id)
    })
  },
  sessionImageInput(sessionId: string): Readonly<Record<string, ImageSnapshot>> {
    const images: Record<string, ImageSnapshot> = Object.create(null)
    for (const item of self(this).sessionWorkspace(sessionId).attachments) {
      const image = attachmentImageRef(item)
      if (!image) continue
      const row = kernelState.imageAssets.get(image.id)
      if (row && imageAssetRefMatches(image, row.image, row.original)) images[row.id] = row.image
    }
    return images
  },
  setSessionWorkspace(id: string, workspace: SessionWorkspace): SessionWorkspace {
    const committedWorkspace = preserveSessionWorkspaceSnapshots(id, workspace)
    sessionWorkspaces.set(id, committedWorkspace)
    pruneSessionPreferences(id, committedWorkspace)
    const session = SESSIONS.find((s) => s.id === id)
    if (session) emit({ type: 'session.updated', session })
    persist()
    return committedWorkspace
  },
  sessionPreferences(userId: string, sessionId: string): SessionPreferences {
    return viewerSessionPreferences(userId, sessionId)
  },
  setSessionPreferences(userId: string, sessionId: string, panelFocus: import('../../contract/index.ts').PanelFocus | null): SessionPreferences {
    const session = SESSIONS.find((row) => row.id === sessionId)
    if (!session) throw new ValidationError(`No session '${sessionId}'`)
    try {
      const next = writeSessionPreferences(userId, sessionId, panelFocus, self(this).sessionWorkspace(sessionId))
      emit({ type: 'session.updated', session })
      persist()
      return next
    } catch (error) {
      if (error instanceof Error) throw new ValidationError(error.message)
      throw error
    }
  },
  modelPreferences(tenantId: string, userId: string): ViewerModelPreferences {
    return viewerModelPreferences(tenantId, userId)
  },
  setModelPreferences(
    tenantId: string,
    userId: string,
    expectedTenantId: string,
    expectedUserId: string,
    expectedRevision: number,
    preferences: ModelPreferences,
  ): ViewerModelPreferences {
    const result = writeModelPreferences(
      tenantId, userId, expectedTenantId, expectedUserId, expectedRevision, preferences,
    )
    if (result.changed) persist()
    return result.value
  },
  mintMessageId(role: 'user' | 'assistant'): string {
    return `m-${role[0]}-${(kernelState.seq.message += 1)}`
  },
  createSession(
    firstMessage?: string,
    tenantId: string = defaultTenantId(),
    providerId?: string,
    modelId?: string,
    options: { logicalId?: string; persistFirstMessage?: true; agentId?: string } = {},
  ): Session {
    if (options.logicalId) {
      if (!isDraftSessionCreationId(options.logicalId)) {
        throw new ValidationError('That conversation creation identity is malformed.')
      }
      const represented = self(this).getSessionCreation(options.logicalId, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That conversation creation identity is already owned by another account.')
      }
      if (represented === 'retired') {
        throw new ValidationError('That conversation creation identity was already retired.')
      }
    }
    if (options.persistFirstMessage && (typeof firstMessage !== 'string' || !firstMessage.trim())) {
      throw new ValidationError('Persisting a first message requires non-empty text.')
    }
    if (options.agentId !== undefined && !WORKER_AGENTS.has(options.agentId)) {
      throw new ValidationError(`No Agent '${options.agentId}' is available.`)
    }
    // A draft's concrete model pick must name an entry in its effective provider's
    // catalog (the picked provider's, else the chosen Agent's) — refused otherwise.
    if (modelId) assertModelInCatalog(modelId, providerId, options.agentId)
    return mintSession({
      id: options.logicalId ?? `sess-${(kernelState.seq.session += 1)}`,
      title: titleFrom(firstMessage),
      preview: (firstMessage ?? '').slice(0, 120),
      tenantId,
      agentId: options.agentId,
      // The composer's model pick, when the draft made one (route-validated).
      providerId,
      modelId,
      ...(options.persistFirstMessage
        ? {
            messages: [{
              id: self(this).mintMessageId('user'),
              role: 'user' as const,
              content: firstMessage!,
            }],
          }
        : {}),
    })
  },
  appendMessage(id: string, message: Message, options: { actorUserId?: string } = {}): Session | undefined {
    const session = SESSIONS.find((s) => s.id === id)
    if (!session) return undefined
    const tenantId = session.tenantId ?? defaultTenantId()
    const connectionState = mcpConnectionRegistry.snapshot()
    const authorities: McpActivityAuthority[] = []
    const seenOAuthIds = new Set<string>()
    for (const activity of message.toolActivities ?? []) {
      if (!activity.mcp || !isExternalMcpId(activity.connectorId)) continue
      const row = connectionState.connections.find(candidate => candidate.id === activity.connectorId && candidate.tenantId === tenantId)
      const retired = connectionState.retired.find(candidate => candidate.id === activity.connectorId && candidate.tenantId === tenantId)
      if (row?.ownerUserId === undefined) {
        const oauthIdentityExists = connectionState.connections.some(candidate => candidate.id === activity.connectorId && candidate.ownerUserId !== undefined) ||
          connectionState.retired.some(candidate => candidate.id === activity.connectorId && candidate.ownerUserId !== undefined)
        if (retired?.ownerUserId !== undefined || oauthIdentityExists) {
          throw new ConflictError('This person-owned MCP connection has been removed; its historical receipt cannot be recreated.')
        }
        continue
      }
      const actor = activeMcpActor(tenantId, options.actorUserId)
      const activityKey = mcpActivityAuthorityKey(session.id, activity.id)
      if (message.role !== 'assistant' || activity.kind !== 'action' || activity.status !== 'proposed' ||
          !actor || actor !== row.ownerUserId || !row.connected || row.revision !== activity.mcp.connectionRevision ||
          seenOAuthIds.has(activity.id) || mcpActivityAuthorities.has(activityKey) ||
          [...(session.messages ?? []), ...(session.compactedMessages ?? [])]
            .some(existing => (existing.toolActivities ?? []).some(candidate => candidate.id === activity.id))) {
        throw new ConflictError('This person-owned MCP proposal is no longer authorized for this person or connection.')
      }
      seenOAuthIds.add(activity.id)
      authorities.push({ sessionId: session.id, activityId: activity.id, connectionId: activity.connectorId, tenantId, ownerUserId: actor })
    }
    return commitMutationBatch(() => {
      applyMessage(session, message)
      for (const authority of authorities) mcpActivityAuthorities.set(mcpActivityAuthorityKey(authority.sessionId, authority.activityId), authority)
      emit({ type: 'session.updated', session })
      persist()
      return session
    })
  },
  resolveMessageRelation(
    sessionId: string,
    messageId: string,
    key: string,
    verdict: 'confirmed' | 'skipped',
  ): Session | 'invalid' | undefined {
    const session = SESSIONS.find((s) => s.id === sessionId)
    const message = session?.messages?.find((m) => m.id === messageId)
    if (!session || !message) return undefined
    if (!(message.relationActions ?? []).some((op) => opKey(op) === key)) return undefined
    const representedVerdict = message.relationsResolved?.[key]
    if (representedVerdict !== undefined) {
      return representedVerdict === verdict ? session : 'invalid'
    }
    message.relationsResolved = { ...message.relationsResolved, [key]: verdict }
    session.updatedAt = Date.now()
    emit({ type: 'session.updated', session })
    persist()
    return session
  },
  setSessionAgent(sessionId: string, agentId: string): Session | undefined {
    const session = SESSIONS.find((s) => s.id === sessionId)
    if (!session) return undefined
    if (!WORKER_AGENTS.has(agentId)) {
      throw new ConflictError(`No agent '${agentId}' to hand off to — it may have been removed.`)
    }
    const currentRevision = session.metadataRevision ?? 0
    session.agentId = agentId
    session.updatedAt = Date.now()
    // The hand-off may change the session's effective provider (the new Agent's
    // binding) — a held model pick whose namespace moved must clear with it.
    sweepSessionModelPicks()
    // One user-level hand-off advances one revision even when the invariant
    // sweep also had to clear this row's now-invalid model pick.
    session.metadataRevision = currentRevision + 1
    emit({ type: 'session.updated', session })
    persist()
    return session
  },
  patchSession(
    id: string,
    patch: SessionMetadataPatch,
    expectedRevision?: number,
  ): Session | undefined {
    const session = SESSIONS.find((s) => s.id === id)
    if (!session) return undefined
    const currentRevision = session.metadataRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This conversation changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (patch.agentId !== undefined && !WORKER_AGENTS.has(patch.agentId)) {
      throw new ValidationError(`No Agent '${patch.agentId}' is available.`)
    }
    const nextAgentId = patch.agentId ?? session.agentId
    const providerPatched = patch.providerId !== undefined
    const nextProviderId = providerPatched
      ? (patch.providerId || undefined)
      : session.providerId
    // Validate the model pick BEFORE anything mutates (a refused patch must change
    // nothing): it must name an entry in the catalog of the provider this patch
    // leaves the session on — including a newly selected Agent when there is no
    // explicit Session provider override.
    if (patch.modelId) {
      assertModelInCatalog(patch.modelId, nextProviderId, nextAgentId)
    }
    // A Session provider is an explicit override and survives an Agent change.
    // Without that override, changing Agents may move the model namespace; clear
    // only an inherited pick that is no longer valid, as part of this same row
    // mutation (one revision, one event, one durable write).
    const clearInheritedModelPick =
      !providerPatched && !session.providerId && patch.agentId !== undefined && !!session.modelId &&
      !modelChoicesOf(resolveProvider(resolveAgent(nextAgentId).providerId)).some((model) => model.id === session.modelId)
    if (patch.agentId !== undefined) session.agentId = patch.agentId
    if (patch.title !== undefined) session.title = patch.title
    if (patch.status !== undefined) session.status = patch.status
    if (patch.pinned !== undefined) session.pinned = patch.pinned
    // The composer's model pick. Any falsy value ('' — the registry convention for
    // none/default — or a JSON null, which the route's validation skip lets through)
    // clears back to the Agent's own provider; only a real id is ever stored, so the
    // persisted row can't violate the wire type (`providerId?: string`).
    if (providerPatched) {
      if (patch.providerId) session.providerId = patch.providerId
      else delete session.providerId
      // The provider changed, so the model pick's namespace changed — clear it (the
      // documented cascade); a modelId in this same patch re-picks right below.
      delete session.modelId
    }
    if (clearInheritedModelPick) delete session.modelId
    // The concrete-model half of the pick (validated above); falsy clears back to
    // the provider's configured model — the INV-9 inherit state.
    if (patch.modelId !== undefined) {
      if (patch.modelId) session.modelId = patch.modelId
      else delete session.modelId
    }
    session.metadataRevision = currentRevision + 1
    emit({ type: 'session.updated', session })
    persist()
    return session
  },
  removeSession(id: string, expectedRevision?: number): boolean {
    const i = SESSIONS.findIndex((s) => s.id === id)
    if (i === -1) return false
    const currentRevision = SESSIONS[i]!.metadataRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This conversation changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (hasExternalMcpActivity(SESSIONS[i]!.messages ?? [], runningExternalMcp)) {
      throw new ConflictError('Wait for the running MCP tool to finish before deleting this conversation.')
    }
    const [removed] = SESSIONS.splice(i, 1)
    discardMcpActivityAuthorities(id)
    if (isSessionCreationId(id)) retiredSessionCreationIds.add(id)
    const dispatchIndex = dispatch.findIndex((run) => run.execution?.sessionId === id)
    if (dispatchIndex !== -1) {
      dispatch.splice(dispatchIndex, 1)
      emit({ type: 'dispatch.changed' })
    }
    sessionContextBindings.delete(id)
    sessionWorkspaces.delete(id)
    sessionWorkspaceRevisions.delete(id)
    removeSessionPreferences(id)
    if (Object.prototype.hasOwnProperty.call(kernelState.graph.sessionProject, id)) {
      const sessionProject = { ...kernelState.graph.sessionProject }
      delete sessionProject[id]
      kernelState.graph = { ...kernelState.graph, sessionProject, revision: (kernelState.graph.revision ?? 0) + 1 }
    }
    if (removed.scheduledRunOf) {
      const task = schedules.find((t) => t.id === removed.scheduledRunOf!.taskId)
      if (task) {
        const before = task.runs.length
        task.runs = task.runs.filter((r) => runSessionId(task.id, r.id) !== removed.id)
        if (task.runs.length !== before) {
          emit({ type: 'schedule.changed', taskId: task.id, tenantId: task.tenantId })
        }
      }
    }
    // The definitive gone-signal (not `session.updated`, which only says
    // "refetch" — a receiver can't derive deletion from a refetched list,
    // and a run session isn't in any list to vanish from). Every client
    // prunes the removed session's panes live (the cross-client half of the
    // live-prune rule).
    emit({ type: 'session.removed', session: removed })
    persist()
    return true
  },
  sessionContexts(sessionId: string, actorUserId?: string): SessionContext[] {
    const session = SESSIONS.find(candidate => candidate.id === sessionId)
    const tenantId = session?.tenantId ?? defaultTenantId()
    const connection = mcpConnectionRegistry.snapshot()
    return (sessionContextBindings.get(sessionId) ?? []).filter(context => {
      if (context.id.startsWith('bridge-context-')) {
        const resolved = bridges.resolveProjectedContext(context.id, tenantId)
        return (
          !!resolved &&
          (resolved.bridge.tenantId
            ? resolved.bridge.tenantId === tenantId
            : unstampedBridgeVisibleTo(tenantId))
        )
      }
      if (!isExternalMcpId(context.id)) return true
      const owner = connection.connections.find(row => row.id === context.id && row.tenantId === tenantId)?.ownerUserId ??
        connection.retired.find(row => row.id === context.id && row.tenantId === tenantId)?.ownerUserId
      return owner === undefined || (owner === actorUserId && activeMcpActor(tenantId, actorUserId) === owner)
    })
  },
  resolveSessionContext(sessionId: string, contextId: string, actorUserId?: string): SessionContext | undefined {
    return self(this).sessionContexts(sessionId, actorUserId).find((c) => c.id === contextId)
  },
  attachContext(sessionId: string, ctx: SessionContext, actorUserId?: string): SessionContext[] {
    const list = sessionContextBindings.get(sessionId) ?? []
    if (ctx.id.startsWith('bridge-context-')) {
      const session = SESSIONS.find((candidate) => candidate.id === sessionId)
      const tenantId = session?.tenantId ?? defaultTenantId()
      const resolved = bridges.resolveProjectedContext(ctx.id, tenantId)
      if (
        !resolved ||
        (resolved.bridge.tenantId
          ? resolved.bridge.tenantId !== tenantId
          : !unstampedBridgeVisibleTo(tenantId))
      ) {
        throw new ValidationError('This Bridge context is unavailable or not provisioned.')
      }
    }
    if (isExternalMcpId(ctx.id)) {
      if (ctx.type !== 'mcp') throw new ValidationError('An external MCP connection must be attached as MCP context.')
      const alreadyAttached = list.some((candidate) => candidate.id === ctx.id && candidate.type === 'mcp')
      const session = SESSIONS.find((candidate) => candidate.id === sessionId)
      const tenantId = session?.tenantId ?? defaultTenantId()
      const mcpState = mcpConnectionRegistry.snapshot()
      const row = mcpState.connections.find(candidate => candidate.id === ctx.id && candidate.tenantId === tenantId)
      const retired = mcpState.retired.find(candidate => candidate.id === ctx.id && candidate.tenantId === tenantId)
      const connectionOwner = row?.ownerUserId ?? retired?.ownerUserId
      if (connectionOwner !== undefined && connectionOwner !== activeMcpActor(tenantId, actorUserId)) {
        throw new ValidationError('Only the connection owner can attach this MCP context.')
      }
      if ((!alreadyAttached || row?.ownerUserId !== undefined) && self(this).mcpConnection(ctx.id, tenantId, actorUserId)?.execution !== 'approval-required') {
        throw new ValidationError('Inspect and connect this MCP server before attaching it.')
      }
    }
    const next = [...list.filter((c) => c.id !== ctx.id), ctx]
    sessionContextBindings.set(sessionId, next)
    emit({ type: 'session.contexts.changed', sessionId })
    persist()
    return next
  },
  detachContext(sessionId: string, contextId: string): SessionContext[] | undefined {
    const list = sessionContextBindings.get(sessionId)
    if (!list || !list.some((c) => c.id === contextId)) return undefined
    const next = list.filter((c) => c.id !== contextId)
    sessionContextBindings.set(sessionId, next)
    emit({ type: 'session.contexts.changed', sessionId })
    persist()
    return next
  },
  sessionWorkspaceRevision(sessionId: string): number {
    return sessionWorkspaceRevisions.get(sessionId) ?? 0
  },
  updateSessionContextState(
    sessionId: string,
    operations: SessionContextOperation[],
    workspace: SessionWorkspace,
    captureTenantId?: string | number | { captureTenantId?: string; actorUserId?: string; expectedWorkspaceRevision?: number },
    actorUserId?: string,
    expectedWorkspaceRevision?: number,
  ): SessionContextState {
    let resolvedCaptureTenantId: string | undefined
    let resolvedActorUserId = actorUserId
    let resolvedExpectedRevision = expectedWorkspaceRevision
    if (typeof captureTenantId === 'string') {
      resolvedCaptureTenantId = captureTenantId
    } else if (typeof captureTenantId === 'number') {
      resolvedExpectedRevision = captureTenantId
    } else if (captureTenantId && typeof captureTenantId === 'object') {
      if (typeof captureTenantId.captureTenantId === 'string') resolvedCaptureTenantId = captureTenantId.captureTenantId
      if (typeof captureTenantId.actorUserId === 'string') resolvedActorUserId = captureTenantId.actorUserId
      if (captureTenantId.expectedWorkspaceRevision !== undefined) {
        resolvedExpectedRevision = captureTenantId.expectedWorkspaceRevision
      }
    }
    return commitSessionContextState(
      sessionId,
      operations,
      workspace,
      undefined,
      undefined,
      undefined,
      undefined,
      resolvedCaptureTenantId,
      resolvedActorUserId,
      resolvedExpectedRevision,
    )
  },
  contextCatalog() {
    return buildContextCatalog(kernelState.worldMode)
  },
  savedContexts(tenantId: string = defaultTenantId(), actorUserId?: string): SavedContextsSnapshot {
    const base = contextRegistry.snapshot(tenantId)
    const external = mcpConnectionRegistry.savedContexts(tenantId, activeMcpActor(tenantId, actorUserId))
    const bridged = bridges.projectedSavedContexts(tenantId).filter((c) => {
      if (!c.bridge?.id) return true
      const b = bridges.get(c.bridge.id, tenantId)
      return !!b && (b.tenantId !== undefined || unstampedBridgeVisibleTo(tenantId))
    })
    const contexts = [
      ...base.contexts.filter((context) => !isExternalMcpId(context.id) && !context.id.startsWith('bridge-context-')),
      ...external,
      ...bridged,
    ]
    return {
      contexts,
      connectedConnectorIds: [
        ...base.connectedConnectorIds.filter((id) => !isExternalMcpId(id) && !id.startsWith('bridge-context-')),
        ...bridged.filter((c) => c.kind === 'connector' && c.status === 'connected').map((c) => c.id),
      ],
      connectedMcpIds: [
        ...base.connectedMcpIds.filter((id) => !isExternalMcpId(id) && !id.startsWith('bridge-context-')),
        ...external.filter((context) => context.status === 'connected').map((context) => context.id),
        ...bridged.filter((c) => c.kind === 'mcp' && c.status === 'connected').map((c) => c.id),
      ],
    }
  },
  setConnectorStatus(
    id: string,
    status: ContextStatus,
    tenantId: string = defaultTenantId(),
    expectedRevision?: number,
  ): SavedContextsSnapshot | undefined {
    if (isExternalMcpId(id)) throw new McpConnectionError('invalid')
    if (id.startsWith('bridge-context-')) {
      throw new ConflictError('Bridge-provisioned contexts reflect their Bridge liveness and provisioning state. Manage them on the Bridges page.')
    }
    const result = contextRegistry.setStatus(id, status, tenantId, expectedRevision)
    if (!result) return undefined
    if (!result.changed) return self(this).savedContexts(tenantId)
    emit({ type: 'connector.status', id, status, tenantId })
    persist()
    return self(this).savedContexts(tenantId)
  },
  addSavedContext(ctx: SavedContext, tenantId: string = defaultTenantId()): SavedContext {
    if (isExternalMcpId(ctx.id)) throw new McpConnectionError('invalid')
    const { context, created } = contextRegistry.add(ctx, tenantId)
    if (!created) return context
    emit({ type: 'savedcontext.changed', id: context.id, tenantId })
    persist()
    return context
  },
  removeSavedContext(
    id: string,
    tenantId: string = defaultTenantId(),
    expectedRevision?: number,
  ): boolean {
    if (isExternalMcpId(id)) throw new McpConnectionError('invalid')
    if (id.startsWith('bridge-context-')) {
      throw new ConflictError('Bridge-provisioned contexts are managed on their source Bridge. Unprovision the offering on the Bridges page.')
    }
    if (!contextRegistry.remove(id, tenantId, expectedRevision)) return false
    emit({ type: 'savedcontext.changed', id, tenantId })
    persist()
    return true
  },
  mcpConnections(tenantId: string, actorUserId?: string): McpConnectionView[] {
    return mcpConnectionRegistry.list(tenantId, activeMcpActor(tenantId, actorUserId))
  },
  mcpConnection(id: string, tenantId: string, actorUserId?: string): McpConnectionView | undefined {
    return mcpConnectionRegistry.view(id, tenantId, activeMcpActor(tenantId, actorUserId))
  },
  privateMcpConnection(id: string, tenantId: string, actorUserId?: string): PrivateMcpConnection | undefined {
    return mcpConnectionRegistry.privateConnection(id, tenantId, activeMcpActor(tenantId, actorUserId))
  },
  createMcpConnection(
    setup: McpConnectionSetup,
    tenantId: string,
    allowLoopback = false,
    actorUserId?: string,
  ): { connection: McpConnectionView; created: boolean } {
    return commitMutationBatch(() => {
      const result = mcpConnectionRegistry.create(setup, tenantId, allowLoopback, activeMcpActor(tenantId, actorUserId))
      if (result.created) {
        emit({ type: 'savedcontext.changed', id: result.connection.id, tenantId,
          ...(result.connection.transport === 'stdio' || result.connection.authentication === 'device-oauth' ? { ownerUserId: actorUserId! } : {}) })
        persist()
      }
      return result
    })
  },
  commitMcpInspection(
    id: string,
    tenantId: string,
    expectedRevision: number,
    discovery: Parameters<typeof mcpConnectionRegistry.commitInspection>[3],
    inspectedAt: number,
    credentialReference?: string,
    operation?: McpInspectionOperation,
    actorUserId?: string,
    grantReference?: string,
  ): McpConnectionView {
    return commitMutationBatch(() => {
      const result = mcpConnectionRegistry.commitInspection(
        id, tenantId, expectedRevision, discovery, inspectedAt, credentialReference, operation, activeMcpActor(tenantId, actorUserId), grantReference,
      )
      emit({ type: 'connector.status', id, status: 'connected', tenantId,
        ...(result.transport === 'stdio' || result.authentication === 'device-oauth' ? { ownerUserId: actorUserId! } : {}) })
      persist()
      return result
    })
  },
  disconnectMcpConnection(id: string, tenantId: string, expectedRevision: number, actorUserId?: string): McpConnectionView {
    return commitMutationBatch(() => {
      const result = mcpConnectionRegistry.disconnect(id, tenantId, expectedRevision, activeMcpActor(tenantId, actorUserId))
      emit({ type: 'connector.status', id, status: 'needs-auth', tenantId,
        ...(result.transport === 'stdio' || result.authentication === 'device-oauth' ? { ownerUserId: actorUserId! } : {}) })
      persist()
      return result
    })
  },
  removeMcpConnection(id: string, tenantId: string, expectedRevision: number, actorUserId?: string): boolean {
    return commitMutationBatch(() => {
      const row = self(this).privateMcpConnection(id, tenantId, actorUserId)
      const removed = mcpConnectionRegistry.remove(id, tenantId, expectedRevision, activeMcpActor(tenantId, actorUserId))
      if (removed) {
        emit({ type: 'savedcontext.changed', id, tenantId,
          ...(row?.ownerUserId ? { ownerUserId: actorUserId! } : {}) })
        persist()
      }
      return removed
    })
  },
  mcpCredentialBindings() {
    return mcpConnectionRegistry.credentialBindings()
  },
  mcpStdioBindings() {
    return mcpConnectionRegistry.stdioBindings()
  },
  connectorDetail(connector: Connector, tenantId: string = defaultTenantId(), actorUserId?: string): ConnectorDetail {
    if (connector.id.startsWith('bridge-context-')) {
      const bridgedDetail = bridges.projectedConnectorDetail(connector.id, tenantId)
      if (!bridgedDetail) throw new McpConnectionError('missing')
      return bridgedDetail
    }
    if (isExternalMcpId(connector.id)) {
      const connection = self(this).mcpConnection(connector.id, tenantId, actorUserId)
      if (!connection) throw new McpConnectionError('missing')
      const executable = connection.execution === 'approval-required'
      return {
        blurb: executable
          ? 'This saved external MCP catalog has admitted tools. Every call still requires explicit approval.'
          : 'This saved external MCP catalog currently has no admitted executable tools.',
        access: [executable
          ? 'Admitted tools require explicit approval before every call.'
          : 'Tool execution is unavailable until the connection is inspected and at least one tool is admitted.'],
        itemsLabel: 'Inspected tools',
        items: connection.tools.map(tool => ({ label: tool.name, ...(tool.description ? { meta: tool.description } : {}) })),
      }
    }
    return connectorDetail(connector)
  },
  prepareSessionCompaction(sessionId: string): SessionCompactionPreparation | undefined {
    const session = SESSIONS.find((s) => s.id === sessionId)
    if (!session) return undefined
    const msgs = session.messages ?? []
    if (hasExternalMcpActivity(msgs, pendingExternalMcp)) throw unresolvedMcpConflict()
    if (msgs.length <= COMPACTION_KEEP_RECENT + 1) return { kind: 'noop', session: self(this).getSession(sessionId)! }
    const older = msgs.slice(0, msgs.length - COMPACTION_KEEP_RECENT)
    const olderReal = older.filter((m) => m.compactedFrom == null)
    return {
      kind: 'ready',
      sessionId,
      expectedState: compactionState(session),
      sourceMessages: structuredClone(older),
      archiveMessages: structuredClone(olderReal),
    }
  },
  getSessionCompaction(
    sessionId: string,
    compactionId: string,
    tenantId: string,
  ): Session | 'invalid' | undefined {
    if (!isSessionCompactionId(compactionId)) return 'invalid'
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session || !self(this).sessionOwnedBy(session, tenantId)) return undefined
    if (!session.compactionReceiptIds?.includes(compactionId)) return undefined
    return self(this).getSession(sessionId)
  },
  acknowledgeSessionCompaction(
    sessionId: string,
    compactionId: string,
    tenantId: string,
  ): Session | 'invalid' | undefined {
    if (!isSessionCompactionId(compactionId)) return 'invalid'
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session || !self(this).sessionOwnedBy(session, tenantId)) return undefined
    if (session.compactionReceiptIds?.includes(compactionId)) return self(this).getSession(sessionId)
    session.compactionReceiptIds = [...(session.compactionReceiptIds ?? []), compactionId]
    emit({ type: 'session.updated', session })
    persist()
    return self(this).getSession(sessionId)
  },
  applySessionCompaction(
    plan: SessionCompactionPlan,
    content: string,
    provenance: { agentId?: string; providerId?: string; modelId?: string } = {},
    receipt?: { logicalId: string; tenantId: string },
  ): Session | 'invalid' | undefined {
    const session = SESSIONS.find((s) => s.id === plan.sessionId)
    if (!session) return undefined
    if (receipt) {
      if (!isSessionCompactionId(receipt.logicalId) || !self(this).sessionOwnedBy(session, receipt.tenantId)) {
        return 'invalid'
      }
      if (session.compactionReceiptIds?.includes(receipt.logicalId)) return self(this).getSession(plan.sessionId)
    }
    if (hasExternalMcpActivity(session.messages ?? [], pendingExternalMcp)) throw unresolvedMcpConflict()
    if (compactionState(session) !== plan.expectedState) {
      throw new ConflictError('This conversation changed while its summary was being prepared. Nothing was archived; retry from the latest turns.')
    }
    const summaryContent = content.trim()
    if (!summaryContent || summaryContent.length > MAX_COMPACTION_SUMMARY_CHARS) {
      throw new ValidationError(`A conversation summary must contain 1..${MAX_COMPACTION_SUMMARY_CHARS} characters.`)
    }
    const recent = (session.messages ?? []).slice(-COMPACTION_KEEP_RECENT)
    const archive = [...(session.compactedMessages ?? []), ...plan.archiveMessages]
    const summary: Message = {
      id: self(this).mintMessageId('assistant'),
      role: 'assistant',
      content: summaryContent,
      compactedFrom: archive.length,
      ...provenance,
    }
    session.compactedMessages = archive
    session.messages = [summary, ...recent]
    if (receipt) {
      session.compactionReceiptIds = [...(session.compactionReceiptIds ?? []), receipt.logicalId]
    }
    session.updatedAt = Date.now()
    emit({ type: 'session.updated', session })
    persist()
    return self(this).getSession(plan.sessionId)
  },
  recents(tenantId: string = defaultTenantId()): RecentsSnapshot {
    return contextRegistry.recents(tenantId)
  },
  pushRecent(type: ContextTypeId, id: string, tenantId: string = defaultTenantId()): RecentsSnapshot {
    const snapshot = contextRegistry.pushRecent(type, id, tenantId)
    emit({ type: 'recents.changed', contextType: type, ids: snapshot[type], tenantId })
    persist()
    return snapshot
  },
}
