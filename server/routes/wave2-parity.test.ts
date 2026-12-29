// Wave 2A locks:
//  1. Anonymous & machine-edge rate-limit isolation (`rateLimitKeyFor` + router 429 isolation)
//  2. Bridge-bound context ownership & session authority on `POST /bridges/:id/invoke` (`A3-1`)
//  3. Keyless `POST /sessions/:id/tool-activities/:activityId` inner idempotency key (`P2-3`)
//  4. MCP `requiresIdempotencyKey` catalog parity (`P2-3`)
//  5. `<resource>/mcp-permission` session-intrinsic fencing & one-time secret ceremony note (`P2-4`)
//  6. MCP `resources/subscribe` readable-URI validation & `'agent-commons'` server identity (`MCP-1`)
//  7. Stateless `GET /social/shared-link` front-door validation & `Cache-Control: no-store` (`SOCIAL-10`)
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { test } from 'node:test'
import { catalogOf } from '../apiSurface.ts'
import { ANONYMOUS_IDENTITY } from '../identity.ts'
import { MCP_PROTOCOL_VERSION, mcpToolRoutes, requiresIdempotencyKey } from '../mcp.ts'
import { deriveApiTools } from '../model/apiTools.ts'
import { store } from '../store/index.ts'
import { call } from '../testkit/http.ts'
import { buildRouter, rateLimitKeyFor } from './index.ts'

async function callFromIp(
  router: ReturnType<typeof buildRouter>,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  remoteAddress: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: Record<string, string>; json: any }> {
  const rawBody = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8')
  const reqHeaders: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) reqHeaders[k.toLowerCase()] = v
  if (rawBody) reqHeaders['content-type'] ??= 'application/json'

  const listeners: Record<string, Array<(arg?: unknown) => void>> = {}
  const req = {
    method,
    headers: reqHeaders,
    socket: { remoteAddress },
    on(event: string, fn: (arg?: unknown) => void) {
      ;(listeners[event] ??= []).push(fn)
      if (event === 'end') {
        queueMicrotask(() => {
          if (rawBody) for (const cb of listeners.data ?? []) cb(rawBody)
          for (const cb of listeners.end ?? []) cb()
        })
      }
      return req
    },
    removeListener(event: string, fn: (arg?: unknown) => void) {
      const arr = listeners[event]
      if (arr) {
        const idx = arr.indexOf(fn)
        if (idx >= 0) arr.splice(idx, 1)
      }
      return req
    },
  } as unknown as IncomingMessage

  let status = 200
  const resHeaders: Record<string, string> = {}
  const chunks: Buffer[] = []
  let ended = false
  const res: any = {
    setHeader(k: string, v: string | string[]) {
      resHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join('; ') : String(v)
    },
    writeHead(s: number, h?: Record<string, string>) {
      status = s
      if (h) for (const [k, v] of Object.entries(h)) resHeaders[k.toLowerCase()] = String(v)
      return res
    },
    write(c: string | Uint8Array) {
      chunks.push(typeof c === 'string' ? Buffer.from(c) : Buffer.from(c))
      return true
    },
    end(c?: string | Uint8Array) {
      if (c !== undefined) res.write(c)
      ended = true
    },
    flushHeaders() {},
    on() {},
    get writableEnded() {
      return ended
    },
  }

  await router.handle(req, res, new URL(path, 'http://127.0.0.1:8787'))
  const text = Buffer.concat(chunks).toString('utf8')
  let json: any
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }
  return { status, headers: resHeaders, json }
}

