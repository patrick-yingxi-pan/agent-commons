/** Model providers, task-partner bindings, and delegated-cognition relay routes. */
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import type {
  CreateProviderRequest,
  DeleteProviderRequest,
  ModelProvider,
  RelayReplyRequest,
  RotateProviderSecretRequest,
  UpdateProviderConnectionRequest,
} from '../../contract/index.ts'
import { API_BASE_PATH } from '../../contract/index.ts'
import { ConflictError, ValidationError } from '../conflict.ts'
import { renderConnectorSetup } from '../connectorSetup.ts'
import { ProviderProbeError, type ProviderConfig } from '../data/providers.ts'
import { fetchProviderModels, probeProviderEndpoint } from '../generate.ts'
import { headerValue, sendError, sendJson, sendText } from '../http/respond.ts'
import { IDEMPOTENCY_KEY_MAX_LENGTH } from '../idempotency.ts'
import { providerCreationId } from '../providerCreationIdentity.ts'
import { discoverProviderModels, ProviderModelDiscoveryError } from '../providerModelDiscovery.ts'
import { providerSecretRotationId } from '../providerSecretRotationIdentity.ts'
import {
  deriveRelayCreationSecret,
  deriveRelayRotationSecret,
  hashRelaySecret,
  mintRelaySecret,
  relaySecretHint,
  type RelayOutcome,
} from '../relay.ts'
import { store } from '../store/index.ts'
import { BudgetError } from '../usage.ts'
import type { RouterDeps } from './context.ts'
import { providerCatalogModels, providerCatalogRefresh, providerCatalogUpdate } from './providerCatalog.ts'
import { providerConnectionUpdate, validateProviderProtocolConfig } from './providerConnection.ts'
import { providerDefinitionUpdate } from './providerDefinition.ts'
import { providerDelete } from './providerDeletion.ts'
import { registerProviderUsageRoutes } from './providerUsage.ts'
import { registerTaskPartnerRoutes } from './taskPartners.ts'

