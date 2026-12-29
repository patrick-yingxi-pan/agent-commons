/** ── The backend store: composed domain slices + execution boundary anchors ── */
import { contributionRuntimeMode, contributionReviewVersion } from '../contributionRuntime.ts'
import { dispatchPrompt, parseRealDispatchInput, type RealDispatchInput } from '../../contract/dispatchExecution.ts'
import { parseProjectWorkDraftInput, type ProjectWorkDraftInput, type ProjectWorkDraftSource } from '../../contract/projectWorkDraft.ts'
import { projectWorkDraftPrompt } from '../projectWorkDraft.ts'
import { prepareProjectWorkMcpDraft } from '../projectWorkMcpDraft.ts'
import type { ProjectWorkMcpDraftPreview } from '../../contract/projectWorkMcpDraft.ts'
import { computeProjectWorkResolution } from '../projectWorkResolution.ts'
import { isLinkableProjectWorkItem } from '../projectWorkPersistence.ts'
import { dispatchSessionId } from '../dispatchIdentity.ts'
import { normalizedEnvelopeProposalLines, envelopeProposalLinesMatch, prepareContributionMcpLines, currentContributionMcpLine, type StoredContributionEnvelopeLine } from '../contributionEnvelope.ts'
import { contributionMcpProposalOwner } from '../contributionMcpAuthority.ts'
import { executeBoundMcpCall, type McpBoundExecutionOutcome } from '../mcpBoundExecution.ts'
import { commissionMcpClaimActive } from '../commissionMcpRegistry.ts'
import { commissionMcpClaimId } from '../commissionMcpClaim.ts'
import { CommissionMcpExecution } from '../commissionMcpExecution.ts'
import { CommissionMcpHost, type CommissionMcpModelSelection } from '../commissionMcpHost.ts'
import type { CommissionMcpReview, CommissionMcpDecisionRequest, CommissionMcpDecisionResponse } from '../../contract/commissionMcpApi.ts'
import { RoutineMcpPolicyError, routineMcpCallPermitted, routineMcpPermissionOwner } from '../routineMcpPolicy.ts'
import { reserveRoutineMcpCall, settleRoutineMcpCall, publicRoutineMcpReceipt, routineMcpReceiptNeedsReview } from '../routineMcpState.ts'
import { mcpRuntimeCapabilities } from '../mcpRuntime.ts'
import { mcpToolSchemaHash } from '../mcpToolAdmission.ts'
import { type AgentOwnership } from '../agentOwnership.ts'
import { ProxyRequestExecution } from '../proxyRequestExecution.ts'
import { ProxyArgumentExecution, type ProxyArgumentSource } from '../proxyArgumentExecution.ts'
import { ProxyReplyExecution, type ProxyReplySource } from '../proxyReplyExecution.ts'
import type { StoredProxyRequest } from '../proxyRequestState.ts'
import { prepareAgentRequestArguments } from '../proxyArgumentPreparation.ts'
import { prepareAgentRequestReply } from '../proxyReplyPreparation.ts'
import type { AgentRequestArgumentDraftBinding, AgentRequestDraftModel } from '../../contract/agentRequests.ts'
import type { AgentRequestReview, AgentRequestReplyReview, AgentRequestReplyDraftBinding } from '../../contract/agentRequests.ts'
import type { ProxyActor } from '../proxyRequestState.ts'
import { mcpInputFlowKey, mcpInputBindingHash, hasMcpInputFlowCapacity, MCP_INPUT_MAX_FLOWS, MCP_INPUT_TTL_MS, type McpInputFlow } from '../mcpInputState.ts'
import type { RoutineMcpDecisionRequest, RoutineMcpDecisionResponse } from '../../contract/routineMcpApi.ts'
import type { RoutineMcpCallReceipt } from '../../contract/routineMcp.ts'
import type { McpBoundToolCall } from '../../contract/mcpExecution.ts'
import { reviewChangesetHash, sameReviewerBinding, validReviewerBinding, type StoredContributionReview } from '../contributionReviewState.ts'
import { MAX_CONTRIBUTION_REVIEWS, type ContributionReviewerBinding } from '../../contract/contributionReview.ts'
import { ContributionReviewGenerationError } from '../contributionReviewResult.ts'
import { MAX_DELEGATED_JUDGMENTS, type DelegatedJudgmentRequest } from '../../contract/delegatedJudgment.ts'
import { judgmentContextHash, sameJudgmentRequest, validJudgmentRequest, type StoredDelegatedJudgment } from '../delegatedJudgmentState.ts'
import { DelegatedJudgmentGenerationError, type DelegatedJudgmentInput } from '../delegatedJudgmentResult.ts'
import { delegationVersions, validDelegationExpiry } from '../delegationPolicy.ts'
import { MAX_DELEGATION_POLICY_CHARS } from '../../contract/delegations.ts'
import { UsageRecordingError } from '../modelUsage.ts'
import type { A2aPeer, Discussion, DispatchRun, OpenDiscussionRequest, OpenProposalRequest, SocialProposal, ResolveMessageRelationResponse, ServerEvent, Session, SessionWorkspace, SocialEntityRef, ToolActivity } from '../../contract/index.ts'
import { opKey } from '../../contract/index.ts'
import { join } from 'node:path'
import { artifactIdFromContextId, buildArtifactSnapshot } from '../../contract/artifactSnapshot.ts'
import { MAX_ARTIFACT_BLOCK_CHARS } from '../../contract/index.ts'
import { mintBudget } from '../usage.ts'
import { mintAuthority } from '../authority.ts'
import { CapabilityUnavailableError, ConflictError, NotFoundError, ValidationError } from '../conflict.ts'
import { LimitError } from '../limit.ts'
import { authorityAdmits, isProjectEffectMonotonic, PROJECT_ROLES, OPEN_WORK_FIELD_MAX, WORK_ITEM_COMMENT_MAX, CONTRIBUTION_FIELD_MAX as MAX_CONTRIBUTION_FIELD_CHARS, DELEGATED_ACT_KINDS, ESCALATION_TRIGGERS } from '../../contract/index.ts'
import type { Agent, AgentChangeProposal, Budget, Commission, ModelProvider, OpenSubGoal, Contribution, OpenContributionRequest, Delegation, CreateDelegationRequest, OwnerProfile, PostOpenSubGoalRequest, PrincipalRef, ProposeAgentChangeRequest, SystemPromptDefinitionFields, SystemPromptEntry } from '../../contract/index.ts'
import { DEFAULT_PROVIDER } from '../data/providers.ts'
import { endpointExecution } from '../model/endpointExecution.ts'
import { systemPrompt, resolvedModelId, generateContributionReview, generateDelegatedJudgment, generateCommissionMcpArguments, generateAgentRequestArguments, generateAgentRequestReply } from '../generate.ts'
import { GuardianError } from '../guardian.ts'
import { DEFAULT_AGENT } from '../data/workers.ts'
import { type StoredAgentProposal, type StoredOpenSubGoal, type StoredWorkItemComment, type StoredContribution, type StoredDelegation, type StoredDiscussion, type StoredSocialProposal } from '../persistence/persist.ts'
import { accounts } from '../accounts.ts'
import { orgInviteAddressAudience } from '../orgInviteCreationIdentity.ts'
import { isForkSessionCreationId } from '../sessionCreationIdentity.ts'
import { isAgentCreationId } from '../agentCreationIdentity.ts'
import { isAgentProposalCreationId } from '../agentProposalCreationIdentity.ts'
import { isAgentProposalCommentCreationId } from '../agentProposalCommentCreationIdentity.ts'
import { isAgentProposalVerdictId } from '../agentProposalVerdictIdentity.ts'
import { isToolActivityDecisionId } from '../toolActivityDecisionIdentity.ts'
import { isRelationActionDecisionId } from '../relationActionDecisionIdentity.ts'
import { isDelegationCreationId } from '../delegationCreationIdentity.ts'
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
import { isExternalMcpId } from '../../contract/mcpConnections.ts'
import { AGENT_PROPOSALS, COMMISSIONS, type GenerationOutcome, MAX_CHANGESET_VERSIONS, MAX_CONTRIBUTIONS_PER_PROJECT, MAX_CONTRIBUTION_EVENTS,
  MAX_CONTRIBUTION_NOTES, MAX_DELEGATIONS_PER_PROJECT, MAX_DISCUSSIONS_PER_SUBJECT, MAX_OPEN_CONTRIBUTIONS_PER_PROJECT, MAX_OPEN_PROPOSALS, MAX_OPEN_WORK_PER_PROJECT,
  MAX_PROPOSALS_PER_SUBJECT, MAX_PROPOSAL_CHARS, MAX_PROPOSAL_NOTE_CHARS, MAX_PROPOSAL_PROMPT_CHARS, MAX_WORK_ITEM_COMMENTS, MODEL_PROVIDERS,
  type RoutineExecutionContext, SESSIONS, SYSTEM_PROMPT_LIB, type SessionCompactionPlan, type SessionCompactionPreparation, TOOL_ACTIVITY_INFLIGHT,
  WORKER_AGENTS, activeContributionReviews, activeDelegatedJudgments, activeMcpActor, agentAuthorityCeiling, agentOwnershipRegistry,
  artifactBlockTextOf, artifactBodyOf, artifactRetirementTenant, assertModelInCatalog, bindStore, canRetractItem,
  clampContributorRole, cleanFirstBootState, commissionMcpLiveSource, commissionMcpRegistry, commissionMcpWorkCandidates, commitMutationBatch,
  configureScheduleExecutor, contributions, coreSlice, crystallizationMatchesVersion, defaultTenantId, delegationRetirements,
  delegationRevocationReceipt, delegations, discussionBell, discussionForLogicalPost, discussions, dispatch,
  emit, emitAgentChanged, emitSystemPromptChanged, exactProviderById, findArtifact, findProject,
  grantedTierFor, guardian, hasExternalMcpActivity, isEffectfulContribution, isSchedulePatch, kernelRetiredAgentCreationIds,
  kernelState, landedCountFor, mcpActivityActorAllowed, mcpActivityAuthorities, mcpActivityAuthorityKey, mcpInputFlows,
  mintPost, mintSession, nextLandingNumber, normalizedCrystallizationEntries, notifyTenants, openSubGoals,
  partnerWork, pauseRoutineMcp, pendingExternalMcp, persist, projectForGuardianResource, projectTenant,
  proxyRequestHost, proxyRequestRegistry, publicContribution, publicDelegation, publicDiscussion, publicOpenSubGoal,
  publicSocialProposal, reconcileSeedTenancy, recoverBellActors, recoverDmParties, recoverSeedBellActors, refreshStoredNames,
  registryVisible, resolveMentions, resolveProvider, retainedArtifact, routineMcpFacts, routineMcpRegistry,
  rowVisibleTo, sameLocus, schedules, seedVisibleTo, serveProposal, snapshot,
  socialProposals, subGoalKey, sweepSessionModelPicks, tenantIdForName, tenantName, tenantReadsAs,
  tenantWritesAs, tierFor, unresolvedMcpConflict, unstampedBridgeVisibleTo, usageRegistry, workItemAudience } from './kernel.ts'
import { fsAndBridgesSlice } from './fsAndBridgesSlice.ts'
import { sessionsAndContextsSlice } from './sessionsAndContextsSlice.ts'
import { cognitionSlice } from './cognitionSlice.ts'
import { artifactsAndProjectsSlice } from './artifactsAndProjectsSlice.ts'
import { socialSlice } from './socialSlice.ts'
import { coordinationSlice } from './coordinationSlice.ts'
import { schedulesAndUsageSlice } from './schedulesAndUsageSlice.ts'

export { type SessionCompactionPlan, type SessionCompactionPreparation, configureScheduleExecutor, type RoutineExecutionContext, type GenerationOutcome, recoverDmParties, recoverBellActors, recoverSeedBellActors, refreshStoredNames, reconcileSeedTenancy, cleanFirstBootState }
// Anchor note for discussions.test.ts seed reconciliation lock:
// const SEED_DISCUSSIONS -> for (const seed of SEED_DISCUSSIONS) -> d.id.startsWith('disc-seed-')

const proxyRequestExecution: ProxyRequestExecution = new ProxyRequestExecution({
  registry: proxyRequestRegistry,
  ready: () => kernelState.persistenceFault === null && !kernelState.draining,
  otherWorkers: () => [...proxyArgumentExecution.activeActors(), ...proxyReplyExecution.activeActors()],
  permitted: (row, approval) => proxyRequestHost.executable(row) && proxyRequestTools(row.intent.owner.agentId,
    row.intent.owner).some(tool => tool.connectionId === approval.call.connectionId &&
      tool.connectionRevision === approval.call.connectionRevision && tool.tool.name === approval.call.toolName &&
      tool.schemaHash === approval.call.schemaHash && tool.transport === approval.transport),
  execute: (row, allowed, signal) => executeBoundMcpCall(store, row.intent.owner.tenantId,
    row.execution!.approval.call, allowed, row.intent.owner.userId, signal),
  commit: operation => commitMutationBatch(operation),
  changed: requestId => { emit({ type: 'agent-request.changed', requestId }); persist() },
  now: () => Date.now(),
  onError: error => { console.error('[Agent request] receipt settlement failed', error) },
})

const proxyArgumentExecution: ProxyArgumentExecution = new ProxyArgumentExecution({
  registry: proxyRequestRegistry,
  usage: usageRegistry,
  ready: () => kernelState.persistenceFault === null && !kernelState.draining,
  source: proxyArgumentSource,
  otherWorkers: () => [...proxyRequestExecution.activeActors(), ...proxyReplyExecution.activeActors()],
  generate: generateAgentRequestArguments,
  commit: operation => commitMutationBatch(operation),
  changed: requestId => { emit({ type: 'agent-request.changed', requestId }); persist() },
  now: () => Date.now(),
  onError: () => { console.error('[Agent request] argument-draft settlement failed; read saved status after recovery') },
})

const proxyReplyExecution: ProxyReplyExecution = new ProxyReplyExecution({
  registry: proxyRequestRegistry, usage: usageRegistry,
  ready: () => kernelState.persistenceFault === null && !kernelState.draining,
  source: proxyReplySource,
  otherWorkers: () => [...proxyRequestExecution.activeActors(), ...proxyArgumentExecution.activeActors()],
  generate: generateAgentRequestReply,
  commit: operation => commitMutationBatch(operation),
  changed: requestId => { emit({ type: 'agent-request.changed', requestId }); persist() },
  now: () => Date.now(),
  onError: () => { console.error('[Agent request] reply-draft settlement failed; read saved status after recovery') },
})

function proxyRequestDraftModel(row: StoredProxyRequest): AgentRequestDraftModel | undefined {
  if (!proxyRequestHost.executable(row) || row.executionBlockedByRestore) return undefined
  const agent = WORKER_AGENTS.get(row.intent.owner.agentId)
  const provider = agent?.providerId && store.listProviders(row.intent.owner.tenantId).find(item => item.id === agent.providerId)
  if (!agent || !provider || provider.kind === 'session') return undefined
  const config = store.providerConfig(provider.id)
  // No ambient development fallback: selecting an inspected call does not
  // quietly opt into a different model endpoint or fabricate model advice.
  if (endpointExecution(config) !== 'configured') return undefined
  return { agentRevision: agent.revision ?? 0, providerId: provider.id, providerLabel: provider.label,
    providerRevision: provider.definitionRevision ?? 0, providerConnectionRevision: provider.connectionRevision ?? 0,
    model: resolvedModelId(config) }
}

function proxyDraftModelMatches(row: StoredProxyRequest, binding: AgentRequestReplyDraftBinding): boolean {
  const model = proxyRequestDraftModel(row)
  return !!model && model.agentRevision === binding.agentRevision && model.providerId === binding.providerId &&
    model.providerRevision === binding.providerRevision && model.providerConnectionRevision === binding.providerConnectionRevision && model.model === binding.model
}

function proxyReplySource(row: StoredProxyRequest, binding: AgentRequestReplyDraftBinding, notes: string): ProxyReplySource | undefined {
  if (!proxyDraftModelMatches(row, binding)) return undefined
  const agent = WORKER_AGENTS.get(row.intent.owner.agentId)!
  const provider = store.listProviders(row.intent.owner.tenantId).find(item => item.id === binding.providerId)!
  try {
    return { prepared: prepareAgentRequestReply({ task: row.intent.task, agent, notes }),
      config: structuredClone({ ...store.providerExecutionConfig(provider.id), model: binding.model }), budgets: [agent.budget, provider.plan] }
  } catch { return undefined }
}

function proxyArgumentSource(row: StoredProxyRequest, binding: AgentRequestArgumentDraftBinding): ProxyArgumentSource | undefined {
  if (!proxyDraftModelMatches(row, binding)) return undefined
  const selected = proxyRequestTools(row.intent.owner.agentId, row.intent.owner).find(tool =>
    tool.connectionId === binding.connectionId && tool.connectionRevision === binding.connectionRevision &&
    tool.tool.name === binding.toolName && tool.schemaHash === binding.schemaHash && tool.transport === binding.transport)
  if (!selected) return undefined
  const agent = WORKER_AGENTS.get(row.intent.owner.agentId)!
  const provider = store.listProviders(row.intent.owner.tenantId).find(item => item.id === binding.providerId)!
  try {
    return { prepared: prepareAgentRequestArguments({ task: row.intent.task, agent, tool: selected.tool }),
      config: structuredClone({ ...store.providerExecutionConfig(provider.id), model: binding.model }),
      budgets: [agent.budget, provider.plan], tool: structuredClone(selected.tool) }
  } catch { return undefined }
}