test('RateLimit DoS hardening: 120 failed /auth/login calls from one IP do not 429-block other IPs, /bridges/poll, or /relay/*', async (t) => {
  const prevGate = process.env.AUTH_GATE
  const prevLimit = process.env.RATE_LIMIT_PER_MIN
  process.env.AUTH_GATE = 'require'
  process.env.RATE_LIMIT_PER_MIN = '120'
  t.after(() => {
    if (prevGate === undefined) delete process.env.AUTH_GATE
    else process.env.AUTH_GATE = prevGate
    if (prevLimit === undefined) delete process.env.RATE_LIMIT_PER_MIN
    else process.env.RATE_LIMIT_PER_MIN = prevLimit
  })

  // Unit-check key separation across buckets, IPs, and bearer hashes.
  const ipA = { headers: {}, socket: { remoteAddress: '198.51.100.10' } } as unknown as IncomingMessage
  const ipB = { headers: {}, socket: { remoteAddress: '198.51.100.11' } } as unknown as IncomingMessage
  const bearerA = { headers: { authorization: 'Bearer br_live_token_alpha_1111' }, socket: { remoteAddress: '198.51.100.10' } } as unknown as IncomingMessage
  const bearerB = { headers: { authorization: 'Bearer br_live_token_beta_2222' }, socket: { remoteAddress: '198.51.100.10' } } as unknown as IncomingMessage

  const anon = { ...ANONYMOUS_IDENTITY, via: 'default' as const }
  assert.notEqual(rateLimitKeyFor(ipA, '/auth/login', anon), rateLimitKeyFor(ipB, '/auth/login', anon))
  assert.notEqual(rateLimitKeyFor(ipA, '/auth/login', anon), rateLimitKeyFor(ipA, '/bridges/poll', anon))
  assert.notEqual(rateLimitKeyFor(ipA, '/auth/login', anon), rateLimitKeyFor(ipA, '/relay/reply', anon))
  assert.notEqual(rateLimitKeyFor(ipA, '/auth/login', anon), rateLimitKeyFor(ipA, '/a2a/projects/p-insights', anon))
  assert.notEqual(rateLimitKeyFor(bearerA, '/bridges/poll', anon), rateLimitKeyFor(bearerB, '/bridges/poll', anon))
  assert.equal(
    rateLimitKeyFor(bearerA, '/auth/login', anon),
    rateLimitKeyFor(bearerB, '/auth/login', anon),
    'rotating Authorization headers cannot bypass /auth/login IP rate limits',
  )

  const authed = store.identity({ 'x-user-id': 'user-ada', 'x-tenant-id': 'tenant-acme' })
  assert.equal(rateLimitKeyFor(ipA, '/sessions', authed), 'tenant-acme')

  // Provision a paired Bridge and a Session relay provider before exhausting attacker IP.
  const router = buildRouter()
  const paired = store.createBridge('tenant-acme', { label: 'RateLimit Bridge', host: 'rl.local', offerings: [] }, {
    serverOrigin: 'http://127.0.0.1:8787',
  })

  // Exhaust all 120 mutations/min from attacker IP 198.51.100.10 on /auth/login.
  for (let i = 0; i < 120; i += 1) {
    const attempt = await callFromIp(router, 'POST', '/auth/login', '198.51.100.10', {
      email: 'ada@acme.example',
      password: 'wrong-password-attempt',
      transport: 'bearer',
    })
    assert.equal(attempt.status, 401)
  }
  const lockedAttacker = await callFromIp(router, 'POST', '/auth/login', '198.51.100.10', {
    email: 'ada@acme.example',
    password: 'wrong-password-attempt',
    transport: 'bearer',
  })
  assert.equal(lockedAttacker.status, 429, 'attacker IP is 429-throttled after 120 /auth/login attempts')

  // 1. /bridges/poll (even from the SAME IP, both with bearer and without bearer) is NOT 429-blocked!
  const pollOk = await callFromIp(
    router,
    'POST',
    '/bridges/poll',
    '198.51.100.10',
    { waitMs: 0 },
    { authorization: `Bearer ${paired.secret}` },
  )
  assert.equal(pollOk.status, 200)
  assert.equal(pollOk.json.status, 'idle')

  const pollNoSecret = await callFromIp(router, 'POST', '/bridges/poll', '198.51.100.10', { waitMs: 0 })
  assert.equal(pollNoSecret.status, 403, 'reaches route handler rather than 429')

  // 2. /relay/* (GET /relay/poll and POST /relay/reply, even from the SAME IP) is NOT 429-blocked!
  const relayGet = await callFromIp(router, 'GET', '/relay/poll', '198.51.100.10')
  assert.equal(relayGet.status, 401, 'GET /relay/poll reaches relay auth rather than 429')
  const relayPost = await callFromIp(router, 'POST', '/relay/reply', '198.51.100.10', { entryId: 'e-1', completion: 'hi' })
  assert.equal(relayPost.status, 401, 'POST /relay/reply reaches relay auth rather than 429')

  // 3. /auth/login from a DIFFERENT IP (198.51.100.11) is NOT 429-blocked and signs in cleanly!
  const legitimateLogin = await callFromIp(router, 'POST', '/auth/login', '198.51.100.11', {
    email: 'ada@acme.example',
    password: 'ada-demo-password',
    transport: 'bearer',
  })
  assert.equal(legitimateLogin.status, 200)
  assert.ok(legitimateLogin.json.token)
})

