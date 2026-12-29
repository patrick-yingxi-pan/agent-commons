/** Sessions, image assets, viewer preferences, context state, messages, tool consent, and compaction routes. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isAttachmentInput } from '../../contract/attachmentInput.ts'
import { MAX_CONVERSATION_SEARCH_QUERY_CHARS } from '../../contract/conversationSearch.ts'
import { IMAGE_UPLOAD_BODY_BYTES } from '../../contract/imageAssets.ts'
import type {
  CreateSessionRequest,
  DeleteSessionRequest,
  ForkSessionRequest,
  ResolveMessageRelationRequest,
  ResolveToolActivityRequest,
  SendMessageRequest,
  UpdateModelPreferencesRequest,
  UpdateSessionContextStateRequest,
  UpdateSessionPreferencesRequest,
  UpdateSessionRequest,
} from '../../contract/index.ts'
import {
  API_BASE_PATH,
  CONTEXT_TYPE_IDS,
  DEFAULT_PROVIDER_ID,
  isPanelFocus,
  parseUpdateModelPreferencesRequest,
} from '../../contract/index.ts'
import { effortLevelsFor, resolveEffort } from '../../contract/modelEffort.ts'
import { providerModelSelection } from '../../contract/providers.ts'
import { validWorkspaceFolders } from '../../contract/workspaceFolders.ts'
import { apiCatalog, apiDispatch } from '../apiSurface.ts'
import { COMPACTION_SYSTEM_PROMPT, CompactionGenerationError, summarizeConversation } from '../compaction.ts'
import { ConflictError, NotFoundError, ValidationError } from '../conflict.ts'
import { executeConnectorActivity } from '../connectorRuntime.ts'
import { startConversationTurn } from '../conversationExecution.ts'
import { generateCompactionSummaryPart, resolvedModelId, type ReplySession } from '../generate.ts'
import { headerValue, sendBytes, sendError, sendJson } from '../http/respond.ts'
import { openSse } from '../http/sse.ts'
import { LimitError } from '../limit.ts'
import { MCP_MODERN_VERSION } from '../mcpProtocol.ts'
import { UsageRecordingError } from '../modelUsage.ts'
import { MAX_PAGE_LIMIT, pageParams, paginate } from '../pagination.ts'
import { relationActionDecisionId } from '../relationActionDecisionIdentity.ts'
import { relayReply } from '../relay.ts'
import { sessionCompactionId } from '../sessionCompactionIdentity.ts'
import { sessionCreationId, sessionForkCreationId } from '../sessionCreationIdentity.ts'
import { sessionMarkdownExport } from '../sessionExport.ts'
import { parseConversationSearchQuery, searchSessionMessages } from '../sessionMessageSearch.ts'
import { store } from '../store/index.ts'
import { toolActivityDecisionId } from '../toolActivityDecisionIdentity.ts'
import { messageHistoryTurn } from '../toolActivityHistory.ts'
import { turns } from '../turns.ts'
import { UsageReservationError } from '../usageRegistry.ts'
import type { RouterDeps } from './context.ts'
import { registerServedFileSnapshotRoutes } from './servedFileSnapshots.ts'
import { projectSessionHistory, sessionWithoutHistory } from './sessionHistory.ts'
import { serveSessionTurn } from './sessionTurnStream.ts'

function extractCeremonySecretNote(rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as Record<string, unknown> | null
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return ''
    const bridgeObj = parsed.bridge && typeof parsed.bridge === 'object' && !Array.isArray(parsed.bridge)
      ? (parsed.bridge as Record<string, unknown>)
      : undefined
    const hasOneTimeSecret = typeof parsed.secret === 'string' && parsed.secret.length > 0
    const hint = typeof parsed.secretHint === 'string' && parsed.secretHint.length > 0
      ? parsed.secretHint
      : typeof bridgeObj?.secretHint === 'string' && bridgeObj.secretHint.length > 0
        ? bridgeObj.secretHint
        : undefined
    const targetId = typeof bridgeObj?.id === 'string'
      ? bridgeObj.id
      : typeof parsed.id === 'string'
        ? parsed.id
        : undefined
    if (!hasOneTimeSecret && !hint) return ''
    const hintPart = hint ? ` (${hint})` : ''
    const targetPart = targetId ? ` for ${targetId}` : ''
    return hasOneTimeSecret
      ? ` — one-time secret minted${targetPart}${hintPart}; complete pairing or rotate the credential from its setup ceremony in the UI`
      : ` — pairing credential hint${targetPart}${hintPart}; rotate the credential from its setup ceremony in the UI if needed`
  } catch {
    return ''
  }
}

export function registerSessionRoutes(deps: RouterDeps): void {
  const {
    r,
    idempotent,
    accountTransitionSourceMatches,
    sendList,
    denyForeignSession,
    activeCompactions,
    registerOriginalImageAssetRoute,
    registerToolActivityEligibilityRoute,
    sessionImagesAttachable,
    replySessionInput,
    checkTurnSpendLimit,
    checkCompactionSpendLimit,
    runApprovedMcpTool,
  } = deps

  // ── Sessions ──────────────────────────────────────────────────────────────
  r.intrinsicPost('/image-assets', 'the host supplies selected image context intrinsically; a model cannot manufacture a local-file selection', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    let input: unknown
    try { input = await body({ maxBytes: IMAGE_UPLOAD_BODY_BYTES }) }
    catch { return sendError(res, 'bad_request', 'Choose a valid image copy up to 3 MB with an optional original up to 8 MB.') }
    try {
      sendJson(res, store.putImageAsset(store.identity(req.headers).tenant.id, input))
    } catch (error) {
      if (error instanceof ValidationError) return sendError(res, 'bad_request', error.message)
      throw error
    }
  })
  r.get('/image-assets/:id/content', ({ req, res, params }) => {
    const image = store.imageAssetForTenant(params.id, store.identity(req.headers).tenant.id)
    if (!image) return sendError(res, 'not_found', 'No such image')
    sendBytes(res, Buffer.from(image.data, 'base64'), image.mimeType)
  })

  registerOriginalImageAssetRoute()

  const denySessionTurnMutation = (req: IncomingMessage, res: ServerResponse, id: string): boolean => {
    if (denyForeignSession(req, res, id)) return true
    const session = store.getSession(id)
    if (session && !store.sessionOwnedBy(session, store.identity(req.headers).tenant.id)) {
      sendError(res, 'forbidden', 'Only the conversation owner may send messages or stop a reply.')
      return true
    }
    return false
  }

  r.get('/sessions', ({ req, res, url }) => {
    sendList(res, url, store.listSessions(store.identity(req.headers).tenant.id), (s) => s.id)
  })
  r.get('/sessions/:id', ({ req, res, params, url }) => {
    if (denyForeignSession(req, res, params.id)) return
    const session = store.getSession(params.id, store.identity(req.headers).user.id)
    if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
    const live = turns.bySession(params.id)
    const identity = store.identity(req.headers)
    const own = store.sessionOwnedBy(session, identity.tenant.id)
    const projected = projectSessionHistory(session, url)
    if (projected === 'invalid') {
      return sendError(res, 'bad_request', `messageLimit must be an integer from 1 to ${MAX_PAGE_LIMIT}`)
    }
    sendJson(res, {
      ...projected,
      own,
      workspaceRevision: store.sessionWorkspaceRevision(params.id),
      viewerPreferences: store.sessionPreferences(identity.user.id, params.id),
      ...(live ? { activeTurnId: live.id } : {}),
    })
  })

  registerToolActivityEligibilityRoute()

  r.get('/sessions/:id/search', ({ req, res, params, url }) => {
    if (denyForeignSession(req, res, params.id)) return
    const session = store.getSession(params.id)
    if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
    const queries = url.searchParams.getAll('q')
    const offsets = url.searchParams.getAll('offset')
    if (queries.length !== 1 || offsets.length > 1) {
      return sendError(res, 'bad_request', 'Conversation search requires exactly one q and at most one offset parameter.')
    }
    const page = parseConversationSearchQuery(queries[0], offsets[0])
    if (!page) return sendError(res, 'bad_request', `q must be at most ${MAX_CONVERSATION_SEARCH_QUERY_CHARS} characters and offset a nonnegative safe integer.`)
    sendJson(res, searchSessionMessages(session, page.query, page.offset))
  }, { kind: 'product', session: 'tool', query: {
    q: { type: 'string', minLength: 0, maxLength: MAX_CONVERSATION_SEARCH_QUERY_CHARS, description: 'Literal substring to find in current user and assistant message content.' },
    offset: { type: 'string', pattern: '^(0|[1-9][0-9]*)$', description: 'Zero-based result offset.' },
  } })

  r.get('/sessions/:id/export', ({ req, res, params }) => {
    if (denyForeignSession(req, res, params.id)) return
    const session = store.getSession(params.id)
    if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
    if (turns.bySession(params.id)) {
      return sendError(res, 'conflict', 'Wait for the active reply to finish before exporting this conversation.')
    }
    const result = sessionMarkdownExport(session)
    if (!result.ok) {
      return sendJson(res, { error: { code: 'bad_request', message: `Conversation export exceeds the ${result.maxBytes}-byte UTF-8 limit.` } }, 413)
    }
    sendJson(res, result.value)
  }, { kind: 'product', session: 'tool' })

  r.get('/sessions/:id/compacted-messages', ({ req, res, params, url }) => {
    if (denyForeignSession(req, res, params.id)) return
    const session = store.getSession(params.id)
    if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
    const pp = pageParams(url)
    if (pp === 'invalid') return sendError(res, 'bad_request', `limit must be an integer 1..${MAX_PAGE_LIMIT}`)
    sendJson(res, paginate(session.compactedMessages ?? [], (message) => message.id, pp ?? { limit: 40 }))
  })

  r.post('/sessions/:id/fork', async ({ req, res, params, body }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalSessionId = idempotencyKey
      ? sessionForkCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalSessionId
      ? store.getSessionCreation(logicalSessionId, tenantId)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') return sendError(res, 'bad_request', 'This conversation branch identity is not valid for this account')
    if (represented === 'retired') return sendError(res, 'not_found', 'This conversation branch was already removed')
    const { atMessageId } = await body<Partial<ForkSessionRequest>>()
    if (typeof atMessageId !== 'string' || !atMessageId.trim()) {
      return sendError(res, 'bad_request', 'atMessageId is required (a fork names the turn it continues from)')
    }
    let out: ReturnType<typeof store.forkSession>
    try {
      out = store.forkSession(params.id, atMessageId, tenantId, { logicalId: logicalSessionId })
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      if (error instanceof ValidationError) return sendError(res, 'bad_request', error.message)
      throw error
    }
    if (out === undefined) return sendError(res, 'not_found', `No session '${params.id}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Continuing a conversation needs the propose tier')
    sendJson(res, out)
  })

  const badSessionProvider = (providerId: string | undefined, tenantId: string): string | null =>
    providerId && !store.listProviders(tenantId).some((p) => p.id === providerId)
      ? `No provider '${providerId}'`
      : null
  const badSessionAgent = (agentId: string, ...tenantIds: string[]): boolean =>
    tenantIds.some((tenantId) => !store.listAgents(tenantId).some((agent) => agent.id === agentId))

  r.post('/sessions', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalSessionId = idempotencyKey
      ? sessionCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalSessionId
      ? store.getSessionCreation(logicalSessionId, tenantId)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') return sendError(res, 'bad_request', 'This conversation creation identity is not valid for this account')
    if (represented === 'retired') return sendError(res, 'not_found', 'This draft was already removed')
    const { firstMessage, persistFirstMessage, providerId, modelId, agentId } = await body<CreateSessionRequest>()
    if (!accountTransitionSourceMatches(req, res)) return
    if (persistFirstMessage !== undefined && persistFirstMessage !== true) {
      return sendError(res, 'bad_request', 'persistFirstMessage, when present, must be true')
    }
    if (persistFirstMessage && (typeof firstMessage !== 'string' || !firstMessage.trim())) {
      return sendError(res, 'bad_request', 'persistFirstMessage requires a non-empty firstMessage')
    }
    const bad = badSessionProvider(providerId, tenantId)
    if (bad) return sendError(res, 'not_found', bad)
    if (agentId !== undefined && (typeof agentId !== 'string' || !agentId.trim())) {
      return sendError(res, 'bad_request', 'agentId must be a non-empty Agent id when present')
    }
    if (agentId !== undefined && badSessionAgent(agentId, tenantId)) {
      return sendError(res, 'not_found', `No Agent '${agentId}'`)
    }
    try {
      sendJson(res, store.createSession(
        firstMessage,
        tenantId,
        providerId,
        modelId,
        { logicalId: logicalSessionId, persistFirstMessage, agentId },
      ))
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
  })

  r.patch('/sessions/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignSession(req, res, params.id)) return
    const input = await body<UpdateSessionRequest>()
    const { expectedRevision, ...patch } = input ?? {}
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    const callerTenant = store.identity(req.headers).tenant.id
    const changesAgent = Object.prototype.hasOwnProperty.call(patch, 'agentId')
    const currentSession = changesAgent ? store.getSession(params.id) : undefined
    if (changesAgent) {
      if (!currentSession) return sendError(res, 'not_found', `No session '${params.id}'`)
      if (!store.sessionOwnedBy(currentSession, callerTenant)) {
        return sendError(res, 'forbidden', 'Only the conversation owner may change its Agent.')
      }
      if (typeof patch.agentId !== 'string' || !patch.agentId.trim()) {
        return sendError(res, 'bad_request', 'agentId must be a non-empty Agent id when present')
      }
      const ownerTenant = currentSession.tenantId ?? store.defaultTenantId()
      if (badSessionAgent(patch.agentId, callerTenant, ownerTenant)) {
        return sendError(res, 'not_found', `No Agent '${patch.agentId}'`)
      }
      if (turns.bySession(params.id) || activeCompactions.has(params.id)) {
        return sendError(res, 'conflict', 'Wait for the current reply or summary to finish before changing this conversation’s Agent.')
      }
    }
    const bad = badSessionProvider(patch?.providerId || undefined, callerTenant)
    if (bad) return sendError(res, 'not_found', bad)
    if (patch?.providerId) {
      const owner = currentSession?.tenantId ?? store.getSession(params.id)?.tenantId ?? store.identity().tenant.id
      if (owner !== callerTenant && badSessionProvider(patch.providerId, owner)) {
        return sendError(res, 'not_found', `No provider '${patch.providerId}'`)
      }
    }
    try {
      const session = store.patchSession(params.id, patch, expectedRevision)
      if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
      sendJson(res, sessionWithoutHistory(session))
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.uiFormPatch('/sessions/:id/preferences', 'viewer presentation preference; not a shared workspace capability', async ({ req, res, params, body }) => {
    if (denyForeignSession(req, res, params.id)) return
    const input = await body<Partial<UpdateSessionPreferencesRequest>>()
    if (!input || !Object.prototype.hasOwnProperty.call(input, 'panelFocus')) {
      return sendError(res, 'bad_request', 'panelFocus is required (null closes the panel)')
    }
    if (input.panelFocus !== null && !isPanelFocus(input.panelFocus)) {
      return sendError(res, 'bad_request', 'panelFocus must be null or a valid context focus')
    }
    try {
      sendJson(res, store.setSessionPreferences(store.identity(req.headers).user.id, params.id, input.panelFocus))
    } catch (error) {
      if (error instanceof ValidationError) return sendError(res, 'bad_request', error.message)
      throw error
    }
  })

  r.uiFormGet('/viewer-preferences/model', 'personal model-picker preference; not a shared workspace capability', ({ req, res }) => {
    const identity = store.identity(req.headers)
    sendJson(res, store.modelPreferences(identity.tenant.id, identity.user.id))
  })
  r.uiFormPatch('/viewer-preferences/model', 'personal model-picker preference; not a shared workspace capability', async ({ req, res, body }) => {
    const input = parseUpdateModelPreferencesRequest(await body<UpdateModelPreferencesRequest>())
    if (!input) return sendError(res, 'bad_request', 'expectedTenantId, expectedUserId, expectedRevision, and valid preferences are required')
    const identity = store.identity(req.headers)
    try {
      sendJson(res, store.setModelPreferences(
        identity.tenant.id,
        identity.user.id,
        input.expectedTenantId,
        input.expectedUserId,
        input.expectedRevision,
        input.preferences,
      ))
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      if (error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  r.delete('/sessions/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignSession(req, res, params.id)) return
    const { expectedRevision } = await body<DeleteSessionRequest>()
    if (
      expectedRevision !== undefined &&
      (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
    }
    if (turns.bySession(params.id)) {
      return sendError(res, 'conflict', 'Wait for or cancel the current reply before deleting this conversation.')
    }
    if (activeCompactions.has(params.id)) {
      return sendError(res, 'conflict', 'Wait for the current summary to finish before deleting this conversation.')
    }
    try {
      if (!store.removeSession(params.id, expectedRevision)) {
        return sendError(res, 'not_found', `No session '${params.id}'`)
      }
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
    sendJson(res, { ok: true })
  }))

  r.aliasGet('/sessions/:id/contexts', 'GET /sessions/:id', 'session context is already projected as part of the session detail shown in the UI', ({ req, res, params }) => {
    if (denyForeignSession(req, res, params.id)) return
    if (!store.getSession(params.id)) return sendError(res, 'not_found', `No session '${params.id}'`)
    sendJson(res, store.sessionContexts(params.id, store.identity(req.headers).user.id))
  })

  r.patch('/sessions/:id/context-state', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (denyForeignSession(req, res, params.id)) return
    const session = store.getSession(params.id)
    if (!session) return sendError(res, 'not_found', `No session '${params.id}'`)
    const tenantId = store.identity(req.headers).tenant.id
    if (!store.sessionOwnedBy(session, tenantId)) return sendError(res, 'forbidden', 'Only the conversation owner may change attached context.')
    const input = await body<UpdateSessionContextStateRequest>()
    if (!accountTransitionSourceMatches(req, res)) return
    if (denyForeignSession(req, res, params.id)) return
    const currentSession = store.getSession(params.id)
    if (!currentSession) return sendError(res, 'not_found', `No session '${params.id}'`)
    if (!store.sessionOwnedBy(currentSession, tenantId)) return sendError(res, 'forbidden', 'Only the conversation owner may change attached context.')
    const ws = input?.workspace
    if (!input || !Array.isArray(input.operations)) {
      return sendError(res, 'bad_request', 'operations and workspace are required')
    }
    if (
      input.expectedWorkspaceRevision !== undefined &&
      (typeof input.expectedWorkspaceRevision !== 'number' ||
        !Number.isSafeInteger(input.expectedWorkspaceRevision) ||
        input.expectedWorkspaceRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedWorkspaceRevision must be a non-negative integer')
    }
    if (!ws || !Array.isArray(ws.workspaces) || !Array.isArray(ws.repos) || !Array.isArray(ws.connectors) || !Array.isArray(ws.attachments)) {
      return sendError(res, 'bad_request', 'workspaces, repos, connectors, and attachments arrays are required')
    }
    if (!ws.attachments.every(isAttachmentInput)) {
      return sendError(res, 'bad_request', 'attachments require valid id, label, kind, source, and optional text/URL previews')
    }
    if (!validWorkspaceFolders(ws.workspaces)) {
      return sendError(res, 'bad_request', 'Folder snapshots must match their attached source and path.')
    }
    if (!sessionImagesAttachable(ws, params, tenantId)) {
      return sendError(res, 'bad_request', 'An attached image is unavailable. Select it again.')
    }
    if (!store.getSession(params.id)) return sendError(res, 'not_found', `No session '${params.id}'`)
    for (const operation of input.operations) {
      if (!operation || (operation.action !== 'attach' && operation.action !== 'detach')) {
        return sendError(res, 'bad_request', 'each operation must attach or detach')
      }
      if (operation.action === 'detach') {
        if (typeof operation.contextId !== 'string' || operation.contextId.length === 0) {
          return sendError(res, 'bad_request', 'detach contextId is required')
        }
        continue
      }
      const context = operation.context
      if (
        !context ||
        typeof context.id !== 'string' || context.id.length === 0 ||
        typeof context.label !== 'string' || context.label.length === 0 ||
        !CONTEXT_TYPE_IDS.includes(context.type) ||
        (context.scope !== undefined && typeof context.scope !== 'string')
      ) {
        return sendError(res, 'bad_request', 'attach context requires a valid id, type, label, and optional scope')
      }
    }
    try {
      sendJson(
        res,
        store.updateSessionContextState(
          params.id,
          input.operations,
          ws,
          tenantId,
          store.identity(req.headers).user.id,
          input.expectedWorkspaceRevision,
        ),
      )
    } catch (error) {
      if (error instanceof ConflictError || error instanceof NotFoundError || error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  registerServedFileSnapshotRoutes(r, denyForeignSession, accountTransitionSourceMatches)

  r.intrinsicPost('/sessions/:id/messages', 'the in-app session realizes conversation input intrinsically; a recursive send-message tool would create a second conversation inside the turn', async ({ req, res, params, body }) => {
    if (denySessionTurnMutation(req, res, params.id)) return
    const initiatingActor = store.identity(req.headers)
    const tenantId = initiatingActor.tenant.id
    const { text, ephemeral, retryLastUser } = await body<SendMessageRequest>()

    const idemKey = headerValue(req.headers, 'idempotency-key')
    if (idemKey) {
      const liveTurn = turns.byIdempotencyKey(params.id, idemKey)
      if (liveTurn) {
        return serveSessionTurn(req, res, params.id, liveTurn.id, tenantId, 0)
      }
      const doneMessageId = turns.completedByKey(params.id, idemKey)
      if (doneMessageId) {
        const recorded = (store.getSession(params.id)?.messages ?? []).find((m) => m.id === doneMessageId)
        if (recorded) {
          const channel = openSse(res)
          channel.send({ type: 'message.end', sessionId: params.id, message: recorded })
          channel.close()
          return
        }
      }
    }

    const known = store.getSession(params.id)
    if (known && activeCompactions.has(params.id)) {
      return sendError(res, 'conflict', 'This conversation is being compacted. Retry your turn after the summary appears.')
    }
    const persistedTail = known?.messages?.at(-1)
    const reusePersistedUser =
      retryLastUser === true &&
      !ephemeral &&
      persistedTail?.role === 'user' &&
      persistedTail.content === (text ?? '')
    const session: ReplySession = known
      ? replySessionInput(known)
      : { id: params.id, title: 'New session' }
    const boundAgent = known
      ? store.listAgents(tenantId).find((candidate) => candidate.id === (known.agentId ?? 'agent-default'))
      : undefined
    if (known && !boundAgent) {
      return sendError(res, 'conflict', 'The Agent bound to this conversation is unavailable. Choose an available Agent before continuing.')
    }
    const agent = boundAgent ?? store.getAgent()
    const turnProviderId = known?.providerId ?? agent.providerId ?? DEFAULT_PROVIDER_ID
    const provider = store.providerExecutionConfig(turnProviderId)
    const providerFace = store.listProviders(tenantId).find((candidate) => candidate.id === turnProviderId)
    const turnConfig = known?.modelId ? { ...provider, model: known.modelId } : provider
    const turnModelId = provider.kind === 'session' ? undefined : resolvedModelId(turnConfig)
    const turnSelection = providerModelSelection(providerFace, turnModelId)
    if (provider.kind !== 'session' && turnSelection.unavailable) {
      return sendError(res, 'capability_unavailable', 'The selected model is unavailable in this provider’s current catalog. Choose an available model before continuing.')
    }
    const turnModelInfo = turnSelection.model
    const turnEffort = provider.kind === 'session' ? undefined : resolveEffort(
      effortLevelsFor(providerFace, turnModelInfo),
      store.modelPreferences(tenantId, initiatingActor.user.id).preferences.effort,
    )
    session.supportsImages = turnModelInfo?.capabilities?.vision !== false
    if (provider.kind !== 'session' && providerFace?.execution === 'unconfigured') {
      return sendError(
        res,
        'capability_unavailable',
        `The '${providerFace.label}' model provider is not configured. Choose a connected provider or add one in Models.`,
      )
    }
    if (provider.kind === 'session') {
      const relayId = turnProviderId
      if (!relayId || !store.relay.online(relayId)) {
        return sendError(res, 'relay_offline', 'Your session isn’t answering — start its drain loop and retry.')
      }
      if (store.relay.busy(relayId, params.id)) {
        return sendError(res, 'relay_busy', 'Your session is still answering this conversation’s previous turn — retry when it finishes.')
      }
      if (store.relay.atCapacity(relayId)) {
        const window = store.relay.window(relayId)
        return sendError(
          res,
          'relay_busy',
          `Your session is already answering its maximum number of conversations (limit ${window}) — retry when one finishes.`,
        )
      }
    }
    const historySource = reusePersistedUser ? (known?.messages ?? []).slice(0, -1) : (known?.messages ?? [])
    const turnHistory = historySource
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map(messageHistoryTurn)
      .filter((m) => m.text.trim().length > 0)
    const over = checkTurnSpendLimit(agent, providerFace, tenantId)
    if (over) {
      return sendError(res, 'limit_exceeded', `Plan limit reached for '${over.label}' — this turn is refused until the window resets.`)
    }
    const persist = !!known && !ephemeral
    let work: ReturnType<typeof startConversationTurn>
    try {
      work = startConversationTurn({
        session, known, agent, provider: turnConfig, providerId: turnProviderId,
        modelId: turnModelId, tenantId, actorUserId: initiatingActor.user.id, text: text ?? '', history: turnHistory,
        effort: turnEffort, modelInfo: turnModelInfo,
        persist, reusePersistedUser, idempotencyKey: idemKey,
        apiRuntime: {
          catalog: apiCatalog(),
          dispatch: (method, path, body) => apiDispatch(method, path, req.headers, body),
        },
        openView: () => openSse(res),
      })
    } catch (error) {
      if (error instanceof UsageReservationError && error.code === 'limit') {
        return sendError(res, 'limit_exceeded', 'Model usage limit reached — this turn is refused until the window resets.')
      }
      throw error
    }
    if (!work) {
      return sendError(res, 'conflict', 'A turn is already generating for this session — cancel it or wait for it to finish.')
    }
    await work.finished
  })

  r.intrinsicPost('/sessions/:id/turns/:turnId/cancel', 'live-turn cancellation is intrinsic host control for the in-app session', ({ req, res, params }) => {
    if (denySessionTurnMutation(req, res, params.id)) return
    const turn = turns.get(params.turnId)
    if (!turn || turn.sessionId !== params.id) {
      return sendError(res, 'not_found', `No live turn '${params.turnId}' on session '${params.id}'`)
    }
    turns.cancel(params.turnId)
    sendJson(res, { ok: true })
  })

  r.intrinsicPost('/sessions/:id/messages/:messageId/relations', 'relation proposal consent is intrinsic host control; the model cannot approve its own proposed effect', async ({ req, res, params, body }) => {
    if (denyForeignSession(req, res, params.id)) return
    const who = store.identity(req.headers)
    const session = store.getSession(params.id)
    if (session && !store.sessionOwnedBy(session, who.tenant.id)) {
      return sendError(res, 'forbidden', 'Only the conversation owner may decide its proposed changes')
    }
    const input = await body<unknown>()
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((field) => field !== 'key' && field !== 'verdict')
    ) {
      return sendError(res, 'bad_request', "body must contain only key and verdict: 'confirmed' or 'skipped'")
    }
    const { key, verdict } = input as Partial<ResolveMessageRelationRequest>
    if (typeof key !== 'string' || !key || (verdict !== 'confirmed' && verdict !== 'skipped')) {
      return sendError(res, 'bad_request', `A verdict needs an op key and 'confirmed' | 'skipped'`)
    }
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (!idempotencyKey) {
      const resolved = store.resolveMessageRelation(params.id, params.messageId, key, verdict)
      if (resolved === 'invalid') {
        return sendError(res, 'bad_request', 'This proposed change already has a different recorded verdict')
      }
      if (!resolved) {
        return sendError(res, 'not_found', `No proposal '${key}' on message '${params.messageId}' of session '${params.id}'`)
      }
      return sendJson(res, { key, verdict })
    }
    const decisionId = relationActionDecisionId(
      who.tenant.id,
      params.id,
      params.messageId,
      key,
      idempotencyKey,
    )
    const represented = store.getMessageRelationDecision(
      params.id,
      params.messageId,
      key,
      decisionId,
      who.tenant.id,
      verdict,
    )
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This relation decision identity is not valid for this conversation, proposal, and verdict')
    }
    try {
      const resolved = store.decideMessageRelation(
        params.id,
        params.messageId,
        key,
        verdict,
        decisionId,
        who.tenant.id,
      )
      if (resolved === 'forbidden') {
        return sendError(res, 'forbidden', 'This proposed change is no longer permitted for this conversation owner')
      }
      if (resolved === 'invalid') {
        return sendError(res, 'bad_request', 'This relation decision identity is not valid for this conversation, proposal, and verdict')
      }
      if (resolved) return sendJson(res, resolved)
      return sendError(res, 'not_found', `No proposal '${key}' on message '${params.messageId}' of session '${params.id}'`)
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      if (error instanceof LimitError) return sendError(res, error.code, error.message)
      if (error instanceof ValidationError) return sendError(res, error.code, error.message)
      throw error
    }
  })

  r.uiFormGet('/sessions/:id/turns/:turnId/stream', 'live turn SSE replay — synchronization transport, not a workspace capability', ({ req, res, params, url }) => {
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0)
    serveSessionTurn(req, res, params.id, params.turnId, store.identity(req.headers).tenant.id, after)
  })

  r.intrinsicPost('/sessions/:id/tool-activities/:activityId', 'consent resolution is intrinsic host control; a model must never confirm its own proposal', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (denyForeignSession(req, res, params.id)) return
    const who = store.identity(req.headers)
    const session = store.getSession(params.id, who.user.id)
    if (session && !store.sessionOwnedBy(session, who.tenant.id)) {
      return sendError(res, 'forbidden', 'Only the conversation owner may decide its proposed tool actions')
    }
    if (!store.toolActivityActorPermitted(params.id, params.activityId, who.tenant.id, who.user.id)) {
      return sendError(res, 'not_found', `No tool activity '${params.activityId}' on session '${params.id}'`)
    }
    const input = await body<unknown>()
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((field) => field !== 'decision')
    ) {
      return sendError(res, 'bad_request', "body must contain only decision: 'confirm' or 'decline'")
    }
    const decision = (input as Partial<ResolveToolActivityRequest>).decision
    if (decision !== 'confirm' && decision !== 'decline') {
      return sendError(res, 'bad_request', "decision must be 'confirm' or 'decline'")
    }
    const pending = store.getToolActivity(params.id, params.activityId)
    const requiresPartnerKey = pending?.op && /^\/(?:task-partners\/|projects\/[^/]+\/(?:task-drafts$|work\/[^/]+\/))/.test(pending.op.path)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key') ?? (requiresPartnerKey ? 'partner-confirmation' : undefined)
    const logicalDecisionId = idempotencyKey
      ? toolActivityDecisionId(who.tenant.id, params.id, params.activityId, idempotencyKey)
      : undefined
    const represented = logicalDecisionId
      ? store.getToolActivityDecision(
          params.id,
          params.activityId,
          logicalDecisionId,
          who.tenant.id,
          decision,
          who.user.id,
        )
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This tool decision identity is not valid for this conversation, activity, and action')
    }
    let doneSummary: string | undefined
    let claimed = false
    try {
      if (pending?.kind === 'action' && pending.status === 'proposed') {
        if (pending.mcp && !logicalDecisionId) {
          return sendError(res, 'bad_request', 'An external MCP tool decision requires an Idempotency-Key')
        }
        if (
          decision === 'confirm' &&
          pending.op?.method === 'DELETE' &&
          pending.op.path === `/sessions/${encodeURIComponent(params.id)}`
        ) {
          return sendError(res, 'conflict', 'A conversation cannot delete the consent record it is carrying. Use Delete conversation instead.')
        }
        if (!store.claimToolActivity(params.id, params.activityId, who.user.id)) {
          return sendError(res, 'conflict', `Tool activity '${params.activityId}' is already being processed`)
        }
        claimed = true
        if (decision === 'confirm') {
          if (pending.mcp) {
            const forms = who.via !== 'default' && store.privateMcpConnection(pending.connectorId, who.tenant.id, who.user.id)?.inspection?.protocolVersion === MCP_MODERN_VERSION
            const running = store.beginMcpToolActivityExecution(
              params.id,
              params.activityId,
              logicalDecisionId!,
              who.tenant.id,
              who.user.id,
              forms,
            )
            if (!running || running === 'invalid') {
              return sendError(res, running === 'invalid' ? 'bad_request' : 'not_found',
                running === 'invalid'
                  ? 'This MCP decision identity is not valid for this conversation and activity'
                  : `No tool activity '${params.activityId}' on session '${params.id}'`)
            }
            store.releaseToolActivity(params.id, params.activityId)
            claimed = false
            let outcome: Awaited<ReturnType<typeof runApprovedMcpTool>>
            try {
              outcome = await runApprovedMcpTool(forms, params.id, who.tenant.id, running, who.user.id)
            } catch {
              outcome = {
                status: 'uncertain',
                summary: 'The MCP server may have accepted this call, but no valid result was received. It will not be run again automatically.',
              }
            }
            const activity = store.settleMcpToolActivityExecution(
              params.id,
              params.activityId,
              logicalDecisionId!,
              who.tenant.id,
              outcome,
              who.user.id,
            )
            if (!activity || activity === 'invalid') {
              return sendError(res, activity === 'invalid' ? 'conflict' : 'not_found',
                activity === 'invalid'
                  ? 'This MCP execution no longer matches its durable running receipt'
                  : `No tool activity '${params.activityId}' on session '${params.id}'`)
            }
            return sendJson(res, activity)
          }
          if (pending.op) {
            const fallbackInnerKey = `tool-activity:${params.id}:${params.activityId}`
            const outerDecisionId = logicalDecisionId
            {
              const logicalDecisionId =
                outerDecisionId ??
                (/^[\x21-\x7e]{1,200}$/.test(fallbackInnerKey)
                  ? fallbackInnerKey
                  : toolActivityDecisionId(who.tenant.id, params.id, params.activityId, 'tool-activity-confirm'))
              const out = await apiDispatch(
                pending.op.method,
                pending.op.path,
                req.headers,
                pending.op.body,
                { idempotencyKey: logicalDecisionId },
              )
              const rawBody = out.body.toString('utf8')
              if (out.status >= 400) {
                let detail = `HTTP ${out.status}`
                try {
                  detail = JSON.parse(rawBody).error.message ?? detail
                } catch {}
                return sendError(res, 'conflict', `The proposed operation was refused (${out.status}): ${detail}`)
              }
              const ceremonyNote = extractCeremonySecretNote(rawBody)
              doneSummary = `${pending.op.method} ${API_BASE_PATH}${pending.op.path} → ${out.status}${ceremonyNote}`
            }
          } else {
            const executed = await executeConnectorActivity(pending, undefined, { tenantId: who.tenant.id })
            if (!executed.ok) {
              store.recordAudit({
                tenantId: who.tenant.id,
                channel: 'proxy',
                capability: 'connector.write',
                target: pending.connector,
                outcome: 'denied',
              })
              return sendError(res, 'conflict', executed.message)
            }
            doneSummary = executed.summary
          }
        }
      }
      const activity = store.resolveToolActivity(
        params.id,
        params.activityId,
        decision,
        doneSummary,
        { logicalId: logicalDecisionId, tenantId: who.tenant.id, actorUserId: who.user.id },
      )
      claimed = false
      if (activity === 'invalid') {
        return sendError(res, 'bad_request', 'This tool decision identity is not valid for this conversation, activity, and action')
      }
      if (!activity) return sendError(res, 'not_found', `No tool activity '${params.activityId}' on session '${params.id}'`)
      sendJson(res, activity)
    } finally {
      if (claimed) store.releaseToolActivity(params.id, params.activityId)
    }
  })

  r.post('/sessions/:id/compact', idempotent(async ({ req, res, params }) => {
    if (denyForeignSession(req, res, params.id)) return
    const who = store.identity(req.headers)
    const session = store.getSession(params.id)
    if (session && !store.sessionOwnedBy(session, who.tenant.id)) {
      return sendError(res, 'forbidden', 'Only the conversation owner may compact this thread')
    }
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalCompactionId = idempotencyKey
      ? sessionCompactionId(who.tenant.id, params.id, idempotencyKey)
      : undefined
    const represented = logicalCompactionId
      ? store.getSessionCompaction(params.id, logicalCompactionId, who.tenant.id)
      : undefined
    if (typeof represented === 'object') {
      return sendJson(res, { ...represented, compactedMessages: undefined })
    }
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This compaction identity is not valid for this account and conversation')
    }
    if (activeCompactions.has(params.id)) {
      return sendError(res, 'conflict', 'A summary is already being prepared for this conversation.')
    }
    if (turns.bySession(params.id)) {
      return sendError(res, 'conflict', 'Wait for the current reply to finish before compacting this conversation.')
    }
    const boundAgent = session
      ? store.listAgents(who.tenant.id).find((candidate) => candidate.id === (session.agentId ?? 'agent-default'))
      : undefined
    if (session && !boundAgent) {
      return sendError(res, 'conflict', 'The Agent bound to this conversation is unavailable. Choose an available Agent before compacting.')
    }
    let prepared: ReturnType<typeof store.prepareSessionCompaction>
    try {
      prepared = store.prepareSessionCompaction(params.id)
    } catch (error) {
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      throw error
    }
    if (!prepared) return sendError(res, 'not_found', `No session '${params.id}'`)
    if (prepared.kind === 'noop') {
      const acknowledged = logicalCompactionId
        ? store.acknowledgeSessionCompaction(params.id, logicalCompactionId, who.tenant.id)
        : prepared.session
      if (acknowledged === 'invalid') {
        return sendError(res, 'bad_request', 'This compaction identity is not valid for this account and conversation')
      }
      if (!acknowledged) return sendError(res, 'not_found', `No session '${params.id}'`)
      return sendJson(res, { ...acknowledged, compactedMessages: undefined })
    }

    const tenantId = who.tenant.id
    const readySession = session!
    const agent = boundAgent ?? store.getAgent()
    const providerId = readySession.providerId ?? agent.providerId ?? DEFAULT_PROVIDER_ID
    const provider = store.providerExecutionConfig(providerId)
    const providerFace = store.listProviders(tenantId).find((candidate) => candidate.id === providerId)
    const providerConfig = readySession.modelId ? { ...provider, model: readySession.modelId } : provider
    const modelId = provider.kind === 'session' ? undefined : resolvedModelId(providerConfig)

    if (provider.kind !== 'session' && providerModelSelection(providerFace, modelId).unavailable) {
      return sendError(res, 'capability_unavailable', 'The selected model is unavailable in this provider’s current catalog. Choose an available model before compacting.')
    }

    if (provider.kind !== 'session' && providerFace?.execution === 'unconfigured') {
      return sendError(
        res,
        'capability_unavailable',
        `The '${providerFace.label}' model provider is not configured. Choose a connected provider before compacting.`,
      )
    }
    if (provider.kind === 'session') {
      if (!store.relay.online(providerId)) {
        return sendError(res, 'relay_offline', 'Your session isn’t answering — start its drain loop and retry compaction.')
      }
      if (store.relay.busy(providerId, params.id) || store.relay.atCapacity(providerId)) {
        return sendError(res, 'relay_busy', 'Your session is busy answering another request — retry compaction when it finishes.')
      }
    }
    const over = checkCompactionSpendLimit(agent, providerFace, tenantId)
    if (over) {
      return sendError(res, 'limit_exceeded', `Plan limit reached for '${over.label}' — compaction is refused until the window resets.`)
    }

    activeCompactions.add(params.id)
    try {
      const onUsage = (usage: { inputTokens: number; outputTokens: number }) =>
        store.recordUsage(usage.inputTokens, usage.outputTokens, tenantId, providerId)
      const generated = await summarizeConversation(prepared.sourceMessages, async (prompt) => {
        if (provider.kind !== 'session') return generateCompactionSummaryPart(prompt, providerConfig, undefined, onUsage)
        const summaryAgent = {
          ...agent,
          systemPrompt: COMPACTION_SYSTEM_PROMPT,
          instructions: '',
          tools: [],
        }
        const result = await relayReply(
          { id: readySession.id, title: readySession.title },
          summaryAgent,
          prompt,
          { onStart: () => {}, onDelta: () => {}, onUsage },
          undefined,
          store.relay,
          providerId,
        )
        if (result.outcome !== 'ok') {
          throw new CompactionGenerationError('Your session could not prepare a conversation summary. History was left unchanged.')
        }
        return { text: result.message.content, usage: result.usage }
      })

      const compacted = store.applySessionCompaction(prepared, generated.text, {
        agentId: agent.id,
        providerId,
        ...(modelId ? { modelId } : {}),
      }, logicalCompactionId ? { logicalId: logicalCompactionId, tenantId } : undefined)
      if (compacted === 'invalid') {
        return sendError(res, 'bad_request', 'This compaction identity is not valid for this account and conversation')
      }
      if (!compacted) return sendError(res, 'not_found', `No session '${params.id}'`)
      sendJson(res, { ...compacted, compactedMessages: undefined })
    } catch (error) {
      if (error instanceof UsageRecordingError && error.cause) throw error.cause
      if (error instanceof ConflictError) return sendError(res, error.code, error.message)
      if (error instanceof CompactionGenerationError) {
        return sendError(res, 'capability_unavailable', error.message)
      }
      throw error
    } finally {
      activeCompactions.delete(params.id)
    }
  }))
}