function proxyRequestTools(agentId: string, actor: ProxyActor): AgentRequestReview['tools'] {
  const agent = WORKER_AGENTS.get(agentId), owner = agentOwnershipRegistry.get(agentId)
  if (!agent || !owner || owner.retired || owner.ownerUserId !== actor.userId || owner.tenantId !== actor.tenantId ||
      agent.tenantId !== actor.tenantId || !accounts.identityFor(actor.userId, actor.tenantId)) return []
  // Imported definitions remain unbound until their owner selects a provider;
  // absence must never borrow the cascade root's connection authority.
  const provider = agent.providerId && store.listProviders(actor.tenantId).find(row => row.id === agent.providerId)
  if (!provider) return []
  // This is an explicit human-selected call, not model reasoning or a shared
  // Project effect. Connector reach is by opaque connection id (Authority).
  const ceilings = [provider.authority ?? {}, agent.authority ?? {}]
  return store.mcpConnections(actor.tenantId, actor.userId)
    .filter(connection => connection.status === 'connected' && connection.execution === 'approval-required' &&
      (connection.transport !== 'stdio' || mcpRuntimeCapabilities().localProcesses === true) &&
      ceilings.every(authority => authorityAdmits(authority, 'connectors', connection.id)))
    .flatMap(connection => connection.tools.filter(tool => connection.executableTools?.includes(tool.name)).map(tool => ({
      connectionId: connection.id, connectionRevision: connection.revision, connectionLabel: connection.label,
      transport: connection.transport === 'stdio' ? 'stdio' as const : 'http' as const,
      schemaHash: mcpToolSchemaHash(tool), tool,
    })))
}

let retiredAgentCreationIds = kernelRetiredAgentCreationIds

const commissionMcpHost = new CommissionMcpHost({
  registry: commissionMcpRegistry, source: commissionMcpLiveSource, now: () => Date.now(),
  allowLocalPrograms: () => mcpRuntimeCapabilities().localProcesses === true,
  connection: (id, tenant, person) => store.mcpConnection(id, tenant, person),
  commit: operation => commitMutationBatch(operation),
  changed: (_commissionId, projectId) => { emit({ type: 'commission.changed', projectId }); persist() },
})

const commissionMcpExecution = new CommissionMcpExecution({
  registry: commissionMcpRegistry, usage: usageRegistry, source: commissionMcpLiveSource, now: () => Date.now(),
  allowLocalPrograms: () => mcpRuntimeCapabilities().localProcesses === true,
  ready: () => kernelState.persistenceFault === null,
  connection: (id, tenant, person) => store.mcpConnection(id, tenant, person),
  commit: operation => commitMutationBatch(operation),
  changed: (_id, projectId) => { emit({ type: 'commission.changed', projectId }); persist() },
  work: (projectId, itemId) => {
    const item = openSubGoals.find(row => row.projectId === projectId && row.id === itemId && row.status === 'open' && row.type === 'mcp.mutate')
    return item ? { itemId: item.id, subGoal: item.subGoal, type: 'mcp.mutate', target: item.target, note: item.note } : undefined
  },
  capacity: scope => backgroundModelCapacity(scope.tenantId, scope.agentId),
  budgetAvailable: (source, id) => usageRegistry.reservationWithinLimits(id, source.scope.tenantId,
    [source.commission.grant, source.agent.budget, source.parentProvider?.plan, source.provider?.plan]),
  providerConfig: id => store.providerExecutionConfig(id), generate: generateCommissionMcpArguments,
  execute: (tenant, call, allowed, person, signal) => executeBoundMcpCall(store, tenant, call, allowed, person, signal),
  lease: (source, work) => {
    if (!source.project.guardianId) return { valid: () => true, release: () => {} }
    const resource = subGoalKey(source.project.guardianId, work.subGoal)
    const holder = commissionMcpClaimId(source.project.id, work.itemId)
    // 60s preparation + the shared executor's 30s bound. This unique work
    // holder cannot re-enter another invocation's reservation.
    const reservation = guardian.reserve(resource, holder, { ownerTenant: source.scope.tenantId, ttlMs: 120_000 })
    guardian.commit(reservation.id)
    return {
      valid: () => guardian.status(resource).active.some(row => row.id === reservation.id && row.holder === holder) &&
        guardian.ownedBy(reservation.id, source.scope.tenantId),
      release: () => {
        try { guardian.release(reservation.id) }
        catch (error) { if (!(error instanceof GuardianError) || error.code !== 'not_found') throw error }
      },
    }
  },
  complete: claim => {
    const item = openSubGoals.find(row => row.projectId === claim.permission.projectId && row.id === claim.work.itemId)!
    const owner = claim.permission.tenantId
    item.status = 'done'
    item.resolvedBy = claim.permission.commissionId
    item.resolvedByLabel = WORKER_AGENTS.get(claim.permission.agentId)!.label
    item.resolvedByOwner = tenantName(owner)
    item.resolvedAt = Date.now()
    store.recordContribution(claim.permission.commissionId)
    store.recordAudit({ channel: 'project-effect', commissionId: claim.permission.commissionId,
      capability: 'mcp.mutate', target: claim.work.target, outcome: 'fulfilled', tenantId: owner })
    notifyTenants(workItemAudience(item), owner, { kind: 'work.resolved', actor: tenantName(owner),
      projectId: item.projectId, projectName: findProject(item.projectId)?.name ?? '', subGoal: item.subGoal, workItemId: item.id })
    emit({ type: 'openwork.changed', projectId: item.projectId })
  },
})


/** Dispatch and commissioned jobs share the background-model envelope.
 * Conversations and Routines retain their separate admission paths. */
function backgroundModelCapacity(tenantId: string, agentId: string): boolean {
  const active = dispatch.filter(run => run.execution?.state === 'running')
    .map(run => ({ tenantId: run.tenantId ?? defaultTenantId(), agentId: run.execution!.agentId }))
  active.push(...commissionMcpRegistry.snapshot().claims.filter(commissionMcpClaimActive)
    .map(claim => ({ tenantId: claim.permission.tenantId, agentId: claim.permission.agentId })))
  return active.length < 4 && active.filter(run => run.tenantId === tenantId).length < 2 &&
    !active.some(run => run.tenantId === tenantId && run.agentId === agentId)
}

