/** Authoritative HTTP route catalog and cross-cutting middleware wall.
 *  Domain route blocks live in focused sibling `register*Routes(deps)` modules
 *  invoked in deterministic registration order so all three access doors (UI,
 *  in-session generated tools, and remote MCP) derive one identical catalog. */
import { workspaceInputAttachments } from '../../contract/attachmentInput.ts'
import type { RotateBridgeSecretRequest } from '../../contract/index.ts'
import { bindApiSurface } from '../apiSurface.ts'
import { enforceOrigin } from '../http/origin.ts'
import { headerValue, sendError, sendJson } from '../http/respond.ts'
import { Router } from '../http/router.ts'
import { IDEMPOTENCY_KEY_MAX_LENGTH, IdempotencyCache } from '../idempotency.ts'
import { registerMcp } from '../mcp.ts'
import { executeApprovedMcpActivity, executeApprovedMcpFormActivity } from '../mcpExecution.ts'
import { RateLimiter } from '../ratelimit.ts'
import { store } from '../store/index.ts'
import { registerAgentsPromptsCommissionsRoutes } from './agentsPromptsCommissions.ts'
import { registerAuthAndOrgsRoutes } from './authAndOrgs.ts'
import { registerBridgeRoutes, sendBridgeError } from './bridges.ts'
import {
  accountTransitionSourceMatches,
  agentCreationPerson,
  commissionActorDenied,
  createIdempotent,
  denyForeignEntry,
  denyForeignSession,
  emitOrgInviteChange,
  projectHiddenFrom,
  rateLimitKeyFor,
  sendList,
  type RouterDeps,
} from './context.ts'
import { registerContributionsAndA2aRoutes } from './contributionsAndA2a.ts'
import { registerEntitiesAndSchedulesRoutes } from './entitiesAndSchedules.ts'
import { registerFsEventsAndGuardiansRoutes } from './fsEventsAndGuardians.ts'
import { registerOpsAndAdminRoutes } from './opsAndAdmin.ts'
import { registerProvidersAndRelayRoutes } from './providersAndRelay.ts'
import { registerSessionRoutes } from './sessions.ts'
import { registerSocialRoutes } from './social.ts'
import { isPartnerMachineRequest } from './taskPartnerWorkers.ts'

export { rateLimitKeyFor, rateLimitRouteBucket } from './context.ts'

