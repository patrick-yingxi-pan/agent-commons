import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { readConfinedGitStatus } from './gitStatusReader.ts'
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
import { CLOUD_ROOT, SESSIONS, WORKER_AGENTS, bridges, captureArtifactContext, captureDiscussionContext, cloudReader, commitSessionContextState, defaultTenantId, dropRegistryDefault, emit, folderSnapshotStillPermitted, fsSourceList, getStore, journal, kernelState, persist, registryVisible, resolveDaemonFsReader, resolveFsReader, sameLocalFolderCapture, sameLocalGitCapture, sameServedImageSnapshot, sameServedSnapshot, self, sessionWorkspaceRevisions, snapshot, sweepSessionModelPicks, unstampedBridgeVisibleTo } from './kernel.ts'

export const fsAndBridgesSlice = {
  fsSources(tenantId?: string): FsSource[] {
    return fsSourceList(tenantId)
  },
  fsCatalog(sourceId: string, tenantId?: string): FsCatalog | undefined {
    const r = resolveFsReader(sourceId, 'fs.list', tenantId)
    if (!r) return undefined
    const catalog = r.reader.list()
    if (!catalog) return undefined
    const { files, photos, folders } = catalog
    return { source: r.source, files, photos, folders }
  },
  fsFolder(sourceId: string, path: string, tenantId?: string): FsFolderContents | undefined {
    return resolveFsReader(sourceId, 'fs.list', tenantId)?.reader.folderContents(path)
  },
  fsText(sourceId: string, path: string, tenantId?: string): FsFileContent | undefined {
    return resolveFsReader(sourceId, 'fs.read', tenantId)?.reader.readText(path)
  },
  fsSnapshot(sourceId: string, path: string, snapshotId = randomUUID(), tenantId?: string): ServedTextSnapshot | undefined {
    const content = resolveFsReader(sourceId, 'fs.read', tenantId)?.reader.readSnapshot(path)
    if (!content) return undefined
    const snapshot = { version: 1 as const, snapshotId, capturedAt: new Date().toISOString(), sourceId, path, text: content.text }
    return isServedTextSnapshot(snapshot) ? snapshot : undefined
  },
  fsReadPermitted(sourceId: string, path: string, tenantId?: string): boolean {
    if (sourceId === 'cloud') return !!cloudReader
    const parsed = parseBridgeFsSourceId(sourceId)
    if (!parsed) return false
    const bridge = bridges.get(parsed.bridgeId, tenantId)
    if (!bridge || (bridge.tenantId === undefined && !unstampedBridgeVisibleTo(tenantId)) || bridge.status !== 'online') return false
    if (!bridges.fsOfferingProvisioned(parsed.bridgeId, parsed.offeringId, tenantId)) return false
    const mapped = bridgeFs(bridge)
    if (mapped) return mapped.supports('fs.read') && mapped.permitsRead(path)
    if (!bridges.hasActiveDaemon(bridge.id)) return false
    const dFs = daemonBridgeFs(bridge, parsed.offeringId)
    return !!dFs && dFs.supports('fs.read') && dFs.permitsRead(path)
  },
  async fsCatalogAsync(sourceId: string, tenantId?: string): Promise<FsCatalog | undefined> {
    const sync = self(this).fsCatalog(sourceId, tenantId)
    if (sync) return sync
    const d = resolveDaemonFsReader(sourceId, 'fs.list', tenantId)
    if (!d) return undefined
    const catalog = await d.daemonFs.reader.list()
    if (!catalog) return undefined
    return { source: d.source, files: catalog.files, photos: catalog.photos, folders: catalog.folders }
  },
  async fsFolderAsync(sourceId: string, path: string, tenantId?: string): Promise<FsFolderContents | undefined> {
    const sync = self(this).fsFolder(sourceId, path, tenantId)
    if (sync) return sync
    return resolveDaemonFsReader(sourceId, 'fs.list', tenantId)?.daemonFs.reader.folderContents(path)
  },
  async fsTextAsync(sourceId: string, path: string, tenantId?: string): Promise<FsFileContent | undefined> {
    const sync = self(this).fsText(sourceId, path, tenantId)
    if (sync) return sync
    return resolveDaemonFsReader(sourceId, 'fs.read', tenantId)?.daemonFs.reader.readText(path)
  },
  async fsSnapshotAsync(
    sourceId: string,
    path: string,
    snapshotId?: string,
    tenantId?: string,
  ): Promise<ServedTextSnapshot | undefined> {
    const sync = self(this).fsSnapshot(sourceId, path, snapshotId, tenantId)
    if (sync) return sync
    const content = await resolveDaemonFsReader(sourceId, 'fs.read', tenantId)?.daemonFs.reader.readSnapshot(path)
    if (!content) return undefined
    const snapshot = { version: 1 as const, snapshotId: snapshotId ?? randomUUID(), capturedAt: new Date().toISOString(), sourceId, path, text: content.text }
    return isServedTextSnapshot(snapshot) ? snapshot : undefined
  },
  async fsFolderSnapshot(
    sourceId: string,
    path: string,
    snapshotId = randomUUID(),
    scope: ServedFolderScope = 'flat',
    tenantId?: string,
  ): Promise<ServedFolderSnapshot | undefined> {
    if (scope !== 'flat' && scope !== 'recursive') return undefined
    const localReader = resolveFsReader(sourceId, 'fs.list', tenantId)
    const files = localReader
      ? await localReader.reader.folderSnapshot(path, undefined, scope)
      : await resolveDaemonFsReader(sourceId, 'fs.list', tenantId)?.daemonFs.reader.folderSnapshot(path, scope)
    if (!files) return undefined
    const snapshot = { ...(scope === 'recursive' ? { version: 2 as const, scope } : { version: 1 as const }), snapshotId, capturedAt: new Date().toISOString(), sourceId, path, files }
    return isServedFolderSnapshot(snapshot) && folderSnapshotStillPermitted(snapshot, tenantId) ? snapshot : undefined
  },
  async refreshSessionFolder(sessionId: string, folderId: string, request: RefreshServedAttachmentRequest, tenantId: string): Promise<SessionContextState> {
    const owned = () => {
      const session = getStore().getSession(sessionId)
      return session && getStore().sessionOwnedBy(session, tenantId)
    }
    if (!owned()) throw new ConflictError('Only the current conversation owner may refresh attached folders.')
    const workspace = getStore().sessionWorkspace(sessionId)
    const container = workspace?.workspaces.find((item) => workspaceFolders(item).some((folder) => folder.id === folderId))
    const folder = container && workspaceFolders(container).find((item) => item.id === folderId)
    const address = parseFsRecentKey(folderId)
    const binding = getStore().sessionContexts(sessionId).find((item) => item.id === folderId)
    const matchesBinding = () => {
      const current = getStore().sessionContexts(sessionId).find((item) => item.id === folderId)
      return current === binding && current?.type === 'folder' && current.source?.id === address?.sourceId &&
        current.source?.kind === (address?.sourceId === 'cloud' ? 'cloud' : 'bridge') && current.scope === address?.entryId
    }
    if (!folder || !address || address.sourceId === 'ui-host' || !binding || !matchesBinding()) {
      throw new ConflictError('This served folder is no longer attached. Reopen the conversation before refreshing.')
    }
    if (folder.snapshot?.snapshotId === request.requestId) return { contexts: getStore().sessionContexts(sessionId), workspace, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
    if ((folder.snapshot?.snapshotId ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('This saved folder changed. Reopen it before refreshing again.')
    }
    // Refresh keeps the capture's original scope. A new intake is required to
    // widen a flat copy; neither absent legacy scope nor caller JSON opts in.
    const recursive = folder.snapshot?.version === 2
    const snapshot = recursive
      ? await getStore().fsFolderSnapshot(address.sourceId, address.entryId, request.requestId, 'recursive', tenantId)
      : await getStore().fsFolderSnapshot(address.sourceId, address.entryId, request.requestId, 'flat', tenantId)
    // Capture yields: ownership, exact binding, grants and target receipt must
    // still be current. Unrelated workspace changes are retained below.
    if (!owned() || !matchesBinding()) throw new ConflictError('The attached folder changed while reading. The saved copy is unchanged.')
    if (!snapshot || !isServedFolderSnapshot(snapshot) || snapshot.sourceId !== address.sourceId ||
        snapshot.path !== address.entryId || snapshot.snapshotId !== request.requestId ||
        snapshot.version !== (recursive ? 2 : 1) || !folderSnapshotStillPermitted(snapshot, tenantId)) {
      throw new ValidationError('Could not capture this folder with its current permissions and limits. The saved copy is unchanged.')
    }
    const latest = getStore().sessionWorkspace(sessionId)
    const currentContainer = latest?.workspaces.find((item) => item.id === container.id)
    const current = currentContainer && workspaceFolders(currentContainer).find((item) => item.id === folderId)
    if (!current || (current.snapshot?.snapshotId ?? null) !== request.expectedSnapshotId) {
      // Another identical request may have committed during capture.
      if (current?.snapshot?.snapshotId === request.requestId) return { contexts: getStore().sessionContexts(sessionId), workspace: latest, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
      throw new ConflictError('The attached folder changed while reading. The saved copy is unchanged.')
    }
    return commitSessionContextState(sessionId, [], {
      ...latest,
      workspaces: latest.workspaces.map((item) => item.id === currentContainer.id ? replaceServedFolderSnapshot(item, folderId, snapshot) : item),
    }, undefined, folderId)
  },
  refreshSessionLocalFolder(sessionId: string, folderId: string, request: LocalFolderRefreshRequest, tenantId: string): SessionContextState {
    const owned = () => {
      const session = getStore().getSession(sessionId)
      return session && getStore().sessionOwnedBy(session, tenantId)
    }
    if (!owned()) throw new ConflictError('Only the current conversation owner may refresh attached folders.')
    if (!isLocalFolderRefreshRequest(request)) throw new ValidationError('The local folder capture is invalid. The saved copy is unchanged.')

    const workspace = getStore().sessionWorkspace(sessionId)
    const container = workspace?.workspaces.find((item) => workspaceFolders(item).some((folder) => folder.id === folderId))
    const folder = container && workspaceFolders(container).find((item) => item.id === folderId)
    const connectionId = request.snapshot.connectionId
    const binding = getStore().sessionContexts(sessionId).find((item) => item.id === folderId)
    const matchesBinding = () => {
      const current = getStore().sessionContexts(sessionId).find((item) => item.id === folderId)
      return current === binding && current?.type === 'folder' && current.source?.id === 'ui-host' &&
        current.source.kind === 'ui-host' && current.scope === connectionId
    }
    if (!folder || !container || folderId !== `ui-host::${connectionId}` || !binding || !matchesBinding()) {
      throw new ConflictError('This local folder is no longer attached. Reopen the conversation before refreshing.')
    }
    if (folder.localSnapshot?.snapshotId === request.requestId) {
      if (!sameLocalFolderCapture(folder.localSnapshot, request.snapshot)) {
        throw new ConflictError('This local folder refresh key was already used for different bytes.')
      }
      return { contexts: getStore().sessionContexts(sessionId), workspace, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
    }
    if ((folder.localSnapshot?.snapshotId ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('This saved local folder changed. Reopen it before refreshing again.')
    }
    if (folder.localSnapshot && folder.localSnapshot.version !== request.snapshot.version) {
      throw new ConflictError('The saved local folder capture scope cannot change. Detach and reattach the folder to choose a different scope.')
    }
    const snapshot = request.snapshot
    const latest = getStore().sessionWorkspace(sessionId)
    const currentContainer = latest?.workspaces.find((item) => item.id === container.id)
    const current = currentContainer && workspaceFolders(currentContainer).find((item) => item.id === folderId)
    if (!owned() || !matchesBinding() || !currentContainer || !current ||
        (current.localSnapshot?.snapshotId ?? null) !== request.expectedSnapshotId) {
      // Replaying a committed id is valid only while the same folder binding is
      // still attached; a detached/reincarnated target never revives a receipt.
      if (owned() && matchesBinding() && current?.localSnapshot?.snapshotId === request.requestId &&
          sameLocalFolderCapture(current.localSnapshot, snapshot)) return { contexts: getStore().sessionContexts(sessionId), workspace: latest, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
      throw new ConflictError('The attached local folder changed. The saved copy is unchanged.')
    }
    return commitSessionContextState(sessionId, [], {
      ...latest,
      workspaces: latest.workspaces.map((item) => item.id === currentContainer.id
        ? replaceLocalFolderSnapshot(item, folderId, snapshot)
        : item),
    }, undefined, undefined, folderId)
  },
  refreshSessionLocalGitFolder(sessionId: string, folderId: string, request: LocalGitRefreshRequest, tenantId: string): SessionContextState {
    const owned = () => {
      const session = getStore().getSession(sessionId)
      return session && getStore().sessionOwnedBy(session, tenantId)
    }
    if (!owned()) throw new ConflictError('Only the current conversation owner may refresh attached folders.')
    if (!isLocalGitRefreshRequest(request)) throw new ValidationError('The local Git capture is invalid. The saved copy is unchanged.')
    const workspace = getStore().sessionWorkspace(sessionId)
    const container = workspace?.workspaces.find((item) => workspaceFolders(item).some((folder) => folder.id === folderId))
    const folder = container && workspaceFolders(container).find((item) => item.id === folderId)
    const connectionId = request.snapshot.connectionId
    const binding = getStore().sessionContexts(sessionId).find((item) => item.id === folderId)
    const matchesBinding = () => {
      const current = getStore().sessionContexts(sessionId).find((item) => item.id === folderId)
      return current === binding && current?.type === 'folder' && current.source?.id === 'ui-host' &&
        current.source.kind === 'ui-host' && current.scope === connectionId
    }
    if (!folder || !container || folderId !== fsRecentKey('ui-host', connectionId) || !binding || !matchesBinding()) {
      throw new ConflictError('This local Git connection is no longer attached. Reopen the conversation before refreshing.')
    }
    if (folder.gitSnapshot?.snapshotId === request.requestId) {
      if (!sameLocalGitCapture(folder.gitSnapshot, request.snapshot)) throw new ConflictError('This local Git refresh key was already used for different bytes.')
      return { contexts: getStore().sessionContexts(sessionId), workspace, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
    }
    if ((folder.gitSnapshot?.snapshotId ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('This saved Git snapshot changed. Reopen it before refreshing again.')
    }
    const snapshot = request.snapshot
    const latest = getStore().sessionWorkspace(sessionId)
    const currentContainer = latest?.workspaces.find((item) => item.id === container.id)
    const current = currentContainer && workspaceFolders(currentContainer).find((item) => item.id === folderId)
    if (!owned() || !matchesBinding() || !currentContainer || !current ||
        (current.gitSnapshot?.snapshotId ?? null) !== request.expectedSnapshotId) {
      if (owned() && matchesBinding() && current?.gitSnapshot?.snapshotId === request.requestId &&
          sameLocalGitCapture(current.gitSnapshot, snapshot)) return { contexts: getStore().sessionContexts(sessionId), workspace: latest, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
      throw new ConflictError('The attached Git snapshot changed. The saved copy is unchanged.')
    }
    return commitSessionContextState(sessionId, [], {
      ...latest,
      workspaces: latest.workspaces.map((item) => item.id === currentContainer.id
        ? replaceLocalGitSnapshot(item, folderId, snapshot)
        : item),
    }, undefined, undefined, undefined, folderId)
  },
  refreshSessionAttachment(sessionId: string, attachmentId: string, request: RefreshServedAttachmentRequest, requesterTenantId?: string): SessionContextState {
    const workspace = getStore().sessionWorkspace(sessionId)
    const attachment = workspace?.attachments.find((item) => item.id === attachmentId)
    if (attachment?.kind === 'discussion') {
      if ('snapshot' in request || 'imageSnapshot' in request) throw new ValidationError('Discussion copies are captured by the server; supplied file or image content is not accepted.')
      const saved = attachment.discussionSnapshot
      if (!saved) throw new ConflictError('This discussion has no saved copy to refresh.')
      // Recover the exact acknowledged copy before requiring source access again.
      if (saved.snapshotId === request.requestId) return { contexts: getStore().sessionContexts(sessionId), workspace, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
      if (saved.snapshotId !== request.expectedSnapshotId) throw new ConflictError('This saved discussion changed. Reopen it before refreshing again.')
      const refreshed = captureDiscussionContext(sessionId, attachmentId, request.requestId, requesterTenantId)
      return commitSessionContextState(sessionId, [], {
        ...workspace,
        attachments: workspace.attachments.map((item) => item.id === attachmentId ? refreshed : item),
      }, attachmentId, undefined, undefined, undefined, requesterTenantId)
    }
    if (attachment?.kind === 'artifact') {
      if ('snapshot' in request || 'imageSnapshot' in request) throw new ValidationError('Artifact copies are captured by the server; supplied file or image content is not accepted.')
      const saved = attachment.artifactSnapshot
      if (!saved) throw new ConflictError('This Artifact has no saved copy to refresh.')
      if (saved.snapshotId === request.requestId) return { contexts: getStore().sessionContexts(sessionId), workspace, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
      if (saved.snapshotId !== request.expectedSnapshotId) throw new ConflictError('This saved Artifact changed. Reopen the conversation before refreshing again.')
      const refreshed = captureArtifactContext(sessionId, attachmentId, request.requestId, requesterTenantId)
      return commitSessionContextState(sessionId, [], {
        ...workspace,
        attachments: workspace.attachments.map((item) => item.id === attachmentId ? refreshed : item),
      }, attachmentId, undefined, undefined, undefined, requesterTenantId)
    }
    const address = parseFsRecentKey(attachmentId)
    const expectedKind = address?.sourceId === 'cloud' ? 'cloud' : 'bridge'
    const frozenText = 'snapshot' in request ? request.snapshot : undefined
    const frozenImage = 'imageSnapshot' in request ? request.imageSnapshot : undefined
    if (!attachment || (!frozenImage && attachment.kind !== 'file') || !address || !attachment.source ||
        attachment.source.kind !== expectedKind || attachment.source.id !== address.sourceId) {
      throw new ConflictError('This served file is no longer attached. Reopen the conversation before refreshing.')
    }
    if (frozenText && (!isServedTextSnapshot(frozenText) || frozenText.version !== 2 ||
        frozenText.sourceId !== address.sourceId || frozenText.path !== address.entryId || frozenText.snapshotId !== request.requestId ||
        attachment.kind !== 'file' || attachment.imageSnapshot !== undefined)) {
      throw new ValidationError('The saved document does not match this attached file. The saved copy is unchanged.')
    }
    if (frozenImage && (!isServedImageSnapshot(frozenImage) ||
        frozenImage.sourceId !== address.sourceId || frozenImage.path !== address.entryId ||
        frozenImage.snapshotId !== request.requestId || attachment.textSnapshot !== undefined)) {
      throw new ValidationError('The saved image does not match this attached file. The saved copy is unchanged.')
    }
    // The captured ID is the durable receipt. A lost acknowledgement or restart
    // must recover its exact saved truth even if the source grant was later
    // revoked. Replay is scoped to both this attachment and the complete payload.
    const representedId = attachmentSnapshotId(attachment)
    if (representedId === request.requestId) {
      if (frozenImage && (!attachment.imageSnapshot || !sameServedImageSnapshot(attachment.imageSnapshot, frozenImage))) {
        throw new ConflictError('This served-image refresh key was already used for a different saved image.')
      }
      if (frozenText && (!attachment.textSnapshot || !sameServedSnapshot(attachment.textSnapshot, frozenText))) {
        throw new ConflictError('This served-file refresh key was already used for different saved text.')
      }
      if (!frozenImage && !frozenText && !attachment.textSnapshot) {
        throw new ConflictError('This served-file refresh key belongs to a different saved snapshot.')
      }
      return { contexts: getStore().sessionContexts(sessionId), workspace, workspaceRevision: sessionWorkspaceRevisions.get(sessionId) ?? 0 }
    }
    if ((representedId ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('This saved copy changed. Reopen it before refreshing again.')
    }
    // A fresh frozen renderer import remains subject to current exact-path read
    // authority, but this check requires no content read and cannot revoke an
    // already-committed receipt's recovery path.
    if ((frozenText || frozenImage) && !getStore().fsReadPermitted(address.sourceId, address.entryId, requesterTenantId)) {
      throw new ConflictError('This source no longer grants read access to the attached file. The saved copy is unchanged.')
    }
    let textSnapshot: ServedTextSnapshot | undefined
    if (frozenImage) {
      const session = getStore().getSession(sessionId)
      const tenantId = session?.tenantId ?? defaultTenantId()
      const row = kernelState.imageAssets.get(frozenImage.image.id)
      if (!row || row.tenantId !== tenantId || !imageAssetRefMatches(frozenImage.image, row.image, row.original)) {
        throw new ValidationError('The saved image asset is unavailable to this conversation owner. The saved copy is unchanged.')
      }
    } else {
      textSnapshot = frozenText ?? getStore().fsSnapshot(address.sourceId, address.entryId, request.requestId, requesterTenantId)
      if (!textSnapshot) throw new ValidationError('Could not read a complete text file of 64 KB or less. The saved copy is unchanged.')
    }
    const latest = getStore().sessionWorkspace(sessionId)
    const current = latest?.attachments.find((item) => item.id === attachmentId)
    if (!getStore().getSession(sessionId) || current !== attachment || (attachmentSnapshotId(current) ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('The attached file changed while reading. The saved copy is unchanged.')
    }
    const { previewText: _preview, previewUrl: _url, documentImport: _import, image: _image, imageSnapshot: _imageSnapshot,
      textSnapshot: _textSnapshot, ...metadata } = current
    const refreshedAttachment = frozenImage ? { ...metadata, imageSnapshot: frozenImage } : { ...metadata, textSnapshot }
    if (!isAttachmentInput(refreshedAttachment)) {
      throw new ValidationError('The refreshed file no longer matches its attached source. The saved copy is unchanged.')
    }
    return commitSessionContextState(sessionId, [], {
      ...latest,
      attachments: latest.attachments.map((item) => item.id === attachmentId ? refreshedAttachment : item),
    }, attachmentId)
  },
  fsBytes(sourceId: string, path: string, tenantId?: string): { bytes: Uint8Array; contentType: string } | undefined {
    return resolveFsReader(sourceId, 'fs.read', tenantId)?.reader.readBytes(path)
  },
  async fsBytesAsync(
    sourceId: string,
    path: string,
    tenantId?: string,
  ): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
    const sync = self(this).fsBytes(sourceId, path, tenantId)
    if (sync) return sync
    return resolveDaemonFsReader(sourceId, 'fs.read', tenantId)?.daemonFs.reader.readBytes(path)
  },
  async refreshSessionAttachmentAsync(
    sessionId: string,
    attachmentId: string,
    request: RefreshServedAttachmentRequest,
    requesterTenantId?: string,
  ): Promise<SessionContextState> {
    const workspace = getStore().sessionWorkspace(sessionId)
    const attachment = workspace?.attachments.find((item) => item.id === attachmentId)
    const address = parseFsRecentKey(attachmentId)
    const frozenText = 'snapshot' in request ? request.snapshot : undefined
    const frozenImage = 'imageSnapshot' in request ? request.imageSnapshot : undefined
    const parsedBridge = address ? parseBridgeFsSourceId(address.sourceId) : null
    if (
      !attachment ||
      attachment.kind !== 'file' ||
      frozenText ||
      frozenImage ||
      !address ||
      !parsedBridge ||
      !bridges.hasActiveDaemon(parsedBridge.bridgeId) ||
      attachmentSnapshotId(attachment) === request.requestId
    ) {
      return self(this).refreshSessionAttachment(sessionId, attachmentId, request, requesterTenantId)
    }
    if (!attachment.source || attachment.source.kind !== 'bridge' || attachment.source.id !== address.sourceId) {
      throw new ConflictError('This served file is no longer attached. Reopen the conversation before refreshing.')
    }
    if ((attachmentSnapshotId(attachment) ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('This saved copy changed. Reopen it before refreshing again.')
    }
    const textSnapshot = await self(this).fsSnapshotAsync(address.sourceId, address.entryId, request.requestId, requesterTenantId)
    if (!textSnapshot) {
      throw new ValidationError('Could not read a complete text file of 64 KB or less. The saved copy is unchanged.')
    }
    const latest = getStore().sessionWorkspace(sessionId)
    const current = latest?.attachments.find((item) => item.id === attachmentId)
    if (!getStore().getSession(sessionId) || current !== attachment || (attachmentSnapshotId(current) ?? null) !== request.expectedSnapshotId) {
      throw new ConflictError('The attached file changed while reading. The saved copy is unchanged.')
    }
    const {
      previewText: _preview,
      previewUrl: _url,
      documentImport: _import,
      image: _image,
      imageSnapshot: _imageSnapshot,
      textSnapshot: _textSnapshot,
      ...metadata
    } = current
    const refreshedAttachment = { ...metadata, textSnapshot }
    if (!isAttachmentInput(refreshedAttachment)) {
      throw new ValidationError('The refreshed file no longer matches its attached source. The saved copy is unchanged.')
    }
    return commitSessionContextState(
      sessionId,
      [],
      {
        ...latest,
        attachments: latest.attachments.map((item) => (item.id === attachmentId ? refreshedAttachment : item)),
      },
      attachmentId,
    )
  },
  fsPick(kind: string): { path: string; kind: string } {
    return { path: kind === 'file' ? '~/Documents/launch-assets/gtm-brief.md' : '~/projects/insights-dashboard', kind }
  },
  scanFolder(id: string): FsFolderContents | undefined {
    return cloudReader.folderContents(id)
  },
  repoDiff(id: string): DiffLine[] | undefined {
    const repo =
      LOCAL_REPO_OPTIONS.find((r) => r.id === id) ?? GITHUB_REPO_OPTIONS.find((r) => r.id === id)
    return repo?.diff
  },
  listBridges(tenantId?: string): Bridge[] {
    return bridges.list(tenantId).filter((b) => b.tenantId !== undefined || unstampedBridgeVisibleTo(tenantId))
  },
  getBridge(id: string, tenantId?: string): Bridge | undefined {
    const b = bridges.get(id, tenantId)
    if (!b || (b.tenantId === undefined && !unstampedBridgeVisibleTo(tenantId))) return undefined
    return b
  },
  listBridgeEffects(id: string, tenantId?: string, since = 0): CapabilityEffect[] | undefined {
    if (!self(this).getBridge(id, tenantId)) return undefined
    return journal.log(id, since, tenantId)
  },
  createBridge(
    tenantId: string,
    input: CreateBridgeRequest,
    options: { logicalKey?: string; ownerUserId?: string; serverOrigin: string },
  ): CreatedBridgeResponse {
    const { response, mutated } = bridges.createPaired({
      tenantId,
      ownerUserId: options.ownerUserId,
      input,
      logicalKey: options.logicalKey,
      serverOrigin: options.serverOrigin,
    })
    if (mutated) persist()
    return response
  },
  recoverBridgeSecret(tenantId: string, logicalKey: string, serverOrigin: string): BridgeSecretRecovery {
    return bridges.recoverCreationSecret({
      tenantId,
      logicalKey,
      serverOrigin,
    })
  },
  updateBridge(tenantId: string, id: string, patch: UpdateBridgeRequest): Bridge {
    const existing = bridges.get(id, tenantId)
    const unprovisioningOffers = new Set(
      Array.isArray(patch.provisions)
        ? patch.provisions.filter((p) => p && p.provisioned === false).map((p) => p.offeringId)
        : [],
    )
    const retiringProviderIds = new Set(
      (existing?.provisions ?? [])
        .filter((p) => p.provisioned && p.projectedKind === 'provider' && unprovisioningOffers.has(p.offeringId))
        .map((p) => p.projectedId),
    )
    if (retiringProviderIds.size > 0) {
      const boundAgents = [...WORKER_AGENTS.values()].filter(
        (a) => registryVisible(a, tenantId) && a.providerId !== undefined && retiringProviderIds.has(a.providerId),
      )
      if (boundAgents.length > 0) {
        throw new BridgeRegistryError(
          'conflict',
          `${boundAgents.length} agent${boundAgents.length === 1 ? '' : 's'} still ${boundAgents.length === 1 ? 'uses' : 'use'} this provisioned model — repoint ${boundAgents.length === 1 ? 'it' : 'them'} first.`,
        )
      }
    }
    const { bridge, mutated } = bridges.update(tenantId, id, patch)
    if (mutated) {
      for (const projId of retiringProviderIds) {
        dropRegistryDefault('providerId', projId)
        for (const s of SESSIONS.filter((s) => s.providerId === projId)) {
          delete s.providerId
          delete s.modelId
          s.metadataRevision = (s.metadataRevision ?? 0) + 1
          emit({ type: 'session.updated', session: s })
        }
      }
      sweepSessionModelPicks()
      persist()
    }
    return bridge
  },
  rotateBridgeSecret(
    tenantId: string,
    id: string,
    options: { expectedSecretRevision?: number; logicalKey?: string; serverOrigin: string },
  ): RotatedBridgeSecretResponse {
    const { response, mutated } = bridges.rotateSecret({
      tenantId,
      id,
      expectedSecretRevision: options.expectedSecretRevision,
      logicalKey: options.logicalKey,
      serverOrigin: options.serverOrigin,
    })
    if (mutated) persist()
    return response
  },
  deleteBridge(tenantId: string, id: string, expectedRevision?: number): { ok: true } {
    const existing = bridges.get(id, tenantId)
    const bridgeProviderIds = new Set(
      (existing?.provisions ?? []).filter((p) => p.projectedKind === 'provider').map((p) => p.projectedId),
    )
    if (bridgeProviderIds.size > 0) {
      const boundAgents = [...WORKER_AGENTS.values()].filter(
        (a) => registryVisible(a, tenantId) && a.providerId !== undefined && bridgeProviderIds.has(a.providerId),
      )
      if (boundAgents.length > 0) {
        throw new BridgeRegistryError(
          'conflict',
          `${boundAgents.length} agent${boundAgents.length === 1 ? '' : 's'} still ${boundAgents.length === 1 ? 'uses' : 'use'} a model provisioned by this Bridge — repoint ${boundAgents.length === 1 ? 'it' : 'them'} first.`,
        )
      }
    }
    const { removed, retiredProjections } = bridges.remove(tenantId, id, expectedRevision)
    if (removed) {
      journal.clear(id)
      for (const proj of retiredProjections) {
        if (proj.projectedKind === 'provider') {
          dropRegistryDefault('providerId', proj.projectedId)
          for (const s of SESSIONS.filter((s) => s.providerId === proj.projectedId)) {
            delete s.providerId
            delete s.modelId
            s.metadataRevision = (s.metadataRevision ?? 0) + 1
            emit({ type: 'session.updated', session: s })
          }
        }
      }
      sweepSessionModelPicks()
      persist()
    }
    return { ok: true }
  },
  async pollBridgeDaemon(
    secret: string,
    payload: BridgeDaemonPollRequest,
    signal?: AbortSignal,
  ): Promise<BridgeDaemonPollResponse> {
    const { response, mutatedPersistence } = await bridges.daemonPoll(secret, payload, signal)
    if (mutatedPersistence) persist()
    return response
  },
  replyBridgeDaemon(secret: string, reply: BridgeDaemonReplyRequest): boolean {
    return bridges.daemonReply(secret, reply)
  },
  registerMachineBridge(input: RegisterMachineBridgeInput): Bridge {
    const b = bridges.registerMachine(input)
    persist()
    return b
  },
  setBridgeCapabilities(id: string, capabilities: BridgeCapability[]): Bridge | undefined {
    const b = bridges.setCapabilities(id, capabilities)
    if (b) persist()
    return b
  },
  fsGitStatus(
    sourceId: string | undefined,
    rawPath: string,
    tenantId?: string,
  ): import('../../contract/index.ts').FsGitStatus | 'bad_path' | 'forbidden' | 'not_found' {
    const trimmed = typeof rawPath === 'string' ? rawPath.trim() : ''
    if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return 'bad_path'
    const segments = trimmed.split(/[\\/]/)
    if (segments.some((seg) => seg === '..')) return 'bad_path'

    const resolveWithinRoot = (
      rootDir: string,
      relPath: string,
    ): { realRoot: string; realRepoDir: string } | 'bad_path' | 'missing' => {
      if (!existsSync(rootDir)) return 'missing'
      let realRoot: string
      try {
        realRoot = realpathSync(rootDir)
      } catch {
        return 'missing'
      }
      const normalizedRel = relPath === '.' ? '' : relPath.replace(/^\/+/, '')
      if (normalizedRel.split(/[\\/]/).some((seg) => seg === '..')) return 'bad_path'
      if (!isAbsolute(relPath) && !normalizedRel) {
        return { realRoot, realRepoDir: realRoot }
      }
      const candidate = isAbsolute(relPath) ? resolve(relPath) : resolve(realRoot, normalizedRel)
      if (candidate === realRoot) {
        return { realRoot, realRepoDir: realRoot }
      }
      if (!candidate.startsWith(realRoot + sep)) return 'bad_path'
      if (!existsSync(candidate)) return 'missing'
      try {
        const lst = lstatSync(candidate)
        if (lst.isSymbolicLink()) return 'bad_path'
        const realCandidate = realpathSync(candidate)
        if (realCandidate === realRoot) return { realRoot, realRepoDir: realRoot }
        if (!realCandidate.startsWith(realRoot + sep)) return 'bad_path'
        const st = statSync(realCandidate)
        const realRepoDir = st.isDirectory() ? realCandidate : dirname(realCandidate)
        if (realRepoDir === realRoot) return { realRoot, realRepoDir: realRoot }
        if (!realRepoDir.startsWith(realRoot + sep)) return 'bad_path'
        return { realRoot, realRepoDir }
      } catch {
        return 'missing'
      }
    }

    if (sourceId === 'cloud') {
      const rootDir = process.env.CONTEXT_CLOUD_ROOT ?? CLOUD_ROOT
      let realCloud: string
      try {
        if (!existsSync(rootDir)) return { live: false }
        realCloud = realpathSync(rootDir)
      } catch {
        return { live: false }
      }
      if (isAbsolute(trimmed)) {
        const resolved = resolve(trimmed)
        if (resolved !== realCloud && !resolved.startsWith(realCloud + sep)) return 'bad_path'
      }
      const rel = isAbsolute(trimmed) ? relative(realCloud, resolve(trimmed)) : trimmed
      if (!self(this).fsReadPermitted('cloud', rel || '.', tenantId)) return 'forbidden'
      const located = resolveWithinRoot(realCloud, rel)
      if (located === 'bad_path') return 'bad_path'
      if (located === 'missing') return { live: false }
      return readConfinedGitStatus(located.realRepoDir, located.realRoot)
    }

    if (sourceId !== undefined && sourceId !== 'local') {
      const parsed = parseBridgeFsSourceId(sourceId)
      if (!parsed) return 'not_found'
      const bridge = bridges.get(parsed.bridgeId, tenantId)
      if (!bridge || (bridge.tenantId === undefined && !unstampedBridgeVisibleTo(tenantId))) return 'not_found'
      if (bridge.status !== 'online' || !bridges.fsOfferingProvisioned(parsed.bridgeId, parsed.offeringId, tenantId)) {
        return { live: false }
      }
      const mapped = bridgeFs(bridge)
      if (!mapped) return { live: false }
      let realBridgeRoot: string
      try {
        if (!existsSync(mapped.reader.root)) return { live: false }
        realBridgeRoot = realpathSync(mapped.reader.root)
      } catch {
        return { live: false }
      }
      const logicalRel = mapped.relativeTarget(trimmed)
      const relPath = logicalRel !== undefined ? logicalRel : trimmed
      if (isAbsolute(relPath)) {
        const resolvedAbs = resolve(relPath)
        if (resolvedAbs !== realBridgeRoot && !resolvedAbs.startsWith(realBridgeRoot + sep)) return 'bad_path'
      }
      const effectiveRel = isAbsolute(relPath) ? relative(realBridgeRoot, resolve(relPath)) : relPath
      if (!mapped.supports('fs.read') || !mapped.permitsRead(effectiveRel)) return 'forbidden'
      const located = resolveWithinRoot(realBridgeRoot, effectiveRel)
      if (located === 'bad_path') return 'bad_path'
      if (located === 'missing') return { live: false }
      return readConfinedGitStatus(located.realRepoDir, located.realRoot)
    }

    // Default / 'local' source: check caller-visible online mapped Bridges first, then cloud root when permitted.
    const candidateBridges = self(this)
      .listBridges(tenantId)
      .filter((b) => b.status === 'online')
    const rootsToTry: Array<{ rootDir: string; relPath: string; permitted: boolean }> = []
    for (const b of candidateBridges) {
      const mapped = bridgeFs(b)
      if (!mapped) continue
      let realBridgeRoot: string
      try {
        realBridgeRoot = realpathSync(mapped.reader.root)
      } catch {
        continue
      }
      const logicalRel = mapped.relativeTarget(trimmed)
      if (isAbsolute(trimmed)) {
        const resolvedAbs = resolve(trimmed)
        if (resolvedAbs === realBridgeRoot || resolvedAbs.startsWith(realBridgeRoot + sep)) {
          const rel = relative(realBridgeRoot, resolvedAbs)
          rootsToTry.push({
            rootDir: realBridgeRoot,
            relPath: rel,
            permitted: mapped.supports('fs.read') && mapped.permitsRead(rel),
          })
        }
      } else {
        const rel = logicalRel !== undefined ? logicalRel : trimmed
        rootsToTry.push({
          rootDir: realBridgeRoot,
          relPath: rel,
          permitted: mapped.supports('fs.read') && mapped.permitsRead(rel),
        })
      }
    }

    const cloudRootDir = process.env.CONTEXT_CLOUD_ROOT ?? CLOUD_ROOT
    if (existsSync(cloudRootDir)) {
      try {
        const realCloud = realpathSync(cloudRootDir)
        if (isAbsolute(trimmed)) {
          const resolvedAbs = resolve(trimmed)
          if (resolvedAbs === realCloud || resolvedAbs.startsWith(realCloud + sep)) {
            const rel = relative(realCloud, resolvedAbs)
            rootsToTry.push({
              rootDir: realCloud,
              relPath: rel,
              permitted: self(this).fsReadPermitted('cloud', rel || '.', tenantId),
            })
          }
        } else if (unstampedBridgeVisibleTo(tenantId)) {
          rootsToTry.push({
            rootDir: realCloud,
            relPath: trimmed,
            permitted: self(this).fsReadPermitted('cloud', trimmed, tenantId),
          })
        }
      } catch {
        /* ignore unreadable cloud root */
      }
    }

    if (isAbsolute(trimmed) && rootsToTry.length === 0) {
      return unstampedBridgeVisibleTo(tenantId) ? 'bad_path' : 'forbidden'
    }
    if (rootsToTry.length === 0) {
      return unstampedBridgeVisibleTo(tenantId) ? { live: false } : 'forbidden'
    }

    let sawDenied = false
    for (const entry of rootsToTry) {
      if (!entry.permitted) {
        sawDenied = true
        continue
      }
      const located = resolveWithinRoot(entry.rootDir, entry.relPath)
      if (located === 'bad_path') return 'bad_path'
      if (located === 'missing') continue
      return readConfinedGitStatus(located.realRepoDir, located.realRoot)
    }
    if (sawDenied) return 'forbidden'
    return { live: false }
  },
}
