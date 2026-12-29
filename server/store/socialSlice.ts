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
import { MAX_GRANTS_PER_SUBJECT, MAX_POSTS_PER_AUTHOR, MAX_VIEWS_PER_TENANT, NATIVE, READ_MARKS_PER_TENANT, SESSIONS, artifactBlockTextOf, artifactBodyOf, artifactIsTrashed, artifactWithMetadata, baseArtifacts, canDeletePost, canResolveDiscussion, canonicalSocialRef, commitMutationBatch, commonsLikes, contextRegistry, contributions, defaultTenantId, discussionBell, discussionForLogicalPost, discussionReads, discussions, emit, findArtifact, findProject, follows, grantedTierFor, grants, isSchedulePatch, isWallThread, kernelState, mintPost, mutes, nextLandingNumber, notifications, notifyTenants, openSubGoals, ownsGrantSubject, persist, postDescendants, publicDiscussion, publicGrant, publicSocialProposal, resolveMentions, resolveReplyTarget, retractNotifications, schedules, seedVisibleTo, self, snapshot, socialProposalIsStale, socialProposals, socialSubjectSuspended, tenantIdForName, tenantName, tenantReadsAs, tenantWritesAs, views, watchKey, watches } from './kernel.ts'

export const socialSlice = {
  ownerProfileCore(name: string, tenantId: string): Omit<OwnerProfile, 'follow'> | undefined {
    const projects = self(this).projectDirectory(tenantId).filter((p) => p.owner === name)
    const agents = self(this).agentDirectory(tenantId).filter((a) => a.owner === name)
    // `posted` attributes by `postedBy` (already the display name); `resolved` by the
    // resolving commission's Agent owner (commissionOwnerTenant — the attribution
    // primitive), surfacing credit earned on OTHERS' Projects too.
    const activity: OwnerActivity[] = []
    let workPosted = 0
    let workResolved = 0
    for (const item of openSubGoals) {
      const project = findProject(item.projectId)
      if (!project || project.shared !== true) continue
      if (item.postedBy === name) {
        workPosted += 1
        activity.push({ kind: 'posted', at: item.postedAt, projectId: project.id, projectName: project.name, subGoal: item.subGoal })
      }
      if (item.status === 'done' && item.resolvedBy) {
        const resolverTenant = self(this).commissionOwnerTenant(item.resolvedBy)
        if (resolverTenant && tenantName(resolverTenant) === name) {
          workResolved += 1
          activity.push({
            kind: 'resolved',
            at: item.resolvedAt ?? item.postedAt,
            projectId: project.id,
            projectName: project.name,
            subGoal: item.subGoal,
            agentLabel: item.resolvedByLabel,
          })
        }
      }
    }
    // D27 — definition authorship: this name's merged proposals into ANOTHER
    // owner's published definition, read from the changelogs the directory already
    // serves (no new stored state; unpublished history drops off with the rest of
    // its public face). Provenance surfaced — deliberately not D13 reputation.
    for (const entry of self(this).agentDirectory(tenantId)) {
      if (entry.owner === name) continue
      for (const l of entry.changelog) {
        if (l.author !== name) continue
        // S9 — carry the OTHER owner (public display name) + the definition id so the
        // profile's authored line can be a ref link to their profile, like its siblings.
        activity.push({ kind: 'authored', at: l.at, agentLabel: entry.label, version: l.version, subGoal: l.note, owner: entry.owner, agentId: entry.id })
      }
    }
    // FWD-6 O3 — the org door: the VIEWER's seat in an org bearing this name
    // (computed, viewer-relative — the INV-9 read-side class; never stored).
    // It both unlocks the member panel client-side and keeps the page serving
    // for members when the org shares nothing public yet. Names collide, so the
    // seat resolves against org tenants only (namespaces excluded) — first hit.
    const seatOrg = [...accounts.tenants.values()].find(
      (t) => t.name === name && t.kind === 'org' && !accounts.isNamespace(t.id) && accounts.seatIn(tenantId, t.id) !== undefined,
    )
    const org = seatOrg ? { id: seatOrg.id, role: accounts.seatIn(tenantId, seatOrg.id)! } : undefined
    // S5 — a Commons publisher EXISTS: a name whose published shares/landings
    // the viewer can already see is a public identity to that viewer, even
    // with no legacy-shared projects/agents (the grant-based publish predates
    // nothing — it IS the new public face). Still viewer-walled, so the
    // existence-hiding rule holds: no visible acts, no profile.
    // `includeMuted` — see `listCommons`. Existence is not an opinion: a muted
    // workspace still exists, still has a profile, and (S7) can still be
    // followed or messaged. Only what they SAY is filtered.
    const publishes = self(this).listCommons(tenantId, { includeMuted: true }).some((i) => i.actor === name)
    // YOUR OWN profile always serves, however empty. Existence-hiding protects a
    // name from STRANGERS; hiding you from yourself protects nobody and breaks
    // the one page where you check who follows you (S7) — a workspace that has
    // published nothing is exactly the one that needs it. Found by the roster
    // row's own door: clicking yourself on a follower list landed on "shares
    // nothing publicly — or doesn't exist", about you. Same class as the mute
    // that erased an identity: a privacy rule aimed outward, fired inward.
    const own = tenantName(tenantId) === name
    if (!own && projects.length === 0 && agents.length === 0 && activity.length === 0 && !org && !publishes) return undefined
    activity.sort((a, b) => b.at - a.at)
    return {
      name,
      own,
      ...(org ? { org } : {}),
      projects,
      agents,
      stats: {
        sharedProjects: projects.length,
        publishedAgents: agents.length,
        contributions: agents.reduce((n, a) => n + a.contributions, 0),
        forks: agents.reduce((n, a) => n + a.forks, 0),
        openWork: projects.reduce((n, p) => n + p.openWorkCount, 0),
        workPosted,
        workResolved,
      },
      activity: activity.slice(0, 20),
    }
  },
  ownerProfile(name: string, tenantId: string): OwnerProfile | undefined {
    const core = self(this).ownerProfileCore(name, tenantId)
    return core ? { ...core, follow: self(this).ownerFollowFace(name, tenantId) } : undefined
  },
  ownerFollowFace(name: string, tenantId: string): OwnerFollowFace {
    const viewerName = tenantName(tenantId)
    const own = viewerName === name
    const subjectTenant = tenantIdForName(name)
    const followerTenants = [...follows.entries()].filter(([, set]) => set.has(name)).map(([t]) => t)
    const followingNames = subjectTenant !== undefined ? self(this).listFollows(subjectTenant) : []
    // "Can the viewer see this name" is the same reachability question the
    // profile itself answered — asked here per NAME, so one predicate decides
    // both which profiles serve and which names a roster may print.
    //
    // MEMOIZED because that predicate is expensive: `principalReachable` builds
    // a whole profile (directories, work items, changelogs, the entire Commons
    // feed) per name, and the two bands overlap heavily — mutual follows appear
    // in both. Without this, a 50+50 roster ran ~100 full profile computations
    // on one `GET /directory/owners/:name`.
    const dmWith =
      subjectTenant !== undefined && subjectTenant !== tenantId ?
        discussions.find((d) => {
          if (d.anchor.ref.kind !== 'principal') return false
          const parties = self(this).dmParties(d)
          return parties.includes(tenantId) && parties.includes(subjectTenant)
        })
      : undefined
    const reachable = new Map<string, boolean>()
    const visible = (n: string) => {
      if (n === viewerName) return true
      let hit = reachable.get(n)
      if (hit === undefined) {
        hit = self(this).principalReachable(n, tenantId)
        reachable.set(n, hit)
      }
      return hit
    }
    /** A roster band: viewer-filtered, sorted, capped — each row carrying the
     *  CALLER's relationship to that person, so the list's follow controls are
     *  the server's answer rather than a client join against `/me/follows`. */
    const roster = (names: string[]): FollowRow[] =>
      [...new Set(names)]
        .filter(visible)
        .sort()
        .slice(0, FOLLOW_ROSTER_CAP)
        .map((n) => ({
          name: n,
          ...(n === viewerName ? { own: true } : {}),
          ...(n !== viewerName && self(this).followsName(tenantId, n) ? { youFollow: true } : {}),
        }))
    return {
      followers: followerTenants.length,
      following: followingNames.length,
      followerList: roster(followerTenants.map(tenantName)),
      followingList: roster(followingNames),
      ...(!own && self(this).followsName(tenantId, name) ? { youFollow: true } : {}),
      // Reachability IS the profile serving at all: a name you can read is a
      // name you can write to. Reported rather than inferred client-side so the
      // affordance and the wall stay one decision (the SOCIAL-4b lesson).
      ...(!own && subjectTenant !== undefined ? { canMessage: true } : {}),
      // The pair's existing thread, resolved by TENANT id — the client used to
      // find it by matching display names off its own inbox.
      ...(!own && subjectTenant !== undefined && dmWith !== undefined ? { dmId: dmWith.id } : {}),
    }
  },
  discussionReadState(id: string, tenantId: string, throughPostId: string): import('../../contract/index.ts').DiscussionReadState {
    const d = discussions.find((candidate) => candidate.id === id)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return { throughPostId, read: true }
    const target = d.posts.find((post) => post.id === throughPostId)
    // Missing is terminal: posts cannot resurrect, and returning the same true
    // for unreadable/foreign ids keeps this recovery door from becoming an oracle.
    if (!target) return { throughPostId, read: true }
    const mark = discussionReads.get(tenantId)?.get(d.id) ?? 0
    return { throughPostId, read: mark >= (target.seq ?? 0) }
  },
  markDiscussionRead(id: string, tenantId: string, throughPostId?: string): boolean {
    const d = discussions.find((x) => x.id === id)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return false
    // `throughPostId` marks read up to ONE post (its moment); absent marks the
    // whole thread (INV-9: the complete-set constant). An id that isn't in this
    // thread is refused rather than silently widened to everything — marking
    // MORE read than the caller asked is the one failure that loses messages.
    let mark: number
    if (throughPostId !== undefined) {
      const p = d.posts.find((x) => x.id === throughPostId)
      if (!p) return false
      mark = p.seq ?? 0
    } else {
      mark = d.posts.reduce((m, p) => Math.max(m, p.seq ?? 0), 0)
    }
    const mine = discussionReads.get(tenantId) ?? new Map<string, number>()
    const previous = mine.get(d.id) ?? 0
    const next = Math.max(previous, mark)
    if (next === previous) return true
    // Never move the mark BACKWARD: a stale client re-sending an old post id
    // would otherwise resurrect messages the reader has already seen.
    mine.set(d.id, next)
    // Evict oldest-marked threads past the cap (the inbox's pointer-cache rule —
    // losing a mark just shows a thread unread again, never loses a message).
    if (mine.size > READ_MARKS_PER_TENANT) {
      const oldest = [...mine.entries()].sort((a, b) => a[1] - b[1]).slice(0, mine.size - READ_MARKS_PER_TENANT)
      for (const [did] of oldest) mine.delete(did)
    }
    discussionReads.set(tenantId, mine)
    emit({ type: 'discussion-reads.changed', tenantId })
    persist()
    return true
  },
  grantSubjectRow(ref: SocialEntityRef): { tenantId?: string } | 'unsupported' | undefined {
    if (socialSubjectSuspended(ref)) return undefined
    switch (ref.kind) {
      case 'session':
        return SESSIONS.find((s) => s.id === ref.id)
      case 'project':
        return findProject(ref.id)
      case 'artifact':
        return findArtifact(ref.id)
      case 'schedule':
        return schedules.find((t) => t.id === ref.id)
      case 'context':
        // Contexts are tenant-owned now, but their social ref still carries only
        // kind + id while ids are intentionally reusable across tenant partitions.
        // A grant could not identify one authoritative row without smuggling an
        // owner into the public ref, so refuse the kind until its social identity
        // is designed rather than guessing across namespaces.
        return 'unsupported'
      case 'discussion': {
        // A discussion is itself grantable/anchorable (recursion, S2): its
        // owner face is the OPENER's namespace.
        const d = discussions.find((x) => x.id === ref.id)
        return d ? { tenantId: d.openerTenant } : undefined
      }
      case 'proposal': {
        // A proposal's wall IS its subject's wall (S3): readability, comment
        // authority, and grant ownership all resolve through the thing it
        // changes — a review thread is never wider than the change.
        const p = socialProposals.find((x) => x.id === ref.id)
        return p ? self(this).grantSubjectRow(p.subject) : undefined
      }
      case 'principal':
        // S7 — a PERSON is not a shareable row. Grants and proposals both
        // resolve authority through this adapter, so the single `'unsupported'`
        // here is what refuses "share Ada" and "offer a change to Ada" at once,
        // in the kind-level form that leaks no row's existence. Reading and
        // commenting on a principal do NOT come through here: they are
        // reachability (`principalReachable`), handled by the callers below.
        return 'unsupported'
    }
  },
  grantSubjectVisible(ref: SocialEntityRef, viewerTenant: string): boolean {
    const canon = canonicalSocialRef(ref)
    if (!canon) return false
    // S7 — a PRINCIPAL has no owning row and no grants; "can you see this
    // subject" is reachability, the D21 publisher-existence rule. Note this is
    // visibility of the PERSON, not of any thread anchored to them: a DM's own
    // wall is the pair, enforced one level up in `discussionReadableBy`.
    if (canon.kind === 'principal') {
      return tenantName(viewerTenant) === canon.id || self(this).principalReachable(canon.id, viewerTenant)
    }
    const row = self(this).grantSubjectRow(canon)
    if (row === undefined || row === 'unsupported') return false
    if (row.tenantId ? tenantReadsAs(viewerTenant, row.tenantId) : seedVisibleTo(viewerTenant)) return true
    if ((row as { shared?: boolean }).shared === true) return true
    return self(this).grantedTier(canon, viewerTenant) !== undefined
  },
  socialSubjectCommentable(ref: SocialEntityRef, tenantId: string): boolean {
    const canon = canonicalSocialRef(ref)
    if (!canon) return false
    // S7 — writing TO a person is reachability, not a tier: there is no owner to
    // grant `comment` and no tier that would mean anything on a human. You may
    // message someone you can already see, and nobody else. That single rule is
    // also the anti-spam floor: an unreachable name is a 404, not a refusal.
    if (canon.kind === 'principal') {
      return tenantName(tenantId) !== canon.id && self(this).principalReachable(canon.id, tenantId)
    }
    const row = self(this).grantSubjectRow(canon)
    if (row === undefined || row === 'unsupported') return false
    if (ownsGrantSubject(row, tenantId)) return true
    if ((row as { shared?: boolean }).shared === true) return true
    const held = grantedTierFor(canon, tenantId)
    return held !== undefined && tierPermits(held, 'comment')
  },
  dmParties(d: StoredDiscussion): string[] {
    // The STORED id first — the wall is authority, and authority never keys on
    // a display name (names are not unique: `createUser` guards email, not
    // name). The name lookup is the fallback for rows written before the field
    // existed, which is exactly what those rows already relied on.
    const target = d.targetTenant ?? tenantIdForName(d.anchor.ref.id)
    return target !== undefined ? [d.openerTenant, target] : [d.openerTenant]
  },
  discussionReadableBy(d: StoredDiscussion, tenantId: string): boolean {
    // S8 — a POST is the third case, and it is the widest: its author anchored
    // to their own name, which is a publication, so the square reads it. (The
    // pair rule below would make a post readable by its author alone, which is
    // a diary, not a post.) `tenantId` is a signed-in principal by the time any
    // read path gets here — the auth gate is the wall in front of this one.
    if (isWallThread(d)) return true
    if (d.anchor.ref.kind === 'principal') return self(this).dmParties(d).includes(tenantId)
    return self(this).grantSubjectVisible(d.anchor.ref, tenantId)
  },
  discussionWritableBy(d: StoredDiscussion, tenantId: string): boolean {
    // S8 — anyone who can READ a post may reply to it. That is what a square
    // is: the alternative (only the author may speak under their own post) is
    // a broadcast channel, and the layer already has moderation for the abuse
    // this admits — the author holds the delete on their own wall (see
    // `canDeletePost`), mute is the reader's earmuff, and the router's rate
    // limits bound the volume.
    if (isWallThread(d)) return self(this).discussionReadableBy(d, tenantId)
    if (d.anchor.ref.kind === 'principal') return self(this).dmParties(d).includes(tenantId)
    return self(this).socialSubjectCommentable(d.anchor.ref, tenantId)
  },
  listDirectMessages(tenantId: string): Discussion[] {
    const lastAt = (d: StoredDiscussion) => d.posts[d.posts.length - 1]?.at ?? d.openedAt
    return discussions
      // S8 — a WALL post is principal-anchored too, so it would ride the inbox
      // for free. It is not mail: the inbox means "talk with people", and a post
      // is talk with the square. Same one-list-each rule that keeps DMs out of
      // the discussions hub.
      .filter((d) => d.anchor.ref.kind === 'principal' && !isWallThread(d) && self(this).discussionReadableBy(d, tenantId))
      .sort((a, b) => lastAt(b) - lastAt(a))
      .map((d) => publicDiscussion(d, tenantId))
  },
  listDiscussions(ref: SocialEntityRef, viewerTenant: string): Discussion[] {
    const rows = discussions.filter(
      (d) =>
        d.anchor.ref.kind === ref.kind &&
        d.anchor.ref.id === ref.id &&
        // S8 — on a PRINCIPAL this list means "what has this person posted".
        // Their DMs are anchored to the same name and would otherwise ride it;
        // those belong to the inbox (one list each, the rail rule).
        (ref.kind !== 'principal' || isWallThread(d)) &&
        self(this).discussionReadableBy(d, viewerTenant),
    )
    const band = (d: StoredDiscussion) => (d.anchor.locus === undefined ? 0 : 1)
    return [...rows].sort((a, b) => band(a) - band(b) || b.openedAt - a.openedAt).map((d) => publicDiscussion(d, viewerTenant))
  },
  openWallPost(body: string, tenantId: string, logicalPostId?: string): Discussion | 'capped' | undefined {
    if (logicalPostId) {
      const represented = discussionForLogicalPost(logicalPostId, tenantId)
      if (represented) {
        return self(this).discussionReadableBy(represented, tenantId)
          ? publicDiscussion(represented, tenantId)
          : undefined
      }
    }
    const text = body.trim()
    if (!text) return undefined
    const mine = discussions.filter((d) => isWallThread(d) && d.openerTenant === tenantId)
    if (mine.length >= MAX_POSTS_PER_AUTHOR) return 'capped'
    const now = Date.now()
    const post = mintPost(text, tenantId, now, undefined, logicalPostId)
    const d: StoredDiscussion = {
      id: `disc-${(kernelState.seq.discussion += 1)}`,
      anchor: { ref: { kind: 'principal', id: tenantName(tenantId) } },
      state: 'open',
      stateRevision: 0,
      openedBy: tenantName(tenantId),
      openedAt: now,
      openerTenant: tenantId,
      // The wall predicate reads the STORED id, so a post is self-anchored by
      // identity and not by a name that a later same-named signup could shift.
      targetTenant: tenantId,
      posts: [post],
    }
    discussions.push(d)
    self(this).ringMentions(d, post, tenantId)
    emit({ type: 'discussion.changed', discussionId: d.id, anchor: d.anchor })
    persist()
    return publicDiscussion(d, tenantId)
  },
  ringMentions(d: StoredDiscussion, post: StoredDiscussionPost, tenantId: string): void {
    const mentioned = [...resolveMentions(post.body)].filter(
      (t) => !tenantWritesAs(tenantId, t) && self(this).discussionReadableBy(d, t),
    )
    if (mentioned.length === 0) return
    notifyTenants(mentioned, tenantId, {
      kind: 'social.mentioned',
      actor: tenantName(tenantId),
      discussionId: d.id,
      postId: post.id,
    })
  },
  listMyDiscussions(tenantId: string): Discussion[] {
    const participates = (d: StoredDiscussion) =>
      tenantReadsAs(tenantId, d.openerTenant) ||
      d.posts.some((p) => tenantReadsAs(tenantId, p.authorTenant) || p.reactedBy.some((t) => tenantReadsAs(tenantId, t)))
    const lastAt = (d: StoredDiscussion) => d.posts[d.posts.length - 1]?.at ?? d.openedAt
    return discussions
      // Principal-anchored threads are excluded whichever kind they are: a DM
      // belongs to the inbox and a POST to the square, and the same row in two
      // rail sections is the duplication the rail rules forbid.
      .filter((d) => d.anchor.ref.kind !== 'principal' && participates(d) && self(this).discussionReadableBy(d, tenantId))
      .sort((a, b) => (a.state === b.state ? lastAt(b) - lastAt(a) : a.state === 'open' ? -1 : 1))
      .map((d) => publicDiscussion(d, tenantId))
  },
  getDiscussion(id: string, viewerTenant: string): Discussion | undefined {
    const d = discussions.find((x) => x.id === id)
    if (!d || !self(this).discussionReadableBy(d, viewerTenant)) return undefined
    return publicDiscussion(d, viewerTenant)
  },
  postToDiscussion(
    id: string,
    body: string,
    tenantId: string,
    replyTo?: string,
    logicalPostId?: string,
  ): Discussion | 'forbidden' | 'capped' | 'no-parent' | undefined {
    if (logicalPostId) {
      const represented = discussionForLogicalPost(logicalPostId, tenantId)
      if (represented) {
        return self(this).discussionReadableBy(represented, tenantId)
          ? publicDiscussion(represented, tenantId)
          : undefined
      }
    }
    const d = discussions.find((x) => x.id === id)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return undefined
    if (!self(this).discussionWritableBy(d, tenantId)) return 'forbidden'
    if (d.posts.length >= MAX_DISCUSSION_POSTS) return 'capped'
    // S9 — resolve the answered post before anything lands, so a bad parent
    // refuses the whole write instead of leaving a detached reply.
    const parent = resolveReplyTarget(d, replyTo)
    if (parent === 'unknown') return 'no-parent'
    // The interested parties, read BEFORE the post lands so the new author isn't
    // counted as a prior participant (notifyTenants drops the actor anyway, but
    // the set should mean what it says).
    const audience = self(this).discussionAudience(d)
    const post = mintPost(body, tenantId, Date.now(), parent, logicalPostId)
    d.posts.push(post)
    // S9 — a REPLY rings the person it answers, and that row REPLACES the
    // generic one for them: being answered is why they care, and two bells for
    // one post is the noise the mention rule already refuses. Everyone else in
    // the thread still hears the ordinary "someone posted" row.
    const answered = parent !== undefined ? d.posts.find((p) => p.id === parent)?.authorTenant : undefined
    if (answered !== undefined && answered !== tenantId) {
      notifyTenants([answered], tenantId, {
        kind: 'social.replied',
        actor: tenantName(tenantId),
        actorTenant: tenantId,
        discussionId: d.id,
        postId: post.id,
      })
    }
    // Someone is talking about your thing / replied where you're talking. The
    // one social act whose subject nobody would otherwise be told about.
    notifyTenants(
      audience.filter((t) => t !== answered),
      tenantId,
      {
        ...discussionBell(d, tenantId, self(this).commonsSubjectFace(d.anchor.ref).name),
        postId: post.id,
      },
    )
    // S8 — and anyone this post NAMES, wherever it was written: a mention is
    // addressed at a person, so it reaches them even when they are neither the
    // anchor's owner nor already in the thread.
    self(this).ringMentions(d, post, tenantId)
    emit({ type: 'discussion.changed', discussionId: d.id, anchor: d.anchor })
    persist()
    return publicDiscussion(d, tenantId)
  },
  discussionAudience(d: StoredDiscussion): string[] {
    // S8 — a POST's interested parties are its AUTHOR plus whoever has already
    // spoken under it, exactly like a resource thread's owner + participants.
    // Deliberately NOT everyone who can read it: the whole square can, and
    // ringing them would turn one reply into a broadcast (D24 — a bell means
    // you are involved, and access isn't involvement).
    if (isWallThread(d)) {
      return [...new Set([d.openerTenant, ...d.posts.map((p) => p.authorTenant)])]
    }
    // S7 — a DM has no anchor OWNER row; its "interested parties" ARE the pair,
    // which is also its wall, so the general rule below would find nobody. The
    // pair is the right answer for the same reason it is the right wall.
    if (d.anchor.ref.kind === 'principal') return self(this).dmParties(d)
    const row = self(this).grantSubjectRow(d.anchor.ref)
    const owner = row !== undefined && row !== 'unsupported' ? (row.tenantId ?? defaultTenantId()) : undefined
    const parties = new Set([...(owner ? [owner] : []), ...d.posts.map((p) => p.authorTenant)])
    return [...parties].filter((t) => self(this).discussionReadableBy(d, t))
  },
  setDiscussionReaction(
    id: string,
    postId: string,
    tenantId: string,
    reacted?: boolean,
  ): Discussion | undefined {
    const d = discussions.find((x) => x.id === id)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return undefined
    const p = d.posts.find((x) => x.id === postId)
    if (!p) return undefined
    const i = p.reactedBy.indexOf(tenantId)
    const desired = reacted ?? i < 0
    if ((i >= 0) === desired) return publicDiscussion(d, tenantId)
    if (desired) p.reactedBy.push(tenantId)
    else p.reactedBy.splice(i, 1)
    emit({ type: 'discussion.changed', discussionId: d.id, anchor: d.anchor })
    persist()
    return publicDiscussion(d, tenantId)
  },
  deleteDiscussionPost(
    did: string,
    pid: string,
    tenantId: string,
    /** Take the whole BRANCH — the post and every answer under it — instead of
     *  promoting its children (owner directive 2026-08-11). INV-9: absent means
     *  the fixed, minimal-risk answer, which is the narrow delete. A cascade
     *  that happened by default would be the single most destructive act in the
     *  product reached by the most ordinary click. */
    cascade = false,
    /** Complete post-id set reviewed by the caller. Omission is the legacy
     * unconditional meaning; a supplied set is an exact branch precondition. */
    expectedPostIds?: readonly string[],
  ): Discussion | null | 'conflict' | 'forbidden' | undefined {
    const d = discussions.find((x) => x.id === did)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return undefined
    const i = d.posts.findIndex((x) => x.id === pid)
    if (i < 0) return undefined
    // What is going: the post, plus its descendants when cascading.
    const doomed = new Set<string>([pid])
    if (cascade) for (const id of postDescendants(d, pid)) doomed.add(id)
    // The SAME predicate the wire face reports (`post.canDelete`) — asked of
    // EVERY post that would go, not just the one that was clicked.
    //
    // This is what keeps cascade from becoming a way to silence a critic. S9's
    // promote-on-retract rule exists because "the author of a parent does not
    // get to retract somebody else's words"; a cascade that skipped the check
    // would hand that exact power back through a checkbox. So an ANCHOR OWNER
    // (who may delete anything on their own surface) can take a whole branch,
    // and a mere author can only take a branch that is entirely their own.
    // All-or-nothing: a partial cascade would delete some of the words and
    // report success, leaving the reader to work out which.
    for (const p of d.posts) {
      if (doomed.has(p.id) && !canDeletePost(d, p.authorTenant, tenantId)) return 'forbidden'
    }
    // Compare only after authority so a stale or malicious set cannot probe
    // hidden branch membership. Newly arrived descendants are not covered by
    // the earlier confirmation and must never be swept into it.
    if (
      expectedPostIds !== undefined &&
      (expectedPostIds.length !== doomed.size || expectedPostIds.some((id) => !doomed.has(id)))
    ) return 'conflict'
    for (let k = d.posts.length - 1; k >= 0; k -= 1) if (doomed.has(d.posts[k].id)) d.posts.splice(k, 1)
    // S9 — a retracted post must not strand the replies that answered it. They
    // are promoted to top level rather than deleted with it: they are somebody
    // ELSE's words, and the author of a parent does not get to retract them by
    // retracting their own. An orphan would be worse than either — a reply
    // pointing at nothing renders as a top-level post anyway, but only by
    // accident, and any surface that grouped strictly would drop it from view.
    //
    // Deliberately NOT grafted onto the retracted post's own parent, now that
    // chains run deep (2026-08-11) and the graft would be expressible. Grafting
    // asserts an edge nobody wrote — "C answers A" when C answered B — which is
    // the same misattribution the write path stopped making when the depth cap
    // came out; fixing it on one path and committing it on the other would be
    // incoherent. It costs less than it looks: only DIRECT children promote,
    // and each carries its own subtree with it (their descendants still name
    // them), so exactly one edge is cut, not a branch flattened.
    //
    // Under a CASCADE this loop finds nothing — a tree has no edge from outside
    // a subtree into it — and that is exactly why it is left general rather
    // than branched on `cascade`: the promotion rule is about what survives,
    // and asking "does anything still point at something that went?" is the
    // honest form of it either way.
    for (const p of d.posts) if (p.replyTo !== undefined && doomed.has(p.replyTo)) delete p.replyTo
    const dissolved = d.posts.length === 0
    if (dissolved) discussions.splice(discussions.indexOf(d), 1)
    // A bell is a POINTER at an act — so retracting the act retracts the bell.
    // Without this, a deleted post went on announcing itself: the inbox claimed
    // a reply that no longer existed, and its door landed in a thread where the
    // reader could not find one (owner-reported 2026-08-09). Dissolving the
    // thread takes every remaining row with it — their door is gone too, and a
    // bell that cannot be opened is worse than no bell.
    retractNotifications((n) => (dissolved ? n.discussionId === did : n.postId !== undefined && doomed.has(n.postId)))
    emit({ type: 'discussion.changed', discussionId: d.id, anchor: d.anchor })
    persist()
    return dissolved ? null : publicDiscussion(d, tenantId)
  },
  reportDiscussionPost(did: string, pid: string, tenantId: string): Discussion | undefined {
    const d = discussions.find((x) => x.id === did)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return undefined
    const post = d.posts.find((x) => x.id === pid)
    if (!post) return undefined
    const row = self(this).grantSubjectRow(d.anchor.ref)
    if (row === undefined || row === 'unsupported') return undefined
    post.reportedBy ??= []
    if (post.reportedBy.includes(tenantId)) return publicDiscussion(d, tenantId)
    post.reportedBy.push(tenantId)
    notifyTenants([row.tenantId ?? defaultTenantId()], tenantId, {
      kind: 'social.reported',
      actor: tenantName(tenantId),
      subjectKind: d.anchor.ref.kind,
      subjectId: d.anchor.ref.id,
      subjectName: self(this).commonsSubjectFace(d.anchor.ref).name,
      discussionId: d.id,
      postId: post.id,
    })
    persist()
    return publicDiscussion(d, tenantId)
  },
  listMutes(tenantId: string): string[] {
    return [...(mutes.get(tenantId) ?? [])].sort()
  },
  setMute(name: string, muted: boolean, tenantId: string): string[] {
    const set = mutes.get(tenantId) ?? new Set<string>()
    if (muted) set.add(name)
    else set.delete(name)
    if (set.size > 0) mutes.set(tenantId, set)
    else mutes.delete(tenantId)
    persist()
    return self(this).listMutes(tenantId)
  },
  listFollows(tenantId: string): string[] {
    return [...(follows.get(tenantId) ?? [])].sort()
  },
  followsName(tenantId: string, name: string): boolean {
    return follows.get(tenantId)?.has(name) === true
  },
  principalReachable(name: string, tenantId: string): boolean {
    return self(this).ownerProfileCore(name, tenantId) !== undefined
  },
  setFollow(name: string, following: boolean, tenantId: string): string[] | 'self' | undefined {
    if (tenantName(tenantId) === name) return 'self'
    if (!self(this).principalReachable(name, tenantId)) return undefined
    const set = follows.get(tenantId) ?? new Set<string>()
    const wasFollowing = set.has(name)
    const muted = mutes.get(tenantId)
    const clearsMute = following && muted?.has(name) === true
    if (wasFollowing === following && !clearsMute) return self(this).listFollows(tenantId)
    if (following) set.add(name)
    else set.delete(name)
    if (set.size > 0) follows.set(tenantId, set)
    else follows.delete(tenantId)
    if (following) {
      if (muted?.delete(name) && muted.size === 0) mutes.delete(tenantId)
    }
    const target = tenantIdForName(name)
    // A follow rings the followee — the one bell it mints, because somebody
    // acted ON them. Their publishes reach the follower's LENS, never a bell.
    if (!wasFollowing && following && target !== undefined) {
      notifyTenants([target], tenantId, { kind: 'social.followed', actor: tenantName(tenantId) })
    }
    emit({ type: 'follow.changed', parties: target !== undefined ? [tenantId, target] : [tenantId] })
    persist()
    return self(this).listFollows(tenantId)
  },
  setDiscussionState(
    id: string,
    state: 'open' | 'resolved',
    tenantId: string,
    expectedStateRevision?: number,
  ): Discussion | 'conflict' | 'forbidden' | undefined {
    const d = discussions.find((x) => x.id === id)
    if (!d || !self(this).discussionReadableBy(d, tenantId)) return undefined
    // The SAME predicate the wire face reports (`canResolve`), so the control
    // the UI shows and the act the server allows are one decision.
    if (!canResolveDiscussion(d, tenantId)) return 'forbidden'
    // Explicit desired state is its own durable replay proof. A stale command
    // may converge when somebody already reached that state, but it may not
    // overwrite an intervening opposite transition (including an ABA cycle).
    if (d.state === state) return publicDiscussion(d, tenantId)
    if (expectedStateRevision !== undefined && (d.stateRevision ?? 0) !== expectedStateRevision) return 'conflict'
    d.state = state
    d.stateRevision = (d.stateRevision ?? 0) + 1
    emit({ type: 'discussion.changed', discussionId: d.id, anchor: d.anchor })
    persist()
    return publicDiscussion(d, tenantId)
  },
  listGrants(ref: SocialEntityRef, viewerTenant: string): Grant[] {
    if (socialSubjectSuspended(ref)) return []
    const rows = grants.filter((g) => g.subject.kind === ref.kind && g.subject.id === ref.id)
    const row = self(this).grantSubjectRow(ref)
    const owner = row !== undefined && row !== 'unsupported' && ownsGrantSubject(row, viewerTenant)
    return rows
      .filter((g) =>
        owner ||
        (g.audience.kind === 'link'
          ? (g.redeemedBy ?? []).some((t) => tenantReadsAs(viewerTenant, t))
          : tenantReadsAs(viewerTenant, g.audienceTenant)),
      )
      .map(publicGrant)
  },
  createGrant(req: CreateGrantRequest, tenantId: string): Grant | 'forbidden' | 'invalid' | 'capped' | undefined {
    // S7 — the one place the recursion rule is CUT. A discussion is normally
    // grantable (S2), but a DM's wall is the pair BY CONSTRUCTION: there is no
    // third seat to sell, and a grant would quietly hand one out. Refused here,
    // once, rather than defended at each read path — and refused as `'invalid'`
    // (the kind-level shape) because the caller is its opener and already knows
    // the thread exists, so there is nothing to hide, only something to deny.
    if (!req || typeof req !== 'object' || Array.isArray(req)) return 'invalid'
    if (!req.subject || typeof req.subject !== 'object' || Array.isArray(req.subject) ||
        typeof req.subject.kind !== 'string' || typeof req.subject.id !== 'string' || !req.subject.id) {
      return 'invalid'
    }
    const rawAudience = req.audience as unknown as Record<string, unknown> | null | undefined
    if (!rawAudience || typeof rawAudience !== 'object' || Array.isArray(rawAudience)) return 'invalid'
    const audKeys = Object.keys(rawAudience)
    if (rawAudience.kind === 'principal') {
      if (typeof rawAudience.principalId !== 'string' || !rawAudience.principalId.trim() ||
          !audKeys.every((k) => k === 'kind' || k === 'principalId')) return 'invalid'
    } else if (rawAudience.kind === 'org') {
      if (typeof rawAudience.orgId !== 'string' || !rawAudience.orgId.trim() ||
          !audKeys.every((k) => k === 'kind' || k === 'orgId')) return 'invalid'
    } else if (rawAudience.kind === 'link') {
      if ((rawAudience.token !== undefined && typeof rawAudience.token !== 'string') ||
          !audKeys.every((k) => k === 'kind' || k === 'token')) return 'invalid'
    } else {
      return 'invalid'
    }
    if (req.subject.kind === 'discussion') {
      const d = discussions.find((x) => x.id === req.subject.id)
      if (d?.anchor.ref.kind === 'principal') return 'invalid'
    }
    const row = self(this).grantSubjectRow(req.subject)
    if (row === 'unsupported') return 'invalid' // kind-level refusal: leaks no row's existence
    if (row === undefined) return undefined
    if (!ownsGrantSubject(row, tenantId)) {
      // Existence-hiding beats forbidden: a caller the subject is invisible to
      // gets the same 404 as a nonexistent id; only a caller who can already
      // SEE it (they hold a grant) learns "yes it exists, but not yours".
      return self(this).grantSubjectVisible(req.subject, tenantId) ? 'forbidden' : undefined
    }
    if (!SHARE_TIERS.includes(req.tier)) return 'invalid'
    const note = canonicalGrantNote(req.note)
    // S6 — a LINK grant: the server mints the token (never caller-supplied —
    // a guessable token would be a wall with a hole); "anyone with the link"
    // means anyone SIGNED IN who redeems it. Anonymous rendering through the
    // auth gate is the recorded production tail. One link per subject: a
    // re-mint rotates the token (the old link dies — revocation by rotation).
    if (req.audience.kind === 'link') {
      const token = randomBytes(16).toString('base64url')
      const rows = grants.filter((g) => g.subject.kind === req.subject.kind && g.subject.id === req.subject.id)
      const existing = rows.find((g) => g.audience.kind === 'link')
      if (existing) {
        existing.audience = { kind: 'link', token }
        existing.tier = req.tier
        existing.redeemedBy = [] // rotation invalidates every prior redemption
        if (note === undefined) delete existing.note
        else existing.note = note
        emit({ type: 'grant.changed', subject: req.subject, parties: [existing.granterTenant] })
        persist()
        return publicGrant(existing)
      }
      if (rows.length >= MAX_GRANTS_PER_SUBJECT) return 'capped'
      const g: StoredGrant = {
        id: `grant-${(kernelState.seq.grant += 1)}`,
        subject: { kind: req.subject.kind, id: req.subject.id },
        audience: { kind: 'link', token },
        tier: req.tier,
        ...(note === undefined ? {} : { note }),
        grantedBy: tenantName(tenantId),
        grantedAt: Date.now(),
        granterTenant: tenantId,
        audienceTenant: '',
        redeemedBy: [],
      }
      grants.push(g)
      emit({ type: 'grant.changed', subject: g.subject, parties: [tenantId] })
      persist()
      return publicGrant(g)
    }
    const audienceTenant = req.audience.kind === 'principal' ? req.audience.principalId : req.audience.orgId
    if (!audienceTenant || !accounts.tenants.has(audienceTenant)) return 'invalid'
    if (audienceTenant === 'tenant-personal' && (!NATIVE || self(this).capabilities().features.authGate)) return 'invalid'
    if (tenantReadsAs(tenantId, audienceTenant)) return 'invalid' // sharing to yourself/your own seat is a no-op ask
    const rows = grants.filter((g) => g.subject.kind === req.subject.kind && g.subject.id === req.subject.id)
    if (rows.length >= MAX_GRANTS_PER_SUBJECT) return 'capped'
    // One live grant per (subject, audience): a re-grant replaces the tier/note
    // rather than accreting rows (the commission re-grant pattern).
    const existing = rows.find((g) => g.audienceTenant === audienceTenant)
    if (existing) {
      // S5 — an ESCALATION re-rings the audience (a widened capability is news;
      // a lateral or narrowing re-grant is not — silence over noise).
      const escalated = tierRank(req.tier) > tierRank(existing.tier)
      existing.tier = req.tier
      if (note === undefined) delete existing.note
      else existing.note = note
      emit({ type: 'grant.changed', subject: req.subject, parties: [existing.granterTenant, audienceTenant] })
      if (escalated) {
        notifyTenants([audienceTenant], tenantId, {
          kind: 'social.shared',
          actor: existing.grantedBy,
          subjectKind: existing.subject.kind,
          subjectId: existing.subject.id,
          subjectName: self(this).commonsSubjectFace(existing.subject).name,
        })
      }
      persist()
      return publicGrant(existing)
    }
    const g: StoredGrant = {
      id: `grant-${(kernelState.seq.grant += 1)}`,
      subject: { kind: req.subject.kind, id: req.subject.id },
      audience: req.audience,
      tier: req.tier,
      ...(note === undefined ? {} : { note }),
      grantedBy: tenantName(tenantId),
      grantedAt: Date.now(),
      granterTenant: tenantId,
      audienceTenant,
    }
    grants.push(g)
    emit({ type: 'grant.changed', subject: g.subject, parties: [tenantId, audienceTenant] })
    // S5 — the share rings its audience (the inbox row carries only public faces).
    const face = self(this).commonsSubjectFace(g.subject)
    notifyTenants([audienceTenant], tenantId, {
      kind: 'social.shared',
      actor: g.grantedBy,
      subjectKind: g.subject.kind,
      subjectId: g.subject.id,
      subjectName: face.name,
    })
    persist()
    return publicGrant(g)
  },
  revokeGrant(grantId: string, tenantId: string): 'ok' | undefined {
    const i = grants.findIndex((g) => g.id === grantId)
    if (i < 0) return undefined
    const g = grants[i]
    if (!tenantWritesAs(tenantId, g.granterTenant) && !tenantReadsAs(tenantId, g.audienceTenant)) return undefined
    grants.splice(i, 1)
    emit({ type: 'grant.changed', subject: g.subject, parties: [g.granterTenant, g.audienceTenant] })
    persist()
    return 'ok'
  },
  grantedTier(ref: SocialEntityRef, viewerTenant: string): ShareTier | undefined {
    return socialSubjectSuspended(ref) ? undefined : grantedTierFor(ref, viewerTenant)
  },
  redeemGrant(token: string, tenantId: string): RedeemGrantResponse | undefined {
    const g = grants.find((x) => x.audience.kind === 'link' && x.audience.token === token)
    if (!g) return undefined
    if (socialSubjectSuspended(g.subject)) return undefined
    const set = g.redeemedBy ?? (g.redeemedBy = [])
    if (!set.includes(tenantId)) {
      set.push(tenantId)
      emit({ type: 'grant.changed', subject: g.subject, parties: [g.granterTenant, tenantId] })
      persist()
    }
    return { subject: { ...g.subject }, tier: g.tier }
  },
  anonymousSharedLinkView(token: string): {
    subject: { kind: SocialEntityKind; id: string }
    name: string
    kindLabel: string
    grantedBy: string
    grantedAt: number
    tier: 'view'
    note?: string
    summary?: string
    excerpts?: string[]
  } | undefined {
    if (typeof token !== 'string' || !token.trim()) return undefined
    const g = grants.find((x) => x.audience.kind === 'link' && x.audience.token === token)
    if (!g) return undefined
    if (socialSubjectSuspended(g.subject)) return undefined
    const row = self(this).grantSubjectRow(g.subject)
    if (row === undefined || row === 'unsupported') return undefined

    const validDiscussionChain = (discId: string): boolean => {
      const seen = new Set<string>()
      let cur = discussions.find((x) => x.id === discId)
      while (cur) {
        if (seen.has(cur.id)) return false
        seen.add(cur.id)
        if (socialSubjectSuspended({ kind: 'discussion', id: cur.id })) return false
        if (cur.anchor.ref.kind === 'principal') return isWallThread(cur)
        const anchorRow = self(this).grantSubjectRow(cur.anchor.ref)
        if (anchorRow === undefined || anchorRow === 'unsupported') return false
        if (socialSubjectSuspended(cur.anchor.ref)) return false
        if (cur.anchor.ref.kind === 'discussion') {
          cur = discussions.find((x) => x.id === cur!.anchor.ref.id)
          if (!cur) return false
          continue
        }
        if (cur.anchor.ref.kind === 'proposal') {
          const prop = socialProposals.find((x) => x.id === cur!.anchor.ref.id)
          if (!prop || socialSubjectSuspended(prop.subject)) return false
          const propTarget = self(this).grantSubjectRow(prop.subject)
          return propTarget !== undefined && propTarget !== 'unsupported'
        }
        return true
      }
      return false
    }

    if (g.subject.kind === 'discussion' && !validDiscussionChain(g.subject.id)) {
      return undefined
    }
    if (g.subject.kind === 'proposal') {
      const prop = socialProposals.find((x) => x.id === g.subject.id)
      if (!prop || socialSubjectSuspended(prop.subject)) return undefined
      const propTarget = self(this).grantSubjectRow(prop.subject)
      if (propTarget === undefined || propTarget === 'unsupported') return undefined
    }

    const sanitizeText = (raw: string | undefined, max = 220): string | undefined => {
      if (typeof raw !== 'string') return undefined
      const scrubbed = raw
        .replace(/\/shared\/[A-Za-z0-9_-]+/g, '/shared/[redacted]')
        .replace(/\bsl_[A-Za-z0-9_-]+\b/g, '[redacted]')
        .replace(/\btenant-[a-z0-9_-]+\b/gi, '[redacted]')
        .replace(/\b(?:br_live|rv_live|sk-ant|sk-proj)_[A-Za-z0-9_-]+\b/g, '[redacted]')
        .replace(/\s+/g, ' ')
        .trim()
      if (!scrubbed) return undefined
      return scrubbed.length > max ? `${scrubbed.slice(0, max - 1).trimEnd()}…` : scrubbed
    }

    const collectExcerpts = (lines: Array<string | undefined>): string[] | undefined => {
      const out: string[] = []
      for (const line of lines) {
        const clean = sanitizeText(line)
        if (!clean) continue
        out.push(clean)
        if (out.length >= 5) break
      }
      return out.length > 0 ? out : undefined
    }

    const face = self(this).commonsSubjectFace(g.subject)
    const kindLabels: Record<SocialEntityKind, string> = {
      project: 'Project',
      session: 'Conversation',
      artifact: 'Artifact',
      schedule: 'Routine',
      discussion: 'Discussion',
      proposal: 'Proposal',
      context: 'Context',
      principal: 'Profile',
    }

    let summary: string | undefined
    let excerpts: string[] | undefined

    switch (g.subject.kind) {
      case 'project': {
        const p = findProject(g.subject.id)
        const rawDescription = kernelState.graph.projectDescriptions[g.subject.id] ?? p?.description
        summary = sanitizeText(rawDescription)
        // Only surface Artifacts that carry their own active link grant,
        // so private unshared Artifacts inside a shared Project are never disclosed anonymously.
        const projectArtifacts = [...baseArtifacts(), ...kernelState.graph.extraArtifacts]
          .filter(
            (a) =>
              !artifactIsTrashed(a.id) &&
              (kernelState.graph.artifactProject[a.id] ?? a.projectId) === g.subject.id &&
              grants.some(
                (ag) =>
                  ag.audience.kind === 'link' &&
                  ag.subject.kind === 'artifact' &&
                  ag.subject.id === a.id &&
                  !socialSubjectSuspended(ag.subject),
              ),
          )
          .slice(0, 3)
          .map((a) => `Artifact: ${artifactWithMetadata(a).name}`)
        const openItems = openSubGoals
          .filter((item) => item.projectId === g.subject.id && item.status === 'open')
          .slice(0, 2)
          .map((item) => `Open work: ${item.subGoal}`)
        excerpts = collectExcerpts([rawDescription, ...projectArtifacts, ...openItems])
        break
      }
      case 'session': {
        const s = SESSIONS.find((x) => x.id === g.subject.id)
        summary = sanitizeText(s?.preview)
        const recentMessages = (s?.messages ?? [])
          .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0)
          .slice(-3)
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        excerpts = collectExcerpts(recentMessages)
        break
      }
      case 'artifact': {
        const a = findArtifact(g.subject.id)
        const body = artifactBodyOf(g.subject.id)
        summary = sanitizeText(a?.excerpt)
        const lines: Array<string | undefined> = []
        if (body?.type === 'doc') {
          for (const block of body.blocks) {
            if ('h' in block) lines.push(block.h)
            else if ('p' in block) lines.push(block.p)
            else if ('ul' in block) lines.push(block.ul.join(' · '))
            else if ('code' in block) lines.push(block.code.join(' '))
            else if ('email' in block) lines.push(`Subject: ${block.email.subject}`)
            if (lines.length >= 5) break
          }
        } else if (body?.type === 'sheet') {
          lines.push(body.columns.join(' | '))
          for (const r of body.rows.slice(0, 4)) {
            lines.push(r.map((cell) => sheetCellSource(cell)).join(' | '))
          }
        } else if (body?.type === 'workbook') {
          for (const sheet of body.sheets.slice(0, 5)) {
            lines.push(`${sheet.name}: ${sheet.columns.join(' | ')}`)
          }
        } else if (body?.type === 'slides') {
          for (const slide of body.slides.slice(0, 5)) {
            lines.push(slide.bullets.length ? `${slide.title} — ${slide.bullets[0]}` : slide.title)
          }
        } else if (body?.type === 'figure') {
          lines.push(body.headline, body.caption)
        }
        excerpts = collectExcerpts(lines)
        break
      }
      case 'schedule': {
        const t = schedules.find((x) => x.id === g.subject.id)
        summary = sanitizeText([t?.cadence, t?.subtitle].filter(Boolean).join(' · '))
        excerpts = collectExcerpts([
          t?.subtitle,
          t?.prompt,
          ...(t?.steps ?? []).slice(0, 3).map((step, idx) => `${idx + 1}. ${step.action}`),
        ])
        break
      }
      case 'discussion': {
        const d = discussions.find((x) => x.id === g.subject.id)
        summary = sanitizeText(d?.posts[0]?.body)
        excerpts = collectExcerpts((d?.posts ?? []).slice(0, 5).map((p) => `${p.author}: ${p.body}`))
        break
      }
      case 'proposal': {
        const p = socialProposals.find((x) => x.id === g.subject.id)
        summary = sanitizeText(p?.delta.kind === 'suggestion' ? p.delta.text : `Proposed ${p?.delta.kind ?? 'change'}`)
        const review = p ? discussions.find((d) => d.id === p.discussionId) : undefined
        excerpts = collectExcerpts((review?.posts ?? []).slice(0, 5).map((post) => `${post.author}: ${post.body}`))
        break
      }
      default:
        break
    }

    const grantedBy = accounts.tenants.has(g.granterTenant) ? tenantName(g.granterTenant) : g.grantedBy
    const cleanNote = sanitizeText(g.note, MAX_GRANT_NOTE_CHARS)
    return {
      subject: { kind: g.subject.kind, id: g.subject.id },
      name: sanitizeText(face.name, 200) ?? face.name,
      kindLabel: kindLabels[g.subject.kind],
      grantedBy,
      grantedAt: g.grantedAt,
      tier: 'view',
      ...(cleanNote !== undefined ? { note: cleanNote } : {}),
      ...(summary !== undefined ? { summary } : {}),
      ...(excerpts !== undefined ? { excerpts } : {}),
    }
  },
  socialSubjectProposable(ref: SocialEntityRef, tenantId: string): boolean {
    const canon = canonicalSocialRef(ref)
    if (!canon) return false
    const row = self(this).grantSubjectRow(canon)
    if (row === undefined || row === 'unsupported') return false
    if (ownsGrantSubject(row, tenantId)) return true
    if ((row as { shared?: boolean }).shared === true) return true
    const held = grantedTierFor(canon, tenantId)
    return held !== undefined && tierPermits(held, 'propose')
  },
  listSocialProposals(ref: SocialEntityRef, viewerTenant: string): SocialProposal[] {
    if (socialSubjectSuspended(ref)) return []
    const rows = socialProposals.filter((p) => p.subject.kind === ref.kind && p.subject.id === ref.id)
    const band = (p: StoredSocialProposal) => (p.state === 'offered' ? 0 : 1)
    return [...rows]
      .sort((a, b) => band(a) - band(b) || (b.landingNumber ?? 0) - (a.landingNumber ?? 0) || b.offeredAt - a.offeredAt)
      .map((p) => publicSocialProposal(p, viewerTenant))
  },
  getSocialProposal(id: string, viewerTenant: string): SocialProposal | undefined {
    const p = socialProposals.find((x) => x.id === id)
    if (!p || !self(this).grantSubjectVisible(p.subject, viewerTenant)) return undefined
    return publicSocialProposal(p, viewerTenant)
  },
  getSocialProposalCreation(id: string, tenantId: string): SocialProposal | 'invalid' | undefined {
    const p = socialProposals.find((candidate) => candidate.id === id)
    if (!p) return undefined
    if (p.offererTenant !== tenantId) return 'invalid'
    if (!self(this).grantSubjectVisible(p.subject, tenantId)) return undefined
    return publicSocialProposal(p, tenantId)
  },
  landSocialProposal(id: string, tenantId: string): SocialProposal | 'forbidden' | 'closed' | 'stale' | 'inapplicable' | undefined {
    const p = socialProposals.find((x) => x.id === id)
    if (!p || !self(this).grantSubjectVisible(p.subject, tenantId)) return undefined
    const row = self(this).grantSubjectRow(p.subject)
    if (row === undefined || row === 'unsupported' || !ownsGrantSubject(row, tenantId)) return 'forbidden'
    if (p.state !== 'offered') return 'closed'
    // The proposal's subject wall grants the consent decision, not arbitrary
    // authority over every id embedded in a relation op. Re-run the canonical
    // cross-tenant op wall for the actual landing principal.
    if (p.delta.kind === 'relation-op' && self(this).opDeniedForTenant(p.delta.op, tenantId)) return 'inapplicable'
    // Old snapshots can carry a schedule delta offered before cadence/timezone
    // became strict. Re-check at effect time so review never turns that legacy
    // row into a 500 or a partially applied definition.
    if (p.delta.kind === 'schedule-patch' && !isSchedulePatch(p.delta.patch)) return 'inapplicable'
    if (p.delta.kind === 'artifact-patch') {
      const artifact = findArtifact(p.subject.id)
      if (!artifact || normalizeArtifactName(artifact.name) !== artifact.name) return 'inapplicable'
    }
    if (socialProposalIsStale(p)) return 'stale'
    return commitMutationBatch(() => {
      // Landing runs the REAL mutator for every applying kind — the same call the
      // owner's own editor makes, never a parallel write path. The batch folds
      // its resource write, ledger verdict, bell, and events into one snapshot.
      if (p.delta.kind === 'relation-op') self(this).applyRelationOp(p.delta.op, tenantId)
      if (p.delta.kind === 'schedule-patch') self(this).updateSchedule(p.subject.id, p.delta.patch, p.baseRevision)
      if (p.delta.kind === 'artifact-patch') {
        // Freeze the pre-image BEFORE applying: once landed the row is history,
        // and history cannot be recomputed from a body that has since moved on.
        p.appliedBase = p.offeredBase ?? artifactBlockTextOf(p.subject.id, p.delta.block)
        self(this).updateArtifactBlock(p.subject.id, p.delta.block, p.delta.text, p.baseRevision)
      }
      p.state = 'landed'
      // ONE landing ledger per subject (the consolidation, 2026-07-21): a project's
      // L# sequence is shared with its contribution ledger — both landing paths
      // derive one-past-the-highest across BOTH, so the merged Changes panel reads
      // as a single history. Derived from the ledgers themselves (never a counter),
      // so a restored snapshot can't double-assign.
      p.landingNumber = nextLandingNumber(p.subject)
      emit({ type: 'social-proposal.changed', proposalId: p.id, subject: p.subject })
      // S5 — the verdict rings the OFFERER (the D25 two-party loop).
      notifyTenants([p.offererTenant], tenantId, {
        kind: 'social.landed',
        actor: tenantName(tenantId),
        subjectKind: p.subject.kind,
        subjectId: p.subject.id,
        subjectName: self(this).commonsSubjectFace(p.subject).name,
      })
      persist()
      return publicSocialProposal(p, tenantId)
    })
  },
  declineSocialProposal(id: string, tenantId: string): SocialProposal | 'forbidden' | 'closed' | undefined {
    const p = socialProposals.find((x) => x.id === id)
    if (!p || !self(this).grantSubjectVisible(p.subject, tenantId)) return undefined
    const row = self(this).grantSubjectRow(p.subject)
    if (row === undefined || row === 'unsupported' || !ownsGrantSubject(row, tenantId)) return 'forbidden'
    if (p.state !== 'offered') return 'closed'
    return commitMutationBatch(() => {
      p.state = 'declined'
      emit({ type: 'social-proposal.changed', proposalId: p.id, subject: p.subject })
      // S5 — the polite no rings the offerer too.
      notifyTenants([p.offererTenant], tenantId, {
        kind: 'social.declined',
        actor: tenantName(tenantId),
        subjectKind: p.subject.kind,
        subjectId: p.subject.id,
        subjectName: self(this).commonsSubjectFace(p.subject).name,
      })
      persist()
      return publicSocialProposal(p, tenantId)
    })
  },
  commonsSubjectFace(ref: SocialEntityRef): { name: string; blurb?: string; turns?: { role: 'user' | 'assistant'; text: string }[]; artifactKind?: ArtifactKind } {
    switch (ref.kind) {
      case 'project': {
        const p = findProject(ref.id)
        return { name: p?.name ?? ref.id, ...(p?.description ? { blurb: p.description } : {}) }
      }
      case 'session': {
        const s = SESSIONS.find((x) => x.id === ref.id)
        // A conversation previews AS conversation: the last two turns ride the
        // embed (trimmed — the card is a teaser, the session page the door).
        const turns = (s?.messages ?? [])
          .slice(-2)
          .filter((m) => m.content.trim())
          .map((m) => ({ role: m.role, text: m.content.slice(0, 200) }))
        return { name: s?.title ?? ref.id, ...(s?.preview ? { blurb: s.preview } : {}), ...(turns.length ? { turns } : {}) }
      }
      case 'schedule': {
        const t = schedules.find((x) => x.id === ref.id)
        return { name: t?.name ?? ref.id, ...(t?.cadence ? { blurb: t.cadence } : {}) }
      }
      case 'artifact': {
        const a = findArtifact(ref.id)
        return { name: a?.name ?? ref.id, ...(a?.kind ? { artifactKind: a.kind } : {}) }
      }
      case 'context': {
        const c = contextRegistry.snapshot(defaultTenantId()).contexts.find((x) => x.id === ref.id)
        return { name: c?.label ?? ref.id }
      }
      case 'discussion': {
        const d = discussions.find((x) => x.id === ref.id)
        return { name: d ? discussionTitle(d.posts[0]?.body) : ref.id }
      }
      case 'proposal': {
        const p = socialProposals.find((x) => x.id === ref.id)
        return { name: p ? `Proposal on ${p.subject.kind} ${p.subject.id}` : ref.id }
      }
      case 'principal':
        // A person's face IS their display name — it is already the public
        // handle, so there is nothing to resolve and nothing to redact.
        return { name: ref.id }
    }
  },
  listCommons(tenantId: string, opts?: { includeMuted?: boolean }): CommonsItem[] {
    const items: CommonsItem[] = []
    const rootOf = (ref: SocialEntityRef) =>
      discussions.find((d) => d.anchor.ref.kind === ref.kind && d.anchor.ref.id === ref.id && d.anchor.locus === undefined)
    // The caller's own relationships, read once per feed rather than per item.
    const viewedAt = new Map((views.get(tenantId) ?? []).map((v) => [v.key, v.at]))
    const followed = follows.get(tenantId)
    const push = (
      base: Omit<CommonsItem, 'subjectName' | 'subjectBlurb' | 'discussionId' | 'commentCount' | 'likes'> & {
        /** The acting tenant — server-private; it never reaches the wire, only
         *  the viewer-relative `mine` it decides (the REDACTED-face rule). */
        actorTenant?: string
        /** The item's OWN thread, when it has one (S8 posts). Absent = look the
         *  subject's root thread up, which is what a share/landing wants. */
        thread?: StoredDiscussion
      },
    ) => {
      const { actorTenant, thread, ...item } = base
      const face = self(this).commonsSubjectFace(item.subject)
      // S8 — a POST carries its own thread: the utterance and the conversation
      // under it are one object, so there is no separate root to look up (and
      // looking one up by subject would find some OTHER post by the same
      // author, since every post shares the anchor).
      const root = thread ?? rootOf(item.subject)
      const likedBy = commonsLikes.get(item.id)
      const seen = viewedAt.get(watchKey(item.subject))
      items.push({
        ...item,
        subjectName: face.name,
        ...(face.blurb ? { subjectBlurb: face.blurb } : {}),
        ...(face.turns ? { subjectTurns: face.turns } : {}),
        ...(face.artifactKind ? { subjectArtifactKind: face.artifactKind } : {}),
        ...(root ? { discussionId: root.id } : {}),
        // For a post the opening entry IS the card's text, so it is not one of
        // the "comments" the count promises; for a share/landing every post in
        // the subject's root thread is.
        commentCount: Math.max(0, (root?.posts.length ?? 0) - (item.kind === 'post' ? 1 : 0)),
        // The lens signals (S4, + `followed` in S7). Each is the READER's
        // relationship, so each is computed here and absent when it doesn't
        // hold. `followed` is the only one keyed on the ACTOR rather than the
        // subject — which is precisely what makes it a social feed.
        ...(actorTenant !== undefined && tenantReadsAs(tenantId, actorTenant) ? { mine: true } : {}),
        likes: likedBy?.size ?? 0,
        ...(likedBy?.has(tenantId) ? { liked: true } : {}),
        ...(watches.get(watchKey(item.subject))?.has(tenantId) ? { watched: true } : {}),
        ...(seen !== undefined ? { viewedAt: seen } : {}),
        ...(followed?.has(item.actor) ? { followed: true } : {}),
      })
    }
    // S5 earmuff — the viewer's own filter. `includeMuted` exists for the ONE
    // caller that must not honor it: the profile's publisher-existence check
    // (S7). Muting somebody is an earmuff, never a wall — but that check asked
    // the muted feed whether a name publishes, so muting a person whose only
    // public face was their publishes made their PROFILE 404, i.e. erased them.
    // A mute silences what someone says; it must not unmake who they are.
    const muted = opts?.includeMuted === true ? undefined : mutes.get(tenantId)
    for (const g of grants) {
      if (g.note === undefined) continue
      if (muted?.has(g.grantedBy)) continue
      if (!self(this).grantSubjectVisible(g.subject, tenantId)) continue
      push({ id: `share:${g.id}`, kind: 'share', at: g.grantedAt, actor: g.grantedBy, actorTenant: g.granterTenant, note: g.note, subject: g.subject })
    }
    // ── S8: the posts ────────────────────────────────────────────────────────
    // Every wall thread is a feed item. Its subject is the AUTHOR's principal,
    // so the card's door is their profile and the `followed` lens (keyed on the
    // actor) turns the square into a Following timeline for free.
    for (const d of discussions) {
      if (!isWallThread(d)) continue
      const opening = d.posts[0]
      if (!opening) continue
      if (muted?.has(d.openedBy)) continue
      if (!self(this).discussionReadableBy(d, tenantId)) continue
      push({
        id: `post:${d.id}`,
        kind: 'post',
        at: opening.at,
        actor: d.openedBy,
        actorTenant: d.openerTenant,
        note: opening.body,
        subject: { kind: 'principal', id: d.anchor.ref.id },
        thread: d,
      })
    }
    for (const p of socialProposals) {
      if (p.state !== 'landed') continue
      if (muted?.has(p.offeredBy)) continue
      if (!self(this).grantSubjectVisible(p.subject, tenantId)) continue
      push({ id: `landing:${p.id}`, kind: 'landing', at: p.offeredAt, actor: p.offeredBy, actorTenant: p.offererTenant, landingNumber: p.landingNumber, subject: p.subject })
    }
    return items.sort((a, b) => b.at - a.at)
  },
  setWatch(subject: SocialEntityRef, tenantId: string, watching: boolean): WatchState {
    const key = watchKey(subject)
    const set = watches.get(key) ?? new Set<string>()
    if (set.has(tenantId) === watching) return { watching }
    if (watching) set.add(tenantId)
    else set.delete(tenantId)
    if (set.size > 0) watches.set(key, set)
    else watches.delete(key)
    emit({ type: 'watch.changed', tenantId, subject })
    persist()
    return { watching }
  },
  watchState(subject: SocialEntityRef, tenantId: string): WatchState {
    return { watching: watches.get(watchKey(subject))?.has(tenantId) ?? false }
  },
  commonsLikeState(itemId: string, tenantId: string): CommonsLikeState | undefined {
    const subject = self(this).commonsItemSubject(itemId)
    if (!subject || !self(this).grantSubjectVisible(subject, tenantId)) return undefined
    const set = commonsLikes.get(itemId)
    return { likes: set?.size ?? 0, liked: set?.has(tenantId) ?? false }
  },
  setCommonsLike(itemId: string, tenantId: string, liked: boolean): CommonsLikeState | undefined {
    const subject = self(this).commonsItemSubject(itemId)
    if (!subject || !self(this).grantSubjectVisible(subject, tenantId)) return undefined
    const set = commonsLikes.get(itemId) ?? new Set<string>()
    if (set.has(tenantId) === liked) return { likes: set.size, liked }
    if (liked) set.add(tenantId)
    else set.delete(tenantId)
    if (set.size > 0) commonsLikes.set(itemId, set)
    else commonsLikes.delete(itemId)
    emit({ type: 'commons-like.changed', itemId, subject })
    persist()
    return { likes: set.size, liked }
  },
  commonsItemSubject(itemId: string): SocialEntityRef | undefined {
    const [kind, ...rest] = itemId.split(':')
    const id = rest.join(':')
    if (kind === 'share') return grants.find((g) => g.id === id && g.note !== undefined)?.subject
    if (kind === 'landing') {
      const p = socialProposals.find((x) => x.id === id && x.state === 'landed')
      return p?.subject
    }
    // A post's subject is its author's own principal — the same ref the feed
    // item carries. Gated on `isWallThread` for the reason the other two are
    // gated: a DM is principal-anchored too, and it is not a feed item.
    if (kind === 'post') {
      const d = discussions.find((x) => x.id === id)
      return d !== undefined && isWallThread(d) ? d.anchor.ref : undefined
    }
    return undefined
  },
  recordView(subject: SocialEntityRef, tenantId: string): void {
    if (!self(this).grantSubjectVisible(subject, tenantId)) return
    const key = watchKey(subject)
    const rows = (views.get(tenantId) ?? []).filter((v) => v.key !== key)
    rows.unshift({ key, kind: subject.kind, id: subject.id, at: Date.now() })
    views.set(tenantId, rows.slice(0, MAX_VIEWS_PER_TENANT))
    persist()
  },
  listNotifications(tenantId: string): AppNotification[] {
    const muted = mutes.get(tenantId)
    return notifications
      .filter((x) => tenantReadsAs(tenantId, x.tenantId))
      .filter((x) => !muted?.has(x.actor)) // S5 earmuff — the bell honors the mute too
      // Inbox doors are projections, not another home for a retained subject.
      // Keep the stored history/read state so restoration is reversible.
      .filter((x) => !((x.subjectKind === 'artifact' || x.subjectKind === 'discussion' || x.subjectKind === 'proposal') &&
        x.subjectId && socialSubjectSuspended({ kind: x.subjectKind, id: x.subjectId })) &&
        !(x.discussionId && socialSubjectSuspended({ kind: 'discussion', id: x.discussionId })))
      .map(({ tenantId: _recipient, actorTenant: _actor, postId: _post, ...pub }) => pub)
      .reverse()
  },
  notificationReadState(tenantId: string, ids: readonly string[]): NotificationReadState[] {
    const named = new Set(ids)
    return notifications
      .filter((row) => named.has(row.id) && tenantReadsAs(tenantId, row.tenantId))
      .map((row) => ({ id: row.id, read: row.read }))
  },
  markNotificationsRead(tenantId: string, ids?: string[]): AppNotification[] {
    const named = ids ? new Set(ids) : null
    // Invalidate per RECIPIENT tenant, not per caller: a member settling an org
    // row must reach the org's other member streams (which gate on the row's
    // tenant through the same union), not just their own.
    const touched = new Set<string>()
    for (const x of notifications) {
      if (!tenantReadsAs(tenantId, x.tenantId) || x.read) continue
      if (named && !named.has(x.id)) continue
      x.read = true
      touched.add(x.tenantId)
    }
    if (touched.size > 0) {
      for (const t of touched) emit({ type: 'notification.changed', tenantId: t })
      persist()
    }
    return self(this).listNotifications(tenantId)
  },
}
