/** Resource guardians, reservations, served filesystem sources, native seams, and ambient SSE stream routes. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ReserveRequest, SetCapacityRequest } from '../../contract/index.ts'
import { identityHeadersAllowed } from '../auth.ts'
import { eventAudience } from '../eventAudience.ts'
import { eventlog } from '../eventlog.ts'
import { GuardianError } from '../guardian.ts'
import { headerValue, sendBytes, sendError, sendJson } from '../http/respond.ts'
import { capabilityAlias } from '../http/router.ts'
import { openSse } from '../http/sse.ts'
import { store } from '../store/index.ts'
import { gate, type RouterDeps } from './context.ts'

export function registerFsEventsAndGuardiansRoutes(deps: RouterDeps): void {
  const { r, idempotent } = deps

  // ── Resource guardians + reservations (D5) ────────────────────────────────
  r.formGet('/resources/:key', 'capability-broker guardian primitive; the UI exposes resource-specific coordination instead', ({ res, params }) => {
    if (store.isProjectGuardianResource(params.key)) {
      return sendError(res, 'not_found', `No generic resource '${params.key}'`)
    }
    sendJson(res, store.guardian.status(params.key))
  })
  r.formPatch('/resources/:key', 'capability-broker capacity primitive; excluded until a direct UI control exists', async ({ res, params, body }) => {
    if (store.isProjectGuardianResource(params.key)) {
      return sendError(res, 'not_found', `No generic resource '${params.key}'`)
    }
    const { capacity } = await body<SetCapacityRequest>()
    if (typeof capacity !== 'number' || capacity < 1) {
      return sendError(res, 'bad_request', 'capacity must be a positive number')
    }
    sendJson(res, store.guardian.setCapacity(params.key, capacity))
  })
  r.formPost('/resources/:key/reserve', 'capability-broker reservation primitive; UI reservations use their resource-specific route', async ({ req, res, params, body }) => {
    if (store.isProjectGuardianResource(params.key)) {
      return sendError(res, 'not_found', `No generic resource '${params.key}'`)
    }
    const input = await body<ReserveRequest>()
    if (!input?.holder) return sendError(res, 'bad_request', 'holder is required')
    try {
      sendJson(res, store.guardian.reserve(params.key, input.holder, {
        ttlMs: input.ttlMs,
        ownerTenant: store.identity(req.headers).tenant.id,
      }))
    } catch (err) {
      if (err instanceof GuardianError) return sendError(res, err.code, err.message)
      throw err
    }
  })

  const reservationActorDenied = (req: IncomingMessage, res: ServerResponse, id: string): boolean => {
    try {
      if (store.guardian.ownedBy(id, store.identity(req.headers).tenant.id)) return false
      sendError(res, 'forbidden', 'Only the reservation holder may change this claim')
      return true
    } catch (err) {
      if (err instanceof GuardianError) {
        sendError(res, err.code, err.message)
        return true
      }
      throw err
    }
  }

  r.formPost('/reservations/:id/commit', 'capability-broker escrow primitive; effects commit it internally rather than through a UI act', idempotent(({ req, res, params }) => {
    if (reservationActorDenied(req, res, params.id)) return
    try {
      sendJson(res, store.guardian.commit(params.id))
    } catch (err) {
      if (err instanceof GuardianError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
  r.post('/reservations/:id/release', idempotent(({ req, res, params }) => {
    if (reservationActorDenied(req, res, params.id)) return
    sendJson(res, store.guardian.release(params.id))
  }))

  // ── Served filesystem sources (Files / Photos / Folder — contract/fs.ts) ──────
  r.get('/fs/sources', ({ req, res }) => {
    sendJson(res, store.fsSources(store.identity(req.headers).tenant.id))
  })
  r.get('/fs/catalog', async ({ req, res, url }) => {
    const source = url.searchParams.get('source')
    if (!source) return sendError(res, 'bad_request', 'source is required')
    const catalog = await store.fsCatalogAsync(source, store.identity(req.headers).tenant.id)
    if (!catalog) return sendError(res, 'not_found', `No filesystem source '${source}'`)
    sendJson(res, catalog)
  })
  r.get('/fs/folder', async ({ req, res, url }) => {
    const source = url.searchParams.get('source')
    const path = url.searchParams.get('path')
    if (!source || !path) return sendError(res, 'bad_request', 'source and path are required')
    const contents = await store.fsFolderAsync(source, path, store.identity(req.headers).tenant.id)
    if (!contents) return sendError(res, 'not_found', `No folder '${path}' on source '${source}'`)
    sendJson(res, contents)
  })
  r.get('/fs/text', async ({ req, res, url }) => {
    const source = url.searchParams.get('source')
    const path = url.searchParams.get('path')
    if (!source || !path) return sendError(res, 'bad_request', 'source and path are required')
    const content = await store.fsTextAsync(source, path, store.identity(req.headers).tenant.id)
    if (!content) return sendError(res, 'not_found', `No file '${path}' on source '${source}'`)
    sendJson(res, content)
  })
  r.get('/fs/content', async ({ req, res, url }) => {
    const source = url.searchParams.get('source')
    const path = url.searchParams.get('path')
    if (!source || !path) return sendError(res, 'bad_request', 'source and path are required')
    const bytes = await store.fsBytesAsync(source, path, store.identity(req.headers).tenant.id)
    if (!bytes) return sendError(res, 'not_found', `No file '${path}' on source '${source}'`)
    sendBytes(res, bytes.bytes, bytes.contentType)
  })
  r.get('/fs/git-status', ({ req, res, url }) => {
    const source = url.searchParams.get('source') ?? undefined
    const path = url.searchParams.get('path')
    if (!path || !path.trim()) return sendError(res, 'bad_request', 'path is required')
    const result = store.fsGitStatus(source, path, store.identity(req.headers).tenant.id)
    if (result === 'bad_path') return sendError(res, 'bad_request', 'Invalid or disallowed repository path.')
    if (result === 'forbidden') return sendError(res, 'forbidden', 'Access to this repository path is not permitted.')
    if (result === 'not_found') return sendError(res, 'not_found', `No filesystem source '${source ?? 'local'}'`)
    sendJson(res, result)
  }, capabilityAlias('GET /fs/sources', 'served repository Git status is a read-only projection of a permitted served filesystem source'))

  // ── Native resources (a native sidecar fulfills these; a remote server 409s) ─
  r.formGet('/fs/pick', 'native picker transport; the UI realizes file choice through its host-specific picker', ({ res, url }) => {
    if (!gate(res, 'osPicker')) return
    sendJson(res, store.fsPick(url.searchParams.get('kind') ?? 'folder'))
  })
  r.formGet('/fs/folders/:id', 'native folder-handle transport; served filesystem reads are the symmetric product surface', ({ res, params }) => {
    if (!gate(res, 'localFs')) return
    const scan = store.scanFolder(params.id)
    if (!scan) return sendError(res, 'not_found', `No folder '${params.id}'`)
    sendJson(res, scan)
  })
  r.formGet('/git/repos/:id/diff', 'native git transport; repository context is the symmetric product surface', ({ res, params }) => {
    if (!gate(res, 'localGit')) return
    const diff = store.repoDiff(params.id)
    if (!diff) return sendError(res, 'not_found', `No repo '${params.id}'`)
    sendJson(res, diff)
  })

  // ── Ambient event stream ────────────────────────────────────────────────
  r.formGet('/events', 'browser ambient SSE stream — synchronization transport, not a workspace capability', ({ req, res, url }) => {
    const channel = openSse(res)
    const idHeaders: Record<string, string | string[] | undefined> = { ...req.headers }
    if (identityHeadersAllowed()) {
      const qUser = url.searchParams.get('user')
      const qTenant = url.searchParams.get('tenant')
      if (qUser) idHeaders['x-user-id'] = qUser
      if (qTenant) idHeaders['x-tenant-id'] = qTenant
    }
    const identity = store.identity(idHeaders)
    const tenantId = identity.tenant.id
    const visible = eventAudience(idHeaders, identity)
    const lastId = Number(headerValue(req.headers, 'last-event-id'))
    const tail = Number.isFinite(lastId) && lastId >= 0 ? eventlog.since(lastId) : undefined
    const resumed = tail?.complete ?? false
    channel.send({
      type: 'hello',
      epoch: store.epoch,
      seq: eventlog.seq(),
      resumed,
      identity: { userId: identity.user.id, tenantId },
    })
    if (resumed && tail) {
      for (const f of tail.events) {
        if (visible(f.event)) channel.send(f.event, f.seq)
      }
    }
    const unsubscribe = store.subscribe((e, seq) => {
      if (visible(e)) channel.send(e, seq)
    })
    let unsubscribeFault = () => {}
    const close = () => {
      unsubscribe()
      unsubscribeFault()
      channel.close()
    }
    unsubscribeFault = store.subscribePersistenceFault(close)
    req.on('close', close)
  })
}
