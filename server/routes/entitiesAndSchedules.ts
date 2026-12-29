/** Dispatch, saved contexts, MCP permission/connection doors, usage, artifacts, projects, schedules, recents, and relation ops routes. */
import type { IncomingMessage } from 'node:http'
import { parseArtifactDeletionRequest } from '../../contract/artifactDeletion.ts'
import type { ArtifactLifecycleRequest, ArtifactLifecycleSnapshot, TrashedArtifact } from '../../contract/artifactLifecycle.ts'
import { dispatchPrompt, parseRealDispatchInput } from '../../contract/dispatchExecution.ts'
import type {
  ApplyOpRequest,
  ContextTypeId,
  CreateArtifactRequest,
  CreateDispatchRequest,
  CreateProjectRequest,
  CreateScheduleRequest,
  DeleteSavedContextRequest,
  DeleteScheduleRequest,
  PushRecentRequest,
  SetConnectorStatusRequest,
  UpdateScheduleRequest,
} from '../../contract/index.ts'
import { CONTEXT_TYPE_IDS, isProjectContextSource } from '../../contract/index.ts'
import { parseProjectWorkDraftInput } from '../../contract/projectWorkDraft.ts'
import { apiCatalog, apiDispatch } from '../apiSurface.ts'
import { artifactCreationId } from '../artifactCreationIdentity.ts'
import { AUTOMATION_RUNTIME_UNAVAILABLE, automationRuntimeMode } from '../automationRuntime.ts'
import { CapabilityUnavailableError, ConflictError, NotFoundError, ValidationError } from '../conflict.ts'
import { savedContextFrom } from '../contextRegistry.ts'
import { startConversationTurn } from '../conversationExecution.ts'
import { manualDispatchRunId } from '../dispatchIdentity.ts'
import { headerValue, sendError, sendJson, sendJsonCached, type Ctx } from '../http/respond.ts'
import type { RouteAccess, Router } from '../http/router.ts'
import { IDEMPOTENCY_KEY_MAX_LENGTH } from '../idempotency.ts'
import { LimitError } from '../limit.ts'
import { scheduleCreationId } from '../scheduleCreationIdentity.ts'
import { manualScheduleRunId } from '../scheduleRunIdentity.ts'
import { store } from '../store/index.ts'
import { UsageReservationError } from '../usageRegistry.ts'
import { registerAgentRequestRoutes } from './agentRequests.ts'
import { updateArtifactContent } from './artifactContent.ts'
import { exportArtifact } from './artifactExport.ts'
import { registerArtifactHistoryRoutes } from './artifactHistory.ts'
import { registerCommissionMcpRoutes } from './commissionMcp.ts'
import type { RouterDeps } from './context.ts'
import { mcpConnectionRoute, registerMcpConnectionRoutes } from './mcpConnections.ts'
import { registerMcpInputRoutes } from './mcpInput.ts'
import { artifactReplayVisible, graphReplayVisible } from './replayVisibility.ts'
import { registerRoutineMcpRoutes } from './routineMcp.ts'

const MCP_PERMISSION_INTRINSIC_REASON =
  'owner-private MCP execution permission review and grant ceremony; a model cannot inspect or propose widening its own MCP authority'

/** Fence owner-security MCP permission routes as session-intrinsic so an
 *  in-session model cannot inspect or propose widening its own MCP authority,
 *  while preserving ordinary HTTP and authenticated remote-MCP access. */
