/** Executable unit tests for the Layer-1 Bridge held-mutation controller
 *  (`src/controller/bridgeMutations.ts`):
 *  - Reconciles an uncertain `POST /bridges` failure via same-key `GET /bridges/creation-secret/:key`
 *    so a dropped response recovers the exact one-time `br_live_…` secret without duplicate pairing.
 *  - Holds `409 conflict` on `PATCH /bridges/:id` (rebasing `expectedRevision` from `GET /bridges/:id`)
 *    until explicit `retryBridgeMutation()` or `discardBridgeMutation()`.
 *  - Immediately discards held intents AND wipes any unacknowledged one-time `br_live_…` secret
 *    reveal on account switch (`refreshAccount(...)`). */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Bridge, Identity } from '../../contract/index.ts'
import { refreshAccount } from '../api/account.ts'
import { resetAll, setData } from '../api/cache.ts'
import { keys } from '../api/keys.ts'
import {
  acknowledgeBridgeSecretReveal,
  discardBridgeMutation,
  enqueuePairBridge,
  enqueueUpdateBridge,
  getBridgeMutationStatus,
  getBridgeSecretReveal,
  isBridgeMutationHeld,
  retryBridgeMutation,
} from './bridgeMutations.ts'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 10))

function selectAccount(userId: string, tenantId = 'tenant-acme'): void {
  refreshAccount({ userId, tenantId })
  resetAll()
  const me: Identity = {
    user: { id: userId, name: userId },
    tenant: { id: tenantId, name: tenantId, kind: 'org' },
    role: 'member',
    local: false,
    via: 'session',
  }
  setData(keys.me, me)
}

function sampleBridge(overrides: Partial<Bridge> = {}): Bridge {
  return {
    id: 'bridge-test-1',
    kind: 'paired',
    label: 'Lab Mac',
    host: 'lab-mac.local',
    status: 'offline',
    deletable: true,
    configurationRevision: 0,
    secretRevision: 0,
    capabilities: [],
    offerings: [],
    provisions: [],
    ...overrides,
  }
}

test('uncertain POST /bridges failure reconciles via GET /bridges/creation-secret/:key with the same logical key', async () => {
  const savedFetch = globalThis.fetch
  const calls: Array<{ method: string; url: string; idemKey: string | null }> = []
  try {
    selectAccount('user-ada', 'tenant-acme')
    acknowledgeBridgeSecretReveal()

    let capturedKey = ''
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      const headers = new Headers(init?.headers)
      const idemKey = headers.get('idempotency-key')
      calls.push({ method, url, idemKey })

      if (method === 'POST' && url.endsWith('/api/v1/bridges')) {
        capturedKey = idemKey ?? ''
        // Simulate a 502 bad gateway after the server already committed the Bridge!
        return new Response(
          JSON.stringify({ error: { code: 'internal_error', message: 'Upstream gateway dropped response.' } }),
          {
            status: 502,
            headers: {
              'content-type': 'application/json',
              'x-resolved-user': 'user-ada',
              'x-resolved-tenant': 'tenant-acme',
            },
          },
        )
      }

      if (method === 'GET' && url.includes(`/api/v1/bridges/creation-secret/${capturedKey}`)) {
        return new Response(
          JSON.stringify({
            state: 'active',
            bridge: sampleBridge({ id: 'bridge-recovered-1', label: 'Recovered Lab Mac' }),
            secret: 'br_live_recovered_secret_value_1234',
            bootstrapPrompt: 'BRIDGE_SECRET=\'br_live_recovered_secret_value_1234\' node bridge-connector.mjs',
          }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'x-resolved-user': 'user-ada',
              'x-resolved-tenant': 'tenant-acme',
            },
          },
        )
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }

    const outcome = await enqueuePairBridge({ label: 'Recovered Lab Mac', host: 'lab-mac.local' })
    assert.equal(outcome, 'applied')
    assert.ok(capturedKey.startsWith('bridge-pair-'), 'minted stable idempotency key')
    assert.equal(calls.length, 2, 'POST followed by same-key GET recovery')
    assert.equal(getBridgeMutationStatus().error, null)

    const reveal = getBridgeSecretReveal()
    assert.ok(reveal, 'recovered pairing secret is revealed to the user')
    assert.equal(reveal.kind, 'paired')
    assert.equal(reveal.bridge.id, 'bridge-recovered-1')
    assert.equal(reveal.secret, 'br_live_recovered_secret_value_1234')
  } finally {
    globalThis.fetch = savedFetch
    acknowledgeBridgeSecretReveal()
    refreshAccount(null)
    resetAll()
  }
})

