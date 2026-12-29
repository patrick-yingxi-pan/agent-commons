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
import { COMMISSIONS, SEED_SESSIONS, SESSIONS, SYSTEM_PROMPT_LIB, WORKER_AGENTS, artifactBlockTextOf, artifactBodies, artifactBodyOf, artifactDeletionCascade, artifactDeletionFingerprint, artifactDeletionReceipts, artifactDeletionReviews, artifactHistory, artifactHistoryRestoreReceipts, artifactIsRetired, artifactIsTrashed, artifactLifecycle, artifactMetadata, artifactRetirements, artifactSaveOriginHash, artifactWithMetadata, baseArtifacts, baseProjects, commitArtifactBodyEdit, commonsLikes, defaultTenantId, discussionReads, discussions, emit, emitProjectChanged, findArtifact, findProject, grants, guardedRun, guardian, holderLabel, holderRole, kernelState, mcpConnectionRegistry, mintArtifactId, notifications, openSubGoals, ownsGrantSubject, partnerWork, persist, projectDescription, projectForGuardianResource, projectForTenant, projectGraphForTenant, projectTenant, registryVisible, resolveWritableOwnerTenant, retainedArtifact, retainedArtifactBody, rowVisibleTo, scheduleArtifactFormatFailure, schedules, self, socialProposals, socialSubjectHasArtifactAncestor, stableDocumentBlockOrder, subGoalKey, tenantName, tenantWritesAs, validateNewDocumentBlockIds, views, watches } from './kernel.ts'

