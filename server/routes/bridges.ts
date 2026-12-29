/** Layer-1 Bridges, outbound daemon rendezvous, and mediated capability invocation routes. */
import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import type {
  BridgeCapability,
  BridgeDaemonPollRequest,
  BridgeDaemonReplyRequest,
  CapabilityRequest,
  CreateBridgeRequest,
  DeleteBridgeRequest,
  SyncEffectsRequest,
  UpdateBridgeRequest,
} from '../../contract/index.ts'
import {
  API_BASE_PATH,
  DEFAULT_PROVIDER_ID,
  authorityAdmits,
  intersectAuthority,
  isMonotonic,
  unrestricted,
} from '../../contract/index.ts'
import { renderBridgeConnectorSetup } from '../bridgeConnectorSetup.ts'
import { bridgeFs } from '../bridgeFs.ts'
import { BridgeRegistryError, type RegisterMachineBridgeInput } from '../bridgeRegistry.ts'
import { CapabilityError, runCapability } from '../bridgeRuntime.ts'
import { scopeMatches } from '../bridgeScopes.ts'
import { GuardianError } from '../guardian.ts'
import { headerValue, sendError, sendJson, sendText } from '../http/respond.ts'
import { IDEMPOTENCY_KEY_MAX_LENGTH } from '../idempotency.ts'
import { store } from '../store/index.ts'
import type { RouterDeps } from './context.ts'

function bridgeEnrollmentAllowed(req: IncomingMessage): boolean {
  const token = process.env.BRIDGE_ENROLL_TOKEN
  if (token === undefined) return true
  if (!token.trim()) return false
  const authz = headerValue(req.headers, 'authorization')
  const bearer = authz ? /^Bearer\s+(.+)$/i.exec(authz)?.[1]?.trim() : undefined
  const supplied = bearer || headerValue(req.headers, 'x-bridge-token')?.trim() || ''
  if (!supplied) return false
  const a = Buffer.from(supplied, 'utf8')
  const b = Buffer.from(token, 'utf8')
  if (a.byteLength !== b.byteLength) {
    timingSafeEqual(b, b)
    return false
  }
  return timingSafeEqual(a, b)
}

function machineTargetAllowed(req: IncomingMessage, bridgeId?: string): boolean {
  if (process.env.BRIDGE_ENROLL_TOKEN !== undefined) return true
  if (!bridgeId) return true
  if (store.bridges.hasPairingSecret(bridgeId)) return false
  const existing = store.bridges.get(bridgeId)
  if (!existing) return true
  const callerTenant = store.identity(req.headers).tenant.id
  return existing.tenantId === undefined || existing.tenantId === callerTenant
}

export function sendBridgeError(res: ServerResponse, err: unknown): void {
  if (err instanceof BridgeRegistryError) return sendError(res, err.code, err.message)
  throw err
}