test('409 conflict on enqueueUpdateBridge holds the patch, rebases expectedRevision, and applies on Retry', async () => {
  const savedFetch = globalThis.fetch
  const patchRevisions: Array<number | undefined> = []
  try {
    selectAccount('user-ada', 'tenant-acme')
    let patchAttempt = 0

    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      const respHeaders = {
        'content-type': 'application/json',
        'x-resolved-user': 'user-ada',
        'x-resolved-tenant': 'tenant-acme',
      }

      if (method === 'PATCH' && url.endsWith('/api/v1/bridges/bridge-cas-1')) {
        patchAttempt += 1
        const body = JSON.parse(String(init?.body ?? '{}')) as { expectedRevision?: number }
        patchRevisions.push(body.expectedRevision)
        if (patchAttempt === 1) {
          return new Response(
            JSON.stringify({
              error: { code: 'conflict', message: 'Bridge changed (expected revision 0, current 3).' },
            }),
            { status: 409, headers: respHeaders },
          )
        }
        return new Response(
          JSON.stringify(sampleBridge({ id: 'bridge-cas-1', configurationRevision: 4, label: 'Renamed Lab' })),
          { status: 200, headers: respHeaders },
        )
      }

      if (method === 'GET' && url.endsWith('/api/v1/bridges/bridge-cas-1')) {
        return new Response(
          JSON.stringify(sampleBridge({ id: 'bridge-cas-1', configurationRevision: 3 })),
          { status: 200, headers: respHeaders },
        )
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }

    const promise = enqueueUpdateBridge('bridge-cas-1', { label: 'Renamed Lab', expectedRevision: 0 })
    await tick()

    assert.equal(isBridgeMutationHeld('bridge-cas-1'), true)
    assert.match(getBridgeMutationStatus().error ?? '', /Bridge changed/)
    assert.equal(getBridgeMutationStatus().retryable, true)

    retryBridgeMutation()
    const outcome = await promise
    assert.equal(outcome, 'applied')
    assert.deepEqual(patchRevisions, [0, 3], 'retry submits against rebased configurationRevision 3')
    assert.equal(isBridgeMutationHeld('bridge-cas-1'), false)
    assert.equal(getBridgeMutationStatus().error, null)
  } finally {
    globalThis.fetch = savedFetch
    discardBridgeMutation()
    refreshAccount(null)
    resetAll()
  }
})

test('account switch immediately discards held Bridge mutations and wipes any active secret reveal', async () => {
  const savedFetch = globalThis.fetch
  try {
    selectAccount('user-ada', 'tenant-acme')

    // 1. Pair a Bridge so a one-time br_live_ secret is actively revealed in memory.
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      const respHeaders = {
        'content-type': 'application/json',
        'x-resolved-user': 'user-ada',
        'x-resolved-tenant': 'tenant-acme',
      }
      if (method === 'POST' && url.endsWith('/api/v1/bridges')) {
        return new Response(
          JSON.stringify({
            bridge: sampleBridge({ id: 'bridge-ada-secret' }),
            secret: 'br_live_ada_private_secret_9999',
            bootstrapPrompt: 'node bridge-connector.mjs',
          }),
          { status: 201, headers: respHeaders },
        )
      }
      // Next PATCH fails so an entry remains held when the account switches.
      return new Response(
        JSON.stringify({ error: { code: 'conflict', message: '1 agent still uses this provisioned model.' } }),
        { status: 409, headers: respHeaders },
      )
    }

    assert.equal(await enqueuePairBridge({ label: 'Ada Secret Bridge' }), 'applied')
    assert.equal(getBridgeSecretReveal()?.secret, 'br_live_ada_private_secret_9999')

    const heldUpdate = enqueueUpdateBridge('bridge-ada-secret', { label: 'Blocked Update', expectedRevision: 0 })
    await tick()
    assert.equal(isBridgeMutationHeld('bridge-ada-secret'), true)

    // 2. Switch account to Maya -> secret reveal and held mutation must vanish immediately!
    selectAccount('user-maya', 'tenant-growthworks')
    assert.equal(await heldUpdate, 'discarded')
    assert.equal(getBridgeSecretReveal(), null, 'one-time br_live_ secret never survives an account switch')
    assert.equal(isBridgeMutationHeld('bridge-ada-secret'), false)
    assert.equal(getBridgeMutationStatus().pendingCount, 0)
    assert.equal(getBridgeMutationStatus().error, null)
  } finally {
    globalThis.fetch = savedFetch
    refreshAccount(null)
    resetAll()
  }
})
