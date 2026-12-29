/** Worker Agents, directory, search, system prompts, commissions, open work, proposals, and notifications routes. */
import type {
  CreateAgentRequest,
  CreateCommissionRequest,
  DeclineProposalRequest,
  DeleteAgentRequest,
  DeleteCommissionRequest,
  DeleteSystemPromptRequest,
  MarkNotificationsReadRequest,
  PostOpenSubGoalRequest,
  PostProposalCommentRequest,
  PostWorkItemCommentRequest,
  PromptProbeRequest,
  ProposeAgentChangeRequest,
  ProxyRequest,
  ReserveSubGoalRequest,
  SetWatchRequest,
  UpdateAgentRequest,
} from '../../contract/index.ts'
import { NOTIFICATION_CAP, PROJECT_EFFECT_TYPES, PROJECT_ROLES, SELF_PROJECT_HOLDER } from '../../contract/index.ts'
import {
  MAX_ARTIFACT_VERSION_SEARCH_QUERY_CHARS,
  MAX_SEARCH_QUERY_CHARS,
  SEARCH_HIT_TYPES,
  parseSearchPage,
} from '../../contract/search.ts'
import { agentCreationId, agentForkCreationId } from '../agentCreationIdentity.ts'
import { agentProposalCommentCreationId } from '../agentProposalCommentCreationIdentity.ts'
import { agentProposalCreationId } from '../agentProposalCreationIdentity.ts'
import { agentProposalVerdictId } from '../agentProposalVerdictIdentity.ts'
import { AuthorityError } from '../authority.ts'
import { commissionCreationId } from '../commissionCreationIdentity.ts'
import { ConflictError, ValidationError } from '../conflict.ts'
import { GuardianError } from '../guardian.ts'
import { headerValue, sendError, sendJson } from '../http/respond.ts'
import { userPrincipal } from '../identity.ts'
import { LimitError } from '../limit.ts'
import { TOOL_CATALOG, TOOL_NAMES } from '../model/tools.ts'
import { openWorkCreationId } from '../openWorkCreationIdentity.ts'
import { store } from '../store/index.ts'
import { systemPromptCreationId } from '../systemPromptCreationIdentity.ts'
import { BudgetError } from '../usage.ts'
import { workItemCommentCreationId } from '../workItemCommentCreationIdentity.ts'
import { workItemRetractionId } from '../workItemRetractionIdentity.ts'
import { commissionConfigurationUpdate, commissionCreate, commissionDelete } from './commissionConfiguration.ts'
import { fixtureAutomation, type RouterDeps } from './context.ts'
import { revisionedDelete } from './revisionedDeletion.ts'
import { systemPromptCreate, systemPromptDefinitionUpdate } from './systemPromptDefinition.ts'

void PROJECT_ROLES

