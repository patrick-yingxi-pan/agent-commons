/** Bridge-backed `connectorToolRuntime` and `executeConnectorActivity` lock (`A3-4`):
 *  Verifies that `bridge-context-*` MCP and connector calls (both immediate reads and
 *  owner-confirmed action activities) dispatch `mcp.call` / `connector.call` over an
 *  online paired Bridge daemon — including under `DEPLOYMENT_PROFILE=release` where
 *  static fixtures fail closed — and refuse immediately when unprovisioned or offline. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from './store/index.ts'
import { connectorToolRuntime, executeConnectorActivity } from './connectorRuntime.ts'
import { deriveConnectorTools, runConnectorTool } from './model/connectorTools.ts'

test('connectorToolRuntime dispatches mcp.call and connector.call through an online paired Bridge daemon even in release mode', async () => {
  const tenantId = 'tenant-conn-runtime-bridge'
  const created = store.createBridge(
    tenantId,
    {
      label: 'Runtime Edge Daemon',
      host: 'runtime-edge.local',
      offerings: [
        {
          offeringId: 'live-mcp',
          family: 'mcp',
          label: 'Live Analytics MCP',
          detail: 'http MCP',
          scopes: ['query_metrics', 'delete_metric'],
          monotonic: false,
          deliveryMode: 'live',
          descriptor: {
            family: 'mcp',
            transport: 'http',
            tools: [
              { name: 'query_metrics', description: 'Read metrics' },
              { name: 'delete_metric', description: 'Delete metric' },
            ],
          },
        },
        {
          offeringId: 'live-conn',
          family: 'connector',
          label: 'Live CRM Connector',
          detail: 'edge CRM',
          scopes: ['accounts'],
          monotonic: true,
          deliveryMode: 'live',
          descriptor: {
            family: 'connector',
            connectorKind: 'connector',
            itemsLabel: 'Objects',
            items: [{ label: 'accounts' }],
          },
        },
      ],
    },
    { serverOrigin: 'http://127.0.0.1:8787' },
  )

  const bridgeId = created.bridge.id
  const secret = created.secret
  const provisioned = store.updateBridge(tenantId, bridgeId, {
    provisions: [
      { offeringId: 'live-mcp', provisioned: true },
      { offeringId: 'live-conn', provisioned: true },
    ],
    expectedRevision: 0,
  })
  const mcpCtxId = provisioned.provisions.find((p) => p.offeringId === 'live-mcp')!.projectedId
  const connCtxId = provisioned.provisions.find((p) => p.offeringId === 'live-conn')!.projectedId

  const contexts = [
    { id: mcpCtxId, type: 'mcp', label: 'Live Analytics MCP', scope: '*' },
    { id: connCtxId, type: 'connector', label: 'Live CRM Connector', scope: '*' },
  ]
  const derived = deriveConnectorTools(contexts, { tenantId })
  assert.equal(derived.definitions.length, 3)
  // Foreign or missing tenant sees zero tools for tenant-owned Bridge contexts.
  assert.equal(deriveConnectorTools(contexts, { tenantId: 'tenant-foreign-attacker' }).definitions.length, 0)
  assert.equal(deriveConnectorTools(contexts).definitions.length, 0)

  // Release-profile runtime: static fixtures fail closed, but live paired Bridge daemon succeeds!
  const releaseRuntime = connectorToolRuntime({ DEPLOYMENT_PROFILE: 'release' })

  // 1. Before daemon comes online -> fails closed with connector_unavailable.
  const offlineRead = await runConnectorTool(
    'mcp__live_analytics_mcp__query_metrics',
    derived.bindings,
    'act-offline-1',
    { metric: 'dau' },
    releaseRuntime,
  )
  assert.equal(offlineRead?.status, 'failed')
  assert.equal(offlineRead?.failure?.code, 'connector_unavailable')

  // 2. Connect daemon poller and execute read MCP tool -> dispatches mcp.call to daemon!
  const firstPoll = store.pollBridgeDaemon(secret, {
    host: 'runtime-edge.local',
    offerings: created.bridge.offerings,
    capabilities: created.bridge.capabilities,
    waitMs: 5_000,
  })

  const mcpReadPromise = runConnectorTool(
    'mcp__live_analytics_mcp__query_metrics',
    derived.bindings,
    'act-live-mcp-read',
    { window: '7d' },
    releaseRuntime,
  )

  const cmd1 = await firstPoll
  assert.equal(cmd1.status, 'command')
  if (cmd1.status === 'command') {
    assert.equal(cmd1.command.capability, 'mcp.call')
    assert.equal(cmd1.command.target, 'query_metrics')
    assert.deepEqual(cmd1.command.args, { window: '7d' })
    store.replyBridgeDaemon(secret, {
      commandId: cmd1.command.commandId,
      ok: true,
      output: { content: [{ type: 'text', text: '7d DAU = 14,280' }] },
    })
  }
  const mcpReadDone = await mcpReadPromise
  assert.equal(mcpReadDone?.status, 'done')
  assert.equal(mcpReadDone?.summary, '7d DAU = 14,280')

  // 3. Interactive action MCP tool proposes first, then executeConnectorActivity dispatches on owner confirmation!
  const proposed = await runConnectorTool(
    'mcp__live_analytics_mcp__delete_metric',
    derived.bindings,
    'act-live-mcp-write',
    { metricId: 'm-99' },
    releaseRuntime,
  )
  assert.equal(proposed?.status, 'proposed')

  const secondPoll = store.pollBridgeDaemon(secret, { host: 'runtime-edge.local', waitMs: 5_000 })
  // Foreign tenant confirmation attempt fails closed without touching the daemon poller!
  const foreignConfirm = await executeConnectorActivity(proposed!, releaseRuntime, { tenantId: 'tenant-foreign-attacker' })
  assert.equal(foreignConfirm.ok, false)

  const confirmPromise = executeConnectorActivity(proposed!, releaseRuntime, { tenantId })
  const cmd2 = await secondPoll
  assert.equal(cmd2.status, 'command')
  if (cmd2.status === 'command') {
    assert.equal(cmd2.command.capability, 'mcp.call')
    assert.equal(cmd2.command.target, 'delete_metric')
    assert.deepEqual(cmd2.command.args, { metricId: 'm-99' })
    store.replyBridgeDaemon(secret, {
      commandId: cmd2.command.commandId,
      ok: true,
      output: { summary: 'Deleted metric m-99 on edge' },
    })
  }
  const confirmed = await confirmPromise
  assert.equal(confirmed.ok, true)
  if (confirmed.ok) assert.equal(confirmed.summary, 'Deleted metric m-99 on edge')

  // 4. Connector list read dispatches connector.call to daemon!
  const thirdPoll = store.pollBridgeDaemon(secret, { host: 'runtime-edge.local', waitMs: 5_000 })
  const connReadPromise = runConnectorTool(
    'connector__live_crm_connector__list',
    derived.bindings,
    'act-live-conn-list',
    { limit: 2 },
    releaseRuntime,
  )
  const cmd3 = await thirdPoll
  assert.equal(cmd3.status, 'command')
  if (cmd3.status === 'command') {
    assert.equal(cmd3.command.capability, 'connector.call')
    assert.equal(cmd3.command.target, 'accounts')
    store.replyBridgeDaemon(secret, {
      commandId: cmd3.command.commandId,
      ok: true,
      output: { summary: 'CRM accounts: Acme Corp, Globex' },
    })
  }
  const connDone = await connReadPromise
  assert.equal(connDone?.status, 'done')
  assert.equal(connDone?.summary, 'CRM accounts: Acme Corp, Globex')
})