function intrinsicPermissionRouter(r: Router): Router {
  const wrapAccess = (access?: RouteAccess): RouteAccess =>
    access && access.kind === 'product'
      ? { ...access, session: 'intrinsic', reason: MCP_PERMISSION_INTRINSIC_REASON }
      : { kind: 'product', session: 'intrinsic', reason: MCP_PERMISSION_INTRINSIC_REASON }
  return new Proxy(r, {
    get(target, prop, receiver) {
      if (prop === 'get') {
        return (pattern: string, handler: Parameters<Router['get']>[1], access?: RouteAccess) =>
          target.get(pattern, handler, wrapAccess(access))
      }
      if (prop === 'post') {
        return (pattern: string, handler: Parameters<Router['post']>[1], access?: RouteAccess) =>
          target.post(pattern, handler, wrapAccess(access))
      }
      if (prop === 'add') {
        return (
          method: Parameters<Router['add']>[0],
          pattern: string,
          handler: Parameters<Router['add']>[2],
          access?: RouteAccess,
        ) => target.add(method, pattern, handler, wrapAccess(access))
      }
      return Reflect.get(target, prop, receiver)
    },
  })
}

export function registerEntitiesAndSchedulesRoutes(deps: RouterDeps): void {
  const { r, idempotent, accountTransitionSourceMatches, sendList, denyForeignSession } = deps

  // ── Dispatch ──────────────────────────────────────────────────────────────
  r.get('/dispatch', ({ req, res, url }) => {
    sendList(res, url, store.listDispatch(store.identity(req.headers).tenant.id), (d) => d.id)
  })

  const startRealDispatchRequest = (ctx: Ctx, value: unknown) => {
    const { req, res } = ctx
    if (!accountTransitionSourceMatches(req, res)) return
    const key = headerValue(req.headers, 'idempotency-key')
    if (!key?.trim() || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', 'A bounded Idempotency-Key is required for real Dispatch.')
    }
    const identity = store.identity(req.headers)
    const tenantId = identity.tenant.id
    const represented = store.getRealDispatch(manualDispatchRunId(tenantId, key), tenantId)
    if (represented === 'retired') return sendError(res, 'not_found', 'This Dispatch conversation was already removed.')
    if (represented) return sendJson(res, represented)
    const input = parseProjectWorkDraftInput(value) ?? parseRealDispatchInput(value)
    if (!input) return sendError(res, 'bad_request', 'Provide a bounded task and explicit Agent, endpoint provider, and model.')
    try {
      const run = 'projectWork' in input
        ? store.startProjectWorkDraft(input, tenantId, manualDispatchRunId(tenantId, key), identity.user.id)
        : store.startRealDispatch(input, tenantId, manualDispatchRunId(tenantId, key))
      const execution = run.execution!
      const known = store.getSession(execution.sessionId)!
      let work: ReturnType<typeof startConversationTurn>
      try {
        work = startConversationTurn({
          session: { id: known.id, title: known.title }, known,
          agent: store.getAgent(execution.agentId),
          provider: { ...store.providerExecutionConfig(execution.providerId), model: execution.modelId },
          providerId: execution.providerId, modelId: execution.modelId, tenantId,
          modelInfo: store.getProvider(execution.providerId).models?.find(model => model.id === execution.modelId),
          text: dispatchPrompt(run.title, run.detail), history: [], persist: true,
          projectWorkDraft: execution.projectWork !== undefined,
          reusePersistedUser: true, idempotencyKey: key,
          apiRuntime: {
            catalog: apiCatalog(),
            dispatch: (method, path, body) => apiDispatch(method, path, req.headers, body),
          },
          commit: ({ outcome, message }) => { store.settleRealDispatch(run.id, tenantId, outcome, message) },
        })
      } catch (turnErr) {
        store.settleRealDispatch(run.id, tenantId, 'error')
        throw turnErr
      }
      if (!work) {
        store.settleRealDispatch(run.id, tenantId, 'error')
        return sendError(res, 'conflict', 'This Dispatch conversation already has a running turn.')
      }
      void work.finished.catch(() => console.error('[dispatch] terminal commit failed; inspect backend storage health'))
      sendJson(res, run)
    } catch (error) {
      if (error instanceof UsageReservationError && error.code === 'limit') {
        return sendError(res, 'limit_exceeded', 'Model usage limit reached — this Dispatch turn is refused until the window resets.')
      }
      if (error instanceof ValidationError || error instanceof NotFoundError || error instanceof ConflictError ||
        error instanceof CapabilityUnavailableError || error instanceof LimitError) {
        return sendError(res, error.code, error.message)
      }
      throw error
    }
  }

  const createDevelopmentDispatch = idempotent(async (ctx) => {
    const { req, res, body } = ctx
    const input = await body<CreateDispatchRequest>()
    if (input?.execution !== undefined) return startRealDispatchRequest(ctx, input)
    const { title, detail } = input
    if (!title || !title.trim()) return sendError(res, 'bad_request', 'title is required')
    try {
      const tenantId = store.identity(req.headers).tenant.id
      const idempotencyKey = headerValue(req.headers, 'idempotency-key')
      sendJson(res, store.addDispatch(
        title.trim(),
        detail,
        tenantId,
        idempotencyKey ? manualDispatchRunId(tenantId, idempotencyKey) : undefined,
      ))
    } catch (err) {
      if (err instanceof LimitError) return sendError(res, err.code, err.message)
      throw err
    }
  })

  r.post('/dispatch', async (ctx) => {
    const { req, res, body } = ctx
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const key = headerValue(req.headers, 'idempotency-key')
    if (key && key.length <= IDEMPOTENCY_KEY_MAX_LENGTH) {
      const represented = store.getRealDispatch(manualDispatchRunId(tenantId, key), tenantId)
      if (represented === 'retired') return sendError(res, 'not_found', 'This Dispatch conversation was already removed.')
      if (represented) return sendJson(res, represented)
    }
    if (automationRuntimeMode() === 'fixture') return createDevelopmentDispatch(ctx)
    const input = await body<CreateDispatchRequest>()
    if (input?.execution === undefined) return sendError(res, 'capability_unavailable', AUTOMATION_RUNTIME_UNAVAILABLE.dispatch)
    return startRealDispatchRequest(ctx, input)
  })

  // ── Contexts (set-up) + connector detail ──────────────────────────────────
  const permissionRouter = intrinsicPermissionRouter(r)
  registerMcpConnectionRoutes(r, accountTransitionSourceMatches)
  registerRoutineMcpRoutes(permissionRouter, accountTransitionSourceMatches)
  registerCommissionMcpRoutes(permissionRouter, accountTransitionSourceMatches)
  registerMcpInputRoutes(r, accountTransitionSourceMatches)
  registerAgentRequestRoutes(r, accountTransitionSourceMatches)

  r.get('/context-catalog', ({ res }) => {
    sendJson(res, store.contextCatalog())
  })
  r.get('/saved-contexts', ({ req, res }) => {
    const actor = store.identity(req.headers)
    sendJson(res, store.savedContexts(actor.tenant.id, actor.user.id))
  })
  r.post('/saved-contexts', mcpConnectionRoute(async ({ req, res, body }) => {
    const { context: input } = await body<{ context?: unknown }>()
    const context = savedContextFrom(input)
    if (!context) {
      return sendError(res, 'bad_request', 'a complete, valid saved context is required')
    }
    sendJson(res, store.addSavedContext(context, store.identity(req.headers).tenant.id))
  }))
  r.delete('/saved-contexts/:id', idempotent(mcpConnectionRoute(async ({ req, res, params, body }) => {
    const { expectedRevision } = await body<DeleteSavedContextRequest>()
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    try {
      if (!store.removeSavedContext(
        params.id,
        store.identity(req.headers).tenant.id,
        expectedRevision,
      )) {
        return sendError(res, 'not_found', `No saved context '${params.id}'`)
      }
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
    sendJson(res, { ok: true })
  })))
  r.patch('/saved-contexts/:id', idempotent(mcpConnectionRoute(async ({ req, res, params, body }) => {
    const { status, expectedRevision } = await body<SetConnectorStatusRequest>()
    if (status !== 'connected' && status !== 'needs-auth') {
      return sendError(res, 'bad_request', "status must be 'connected' or 'needs-auth'")
    }
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    try {
      const snapshot = store.setConnectorStatus(
        params.id,
        status,
        store.identity(req.headers).tenant.id,
        expectedRevision,
      )
      if (!snapshot) return sendError(res, 'not_found', `No saved context '${params.id}'`)
      sendJson(res, snapshot)
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
  })))
  r.get('/connectors/detail', mcpConnectionRoute(({ req, res, url }) => {
    const label = url.searchParams.get('label')
    if (!label) return sendError(res, 'bad_request', 'label is required')
    const kind = (url.searchParams.get('kind') ?? undefined) as
      | 'github'
      | 'connector'
      | 'mcp'
      | undefined
    const actor = store.identity(req.headers)
    sendJson(res, store.connectorDetail({ id: url.searchParams.get('id') ?? label, label, kind }, actor.tenant.id, actor.user.id))
  }))

  // ── Usage (composer gauge: context window + plan limit windows) ────────────
  r.get('/usage', ({ req, res, url }) => {
    const session = url.searchParams.get('session') ?? undefined
    if (session && denyForeignSession(req, res, session)) return
    const tenantId = store.identity(req.headers).tenant.id
    sendJson(res, store.usage(session, tenantId))
  })

  // ── Artifact bodies + schedule templates ──────────────────────────────────
  r.get('/artifact-content', ({ req, res }) => {
    sendJson(res, store.artifactContent(store.identity(req.headers).tenant.id))
  })
  r.patch('/artifacts/:id/content', idempotent(updateArtifactContent, artifactReplayVisible))
  registerArtifactHistoryRoutes(r, accountTransitionSourceMatches)
  r.get('/schedule-templates', ({ res }) => {
    sendJson(res, store.scheduleTemplates())
  })

  // ── Entity graph (Projects / Artifacts / Schedules) + the relationship graph ─
  r.get('/projects', ({ req, res }) => {
    sendJson(res, store.listProjects(store.identity(req.headers).tenant.id))
  })
  r.intrinsicPost('/projects', 'the in-app session proposes Project creation through the relation consent card; it never executes its own proposal', idempotent(async ({ req, res, body }) => {
    const input = await body<CreateProjectRequest>()
    if (!input || typeof input.name !== 'string') {
      return sendError(res, 'bad_request', 'name (string) is required')
    }
    if (input.description !== undefined && typeof input.description !== 'string') {
      return sendError(res, 'bad_request', 'description must be a string')
    }
    if (
      input.ownerTenantId !== undefined &&
      (typeof input.ownerTenantId !== 'string' || input.ownerTenantId.trim() === '')
    ) {
      return sendError(res, 'bad_request', 'ownerTenantId must be a non-empty string when present')
    }
    const tenantId = store.identity(req.headers).tenant.id
    try {
      const created = store.createProject(input, tenantId)
      if (!created) return sendError(res, 'not_found', 'No such Project owner')
      sendJson(res, created, 201)
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }, graphReplayVisible))

  r.intrinsicPost('/artifacts', 'the in-app session proposes Artifact saves through relation consent cards; it never executes direct authoring', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const identity = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (!idempotencyKey?.trim()) {
      return sendError(res, 'bad_request', 'Idempotency-Key is required for Artifact creation.')
    }
    if (idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
    }
    const logicalId = artifactCreationId(identity.tenant.id, idempotencyKey)
    const represented = store.getArtifactCreation(logicalId, identity.tenant.id)
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This Artifact creation identity is not valid for this account.')
    }

    const input = await body<CreateArtifactRequest>()
    const allowedFields = new Set(['name', 'kind', 'body', 'projectId', 'ownerTenantId'])
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((field) => !allowedFields.has(field)) ||
      typeof input.name !== 'string' || !['doc', 'sheet', 'slide'].includes(input.kind) ||
      !Object.hasOwn(input, 'body')) {
      return sendError(res, 'bad_request', 'name, kind, and body are required for Artifact creation.')
    }
    if (input.projectId !== undefined && input.projectId !== null &&
      (typeof input.projectId !== 'string' || !input.projectId.trim())) {
      return sendError(res, 'bad_request', 'projectId must be a non-empty string, null, or absent.')
    }
    if (input.ownerTenantId !== undefined &&
      (typeof input.ownerTenantId !== 'string' || !input.ownerTenantId.trim())) {
      return sendError(res, 'bad_request', 'ownerTenantId must be a non-empty string when present.')
    }
    try {
      const created = store.createArtifact(input, identity.tenant.id, logicalId)
      if (!created) return sendError(res, 'not_found', input.ownerTenantId ? 'No such Artifact owner' : 'No such Project')
      if (created === 'forbidden') {
        return sendError(res, 'forbidden', 'Only an organization owner or admin may create Artifacts in this organization.')
      }
      if (created === 'invalid') {
        return sendError(res, 'bad_request', 'This Artifact creation identity is not valid for this account.')
      }
      sendJson(res, created, 201)
    } catch (error) {
      if (error instanceof ValidationError) return sendError(res, error.code, error.message)
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  r.get('/artifacts', ({ req, res, url }) => {
    sendList(res, url, store.listArtifacts(store.identity(req.headers).tenant.id), (a) => a.id)
  })
  r.get('/artifacts/trash', ({ req, res }) => {
    const tenantId = store.identity(req.headers).tenant.id
    sendJson(res, store.listTrashedArtifacts(tenantId) satisfies TrashedArtifact[])
  })
  r.get('/artifacts/:id/lifecycle', ({ req, res, params }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const snapshot = store.getArtifactLifecycle(params.id, tenantId)
    if (!snapshot) return sendError(res, 'not_found', 'No such artifact')
    sendJson(res, snapshot satisfies ArtifactLifecycleSnapshot)
  })
  r.patch('/artifacts/:id/lifecycle', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const input = await body<unknown>()
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => key !== 'state' && key !== 'expectedRevision') ||
      !Object.hasOwn(input, 'state') || !Object.hasOwn(input, 'expectedRevision') ||
      (input as Record<string, unknown>).state !== 'active' && (input as Record<string, unknown>).state !== 'trashed' ||
      !Number.isSafeInteger((input as Record<string, unknown>).expectedRevision) ||
      ((input as Record<string, unknown>).expectedRevision as number) < 0) {
      return sendError(res, 'bad_request', 'Only state (active or trashed) and a non-negative safe expectedRevision are accepted.')
    }
    const request = input as ArtifactLifecycleRequest
    try {
      const snapshot = store.setArtifactLifecycle(params.id, request.state, request.expectedRevision, tenantId)
      if (!snapshot) return sendError(res, 'not_found', 'No such artifact')
      sendJson(res, snapshot satisfies ArtifactLifecycleSnapshot)
    } catch (error) {
      if (error instanceof ValidationError || error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
  })
  r.get('/artifacts/:id/deletion-preview', ({ req, res, params }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    try {
      const preview = store.previewArtifactDeletion(params.id, tenantId)
      if (!preview) return sendError(res, 'not_found', 'No such artifact')
      sendJson(res, preview)
    } catch (error) {
      if (error instanceof ConflictError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })
  r.delete('/artifacts/:id', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const identity = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (!idempotencyKey?.trim()) return sendError(res, 'bad_request', 'Idempotency-Key is required for permanent Artifact deletion.')
    if (idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
    }
    const input = parseArtifactDeletionRequest(await body<unknown>())
    if (!input) return sendError(res, 'bad_request', 'expectedLifecycleRevision and reviewToken are required for permanent Artifact deletion.')
    try {
      const result = store.permanentlyDeleteArtifact(params.id, input, identity.tenant.id, identity.user.id, idempotencyKey)
      if (!result) return sendError(res, 'not_found', 'No such artifact')
      sendJson(res, result)
    } catch (error) {
      if (error instanceof ConflictError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })
  r.get('/artifacts/:id', ({ req, res, params }) => {
    const artifact = store.listArtifacts(store.identity(req.headers).tenant.id).find((row) => row.id === params.id)
    if (!artifact) return sendError(res, 'not_found', 'No such artifact')
    sendJson(res, artifact)
  })
  r.patch('/artifacts/:id', idempotent(async ({ req, res, params, body }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const artifact = store.artifactById(params.id)
    if (!artifact || !store.artifactOwnedBy(artifact, tenantId)) return sendError(res, 'not_found', 'No such artifact')
    const patch = await body<Record<string, unknown>>()
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      Object.keys(patch).some((key) => key !== 'name' && key !== 'expectedRevision') ||
      typeof patch.name !== 'string' || typeof patch.expectedRevision !== 'number') {
      return sendError(res, 'bad_request', 'Only name and expectedRevision are accepted and both are required.')
    }
    try {
      const updated = store.renameArtifact(params.id, patch.name, patch.expectedRevision, tenantId)
      if (!updated) return sendError(res, 'not_found', 'No such artifact')
      sendJson(res, updated)
    } catch (error) {
      if (error instanceof ValidationError || error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
  }, artifactReplayVisible))
  r.get('/artifacts/:id/export', exportArtifact)

  r.get('/schedules', ({ req, res }) => {
    sendJson(res, store.listSchedules(store.identity(req.headers).tenant.id))
  })

  const notMySchedule = (req: IncomingMessage, id: string): boolean => {
    const task = store.listSchedules().find((t) => t.id === id)
    return !!task && !store.scheduleOwnedBy(task, store.identity(req.headers).tenant.id)
  }

  r.post('/schedules/:id/run', idempotent(({ req, res, params }) => {
    if (notMySchedule(req, params.id)) return sendError(res, 'not_found', `No schedule '${params.id}'`)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalRunId = idempotencyKey ? manualScheduleRunId(idempotencyKey) : undefined
    const run = store.runSchedule(params.id, logicalRunId
      ? { manualRunId: logicalRunId }
      : undefined)
    if (!run) return sendError(res, 'not_found', `No schedule '${params.id}'`)
    if (logicalRunId && run.id !== logicalRunId) {
      return sendError(res, 'conflict', 'Another run is already in progress. Retry after it finishes.')
    }
    sendJson(res, run)
  }))
  r.post('/schedules/:id/runs/:runId/stop', idempotent(({ req, res, params }) => {
    const run = store.stopScheduleRun(params.id, params.runId, store.identity(req.headers).tenant.id)
    if (!run) return sendError(res, 'not_found', 'No such Routine run')
    sendJson(res, run)
  }))
  r.patch('/schedules/:id', idempotent(async ({ req, res, params, body }) => {
    if (notMySchedule(req, params.id)) return sendError(res, 'not_found', `No schedule '${params.id}'`)
    const input = await body<UpdateScheduleRequest>()
    const { expectedRevision, ...patch } = input ?? {}
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    try {
      const task = store.updateSchedule(params.id, patch, expectedRevision)
      if (!task) return sendError(res, 'not_found', `No schedule '${params.id}'`)
      sendJson(res, task)
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
  r.post('/schedules', idempotent(async ({ req, res, body }) => {
    const { seed, ownerTenantId } = (await body<Partial<CreateScheduleRequest>>()) ?? {}
    if (!seed) return sendError(res, 'bad_request', 'seed is required')
    if (typeof seed.name !== 'string' || typeof seed.prompt !== 'string' || !Array.isArray(seed.steps) || !Array.isArray(seed.runs) || typeof seed.delivery !== 'object' || seed.delivery === null) {
      return sendError(res, 'bad_request', 'seed needs string name/prompt, array steps/runs, and a delivery object (see the ScheduledTask contract)')
    }
    const requestedOwner = ownerTenantId
    if (requestedOwner !== undefined && (typeof requestedOwner !== 'string' || !requestedOwner.trim())) {
      return sendError(res, 'bad_request', 'ownerTenantId must be a non-empty string when present')
    }
    try {
      const callerTenant = store.identity(req.headers).tenant.id
      const resolvedOwner = store.resolveWritableOwnerTenant(callerTenant, requestedOwner)
      if (resolvedOwner.kind === 'not_found') return sendError(res, 'not_found', 'No such schedule owner')
      if (resolvedOwner.kind === 'forbidden') {
        return sendError(res, 'forbidden', 'Only an organization owner or admin may create schedules in this organization.')
      }
      const idempotencyKey = headerValue(req.headers, 'idempotency-key')
      sendJson(res, store.addSchedule(
        { ...seed, tenantId: resolvedOwner.tenantId },
        idempotencyKey ? scheduleCreationId(callerTenant, idempotencyKey) : undefined,
        callerTenant,
      ))
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
  r.delete('/schedules/:id', idempotent(async ({ req, res, params, body }) => {
    if (notMySchedule(req, params.id)) return sendError(res, 'not_found', `No schedule '${params.id}'`)
    const { expectedRevision } = await body<DeleteScheduleRequest>()
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    try {
      store.removeSchedule(params.id, expectedRevision)
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
    sendJson(res, { ok: true })
  }))
  r.aliasGet('/runs/recent', 'GET /schedules', 'recent routine runs are already represented by the schedules and routine-state projection in the UI', ({ req, res }) => {
    sendJson(res, store.recentRuns(store.identity(req.headers).tenant.id))
  })
  r.get('/relations', (ctx) => {
    sendJsonCached(ctx, store.relationGraph(store.identity(ctx.req.headers).tenant.id))
  })

  // ── Recents (per-user shortcut lists) ──────────────────────────────────────
  r.get('/recents', ({ req, res }) => {
    sendJson(res, store.recents(store.identity(req.headers).tenant.id))
  })
  r.post('/recents/:type', async ({ req, res, params, body }) => {
    const { id } = await body<PushRecentRequest>()
    if (typeof id !== 'string' || !id.trim() || id.length > 512) {
      return sendError(res, 'bad_request', 'id must be a non-empty string of at most 512 characters')
    }
    if (!CONTEXT_TYPE_IDS.includes(params.type as ContextTypeId)) {
      return sendError(res, 'bad_request', `Unknown context type '${params.type}'`)
    }
    sendJson(res, store.pushRecent(
      params.type as ContextTypeId,
      id.trim(),
      store.identity(req.headers).tenant.id,
    ))
  })

  r.intrinsicPost('/relations/ops', "relation consent is realized by the session's purpose-built proposal cards; the model never executes its own proposal", idempotent(async ({ req, res, body }) => {
    const { op } = await body<ApplyOpRequest>()
    if (!op || typeof op.kind !== 'string') return sendError(res, 'bad_request', 'op is required')
    if (op.kind === 'scope-context' && op.context?.source !== undefined && !isProjectContextSource(op.context.source)) {
      return sendError(res, 'bad_request', 'context source is malformed')
    }
    if (op.kind === 'unscope-context' && op.contextSource !== undefined && !isProjectContextSource(op.contextSource)) {
      return sendError(res, 'bad_request', 'context source is malformed')
    }
    if (op.kind === 'set-project-description') {
      if (typeof op.description !== 'string') {
        return sendError(res, 'bad_request', 'description (string) is required')
      }
      if (op.expectedDescription !== undefined && typeof op.expectedDescription !== 'string') {
        return sendError(res, 'bad_request', 'expectedDescription must be a string when present')
      }
    }
    if (op.kind === 'set-project-instructions') {
      if (typeof op.instructions !== 'string') {
        return sendError(res, 'bad_request', 'instructions (string) is required')
      }
      if (op.expectedInstructions !== undefined && typeof op.expectedInstructions !== 'string') {
        return sendError(res, 'bad_request', 'expectedInstructions must be a string when present')
      }
    }
    const tenantId = store.identity(req.headers).tenant.id
    if (store.opDeniedForTenant(op, tenantId)) {
      return sendError(res, 'not_found', 'No such project')
    }
    try {
      sendJson(res, store.applyRelationOp(op, tenantId))
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      if (err instanceof LimitError) return sendError(res, err.code, err.message)
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
  }, graphReplayVisible))
}
