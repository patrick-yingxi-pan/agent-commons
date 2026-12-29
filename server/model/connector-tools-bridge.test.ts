/** Unit locks for Bridge-projected `mcp` and `connector` tool derivation (`A3-4`):
 *  - Provisioned `bridge-context-*` MCP offerings derive callable `mcp__<slug>__<tool>`
 *    definitions from `off.descriptor.tools` (via `projectedConnectorDetail`).
 *  - Provisioned `bridge-context-*` connector offerings derive `connector__<slug>__list`.
 *  - Unprovisioned or unknown `bridge-context-*` contexts expose 0 tools and can never
 *    borrow static fixture tools by imitating a fixture label like "MCP · filesystem". */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BridgeRegistry } from '../bridgeRegistry.ts'
import { deriveConnectorTools, registerBridgeConnectorDetailResolver } from './connectorTools.ts'

test('deriveConnectorTools derives real MCP and connector tools from provisioned Bridge offerings and 0 when unprovisioned', (t) => {
  const reg = new BridgeRegistry(() => {}, () => 'tenant-acme')
  registerBridgeConnectorDetailResolver((contextId, tenantId) => {
    const resolved = reg.resolveProjectedContext(contextId, tenantId)
    if (!resolved || (resolved.bridge.tenantId && resolved.bridge.tenantId !== tenantId)) return undefined
    return reg.projectedConnectorDetail(contextId, tenantId)
  })
  t.after(() => {
    registerBridgeConnectorDetailResolver(undefined)
  })

  const { response } = reg.createPaired({
    tenantId: 'tenant-acme',
    input: {
      label: 'Warehouse Edge',
      host: 'warehouse.local',
      offerings: [
        {
          offeringId: 'pg-mcp',
          family: 'mcp',
          label: 'MCP · filesystem', // Intentionally collides with static fixture label to test spoofing wall!
          detail: 'stdio MCP',
          scopes: ['pg_select', 'pg_delete_row'],
          monotonic: false,
          deliveryMode: 'live',
          descriptor: {
            family: 'mcp',
            transport: 'stdio',
            tools: [
              { name: 'pg_select', description: 'Run read-only SELECT query.' },
              { name: 'pg_delete_row', description: 'Delete a row by primary key.' },
            ],
          },
        },
        {
          offeringId: 'erp-conn',
          family: 'connector',
          label: 'Edge ERP',
          detail: 'private ERP connector',
          scopes: ['invoices', 'ledgers'],
          monotonic: true,
          deliveryMode: 'live',
          descriptor: {
            family: 'connector',
            connectorKind: 'connector',
            itemsLabel: 'Tables',
            items: [{ label: 'invoices' }, { label: 'ledgers' }],
          },
        },
      ],
    },
    serverOrigin: 'http://127.0.0.1:8787',
  })

  const mcpCtxId = response.bridge.provisions.find((p) => p.offeringId === 'pg-mcp')!.projectedId
  const connCtxId = response.bridge.provisions.find((p) => p.offeringId === 'erp-conn')!.projectedId

  const attachedContexts = [
    { id: mcpCtxId, type: 'mcp', label: 'MCP · filesystem', scope: '*' },
    { id: connCtxId, type: 'connector', label: 'Edge ERP', scope: '*' },
  ]

  // 1. Before provisioning: BOTH Bridge contexts expose ZERO tools (never falling back to static filesystem fixture!).
  const unprovisioned = deriveConnectorTools(attachedContexts, { tenantId: 'tenant-acme' })
  assert.deepEqual(unprovisioned.definitions, [])
  assert.equal(unprovisioned.bindings.size, 0)

  // 2. Provision both offerings -> derive exact bridged MCP tools + bridged connector list tool!
  reg.update('tenant-acme', response.bridge.id, {
    provisions: [
      { offeringId: 'pg-mcp', provisioned: true },
      { offeringId: 'erp-conn', provisioned: true },
    ],
    expectedRevision: 0,
  })

  const provisioned = deriveConnectorTools(attachedContexts, { tenantId: 'tenant-acme' })
  assert.deepEqual(deriveConnectorTools(attachedContexts, { tenantId: 'tenant-foreign' }).definitions, [])
  assert.deepEqual(deriveConnectorTools(attachedContexts).definitions, [])
  assert.deepEqual(
    provisioned.definitions.map((d) => d.name),
    [
      'mcp__filesystem__pg_select',
      'mcp__filesystem__pg_delete_row',
      'connector__edge_erp__list',
    ],
  )
  assert.equal(provisioned.bindings.get('mcp__filesystem__pg_select')?.kind, 'read')
  assert.equal(provisioned.bindings.get('mcp__filesystem__pg_delete_row')?.kind, 'action')
  assert.equal(provisioned.bindings.get('connector__edge_erp__list')?.kind, 'read')
  assert.match(
    provisioned.definitions[0]?.description ?? '',
    /Run read-only SELECT query/,
  )
})
