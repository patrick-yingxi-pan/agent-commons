import { ImageAssetRegistry, rehydrateImageAssets } from '../imageAssets.ts'
import { isProviderCreationId } from '../providerCreationIdentity.ts'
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
import { AGENT_PROPOSALS, COMMISSIONS, MODEL_PROVIDERS, PROVIDER_CONFIGS, SESSIONS, SYSTEM_PROMPT_LIB, WORKER_AGENTS, agentAuthorityCeiling, agentOwnershipRegistry, assertCatalogModels, bridgeProviderConfig, bridges, clampContributorRole, commissionMcpRegistry, commitMutationBatch, contributions, defaultTenantId, defaultsFor, dropRegistryDefault, emit, emitAgentChanged, emitProjectChanged, emitProviderChanged, emitSystemPromptChanged, equivalentAuthority, equivalentBudget, exactProviderById, findProject, kernelRetiredAgentCreationIds, kernelState, openSubGoals, persist, publicCommission, reclampAgentsOf, reclampCommissionsOf, registryVisible, relay, replaceProviderModels, resolveAgent, resolveProvider, retiredProviderCreationIds, self, serveProposal, setRegistryDefault, snapshot, sweepSessionModelPicks, tenantName, unstampedBridgeVisibleTo, usageRegistry, validateProviderProtocolConfig } from './kernel.ts'