test('A3-1 route half: POST /bridges/:id/invoke enforces bridge-bound context ownership and session Agent/Provider authority', async () => {
  const tenant = `tenant-a31-${randomUUID()}`
  const headers = { 'x-tenant-id': tenant }

  // Create Bridge A with a provisioned MCP offering -> `bridge-context-<bridgeA>-...`
  const bridgeA = await call(
    'POST',
    '/bridges',
    {
      label: 'Bridge A',
      host: 'a.local',
      offerings: [
        {
          offeringId: 'mcp-a',
          family: 'mcp',
          label: 'Bridge A MCP',
          detail: 'stdio',
          scopes: ['*'],
          monotonic: true,
          deliveryMode: 'live',
          descriptor: { family: 'mcp', transport: 'stdio', tools: [{ name: 'ping', description: 'Ping' }] },
        },
      ],
    },
    headers,
  )
  assert.equal(bridgeA.status, 201)
  const bridgeAId = bridgeA.json.bridge.id as string
  const provA = await call(
    'PATCH',
    `/bridges/${bridgeAId}`,
    { provisions: [{ offeringId: 'mcp-a', provisioned: true }], expectedRevision: 0 },
    headers,
  )
  assert.equal(provA.status, 200)
  const bridgeAContextId = provA.json.provisions[0].projectedId as string
  assert.ok(bridgeAContextId.startsWith('bridge-context-'))

  // Create a session in `tenant` and attach Bridge A's projected context AND a Bridge-A-sourced folder context.
  const sessRes = await call('POST', '/sessions', { firstMessage: 'Bridge context boundary' }, headers)
  assert.equal(sessRes.status, 200)
  const sessionId = sessRes.json.id as string
  store.attachContext(sessionId, {
    id: bridgeAContextId,
    type: 'mcp',
    label: 'Bridge A MCP',
    scope: '*',
  })
  store.attachContext(sessionId, {
    id: 'ctx-bridge-a-fs',
    type: 'folder',
    label: 'Bridge A Folder',
    scope: '~/projects',
    source: { id: `bridge:${bridgeAId}`, kind: 'bridge', label: 'Bridge A', bridgeId: bridgeAId },
  })

  // Attempting to invoke `bridge-local` (Bridge B) using Bridge A's `bridge-context-*` MUST 403!
  const crossBridgeMcp = await call(
    'POST',
    '/bridges/bridge-local/invoke',
    {
      sessionId,
      contextId: bridgeAContextId,
      capability: 'fs.read',
      target: '~/projects/TODO.md',
    },
    headers,
  )
  assert.equal(crossBridgeMcp.status, 403)
  assert.equal(crossBridgeMcp.json.error.code, 'forbidden')

  // Attempting to invoke `bridge-local` (Bridge B) using a folder context sourced from Bridge A MUST 403!
  const crossBridgeFs = await call(
    'POST',
    '/bridges/bridge-local/invoke',
    {
      sessionId,
      contextId: 'ctx-bridge-a-fs',
      capability: 'fs.read',
      target: '~/projects/TODO.md',
    },
    headers,
  )
  assert.equal(crossBridgeFs.status, 403)
  assert.equal(crossBridgeFs.json.error.code, 'forbidden')

  // Session Agent/Provider authority check when `commissionId` is omitted:
  const restrictedProvider = await call(
    'POST',
    '/providers',
    {
      label: 'Scoped Provider',
      modelFamily: 'claude',
      effortLevels: [],
      authority: { scopes: ['~/projects/insights-dashboard'], connectors: ['allowed-conn'] },
    },
    headers,
  )
  assert.equal(restrictedProvider.status, 200)
  const restrictedAgent = await call(
    'POST',
    '/agents',
    {
      label: 'Scoped Agent',
      providerId: restrictedProvider.json.id,
      systemPromptId: 'sp-default',
      tools: [],
    },
    headers,
  )
  assert.equal(restrictedAgent.status, 200)

  const scopedSession = await call(
    'POST',
    '/sessions',
    { firstMessage: 'Restricted session', agentId: restrictedAgent.json.id },
    headers,
  )
  assert.equal(scopedSession.status, 200)
  store.attachContext(scopedSession.json.id, {
    id: 'ctx-wide-projects',
    type: 'folder',
    label: 'Wide projects',
    scope: '~/projects',
  })
  store.attachContext(scopedSession.json.id, {
    id: 'blocked-conn',
    type: 'connector',
    label: 'Blocked Connector',
    scope: '*',
  })

  // Allowed scope passes without commissionId:
  const allowedRead = await call(
    'POST',
    '/bridges/bridge-local/invoke',
    {
      sessionId: scopedSession.json.id,
      contextId: 'ctx-wide-projects',
      capability: 'fs.read',
      target: '~/projects/insights-dashboard/src-notes.md',
    },
    headers,
  )
  assert.equal(allowedRead.status, 200)

  // Out-of-authority file scope is rejected 403 even though context scope `~/projects` covers it:
  const blockedRead = await call(
    'POST',
    '/bridges/bridge-local/invoke',
    {
      sessionId: scopedSession.json.id,
      contextId: 'ctx-wide-projects',
      capability: 'fs.read',
      target: '~/projects/TODO.md',
    },
    headers,
  )
  assert.equal(blockedRead.status, 403)
  assert.equal(blockedRead.json.error.code, 'forbidden')

  // Out-of-authority connector is rejected 403 without commissionId:
  const blockedConn = await call(
    'POST',
    '/bridges/bridge-local/invoke',
    {
      sessionId: scopedSession.json.id,
      contextId: 'blocked-conn',
      capability: 'connector.call',
      target: 'list',
    },
    headers,
  )
  assert.equal(blockedConn.status, 403)
  assert.equal(blockedConn.json.error.code, 'forbidden')
})

