/** The MCP door's protocol behavior (server/mcp.ts, access-parity INV-11):
 *  `POST /mcp` speaks stateless Streamable-HTTP JSON-RPC — initialize / ping /
 *  tools/list / tools/call — and every tool is one HTTP operation dispatched
 *  back through the real router. Parity itself (route↔tool bijection, the
 *  shared auth wall, tenancy) is locked by server/mcp-parity.test.ts; this
 *  suite locks the endpoint's own protocol contract. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call, callRaw } from './testkit/http.ts'
import { MCP_PROTOCOL_VERSION, toolNameFor } from './mcp.ts'
import { store } from './store/index.ts'
import { SEARCH_HIT_TYPES } from '../contract/search.ts'

let seq = 0
const rpc = async (method: string, params?: unknown, headers?: Record<string, string>) =>
  await call('POST', '/mcp', { jsonrpc: '2.0', id: ++seq, method, ...(params === undefined ? {} : { params }) }, headers)

/** Call a tool and parse the `{status, body}` envelope out of the result text. */
const toolCall = async (name: string, args?: Record<string, unknown>, headers?: Record<string, string>) => {
  const r = await rpc('tools/call', { name, arguments: args ?? {} }, headers)
  assert.equal(r.status, 200, `tools/call ${name} answers 200 at the JSON-RPC layer`)
  if (r.json.error) return { rpcError: r.json.error }
  const result = r.json.result
  const text = result.content?.[0]?.text
  return { isError: result.isError === true, ...(JSON.parse(text) as { status: number; body: any }) }
}

test('hosted initialize: protocol version, tools capability, and instructions that teach the auth flow', async () => {
  const previous = process.env.AUTH_GATE
  process.env.AUTH_GATE = 'require'
  try {
    const r = await rpc('initialize', { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 't', version: '0' } })
    assert.equal(r.status, 200)
    const result = r.json.result
    assert.equal(result.protocolVersion, MCP_PROTOCOL_VERSION)
    assert.equal(result.serverInfo.name, 'agent-commons')
    assert.ok(result.capabilities.tools, 'tools are the advertised capability')
    assert.match(result.instructions, /post_auth_login/, 'the instructions teach signing in through the same front door')
    assert.match(result.instructions, /Bearer/, '…and presenting the credential as a bearer header')
  } finally {
    if (previous === undefined) delete process.env.AUTH_GATE
    else process.env.AUTH_GATE = previous
  }
})

test('notifications are accepted with 202 and no body', async () => {
  const r = await call('POST', '/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' })
  assert.equal(r.status, 202)
  assert.equal(r.json, undefined)
})

test('ping answers an empty result; unknown methods answer -32601; non-JSON-RPC bodies answer -32600', async () => {
  const ping = await rpc('ping')
  assert.deepEqual(ping.json.result, {})
  const unknown = await rpc('no/such-method')
  assert.equal(unknown.json.error.code, -32601)
  const invalid = await call('POST', '/mcp', { hello: 'world' })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.json.error.code, -32600)
})

test('tools/list: generated from the route table, with path params as required string inputs', async () => {
  const r = await rpc('tools/list')
  const tools: any[] = r.json.result.tools
  assert.ok(tools.length > 100, `the whole API surface is exposed (${tools.length} tools)`)
  const byName = new Map(tools.map((t) => [t.name, t]))
  assert.ok(byName.has('get_capabilities'))
  assert.ok(byName.has('post_sessions'))
  const search = byName.get('get_search')
  assert.deepEqual(search.inputSchema.properties.query.properties.type.enum, [...SEARCH_HIT_TYPES])
  assert.equal(search.inputSchema.properties.query.properties.offset.type, 'string')
  assert.equal(search.inputSchema.properties.query.additionalProperties, false)
  const bySession = byName.get('get_sessions_by_id')
  assert.ok(bySession, 'a :id route becomes a by_id tool')
  assert.deepEqual(bySession.inputSchema.required, ['id'])
  assert.equal(bySession.inputSchema.properties.id.type, 'string')
  assert.ok(!byName.has('get_events'), 'the endless SSE stream is a route-declared transport form')
  assert.ok(!byName.has('post_mcp'), 'the endpoint does not expose itself')
})