export const cognitionSlice = {
  listAgents(tenantId?: string): Agent[] {
    // Tenant-scoped (F2/PD9): the shared default agent (no tenantId) is visible to all; a
    // created one only to its tenant. No arg ⇒ all (internal use, e.g. resolveAgent).
    return [...WORKER_AGENTS.values()].filter((a) => registryVisible(a, tenantId))
  },
  getAgent(id?: string): Agent {
    return resolveAgent(id)
  },
  agentProvenance(id: string) {
    return agentOwnershipRegistry.get(id)
  },
  agentRequestActor(headers?: Record<string, string | string[] | undefined>): ProxyActor | undefined {
    const who = self(this).identity(headers)
    if (!agentPerson(who, self(this).capabilities().features.authGate)) return undefined
    return accounts.identityFor(who.user.id, who.tenant.id) ? { tenantId: who.tenant.id, userId: who.user.id } : undefined
  },
  createAgentFromRequest(
    input: CreateAgentRequest,
    tenantId?: string,
    options: { logicalId?: string; ownerUserId?: string } = {},
  ): Agent {
    const provider = exactProviderById(input.providerId, tenantId)
    if (!provider) throw new ValidationError(`An agent must name a registered model provider — no provider '${input.providerId ?? ''}'.`)
    const entry = input.systemPromptId ? SYSTEM_PROMPT_LIB.get(input.systemPromptId) : undefined
    if (!entry) throw new ValidationError(`An agent must name a library system prompt — no system prompt '${input.systemPromptId ?? ''}'.`)
    return self(this).createAgent({
      label: input.label,
      systemPrompt: entry.body,
      systemPromptId: entry.id,
      providerId: provider.id,
      // Minimal risk (INV-9 'none' class): an omitted tool grant means NO tools — the
      // API never widens silently. The full catalog is an EXPLICIT, visible grant
      // (the dialog's checkbox; the tool builder stamps it onto the consent card).
      tools: input.tools ?? [],
      instructions: input.instructions ?? '',
      authority: input.authority,
      budget: input.budget,
    }, tenantId, options)
  },
  getAgentCreation(id: string, tenantId: string): Agent | 'invalid' | 'retired' | undefined {
    if (!isAgentCreationId(id)) return 'invalid'
    if (kernelRetiredAgentCreationIds.has(id)) return 'retired'
    const agent = WORKER_AGENTS.get(id)
    if (!agent) return undefined
    if (agent.tenantId !== tenantId) return 'invalid'
    return agent
  },
  updateAgentFromRequest(
    id: string,
    patch: AgentConfigurationPatch,
    expectedRevision?: number,
  ): Agent | undefined {
    const current = WORKER_AGENTS.get(id)
    if (!current) return undefined
    const currentRevision = current.revision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This agent changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    let providerId = current.providerId
    if ('providerId' in patch) {
      const targetProvider = exactProviderById(patch.providerId, current.tenantId)
      if (!patch.providerId || !targetProvider) {
        throw new ValidationError(`An agent must name a registered model provider — no provider '${patch.providerId ?? ''}'.`)
      }
      providerId = patch.providerId
    }
    let systemPrompt = current.systemPrompt
    let systemPromptId = current.systemPromptId
    if ('systemPromptId' in patch) {
      const entry = patch.systemPromptId ? SYSTEM_PROMPT_LIB.get(patch.systemPromptId) : undefined
      if (!entry) throw new ValidationError(`An agent must name a library system prompt — no system prompt '${patch.systemPromptId ?? ''}'.`)
      systemPromptId = entry.id
      systemPrompt = entry.body
    }
    const authority = 'authority' in patch ? patch.authority : current.authority
    const budget = 'budget' in patch ? patch.budget : current.budget
    const provider = resolveProvider(providerId)
    if (authority) mintAuthority(provider.authority, authority)
    if (budget) mintBudget(usageRegistry.budgetCeilings([provider.plan]), budget)
    const next: Agent = {
      ...current,
      label: patch.label ?? current.label,
      instructions: 'instructions' in patch ? patch.instructions ?? '' : current.instructions,
      tools: patch.tools ?? current.tools,
      providerId,
      systemPrompt,
      systemPromptId,
      authority,
      budget,
      // The D18 publish/unpublish act — an explicit toggle on the patch path only
      // (never a creation side-effect). Normalized: false stores as absent.
      published: 'published' in patch ? (patch.published === true ? true : undefined) : current.published,
      id: current.id,
      revision: currentRevision + 1,
    }
    // D25 versioning: an owner edit that changes the DEFINITION of a published
    // agent bumps the version and logs authorship (private edits are drafts —
    // they don't version). Compared against `current`, so a no-op patch is silent.
    const definitionChanged =
      next.label !== current.label ||
      next.systemPrompt !== current.systemPrompt ||
      next.instructions !== current.instructions ||
      JSON.stringify(next.tools) !== JSON.stringify(current.tools)
    if (current.published === true && definitionChanged) {
      next.version = (current.version ?? 1) + 1
      next.changelog = [
        ...(current.changelog ?? []),
        { version: next.version, author: tenantName(current.tenantId ?? defaultTenantId()), note: 'Edited by the owner', at: Date.now() },
      ]
    }
    WORKER_AGENTS.set(id, next)
    reclampCommissionsOf(next) // D8 runtime: a narrowed Agent re-clamps its Contributors' grants
    // A re-bound provider changes what sessions INHERITING this Agent's provider
    // resolve to — their held model picks may now name another catalog's entries.
    if (next.providerId !== current.providerId) sweepSessionModelPicks()
    emitAgentChanged(next, current.published === true || next.published === true)
    persist()
    return next
  },
  listProviders(tenantId?: string): ModelProvider[] {
    const defaultId = defaultsFor(tenantId)?.providerId
    const standalone = [...MODEL_PROVIDERS.values()]
      .filter((p) => registryVisible(p, tenantId))
      .map((p) => {
        // Protocol is connection truth, never provider-row truth. Strip any
        // stale/legacy row field before deriving the safe read projection.
        const { protocol: _storedProtocol, replyOutputTokens: _storedReplyLimit, ...storedProvider } = p
        const provider = { ...storedProvider, definitionRevision: p.definitionRevision ?? 0 }
        const config = PROVIDER_CONFIGS.get(p.id)
        return p.kind === 'session'
          ? // The relay's live serving picture, stamped per read like `online`
            // (v5 handshake, observed half): how many conversations hold an
            // in-flight turn, and the negotiated admission window. Kept live by
            // `relay.activity` events; never stored, stripped at every patch.
            { ...provider, online: relay.online(p.id), activeConversations: relay.activeConversations(p.id), conversationWindow: relay.window(p.id) }
          : // What an UNSET pick resolves to and whether its server-only endpoint
            // can honestly execute. Both are serve-time stamps, never caller or
            // snapshot truth.
            {
              ...provider,
              connectionRevision: p.connectionRevision ?? 0,
              ...(config?.protocol === undefined
                ? { protocol: 'anthropic-messages' as const }
                : isEndpointProtocol(config.protocol)
                  ? { protocol: config.protocol }
                  : {}),
              defaultModelId: resolvedModelId(config),
              replyOutputTokens: resolveReplyOutputTokens(config ?? {}),
              execution: endpointExecution(config),
            }
      })
    const bridged = bridges
      .projectedProviders(tenantId)
      .filter((p) => p.tenantId !== undefined || unstampedBridgeVisibleTo(tenantId))
    const ordered = [
      ...standalone.filter((p) => !p.tenantId),
      ...bridged.filter((p) => !p.tenantId),
      ...standalone.filter((p) => Boolean(p.tenantId)),
      ...bridged.filter((p) => Boolean(p.tenantId)),
    ]
    return ordered.map((p) => (p.id === defaultId ? { ...p, isDefault: true } : p))
  },
  setDefaultProvider(id: string | undefined, tenantId?: string): void {
    if (id !== undefined && !self(this).listProviders(tenantId).some((p) => p.id === id)) {
      throw new ValidationError(`No provider '${id}' to set as the default.`)
    }
    const ownerTenant = tenantId ?? defaultTenantId()
    const previous = defaultsFor(ownerTenant)?.providerId
    if (previous === id) return
    setRegistryDefault('providerId', id, ownerTenant)
    const changedId = id ?? previous
    if (changedId) emit({ type: 'provider.changed', providerId: changedId, tenantId: ownerTenant })
    persist()
  },
  getProvider(id?: string): ModelProvider {
    return resolveProvider(id)
  },
  providerConfig(id?: string): ProviderConfig {
    return PROVIDER_CONFIGS.get(id ?? '') ?? bridgeProviderConfig(id) ?? DEFAULT_PROVIDER_CONFIG
  },
  providerExecutionConfig(id?: string): ProviderConfig {
    const rawConfig = PROVIDER_CONFIGS.get(id ?? '') ?? bridgeProviderConfig(id) ?? DEFAULT_PROVIDER_CONFIG
    const { usageIdentity: _runtimeIdentity, ...config } = rawConfig
    const provider = exactProviderById(id)
    // Shared infrastructure must never expose one tenant's credential usage to
    // another. Runtime observation identity is absent from durable configuration.
    return { ...config, ...(provider?.tenantId && provider.kind !== 'session' ? {
      usageIdentity: { providerId: provider.id, tenantId: provider.tenantId, connectionRevision: provider.connectionRevision ?? 0, epoch: kernelState.providerUsageEpoch },
    } : {}) }
  },
  providerCredentialBindings(): { reference: string; providerId: string }[] {
    return [...PROVIDER_CONFIGS.entries()].flatMap(([providerId, config]) =>
      config.apiKeyEnv ? [{ reference: config.apiKeyEnv, providerId }] : [],
    )
  },
  createProvider(
    input: Omit<ModelProvider, 'id'>,
    config: ProviderConfig = {},
    tenantId?: string,
    options: { logicalId?: string; isDefault?: boolean } = {},
  ): ModelProvider {
    const ownerTenant = tenantId ?? input.tenantId
    // A keyed registration owns this exact row beyond the process-local HTTP
    // response cache. Returning the represented row is deliberately side-effect
    // free: a later default choice must not be rewound by replaying an old mint.
    if (options.logicalId) {
      if (retiredProviderCreationIds.has(options.logicalId)) {
        throw new ProviderProbeError('That provider registration identity was already removed.')
      }
      if (!ownerTenant) {
        throw new ValidationError('A keyed provider registration must be account-scoped.')
      }
      const represented = MODEL_PROVIDERS.get(options.logicalId)
      if (represented) {
        if (represented.tenantId !== ownerTenant) {
          throw new ValidationError('That provider registration identity is already owned by another account.')
        }
        return represented
      }
    }
    if (input.plan) mintBudget(usageRegistry.planCeilings(), input.plan)
    validateProviderProtocolConfig(config)
    if (config.baseURL && !config.capabilities) {
      throw new ProviderProbeError('A provider endpoint must pass the conformance probe before it is registered.')
    }
    // The credential-exfiltration wall (see validApiKeyEnv): a config may only ever
    // reference a PROVIDER_* env var, so no other server secret can be pointed at a
    // caller-supplied endpoint. The probe checks this too (before any request leaves);
    // this is the belt at the mint seam itself.
    if (!validApiKeyEnv(config.apiKeyEnv)) {
      throw new ProviderProbeError(`A provider credential must reference a 'PROVIDER_*' env var, not '${config.apiKeyEnv}'.`)
    }
    // The session-kind walls (docs/delegated-cognition-provider.md §6.3/§6.4), belt at
    // the mint seam like the two above: a relay has nothing to dial (an endpoint config
    // on it is a confusion, refused loudly), MUST carry an explicit `toolUse` boolean
    // (the capability is the MAILBOX's, code-owned — v2 relays tool calls, so the route
    // stamps `true`; leaving it to the unset default would silently mean tools-on, the
    // dangerous inversion §6.3 refuses), carries the hashed secret it authenticates by,
    // and is forced tenant-scoped (a shared relay would route one tenant's prompts to
    // another tenant's session model).
    if (config.kind === 'session') {
      if (config.baseURL || config.apiKeyEnv || config.protocol || config.replyOutputTokens !== undefined) {
        throw new ProviderProbeError('A Session provider has no endpoint to dial — it must not carry a baseURL, protocol, credential, or reply output limit.')
      }
      if (input.models) {
        throw new ProviderProbeError('A Session provider has no model catalog — its cognition is whatever session drains its mailbox.')
      }
      if (typeof config.capabilities?.toolUse !== 'boolean') {
        throw new ProviderProbeError('A Session provider must be minted with an explicit toolUse capability — never the unset default.')
      }
      if (!config.secretHash) {
        throw new ProviderProbeError('A Session provider must carry the hash of its rendezvous secret.')
      }
      if (!(tenantId ?? input.tenantId)) {
        throw new ProviderProbeError('A Session provider must be tenant-scoped — it can never be shared.')
      }
    }
    // A declared catalog is validated at the funnel (shape + unique ids); its source
    // stamp is server-derived — a caller-declared list is 'static' unless the route
    // fetched it from the endpoint itself ('listed'), and a provider with no catalog
    // carries no source at all.
    assertCatalogModels(input.models)
    // Stamp the creating tenant (F2/PD9) so listProviders(tenant) scopes it; unset ⇒ shared.
    // `isDefault` and `defaultModelId` are stripped: both are serve-time stamps
    // (the per-tenant pointer; the config-resolved model) — stored on the entity
    // they would leak across tenants / drift from the config they mirror.
    const provider: ModelProvider = {
      id: options.logicalId ?? `provider-${(kernelState.seq.provider += 1)}`,
      tenantId: ownerTenant,
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.secretHint ? { secretHint: input.secretHint } : {}),
      label: input.label,
      modelFamily: input.modelFamily,
      effortLevels: input.effortLevels,
      ...(input.models ? { models: input.models } : {}),
      ...(input.catalogSource ? { catalogSource: input.catalogSource } : {}),
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.authority ? { authority: input.authority } : {}),
      definitionRevision: 0,
      ...(config.kind === 'session' ? {} : { connectionRevision: 0 }),
    }
    if (!provider.models) delete provider.catalogSource
    else provider.catalogSource ??= 'static'
    return commitMutationBatch(() => {
      MODEL_PROVIDERS.set(provider.id, provider)
      const { usageIdentity: _runtimeIdentity, ...durableConfig } = config
      PROVIDER_CONFIGS.set(provider.id, durableConfig)
      emitProviderChanged(provider)
      persist()
      if (options.isDefault === true) self(this).setDefaultProvider(provider.id, ownerTenant)
      return provider
    })
  },
  providerAcceptsRelaySecret(id: string, secret: string): boolean {
    const config = PROVIDER_CONFIGS.get(id)
    return config?.kind === 'session' && !!config.secretHash &&
      sameSecretHash(config.secretHash, hashRelaySecret(secret))
  },
  updateProvider(
    id: string,
    patch: ProviderDefinitionPatch,
    expectedRevision?: number,
  ): ModelProvider | undefined {
    const current = MODEL_PROVIDERS.get(id)
    if (!current) return undefined
    const currentRevision = current.definitionRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This provider definition changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (Object.keys(patch).length === 0) return current
    if (patch.plan) mintBudget(usageRegistry.planCeilings(), patch.plan)
    const next: ModelProvider = {
      ...current,
      ...patch,
      id: current.id,
      definitionRevision: currentRevision + 1,
    }
    MODEL_PROVIDERS.set(id, next)
    reclampAgentsOf(next) // D8 runtime: a narrowed provider re-clamps its Agents (+ their commissions)
    emitProviderChanged(next)
    persist()
    return next
  },
  replaceProviderConnection(
    id: string,
    config: ProviderConfig,
    catalog?: ModelInfo[] | null,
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
    if (PROVIDER_CONFIGS.get(id)?.kind === 'session' || config.kind === 'session') {
      throw new ValidationError('A Session provider has no endpoint connection to update.')
    }
    validateProviderProtocolConfig(config)
    if (config.baseURL && !config.capabilities) {
      throw new ProviderProbeError('A provider endpoint must pass the conformance probe before its connection is updated.')
    }
    if (!validApiKeyEnv(config.apiKeyEnv)) {
      throw new ProviderProbeError(`A provider credential must reference a 'PROVIDER_*' env var, not '${config.apiKeyEnv}'.`)
    }
    if (Array.isArray(catalog)) assertCatalogModels(catalog)

    const { usageIdentity: _runtimeIdentity, ...durableConfig } = config
    PROVIDER_CONFIGS.set(id, durableConfig)
    let next: ModelProvider = { ...current, connectionRevision: currentRevision + 1 }
    if (catalog === null) {
      const { models: _models, catalogSource: _source, ...withoutCatalog } = next
      next = withoutCatalog
    } else if (catalog !== undefined) {
      next = { ...next, models: catalog, catalogSource: 'listed' }
    }
    MODEL_PROVIDERS.set(id, next)
    // A model-only rotation also changes a catalog-less provider's choices.
    sweepSessionModelPicks()
    emitProviderChanged(next)
    persist()
    return next
  },
  refreshProviderModels(id: string, models: ModelInfo[], expectedRevision?: number): ModelProvider | undefined {
    return replaceProviderModels(id, models, 'listed', expectedRevision)
  },
  replaceStaticProviderModels(id: string, models: ModelInfo[], expectedRevision?: number): ModelProvider | undefined {
    return replaceProviderModels(id, models, 'static', expectedRevision)
  },
  rotateProviderSecret(
    id: string,
    options: { logicalId?: string; secret?: string; expectedRevision?: number } = {},
  ): { provider: ModelProvider; secret: string } | undefined {
    const current = MODEL_PROVIDERS.get(id)
    const config = PROVIDER_CONFIGS.get(id)
    if (!current || config?.kind !== 'session') return undefined
    const keyed = options.logicalId !== undefined || options.secret !== undefined
    if ((options.logicalId === undefined) !== (options.secret === undefined)) {
      throw new ValidationError('A keyed Session-secret rotation requires both its logical identity and derived secret.')
    }
    const matchingReceipt = current.secretRotationReceipt?.id === options.logicalId
      ? current.secretRotationReceipt
      : undefined
    if (keyed && matchingReceipt) {
      if (matchingReceipt.state === 'cancelled') {
        throw new ConflictError('This Session-secret rotation was cancelled.')
      }
      if (!sameSecretHash(config.secretHash ?? '', hashRelaySecret(options.secret!))) {
        throw new ConflictError('This Session-secret rotation no longer represents the active credential.')
      }
      return { provider: current, secret: options.secret! }
    }
    const currentRevision = current.connectionRevision ?? 0
    if (options.expectedRevision !== undefined && options.expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This provider connection changed elsewhere (expected revision ${options.expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    const secret = options.secret ?? mintRelaySecret()
    PROVIDER_CONFIGS.set(id, { ...config, secretHash: hashRelaySecret(secret) })
    let provider: ModelProvider = {
      ...current,
      secretHint: relaySecretHint(secret),
      connectionRevision: currentRevision + 1,
    }
    if (options.logicalId) {
      provider.secretRotationReceipt = { id: options.logicalId, state: 'applied' }
    } else {
      const { secretRotationReceipt: _, ...withoutReceipt } = provider
      provider = withoutReceipt
    }
    MODEL_PROVIDERS.set(id, provider)
    relay.retire(id)
    emitProviderChanged(provider)
    persist()
    return { provider, secret }
  },
  cancelProviderSecretRotation(
    id: string,
    logicalId: string,
    expectedRevision: number,
  ): ModelProvider | undefined {
    const current = MODEL_PROVIDERS.get(id)
    const config = PROVIDER_CONFIGS.get(id)
    if (!current || config?.kind !== 'session') return undefined
    if (current.secretRotationReceipt?.id === logicalId) {
      if (current.secretRotationReceipt.state === 'applied') {
        throw new ConflictError('This Session-secret rotation already applied. Retry to recover its active credential.')
      }
      return current
    }
    const currentRevision = current.connectionRevision ?? 0
    if (expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This provider connection changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    const provider: ModelProvider = {
      ...current,
      connectionRevision: currentRevision + 1,
      secretRotationReceipt: { id: logicalId, state: 'cancelled' },
    }
    MODEL_PROVIDERS.set(id, provider)
    emitProviderChanged(provider)
    persist()
    return provider
  },
  deleteProvider(
    id: string,
    expected?: { definitionRevision: number; connectionRevision: number },
  ): boolean {
    const removed = MODEL_PROVIDERS.get(id)
    if (!removed) return false
    const definitionRevision = removed.definitionRevision ?? 0
    const connectionRevision = removed.connectionRevision ?? 0
    if (
      expected &&
      (expected.definitionRevision !== definitionRevision ||
        expected.connectionRevision !== connectionRevision)
    ) {
      throw new ConflictError(
        `This provider changed elsewhere (expected definition revision ${expected.definitionRevision} and connection revision ${expected.connectionRevision}; current revisions ${definitionRevision} and ${connectionRevision}).`,
      )
    }
    if (id === DEFAULT_PROVIDER.id) throw new ConflictError('The default provider can’t be removed.')
    const bound = [...WORKER_AGENTS.values()].filter((a) => a.providerId === id)
    if (bound.length > 0) {
      throw new ConflictError(
        `${bound.length} agent${bound.length === 1 ? '' : 's'} still ${bound.length === 1 ? 'runs' : 'run'} on this provider — repoint ${bound.length === 1 ? 'it' : 'them'} first.`,
      )
    }
    return commitMutationBatch(() => {
      // Retire before the row drops so relay.disconnected captures the Provider's
      // tenant. The surrounding batch delays publication until every related row
      // is coherent; the event's routing snapshot then survives registry absence.
      if (PROVIDER_CONFIGS.get(id)?.kind === 'session') relay.retire(id)
      // A direct conversation pick is lightweight, unlike an Agent binding. It
      // falls back to the Agent provider and its provider-local model pick clears.
      for (const s of SESSIONS.filter((s) => s.providerId === id)) {
        delete s.providerId
        delete s.modelId
        s.metadataRevision = (s.metadataRevision ?? 0) + 1
        emit({ type: 'session.updated', session: s })
      }
      MODEL_PROVIDERS.delete(id)
      PROVIDER_CONFIGS.delete(id)
      if (isProviderCreationId(id)) retiredProviderCreationIds.add(id)
      dropRegistryDefault('providerId', id)
      emitProviderChanged(removed)
      persist()
      return true
    })
  },
  listSystemPrompts(tenantId?: string): SystemPromptEntry[] {
    const defaultId = defaultsFor(tenantId)?.promptId
    return [...SYSTEM_PROMPT_LIB.values()]
      .filter((p) => registryVisible(p, tenantId))
      .map((p) => ({ ...p, definitionRevision: p.definitionRevision ?? 0 }))
      .map((p) => (p.id === defaultId ? { ...p, isDefault: true } : p))
  },
  setDefaultSystemPrompt(id: string | undefined, tenantId?: string): void {
    if (id !== undefined && ![...SYSTEM_PROMPT_LIB.values()].some((p) => p.id === id && registryVisible(p, tenantId))) {
      throw new ValidationError(`No system prompt '${id}' to set as the default.`)
    }
    const ownerTenant = tenantId ?? defaultTenantId()
    const previous = defaultsFor(ownerTenant)?.promptId
    if (previous === id) return
    setRegistryDefault('promptId', id, ownerTenant)
    const changedId = id ?? previous
    if (changedId) emit({ type: 'systemprompt.changed', systemPromptId: changedId, tenantId: ownerTenant })
    persist()
  },
  getSystemPrompt(id?: string): SystemPromptEntry | undefined {
    return id ? SYSTEM_PROMPT_LIB.get(id) : undefined
  },
  runProbe(systemPromptId: string, providerId?: string): PromptProbeResult | undefined {
    const prompt = SYSTEM_PROMPT_LIB.get(systemPromptId)
    if (!prompt) return undefined
    return probeScore(prompt.targetFamily, resolveProvider(providerId).modelFamily)
  },
  updateSystemPrompt(
    id: string,
    patch: SystemPromptDefinitionPatch,
    expectedRevision?: number,
  ): SystemPromptEntry | undefined {
    const current = SYSTEM_PROMPT_LIB.get(id)
    if (!current) return undefined
    const currentRevision = current.definitionRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This system prompt changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (Object.keys(patch).length === 0) return current
    const next: SystemPromptEntry = {
      ...current,
      ...patch,
      id: current.id,
      definitionRevision: currentRevision + 1,
    }
    SYSTEM_PROMPT_LIB.set(id, next)
    emitSystemPromptChanged(next)
    persist()
    return next
  },
  deleteSystemPrompt(id: string, expectedRevision?: number): boolean {
    const current = SYSTEM_PROMPT_LIB.get(id)
    if (!current) return false
    const currentRevision = current.definitionRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This system prompt changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (id === SP_DEFAULT_ID) throw new ConflictError('The default system prompt can’t be removed.')
    const used = [...WORKER_AGENTS.values()].filter((a) => a.systemPromptId === id)
    if (used.length > 0) {
      throw new ConflictError(
        `${used.length} agent${used.length === 1 ? '' : 's'} still ${used.length === 1 ? 'uses' : 'use'} this prompt — repoint ${used.length === 1 ? 'it' : 'them'} first.`,
      )
    }
    return commitMutationBatch(() => {
      SYSTEM_PROMPT_LIB.delete(id)
      // The viewer-default flag is a shortcut, not a protection invariant.
      dropRegistryDefault('promptId', id)
      emitSystemPromptChanged(current)
      persist()
      return true
    })
  },
  listCommissions(projectId?: string, tenantId?: string): Commission[] {
    // A SHARED Project's Contributor list is public across tenants (P8 — GitHub-style public
    // contributors): every commission ON it is visible to any viewer, whichever tenant created
    // it. Otherwise the usual registry scoping (own + shared-seed).
    const onShared = projectId != null && findProject(projectId)?.shared === true
    const scoped = [...COMMISSIONS.values()]
      .filter((c) => onShared || registryVisible(c, tenantId))
      .filter((c) => (projectId ? c.projectId === projectId : true))
    // A FOREIGN Contributor on a shared project is exposed as identity-only (redacted); the
    // caller's own (registryVisible) — and internal callers with no tenant — keep full detail,
    // so the D12 authority/grant posture never crosses the tenant boundary.
    return scoped.map((c) => {
      if (tenantId === undefined) return c
      const mine = (c.tenantId ?? defaultTenantId()) === tenantId
      return registryVisible(c, tenantId)
        ? { ...c, mine }
        : { ...publicCommission(c), mine: false }
    })
  },
  getCommission(id: string): Commission | undefined {
    return COMMISSIONS.get(id)
  },
  commissionVisibleToTenant(id: string, tenantId?: string): Commission | undefined {
    const c = COMMISSIONS.get(id)
    if (!c) return undefined
    if (registryVisible(c, tenantId)) {
      return tenantId === undefined
        ? c
        : { ...c, mine: (c.tenantId ?? defaultTenantId()) === tenantId }
    }
    return findProject(c.projectId)?.shared === true
      ? { ...publicCommission(c), mine: false }
      : undefined
  },
  commissionOwnerTenant(commissionId: string): string | undefined {
    const c = COMMISSIONS.get(commissionId)
    if (!c) return undefined
    return WORKER_AGENTS.get(c.agentId)?.tenantId ?? c.tenantId ?? defaultTenantId()
  },
  setCommissionCap(projectId: string, cap?: number): Project | undefined {
    // A created Project lives in the relation graph (`extraProjects`), a seeded one in
    // PROJECTS — resolve from both so the cap works wherever the Project came from. A
    // seed cap persists via the `commissionCaps` overlay; a created one via the `graph` slice.
    const project = findProject(projectId)
    if (!project) return undefined
    if (project.commissionCap === cap) return project
    project.commissionCap = cap
    persist()
    emitProjectChanged(project)
    return project
  },
  setProjectDefaultRole(projectId: string, role?: ProjectRole): Project | undefined {
    if (role !== undefined && !PROJECT_ROLES.includes(role)) {
      throw new ValidationError(`No such project role '${role}'.`)
    }
    const project = findProject(projectId)
    if (!project) return undefined
    if (project.defaultRole === role) return project
    project.defaultRole = role
    persist()
    emitProjectChanged(project)
    return project
  },
  activeCommissionCount(projectId: string): number {
    let n = 0
    for (const c of COMMISSIONS.values()) if (c.projectId === projectId) n += 1
    return n
  },
  updateCommission(
    id: string,
    patch: CommissionConfigurationPatch,
    expectedRevision?: number,
  ): Commission | undefined {
    const commission = COMMISSIONS.get(id)
    if (!commission) return undefined
    const currentRevision = commission.configurationRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This commission changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    const agent = WORKER_AGENTS.get(commission.agentId)
    const provider = resolveProvider(agent?.providerId)
    // PATCH authority is sparse by dimension: an omitted tools/connectors/scopes
    // face remains unchanged. This keeps orthogonal editor intent independent.
    const authority = 'authority' in patch
      ? { ...commission.authority, ...patch.authority }
      : commission.authority
    const grant = 'grant' in patch ? patch.grant : commission.grant
    // Role (D14) re-assignment: present ⇒ apply, absent ⇒ unchanged — then re-run the P8
    // self-assign clamp (B8) so a cross-tenant Contributor can't PATCH itself above 'writer'
    // (denyForeignEntry lets it edit its OWN commission; the clamp is the wall). Same helper as
    // the mint path, keyed on the commission's owning tenant vs the Project owner.
    const role = clampContributorRole(patch.role ?? commission.role ?? 'writer', commission.tenantId, commission.projectId)
    if (authority) mintAuthority(agentAuthorityCeiling(agent, provider), authority)
    if (grant) {
      mintBudget(usageRegistry.budgetCeilings([provider.plan, agent?.budget]), grant)
    }
    // The D19 standing flag: present ⇒ apply (normalized), absent ⇒ unchanged. A newly
    // standing Contributor is offered the backlog's still-open items right away — the
    // one re-dispatch moment the synchronous model gets for free.
    const standing = 'standing' in patch ? (patch.standing === true ? true : undefined) : commission.standing
    const changed = role !== commission.role || standing !== commission.standing ||
      !equivalentAuthority(authority, commission.authority) ||
      !equivalentBudget(grant, commission.grant)
    if (!changed) return commission
    const next: Commission = {
      ...commission,
      role,
      authority,
      grant,
      standing,
      id: commission.id,
      configurationRevision: currentRevision + 1,
    }
    COMMISSIONS.set(id, next)
    if (standing && !commission.standing) {
      let took = false
      for (const item of openSubGoals) {
        if (item.projectId === next.projectId && item.status === 'open') {
          took = self(this).dispatchOpenSubGoal(item) || took
        }
      }
      if (took) emit({ type: 'openwork.changed', projectId: next.projectId })
    }
    emit({ type: 'commission.changed', projectId: next.projectId })
    persist()
    return next
  },
  deleteCommission(id: string, expectedRevision?: number): boolean {
    const commission = COMMISSIONS.get(id)
    if (!commission) return false
    const currentRevision = commission.configurationRevision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This contributor changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    return commitMutationBatch(() => {
      self(this).projectSubGoals(commission.projectId)
        .filter((subGoal) => subGoal.holder === id)
        .forEach((subGoal) => self(this).releaseSubGoal(subGoal.reservationId))
      commissionMcpRegistry.retireCommission(id, Date.now())
      const retiredClaims = new Set(commissionMcpRegistry.snapshot().claims
        .filter(claim => claim.permission.commissionId === id).map(claim => claim.id))
      for (const hold of usageRegistry.snapshotReservations()) {
        if (retiredClaims.has(hold.id) && hold.status === 'active') {
          usageRegistry.settleReservation(hold.id, hold.tenantId, hold.report !== null)
        }
      }
      COMMISSIONS.delete(id)
      emit({ type: 'commission.changed', projectId: commission.projectId })
      persist()
      return true
    })
  },
  commissionAuthority(commissionId: string): Authority | undefined {
    const commission = COMMISSIONS.get(commissionId)
    if (!commission) return undefined
    const agent = WORKER_AGENTS.get(commission.agentId)
    if (!agent) return undefined
    const provider = resolveProvider(agent.providerId)
    // The ceiling: the most authority this Contributor could hold (the D8 cascade).
    const granted = intersectAuthority(agentAuthorityCeiling(agent, provider), commission.authority ?? {})
    const project = findProject(commission.projectId) // seed + created (P8 shared Projects)
    // The wall: clamp the ceiling to what the Project ADMITS. Read the admitted contexts from
    // the relation graph's authoritative join map (`graph.projectContexts`) — a created Project
    // (P8 shared) carries its contexts only there, and even a seed Project's set is edited there
    // via scope/unscope, so the object's static `.contexts` can go stale. Fail **closed** — a
    // commission whose Project is gone admits no data (a security boundary must not fail open).
    // Fail **closed** at the fallback: if the graph has no recorded admitted set for this project
    // (a created Project not yet scoped, or the rehydrate seam where a snapshot's projectContexts
    // omits a seed id — P8 Phase 2a review), admit NOTHING rather than the object's frozen static
    // `.contexts` (which would fail OPEN). A seed Project's live set is always in the graph
    // (seedGraph copies it in + scope/unscope write the key), so this only bites the un-recorded case.
    const contexts = project ? (kernelState.graph.projectContexts[commission.projectId] ?? []) : undefined
    const admitted = contexts ? projectAdmittedAuthority(contexts) : { connectors: [], scopes: [] }
    return intersectAuthority(granted, admitted)
  },
  commissionCanReach(commissionId: string, dimension: 'tools' | 'connectors' | 'scopes', target: string): boolean {
    const effective = self(this).commissionAuthority(commissionId)
    return effective ? authorityAdmits(effective, dimension, target) : false
  },
  commissionAdmitsTarget(commissionId: string, capability: CapabilityType, target: string): boolean {
    const effective = self(this).commissionAuthority(commissionId)
    if (!effective) return false // fail closed: no commission ⇒ no reach
    if (!capability.startsWith('fs.')) return true // commission scopes bound file reach only
    if (unrestricted(effective.scopes)) return true // no file wall
    return effective.scopes!.some((root) => scopeMatches(root, target))
  },
  commissionRolePermits(commissionId: string, action: ProjectAction): boolean {
    const commission = COMMISSIONS.get(commissionId)
    if (!commission) return false
    return rolePermits(commission.role ?? 'writer', action)
  },
  agentDirectory(tenantId: string, q?: string): AgentDirectoryEntry[] {
    const needle = (q ?? '').trim().toLowerCase()
    return [...WORKER_AGENTS.values()]
      .filter((a) => a.published === true)
      .filter((a) => !needle || a.label.toLowerCase().includes(needle) || a.instructions.toLowerCase().includes(needle))
      .map((a) => ({
        id: a.id,
        label: a.label,
        owner: tenantName(a.tenantId ?? defaultTenantId()),
        own: (a.tenantId ?? defaultTenantId()) === tenantId,
        systemPrompt: a.systemPrompt,
        tools: [...a.tools],
        instructions: a.instructions,
        contributions: a.contributions ?? 0,
        forks: a.forks ?? 0,
        version: a.version ?? 1,
        changelog: a.changelog ?? [],
      }))
  },
  getAgentProposalCreation(
    agentId: string,
    proposalId: string,
    tenantId: string,
  ): AgentChangeProposal | 'invalid' | undefined {
    if (!isAgentProposalCreationId(proposalId)) return 'invalid'
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent || (agent.published !== true && !registryVisible(agent, tenantId))) return undefined
    const represented = (AGENT_PROPOSALS.get(agentId) ?? [])
      .find((proposal) => proposal.id === proposalId)
    if (!represented) return undefined
    if (represented.proposedByTenant !== tenantId) return 'invalid'
    return serveProposal(represented, agent)
  },
  listAgentProposals(agentId: string, tenantId: string): AgentChangeProposal[] | undefined {
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent || !(agent.published === true || registryVisible(agent, tenantId))) return undefined
    const list = AGENT_PROPOSALS.get(agentId) ?? []
    const owner = (agent.tenantId ?? defaultTenantId()) === tenantId
    return list.filter((p) => owner || p.proposedByTenant === tenantId).map((p) => serveProposal(p, agent))
  },
  agentResolvedWork(agentId: string, tenantId: string): AgentResolvedItem[] | undefined {
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent || !(agent.published === true || registryVisible(agent, tenantId))) return undefined
    const out: AgentResolvedItem[] = []
    for (const item of openSubGoals) {
      if (item.status !== 'done' || !item.resolvedBy) continue
      const project = findProject(item.projectId)
      if (!project || project.shared !== true) continue // P8 REDACTION — private resolutions never leak
      if (COMMISSIONS.get(item.resolvedBy)?.agentId !== agentId) continue
      out.push({ projectId: project.id, projectName: project.name, itemId: item.id, subGoal: item.subGoal, resolvedAt: item.resolvedAt ?? item.postedAt })
    }
    return out.sort((a, b) => b.resolvedAt - a.resolvedAt)
  },
  agentPublicForks(agentId: string, tenantId: string): AgentPublicFork[] | undefined {
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent || !(agent.published === true || registryVisible(agent, tenantId))) return undefined
    const out: AgentPublicFork[] = []
    for (const a of WORKER_AGENTS.values()) {
      if (a.published !== true || a.forkedFrom?.agentId !== agentId) continue // P8 — private forks never leak
      const owner = a.tenantId ?? defaultTenantId()
      out.push({
        agentId: a.id,
        label: a.label,
        owner: tenantName(owner),
        own: owner === tenantId,
        ...(a.forkedFrom.version !== undefined ? { forkedAtVersion: a.forkedFrom.version } : {}),
      })
    }
    return out.sort((a, b) => a.label.localeCompare(b.label))
  },
  importAgentFromCard(
    card: { name: string; description?: string; skills?: { id?: string; name?: string }[] },
    url: string,
    tenantId: string,
    options: { logicalId?: string; ownerUserId?: string } = {},
  ): Agent {
    // Untrusted remote input: trim + cap what lands in the registry. The route's
    // body cap bounds the total; these bound what the UI renders and the store
    // persists (a ~250KB "name" inside a within-cap card is still hostile).
    const name = card.name.trim().slice(0, 120)
    const skills = (Array.isArray(card.skills) ? card.skills : [])
      .map((s) => (typeof s?.name === 'string' && s.name) || (typeof s?.id === 'string' && s.id) || '')
      .filter(Boolean)
      .map((s) => s.slice(0, 80))
      .slice(0, 12)
    const description = (typeof card.description === 'string' ? card.description.trim() : '').slice(0, 2000)
    return self(this).createAgent(
      {
        label: name,
        systemPrompt: DEFAULT_SYSTEM_PROMPT_BODY,
        tools: [],
        instructions: [description, skills.length ? `Advertised skills (remote): ${skills.join(', ')}.` : '']
          .filter(Boolean)
          .join(' '),
        importedFrom: { url, name },
      },
      tenantId,
      options,
    )
  },
  getProviderCreation(id: string, tenantId: string): ModelProvider | 'retired' | undefined {
    if (retiredProviderCreationIds.has(id)) return 'retired'
    const stored = MODEL_PROVIDERS.get(id)
    if (!stored || stored.tenantId !== tenantId) return undefined
    return self(this).listProviders(tenantId).find((p) => p.id === id)
  },
}
