import assert from 'node:assert/strict'
import test from 'node:test'
import { SITE_CUSTODIAN_ID, SITE_WORK_CREDIT } from '../../contract/taskPartnerWork.ts'
import { partnerHealth } from './health.ts'
import { day, iso } from './protocol.ts'
import { PartnerWorkService } from './taskWork.ts'

const now = Date.UTC(2026, 11, 13)
const secret = 'private-DO-NOT-PRINT'
const custodian = 'ptn-001'

test('an empty workspace needs no partner attention and reports no observed command age', () => {
  assert.deepEqual(partnerHealth({}, now), {
    ok: true,
    checkedAt: iso(now),
    initialWorld: 'demo',
    dns: { activePartners: 0, activeDemoPartners: 0, bindings: 0, stale: 0, expiring: 0, issues: [] },
    commands: { requested: 0, overdue: 0, oldestRequestedAgeMs: null, uncertain: 0 },
    obligations: { unresolved: 0, held: 0, settlementPending: 0, effectUncertain: 0, inRecovery: 0 },
    rewards: {
      unclaimed: 0, expiringUnclaimed: 0, expiredUnclaimed: 0, expiredHolds: 0,
      failedReleases: 0, failedReturns: 0, assets: [],
    },
  })
})

test('only active production bindings count, including exactly 12 h to refresh and exactly 30 d to lapse', () => {
  const row = {
    app: { partnerId: custodian, environment: 'production', state: 'active', contact: secret },
    bindings: { website: 'web', handoff: 'post' },
    domains: [
      { challenge: { challengeId: 'old', recordValue: secret }, contradicted: true },
      { challenge: { challengeId: 'web', recordValue: secret }, verifiedAt: now - day, observedAt: now - day / 2 },
      { challenge: { challengeId: 'post', recordValue: secret }, verifiedAt: now - 30 * day, observedAt: now - 1 },
    ],
  }
  const taskPartners = { rows: [
    row,
    { ...row, app: { ...row.app, environment: 'sandbox', partnerId: secret } },
    { ...row, app: { ...row.app, state: 'suspended', partnerId: secret } },
  ] }
  const report = partnerHealth({ taskPartners }, now)
  assert.equal(report.ok, false)
  assert.deepEqual(report.dns, {
    activePartners: 1, activeDemoPartners: 0, bindings: 2, stale: 1, expiring: 1,
    issues: [
      { partnerId: custodian, purpose: 'website', status: 'expiring' },
      { partnerId: custodian, purpose: 'handoff', status: 'stale' },
    ],
  })
  assert.ok(!JSON.stringify(report).includes(secret))
  row.domains[2].verifiedAt = now - day
  assert.equal(partnerHealth({ taskPartners }, now - 1).ok, true)
  assert.equal(partnerHealth({ taskPartners }, now).ok, false)
  assert.equal(partnerHealth({ taskPartners }, now + day / 2).dns.stale, 1)
  row.domains[1].contradicted = true
  row.domains[2].observedAt = now + 1
  assert.equal(partnerHealth({ taskPartners }, now).dns.stale, 2)
})

const command = (id, state, age, deadline, kind = 'run') => [id, { view: {
  state, issuedAt: iso(now - age), deadline: iso(deadline), action: { kind, grantRef: secret },
} }]

test('requested ages exclude old terminal commands, overdue is inclusive and recovery does not hide uncertainty', () => {
  const partnerWork = {
    tasks: [],
    commands: [
      command('one', 'requested', 1000, now + day),
      command('two', 'requested', 2000, now),
      command('three', 'succeeded', day, now - 1),
    ],
    obligations: [['old', { state: 'closed' }]],
  }
  const before = partnerHealth({ partnerWork }, now - 1)
  assert.equal(before.ok, true)
  assert.equal(before.commands.oldestRequestedAgeMs, 1999)
  assert.equal(partnerHealth({ partnerWork }, now).ok, false)
  partnerWork.commands.push(command('four', 'uncertain', day, now - 1))
  for (const state of ['held', 'settlement_pending', 'effect_uncertain', 'in_recovery'])
    partnerWork.obligations.push([state, { state, reservationId: secret }])
  const report = partnerHealth({ partnerWork }, now)
  assert.deepEqual(report.commands, { requested: 2, overdue: 1, oldestRequestedAgeMs: 2000, uncertain: 1 })
  assert.deepEqual(report.obligations, { unresolved: 4, held: 1, settlementPending: 1, effectUncertain: 1, inRecovery: 1 })
})

function award(funding = 'held', quantity = '3', changes = {}) {
  return {
    winnerId: secret, funding,
    terms: { description: secret, reward: {
      partnerId: custodian, asset: { assetId: 'points', unit: 'pt', quantity }, holdUntil: iso(now + day),
    } },
    ...changes,
  }
}
const tasks = (...rows) => rows.map((row, index) => [String(index), row])

test('each recovery signal warrants attention on its own, even when the companion records disagree', () => {
  const inspect = (changes) => partnerHealth({ partnerWork: { commands: [], obligations: [], tasks: [], ...changes } }, now)
  for (const state of ['effect_uncertain', 'in_recovery'])
    assert.equal(inspect({ obligations: [['case', { state }]] }).ok, false, state)
  assert.equal(inspect({ commands: [command('unknown', 'uncertain', 1, now + day)] }).ok, false)
  for (const kind of ['release', 'return']) {
    const report = inspect({
      commands: [command('failed', 'failed', 1, now + day, kind)],
      tasks: tasks(award('held', '5', { payoutCommand: 'failed' })),
    })
    assert.equal(report.ok, false, kind)
    assert.equal(report.rewards.unclaimed, 0)
  }
  assert.equal(inspect({ tasks: tasks(award('uncertain')) }).ok, false)
})

