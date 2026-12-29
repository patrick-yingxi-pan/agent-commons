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
import { BACKEND_MODE, COMMISSIONS, DISPATCH_SETTLE_MS, type GenerationOutcome, MODEL_PROVIDERS, RUN_RECAP_MESSAGE_ID, type RoutineExecutionContext, SCHEDULE_TEMPLATES, SESSIONS, type ScheduleBindingChoice, WORKER_AGENTS, activeMcpActor, agentAuthorityCeiling, appendNotification, applyMessage, applyStandingEffects, artifactHistory, artifactIsTrashed, artifactMetadata, auditLog, baseArtifacts, commitMutationBatch, contributions, defaultTenantId, discardMcpActivityAuthorities, dispatch, emit, emitAgentChanged, ensureRunSession, exactProviderById, findProject, generationCounts, kernelState, meterFor, openSubGoals, ownsGrantSubject, partnerWork, pauseRoutineForReview, pauseRoutineMcp, persist, resolveAgent, resolveProvider, resolveWritableOwnerTenant, retainedArtifactBody, retireOldRuns, retiredSessionCreationIds, routineMcpFacts, routineMcpRegistry, rowVisibleTo, scheduleArtifactFormatFailure, scheduleBindingChoice, scheduleEffort, scheduleTiming, schedules, selectedAgentAuthority, self, sessionContextBindings, sessionWorkspaceRevisions, sessionWorkspaces, settleRunSession, snapshot, taskForRun, tenantWritesAs, usageRegistry } from './kernel.ts'

