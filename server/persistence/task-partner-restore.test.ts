import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PartnerWorkService } from '../taskPartners/taskWork.ts'
import { STORE_VERSION, type PersistedState } from './format.ts'
import { restoreBackendState } from './portable.ts'
import { SqliteBackend } from './sqlite.ts'
import { partnerRestoreDigest, planTaskPartnerRestore, prepareTaskPartnerRestoreState } from './taskPartnerRestore.ts'

const alice = { userId: 'alice', tenantId: 'alpha', operator: true },
  bob = { userId: 'bob', tenantId: 'beta' }
const origin = 'https://commons.example',
  now = Date.parse('2026-11-19T11:45:00Z')
function shell(): PersistedState {
  return {
    version: STORE_VERSION,
    sessions: [],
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
function issuedState() {
  const s = new PartnerWorkService({
    directory: {} as never,
    audience: origin,
    canAccessProject: () => true,
    now: () => now,
  })
  s.issueCredits(alice, bob, { quantity: '10', reason: 'Pilot', reference: 'reference-42' })
  return { ...shell(), partnerWork: s.snapshot() }
}
function authorized(incoming: PersistedState, live: PersistedState | null, overrides = {}) {
  const pair = generateKeyPairSync('ed25519'),
    kid = 'backup-a'
  const segments = [
    { typ: 'partner-restore+jwt', alg: 'Ed25519', kid },
    {
      iss: 'deployment-operator',
      aud: origin,
      iat: now / 1000,
      exp: now / 1000 + 240,
      jti: 'case-91',
      snapshotDigest: partnerRestoreDigest(incoming),
      liveDigest: live ? partnerRestoreDigest(live) : null,
      reconciliationRef: 'offline-ledger/checkpoint-91',
      ...overrides,
    },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString('base64url'))
    .join('.')
  return {
    TASK_PARTNER_WEB_ORIGIN: origin,
    TASK_PARTNER_RESTORE_PUBLIC_KEY: JSON.stringify({ ...pair.publicKey.export({ format: 'jwk' }), kid }),
    TASK_PARTNER_RESTORE_AUTHORIZATION:
      segments + '.' + sign(null, Buffer.from(segments), pair.privateKey).toString('base64url'),
  }
}
test('restore planning distinguishes an ordinary workspace, exact replay, changed authority and a protected conflict', () => {
  const live = issuedState()
  const untouched = structuredClone(live)
  const same = Object.fromEntries(Object.entries(live).reverse()) as PersistedState
  const digest = partnerRestoreDigest(live)
  assert.deepEqual(planTaskPartnerRestore(same, live, now), {
    ok: true, decision: 'identical', snapshotDigest: digest, liveDigest: digest, quarantine: null,
  })
  assert.equal(planTaskPartnerRestore(shell(), shell(), now).decision, 'ordinary')
  const accountChange = { ...live, accountUsers: [] }
  assert.deepEqual(planTaskPartnerRestore(accountChange, live, now), {
    ok: false, decision: 'authorization_required',
    snapshotDigest: partnerRestoreDigest(accountChange), liveDigest: digest, quarantine: null,
  })
  const conflict = planTaskPartnerRestore(shell(), live, now)
  assert.equal(conflict.decision, 'conflict')
  assert.equal(conflict.ok, false)
  assert.equal(conflict.quarantine, null)
  assert.deepEqual(live, untouched)
  assert.equal(planTaskPartnerRestore(live, shell(), now).decision, 'disaster_recovery')
  // Even a backup from before enrollment needs reconciliation after losing the protected store.
  const lost = planTaskPartnerRestore(shell(), null, now)
  assert.equal(lost.decision, 'disaster_recovery')
  assert.equal(lost.liveDigest, null)
  assert.throws(() => prepareTaskPartnerRestoreState(shell(), { load: () => null },
    { TASK_PARTNER_WEB_ORIGIN: origin }, now), /offline operator authorization/)
  assert.deepEqual(prepareTaskPartnerRestoreState(shell(), { load: () => null }, {}, now), shell())
})

test('a portable workspace cannot mint site credits, remove settled history, or change account authority around an equal ledger', () => {
  const live = issuedState(),
    attempt = structuredClone(live)
  attempt.partnerWork.creditEntries[0][1].amount = '100'
  let saves = 0
  const backend = {
    name: 'restore-test',
    load: () => structuredClone(live),
    save: () => {
      saves++
    },
    close() {},
  }
  assert.throws(() => restoreBackendState(backend, attempt), /conflicting journal/)
  assert.throws(() => restoreBackendState(backend, shell()), /conflicting journal/)
  assert.equal(saves, 0)
  const changed = { ...live, accountUsers: [] }
  assert.throws(() => prepareTaskPartnerRestoreState(changed, backend, {}), /offline operator authorization/)
  assert.deepEqual(prepareTaskPartnerRestoreState(live, backend, {}), live)
  assert.throws(
    () => prepareTaskPartnerRestoreState(attempt, backend, authorized(attempt, live), now),
    /conflicting journal/,
  )
})

test('disaster admission is bound to the complete backup, target deployment, current store and a short-lived external reconciliation', () => {
  const data = issuedState(),
    backend = { load: () => null },
    env = authorized(data, null)
  assert.throws(() => prepareTaskPartnerRestoreState(data, backend, {}, now), /offline operator authorization/)
  assert.throws(
    () =>
      prepareTaskPartnerRestoreState(data, backend, { ...env, TASK_PARTNER_WEB_ORIGIN: 'https://other.example' }, now),
    /does not match/,
  )
  assert.throws(() => prepareTaskPartnerRestoreState(data, backend, env, now + 300_000), /expired/)
  assert.throws(
    () => prepareTaskPartnerRestoreState({ ...data, accountUsers: [] }, backend, env, now),
    /does not match/,
  )
  assert.throws(() => prepareTaskPartnerRestoreState(data, { load: shell }, env, now), /does not match/)
  const restored = prepareTaskPartnerRestoreState(data, backend, env, now)
  const s = new PartnerWorkService({ directory: {} as never, audience: origin, canAccessProject: () => true })
  s.restore(restored.partnerWork)
  assert.equal(s.balance(bob).available, '10')
  assert.deepEqual(prepareTaskPartnerRestoreState(shell(), { load: shell }, {}, now), shell())
})

test('trusted disaster recovery freezes external dispatch while retaining each command and original obligation', () => {
  const f = new PartnerWorkService({
    directory: {} as never,
    audience: origin,
    now: () => now,
    canAccessProject: () => true,
  })
  const task = f.createDraft(alice, 'project-1', { description: 'Test handoff' })
  const snapshot = f.snapshot(),
    t = snapshot.tasks[0][1],
    commandId = 'cmd-test'
  // Simulate an in-flight external run from the read-only archive. This test
  // drives the offline projection; runtime creation and signed receipts have
  // their separate full-stack fixtures.
  snapshot.commands.push([
    commandId,
    {
      view: {
        taskId: t.taskId,
        termsDigest: t.termsDigest,
        termsVersion: t.termsVersion,
        commandId,
        partnerId: 'partner-a',
        state: 'requested',
        environment: 'production',
        issuedAt: new Date(now).toISOString(),
        deadline: new Date(now + 60_000).toISOString(),
        action: {
          kind: 'run',
          input: t.input,
          grantRef: 'grant',
          submissionId: 'sub-a',
          model: 'model',
          maxInputTokens: 1,
          maxOutputTokens: 1,
        },
      },
    },
  ])
  const data = { ...shell(), partnerWork: snapshot }
  const before = structuredClone(data)
  const plan = planTaskPartnerRestore(data, null, now)
  assert.deepEqual(data, before)
  assert.deepEqual(plan, {
    ok: false, decision: 'disaster_recovery', snapshotDigest: partnerRestoreDigest(data), liveDigest: null,
    quarantine: {
      workerTokensCleared: 0, partnersSuspended: 0, domainProofsInvalidated: 0, selectionPinsCleared: 0,
      handoffsWithdrawn: 0, commandsMarkedUncertain: 1, obligationsCreated: 1, obligationsUpdated: 0,
    },
  })
  const restored = prepareTaskPartnerRestoreState(data, { load: () => null }, authorized(data, null), now)
  assert.equal(data.partnerWork.commands[0][1].view.state, 'requested')
  assert.equal(restored.partnerWork.commands[0][1].view.state, 'uncertain')
  assert.deepEqual(
    restored.partnerWork.obligations.map(([, o]) => [o.taskId, o.commandId, o.state]),
    [[task.taskId, commandId, 'effect_uncertain']],
  )
  const repeated = planTaskPartnerRestore(restored, null, now)
  assert.equal(repeated.quarantine.commandsMarkedUncertain, 0)
  assert.equal(repeated.quarantine.obligationsCreated, 0)
})

test('SQLite migration v4 offloads Task Partner artifacts into a diff-synced table and migrates inline v3 snapshots', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-commons-partner-artifacts-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const require = createRequire(import.meta.url)
  const { DatabaseSync } = require('node:sqlite')

  const service = new PartnerWorkService({
    directory: {} as never,
    audience: origin,
    now: () => now,
    canAccessProject: () => true,
  })
  service.createDraft(alice, 'project-1', { description: 'Large partner task prompt' })
  const partnerWork = JSON.parse(JSON.stringify(service.snapshot())) as ReturnType<PartnerWorkService['snapshot']>
  assert.equal(partnerWork.artifacts.length, 1)
  const [artifactId, artifactRow] = partnerWork.artifacts[0]
  const state: PersistedState = { ...shell(), partnerWork }

  // 1. Fresh v4 SQLite store keeps artifacts in partner_artifacts and strips them from kv['partnerWork'].
  const v4File = join(dir, 'v4.db')
  const db = new SqliteBackend(v4File)
  let raw: { exec(sql: string): void; prepare(sql: string): { all(): Record<string, unknown>[]; get(...args: unknown[]): Record<string, unknown> | undefined }; close(): void } | undefined
  try {
    db.save(state)
    assert.deepEqual(db.load()?.partnerWork, partnerWork)
    raw = new DatabaseSync(v4File)
    const kvWork = JSON.parse(String(raw!.prepare('SELECT json FROM kv WHERE key = ?').get('partnerWork')?.json))
    assert.deepEqual(kvWork.artifacts, [], 'kv partnerWork row strips offloaded artifacts')
    assert.equal(raw!.prepare('SELECT id FROM partner_artifacts').all().length, 1)

    // Unchanged partner artifacts are neither rewritten nor re-serialized on ordinary saves.
    raw!.exec(
      "CREATE TABLE pa_events (kind TEXT); CREATE TRIGGER pa_upd AFTER UPDATE ON partner_artifacts BEGIN INSERT INTO pa_events VALUES ('u'); END; CREATE TRIGGER pa_del AFTER DELETE ON partner_artifacts BEGIN INSERT INTO pa_events VALUES ('d'); END; CREATE TRIGGER pa_ins AFTER INSERT ON partner_artifacts BEGIN INSERT INTO pa_events VALUES ('i'); END;",
    )
    const stringify = JSON.stringify
    JSON.stringify = function (value: unknown, replacer?: ((this: unknown, key: string, value: unknown) => unknown) | (number | string)[] | null, space?: string | number): string {
      if (value && typeof value === 'object' && 'bytes' in value && value.bytes === artifactRow.bytes) {
        throw new Error('unchanged partner artifact bytes were re-serialized during ordinary save')
      }
      return stringify.call(JSON, value, replacer as never, space)
    }
    try {
      db.save({ ...state, seq: { ...state.seq, session: 9 } })
    } finally {
      JSON.stringify = stringify
    }
    assert.deepEqual(raw!.prepare('SELECT kind FROM pa_events').all(), [], 'ordinary save skips rewriting unchanged partner artifacts')

    // Clearing partnerWork removes orphaned rows from partner_artifacts.
    db.save(shell())
    assert.equal(raw!.prepare('SELECT id FROM partner_artifacts').all().length, 0)
    assert.equal(db.load()?.partnerWork, undefined)
  } finally {
    raw?.close()
    db.close()
  }

  // 2. Real v3 SQLite store with inline kv['partnerWork'].artifacts upgrades transparently to v4.
  const v3File = join(dir, 'v3.db')
  const legacyRaw = new DatabaseSync(v3File)
  try {
    legacyRaw.exec(`
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      INSERT INTO schema_migrations VALUES (1, 'v1'), (2, 'v2'), (3, 'v3');
      CREATE TABLE kv (key TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE entities (slice TEXT NOT NULL, idx INTEGER NOT NULL, entity_id TEXT, json TEXT NOT NULL, PRIMARY KEY (slice, idx));
      CREATE INDEX entities_by_id ON entities (slice, entity_id);
      CREATE TABLE map_entries (slice TEXT NOT NULL, key TEXT NOT NULL, ord INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (slice, key));
      CREATE TABLE image_assets (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, image_json TEXT NOT NULL, created_at INTEGER NOT NULL, ord INTEGER NOT NULL, original_json TEXT);
      CREATE INDEX image_assets_by_tenant ON image_assets (tenant_id);
    `)
    const manifest = ['version', 'sessions', 'bindings', 'workspaces', 'schedules', 'recents', 'graph', 'seq', 'partnerWork']
    const putKv = legacyRaw.prepare('INSERT INTO kv (key, json) VALUES (?, ?)')
    putKv.run('__slices__', JSON.stringify(manifest))
    for (const key of ['version', 'recents', 'graph', 'seq', 'partnerWork'] as const) putKv.run(key, JSON.stringify(state[key]))
  } finally {
    legacyRaw.close()
  }

  const migrated = new SqliteBackend(v3File)
  try {
    const loaded = migrated.load()
    assert.deepEqual(loaded?.partnerWork, partnerWork, 'v3 inline artifacts load intact before first v4 save')
    migrated.save(loaded!)
    assert.deepEqual(migrated.load()?.partnerWork, partnerWork, 'post-save reload reconstructs offloaded artifacts')
  } finally {
    migrated.close()
  }
  const verifyRaw = new DatabaseSync(v3File)
  try {
    assert.deepEqual(
      verifyRaw.prepare('SELECT id FROM partner_artifacts').all().map((r: { id: unknown }) => String(r.id)),
      [artifactId],
    )
    const kvAfter = JSON.parse(String(verifyRaw.prepare('SELECT json FROM kv WHERE key = ?').get('partnerWork')?.json))
    assert.deepEqual(kvAfter.artifacts, [])
  } finally {
    verifyRaw.close()
  }
})