test('a malformed identifier or unexpected obligation state cannot turn into report text', () => {
  const inspect = (task, state) => partnerHealth({
    partnerWork: { commands: [], tasks: tasks(task), obligations: [['case', { state }]] },
  }, now)
  const invalid = secret + '@example.org'
  const redacted = (error) => !String(error).includes(secret)
  for (const field of ['partnerId', 'assetId', 'unit']) {
    const task = award()
    const { reward } = task.terms
    if (field === 'partnerId') reward.partnerId = invalid
    else reward.asset[field] = invalid
    assert.throws(() => inspect(task, 'held'), redacted)
  }
  assert.throws(() => inspect(award(), invalid), redacted)
})

test('an unclaimed external award warns 12 hours before expiry and is no longer claimable at expiry', () => {
  const partnerWork = { tasks: tasks(award()), obligations: [], commands: [] }
  const inspect = (elapsed) => partnerHealth({ partnerWork }, now + elapsed)
  assert.equal(inspect(day / 2 - 1).ok, true)
  const warning = inspect(day / 2)
  assert.equal(warning.ok, false)
  assert.equal(warning.rewards.unclaimed, 1)
  assert.equal(warning.rewards.expiringUnclaimed, 1)
  assert.equal(warning.rewards.expiredUnclaimed, 0)
  const expired = inspect(day)
  assert.equal(expired.ok, false)
  assert.equal(expired.rewards.unclaimed, 0)
  assert.equal(expired.rewards.expiringUnclaimed, 0)
  assert.equal(expired.rewards.expiredUnclaimed, 1)
  assert.equal(expired.rewards.expiredHolds, 1)
})

test('amounts count each funded task once, retain exact units across custodians, and never copy private evidence', () => {
  const large = '9'.repeat(38)
  const otherPartner = award('held', '5', { winnerId: undefined })
  otherPartner.terms.reward.partnerId = 'ptn-002'
  const otherUnit = award('held', '7', { winnerId: undefined })
  otherUnit.terms.reward.asset.unit = 'voucher'
  const otherAsset = award('held', '8', { winnerId: undefined })
  otherAsset.terms.reward.asset.assetId = 'silver'
  const partnerWork = {
    tasks: tasks(
      award('held', large, { payoutCommand: 'release' }),
      award('held', '1', { winnerId: undefined, payoutCommand: 'return' }),
      award('reserving', '2', { winnerId: undefined }), award('delivering', '3'), award('returning', '4'),
      award('uncertain', '6'), award('delivered'), award('returned'), award('awaiting'),
      otherPartner, otherUnit, otherAsset, { funding: 'volunteer', terms: { description: secret } },
    ),
    commands: [command('release', 'failed', 10, now + day, 'release'), command('return', 'failed', 20, now + day, 'return')],
    // A checker for the same custodian can have its own obligation bearing the same asset.
    obligations: [['check', { state: 'effect_uncertain', asset: otherPartner.terms.reward.asset, reservationId: secret }]],
    recoveries: [[secret, { externalEvidence: secret }]],
    receipts: [[secret, { signedReceipt: secret }]],
  }
  const state = { partnerWork, sessions: [{ title: secret }] }
  const copy = structuredClone(state)
  const report = partnerHealth(state, now)
  assert.deepEqual(state, copy)
  assert.ok(!JSON.stringify(report).includes(secret))
  assert.equal(report.ok, false)
  assert.deepEqual(report.rewards, {
    unclaimed: 0, expiringUnclaimed: 0, expiredUnclaimed: 0, expiredHolds: 0, failedReleases: 1, failedReturns: 1,
    assets: [
      { partnerId: custodian, assetId: 'points', unit: 'pt', held: '1' + '0'.repeat(38), pending: '9', uncertain: '6' },
      { partnerId: custodian, assetId: 'points', unit: 'voucher', held: '7', pending: '0', uncertain: '0' },
      { partnerId: custodian, assetId: 'silver', unit: 'pt', held: '8', pending: '0', uncertain: '0' },
      { partnerId: 'ptn-002', assetId: 'points', unit: 'pt', held: '5', pending: '0', uncertain: '0' },
    ],
  })
})

test('a real site-credit journal counts a reservation once and drops it after return', () => {
  const owner = { userId: 'a', tenantId: 'b', operator: true }
  const service = new PartnerWorkService({
    now: () => now, directory: {}, audience: 'https://commons.example', canAccessProject: () => true,
  })
  service.issueCredits(owner, owner, { quantity: '3', reference: 'pilot', reason: secret })
  const draft = service.createDraft(owner, 'project', {
    description: secret, deadline: iso(now + day),
    acceptance: { kind: 'sha256-prefix', prefix: 'ac:', difficultyBits: 4 },
    reward: { partnerId: SITE_CUSTODIAN_ID, asset: { ...SITE_WORK_CREDIT, quantity: '3' }, holdUntil: iso(now + 2 * day) },
  })
  const { taskId, termsDigest, termsVersion } = draft
  service.fundFromBalance(owner, 'project', taskId, { termsDigest, termsVersion })
  const partnerWork = service.snapshot()
  service.restore(partnerWork)
  const report = partnerHealth({ partnerWork }, now)
  assert.equal(report.ok, true)
  assert.equal(report.obligations.held, 1)
  assert.deepEqual(report.rewards.assets, [
    { partnerId: SITE_CUSTODIAN_ID, ...SITE_WORK_CREDIT, held: '3', pending: '0', uncertain: '0' },
  ])
  service.cancel(owner, 'project', taskId, { termsDigest, termsVersion })
  const cancelled = partnerHealth({ partnerWork: service.snapshot() }, now)
  assert.equal(cancelled.obligations.unresolved, 0)
  assert.deepEqual(cancelled.rewards.assets, [])
})
