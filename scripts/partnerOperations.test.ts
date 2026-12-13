import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STORE_VERSION } from '../server/persistence/format.ts'
import { JsonFileBackend, SqliteBackend } from '../server/persistence/index.ts'
import { exportBackendSnapshot, writePortableSnapshot } from '../server/persistence/portable.ts'
import { partnerRestoreDigest } from '../server/persistence/taskPartnerRestore.ts'
import { PartnerWorkService } from '../server/taskPartners/taskWork.ts'
import { accounts } from '../server/accounts.ts'
import { createDemoPartnerBootstrap } from '../server/data/taskPartnerDemo.ts'
import { PartnerRegistry } from '../server/taskPartners/registry.ts'

const cli = fileURLToPath(new URL('./partnerOperations.ts', import.meta.url))
const secret = 'private-must-not-appear'
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'partner-ops-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = (expected: number, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      encoding: 'utf8', env: {
        SNAPSHOT_DIR: dir, PERSIST_BACKEND: 'sqlite', DATABASE_PATH: join(dir, 'never-open.db'),
        TASK_PARTNER_RESTORE_AUTHORIZATION: secret, TASK_PARTNER_VERIFIER_FIXTURES: secret,
      },
    })
    assert.equal(result.status, expected, result.stderr + result.stdout)
    assert.equal(result.stderr, '')
    assert.ok(!result.stdout.includes(secret))
    return JSON.parse(result.stdout)
  }
  return { dir, run }
}

function state() {
  const work = new PartnerWorkService({
    directory: {} as never, audience: 'https://example.test', canAccessProject: () => true,
  })
  work.issueCredits({ userId: 'operator', tenantId: 'site', operator: true }, { userId: 'member', tenantId: 'alpha' },
    { quantity: '10', reason: secret, reference: 'pilot' })
  return {
    version: STORE_VERSION, sessions: [], bindings: [], workspaces: [], schedules: [],
    recents: { files: [], photos: [], folder: [], repo: [], connector: [], mcp: [] },
    graph: {
      sessionProject: {}, artifactProject: {}, scheduleProject: {}, projectContexts: {},
      artifactSource: {}, scheduleArtifact: {}, scheduleSession: {}, scheduleExtraTools: {},
      extraArtifacts: [], extraProjects: [], standingApprovals: {},
    },
    seq: { session: 1, message: 0, schedule: 0, run: 0, artifact: 0, provider: 0, systemPrompt: 0, agent: 0, commission: 0 },
    partnerWork: work.snapshot(),
  }
}

test('partner operations require explicit managed inputs and never echo bad arguments or JSON parse errors', t => {
  const { dir, run } = fixture(t)
  const config = run(1, 'preflight')
  assert.equal(config.ok, false)
  assert.equal(config.checks.find(c => c.code === 'verifier_samples').status, 'fail')
  writeFileSync(join(dir, 'broken.json'), secret)
  writeFileSync(join(dir, 'partial.json'), JSON.stringify({ version: STORE_VERSION, sessions: [] }))
  writePortableSnapshot(join(dir, 'saved.json'), state())
  for (const args of [['preflight', secret], ['plan-restore', 'saved'], ['plan-restore', 'saved', '--current'],
    ['plan-restore', 'saved', '--lost-store', 'extra'], ['restore', 'saved']]) {
    assert.equal(run(2, ...args).error, 'usage')
  }
  for (const name of ['missing', 'broken', 'partial', ['..', secret].join('/')]) {
    assert.equal(run(2, 'health', name).error, 'invalid_snapshot')
  }
  assert.equal(run(2, 'plan-restore', 'saved', '--current', 'broken').error, 'invalid_current')
  assert.deepEqual(readdirSync(dir).sort(), ['broken.json', 'partial.json', 'saved.json'])
})

test('partner operations compare real JSON and SQLite exports without opening a backend or touching any file', t => {
  const { dir, run } = fixture(t)
  const previous = process.env.DATA_FILE
  process.env.DATA_FILE = join(dir, 'source.json')
  const snapshot = state()
  try {
    for (const backend of [new JsonFileBackend(), new SqliteBackend(join(dir, 'source.db'))]) {
      try {
        backend.save(snapshot)
        exportBackendSnapshot(backend, join(dir, backend.name + '.json'))
      } finally { backend.close() }
    }
  } finally {
    if (previous === undefined) delete process.env.DATA_FILE
    else process.env.DATA_FILE = previous
  }
  const journal = structuredClone(snapshot)
  journal.partnerWork.creditEntries[0][1].amount = '30'
  writePortableSnapshot(join(dir, 'different.json'), journal)
  const contents = () => readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name))])
  const before = contents()
  const health = run(0, 'health', 'sqlite')
  assert.equal(health.ok, true)
  assert.equal(health.initialWorld, 'demo')
  assert.equal(health.obligations.unresolved, 0)
  const identical = run(0, 'plan-restore', 'json', '--current', 'sqlite')
  assert.equal(identical.decision, 'identical')
  assert.equal(identical.liveDigest, partnerRestoreDigest(snapshot))
  assert.equal(identical.snapshotDigest, identical.liveDigest)
  assert.equal(run(1, 'plan-restore', 'different', '--current', 'sqlite').decision, 'conflict')
  const lost = run(1, 'plan-restore', 'json', '--lost-store')
  assert.equal(lost.decision, 'disaster_recovery')
  assert.equal(lost.liveDigest, null)
  assert.equal(lost.quarantine.commandsMarkedUncertain, 0)
  assert.deepEqual(contents(), before)
})

test('health identifies simulated partners and a lost-store plan counts the affected enrollments without exposing them', async t => {
  const { dir, run } = fixture(t)
  const demo = createDemoPartnerBootstrap({ keyDirectory: join(dir, 'keys'), enabled: () => true })
  const registry = new PartnerRegistry(demo.registryOptions)
  const workers = await demo.seed(registry, accounts)
  assert.equal(workers.length, 2)
  const taskPartners = registry.snapshot()
  writePortableSnapshot(join(dir, 'review.json'), { ...state(), initialWorld: 'demo', taskPartners })
  const report = run(0, 'health', 'review')
  assert.equal(report.initialWorld, 'demo')
  assert.equal(report.dns.activePartners, 2)
  assert.equal(report.dns.activeDemoPartners, 2)
  const plan = run(1, 'plan-restore', 'review', '--lost-store')
  assert.equal(plan.quarantine.partnersSuspended, 2)
  assert.equal(plan.quarantine.domainProofsInvalidated, 14)
  for (const { app } of taskPartners.rows) {
    assert.ok(!JSON.stringify([report, plan]).includes(app.contact))
    assert.ok(!JSON.stringify([report, plan]).includes(app.displayName))
  }
})