test('generated MCP search tool executes category paging through the same route', async () => {
  const tenant = `tenant-mcp-search-page-${++seq}`
  const needle = `mcppage-${seq}`
  for (let i = 0; i < 23; i += 1) {
    store.createAgent({ label: `Agent ${needle} ${i}`, systemPrompt: 'x', tools: [], instructions: '' }, tenant)
  }
  const result = await toolCall('get_search', { query: { q: needle, type: 'agent', offset: '20' } }, { 'x-tenant-id': tenant })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.page, { type: 'agent', offset: 20 })
  assert.equal(result.body.groups[0].total, 23)
  assert.equal(result.body.groups[0].hits.length, 3)
})

test('served-folder MCP advertises and executes explicit recursive scope through the route', async () => {
  const listed = await rpc('tools/list')
  const tool = listed.json.result.tools.find((entry: any) => entry.name === 'get_fs_folder_snapshot')
  assert.deepEqual(tool.inputSchema.properties.query.properties.scope.enum, ['flat', 'recursive'])
  const recursive = await toolCall('get_fs_folder_snapshot', { query: { source: 'cloud', path: 'insights-dashboard', scope: 'recursive' } })
  assert.equal(recursive.status, 200)
  assert.equal(recursive.body.version, 2)
  assert.equal(recursive.body.scope, 'recursive')
  assert.ok(recursive.body.files.some((file: any) => file.name === 'docs/readme.md'))
  const flat = await toolCall('get_fs_folder_snapshot', { query: { source: 'cloud', path: 'insights-dashboard' } })
  assert.equal(flat.status, 200)
  assert.equal(flat.body.version, 1)
  assert.equal(flat.body.files.some((file: any) => file.name.includes('/')), false)
})

test('tools/call: mutation retry identities are bounded and invalid values fail at the MCP protocol door', async () => {
  const listed = await rpc('tools/list')
  const edit = listed.json.result.tools.find((tool: any) => tool.name === 'patch_artifacts_by_id_content')
  assert.equal(edit.inputSchema.properties.idempotencyKey.type, 'string')
  const create = listed.json.result.tools.find((tool: any) => tool.name === 'post_artifacts')
  assert.ok(create.inputSchema.required.includes('idempotencyKey'), 'intrinsic Artifact creation advertises its mandatory logical identity')
  assert.equal(create.annotations.idempotentHint, true, 'its mandatory stable key makes exact retries safe')
  const deletion = listed.json.result.tools.find((tool: any) => tool.name === 'delete_artifacts_by_id')
  assert.ok(deletion.inputSchema.required.includes('idempotencyKey'), 'permanent deletion advertises its durable receipt key')
  const missingDeletionKey = await rpc('tools/call', {
    name: 'delete_artifacts_by_id', arguments: { id: 'missing', body: { expectedLifecycleRevision: 1, reviewToken: 'a'.repeat(64) } },
  })
  assert.equal(missingDeletionKey.json.error.code, -32602)
  const missingCreateKey = await rpc('tools/call', {
    name: 'post_artifacts',
    arguments: { body: { name: 'missing-key.md', kind: 'doc', body: 'Must not create.' } },
  })
  assert.equal(missingCreateKey.json.error.code, -32602)
  const missingRestoreKey = await rpc('tools/call', {
    name: 'post_artifacts_by_id_history_by_revision_restore',
    arguments: { id: 'missing', revision: '0', body: { expectedRevision: 0 } },
  })
  assert.equal(missingRestoreKey.json.error.code, -32602, 'owner history restore advertises and enforces its durable receipt key')
  const agentRequestTool = listed.json.result.tools.find((tool: any) => tool.name === 'post_agent_requests')
  assert.ok(agentRequestTool.inputSchema.required.includes('idempotencyKey'), 'Agent request creation advertises its mandatory logical identity')
  assert.equal(agentRequestTool.annotations.idempotentHint, true)
  const missingAgentRequestKey = await rpc('tools/call', {
    name: 'post_agent_requests',
    arguments: { body: { fromAgentId: 'a1', toAgentId: 'a2', task: 'missing key' } },
  })
  assert.equal(missingAgentRequestKey.json.error.code, -32602, 'Agent request creation enforces its mandatory key at the MCP protocol door')
  const invalidType = await rpc('tools/call', {
    name: 'patch_artifacts_by_id_content',
    arguments: { id: 'missing', body: {}, idempotencyKey: 7 },
  })
  assert.equal(invalidType.json.error.code, -32602)
  const blank = await rpc('tools/call', {
    name: 'patch_artifacts_by_id_content',
    arguments: { id: 'missing', body: {}, idempotencyKey: '   ' },
  })
  assert.equal(blank.json.error.code, -32602)
  const oversized = await rpc('tools/call', {
    name: 'patch_artifacts_by_id_content',
    arguments: { id: 'missing', body: {}, idempotencyKey: 'x'.repeat(201) },
  })
  assert.equal(oversized.json.error.code, -32602)
})

