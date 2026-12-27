/** Integration tests for the mediated Bridge capability-invocation route,
 *  through the real router + store + Bridge runtime. */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../store/index.ts'
import { call } from '../testkit/http.ts'

before(() => {
  store.attachContext('inv', { id: 'ctx-any', type: 'folder', label: 'any', scope: '*' })
  store.attachContext('inv', { id: 'ctx-projects', type: 'repo', label: 'projects', scope: '~/projects' })
})

test('invoke within the context scope and host grant returns output', async () => {
  const { status, json } = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'inv',
    contextId: 'ctx-projects',
    capability: 'fs.read',
    target: '~/projects/insights-dashboard/src-notes.md',
  })
  assert.equal(status, 200)
  assert.equal(json.bridgeId, 'bridge-local')
  assert.equal(json.capability, 'fs.read')
  assert.match(json.output.content, /insightsDashboard/)
})

test('invoke outside the context scope is 403 forbidden (mediation, D5)', async () => {
  const { status, json } = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'inv',
    contextId: 'ctx-projects',
    capability: 'fs.read',
    target: '~/elsewhere/secret.ts',
  })
  assert.equal(status, 403)
  assert.equal(json.error.code, 'forbidden')
})

test('invoke naming a context not attached to the session is 403 forbidden', async () => {
  const { status, json } = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'inv',
    contextId: 'ctx-absent',
    capability: 'fs.read',
    target: '~/projects/x.ts',
  })
  assert.equal(status, 403)
  assert.equal(json.error.code, 'forbidden')
})

test('invoke inside the context but outside the host grant is 403 forbidden (grant, D3)', async () => {
  const { status, json } = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'inv',
    contextId: 'ctx-any',
    capability: 'fs.read',
    target: '/etc/passwd',
  })
  assert.equal(status, 403)
  assert.equal(json.error.code, 'forbidden')
})

test('a commission-scoped invoke is walled to the Project-admitted file scopes (D12, OQ3)', async () => {
  await call('POST', '/bridges/register', {
    id: 'bridge-commissioned',
    label: 'C',
    host: 'h',
    capabilities: [{ type: 'fs.read', scopes: ['~/code'] }],
  })
  store.attachContext('cmsn', { id: 'ctx-code', type: 'folder', label: 'code', scope: '~/code' })
  const base = { sessionId: 'cmsn', contextId: 'ctx-code', capability: 'fs.read' as const }
  const id = 'commission-insights-default'

  const ok = await call('POST', '/bridges/bridge-commissioned/invoke', {
    ...base,
    target: '~/code/insights-web/main.ts',
    commissionId: id,
  })
  assert.equal(ok.status, 200)

  const denied = await call('POST', '/bridges/bridge-commissioned/invoke', {
    ...base,
    target: '~/code/other/secret.ts',
    commissionId: id,
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.json.error.code, 'forbidden')

  const unknown = await call('POST', '/bridges/bridge-commissioned/invoke', {
    ...base,
    target: '~/code/insights-web/main.ts',
    commissionId: 'nope',
  })
  assert.equal(unknown.status, 403)

  const legacy = await call('POST', '/bridges/bridge-commissioned/invoke', {
    ...base,
    target: '~/code/other/secret.ts',
  })
  assert.equal(legacy.status, 200)
})

test('a reader commission may read but not fire a write on the invoke path (D14)', async () => {
  const reader = store.createCommission({ agentId: 'agent-default', projectId: 'p-insights', role: 'reader' })
  await call('POST', '/bridges/register', {
    id: 'bridge-rw',
    label: 'RW',
    host: 'h',
    capabilities: [{ type: 'fs.write', scopes: ['~/code'] }, { type: 'fs.read', scopes: ['~/code'] }],
  })
  store.attachContext('role', { id: 'ctx-rw', type: 'folder', label: 'rw', scope: '~/code' })
  const base = { sessionId: 'role', contextId: 'ctx-rw' }
  const target = '~/code/insights-web/x.ts'

  const write = await call('POST', '/bridges/bridge-rw/invoke', {
    ...base,
    capability: 'fs.write',
    target,
    args: { content: 'x' },
    commissionId: reader.id,
  })
  assert.equal(write.status, 403)
  assert.equal(write.json.error.code, 'forbidden')

  const read = await call('POST', '/bridges/bridge-rw/invoke', {
    ...base,
    capability: 'fs.read',
    target,
    commissionId: reader.id,
  })
  assert.equal(read.status, 200)
})

test('invoke an unadvertised or offline or unknown Bridge returns 409/404/400', async () => {
  await call('POST', '/bridges/register', {
    id: 'bridge-term-only',
    label: 'T',
    host: 'h',
    capabilities: [{ type: 'terminal', scopes: ['*'] }],
  })
  const unadv = await call('POST', '/bridges/bridge-term-only/invoke', {
    sessionId: 'inv',
    contextId: 'ctx-any',
    capability: 'fs.read',
    target: '~/x',
  })
  assert.equal(unadv.status, 409)
  assert.equal(unadv.json.error.code, 'capability_unavailable')

  await call('POST', '/bridges/register', {
    id: 'bridge-going-offline',
    label: 'O',
    host: 'h',
    capabilities: [{ type: 'terminal', scopes: ['*'] }],
  })
  await call('DELETE', '/bridges/bridge-going-offline/session')
  const off = await call('POST', '/bridges/bridge-going-offline/invoke', {
    sessionId: 'inv',
    contextId: 'ctx-any',
    capability: 'terminal',
    target: 'ls',
  })
  assert.equal(off.status, 409)
  assert.equal(off.json.error.code, 'capability_unavailable')

  assert.equal(
    (await call('POST', '/bridges/ghost/invoke', { sessionId: 'inv', contextId: 'ctx-any', capability: 'terminal', target: 'ls' })).status,
    404,
  )
  assert.equal(
    (await call('POST', '/bridges/bridge-local/invoke', { sessionId: 'inv', contextId: 'ctx-any', target: '~/x' })).status,
    400,
  )
  assert.equal(
    (await call('POST', '/bridges/bridge-local/invoke', { capability: 'fs.read', target: '~/projects/x.ts' })).status,
    400,
  )
})

test('ResourceGuardian: non-monotonic write is escrow-blocked across sessions, monotonic read is free, failed invoke preserves pre-existing hold', async () => {
  store.attachContext('gX', { id: 'shared-res', type: 'repo', label: 'shared', scope: '*' })
  store.attachContext('gY', { id: 'shared-res', type: 'repo', label: 'shared', scope: '*' })

  const wx = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'gX',
    contextId: 'shared-res',
    capability: 'fs.write',
    target: '~/projects/f.ts',
    args: { content: 'x' },
  })
  assert.equal(wx.status, 200)

  const wy = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'gY',
    contextId: 'shared-res',
    capability: 'fs.write',
    target: '~/projects/f.ts',
    args: { content: 'y' },
  })
  assert.equal(wy.status, 409)
  assert.equal(wy.json.error.code, 'conflict')

  // Monotonic read while X holds write lock succeeds!
  const ry = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'gY',
    contextId: 'shared-res',
    capability: 'fs.read',
    target: '~/projects/TODO.md',
  })
  assert.equal(ry.status, 200)

  const status = await call('GET', '/resources/shared-res')
  const held = status.json.active.find((r: any) => r.holder === 'gX')
  assert.ok(held)
  await call('POST', `/reservations/${held.id}/release`)
  const wy2 = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'gY',
    contextId: 'shared-res',
    capability: 'fs.write',
    target: '~/projects/f.ts',
    args: { content: 'y' },
  })
  assert.equal(wy2.status, 200)
})