export function registerAgentsPromptsCommissionsRoutes(deps: RouterDeps): void {
  const {
    r,
    idempotent,
    sendList,
    denyForeignEntry,
    commissionActorDenied,
    projectHiddenFrom,
    agentCreationPerson,
  } = deps

  // ── Worker Agents (docs/agent-commons.md, D6) ──────────────────────────────
  r.get('/agents', ({ req, res }) => {
    sendJson(res, store.listAgents(store.identity(req.headers).tenant.id))
  })
  r.get('/audit', ({ req, res, url }) => {
    sendList(res, url, store.listAuditLog(store.identity(req.headers).tenant.id), (e) => e.id)
  })
  r.aliasGet('/agents/:id', 'GET /agents', 'the by-id agent read is a focused projection of the agent collection visible in the UI', ({ req, res, params }) => {
    const agent = store.listAgents(store.identity(req.headers).tenant.id).find((a) => a.id === params.id)
    if (!agent) return sendError(res, 'not_found', `No agent '${params.id}'`)
    sendJson(res, agent)
  })

  const badAgentRef = (input: { providerId?: string; systemPromptId?: string }, tenantId: string): string | null => {
    if (input.providerId && !store.listProviders(tenantId).some((p) => p.id === input.providerId)) {
      return `No provider '${input.providerId}'`
    }
    if (input.systemPromptId && !store.listSystemPrompts(tenantId).some((p) => p.id === input.systemPromptId)) {
      return `No system prompt '${input.systemPromptId}'`
    }
    return null
  }

  r.post('/agents', idempotent(async ({ req, res, body }) => {
    const who = store.identity(req.headers)
    const tenantId = who.tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalAgentId = idempotencyKey
      ? agentCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalAgentId
      ? store.getAgentCreation(logicalAgentId, tenantId)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') return sendError(res, 'bad_request', 'This Agent creation identity is not valid for this account')
    if (represented === 'retired') return sendError(res, 'not_found', 'This Agent was already removed')
    const input = await body<CreateAgentRequest>()
    if (!input?.label || !input.providerId || !input.systemPromptId) {
      return sendError(res, 'bad_request', 'label, providerId, and systemPromptId are required')
    }
    const bad = badAgentRef(input, tenantId)
    if (bad) return sendError(res, 'not_found', bad)
    try {
      sendJson(res, store.createAgentFromRequest(input, tenantId, {
        logicalId: logicalAgentId,
        ownerUserId: agentCreationPerson(who),
      }))
    } catch (err) {
      if (err instanceof BudgetError || err instanceof AuthorityError || err instanceof ValidationError) {
        return sendError(res, 'bad_request', err.message)
      }
      throw err
    }
  }))

  r.patch('/agents/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listAgents(t), 'agent')) return
    const input = await body<UpdateAgentRequest>()
    const { expectedRevision, ...patch } = input ?? {}
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    if (('providerId' in patch && !patch.providerId) || ('systemPromptId' in patch && !patch.systemPromptId)) {
      return sendError(res, 'bad_request', 'providerId / systemPromptId must name a registered entry — omit the field to keep the current binding')
    }
    const bad = badAgentRef(patch, store.identity(req.headers).tenant.id)
    if (bad) return sendError(res, 'not_found', bad)
    try {
      const agent = store.updateAgentFromRequest(params.id, patch, expectedRevision)
      if (!agent) return sendError(res, 'not_found', `No agent '${params.id}'`)
      sendJson(res, agent)
    } catch (err) {
      if (err instanceof BudgetError || err instanceof AuthorityError || err instanceof ValidationError) {
        return sendError(res, 'bad_request', err.message)
      }
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.delete('/agents/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listAgents(t), 'agent')) return
    let input: DeleteAgentRequest
    try {
      input = revisionedDelete(await body<unknown>(), 'agent')
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
    try {
      if (!store.deleteAgent(params.id, input.expectedRevision)) {
        return sendError(res, 'not_found', `No agent '${params.id}'`)
      }
      sendJson(res, { ok: true })
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.formPost('/agents/:id/proxy', 'agent-to-agent execution edge — machine coordination, not a human workspace act', fixtureAutomation('proxy', async ({ res, params, body }) => {
    const req = await body<ProxyRequest>()
    if (!req?.fromAgentId || typeof req?.target !== 'string' || !PROJECT_EFFECT_TYPES.includes(req.capability)) {
      return sendError(res, 'bad_request', 'fromAgentId, target, and a valid capability are required')
    }
    const result = store.runAgentProxy(params.id, req)
    if (!result) return sendError(res, 'not_found', `No agent '${params.id}' to proxy through`)
    sendJson(res, result)
  }))

  r.post('/agents/:id/fork', ({ req, res, params }) => {
    const who = store.identity(req.headers)
    const tenantId = who.tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalAgentId = idempotencyKey
      ? agentForkCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalAgentId
      ? store.getAgentCreation(logicalAgentId, tenantId)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') return sendError(res, 'bad_request', 'This Agent fork identity is not valid for this account')
    if (represented === 'retired') return sendError(res, 'not_found', 'This Agent fork was already removed')
    try {
      const fork = store.forkAgent(params.id, tenantId, {
        logicalId: logicalAgentId,
        ownerUserId: agentCreationPerson(who),
      })
      if (!fork) return sendError(res, 'not_found', `No agent '${params.id}'`)
      sendJson(res, fork)
    } catch (error) {
      if (error instanceof ValidationError) return sendError(res, 'bad_request', error.message)
      throw error
    }
  })

  // ── Discovery directories (docs/agent-commons.md, D17) ─────────────────────
  r.get('/directory/projects', ({ req, res, url }) => {
    sendJson(res, store.projectDirectory(store.identity(req.headers).tenant.id, url.searchParams.get('q') ?? undefined))
  })
  r.get('/directory/agents', ({ req, res, url }) => {
    sendJson(res, store.agentDirectory(store.identity(req.headers).tenant.id, url.searchParams.get('q') ?? undefined))
  })
  r.get('/directory/owners/:name', ({ req, res, params }) => {
    const profile = store.ownerProfile(params.name, store.identity(req.headers).tenant.id)
    if (!profile) return sendError(res, 'not_found', `No public workspace '${params.name}'`)
    sendJson(res, profile)
  })

  // ── Global search (docs/agent-commons.md, D22) ──────────────────────────────
  r.get('/search', ({ req, res, url }) => {
    const types = url.searchParams.getAll('type')
    const offsets = url.searchParams.getAll('offset')
    const queries = url.searchParams.getAll('q')
    if (types.length > 1 || offsets.length > 1 || queries.length > 1) return sendError(res, 'bad_request', 'Search accepts at most one q, type, and offset parameter.')
    const page = parseSearchPage(types[0], offsets[0])
    if (page === null) return sendError(res, 'bad_request', 'A valid category type is required for a nonnegative integer offset.')
    if (page?.type === 'artifactVersion' && (queries[0] ?? '').length > MAX_ARTIFACT_VERSION_SEARCH_QUERY_CHARS) {
      return sendError(res, 'bad_request', `Artifact version search queries are limited to ${MAX_ARTIFACT_VERSION_SEARCH_QUERY_CHARS} characters.`)
    }
    if ((queries[0] ?? '').length > MAX_SEARCH_QUERY_CHARS) {
      return sendError(res, 'bad_request', `Search queries are limited to ${MAX_SEARCH_QUERY_CHARS} characters.`)
    }
    sendJson(res, store.searchAll(store.identity(req.headers).tenant.id, queries[0], page))
  }, { kind: 'product', session: 'tool', query: {
    q: { type: 'string', maxLength: MAX_SEARCH_QUERY_CHARS, description: 'Substring to match across visible workspace content.' },
    type: { type: 'string', enum: SEARCH_HIT_TYPES, description: 'Search one result category to page through its matches. Historical Artifact bodies are searched only when type=artifactVersion is explicitly selected; this category is owner-only and includes retained Trash.' },
    offset: { type: 'string', pattern: '^(0|[1-9][0-9]*)$', description: 'Zero-based category offset; requires type.' },
  } })

  // ── The Agent tool catalog ───────────────────────────────────────────────────
  r.get('/agent-tools', ({ res }) => {
    sendJson(res, { tools: TOOL_NAMES, entries: TOOL_CATALOG })
  })

  // ── System-prompt library (the cognition half — docs/agent-commons.md, D10) ──
  r.get('/system-prompts', ({ req, res }) => {
    sendJson(res, store.listSystemPrompts(store.identity(req.headers).tenant.id))
  })
  r.aliasGet('/system-prompts/:id', 'GET /system-prompts', 'the by-id prompt read is a focused projection of the prompt collection visible in the UI', ({ req, res, params }) => {
    const entry = store.listSystemPrompts(store.identity(req.headers).tenant.id).find((p) => p.id === params.id)
    if (!entry) return sendError(res, 'not_found', `No system prompt '${params.id}'`)
    sendJson(res, entry)
  })
  r.post('/system-prompts', idempotent(async ({ req, res, body }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalPromptId = idempotencyKey
      ? systemPromptCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalPromptId
      ? store.listSystemPrompts(tenantId).find((prompt) => prompt.id === logicalPromptId)
      : undefined
    if (represented) return sendJson(res, represented)
    try {
      const input = systemPromptCreate(await body<unknown>())
      const entry = store.createSystemPrompt({
        label: input.label,
        body: input.body,
        targetFamily: input.targetFamily,
      }, tenantId, { logicalId: logicalPromptId, isDefault: input.isDefault })
      sendJson(res, store.listSystemPrompts(tenantId).find((prompt) => prompt.id === entry.id) ?? entry)
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
  }))
  r.post('/system-prompts/:id/probe', async ({ req, res, params, body }) => {
    if (!store.listSystemPrompts(store.identity(req.headers).tenant.id).some((p) => p.id === params.id)) {
      return sendError(res, 'not_found', `No system prompt '${params.id}'`)
    }
    const { providerId } = await body<PromptProbeRequest>()
    const result = store.runProbe(params.id, providerId)
    if (!result) return sendError(res, 'not_found', `No system prompt '${params.id}'`)
    sendJson(res, result)
  })
  r.patch('/system-prompts/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listSystemPrompts(t), 'system prompt')) return
    const tenantId = store.identity(req.headers).tenant.id
    try {
      const input = systemPromptDefinitionUpdate(await body<unknown>())
      const entry = store.updateSystemPrompt(params.id, input.patch, input.expectedRevision)
      if (!entry) return sendError(res, 'not_found', `No system prompt '${params.id}'`)
      if (input.isDefault === true) store.setDefaultSystemPrompt(params.id, tenantId)
      else if (input.isDefault === false && store.listSystemPrompts(tenantId).some((p) => p.id === params.id && p.isDefault)) {
        store.setDefaultSystemPrompt(undefined, tenantId)
      }
      sendJson(res, store.listSystemPrompts(tenantId).find((p) => p.id === params.id) ?? entry)
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
  r.delete('/system-prompts/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listSystemPrompts(t), 'system prompt')) return
    let input: DeleteSystemPromptRequest
    try {
      input = revisionedDelete(await body<unknown>(), 'system prompt')
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
    try {
      if (!store.deleteSystemPrompt(params.id, input.expectedRevision)) {
        return sendError(res, 'not_found', `No system prompt '${params.id}'`)
      }
      sendJson(res, { ok: true })
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  // ── Commissions (the agent→Project assignment — docs/agent-commons.md, D7/D13) ──
  r.get('/commissions', ({ req, res, url }) => {
    sendJson(res, store.listCommissions(url.searchParams.get('project') ?? undefined, store.identity(req.headers).tenant.id))
  })
  r.aliasGet('/commissions/:id', 'GET /commissions', 'the by-id commission read is a focused projection of the commission collection visible in the UI', ({ req, res, params }) => {
    const commission = store.commissionVisibleToTenant(params.id, store.identity(req.headers).tenant.id)
    if (!commission) return sendError(res, 'not_found', `No commission '${params.id}'`)
    sendJson(res, commission)
  })
  r.get('/commissions/:id/authority', ({ req, res, params }) => {
    if (!store.listCommissions(undefined, store.identity(req.headers).tenant.id).some((c) => c.id === params.id)) {
      return sendError(res, 'not_found', `No commission '${params.id}'`)
    }
    const authority = store.commissionAuthority(params.id)
    if (!authority) return sendError(res, 'not_found', `No commission '${params.id}'`)
    sendJson(res, authority)
  })
  r.post('/commissions', idempotent(async ({ req, res, body }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalCommissionId = idempotencyKey
      ? commissionCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalCommissionId
      ? store.listCommissions(undefined, tenantId).find((commission) => commission.id === logicalCommissionId)
      : undefined
    if (represented) return sendJson(res, represented)
    let input: CreateCommissionRequest
    try {
      input = commissionCreate(await body<unknown>())
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
    if (!store.listAgents(tenantId).some((a) => a.id === input.agentId)) {
      return sendError(res, 'not_found', `No agent '${input.agentId}'`)
    }
    const project = store.findProject(input.projectId)
    const projectOwner = project?.tenantId ?? store.defaultTenantId()
    if (!project || (projectOwner !== tenantId && project.shared !== true)) {
      return sendError(res, 'not_found', `No project '${input.projectId}'`)
    }
    try {
      sendJson(res, store.createCommission(input, tenantId, { logicalId: logicalCommissionId }))
    } catch (err) {
      if (err instanceof BudgetError || err instanceof AuthorityError || err instanceof ValidationError) {
        return sendError(res, 'bad_request', err.message)
      }
      if (err instanceof LimitError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
  r.patch('/commissions/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listCommissions(undefined, t), 'commission')) return
    try {
      const input = commissionConfigurationUpdate(await body<unknown>())
      const commission = store.updateCommission(params.id, input.patch, input.expectedRevision)
      if (!commission) return sendError(res, 'not_found', `No commission '${params.id}'`)
      sendJson(res, commission)
    } catch (err) {
      if (err instanceof BudgetError || err instanceof AuthorityError || err instanceof ValidationError) {
        return sendError(res, 'bad_request', err.message)
      }
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
  r.delete('/commissions/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listCommissions(undefined, t), 'commission')) return
    let input: DeleteCommissionRequest
    try {
      input = commissionDelete(await body<unknown>())
    } catch (error) {
      if (error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
    try {
      if (!store.deleteCommission(params.id, input.expectedRevision)) {
        return sendError(res, 'not_found', `No commission '${params.id}'`)
      }
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
    sendJson(res, { ok: true })
  }))

  // ── Multi-principal coordination — sub-goal reservation (D11) ──────────────
  r.get('/projects/:id/subgoals', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const tenantId = store.identity(req.headers).tenant.id
    sendJson(res, store.projectSubGoals(params.id, tenantId))
  })
  r.post('/projects/:id/subgoals', async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const { holder, subGoal } = await body<ReserveSubGoalRequest>()
    if (!holder || !subGoal) return sendError(res, 'bad_request', 'holder and subGoal are required')
    const commission = store.getCommission(holder)
    if (!commission && holder !== SELF_PROJECT_HOLDER) {
      return sendError(res, 'bad_request', `holder must be '${SELF_PROJECT_HOLDER}' or an owned Contributor`)
    }
    if (commission && commissionActorDenied(req, res, holder, params.id)) return
    if (commission && !store.commissionRolePermits(holder, 'reserve')) {
      return sendError(res, 'forbidden', `Contributor '${holder}' (role) may not reserve sub-goals`)
    }
    try {
      sendJson(res, store.reserveSubGoal(
        params.id,
        holder,
        subGoal,
        store.identity(req.headers).tenant.id,
      ))
    } catch (err) {
      if (err instanceof GuardianError) return sendError(res, err.code, err.message)
      throw err
    }
  })

  // ── Open work — the Project backlog (docs/agent-commons.md, D19) ───────────
  r.get('/projects/:id/open-subgoals', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    sendJson(res, store.listOpenSubGoals(params.id, store.identity(req.headers).tenant.id))
  })
  r.post('/projects/:id/open-subgoals', async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalWorkId = idempotencyKey
      ? openWorkCreationId(who.tenant.id, params.id, idempotencyKey)
      : undefined
    const represented = logicalWorkId
      ? store.getOpenWorkCreation(logicalWorkId, params.id, who.tenant.id)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This open-work identity is not valid for this account and Project')
    }
    const input = await body<PostOpenSubGoalRequest>()
    if (
      typeof input?.subGoal !== 'string' || !input.subGoal.trim() ||
      typeof input?.target !== 'string' || !input.target.trim() ||
      (input.note !== undefined && typeof input.note !== 'string') ||
      !PROJECT_EFFECT_TYPES.includes(input.type)
    ) {
      return sendError(res, 'bad_request', 'subGoal, target, and a valid type are required')
    }
    const out = store.postOpenSubGoal(
      params.id,
      {
        ...input,
        subGoal: input.subGoal.trim(),
        target: input.target.trim(),
        ...(input.note !== undefined ? { note: input.note.trim() } : {}),
      },
      who.tenant.id,
      userPrincipal(who),
      undefined,
      undefined,
      { logicalId: logicalWorkId },
    )
    if (out === 'capped') return sendError(res, 'conflict', 'This project’s backlog is at its open-item cap')
    sendJson(res, out)
  })
  r.post('/projects/:id/open-subgoals/:itemId/comments', async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalCommentId = idempotencyKey
      ? workItemCommentCreationId(who.tenant.id, params.id, params.itemId, idempotencyKey)
      : undefined
    const represented = logicalCommentId
      ? store.getWorkItemCommentCreation(logicalCommentId, params.id, params.itemId, who.tenant.id)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This comment identity is not valid for this work item')
    }
    const input = await body<PostWorkItemCommentRequest>()
    if (typeof input?.body !== 'string' || !input.body.trim()) {
      return sendError(res, 'bad_request', 'a non-empty comment body is required')
    }
    const out = store.commentOnOpenSubGoal(
      params.id,
      params.itemId,
      input.body,
      who.tenant.id,
      userPrincipal(who),
      undefined,
      { logicalId: logicalCommentId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No work item '${params.itemId}'`)
    if (out === 'capped') return sendError(res, 'conflict', 'This item’s discussion is at its cap')
    sendJson(res, out)
  })

  // ── D25 — change proposals against published definitions (the PR analog) ────
  r.post('/agents/:id/proposals', idempotent(async ({ req, res, params, body }) => {
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalProposalId = idempotencyKey
      ? agentProposalCreationId(who.tenant.id, params.id, idempotencyKey)
      : undefined
    if (logicalProposalId) {
      const represented = store.getAgentProposalCreation(params.id, logicalProposalId, who.tenant.id)
      if (represented && represented !== 'invalid') return sendJson(res, represented)
      if (represented === 'invalid') return sendError(res, 'conflict', 'That proposal key already represents another author')
    }
    const input = await body<ProposeAgentChangeRequest>()
    const f = input?.fields
    const hasField =
      !!f &&
      ((typeof f.label === 'string' && !!f.label.trim()) ||
        (typeof f.systemPrompt === 'string' && !!f.systemPrompt.trim()) ||
        typeof f.instructions === 'string' ||
        Array.isArray(f.tools))
    if (!hasField) return sendError(res, 'bad_request', 'at least one definition field is required')
    const out = store.proposeAgentChange(
      params.id,
      input!,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalProposalId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No agent '${params.id}'`)
    if (out === 'capped') return sendError(res, 'conflict', 'This definition’s review queue is full')
    if (out === 'invalid') return sendError(res, 'bad_request', 'That Agent proposal identity is invalid')
    sendJson(res, out)
  }))
  r.get('/agents/:id/proposals', ({ req, res, params }) => {
    const out = store.listAgentProposals(params.id, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No agent '${params.id}'`)
    sendJson(res, out)
  })
  r.get('/agents/:id/resolved-work', ({ req, res, params }) => {
    const out = store.agentResolvedWork(params.id, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No agent '${params.id}'`)
    sendJson(res, out)
  })
  r.get('/agents/:id/forks', ({ req, res, params }) => {
    const out = store.agentPublicForks(params.id, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No agent '${params.id}'`)
    sendJson(res, out)
  })
  r.post('/agents/:id/proposals/:pid/comments', async ({ req, res, params, body }) => {
    const input = await body<PostProposalCommentRequest>()
    if (typeof input?.body !== 'string' || !input.body.trim()) {
      return sendError(res, 'bad_request', 'a non-empty comment body is required')
    }
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalCommentId = idempotencyKey
      ? agentProposalCommentCreationId(who.tenant.id, params.id, params.pid, idempotencyKey)
      : undefined
    const represented = logicalCommentId
      ? store.getAgentProposalCommentCreation(
          params.id,
          params.pid,
          logicalCommentId,
          input.body,
          who.tenant.id,
        )
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This comment identity is not valid for this account, proposal, and exact body')
    }
    const out = store.commentOnAgentProposal(
      params.id,
      params.pid,
      input.body,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalCommentId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No proposal '${params.pid}'`)
    if (out === 'closed') return sendError(res, 'conflict', 'This proposal was already resolved — the verdict ended the conversation')
    if (out === 'capped') return sendError(res, 'conflict', 'This proposal’s discussion is at its cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This comment body or durable identity is invalid')
    sendJson(res, out)
  })
  r.post('/agents/:id/proposals/:pid/merge', ({ req, res, params }) => {
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalVerdictId = idempotencyKey
      ? agentProposalVerdictId(who.tenant.id, params.id, params.pid, idempotencyKey)
      : undefined
    const out = store.resolveAgentProposal(
      params.id,
      params.pid,
      who.tenant.id,
      'merge',
      undefined,
      { logicalId: logicalVerdictId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No proposal '${params.pid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the definition’s owner may merge a proposal')
    if (out === 'closed') return sendError(res, 'conflict', 'This proposal was already resolved')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This verdict identity is not valid for this account, proposal, and action')
    sendJson(res, out)
  })
  r.post('/agents/:id/proposals/:pid/decline', async ({ req, res, params, body }) => {
    const input = await body<DeclineProposalRequest>()
    if (input?.note !== undefined && typeof input.note !== 'string') {
      return sendError(res, 'bad_request', 'note must be a string')
    }
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalVerdictId = idempotencyKey
      ? agentProposalVerdictId(who.tenant.id, params.id, params.pid, idempotencyKey)
      : undefined
    const out = store.resolveAgentProposal(
      params.id,
      params.pid,
      who.tenant.id,
      'decline',
      input?.note,
      { logicalId: logicalVerdictId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No proposal '${params.pid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the definition’s owner may decline a proposal')
    if (out === 'closed') return sendError(res, 'conflict', 'This proposal was already resolved')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This verdict identity is not valid for this account, proposal, action, and note')
    sendJson(res, out)
  })

  // ── D24 — watching + the notification inbox ─────────────────────────────────
  r.get('/projects/:id/watch', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    sendJson(res, store.watchState({ kind: 'project', id: params.id }, store.identity(req.headers).tenant.id))
  })
  r.post('/projects/:id/watch', async ({ req, res, params, body }) => {
    const input = await body<SetWatchRequest>()
    if (typeof input?.watching !== 'boolean') return sendError(res, 'bad_request', 'watching (boolean) is required')
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    sendJson(res, store.setWatch({ kind: 'project', id: params.id }, store.identity(req.headers).tenant.id, input.watching))
  })
  r.get('/notifications', ({ req, res }) => {
    sendJson(res, store.listNotifications(store.identity(req.headers).tenant.id))
  })
  r.aliasGet('/notifications/read', 'POST /notifications/read', 'notification read-state recovery is the exact read form of the same inbox triage capability', ({ req, res, url }) => {
    const ids = url.searchParams.getAll('id')
    if (ids.length === 0 || ids.length > NOTIFICATION_CAP || ids.some((id) => !id)) {
      return sendError(res, 'bad_request', `id must name between 1 and ${NOTIFICATION_CAP} notifications`)
    }
    sendJson(res, store.notificationReadState(store.identity(req.headers).tenant.id, [...new Set(ids)]))
  })
  r.post('/notifications/read', async ({ req, res, body }) => {
    const input = await body<MarkNotificationsReadRequest>()
    if (input?.ids !== undefined) {
      if (!Array.isArray(input.ids) || input.ids.length > NOTIFICATION_CAP || input.ids.some((id) => typeof id !== 'string' || !id)) {
        return sendError(res, 'bad_request', `ids must contain at most ${NOTIFICATION_CAP} notification ids`)
      }
    }
    sendJson(res, store.markNotificationsRead(
      store.identity(req.headers).tenant.id,
      input?.ids ? [...new Set(input.ids)] : undefined,
    ))
  })

  r.post('/projects/:id/open-subgoals/:itemId/retract', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalRetractionId = idempotencyKey
      ? workItemRetractionId(who.tenant.id, params.id, params.itemId, idempotencyKey)
      : undefined
    const represented = logicalRetractionId
      ? store.getWorkItemRetraction(logicalRetractionId, params.id, params.itemId, who.tenant.id)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This retraction identity is not valid for this account and work item')
    }
    const out = store.retractOpenSubGoal(
      params.id,
      params.itemId,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalRetractionId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No work item '${params.itemId}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the poster or the project owner may retract an item')
    if (out === 'closed') return sendError(res, 'conflict', 'Only an open item can be retracted')
    sendJson(res, out)
  })
}