test('tool annotations derive mechanically from the operation shape (read-only / destructive / closed-world)', async () => {
  const r = await rpc('tools/list')
  const byName = new Map<string, any>(r.json.result.tools.map((t: any) => [t.name, t]))
  const read = byName.get('get_usage').annotations
  assert.equal(read.readOnlyHint, true)
  assert.equal(read.destructiveHint, false)
  const del = byName.get('delete_sessions_by_id').annotations
  assert.equal(del.readOnlyHint, false)
  assert.equal(del.destructiveHint, true)
  assert.equal(del.idempotentHint, true)
  const post = byName.get('post_sessions').annotations
  assert.equal(post.destructiveHint, false, 'a create is not destructive (the MCP default would say it is)')
  assert.equal(post.idempotentHint, false)
  for (const t of r.json.result.tools) {
    assert.equal(t.annotations.openWorldHint, false, `${t.name}: every tool acts on this workspace only`)
    assert.equal(t.annotations.readOnlyHint, t.name.startsWith('get_'), `${t.name}: readOnly ⇔ GET, mechanically`)
  }
})

test('the CORE toolset: ?toolset=core narrows the LIST, never the callable surface (presentation, not policy)', async () => {
  const { MCP_CORE_TOOLS } = await import('./mcp.ts')
  const full = await rpc('tools/list')
  const fullNames = new Set<string>(full.json.result.tools.map((t: any) => t.name))
  for (const name of MCP_CORE_TOOLS) {
    assert.ok(fullNames.has(name), `core name '${name}' exists in the generated catalog (no hand-invented tools)`)
  }
  const core = await call('POST', '/mcp?toolset=core', { jsonrpc: '2.0', id: ++seq, method: 'tools/list' })
  const coreNames = core.json.result.tools.map((t: any) => t.name).sort()
  assert.deepEqual(coreNames, [...MCP_CORE_TOOLS].sort(), 'the core list is exactly the curated subset')
  assert.ok(coreNames.length < 30, `the core surface stays small (${coreNames.length} tools)`)
  // Capability parity: a NON-core tool still calls fine through the core URL.
  assert.ok(!MCP_CORE_TOOLS.includes('get_audit'))
  const r = await call('POST', '/mcp?toolset=core', {
    jsonrpc: '2.0',
    id: ++seq,
    method: 'tools/call',
    params: { name: 'get_audit', arguments: {} },
  })
  const out = JSON.parse(r.json.result.content[0].text)
  assert.equal(out.status, 200, 'tools/call ignores the toolset — the wall is auth, not the list')
})

