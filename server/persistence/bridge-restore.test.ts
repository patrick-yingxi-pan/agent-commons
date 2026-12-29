/** Portable restore secret fence lock (`prepareBridgeRestoreState`):
 *  Ensures restoring an exported snapshot (into JSON or SQLite) invalidates all
 *  pre-snapshot paired/service Bridge `secretHash`es, `creationKeyHash`es, and
 *  `secretRotationReceipt`s while advancing `secretRevision`, so an old or
 *  previously rotated `br_live_…` secret from a backup can NEVER regain daemon
 *  access after portable restore. */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BridgeRegistry } from '../bridgeRegistry.ts'
import { JsonFileBackend } from './json.ts'
import { SqliteBackend } from './sqlite.ts'
import { STORE_VERSION, type PersistedState, type PersistenceBackend } from './format.ts'
import { exportBackendSnapshot, restoreBackendSnapshot } from './portable.ts'

function jsonBackendAt(path: string): PersistenceBackend {
  const inner = new JsonFileBackend()
  const withFile = <T>(fn: () => T): T => {
    const prev = process.env.DATA_FILE
    process.env.DATA_FILE = path
    try {
      return fn()
    } finally {
      if (prev === undefined) delete process.env.DATA_FILE
      else process.env.DATA_FILE = prev
    }
  }
  return {
    name: 'json',
    load: () => withFile(() => inner.load()),
    save: (s) => withFile(() => inner.save(s)),
    close: () => inner.close(),
  }
}

const DIR = mkdtempSync(join(tmpdir(), `agent-commons-bridge-restore-${process.pid}-`))
after(() => rmSync(DIR, { recursive: true, force: true }))

function baseState(): PersistedState {
  return {
    version: STORE_VERSION,
    initialWorld: 'clean',
    sessions: [{ id: 's1', title: 'Restore test', caps: ['chat'], preview: 'Restore test', messages: [] }],
    bindings: [],
    workspaces: [],
    schedules: [],
    recents: { files: [], photos: [], folder: [], repo: [], connector: [], mcp: [] },
    graph: {
      sessionProject: {},
      artifactProject: {},
      scheduleProject: {},
      projectContexts: {},
      artifactSource: {},
      scheduleArtifact: {},
      scheduleSession: {},
      scheduleExtraTools: {},
      extraArtifacts: [],
      extraProjects: [],
      standingApprovals: {},
    },
    seq: {
      session: 1,
      message: 0,
      schedule: 0,
      run: 0,
      artifact: 0,
      provider: 0,
      systemPrompt: 0,
      agent: 0,
      commission: 0,
    },
  } as PersistedState
}

