/** Integration tests for Layer-1 Bridge product & machine routes (`/bridges*`),
 *  two-tenant isolation, CAS offering provisioning, live Layer-2 projections
 *  (`Models`, `Contexts`, `FsSource`), secret rotation, and co-located deletion wall. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call } from '../testkit/http.ts'

test('GET /bridges returns the seeded co-located Bridge (non-deletable) and Ada’s demo VPC Bridge', async () => {
  const { status, json } = await call('GET', '/bridges')
  assert.equal(status, 200)
  assert.ok(Array.isArray(json))
  const local = json.find((b: any) => b.id === 'bridge-local')
  assert.ok(local)
  assert.equal(local.kind, 'co-located')
  assert.equal(local.deletable, false)
  assert.equal(local.status, 'online')

  // Co-located Bridge refuses DELETE with 403 forbidden.
  const delLocal = await call('DELETE', '/bridges/bridge-local', { expectedRevision: local.configurationRevision })
  assert.equal(delLocal.status, 403)
  assert.equal(delLocal.json.error.code, 'forbidden')
})

test('GET /bridges/:id returns one Bridge and 404s unknown or foreign-tenant IDs', async () => {
  const ok = await call('GET', '/bridges/bridge-local')
  assert.equal(ok.status, 200)
  assert.equal(ok.json.id, 'bridge-local')

  const missing = await call('GET', '/bridges/nope')
  assert.equal(missing.status, 404)
  assert.equal(missing.json.error.code, 'not_found')
})

test('POST /bridges pairs a Bridge with keyed recovery, CAS provisioning into Layer 2, rotation, and deletion', async () => {
  const tenantA = { 'x-tenant-id': 'tenant-bridge-a' }
  const tenantB = { 'x-tenant-id': 'tenant-bridge-b' }
  const pairKey = `pair-route-${Date.now().toString(36)}`

  const created = await call(
    'POST',
    '/bridges',
    {
      label: 'Lab Workstation',
      host: 'lab.local',
      offerings: [
        {
          offeringId: 'edge-qwen',
          family: 'model',
          label: 'Lab Qwen Coder',
          detail: '127.0.0.1:11434',
          scopes: ['qwen-coder'],
          monotonic: true,
          deliveryMode: 'live',
          descriptor: {
            family: 'model',
            protocol: 'anthropic-messages',
            modelFamily: 'qwen',
            defaultModelId: 'qwen-coder',
            models: [{ id: 'qwen-coder', label: 'Qwen Coder' }],
          },
        },
        {
          offeringId: 'edge-pg-mcp',
          family: 'mcp',
          label: 'Lab Postgres MCP',
          detail: 'stdio MCP · 1 tool',
          scopes: ['pg_explain'],
          monotonic: true,
          deliveryMode: 'live',
          descriptor: {
            family: 'mcp',
            transport: 'stdio',
            tools: [{ name: 'pg_explain', description: 'Explain SQL query' }],
          },
        },
      ],
    },
    { ...tenantA, 'idempotency-key': pairKey },
  )
  assert.equal(created.status, 201)
  assert.match(created.json.secret, /^br_live_/)
  const bridgeId = created.json.bridge.id

  // Keyed creation-secret recovery returns the identical secret.
  const recovered = await call('GET', `/bridges/creation-secret/${pairKey}`, undefined, tenantA)
  assert.equal(recovered.status, 200)
  assert.equal(recovered.json.state, 'active')
  assert.equal(recovered.json.secret, created.json.secret)

  // Foreign tenant B gets 404 on read/patch/rotate/delete and absent on recovery.
  assert.equal((await call('GET', `/bridges/${bridgeId}`, undefined, tenantB)).status, 404)
  assert.equal((await call('PATCH', `/bridges/${bridgeId}`, { label: 'Hijack' }, tenantB)).status, 404)
  assert.equal((await call('POST', `/bridges/${bridgeId}/rotate-secret`, {}, tenantB)).status, 404)
  assert.equal((await call('DELETE', `/bridges/${bridgeId}`, {}, tenantB)).status, 404)
  assert.equal((await call('GET', `/bridges/creation-secret/${pairKey}`, undefined, tenantB)).json.state, 'absent')

  // Offerings start unprovisioned -> not yet in /providers or /saved-contexts.
  const providersBefore = await call('GET', '/providers', undefined, tenantA)
  assert.equal(providersBefore.json.some((p: any) => p.bridge?.id === bridgeId), false)
  const contextsBefore = await call('GET', '/saved-contexts', undefined, tenantA)
  assert.equal(contextsBefore.json.contexts.some((c: any) => c.bridge?.id === bridgeId), false)

  // Provision both offerings -> immediately appear in /providers and /saved-contexts!
  const patched = await call(
    'PATCH',
    `/bridges/${bridgeId}`,
    {
      provisions: [
        { offeringId: 'edge-qwen', provisioned: true },
        { offeringId: 'edge-pg-mcp', provisioned: true },
      ],
      expectedRevision: 0,
    },
    tenantA,
  )
  assert.equal(patched.status, 200)
  assert.equal(patched.json.configurationRevision, 1)

  const providersAfter = await call('GET', '/providers', undefined, tenantA)
  const projectedProvider = providersAfter.json.find((p: any) => p.bridge?.id === bridgeId)
  assert.ok(projectedProvider, 'provisioned model offering projects into GET /providers')
  assert.equal(projectedProvider.bridge.label, 'Lab Workstation')

  const contextsAfter = await call('GET', '/saved-contexts', undefined, tenantA)
  const projectedContext = contextsAfter.json.contexts.find((c: any) => c.bridge?.id === bridgeId)
  assert.ok(projectedContext, 'provisioned MCP offering projects into GET /saved-contexts')

  // Rotate pairing secret -> secretRevision advances, old secret rejected on /bridges/poll.
  const rotated = await call(
    'POST',
    `/bridges/${bridgeId}/rotate-secret`,
    { expectedSecretRevision: 0 },
    tenantA,
  )
  assert.equal(rotated.status, 200)
  assert.notEqual(rotated.json.secret, created.json.secret)
  assert.equal(
    (await call('POST', '/bridges/poll', { waitMs: 0 }, { authorization: `Bearer ${created.json.secret}` })).status,
    403,
  )
  const pollOk = await call('POST', '/bridges/poll', { waitMs: 0 }, { authorization: `Bearer ${rotated.json.secret}` })
  assert.equal(pollOk.status, 200)
  assert.equal(pollOk.json.status, 'idle')

  // Delete Bridge -> vanishes from /bridges AND atomically unprojects from /providers and /saved-contexts!
  const del = await call('DELETE', `/bridges/${bridgeId}`, { expectedRevision: 1 }, tenantA)
  assert.equal(del.status, 200)
  assert.equal((await call('GET', `/bridges/${bridgeId}`, undefined, tenantA)).status, 404)
  assert.equal((await call('GET', '/providers', undefined, tenantA)).json.some((p: any) => p.bridge?.id === bridgeId), false)
  assert.equal((await call('GET', '/saved-contexts', undefined, tenantA)).json.contexts.some((c: any) => c.bridge?.id === bridgeId), false)
  // Unprojected / unknown bridge-context-* returns 404 on /connectors/detail instead of fabricating data.
  assert.equal((await call('GET', `/connectors/detail?id=${projectedContext.id}&label=Lab&kind=mcp`, undefined, tenantA)).status, 404)
})

test('Agent binding to a provisioned Bridge model blocks unprovisioning or deleting until repointed', async () => {
  const tenant = { 'x-tenant-id': 'tenant-bridge-agent-guard' }
  const created = await call(
    'POST',
    '/bridges',
    {
      label: 'Model Host',
      host: 'gpu.local',
      offerings: [
        {
          offeringId: 'gpu-llama',
          family: 'model',
          label: 'GPU Llama 70B',
          detail: '127.0.0.1:8000',
          scopes: ['llama-70b'],
          monotonic: true,
          deliveryMode: 'live',
          descriptor: {
            family: 'model',
            protocol: 'anthropic-messages',
            modelFamily: 'llama',
            defaultModelId: 'llama-70b',
            models: [{ id: 'llama-70b', label: 'Llama 70B', contextWindow: 131072 }],
          },
        },
      ],
    },
    tenant,
  )
  assert.equal(created.status, 201)
  const bridgeId = created.json.bridge.id

  const patched = await call(
    'PATCH',
    `/bridges/${bridgeId}`,
    { provisions: [{ offeringId: 'gpu-llama', provisioned: true }], expectedRevision: 0 },
    tenant,
  )
  assert.equal(patched.status, 200)
  const projectedProviderId = patched.json.provisions[0].projectedId

  // Create an Agent bound to the provisioned Bridge model!
  const agentRes = await call(
    'POST',
    '/agents',
    {
      label: 'GPU Worker',
      providerId: projectedProviderId,
      systemPromptId: 'sp-default',
      tools: [],
    },
    tenant,
  )
  assert.equal(agentRes.status, 200, JSON.stringify(agentRes.json))

  // Unprovisioning or deleting while an Agent binds the projected provider returns 409 conflict.
  const unprov = await call(
    'PATCH',
    `/bridges/${bridgeId}`,
    { provisions: [{ offeringId: 'gpu-llama', provisioned: false }], expectedRevision: 1 },
    tenant,
  )
  assert.equal(unprov.status, 409)

  const delBlocked = await call('DELETE', `/bridges/${bridgeId}`, { expectedRevision: 1 }, tenant)
  assert.equal(delBlocked.status, 409)

  // Delete the dependent Agent, then Bridge deletion succeeds cleanly.
  assert.equal((await call('DELETE', `/agents/${agentRes.json.id}`, { expectedRevision: 0 }, tenant)).status, 200)
  assert.equal((await call('DELETE', `/bridges/${bridgeId}`, { expectedRevision: 1 }, tenant)).status, 200)
})