test('curated body examples: every key is a real mutation route, the spine is covered, and each example passes its own route\'s validation', async () => {
  const { API_BODY_EXAMPLES } = await import('./apiSurface.ts')
  const { buildRouter } = await import('./routes/index.ts')
  const { catalogOf } = await import('./apiSurface.ts')
  const routes = new Map(catalogOf(buildRouter()).map((op) => [`${op.method} ${op.pattern}`, op]))
  for (const key of API_BODY_EXAMPLES.keys()) {
    const op = routes.get(key)
    assert.ok(op, `example key names a real route: ${key}`)
    assert.notEqual(op!.method, 'GET', `examples are for mutations only: ${key}`)
  }
  // The conversational spine is self-describing.
  for (const key of ['POST /sessions', 'POST /sessions/:id/messages', 'PATCH /sessions/:id']) {
    assert.ok(API_BODY_EXAMPLES.has(key), `${key} carries an example`)
  }
  // …and each example rides the tool schema.
  const list = await rpc('tools/list')
  const byName = new Map<string, any>(list.json.result.tools.map((t: any) => [t.name, t]))
  for (const [key, example] of API_BODY_EXAMPLES) {
    const op = routes.get(key)!
    const def = byName.get(op.name)
    if (def) assert.deepEqual(def.inputSchema.properties.body.examples, [example], `${op.name} surfaces its example`)
  }

  // Each example must be accepted on its route's SUCCESS path — real ids, a real
  // credential, expecting 2xx. (An earlier form asserted only `not 400` against
  // placeholder ids, which a 401/404 short-circuit satisfies for ANY body — a
  // drifted example would have kept passing. This form fails on drift.)
  const seam = { 'x-user-id': 'user-ada', 'x-tenant-id': 'tenant-acme' }
  const ex = (key: string) => ({ body: API_BODY_EXAMPLES.get(key)! }) as Record<string, unknown>

  // The uniform-refusal exception: the login example deliberately carries a
  // placeholder password ('…' — an example must not teach a real credential),
  // so its success is the route CONSUMING the shape and answering the single
  // uniform 401 (never a 400/500 — shape trouble would surface as either).
  const login = await toolCall('post_auth_login', ex('POST /auth/login'))
  assert.equal(login.status, 401, 'the login example reaches credential verification (shape accepted)')

  // A real bearer session for the session-verified mint.
  const signIn = await toolCall('post_auth_login', {
    body: { email: 'ada@acme.example', password: 'ada-demo-password', transport: 'bearer' },
  })
  const auth = { authorization: `Bearer ${signIn.body.token}` }
  assert.equal((await toolCall('post_auth_token', ex('POST /auth/token'), auth)).status, 200, 'POST /auth/token example mints')

  const created = await toolCall('post_sessions', ex('POST /sessions'), seam)
  assert.equal(created.status, 200, 'POST /sessions example creates')
  const sid = created.body.id
  const localConnectionId = 'LOCAL_0123456789ABCDEF0123456789ABCDEF'
  const localFolderId = `ui-host::${localConnectionId}`
  assert.equal((await toolCall('patch_sessions_by_id_context_state', {
    id: sid,
    body: {
      operations: [{ action: 'attach', context: {
        id: localFolderId, type: 'folder', label: 'Local notes', scope: localConnectionId,
        source: { id: 'ui-host', kind: 'ui-host', label: 'This computer' },
      } }],
      workspace: { workspaces: [{ id: 'w', label: 'Workspace', artifacts: [], folders: [{ id: localFolderId, label: 'Local notes' }] }], repos: [], connectors: [], attachments: [] },
    },
  }, seam)).status, 200, 'a local-folder refresh example has an existing attached target')
  assert.equal((await toolCall('post_sessions_by_id_local_folders_by_folder_id_refresh', {
    id: sid, folderId: localFolderId, ...ex('POST /sessions/:id/local-folders/:folderId/refresh'),
  }, seam)).status, 200, 'local-folder refresh accepts its frozen empty-capture example')
  const gitConnectionId = 'GIT_0123456789ABCDEF0123456789ABCDEF'
  const gitFolderId = `ui-host::${gitConnectionId}`
  assert.equal((await toolCall('patch_sessions_by_id_context_state', {
    id: sid,
    body: {
      operations: [{ action: 'attach', context: {
        id: gitFolderId, type: 'folder', label: 'Local Git', scope: gitConnectionId,
        source: { id: 'ui-host', kind: 'ui-host', label: 'This computer' },
      } }],
      workspace: { workspaces: [{ id: 'w', label: 'Workspace', artifacts: [], folders: [
        { id: localFolderId, label: 'Local notes' }, { id: gitFolderId, label: 'Local Git' },
      ] }], repos: [], connectors: [], attachments: [] },
    },
  }, seam)).status, 200, 'a Git refresh example has an existing attached target')
  assert.equal((await toolCall('post_sessions_by_id_workspace_folders_by_folder_id_local_git_refresh', {
    id: sid, folderId: gitFolderId, ...ex('POST /sessions/:id/workspace/folders/:folderId/local-git-refresh'),
  }, seam)).status, 200, 'Local Git refresh accepts its bounded saved-capture example')
  assert.equal(
    (await toolCall('post_sessions_by_id_messages', { id: sid, ...ex('POST /sessions/:id/messages') }, seam)).status,
    200,
    'POST /sessions/:id/messages example sends',
  )
  assert.equal(
    (await toolCall('patch_sessions_by_id', { id: sid, ...ex('PATCH /sessions/:id') }, seam)).status,
    200,
    'PATCH /sessions/:id example applies',
  )
  assert.equal(
    (await toolCall('patch_sessions_by_id_context_state', { id: sid, ...ex('PATCH /sessions/:id/context-state') }, seam)).status,
    200,
    'PATCH /sessions/:id/context-state example applies atomically',
  )

  // Contexts setup is viewer-owned, so provision this tenant's fixture instead
  // of borrowing a globally seeded row (which would mask a tenant leak).
  const ctxId = `mcp-example-${Date.now().toString(36)}`
  assert.equal(
    (await toolCall('post_saved_contexts', {
      body: {
        context: {
          id: ctxId,
          label: 'MCP example connector',
          kind: 'connector',
          status: 'needs-auth',
          detail: 'Tenant-owned route-example fixture',
          lastUsedAt: null,
          sessions: 0,
        },
      },
    }, seam)).status,
    200,
    'the mutation fixture is created inside the same tenant wall',
  )
  assert.equal(
    (await toolCall('patch_saved_contexts_by_id', { id: ctxId, ...ex('PATCH /saved-contexts/:id') }, seam)).status,
    200,
    'PATCH /saved-contexts/:id example applies',
  )
  const deleteCtxId = `${ctxId}-delete`
  assert.equal(
    (await toolCall('post_saved_contexts', {
      body: {
        context: {
          id: deleteCtxId,
          label: 'MCP delete example connector',
          kind: 'connector',
          status: 'needs-auth',
          detail: 'Revision-zero deletion fixture',
          lastUsedAt: null,
          sessions: 0,
        },
      },
    }, seam)).status,
    200,
    'the delete example gets its own revision-zero fixture',
  )
  assert.equal(
    (await toolCall('delete_saved_contexts_by_id', { id: deleteCtxId, ...ex('DELETE /saved-contexts/:id') }, seam)).status,
    200,
    'DELETE /saved-contexts/:id example applies',
  )

  const newSchedule = await toolCall('post_schedules', ex('POST /schedules'), seam)
  assert.equal(newSchedule.status, 200, 'POST /schedules example creates')
  assert.equal(
    (await toolCall('patch_schedules_by_id', { id: newSchedule.body.id, ...ex('PATCH /schedules/:id') }, seam)).status,
    200,
    'PATCH /schedules/:id example applies',
  )
  const deleteSchedule = await toolCall('post_schedules', ex('POST /schedules'), seam)
  assert.equal(deleteSchedule.status, 200, 'the routine delete example gets its own revision-zero fixture')
  assert.equal(
    (await toolCall('delete_schedules_by_id', { id: deleteSchedule.body.id, ...ex('DELETE /schedules/:id') }, seam)).status,
    200,
    'DELETE /schedules/:id example applies',
  )
  const artifactExample = await toolCall('post_artifacts', {
      ...ex('POST /artifacts'),
      idempotencyKey: `mcp-direct-artifact-example-${Date.now()}`,
    }, seam)
  assert.equal(artifactExample.status, 201, 'POST /artifacts example creates under its required logical identity')
  const historyExample = await toolCall('post_artifacts', {
    ...ex('POST /artifacts'), idempotencyKey: `mcp-history-artifact-example-${Date.now()}`,
  }, seam)
  assert.equal(historyExample.status, 201, 'history test Artifact is created through the real tool route')
  const historyArtifactId = historyExample.body.artifact.id
  assert.equal((await toolCall('patch_artifacts_by_id_content', {
    id: historyArtifactId,
    body: { block: 0, text: 'MCP history example edit.', expectedRevision: 0 },
  }, seam)).status, 200, 'the owner edit creates a retained baseline and version')
  const historyRestore = await toolCall('post_artifacts_by_id_history_by_revision_restore', {
    id: historyArtifactId, revision: '0',
    ...ex('POST /artifacts/:id/history/:revision/restore'),
    idempotencyKey: `mcp-history-restore-${Date.now()}`,
  }, seam)
  assert.equal(historyRestore.status, 200, 'owner restore is reachable through generated MCP tools')
  assert.equal(historyRestore.body.version.reason, 'restore')
  assert.equal(
    (await toolCall('patch_artifacts_by_id_lifecycle', {
      id: artifactExample.body.artifact.id,
      ...ex('PATCH /artifacts/:id/lifecycle'),
    }, seam)).status,
    200,
    'PATCH /artifacts/:id/lifecycle example moves the created row to Trash',
  )
  assert.equal(
    (await toolCall('patch_artifacts_by_id_content', { id: 'a1', ...ex('PATCH /artifacts/:id/content') }, seam)).status,
    200,
    'PATCH /artifacts/:id/content example applies',
  )
  assert.equal((await toolCall('post_notifications_read', ex('POST /notifications/read'), seam)).status, 200, 'POST /notifications/read example applies')

  // The coverage ratchet: a NEW example key must be added to the success-path
  // drive above — this count pins the two lists together.
  assert.equal(API_BODY_EXAMPLES.size, 18, 'every example key is driven through its success path above (update both together)')
})