export function registerProvidersAndRelayRoutes(deps: RouterDeps): void {
  const { r, idempotent, accountTransitionSourceMatches, denyForeignEntry } = deps

  // ── Model providers (the cognition source — docs/agent-commons.md, D9) ──────
  r.get('/providers', ({ req, res }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    sendJson(res, store.listProviders(store.identity(req.headers).tenant.id))
  })
  registerProviderUsageRoutes(r, accountTransitionSourceMatches)
  registerTaskPartnerRoutes(r, accountTransitionSourceMatches)

  r.post('/providers/models/discover', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    try {
      sendJson(res, await discoverProviderModels(await body<unknown>({ maxBytes: 16 * 1024 })))
    } catch (error) {
      if (error instanceof ValidationError || error instanceof ProviderModelDiscoveryError) {
        return sendError(res, 'bad_request', error.message)
      }
      throw error
    }
  })
  r.aliasGet('/providers/:id', 'GET /providers', 'the by-id provider read is a focused projection of the provider collection visible in the UI', ({ req, res, params }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const provider = store.listProviders(store.identity(req.headers).tenant.id).find((p) => p.id === params.id)
    if (!provider) return sendError(res, 'not_found', `No provider '${params.id}'`)
    sendJson(res, provider)
  })
  r.post('/providers', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
    }
    const logicalProviderId = idempotencyKey
      ? providerCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalProviderId
      ? store.listProviders(tenantId).find((provider) => provider.id === logicalProviderId)
      : undefined
    if (represented) {
      if (represented.kind === 'session' && idempotencyKey) {
        const secret = deriveRelayCreationSecret(tenantId, idempotencyKey)
        if (!store.providerAcceptsRelaySecret(represented.id, secret)) {
          return sendError(res, 'conflict', 'This Session provider exists, but its enrollment secret changed. Rotate it from the provider page.')
        }
        return sendJson(res, { ...represented, secret })
      }
      return sendJson(res, represented)
    }
    const input = await body<CreateProviderRequest>()
    if (!input?.label || !input?.modelFamily || !Array.isArray(input.effortLevels)) {
      return sendError(res, 'bad_request', 'label, modelFamily, and effortLevels are required')
    }
    if (input.kind === 'session') {
      if (input.config) return sendError(res, 'bad_request', 'A Session provider has no endpoint — omit `config`.')
      if (input.models) return sendError(res, 'bad_request', 'A Session provider has no model catalog — omit `models`.')
      const secret = idempotencyKey
        ? deriveRelayCreationSecret(tenantId, idempotencyKey)
        : mintRelaySecret()
      try {
        const provider = store.createProvider(
          {
            label: input.label,
            modelFamily: input.modelFamily,
            effortLevels: input.effortLevels,
            plan: input.plan,
            authority: input.authority,
            kind: 'session',
            secretHint: relaySecretHint(secret),
          },
          { kind: 'session', capabilities: { toolUse: true }, secretHash: hashRelaySecret(secret) },
          tenantId,
          { logicalId: logicalProviderId, isDefault: input.isDefault },
        )
        return sendJson(res, { ...provider, ...(input.isDefault === true ? { isDefault: true } : {}), secret })
      } catch (err) {
        if (err instanceof BudgetError || err instanceof ProviderProbeError) return sendError(res, 'bad_request', err.message)
        throw err
      }
    }
    const endpoint = input.config
    const isDefault = input.isDefault
    let declaredModels
    try {
      declaredModels = input.models === undefined ? undefined : providerCatalogModels(input.models)
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
    const fields: Omit<ModelProvider, 'id'> = {
      label: input.label,
      modelFamily: input.modelFamily,
      effortLevels: input.effortLevels,
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.authority ? { authority: input.authority } : {}),
      ...(declaredModels ? { models: declaredModels } : {}),
    }
    const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
    const config: ProviderConfig = {
      baseURL: str(endpoint?.baseURL),
      apiKeyEnv: str(endpoint?.apiKeyEnv),
      model: str(endpoint?.model),
      ...(endpoint?.protocol === undefined ? {} : { protocol: endpoint.protocol }),
      ...(endpoint?.replyOutputTokens === undefined ? {} : { replyOutputTokens: endpoint.replyOutputTokens }),
    }
    try {
      validateProviderProtocolConfig(config)
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
    if (config.baseURL) {
      try {
        config.capabilities = await probeProviderEndpoint(config)
      } catch (err) {
        if (err instanceof ProviderProbeError) return sendError(res, 'bad_request', err.message)
        throw err
      }
      if (!fields.models) {
        const listed = await fetchProviderModels(config)
        if (listed) Object.assign(fields, { models: listed, catalogSource: 'listed' as const })
      }
    }
    try {
      const provider = store.createProvider(fields, config, tenantId, {
        logicalId: logicalProviderId,
        isDefault,
      })
      sendJson(res, store.listProviders(tenantId).find((p) => p.id === provider.id) ?? provider)
    } catch (err) {
      if (err instanceof BudgetError) return sendError(res, 'bad_request', err.message)
      if (err instanceof ProviderProbeError) return sendError(res, 'bad_request', err.message)
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
  })

  r.post('/providers/:id/models/refresh', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
    const tenantId = store.identity(req.headers).tenant.id
    try {
      const input = providerCatalogRefresh(await body<unknown>())
      const currentRevision = store.listProviders(tenantId)
        .find((provider) => provider.id === params.id)?.connectionRevision ?? 0
      if (input.expectedRevision !== undefined && input.expectedRevision !== currentRevision) {
        throw new ConflictError(
          `This provider connection changed elsewhere (expected revision ${input.expectedRevision}, current revision ${currentRevision}).`,
        )
      }
      const expectedRevision = input.expectedRevision ?? currentRevision
      const config = store.providerConfig(params.id)
      if (config.kind === 'session') {
        return sendError(res, 'conflict', 'A Session provider has no endpoint to list models from.')
      }
      const models = await fetchProviderModels(config)
      if (!models) return sendError(res, 'bad_request', 'The provider’s endpoint didn’t answer a model list.')
      const provider = store.refreshProviderModels(params.id, models, expectedRevision)
      if (!provider) return sendError(res, 'not_found', `No provider '${params.id}'`)
      sendJson(res, store.listProviders(tenantId).find((p) => p.id === params.id) ?? provider)
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.formPatch(
    '/providers/:id/models',
    'Static catalog declaration is a registration protocol form; interactive catalogs come from endpoint refresh.',
    idempotent(async ({ req, res, params, body }) => {
      if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
      try {
        const input = providerCatalogUpdate(await body<unknown>())
        if (store.providerConfig(params.id).kind === 'session') {
          return sendError(res, 'conflict', 'A Session provider has no model catalog.')
        }
        const provider = store.replaceStaticProviderModels(params.id, input.models, input.expectedRevision)
        if (!provider) return sendError(res, 'not_found', `No provider '${params.id}'`)
        const tenantId = store.identity(req.headers).tenant.id
        sendJson(res, store.listProviders(tenantId).find((row) => row.id === params.id) ?? provider)
      } catch (err) {
        if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
        if (err instanceof ConflictError) return sendError(res, err.code, err.message)
        throw err
      }
    }),
  )

  r.patch('/providers/:id/connection', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
    try {
      const input = await body<UpdateProviderConnectionRequest>()
      const { expectedRevision, ...patch } = input ?? {}
      if (
        expectedRevision !== undefined &&
        (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
      ) {
        return sendError(res, 'bad_request', 'expectedRevision must be a non-negative safe integer')
      }
      const tenantId = store.identity(req.headers).tenant.id
      const publicProvider = store.listProviders(tenantId).find((provider) => provider.id === params.id)
      const currentRevision = publicProvider?.connectionRevision ?? 0
      if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
        return sendError(
          res,
          'conflict',
          `This provider connection changed elsewhere (expected revision ${expectedRevision}, current revision ${currentRevision}).`,
        )
      }
      const current = store.providerConfig(params.id)
      if (current.kind === 'session') {
        return sendError(res, 'conflict', 'A Session provider has no endpoint connection to update.')
      }
      const update = providerConnectionUpdate(current, patch)
      const next = update.config
      if (next.baseURL) next.capabilities = await probeProviderEndpoint(next)
      else delete next.capabilities

      const catalog = update.endpointChanged
        ? next.baseURL
          ? await fetchProviderModels(next) ?? null
          : null
        : undefined
      const provider = store.replaceProviderConnection(params.id, next, catalog, expectedRevision)
      if (!provider) return sendError(res, 'not_found', `No provider '${params.id}'`)
      sendJson(res, store.listProviders(tenantId).find((p) => p.id === params.id) ?? provider)
    } catch (err) {
      if (err instanceof ProviderProbeError || err instanceof ValidationError) {
        return sendError(res, 'bad_request', err.message)
      }
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.patch('/providers/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
    const tenantId = store.identity(req.headers).tenant.id
    try {
      const input = providerDefinitionUpdate(await body<unknown>())
      const provider = store.updateProvider(params.id, input.patch, input.expectedRevision)
      if (!provider) return sendError(res, 'not_found', `No provider '${params.id}'`)
      if (input.isDefault === true) store.setDefaultProvider(params.id, tenantId)
      else if (input.isDefault === false && store.listProviders(tenantId).some((p) => p.id === params.id && p.isDefault)) {
        store.setDefaultProvider(undefined, tenantId)
      }
      sendJson(res, store.listProviders(tenantId).find((p) => p.id === params.id) ?? provider)
    } catch (err) {
      if (err instanceof BudgetError || err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.delete('/providers/:id', idempotent(async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
    let input: DeleteProviderRequest
    try {
      input = providerDelete(await body<unknown>())
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
    try {
      const expected = input.expectedDefinitionRevision === undefined
        ? undefined
        : {
            definitionRevision: input.expectedDefinitionRevision,
            connectionRevision: input.expectedConnectionRevision,
          }
      if (!store.deleteProvider(params.id, expected)) return sendError(res, 'not_found', `No provider '${params.id}'`)
      sendJson(res, { ok: true })
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.uiFormPost('/providers/:id/rotate', 'one-time rendezvous-secret rotation is credential ceremony', async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
    }
    const input = await body<RotateProviderSecretRequest>()
    if (input?.expectedRevision !== undefined && (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0)) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative integer.')
    }
    if (idempotencyKey && input?.expectedRevision === undefined) {
      return sendError(res, 'bad_request', 'A keyed Session-secret rotation requires expectedRevision.')
    }
    try {
      const rotated = store.rotateProviderSecret(params.id, idempotencyKey
        ? {
            logicalId: providerSecretRotationId(tenantId, params.id, idempotencyKey),
            secret: deriveRelayRotationSecret(tenantId, params.id, idempotencyKey),
            expectedRevision: input.expectedRevision,
          }
        : { expectedRevision: input?.expectedRevision })
      if (!rotated) return sendError(res, 'conflict', 'Only a Session provider has a rendezvous secret to rotate.')
      sendJson(res, { ...rotated.provider, secret: rotated.secret })
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      if (err instanceof ValidationError) return sendError(res, 'bad_request', err.message)
      throw err
    }
  })

  r.uiFormDelete('/providers/:id/rotate', 'one-time rendezvous-secret rotation cancellation is credential ceremony', async ({ req, res, params, body }) => {
    if (denyForeignEntry(req, res, params.id, (t) => store.listProviders(t), 'provider')) return
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    if (!idempotencyKey) return sendError(res, 'bad_request', 'Idempotency-Key is required to cancel a Session-secret rotation.')
    if (idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
    }
    const input = await body<RotateProviderSecretRequest>()
    if (!Number.isInteger(input?.expectedRevision) || input.expectedRevision! < 0) {
      return sendError(res, 'bad_request', 'expectedRevision must be a non-negative integer.')
    }
    try {
      const provider = store.cancelProviderSecretRotation(
        params.id,
        providerSecretRotationId(tenantId, params.id, idempotencyKey),
        input.expectedRevision!,
      )
      if (!provider) return sendError(res, 'conflict', 'Only a Session provider has a rendezvous secret to rotate.')
      sendJson(res, provider)
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  })

  // ── The delegated-cognition relay (docs/delegated-cognition-provider.md) ────
  const relayAuth = (req: IncomingMessage, res: ServerResponse): string | undefined => {
    const authz = headerValue(req.headers, 'authorization')
    const secret = authz ? /^Bearer\s+(.+)$/i.exec(authz)?.[1] : undefined
    const providerId = secret ? store.relayProviderForSecret(secret) : undefined
    if (!providerId) {
      sendError(res, 'unauthorized', 'Present a valid rendezvous secret as `Authorization: Bearer …`.')
      return undefined
    }
    return providerId
  }

  r.formGet('/relay/poll', 'session-relay long-poll authenticated by its rendezvous credential', async ({ req, res, url }) => {
    const providerId = relayAuth(req, res)
    if (!providerId) return
    const have = new Set((url.searchParams.get('have') ?? '').split(',').map((h) => h.trim()).filter(Boolean))
    const channelsRaw = url.searchParams.get('channels')
    const { result, abandon } = store.relay.poll(providerId, have, channelsRaw === null ? undefined : Number(channelsRaw), url.searchParams.get('images') === '1')
    req.on('close', abandon)
    const outcome = await result
    try {
      if (!res.writableEnded) sendJson(res, outcome)
    } catch {
      /* connector disconnected mid-park */
    }
  })

  r.formPost('/relay/reply', 'session-relay model callback authenticated by its rendezvous credential', async ({ req, res, body }) => {
    const providerId = relayAuth(req, res)
    if (!providerId) return
    const { entryId, completion, toolCalls, error } = await body<RelayReplyRequest>()
    if (!entryId || typeof entryId !== 'string') return sendError(res, 'bad_request', 'entryId is required')
    const forms = [typeof completion === 'string', toolCalls !== undefined, typeof error === 'string' && !!error]
    if (forms.filter(Boolean).length > 1) {
      return sendError(res, 'bad_request', 'Send exactly one of completion, toolCalls, or error.')
    }
    let outcome: RelayOutcome
    if (toolCalls !== undefined) {
      const MAX_CALLS = 8
      const valid =
        Array.isArray(toolCalls) &&
        toolCalls.length > 0 &&
        toolCalls.length <= MAX_CALLS &&
        toolCalls.every(
          (c) =>
            c &&
            typeof c === 'object' &&
            typeof (c as { name?: unknown }).name === 'string' &&
            (c as { name: string }).name.length > 0 &&
            ((c as { input?: unknown }).input === undefined ||
              (typeof (c as { input?: unknown }).input === 'object' && !Array.isArray((c as { input?: unknown }).input) && (c as { input?: unknown }).input !== null)),
        )
      if (!valid) {
        return sendError(res, 'bad_request', `toolCalls must be 1–${MAX_CALLS} entries of { name, input? } — relay the prompt's calls verbatim.`)
      }
      outcome = {
        kind: 'toolCalls',
        calls: toolCalls.map((c, i) => ({ id: `rtc-${entryId}-${i}`, name: c.name, input: (c.input as Record<string, unknown>) ?? {} })),
      }
    } else if (typeof error === 'string' && error) {
      outcome = { kind: 'error', reason: error }
    } else {
      outcome = { kind: 'completion', text: typeof completion === 'string' ? completion : '' }
    }
    if (store.relay.submit(providerId, entryId, outcome) === 'gone') {
      return sendError(res, 'gone', 'That prompt is settled or gone — drop this answer and poll again.')
    }
    sendJson(res, { ok: true })
  })

  let connectorJs: string | null = null
  r.formGet('/connector', 'downloadable relay connector program — installation transport, not workspace capability', ({ res }) => {
    connectorJs ??= stripTypeScriptTypes(
      readFileSync(fileURLToPath(new URL('../../connector/relay-connector.ts', import.meta.url)), 'utf8'),
    )
    res.setHeader('Content-Disposition', 'attachment; filename="session-relay.mjs"')
    sendText(res, connectorJs, 'text/javascript; charset=utf-8')
  })
  r.formGet('/connector/setup', 'agent-facing relay installation guide — setup transport, not workspace capability', ({ res, url }) => {
    sendText(res, renderConnectorSetup(`${url.origin}${API_BASE_PATH}`), 'text/markdown; charset=utf-8')
  })
}
