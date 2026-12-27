/** The Bridge filesystem source — a provisioned Bridge's host root browsed
 *  through `/fs/*?source=bridge:<id>` and read through mediated `/bridges/:id/invoke`. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../store/index.ts'
import { call } from '../testkit/http.ts'
import { runCapability } from '../bridgeRuntime.ts'

test('GET /fs/sources includes the seeded co-located Bridge with provenance', async () => {
  const r = await call('GET', '/fs/sources')
  const bridged = r.json.find((s: any) => s.id === 'bridge:bridge-local')
  assert.ok(bridged, 'the co-located Bridge is a served filesystem source')
  assert.equal(bridged.kind, 'bridge')
  assert.equal(bridged.bridgeId, 'bridge-local')
  assert.equal(bridged.bridge?.id, 'bridge-local')
})

test('GET /fs/catalog and /fs/text on bridge:bridge-local serve real host files and revoke when unprovisioned', async (t) => {
  const cat = await call('GET', '/fs/catalog?source=bridge:bridge-local')
  assert.equal(cat.status, 200)
  assert.ok(cat.json.files.map((f: any) => f.name).includes('TODO.md'))
  assert.ok(cat.json.photos.map((p: any) => p.name).includes('screenshot.svg'))
  assert.ok(cat.json.folders.map((d: any) => d.name).includes('insights-dashboard'))

  const txt = await call('GET', '/fs/text?source=bridge:bridge-local&path=TODO.md')
  assert.equal(txt.status, 200)
  assert.match(txt.json.text, /insights/i)

  assert.equal((await call('GET', '/fs/catalog?source=bridge:nope')).status, 404)

  // Unprovisioning workspace-fs on bridge-local immediately closes served FS access!
  const before = store.getBridge('bridge-local')!
  t.after(() => {
    const latest = store.getBridge('bridge-local')!
    store.updateBridge(store.defaultTenantId(), 'bridge-local', {
      provisions: [{ offeringId: 'workspace-fs', provisioned: true }],
      expectedRevision: latest.configurationRevision,
    })
  })
  store.updateBridge(store.defaultTenantId(), 'bridge-local', {
    provisions: [{ offeringId: 'workspace-fs', provisioned: false }],
    expectedRevision: before.configurationRevision,
  })
  assert.equal((await call('GET', '/fs/sources')).json.some((s: any) => s.id === 'bridge:bridge-local'), false)
  assert.equal((await call('GET', '/fs/catalog?source=bridge:bridge-local')).status, 404)
})

test('mediated invoke: fs.read and fs.list on bridge-local return real host bytes and journal effects', async () => {
  store.attachContext('auth-refactor', {
    id: 'ctx-bridge-fs',
    type: 'folder',
    label: 'projects',
    scope: '~/projects',
  })

  const r = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'auth-refactor',
    contextId: 'ctx-bridge-fs',
    capability: 'fs.read',
    target: '~/projects/TODO.md',
    commandId: 'cmd-bridge-fs-read-todo',
  })
  assert.equal(r.status, 200)
  assert.equal(r.json.capability, 'fs.read')
  assert.match(r.json.output.content, /insights/i)

  const list = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'auth-refactor',
    contextId: 'ctx-bridge-fs',
    capability: 'fs.list',
    target: '~/projects/insights-dashboard',
    commandId: 'cmd-bridge-fs-list-insights',
  })
  assert.equal(list.status, 200)
  assert.ok((list.json.output.entries ?? []).some((e: any) => e.name === 'src-notes.md'))

  const log = await call('GET', '/bridges/bridge-local/effects')
  assert.ok(log.json.some((e: any) => e.commandId === 'cmd-bridge-fs-read-todo'))
  assert.ok(log.json.some((e: any) => e.commandId === 'cmd-bridge-fs-list-insights'))
})

test('mapped Bridge read/list refusals return 409 capability_unavailable without fake effects; unmapped Bridge keeps deterministic mock', async () => {
  store.attachContext('auth-refactor', {
    id: 'ctx-bridge-fs-missing',
    type: 'folder',
    label: 'projects',
    scope: '~/projects',
  })
  const missing = await call('POST', '/bridges/bridge-local/invoke', {
    sessionId: 'auth-refactor',
    contextId: 'ctx-bridge-fs-missing',
    capability: 'fs.read',
    target: '~/projects/does-not-exist.txt',
    commandId: 'cmd-bridge-missing-file',
  })
  assert.equal(missing.status, 409)
  assert.equal(missing.json.error.code, 'capability_unavailable')
  const log = await call('GET', '/bridges/bridge-local/effects')
  assert.ok(!log.json.some((e: any) => e.commandId === 'cmd-bridge-missing-file'))

  const mockResult = runCapability(
    { id: 'bridge-unmapped-fixture', capabilities: [{ type: 'fs.read', scopes: ['~/projects'] }] },
    { capability: 'fs.read', target: '~/projects/missing.txt' },
  )
  assert.deepEqual(mockResult.output, {
    encoding: 'utf-8',
    content: '// mock contents of ~/projects/missing.txt\n',
  })
})