test('a malformed schedule seed is refused with a descriptive 400, not a crash (INV-9 — the shape the examples teach is guarded)', async () => {
  const seam = { 'x-user-id': 'user-ada', 'x-tenant-id': 'tenant-acme' }
  const bad = await toolCall('post_schedules', { body: { seed: { name: 42 } } }, seam)
  assert.equal(bad.status, 400, 'a drifted seed meets a refusal, never a 500')
  assert.match(JSON.stringify(bad.body), /seed needs/i)
})

test('tools/call: a create → read round-trip through the real routes', async () => {
  const created = await toolCall('post_sessions', { body: { firstMessage: 'Born over MCP' } })
  assert.equal(created.isError, false)
  assert.equal(created.status, 200)
  assert.ok(created.body.id, 'the created Session comes back through the tool envelope')
  const read = await toolCall('get_sessions_by_id', { id: created.body.id })
  assert.equal(read.status, 200)
  assert.equal(read.body.id, created.body.id)
  const list = await toolCall('get_sessions', { query: { limit: 1 } })
  assert.equal(list.status, 200)
  assert.ok(Array.isArray(list.body.items), 'query params flow through (paginated shape)')
})

test('tools/call: a non-2xx inner response is isError with the same error envelope', async () => {
  const r = await toolCall('get_sessions_by_id', { id: 'no-such-session' })
  assert.equal(r.isError, true)
  assert.equal(r.status, 404)
  assert.equal(r.body.error.code, 'not_found', 'the HTTP error envelope is preserved verbatim')
})

