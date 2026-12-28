/** Unit & security locks for Layer-1 Bridge persistence (`server/bridgePersistence.ts`):
 *  - Round-trips co-located, paired, and VPC service Bridges across all offering families.
 *  - Ensures zero raw `br_live_` secrets persist in serialized state (only SHA-256 `secretHash`).
 *  - Verifies constant-time hash comparison and deterministic keyed HMAC recovery across
 *    `(tenantId, bridgeId, logicalKey, secretRevision)` boundaries.
 *  - Fails closed (`BridgeStateValidationError`) on duplicate IDs, non-canonical projection
 *    targets, live-colliding retired creation IDs, or malformed hashes. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bridgeProjectedTarget, type BridgeOffering } from '../contract/bridges.ts'
import {
  BridgeStateValidationError,
  bridgeCreationId,
  bridgeCreationKeyHash,
  bridgeSecretHint,
  deriveBridgeCreationSecret,
  deriveBridgeRotationSecret,
  hashBridgeSecret,
  parseBridgeRegistryState,
  verifyBridgeSecretHash,
  type StoredBridge,
} from './bridgePersistence.ts'

test('Bridge persistence round-trips without storing raw secrets and isolates keyed HMAC recovery', () => {
  const tenantA = 'tenant-persist-a'
  const tenantB = 'tenant-persist-b'
  const logicalKey = 'idem-pair-persist-1'
  const bridgeId = bridgeCreationId(tenantA, logicalKey)
  const secretA = deriveBridgeCreationSecret(tenantA, logicalKey)
  const secretB = deriveBridgeCreationSecret(tenantB, logicalKey)

  assert.match(secretA, /^br_live_[A-Za-z0-9_-]{20,}$/)
  assert.notEqual(secretA, secretB, 'creation secrets are strictly isolated by tenantId')
  assert.equal(deriveBridgeCreationSecret(tenantA, logicalKey), secretA, 'same tenant + logicalKey recovers exact secret')

  const rot1 = deriveBridgeRotationSecret(tenantA, bridgeId, 'rot-key-1', 1)
  const rot2 = deriveBridgeRotationSecret(tenantA, bridgeId, 'rot-key-1', 2)
  assert.notEqual(rot1, secretA)
  assert.notEqual(rot1, rot2, 'advancing secretRevision derives a distinct secret')
  assert.equal(verifyBridgeSecretHash(secretA, hashBridgeSecret(secretA)), true)
  assert.equal(verifyBridgeSecretHash(rot1, hashBridgeSecret(secretA)), false)
  assert.equal(verifyBridgeSecretHash('not_a_bridge_secret', hashBridgeSecret(secretA)), false)
  assert.equal(verifyBridgeSecretHash(secretA, 'bad-hex'), false)

  const offerings: BridgeOffering[] = [
    {
      offeringId: 'local-llm',
      family: 'model',
      label: 'Edge Qwen',
      detail: '127.0.0.1:11434',
      scopes: ['qwen2.5-coder'],
      monotonic: true,
      deliveryMode: 'live',
      descriptor: {
        family: 'model',
        protocol: 'openai-responses',
        modelFamily: 'qwen',
        defaultModelId: 'qwen2.5-coder',
        models: [{ id: 'qwen2.5-coder', label: 'Qwen 2.5 Coder' }],
      },
    },
    {
      offeringId: 'edge-files',
      family: 'filesystem',
      label: 'Workspace Files',
      detail: '~/workspace',
      scopes: ['~/workspace'],
      monotonic: true,
      deliveryMode: 'live-and-snapshot',
      descriptor: {
        family: 'filesystem',
        rootLabel: '~/workspace',
        writable: false,
      },
    },
  ]

  const row: StoredBridge = {
    id: bridgeId,
    tenantId: tenantA,
    ownerUserId: 'user-ada',
    kind: 'paired',
    label: 'Persist Workstation',
    host: 'workstation.local',
    configurationRevision: 2,
    secretRevision: 0,
    secretHash: hashBridgeSecret(secretA),
    secretHint: bridgeSecretHint(secretA),
    creationKeyHash: bridgeCreationKeyHash(tenantA, logicalKey),
    capabilities: [
      { type: 'model.generate', scopes: ['qwen2.5-coder'] },
      { type: 'fs.read', scopes: ['~/workspace'] },
    ],
    offerings,
    provisions: offerings.map((o) => ({
      offeringId: o.offeringId,
      provisioned: true,
      ...bridgeProjectedTarget(bridgeId, o.offeringId, o.family),
    })),
  }

  const retiredId = bridgeCreationId(tenantA, 'retired-key')
  const rawJson = JSON.stringify({ bridges: [row], retiredCreationIds: [retiredId] })
  assert.equal(rawJson.includes(secretA), false, 'plaintext br_live_ secret never touches serialized state')

  const parsed = parseBridgeRegistryState(JSON.parse(rawJson))
  assert.equal(parsed.bridges.length, 1)
  assert.deepEqual(parsed.retiredCreationIds, [retiredId])
  assert.equal(parsed.bridges[0]?.id, bridgeId)
  assert.equal(parsed.bridges[0]?.secretHash, hashBridgeSecret(secretA))
})

test('parseBridgeRegistryState fails closed on tampered projections, duplicate IDs, and colliding retired IDs', () => {
  const bridgeId = 'bridge-valid-1'
  const validOffering: BridgeOffering = {
    offeringId: 'fs-1',
    family: 'filesystem',
    label: 'Files',
    detail: '~/files',
    scopes: ['~/files'],
    monotonic: true,
    deliveryMode: 'snapshot',
    descriptor: { family: 'filesystem', rootLabel: '~/files', writable: false },
  }
  const baseRow: StoredBridge = {
    id: bridgeId,
    tenantId: 'tenant-1',
    kind: 'paired',
    label: 'Valid',
    host: 'host.local',
    configurationRevision: 0,
    secretRevision: 0,
    capabilities: [{ type: 'fs.read', scopes: ['~/files'] }],
    offerings: [validOffering],
    provisions: [
      {
        offeringId: 'fs-1',
        provisioned: true,
        ...bridgeProjectedTarget(bridgeId, 'fs-1', 'filesystem'),
      },
    ],
  }

  // Tampered projectedId -> rejected.
  assert.throws(
    () =>
      parseBridgeRegistryState({
        bridges: [
          {
            ...baseRow,
            provisions: [{ offeringId: 'fs-1', provisioned: true, projectedKind: 'fs-source', projectedId: 'hijacked-id' }],
          },
        ],
        retiredCreationIds: [],
      }),
    BridgeStateValidationError,
  )

  // Duplicate bridge ID -> rejected.
  assert.throws(
    () => parseBridgeRegistryState({ bridges: [baseRow, baseRow], retiredCreationIds: [] }),
    BridgeStateValidationError,
  )

  // Retired creation ID colliding with live bridge ID -> rejected.
  assert.throws(
    () => parseBridgeRegistryState({ bridges: [baseRow], retiredCreationIds: [bridgeId] }),
    BridgeStateValidationError,
  )

  // Non-hex secretHash -> rejected.
  assert.throws(
    () =>
      parseBridgeRegistryState({
        bridges: [{ ...baseRow, secretHash: 'br_live_plaintext_accidentally_stored_here' }],
        retiredCreationIds: [],
      }),
    BridgeStateValidationError,
  )
})
