/** Explicit saved-copy intake and owner-only Refresh. Ordinary reads and model
 * preparation use the persisted workspace, never this filesystem seam. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isLocalFolderRefreshRequest } from '../../contract/localFolderCapture.ts'
import { isLocalGitRefreshRequest } from '../../contract/localGitCapture.ts'
import { isRefreshServedAttachmentRequest } from '../../contract/servedTextSnapshot.ts'
import { ConflictError, NotFoundError, ValidationError } from '../conflict.ts'
import { sendError, sendJson } from '../http/respond.ts'
import type { Router } from '../http/router.ts'
import { store } from '../store/index.ts'

export function registerServedFileSnapshotRoutes(
  router: Router,
  denyForeignSession: (req: IncomingMessage, res: ServerResponse, id: string) => boolean,
  accountTransitionSourceMatches: (req: IncomingMessage, res: ServerResponse) => boolean,
): void {
  router.get('/fs/snapshot', async ({ req, res, url }) => {
    const source = url.searchParams.get('source')
    const path = url.searchParams.get('path')
    if (!source || !path) return sendError(res, 'bad_request', 'source and path are required')
    const tenantId = store.identity(req.headers).tenant.id
    const snapshot = await store.fsSnapshotAsync(source, path, undefined, tenantId)
    if (!snapshot) return sendError(res, 'not_found', 'A complete readable text file of 64 KB or less is unavailable on this source.')
    sendJson(res, snapshot)
  })

  router.get('/fs/folder-snapshot', async ({ req, res, url }) => {
    const source = url.searchParams.get('source')
    const path = url.searchParams.get('path')
    const scopes = url.searchParams.getAll('scope')
    if (!source || !path) return sendError(res, 'bad_request', 'source and path are required')
    if (scopes.length > 1 || (scopes.length === 1 && scopes[0] !== 'flat' && scopes[0] !== 'recursive')) {
      return sendError(res, 'bad_request', 'scope must be flat or recursive; omission means flat.')
    }
    const tenantId = store.identity(req.headers).tenant.id
    const snapshot = scopes[0] === 'recursive'
      ? await store.fsFolderSnapshot(source, path, undefined, 'recursive', tenantId)
      : await store.fsFolderSnapshot(source, path, undefined, 'flat', tenantId)
    if (!snapshot) return sendError(res, 'not_found', 'A readable folder within the capture limits is unavailable on this source.')
    sendJson(res, snapshot)
  }, { kind: 'product', session: 'tool', query: {
    source: { type: 'string', description: 'Existing cloud or provisioned-bridge source identifier.' },
    path: { type: 'string', description: 'Exact visible source-relative folder path.' },
    scope: { type: 'string', enum: ['flat', 'recursive'], description: 'Omission or flat captures top-level files only. Recursive explicitly includes visible subfolders within fixed limits; it grants no future reads.' },
  } })

  router.post('/sessions/:id/folders/:folderId/refresh', async ({ req, res, params, body }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const owner = () => {
      if (denyForeignSession(req, res, params.id)) return false
      const session = store.getSession(params.id)
      if (!session) { sendError(res, 'not_found', 'This conversation is unavailable.'); return false }
      if (!store.sessionOwnedBy(session, tenantId)) {
        sendError(res, 'forbidden', 'Only the conversation owner may refresh attached folders.'); return false
      }
      return true
    }
    if (!owner()) return
    const input = await body<unknown>()
    if (!owner()) return
    if (!isRefreshServedAttachmentRequest(input) || 'snapshot' in input || 'imageSnapshot' in input) {
      return sendError(res, 'bad_request', 'expectedSnapshotId (UUID or null) and a distinct requestId UUID are required.')
    }
    try {
      const state = await store.refreshSessionFolder(params.id, params.folderId, input, tenantId)
      if (!owner()) return
      sendJson(res, state)
    } catch (error) {
      if (!owner()) return
      if (error instanceof ConflictError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  router.post('/sessions/:id/local-folders/:folderId/refresh', async ({ req, res, params, body }) => {
    const owner = () => {
      if (!accountTransitionSourceMatches(req, res)) return false
      if (denyForeignSession(req, res, params.id)) return false
      const session = store.getSession(params.id)
      if (!session) { sendError(res, 'not_found', 'This conversation is unavailable.'); return false }
      const tenantId = store.identity(req.headers).tenant.id
      if (!store.sessionOwnedBy(session, tenantId)) {
        sendError(res, 'forbidden', 'Only the conversation owner may refresh attached folders.'); return false
      }
      return true
    }
    if (!owner()) return
    // A body can take arbitrarily long to arrive. Pin the exact attachment
    // instance now so a detach/re-attach of the same opaque ID cannot adopt
    // bytes captured for the previous connection lifetime.
    const initialBinding = store.resolveSessionContext(params.id, params.folderId)
    const input = await body<unknown>()
    // Parsing the body yields; repeat the account, visibility and owner fences
    // before accepting frozen bytes or changing the workspace.
    if (!owner()) return
    if (store.resolveSessionContext(params.id, params.folderId) !== initialBinding) {
      return sendError(res, 'conflict', 'The attached local folder changed while reading. The saved copy is unchanged.')
    }
    if (!isLocalFolderRefreshRequest(input)) {
      return sendError(res, 'bad_request', 'A bounded local-folder capture and matching refresh receipt are required.')
    }
    try {
      const tenantId = store.identity(req.headers).tenant.id
      const state = store.refreshSessionLocalFolder(params.id, params.folderId, input, tenantId)
      if (!owner()) return
      sendJson(res, state)
    } catch (error) {
      if (!owner()) return
      if (error instanceof ConflictError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  router.post('/sessions/:id/workspace/folders/:folderId/local-git-refresh', async ({ req, res, params, body }) => {
    const owner = () => {
      if (!accountTransitionSourceMatches(req, res)) return false
      if (denyForeignSession(req, res, params.id)) return false
      const session = store.getSession(params.id)
      if (!session) { sendError(res, 'not_found', 'This conversation is unavailable.'); return false }
      const tenantId = store.identity(req.headers).tenant.id
      if (!store.sessionOwnedBy(session, tenantId)) {
        sendError(res, 'forbidden', 'Only the conversation owner may refresh attached folders.'); return false
      }
      return true
    }
    if (!owner()) return
    const initialBinding = store.resolveSessionContext(params.id, params.folderId)
    const input = await body<unknown>()
    if (!owner()) return
    if (store.resolveSessionContext(params.id, params.folderId) !== initialBinding) {
      return sendError(res, 'conflict', 'The attached local Git connection changed while reading. The saved copy is unchanged.')
    }
    if (!isLocalGitRefreshRequest(input)) {
      return sendError(res, 'bad_request', 'A bounded local Git capture and matching refresh receipt are required.')
    }
    try {
      const tenantId = store.identity(req.headers).tenant.id
      const state = store.refreshSessionLocalGitFolder(params.id, params.folderId, input, tenantId)
      if (!owner()) return
      sendJson(res, state)
    } catch (error) {
      if (!owner()) return
      if (error instanceof ConflictError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  router.post('/sessions/:id/attachments/:attachmentId/refresh', async ({ req, res, params, body }) => {
    const requesterTenantId = store.identity(req.headers).tenant.id
    const owner = () => {
      if (!accountTransitionSourceMatches(req, res)) return false
      if (denyForeignSession(req, res, params.id)) return false
      const session = store.getSession(params.id)
      if (!session) { sendError(res, 'not_found', 'This conversation is unavailable.'); return false }
      if (!store.sessionOwnedBy(session, requesterTenantId)) {
        sendError(res, 'forbidden', 'Only the conversation owner may refresh saved attachments.'); return false
      }
      return true
    }
    if (!owner()) return
    // Pin the exact workspace row before body parsing yields. A detached row
    // reattached under the same source/path/id must not adopt an older request.
    const initialAttachment = store.sessionWorkspace(params.id)?.attachments.find((item) => item.id === params.attachmentId)
    const input = await body<unknown>()
    // Body parsing yields to the event loop. Recheck the initiating browser
    // account, visibility and owner before validating bytes or touching state.
    if (!owner()) return
    const currentAttachment = store.sessionWorkspace(params.id)?.attachments.find((item) => item.id === params.attachmentId)
    if (currentAttachment !== initialAttachment) {
      return sendError(res, 'conflict', 'The attached file changed while reading. The saved copy is unchanged.')
    }
    if (!isRefreshServedAttachmentRequest(input)) {
      return sendError(res, 'bad_request', 'A valid expected snapshot and refresh key, with any supplied file or image copy complete, are required.')
    }
    try {
      const state = await store.refreshSessionAttachmentAsync(params.id, params.attachmentId, input, requesterTenantId)
      if (!owner()) return
      sendJson(res, state)
    } catch (error) {
      if (!owner()) return
      if (error instanceof ConflictError || error instanceof NotFoundError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })
}