test('P2-3 & P2-4: keyless tool-activity confirmations succeed on key-required routes and preserve one-time secret ceremony hints', async () => {
  const tenant = `tenant-p23-${randomUUID()}`
  const headers = { 'x-tenant-id': tenant }
  const sessionRes = await call('POST', '/sessions', { firstMessage: 'Consent driver' }, headers)
  assert.equal(sessionRes.status, 200)
  const sessionId = sessionRes.json.id as string

  const proposeAndConfirmKeyless = async (
    tool: string,
    op: { method: 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown },
  ) => {
    const activityId = `tc-${randomUUID()}`
    store.appendMessage(sessionId, {
      id: store.mintMessageId('assistant'),
      role: 'assistant',
      content: `Proposing ${tool}`,
      toolActivities: [
        {
          id: activityId,
          tool,
          connector: 'Workspace API',
          connectorId: 'api',
          kind: 'action',
          status: 'proposed',
          family: op.method === 'DELETE' ? 'danger' : 'action',
          summary: `Proposed ${op.method} ${op.path}`,
          op,
        },
      ],
    })
    // Deliberately omit outer `Idempotency-Key` header!
    return call('POST', `/sessions/${sessionId}/tool-activities/${activityId}`, { decision: 'confirm' }, headers)
  }

  // 1. Keyless confirm of `POST /artifacts/:id/history/:revision/restore` AND `DELETE /artifacts/:id`:
  const createdArtifact = await call(
    'POST',
    '/artifacts',
    { name: 'keyless-restore-delete.md', kind: 'doc', body: 'Initial paragraph.' },
    { ...headers, 'idempotency-key': `create-${randomUUID()}` },
  )
  assert.equal(createdArtifact.status, 201)
  const artifactId = createdArtifact.json.artifact.id as string

  const edited = await call(
    'PATCH',
    `/artifacts/${artifactId}/content`,
    { block: 0, text: 'Edited paragraph.', expectedRevision: 0 },
    headers,
  )
  assert.equal(edited.status, 200)

  const restored = await proposeAndConfirmKeyless('api__post_artifacts_by_id_history_by_revision_restore', {
    method: 'POST',
    path: `/artifacts/${artifactId}/history/0/restore`,
    body: { expectedRevision: 1 },
  })
  assert.equal(restored.status, 200, JSON.stringify(restored.json))
  assert.equal(restored.json.status, 'done')

  const trashed = await call(
    'PATCH',
    `/artifacts/${artifactId}/lifecycle`,
    { state: 'trashed', expectedRevision: 0 },
    headers,
  )
  assert.equal(trashed.status, 200)
  const preview = await call('GET', `/artifacts/${artifactId}/deletion-preview`, undefined, headers)
  assert.equal(preview.status, 200)

  const deleted = await proposeAndConfirmKeyless('api__delete_artifacts_by_id', {
    method: 'DELETE',
    path: `/artifacts/${artifactId}`,
    body: {
      expectedLifecycleRevision: preview.json.lifecycleRevision,
      reviewToken: preview.json.reviewToken,
    },
  })
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json))
  assert.equal(deleted.json.status, 'done')

  // 2. Keyless confirm of `POST /dispatch`:
  const dispatched = await proposeAndConfirmKeyless('api__post_dispatch', {
    method: 'POST',
    path: '/dispatch',
    body: { title: 'Keyless confirmed dispatch', detail: 'Runs cleanly' },
  })
  assert.equal(dispatched.status, 200, JSON.stringify(dispatched.json))
  assert.equal(dispatched.json.status, 'done')

  // 3. P2-4: Confirming a one-time secret creation (`POST /bridges` and Session `POST /providers`)
  // preserves the secretHint + setup ceremony guidance in `doneSummary` without leaking raw secret!
  const bridgeConfirm = await proposeAndConfirmKeyless('api__post_bridges', {
    method: 'POST',
    path: '/bridges',
    body: { label: 'Consent Bridge', host: 'consent.local', offerings: [] },
  })
  assert.equal(bridgeConfirm.status, 200, JSON.stringify(bridgeConfirm.json))
  assert.match(bridgeConfirm.json.summary, /one-time secret minted/i)
  assert.match(bridgeConfirm.json.summary, /br_live_/)
  assert.doesNotMatch(bridgeConfirm.json.summary, /br_live_[A-Za-z0-9_-]{16,}/, 'raw secret value is never persisted in transcript summary')

  const sessionProviderConfirm = await proposeAndConfirmKeyless('api__post_providers', {
    method: 'POST',
    path: '/providers',
    body: { label: 'Consent Relay', modelFamily: 'claude', effortLevels: [], kind: 'session' },
  })
  assert.equal(sessionProviderConfirm.status, 200, JSON.stringify(sessionProviderConfirm.json))
  assert.match(sessionProviderConfirm.json.summary, /one-time secret minted for provider-new-.*\([A-Za-z0-9_-]{4}\)/i)
  assert.doesNotMatch(sessionProviderConfirm.json.summary, /rv_live_[A-Za-z0-9_-]{16,}/, 'raw relay secret is never persisted in transcript summary')
})

