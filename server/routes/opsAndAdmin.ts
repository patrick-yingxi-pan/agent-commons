/** Deployment health/readiness/metrics probes and maintainer admin console routes. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AdminActionState, OpsSummary } from '../../contract/index.ts'
import { accounts } from '../accounts.ts'
import { headerValue, sendError, sendJson, sendText } from '../http/respond.ts'
import { store } from '../store/index.ts'
import type { RouterDeps } from './context.ts'

export function registerOpsAndAdminRoutes(deps: RouterDeps): void {
  const { r, sendList, emitOrgInviteChange, startedAt, requestsByMethod } = deps

  // ── Ops: liveness + readiness (design F6 — the autoscaled web tier) ──────────
  r.formGet('/healthz', 'deployment liveness probe — transport operations, not workspace capability', ({ res }) => {
    sendJson(res, { status: 'ok', epoch: store.epoch })
  })
  r.formGet('/readyz', 'deployment readiness probe — transport operations, not workspace capability', ({ res }) => {
    if (!store.persistenceHealthy()) return sendJson(res, { status: 'storage_unavailable' }, 503)
    if (store.isDraining()) return sendJson(res, { status: 'draining' }, 503)
    try {
      void store.listSessions().length
      sendJson(res, { status: 'ready', backend: store.capabilities().backend })
    } catch {
      sendJson(res, { status: 'not_ready' }, 503)
    }
  })

  const opsSnapshot = (): OpsSummary => {
    const allBridges = store.bridges.listAllInternal()
    const onlineBridges = allBridges.filter((b) => b.status === 'online').length
    const runs = store.listDispatch()
    const byStatus = (s: 'running' | 'done' | 'failed') => runs.filter((run) => run.status === s).length
    return {
      uptimeSeconds: (Date.now() - startedAt) / 1000,
      epoch: store.epoch,
      backend: store.capabilities().backend,
      draining: store.isDraining(),
      bridgesByStatus: { online: onlineBridges, offline: allBridges.length - onlineBridges },
      dispatchByStatus: { running: byStatus('running'), done: byStatus('done'), failed: byStatus('failed') },
      turnsByOutcome: { ...store.generationOutcomes() },
      requestsByMethod: Object.fromEntries(requestsByMethod),
    }
  }

  r.formGet('/metrics', 'Prometheus scrape endpoint — deployment transport, not workspace capability', ({ res }) => {
    const ops = opsSnapshot()
    const lines = [
      '# HELP http_requests_total Matched-route requests by method.',
      '# TYPE http_requests_total counter',
      ...Object.entries(ops.requestsByMethod).map(([m, n]) => `http_requests_total{method="${m}"} ${n}`),
      '# HELP bridges_total Connected bridges by status.',
      '# TYPE bridges_total gauge',
      ...Object.entries(ops.bridgesByStatus).map(([s, n]) => `bridges_total{status="${s}"} ${n}`),
      '# HELP model_turns_total Generation turns by outcome (P5 reliability / F6 observability).',
      '# TYPE model_turns_total counter',
      ...Object.entries(ops.turnsByOutcome).map(([outcome, n]) => `model_turns_total{outcome="${outcome}"} ${n}`),
      '# HELP dispatch_runs Dispatch runs by status (P7 automation).',
      '# TYPE dispatch_runs gauge',
      ...Object.entries(ops.dispatchByStatus).map(([s, n]) => `dispatch_runs{status="${s}"} ${n}`),
      '# HELP process_uptime_seconds Seconds since this router started.',
      '# TYPE process_uptime_seconds gauge',
      `process_uptime_seconds ${ops.uptimeSeconds.toFixed(3)}`,
      '# HELP store_epoch_info The store epoch (changes on reseed); always 1.',
      '# TYPE store_epoch_info gauge',
      `store_epoch_info{epoch="${ops.epoch}"} 1`,
      '# HELP persistence_healthy Whether durable storage can still acknowledge mutations.',
      '# TYPE persistence_healthy gauge',
      `persistence_healthy ${store.persistenceHealthy() ? 1 : 0}`,
    ]
    sendText(res, lines.join('\n') + '\n')
  })

  // ── The maintainer console (`/admin/*` — contract/admin.ts) ─────────────────
  const maintainerDenied = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (store.identity(req.headers).instanceAdmin) return false
    sendError(res, 'not_found', 'Not found')
    return true
  }
  r.get('/admin/users', ({ req, res }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, accounts.adminListUsers())
  })
  r.get('/admin/tenants', ({ req, res }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, accounts.adminListTenants())
  })
  r.get('/admin/invites', ({ req, res }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, accounts.adminListInvites())
  })
  r.get('/admin/tokens', ({ req, res }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, accounts.adminListTokens())
  })
  r.get('/admin/audit', ({ req, res, url }) => {
    if (maintainerDenied(req, res)) return
    sendList(res, url, store.listAuditLog(), (e) => e.id)
  })
  r.get('/admin/ops', ({ req, res }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, opsSnapshot())
  })

  const adminUserDeactivationState = (userId: string): AdminActionState => {
    const row = accounts.adminListUsers().find((candidate) => candidate.user.id === userId)
    return { kind: 'deactivate-user', userId, deactivated: !row || row.deactivated === true }
  }
  const adminTokenRevocationState = (userId: string, tokenId: string): AdminActionState => ({
    kind: 'revoke-token',
    userId,
    tokenId,
    revoked: !accounts.adminListTokens().some((candidate) => candidate.userId === userId && candidate.id === tokenId),
  })
  const adminInviteRevocationState = (inviteId: string): AdminActionState => ({
    kind: 'revoke-invite',
    inviteId,
    status: accounts.adminListInvites().find((candidate) => candidate.id === inviteId)?.status ?? 'absent',
  })

  r.aliasGet('/admin/users/:id/deactivate', 'POST /admin/users/:id/deactivate', 'exact deactivation truth is the recovery face of the same maintainer-only account action', ({ req, res, params }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, adminUserDeactivationState(params.id))
  })
  r.post('/admin/users/:id/deactivate', ({ req, res, params }) => {
    if (maintainerDenied(req, res)) return
    const current = adminUserDeactivationState(params.id)
    if (
      current.kind === 'deactivate-user' &&
      current.deactivated &&
      accounts.adminListUsers().some((candidate) => candidate.user.id === params.id)
    ) {
      return sendJson(res, { ...current, ok: true as const })
    }
    const out = accounts.deactivateUser(params.id)
    if (out === undefined) return sendError(res, 'not_found', `No user '${params.id}'`)
    if (out === 'seeded') return sendError(res, 'conflict', 'Seeded demo accounts cannot be deactivated.')
    store.accountsMutated()
    sendJson(res, { ...adminUserDeactivationState(params.id), ok: true as const })
  })
  r.aliasGet('/admin/tokens/:userId/:id', 'DELETE /admin/tokens/:userId/:id', 'exact token absence is the recovery face of the same maintainer-only credential action', ({ req, res, params }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, adminTokenRevocationState(params.userId, params.id))
  })
  r.delete('/admin/tokens/:userId/:id', ({ req, res, params }) => {
    if (maintainerDenied(req, res)) return
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (!accounts.revokeApiToken(params.userId, params.id)) {
      if (idempotencyKey) {
        return sendJson(res, { ...adminTokenRevocationState(params.userId, params.id), ok: true as const })
      }
      return sendError(res, 'not_found', `No token '${params.id}' on user '${params.userId}'`)
    }
    store.accountsMutated()
    sendJson(res, { ...adminTokenRevocationState(params.userId, params.id), ok: true as const })
  })
  r.aliasGet('/admin/invites/:id', 'DELETE /admin/invites/:id', 'exact invitation terminal state is the recovery face of the same maintainer-only organization action', ({ req, res, params }) => {
    if (maintainerDenied(req, res)) return
    sendJson(res, adminInviteRevocationState(params.id))
  })
  r.delete('/admin/invites/:id', ({ req, res, params }) => {
    if (maintainerDenied(req, res)) return
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const stored = accounts.orgInvites.find((i) => i.id === params.id)
    const out = stored && accounts.revokeInviteCommand(stored.orgId, params.id, { replayRevoked: !!idempotencyKey })
    if (!out) return sendError(res, 'not_found', `No invitation '${params.id}'`)
    if (out.kind === 'closed') return sendError(res, 'conflict', 'This invitation was already resolved.')
    if (out.changed) {
      store.accountsMutated()
      const changed = accounts.orgInvites.find((candidate) => candidate.id === params.id)
      if (changed) emitOrgInviteChange(changed, 'revoked')
    }
    sendJson(res, { ...adminInviteRevocationState(params.id), ok: true as const })
  })
}
