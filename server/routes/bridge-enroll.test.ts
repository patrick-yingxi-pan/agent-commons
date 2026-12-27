/** Bridge machine enrollment auth: when `BRIDGE_ENROLL_TOKEN` is set, direct
 *  machine callbacks (`/bridges/register`, `/bridges/:id/heartbeat`,
 *  `/bridges/:id/capabilities`, `/bridges/:id/session`, `/bridges/:id/sync`)
 *  require the token via `Authorization: Bearer` or `x-bridge-token`. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call } from '../testkit/http.ts'

const body = { label: 'Laptop', host: 'localhost', capabilities: [] as unknown[] }

test('POST /bridges/register is open when no BRIDGE_ENROLL_TOKEN is configured', async () => {
  delete process.env.BRIDGE_ENROLL_TOKEN
  const r = await call('POST', '/bridges/register', { ...body, id: 'enroll-open' })
  assert.equal(r.status, 200)
  assert.equal(r.json.id, 'enroll-open')
})

test('POST /bridges/register requires a valid token when BRIDGE_ENROLL_TOKEN is set', async () => {
  process.env.BRIDGE_ENROLL_TOKEN = 'secret-xyz'
  try {
    const missing = await call('POST', '/bridges/register', { ...body, id: 'e1' })
    assert.equal(missing.status, 403)
    assert.equal(missing.json.error.code, 'forbidden')

    const wrong = await call('POST', '/bridges/register', { ...body, id: 'e2' }, { 'x-bridge-token': 'nope' })
    assert.equal(wrong.status, 403)

    const viaHeader = await call('POST', '/bridges/register', { ...body, id: 'e3' }, { 'x-bridge-token': 'secret-xyz' })
    assert.equal(viaHeader.status, 200)
    assert.equal(viaHeader.json.id, 'e3')

    const viaBearer = await call('POST', '/bridges/register', { ...body, id: 'e4' }, { authorization: 'Bearer secret-xyz' })
    assert.equal(viaBearer.status, 200)
    assert.equal(viaBearer.json.id, 'e4')
  } finally {
    delete process.env.BRIDGE_ENROLL_TOKEN
  }
})

test('machine lifecycle routes (heartbeat/capabilities/session/sync) are gated by BRIDGE_ENROLL_TOKEN', async () => {
  process.env.BRIDGE_ENROLL_TOKEN = 'sek'
  try {
    const created = await call('POST', '/bridges/register', { ...body, id: 'g1' }, { 'x-bridge-token': 'sek' })
    assert.equal(created.status, 200)

    assert.equal((await call('POST', '/bridges/g1/heartbeat')).status, 403)
    assert.equal((await call('PATCH', '/bridges/g1/capabilities', { capabilities: [] })).status, 403)
    assert.equal((await call('POST', '/bridges/g1/sync', { effects: [] })).status, 403)
    assert.equal((await call('DELETE', '/bridges/g1/session')).status, 403)

    assert.equal((await call('POST', '/bridges/g1/heartbeat', undefined, { 'x-bridge-token': 'sek' })).status, 200)
    assert.equal((await call('PATCH', '/bridges/g1/capabilities', { capabilities: [] }, { 'x-bridge-token': 'sek' })).status, 200)
    assert.equal((await call('POST', '/bridges/g1/sync', { effects: [] }, { 'x-bridge-token': 'sek' })).status, 200)
    assert.equal((await call('DELETE', '/bridges/g1/session', undefined, { 'x-bridge-token': 'sek' })).status, 200)
  } finally {
    delete process.env.BRIDGE_ENROLL_TOKEN
  }
})
