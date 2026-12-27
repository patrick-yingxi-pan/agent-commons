/** Served Bridge filesystem authority follows the Bridge's advertised grants.
 *  The configured logical root remains ~/projects -> sample-runner-host; a
 *  narrower grant filters the fixed tree and does not silently re-root it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LOCAL_BRIDGE_SEED } from '../data/bridges.ts'
import { store } from '../store/index.ts'
import { call, callRaw } from '../testkit/http.ts'

const bridgeId = 'bridge-local'
const source = `bridge:${bridgeId}`
const rootScope = '~/projects'
const narrowScope = '~/projects/insights-dashboard'

function enrollmentHeaders(): Record<string, string> {
  const token = process.env.BRIDGE_ENROLL_TOKEN
  return token ? { 'x-bridge-token': token } : {}
}

async function setCapabilities(capabilities: unknown[]) {
  return call('PATCH', `/bridges/${bridgeId}/capabilities`, { capabilities }, enrollmentHeaders())
}

function fsUrl(route: string, path?: string): string {
  return `/fs/${route}?source=${encodeURIComponent(source)}${path === undefined ? '' : `&path=${encodeURIComponent(path)}`}`
}

test('served Bridge filesystem routes honor advertised grants and fixed logical mapping', async (t) => {
  const original = LOCAL_BRIDGE_SEED.capabilities.map((capability) => ({
    type: capability.type,
    scopes: [...capability.scopes],
  }))
  t.after(async () => {
    const restored = await setCapabilities(original)
    assert.equal(restored.status, 200)
  })

  const revoked = await setCapabilities([])
  assert.equal(revoked.status, 200)
  const sources = await call('GET', '/fs/sources')
  const revokedRequests = await Promise.all([
    call('GET', fsUrl('catalog')),
    call('GET', fsUrl('folder', 'insights-dashboard')),
    call('GET', fsUrl('text', 'TODO.md')),
    callRaw('GET', fsUrl('content', 'TODO.md')),
  ])
  assert.deepEqual(revokedRequests.map((response) => response.status), [404, 404, 404, 404])
  assert.equal(sources.json.some((entry: { id: string }) => entry.id === source), false)

  const listOnly = await setCapabilities([{ type: 'fs.list', scopes: [rootScope] }])
  assert.equal(listOnly.status, 200)
  const listCatalog = await call('GET', fsUrl('catalog'))
  const listText = await call('GET', fsUrl('text', 'TODO.md'))
  assert.deepEqual([listCatalog.status, listText.status], [200, 404])

  const readOnly = await setCapabilities([{ type: 'fs.read', scopes: [rootScope] }])
  assert.equal(readOnly.status, 200)
  const readCatalog = await call('GET', fsUrl('catalog'))
  const readText = await call('GET', fsUrl('text', 'TODO.md'))
  assert.deepEqual([readCatalog.status, readText.status], [404, 200])

  const narrow = await setCapabilities([
    { type: 'fs.read', scopes: [narrowScope] },
    { type: 'fs.list', scopes: [narrowScope] },
  ])
  assert.equal(narrow.status, 200)
  const narrowCatalog = await call('GET', fsUrl('catalog'))
  const narrowTodo = await call('GET', fsUrl('text', 'TODO.md'))
  assert.deepEqual([narrowCatalog.status, narrowTodo.status], [200, 404])
  assert.deepEqual(narrowCatalog.json.files, [])

  store.attachContext('auth-refactor', {
    id: 'ctx-bridge-authority-narrow',
    type: 'folder',
    label: 'insights-dashboard',
    scope: narrowScope,
  })
  const nestedRead = await call('POST', `/bridges/${bridgeId}/invoke`, {
    sessionId: 'auth-refactor',
    contextId: 'ctx-bridge-authority-narrow',
    capability: 'fs.read',
    target: `${narrowScope}/src-notes.md`,
    commandId: 'cmd-bridge-fs-authority-nested-read',
  })
  assert.equal(nestedRead.status, 200)
  assert.match(nestedRead.json.output.content, /src-notes|insights/i)
})