export const artifactsAndProjectsSlice = {
  artifactContent(tenantId: string): ArtifactContentLibrary {
    if (!tenantId) return {}
    const visible = new Map<string, { name: string; body: ArtifactContent | undefined }>()
    // Demo workspace items predate the canonical artifact registry and carry
    // separate IDs. Project only code-owned seed identities, never a filename
    // supplied by an authored row or attached file. The live session must still
    // contain the item and pass its current read wall (including revocation).
    if (kernelState.worldMode === 'demo') {
      for (const seed of SEED_SESSIONS) {
        const session = SESSIONS.find((candidate) => candidate.id === seed.id)
        if (!session || !self(this).sessionVisibleToTenant(session, tenantId)) continue
        for (const artifact of seed.artifacts ?? []) {
          if (!session.artifacts?.some((candidate) => candidate.id === artifact.id)) continue
          const body = ARTIFACT_CONTENT[artifact.name]
          visible.set(artifact.id, { name: artifact.name, body: body ? identifyDocumentBody(artifact.id, body) : undefined })
        }
      }
    }
    for (const artifact of [...baseArtifacts(), ...kernelState.graph.extraArtifacts].map(artifactWithMetadata)) {
      if (self(this).artifactVisibleToTenant(artifact, tenantId)) {
        visible.set(artifact.id, { name: artifact.name, body: artifactBodyOf(artifact.id) })
      }
    }
    // Count bodyless rows too: they must not inherit a different row's content
    // through a shared name or a name equal to their exact ID.
    const byName = new Map<string, number>()
    for (const { name } of visible.values()) byName.set(name, (byName.get(name) ?? 0) + 1)
    const bodies = new Map<string, ArtifactContent>()
    for (const [id, { name, body }] of visible) {
      if (!body) continue
      bodies.set(id, body)
      if (byName.get(name) === 1 && !visible.has(name)) bodies.set(name, body)
    }
    return Object.fromEntries(bodies)
  },
  artifactSnapshotSource(id: string, tenantId: string): import('../../contract/artifactSnapshot.ts').ArtifactSnapshotSource | { unsupported: true } | undefined {
    const artifact = findArtifact(id)
    if (!artifact || !self(this).artifactVisibleToTenant(artifact, tenantId)) return undefined
    const body = artifactBodyOf(id)
    if (!body) return { unsupported: true }
    return { artifactId: artifact.id, title: artifact.name, artifactKind: artifact.kind, body }
  },
  artifactHistoryPage(artifactId: string, tenantId: string, beforeRevision?: number, limit = 50): ArtifactHistoryPage | undefined {
    const artifact = retainedArtifact(artifactId)
    const body = artifact && retainedArtifactBody(artifactId)
    if (!artifact || !body || !self(this).artifactOwnedBy(artifact, tenantId) || !historyBodyWithoutRevision(body)) return undefined
    const versions = artifactHistory.get(artifactId) ?? []
    const eligible = versions.filter((version) => beforeRevision === undefined || version.revision < beforeRevision)
    const page = eligible.slice(-Math.min(Math.max(limit, 1), 50)).reverse()
    const more = eligible.length > page.length
    const metadata: ArtifactHistoryVersionMetadata[] = page.map(({ body: _body, ...version }) => ({ ...version }))
    return {
      artifactId,
      currentRevision: body.revision ?? 0,
      versions: metadata,
      ...(more && page.length ? { nextBeforeRevision: page.at(-1)!.revision } : {}),
    }
  },
  artifactHistoryVersion(artifactId: string, revision: number, tenantId: string): ArtifactHistoryVersionResult | undefined {
    const artifact = retainedArtifact(artifactId)
    const body = artifact && retainedArtifactBody(artifactId)
    if (!artifact || !body || !self(this).artifactOwnedBy(artifact, tenantId) || !historyBodyWithoutRevision(body)) return undefined
    const version = artifactHistory.get(artifactId)?.find((candidate) => candidate.revision === revision)
    return version ? { artifactId, currentRevision: body.revision ?? 0, version: structuredClone(version) } : undefined
  },
  restoreArtifactHistoryVersion(
    artifactId: string,
    sourceRevision: number,
    expectedRevision: number,
    tenantId: string,
    userId: string,
    idempotencyKey: string,
  ): ArtifactHistoryVersionResult | undefined {
    const artifact = retainedArtifact(artifactId)
    const current = artifact && retainedArtifactBody(artifactId)
    if (!artifact || !current || !self(this).artifactOwnedBy(artifact, tenantId) || !historyBodyWithoutRevision(current)) return undefined
    const keyHash = createHash('sha256').update(idempotencyKey).digest('hex')
    const receiptKey = JSON.stringify([tenantId, userId, keyHash])
    const existingReceipt = artifactHistoryRestoreReceipts.get(receiptKey)
    if (existingReceipt) {
      if (existingReceipt.artifactId !== artifactId || existingReceipt.sourceRevision !== sourceRevision ||
        existingReceipt.expectedRevision !== expectedRevision) {
        throw new ConflictError('This Artifact restore key was already used for different reviewed intent.')
      }
      const version = artifactHistory.get(artifactId)?.find((candidate) => candidate.revision === existingReceipt.restoredRevision)
      if (!version) throw new ConflictError('The saved restore receipt is unavailable. Refresh the Artifact history.')
      return { artifactId, currentRevision: current.revision ?? 0, version: structuredClone(version) }
    }
    if (artifactIsTrashed(artifactId)) throw new ConflictError('Restore this Artifact from Trash before restoring a body version.')
    const target = artifactHistory.get(artifactId)?.find((candidate) => candidate.revision === sourceRevision)
    if (!target) return undefined
    const currentRevision = current.revision ?? 0
    if (currentRevision !== expectedRevision || currentRevision >= Number.MAX_SAFE_INTEGER) {
      throw new ConflictError(`This Artifact changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`)
    }
    const matchingKind = artifact.kind === 'doc' || artifact.kind === 'email'
      ? target.body.type === 'doc'
      : artifact.kind === 'sheet'
        ? target.body.type === 'sheet' || target.body.type === 'workbook'
        : artifact.kind === 'slide' && target.body.type === 'slides'
    if (!matchingKind) return undefined
    const currentHistoryBody = historyBodyWithoutRevision(current)
    if (sourceRevision === currentRevision || JSON.stringify(currentHistoryBody) === JSON.stringify(target.body)) {
      throw new ConflictError('This Artifact already has that saved body version.')
    }
    const updated = { ...structuredClone(target.body), revision: currentRevision + 1 } as ArtifactContent
    const receipt: StoredArtifactHistoryRestoreReceipt = {
      tenantId, userId, artifactId, keyHash, sourceRevision, expectedRevision,
      restoredRevision: currentRevision + 1,
    }
    commitArtifactBodyEdit(artifact, updated, {
      reason: 'restore',
      restoredFromRevision: sourceRevision,
      beforePersist: () => artifactHistoryRestoreReceipts.set(receiptKey, receipt),
    })
    const version = artifactHistory.get(artifactId)!.at(-1)!
    return { artifactId, currentRevision: updated.revision!, version: structuredClone(version) }
  },
  exportArtifactDocument(artifactId: string, tenantId: string): ({ artifactId: string } & ReturnType<typeof documentMarkdown>) | null | undefined {
    const artifact = findArtifact(artifactId)
    if (!artifact || !self(this).artifactVisibleToTenant(artifact, tenantId)) return undefined
    const body = artifactBodyOf(artifactId)
    if ((artifact.kind !== 'doc' && artifact.kind !== 'email') || body?.type !== 'doc') return null
    return { artifactId, ...documentMarkdown(artifact.name, body) }
  },
  async exportArtifactWord(artifactId: string, tenantId: string): Promise<({ artifactId: string } & NonNullable<Awaited<ReturnType<typeof documentDocx>>>) | null | undefined> {
    const artifact = findArtifact(artifactId)
    if (!artifact || !self(this).artifactVisibleToTenant(artifact, tenantId)) return undefined
    const body = artifactBodyOf(artifactId)
    if ((artifact.kind !== 'doc' && artifact.kind !== 'email') || body?.type !== 'doc' || !hasWordText(body)) return null
    // Freeze the saved revision before writing the package. A revoked reader
    // must not receive the bytes after the async writer yields.
    const exported = await documentDocx(artifact.name, structuredClone(body))
    const current = findArtifact(artifactId)
    if (!current || !self(this).artifactVisibleToTenant(current, tenantId)) return undefined
    return exported ? { artifactId, ...exported } : null
  },
  async exportArtifactSpreadsheet(artifactId: string, tenantId: string): Promise<({ artifactId: string } & Awaited<ReturnType<typeof sheetXlsx>>) | null | undefined> {
    const artifact = findArtifact(artifactId)
    if (!artifact || !self(this).artifactVisibleToTenant(artifact, tenantId)) return undefined
    const body = artifactBodyOf(artifactId)
    if (artifact.kind !== 'sheet' || !body || !isSpreadsheetContent(body)) return null
    // Take one saved revision before the async writer yields; never mix rows
    // from different reads or borrow the compatibility name-keyed library.
    const exported = await sheetXlsx(artifact.name, structuredClone(body))
    const current = findArtifact(artifactId)
    if (!current || !self(this).artifactVisibleToTenant(current, tenantId)) return undefined
    return { artifactId, ...exported }
  },
  async exportArtifactPresentation(artifactId: string, tenantId: string): Promise<({ artifactId: string } & NonNullable<Awaited<ReturnType<typeof slidesPptx>>>) | null | undefined> {
    const artifact = findArtifact(artifactId)
    if (!artifact || !self(this).artifactVisibleToTenant(artifact, tenantId)) return undefined
    const body = artifactBodyOf(artifactId)
    if (artifact.kind !== 'slide' || body?.type !== 'slides' || !hasPowerPointText(body)) return null
    const exported = await slidesPptx(artifact.name, structuredClone(body))
    const current = findArtifact(artifactId)
    if (!current || !self(this).artifactVisibleToTenant(current, tenantId)) return undefined
    return { artifactId, ...exported }
  },
  artifactBlockText(artifactId: string, block: number): string | undefined {
    return artifactBlockTextOf(artifactId, block)
  },
  updateStructuredArtifactContent(artifactId: string, content: unknown, expectedRevision: number, tenantId: string): ArtifactContent | undefined {
    const artifact = findArtifact(artifactId)
    if (!artifact || !self(this).artifactOwnedBy(artifact, tenantId)) return undefined
    const body = artifactBodyOf(artifactId)
    const next = parseEditableArtifactBody(content)
    const validKind = !!body && !!next && (artifact.kind === 'doc' || artifact.kind === 'email'
      ? body.type === 'doc' && next.type === 'doc'
      : artifact.kind === 'sheet'
        ? isSpreadsheetContent(body) && isSpreadsheetContent(next) && (body.type !== 'workbook' || next.type === 'workbook')
        : artifact.kind === 'slide' && body.type === 'slides' && next.type === 'slides')
    if (!body || !next || !validKind ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) return undefined
    const revision = body.revision ?? 0
    if (revision !== expectedRevision || revision >= Number.MAX_SAFE_INTEGER) {
      throw new ConflictError(`This artifact changed elsewhere (expected revision ${expectedRevision}, current revision ${revision}).`)
    }
    if (next.type === 'doc') validateNewDocumentBlockIds(artifactId, body, next)
    const updated: ArtifactContent = { ...next, revision: revision + 1 }
    return commitArtifactBodyEdit(artifact, updated)
  },
  updateArtifactBlock(
    artifactId: string,
    block: number | string,
    text: string,
    expectedRevision?: number,
  ): ArtifactContent | undefined {
    const artifact = findArtifact(artifactId)
    if (!artifact || (artifact.kind !== 'doc' && artifact.kind !== 'email')) return undefined
    const body = artifactBodyOf(artifactId)
    if (!body || body.type !== 'doc') return undefined
    const index = typeof block === 'number'
      ? block
      : body.blocks.findIndex((candidate) => candidate.id === block)
    if (!Number.isInteger(index) || index < 0 || index >= body.blocks.length) return undefined
    const target = body.blocks[index]
    if (!target || docBlockText(target) === undefined) return undefined
    if (typeof block === 'string' &&
      (!target.id || !('h' in target || 'p' in target) || expectedRevision === undefined)) return undefined
    const currentRevision = body.revision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This artifact changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (typeof block === 'number' && expectedRevision === undefined && !stableDocumentBlockOrder(artifactId)) {
      throw new ConflictError('This legacy block address is no longer safe after a Document structure change. Refresh and retry with expectedRevision.')
    }
    // Clamped like every other free-text field the layer stores: this string is
    // written into a body that GET /artifact-content hands to every reader of
    // the document, so an unbounded one is an unbounded broadcast.
    const next = text.trim().slice(0, MAX_ARTIFACT_BLOCK_CHARS)
    if (!next) return undefined
    const blocks = body.blocks.map((b, i) => (i === index ? withDocBlockText(b, next) : b))
    const updated: ArtifactContent = { ...body, blocks, revision: currentRevision + 1 }
    return commitArtifactBodyEdit(artifact, updated)
  },
  createProject(input: CreateProjectRequest, tenantId: string): CreateProjectResponse | undefined {
    const name = input.name.trim()
    const description = (input.description ?? '').trim()
    if (!name || name.length > 160) {
      throw new ValidationError('Project name must be between 1 and 160 characters.')
    }
    if (description.length > 10_000) {
      throw new ValidationError('Project description must be at most 10,000 characters.')
    }
    let projectId = `p-${randomUUID()}`
    while (findProject(projectId)) projectId = `p-${randomUUID()}`
    const op: RelationOp = {
      kind: 'create-project',
      projectId,
      projectName: name,
      projectDescription: description,
      ...(input.ownerTenantId ? { ownerTenantId: input.ownerTenantId } : {}),
    }
    if (self(this).opDeniedForTenant(op, tenantId)) return undefined
    const projected = self(this).applyRelationOp(op, tenantId)
    const project = projected.extraProjects.find((candidate) => candidate.id === projectId)
    if (!project) throw new ConflictError('The new Project could not be projected to its creator.')
    return { project, graph: projected }
  },
  getArtifactCreation(id: string, tenantId: string): CreateArtifactResponse | 'invalid' | undefined {
    if (!isArtifactCreationId(id) || artifactIsRetired(id)) return 'invalid'
    if (artifactIsTrashed(id)) return 'invalid'
    const artifact = findArtifact(id)
    if (!artifact) return undefined
    if (!self(this).artifactOwnedBy(artifact, tenantId)) return 'invalid'
    const represented = self(this).listArtifacts(tenantId).find((candidate) => candidate.id === id)
    if (!represented || represented.own !== true) return 'invalid'
    return { artifact: represented, graph: projectGraphForTenant(kernelState.graph, tenantId) }
  },
  createArtifact(
    input: CreateArtifactRequest,
    tenantId: string,
    logicalId: string,
  ): CreateArtifactResponse | 'forbidden' | 'invalid' | undefined {
    if (!isArtifactCreationId(logicalId)) return 'invalid'
    if (artifactIsRetired(logicalId)) return 'invalid'
    const represented = self(this).getArtifactCreation(logicalId, tenantId)
    if (represented !== undefined) return represented

    if (input?.ownerTenantId !== undefined && (typeof input.ownerTenantId !== 'string' || !input.ownerTenantId.trim())) {
      throw new ValidationError('ownerTenantId must be a non-empty string when present.')
    }
    const resolvedOwner = resolveWritableOwnerTenant(tenantId, input?.ownerTenantId)
    if (resolvedOwner.kind === 'not_found') return undefined
    if (resolvedOwner.kind === 'forbidden') return 'forbidden'
    const effectiveOwnerTenant = resolvedOwner.tenantId

    const name = normalizeArtifactName(input?.name)
    if (!name) throw new ValidationError('Artifact name must be 1 to 240 characters and cannot contain control characters.')
    const authored = authoredArtifact(name, input?.kind, input?.body)
    if (!authored) throw new ValidationError(input?.kind === 'doc'
      ? 'Document body must contain text.'
      : 'Artifact body must match its kind and stay within the structured content limits.')
    if (input.projectId !== undefined && input.projectId !== null &&
      (typeof input.projectId !== 'string' || !input.projectId.trim())) {
      throw new ValidationError('projectId must be a non-empty string, null, or absent.')
    }
    const projectId = input.projectId ?? ''
    if (projectId) {
      const project = findProject(projectId)
      if (!project || !ownsGrantSubject(project, tenantId)) return undefined
    }

    const at = Date.now()
    const meta = input.kind === 'doc' ? 'Document' : input.kind === 'sheet' ? 'Sheet' : 'Slides'
    const artifact = artifactFromDraft(
      { name, kind: input.kind, meta, body: authored.draftBody, excerpt: authored.excerpt },
      logicalId,
      'Created here',
      projectId,
      at,
      undefined,
      effectiveOwnerTenant,
    )
    artifact.excerptSource = 'body'
    kernelState.graph = {
      ...kernelState.graph,
      revision: (kernelState.graph.revision ?? 0) + 1,
      extraArtifacts: [artifact, ...kernelState.graph.extraArtifacts],
      artifactProject: projectId
        ? { ...kernelState.graph.artifactProject, [logicalId]: projectId }
        : kernelState.graph.artifactProject,
    }
    artifactBodies.set(logicalId, identifyDocumentBody(logicalId, { ...authored.body, revision: 0 }))
    persist()
    emit({ type: 'artifact.changed', artifactId: logicalId })
    const created = self(this).getArtifactCreation(logicalId, tenantId)
    if (!created || created === 'invalid') throw new ConflictError('The new Artifact could not be projected to its creator.')
    return created
  },
  listProjects(tenantId?: string): Project[] {
    const projects = [...kernelState.graph.extraProjects, ...baseProjects()]
    if (!tenantId) return projects.map((p) => ({
      ...p, description: projectDescription(p, kernelState.graph),
      instructions: kernelState.graph.projectInstructions[p.id] ?? p.instructions,
    }))
    return projects.flatMap((p) => {
      const projected = projectForTenant(p, kernelState.graph, tenantId)
      return projected ? [projected] : []
    })
  },
  findProject(id: string): Project | undefined {
    return findProject(id)
  },
  isProjectGuardianResource(resourceId: string): boolean {
    return !!projectForGuardianResource(resourceId)
  },
  guardProjectEffect<T>(projectId: string, holder: string, effect: () => T): T {
    const project = findProject(projectId) // seed + created (P8 shared Projects are guardable)
    if (!project?.guardianId) return effect()
    return guardedRun(
      project.guardianId,
      holder,
      effect,
      self(this).commissionOwnerTenant(holder) ?? defaultTenantId(),
    )
  },
  reserveSubGoal(projectId: string, holder: string, subGoal: string, ownerTenant?: string): Reservation {
    const project = findProject(projectId) // seed + created (P8 shared Projects are guardable)
    if (!project?.guardianId) {
      throw new GuardianError('conflict', `Project '${projectId}' is not a guarded resource`)
    }
    return guardian.reserve(subGoalKey(project.guardianId, subGoal), holder, {
      ownerTenant: ownerTenant ?? self(this).commissionOwnerTenant(holder) ?? defaultTenantId(),
    })
  },
  releaseSubGoal(reservationId: string): Reservation {
    return guardian.release(reservationId)
  },
  guardSubGoalEffect<T>(projectId: string, holder: string, subGoal: string, effect: () => T): T {
    const project = findProject(projectId) // seed + created (P8 shared Projects are guardable)
    if (!project?.guardianId) return effect()
    return guardedRun(
      subGoalKey(project.guardianId, subGoal),
      holder,
      effect,
      self(this).commissionOwnerTenant(holder) ?? defaultTenantId(),
    )
  },
  projectSubGoals(projectId: string, viewerTenant?: string): ProjectSubGoal[] {
    const project = findProject(projectId) // seed + created (P8 shared Projects are guardable)
    if (!project?.guardianId) return []
    const prefix = `${project.guardianId}:`
    const out: ProjectSubGoal[] = []
    for (const key of guardian.resourceIds()) {
      if (!key.startsWith(prefix)) continue
      const subGoal = key.slice(prefix.length)
      for (const r of guardian.status(key).active) {
        const ownerTenant = guardian.ownerTenantOf(r.id)
        out.push({
          subGoal,
          holder: r.holder,
          holderLabel: holderLabel(r.holder, ownerTenant),
          holderRole: holderRole(r.holder),
          ...(viewerTenant && guardian.ownedBy(r.id, viewerTenant) ? { canRelease: true } : {}),
          reservationId: r.id,
          status: r.status,
          at: r.at,
          expiresAt: r.expiresAt,
        })
      }
    }
    return out
  },
  projectDirectory(tenantId: string, q?: string): ProjectDirectoryEntry[] {
    const needle = (q ?? '').trim().toLowerCase()
    // Only created Projects are shareable (the reducer's share-project touches
    // extraProjects only — seed Projects no-op), so the directory enumerates there.
    return kernelState.graph.extraProjects
      .filter((p) => p.shared === true)
      .map((p) => ({ ...p, description: projectDescription(p, kernelState.graph) }))
      .filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.description.toLowerCase().includes(needle))
      .map((p) => {
        const owner = p.tenantId ?? defaultTenantId()
        return {
          id: p.id,
          name: p.name,
          description: p.description,
          owner: tenantName(owner),
          own: owner === tenantId,
          guarded: !!p.guardianId,
          contributorCount: self(this).activeCommissionCount(p.id),
          openWorkCount: openSubGoals.filter((o) => o.projectId === p.id && o.status === 'open').length +
            partnerWork.publishedThreads(p.id).filter(item => item.status === 'open').length,
          updatedAt: p.updatedAt,
        }
      })
  },
  listArtifacts(tenantId?: string): ArtifactItem[] {
    const artifacts = [...kernelState.graph.extraArtifacts, ...baseArtifacts()].filter((a) => !artifactIsTrashed(a.id)).map((a) => ({
      ...artifactWithMetadata(a),
      projectId: kernelState.graph.artifactProject[a.id] ?? a.projectId,
    }))
    if (!tenantId) return artifacts
    return artifacts.filter((a) => self(this).artifactVisibleToTenant(a, tenantId)).map((a) => ({
      // Viewer-relative ownership, like every other shared subject: a granted
      // reader opens the artifact and never gets its filing controls.
      ...a,
      own: self(this).artifactOwnedBy(a, tenantId),
      tenantId: self(this).artifactOwnedBy(a, tenantId) ? a.tenantId : undefined,
    }))
  },
  artifactById(id: string): ArtifactItem | undefined {
    return findArtifact(id)
  },
  listTrashedArtifacts(tenantId: string): TrashedArtifact[] {
    return [...kernelState.graph.extraArtifacts, ...baseArtifacts()]
      .filter((artifact) => artifactIsTrashed(artifact.id) && self(this).artifactOwnedBy(artifact, tenantId))
      .map((artifact) => ({
        artifact: { ...artifactWithMetadata(artifact), projectId: kernelState.graph.artifactProject[artifact.id] ?? artifact.projectId, own: true },
        trashedAt: artifactLifecycle.get(artifact.id)!.changedAt,
      }))
      .sort((a, b) => b.trashedAt - a.trashedAt || a.artifact.id.localeCompare(b.artifact.id))
  },
  getArtifactLifecycle(id: string, tenantId: string): { artifact: ArtifactItem; lifecycle: ArtifactLifecycle } | undefined {
    const artifact = retainedArtifact(id)
    if (!artifact || !self(this).artifactOwnedBy(artifact, tenantId)) return undefined
    const lifecycle = artifactLifecycle.get(id) ?? { state: 'active' as const, revision: 0, changedAt: 0 }
    return {
      artifact: {
        ...artifactWithMetadata(artifact),
        projectId: kernelState.graph.artifactProject[id] ?? artifact.projectId,
        own: true,
      },
      lifecycle: { ...lifecycle },
    }
  },
  previewArtifactDeletion(id: string, tenantId: string): ArtifactDeletionPreview | undefined {
    const artifact = retainedArtifact(id)
    if (!artifact || !self(this).artifactOwnedBy(artifact, tenantId)) return undefined
    if (!artifactIsTrashed(id)) throw new ConflictError('Move this Artifact to Trash before permanently deleting it.')
    const lifecycle = artifactLifecycle.get(id)!
    const cascade = artifactDeletionCascade(id)
    const reviewToken = randomBytes(32).toString('hex')
    self(this).pruneArtifactDeletionReviews()
    artifactDeletionReviews.set(reviewToken, {
      artifactId: id,
      tenantId,
      lifecycleRevision: lifecycle.revision,
      fingerprint: artifactDeletionFingerprint(artifact, tenantId),
    })
    return {
      artifactId: id,
      artifactName: artifact.name,
      lifecycleRevision: lifecycle.revision,
      reviewToken,
      counts: {
        versions: artifactHistory.get(id)?.length ?? 0,
        shares: cascade.shares.length,
        discussions: cascade.discussions.length,
        proposals: cascade.proposals.length,
      },
    }
  },
  pruneArtifactDeletionReviews(): void {
    while (artifactDeletionReviews.size >= 512) {
      const oldest = artifactDeletionReviews.keys().next().value as string | undefined
      if (!oldest) break
      artifactDeletionReviews.delete(oldest)
    }
  },
  permanentlyDeleteArtifact(
    id: string,
    request: ArtifactDeletionRequest,
    tenantId: string,
    userId: string,
    idempotencyKey: string,
  ): ArtifactDeletionResult | undefined {
    const keyHash = createHash('sha256').update(idempotencyKey).digest('hex')
    const receiptKey = JSON.stringify([tenantId, userId, keyHash])
    const requestTokenHash = createHash('sha256').update(request.reviewToken).digest('hex')
    const represented = artifactDeletionReceipts.get(receiptKey)
    if (represented) {
      if (represented.artifactId !== id || represented.expectedLifecycleRevision !== request.expectedLifecycleRevision ||
        represented.reviewTokenHash !== requestTokenHash) {
        throw new ConflictError('This deletion key already represents a different request.')
      }
      return { artifactId: id, deleted: true }
    }
    const artifact = retainedArtifact(id)
    if (!artifact || !self(this).artifactOwnedBy(artifact, tenantId)) return undefined
    if (!artifactIsTrashed(id)) throw new ConflictError('Move this Artifact to Trash before permanently deleting it.')
    const review = artifactDeletionReviews.get(request.reviewToken)
    const lifecycle = artifactLifecycle.get(id)!
    if (!review || review.artifactId !== id || review.tenantId !== tenantId ||
      request.expectedLifecycleRevision !== review.lifecycleRevision || lifecycle.revision !== review.lifecycleRevision ||
      artifactDeletionFingerprint(artifact, tenantId) !== review.fingerprint) {
      throw new ConflictError('This Artifact or its deletion cascade changed after review. Review the current deletion details again.')
    }

    const cascade = artifactDeletionCascade(id)
    const deletedDiscussionIds = new Set(cascade.discussions.map((row) => row.id))
    const deletedProposalIds = new Set(cascade.proposals.map((row) => row.id))
    const subjectKeys = new Set([
      `artifact:${id}`,
      ...[...deletedDiscussionIds].map((subjectId) => `discussion:${subjectId}`),
      ...[...deletedProposalIds].map((subjectId) => `proposal:${subjectId}`),
    ])
    const removedFeedIds = new Set([
      ...cascade.shares.filter((grant) => grant.note !== undefined).map((grant) => `share:${grant.id}`),
      ...cascade.proposals.filter((proposal) => proposal.state === 'landed').map((proposal) => `landing:${proposal.id}`),
      ...cascade.discussions.map((discussion) => `post:${discussion.id}`),
    ])
    const retirement: ArtifactRetirement = {
      artifactId: id,
      tenantId,
      ...(!isArtifactCreationId(id) && artifact.saveOrigin ? { saveOriginHash: artifactSaveOriginHash(tenantId, artifact.saveOrigin) } :
        (artifact.sourceSessionId && !isArtifactCreationId(artifact.id) && typeof artifact.source === 'string'
          ? { saveOriginHash: artifactSaveOriginHash(tenantId, { name: artifact.name, source: artifact.source }) }
          : {})),
      ...(artifact.sourceScheduleId ? { sourceScheduleId: artifact.sourceScheduleId } : {}),
      discussionIds: cascade.discussions.map((row) => row.id).sort(),
      proposalIds: cascade.proposals.map((row) => row.id).sort(),
    }
    const receipt: StoredArtifactDeletionReceipt = {
      tenantId,
      userId,
      artifactId: id,
      keyHash,
      expectedLifecycleRevision: request.expectedLifecycleRevision,
      reviewTokenHash: requestTokenHash,
    }
    const audiences = new Set<string>([tenantId])
    for (const grant of cascade.shares) {
      if (grant.granterTenant) audiences.add(grant.granterTenant)
      if (grant.audienceTenant) audiences.add(grant.audienceTenant)
      for (const audience of grant.redeemedBy ?? []) audiences.add(audience)
    }
    for (const discussion of cascade.discussions) audiences.add(discussion.openerTenant)
    for (const proposal of cascade.proposals) audiences.add(proposal.offererTenant)

    artifactRetirements.set(id, retirement)
    kernelState.graph = {
      ...kernelState.graph,
      extraArtifacts: kernelState.graph.extraArtifacts.filter((row) => row.id !== id),
      artifactProject: Object.fromEntries(Object.entries(kernelState.graph.artifactProject).filter(([key]) => key !== id)),
      artifactSource: Object.fromEntries(Object.entries(kernelState.graph.artifactSource).filter(([key]) => key !== id)),
      revision: (kernelState.graph.revision ?? 0) + 1,
    }
    artifactBodies.delete(id)
    artifactHistory.delete(id)
    for (const [key, row] of artifactHistoryRestoreReceipts) if (row.artifactId === id) artifactHistoryRestoreReceipts.delete(key)
    artifactMetadata.delete(id)
    artifactLifecycle.delete(id)
    grants.splice(0, grants.length, ...grants.filter((grant) => !subjectKeys.has(`${grant.subject.kind}:${grant.subject.id}`)))
    discussions.splice(0, discussions.length, ...discussions.filter((row) => !deletedDiscussionIds.has(row.id)))
    socialProposals.splice(0, socialProposals.length, ...socialProposals.filter((row) => !deletedProposalIds.has(row.id)))
    for (const [, reads] of discussionReads) for (const discussionId of deletedDiscussionIds) reads.delete(discussionId)
    for (const key of [...watches.keys()]) if (subjectKeys.has(key)) watches.delete(key)
    for (const key of removedFeedIds) commonsLikes.delete(key)
    for (const [tenant, rows] of views) views.set(tenant, rows.filter((row) => !subjectKeys.has(`${row.kind}:${row.id}`)))
    notifications.splice(0, notifications.length, ...notifications.filter((row) =>
      !(row.subjectKind && row.subjectId && subjectKeys.has(`${row.subjectKind}:${row.subjectId}`)) &&
      !(row.discussionId && deletedDiscussionIds.has(row.discussionId)) &&
      !(row.proposalId && deletedProposalIds.has(row.proposalId))))
    for (const [key, value] of artifactDeletionReviews) if (value.artifactId === id) artifactDeletionReviews.delete(key)
    artifactDeletionReceipts.set(receiptKey, receipt)
    persist()
    emit({ type: 'artifact.changed', artifactId: id })
    for (const recipient of audiences) if (recipient !== tenantId) emit({ type: 'social-access.changed', tenantId: recipient })
    return { artifactId: id, deleted: true }
  },
  artifactIsRetired(id: string): boolean {
    return artifactIsRetired(id)
  },
  setArtifactLifecycle(id: string, state: 'active' | 'trashed', expectedRevision: number, tenantId: string): { artifact: ArtifactItem; lifecycle: ArtifactLifecycle } | undefined {
    const artifact = retainedArtifact(id)
    if (!artifact || !self(this).artifactOwnedBy(artifact, tenantId)) return undefined
    const collectNestedReaders = (): Set<string> => {
      const candidates = new Set<string>(accounts.tenants.keys())
      candidates.add(tenantId)
      for (const grant of grants) {
        if (grant.granterTenant) candidates.add(grant.granterTenant)
        if (grant.audienceTenant) candidates.add(grant.audienceTenant)
        for (const redeemedTenant of grant.redeemedBy ?? []) candidates.add(redeemedTenant)
      }
      const descendantDiscussions = discussions.filter((row) => socialSubjectHasArtifactAncestor(row.anchor.ref, id))
      const descendantProposals = socialProposals.filter((row) => socialSubjectHasArtifactAncestor(row.subject, id))
      for (const discussion of descendantDiscussions) {
        candidates.add(discussion.openerTenant)
        for (const post of discussion.posts) candidates.add(post.authorTenant)
      }
      for (const proposal of descendantProposals) candidates.add(proposal.offererTenant)

      const readers = new Set<string>()
      for (const candidateTenant of candidates) {
        const rootVisible = self(this).artifactVisibleToTenant(artifact, candidateTenant)
        const nestedVisible = descendantDiscussions.some((row) => self(this).discussionReadableBy(row, candidateTenant)) ||
          descendantProposals.some((row) => self(this).grantSubjectVisible({ kind: 'proposal', id: row.id }, candidateTenant))
        if (!rootVisible && nestedVisible) readers.add(candidateTenant)
      }
      return readers
    }
    // Trash snapshots while the ordinary read wall is still open; restore
    // snapshots immediately after it reopens. The real social access predicates
    // decide recipients, rather than a parallel approximation of grants.
    const nestedReadersBeforeTrash = state === 'trashed' ? collectNestedReaders() : undefined
    const current = artifactLifecycle.get(id)
    const result = nextArtifactLifecycle(current, state, expectedRevision, Math.max(Date.now(), current?.changedAt ?? 0))
    if (result.kind === 'invalid') throw new ValidationError('A valid target state and non-negative lifecycle revision are required.')
    if (result.kind === 'conflict') throw new ConflictError('This artifact’s Trash state changed. Review its current state before trying again.')
    if (result.kind === 'changed') {
      artifactLifecycle.set(id, result.value)
      kernelState.graph = { ...kernelState.graph, revision: (kernelState.graph.revision ?? 0) + 1 }
      persist()
      emit({ type: 'artifact.changed', artifactId: id })
      const nestedReaders = nestedReadersBeforeTrash ?? collectNestedReaders()
      for (const recipient of nestedReaders) emit({ type: 'social-access.changed', tenantId: recipient })
    }
    return { artifact: { ...artifactWithMetadata(artifact), projectId: kernelState.graph.artifactProject[id] ?? artifact.projectId, own: true }, lifecycle: { ...result.value } }
  },
  renameArtifact(id: string, name: string, expectedRevision: number, tenantId: string): ArtifactItem | undefined {
    const artifact = findArtifact(id)
    if (!artifact || !self(this).artifactOwnedBy(artifact, tenantId)) return undefined
    const normalized = normalizeArtifactName(name)
    if (normalized === undefined) throw new ValidationError('Choose a name with 1–240 characters and no control characters.')
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw new ValidationError('expectedRevision must be a non-negative safe integer.')
    }
    const revision = artifact.metadataRevision ?? 0
    if (expectedRevision !== revision) throw new ConflictError('This artifact name changed elsewhere. Review the latest name before retrying.')
    if (normalized === artifact.name) return self(this).listArtifacts(tenantId).find((row) => row.id === id)
    if (revision === Number.MAX_SAFE_INTEGER) throw new ConflictError('This artifact cannot accept another metadata revision.')
    artifactMetadata.set(id, {
      name: normalized,
      revision: revision + 1,
      editedAt: Math.max(Date.now(), artifact.editedAt),
    })
    kernelState.graph = { ...kernelState.graph, revision: (kernelState.graph.revision ?? 0) + 1 }
    persist()
    emit({ type: 'artifact.changed', artifactId: id })
    return self(this).listArtifacts(tenantId).find((row) => row.id === id)
  },
  artifactVisibleToTenant(a: ArtifactItem, tenantId: string): boolean {
    return !artifactIsTrashed(a.id) && (rowVisibleTo(a, tenantId) || self(this).grantedTier({ kind: 'artifact', id: a.id }, tenantId) !== undefined)
  },
  artifactOwnedBy(a: ArtifactItem, tenantId: string): boolean {
    return ownsGrantSubject(a, tenantId)
  },
  relationGraph(tenantId?: string): RelationGraph {
    // No tenant ⇒ the full graph (internal callers, tests). A tenant ⇒ its projected view
    // (F2/PD9). The default tenant's projection equals the full graph (all seed rows are
    // the default tenant's), so the route can always pass the caller's tenant safely.
    return tenantId ? projectGraphForTenant(kernelState.graph, tenantId) : kernelState.graph
  },
  applyRelationOp(op: RelationOp, tenantId?: string): RelationGraph {
    if (op.kind === 'set-schedule-artifact') {
      const spec = parseScheduledArtifactSpec({ name: op.artifactName,
        kind: Object.hasOwn(op, 'artifactKind') ? op.artifactKind : 'doc' })
      if (!spec) throw new ValidationError('The routine output must have a valid name and an explicit supported format.')
      const scheduleId = op.scheduleId
      const task = schedules.find((candidate) => candidate.id === scheduleId)
      const failure = task && scheduleArtifactFormatFailure(task, spec)
      if (failure) throw new ConflictError(failure)
    }
    if (op.kind === 'scope-context' && op.context.source !== undefined && !isProjectContextSource(op.context.source)) {
      throw new ValidationError('This context source is malformed.')
    }
    if (tenantId && op.kind === 'scope-context' && op.context.source?.kind === 'mcp' &&
        isExternalMcpId(op.context.source.id) &&
        !mcpConnectionRegistry.view(op.context.source.id, tenantId)) {
      throw new ValidationError('This context source is unavailable.')
    }
    if (op.kind === 'unscope-context' && op.contextSource !== undefined && !isProjectContextSource(op.contextSource)) {
      throw new ValidationError('This context source is malformed.')
    }
    if (op.kind === 'unscope-context') {
      const contexts = kernelState.graph.projectContexts[op.projectId] ?? []
      if (projectContextSelectorIsAmbiguous(contexts, op)) {
        throw new ValidationError('This context selector is ambiguous; refresh and include its source identity.')
      }
    }
    // Project prose has no independent row object/revision, so compare the
    // exact field the author reviewed. This avoids a coarse graph-revision
    // fence: filing a Conversation or editing an unrelated Project must not
    // make a valid prose save stale. Absence deliberately preserves the legacy
    // unconditional-write contract for older callers.
    if (op.kind === 'set-project-description' && op.expectedDescription !== undefined) {
      const current = kernelState.graph.projectDescriptions[op.projectId]
        ?? findProject(op.projectId)?.description
        ?? ''
      if (op.expectedDescription !== current) {
        throw new ConflictError('This Project description changed elsewhere.')
      }
    }
    if (op.kind === 'set-project-instructions' && op.expectedInstructions !== undefined) {
      const current = kernelState.graph.projectInstructions[op.projectId]
        ?? findProject(op.projectId)?.instructions
        ?? ''
      if (op.expectedInstructions !== current) {
        throw new ConflictError("This Project's instructions changed elsewhere.")
      }
    }
    // Capture values, not a live row: share changes replace graph rows and a
    // public-to-private transition must still invalidate its former readers.
    const projectBefore = op.kind === 'share-project' || op.kind === 'set-project-description'
      ? findProject(op.projectId) : undefined
    const publicFaceBefore = projectBefore && {
      id: projectBefore.id,
      shared: projectBefore.shared === true,
      description: projectDescription(projectBefore, kernelState.graph),
    }
    // A current authored save is one compound durable act: validate and
    // normalize its authored body before the graph can mint metadata, then lay
    // the body under the minted id before the single persist below. Historical
    // metadata-only saves remain replayable; new producers always supply body.
    let authored: AuthoredArtifact | undefined
    let bodyDerivedExcerpt = false
    let existingArtifactId: string | undefined
    if (op.kind === 'save-artifact') {
      if (!op.artifact || typeof op.artifact.name !== 'string') {
        throw new ValidationError('Artifact name (string) is required.')
      }
      if (typeof op.artifact.meta !== 'string') {
        throw new ValidationError('Artifact meta must be a string.')
      }
      if (op.artifact.excerpt !== undefined && typeof op.artifact.excerpt !== 'string') {
        throw new ValidationError('Artifact excerpt must be a string when supplied.')
      }
      bodyDerivedExcerpt = !op.artifact.excerpt?.trim()
      // Replay identity is tenant-scoped. The incoming owner stamp is never
      // trusted: the authenticated caller (or fixed desktop tenant) supplies it
      // here before the tenant-agnostic shared reducer sees the operation.
      const ownerTenantId = tenantId ?? defaultTenantId()
      op = { ...op, ownerTenantId }
      const artifactName = op.artifact.body === undefined ? op.artifact.name : normalizeArtifactName(op.artifact.name)
      if (artifactName === undefined) {
        throw new ValidationError('Artifact name must be 1 to 240 characters and cannot contain control characters.')
      }
      if (artifactName !== op.artifact.name) {
        op = { ...op, artifact: { ...op.artifact, name: artifactName } }
      }
      const saveOp = op
      const saveOriginHash = artifactSaveOriginHash(ownerTenantId, {
        name: artifactName,
        source: saveOp.sessionTitle ?? 'Created here',
      })
      if ([...artifactRetirements.values()].some((row) => row.tenantId === ownerTenantId && row.saveOriginHash === saveOriginHash)) {
        throw new ConflictError('This Artifact’s saved origin was permanently deleted and cannot be recreated by replaying the same save.')
      }
      existingArtifactId = kernelState.graph.extraArtifacts.find((candidate) => artifactMatchesSave(candidate, saveOp))?.id
      if (op.artifact.body !== undefined) {
        authored = authoredArtifact(artifactName, op.artifact.kind, op.artifact.body)
        if (!authored) throw new ValidationError(op.artifact.kind === 'doc'
          ? 'Document body must contain text.'
          : 'Artifact body must match its kind and stay within the structured content limits.')
        if (existingArtifactId) {
          const existingBody = artifactBodies.get(existingArtifactId)
          const replayBody = identifyDocumentBody(existingArtifactId, { ...authored.body, revision: 0 })
          if (!existingBody || JSON.stringify(existingBody) !== JSON.stringify(replayBody)) {
            throw new ConflictError(`An artifact named '${artifactName}' already exists here.`)
          }
        }
        op = {
          ...op,
          artifact: {
            ...op.artifact,
            body: authored.draftBody,
            excerpt: op.artifact.excerpt?.trim() || authored.excerpt,
          },
        }
      }
    }
    switch (op.kind) {
      case 'create-provider':
        // A user-confirmed provider is a proper cascade root: grant everything (the
        // account plan still bounds it), matching the seeded default's explicit '*'.
        self(this).createProvider({
          label: op.label,
          modelFamily: op.modelFamily,
          effortLevels: ['Low', 'Medium', 'High'],
          authority: { tools: ['*'], connectors: ['*'], scopes: ['*'] },
        }, {}, tenantId)
        break
      case 'create-prompt':
        self(this).createSystemPrompt({ label: op.label, body: op.body, targetFamily: op.targetFamily }, tenantId)
        break
      case 'create-agent': {
        // The tool builder stamps concrete bindings on every proposal (default-else-
        // first when the model named none), so the consent card the user confirmed
        // already NAMED the provider + prompt — by library id, or as a bundled
        // same-turn `newPrompt` payload (the card showed its body). A proposal with
        // neither (a stale pre-strictness one) is refused like any other invalid
        // create — never silently resolved to a default.
        if (!op.providerId || (!op.systemPromptId && !op.newPrompt)) {
          throw new ValidationError('This proposal predates the required provider/prompt bindings — ask for it again.')
        }
        let promptId = op.systemPromptId
        if (!promptId && op.newPrompt) {
          // Materialise the bundled prompt — reusing an identically-labelled library
          // entry the tenant can already see (a replayed op, or the stand-alone
          // prompt card confirmed by an older client) rather than minting a
          // duplicate: the create-project exists-check pattern.
          const label = op.newPrompt.label.trim().toLowerCase()
          const existing = [...SYSTEM_PROMPT_LIB.values()].find(
            (p) => p.label.trim().toLowerCase() === label && (p.tenantId === undefined || p.tenantId === tenantId),
          )
          promptId = (existing ?? self(this).createSystemPrompt(
            { label: op.newPrompt.label, body: op.newPrompt.body, targetFamily: op.newPrompt.targetFamily },
            tenantId,
          )).id
        }
        self(this).createAgentFromRequest({
          label: op.label,
          providerId: op.providerId,
          systemPromptId: promptId!,
          instructions: op.instructions,
          // Absent on a stale proposal ⇒ the empty set (minimal risk) — unlike the
          // bindings above, absence here has an honest meaning, so no refusal.
          tools: op.tools,
        }, tenantId)
        break
      }
      case 'commission-agent':
        if (!WORKER_AGENTS.has(op.agentId)) {
          throw new ConflictError(`No agent '${op.agentId}' to commission — it may have been removed.`)
        }
        self(this).createCommission({ agentId: op.agentId, projectId: op.projectId, role: op.role }, tenantId)
        break
      case 'uncommission-agent':
        // Idempotent: a commission already gone (e.g. removed in the hub first) is a
        // benign no-op, not an error — the Contributor is absent either way.
        self(this).deleteCommission(op.commissionId)
        break
      case 'handoff-agent':
        self(this).setSessionAgent(op.sessionId, op.agentId) // D16: re-bind the Conversation's driver
        break
      case 'set-commission-cap':
        self(this).setCommissionCap(op.projectId, op.cap) // D13: the owner's abuse ceiling, via the same card
        break
      case 'set-project-default-role':
        self(this).setProjectDefaultRole(op.projectId, op.role) // D14: the pickers' pre-selection, via the same card
        break
      case 'attach-context':
        break // a live-session effect, applied by the caller
      default:
        kernelState.graph = applyGraphOp(kernelState.graph, op, mintArtifactId, Date.now())
        // Stamp the creating tenant on a newly-created project so the graph projection
        // (relationGraph(tenantId)) scopes it (F2/PD9). The shared reducer stays tenant-
        // agnostic; the server (which knows the caller) owns the stamp.
        if (op.kind === 'create-project') {
          const created = kernelState.graph.extraProjects.find((p) => p.id === op.projectId)
          // FWD-6 O-D4: an explicit ownerTenantId (validated in opDeniedForTenant —
          // a held seat) stamps the org; ABSENT means the caller's own namespace,
          // the fixed minimal-risk absence class (INV-9), never a mutable default.
          if (created && created.tenantId === undefined) created.tenantId = op.ownerTenantId ?? tenantId ?? defaultTenantId()
        } else if (op.kind === 'save-artifact') {
          // The reducer unshifts the new artifact to extraArtifacts[0] (its id is minted
          // internally). Stamp the creating tenant so the projection scopes it (F2/PD9).
          const saveOp = op
          const created = kernelState.graph.extraArtifacts.find((candidate) => artifactMatchesSave(candidate, saveOp))
          if (created && created.tenantId === undefined) created.tenantId = tenantId ?? defaultTenantId()
          if (created && authored && !existingArtifactId) {
            if (bodyDerivedExcerpt) created.excerptSource = 'body'
            artifactBodies.set(created.id, identifyDocumentBody(created.id, { ...authored.body, revision: 0 }))
            emit({ type: 'artifact.changed', artifactId: created.id })
          }
        }
    }
    // Version the complete snapshot before broadcasting/responding. A client's
    // own HTTP response can cross a newer ambient refetch on the wire; revision
    // comparison prevents the older full graph from rewinding that newer view.
    kernelState.graph = { ...kernelState.graph, revision: (kernelState.graph.revision ?? 0) + 1 }
    // Commit before publishing either hint. Inside a compound mutation this
    // marks its durable batch; both events remain queued until that commit.
    persist()
    // Stamp the acting tenant so the SSE fan-out delivers this only to that tenant (F2/PD9).
    emit({ type: 'relation.applied', op, by: 'user', tenantId: tenantId ?? defaultTenantId() })
    const projectAfter = publicFaceBefore && findProject(publicFaceBefore.id)
    if (publicFaceBefore && projectAfter && (
      publicFaceBefore.shared !== (projectAfter.shared === true) ||
      publicFaceBefore.description !== projectDescription(projectAfter, kernelState.graph)
    )) emitProjectChanged(projectAfter, publicFaceBefore.shared)
    // Return the caller's projected view (F2/PD9); no tenant ⇒ the full graph.
    return tenantId ? projectGraphForTenant(kernelState.graph, tenantId) : kernelState.graph
  },
  opDeniedForTenant(op: RelationOp, tenantId: string): boolean {
    // A source-qualified project scope is an admission of a tenant-owned
    // external MCP identity. Keep the source opaque at the wire boundary, but
    // do not let a caller mint a foreign or phantom connection reference. The
    // source owner may still remove a stale graph row later via unscope; this
    // check is intentionally only on new scope admission.
    if (op.kind === 'scope-context' && op.context.source?.kind === 'mcp' &&
        isExternalMcpId(op.context.source.id) &&
        !mcpConnectionRegistry.view(op.context.source.id, tenantId)) return true
    const pid = (op as { projectId?: string | null }).projectId
    // `!= null`, not truthiness: an EMPTY-STRING projectId is still a real key on the write
    // side and buckets to the default tenant on read (projectTenant('') ⇒ default), so it
    // must run the ownership check too — a truthy `if (pid)` would skip '' and let a
    // non-default tenant inject a ''-keyed row into the default view. The genuine unfile is
    // `projectId: null`, which stays exempt here (handled by the subject-session check).
    if (pid != null) {
      // An UNKNOWN project id is not un-owned: `projectGraphForTenant` buckets any row
      // keyed by an id with no Project object to the DEFAULT tenant (projectTenant ⇒
      // defaultTenantId()). So a non-default caller keying a project row (scope-context,
      // set-project-instructions, file-session, …) under a guessed/ghost id would inject
      // it into the default tenant's projection — refuse it. `create-project` is the sole
      // exception: an unknown id there MINTS a fresh Project stamped with the caller, so a
      // brand-new id is legitimately the caller's; only a COLLISION with an existing
      // foreign project must be refused (findProject resolves it).
      const owner = projectTenant(pid) // defaultTenantId() for an unknown id
      if (op.kind === 'create-project') {
        if (findProject(pid) && !tenantWritesAs(tenantId, owner)) return true
        // FWD-6 O-D4 — the owner picker: a present ownerTenantId must be a tenant
        // the caller holds a SEAT in (their own namespace included); anything else
        // is refused with the same existence-hiding 404 as any foreign target —
        // never normalized to a namespace it didn't say (INV-9).
        if (op.ownerTenantId && accounts.seatIn(tenantId, op.ownerTenantId) === undefined) return true
      } else if (!tenantWritesAs(tenantId, owner)) {
        // P8 carve-out — the ONE cross-tenant project op allowed: commissioning your OWN
        // agent onto a SHARED Project (the cooperation primitive, D13 owner-pays). The
        // agent-subject axis below still requires the agent be the caller's own, so this
        // admits a Contributor without letting anyone conscript a foreign agent or write
        // other content into a foreign Project (file-session/scope/share-project stay owner-only).
        if (!(op.kind === 'commission-agent' && findProject(pid)?.shared === true)) return true
        // Close the ghost-vs-foreign existence oracle (P8 review): on THIS cross-tenant path an
        // UNKNOWN agent is denied here (uniform 404), matching the KNOWN-foreign denial the
        // general agent-subject axis gives below — else a foreign caller could distinguish a real
        // private agent (foreign ⇒ 404) from a ghost (would fall through to the 409 the
        // same-tenant "agent removed" case gives). The same-tenant path (owner === tenantId) is
        // untouched, so that helpful 409 is preserved for a caller's own removed agent.
        if (!WORKER_AGENTS.get(op.agentId)) return true
      }
    }
    // Subject ARTIFACT: an op that moves/edits an existing artifact (refile-artifact,
    // set-artifact-source) it doesn't own. Like the project axis, an unknown/empty id
    // buckets to the default tenant on read (artifactTenant), so `!= null` (not truthiness)
    // — a non-default caller keying a ghost/'' artifact row is refused. (save-artifact
    // MINTS a new id internally, carries no `artifactId`, so it's naturally exempt here.)
    const aid = (op as { artifactId?: string }).artifactId
    if (aid != null && (artifactIsTrashed(aid) || artifactIsRetired(aid))) return true
    if (aid != null) {
      const art = findArtifact(aid)
      if (!art ? !tenantWritesAs(tenantId, defaultTenantId()) : !ownsGrantSubject(art, tenantId)) return true
    }
    // A routine's standing bindings are writes, not shared-reader actions.
    // Unknown and blank ids have no owner and cannot mint ghost authority.
    const scheduleId = (op as { scheduleId?: string }).scheduleId
    if (scheduleId !== undefined) {
      const task = schedules.find((candidate) => candidate.id === scheduleId)
      if (!task || !self(this).scheduleOwnedBy(task, tenantId)) return true
    }
    const sid = (op as { sessionId?: string }).sessionId
    if (sid) {
      const session = SESSIONS.find((s) => s.id === sid)
      if (session && !self(this).sessionVisibleToTenant(session, tenantId)) return true
    }
    // Subject AGENT / COMMISSION (Agent-Commons registry axes, F2/PD9): a relation op that
    // names an existing agent/commission the caller can't see (commission-agent, handoff-agent
    // → agentId; uncommission-agent → commissionId) is refused — a tenant can't commission,
    // hand a session off to, or uncommission another tenant's PRIVATE registry entry. A shared
    // (seeded) entry is visible to all (registryVisible); an unknown id isn't a leak (registries
    // have no read-projection), so only a KNOWN foreign entry is denied.
    const opAgentId = (op as { agentId?: string }).agentId
    if (opAgentId != null) {
      const agent = WORKER_AGENTS.get(opAgentId)
      if (agent && !registryVisible(agent, tenantId)) return true
    }
    const opCommissionId = (op as { commissionId?: string }).commissionId
    if (opCommissionId != null) {
      const commission = COMMISSIONS.get(opCommissionId)
      if (commission && !registryVisible(commission, tenantId)) return true
    }
    return false
  },
}