for (const kind of ['json', 'sqlite'] as const) {
  test(`${kind}: portable snapshot restore fences pre-snapshot Bridge secrets while preserving offerings and post-restore rotation`, () => {
    const reg = new BridgeRegistry(() => {}, () => 'tenant-acme')

    // 1. Paired Bridge still at secretRevision === 0 with active keyed creation recovery.
    const createdA = reg.createPaired({
      tenantId: 'tenant-acme',
      ownerUserId: 'user-ada',
      input: {
        label: 'Creation-Secret Bridge',
        host: 'edge-a.local',
        offerings: [
          {
            offeringId: 'host-fs',
            family: 'filesystem',
            label: 'Edge Files',
            detail: '~/edge',
            scopes: ['~/edge'],
            monotonic: true,
            deliveryMode: 'live-and-snapshot',
            descriptor: { family: 'filesystem', rootLabel: '~/edge', writable: false },
          },
        ],
      },
      logicalKey: 'pair-create-fence-1',
      serverOrigin: 'http://127.0.0.1:8787',
    })
    reg.update('tenant-acme', createdA.response.bridge.id, {
      provisions: [{ offeringId: 'host-fs', provisioned: true }],
      expectedRevision: 0,
    })

    // 2. Paired Bridge with a rotated secret and durable secretRotationReceipt.
    const createdB = reg.createPaired({
      tenantId: 'tenant-acme',
      input: { label: 'Rotated-Secret Bridge', host: 'edge-b.local' },
      logicalKey: 'pair-rotate-fence-2',
      serverOrigin: 'http://127.0.0.1:8787',
    })
    const rotatedB = reg.rotateSecret({
      tenantId: 'tenant-acme',
      id: createdB.response.bridge.id,
      expectedSecretRevision: 0,
      logicalKey: 'rot-receipt-key-1',
      serverOrigin: 'http://127.0.0.1:8787',
    })

    // Sanity check before export: both pre-snapshot secrets authenticate.
    assert.equal(reg.authenticateDaemon(createdA.response.secret)?.id, createdA.response.bridge.id)
    assert.equal(reg.authenticateDaemon(rotatedB.response.secret)?.id, createdB.response.bridge.id)

    const srcPath = join(DIR, `src-${kind}.${kind === 'sqlite' ? 'db' : 'json'}`)
    const dstPath = join(DIR, `dst-${kind}.${kind === 'sqlite' ? 'db' : 'json'}`)
    const exportFile = join(DIR, `export-${kind}.json`)

    const srcBackend = kind === 'sqlite' ? new SqliteBackend(srcPath) : jsonBackendAt(srcPath)
    const dstBackend = kind === 'sqlite' ? new SqliteBackend(dstPath) : jsonBackendAt(dstPath)
    try {
      const snapshotState: PersistedState = {
        ...baseState(),
        bridges: reg.snapshot(),
      }
      srcBackend.save(snapshotState)
      exportBackendSnapshot(srcBackend, exportFile)

      const restoredState = restoreBackendSnapshot(dstBackend, exportFile)
      assert.ok(restoredState.bridges)

      const restoredReg = new BridgeRegistry(() => {}, () => 'tenant-acme')
      restoredReg.rehydrate(restoredState.bridges)

      // Every pre-snapshot secret (creation AND rotated) MUST fail daemon authentication!
      assert.equal(restoredReg.authenticateDaemon(createdA.response.secret), undefined)
      assert.equal(restoredReg.authenticateDaemon(createdB.response.secret), undefined)
      assert.equal(restoredReg.authenticateDaemon(rotatedB.response.secret), undefined)
      assert.equal(restoredReg.hasPairingSecret(createdA.response.bridge.id), false)
      assert.equal(restoredReg.hasPairingSecret(createdB.response.bridge.id), false)

      // Keyed creation-secret recovery MUST report 'cancelled' so an old key cannot recover the fenced secret.
      const recoveryA = restoredReg.recoverCreationSecret({
        tenantId: 'tenant-acme',
        logicalKey: 'pair-create-fence-1',
        serverOrigin: 'http://127.0.0.1:8787',
      })
      assert.equal(recoveryA.state, 'cancelled')

      // secretRevision advanced on both fenced Bridges while offerings and provisions remained intact.
      const bridgeA = restoredReg.get(createdA.response.bridge.id, 'tenant-acme')!
      const bridgeB = restoredReg.get(createdB.response.bridge.id, 'tenant-acme')!
      assert.equal(bridgeA.secretRevision, 1)
      assert.equal(bridgeA.configurationRevision, 1)
      assert.equal(bridgeA.provisions[0]?.provisioned, true)
      assert.equal(bridgeA.secretHint, undefined)
      assert.equal(bridgeB.secretRevision, 2)
      assert.equal(bridgeB.secretRotationReceipt, undefined)

      // Owner can rotate post-restore at the new secretRevision to mint a fresh working secret.
      const freshRot = restoredReg.rotateSecret({
        tenantId: 'tenant-acme',
        id: bridgeA.id,
        expectedSecretRevision: bridgeA.secretRevision,
        serverOrigin: 'http://127.0.0.1:8787',
      })
      assert.notEqual(freshRot.response.secret, createdA.response.secret)
      assert.equal(restoredReg.authenticateDaemon(freshRot.response.secret)?.id, bridgeA.id)
    } finally {
      srcBackend.close()
      dstBackend.close()
    }
  })
}
