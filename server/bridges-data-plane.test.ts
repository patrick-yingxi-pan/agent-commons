/** Comprehensive Two-Layer Bridges Data-Plane & Daemon Resilience Locks:
 *   • A3-1: Least-privilege offering provisioning gate (`isCapabilityProvisioned`)
 *           on both `runCapability` and `dispatchToDaemon`.
 *   • A3-2: Tenant-scoped `WORKER_AGENTS` guard on Bridge unprovision & deletion.
 *   • A3-3: Paired Bridge `filesystem` end-to-end `/fs/sources`, async catalog,
 *           folder, UTF-8 text, text/folder snapshots, and binary PNG base64 reads
 *           against the real spawned `bridge-connector.mjs` daemon.
 *   • A3-4 & A3-5: Paired Bridge `model` (`anthropic-messages` & `openai-responses`),
 *           `mcp`, and `connector` end-to-end execution through the real spawned
 *           `bridge-connector.mjs` daemon without falling back to ambient server keys.
 *   • F-11: Daemon re-advertisement across server rehydrate/out-of-sync & poll errors,
 *           bounded `/bridges/reply` retry with backoff, and exact `activeCommands` /
 *           `BRIDGE_MAX_INFLIGHT` accounting without double-counting queued commands. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { API_BASE_PATH, type BridgeOffering } from '../contract/index.ts'
import { DEFAULT_AGENT } from './data/workers.ts'
import { BridgeRegistry, BridgeRegistryError, isCapabilityProvisioned } from './bridgeRegistry.ts'
import { CapabilityError, runCapability } from './bridgeRuntime.ts'
import { generateReply } from './generate.ts'
import { buildRouter } from './routes/index.ts'
import { store } from './store/index.ts'
import { call, callRaw } from './testkit/http.ts'

function startHttpServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
): Promise<{ origin: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      void Promise.resolve(handler(req, res)).catch((err) => {
        if (!res.writableEnded) {
          res.writeHead(500, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: String(err) }))
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({
        origin: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections()
            server.close(() => r())
          }),
      })
    })
  })
}

function readJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      resolve(text ? JSON.parse(text) : {})
    })
    req.on('error', reject)
  })
}

test('A3-1: isCapabilityProvisioned enforces provisioning across runCapability and dispatchToDaemon while preserving capability-only Bridges', async () => {
  const offerings: BridgeOffering[] = [
    {
      offeringId: 'ro-fs',
      family: 'filesystem',
      label: 'Read-only FS',
      detail: '~/ro',
      scopes: ['~/ro'],
      monotonic: true,
      deliveryMode: 'live-and-snapshot',
      descriptor: { family: 'filesystem', rootLabel: '~/ro', writable: false },
    },
    {
      offeringId: 'host-shell',
      family: 'compute',
      label: 'Host Shell',
      detail: 'terminal',
      scopes: ['*'],
      monotonic: false,
      deliveryMode: 'live',
      descriptor: { family: 'compute', capability: 'terminal' },
    },
  ]

  const reg = new BridgeRegistry(() => {}, () => 'tenant-a')
  const { response } = reg.createPaired({
    tenantId: 'tenant-a',
    input: { label: 'Gated Host', host: 'gated.local', offerings },
    serverOrigin: 'http://127.0.0.1:8787',
  })
  const bridgeId = response.bridge.id

  // Bring daemon online with capabilities including fs.read, fs.write, and terminal.
  const initialPoll = await reg.daemonPoll(response.secret, {
    host: 'gated.local',
    offerings,
    capabilities: [
      { type: 'fs.read', scopes: ['~/ro'] },
      { type: 'fs.write', scopes: ['~/ro'] },
      { type: 'terminal', scopes: ['*'] },
    ],
    waitMs: 0,
  })
  assert.equal(initialPoll.response.status, 'idle')

  // Unprovisioned: both runCapability and dispatchToDaemon reject with CapabilityError('forbidden').
  const unprovBridge = reg.get(bridgeId, 'tenant-a')!
  assert.equal(isCapabilityProvisioned(unprovBridge, 'fs.read', '~/ro/notes.md'), false)
  assert.throws(
    () =>
      runCapability(unprovBridge, {
        sessionId: 's',
        contextId: 'c',
        capability: 'fs.read',
        target: '~/ro/notes.md',
      }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'forbidden',
  )
  await assert.rejects(
    () =>
      reg.dispatchToDaemon(bridgeId, {
        commandId: 'cmd-blocked-unprov',
        capability: 'fs.read',
        target: '~/ro/notes.md',
      }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'forbidden',
  )

  // Provision ONLY `ro-fs` (writable: false): fs.read succeeds, fs.write and terminal remain blocked!
  reg.update('tenant-a', bridgeId, {
    provisions: [{ offeringId: 'ro-fs', provisioned: true }],
    expectedRevision: 0,
  })
  const partialBridge = reg.get(bridgeId, 'tenant-a')!
  assert.equal(isCapabilityProvisioned(partialBridge, 'fs.read', '~/ro/notes.md'), true)
  assert.equal(isCapabilityProvisioned(partialBridge, 'fs.write', '~/ro/notes.md'), false)
  assert.equal(isCapabilityProvisioned(partialBridge, 'terminal', 'echo hi'), false)
  assert.doesNotThrow(() =>
    runCapability(partialBridge, {
      sessionId: 's',
      contextId: 'c',
      capability: 'fs.read',
      target: '~/ro/notes.md',
    }),
  )
  assert.throws(
    () =>
      runCapability(partialBridge, {
        sessionId: 's',
        contextId: 'c',
        capability: 'terminal',
        target: 'echo hi',
      }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'forbidden',
  )

  // Capability-only legacy Bridge without offerings continues working.
  assert.equal(isCapabilityProvisioned({ offerings: [] }, 'terminal', 'echo hi'), true)
})

test('A3-2: foreign tenant Agents cannot block Bridge owner unprovisioning or leak foreign Agent counts', async (t) => {
  // `bridge-local` is visible across tenants; its owner is defaultTenantId() / tenant-acme.
  const ownerTenant = store.defaultTenantId()
  const foreignTenant = 'tenant-foreign-intruder'
  const localBridge = store.getBridge('bridge-local', ownerTenant)!
  const ollamaProv = localBridge.provisions.find((p) => p.offeringId === 'local-ollama')
  assert.ok(ollamaProv?.provisioned)

  // Foreign tenant creates a private Agent pointing at `bridge-local`'s projected `local-ollama` provider.
  const foreignAgent = await call(
    'POST',
    '/agents',
    {
      label: 'Foreign Blocker Agent',
      providerId: ollamaProv.projectedId,
      systemPromptId: 'sp-default',
      tools: [],
    },
    { 'x-tenant-id': foreignTenant },
  )
  assert.equal(foreignAgent.status, 200)

  t.after(async () => {
    await call('DELETE', `/agents/${foreignAgent.json.id}`, { expectedRevision: 0 }, { 'x-tenant-id': foreignTenant })
    const latest = store.getBridge('bridge-local', ownerTenant)!
    if (!latest.provisions.find((p) => p.offeringId === 'local-ollama')?.provisioned) {
      store.updateBridge(ownerTenant, 'bridge-local', {
        provisions: [{ offeringId: 'local-ollama', provisioned: true }],
        expectedRevision: latest.configurationRevision,
      })
    }
  })

  // Owner unprovisions `local-ollama` -> MUST succeed (foreign tenant's Agent cannot 409-block the Bridge owner!).
  const unprovisioned = store.updateBridge(ownerTenant, 'bridge-local', {
    provisions: [{ offeringId: 'local-ollama', provisioned: false }],
    expectedRevision: localBridge.configurationRevision,
  })
  assert.equal(
    unprovisioned.provisions.find((p) => p.offeringId === 'local-ollama')?.provisioned,
    false,
  )

  // Re-provision and verify owner's OWN Agent still blocks with 409!
  const reprovisioned = store.updateBridge(ownerTenant, 'bridge-local', {
    provisions: [{ offeringId: 'local-ollama', provisioned: true }],
    expectedRevision: unprovisioned.configurationRevision,
  })
  const ownerAgent = await call(
    'POST',
    '/agents',
    {
      label: 'Owner Bound Agent',
      providerId: ollamaProv.projectedId,
      systemPromptId: 'sp-default',
      tools: [],
    },
    { 'x-tenant-id': ownerTenant },
  )
  assert.equal(ownerAgent.status, 200)
  t.after(async () => {
    await call('DELETE', `/agents/${ownerAgent.json.id}`, { expectedRevision: 0 }, { 'x-tenant-id': ownerTenant })
  })

  assert.throws(
    () =>
      store.updateBridge(ownerTenant, 'bridge-local', {
        provisions: [{ offeringId: 'local-ollama', provisioned: false }],
        expectedRevision: reprovisioned.configurationRevision,
      }),
    (err: unknown) => err instanceof BridgeRegistryError && err.code === 'conflict' && /1 agent still uses/.test(err.message),
  )
})

test('A3-3, A3-4, A3-5: spawned served bridge-connector.mjs executes paired filesystem (UTF-8, snapshots & binary PNG), model, MCP, and connector end-to-end', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-commons-bridge-e2e-dataplane-'))
  const workRoot = join(dir, 'edge-workspace')
  mkdirSync(join(workRoot, 'docs', 'nested'), { recursive: true })
  writeFileSync(join(workRoot, 'readme.md'), '# Edge Workspace\nReal daemon text.\n', 'utf8')
  writeFileSync(join(workRoot, 'docs', 'spec.txt'), 'Flat and recursive folder snapshot payload.', 'utf8')
  writeFileSync(join(workRoot, 'docs', 'nested', 'deep.md'), 'Deep nested snapshot file.', 'utf8')
  // Real non-UTF8 binary PNG bytes (invalid UTF-8 sequences 0x89, 0xff, 0xd9 to prove lossless binary base64!).
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0xff, 0xfe, 0xfd, 0x00, 0x80, 0x99, 0xab, 0xcd,
  ])
  writeFileSync(join(workRoot, 'diagram.png'), pngBytes)

  // 1. Start local edge upstream servers (Model, MCP, Connector) on 127.0.0.1 ephemeral ports.
  const seenEdgeModelHeaders: Record<string, string | string[] | undefined>[] = []
  let modelCallCount = 0
  const edgeModelServer = await startHttpServer(async (req, res) => {
    seenEdgeModelHeaders.push(req.headers)
    const body = await readJsonBody(req)
    modelCallCount += 1
    // First model turn calls BOTH the bridged MCP read tool AND the bridged Connector list tool; second turn summarizes their results!
    const hasToolResult = Array.isArray(body.messages) &&
      body.messages.some((m: any) => Array.isArray(m.content) && m.content.some((b: any) => b.type === 'tool_result'))
    const assistantBlocks = !hasToolResult && Array.isArray(body.tools) && body.tools.some((tool: any) => tool.name === 'mcp__edge_sqlite__query_users')
      ? [
          { type: 'tool_use', id: 'toolu_edge_1', name: 'mcp__edge_sqlite__query_users', input: { sql: 'SELECT count(*) FROM users' } },
          { type: 'tool_use', id: 'toolu_edge_2', name: 'connector__edge_warehouse__list', input: { filter: 'daily' } },
        ]
      : [{ type: 'text', text: `Edge Llama answered with MCP result (round ${modelCallCount}).` }]
    const stopReason = assistantBlocks[0]?.type === 'tool_use' ? 'tool_use' : 'end_turn'

    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
      res.write(`event: message_start\ndata: ${JSON.stringify({
        type: 'message_start',
        message: {
          id: `msg_edge_${modelCallCount}`,
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 25, output_tokens: 0 },
        },
      })}\n\n`)
      assistantBlocks.forEach((blk, idx) => {
        if (blk.type === 'tool_use') {
          const tb = blk as { id: string; name: string; input: Record<string, unknown> }
          res.write(`event: content_block_start\ndata: ${JSON.stringify({
            type: 'content_block_start',
            index: idx,
            content_block: { type: 'tool_use', id: tb.id, name: tb.name, input: {} },
          })}\n\n`)
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({
            type: 'content_block_delta',
            index: idx,
            delta: { type: 'input_json_delta', partial_json: JSON.stringify(tb.input) },
          })}\n\n`)
          res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: idx })}\n\n`)
        } else {
          const text = (blk as { text: string }).text
          res.write(`event: content_block_start\ndata: ${JSON.stringify({
            type: 'content_block_start',
            index: idx,
            content_block: { type: 'text', text: '' },
          })}\n\n`)
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({
            type: 'content_block_delta',
            index: idx,
            delta: { type: 'text_delta', text },
          })}\n\n`)
          res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: idx })}\n\n`)
        }
      })
      res.write(`event: message_delta\ndata: ${JSON.stringify({
        type: 'message_delta',
        delta: { stop_reason: stopReason, stop_sequence: null },
        usage: { output_tokens: 14 },
      })}\n\n`)
      res.write(`event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`)
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: `msg_edge_${modelCallCount}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: assistantBlocks,
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 25, output_tokens: 14 },
    }))
  })

  const seenMcpCalls: any[] = []
  const edgeMcpServer = await startHttpServer(async (req, res) => {
    const body = await readJsonBody(req)
    seenMcpCalls.push(body)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      jsonrpc: '2.0',
      id: body.id,
      result: {
        content: [{ type: 'text', text: 'count = 42 active users' }],
      },
    }))
  })

  const seenConnectorCalls: any[] = []
  const edgeConnectorServer = await startHttpServer(async (req, res) => {
    const body = await readJsonBody(req)
    seenConnectorCalls.push(body)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ summary: 'Warehouse tables: events_daily, cohorts_weekly' }))
  })

  const router = buildRouter()
  const appServer = await startHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith(API_BASE_PATH)) {
      url.pathname = url.pathname.slice(API_BASE_PATH.length) || '/'
    }
    await router.handle(req, res, url)
  })

  const priorAmbientKey = process.env.ANTHROPIC_API_KEY
  process.env.ANTHROPIC_API_KEY = 'sk-ant-SERVER-AMBIENT-SECRET-NEVER-LEAK'

  t.after(async () => {
    if (priorAmbientKey === undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY = priorAmbientKey
    await appServer.close()
    await edgeModelServer.close()
    await edgeMcpServer.close()
    await edgeConnectorServer.close()
    rmSync(dir, { recursive: true, force: true })
  })

  // Download the real type-stripped `bridge-connector.mjs` served by `/bridge-connector`.
  const served = await callRaw('GET', '/bridge-connector')
  assert.equal(served.status, 200)
  const scriptPath = join(dir, 'bridge-connector.mjs')
  writeFileSync(scriptPath, served.body, 'utf8')

  const tenant = 'tenant-full-dataplane'
  const tenantHeaders = { 'x-tenant-id': tenant }
  const paired = await call('POST', '/bridges', { label: 'Full Data-Plane Edge' }, tenantHeaders)
  assert.equal(paired.status, 201)
  const bridgeId = paired.json.bridge.id
  const secret = paired.json.secret

  const child = spawn(
    process.execPath,
    [
      scriptPath,
      '--root', workRoot,
      '--label', 'edge-dataplane-host',
      '--wait-ms', '4000',
      '--model-url', edgeModelServer.origin,
      '--model-protocol', 'anthropic-messages',
      '--model-id', 'edge-llama-8b',
      '--model-family', 'llama',
      '--model-label', 'Edge Llama 8B',
      '--mcp-url', edgeMcpServer.origin,
      '--mcp-tools', 'query_users',
      '--mcp-label', 'Edge SQLite',
      '--connector-url', edgeConnectorServer.origin,
      '--connector-scopes', 'warehouse',
      '--connector-label', 'Edge Warehouse',
    ],
    {
      env: {
        ...process.env,
        BRIDGE_URL: appServer.origin,
        BRIDGE_SECRET: secret,
        BRIDGE_MODEL_API_KEY: 'edge-local-only-key',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  t.after(() => {
    if (!child.killed) child.kill('SIGTERM')
  })

  // Wait for daemon initial advertisement.
  let bridge = store.getBridge(bridgeId, tenant)
  for (let i = 0; i < 50; i += 1) {
    bridge = store.getBridge(bridgeId, tenant)
    if (bridge?.status === 'online' && bridge.offerings.length >= 4) break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(bridge?.status, 'online')
  assert.deepEqual(
    bridge?.offerings.map((o) => o.offeringId).sort(),
    ['host-connector', 'host-fs', 'host-mcp', 'host-model'],
  )

  // Before provisioning `host-fs`, `/fs/sources` does NOT include the paired Bridge!
  assert.equal(store.fsSources(tenant).some((s) => s.bridgeId === bridgeId), false)
  assert.equal(await store.fsCatalogAsync(`bridge:${bridgeId}`, tenant), undefined)

  // Provision all 4 offerings!
  const updated = store.updateBridge(tenant, bridgeId, {
    provisions: [
      { offeringId: 'host-fs', provisioned: true },
      { offeringId: 'host-model', provisioned: true },
      { offeringId: 'host-mcp', provisioned: true },
      { offeringId: 'host-connector', provisioned: true },
    ],
    expectedRevision: bridge!.configurationRevision,
  })

  // ── A3-3: Paired Bridge filesystem end-to-end ──
  const fsSource = store.fsSources(tenant).find((s) => s.bridgeId === bridgeId)
  assert.ok(fsSource, 'provisioned daemon Bridge appears in GET /fs/sources')
  assert.equal(fsSource.id, `bridge:${bridgeId}`)

  const catalog = await store.fsCatalogAsync(fsSource.id, tenant)
  assert.ok(catalog)
  assert.deepEqual(catalog.files.map((f) => f.name), ['readme.md'])
  assert.deepEqual(catalog.photos.map((p) => p.name), ['diagram.png'])
  assert.deepEqual(catalog.folders.map((d) => [d.name, d.fileCount]), [['docs', 1]])

  const folder = await store.fsFolderAsync(fsSource.id, 'docs', tenant)
  assert.ok(folder)
  assert.deepEqual(folder.artifacts.map((a) => a.id), ['docs/spec.txt'])

  const textFile = await store.fsTextAsync(fsSource.id, 'readme.md', tenant)
  assert.equal(textFile?.kind, 'text')
  assert.match(textFile?.text ?? '', /Real daemon text/)

  const imageMeta = await store.fsTextAsync(fsSource.id, 'diagram.png', tenant)
  assert.equal(imageMeta?.kind, 'image')
  assert.equal(imageMeta?.contentType, 'image/png')

  const binaryRead = await store.fsBytesAsync(fsSource.id, 'diagram.png', tenant)
  assert.ok(binaryRead)
  assert.equal(binaryRead.contentType, 'image/png')
  assert.deepEqual(Buffer.from(binaryRead.bytes), pngBytes, 'binary PNG bytes survive base64 read byte-for-byte')

  const textSnap = await store.fsSnapshotAsync(fsSource.id, 'readme.md', undefined, tenant)
  assert.ok(textSnap)
  assert.match(textSnap.text, /Edge Workspace/)

  // GET /fs/folder-snapshot (already async HTTP route!) works end-to-end for both flat and recursive!
  const flatSnapRes = await call(
    'GET',
    `/fs/folder-snapshot?source=${encodeURIComponent(fsSource.id)}&path=docs`,
    undefined,
    tenantHeaders,
  )
  assert.equal(flatSnapRes.status, 200)
  assert.deepEqual(
    flatSnapRes.json.files.map((f: any) => f.name),
    ['spec.txt'],
  )

  const recSnapRes = await call(
    'GET',
    `/fs/folder-snapshot?source=${encodeURIComponent(fsSource.id)}&path=docs&scope=recursive`,
    undefined,
    tenantHeaders,
  )
  assert.equal(recSnapRes.status, 200)
  assert.deepEqual(
    recSnapRes.json.files.map((f: any) => f.name),
    ['nested/deep.md', 'spec.txt'],
  )

  // ── A3-4 & A3-5: Paired Bridge model + MCP tool loop end-to-end ──
  const modelProjId = updated.provisions.find((p) => p.offeringId === 'host-model')!.projectedId
  const mcpProjId = updated.provisions.find((p) => p.offeringId === 'host-mcp')!.projectedId
  const connProjId = updated.provisions.find((p) => p.offeringId === 'host-connector')!.projectedId

  const providerExecConfig = store.providerExecutionConfig(modelProjId)
  let streamed = ''
  const reply = await generateReply(
    { id: 'sess-bridge-e2e', title: 'Bridge Data-Plane Turn', tenantId: tenant },
    { ...DEFAULT_AGENT, tools: [] },
    'Query active users via Edge SQLite.',
    {
      onStart: () => {},
      onDelta: (d) => {
        streamed += d
      },
    },
    undefined,
    providerExecConfig,
    undefined,
    [
      { id: mcpProjId, type: 'mcp', label: 'Edge SQLite', scope: '*' },
      { id: connProjId, type: 'connector', label: 'Edge Warehouse', scope: '*' },
    ],
  )

  assert.equal(reply.outcome, 'ok')
  assert.match(reply.message.content, /Edge Llama answered with MCP result/)
  assert.equal(streamed, reply.message.content)
  assert.equal(modelCallCount, 2, '2 model rounds executed on the edge daemon (tool_use -> final answer)')
  assert.equal(seenMcpCalls.length, 1, 'bridged MCP tool executed on the edge MCP server')
  assert.equal(seenMcpCalls[0]?.params?.name, 'query_users')
  assert.deepEqual(seenMcpCalls[0]?.params?.arguments, { sql: 'SELECT count(*) FROM users' })
  assert.equal(seenConnectorCalls.length, 1, 'bridged connector tool executed on the edge connector server')
  assert.equal(seenConnectorCalls[0]?.target, 'warehouse')
  assert.deepEqual(seenConnectorCalls[0]?.args, { operation: 'list', filter: 'daily' })

  // Verify credential isolation: edge received `edge-local-only-key`, NEVER the server's ambient `ANTHROPIC_API_KEY`!
  for (const hdrs of seenEdgeModelHeaders) {
    assert.equal(hdrs['x-api-key'], 'edge-local-only-key')
    assert.equal(
      JSON.stringify(hdrs).includes('SERVER-AMBIENT-SECRET-NEVER-LEAK'),
      false,
      'server ambient ANTHROPIC_API_KEY never leaks to or replaces the Bridge daemon',
    )
  }

  child.kill('SIGTERM')
})

test('F-11: spawned bridge-connector.mjs re-advertises offerings after server rehydrate/errors, retries /bridges/reply on transient 503s, and never double-counts in-flight capacity', async (t) => {
  // 1. Verify BridgeRegistry queue + inFlight capacity accounting does not double-count queued commands.
  const prevMax = process.env.BRIDGE_MAX_INFLIGHT
  process.env.BRIDGE_MAX_INFLIGHT = '3'
  t.after(() => {
    if (prevMax === undefined) delete process.env.BRIDGE_MAX_INFLIGHT
    else process.env.BRIDGE_MAX_INFLIGHT = prevMax
  })

  const reg = new BridgeRegistry(() => {}, () => 'tenant-cap')
  const { response: capPaired } = reg.createPaired({
    tenantId: 'tenant-cap',
    input: { label: 'Capacity Host' },
    serverOrigin: 'http://127.0.0.1:8787',
  })
  // Park 1 daemon poller.
  const poll1 = reg.daemonPoll(capPaired.secret, {
    host: 'cap.local',
    capabilities: [{ type: 'fs.read', scopes: ['~/cap'] }],
    waitMs: 5_000,
  })
  // Dispatch 3 commands with BRIDGE_MAX_INFLIGHT=3:
  // cmd1 wakes poll1 (active), cmd2 & cmd3 enter queue. All 3 must be admitted (previously cmd3 failed because queued items counted twice!).
  const c1 = reg.dispatchToDaemon(capPaired.bridge.id, { commandId: 'cap-1', capability: 'fs.read', target: '~/cap/1' })
  const c2 = reg.dispatchToDaemon(capPaired.bridge.id, { commandId: 'cap-2', capability: 'fs.read', target: '~/cap/2' })
  const c3 = reg.dispatchToDaemon(capPaired.bridge.id, { commandId: 'cap-3', capability: 'fs.read', target: '~/cap/3' })
  await poll1
  assert.equal(reg.get(capPaired.bridge.id, 'tenant-cap')?.activeCommands, 1, 'only delivered executing command counts as activeCommands')

  // 4th command exceeds BRIDGE_MAX_INFLIGHT=3 -> rejected cleanly.
  await assert.rejects(
    () => reg.dispatchToDaemon(capPaired.bridge.id, { commandId: 'cap-4', capability: 'fs.read', target: '~/cap/4' }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'capability_unavailable',
  )

  // Drain all 3 commands cleanly.
  const p2 = await reg.daemonPoll(capPaired.secret, { waitMs: 0 })
  const p3 = await reg.daemonPoll(capPaired.secret, { waitMs: 0 })
  assert.equal(p2.response.status, 'command')
  assert.equal(p3.response.status, 'command')
  assert.equal(reg.get(capPaired.bridge.id, 'tenant-cap')?.activeCommands, 3)
  reg.daemonReply(capPaired.secret, { commandId: 'cap-1', ok: true, output: '1' })
  reg.daemonReply(capPaired.secret, { commandId: 'cap-2', ok: true, output: '2' })
  reg.daemonReply(capPaired.secret, { commandId: 'cap-3', ok: true, output: '3' })
  assert.deepEqual(await Promise.all([c1, c2, c3]), ['1', '2', '3'])
  assert.equal(reg.get(capPaired.bridge.id, 'tenant-cap')?.activeCommands, 0)

  // 2. Spawn real served `bridge-connector.mjs` against an intercepting proxy server to test:
  //    (a) transient 503 on `/bridges/reply` -> retried with backoff until 200!
  //    (b) server wipe of offerings + `needsAdvertisement: true` -> daemon re-advertises offerings without restarting!
  const dir = mkdtempSync(join(tmpdir(), 'agent-commons-bridge-resilience-'))
  const workRoot = join(dir, 'resilient-repo')
  mkdirSync(workRoot, { recursive: true })
  writeFileSync(join(workRoot, 'ping.txt'), 'pong after reply retry')

  const served = await callRaw('GET', '/bridge-connector')
  const scriptPath = join(dir, 'bridge-connector.mjs')
  writeFileSync(scriptPath, served.body, 'utf8')

  let injectReply503Count = 2
  let advertisementsReceived = 0
  const router = buildRouter()
  const server = await startHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith(API_BASE_PATH)) {
      url.pathname = url.pathname.slice(API_BASE_PATH.length) || '/'
    }
    if (url.pathname === '/bridges/reply' && injectReply503Count > 0) {
      injectReply503Count -= 1
      res.writeHead(503, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { code: 'storage_unavailable', message: 'simulated transient 503' } }))
      return
    }
    if (url.pathname === '/bridges/poll') {
      // Peek whether offerings were sent without consuming the stream for router.
      const bodyObj = await readJsonBody(req)
      if (Array.isArray(bodyObj.offerings) && bodyObj.offerings.length > 0) {
        advertisementsReceived += 1
      }
      const secret = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim()
      const ac = new AbortController()
      req.on('close', () => ac.abort())
      try {
        const result = await store.pollBridgeDaemon(secret, bodyObj, ac.signal)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(result))
      } catch (err: any) {
        res.writeHead(403, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { code: 'forbidden', message: err?.message ?? 'forbidden' } }))
      }
      return
    }
    await router.handle(req, res, url)
  })

  t.after(async () => {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const tenant = 'tenant-resilience-test'
  const paired = store.createBridge(tenant, { label: 'Resilient Daemon' }, { serverOrigin: server.origin })
  const bridgeId = paired.bridge.id

  const child = spawn(
    process.execPath,
    [scriptPath, '--root', workRoot, '--label', 'resilient-box', '--wait-ms', '1500'],
    {
      env: { ...process.env, BRIDGE_URL: server.origin, BRIDGE_SECRET: paired.secret },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  t.after(() => {
    if (!child.killed) child.kill('SIGTERM')
  })

  for (let i = 0; i < 40; i += 1) {
    const cur = store.getBridge(bridgeId, tenant)
    if (cur?.status === 'online' && cur.offerings.length > 0) break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(advertisementsReceived, 1)

  // Provision `host-fs` and dispatch a command while the first TWO `/bridges/reply` POSTs fail with 503!
  const beforeProv = store.getBridge(bridgeId, tenant)!
  store.updateBridge(tenant, bridgeId, {
    provisions: [{ offeringId: 'host-fs', provisioned: true }],
    expectedRevision: beforeProv.configurationRevision,
  })

  const textOut = await store.fsTextAsync(`bridge:${bridgeId}`, 'ping.txt', tenant)
  assert.equal(textOut?.kind, 'text')
  assert.equal(textOut?.text, 'pong after reply retry')
  assert.equal(injectReply503Count, 0, 'daemon retried /bridges/reply across two transient 503 failures and delivered result')

  // Simulate server restart / transient state reset (`rehydrate` clears runtime `daemonPolled` & offerings if wiped):
  const snap = store.bridges.snapshot()
  const wipedSnap = {
    ...snap,
    bridges: snap.bridges.map((b) =>
      b.id === bridgeId ? { ...b, offerings: [], provisions: [], capabilities: [] } : b,
    ),
  }
  store.bridges.rehydrate(wipedSnap)
  assert.equal(store.getBridge(bridgeId, tenant)?.offerings.length, 0)

  // Wait for running daemon (WITHOUT restarting the daemon process!) to re-poll, receive `needsAdvertisement: true`, and re-advertise its offerings!
  for (let i = 0; i < 60; i += 1) {
    const cur = store.getBridge(bridgeId, tenant)
    if (cur && cur.offerings.length > 0) break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.ok((store.getBridge(bridgeId, tenant)?.offerings.length ?? 0) > 0, 'running daemon re-advertised offerings after server rehydrate')
  assert.ok(advertisementsReceived >= 2)

  child.kill('SIGTERM')
})

test('A3-3 & A3-5: openai-responses paired Bridge model turn + refreshSessionAttachmentAsync work live and fail closed when offline', async () => {
  const tenant = 'tenant-openai-bridge-dataplane'
  const offerings: BridgeOffering[] = [
    {
      offeringId: 'oai-model',
      family: 'model',
      label: 'Edge vLLM Responses',
      detail: 'openai-responses',
      scopes: ['qwen-responses'],
      monotonic: true,
      deliveryMode: 'live',
      descriptor: {
        family: 'model',
        protocol: 'openai-responses',
        modelFamily: 'qwen',
        defaultModelId: 'qwen-responses',
        models: [{ id: 'qwen-responses', label: 'Qwen Responses' }],
      },
    },
    {
      offeringId: 'edge-fs',
      family: 'filesystem',
      label: 'Edge Docs',
      detail: '~/docs',
      scopes: ['~/docs'],
      monotonic: true,
      deliveryMode: 'live-and-snapshot',
      descriptor: { family: 'filesystem', rootLabel: '~/docs', writable: false },
    },
  ]

  const paired = store.createBridge(
    tenant,
    { label: 'Responses Bridge', host: 'vllm.local', offerings },
    { serverOrigin: 'http://127.0.0.1:8787' },
  )
  const bridgeId = paired.bridge.id
  const updated = store.updateBridge(tenant, bridgeId, {
    provisions: [
      { offeringId: 'oai-model', provisioned: true },
      { offeringId: 'edge-fs', provisioned: true },
    ],
    expectedRevision: 0,
  })
  const modelProjId = updated.provisions.find((p) => p.offeringId === 'oai-model')!.projectedId

  // 1. Offline paired Bridge: providerExecutionConfig refuses (`openai-responses` without baseURL/model) instead of falling through to ambient mock!
  const offlineReply = await generateReply(
    { id: 'sess-oai-offline', title: 'Offline Bridge' },
    { ...DEFAULT_AGENT, tools: [] },
    'Hello?',
    { onStart: () => {}, onDelta: () => {} },
    undefined,
    store.providerExecutionConfig(modelProjId),
  )
  assert.equal(offlineReply.outcome, 'fallback')
  assert.equal(offlineReply.failure, 'provider_rejected')

  // 2. Bring daemon online via poll and serve openai-responses turn!
  const poll1 = store.pollBridgeDaemon(paired.secret, {
    host: 'vllm.local',
    offerings,
    capabilities: [
      { type: 'model.generate', scopes: ['qwen-responses'] },
      { type: 'fs.list', scopes: ['~/docs'] },
      { type: 'fs.read', scopes: ['~/docs'] },
    ],
    waitMs: 5_000,
  })

  const onlineReplyPromise = generateReply(
    { id: 'sess-oai-online', title: 'Online Bridge' },
    { ...DEFAULT_AGENT, tools: [] },
    'Hello edge vLLM!',
    { onStart: () => {}, onDelta: () => {} },
    undefined,
    store.providerExecutionConfig(modelProjId),
  )

  const cmd1 = await poll1
  assert.equal(cmd1.status, 'command')
  if (cmd1.status === 'command') {
    assert.equal(cmd1.command.capability, 'model.generate')
    assert.equal(cmd1.command.target, 'qwen-responses')
    store.replyBridgeDaemon(paired.secret, {
      commandId: cmd1.command.commandId,
      ok: true,
      output: { text: 'Answered over openai-responses tunnel!', usage: { input_tokens: 12, output_tokens: 7 } },
    })
  }
  const onlineReply = await onlineReplyPromise
  assert.equal(onlineReply.outcome, 'ok')
  assert.equal(onlineReply.message.content, 'Answered over openai-responses tunnel!')
  assert.deepEqual(onlineReply.usage, { inputTokens: 12, outputTokens: 7 })

  // 3. Attach a served file from `bridge:<id>` and refresh it via `refreshSessionAttachmentAsync`!
  const sourceId = `bridge:${bridgeId}`
  const poll2 = store.pollBridgeDaemon(paired.secret, { waitMs: 5_000 })
  const firstSnapId = '11111111-1111-4111-8111-111111111111'
  const nextSnapId = '22222222-2222-4222-8222-222222222222'
  const initialSnapPromise = store.fsSnapshotAsync(sourceId, 'guide.md', firstSnapId, tenant)
  const cmd2 = await poll2
  assert.equal(cmd2.status, 'command')
  if (cmd2.status === 'command') {
    store.replyBridgeDaemon(paired.secret, {
      commandId: cmd2.command.commandId,
      ok: true,
      output: { content: 'v1 text' },
    })
  }
  const initialSnap = await initialSnapPromise
  assert.ok(initialSnap)

  const session = store.createSession('Daemon attachment refresh', tenant)
  const attachmentId = `${sourceId}::guide.md`
  await call(
    'PATCH',
    `/sessions/${session.id}/context-state`,
    {
      operations: [],
      workspace: {
        workspaces: [],
        repos: [],
        connectors: [],
        attachments: [
          {
            id: attachmentId,
            label: 'guide.md',
            kind: 'file',
            source: { id: sourceId, kind: 'bridge', label: 'Responses Bridge' },
            textSnapshot: initialSnap,
          },
        ],
      },
    },
    { 'x-tenant-id': tenant },
  )

  const poll3 = store.pollBridgeDaemon(paired.secret, { waitMs: 5_000 })
  const refreshPromise = store.refreshSessionAttachmentAsync(
    session.id,
    attachmentId,
    { expectedSnapshotId: firstSnapId, requestId: nextSnapId },
    tenant,
  )
  const cmd3 = await poll3
  assert.equal(cmd3.status, 'command')
  if (cmd3.status === 'command') {
    store.replyBridgeDaemon(paired.secret, {
      commandId: cmd3.command.commandId,
      ok: true,
      output: { content: 'v2 refreshed daemon text' },
    })
  }
  const refreshedState = await refreshPromise
  assert.equal(refreshedState.workspace.attachments[0]?.textSnapshot?.snapshotId, nextSnapId)
  assert.equal(refreshedState.workspace.attachments[0]?.textSnapshot?.text, 'v2 refreshed daemon text')
})
