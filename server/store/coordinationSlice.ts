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
import { A2A_PEERS, AGENT_PROPOSALS, COMMISSIONS, MAX_CONTRIBUTION_EVENTS, WORKER_AGENTS, activeContributionEffects, activeMcpActor, commissionMcpHasCurrentWorkAuthority, commissionMcpRegistry, commitMutationBatch, contributionEffectActor, contributions, defaultTenantId, delegationRevocationReceipt, delegations, emit, findProject, isEffectfulContribution, kernelState, landedCountFor, notifyTenants, openSubGoals, ownsGrantSubject, partnerWork, persist, publicContribution, publicDelegation, publicOpenSubGoal, publicPeer, publicProposal, rowVisibleTo, self, tenantName, tenantWritesAs, tierFor, workItemAudience } from './kernel.ts'

export const coordinationSlice = {
  listOpenSubGoals(projectId: string, viewerTenant?: string): OpenSubGoal[] {
    const items = [...openSubGoals.filter((o) => o.projectId === projectId), ...partnerWork.publishedThreads(projectId)]
    const band = (o: OpenSubGoal) => (o.status === 'open' ? 0 : 1)
    return [...items]
      .sort((a, b) => band(a) - band(b) || b.postedAt - a.postedAt)
      .map((o) => publicOpenSubGoal(o, viewerTenant))
  },
  myWork(tenantId: string): MyWork {
    const posted: MyWorkItem[] = []
    for (const o of [...openSubGoals, ...partnerWork.publishedThreads()]) {
      if (o.postedByTenant !== tenantId) continue
      const project = findProject(o.projectId)
      if (!project) continue
      const owner = project.tenantId ?? defaultTenantId()
      const reads = o.type === 'task' ? self(this).grantSubjectVisible({kind:'project',id:o.projectId},tenantId) :
        owner === tenantId || accounts.seatIn(tenantId, owner) !== undefined
      if (!reads && project.shared !== true) continue
      posted.push({ ...publicOpenSubGoal(o), projectName: project.name })
    }
    const band = (o: OpenSubGoal) => (o.status === 'open' ? 0 : 1)
    posted.sort((a, b) => band(a) - band(b) || b.postedAt - a.postedAt)

    const proposals: MyWorkProposal[] = []
    const dir = new Map(self(this).agentDirectory(tenantId).map((e) => [e.id, e]))
    for (const [agentId, list] of AGENT_PROPOSALS) {
      const entry = dir.get(agentId)
      if (!entry) continue // unpublished ⇒ the public face (and the proposer's read) is gone
      for (const p of list) {
        if (p.proposedByTenant !== tenantId) continue
        proposals.push({ ...publicProposal(p), agentId, agentLabel: entry.label, agentOwner: entry.owner })
      }
    }
    const pband = (p: MyWorkProposal) => (p.status === 'open' ? 0 : 1)
    proposals.sort((a, b) => pband(a) - pband(b) || b.at - a.at)
    return { posted, proposals }
  },
  dispatchOpenSubGoal(item: OpenSubGoal): boolean {
    if (item.type === 'task') return false
    // Posting and commission configuration remain real coordination operations;
    // a release cannot convert them into synthetic completion or credit.
    if (automationRuntimeMode() !== 'fixture') return false
    if (item.status !== 'open') return false
    // The legacy fixture shortcut is synchronous and tenant-standing based.
    // Keep it from completing freshly approved MCP work even when a shared
    // Dispatch/queue slot is occupied; capacity means "wait", not fixture work.
    if (item.type === 'mcp.mutate' && commissionMcpHasCurrentWorkAuthority(item)) return false
    // A durable real-work claim is never eligible for synthetic reassignment,
    // including after a failed preparation, uncertain effect, or grant renewal.
    if (commissionMcpLegacyDispatchBlocked(commissionMcpRegistry, item.projectId, item.id)) return false
    const monotonic = isProjectEffectMonotonic(item.type)
    const reaches = item.type.startsWith('connector.') || item.type.startsWith('mcp.')
    const candidates = [...COMMISSIONS.values()]
      .filter((c) => c.projectId === item.projectId && c.standing === true)
      .sort((a, b) => roleRank(b.role ?? 'writer') - roleRank(a.role ?? 'writer') || a.id.localeCompare(b.id))
    for (const c of candidates) {
      if (!self(this).commissionRolePermits(c.id, 'reserve')) continue
      if (!monotonic && !self(this).commissionRolePermits(c.id, 'fire')) continue
      if (reaches && !self(this).commissionCanReach(c.id, 'connectors', item.target)) continue
      try {
        self(this).runProjectEffect(item.projectId, c.id, item.subGoal, item.type, item.target)
      } catch (err) {
        if (err instanceof GuardianError) continue // held by someone else — next volunteer
        throw err
      }
      item.status = 'done'
      item.resolvedBy = c.id
      item.resolvedByLabel = WORKER_AGENTS.get(c.agentId)?.label ?? c.agentId
      item.resolvedAt = Date.now()
      // D24: unprompted work is exactly what a bell exists for — tell the item's
      // audience, attributed to the resolving agent's OWNER workspace (D13).
      {
        const resolverTenant = self(this).commissionOwnerTenant(c.id) ?? defaultTenantId()
        // FWD-5 Phase 3 — the attribution chain's owner leg, captured at act time
        // (like resolvedByLabel: the record survives a later commission delete).
        item.resolvedByOwner = tenantName(resolverTenant)
        notifyTenants(workItemAudience(item), resolverTenant, {
          kind: 'work.resolved',
          actor: tenantName(resolverTenant),
          projectId: item.projectId,
          projectName: findProject(item.projectId)?.name ?? '',
          subGoal: item.subGoal,
          workItemId: item.id,
        })
      }
      return true
    }
    return false
  },
  listContributions(projectId: string, viewerTenant?: string, viewerUserId?: string): Contribution[] {
    const rows = contributions.filter((c) => c.projectId === projectId)
    const band = (c: StoredContribution) => (c.status === 'open' ? 0 : 1)
    return [...rows]
      .sort((a, b) => band(a) - band(b) || (b.landingNumber ?? 0) - (a.landingNumber ?? 0) || b.openedAt - a.openedAt)
      .map((c) => publicContribution(c, viewerTenant, viewerUserId))
  },
  contributionForViewer(projectId: string, contributionId: string, tenantId: string, actorUserId?: string): Contribution | undefined {
    if (!self(this).grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return undefined
    const c = contributions.find((entry) => entry.id === contributionId && entry.projectId === projectId)
    return c ? publicContribution(c, tenantId, actorUserId) : undefined
  },
  attentionLedger(projectId: string, tenantId: string): import('../../contract/index.ts').AttentionLedger {
    const rows = contributions.filter((c) => c.projectId === projectId)
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    const ownerActs = tenantWritesAs(tenantId, ownerTenant)
    let humanActs = 0, delegatedActs = 0, machineActs = 0, escalations = 0
    // A monotonic-envelope approval taken by the HUMAN — the pattern the
    // self-proposed optimization watches for.
    let manualMonotonicApprovals = 0
    for (const c of rows) {
      // Explicit MCP runs have their own append-only receipts, not duplicate
      // fixture events. Count the per-call human act, and conservatively count
      // any execution whose slot may have been consumed.
      humanActs += c.effectAttempts?.length ?? 0
      machineActs += c.effectAttempts?.filter(contributionEffectConsumesSlot).length ?? 0
      for (const ev of c.events) {
        // The dual stamp (" · delegation-N") marks a delegate's execution —
        // our own stable format (locked by the delegations test). Display
        // names are attacker-controlled, so a name embedding the marker could
        // skew a COUNT — a cosmetic ledger miscount only, never authority
        // (the gates all compare raw tenant ids); accepted for the prototype.
        const delegated = ev.actor.includes(' · delegation-')
        switch (ev.kind) {
          case 'envelope-approved':
            if (delegated) delegatedActs += 1
            else {
              humanActs += 1
              if (!isEffectfulContribution(c)) manualMonotonicApprovals += 1
            }
            break
          case 'landed':
            delegated ? (delegatedActs += 1) : (humanActs += 1)
            break
          case 'review-required':
            humanActs += 1
            break
          case 'delegated-decision':
          case 'delegated-draft':
            delegatedActs += 1
            break
          case 'delegated-escalation':
            escalations += 1
            break
          case 'review-passed':
          case 'effect-executed':
            machineActs += 1
            break
        }
      }
    }
    const asks: import('../../contract/index.ts').AttentionAsk[] = []
    for (const c of rows) {
      if (c.status !== 'open') continue
      const mine = c.contributorTenant !== undefined && c.contributorTenant === tenantId
      const tier = tierFor(c)
      if (ownerActs) {
        // The owner's asks are the LIABILITY moments only a human can take.
        if (c.envelope?.status === 'proposed') {
          asks.push({ contributionId: c.id, title: c.title, function: 'liability', label: 'Approve the effect envelope — you become responsible for its acts' })
        } else if (tier.level === 2) {
          asks.push({ contributionId: c.id, title: c.title, function: 'liability', label: 'The floor: only you can land this (irreversible effects)' })
        }
      }
      if (mine && tier.level === 1) {
        // The contributor's next step — error-catching a machine act holds.
        const latest = c.changeset?.length ?? 0
        if (latest === 0) {
          asks.push({ contributionId: c.id, title: c.title, function: 'error-catching', label: 'Crystallize a changeset — un-crystallized work has nothing a reviewer can pass' })
        } else if (contributionReviewVersion(c) !== latest) {
          const label = `Ask the project owner to start a model review of v${latest}, or review and land manually`
          asks.push({ contributionId: c.id, title: c.title, function: 'error-catching', label })
        }
      }
    }
    // The self-proposed optimization (owner-only): ≥2 manual approvals of
    // MONOTONIC envelopes with no approve-envelope delegation standing —
    // a pattern a draft-mode delegation could hold.
    const hasApproveDelegation = delegations.some((d) => d.projectId === projectId && d.actKind === 'approve-envelope' &&
      (d.expiresAt === undefined || d.expiresAt > Date.now()))
    const proposal =
      contributionRuntimeMode() === 'fixture' && ownerActs && manualMonotonicApprovals >= 2 && !hasApproveDelegation
        ? `${manualMonotonicApprovals} of your approvals were monotonic-only envelopes — a draft-mode delegation could hold these (irreversible ones would still escalate to you).`
        : undefined
    return { humanActs, delegatedActs, machineActs, escalations, asks, ...(proposal ? { proposal } : {}) }
  },
  listDelegations(projectId: string, viewerTenant?: string): Delegation[] {
    return delegations.filter((d) => d.projectId === projectId).map((d) => publicDelegation(d, viewerTenant))
  },
  patchDelegation(projectId: string, did: string, request: PatchDelegationRequest, tenantId: string): Delegation | 'forbidden' | undefined {
    const d = delegations.find((row) => row.id === did && row.projectId === projectId)
    const project = findProject(projectId)
    if (!d || !project) return undefined
    if (d.delegatorTenant !== tenantId || !tenantWritesAs(tenantId, project.tenantId ?? defaultTenantId())) return 'forbidden'
    const input = delegationPolicyPatch(request)
    const versions = delegationVersions(d)
    const represented = versions.find((version) => version.revision === input.expectedRevision + 1)
    if (represented && sameDelegationPolicy(represented, input)) return publicDelegation(d, tenantId)
    if (input.expectedRevision !== (d.revision ?? 0)) {
      throw new ConflictError('This Delegation policy changed. Review its current version before editing again.')
    }
    if (versions.length >= MAX_DELEGATION_VERSIONS) throw new ConflictError('This Delegation has reached its 50-version limit. Revoke it and create a replacement.')
    if (input.expiresAt !== null && input.expiresAt <= Date.now()) throw new ValidationError('The expiry must be in the future.')
    const version = {
      revision: input.expectedRevision + 1, policy: input.policy, escalation: input.escalation, mode: input.mode,
      ...(input.expiresAt === null ? {} : { expiresAt: input.expiresAt }),
      updatedAt: Math.max(Date.now(), versions.at(-1)!.updatedAt),
    }
    return commitMutationBatch(() => {
      d.policy = version.policy
      d.escalation = version.escalation
      d.mode = version.mode
      d.revision = version.revision
      if (version.expiresAt === undefined) delete d.expiresAt
      else d.expiresAt = version.expiresAt
      d.versions = [...versions, version]
      emit({ type: 'delegation.changed', projectId })
      persist()
      return publicDelegation(d, tenantId)
    })
  },
  getDelegationRevocation(
    revocationId: string,
    projectId: string,
    did: string,
    expectedCreatedAt: number | undefined,
    tenantId: string,
    expectedRevision?: number,
  ): true | 'invalid' | undefined {
    return delegationRevocationReceipt(revocationId, projectId, did, expectedCreatedAt, tenantId, expectedRevision)
  },
  getDelegatedJudgment(
    id: string,
    projectId: string,
    contributionId: string,
    delegationId: string,
    tenantId: string,
  ): Contribution | 'invalid' | undefined {
    if (!isDelegatedJudgmentId(id)) return 'invalid'
    const contribution = contributions.find(
      (candidate) => candidate.id === contributionId && candidate.projectId === projectId,
    )
    if (!contribution) return undefined
    // A real attempt cannot be adopted by the legacy fixture path, including
    // while pending or after an uncertain result without a timeline event.
    if (contributions.some((candidate) => candidate.judgmentAttempts?.some((run) => run.id === id))) return 'invalid'
    const event = contribution.events.find((candidate) => candidate.id === id)
    if (!event) {
      const collision = contributions.some((candidate) => candidate.events.some((entry) => entry.id === id))
      return collision ? 'invalid' : undefined
    }
    if (
      !['delegated-decision', 'delegated-draft', 'delegated-escalation'].includes(event.kind) ||
      event.delegationId !== delegationId ||
      event.delegatedByTenant !== tenantId
    ) return 'invalid'
    return publicContribution(contribution, tenantId)
  },
  runDelegation(
    projectId: string,
    cid: string,
    did: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Contribution | 'forbidden' | 'self' | 'inapplicable' | 'invalid' | 'unconfigured' | undefined {
    if (contributionRuntimeMode() === 'unconfigured') return 'unconfigured'
    if (options.logicalId) {
      const represented = self(this).getDelegatedJudgment(options.logicalId, projectId, cid, did, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') return 'invalid'
    }
    const d = delegations.find((x) => x.id === did && x.projectId === projectId)
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!d || !c) return undefined
    if (d.expiresAt !== undefined && d.expiresAt <= Date.now()) return 'inapplicable'
    if (c.status !== 'open') return 'inapplicable'
    const isContributor = c.contributorTenant !== undefined && c.contributorTenant === tenantId
    if (isContributor && tenantId !== d.delegatorTenant) return 'self'
    // The decide path appends TWO events (the act's own + the decision record),
    // so it needs two slots under the bound (review finding: no overshoot).
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS - 1) return 'inapplicable'
    const now = Date.now()
    const stamp = `${d.agentLabel} for ${tenantName(d.delegatorTenant)} · ${d.id}`
    const pushEvent = (kind: 'delegated-decision' | 'delegated-draft' | 'delegated-escalation', body: string) => {
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind,
        at: now,
        actor: stamp,
        body,
        delegationId: d.id,
        delegationRevision: d.revision ?? 0,
        ...(options.logicalId ? { delegatedByTenant: tenantId } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
    }
    // The act must be pending: approve-envelope needs a proposed envelope;
    // land needs an open contribution (already checked).
    if (d.actKind === 'approve-envelope' && c.envelope?.status !== 'proposed') return 'inapplicable'
    // Mechanical triggers — structural facts, checked for real, through the
    // SAME definitions the tier arithmetic uses (one source: drift between the
    // two is what would un-delegate the floor — review finding).
    return commitMutationBatch(() => {
      const holds: Record<import('../../contract/index.ts').EscalationTrigger, boolean> = {
        effectful: isEffectfulContribution(c),
        unreviewed: (c.changeset?.length ?? 0) === 0 || c.reviewedVersion !== c.changeset!.length,
        stranger: landedCountFor(projectId, c.contributorTenant) === 0,
      }
      const fired = d.escalation.filter((t) => holds[t])
      if (fired.length > 0) {
        pushEvent('delegated-escalation', `escalated to ${tenantName(d.delegatorTenant)} — ${fired.join(', ')}`)
        return publicContribution(c, tenantId)
      }
      const verdict = `policy satisfied (mock) — would ${d.actKind === 'land' ? 'land' : 'approve the envelope'}`
      if (d.mode === 'draft') {
        pushEvent('delegated-draft', verdict)
        return publicContribution(c, tenantId)
      }
      // Decide: execute AS the delegator (the conservation law), the act's own
      // event dual-stamped FROM THE START via `eventActor`. The outer batch
      // commits that act and this receipt in one durable snapshot.
      const out =
        d.actKind === 'approve-envelope'
          ? self(this).approveEnvelope(projectId, cid, d.delegatorTenant, principal, stamp)
          : self(this).landContribution(projectId, cid, d.delegatorTenant, principal, { eventActor: stamp })
      if (typeof out !== 'object') return 'inapplicable'
      pushEvent('delegated-decision', verdict.replace('would ', ''))
      return publicContribution(c, tenantId)
    })
  },
  contributionReviewOwner(projectId: string, tenantId: string): boolean {
    const project = findProject(projectId)
    return !!project && tenantWritesAs(tenantId, project.tenantId ?? defaultTenantId())
  },
  getContributionReview(
    id: string,
    projectId: string,
    contributionId: string,
    tenantId: string,
    expectedVersion?: number,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionReviewId(id)) return 'invalid'
    const contribution = contributions.find(
      (candidate) => candidate.id === contributionId && candidate.projectId === projectId,
    )
    if (!contribution) return undefined
    const event = contribution.events.find((candidate) => candidate.id === id)
    if (!event) {
      const collision = contributions.some((candidate) => candidate.events.some((entry) => entry.id === id))
      return collision ? 'invalid' : undefined
    }
    if (
      event.kind !== 'review-passed' ||
      !Number.isSafeInteger(event.reviewedVersion) ||
      (event.reviewedVersion ?? 0) < 1 ||
      event.reviewedByTenant !== tenantId ||
      (expectedVersion !== undefined && event.reviewedVersion !== expectedVersion)
    ) return 'invalid'
    return publicContribution(contribution, tenantId)
  },
  async proposeMcpEnvelope(
    projectId: string,
    cid: string,
    req: import('../../contract/index.ts').ProposeEnvelopeRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Promise<Contribution | 'closed' | 'invalid' | 'forbidden' | 'conflict' | 'capped' | undefined> {
    if (!self(this).grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return undefined
    if (!options.logicalId || !Number.isSafeInteger(req.expectedVersion) || (req.expectedVersion ?? -1) < 0) return 'invalid'
    const actorUserId = principal?.kind === 'user' ? activeMcpActor(tenantId, principal.id) : undefined
    const represented = self(this).getContributionEnvelopeProposal(options.logicalId, projectId, cid, req, tenantId, actorUserId)
    if (represented !== undefined) return represented
    const c = contributions.find((entry) => entry.id === cid && entry.projectId === projectId)
    if (!c) return undefined
    const lines = normalizedEnvelopeProposalLines(req)
    if (!lines || !lines.some((line) => line.mcp)) return 'invalid'
    const request = { lines, expectedVersion: req.expectedVersion }
    const preparedLines = await prepareContributionMcpLines(self(this), tenantId, lines, actorUserId)
    if (!preparedLines) return 'invalid'
    if (!contributions.includes(c)) return 'conflict'
    if (!self(this).grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return undefined
    return self(this).proposeEnvelope(projectId, cid, request, tenantId, principal, { ...options, preparedLines })
  },
  async runContributionMcpEffect(
    projectId: string,
    cid: string,
    lineId: string,
    tenantId: string,
    options: { logicalId: string; expectedVersion: number; actorUserId?: string },
  ): Promise<Contribution | 'forbidden' | 'invalid' | 'conflict' | undefined> {
    if (!self(this).grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return undefined
    const { logicalId, expectedVersion, actorUserId } = options
    if (!isContributionEffectExecutionId(logicalId) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !lineId) return 'invalid'
    const c = contributions.find((entry) => entry.id === cid && entry.projectId === projectId)
    if (!c) return undefined
    const represented = c.effectAttempts?.find((run) => run.id === logicalId)
    if (represented) {
      if (represented.tenantId !== tenantId || represented.lineId !== lineId || represented.envelopeVersion !== expectedVersion) return 'conflict'
      if (represented.ownerUserId && activeMcpActor(tenantId, actorUserId) !== represented.ownerUserId) return 'forbidden'
      return publicContribution(c, tenantId, actorUserId)
    }
    if (contributions.some((entry) => entry.events.some((event) => event.id === logicalId) ||
      entry.effectAttempts?.some((run) => run.id === logicalId) || entry.reviewAttempts?.some((run) => run.id === logicalId) ||
      entry.judgmentAttempts?.some((run) => run.id === logicalId))) return 'conflict'
    if (!contributionEffectActor(c, tenantId)) return 'forbidden'
    const workOpen = () => c.workItemId === undefined || openSubGoals.some((item) =>
      item.id === c.workItemId && item.projectId === projectId && item.status === 'open')
    if (!workOpen()) return 'conflict'
    const envelope = c.envelope
    const line = envelope?.lines.find((entry) => entry.id === lineId)
    if (c.status !== 'open' || !envelope || envelope.status !== 'approved' || envelope.version !== expectedVersion ||
      envelope.approvedVersion !== expectedVersion || !line?.mcpAuthority || !line.mcp || line.used >= line.cardinality ||
      (c.effectAttempts?.length ?? 0) >= CONTRIBUTION_EFFECT_ATTEMPT_MAX || c.effectAttempts?.some((run) => run.status === 'pending')) return 'conflict'
    if (!currentContributionMcpLine(self(this), tenantId, line, activeMcpActor(tenantId, actorUserId))) return 'forbidden'
    const run = createContributionEffectAttempt({ id: logicalId, tenantId, projectId, contributionId: cid,
      envelopeVersion: expectedVersion, lineId, actor: tenantName(tenantId), connectionLabel: line.mcp.connectionLabel,
      call: line.mcpAuthority.call, startedAt: Date.now(),
      ...(line.mcpAuthority.ownerUserId ? { ownerUserId: line.mcpAuthority.ownerUserId } : {}),
      ...(line.mcpAuthority.transport === 'stdio' ? { transport: 'stdio' as const } : {}) })
    const fence = {}
    commitMutationBatch(() => {
      c.effectAttempts ??= []
      c.effectAttempts.push(run)
      line.used += 1
      // Permanent conservative floor: an admitted external call is never made
      // low-risk by replacing its envelope or losing the acknowledgement.
      c.effectsFired = true
      emit({ type: 'contribution.changed', projectId })
      persist()
    })
    activeContributionEffects.set(logicalId, fence)
    try {
      let outcome: McpBoundExecutionOutcome
      try {
        outcome = await executeBoundMcpCall(self(this), tenantId, run.call, () =>
          activeContributionEffects.get(logicalId) === fence && contributions.includes(c) &&
          contributionEffectActor(c, tenantId) && workOpen() && c.status === 'open' && c.envelope === envelope &&
          envelope.status === 'approved' && envelope.approvedVersion === expectedVersion &&
          c.effectAttempts?.includes(run) === true && run.status === 'pending' &&
          currentContributionMcpLine(self(this), tenantId, line, activeMcpActor(tenantId, actorUserId)), actorUserId)
      } catch {
        outcome = { status: 'uncertain', summary: '' }
      }
      if (activeContributionEffects.get(logicalId) !== fence) return 'conflict'
      const settled = settleContributionEffectAttempt(run, outcome, Math.max(Date.now(), run.startedAt))
      return commitMutationBatch(() => {
        c.effectAttempts![c.effectAttempts!.indexOf(run)] = settled
        if (!contributionEffectConsumesSlot(settled)) line.used -= 1
        emit({ type: 'contribution.changed', projectId })
        persist()
        // A revoked caller receives no fresh content even if their submitted
        // call completed; its receipt remains available to current readers.
        return self(this).grantSubjectVisible({ kind: 'project', id: projectId }, tenantId) &&
          (!run.ownerUserId || activeMcpActor(tenantId, actorUserId) === run.ownerUserId)
          ? publicContribution(c, tenantId, actorUserId) : undefined
      })
    } finally {
      if (activeContributionEffects.get(logicalId) === fence) activeContributionEffects.delete(logicalId)
    }
  },
  createA2aPeer(name: string, tenantId: string = defaultTenantId()): { peer: A2aPeer; token: string } {
    const token = mintRelaySecret()
    const peer: StoredA2aPeer = {
      id: `peer-${(kernelState.seq.a2aPeer += 1)}`,
      name: name.trim().slice(0, 120),
      createdAt: Date.now(),
      secretHint: relaySecretHint(token),
      tokenHash: hashRelaySecret(token),
      tenantId,
    }
    A2A_PEERS.set(peer.id, peer)
    persist()
    return { peer: publicPeer(peer), token }
  },
  listA2aPeers(tenantId?: string): A2aPeer[] {
    return [...A2A_PEERS.values()]
      .filter((p) => (tenantId === undefined ? true : rowVisibleTo(p, tenantId)))
      .map(publicPeer)
  },
  getA2aPeer(id: string, tenantId?: string): A2aPeer | undefined {
    const peer = A2A_PEERS.get(id)
    if (!peer) return undefined
    if (tenantId !== undefined && !rowVisibleTo(peer, tenantId)) return undefined
    return publicPeer(peer)
  },
  deleteA2aPeer(id: string, tenantId?: string): boolean {
    const peer = A2A_PEERS.get(id)
    if (!peer) return false
    if (tenantId !== undefined && !ownsGrantSubject(peer, tenantId)) return false
    const had = A2A_PEERS.delete(id)
    if (had) persist()
    return had
  },
  resolveA2aPeer(authorization: string | undefined): A2aPeer | undefined {
    const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
    if (!token) return undefined
    const hash = hashRelaySecret(token)
    for (const p of A2A_PEERS.values()) {
      if (sameSecretHash(p.tokenHash, hash)) return publicPeer(p)
    }
    return undefined
  },
}