export function buildRouter(): Router {
  const r = new Router()
  const activeCompactions = new Set<string>()

  // ── Origin enforcement & request correlation id ───────────────────────────
  let requestSeq = 0
  const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/
  r.use((ctx) => enforceOrigin(ctx.req, ctx.res))
  r.use((ctx) => {
    const inbound = headerValue(ctx.req.headers, 'x-request-id')
    const id = inbound && SAFE_REQUEST_ID.test(inbound) ? inbound : `req-${store.epoch}-${++requestSeq}`
    ctx.res.setHeader('X-Request-Id', id)
    return true
  })

  // ── Identity echo (multi-account §5.5, invariant I5) ──────────────────────
  r.use((ctx) => {
    ctx.res.setHeader('x-resolved-tenant', store.identity(ctx.req.headers).tenant.id)
    return true
  })

  // ── Durable-storage fault wall ────────────────────────────────────────────
  const STORAGE_FAULT_OPEN = new Set(['/healthz', '/readyz', '/metrics'])
  r.use((ctx) => {
    if (store.persistenceHealthy() || STORAGE_FAULT_OPEN.has(ctx.url.pathname)) return true
    sendError(ctx.res, 'storage_unavailable', 'Durable storage is unavailable. Restart the app after checking disk access.')
    return false
  })

  // ── The auth gate as a WALL (multi-account §12) ───────────────────────────
  const GATE_OPEN_EXACT = new Set([
    '/capabilities',
    '/me',
    '/healthz',
    '/readyz',
    '/metrics',
    '/connector',
    '/connector/setup',
    '/bridge-connector',
    '/bridge-connector/setup',
    '/bridges/poll',
    '/bridges/reply',
    '/social/shared-link',
    '/mcp',
  ])
  const GATE_OPEN_PREFIX = ['/auth/', '/a2a/', '/relay/']
  const GATE_CLOSED_PREFIX = ['/a2a/peers']
  const underClosed = (path: string): boolean => GATE_CLOSED_PREFIX.some((p) => path === p || path.startsWith(`${p}/`))
  r.use((ctx) => {
    if (!store.capabilities().features.authGate) return true
    if (store.identity(ctx.req.headers).via !== 'default') return true
    const path = ctx.url.pathname
    const open = (GATE_OPEN_EXACT.has(path) || GATE_OPEN_PREFIX.some((p) => path.startsWith(p))) && !underClosed(path)
    if (open || isPartnerMachineRequest(path, ctx.req)) return true
    sendError(ctx.res, 'unauthorized', 'Sign in to use this backend (AUTH_GATE is on).')
    return false
  })

  // ── Request metrics ───────────────────────────────────────────────────────
  const startedAt = Date.now()
  const requestsByMethod = new Map<string, number>()
  r.use((ctx) => {
    const m = ctx.req.method ?? 'UNKNOWN'
    requestsByMethod.set(m, (requestsByMethod.get(m) ?? 0) + 1)
    return true
  })

  // ── Idempotency & scoped per-tenant / per-bucket rate limiting ────────────
  const idem = new IdempotencyCache()
  const idempotent = createIdempotent(idem)

  const limiter = new RateLimiter(60_000)
  r.use((ctx) => {
    const method = ctx.req.method
    if (method !== 'POST' && method !== 'PATCH' && method !== 'DELETE') return true
    if (ctx.url.pathname === '/mcp') return true
    const limit = Number(process.env.RATE_LIMIT_PER_MIN)
    if (!Number.isInteger(limit) || limit < 1) return true
    const key = rateLimitKeyFor(ctx.req, ctx.url.pathname, store.identity(ctx.req.headers))
    const result = limiter.check(key, limit)
    if (result.allowed) return true
    ctx.res.setHeader('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)))
    sendError(ctx.res, 'limit_exceeded', 'Rate limit exceeded — retry shortly.')
    return false
  })

  // ── Boundary-pinned ceremony & admission seams ────────────────────────────
  const registerBridgeCreationSecretRoute = () =>
  r.uiFormGet(
    '/bridges/creation-secret/:key',
    'one-time bridge pairing-secret recovery is credential ceremony',
    ({ req, res, params, url }) => {
      if (!accountTransitionSourceMatches(req, res)) return
      const key = params.key?.trim()
      if (!key || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
        return sendError(res, 'bad_request', `Recovery key must be 1–${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
      }
      const tenantId = store.identity(req.headers).tenant.id
      sendJson(res, store.recoverBridgeSecret(tenantId, key, url.origin))
    },
  )

  const registerBridgeRotateSecretRoute = () =>
  r.uiFormPost(
    '/bridges/:id/rotate-secret',
    'one-time bridge pairing-secret rotation is credential ceremony',
    async ({ req, res, params, body, url }) => {
      if (!accountTransitionSourceMatches(req, res)) return
      const idempotencyKey = headerValue(req.headers, 'idempotency-key')
      if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
        return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
      }
      const tenantId = store.identity(req.headers).tenant.id
      const input = await body<RotateBridgeSecretRequest>()
      if (!accountTransitionSourceMatches(req, res)) return
      try {
        sendJson(
          res,
          store.rotateBridgeSecret(tenantId, params.id, {
            expectedSecretRevision: input?.expectedSecretRevision,
            logicalKey: idempotencyKey || undefined,
            serverOrigin: url.origin,
          }),
        )
      } catch (err) {
        return sendBridgeError(res, err)
      }
    },
  )

  const registerOriginalImageAssetRoute = () => {
    r.intrinsicGet('/image-assets/:id/original', 'the host offers an explicit private download; the model receives only the normalized image and cannot widen its own input to original source bytes', ({ req, res, params, url }) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!accountTransitionSourceMatches(req, res)) return
      const file = store.imageOriginalForTenant(params.id, store.identity(req.headers).tenant.id)
      if (!file) return sendError(res, 'not_found', 'No retained original image')
      const metadata = url.searchParams.get('metadata')
      if (metadata !== null && metadata !== '1') return sendError(res, 'bad_request', 'metadata must be 1 or absent')
      sendJson(res, metadata === '1' ? { id: file.id, name: file.original.name, byteLength: file.original.byteLength } : file)
    })
  }

  const registerToolActivityEligibilityRoute = () => {
    r.uiFormGet('/sessions/:id/tool-activity-eligibility', 'viewer-relative consent controls for rendered conversation cards; not a shared workspace capability', ({ req, res, params }) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!accountTransitionSourceMatches(req, res)) return
      if (denyForeignSession(req, res, params.id)) return
      const identity = store.identity(req.headers)
      const session = store.getSession(params.id, identity.user.id)
      if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
      sendJson(res, store.toolActivityDecisionEligibility(params.id, identity.tenant.id, identity.user.id))
    })
  }

  const sessionImagesAttachable: RouterDeps['sessionImagesAttachable'] = (ws, params, tenantId) =>
    store.imageReferencesAttachable(ws.attachments, params.id, tenantId)

  const replySessionInput: RouterDeps['replySessionInput'] = (known) => ({
    id: known.id,
    title: known.title,
    attachments: workspaceInputAttachments(known.workspace),
    images: store.sessionImageInput(known.id),
  })

  const checkTurnSpendLimit: RouterDeps['checkTurnSpendLimit'] = (agent, providerFace, tenantId) =>
    store.modelSpendLimit(agent, providerFace, tenantId)

  const checkCompactionSpendLimit: RouterDeps['checkCompactionSpendLimit'] = (agent, providerFace, tenantId) =>
    store.modelSpendLimit(agent, providerFace, tenantId)

  const runApprovedMcpTool: RouterDeps['runApprovedMcpTool'] = (forms, sessionId, tenantId, running, userId) =>
    (forms ? executeApprovedMcpFormActivity : executeApprovedMcpActivity)(store, sessionId, tenantId, running, userId)

  const deps: RouterDeps = {
    r,
    idempotent,
    accountTransitionSourceMatches,
    sendList,
    denyForeignEntry,
    denyForeignSession,
    commissionActorDenied,
    projectHiddenFrom,
    agentCreationPerson,
    emitOrgInviteChange,
    startedAt,
    requestsByMethod,
    activeCompactions,
    registerBridgeCreationSecretRoute,
    registerBridgeRotateSecretRoute,
    registerOriginalImageAssetRoute,
    registerToolActivityEligibilityRoute,
    sessionImagesAttachable,
    replySessionInput,
    checkTurnSpendLimit,
    checkCompactionSpendLimit,
    runApprovedMcpTool,
  }

  // ── Domain route registrations (exact canonical order) ────────────────────
  registerAuthAndOrgsRoutes(deps)
  registerOpsAndAdminRoutes(deps)
  registerBridgeRoutes(deps)
  registerProvidersAndRelayRoutes(deps)
  registerAgentsPromptsCommissionsRoutes(deps)
  registerSocialRoutes(deps)
  registerContributionsAndA2aRoutes(deps)
  registerFsEventsAndGuardiansRoutes(deps)
  registerSessionRoutes(deps)
  registerEntitiesAndSchedulesRoutes(deps)

  // ── The MCP door & shared API surface binding ─────────────────────────────
  registerMcp(r)
  bindApiSurface(r)

  return r
}