test('tools/call: release profiles fail closed for contribution review, delegation, and effects', async () => {
  const routes = [
    { method: 'POST', path: '/projects/:id/contributions/:cid/review' },
    { method: 'POST', path: '/projects/:id/contributions/:cid/delegated/:did' },
    { method: 'POST', path: '/projects/:id/contributions/:cid/effects' },
  ] as const
  const catalog = await rpc('tools/list')
  assert.equal(catalog.status, 200)
  const toolNames = new Set<string>(catalog.json.result.tools.map((tool: any) => tool.name))
  const names = routes.map(({ method, path }) => toolNameFor(method, path))
  for (const name of names) assert.ok(toolNames.has(name), `actual MCP catalog contains ${name}`)

  const previousProfile = process.env.DEPLOYMENT_PROFILE
  const owner = 'tenant-mcp-contribution-owner'
  const contributor = 'tenant-mcp-contribution-author'
  let serial = 0
  const makeProject = () => {
    const id = `p-mcp-contribution-runtime-${++serial}`
    store.applyRelationOp({ kind: 'create-project', projectId: id, projectName: id, projectDescription: '' }, owner)
    store.applyRelationOp({ kind: 'share-project', projectId: id, projectName: id, shared: true }, owner)
    return id
  }
  const open = (projectId: string) => {
    const row = store.openContribution(projectId, { title: `MCP runtime ${serial}` }, contributor, undefined)
    assert.equal(typeof row, 'object')
    return row.id
  }

  try {
    delete process.env.DEPLOYMENT_PROFILE
    for (const profile of ['desktop', 'web'] as const) {
      delete process.env.DEPLOYMENT_PROFILE
      const projectId = makeProject()
      const reviewCid = open(projectId)
      assert.equal(typeof store.crystallizeContribution(projectId, reviewCid, {
        entries: [{ kind: 'note', target: `mcp-${profile}`, after: 'release review target' }],
      }, contributor, undefined), 'object')

      const delegate = store.createAgent({ label: `MCP runtime delegate ${profile}`, providerId: 'provider-claude', tools: [] } as any, owner)
      const delegation = store.createDelegation(projectId, {
        agentId: delegate.id,
        actKind: 'approve-envelope',
        policy: 'Approve the proposed monotonic envelope.',
        mode: 'decide',
      }, owner)
      assert.equal(typeof delegation, 'object')
      const delegatedCid = open(projectId)
      assert.equal(typeof store.proposeEnvelope(projectId, delegatedCid, {
        lines: [{ type: 'connector.read', target: `mcp:${profile}`, harness: 'dry-run' }],
      }, contributor, undefined), 'object')

      const effectCid = open(projectId)
      const effectProposal = store.proposeEnvelope(projectId, effectCid, {
        lines: [{ type: 'connector.write', target: `mcp:${profile}`, harness: 'draft-escrow' }],
      }, contributor, undefined)
      assert.equal(typeof effectProposal, 'object')
      const effectApproval = store.approveEnvelope(projectId, effectCid, owner, undefined)
      assert.equal(typeof effectApproval, 'object')
      const lineId = effectApproval.envelope.lines[0].id

      process.env.DEPLOYMENT_PROFILE = profile
      const before = store.listContributions(projectId, owner)
      const emitted: string[] = []
      const off = store.subscribe((event) => {
        if (event.type === 'contribution.changed' && event.projectId === projectId) emitted.push(event.type)
      })
      try {
        const headers = { 'x-tenant-id': contributor }
        const results = [
          await toolCall(names[0], { id: projectId, cid: reviewCid, body: { expectedVersion: 1 } }, headers),
          await toolCall(names[1], { id: projectId, cid: delegatedCid, did: delegation.id }, headers),
          await toolCall(names[2], { id: projectId, cid: effectCid, body: { lineId } }, headers),
        ]
        for (const result of results) {
          assert.equal(result.isError, true)
          assert.equal(result.status, 409)
          assert.equal(result.body.error.code, 'capability_unavailable')
        }
        assert.deepEqual(store.listContributions(projectId, owner), before, `${profile}: no Contribution state changed`)
        assert.deepEqual(emitted, [], `${profile}: refusals emit no Contribution changes`)
      } finally {
        off()
      }
    }
  } finally {
    if (previousProfile === undefined) delete process.env.DEPLOYMENT_PROFILE
    else process.env.DEPLOYMENT_PROFILE = previousProfile
  }
})