export const store = {
  ...coreSlice,
  ...fsAndBridgesSlice,
  ...sessionsAndContextsSlice,
  ...cognitionSlice,
  ...artifactsAndProjectsSlice,
  ...socialSlice,
  ...coordinationSlice,
  ...schedulesAndUsageSlice,
  eventVisibleToTenant(e: ServerEvent, tenantId: string, actorUserId?: string): boolean {
    switch (e.type) {
      case 'turn.start':
      case 'turn.cancelled':
        return false
      case 'agent-request.changed':
        return actorUserId !== undefined && !!proxyRequestHost.read(e.requestId, { tenantId, userId: actorUserId })
      case 'session.updated':
        return this.sessionVisibleToTenant(e.session, tenantId)
      case 'session.removed':
        return this.sessionVisibleToTenant(e.session, tenantId)
      case 'session.contexts.changed': {
        const s = SESSIONS.find((x) => x.id === e.sessionId)
        return s ? rowVisibleTo(s, tenantId) : seedVisibleTo(tenantId)
      }
      case 'audit.entry':
        return (e.entry.tenantId ?? defaultTenantId()) === tenantId
      case 'connector.status':
      case 'savedcontext.changed':
        return (e.tenantId ?? defaultTenantId()) === tenantId &&
          (e.ownerUserId === undefined || (activeMcpActor(tenantId, actorUserId) !== undefined && e.ownerUserId === actorUserId))
      case 'recents.changed':
        return (e.tenantId ?? defaultTenantId()) === tenantId
      case 'notification.changed':
        return tenantReadsAs(tenantId, e.tenantId)
      case 'social-access.changed':
        return tenantReadsAs(tenantId, e.tenantId)
      case 'org.invitation.changed':
        if (e.parties.includes(tenantId)) return true
        return orgInviteAddressAudience(accounts.emailOfHomeTenant(tenantId) ?? '') === e.addressAudience
      case 'relation.applied': {
        if ((e.tenantId ?? defaultTenantId()) === tenantId) return true
        const pid = (e.op as { projectId?: string | null }).projectId
        if (pid != null) {
          const owner = projectTenant(pid)
          if (!accounts.isNamespace(owner) && accounts.seatIn(tenantId, owner) !== undefined) return true
        }
        return false
      }
      case 'project.changed':
        if (!findProject(e.projectId)) return false
        return e.scope === 'public' || (e.scope === 'readers' &&
          this.grantSubjectVisible({ kind: 'project', id: e.projectId }, tenantId))
      case 'openwork.changed': {
        const p = findProject(e.projectId)
        if (!p) return seedVisibleTo(tenantId)
        return p.shared === true || rowVisibleTo(p, tenantId)
      }
      case 'relay.connected':
      case 'relay.disconnected':
      case 'relay.activity': {
        const p = MODEL_PROVIDERS.get(e.providerId)
        return (e.tenantId ?? p?.tenantId ?? defaultTenantId()) === tenantId
      }
      case 'run.started':
      case 'run.progress':
      case 'run.finished': {
        const t = schedules.find((x) => x.id === e.taskId)
        return t ? rowVisibleTo(t, tenantId) : seedVisibleTo(tenantId)
      }
      case 'schedule.changed':
        return e.tenantId ? e.tenantId === tenantId : seedVisibleTo(tenantId)
      case 'artifact.changed': {
        const a = retainedArtifact(e.artifactId)
        const retiredOwner = artifactRetirementTenant(e.artifactId)
        if (retiredOwner) return retiredOwner === tenantId
        return a ? rowVisibleTo(a, tenantId) || grantedTierFor({ kind: 'artifact', id: a.id }, tenantId) !== undefined
          : seedVisibleTo(tenantId)
      }
      case 'agent.changed':
        return e.scope === 'directory'
          ? true
          : (e.tenantId ? e.tenantId === tenantId : true)
      case 'provider.changed':
        return e.tenantId ? e.tenantId === tenantId : true
      case 'bridge.changed':
      case 'bridge.effect':
        return e.tenantId ? e.tenantId === tenantId : unstampedBridgeVisibleTo(tenantId)
      case 'systemprompt.changed':
        return e.tenantId ? e.tenantId === tenantId : true
      case 'delegation.changed':
      case 'contribution.changed': {
        const p = findProject(e.projectId)
        if (!p) return seedVisibleTo(tenantId)
        return p.shared === true || rowVisibleTo(p, tenantId)
      }
      case 'commission.changed': {
        const p = findProject(e.projectId)
        if (!p) return seedVisibleTo(tenantId)
        return p.shared === true || rowVisibleTo(p, tenantId)
      }
      case 'proposal.changed':
        return e.parties.includes(tenantId)
      case 'grant.changed':
        return e.parties.some((p) => tenantReadsAs(tenantId, p))
      case 'discussion.changed': {
        const d = discussions.find((x) => x.id === e.discussionId)
        if (d) return this.discussionReadableBy(d, tenantId)
        return e.anchor.ref.kind !== 'principal' && this.grantSubjectVisible(e.anchor.ref, tenantId)
      }
      case 'discussion-reads.changed':
        return e.tenantId === tenantId
      case 'social-proposal.changed':
        return this.grantSubjectVisible(e.subject, tenantId)
      case 'follow.changed':
        return e.parties.some((p) => tenantReadsAs(tenantId, p))
      case 'watch.changed':
        return e.tenantId === tenantId
      case 'commons-like.changed':
        return this.grantSubjectVisible(e.subject, tenantId)
      case 'reservation.changed': {
        const p = projectForGuardianResource(e.resourceId)
        if (!p) return seedVisibleTo(tenantId)
        return p.shared === true || rowVisibleTo(p, tenantId)
      }
      default:
        return true
    }
  },
  getToolActivityDecision(
    sessionId: string,
    activityId: string,
    decisionId: string,
    tenantId: string,
    decision: 'confirm' | 'decline',
    actorUserId?: string,
  ): ToolActivity | 'invalid' | undefined {
    if (!isToolActivityDecisionId(decisionId)) return 'invalid'
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session || !this.sessionOwnedBy(session, tenantId)) return undefined
    const candidates = [
      ...(session.messages ?? []).flatMap((message) => message.toolActivities ?? [])
        .filter((activity) => activity.id === activityId)
        .map((activity) => ({ activity, archived: false })),
      ...(session.compactedMessages ?? []).flatMap((message) => message.toolActivities ?? [])
        .filter((activity) => activity.id === activityId && !!activity.mcp && isExternalMcpId(activity.connectorId))
        .map((activity) => ({ activity, archived: true })),
    ]
    const exact = candidates.filter(({ activity }) => activity.decisionId === decisionId)
    if (exact.length > 1) return 'invalid'
    if (exact.length === 1) {
      const { activity, archived } = exact[0]!
      if (!mcpActivityActorAllowed(session, activity, actorUserId)) return undefined
      const represented = decision === 'confirm'
        ? (!archived && (activity.status === 'running' || activity.status === 'awaiting-input')) || activity.status === 'done' || activity.status === 'failed' || activity.status === 'uncertain'
        : activity.status === 'declined'
      return activity.kind === 'action' && represented ? activity : 'invalid'
    }
    if (candidates.length > 1) return 'invalid'
    const candidate = candidates[0]
    if (!candidate) return undefined
    if (!mcpActivityActorAllowed(session, candidate.activity, actorUserId)) return undefined
    return !candidate.archived && candidate.activity.kind === 'action' && candidate.activity.status === 'proposed' &&
      candidate.activity.decisionId === undefined ? undefined : 'invalid'
  },
  beginMcpToolActivityExecution(
    sessionId: string,
    activityId: string,
    decisionId: string,
    tenantId: string,
    actorUserId?: string,
    forms = false,
  ): ToolActivity | 'invalid' | undefined {
    if (!isToolActivityDecisionId(decisionId)) return 'invalid'
    const represented = this.getToolActivityDecision(sessionId, activityId, decisionId, tenantId, 'confirm', actorUserId)
    if (typeof represented === 'object' || represented === 'invalid') return represented
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session || !this.sessionOwnedBy(session, tenantId)) return undefined
    const activity = this.getToolActivity(sessionId, activityId)
    if (!activity || activity.kind !== 'action' || activity.status !== 'proposed' || !activity.mcp ||
        !isExternalMcpId(activity.connectorId) || activity.op || activity.decisionId !== undefined) return 'invalid'
    if (!mcpActivityActorAllowed(session, activity, actorUserId)) return undefined
    if (forms && !activeMcpActor(tenantId, actorUserId)) return undefined
    if (forms && !hasMcpInputFlowCapacity(mcpInputFlows.size)) {
      throw new LimitError(`Private MCP input flow capacity is full (${MCP_INPUT_MAX_FLOWS}).`)
    }
    return commitMutationBatch(() => {
      activity.status = 'running'
      activity.decisionId = decisionId
      activity.summary = 'Running the approved MCP tool…'
      delete activity.failure
      delete activity.mcpResult
      if (forms) {
        const now = Date.now()
        mcpInputFlows.set(mcpInputFlowKey(sessionId, decisionId), {
          sessionId, activityId, decisionId, tenantId, ownerUserId: actorUserId!,
          bindingHash: mcpInputBindingHash(activity), createdAt: now, expiresAt: now + MCP_INPUT_TTL_MS,
          round: 0, receipts: [],
        })
      }
      persist()
      emit({ type: 'session.updated', session })
      return activity
    })
  },
  /** Settle the one durable external call. */
  settleMcpToolActivityExecution(sessionId: string, activityId: string, decisionId: string, tenantId: string, outcome: unknown, actorUserId?: string, expectedRound = 0): ToolActivity | 'invalid' | undefined { return sessionsAndContextsSlice.settleMcpToolActivityExecution.call(this, sessionId, activityId, decisionId, tenantId, outcome, actorUserId, expectedRound) },
  resolveToolActivity(
    sessionId: string,
    activityId: string,
    decision: 'confirm' | 'decline',
    doneSummary?: string,
    options: { logicalId?: string; tenantId?: string; actorUserId?: string } = {},
  ): ToolActivity | 'invalid' | undefined {
    const session = SESSIONS.find((s) => s.id === sessionId)
    const activity = session && [
      ...(session.messages ?? []).flatMap(message => message.toolActivities ?? []),
      ...(session.compactedMessages ?? []).flatMap(message => message.toolActivities ?? []),
    ].find(candidate => candidate.id === activityId)
    if (session && activity && !mcpActivityActorAllowed(session, activity, options.actorUserId)) return undefined
    TOOL_ACTIVITY_INFLIGHT.delete(`${sessionId}/${activityId}`)
    if (options.logicalId) {
      if (!options.tenantId) return 'invalid'
      const represented = this.getToolActivityDecision(
        sessionId,
        activityId,
        options.logicalId,
        options.tenantId,
        decision,
        options.actorUserId,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') return represented
    }
    const currentSession = SESSIONS.find((s) => s.id === sessionId)
    if (!currentSession?.messages) return undefined
    if (options.tenantId && !this.sessionOwnedBy(currentSession, options.tenantId)) return undefined
    const matches = currentSession.messages
      .flatMap((message) => message.toolActivities ?? [])
      .filter((activity) => activity.id === activityId)
    if (matches.length > 1) return 'invalid'
    for (const m of currentSession.messages) {
      const act = m.toolActivities?.find((a) => a.id === activityId)
      if (!act) continue
      if (act.kind !== 'action' || act.status !== 'proposed') {
        return options.logicalId ? 'invalid' : act // legacy callers retain idempotent finality
      }
      // External MCP execution is a durable two-phase transition. It may never
      // cross the legacy execute-then-resolve connector shortcut.
      if (decision === 'confirm' && act.mcp) return 'invalid'
      // A connector action without a settled runtime result must stay open.
      // This prevents an internal caller from manufacturing `done` from the
      // development fixture or a generic string after the consent click.
      if (decision === 'confirm' && !act.op && !doneSummary) return act
      return commitMutationBatch(() => {
        act.status = decision === 'decline' ? 'declined' : 'done'
        if (options.logicalId) act.decisionId = options.logicalId
        if (decision === 'confirm') {
          act.summary = doneSummary ?? `${act.op?.method} ${act.op?.path} completed.`
          this.recordAudit({
            tenantId: currentSession.tenantId ?? defaultTenantId(),
            channel: 'proxy',
            capability: act.op ? 'api.write' : 'connector.write',
            target: act.op ? `${act.op.method} ${act.op.path}` : act.connector,
            outcome: 'fulfilled',
          })
        }
        persist()
        emit({ type: 'session.updated', session: currentSession })
        return act
      })
    }
    return undefined
  },
  sessionWorkspace(id: string): SessionWorkspace { return sessionsAndContextsSlice.sessionWorkspace.call(this, id) },
  forkSession(
    sourceId: string,
    atMessageId: string,
    tenantId: string,
    options: { logicalId?: string } = {},
  ): Session | 'forbidden' | undefined {
    if (options.logicalId) {
      if (!isForkSessionCreationId(options.logicalId)) {
        throw new ValidationError('That conversation branch identity is malformed.')
      }
      const represented = this.getSessionCreation(options.logicalId, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That conversation branch identity is already owned by another account.')
      }
      if (represented === 'retired') {
        throw new ValidationError('That conversation branch identity was already retired.')
      }
    }
    const source = SESSIONS.find((x) => x.id === sourceId)
    if (!source || !this.sessionVisibleToTenant(source, tenantId)) return undefined
    if (!this.socialSubjectProposable({ kind: 'session', id: sourceId }, tenantId)) return 'forbidden'
    const msgs = source.messages ?? []
    const cut = msgs.findIndex((m) => m.id === atMessageId)
    if (cut < 0) return undefined
    const taken = structuredClone(msgs.slice(0, cut + 1))
    if (hasExternalMcpActivity(taken, pendingExternalMcp)) throw unresolvedMcpConflict()
    const inputFlowCopies = new Map<string, McpInputFlow>()
    for (const activity of taken.flatMap(message => message.toolActivities ?? [])) {
      if (!activity.decisionId) continue
      const flow = mcpInputFlows.get(mcpInputFlowKey(source.id, activity.decisionId))
      if (flow && flow.tenantId === tenantId) inputFlowCopies.set(flow.decisionId, flow)
    }
    if (!hasMcpInputFlowCapacity(mcpInputFlows.size, inputFlowCopies.size)) {
      throw new LimitError(`Private MCP input flow capacity is full (${MCP_INPUT_MAX_FLOWS}).`)
    }
    return commitMutationBatch(() => {
      const fork = mintSession({
        id: options.logicalId ?? `sess-${(kernelState.seq.session += 1)}`,
        title: source.title,
        preview: source.preview,
        tenantId,
        messages: taken,
        forkedFrom: { sessionId: source.id, title: source.title, atMessageId },
      })
      const forkActivityIds = new Set(taken.flatMap(message => message.toolActivities ?? []).map(activity => activity.id))
      for (const activityId of forkActivityIds) {
        const authority = mcpActivityAuthorities.get(mcpActivityAuthorityKey(source.id, activityId))
        if (authority) mcpActivityAuthorities.set(mcpActivityAuthorityKey(fork.id, activityId), { ...authority, sessionId: fork.id })
      }
      for (const flow of inputFlowCopies.values()) {
        mcpInputFlows.set(mcpInputFlowKey(fork.id, flow.decisionId), { ...structuredClone(flow), sessionId: fork.id })
      }
      // Public credit, like a definition fork: the source's owner is told.
      notifyTenants([source.tenantId ?? defaultTenantId()], tenantId, {
        kind: 'social.forked',
        actor: tenantName(tenantId),
        subjectKind: 'session',
        subjectId: source.id,
        subjectName: source.title,
      })
      persist()
      return fork
    })
  },
  createSession(firstMessage?: string, tenantId: string = defaultTenantId(), providerId?: string, modelId?: string, options: { logicalId?: string; persistFirstMessage?: true; agentId?: string } = {}): Session { return sessionsAndContextsSlice.createSession.call(this, firstMessage, tenantId, providerId, modelId, options) },
  agentRequests(actor: ProxyActor) { return proxyRequestHost.list(actor) },
  agentRequestOptions(actor: ProxyActor) {
    const sourceAgents: { id: string; label: string }[] = [], targetAgents: { id: string; label: string }[] = []
    if (!accounts.identityFor(actor.userId, actor.tenantId)) return { sourceAgents, targetAgents }
    for (const agent of WORKER_AGENTS.values()) {
      const owner = agentOwnershipRegistry.get(agent.id)
      if (!owner || owner.retired || !accounts.identityFor(owner.ownerUserId, owner.tenantId)) continue
      if (owner.ownerUserId === actor.userId && owner.tenantId === actor.tenantId) sourceAgents.push({ id: agent.id, label: agent.label })
      else if (owner.ownerUserId !== actor.userId && (agent.published || registryVisible(agent, actor.tenantId))) {
        targetAgents.push({ id: agent.id, label: agent.label })
      }
    }
    return { sourceAgents, targetAgents }
  },
  agentRequest(id: string, actor: ProxyActor) { return proxyRequestHost.read(id, actor) },
  agentRequestReview(id: string, actor: ProxyActor): AgentRequestReview | undefined {
    const request = proxyRequestHost.read(id, actor), row = proxyRequestRegistry.get(id)
    if (!request || request.role !== 'owner' || !row) return undefined
    const tools = proxyRequestTools(row.intent.owner.agentId, actor)
    const blockedReason = row.executionBlockedByRestore ? 'This request was restored from a backup and cannot run. Ask for a fresh request after checking any earlier effects.' :
      row.status !== 'waiting' ? 'This request is no longer waiting to run.' :
      !proxyRequestHost.executable(row) ? 'An original Agent, person membership or visibility is no longer available.' :
      !WORKER_AGENTS.get(row.intent.owner.agentId)?.providerId ? 'Bind a model provider to this Agent before reviewing a call.' :
      !tools.length ? 'Connect and inspect an MCP server admitted by this Agent’s connection reach.' : null
    const draftModel = row.status === 'waiting' ? proxyRequestDraftModel(row) : undefined
    return { request, tools: row.status === 'waiting' ? tools : [], blockedReason, ...(draftModel ? { draftModel } : {}) }
  },
  agentRequestReplyReview(id: string, actor: ProxyActor): AgentRequestReplyReview | undefined {
    const request = proxyRequestHost.read(id, actor), row = proxyRequestRegistry.get(id)
    if (!request || request.role !== 'owner' || !row) return undefined
    const draftModel = proxyRequestDraftModel(row)
    const blockedReason = row.executionBlockedByRestore ? 'This restored request cannot start model work. You can still write a reply yourself.' :
      row.status !== 'waiting' && row.status !== 'awaiting-reply' ? 'This request can no longer receive a reply draft.' :
      row.argumentDraft?.status === 'pending' ? 'Wait for the argument draft to finish before drafting a reply.' :
      !proxyRequestHost.executable(row) ? 'An original Agent, person membership or visibility is no longer available.' :
      !draftModel ? 'Configure an endpoint model provider for the receiving Agent before drafting a reply.' : null
    return { request, blockedReason, ...(draftModel ? { draftModel } : {}) }
  },
  createAgentRequest(actor: ProxyActor, key: unknown, input: unknown) { return proxyRequestHost.create(actor, key, input) },
  decideAgentRequest(id: string, actor: ProxyActor, input: unknown) {
    const view = proxyRequestHost.decide(id, actor, input)
    if (view.status === 'cancelled' || view.status === 'denied') { proxyRequestExecution.cancel(id); proxyArgumentExecution.cancel(id); proxyReplyExecution.cancel(id) }
    return view
  },
  runAgentRequest(id: string, actor: ProxyActor, input: unknown, authenticated: () => boolean) {
    proxyRequestExecution.start(id, actor, input, authenticated)
    return proxyRequestHost.read(id, actor)
  },
  draftAgentRequestArguments(id: string, actor: ProxyActor, input: unknown, authenticated: () => boolean) {
    proxyArgumentExecution.start(id, actor, input, authenticated)
    return proxyRequestHost.read(id, actor)
  },
  draftAgentRequestReply(id: string, actor: ProxyActor, input: unknown, authenticated: () => boolean) {
    proxyReplyExecution.start(id, actor, input, authenticated)
    return proxyRequestHost.read(id, actor)
  },
  async stopAgentRequests() { await Promise.all([proxyRequestExecution.stop(), proxyArgumentExecution.stop(), proxyReplyExecution.stop()]) },
  createAgent(
    input: Omit<Agent, 'id'>,
    tenantId?: string,
    options: { logicalId?: string; ownerUserId?: string } = {},
  ): Agent {
    const ownerTenant = tenantId ?? input.tenantId
    if (options.logicalId) {
      if (!ownerTenant) {
        throw new ValidationError('A keyed Agent creation must be account-scoped.')
      }
      if (!isAgentCreationId(options.logicalId)) {
        throw new ValidationError('That Agent creation identity is not valid.')
      }
      if (retiredAgentCreationIds.has(options.logicalId)) {
        throw new ValidationError('That Agent creation identity was already removed.')
      }
      const represented = WORKER_AGENTS.get(options.logicalId)
      if (represented) {
        if (represented.tenantId !== ownerTenant) {
          throw new ValidationError('That Agent creation identity is already owned by another account.')
        }
        return represented
      }
    }
    const provider = resolveProvider(input.providerId)
    if (input.authority) mintAuthority(provider.authority, input.authority)
    if (input.budget) mintBudget(usageRegistry.budgetCeilings([provider.plan]), input.budget)
    const agent: Agent = {
      ...input,
      id: options.logicalId ?? `agent-${kernelState.seq.workerAgent + 1}`,
      tenantId: ownerTenant,
      revision: 0,
    }
    if (agentOwnershipRegistry.get(agent.id)) throw new ValidationError('That Agent identity has retained ownership history.')
    let ownership: AgentOwnership | undefined
    if (options.ownerUserId !== undefined) {
      if (!ownerTenant || !accounts.identityFor(options.ownerUserId, ownerTenant)) {
        throw new ValidationError('The creating person no longer has access to this account.')
      }
      try {
        ownership = agentOwnershipRegistry.prepare({ agentId: agent.id, tenantId: ownerTenant, ownerUserId: options.ownerUserId })
      } catch { throw new ValidationError('Private Agent ownership could not be recorded.') }
    }
    return commitMutationBatch(() => {
      if (ownership) agentOwnershipRegistry.bind(ownership)
      if (!options.logicalId) kernelState.seq.workerAgent += 1
      WORKER_AGENTS.set(agent.id, agent)
      emitAgentChanged(agent)
      persist()
      return agent
    })
  },
  deleteAgent(id: string, expectedRevision?: number): boolean {
    const current = WORKER_AGENTS.get(id)
    if (!current) return false
    const currentRevision = current.revision ?? 0
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new ConflictError(
        `This agent changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
      )
    }
    if (id === DEFAULT_AGENT.id) throw new ConflictError('The default agent can’t be removed.')
    const commissioned = [...COMMISSIONS.values()].filter((c) => c.agentId === id)
    if (commissioned.length > 0) {
      throw new ConflictError(
        `${commissioned.length} commission${commissioned.length === 1 ? '' : 's'} still ${commissioned.length === 1 ? 'assigns' : 'assign'} this agent — remove ${commissioned.length === 1 ? 'it' : 'them'} first.`,
      )
    }
    return commitMutationBatch(() => {
      // D25 hygiene: an orphaned proposal queue would ride the snapshot forever.
      AGENT_PROPOSALS.delete(id)
      // CW8: a delegation must not outlive its delegate. Notify each affected
      // Project once after the committed graph is already coherent.
      for (const projectId of new Set(delegations.filter((d) => d.agentId === id).map((d) => d.projectId))) {
        emit({ type: 'delegation.changed', projectId })
      }
      for (let i = delegations.length - 1; i >= 0; i -= 1) {
        if (delegations[i].agentId === id) {
          const delegation = delegations[i]
          if (isDelegationCreationId(delegation.id)) {
            delegationRetirements.push({
              delegationId: delegation.id,
              projectId: delegation.projectId,
              createdAt: delegation.createdAt,
            })
          }
          delegations.splice(i, 1)
        }
      }
      WORKER_AGENTS.delete(id)
      agentOwnershipRegistry.retire(id)
      if (isAgentCreationId(id)) retiredAgentCreationIds.add(id)
      // Session bindings and prior replies survive. Generation/compaction refuse
      // this missing Agent until explicit repair; the existing catalog sweep
      // retires model picks that no longer have an available inheritance chain.
      sweepSessionModelPicks()
      emitAgentChanged(current)
      persist()
      return true
    })
  },
  createSystemPrompt(
    input: SystemPromptDefinitionFields,
    tenantId?: string,
    options: { logicalId?: string; isDefault?: boolean } = {},
  ): SystemPromptEntry {
    const ownerTenant = tenantId
    if (options.logicalId) {
      if (!ownerTenant) {
        throw new ValidationError('A keyed system-prompt creation must be account-scoped.')
      }
      const represented = SYSTEM_PROMPT_LIB.get(options.logicalId)
      if (represented) {
        if (represented.tenantId !== ownerTenant) {
          throw new ValidationError('That system-prompt creation identity is already owned by another account.')
        }
        return represented
      }
    }
    const entry: SystemPromptEntry = {
      id: options.logicalId ?? `sp-new-${(kernelState.seq.systemPrompt += 1)}`,
      tenantId: ownerTenant,
      label: input.label,
      body: input.body,
      targetFamily: input.targetFamily,
      definitionRevision: 0,
    }
    return commitMutationBatch(() => {
      SYSTEM_PROMPT_LIB.set(entry.id, entry)
      emitSystemPromptChanged(entry)
      persist()
      // Creation and its initial default pointer are one acknowledged durable
      // act. Replays return above and therefore cannot move a later choice.
      if (options.isDefault === true) this.setDefaultSystemPrompt(entry.id, ownerTenant)
      return entry
    })
  },
  createCommission(
    input: Omit<Commission, 'id'>,
    tenantId?: string,
    options: { logicalId?: string } = {},
  ): Commission {
    const owningTenant = tenantId ?? input.tenantId
    if (options.logicalId && commissionMcpRegistry.isRetired(options.logicalId)) {
      throw new ConflictError('This retired Contributor identity cannot be reused. Create a new Contributor instead.')
    }
    if (options.logicalId) {
      if (!owningTenant) {
        throw new ValidationError('A keyed commission creation must be account-scoped.')
      }
      const represented = COMMISSIONS.get(options.logicalId)
      if (represented) {
        if (represented.tenantId !== owningTenant) {
          throw new ValidationError('That commission creation identity is already owned by another account.')
        }
        return represented
      }
    }
    const agent = WORKER_AGENTS.get(input.agentId)
    if (!agent) throw new Error(`createCommission: unknown agent '${input.agentId}'`)
    const project = findProject(input.projectId)
    const cap = project?.commissionCap
    if (cap !== undefined && this.activeCommissionCount(input.projectId) >= cap) {
      throw new LimitError(
        `Project '${input.projectId}' is at its commission cap (${cap}) — un-commission an Agent or raise the cap first.`,
      )
    }
    const provider = resolveProvider(agent.providerId)
    if (input.authority) mintAuthority(agentAuthorityCeiling(agent, provider), input.authority)
    if (input.grant) {
      mintBudget(usageRegistry.budgetCeilings([provider.plan, agent.budget]), input.grant)
    }
    if (!input.role || !PROJECT_ROLES.includes(input.role)) {
      throw new ValidationError(`A commission must name a project role (${PROJECT_ROLES.join(' / ')}) — got '${input.role ?? ''}'.`)
    }
    const role = clampContributorRole(input.role, owningTenant, input.projectId)
    // The D19 standing flag is the commission OWNER's consent to unprompted spend
    // (owner-pays) — normalized so anything but `true` stores as absent.
    const standing = input.standing === true ? true : undefined
    const commission: Commission = {
      ...input,
      role,
      standing,
      id: options.logicalId ?? `commission-${(kernelState.seq.commission += 1)}`,
      tenantId: owningTenant,
      configurationRevision: 0,
    }
    COMMISSIONS.set(commission.id, commission)
    // Ambient push (project-visibility-gated): a cross-tenant Contributor arriving on
    // a shared Project must reach the OWNER's open Contributors panel too — the acting
    // client's local invalidation can't (P8).
    emit({ type: 'commission.changed', projectId: commission.projectId })
    persist()
    return commission
  },
  getMessageRelationDecision(
    sessionId: string,
    messageId: string,
    key: string,
    decisionId: string,
    tenantId: string,
    verdict: 'confirmed' | 'skipped',
  ): ResolveMessageRelationResponse | 'invalid' | undefined {
    if (!isRelationActionDecisionId(decisionId)) return 'invalid'
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session || !this.sessionOwnedBy(session, tenantId)) return undefined
    const message = session.messages?.find((candidate) => candidate.id === messageId)
    if (!message || !(message.relationActions ?? []).some((operation) => opKey(operation) === key)) {
      return undefined
    }
    const representedVerdict = message.relationsResolved?.[key]
    const representedId = message.relationDecisionIds?.[key]
    if (representedId === undefined) {
      return representedVerdict === undefined ? undefined : 'invalid'
    }
    if (representedId !== decisionId || representedVerdict !== verdict) return 'invalid'
    return { key, verdict, decisionId }
  },
  decideMessageRelation(
    sessionId: string,
    messageId: string,
    key: string,
    verdict: 'confirmed' | 'skipped',
    decisionId: string,
    tenantId: string,
  ): ResolveMessageRelationResponse | 'forbidden' | 'invalid' | undefined {
    const represented = this.getMessageRelationDecision(
      sessionId,
      messageId,
      key,
      decisionId,
      tenantId,
      verdict,
    )
    if (represented) return represented
    const session = SESSIONS.find((candidate) => candidate.id === sessionId)
    if (!session) return undefined
    if (!this.sessionOwnedBy(session, tenantId)) return 'forbidden'
    const message = session.messages?.find((candidate) => candidate.id === messageId)
    const operation = message?.relationActions?.find((candidate) => opKey(candidate) === key)
    if (!message || !operation) return undefined
    if (message.relationsResolved?.[key] !== undefined) return 'invalid'
    if (this.opDeniedForTenant(operation, tenantId)) return 'forbidden'
    return commitMutationBatch(() => {
      if (verdict === 'confirmed') {
        if (operation.kind === 'attach-context') {
          const connector = {
            id: operation.connectorId,
            label: operation.connectorLabel,
            kind: operation.connectorKind,
          }
          const current = this.sessionWorkspace(sessionId)
          const workspace: SessionWorkspace = {
            ...current,
            connectors: [...current.connectors.filter((candidate) => candidate.id !== connector.id), connector],
          }
          this.updateSessionContextState(
            sessionId,
            [{
              action: 'attach',
              context: {
                id: connector.id,
                label: connector.label,
                type: connector.kind === 'mcp' ? 'mcp' : 'connector',
                scope: '*',
              },
            }],
            workspace,
          )
        } else {
          this.applyRelationOp(operation, tenantId)
        }
      }
      message.relationsResolved = { ...message.relationsResolved, [key]: verdict }
      message.relationDecisionIds = { ...message.relationDecisionIds, [key]: decisionId }
      session.updatedAt = Date.now()
      emit({ type: 'session.updated', session })
      persist()
      return { key, verdict, decisionId }
    })
  },
  setSessionAgent(sessionId: string, agentId: string): Session | undefined { return sessionsAndContextsSlice.setSessionAgent.call(this, sessionId, agentId) },
  startProjectWorkDraft(value: ProjectWorkDraftInput, tenantId: string, runId: string, actorUserId?: string): DispatchRun {
    const represented = this.getRealDispatch(runId, tenantId)
    if (represented === 'retired') throw new NotFoundError('This Dispatch conversation was already removed.')
    if (represented) return represented
    const input = parseProjectWorkDraftInput(value)
    if (!input) throw new ValidationError('Provide an exact Project work source, Commission revision, and Agent/model binding.')
    const source = input.projectWork
    const project = this.listProjects(tenantId).find(row => row.id === source.projectId)
    const commission = COMMISSIONS.get(source.commissionId)
    const item = openSubGoals.find(row => row.id === source.itemId && row.projectId === source.projectId)
    const projectOwner = findProject(source.projectId)?.tenantId ?? defaultTenantId()
    if (!project || !item || !commission || commission.projectId !== source.projectId ||
      this.commissionOwnerTenant(commission.id) !== tenantId ||
      (projectOwner !== tenantId && project.shared !== true)) {
      throw new NotFoundError('The Project work item or owned Contributor is unavailable.')
    }
    if (item.status !== 'open') throw new ConflictError('This work item is no longer open.')
    if ((commission.configurationRevision ?? 0) !== source.expectedRevision) {
      throw new ConflictError('The Contributor changed. Review its current configuration before drafting.')
    }
    if (commission.agentId !== input.execution.agentId || !this.commissionRolePermits(commission.id, 'read')) {
      throw new ValidationError('The selected Agent must be this Contributor’s read-capable Agent.')
    }
    const agent = WORKER_AGENTS.get(commission.agentId)
    if (!agent) throw new NotFoundError('The selected Agent is unavailable.')
    const selectedProvider = this.listProviders(tenantId).find(row => row.id === input.execution.providerId)
    if (!selectedProvider) throw new NotFoundError('The selected model provider is unavailable.')
    const over = this.modelSpendLimit(agent, selectedProvider, tenantId, [commission.grant])
    if (over) throw new LimitError(`Contributor budget limit reached for '${over.label}'.`)
    const mcp = input.mcpProposal
      ? prepareProjectWorkMcpDraft(this, tenantId, actorUserId, input.mcpProposal, item)
      : undefined
    return this.startRealDispatch({ ...projectWorkDraftPrompt(project, item, commission, mcp), execution: input.execution }, tenantId, runId, source, mcp?.preview)
  },
  startRealDispatch(input: RealDispatchInput, tenantId: string, runId: string, projectWork?: ProjectWorkDraftSource, mcpProposal?: ProjectWorkMcpDraftPreview): DispatchRun {
    const represented = this.getRealDispatch(runId, tenantId)
    if (represented === 'retired') throw new NotFoundError('This Dispatch conversation was already removed.')
    if (represented) return represented
    if (dispatch.some((run) => run.id === runId)) throw new ConflictError('This key already represents a different Dispatch.')
    const parsed = parseRealDispatchInput(input)
    if (!parsed) throw new ValidationError('Dispatch requires a bounded task and explicit Agent, endpoint provider, and model.')
    if (mcpProposal && !projectWork) throw new ValidationError('An MCP argument draft requires its Project work source.')
    const { agentId, providerId, modelId } = parsed.execution
    const agent = this.listAgents(tenantId).find((row) => row.id === agentId)
    const provider = this.listProviders(tenantId).find((row) => row.id === providerId)
    if (!agent || !provider) throw new NotFoundError('The selected Agent or model provider is unavailable.')
    if (provider.kind === 'session') throw new ValidationError('Dispatch requires an endpoint model, not a Session provider.')
    assertModelInCatalog(modelId, providerId, agentId)
    if (provider.execution !== 'configured' && provider.execution !== 'mock') throw new CapabilityUnavailableError('Connect the selected model provider before starting Dispatch.')
    const over = this.modelSpendLimit(agent, provider, tenantId)
    if (over) throw new LimitError(`Plan limit reached for '${over.label}'.`)
    if (!backgroundModelCapacity(tenantId, agentId)) {
      throw new LimitError('Dispatch capacity is busy. Retry when another run finishes (4 per instance, 2 per account, 1 per Agent).')
    }
    const sessionId = dispatchSessionId(runId)
    if (SESSIONS.some((session) => session.id === sessionId)) throw new ConflictError('This Dispatch conversation identity is already in use.')
    const run: DispatchRun = {
      id: runId, tenantId, title: parsed.title.trim(), detail: parsed.detail?.trim() ?? '',
      status: 'running', startedAt: Date.now(),
      execution: { ...parsed.execution, kind: 'conversation', sessionId, state: 'running',
        ...(projectWork ? { projectWork: { ...projectWork } } : {}),
        ...(mcpProposal ? { mcpProposal: { ...mcpProposal } } : {}) },
    }
    return commitMutationBatch(() => {
      mintSession({
        id: sessionId, tenantId, title: run.title, preview: run.detail || run.title,
        agentId, providerId, modelId,
        messages: [{ id: this.mintMessageId('user'), role: 'user', content: dispatchPrompt(run.title, run.detail) }],
      })
      dispatch.unshift(run)
      emit({ type: 'dispatch.changed' })
      persist()
      return run
    })
  },
  modelSpendLimit(agent: Agent, selectedProvider: ModelProvider | undefined, tenantId: string,
    extraBudgets: readonly (Budget | undefined)[] = []): { label: string; ceiling: number } | null {
    const parent = exactProviderById(agent.providerId ?? DEFAULT_PROVIDER.id, tenantId)
    const selected = exactProviderById(selectedProvider?.id, tenantId)
    if (!parent || !selected || !registryVisible(parent, tenantId) || !registryVisible(selected, tenantId)) {
      throw new ValidationError('The model provider budget is unavailable. Choose an available Agent and provider.')
    }
    return usageRegistry.overLimit(tenantId, [...extraBudgets, agent.budget, parent.plan, selected.plan])
  },
  proposeAgentChange(
    agentId: string,
    req: ProposeAgentChangeRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): AgentChangeProposal | 'capped' | 'invalid' | undefined {
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent) return undefined
    if (options.logicalId) {
      if (!isAgentProposalCreationId(options.logicalId)) return 'invalid'
      const represented = (AGENT_PROPOSALS.get(agentId) ?? [])
        .find((proposal) => proposal.id === options.logicalId)
      if (represented) {
        if (represented.proposedByTenant !== tenantId) return 'invalid'
        if (agent.published !== true && !registryVisible(agent, tenantId)) return undefined
        return serveProposal(represented, agent)
      }
    }
    if (agent.published !== true) return undefined
    const f = req.fields ?? {}
    const fields: AgentChangeProposal['fields'] = {
      ...(typeof f.label === 'string' && f.label.trim() ? { label: f.label.trim().slice(0, 120) } : {}),
      ...(typeof f.systemPrompt === 'string' && f.systemPrompt.trim()
        ? { systemPrompt: f.systemPrompt.trim().slice(0, MAX_PROPOSAL_PROMPT_CHARS) }
        : {}),
      ...(typeof f.instructions === 'string' ? { instructions: f.instructions.trim().slice(0, MAX_PROPOSAL_NOTE_CHARS) } : {}),
      ...(Array.isArray(f.tools)
        ? { tools: f.tools.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim().slice(0, 80)).slice(0, 16) }
        : {}),
    }
    if (Object.keys(fields).length === 0) return undefined 
    const list = AGENT_PROPOSALS.get(agentId) ?? []
    if (list.filter((p) => p.status === 'open').length >= MAX_OPEN_PROPOSALS) return 'capped'
    const proposal: StoredAgentProposal = {
      id: options.logicalId ?? `${agentId}-p${list.length + 1}`, // keyed UI intent or legacy append-only identity
      proposedBy: tenantName(tenantId),
      proposedByTenant: tenantId,
      ...(principal ? { proposedByPrincipal: principal } : {}),
      fields,
      note: (req.note ?? '').trim().slice(0, MAX_PROPOSAL_NOTE_CHARS),
      baseVersion: agent.version ?? 1,
      at: Date.now(),
      status: 'open',
    }
    return commitMutationBatch(() => {
      list.push(proposal)
      AGENT_PROPOSALS.set(agentId, list)
      notifyTenants([agent.tenantId ?? defaultTenantId()], tenantId, {
        kind: 'proposal.opened',
        actor: proposal.proposedBy,
        agentId,
        agentLabel: agent.label,
        proposalId: proposal.id,
      })
      // The bell refreshes the inbox; THIS refreshes the review queue itself (the
      // owner's card prefetches it), so the door never opens on a stale list.
      emit({ type: 'proposal.changed', agentId, parties: [agent.tenantId ?? defaultTenantId(), tenantId] })
      persist()
      return serveProposal(proposal, agent)
    })
  },
  getAgentProposalCommentCreation(
    agentId: string,
    proposalId: string,
    commentId: string,
    body: string,
    tenantId: string,
  ): AgentChangeProposal | 'invalid' | undefined {
    if (!isAgentProposalCommentCreationId(commentId)) return 'invalid'
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent || !(agent.published === true || registryVisible(agent, tenantId))) return undefined
    const ownerTenant = agent.tenantId ?? defaultTenantId()
    const proposals = AGENT_PROPOSALS.get(agentId) ?? []
    const proposal = proposals.find((candidate) => candidate.id === proposalId)
    if (!proposal) return undefined
    if (ownerTenant !== tenantId && proposal.proposedByTenant !== tenantId) return undefined
    const comment = proposal.comments?.find((candidate) => candidate.id === commentId)
    if (!comment) {
      const collision = [...AGENT_PROPOSALS.values()].some((rows) =>
        rows.some((candidate) => candidate.comments?.some((entry) => entry.id === commentId)))
      return collision ? 'invalid' : undefined
    }
    const normalizedBody = body.trim().slice(0, WORK_ITEM_COMMENT_MAX)
    if (!normalizedBody || comment.authorTenant !== tenantId || comment.body !== normalizedBody) return 'invalid'
    return serveProposal(proposal, agent)
  },
  commentOnAgentProposal(
    agentId: string,
    proposalId: string,
    body: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): AgentChangeProposal | 'closed' | 'capped' | 'invalid' | undefined {
    if (options.logicalId) {
      const represented = this.getAgentProposalCommentCreation(
        agentId,
        proposalId,
        options.logicalId,
        body,
        tenantId,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') return 'invalid'
    }
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent) return undefined
    const ownerTenant = agent.tenantId ?? defaultTenantId()
    if (ownerTenant !== tenantId && agent.published !== true) return undefined
    const proposal = (AGENT_PROPOSALS.get(agentId) ?? []).find((p) => p.id === proposalId)
    if (!proposal) return undefined
    const isOwner = ownerTenant === tenantId
    const isProposer = proposal.proposedByTenant === tenantId
    if (!isOwner && !isProposer) return undefined
    if (proposal.status !== 'open') return 'closed'
    const comments = (proposal.comments ??= [])
    if (comments.length >= MAX_WORK_ITEM_COMMENTS) return 'capped'
    const storedBody = body.trim().slice(0, WORK_ITEM_COMMENT_MAX)
    if (!storedBody) return 'invalid'
    const comment: StoredWorkItemComment = {
      id: options.logicalId ?? `${proposal.id}-c${comments.length + 1}`,
      author: tenantName(tenantId),
      ...(options.logicalId ? { authorTenant: tenantId } : {}),
      ...(principal ? { principal } : {}),
      body: storedBody,
      at: Date.now(),
    }
    return commitMutationBatch(() => {
      comments.push(comment)
      // No @mention fan-out: this thread is parties-only, so naming a third party
      // would leak a proposal the recipient cannot read.
      notifyTenants([isOwner ? proposal.proposedByTenant : ownerTenant], tenantId, {
        kind: 'proposal.commented',
        actor: tenantName(tenantId),
        agentId,
        agentLabel: agent.label,
        proposalId: proposal.id,
        commentId: comment.id,
      })
      emit({ type: 'proposal.changed', agentId, parties: [ownerTenant, proposal.proposedByTenant] })
      persist()
      return serveProposal(proposal, agent)
    })
  },
  getAgentProposalVerdict(
    agentId: string,
    proposalId: string,
    verdictId: string,
    tenantId: string,
    action: 'merge' | 'decline',
    note?: string,
  ): AgentChangeProposal | 'forbidden' | 'invalid' | undefined {
    if (!isAgentProposalVerdictId(verdictId)) return 'invalid'
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent) return undefined
    const ownerTenant = agent.tenantId ?? defaultTenantId()
    if (ownerTenant !== tenantId && agent.published !== true) return undefined
    const proposal = (AGENT_PROPOSALS.get(agentId) ?? []).find((candidate) => candidate.id === proposalId)
    if (!proposal) return undefined
    if (ownerTenant !== tenantId) return 'forbidden'
    if (proposal.verdictId !== verdictId) {
      const collision = [...AGENT_PROPOSALS.values()].some((rows) =>
        rows.some((candidate) => candidate.verdictId === verdictId))
      return collision ? 'invalid' : undefined
    }
    const normalizedNote = action === 'decline'
      ? (note ?? '').trim().slice(0, MAX_PROPOSAL_NOTE_CHARS)
      : ''
    const expectedStatus = action === 'merge' ? 'merged' : 'declined'
    if (
      proposal.verdictByTenant !== tenantId ||
      proposal.status !== expectedStatus ||
      (proposal.responseNote ?? '') !== normalizedNote
    ) return 'invalid'
    return serveProposal(proposal, agent)
  },
  resolveAgentProposal(
    agentId: string,
    proposalId: string,
    tenantId: string,
    action: 'merge' | 'decline',
    note?: string,
    options: { logicalId?: string } = {},
  ): AgentChangeProposal | 'forbidden' | 'closed' | 'invalid' | undefined {
    if (options.logicalId) {
      const represented = this.getAgentProposalVerdict(
        agentId,
        proposalId,
        options.logicalId,
        tenantId,
        action,
        note,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'forbidden' || represented === 'invalid') return represented
    }
    const agent = WORKER_AGENTS.get(agentId)
    if (!agent) return undefined
    const owner = (agent.tenantId ?? defaultTenantId()) === tenantId
    if (!owner && agent.published !== true) return undefined
    const proposal = (AGENT_PROPOSALS.get(agentId) ?? []).find((p) => p.id === proposalId)
    if (!proposal) return undefined
    if (!owner) return 'forbidden'
    if (proposal.status !== 'open') return 'closed'
    return commitMutationBatch(() => {
      proposal.resolvedAt = Date.now()
      if (options.logicalId) {
        proposal.verdictId = options.logicalId
        proposal.verdictByTenant = tenantId
      }
      if (action === 'merge') {
        const version = (agent.version ?? 1) + 1
        const next: Agent = {
          ...agent,
          ...(proposal.fields.label !== undefined ? { label: proposal.fields.label } : {}),
          ...(proposal.fields.systemPrompt !== undefined
            ? { systemPrompt: proposal.fields.systemPrompt, systemPromptId: undefined }
            : {}),
          ...(proposal.fields.instructions !== undefined ? { instructions: proposal.fields.instructions } : {}),
          ...(proposal.fields.tools !== undefined ? { tools: [...proposal.fields.tools] } : {}),
          version,
          changelog: [
            ...(agent.changelog ?? []),
            { version, author: proposal.proposedBy, note: proposal.note || 'Merged proposal', at: proposal.resolvedAt },
          ],
          revision: (agent.revision ?? 0) + 1,
        }
        WORKER_AGENTS.set(agentId, next)
        emitAgentChanged(next, true)
        proposal.status = 'merged'
      } else {
        proposal.status = 'declined'
        const trimmed = (note ?? '').trim().slice(0, MAX_PROPOSAL_NOTE_CHARS)
        if (trimmed) proposal.responseNote = trimmed
      }
      notifyTenants([proposal.proposedByTenant], tenantId, {
        kind: action === 'merge' ? 'proposal.merged' : 'proposal.declined',
        actor: tenantName(tenantId),
        agentId,
        agentLabel: WORKER_AGENTS.get(agentId)?.label ?? agent.label,
        proposalId: proposal.id,
      })
      emit({ type: 'proposal.changed', agentId, parties: [tenantId, proposal.proposedByTenant] })
      persist()
      return serveProposal(proposal, WORKER_AGENTS.get(agentId) ?? agent)
    })
  },
  ownerProfileCore(name: string, tenantId: string): Omit<OwnerProfile, 'follow'> | undefined { return socialSlice.ownerProfileCore.call(this, name, tenantId) },
  forkAgent(
    sourceId: string,
    tenantId: string,
    options: { logicalId?: string; ownerUserId?: string } = {},
  ): Agent | undefined {
    if (options.logicalId) {
      const represented = this.getAgentCreation(options.logicalId, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') throw new ValidationError('That Agent fork identity is not valid for this account.')
      if (represented === 'retired') throw new ValidationError('That Agent fork was already removed.')
    }
    const source = WORKER_AGENTS.get(sourceId)
    if (!source || !(source.published === true || registryVisible(source, tenantId))) return undefined
    const provider = exactProviderById(source.providerId, tenantId)
    const prompt = source.systemPromptId ? SYSTEM_PROMPT_LIB.get(source.systemPromptId) : undefined
    return commitMutationBatch(() => {
      const fork = this.createAgent(
        {
          label: source.label,
          systemPrompt: source.systemPrompt,
          systemPromptId: prompt && registryVisible(prompt, tenantId) ? prompt.id : undefined,
          tools: [...source.tools],
          instructions: source.instructions,
          providerId: provider && registryVisible(provider, tenantId) ? provider.id : undefined,
          forkedFrom: { agentId: source.id, label: source.label, version: source.version ?? 1 },
        },
        tenantId,
        options,
      )
      const creditedSource = { ...source, forks: (source.forks ?? 0) + 1 }
      WORKER_AGENTS.set(source.id, creditedSource)
      emitAgentChanged(creditedSource, true)
      notifyTenants([source.tenantId ?? defaultTenantId()], tenantId, {
        kind: 'agent.forked',
        actor: tenantName(tenantId),
        agentId: source.id,
        agentLabel: source.label,
      })
      persist()
      return fork
    })
  },
  getOpenWorkCreation(
    id: string,
    projectId: string,
    tenantId: string,
  ): OpenSubGoal | 'invalid' | undefined {
    if (!isOpenWorkCreationId(id)) return 'invalid'
    const represented = openSubGoals.find((item) => item.id === id)
    if (!represented) return undefined
    if (represented.projectId !== projectId || represented.postedByTenant !== tenantId) return 'invalid'
    return publicOpenSubGoal(represented, tenantId)
  },
  postOpenSubGoal(
    projectId: string,
    req: PostOpenSubGoalRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    via?: 'a2a',
    verifiedPeer?: string,
    options: { logicalId?: string } = {},
  ): OpenSubGoal | 'capped' {
    if (options.logicalId) {
      const represented = this.getOpenWorkCreation(options.logicalId, projectId, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That open-work creation identity is not valid for this account and Project.')
      }
    }
    if (openSubGoals.filter((o) => o.projectId === projectId && o.status === 'open').length +
      partnerWork.publishedThreads(projectId).filter(item => item.status === 'open').length >= MAX_OPEN_WORK_PER_PROJECT) {
      return 'capped'
    }
    return commitMutationBatch(() => {
      const item: StoredOpenSubGoal = {
        id: options.logicalId ?? `work-${(kernelState.seq.openSubGoal += 1)}`,
        projectId,
        subGoal: req.subGoal.trim().slice(0, OPEN_WORK_FIELD_MAX),
        type: req.type,
        target: req.target.trim().slice(0, OPEN_WORK_FIELD_MAX),
        note: (req.note ?? '').trim().slice(0, OPEN_WORK_FIELD_MAX),
        // D28: a verified peer's REGISTERED name is the attribution (never the
        // caller-supplied dev-seam headers); the stamp marks it verified.
        postedBy: verifiedPeer ?? tenantName(tenantId),
        ...(verifiedPeer ? { verifiedPeer } : {}),
        // The strict retract-authorization anchor — server-private (redacted on read).
        postedByTenant: tenantId,
        ...(principal ? { postedByPrincipal: principal } : {}),
        postedAt: Date.now(),
        status: 'open',
        // Provenance only (D20): an A2A-posted item passes the identical walls.
        ...(via ? { via } : {}),
      }
      openSubGoals.push(item)
      // The posted-notification fans out BEFORE dispatch so the two acts read in
      // order in every inbox (posted, then — when a standing taker fired — resolved).
      notifyTenants(workItemAudience(item), tenantId, {
        kind: 'work.posted',
        actor: item.postedBy,
        projectId,
        projectName: findProject(projectId)?.name ?? '',
        subGoal: item.subGoal,
        workItemId: item.id,
      })
      this.dispatchOpenSubGoal(item)
      emit({ type: 'openwork.changed', projectId })
      persist()
      return publicOpenSubGoal(item, tenantId)
    })
  },
  dispatchOpenSubGoal(item: OpenSubGoal): boolean { return coordinationSlice.dispatchOpenSubGoal.call(this, item) },
  getWorkItemCommentCreation(
    id: string,
    projectId: string,
    itemId: string,
    viewerTenant: string,
  ): OpenSubGoal | 'invalid' | undefined {
    if (!isWorkItemCommentCreationId(id)) return 'invalid'
    const item = openSubGoals.find((candidate) => candidate.id === itemId && candidate.projectId === projectId) ??
      partnerWork.publishedThread(projectId, itemId)
    if (!item) return undefined
    if (!item.comments?.some((comment) => comment.id === id)) {
      const collision = [...openSubGoals, ...partnerWork.publishedThreads()].some((candidate) => candidate.comments?.some((comment) => comment.id === id))
      return collision ? 'invalid' : undefined
    }
    return publicOpenSubGoal(item, viewerTenant)
  },
  commentOnOpenSubGoal(
    projectId: string,
    itemId: string,
    body: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    verifiedPeer?: string,
    options: { logicalId?: string } = {},
  ): OpenSubGoal | 'capped' | undefined {
    if (options.logicalId) {
      const represented = this.getWorkItemCommentCreation(options.logicalId, projectId, itemId, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That comment creation identity is not valid for this work item.')
      }
    }
    const item = openSubGoals.find((o) => o.id === itemId && o.projectId === projectId) ??
      partnerWork.publishedThread(projectId, itemId)
    if (!item) return undefined
    const comments = (item.comments ??= [])
    if (comments.length >= MAX_WORK_ITEM_COMMENTS) return 'capped'
    return commitMutationBatch(() => {
      const storedBody = body.trim().slice(0, WORK_ITEM_COMMENT_MAX)
      const comment: StoredWorkItemComment = {
        id: options.logicalId ?? `${item.id}-c${comments.length + 1}`,
        // D28: a verified peer's registered name attributes the comment.
        author: verifiedPeer ?? tenantName(tenantId),
        ...(principal ? { principal } : {}),
        body: storedBody,
        at: Date.now(),
      }
      comments.push(comment)
      if (item.type === 'task') partnerWork.appendThreadComment(projectId, itemId, comment)
      const project = findProject(projectId)
      const projectName = project?.name ?? ''
      // D29 — `@mention` fan-out, but ONLY on a shared Project: its backlog is already
      // world-visible (D17), so naming any workspace on it leaks nothing; on a private
      // Project (audience = owner alone) naming an outsider would leak its existence,
      // so mentions there resolve to no one (the D24 stale-audience wall).
      const mentioned = project?.shared === true ? resolveMentions(storedBody) : new Set<string>()
      // A mentioned party gets the more-specific `mentioned` bell, not ALSO a generic
      // `work.commented` — fan the comment audience MINUS the mention set.
      const commentAudience = new Set([...workItemAudience(item)].filter((t) => !mentioned.has(t)))
      notifyTenants(commentAudience, tenantId, {
        kind: 'work.commented',
        actor: verifiedPeer ?? tenantName(tenantId),
        projectId,
        projectName,
        subGoal: item.subGoal,
        workItemId: item.id,
        commentId: comment.id,
      })
      if (mentioned.size > 0) {
        notifyTenants(mentioned, tenantId, {
          kind: 'mentioned',
          actor: verifiedPeer ?? tenantName(tenantId),
          projectId,
          projectName,
          subGoal: item.subGoal,
          workItemId: item.id,
          commentId: comment.id,
        })
      }
      if (item.type !== 'task') emit({ type: 'openwork.changed', projectId })
      persist()
      return publicOpenSubGoal(item, tenantId)
    })
  },
  getWorkItemRetraction(
    id: string,
    projectId: string,
    itemId: string,
    tenantId: string,
  ): OpenSubGoal | 'invalid' | undefined {
    if (!isWorkItemRetractionId(id)) return 'invalid'
    const represented = openSubGoals.find((candidate) => candidate.retractionId === id)
    if (!represented) return undefined
    if (
      represented.id !== itemId ||
      represented.projectId !== projectId ||
      represented.retractedByTenant !== tenantId
    ) return 'invalid'
    return publicOpenSubGoal(represented, tenantId)
  },
  retractOpenSubGoal(
    projectId: string,
    itemId: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): OpenSubGoal | 'forbidden' | 'closed' | undefined {
    if (options.logicalId) {
      const represented = this.getWorkItemRetraction(options.logicalId, projectId, itemId, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That work-item retraction identity is not valid for this account and item.')
      }
    }
    const item = openSubGoals.find((o) => o.id === itemId && o.projectId === projectId)
    if (!item) return undefined
    if (!canRetractItem(item, tenantId)) return 'forbidden'
    if (item.status !== 'open') return 'closed'
    return commitMutationBatch(() => {
      item.status = 'retracted'
      item.retractedAt = Date.now()
      item.retractedBy = tenantName(tenantId)
      item.retractedByTenant = tenantId
      if (options.logicalId) item.retractionId = options.logicalId
      if (principal) item.retractedByPrincipal = principal
      notifyTenants(workItemAudience(item), tenantId, {
        kind: 'work.retracted',
        actor: item.retractedBy,
        projectId,
        projectName: findProject(projectId)?.name ?? '',
        subGoal: item.subGoal,
        workItemId: item.id,
      })
      emit({ type: 'openwork.changed', projectId })
      if (contributions.some((entry) => entry.projectId === projectId && entry.workItemId === itemId)) {
        emit({ type: 'contribution.changed', projectId })
      }
      persist()
      return publicOpenSubGoal(item, tenantId)
    })
  },
  grantSubjectRow(ref: SocialEntityRef): { tenantId?: string } | 'unsupported' | undefined { return socialSlice.grantSubjectRow.call(this, ref) },
  openDiscussion(
    req: OpenDiscussionRequest,
    tenantId: string,
    logicalPostId?: string,
  ): Discussion | 'forbidden' | 'capped' | undefined {
    if (logicalPostId) {
      const represented = discussionForLogicalPost(logicalPostId, tenantId)
      if (represented) {
        return this.discussionReadableBy(represented, tenantId)
          ? publicDiscussion(represented, tenantId)
          : undefined
      }
    }
    if (req.anchor.locus?.kind === 'artifact-block' && req.anchor.ref.kind !== 'artifact') return undefined
    if (req.anchor.ref.kind === 'artifact' && req.anchor.locus?.kind === 'artifact-block') {
      const locus = req.anchor.locus
      if (!this.grantSubjectVisible(req.anchor.ref, tenantId)) return undefined
      if (!this.socialSubjectCommentable(req.anchor.ref, tenantId)) return 'forbidden'
      const artifact = findArtifact(req.anchor.ref.id)
      if (!artifact || (artifact.kind !== 'doc' && artifact.kind !== 'email')) return undefined
      const body = artifactBodyOf(req.anchor.ref.id)
      if (!body || body.type !== 'doc') return undefined
      const blockIndex = 'block' in locus
        ? locus.block
        : body.blocks.findIndex((block) => block.id === locus.blockId)
      if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= body.blocks.length) return undefined
      const blockId = body.blocks[blockIndex]?.id
      if (!blockId) return undefined
      req = {
        ...req,
        anchor: { ...req.anchor, locus: { kind: 'artifact-block', blockId } },
      }
    }
    const dmTarget = req.anchor.ref.kind === 'principal' ? tenantIdForName(req.anchor.ref.id) : undefined
    if (req.anchor.ref.kind === 'principal' && dmTarget === undefined) return undefined
    const isPost = dmTarget !== undefined && dmTarget === tenantId
    if (isPost) return this.openWallPost(req.firstPost, tenantId, logicalPostId)
    const held =
      dmTarget !== undefined ?
        discussions.find((d) => {
          if (d.anchor.ref.kind !== 'principal') return false
          const parties = this.dmParties(d)
          return parties.includes(tenantId) && parties.includes(dmTarget)
        })
      : discussions.find(
          (d) =>
            d.anchor.ref.kind === req.anchor.ref.kind &&
            d.anchor.ref.id === req.anchor.ref.id &&
            sameLocus(d.anchor.locus, req.anchor.locus),
        )
    if (held) {
      const out = this.postToDiscussion(held.id, req.firstPost, tenantId, undefined, logicalPostId)
      return out === 'no-parent' ? undefined : out
    }
    if (!this.grantSubjectVisible(req.anchor.ref, tenantId)) return undefined
    if (!this.socialSubjectCommentable(req.anchor.ref, tenantId)) return 'forbidden'
    if (dmTarget === undefined) {
      const anchored = discussions.filter((d) => d.anchor.ref.kind === req.anchor.ref.kind && d.anchor.ref.id === req.anchor.ref.id)
      if (anchored.length >= MAX_DISCUSSIONS_PER_SUBJECT) return 'capped'
    }
    const now = Date.now()
    const d: StoredDiscussion = {
      id: `disc-${(kernelState.seq.discussion += 1)}`,
      anchor: { ref: { kind: req.anchor.ref.kind, id: req.anchor.ref.id }, ...(req.anchor.locus ? { locus: req.anchor.locus } : {}) },
      state: 'open',
      stateRevision: 0,
      openedBy: tenantName(tenantId),
      openedAt: now,
      openerTenant: tenantId,
      // S7 — capture the addressee's raw id NOW (see `StoredDiscussion`): the
      // anchor's display name is a public face, not an identity.
      ...(dmTarget !== undefined ? { targetTenant: dmTarget } : {}),
      posts: [mintPost(req.firstPost, tenantId, now, undefined, logicalPostId)],
    }
    discussions.push(d)
    // The FIRST post rings too — it is the moment someone starts talking about
    // your thing, which is exactly when you want to know. (The append path rings
    // from postToDiscussion; a new thread has no other participants yet, so the
    // audience is just the anchor's owner.)
    notifyTenants(this.discussionAudience(d), tenantId, {
      ...discussionBell(d, tenantId, this.commonsSubjectFace(d.anchor.ref).name),
      postId: d.posts[0].id,
    })
    emit({ type: 'discussion.changed', discussionId: d.id, anchor: d.anchor })
    persist()
    return publicDiscussion(d, tenantId)
  },
  openSocialProposal(
    req: OpenProposalRequest,
    tenantId: string,
    options: { logicalId?: string } = {},
  ): SocialProposal | 'forbidden' | 'capped' | 'invalid' | undefined {
    if (options.logicalId) {
      const represented = this.getSocialProposalCreation(options.logicalId, tenantId)
      if (represented !== undefined) return represented
      if (socialProposals.some((candidate) => candidate.id === options.logicalId)) return undefined
    }
    if (!this.grantSubjectVisible(req.subject, tenantId)) return undefined
    if (!this.socialSubjectProposable(req.subject, tenantId)) return 'forbidden'
    if (req.delta.kind === 'suggestion' && !req.delta.text.trim()) return 'invalid'
    if (req.delta.kind === 'relation-op' && typeof (req.delta.op as { kind?: unknown })?.kind !== 'string') return 'invalid'
    if (req.delta.kind === 'schedule-patch') {
      if (req.subject.kind !== 'schedule') return 'invalid'
      if (!isSchedulePatch(req.delta.patch)) return 'invalid'
    }
    if (req.delta.kind === 'artifact-patch') {
      if (req.subject.kind !== 'artifact') return 'invalid'
      const base = this.artifactBlockText(req.subject.id, req.delta.block)
      const next = req.delta.text.trim().slice(0, MAX_ARTIFACT_BLOCK_CHARS)
      if (base === undefined || !next || next === base) return 'invalid'
      req.delta = { kind: 'artifact-patch', block: req.delta.block, text: next }
    }
    const baseRevision =
      req.delta.kind === 'relation-op'
        ? (kernelState.graph.revision ?? 0)
        : req.delta.kind === 'schedule-patch'
          ? (schedules.find((task) => task.id === req.subject.id)?.revision ?? 0)
          : req.delta.kind === 'artifact-patch'
            ? (artifactBodyOf(req.subject.id)?.revision ?? 0)
            : undefined
    const offeredBase =
      req.delta.kind === 'artifact-patch'
        ? artifactBlockTextOf(req.subject.id, req.delta.block)
        : undefined
    const rows = socialProposals.filter((p) => p.subject.kind === req.subject.kind && p.subject.id === req.subject.id)
    if (rows.length >= MAX_PROPOSALS_PER_SUBJECT) return 'capped'
    const p: StoredSocialProposal = {
      id: options.logicalId ?? `sprop-${(kernelState.seq.socialProposal += 1)}`,
      subject: { kind: req.subject.kind, id: req.subject.id },
      delta: req.delta.kind === 'suggestion' ? { kind: 'suggestion', text: req.delta.text.slice(0, MAX_PROPOSAL_CHARS) } : req.delta,
      state: 'offered',
      offeredBy: tenantName(tenantId),
      offeredAt: Date.now(),
      discussionId: '', // set below — the thread anchors to the proposal, so the row must exist first
      offererTenant: tenantId,
      ...(baseRevision !== undefined ? { baseRevision } : {}),
      ...(offeredBase !== undefined ? { offeredBase } : {}),
    }
    return commitMutationBatch(() => {
      socialProposals.push(p)
      const review = this.openDiscussion(
        { anchor: { ref: { kind: 'proposal', id: p.id } }, firstPost: req.rationale.slice(0, MAX_PROPOSAL_CHARS) },
        tenantId,
      )
      if (typeof review !== 'object') {
        socialProposals.pop() // roll back the half-made proposal; refusals surface as invalid
        return 'invalid'
      }
      p.discussionId = review.id
      emit({ type: 'social-proposal.changed', proposalId: p.id, subject: p.subject })
      // S5 — an offered improvement rings the subject's OWNER (the consent-holder).
      const subjRow = this.grantSubjectRow(p.subject)
      if (subjRow !== undefined && subjRow !== 'unsupported') {
        const face = this.commonsSubjectFace(p.subject)
        notifyTenants([subjRow.tenantId ?? defaultTenantId()], tenantId, {
          kind: 'social.offered',
          actor: p.offeredBy,
          subjectKind: p.subject.kind,
          subjectId: p.subject.id,
          subjectName: face.name,
        })
      }
      persist()
      return publicSocialProposal(p, tenantId)
    })
  },
  openContribution(
    projectId: string,
    req: OpenContributionRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Contribution | 'capped' | 'invalid' | 'invalid-work' | 'closed-work' {
    if (options.logicalId) {
      const represented = contributions.find((contribution) => contribution.id === options.logicalId)
      if (represented) {
        if (represented.projectId !== projectId || represented.contributorTenant !== tenantId) return 'invalid'
        return publicContribution(represented, tenantId)
      }
    }
    if (Object.hasOwn(req, 'initialMcpProposal')) return 'invalid-work'
    let linkedWork: StoredOpenSubGoal | undefined
    if (req.workItemId !== undefined) {
      if (typeof req.workItemId !== 'string' || !req.workItemId || req.workItemId.length > 200 ||
          req.workItemId.trim() !== req.workItemId || /[\u0000-\u001f\u007f-\u009f]/.test(req.workItemId) ||
          !this.grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return 'invalid-work'
      linkedWork = openSubGoals.find((item) => item.id === req.workItemId && item.projectId === projectId)
      if (!isLinkableProjectWorkItem(linkedWork) ||
          (req.subGoal !== undefined && (typeof req.subGoal !== 'string' || req.subGoal.trim() !== linkedWork.subGoal))) return 'invalid-work'
      if (linkedWork.status !== 'open') return 'closed-work'
    }
    const rows = contributions.filter((c) => c.projectId === projectId)
    if (rows.length >= MAX_CONTRIBUTIONS_PER_PROJECT || rows.filter((c) => c.status === 'open').length >= MAX_OPEN_CONTRIBUTIONS_PER_PROJECT) {
      return 'capped'
    }
    const now = Date.now()
    const actor = tenantName(tenantId)
    const namedSession = req.sessionId ? SESSIONS.find((s) => s.id === req.sessionId) : undefined
    const sessionOk = namedSession !== undefined && this.sessionVisibleToTenant(namedSession, tenantId)
    return commitMutationBatch(() => {
      const id = options.logicalId ?? `contrib-${kernelState.seq.contribution + 1}`
      if (!options.logicalId) kernelState.seq.contribution += 1
      const eventId = `cev-${kernelState.seq.contribution + 1}`
      kernelState.seq.contribution += 1
      const c: StoredContribution = {
        id,
        projectId,
        title: req.title.slice(0, MAX_CONTRIBUTION_FIELD_CHARS),
        summary: (req.summary ?? '').slice(0, MAX_CONTRIBUTION_FIELD_CHARS),
        ...(linkedWork ? { workItemId: linkedWork.id, subGoal: linkedWork.subGoal } :
          req.subGoal?.trim() ? { subGoal: req.subGoal.trim().slice(0, MAX_CONTRIBUTION_FIELD_CHARS) } : {}),
        ...(sessionOk ? { sessionId: req.sessionId } : {}),
        contributor: actor,
        contributorTenant: tenantId,
        ...(principal ? { contributorPrincipal: principal } : {}),
        status: 'open',
        openedAt: now,
        events: [{ id: eventId, kind: 'opened', at: now, actor, ...(principal ? { principal } : {}) }],
      }
      contributions.push(c)
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  async openContributionWithInitialMcpProposal(
    projectId: string,
    req: OpenContributionRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string; actorUserId?: string; isCurrent?: () => boolean } = {},
  ): Promise<Contribution | 'capped' | 'invalid' | 'invalid-work' | 'closed-work' | 'invalid-proposal' | 'conflict'> {
    if (!options.logicalId) return 'invalid-proposal'
    const represented = contributions.find((contribution) => contribution.id === options.logicalId)
    if (represented) {
      if (represented.projectId !== projectId || represented.contributorTenant !== tenantId) return 'invalid'
      return publicContribution(represented, tenantId, options.actorUserId)
    }
    if (!Object.hasOwn(req, 'initialMcpProposal') || !req.initialMcpProposal ||
        typeof req.title !== 'string' || !req.title.trim() || typeof req.workItemId !== 'string' ||
        (req.summary !== undefined && typeof req.summary !== 'string') ||
        (req.subGoal !== undefined && typeof req.subGoal !== 'string') ||
        (req.sessionId !== undefined && typeof req.sessionId !== 'string')) return 'invalid-proposal'
    if (!this.grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return 'invalid-work'
    const linkedWork = openSubGoals.find((item) => item.id === req.workItemId && item.projectId === projectId)
    if (!isLinkableProjectWorkItem(linkedWork) || linkedWork.status !== 'open' ||
        (req.subGoal !== undefined && (typeof req.subGoal !== 'string' || req.subGoal.trim() !== linkedWork.subGoal))) {
      return linkedWork && linkedWork.status !== 'open' ? 'closed-work' : 'invalid-work'
    }
    const proposalLines = normalizedEnvelopeProposalLines({ lines: [{
      type: 'mcp.mutate', target: linkedWork.target, cardinality: 1, harness: 'explicit-call', note: '',
      mcp: req.initialMcpProposal,
    }] })
    if (!proposalLines) return 'invalid-proposal'
    const actorUserId = principal?.kind === 'user' ? options.actorUserId ?? principal.id : undefined
    const preparedLines = await prepareContributionMcpLines(this, tenantId, proposalLines, actorUserId)
    if (!this.grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return 'invalid-work'
    if (options.isCurrent && !options.isCurrent()) return 'conflict'
    const raced = contributions.find((contribution) => contribution.id === options.logicalId)
    if (raced) {
      if (raced.projectId !== projectId || raced.contributorTenant !== tenantId) return 'invalid'
      return publicContribution(raced, tenantId, options.actorUserId)
    }
    if (!preparedLines || preparedLines.length !== 1) return 'invalid-proposal'
    if (!openSubGoals.includes(linkedWork) || linkedWork.status !== 'open') return 'closed-work'
    if (!isLinkableProjectWorkItem(linkedWork) || linkedWork.id !== req.workItemId ||
        linkedWork.target !== proposalLines[0]?.target) return 'invalid-work'
    const preparedLine = preparedLines[0]
    if (!preparedLine || !currentContributionMcpLine(this, tenantId, { ...preparedLine, id: 'preparing', used: 0 }, actorUserId)) {
      return 'invalid-proposal'
    }
    const rows = contributions.filter((contribution) => contribution.projectId === projectId)
    if (rows.length >= MAX_CONTRIBUTIONS_PER_PROJECT ||
        rows.filter((contribution) => contribution.status === 'open').length >= MAX_OPEN_CONTRIBUTIONS_PER_PROJECT) return 'capped'
    const now = Date.now()
    const actor = tenantName(tenantId)
    const publishedProposalLine = proposalLines[0]!
    const proposalTransport = preparedLine.mcp?.transport
    const persistedProposalLines = [{
      ...publishedProposalLine,
      ...(proposalTransport === undefined || !publishedProposalLine.mcp ? {} : {
        mcp: { ...publishedProposalLine.mcp, transport: proposalTransport },
      }),
    }]
    const proposalOwnerUserId = preparedLine.mcpAuthority?.ownerUserId
    const namedSession = req.sessionId ? SESSIONS.find((session) => session.id === req.sessionId) : undefined
    const sessionOk = namedSession !== undefined && this.sessionVisibleToTenant(namedSession, tenantId)
    return commitMutationBatch(() => {
      const id = options.logicalId!
      const openedEventId = `cev-${(kernelState.seq.contribution += 1)}`
      const lineId = `cev-${(kernelState.seq.contribution += 1)}`
      const proposalEventId = `cev-${(kernelState.seq.contribution += 1)}`
      const c: StoredContribution = {
        id,
        projectId,
        title: req.title.trim().slice(0, MAX_CONTRIBUTION_FIELD_CHARS),
        summary: (req.summary ?? '').trim().slice(0, MAX_CONTRIBUTION_FIELD_CHARS),
        workItemId: linkedWork.id,
        subGoal: linkedWork.subGoal,
        ...(sessionOk ? { sessionId: req.sessionId } : {}),
        contributor: actor,
        contributorTenant: tenantId,
        ...(principal ? { contributorPrincipal: principal } : {}),
        status: 'open',
        openedAt: now,
        envelope: {
          version: 1,
          status: 'proposed',
          proposedBy: actor,
          proposedAt: now,
          lines: [{ id: lineId, ...structuredClone(preparedLine), used: 0 }],
        },
        events: [
          { id: openedEventId, kind: 'opened', at: now, actor, ...(principal ? { principal } : {}) },
          { id: proposalEventId, kind: 'envelope-proposed', at: now, actor, envelopeVersion: 1,
            body: 'v1 · 1 act', proposedByTenant: tenantId, envelopeProposalExpectedVersion: 0,
            envelopeProposalLines: persistedProposalLines,
            ...(proposalOwnerUserId === undefined ? {} : { envelopeProposalOwnerUserId: proposalOwnerUserId }),
            ...(principal ? { principal } : {}) },
        ],
      }
      contributions.push(c)
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId, options.actorUserId)
    })
  },
  getContributionCommentCreation(
    id: string,
    projectId: string,
    contributionId: string,
    body: string,
    tenantId: string,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionCommentCreationId(id)) return 'invalid'
    const contribution = contributions.find(
      (candidate) => candidate.id === contributionId && candidate.projectId === projectId,
    )
    if (!contribution) return undefined
    const event = contribution.events.find((candidate) => candidate.id === id)
    if (!event) {
      const collision = contributions.some((candidate) => candidate.events.some((entry) => entry.id === id))
      return collision ? 'invalid' : undefined
    }
    const normalizedBody = body.trim().slice(0, MAX_CONTRIBUTION_FIELD_CHARS)
    if (
      !normalizedBody ||
      event.kind !== 'note' ||
      event.notedByTenant !== tenantId ||
      event.body !== normalizedBody
    ) return 'invalid'
    return publicContribution(contribution, tenantId)
  },
  noteContribution(
    projectId: string,
    cid: string,
    body: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Contribution | 'capped' | 'invalid' | undefined {
    if (options.logicalId) {
      const represented = this.getContributionCommentCreation(
        options.logicalId,
        projectId,
        cid,
        body,
        tenantId,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') return 'invalid'
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    if (c.events.filter((e) => e.kind === 'note').length >= MAX_CONTRIBUTION_NOTES) return 'capped'
    const storedBody = body.trim().slice(0, MAX_CONTRIBUTION_FIELD_CHARS)
    if (!storedBody) return 'invalid'
    return commitMutationBatch(() => {
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'note',
        at: Date.now(),
        actor: tenantName(tenantId),
        body: storedBody,
        ...(options.logicalId ? { notedByTenant: tenantId } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  getContributionLanding(
    id: string,
    projectId: string,
    contributionId: string,
    tenantId: string,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionLandingId(id)) return 'invalid'
    const represented = contributions.find((candidate) => candidate.landingId === id)
    if (!represented) return undefined
    if (
      represented.id !== contributionId ||
      represented.projectId !== projectId ||
      represented.landedByTenant !== tenantId
    ) return 'invalid'
    return publicContribution(represented, tenantId)
  },
  landContribution(
    projectId: string,
    cid: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { eventActor?: string; logicalId?: string } = {},
  ): Contribution | 'forbidden' | 'closed' | 'needs-owner' | 'needs-review' | 'pending-effect' | 'closed-work' | 'needs-work-result' | undefined {
    if (options.logicalId) {
      const represented = this.getContributionLanding(options.logicalId, projectId, cid, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That Contribution landing identity is not valid for this account and ledger row.')
      }
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    const ownerActs = tenantWritesAs(tenantId, ownerTenant)
    const isContributor = c.contributorTenant !== undefined && c.contributorTenant === tenantId
    if (!isContributor && !ownerActs) return 'forbidden'
    if (c.status !== 'open') return 'closed'
    if (c.workItemId !== undefined && (!ownerActs || principal?.kind !== 'user' || options.eventActor !== undefined)) return 'needs-owner'
    if (c.effectAttempts?.some((run) => run.status === 'pending')) return 'pending-effect'
    let resolvedWork: { item: StoredOpenSubGoal; effectId: string } | undefined
    if (c.workItemId !== undefined) {
      if (!this.grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)) return 'forbidden'
      const item = openSubGoals.find((entry) => entry.id === c.workItemId && entry.projectId === projectId)
      const resolution = computeProjectWorkResolution(item, c)
      if (!item || resolution.status === 'closed') return 'closed-work'
      if (resolution.status !== 'ready') return 'needs-work-result'
      resolvedWork = { item, effectId: resolution.effectId }
    }
    if (!ownerActs) {
      const tier = tierFor(c)
      if (tier.level === 2) return 'needs-owner'
      if (tier.level === 1 && contributionReviewVersion(c) !== (c.changeset?.length ?? 0)) return 'needs-review'
    }
    return commitMutationBatch(() => {
      const now = Date.now()
      c.status = 'landed'
      c.landingNumber = nextLandingNumber({ kind: 'project', id: projectId })
      c.landedAt = now
      c.landedBy = tenantName(tenantId)
      c.landedByTenant = tenantId
      if (options.logicalId) c.landingId = options.logicalId
      c.events.push({ id: `cev-${(kernelState.seq.contribution += 1)}`, kind: 'landed', at: now, actor: options.eventActor ?? c.landedBy, ...(principal ? { principal } : {}) })
      if (resolvedWork) {
        const { item, effectId } = resolvedWork
        item.status = 'done'
        item.resolvedAt = now
        item.contributionResolution = { contributionId: c.id, effectId, by: c.landedBy }
        notifyTenants(workItemAudience(item), tenantId, {
          kind: 'work.resolved', actor: c.landedBy, projectId,
          projectName: findProject(projectId)?.name ?? '', subGoal: item.subGoal, workItemId: item.id,
        })
        emit({ type: 'openwork.changed', projectId })
      }
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  attentionLedger(projectId: string, tenantId: string): import('../../contract/index.ts').AttentionLedger { return coordinationSlice.attentionLedger.call(this, projectId, tenantId) },
  createDelegation(
    projectId: string,
    req: CreateDelegationRequest,
    tenantId: string,
    options: { logicalId?: string } = {},
  ): Delegation | 'forbidden' | 'invalid' | 'capped' | 'retired' | undefined {
    const project = findProject(projectId)
    if (!project) return undefined
    const ownerTenant = project.tenantId ?? defaultTenantId()
    if (!tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    if (options.logicalId) {
      if (!isDelegationCreationId(options.logicalId)) return 'invalid'
      if (delegationRetirements.some((retirement) => retirement.delegationId === options.logicalId)) {
        return 'retired'
      }
      const represented = delegations.find((delegation) => delegation.id === options.logicalId)
      if (represented) {
        if (represented.projectId !== projectId || represented.delegatorTenant !== tenantId) return 'invalid'
        return publicDelegation(represented, tenantId)
      }
    }
    if (delegations.filter((d) => d.projectId === projectId).length >= MAX_DELEGATIONS_PER_PROJECT) return 'capped'
    const agent = WORKER_AGENTS.get(req.agentId)
    if (
      !agent || (agent.tenantId ?? defaultTenantId()) !== tenantId ||
      !DELEGATED_ACT_KINDS.includes(req.actKind) ||
      typeof req.policy !== 'string' || !req.policy.trim() ||
      (req.escalation !== undefined && (!Array.isArray(req.escalation) || req.escalation.some((t) => !ESCALATION_TRIGGERS.includes(t)))) ||
      (req.mode !== undefined && req.mode !== 'draft' && req.mode !== 'decide')
    ) return 'invalid'
    if (req.policy.trim().length > MAX_DELEGATION_POLICY_CHARS ||
      (req.expiresAt !== undefined && (!validDelegationExpiry(req.expiresAt) || req.expiresAt <= Date.now()))) return 'invalid'
    const escalation = ESCALATION_TRIGGERS.filter((trigger) => trigger === 'effectful' || req.escalation?.includes(trigger))
    return commitMutationBatch(() => {
      const id = options.logicalId ?? `delegation-${kernelState.seq.delegation + 1}`
      if (!options.logicalId) kernelState.seq.delegation += 1
      const d: StoredDelegation = {
        id,
        projectId,
        agentId: req.agentId,
        agentLabel: agent.label,
        actKind: req.actKind,
        policy: req.policy.trim().slice(0, MAX_DELEGATION_POLICY_CHARS),
        escalation,
        mode: req.mode ?? 'draft',
        createdAt: Date.now(),
        revision: 0,
        ...(req.expiresAt === undefined ? {} : { expiresAt: req.expiresAt }),
        delegatorTenant: tenantId,
      }
      d.versions = delegationVersions(d)
      delegations.push(d)
      emit({ type: 'delegation.changed', projectId })
      persist()
      return publicDelegation(d, tenantId)
    })
  },
  deleteDelegation(
    projectId: string,
    did: string,
    tenantId: string,
    options: { expectedCreatedAt?: number; expectedRevision?: number; revocationId?: string } = {},
  ): true | 'forbidden' | 'invalid' | undefined {
    if (options.revocationId) {
      const replay = delegationRevocationReceipt(
        options.revocationId,
        projectId,
        did,
        options.expectedCreatedAt,
        tenantId,
        options.expectedRevision,
      )
      if (replay !== undefined) return replay
    }
    const i = delegations.findIndex((d) => d.id === did && d.projectId === projectId)
    if (i < 0) return undefined
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    if (delegations[i].delegatorTenant !== tenantId && !tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    const delegation = delegations[i]
    if (options.expectedRevision !== undefined && options.expectedRevision !== (delegation.revision ?? 0)) {
      throw new ConflictError('This Delegation policy changed. Review its current version before revoking it.')
    }
    if (options.expectedCreatedAt !== undefined && options.expectedCreatedAt !== delegation.createdAt) {
      throw new ConflictError(
        `This delegation no longer matches the reviewed authority (expected creation stamp ${options.expectedCreatedAt}, current stamp ${delegation.createdAt}).`,
      )
    }
    return commitMutationBatch(() => {
      delegations.splice(i, 1)
      if (isDelegationCreationId(delegation.id) || options.revocationId) {
        delegationRetirements.push({
          delegationId: delegation.id,
          projectId,
          createdAt: delegation.createdAt,
          ...(options.revocationId
            ? {
                revocationId: options.revocationId,
                revokedByTenant: tenantId,
                ...(options.expectedCreatedAt === undefined ? {} : { expectedCreatedAt: options.expectedCreatedAt }),
                ...(options.expectedRevision === undefined ? {} : { expectedRevision: options.expectedRevision }),
              }
            : {}),
        })
      }
      emit({ type: 'delegation.changed', projectId })
      persist()
      return true
    })
  },
  async runDelegatedModelJudgment(
    projectId: string,
    cid: string,
    did: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    logicalId: string,
    request: DelegatedJudgmentRequest,
  ): Promise<Contribution | 'forbidden' | 'invalid' | 'conflict' | 'unconfigured' | 'limit' | undefined> {
    if (!isDelegatedJudgmentId(logicalId) || !validJudgmentRequest(request)) return 'invalid'
    const c = contributions.find((entry) => entry.id === cid && entry.projectId === projectId)
    if (!c) return undefined
    const represented = c.judgmentAttempts?.find((run) => run.id === logicalId)
    if (represented) {
      return represented.tenantId === tenantId && represented.delegationId === did && sameJudgmentRequest(represented.request, request)
        ? publicContribution(c, tenantId) : 'conflict'
    }
    if (contributions.some((entry) => entry.events.some((event) => event.id === logicalId) ||
      entry.judgmentAttempts?.some((run) => run.id === logicalId))) return 'conflict'
    if (!this.contributionReviewOwner(projectId, tenantId)) return 'forbidden'
    const d = delegations.find((entry) => entry.id === did && entry.projectId === projectId)
    if (!d) return undefined
    if (d.delegatorTenant !== tenantId) return 'forbidden'
    const applicable = (): boolean => c.status === 'open' &&
      (d.expiresAt === undefined || d.expiresAt > Date.now()) &&
      (d.actKind === 'approve-envelope' ? c.envelope?.status === 'proposed' : !!c.changeset?.length && c.envelope?.status !== 'proposed')
    if (!applicable() || (d.revision ?? 0) !== request.expectedDelegationRevision ||
      (c.changeset?.at(-1)?.version ?? null) !== request.expectedChangesetVersion ||
      (c.envelope?.version ?? null) !== request.expectedEnvelopeVersion ||
      (c.judgmentAttempts?.length ?? 0) >= MAX_DELEGATED_JUDGMENTS ||
      c.judgmentAttempts?.some((run) => run.status === 'pending') || c.events.length >= MAX_CONTRIBUTION_EVENTS - 1) return 'conflict'
    const binding = structuredClone(request.reviewer)
    const agent = WORKER_AGENTS.get(binding.agentId)
    const provider = this.listProviders(tenantId).find((entry) => entry.id === binding.providerId)
    if (!agent || !provider) return undefined
    const bindingCurrent = (): boolean => {
      const currentAgent = WORKER_AGENTS.get(binding.agentId)
      const currentProvider = this.listProviders(tenantId).find((entry) => entry.id === binding.providerId)
      return !!currentAgent && !!currentProvider && d.agentId === binding.agentId &&
        (currentAgent.tenantId ?? defaultTenantId()) === tenantId && currentAgent.providerId === binding.providerId &&
        (currentAgent.revision ?? 0) === binding.agentRevision && (currentProvider.definitionRevision ?? 0) === binding.providerRevision &&
        (currentProvider.connectionRevision ?? 0) === binding.connectionRevision
    }
    if (!bindingCurrent()) return 'conflict'
    const config = structuredClone(this.providerExecutionConfig(provider.id))
    if (provider.kind === 'session' || endpointExecution(config) !== 'configured') return 'unconfigured'
    if (this.modelSpendLimit(agent, provider, tenantId)) return 'limit'
    const captureInput = (): DelegatedJudgmentInput => structuredClone({
      policy: {
        actKind: d.actKind, mode: d.mode, policy: d.policy!, escalation: d.escalation, revision: d.revision ?? 0,
        ...(d.expiresAt === undefined ? {} : { expiresAt: d.expiresAt }),
      },
      changeset: c.changeset?.at(-1) ?? null,
      envelope: publicContribution(c).envelope ?? null,
      risk: {
        effectful: isEffectfulContribution(c),
        unreviewed: !c.changeset?.length || contributionReviewVersion(c) !== c.changeset.at(-1)!.version,
        stranger: landedCountFor(projectId, c.contributorTenant) === 0,
        readOnlyEnvelope: (c.envelope?.lines ?? []).every((line) => isProjectEffectMonotonic(line.type)),
      },
    })
    const contextHash = (input: DelegatedJudgmentInput): string => judgmentContextHash({
      input, contributor: c.contributorTenant, owner: findProject(projectId)?.tenantId ?? defaultTenantId(),
      reviewRequired: c.reviewRequired === true, reviewedVersion: contributionReviewVersion(c),
    })
    const frozen = captureInput()
    const run: StoredDelegatedJudgment = {
      id: logicalId, delegationId: did, delegationRevision: d.revision ?? 0, actKind: d.actKind, mode: d.mode,
      changesetVersion: request.expectedChangesetVersion, envelopeVersion: request.expectedEnvelopeVersion,
      reviewer: agent.label, provider: provider.label, model: resolvedModelId(config),
      startedAt: Math.max(Date.now(), (c.judgmentAttempts?.at(-1)?.startedAt ?? 0) + 1), status: 'pending',
      tenantId, request: structuredClone(request), delegationCreatedAt: d.createdAt, contextHash: contextHash(frozen),
    }
    const fence = {}
    commitMutationBatch(() => {
      c.judgmentAttempts ??= []
      c.judgmentAttempts.push(run)
      emit({ type: 'contribution.changed', projectId })
      persist()
    })
    activeDelegatedJudgments.set(logicalId, fence)
    try {
      let result: { decision: 'approve' | 'decline' | 'escalate'; summary: string } | undefined
      let failure: 'failed' | 'uncertain' | undefined
      const fired = frozen.policy.escalation.filter((trigger) => frozen.risk[trigger])
      if (frozen.risk.effectful || !frozen.risk.readOnlyEnvelope || fired.length) {
        result = { decision: 'escalate', summary: `Human judgment required: ${fired.length ? fired.join(', ') : 'external effects'}. No model request was sent.` }
      } else {
        try {
          result = await generateDelegatedJudgment(frozen, config, (usage) => {
            if (activeDelegatedJudgments.get(logicalId) !== fence) throw new Error('Judgment execution was replaced.')
            this.recordUsage(usage.inputTokens, usage.outputTokens, tenantId, provider.id)
          })
        } catch (error) {
          if (error instanceof UsageRecordingError) throw error.cause ?? error
          failure = error instanceof DelegatedJudgmentGenerationError ? 'failed' : 'uncertain'
        }
      }
      if (activeDelegatedJudgments.get(logicalId) !== fence) return 'conflict'
      return commitMutationBatch(() => {
        run.finishedAt = Math.max(Date.now(), run.startedAt)
        if (!result) run.status = failure ?? 'uncertain'
        else {
          run.decision = result.decision
          run.summary = result.summary
          const currentGrant = delegations.find((entry) => entry.id === did && entry.projectId === projectId)
          const current = this.contributionReviewOwner(projectId, tenantId) && currentGrant === d &&
            d.delegatorTenant === tenantId && d.createdAt === run.delegationCreatedAt &&
            (d.revision ?? 0) === run.delegationRevision && applicable() && bindingCurrent() &&
            JSON.stringify(this.providerExecutionConfig(provider.id)) === JSON.stringify(config) &&
            contextHash(captureInput()) === run.contextHash && c.events.length < MAX_CONTRIBUTION_EVENTS - 1
          if (!current) run.status = 'stale'
          else {
            const stamp = `${run.reviewer} for ${tenantName(tenantId)} · ${did} v${run.delegationRevision}`
            run.status = result.decision === 'decline' ? 'declined' : result.decision === 'escalate' ? 'escalated' : d.mode === 'draft' ? 'draft' : 'decided'
            if (run.status === 'decided') {
              const applied = d.actKind === 'approve-envelope'
                ? this.approveEnvelope(projectId, cid, tenantId, principal, stamp, { expectedVersion: run.envelopeVersion! })
                : this.landContribution(projectId, cid, tenantId, principal, { eventActor: stamp })
              if (typeof applied !== 'object') run.status = 'stale'
            }
            if (run.status !== 'stale') c.events.push({
              id: logicalId, at: run.finishedAt, actor: stamp, delegationId: did, delegationRevision: run.delegationRevision,
              delegatedByTenant: tenantId, ...(principal ? { principal } : {}),
              kind: run.status === 'decided' ? 'delegated-decision' : run.status === 'draft' ? 'delegated-draft' :
                run.status === 'declined' ? 'delegated-decline' : 'delegated-escalation',
              // Public history never contains model prose derived from private policy.
              body: run.status === 'decided' ? 'Applied the approved delegated act.' : run.status === 'draft' ? 'Recommended approval; no act applied.' :
                run.status === 'declined' ? 'Declined the delegated act; the owner remains in control.' : 'Escalated to the owner; no act applied.',
            })
          }
        }
        emit({ type: 'contribution.changed', projectId })
        persist()
        return publicContribution(c, tenantId)
      })
    } finally {
      if (activeDelegatedJudgments.get(logicalId) === fence) activeDelegatedJudgments.delete(logicalId)
    }
  },
  async runContributionModelReview(
    projectId: string,
    cid: string,
    tenantId: string,
    logicalId: string,
    expectedVersion: number,
    binding: ContributionReviewerBinding,
  ): Promise<Contribution | 'forbidden' | 'invalid' | 'conflict' | 'unconfigured' | 'limit' | undefined> {
    if (!this.contributionReviewOwner(projectId, tenantId)) return 'forbidden'
    if (!isContributionReviewId(logicalId) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || !validReviewerBinding(binding)) return 'invalid'
    const c = contributions.find((entry) => entry.id === cid && entry.projectId === projectId)
    if (!c) return undefined
    const represented = c.reviewAttempts?.find((run) => run.id === logicalId)
    if (represented) {
      return represented.tenantId === tenantId && represented.version === expectedVersion && sameReviewerBinding(represented.binding, binding)
        ? publicContribution(c, tenantId) : 'conflict'
    }
    if (contributions.some((entry) => entry.events.some((event) => event.id === logicalId) || entry.reviewAttempts?.some((run) => run.id === logicalId))) return 'conflict'
    const version = c.changeset?.at(-1)
    if (c.status !== 'open' || !version || version.version !== expectedVersion ||
      (c.reviewAttempts?.length ?? 0) >= MAX_CONTRIBUTION_REVIEWS || c.reviewAttempts?.some((run) => run.status === 'pending')) return 'conflict'
    const agent = this.listAgents(tenantId).find((entry) => entry.id === binding.agentId)
    const provider = this.listProviders(tenantId).find((entry) => entry.id === binding.providerId)
    if (!agent || !provider) return undefined
    if (agent.providerId !== provider.id || (agent.revision ?? 0) !== binding.agentRevision ||
      (provider.definitionRevision ?? 0) !== binding.providerRevision || (provider.connectionRevision ?? 0) !== binding.connectionRevision) return 'conflict'
    const config = structuredClone(this.providerExecutionConfig(provider.id))
    if (provider.kind === 'session' || endpointExecution(config) !== 'configured') return 'unconfigured'
    if (this.modelSpendLimit(agent, provider, tenantId)) return 'limit'
    const frozenVersion = structuredClone(version)
    const frozenAgent = structuredClone(agent)
    const run: StoredContributionReview = {
      id: logicalId, version: expectedVersion, tenantId, binding: { ...binding },
      changesetHash: reviewChangesetHash(frozenVersion),
      reviewer: agent.label, provider: provider.label, model: resolvedModelId(config),
      startedAt: Math.max(Date.now(), (c.reviewAttempts?.at(-1)?.startedAt ?? 0) + 1), status: 'pending',
    }
    const fence = {}
    commitMutationBatch(() => {
      c.reviewAttempts ??= []
      c.reviewAttempts.push(run)
      emit({ type: 'contribution.changed', projectId })
      persist()
    })
    activeContributionReviews.set(logicalId, fence)
    try {
      let result: import('../../contract/index.ts').ContributionReviewResult | undefined
      let failure: 'failed' | 'uncertain' | undefined
      try {
        result = await generateContributionReview(frozenVersion, frozenAgent, config, (usage) => {
          if (activeContributionReviews.get(logicalId) !== fence) throw new Error('Review execution was replaced.')
          this.recordUsage(usage.inputTokens, usage.outputTokens, tenantId, provider.id)
        })
      } catch (error) {
        if (error instanceof UsageRecordingError) throw error.cause ?? error
        failure = error instanceof ContributionReviewGenerationError ? 'failed' : 'uncertain'
      }
      if (activeContributionReviews.get(logicalId) !== fence) return 'conflict'
      return commitMutationBatch(() => {
        run.finishedAt = Math.max(Date.now(), run.startedAt)
        if (result) {
          run.summary = result.summary
          run.findings = result.findings
          run.status = c.status !== 'open' || !c.changeset?.at(-1) || reviewChangesetHash(c.changeset.at(-1)!) !== run.changesetHash
            ? 'stale' : result.findings.length ? 'findings' : 'passed'
        } else run.status = failure ?? 'uncertain'
        emit({ type: 'contribution.changed', projectId })
        persist()
        return publicContribution(c, tenantId)
      })
    } finally {
      if (activeContributionReviews.get(logicalId) === fence) activeContributionReviews.delete(logicalId)
    }
  },
  getContributionReviewRequirement(
    id: string,
    projectId: string,
    contributionId: string,
    tenantId: string,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionReviewRequirementId(id)) return 'invalid'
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
      event.kind !== 'review-required' ||
      event.reviewRequiredByTenant !== tenantId ||
      contribution.reviewRequired !== true
    ) return 'invalid'
    return publicContribution(contribution, tenantId)
  },
  requireContributionReview(
    projectId: string,
    cid: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Contribution | 'forbidden' | 'conflict' | 'invalid' | undefined {
    if (options.logicalId) {
      const represented = this.getContributionReviewRequirement(
        options.logicalId,
        projectId,
        cid,
        tenantId,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') return 'invalid'
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    if (!tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    if (c.status !== 'open' || c.reviewRequired === true) return 'conflict'
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS) return 'conflict'
    return commitMutationBatch(() => {
      c.reviewRequired = true
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'review-required',
        at: Date.now(),
        actor: tenantName(tenantId),
        ...(options.logicalId ? { reviewRequiredByTenant: tenantId } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  reviewContribution(
    projectId: string,
    cid: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string; expectedVersion?: number } = {},
  ): Contribution | 'nothing' | 'stale' | 'conflict' | 'invalid' | 'unconfigured' | undefined {
    if (contributionRuntimeMode() === 'unconfigured') return 'unconfigured'
    if (options.logicalId) {
      const represented = this.getContributionReview(
        options.logicalId,
        projectId,
        cid,
        tenantId,
        options.expectedVersion,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') return 'invalid'
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    const latest = c.changeset?.length ?? 0
    if (c.status !== 'open' || latest === 0) return 'nothing'
    if (
      options.expectedVersion !== undefined &&
      (!Number.isSafeInteger(options.expectedVersion) || options.expectedVersion < 1)
    ) return 'invalid'
    if (options.expectedVersion !== undefined && options.expectedVersion !== latest) return 'stale'
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS) return 'conflict'
    return commitMutationBatch(() => {
      c.reviewedVersion = latest
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'review-passed',
        at: Date.now(),
        actor: 'Adversarial reviewer (mock)',
        body: `no confirmed findings · v${latest}`,
        reviewedVersion: latest,
        ...(options.logicalId ? { reviewedByTenant: tenantId } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  getContributionCrystallization(
    id: string,
    projectId: string,
    contributionId: string,
    req: import('../../contract/index.ts').CrystallizeRequest,
    tenantId: string,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionCrystallizationId(id)) return 'invalid'
    const contribution = contributions.find(
      (candidate) => candidate.id === contributionId && candidate.projectId === projectId,
    )
    if (!contribution) return undefined
    const event = contribution.events.find((candidate) => candidate.id === id)
    if (!event) {
      const collision = contributions.some((candidate) => candidate.events.some((entry) => entry.id === id))
      return collision ? 'invalid' : undefined
    }
    const entries = normalizedCrystallizationEntries(req)
    if (
      event.kind !== 'crystallized' ||
      !Number.isSafeInteger(event.changesetVersion) ||
      (event.changesetVersion ?? 0) < 1 ||
      event.crystallizedByTenant !== tenantId ||
      !entries
    ) return 'invalid'
    const version = contribution.changeset?.find((candidate) => candidate.version === event.changesetVersion)
    if (!version || !crystallizationMatchesVersion(entries, version)) return 'invalid'
    return publicContribution(contribution, tenantId)
  },
  crystallizeContribution(
    projectId: string,
    cid: string,
    req: import('../../contract/index.ts').CrystallizeRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Contribution | 'forbidden' | 'closed' | 'invalid' | 'capped' | undefined {
    if (options.logicalId) {
      const represented = this.getContributionCrystallization(options.logicalId, projectId, cid, req, tenantId)
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That Contribution crystallization identity is not valid for this account, ledger row, and payload.')
      }
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    const isContributor = c.contributorTenant !== undefined && c.contributorTenant === tenantId
    if (!isContributor && !tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    if (c.status !== 'open') return 'closed'
    const entries = normalizedCrystallizationEntries(req)
    if (!entries) return 'invalid'
    const versions = c.changeset ?? []
    if (versions.length >= MAX_CHANGESET_VERSIONS) return 'capped'
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS) return 'capped'
    const now = Date.now()
    const actor = tenantName(tenantId)
    const version: import('../../contract/index.ts').ChangesetVersion = {
      version: versions.length + 1,
      at: now,
      by: actor,
      entries: entries.map((entry) => ({
        id: `cev-${(kernelState.seq.contribution += 1)}`,
        ...entry,
      })),
    }
    // The review delta vs the prior version, keyed by (kind, target): what a
    // returning reviewer reads first (CW4 — "what changed since I looked").
    const prior = versions.at(-1)
    let delta = ''
    if (prior) {
      const key = (e: { kind: string; target: string }) => `${e.kind}:${e.target}`
      const prev = new Map(prior.entries.map((e) => [key(e), e]))
      const next = new Map(version.entries.map((e) => [key(e), e]))
      let added = 0, removed = 0, changed = 0
      for (const [k, e] of next) {
        const p = prev.get(k)
        if (!p) added += 1
        else if (p.after !== e.after || (p.before ?? '') !== (e.before ?? '')) changed += 1
      }
      for (const k of prev.keys()) if (!next.has(k)) removed += 1
      delta = ` (vs v${prior.version}: +${added} −${removed} ~${changed})`
    }
    return commitMutationBatch(() => {
      c.changeset = [...versions, version]
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'crystallized',
        at: now,
        actor,
        changesetVersion: version.version,
        body: `v${version.version} · ${version.entries.length} change${version.entries.length === 1 ? '' : 's'}${delta}`,
        ...(options.logicalId ? { crystallizedByTenant: tenantId } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  getContributionEnvelopeProposal(
    id: string,
    projectId: string,
    contributionId: string,
    req: import('../../contract/index.ts').ProposeEnvelopeRequest,
    tenantId: string,
    actorUserId?: string,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionEnvelopeProposalId(id)) return 'invalid'
    const contribution = contributions.find(
      (candidate) => candidate.id === contributionId && candidate.projectId === projectId,
    )
    if (!contribution) return undefined
    const event = contribution.events.find((candidate) => candidate.id === id)
    if (!event) {
      const collision = contributions.some((candidate) => candidate.events.some((entry) => entry.id === id))
      return collision ? 'invalid' : undefined
    }
    const lines = normalizedEnvelopeProposalLines(req)
    if (
      event.kind !== 'envelope-proposed' ||
      !Number.isSafeInteger(event.envelopeVersion) ||
      (event.envelopeVersion ?? 0) < 1 ||
      event.proposedByTenant !== tenantId ||
      event.envelopeProposalExpectedVersion !== req.expectedVersion ||
      !lines ||
      !event.envelopeProposalLines ||
      !envelopeProposalLinesMatch(lines, event.envelopeProposalLines)
    ) return 'invalid'
    const ownerUserId = contributionMcpProposalOwner(event)
    if (ownerUserId && activeMcpActor(tenantId, actorUserId) !== ownerUserId) return 'invalid'
    return publicContribution(contribution, tenantId, actorUserId)
  },
  proposeEnvelope(
    projectId: string,
    cid: string,
    req: import('../../contract/index.ts').ProposeEnvelopeRequest,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string; preparedLines?: Array<Omit<StoredContributionEnvelopeLine, 'id' | 'used'>> } = {},
  ): Contribution | 'closed' | 'invalid' | 'forbidden' | 'conflict' | 'capped' | undefined {
    const actorUserId = principal?.kind === 'user' ? activeMcpActor(tenantId, principal.id) : undefined
    if (
      req.expectedVersion !== undefined &&
      (!Number.isSafeInteger(req.expectedVersion) || req.expectedVersion < 0)
    ) return 'invalid'
    if (options.logicalId) {
      const represented = this.getContributionEnvelopeProposal(
        options.logicalId,
        projectId,
        cid,
        req,
        tenantId,
        actorUserId,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That Contribution envelope proposal identity is not valid for this account, ledger row, base version, and payload.')
      }
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    if (c.status !== 'open') return 'closed'
    if (c.effectAttempts?.some((run) => run.status === 'pending')) return 'conflict'
    const currentVersion = c.envelope?.version ?? 0
    if (req.expectedVersion !== undefined && currentVersion !== req.expectedVersion) return 'conflict'
    if (c.envelope?.status === 'approved') {
      const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
      const isContributor = c.contributorTenant !== undefined && c.contributorTenant === tenantId
      if (!isContributor && !tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    }
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS) return 'capped'
    const lines = normalizedEnvelopeProposalLines(req)
    if (!lines) return 'invalid'
    const bound = lines.some((line) => line.mcp)
    if (bound && (!options.preparedLines || req.expectedVersion === undefined || !options.logicalId)) return 'invalid'
    const storedLines: Array<Omit<StoredContributionEnvelopeLine, 'id' | 'used'>> = options.preparedLines ?? lines.map(({ mcp: _mcp, ...line }) => line)
    if (storedLines.length !== lines.length || !storedLines.every((line) =>
      currentContributionMcpLine(this, tenantId, { ...line, id: 'preparing', used: 0 }, actorUserId))) return 'invalid'
    const envelopeProposalOwnerUserId = storedLines.find((line) => line.mcpAuthority?.ownerUserId !== undefined)?.mcpAuthority?.ownerUserId
    const proposalLines = lines.map((line, index) => {
      const transport = storedLines[index]?.mcp?.transport
      return line.mcp && transport === 'stdio' ? { ...line, mcp: { ...line.mcp, transport } } : line
    })
    const now = Date.now()
    const actor = tenantName(tenantId)
    const version = currentVersion + 1
    const superseded = c.envelope
      ? ` (supersedes v${c.envelope.version}: ${c.envelope.lines.map((l) => `${l.type}→${l.target} ${l.used}/${l.cardinality}`).join(', ')})`
      : ''
    return commitMutationBatch(() => {
      c.envelope = {
        version,
        status: 'proposed',
        proposedBy: actor,
        proposedAt: now,
        lines: storedLines.map((line) => ({
          id: `cev-${(kernelState.seq.contribution += 1)}`,
          ...structuredClone(line),
          used: 0,
        })),
      }
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'envelope-proposed',
        at: now,
        actor,
        envelopeVersion: version,
        body: `v${version} · ${lines.length} act${lines.length === 1 ? '' : 's'}${superseded}`,
        ...(options.logicalId ? {
          proposedByTenant: tenantId,
          envelopeProposalLines: structuredClone(proposalLines),
          ...(envelopeProposalOwnerUserId === undefined ? {} : { envelopeProposalOwnerUserId }),
          ...(req.expectedVersion !== undefined
            ? { envelopeProposalExpectedVersion: req.expectedVersion }
            : {}),
        } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId, actorUserId)
    })
  },
  getContributionEnvelopeApproval(
    id: string,
    projectId: string,
    contributionId: string,
    tenantId: string,
    expectedVersion?: number,
    actorUserId?: string,
  ): Contribution | 'invalid' | undefined {
    if (!isContributionEnvelopeApprovalId(id)) return 'invalid'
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
      event.kind !== 'envelope-approved' ||
      !Number.isSafeInteger(event.envelopeVersion) ||
      (event.envelopeVersion ?? 0) < 1 ||
      event.approvedByTenant !== tenantId ||
      (expectedVersion !== undefined && event.envelopeVersion !== expectedVersion)
    ) return 'invalid'
    return publicContribution(contribution, tenantId, actorUserId)
  },
  approveEnvelope(
    projectId: string,
    cid: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    eventActor?: string,
    options: { logicalId?: string; expectedVersion?: number } = {},
  ): Contribution | 'forbidden' | 'conflict' | undefined {
    const actorUserId = principal?.kind === 'user' ? activeMcpActor(tenantId, principal.id) : undefined
    if (options.logicalId) {
      const represented = this.getContributionEnvelopeApproval(
        options.logicalId,
        projectId,
        cid,
        tenantId,
        options.expectedVersion,
        actorUserId,
      )
      if (typeof represented === 'object') return represented
      if (represented === 'invalid') {
        throw new ValidationError('That Contribution envelope approval identity is not valid for this account, ledger row, and reviewed version.')
      }
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c?.envelope) return undefined
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    if (!tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    if (c.status !== 'open' || c.envelope.status !== 'proposed') return 'conflict'
    if (c.envelope.lines.some((line) => line.mcp) && options.expectedVersion === undefined) return 'conflict'
    if (options.expectedVersion !== undefined && c.envelope.version !== options.expectedVersion) return 'conflict'
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS) return 'conflict'
    const now = Date.now()
    const actor = tenantName(tenantId)
    const approvedVersion = c.envelope.version
    return commitMutationBatch(() => {
      c.envelope!.status = 'approved'
      c.envelope!.approvedBy = actor
      c.envelope!.approvedAt = now
      c.envelope!.approvedVersion = approvedVersion
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'envelope-approved',
        at: now,
        actor: eventActor ?? actor,
        envelopeVersion: approvedVersion,
        body: `v${approvedVersion}`,
        ...(options.logicalId ? { approvedByTenant: tenantId } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId, actorUserId)
    })
  },
  getContributionEffectExecution(
    id: string,
    projectId: string,
    contributionId: string,
    lineId: string,
    tenantId: string,
  ): { contribution: Contribution; result: 'executed' | 'unapproved' | 'refused' } | 'invalid' | undefined {
    if (!isContributionEffectExecutionId(id)) return 'invalid'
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
      (event.kind !== 'effect-executed' && event.kind !== 'effect-refused') ||
      event.lineId !== lineId ||
      event.effectByTenant !== tenantId ||
      event.effectResult === undefined
    ) return 'invalid'
    return { contribution: publicContribution(contribution, tenantId), result: event.effectResult }
  },
  runEnvelopeEffect(
    projectId: string,
    cid: string,
    lineId: string,
    tenantId: string,
    principal: PrincipalRef | undefined,
    options: { logicalId?: string } = {},
  ): Contribution | 'forbidden' | 'closed' | 'unapproved' | 'refused' | 'unconfigured' | undefined {
    if (contributionRuntimeMode() === 'unconfigured') return 'unconfigured'
    if (options.logicalId) {
      const represented = this.getContributionEffectExecution(
        options.logicalId,
        projectId,
        cid,
        lineId,
        tenantId,
      )
      if (typeof represented === 'object') {
        return represented.result === 'executed' ? represented.contribution : represented.result
      }
      if (represented === 'invalid') {
        throw new ValidationError('That Contribution effect identity is not valid for this account, ledger row, and envelope line.')
      }
    }
    const c = contributions.find((x) => x.id === cid && x.projectId === projectId)
    if (!c) return undefined
    const ownerTenant = findProject(projectId)?.tenantId ?? defaultTenantId()
    const isContributor = c.contributorTenant !== undefined && c.contributorTenant === tenantId
    if (!isContributor && !tenantWritesAs(tenantId, ownerTenant)) return 'forbidden'
    if (c.status !== 'open') return 'closed'
    const now = Date.now()
    const actor = tenantName(tenantId)
    const refuse = (reason: string): 'unapproved' | 'refused' => {
      const result = reason.startsWith('no approved envelope') ? 'unapproved' : 'refused'
      if (c.events.length < MAX_CONTRIBUTION_EVENTS) {
        commitMutationBatch(() => {
          c.events.push({
            id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
            kind: 'effect-refused',
            at: now,
            actor,
            body: reason,
            lineId,
            ...(options.logicalId ? { effectByTenant: tenantId, effectResult: result } : {}),
            ...(principal ? { principal } : {}),
          })
          emit({ type: 'contribution.changed', projectId })
          persist()
        })
      }
      return result
    }
    if (c.events.length >= MAX_CONTRIBUTION_EVENTS) return 'refused'
    if (!c.envelope || c.envelope.status !== 'approved') return refuse('no approved envelope covers this act')
    const line = c.envelope.lines.find((l) => l.id === lineId)
    if (!line) return refuse('outside the approved envelope — amend and re-approve')
    if (line.mcp || line.mcpAuthority || line.harness === 'explicit-call') return 'refused'
    if (line.used >= line.cardinality) return refuse(`${line.type} → ${line.target}: cardinality exhausted (${line.cardinality} of ${line.cardinality} used)`)
    return commitMutationBatch(() => {
      line.used += 1
      // The floor covers history: once an irreversible act runs, the Tier-2
      // stamp is permanent (never unset — see the contract field's rationale).
      if (!isProjectEffectMonotonic(line.type)) c.effectsFired = true
      c.events.push({
        id: options.logicalId ?? `cev-${(kernelState.seq.contribution += 1)}`,
        kind: 'effect-executed',
        at: now,
        actor,
        body: `${line.type} → ${line.target} · ${line.harness} · ${line.used}/${line.cardinality}`,
        lineId,
        ...(options.logicalId ? { effectByTenant: tenantId, effectResult: 'executed' } : {}),
        ...(principal ? { principal } : {}),
      })
      emit({ type: 'contribution.changed', projectId })
      persist()
      return publicContribution(c, tenantId)
    })
  },
  createA2aPeer(name: string, tenantId?: string): { peer: A2aPeer; token: string } { return coordinationSlice.createA2aPeer.call(this, name, tenantId) },
  commissionMcpReview(id: string, viewerTenant: string, actorUserId: string,
    selection?: CommissionMcpModelSelection): CommissionMcpReview | undefined {
    return commissionMcpHost.review(id, viewerTenant, actorUserId, selection)
  },
  commissionMcpWorkCandidates() {
    return commissionMcpWorkCandidates()
  },
  decideCommissionMcp(id: string, viewerTenant: string, request: CommissionMcpDecisionRequest,
    actorUserId: string): CommissionMcpDecisionResponse | undefined {
    return commissionMcpHost.decide(id, viewerTenant, request, actorUserId)
  },
  runCommissionMcpWork(id: string, tenantId: string, actorUserId: string, itemId: string, signal?: AbortSignal) {
    return commissionMcpExecution.run(id, tenantId, actorUserId, itemId, signal)
  },
  decideRoutineMcp(id: string, viewerTenant: string, request: RoutineMcpDecisionRequest, actorUserId?: string): RoutineMcpDecisionResponse | undefined {
    const review = this.routineMcpReview(id, viewerTenant, actorUserId)
    const task = schedules.find(task => task.id === id)
    if (!review || !task) return undefined
    const tenantId = task.tenantId ?? defaultTenantId()
    const actor = activeMcpActor(tenantId, actorUserId)
    if (actorUserId !== undefined && actor !== actorUserId) return undefined
    return commitMutationBatch(() => {
      const decision = routineMcpRegistry.decide({ tenantId, routineId: id }, request, {
        definitionRevision: review.definitionRevision, reviewHash: review.reviewHash, now: Date.now(),
        actorUserId: actor,
        allowLocalPrograms: mcpRuntimeCapabilities().localProcesses === true,
        connection: (connectionId, owner, person) => {
          if (!review.tools.some(tool => tool.connectionId === connectionId)) return undefined
          return this.mcpConnection(connectionId, owner, person)
        },
      })
      if (!decision.replayed) {
        emit({ type: 'schedule.changed', taskId: id, tenantId: task.tenantId })
        persist()
      }
      return { routineId: id, requestId: request.requestId, decisionId: decision.decisionId, review: this.routineMcpReview(id, viewerTenant, actorUserId)! }
    })
  },
  async executeRoutineMcpCall(taskId: string, runId: string, call: McpBoundToolCall, key: string, signal?: AbortSignal,
    execute: typeof executeBoundMcpCall = executeBoundMcpCall): Promise<RoutineMcpCallReceipt> {
    const task = schedules.find(task => task.id === taskId)
    const run = task?.runs.find(run => run.id === runId)
    if (!task || !run || run.status !== 'running' || signal?.aborted) throw new RoutineMcpPolicyError('denied')
    const owner = task.tenantId ?? defaultTenantId()
    const ledger = routineMcpRegistry.run(owner, taskId, runId)
    if (!ledger) throw new RoutineMcpPolicyError('denied')
    const reserved = commitMutationBatch(() => {
      const reservation = reserveRoutineMcpCall(ledger, { key, call, live: routineMcpRegistry.policy(owner, taskId),
        definitionRevision: task.revision ?? 0, reviewHash: routineMcpFacts(task).reviewHash, now: Date.now(),
        allowLocalPrograms: mcpRuntimeCapabilities().localProcesses === true,
        connection: (id, tenant, person) => this.mcpConnection(id, tenant, person) })
      if (reservation.created) {
        routineMcpRegistry.setRun(reservation.run)
        emit({ type: 'schedule.changed', taskId, tenantId: task.tenantId })
        persist()
      }
      return reservation
    })
    if (!reserved.created) return publicRoutineMcpReceipt(reserved.receipt)
    const settle = (outcome: McpBoundExecutionOutcome): RoutineMcpCallReceipt => commitMutationBatch(() => {
      const current = routineMcpRegistry.run(owner, taskId, runId)
      const receipt = current?.calls.find(receipt => receipt.id === reserved.receipt.id)
      if (!current || !receipt) return { ...publicRoutineMcpReceipt(reserved.receipt), status: 'uncertain', finishedAt: Date.now() }
      if (receipt.status !== 'pending') return publicRoutineMcpReceipt(receipt)
      const settled = settleRoutineMcpCall(current, receipt.id, outcome, Math.max(Date.now(), receipt.startedAt))
      routineMcpRegistry.setRun(settled)
      const result = settled.calls.find(call => call.id === receipt.id)!
      if (routineMcpReceiptNeedsReview(result)) {
        pauseRoutineMcp(task)
        this.failScheduleRun(taskId, runId, 'execution_error',
          'External MCP work may have taken effect. This Routine is paused. Review its call receipts before enabling it and renewing permission.')
      }
      emit({ type: 'schedule.changed', taskId, tenantId: task.tenantId })
      persist()
      return publicRoutineMcpReceipt(result)
    })
    const onAbort = () => { settle({ status: 'uncertain', summary: 'External MCP execution was interrupted.' }) }
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      if (signal?.aborted) return settle({ status: 'uncertain', summary: '' })
      let outcome: McpBoundExecutionOutcome
      try {
        outcome = await execute(this, owner, reserved.receipt.call, () => {
          const current = routineMcpRegistry.run(owner, taskId, runId)
          const context = this.routineExecutionContext(taskId, runId)
          return !signal?.aborted && !kernelState.persistenceFault && !!context && !context.blocked &&
            current?.calls.some(receipt => receipt.id === reserved.receipt.id && receipt.status === 'pending') === true &&
            routineMcpCallPermitted(current.permission, routineMcpRegistry.policy(owner, taskId), task.revision ?? 0,
              reserved.receipt.call, Date.now(), (id, tenant, person) => this.mcpConnection(id, tenant, person), routineMcpFacts(task).reviewHash,
              mcpRuntimeCapabilities().localProcesses === true)
        }, routineMcpPermissionOwner(ledger.permission), signal)
      } catch { outcome = { status: 'uncertain', summary: '' } }
      return settle(outcome)
    } finally { signal?.removeEventListener('abort', onAbort) }
  },
}

export type Store = typeof store
bindStore(store)