test('P2-3, P2-4, MCP-1 & SOCIAL-10: cross-door MCP key parity, intrinsic permission fencing, subscribe validation, and stateless share-link route', async (t) => {
  const router = buildRouter()
  const catalog = catalogOf(router)

  // P2-3: Every unconditionally key-required product/MCP route is flagged by requiresIdempotencyKey.
  const tools = mcpToolRoutes(router)
  for (const requiredKeyRoute of [
    'POST /agent-requests',
    'POST /artifacts',
    'POST /artifacts/:id/history/:revision/restore',
    'DELETE /artifacts/:id',
    'POST /projects/:id/task-drafts',
  ]) {
    const op = tools.find((entry) => `${entry.method} ${entry.pattern}` === requiredKeyRoute)
    assert.ok(op, `${requiredKeyRoute} is in MCP tool catalog`)
    assert.equal(requiresIdempotencyKey(op), true, `${requiredKeyRoute} requires idempotencyKey`)
  }

  // P2-4: `*/mcp-permission` routes are fenced `session: 'intrinsic'` (not model-callable in-session tools).
  const derived = deriveApiTools(catalog)
  for (const permRoute of [
    'GET /schedules/:id/mcp-permission',
    'POST /schedules/:id/mcp-permission',
    'GET /commissions/:id/mcp-permission',
    'POST /commissions/:id/mcp-permission',
  ]) {
    const op = catalog.find((entry) => `${entry.method} ${entry.pattern}` === permRoute)
    assert.ok(op, `${permRoute} exists in catalog`)
    assert.equal(op.access.kind, 'product')
    if (op.access.kind === 'product') {
      assert.equal(op.access.session, 'intrinsic')
    }
    assert.equal([...derived.byName.values()].some((entry) => `${entry.method} ${entry.pattern}` === permRoute), false)
  }

  // MCP-1: serverInfo.name === 'agent-commons' and resources/subscribe validates readable URIs.
  const init = await call('POST', '/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'wave2', version: '1.0' } },
  })
  assert.equal(init.status, 200)
  assert.equal(init.json.result.serverInfo.name, 'agent-commons')
  const mcpSessionId = init.headers['mcp-session-id'] as string
  assert.ok(mcpSessionId)

  const validSub = await call(
    'POST',
    '/mcp',
    { jsonrpc: '2.0', id: 2, method: 'resources/subscribe', params: { uri: 'workspace://sessions/s-1' } },
    { 'mcp-session-id': mcpSessionId },
  )
  assert.deepEqual(validSub.json.result, {})

  for (const invalidUri of [
    'workspace://does-not-exist',
    'workspace://events',
    'workspace://social/shared-link',
    'workspace://sessions?foo=bar',
  ]) {
    const badSub = await call(
      'POST',
      '/mcp',
      { jsonrpc: '2.0', id: 3, method: 'resources/subscribe', params: { uri: invalidUri } },
      { 'mcp-session-id': mcpSessionId },
    )
    assert.equal(badSub.json.error?.code, -32602, `URI ${invalidUri} must fail with -32602`)
  }

  // SOCIAL-10: Stateless `GET /social/shared-link` works anonymously through AUTH_GATE=require.
  const prevGate = process.env.AUTH_GATE
  process.env.AUTH_GATE = 'require'
  const storeWithLink = store as unknown as { anonymousSharedLinkView?: (token: string) => unknown }
  const prevHook = storeWithLink.anonymousSharedLinkView
  t.after(() => {
    if (prevGate === undefined) delete process.env.AUTH_GATE
    else process.env.AUTH_GATE = prevGate
    if (prevHook === undefined) delete storeWithLink.anonymousSharedLinkView
    else storeWithLink.anonymousSharedLinkView = prevHook
  })

  const sharedLinkOp = catalog.find((op) => op.method === 'GET' && op.pattern === '/social/shared-link')
  assert.ok(sharedLinkOp)
  assert.deepEqual(sharedLinkOp.access, {
    kind: 'form',
    reason: 'stateless anonymous share-link capability preview',
  })

  // Missing / malformed tokens -> 400 bad_request
  assert.equal((await call('GET', '/social/shared-link')).status, 400)
  assert.equal((await call('GET', '/social/shared-link', undefined, { 'x-share-link-token': 'bad_prefix' })).status, 400)
  assert.equal((await call('GET', '/social/shared-link', undefined, { 'x-share-link-token': 'sl_' })).status, 400)
  assert.equal((await call('GET', '/social/shared-link', undefined, { 'x-share-link-token': `sl_${'a'.repeat(126)}` })).status, 400)

  // Valid token shape when unknown / unshared -> 404 not_found
  storeWithLink.anonymousSharedLinkView = () => undefined
  const unhooked = await call('GET', '/social/shared-link', undefined, { 'x-share-link-token': 'sl_valid_preview_token' })
  assert.equal(unhooked.status, 404)

  // Valid token when store hook resolves a preview -> 200 JSON with Cache-Control: no-store
  storeWithLink.anonymousSharedLinkView = (token: string) =>
    token === 'sl_live_artifact_preview'
      ? { subject: { kind: 'artifact', id: 'a1' }, tier: 'view', title: 'Launch Plan' }
      : undefined
  const missed = await call('GET', '/social/shared-link', undefined, { 'x-share-link-token': 'sl_unknown_token' })
  assert.equal(missed.status, 404)

  const hit = await call('GET', '/social/shared-link', undefined, { 'x-share-link-token': 'sl_live_artifact_preview' })
  assert.equal(hit.status, 200)
  assert.equal(hit.headers['cache-control'], 'no-store')
  assert.deepEqual(hit.json, { subject: { kind: 'artifact', id: 'a1' }, tier: 'view', title: 'Launch Plan' })

  // End-to-end: a real base64url link token minted by store.createGrant (no `sl_` prefix) passes route validation and resolves.
  storeWithLink.anonymousSharedLinkView = prevHook
  const realGrant = store.createGrant(
    {
      subject: { kind: 'project', id: 'p-insights' },
      audience: { kind: 'link', token: '' },
      tier: 'view',
    },
    'tenant-acme',
  )
  assert.ok(realGrant && typeof realGrant === 'object' && realGrant.audience.kind === 'link')
  try {
    const realHit = await call('GET', '/social/shared-link', undefined, {
      'x-share-link-token': realGrant.audience.token,
    })
    assert.equal(realHit.status, 200)
    assert.equal(realHit.headers['cache-control'], 'no-store')
    assert.equal(realHit.json.subject.id, 'p-insights')
    assert.equal(realHit.json.tier, 'view')
  } finally {
    store.revokeGrant(realGrant.id, 'tenant-acme')
  }
})