test('tools/call: unknown tools and missing path params are JSON-RPC -32602', async () => {
  const unknown = await toolCall('no_such_tool')
  assert.equal(unknown.rpcError?.code, -32602)
  const missing = await rpc('tools/call', { name: 'get_sessions_by_id', arguments: {} })
  assert.equal(missing.json.error.code, -32602)
  assert.match(missing.json.error.message, /path parameter/)
})

test('tools/call: served image bytes ride as first-class MCP image content (no UTF-8 mangling)', async () => {
  const r = await rpc('tools/call', { name: 'get_fs_content', arguments: { query: { source: 'cloud', path: 'mockup.svg' } } })
  const item = r.json.result.content[0]
  assert.equal(item.type, 'image', 'binary responses become image content, not mangled text')
  assert.match(item.mimeType, /^image\//)
  const decoded = Buffer.from(item.data, 'base64').toString('utf8')
  assert.match(decoded, /<svg/, 'the bytes round-trip exactly')
})

test('GET and DELETE without a session are refused honestly (400 absent, 404 unknown)', async () => {
  for (const method of ['GET', 'DELETE']) {
    const absent = await callRaw(method, '/mcp')
    assert.equal(absent.status, 400, `${method} /mcp without Mcp-Session-Id`)
  }
  const del = await callRaw('DELETE', '/mcp', undefined, { 'mcp-session-id': 'no-such-session' })
  assert.equal(del.status, 404, 'an unknown session id is an honest 404')
})

test('DELETE /mcp, resources/unsubscribe, and session ownership fail closed under AUTH_GATE and across tenants', async () => {
  const prevGate = process.env.AUTH_GATE
  const prevRate = process.env.RATE_LIMIT_PER_MIN
  process.env.AUTH_GATE = 'require'
  try {
    const ada = { 'x-user-id': 'user-ada', 'x-tenant-id': 'tenant-acme' }
    const grace = { 'x-user-id': 'user-grace', 'x-tenant-id': 'tenant-beta' }
    const init = await rpc('initialize', { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 't', version: '0' } }, ada)
    const sid = init.headers['mcp-session-id'] as string
    assert.ok(sid)

    const sub = await rpc('resources/subscribe', { uri: 'workspace://sessions' }, ada)
    assert.equal(sub.json.error?.code, -32600, 'missing Mcp-Session-Id refused')
    const subOk = await rpc('resources/subscribe', { uri: 'workspace://sessions' }, { ...ada, 'mcp-session-id': sid })
    assert.deepEqual(subOk.json.result, {})
    const subStream = await rpc('resources/subscribe', { uri: 'workspace://events' }, { ...ada, 'mcp-session-id': sid })
    assert.equal(subStream.json.error?.code, -32602, 'stream paths cannot be subscribed as resources')
    const subUnknown = await rpc('resources/subscribe', { uri: 'workspace://no-such-resource' }, { ...ada, 'mcp-session-id': sid })
    assert.equal(subUnknown.json.error?.code, -32602, 'unknown resource URI patterns are rejected with -32602')

    // Anonymous callers are refused on DELETE /mcp and resources/unsubscribe
    const anonDel = await callRaw('DELETE', '/mcp', undefined, { 'mcp-session-id': sid })
    assert.equal(anonDel.status, 401)
    const anonUnsub = await rpc('resources/unsubscribe', { uri: 'workspace://sessions' }, { 'mcp-session-id': sid })
    assert.equal(anonUnsub.json.error?.code, -32001)

    // Another signed-in tenant cannot access, unsubscribe, or delete Ada's session
    const foreignDel = await callRaw('DELETE', '/mcp', undefined, { ...grace, 'mcp-session-id': sid })
    assert.equal(foreignDel.status, 404)
    const foreignGet = await callRaw('GET', '/mcp', undefined, { ...grace, 'mcp-session-id': sid })
    assert.equal(foreignGet.status, 404)
    const foreignUnsub = await rpc('resources/unsubscribe', { uri: 'workspace://sessions' }, { ...grace, 'mcp-session-id': sid })
    assert.equal(foreignUnsub.json.error?.code, -32600)

    // Owner can unsubscribe and delete
    const ownUnsub = await rpc('resources/unsubscribe', { uri: 'workspace://sessions' }, { ...ada, 'mcp-session-id': sid })
    assert.deepEqual(ownUnsub.json.result, {})
    const ownDel = await callRaw('DELETE', '/mcp', undefined, { ...ada, 'mcp-session-id': sid })
    assert.equal(ownDel.status, 204)

    // Rate limiting applies to POST /mcp initialize
    process.env.RATE_LIMIT_PER_MIN = '2'
    const limitedHeaders = { 'x-user-id': 'user-maya', 'x-tenant-id': 'tenant-growthworks' }
    assert.equal((await rpc('initialize', {}, limitedHeaders)).status, 200)
    assert.equal((await rpc('initialize', {}, limitedHeaders)).status, 200)
    assert.equal((await rpc('initialize', {}, limitedHeaders)).status, 429)
  } finally {
    if (prevGate === undefined) delete process.env.AUTH_GATE
    else process.env.AUTH_GATE = prevGate
    if (prevRate === undefined) delete process.env.RATE_LIMIT_PER_MIN
    else process.env.RATE_LIMIT_PER_MIN = prevRate
  }
})