export const schedulesAndUsageSlice = {
  listDispatch(tenantId?: string): DispatchRun[] {
    if (!tenantId) return dispatch
    return dispatch.filter((d) => rowVisibleTo(d, tenantId))
  },
  getRealDispatch(runId: string, tenantId: string): DispatchRun | 'retired' | undefined {
    const represented = dispatch.find((run) => run.id === runId && run.tenantId === tenantId)
    if (represented?.execution) return represented
    if (retiredSessionCreationIds.has(dispatchSessionId(runId))) return 'retired'
    return undefined
  },
  settleRealDispatch(runId: string, tenantId: string, outcome: GenerationOutcome, message?: Message): boolean {
    const run = dispatch.find((candidate) => candidate.id === runId && candidate.tenantId === tenantId)
    if (!run?.execution || run.execution.state !== 'running') return false
    const session = SESSIONS.find((candidate) => candidate.id === run.execution!.sessionId && candidate.tenantId === tenantId)
    if (!session) return false
    return commitMutationBatch(() => {
      if (message) {
        self(this).appendMessage(session.id, message)
        run.execution!.messageId = message.id
      }
      run.execution!.state = outcome === 'aborted' ? 'cancelled' : outcome === 'ok' && message ? 'replied' : 'failed'
      run.status = run.execution!.state === 'replied' ? 'done' : 'failed'
      emit({ type: 'dispatch.changed' })
      persist()
      return true
    })
  },
  addDispatch(title: string, detail?: string, tenantId?: string, manualRunId?: string): DispatchRun {
    requireAutomationFixture('dispatch')
    if (manualRunId) {
      const represented = dispatch.find((run) => run.id === manualRunId && rowVisibleTo(run, tenantId ?? defaultTenantId()))
      if (represented) return represented
    }
    // Concurrency limit (P7): bound the in-flight one-off runs so unbounded dispatch can't
    // pile up. Opt-in via `DISPATCH_MAX_CONCURRENT` (read per call ⇒ off by default, so the
    // demo + existing tests are unaffected), mirroring the rate-limiter's opt-in shape. Count
    // only LIVE-minted (`d-new-*`) running runs — the seed feed's permanent 'running' fixture
    // (d1) has no completing timer and mustn't consume a slot (else a cap of 1 wedges forever).
    const cap = nonNegativeIntEnv(process.env.DISPATCH_MAX_CONCURRENT, 0)
    if (cap > 0) {
      const inFlight = dispatch.filter((r) => r.status === 'running' && r.id.startsWith('d-new-')).length
      if (inFlight >= cap) {
        throw new LimitError(`dispatch concurrency limit reached (${cap} in flight) — retry once a run finishes`)
      }
    }
    const run: DispatchRun = {
      id: manualRunId ?? `d-new-${(kernelState.seq.dispatch += 1)}`,
      ...(tenantId ? { tenantId } : {}), // the creator's tenant (F2/PD9)
      title,
      status: 'running',
      startedAt: Date.now(),
      detail: detail?.trim() || 'Working on it…',
    }
    dispatch.unshift(run)
    emit({ type: 'dispatch.changed' })
    persist()
    setTimeout(() => {
      // startedAt is the start time — it doesn't change as the run settles; the UI
      // re-derives "started 4 minutes ago" → "4 minutes ago" from it live.
      if (run.status !== 'running') return // swept (e.g. after a restart) — don't resurrect it
      run.status = 'done'
      emit({ type: 'dispatch.changed' })
      persist()
    }, DISPATCH_SETTLE_MS)
    return run
  },
  recordUsage(inputTokens: number, outputTokens: number, tenantId?: string, providerId?: string): void {
    usageRegistry.record(inputTokens, outputTokens, tenantId, providerId)
    persist()
  },
  reserveTurnUsage(
    tenantId: string,
    providerId: string | undefined,
    estimatedTokens: number,
    budgets: readonly (Budget | undefined)[] = [],
  ): TurnUsageReservationHandle {
    const provider = providerId ? exactProviderById(providerId, tenantId) ?? MODEL_PROVIDERS.get(providerId) : undefined
    return usageRegistry.reserveTurnUsage(tenantId, providerId, estimatedTokens, [...budgets, provider?.plan])
  },
  recordGenerationOutcome(outcome: GenerationOutcome): void {
    generationCounts.set(outcome, (generationCounts.get(outcome) ?? 0) + 1)
  },
  generationOutcomes(): Record<GenerationOutcome, number> {
    return {
      ok: generationCounts.get('ok') ?? 0,
      fallback: generationCounts.get('fallback') ?? 0,
      aborted: generationCounts.get('aborted') ?? 0,
      error: generationCounts.get('error') ?? 0,
    }
  },
  overSpendLimit(budget?: Budget, tenantId?: string): { label: string; ceiling: number } | null {
    return meterFor(tenantId).overLimit(budget)
  },
  usage(sessionId?: string, tenantId?: string): UsageSnapshot {
    let messageTokens = 0
    const session = sessionId ? SESSIONS.find((s) => s.id === sessionId) : undefined
    for (const m of session?.messages ?? []) messageTokens += estimateTokens(messageHistoryText(m))
    let attachmentChars = 0
    if (session) {
      const ws = sessionWorkspaces.get(session.id) ?? workspaceFromSeed(session)
      for (const item of planAttachmentInput(workspaceInputAttachments(ws))) {
        if (item.status !== 'ready') continue
        attachmentChars += (attachmentText(item.attachment) ?? '').length
      }
    }
    const attachmentTokens = Math.ceil(attachmentChars / 4)
    // The context estimate includes the eagerly injected base tools, prompt, and
    // served/captured attachment snapshots.
    const agent = resolveAgent(session?.agentId)
    const systemPromptTokens = estimateTokens(systemPrompt({ id: sessionId ?? '', title: session?.title ?? '' }, agent))
    // The context figures are measured against the session's RESOLVED cognition —
    // the same chain a turn routes (provider: session pick ?? agent's ?? default;
    // model: session pick ?? the provider's configured model) — so the gauge's
    // capacity comes from model catalog metadata, not a live usage reading. The
    // catalog may be provider-reported, curated, configured, or fixture data. A
    // Session provider's model is whatever session drains its mailbox (opaque), and
    // a model the catalog doesn't describe has no known window: both degrade to
    // unknown-capacity (`windowTokens` absent), the honest reading.
    const provider = resolveProvider(session?.providerId ?? resolveAgent(session?.agentId).providerId, tenantId)
    const execConfig = self(this).providerConfig(provider.id)
    // Session providers always receive base definitions through relayReply; the
    // explicit capability check governs endpoint generation only. Preserve that
    // behavior even if a restored legacy Session config says toolUse:false.
    const providerSupportsTools = provider.kind === 'session' ||
      execConfig.capabilities?.toolUse !== false
    const baseTools = baseToolDefinitions(agent.tools, providerSupportsTools)
    const systemToolsTokens = baseTools.length ? estimateTokens(JSON.stringify(baseTools)) : 0
    const opaque = provider.kind === 'session'
    const modelId = opaque ? undefined : session?.modelId ?? provider.defaultModelId ?? resolvedModelId(execConfig)
    const model = modelId ? provider.models?.find((m) => m.id === modelId) : undefined
    const effectiveTenant = tenantId ?? defaultTenantId()
    return {
      context: contextBreakdown({ messageTokens, systemToolsTokens, systemPromptTokens, attachmentTokens }, model?.contextWindow),
      limits: meterFor(tenantId).planLimits(), // per-tenant plan windows (F2/PD9)
      model: {
        providerId: provider.id,
        providerLabel: provider.label,
        ...(modelId ? { modelId } : {}),
        ...(model ? { modelLabel: model.label } : {}),
      },
      reservedTokens: usageRegistry.reserved(effectiveTenant),
      byProvider: usageRegistry.providerBreakdown(effectiveTenant),
    }
  },
  scheduleTemplates(): ScheduleTemplate[] {
    return SCHEDULE_TEMPLATES
  },
  recordAudit(entry: Omit<AuditEntry, 'id' | 'at' | 'tenantId'> & { tenantId?: string }): void {
    // The effect's tenant — defaults to the *current backend's* resolved tenant, so the
    // write and the tenant-scoped read (GET /audit) agree on BOTH deployments: the
    // personal tenant on desktop, the web tenant on remote. (Defaulting to the personal
    // tenant unconditionally would leave the remote Audit hub permanently empty, since
    // its read scopes to the web tenant.) A later slice resolves the commission's owning
    // tenant per effect; until then this keeps the hub populated under the default principal.
    const tenantId = entry.tenantId ?? resolveIdentity(BACKEND_MODE).tenant.id
    const full: AuditEntry = { ...entry, tenantId, id: `audit-${(kernelState.seq.audit += 1)}`, at: Date.now() }
    auditLog.push(full)
    emit({ type: 'audit.entry', entry: full }) // refresh a watching Audit surface
    persist()
  },
  listAuditLog(tenantId?: string): AuditEntry[] {
    const within = tenantId
      ? auditLog.filter((e) => (e.tenantId ?? LOCAL_IDENTITY.tenant.id) === tenantId)
      : auditLog
    return [...within].reverse()
  },
  recordContribution(commissionId: string): void {
    const agentId = COMMISSIONS.get(commissionId)?.agentId
    if (!agentId) return
    const a = WORKER_AGENTS.get(agentId)
    if (!a) return
    const next = { ...a, contributions: (a.contributions ?? 0) + 1 }
    WORKER_AGENTS.set(agentId, next)
    // Reputation is independent of configuration revision, but every open Agent
    // face still needs the new monotonic count.
    emitAgentChanged(next)
    persist()
  },
  runProjectEffect(
    projectId: string,
    commissionId: string,
    subGoal: string,
    type: ProjectEffectType,
    target: string,
  ): ProjectEffectResult {
    requireAutomationFixture('project-effect')
    const monotonic = isProjectEffectMonotonic(type)
    const project = findProject(projectId) // seed + created (P8 shared Projects are guardable)
    const guarded = !monotonic && !!project?.guardianId
    const fulfil = (): ProjectEffectResult => {
      // Reach here only on a successful effect (the guarded path throws on conflict before
      // calling `fulfil`), so this is the single credit point for the D13 track record.
      self(this).recordContribution(commissionId)
      // Detective audit (D15/OQ7): the fulfilled Project effect on the cross-user channel. Owner-
      // pays attribution (D13) — stamped with the commission's AGENT owner (commissionOwnerTenant),
      // so a cross-tenant Contributor's effect on a shared Project lands in the agent owner's trail,
      // not the caller/backend tenant's.
      self(this).recordAudit({ channel: 'project-effect', commissionId, capability: type, target, outcome: 'fulfilled', tenantId: self(this).commissionOwnerTenant(commissionId) })
      return {
        projectId,
        commissionId,
        type,
        target,
        guarded,
        output: `${monotonic ? 'observed' : 'applied'} ${type} on '${target}'`,
      }
    }
    // Non-monotonic ⇒ serialize on the sub-goal reservation (a no-op for an unguarded
    // Project); monotonic ⇒ coordination-free (CALM).
    return monotonic ? fulfil() : self(this).guardSubGoalEffect(projectId, commissionId, subGoal, fulfil)
  },
  runAgentProxy(toAgentId: string, req: ProxyRequest): ProxyResult | undefined {
    requireAutomationFixture('proxy')
    const to = WORKER_AGENTS.get(toAgentId)
    if (!to) return undefined
    const reaches = req.capability.startsWith('connector.') || req.capability.startsWith('mcp.')
    const auth = agentAuthorityCeiling(to, resolveProvider(to.providerId))
    if (reaches && !authorityAdmits(auth, 'connectors', req.target)) {
      // Detective audit (D15): record the refused proxy too — a denied attempt is exactly
      // what a watcher wants to see (the actor is B, who declined under its own authority).
      self(this).recordAudit({ channel: 'proxy', actorAgentId: to.id, capability: req.capability, target: req.target, outcome: 'denied' })
      return { status: 'denied', actedBy: to.id, reason: `${to.label} may not reach '${req.target}'` }
    }
    self(this).recordAudit({ channel: 'proxy', actorAgentId: to.id, capability: req.capability, target: req.target, outcome: 'fulfilled' })
    return { status: 'fulfilled', actedBy: to.id, output: `${to.label} performed ${req.capability} on '${req.target}'` }
  },
  searchAll(tenantId: string, q?: string, page?: SearchPage): SearchResponse {
    const needle = (q ?? '').trim().toLowerCase()
    if (page?.type === 'artifactVersion' && (q ?? '').length > MAX_ARTIFACT_VERSION_SEARCH_QUERY_CHARS) {
      throw new ValidationError(`Artifact version search queries are limited to ${MAX_ARTIFACT_VERSION_SEARCH_QUERY_CHARS} characters.`)
    }
    if ((q ?? '').length > MAX_SEARCH_QUERY_CHARS) {
      throw new ValidationError(`Search queries are limited to ${MAX_SEARCH_QUERY_CHARS} characters.`)
    }
    if (!needle && !page) return { query: '', groups: [] }
    const hit = (...fields: (string | undefined)[]) => !!needle && fields.some((f) => f?.toLowerCase().includes(needle))
    const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
    const group = (type: SearchHit['type'], label: string, hits: SearchHit[]): SearchGroup[] => {
      if (page) return type === page.type
        ? [{ type, label, total: hits.length, hits: hits.slice(page.offset, page.offset + SEARCH_PAGE_SIZE) }]
        : []
      return hits.length ? [{ type, label, total: hits.length, hits: hits.slice(0, SEARCH_GROUP_CAP) }] : []
    }

    if (page?.type === 'artifactVersion') {
      const seedArtifacts = baseArtifacts()
      const rows: Array<{ row: ArtifactItem; knownBaseArtifact?: ArtifactItem }> = [
        ...kernelState.graph.extraArtifacts.map((row) => ({ row })),
        ...seedArtifacts.map((row) => ({ row, knownBaseArtifact: row })),
      ]
      const sources = rows.flatMap(({ row, knownBaseArtifact }) => {
        const artifact = projectArtifactMetadata(row, artifactMetadata.get(row.id))
        const body = retainedArtifactBody(row.id, knownBaseArtifact)
        if (!artifact || !body || !self(this).artifactOwnedBy(artifact, tenantId) || !historyBodyWithoutRevision(body)) return []
        return [{
          id: artifact.id,
          name: artifact.name,
          trashed: artifactIsTrashed(artifact.id),
          versions: artifactHistory.get(artifact.id) ?? [],
        }]
      })
      const historical = searchArtifactVersions(sources, q ?? '', page.offset)
      return { query: needle, page, groups: [historical] }
    }

    // 'Your projects' = seeds + created rows the caller owns; a FOREIGN shared row
    // (the Projects list's "Shared with you" band) surfaces via the directory group
    // below instead, so the two groups partition and nothing appears twice.
    const projects = self(this).listProjects(tenantId)
    // Org members retain their org's private read face even without owner acts;
    // foreign shared/granted rows carry no tenant stamp and form the other band.
    const ownProjects = projects.filter((p) => p.own !== false || p.tenantId !== undefined)
    const sharedProjects = projects.filter((p) => p.own === false && p.tenantId === undefined)
    const projectDir = self(this).projectDirectory(tenantId)
    const agentDir = self(this).agentDirectory(tenantId)
    const owners = [...new Set([...projectDir.map((p) => p.owner), ...agentDir.map((a) => a.owner)])]
    // Open work is findable exactly where its backlog is readable: on a project the
    // caller owns, or on any shared project (the project page's own wall).
    const openItems = [...openSubGoals, ...partnerWork.publishedThreads()].filter((o) => {
      const p = findProject(o.projectId)
      return o.status === 'open' && !!p && (p.shared === true || rowVisibleTo(p, tenantId))
    })

    // Search the exact current readable body, not the deliberately abbreviated
    // collection excerpt. Historical/Trash bodies keep their explicit owner-only
    // door above; names and compatibility aliases never resolve a body here.
    const artifacts = !page || page.type === 'artifact' ? self(this).listArtifacts(tenantId) : []
    const currentBodies = needle && artifacts.length ? self(this).artifactContent(tenantId) : {}
    const artifactHits = artifacts.flatMap((artifact): SearchHit[] => {
      const body = currentBodies[artifact.id]
      const bodyMatch = findArtifactBodySearchMatch(body, needle)
      const snippet = bodyMatch ? literalSearchSnippet(bodyMatch.text, needle) : undefined
      if (snippet === undefined && !hit(artifact.name, artifact.source, artifact.excerpt)) return []
      return [{
        type: 'artifact', id: artifact.id, title: artifact.name,
        subtitle: snippet ?? `${artifact.meta} · ${artifact.source}`,
        ...(bodyMatch && body ? { match: { revision: body.revision ?? 0, field: bodyMatch.field } } : {}),
      }]
    })

    // Global message search only applies to the conversation group. Avoid walking
    // every transcript at all when paging another category.
    const sessionHits: SearchHit[] = !page || page.type === 'session'
      ? SESSIONS
        .filter((s) => !s.scheduledRunOf && self(this).sessionVisibleToTenant(s, tenantId))
        .flatMap((s): SearchHit[] => {
          const messageMatch = needle ? firstConversationMessageMatch(s.messages ?? [], needle) : undefined
          if (messageMatch) return [{
            type: 'session', id: s.id, title: s.title, subtitle: messageMatch.snippet,
            match: { messageId: messageMatch.messageId, role: messageMatch.role },
          }]
          if (!hit(s.title, s.preview)) return []
          return [{ type: 'session', id: s.id, title: s.title, subtitle: s.preview }]
        })
      : []

    return {
      query: needle,
      ...(page ? { page } : {}),
      groups: [
        ...group('session', 'Sessions', sessionHits),
        ...group('project', 'Your projects', ownProjects
          .filter((p) => hit(p.name, p.description))
          .map((p): SearchHit => ({ type: 'project', id: p.id, title: p.name, subtitle: p.description }))),
        ...group('artifact', 'Artifacts', artifactHits),
        ...group('schedule', 'Scheduled', self(this).listSchedules(tenantId)
          .filter((s) => hit(s.name, s.subtitle, s.cadence))
          .map((s): SearchHit => ({ type: 'schedule', id: s.id, title: s.name, subtitle: s.subtitle }))),
        ...group('agent', 'Your agents', self(this).listAgents(tenantId)
          .filter((a) => hit(a.label, a.instructions))
          .map((a): SearchHit => ({ type: 'agent', id: a.id, title: a.label, subtitle: a.instructions }))),
        ...group('prompt', 'Prompts', self(this).listSystemPrompts(tenantId)
          .filter((p) => hit(p.label, p.body))
          .map((p): SearchHit => ({ type: 'prompt', id: p.id, title: p.label, subtitle: `Authored for ${p.targetFamily}` }))),
        ...group('model', 'Models', self(this).listProviders(tenantId)
          .filter((p) => hit(p.label))
          .map((p): SearchHit => ({ type: 'model', id: p.id, title: p.label, subtitle: p.kind === 'session' ? 'Delegated session provider' : 'Model endpoint' }))),
        ...group('context', 'Contexts', self(this).savedContexts(tenantId).contexts
          .filter((c) => hit(c.label, c.detail))
          .map((c): SearchHit => ({ type: 'context', id: c.id, title: c.label, subtitle: c.detail }))),
        ...group('bridge', 'Bridges', self(this).listBridges(tenantId)
          .filter((b) => hit(b.label, b.host, ...b.offerings.map((o) => o.label)))
          .map((b): SearchHit => ({ type: 'bridge', id: b.id, title: b.label, subtitle: `${b.host} · ${b.status}` }))),
        ...group('owner', 'Workspaces', owners
          .filter((n) => hit(n))
          .map((n): SearchHit => ({
            type: 'owner',
            id: n,
            title: n,
            subtitle: `${count(projectDir.filter((p) => p.owner === n).length, 'shared project')} · ${count(agentDir.filter((a) => a.owner === n).length, 'published agent')}`,
          }))),
        ...group('sharedProject', 'Shared projects', sharedProjects
          .filter((p) => hit(p.name, p.description))
          .map((p): SearchHit => ({ type: 'sharedProject', id: p.id, title: p.name, subtitle: `Shared by ${p.ownerName} · ${p.description}` }))),
        ...group('publishedAgent', 'Published agents', agentDir
          .filter((a) => !a.own && hit(a.label, a.instructions))
          .map((a): SearchHit => ({ type: 'publishedAgent', id: a.id, title: a.label, subtitle: `Published by ${a.owner} · ${a.instructions}`, ref: a.owner }))),
        ...group('openWork', 'Open work', openItems
          .filter((o) => hit(o.subGoal, o.note, o.target))
          .map((o): SearchHit => ({
            type: 'openWork',
            id: o.id,
            title: o.subGoal,
            subtitle: `${findProject(o.projectId)?.name ?? ''} · ${o.type === 'task' ? o.target : 'needs ' + o.type}`,
            ref: o.projectId,
          }))),
      ],
    }
  },
  listSchedules(tenantId?: string): ScheduledTask[] {
    if (!tenantId) return schedules
    // Viewer-relative ownership rides the projection (never stored): a grant
    // widens the READ below, so "visible" and "owned" are no longer the same
    // question for a routine, and the UI must be told which one it has.
    return schedules
      .filter((t) => self(this).scheduleVisibleToTenant(t, tenantId))
      .map((t) => ({ ...t, revision: t.revision ?? 0, own: self(this).scheduleOwnedBy(t, tenantId) }))
  },
  scheduleVisibleToTenant(task: ScheduledTask, tenantId: string): boolean {
    return rowVisibleTo(task, tenantId) || self(this).grantedTier({ kind: 'schedule', id: task.id }, tenantId) !== undefined
  },
  scheduleOwnedBy(task: ScheduledTask, tenantId: string): boolean {
    return ownsGrantSubject(task, tenantId)
  },
  routineMcpReview(id: string, viewerTenant: string, actorUserId?: string): RoutineMcpReview | undefined {
    const task = schedules.find(task => task.id === id)
    if (!task) return undefined
    const owner = task.tenantId ?? defaultTenantId()
    if (!tenantWritesAs(viewerTenant, owner)) return undefined
    const facts = routineMcpFacts(task)
    const storedPolicy = routineMcpRegistry.policy(owner, id)
    const policy = storedPolicy?.policy ?? { version: 1 as const, revision: 0, approval: null }
    const actor = activeMcpActor(owner, actorUserId)
    const grantOwner = routineMcpPermissionOwner(storedPolicy)
    const agent = WORKER_AGENTS.get(task.agentId ?? DEFAULT_AGENT.id)
    const provider = exactProviderById(task.providerId ?? agent?.providerId ?? DEFAULT_PROVIDER.id, owner)
    const authority = selectedAgentAuthority(agent, provider, owner)
    const toolsFor = (person?: string) => self(this).mcpConnections(owner, person)
      .filter(connection => connection.status === 'connected' && connection.execution === 'approval-required' &&
        (connection.transport !== 'stdio' || mcpRuntimeCapabilities().localProcesses === true) &&
        (authorityAdmits(authority, 'connectors', connection.id) || authorityAdmits(authority, 'connectors', connection.label)))
      .flatMap(connection => connection.tools.filter(tool => connection.executableTools?.includes(tool.name))
        .map(tool => ({ connectionId: connection.id, connectionRevision: connection.revision, connectionLabel: connection.label,
          schemaHash: mcpToolSchemaHash(tool), tool, ...(connection.transport === 'stdio' ? { transport: 'stdio' as const } : {}) })))
    const tools = toolsFor(actor)
    // Availability is a fact about the saved grant, not whoever is viewing it.
    // The other person's catalog is used only internally, never projected.
    const grantTools = grantOwner !== undefined && grantOwner !== actor ? toolsFor(grantOwner) : tools
    const approval = policy.approval
    const active = !!approval && approval.definitionRevision === (task.revision ?? 0) && approval.reviewHash === facts.reviewHash &&
      (grantOwner === undefined || activeMcpActor(owner, grantOwner) === grantOwner) &&
      Date.now() >= approval.approvedAt && Date.now() < approval.expiresAt && approval.tools.every(selected => grantTools.some(tool =>
        tool.connectionId === selected.connectionId && tool.connectionRevision === selected.connectionRevision &&
        tool.tool.name === selected.toolName && tool.schemaHash === selected.schemaHash))
    const otherPerson = !!approval && grantOwner !== undefined && grantOwner !== actor
    return { routineId: id, definitionRevision: task.revision ?? 0, ...facts,
      policy: otherPerson ? { ...policy, approval: null } : policy, active: !otherPerson && active, tools,
      ...(otherPerson ? { otherPersonApproval: { active } } : {}),
      runs: task.runs.flatMap(run => {
        const ledger = routineMcpRegistry.run(owner, id, run.id)
        return ledger && (routineMcpPermissionOwner(ledger.permission) === undefined || routineMcpPermissionOwner(ledger.permission) === actor)
          ? [{ runId: run.id, status: run.status, phase: ledger.phase, calls: ledger.calls.map(publicRoutineMcpReceipt) }] : []
      }) }
  },
  routineMcpRunMayRetry(taskId: string, runId: string): boolean {
    const task = schedules.find(task => task.id === taskId)
    if (!task) return false
    const ledger = routineMcpRegistry.run(task.tenantId ?? defaultTenantId(), taskId, runId)
    return !ledger || (ledger.phase === 'active' && ledger.calls.length === 0)
  },
  recentRuns(tenantId?: string): RunSessionEntry[] {
    return recentEntries(tenantId ? self(this).listSchedules(tenantId) : schedules).map(({ task, run }) => ({
      task,
      run,
      session: ensureRunSession(task, run, { quiet: true }),
    }))
  },
  runSchedule(id: string, options?: { scheduledFor?: number; startedAt?: number; manualRunId?: string }): ScheduledRun | undefined {
    return commitMutationBatch(() => {
      const task = schedules.find((t) => t.id === id)
      if (!task) return undefined
      if (options?.manualRunId !== undefined) {
        const represented = task.runs.find((run) => run.id === options.manualRunId)
        if (represented) return represented
      }
      if (options?.scheduledFor !== undefined) {
        const represented = task.runs.find((r) => r.scheduledFor === options.scheduledFor)
        if (represented) return represented
      }
      // No overlapping runs of the same routine: a durable retry owns the routine
      // until it settles, so a scheduler tick or Run now returns that row.
      const inFlight = task.runs.find((r) => r.status === 'running')
      if (inFlight) return inFlight
      const startedAt = options?.startedAt ?? Date.now()
      let binding: ScheduleBindingChoice
      let standing: NonNullable<ReturnType<typeof parseScheduleStanding>>
      try {
        binding = scheduleBindingChoice(task)
        const rawArtifact = kernelState.graph.scheduleArtifact[task.id]
        const artifact = rawArtifact === undefined ? null : parseScheduledArtifactSpec(rawArtifact)
        if (artifact === undefined) throw new ValidationError('The routine’s standing approvals are invalid. Update them before starting a run.')
        const parsed = parseScheduleStanding({ artifact, tools: kernelState.graph.scheduleExtraTools[task.id] ?? [] })
        if (!parsed) throw new ValidationError('The routine’s standing approvals are invalid. Update them before starting a run.')
        standing = parsed
      } catch (error) {
        // A saved binding can disappear between cadence fires. Represent that
        // occurrence without invoking a worker, then pause for explicit repair.
        // Manual requests still receive ordinary validation errors; unexpected
        // faults and persistence failures must escape, never become run history.
        if (options?.scheduledFor === undefined || !(error instanceof ValidationError)) throw error
        const refused: ScheduledRun = {
          id: `run-live-${(kernelState.seq.run += 1)}`, status: 'running', duration: '—', reachedStep: 0,
          summary: 'Not started', at: startedAt, scheduledFor: options.scheduledFor, attempts: 0,
        }
        task.runs = [refused, ...task.runs]
        retireOldRuns(task)
        pauseRoutineForReview(task, 'Paused — review configuration')
        // The common terminal funnel owns recap, notification and events. Its
        // intermediate running row is never published outside this atomic batch.
        return self(this).failScheduleRun(task.id, refused.id, 'execution_error',
          `This Routine was paused before any model or tool work. ${error.message} Review its configuration, then enable it again.`, startedAt)
      }
      const run: ScheduledRun = {
        id: options?.manualRunId ?? `run-live-${(kernelState.seq.run += 1)}`,
        status: 'running',
        duration: '—',
        reachedStep: 0,
        summary: options?.scheduledFor === undefined ? 'Queued on demand…' : 'Queued on schedule…',
        at: startedAt,
        attempts: 0,
        maxAttempts: Math.max(1, Math.min(8, nonNegativeIntEnv(process.env.ROUTINE_MAX_ATTEMPTS, 3))),
        nextAttemptAt: startedAt,
        execution: {
          definitionRevision: task.revision ?? 0,
          trigger: task.trigger,
          prompt: task.prompt,
          steps: structuredClone(task.steps),
          delivery: structuredClone(task.delivery),
          standing,
          agentId: binding.agent.id,
          providerId: binding.provider.id,
          ...(binding.modelId ? { modelId: binding.modelId } : {}),
          ...(binding.effort ? { effort: binding.effort } : {}),
        },
        ...(options?.scheduledFor === undefined ? {} : { scheduledFor: options.scheduledFor }),
      }
      task.runs = [run, ...task.runs]
      const permission = routineMcpRegistry.policy(task.tenantId ?? defaultTenantId(), task.id)
      // Capture once, even if it later expires or is revoked. A late approval
      // must never be inherited by a job queued without one.
      if (permission?.policy.approval) routineMcpRegistry.queue(permission, run.id)
      // Bounded history (the scheduler runs forever): past the cap the oldest run
      // retires together with its session row.
      retireOldRuns(task)
      // The run's conversation opens the moment the job is durable — the worker's
      // final model reply or failure recap lands in this same persisted thread.
      const session = ensureRunSession(task, run)
      emit({ type: 'run.started', taskId: task.id, taskName: task.name, sessionId: session.id, run })
      persist()
      // Microtasks run after this batch commits, so model I/O cannot race ahead
      // of the durable job or its ambient start event.
      queueMicrotask(() => kernelState.scheduleExecutor?.(task.id, run.id))
      return run
    })
  },
  pendingScheduleRuns(): Array<{ taskId: string; runId: string; nextAttemptAt: number }> {
    return schedules.flatMap((task) => task.runs
      .filter((run) => run.status === 'running' && run.maxAttempts !== undefined)
      .map((run) => ({ taskId: task.id, runId: run.id, nextAttemptAt: run.nextAttemptAt ?? Date.now() })))
  },
  stopScheduleRun(taskId: string, runId: string, actorTenantId: string, finishedAt = Date.now()): ScheduledRun | undefined {
    const stopped = commitMutationBatch(() => {
      const task = schedules.find(candidate => candidate.id === taskId)
      if (!actorTenantId || !task || !self(this).scheduleOwnedBy(task, actorTenantId)) return undefined
      const run = task.runs.find(candidate => candidate.id === runId)
      if (!run || run.status !== 'running') return run
      const ledger = routineMcpRegistry.run(task.tenantId ?? defaultTenantId(), taskId, runId)
      const needsReview = ledger?.calls.some(call => call.status === 'pending' || routineMcpReceiptNeedsReview(call)) === true
      if (ledger && ledger.phase !== 'interrupted') routineMcpRegistry.setRun({ ...interruptRoutineMcpRun(ledger, finishedAt), phase: 'interrupted' })
      if (needsReview) pauseRoutineMcp(task)
      run.status = 'cancelled'
      run.duration = `${Math.max(0, Math.ceil((finishedAt - run.at) / 1000))}s`
      run.summary = 'Stopped by request'
      run.detail = needsReview
        ? 'Stopped by request. External MCP work may already have taken effect. This Routine is paused. Review its call receipts before enabling it and renewing permission.'
        : 'Stopped by request. No further output will be published for this run. Stopping does not undo external actions or change the Routine’s schedule.'
      delete run.nextAttemptAt
      delete run.failureCode
      task.lastStatus = 'cancelled'
      const session = ensureRunSession(task, run)
      settleRunSession(task, run)
      emit({ type: 'run.finished', taskId: task.id, taskName: task.name, sessionId: session.id, run })
      persist()
      return run
    })
    // This is outside the commit boundary: no interruption can precede durable
    // terminal state, even if abort listeners settle private call receipts.
    if (stopped?.status === 'cancelled') kernelState.scheduleRunCanceller?.(taskId, runId)
    return stopped
  },
  routineExecutionContext(taskId: string, runId: string): RoutineExecutionContext | undefined {
    const task = schedules.find((candidate) => candidate.id === taskId)
    const run = task?.runs.find((candidate) => candidate.id === runId)
    if (!task || !run || run.status !== 'running') return undefined
    let executionTask = taskForRun(task, run)
    const tenantId = task.tenantId ?? defaultTenantId()
    const visibleAgents = self(this).listAgents(tenantId)
    const agent = visibleAgents.find((candidate) => candidate.id === executionTask.agentId) ??
      (executionTask.agentId === undefined ? DEFAULT_AGENT : undefined)
    if (!agent) {
      return {
        task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
        agent: DEFAULT_AGENT, provider: DEFAULT_PROVIDER, providerConfig: DEFAULT_PROVIDER_CONFIG,
        contexts: [], approvedContextIds: new Set(),
        blocked: { code: 'authority_denied', detail: `The routine's bound Agent '${executionTask.agentId}' is unavailable in this workspace.` },
      }
    }
    const providerId = executionTask.providerId ?? agent.providerId ?? DEFAULT_PROVIDER.id
    const provider = self(this).listProviders(tenantId).find((candidate) => candidate.id === providerId)
    if (!provider || provider.kind === 'session') {
      return {
        task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
        agent, provider: provider ?? DEFAULT_PROVIDER, providerConfig: self(this).providerExecutionConfig(providerId),
        contexts: [], approvedContextIds: new Set(),
        blocked: {
          code: 'model_unavailable',
          detail: provider?.kind === 'session'
            ? 'Session providers cannot answer unattended routine runs; choose an endpoint provider.'
            : `The routine's endpoint provider '${providerId}' is unavailable in this workspace.`,
        },
      }
    }
    const providerConfig = self(this).providerExecutionConfig(provider.id)
    const legacyModel = provider.models?.find((candidate) => executionTask.model.includes(candidate.label))?.id
    const modelId = executionTask.modelId ?? legacyModel ?? resolvedModelId(providerConfig)
    // Inherited catalog-less routing keeps its existing meaning. An explicitly
    // frozen choice, however, must still be selectable after connection changes.
    if (modelId && (provider.models?.length || executionTask.modelId) &&
      !providerModelChoices(provider).some((candidate) => candidate.id === modelId)) {
      return {
        task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
        agent, provider, providerConfig, modelId, contexts: [], approvedContextIds: new Set(),
        blocked: { code: 'model_unavailable', detail: `Provider '${provider.label}' no longer offers model '${modelId}'.` },
      }
    }
    if (endpointExecution(providerConfig) === 'unconfigured') {
      return {
        task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
        agent, provider, providerConfig, modelId, contexts: [], approvedContextIds: new Set(),
        blocked: { code: 'model_unavailable', detail: `Provider '${provider.label}' is not configured for execution.` },
      }
    }

    try {
      const effort = scheduleEffort(provider, modelId, executionTask.effort)
      if (effort !== executionTask.effort) executionTask = { ...executionTask, effort }
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      return {
        task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
        agent, provider, providerConfig, modelId, contexts: [], approvedContextIds: new Set(),
        blocked: { code: 'model_unavailable', detail: error.message },
      }
    }

    const standingFailure = scheduleStandingFailure(task.id, run.execution?.standing, kernelState.graph) ??
      scheduleArtifactFormatFailure(task, run.execution?.standing?.artifact)
    if (standingFailure) {
      return {
        task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
        agent, provider, providerConfig, modelId, contexts: [], approvedContextIds: new Set(),
        blocked: { code: 'authority_denied', detail: standingFailure },
      }
    }
    const referenced = [
      ...[...executionTask.steps.map((step) => step.tool), executionTask.delivery.tool].map((tool) => ({ tool, exactId: false })),
      ...(run.execution?.standing?.tools ?? []).map((tool) => ({ tool, exactId: true })),
    ].filter(({ tool }) => tool.tone === 'connector' || tool.tone === 'mcp')
    const contexts: SessionContext[] = []
    const permission = routineMcpRegistry.run(tenantId, taskId, runId)
    const permissionOwner = routineMcpPermissionOwner(permission?.permission)
    const missing: string[] = []
    const denied: string[] = []
    const effectiveAuthority = selectedAgentAuthority(agent, provider, tenantId)
    for (const { tool, exactId } of referenced) {
      const compatible = self(this).savedContexts(tenantId, permissionOwner).contexts.filter((context) =>
        tool.tone === 'mcp' ? context.kind === 'mcp' : context.kind === 'connector')
      // Authored legacy workflow rows retain their historical label lookup;
      // a frozen standing grant is always an exact identity, never a label.
      const saved = compatible.find((context) => context.id === tool.id) ??
        (exactId ? undefined : compatible.find((context) => context.label.toLowerCase() === tool.label.toLowerCase()))
      if (!saved || saved.status !== 'connected') {
        missing.push(tool.label)
        continue
      }
      if (contexts.some((context) => context.id === saved.id)) continue
      if (isExternalMcpId(saved.id) && !permission?.permission.policy.approval?.tools.some(tool => tool.connectionId === saved.id)) {
        denied.push(`${saved.label} (explicit Routine MCP permission required)`)
        continue
      }
      if (!authorityAdmits(effectiveAuthority, 'connectors', saved.id) &&
          !authorityAdmits(effectiveAuthority, 'connectors', saved.label)) {
        denied.push(saved.label)
        continue
      }
      contexts.push({
        id: saved.id,
        type: saved.kind === 'mcp' ? 'mcp' : 'connector',
        label: saved.label,
        scope: saved.detail || '*',
      })
    }
    const approvedContextIds = new Set(contexts.map((context) => context.id))
    const review = permission ? self(this).routineMcpReview(taskId, tenantId, permissionOwner) : undefined
    const externalMcpConnections: McpConnectionView[] = []
    let mcpBlocked = false
    if (permission) {
      mcpBlocked = !review?.active || review.policy.revision !== permission.permission.policy.revision ||
        permission.phase !== 'active' || permission.calls.some(routineMcpReceiptNeedsReview)
      for (const selected of permission.permission.policy.approval!.tools) {
        const connection = self(this).mcpConnection(selected.connectionId, tenantId, permissionOwner)
        if (!connection || !review?.tools.some(tool => tool.connectionId === selected.connectionId &&
          tool.connectionRevision === selected.connectionRevision && tool.tool.name === selected.toolName && tool.schemaHash === selected.schemaHash)) {
          mcpBlocked = true
          continue
        }
        if (!externalMcpConnections.some(row => row.id === connection.id)) {
          externalMcpConnections.push(connection)
          if (!contexts.some(context => context.id === connection.id)) contexts.push({ id: connection.id, type: 'mcp', label: connection.label, scope: 'Explicit Routine MCP permission' })
        }
      }
    }
    // After uncertainty, neither a new cadence nor Run now may quietly omit
    // the suspended tools and restart the same work. Fresh review is required.
    const unresolved = routineMcpRegistry.snapshot().runs.some(ledger => ledger.permission.tenantId === tenantId &&
      ledger.permission.routineId === taskId && ledger.calls.some(routineMcpReceiptNeedsReview) &&
      (!review?.active || review.policy.revision <= ledger.permission.policy.revision))
    const blocked = denied.length > 0
      ? { code: 'authority_denied' as const, detail: `The bound Agent is not allowed to use ${denied.join(', ')}.` }
      : missing.length > 0
        ? { code: 'context_unavailable' as const, detail: `Connect ${missing.join(', ')} before this routine can run.` }
        : mcpBlocked || unresolved
          ? { code: 'authority_denied' as const, detail: 'Review and renew this Routine’s external MCP permission before running it. Its definition, destination, sharing, tool binding or prior call outcome changed.' }
          : undefined
    return {
      task: executionTask, run, sessionId: runSessionId(task.id, run.id), tenantId,
      agent, provider, providerConfig, modelId, contexts, approvedContextIds,
      ...(permission ? { externalMcpConnections, routineMcp: {
        tools: permission.permission.policy.approval!.tools.map(tool =>
          permission.permission.localAuthority?.connectionIds.includes(tool.connectionId)
            ? { ...tool, transport: 'stdio' as const } : tool),
        ...(permission.permission.policy.approval!.localPrograms === true &&
          permission.permission.localAuthority?.connectionIds.length && mcpRuntimeCapabilities().localProcesses === true
          ? { localPrograms: true as const } : {}),
        execute: (call: McpBoundToolCall, key: string, signal?: AbortSignal) => self(this).executeRoutineMcpCall(taskId, runId, call, key, signal),
      } } : {}),
      ...(blocked ? { blocked } : {}),
    }
  },
  markScheduleRunAttempt(taskId: string, runId: string, attempt: number, at = Date.now()): ScheduledRun | undefined {
    return commitMutationBatch(() => {
      const task = schedules.find((candidate) => candidate.id === taskId)
      const run = task?.runs.find((candidate) => candidate.id === runId)
      if (!task || !run || run.status !== 'running') return undefined
      run.attempts = attempt
      run.nextAttemptAt = at
      run.summary = `Running attempt ${attempt} of ${run.maxAttempts ?? attempt}…`
      emit({ type: 'run.progress', taskId, runId, reachedStep: run.reachedStep, status: 'running' })
      persist()
      return run
    })
  },
  deferScheduleRun(taskId: string, runId: string, nextAttemptAt: number, detail: string): ScheduledRun | undefined {
    return commitMutationBatch(() => {
      const task = schedules.find((candidate) => candidate.id === taskId)
      const run = task?.runs.find((candidate) => candidate.id === runId)
      if (!task || !run || run.status !== 'running') return undefined
      if (!self(this).routineMcpRunMayRetry(taskId, runId)) return self(this).failScheduleRun(taskId, runId, 'execution_error',
        'External MCP work was already attempted. This model prompt cannot be retried automatically.')
      run.nextAttemptAt = nextAttemptAt
      run.summary = `Retrying after attempt ${run.attempts ?? 0}…`
      run.detail = detail
      emit({ type: 'schedule.changed', taskId, tenantId: task.tenantId })
      persist()
      return run
    })
  },
  completeScheduleRun(
    taskId: string,
    runId: string,
    message: Message,
    provenance: { agentId: string; providerId: string; modelId?: string },
    finishedAt = Date.now(),
    structuredOutput?: unknown,
  ): ScheduledRun | undefined {
    return commitMutationBatch(() => {
      const task = schedules.find((candidate) => candidate.id === taskId)
      const run = task?.runs.find((candidate) => candidate.id === runId)
      if (!task || !run || run.status !== 'running') return undefined
      const ledger = routineMcpRegistry.run(task.tenantId ?? defaultTenantId(), taskId, runId)
      if (ledger) {
        const review = self(this).routineMcpReview(taskId, task.tenantId ?? defaultTenantId(), routineMcpPermissionOwner(ledger.permission))
        if (!review?.active || review.policy.revision !== ledger.permission.policy.revision) return self(this).failScheduleRun(taskId, runId,
          'authority_denied', 'External MCP permission or destination sharing changed during this run. Its private call receipts are retained; no output was published.')
      }
      if (ledger?.calls.some(call => call.status !== 'done')) return self(this).failScheduleRun(taskId, runId, 'execution_error',
        'An external MCP attempt did not complete successfully. Review the private call receipts; no automatic retry was made.')
      const standingFailure = scheduleStandingFailure(task.id, run.execution?.standing, kernelState.graph) ??
        scheduleArtifactFormatFailure(task, run.execution?.standing?.artifact)
      if (standingFailure) return self(this).failScheduleRun(taskId, runId, 'authority_denied', standingFailure, finishedAt)
      const spec = run.execution?.standing?.artifact
      const authored = spec ? authoredArtifact(spec.name, spec.kind, spec.kind === 'doc' ? message.content : structuredOutput) : undefined
      if (spec && !authored) {
        return self(this).failScheduleRun(taskId, runId, 'execution_error',
          spec.kind === 'doc'
            ? 'The routine returned no document text. Its saved artifact was not changed.'
            : 'The routine did not return valid structured content in the approved format. Its saved artifact was not changed.', finishedAt)
      }
      run.status = 'ok'
      run.reachedStep = taskForRun(task, run).steps.length
      run.duration = `${Math.max(0, Math.ceil((finishedAt - run.at) / 1000))}s`
      run.summary = `${run.scheduledFor === undefined ? 'Completed on demand' : 'Completed on schedule'} — open the run result`
      run.detail = message.content
      delete run.nextAttemptAt
      delete run.failureCode
      task.lastStatus = 'ok'
      const session = ensureRunSession(task, run)
      // The provider's message id is not a durable idempotency key. Run sessions
      // already reserve `m2` for their primary result, so stamp the actual model
      // reply onto that key; boot-time materialization will then never append a
      // second synthesized recap after restart.
      const stamped: Message = { ...message, id: RUN_RECAP_MESSAGE_ID, ...provenance }
      applyMessage(session, stamped, finishedAt)
      if (spec && authored) applyStandingEffects(task, session.id, spec, authored, finishedAt)
      emit({ type: 'session.updated', session })
      emit({ type: 'run.finished', taskId: task.id, taskName: task.name, sessionId: session.id, run })
      persist()
      return run
    })
  },
  failScheduleRun(
    taskId: string,
    runId: string,
    code: NonNullable<ScheduledRun['failureCode']>,
    detail: string,
    finishedAt = Date.now(),
  ): ScheduledRun | undefined {
    return commitMutationBatch(() => {
      const task = schedules.find((candidate) => candidate.id === taskId)
      const run = task?.runs.find((candidate) => candidate.id === runId)
      if (!task || !run || run.status !== 'running') return undefined
      const ledger = routineMcpRegistry.run(task.tenantId ?? defaultTenantId(), taskId, runId)
      if (ledger?.calls.some(call => call.status === 'pending' || routineMcpReceiptNeedsReview(call))) {
        if (ledger.phase !== 'interrupted') routineMcpRegistry.setRun(interruptRoutineMcpRun(ledger, finishedAt))
        pauseRoutineMcp(task)
        detail = 'External MCP work may already have taken effect. This Routine is paused. Review its call receipts before enabling it and renewing permission.'
      }
      run.status = 'failed'
      run.duration = `${Math.max(0, Math.ceil((finishedAt - run.at) / 1000))}s`
      run.summary = `Failed after ${run.attempts ?? 0} attempt${run.attempts === 1 ? '' : 's'}`
      run.detail = detail
      run.failureCode = code
      delete run.nextAttemptAt
      task.lastStatus = 'failed'
      const session = ensureRunSession(task, run)
      settleRunSession(task, run)
      if (task.notifyOnFailure !== false) {
        const agentId = run.execution?.agentId ?? task.agentId
        const agent = agentId ? WORKER_AGENTS.get(agentId) : DEFAULT_AGENT
        appendNotification(task.tenantId ?? defaultTenantId(), {
          kind: 'schedule.failed',
          actor: agent?.label ?? 'Routine runner',
          scheduleId: task.id,
          scheduleName: task.name,
          runId: run.id,
        })
      }
      emit({ type: 'run.finished', taskId: task.id, taskName: task.name, sessionId: session.id, run })
      persist()
      return run
    })
  },
  recordSkippedScheduleFire(id: string, scheduledFor: number, at = Date.now()): ScheduledRun | undefined {
    const task = schedules.find((t) => t.id === id)
    if (!task) return undefined
    const represented = task.runs.find((run) => run.scheduledFor === scheduledFor)
    if (represented) return represented
    const run: ScheduledRun = {
      id: `run-live-${(kernelState.seq.run += 1)}`,
      status: 'skipped',
      duration: '0s',
      reachedStep: 0,
      summary: 'Missed while the app was offline — skipped by policy',
      detail: 'This routine is set to skip missed runs. Its next future occurrence remains scheduled.',
      at,
      scheduledFor,
    }
    task.runs = [run, ...task.runs]
    retireOldRuns(task)
    const session = ensureRunSession(task, run)
    settleRunSession(task, run)
    emit({ type: 'run.finished', taskId: task.id, taskName: task.name, sessionId: session.id, run })
    persist()
    return run
  },
  setScheduleNextFire(id: string, nextFireAt: number, now = Date.now()): ScheduledTask | undefined {
    const task = schedules.find((t) => t.id === id)
    if (!task) return undefined
    const timing = scheduleTiming(task.cadence, task.timezone, now)
    if (timing.nextFireAt !== nextFireAt) {
      throw new ValidationError('The scheduler cursor must be the next cadence occurrence.')
    }
    task.nextFireAt = nextFireAt
    task.next = timing.next
    task.trigger = timing.trigger
    emit({ type: 'schedule.changed', taskId: task.id, tenantId: task.tenantId })
    persist()
    return task
  },
  setScheduleEnabled(id: string, enabled?: boolean): ScheduledTask | undefined {
    const task = schedules.find((t) => t.id === id)
    if (!task) return undefined
    return self(this).updateSchedule(id, { enabled: enabled ?? !task.enabled })
  },
  updateSchedule(
    id: string,
    patch: SchedulePatch,
    expectedRevision?: number,
  ): ScheduledTask | undefined {
    const task = schedules.find((t) => t.id === id)
    if (!task) return undefined
    const currentRevision = task.revision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This routine changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (patch.missedFirePolicy !== undefined && patch.missedFirePolicy !== 'skip' && patch.missedFirePolicy !== 'catch-up-once') {
      throw new ValidationError(`Unknown missed-fire policy '${patch.missedFirePolicy}'.`)
    }
    const prospectiveCadence = patch.cadence ?? task.cadence
    const prospectiveTimezone = patch.timezone ?? task.timezone
    const timingChanged = patch.cadence !== undefined || patch.timezone !== undefined
    const enabling = patch.enabled === true && !task.enabled
    const willBeEnabled = patch.enabled ?? task.enabled
    const now = Date.now()
    // Validate timing edits even while paused. A newly enabled or currently
    // enabled changed routine also receives its first future durable cursor.
    const validatedTiming = timingChanged ? scheduleTiming(prospectiveCadence, prospectiveTimezone, now) : undefined
    const nextTiming = willBeEnabled && (timingChanged || enabling || !Number.isFinite(task.nextFireAt))
      ? validatedTiming ?? scheduleTiming(prospectiveCadence, prospectiveTimezone, now)
      : undefined
    const bindingChanged =
      patch.agentId !== undefined || patch.providerId !== undefined || patch.modelId !== undefined ||
      patch.effort !== undefined || patch.model !== undefined
    const binding = bindingChanged || enabling
      ? scheduleBindingChoice(task, patch)
      : undefined
    if (patch.enabled !== undefined) task.enabled = patch.enabled
    if (patch.name !== undefined) {
      task.name = patch.name
      // The runs' sessions carry the routine's name (title + initiator stamp) —
      // sync them so the run threads can't drift from a renamed routine (UI-12:
      // no stale mirror of a live source). Quietly: one rename must not emit a
      // full-payload session.updated per run (a routine can hold RUN_HISTORY_CAP
      // of them — that would flood the event-log ring and fan out N refetches);
      // the schedule.changed below is the one broadcast, and the run rows aren't
      // in the sessions list, so nothing reads them except a by-id open — which
      // re-reads on select.
      for (const s of SESSIONS) {
        if (s.scheduledRunOf?.taskId !== task.id) continue
        s.title = patch.name
        s.scheduledRunOf = { ...s.scheduledRunOf, taskName: patch.name }
        s.metadataRevision = (s.metadataRevision ?? 0) + 1
      }
    }
    if (patch.prompt !== undefined) task.prompt = patch.prompt
    if (patch.cadence !== undefined) {
      task.cadence = patch.cadence
      // Cadence is authored; the WHEN sentence is its projection. A proposal
      // that changes only recurrence must not leave the workflow saying the old time.
      task.trigger = validatedTiming!.trigger
    }
    if (patch.timezone !== undefined) task.timezone = patch.timezone
    if (patch.missedFirePolicy !== undefined) task.missedFirePolicy = patch.missedFirePolicy
    if (binding) {
      task.agentId = binding.agent.id
      task.providerId = binding.provider.id
      if (binding.modelId) task.modelId = binding.modelId
      else delete task.modelId
      if (binding.effort) task.effort = binding.effort
      else delete task.effort
      task.model = binding.label
    }
    if (patch.notifyOnFailure !== undefined) task.notifyOnFailure = patch.notifyOnFailure
    if (patch.delivery !== undefined) task.delivery = patch.delivery
    if (patch.steps !== undefined) task.steps = patch.steps
    if (!task.enabled) {
      delete task.nextFireAt
    } else if (nextTiming) {
      task.nextFireAt = nextTiming.nextFireAt
      task.next = nextTiming.next
    }
    task.revision = currentRevision + 1
    emit({ type: 'schedule.changed', taskId: task.id, tenantId: task.tenantId })
    persist()
    return task
  },
  addSchedule(seed: Omit<ScheduledTask, 'id'>, logicalId?: string, callerTenant?: string): ScheduledTask {
    if (callerTenant !== undefined && seed.tenantId !== undefined && seed.tenantId !== callerTenant) {
      const resolved = resolveWritableOwnerTenant(callerTenant, seed.tenantId)
      if (resolved.kind === 'not_found') throw new NotFoundError('No such schedule owner.')
      if (resolved.kind === 'forbidden') {
        throw new ValidationError('Only an organization owner or admin may create schedules in this organization.')
      }
    }
    if (logicalId) {
      const ownerTenant = seed.tenantId ?? callerTenant ?? defaultTenantId()
      const represented = schedules.find((task) =>
        task.id === logicalId && (task.tenantId ?? defaultTenantId()) === ownerTenant)
      if (represented) {
        return callerTenant !== undefined
          ? { ...represented, revision: represented.revision ?? 0, own: self(this).scheduleOwnedBy(represented, callerTenant) }
          : represented
      }
    }
    const timing = scheduleTiming(seed.cadence, seed.timezone, Date.now())
    const binding = scheduleBindingChoice(seed, {}, callerTenant)
    const task: ScheduledTask = {
      ...seed,
      id: logicalId ?? `s-new-${(kernelState.seq.schedule += 1)}`,
      revision: 0,
      agentId: binding.agent.id,
      providerId: binding.provider.id,
      model: binding.label,
      ...(binding.modelId ? { modelId: binding.modelId } : {}),
      ...(binding.effort ? { effort: binding.effort } : {}),
    }
    if (binding.effort === undefined) delete task.effort
    task.trigger = timing.trigger
    if (task.enabled) {
      task.nextFireAt = timing.nextFireAt
      task.next = timing.next
    } else {
      delete task.nextFireAt
    }
    schedules.unshift(task)
    retireOldRuns(task)
    for (const run of task.runs) {
      ensureRunSession(task, run, { quiet: true })
      settleRunSession(task, run, { quiet: true })
    }
    emit({ type: 'schedule.changed', taskId: task.id, tenantId: task.tenantId })
    persist()
    return callerTenant !== undefined
      ? { ...task, revision: task.revision ?? 0, own: self(this).scheduleOwnedBy(task, callerTenant) }
      : task
  },
  removeSchedule(id: string, expectedRevision?: number): boolean {
    const i = schedules.findIndex((t) => t.id === id)
    if (i < 0) return false
    if (routineMcpRegistry.snapshot().runs.some(run => run.permission.routineId === id && run.calls.some(call => call.status === 'pending'))) {
      throw new ConflictError('An external MCP call is still pending. Wait for its receipt before removing this Routine.')
    }
    const currentRevision = schedules[i]!.revision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This routine changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    return commitMutationBatch(() => {
      routineMcpRegistry.removeRoutine(schedules[i]!.tenantId ?? defaultTenantId(), id)
      const [gone] = schedules.splice(i, 1)
      const removedSessions: Session[] = []
      for (let j = SESSIONS.length - 1; j >= 0; j -= 1) {
        const session = SESSIONS[j]!
        if (session.scheduledRunOf?.taskId !== gone.id) continue
        removedSessions.push(...SESSIONS.splice(j, 1))
        discardMcpActivityAuthorities(session.id)
        sessionContextBindings.delete(session.id)
        sessionWorkspaces.delete(session.id)
        sessionWorkspaceRevisions.delete(session.id)
        removeSessionPreferences(session.id)
      }

      let graphChanged = false
      const sessionProject = { ...kernelState.graph.sessionProject }
      for (const session of removedSessions) {
        if (!Object.prototype.hasOwnProperty.call(sessionProject, session.id)) continue
        delete sessionProject[session.id]
        graphChanged = true
      }
      const removeRoutineKey = <T>(map: Record<string, T>): Record<string, T> => {
        if (!Object.hasOwn(map, gone.id)) return map
        graphChanged = true
        const next = { ...map }
        delete next[gone.id]
        return next
      }
      const scheduleProject = removeRoutineKey(kernelState.graph.scheduleProject)
      const scheduleArtifact = removeRoutineKey(kernelState.graph.scheduleArtifact)
      const scheduleSession = removeRoutineKey(kernelState.graph.scheduleSession)
      const scheduleExtraTools = removeRoutineKey(kernelState.graph.scheduleExtraTools)
      const standingApprovals = Object.fromEntries(Object.entries(kernelState.graph.standingApprovals).filter(([key]) => {
        // Historical labels remain in keys. Preserve another live routine's
        // ambiguous legacy key rather than claiming its authority for this one.
        const owned = scheduleApprovalKeyMatches(key, gone.id) &&
          !schedules.some((task) => scheduleApprovalKeyMatches(key, task.id))
        if (owned) graphChanged = true
        return !owned
      }))
      const detachedArtifacts: string[] = []
      const owner = gone.tenantId ?? defaultTenantId()
      const extraArtifacts = kernelState.graph.extraArtifacts.map((artifact) => {
        if (artifact.sourceScheduleId !== gone.id || (artifact.tenantId ?? defaultTenantId()) !== owner) return artifact
        // The output remains an independent resource with its original run
        // provenance. Only its deleted routine's overwrite binding disappears.
        const { sourceScheduleId: _binding, ...independent } = artifact
        detachedArtifacts.push(artifact.id)
        graphChanged = true
        return independent
      })
      if (graphChanged) {
        kernelState.graph = {
          ...kernelState.graph,
          sessionProject,
          scheduleProject,
          scheduleArtifact,
          scheduleSession,
          scheduleExtraTools,
          standingApprovals,
          extraArtifacts,
          revision: (kernelState.graph.revision ?? 0) + 1,
        }
      }

      for (const artifactId of detachedArtifacts) emit({ type: 'artifact.changed', artifactId })
      // Open run panes need the definitive gone signal; schedule.changed alone
      // only refreshes routine projections and cannot identify every run session.
      for (const session of removedSessions) emit({ type: 'session.removed', session })
      // Stamped from the removed row — the gate can no longer resolve it by id.
      emit({ type: 'schedule.changed', taskId: gone.id, tenantId: gone.tenantId })
      persist()
      return true
    })
  },
}
