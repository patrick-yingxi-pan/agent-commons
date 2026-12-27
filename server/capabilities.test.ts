/** Unit tests for the Bridge runtime (`server/bridgeRuntime.ts` + `server/bridgeScopes.ts`)
 *  — scope matching, grant enforcement, and deterministic fulfilment. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CapabilityError, runCapability } from './bridgeRuntime.ts'
import { isGranted, scopeMatches } from './bridgeScopes.ts'
import type { BridgeCapability } from '../contract/index.ts'

const bridge: { id: string; capabilities: BridgeCapability[] } = {
  id: 'b1',
  capabilities: [
    { type: 'fs.read', scopes: ['~/projects'] },
    { type: 'fs.write', scopes: ['~/projects/out'] },
    { type: 'terminal', scopes: ['*'] },
  ],
}

test('scopeMatches: wildcard, exact, and path-boundary semantics', () => {
  assert.equal(scopeMatches('*', '/anything'), true)
  assert.equal(scopeMatches('~/projects', '~/projects'), true)
  assert.equal(scopeMatches('~/projects', '~/projects/app'), true)
  assert.equal(scopeMatches('~/projects', '~/projects-secret'), false)
  assert.equal(scopeMatches('~/projects', '~/other'), false)
})

test('isGranted reflects advertised capability + scope', () => {
  assert.equal(isGranted(bridge, 'fs.read', '~/projects/app/main.ts'), true)
  assert.equal(isGranted(bridge, 'fs.read', '/etc/passwd'), false)
  assert.equal(isGranted(bridge, 'process', '~/projects'), false)
})

test('runCapability fulfils fs.read, fs.write, and terminal within scope', () => {
  const r = runCapability(bridge, { capability: 'fs.read', target: '~/projects/app/main.ts' })
  assert.equal(r.bridgeId, 'b1')
  assert.equal(r.capability, 'fs.read')
  assert.match((r.output as { content: string }).content, /mock contents of/)

  const w = runCapability(bridge, {
    capability: 'fs.write',
    target: '~/projects/out/log.txt',
    args: { content: 'hello' },
  })
  assert.deepEqual(w.output, { written: true, bytes: 5, target: '~/projects/out/log.txt' })

  const t = runCapability(bridge, { capability: 'terminal', target: 'npm test' })
  assert.equal((t.output as { exitCode: number }).exitCode, 0)
})

test('runCapability enforces forbidden vs capability_unavailable boundaries', () => {
  assert.throws(
    () => runCapability(bridge, { capability: 'fs.read', target: '/etc/passwd' }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'forbidden',
  )
  assert.throws(
    () => runCapability(bridge, { capability: 'process', target: '~/projects' }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'capability_unavailable',
  )
  assert.throws(
    () => runCapability(bridge, { capability: 'fs.write', target: '~/projects/app/x', args: {} }),
    (err: unknown) => err instanceof CapabilityError && err.code === 'forbidden',
  )
})
