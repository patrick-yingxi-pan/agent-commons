/** Unit tests for `BridgeRegistry` (`server/bridgeRegistry.ts`) — durable
 *  Layer-1 Bridge state, tenant walls, CAS provisioning/rotation/deletion,
 *  outbound daemon long-poll rendezvous, and live read-time Layer-2 projections
 *  (`Models`, `Contexts`, `ConnectorDetail`, `FsSource`). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BridgeRegistry, BridgeRegistryError } from './bridgeRegistry.ts'
import type { BridgeCapability, BridgeOffering, ServerEvent } from '../contract/index.ts'

function harness() {
  const events: ServerEvent[] = []
  let clock = 1000
  const reg = new BridgeRegistry(
    (e) => events.push(e),
    () => 'tenant-acme',
    () => clock,
  )
  return { events, reg, tick: (n = 1) => (clock += n) }
}

const FS: BridgeCapability[] = [{ type: 'fs.read', scopes: ['~/p'] }]

const SAMPLE_OFFERINGS: BridgeOffering[] = [
  {
    offeringId: 'local-llm',
    family: 'model',
    label: 'Edge Llama',
    detail: 'local model endpoint',
    scopes: ['llama-3'],
    monotonic: true,
    deliveryMode: 'live',
    descriptor: {
      family: 'model',
      protocol: 'anthropic-messages',
      modelFamily: 'llama',
      defaultModelId: 'llama-3',
      models: [{ id: 'llama-3', label: 'Llama 3' }],
    },
  },
  {
    offeringId: 'local-mcp',
    family: 'mcp',
    label: 'Edge SQLite MCP',
    detail: 'stdio MCP',
    scopes: ['query'],
    monotonic: true,
    deliveryMode: 'live',
    descriptor: {
      family: 'mcp',
      transport: 'stdio',
      tools: [{ name: 'query', description: 'Run SQL query' }],
    },
  },
]

test('registerMachine: brings a Bridge online, lists it, and emits bridge.changed', () => {
  const { reg, events } = harness()
  const b = reg.registerMachine({ id: 'b1', label: 'Laptop', host: 'localhost', capabilities: FS })
  assert.equal(b.id, 'b1')
  assert.equal(b.status, 'online')
  assert.equal(b.lastSeen, 1000)
  assert.deepEqual(reg.list().map((x) => x.id), ['b1'])
  assert.deepEqual(events, [{ type: 'bridge.changed', bridgeId: 'b1' }])
})

test('registerMachine without id mints a slugged bridge-* id; unchanged re-register is silent', () => {
  const { reg, events } = harness()
  const b = reg.registerMachine({ label: 'X', host: 'h', capabilities: [] })
  assert.match(b.id, /^bridge-/)
  const countAfterFirst = events.length
  reg.registerMachine({ id: b.id, label: 'X', host: 'h', capabilities: [] })
  assert.equal(events.length, countAfterFirst)
})

test('setCapabilities emits bridge.changed only when capabilities structurally change', () => {
  const { reg, events } = harness()
  reg.registerMachine({ id: 'b1', label: 'L', host: 'h', capabilities: FS })
  reg.setCapabilities('b1', FS)
  assert.equal(events.length, 1)
  reg.setCapabilities('b1', [])
  assert.equal(events.length, 2)
  assert.deepEqual(reg.get('b1')?.capabilities, [])
})

test('deregister, heartbeat, reapStale, and pin follow strict TTL liveness', () => {
  const { reg, tick } = harness()
  reg.registerMachine({ id: 'pinned-local', label: 'Local', host: 'localhost', kind: 'co-located', capabilities: FS })
  reg.pin('pinned-local')
  reg.registerMachine({ id: 'b1', label: 'L', host: 'h', capabilities: FS })

  assert.equal(reg.get('pinned-local')?.deletable, false, 'co-located Bridge is non-deletable')
  assert.equal(reg.get('b1')?.deletable, true, 'paired Bridge is deletable')

  tick(120)
  assert.deepEqual(reg.reapStale(120), [], 'exact TTL boundary stays online')
  tick(1)
  assert.deepEqual(reg.reapStale(120), ['b1'], 'one tick past TTL reaps unpinned Bridge only')
  assert.equal(reg.get('b1')?.status, 'offline')
  assert.equal(reg.get('pinned-local')?.status, 'online')

  const reconnected = reg.heartbeat('b1')
  assert.equal(reconnected?.status, 'online')
  assert.equal(reg.deregister('b1'), true)
  assert.equal(reg.get('b1')?.status, 'offline')
  assert.equal(reg.deregister('pinned-local'), false, 'pinned co-located Bridge cannot deregister')
})

test('createPaired, HMAC secret recovery, least-privilege provisioning, and live Layer-2 projections', () => {
  const { reg } = harness()
  const { response, mutated } = reg.createPaired({
    tenantId: 'tenant-acme',
    ownerUserId: 'user-ada',
    input: { label: 'Studio Mac', host: 'studio.local', offerings: SAMPLE_OFFERINGS },
    logicalKey: 'pair-key-1',
    serverSecret: 'test-server-secret',
    serverOrigin: 'http://127.0.0.1:8787',
  })
  assert.equal(mutated, true)
  assert.match(response.secret, /^br_live_/)
  assert.ok(response.bridge.provisions.every((p) => p.provisioned === false), 'INV-9: offerings default unprovisioned')
  assert.deepEqual(reg.projectedProviders('tenant-acme'), [])
  assert.deepEqual(reg.projectedSavedContexts('tenant-acme'), [])

  // Cross-tenant isolation: invisible to tenant-beta.
  assert.equal(reg.get(response.bridge.id, 'tenant-beta'), undefined)
  assert.deepEqual(reg.list('tenant-beta'), [])

  // Keyed creation recovery reconstructs the exact secret while secretRevision === 0.
  const recovered = reg.recoverCreationSecret({
    tenantId: 'tenant-acme',
    logicalKey: 'pair-key-1',
    serverSecret: 'test-server-secret',
    serverOrigin: 'http://127.0.0.1:8787',
  })
  assert.equal(recovered.state, 'active')
  if (recovered.state === 'active') assert.equal(recovered.secret, response.secret)

  // Provision both offerings via CAS update -> immediately project into Layer 2!
  const updated = reg.update('tenant-acme', response.bridge.id, {
    provisions: [
      { offeringId: 'local-llm', provisioned: true },
      { offeringId: 'local-mcp', provisioned: true },
    ],
    expectedRevision: 0,
  })
  assert.equal(updated.bridge.configurationRevision, 1)
  const providers = reg.projectedProviders('tenant-acme')
  const contexts = reg.projectedSavedContexts('tenant-acme')
  assert.equal(providers.length, 1)
  assert.equal(providers[0]?.bridge?.id, response.bridge.id)
  assert.equal(contexts.length, 1)
  assert.equal(contexts[0]?.bridge?.id, response.bridge.id)
  assert.ok(reg.projectedConnectorDetail(contexts[0]!.id, 'tenant-acme'))
  assert.deepEqual(reg.projectedProviders('tenant-beta'), [], 'foreign tenant never sees projected providers')

  // Stale CAS revision rejects with conflict.
  assert.throws(
    () => reg.update('tenant-acme', response.bridge.id, { label: 'Stale', expectedRevision: 0 }),
    (err: unknown) => err instanceof BridgeRegistryError && err.code === 'conflict',
  )

  // Secret rotation invalidates creation-key recovery and increments secretRevision, leaving configurationRevision untouched.
  const rotated = reg.rotateSecret({
    tenantId: 'tenant-acme',
    id: response.bridge.id,
    expectedSecretRevision: 0,
    logicalKey: 'rot-1',
    serverSecret: 'test-server-secret',
    serverOrigin: 'http://127.0.0.1:8787',
  })
  assert.notEqual(rotated.response.secret, response.secret)
  assert.equal(rotated.response.bridge.secretRevision, 1)
  assert.equal(rotated.response.bridge.configurationRevision, 1)
  assert.equal(
    reg.recoverCreationSecret({
      tenantId: 'tenant-acme',
      logicalKey: 'pair-key-1',
      serverSecret: 'test-server-secret',
      serverOrigin: 'http://127.0.0.1:8787',
    }).state,
    'cancelled',
  )

  // Removing the Bridge atomically clears all Layer-2 projections and retires its creation key.
  const removed = reg.remove('tenant-acme', response.bridge.id, 1)
  assert.equal(removed.removed, true)
  assert.deepEqual(reg.projectedProviders('tenant-acme'), [])
  assert.deepEqual(reg.projectedSavedContexts('tenant-acme'), [])
  assert.equal(
    reg.recoverCreationSecret({
      tenantId: 'tenant-acme',
      logicalKey: 'pair-key-1',
      serverSecret: 'test-server-secret',
      serverOrigin: 'http://127.0.0.1:8787',
    }).state,
    'cancelled',
  )
})

test('daemonPoll and daemonReply dispatch a live command end-to-end', async () => {
  const { reg } = harness()
  const { response } = reg.createPaired({
    tenantId: 'tenant-acme',
    input: { label: 'Daemon Host' },
    serverSecret: 'sec',
    serverOrigin: 'http://127.0.0.1:8787',
  })

  // Start a parked daemon long-poll advertising fs.read.
  const pollPromise = reg.daemonPoll(response.secret, {
    host: 'daemon.box',
    capabilities: [{ type: 'fs.read', scopes: ['~/box'] }],
    waitMs: 5000,
  })

  // Dispatch a command while the poller is parked -> poller wakes immediately with the command.
  const cmdPromise = reg.dispatchToDaemon(response.bridge.id, {
    commandId: 'cmd-live-1',
    capability: 'fs.read',
    target: '~/box/readme.md',
  })

  const pollOut = await pollPromise
  assert.equal(pollOut.response.status, 'command')
  if (pollOut.response.status === 'command') {
    assert.equal(pollOut.response.command.commandId, 'cmd-live-1')
  }

  // Daemon posts reply -> settles the caller's dispatchToDaemon promise.
  const settled = reg.daemonReply(response.secret, {
    commandId: 'cmd-live-1',
    ok: true,
    output: { content: 'hello from edge' },
  })
  assert.equal(settled, true)
  assert.deepEqual(await cmdPromise, { content: 'hello from edge' })
  assert.equal(
    reg.daemonReply(response.secret, { commandId: 'cmd-live-1', ok: true }),
    false,
    'duplicate/late reply returns false (410 gone)',
  )
})

test('scopeMatches rejects traversal segments and buildBridgeBootstrapPrompt POSIX-quotes metacharacters', async () => {
  const { scopeMatches } = await import('./bridgeScopes.ts')
  const { buildBridgeBootstrapPrompt } = await import('./bridgeRegistry.ts')
  assert.equal(scopeMatches('~/projects/app', '~/projects/app/src/index.ts'), true)
  assert.equal(scopeMatches('~/projects/app', '~/projects/app/../../etc/passwd'), false)
  assert.equal(scopeMatches('~/projects/app', '~/projects/app/./secret'), false)
  assert.equal(scopeMatches('~/projects/app', '~/projects/app\\..\\etc'), false)

  const prompt = buildBridgeBootstrapPrompt('https://app.example', 'Host $(whoami) `id` \'quote\'', 'br_live_abc')
  assert.ok(!prompt.includes('"--label'), 'no double-quoted shell interpolation on user label')
  assert.ok(prompt.includes(`--label 'Host $(whoami) \`id\` '\\''quote'\\'''`))
})
