/** Total-migration completeness lock (`Runner` → `Bridge`):
 *  Ensures no retired host-runner routes, contract types, or legacy modules
 *  linger alongside the new Layer-1 Bridge architecture. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { buildRouter } from '../server/routes/index.ts'
import { isServedSourceId } from '../contract/servedSnapshotIdentity.ts'
import { ROOT, read } from './helpers/source.ts'

test('retired host-runner modules are completely removed', () => {
  const retired = [
    'contract/agents.ts',
    'server/registry.ts',
    'server/journal.ts',
    'server/runner-runtime.ts',
    'server/runnerFs.ts',
    'server/runnerScopes.ts',
    'server/data/runners.ts',
    'src/components/HostsControl.tsx',
  ]
  for (const rel of retired) {
    assert.equal(existsSync(join(ROOT, ...rel.split('/'))), false, `${rel} must remain deleted`)
  }
})

test('the live route catalog serves /bridges* and zero /runners* endpoints', () => {
  const routes = buildRouter().list()
  assert.equal(
    routes.some((r) => r.pattern.startsWith('/runners')),
    false,
    'no /runners route remains registered',
  )
  assert.equal(
    routes.some((r) => r.pattern === '/bridges' && r.method === 'GET'),
    true,
    'GET /bridges is registered',
  )
  assert.equal(
    routes.some((r) => r.pattern === '/bridges' && r.method === 'POST'),
    true,
    'POST /bridges is registered',
  )
  assert.equal(
    routes.some((r) => r.pattern === '/bridge-connector' && r.method === 'GET'),
    true,
    'GET /bridge-connector is registered',
  )
})

test('served source identity and contract exports speak bridge: exclusively', () => {
  assert.equal(isServedSourceId('bridge:bridge-local'), true)
  assert.equal(isServedSourceId('bridge:bridge-local:workspace-fs'), true)
  assert.equal(isServedSourceId('runner:runner-local'), false)

  const fsContract = read(join(ROOT, 'contract', 'fs.ts'))
  assert.match(fsContract, /'ui-host'\s*\|\s*'bridge'\s*\|\s*'cloud'/)
  assert.doesNotMatch(fsContract, /'runner'/)
})