export function registerBridgeRoutes(deps: RouterDeps): void {
  const {
    r,
    idempotent,
    accountTransitionSourceMatches,
    denyForeignSession,
    commissionActorDenied,
    registerBridgeCreationSecretRoute,
    registerBridgeRotateSecretRoute,
  } = deps

  const extractDaemonBearer = (req: IncomingMessage): string => {
    const authz = headerValue(req.headers, 'authorization')
    return (authz ? /^Bearer\s+(.+)$/i.exec(authz)?.[1]?.trim() : undefined) || headerValue(req.headers, 'x-bridge-secret')?.trim() || ''
  }

  r.get('/bridges', ({ req, res }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    sendJson(res, store.listBridges(store.identity(req.headers).tenant.id))
  })

  registerBridgeCreationSecretRoute()

  r.aliasGet(
    '/bridges/:id',
    'GET /bridges',
    'the by-id bridge read is a focused projection of the bridge collection visible in the UI',
    ({ req, res, params }) => {
      if (!accountTransitionSourceMatches(req, res)) return
      const bridge = store.getBridge(params.id, store.identity(req.headers).tenant.id)
      if (!bridge) return sendError(res, 'not_found', `No bridge '${params.id}'`)
      sendJson(res, bridge)
    },
  )
  r.aliasGet(
    '/bridges/:id/effects',
    'GET /bridges',
    'the bridge effect journal is a focused activity projection of a visible bridge',
    ({ req, res, params, url }) => {
      if (!accountTransitionSourceMatches(req, res)) return
      const rawSince = url.searchParams.get('since')
      const since = rawSince === null ? 0 : Number(rawSince)
      if (!Number.isSafeInteger(since) || since < 0) {
        return sendError(res, 'bad_request', 'since must be a non-negative integer.')
      }
      const effects = store.listBridgeEffects(params.id, store.identity(req.headers).tenant.id, since)
      if (!effects) return sendError(res, 'not_found', `No bridge '${params.id}'`)
      sendJson(res, effects)
    },
  )
  r.post('/bridges', async ({ req, res, body, url }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
    }
    const actor = store.identity(req.headers)
    const input = await body<CreateBridgeRequest>()
    if (!accountTransitionSourceMatches(req, res)) return
    try {
      const created = store.createBridge(actor.tenant.id, input, {
        logicalKey: idempotencyKey || undefined,
        ownerUserId: actor.user.id,
        serverOrigin: url.origin,
      })
      sendJson(res, created, 201)
    } catch (err) {
      return sendBridgeError(res, err)
    }
  })
  r.patch('/bridges/:id', idempotent(async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const patch = await body<UpdateBridgeRequest>()
    if (!accountTransitionSourceMatches(req, res)) return
    try {
      sendJson(res, store.updateBridge(tenantId, params.id, patch ?? {}))
    } catch (err) {
      return sendBridgeError(res, err)
    }
  }))

  registerBridgeRotateSecretRoute()

  r.delete('/bridges/:id', idempotent(async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const input = await body<DeleteBridgeRequest>()
    if (!accountTransitionSourceMatches(req, res)) return
    try {
      sendJson(res, store.deleteBridge(tenantId, params.id, input?.expectedRevision))
    } catch (err) {
      return sendBridgeError(res, err)
    }
  }))

  // Outbound daemon rendezvous edges (authenticated by the Bridge's `br_live_…` pairing secret).
  r.formPost(
    '/bridges/poll',
    'outbound bridge daemon long-poll transport authenticated by pairing secret',
    async ({ req, res, body }) => {
      const secret = extractDaemonBearer(req)
      if (!secret) return sendError(res, 'forbidden', 'Bridge pairing secret is required.')
      const payload = (await body<BridgeDaemonPollRequest>()) ?? {}
      const ac = new AbortController()
      const onClose = () => ac.abort()
      req.on('close', onClose)
      try {
        const result = await store.pollBridgeDaemon(secret, payload, ac.signal)
        if (!res.writableEnded) sendJson(res, result)
      } catch (err) {
        if (!res.writableEnded) return sendBridgeError(res, err)
      } finally {
        ;(req as { removeListener?: (ev: string, fn: () => void) => unknown }).removeListener?.('close', onClose)
      }
    },
  )
  r.formPost(
    '/bridges/reply',
    'outbound bridge daemon command-completion callback authenticated by pairing secret',
    async ({ req, res, body }) => {
      const secret = extractDaemonBearer(req)
      if (!secret) return sendError(res, 'forbidden', 'Bridge pairing secret is required.')
      const reply = await body<BridgeDaemonReplyRequest>()
      try {
        const settled = store.replyBridgeDaemon(secret, reply)
        if (!settled) return sendJson(res, { ok: false, reason: 'command_expired' }, 410)
        sendJson(res, { ok: true })
      } catch (err) {
        return sendBridgeError(res, err)
      }
    },
  )

  // Direct machine callbacks (authenticated by `BRIDGE_ENROLL_TOKEN` when configured).
  r.formPost(
    '/bridges/register',
    'direct machine bridge registration authenticated by host enrollment credential',
    async ({ req, res, body }) => {
      if (!bridgeEnrollmentAllowed(req)) return sendError(res, 'forbidden', 'bridge enrollment requires a valid token')
      const input = await body<RegisterMachineBridgeInput>()
      if (!input?.label || !input?.host || !Array.isArray(input.capabilities)) {
        return sendError(res, 'bad_request', 'label, host, and capabilities are required')
      }
      if (input.id !== undefined && !/^[a-zA-Z0-9_-]+$/.test(input.id)) {
        return sendError(res, 'bad_request', 'bridge id must be alphanumeric with dashes/underscores only')
      }
      if (!machineTargetAllowed(req, input.id)) {
        return sendError(res, 'forbidden', 'Cannot overwrite a paired or foreign Bridge via machine registration.')
      }
      try {
        sendJson(res, store.registerMachineBridge(input))
      } catch (err) {
        return sendBridgeError(res, err)
      }
    },
  )
  r.formPost(
    '/bridges/:id/heartbeat',
    'machine bridge liveness callback authenticated by host enrollment credential',
    ({ req, res, params }) => {
      if (!bridgeEnrollmentAllowed(req) || !machineTargetAllowed(req, params.id)) {
        return sendError(res, 'forbidden', 'bridge enrollment requires a valid token')
      }
      const bridge = store.bridges.heartbeat(params.id)
      if (!bridge) return sendError(res, 'not_found', `No bridge '${params.id}'`)
      sendJson(res, bridge)
    },
  )
  r.formPatch(
    '/bridges/:id/capabilities',
    'machine bridge capability advertisement callback authenticated by host enrollment credential',
    async ({ req, res, params, body }) => {
      if (!bridgeEnrollmentAllowed(req) || !machineTargetAllowed(req, params.id)) {
        return sendError(res, 'forbidden', 'bridge enrollment requires a valid token')
      }
      const { capabilities } = (await body<{ capabilities?: BridgeCapability[] }>()) ?? {}
      if (!Array.isArray(capabilities)) {
        return sendError(res, 'bad_request', 'capabilities is required')
      }
      try {
        const bridge = store.setBridgeCapabilities(params.id, capabilities)
        if (!bridge) return sendError(res, 'not_found', `No bridge '${params.id}'`)
        sendJson(res, bridge)
      } catch (err) {
        return sendBridgeError(res, err)
      }
    },
  )
  r.formDelete(
    '/bridges/:id/session',
    'machine bridge disconnect callback authenticated by host enrollment credential',
    ({ req, res, params }) => {
      if (!bridgeEnrollmentAllowed(req) || !machineTargetAllowed(req, params.id)) {
        return sendError(res, 'forbidden', 'bridge enrollment requires a valid token')
      }
      if (!store.bridges.deregister(params.id)) {
        return sendError(res, 'not_found', `No online bridge '${params.id}'`)
      }
      sendJson(res, { ok: true })
    },
  )

  // Mediated capability invocation routed through a visible Bridge.
  r.formPost(
    '/bridges/:id/invoke',
    'capability-broker execution edge; excluded until a direct UI control exposes the same scoped act',
    async ({ req, res, params, body }) => {
      const callerIdentity = store.identity(req.headers)
      const callerTenant = callerIdentity.tenant.id
      const bridge = store.getBridge(params.id, callerTenant)
      if (!bridge) return sendError(res, 'not_found', `No bridge '${params.id}'`)
      const request = await body<CapabilityRequest>()
      if (!request?.capability || typeof request.target !== 'string') {
        return sendError(res, 'bad_request', 'capability and target are required')
      }
      if (
        request.commandId !== undefined &&
        (typeof request.commandId !== 'string' ||
          !request.commandId.trim() ||
          request.commandId.length > 128 ||
          /[\u0000-\u001f\u007f]/u.test(request.commandId))
      ) {
        return sendError(res, 'bad_request', 'commandId must be 1–128 printable characters')
      }
      if (typeof request.sessionId !== 'string' || typeof request.contextId !== 'string') {
        return sendError(res, 'bad_request', 'sessionId and contextId are required (context mediation)')
      }
      if (denyForeignSession(req, res, request.sessionId)) return
      const ctx = store.resolveSessionContext(request.sessionId, request.contextId, callerIdentity.user.id)
      if (!ctx) {
        return sendError(
          res,
          'forbidden',
          `Context '${request.contextId}' is not attached to session '${request.sessionId}'`,
        )
      }
      const liveBridge = store.getBridge(bridge.id, callerTenant)
      if (!liveBridge) return sendError(res, 'not_found', `No bridge '${params.id}'`)
      // A3-1a: Bridge-bound context ownership — attaching Bridge A's context must
      // never authorize invoking Bridge B.
      if (
        ctx.id.startsWith('bridge-context-') &&
        !liveBridge.provisions.some((p) => p.projectedId === ctx.id && p.provisioned)
      ) {
        return sendError(
          res,
          'forbidden',
          `Context '${ctx.id}' is not provisioned on bridge '${bridge.id}'`,
        )
      }
      const sourceBridgeId = ctx.source?.kind === 'bridge'
        ? (ctx.source.bridgeId ?? (ctx.source.id.startsWith('bridge:') ? ctx.source.id.split(':')[1] : undefined))
        : undefined
      if (sourceBridgeId && sourceBridgeId !== bridge.id) {
        return sendError(
          res,
          'forbidden',
          `Context '${ctx.id}' belongs to bridge '${sourceBridgeId}', not '${bridge.id}'`,
        )
      }
      if (!scopeMatches(ctx.scope, request.target)) {
        return sendError(
          res,
          'forbidden',
          `'${request.target}' is outside context '${ctx.id}' (scope '${ctx.scope}')`,
        )
      }
      // A3-1b: Session Agent/Provider authority enforcement when commissionId is omitted.
      if (!request.commissionId) {
        const session = store.getSession(request.sessionId)
        if (session) {
          const sessionTenant = session.tenantId ?? callerTenant
          const visibleAgents = store.listAgents(sessionTenant)
          const agent = session.agentId !== undefined
            ? visibleAgents.find((candidate) => candidate.id === session.agentId)
            : (visibleAgents.find((candidate) => candidate.id === 'agent-default') ?? store.getAgent())
          if (!agent) {
            return sendError(res, 'forbidden', 'The Agent bound to this session is unavailable.')
          }
          const visibleProviders = store.listProviders(sessionTenant)
          const parentProviderId = agent.providerId ?? DEFAULT_PROVIDER_ID
          const parentProvider = visibleProviders.find((p) => p.id === parentProviderId)
          const selectedProviderId = session.providerId ?? parentProviderId
          const selectedProvider = visibleProviders.find((p) => p.id === selectedProviderId)
          if (!parentProvider || !selectedProvider) {
            return sendError(res, 'forbidden', 'The model provider bound to this session is unavailable.')
          }
          const effectiveAuthority = intersectAuthority(
            intersectAuthority(parentProvider.authority ?? {}, agent.authority ?? {}),
            selectedProvider.authority ?? {},
          )
          if (
            request.capability.startsWith('fs.') &&
            !unrestricted(effectiveAuthority.scopes) &&
            !effectiveAuthority.scopes!.some((root) => scopeMatches(root, request.target))
          ) {
            return sendError(res, 'forbidden', `Session authority does not admit target '${request.target}'`)
          }
          const isConnectorInvoke =
            ctx.type === 'connector' ||
            ctx.type === 'mcp' ||
            request.capability === 'connector.call' ||
            request.capability === 'mcp.call'
          if (
            isConnectorInvoke &&
            !unrestricted(effectiveAuthority.connectors) &&
            !authorityAdmits(effectiveAuthority, 'connectors', ctx.id) &&
            !authorityAdmits(effectiveAuthority, 'connectors', ctx.label)
          ) {
            return sendError(res, 'forbidden', `Session authority does not admit context '${ctx.id}'`)
          }
        }
      }
      if (request.commissionId && commissionActorDenied(req, res, request.commissionId)) return
      const auditTenant = request.commissionId ? store.commissionOwnerTenant(request.commissionId) : undefined
      if (
        request.commissionId &&
        !store.commissionAdmitsTarget(request.commissionId, request.capability, request.target)
      ) {
        store.recordAudit({ channel: 'bridge-invoke', commissionId: request.commissionId, capability: request.capability, target: request.target, outcome: 'denied', tenantId: auditTenant })
        return sendError(
          res,
          'forbidden',
          `Commission '${request.commissionId}' may not reach '${request.target}' on this Project`,
        )
      }
      if (
        request.commissionId &&
        !isMonotonic(request.capability) &&
        !store.commissionRolePermits(request.commissionId, 'fire')
      ) {
        store.recordAudit({ channel: 'bridge-invoke', commissionId: request.commissionId, capability: request.capability, target: request.target, outcome: 'denied', tenantId: auditTenant })
        return sendError(res, 'forbidden', `Commission '${request.commissionId}' (role) may not fire this effect`)
      }
      const commandId = request.commandId ?? store.journal.mintCommandId()
      const prior = store.journal.find(liveBridge.id, commandId, callerTenant)
      if (prior) return sendJson(res, prior)
      if (liveBridge.status !== 'online') {
        return sendError(res, 'capability_unavailable', `Bridge '${liveBridge.id}' is offline`)
      }
      let reservation
      let acquiredHere = false
      if (!isMonotonic(request.capability)) {
        const reservationOwnerTenant = callerTenant
        const heldBefore = store.guardian.heldBy(ctx.id, request.sessionId, reservationOwnerTenant)
        try {
          reservation = store.guardian.reserve(ctx.id, request.sessionId, {
            ownerTenant: reservationOwnerTenant,
          })
        } catch (err) {
          if (err instanceof GuardianError) return sendError(res, err.code, err.message)
          throw err
        }
        acquiredHere = !heldBefore
      }
      try {
        const output =
          store.bridges.hasActiveDaemon(liveBridge.id) && !bridgeFs(liveBridge)
            ? await store.bridges.dispatchToDaemon(liveBridge.id, {
                commandId,
                capability: request.capability,
                target: request.target,
                args: request.args,
              })
            : runCapability(liveBridge, request).output
        const { effect } = store.journal.append(liveBridge.id, {
          commandId,
          capability: request.capability,
          target: request.target,
          output,
          tenantId: callerTenant,
        })
        store.journal.reconcile(liveBridge.id, callerTenant)
        if (reservation) store.guardian.commit(reservation.id)
        if (request.commissionId) {
          store.recordContribution(request.commissionId)
          store.recordAudit({ channel: 'bridge-invoke', commissionId: request.commissionId, capability: request.capability, target: request.target, outcome: 'fulfilled', tenantId: auditTenant })
        }
        sendJson(res, effect)
      } catch (err) {
        if (reservation && acquiredHere) store.guardian.release(reservation.id)
        if (err instanceof CapabilityError) return sendError(res, err.code, err.message)
        throw err
      }
    },
  )

  r.formPost(
    '/bridges/:id/sync',
    'bridge outbox reconciliation is machine self-service, not an interactive workspace capability',
    async ({ req, res, params, body }) => {
      if (!bridgeEnrollmentAllowed(req) || !machineTargetAllowed(req, params.id)) {
        return sendError(res, 'forbidden', 'bridge enrollment requires a valid token')
      }
      const bridge = store.bridges.get(params.id)
      if (!bridge) return sendError(res, 'not_found', `No bridge '${params.id}'`)
      const { effects } = (await body<SyncEffectsRequest>()) ?? {}
      if (!Array.isArray(effects) || effects.length > 500) {
        return sendError(res, 'bad_request', 'effects must be an array of at most 500 items')
      }
      for (const rawItem of effects as unknown[]) {
        const item = rawItem as Record<string, unknown> | null | undefined
        if (
          !item ||
          typeof item !== 'object' ||
          typeof item.commandId !== 'string' ||
          !item.commandId.trim() ||
          item.commandId.length > 128 ||
          /[\u0000-\u001f\u007f]/u.test(item.commandId) ||
          typeof item.capability !== 'string' ||
          typeof item.target !== 'string' ||
          !item.target.trim() ||
          item.target.length > 1024 ||
          (item.at !== undefined && (typeof item.at !== 'number' || !Number.isFinite(item.at) || item.at < 0)) ||
          (item.status !== undefined && item.status !== 'completed' && item.status !== 'failed' && item.status !== 'denied')
        ) {
          return sendError(res, 'bad_request', 'Malformed effect report in sync batch')
        }
      }
      const projected = store.journal.merge(params.id, effects, bridge.tenantId)
      sendJson(res, { projected, cursor: store.journal.cursor(params.id) })
    },
  )

  let bridgeConnectorJs: string | null = null
  r.formGet(
    '/bridge-connector',
    'downloadable bridge daemon program — installation transport, not workspace capability',
    ({ res }) => {
      bridgeConnectorJs ??= stripTypeScriptTypes(
        readFileSync(fileURLToPath(new URL('../../connector/bridge-connector.ts', import.meta.url)), 'utf8'),
      )
      res.setHeader('Content-Disposition', 'attachment; filename="bridge-connector.mjs"')
      sendText(res, bridgeConnectorJs, 'text/javascript; charset=utf-8')
    },
  )
  r.formGet(
    '/bridge-connector/setup',
    'bridge daemon installation guide — setup transport, not workspace capability',
    ({ res, url }) => {
      sendText(res, renderBridgeConnectorSetup(`${url.origin}${API_BASE_PATH}`), 'text/markdown; charset=utf-8')
    },
  )
}
