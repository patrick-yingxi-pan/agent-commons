import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { partnerPreflight } from './preflight.ts'
import { verifyOfflineStatement } from './deployment.ts'
import { deploymentVerifierSamples, samplesFor } from './verifierSamples.ts'

const key = (kid: string) => ({ ...generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }), kid })
const site = key('private-site-id')
const recovery = { environment: 'production', partnerId: 'private-custodian', publicKey: key('private-recovery-id') }
const rule = { ruleId: 'private-checker', version: 1, digest: 'a'.repeat(64) }
const samples = [
  { mediaType: 'text/plain', base64: Buffer.from('private-positive').toString('base64'), verdict: 'passed' },
  { mediaType: 'text/plain', base64: 'Mw==', verdict: 'rejected' },
]
const fixture = { rule, samples }
const configured = Object.freeze({
  TASK_PARTNER_WEB_ORIGIN: 'https://private-commons.example',
  TASK_PARTNER_SANDBOX_ORIGIN: 'https://private-sandbox.example',
  TASK_PARTNER_BADGE_ORIGIN: 'https://private-badges.example',
  CORS_ORIGIN: 'https://private-commons.example',
  MAINTAINERS: 'private-incident, private-settlement',
  TASK_PARTNER_INCIDENT_OPERATORS: 'private-incident',
  TASK_PARTNER_SETTLEMENT_OPERATORS: 'private-settlement',
  TASK_PARTNER_RESTORE_PUBLIC_KEY: JSON.stringify(site),
  TASK_PARTNER_RECOVERY_KEYS: JSON.stringify([recovery]),
  TASK_PARTNER_VERIFIER_FIXTURES: JSON.stringify([fixture]),
})
const codes = ['origins', 'maintainers', 'recovery_roles', 'restore_key', 'recovery_keys', 'verifier_samples']

function inspect(env: Record<string, string | undefined>) {
  const result = partnerPreflight(env)
  assert.deepEqual(result.checks.map(c => c.code), codes)
  assert.ok(result.checks.every(c => c.message.length > 0))
  assert.equal(result.ok, result.checks.every(c => c.status === 'pass'))
  const output = JSON.stringify(result)
  for (const value of ['private-', site.x, recovery.publicKey.x, samples[0].base64, rule.digest]) {
    assert.ok(!output.includes(value), 'A configuration value appeared in diagnostics.')
  }
  return Object.fromEntries(result.checks.map(c => [c.code, c.status]))
}

test('preflight reports complete inputs and every unavailable capability without exposing deployment values', () => {
  assert.deepEqual(Object.values(inspect(configured)), codes.map(() => 'pass'))
  assert.deepEqual(Object.values(inspect({})), codes.map(() => 'unconfigured'))
  for (const absent of Object.keys(configured)) {
    assert.ok(Object.values(inspect({ ...configured, [absent]: undefined })).includes('unconfigured'), absent)
  }
  assert.equal(inspect({ ...configured, TASK_PARTNER_RECOVERY_KEYS: '[]' }).recovery_keys, 'unconfigured')
  assert.equal(inspect({ ...configured, TASK_PARTNER_RECOVERY_KEYS: JSON.stringify([{ ...recovery, environment: 'sandbox' }]) }).recovery_keys, 'unconfigured')
  assert.equal(inspect({ ...configured, TASK_PARTNER_VERIFIER_FIXTURES: '[]' }).verifier_samples, 'unconfigured')
})

test('preflight requires distinct HTTPS hosts, exact CORS, and separate recovery operators drawn from maintainer IDs', () => {
  for (const change of [
    { TASK_PARTNER_WEB_ORIGIN: 'http://private-commons.example' },
    { TASK_PARTNER_BADGE_ORIGIN: configured.TASK_PARTNER_SANDBOX_ORIGIN + ':444' },
    { TASK_PARTNER_SANDBOX_ORIGIN: 'https://name:private-password@host.example' },
    { CORS_ORIGIN: configured.TASK_PARTNER_BADGE_ORIGIN },
    { CORS_ORIGIN: configured.TASK_PARTNER_WEB_ORIGIN + '/' },
  ]) assert.equal(inspect({ ...configured, ...change }).origins, 'fail')
  for (const id of ['private-settlement', 'private-incident, private-settlement', 'private-outsider', 'PRIVATE-INCIDENT']) {
    assert.equal(inspect({ ...configured, TASK_PARTNER_INCIDENT_OPERATORS: id }).recovery_roles, 'fail')
  }
  assert.equal(
    inspect({
      ...configured,
      MAINTAINERS: 'User-Incident, User-Settlement',
      TASK_PARTNER_INCIDENT_OPERATORS: 'User-Incident',
      TASK_PARTNER_SETTLEMENT_OPERATORS: 'User-Settlement',
    }).recovery_roles,
    'pass',
    'mixed-case maintainer IDs matched verbatim in recovery roles must pass preflight',
  )
  assert.equal(
    inspect({
      ...configured,
      MAINTAINERS: 'User-A, user-a',
      TASK_PARTNER_INCIDENT_OPERATORS: 'User-A',
      TASK_PARTNER_SETTLEMENT_OPERATORS: 'user-a',
    }).recovery_roles,
    'fail',
    'case-colliding incident and settlement IDs must fail preflight',
  )
  assert.equal(inspect({ ...configured, MAINTAINERS: 'private-email@example.com' }).maintainers, 'fail')
})

test('preflight checks every recovery entry, including key ambiguity and independent site restore authority', () => {
  for (const jwk of [{ ...site, d: 'private-seed' }, { ...site, x: 'A'.repeat(43) }, { ...site, crv: 'X25519' }]) {
    assert.equal(inspect({ ...configured, TASK_PARTNER_RESTORE_PUBLIC_KEY: JSON.stringify(jwk) }).restore_key, 'fail')
  }
  for (const entry of [null, recovery, { ...recovery, partnerId: '' }, { ...recovery, environment: 'invalid' },
    { ...recovery, publicKey: { ...site, kid: 'private-other-id' } },
    { ...recovery, publicKey: { ...recovery.publicKey, kid: 'another', d: 'private-seed' } }]) {
    assert.equal(inspect({ ...configured, TASK_PARTNER_RECOVERY_KEYS: JSON.stringify([recovery, entry]) }).recovery_keys, 'fail')
  }
  const second = { ...recovery, partnerId: 'private-other-custodian', publicKey: key(recovery.publicKey.kid) }
  assert.equal(inspect({ ...configured, TASK_PARTNER_RECOVERY_KEYS: JSON.stringify([recovery, second]) }).recovery_keys, 'pass')
})

test('preflight validates every exact rule and rejects duplicate, one-sided, repeated or malformed conformance samples', () => {
  const next = { ...rule, version: 2 }
  for (const entry of [fixture, { rule: { ...next, version: 0 }, samples }, { rule: { ...next, digest: 'BAD' }, samples },
    { rule: next, samples: [samples[0], { ...samples[1], verdict: 'passed' }] },
    { rule: next, samples: [samples[0], { ...samples[0], verdict: 'rejected' }] },
    { rule: next, samples: [samples[0], { ...samples[1], base64: 'Mw' }] }]) {
    assert.equal(inspect({ ...configured, TASK_PARTNER_VERIFIER_FIXTURES: JSON.stringify([fixture, entry]) }).verifier_samples, 'fail')
  }
  const invalid = '{"private-secret":'
  const statuses = inspect({ ...configured, TASK_PARTNER_RESTORE_PUBLIC_KEY: invalid,
    TASK_PARTNER_RECOVERY_KEYS: invalid, TASK_PARTNER_VERIFIER_FIXTURES: invalid })
  assert.deepEqual([statuses.restore_key, statuses.recovery_keys, statuses.verifier_samples], ['fail', 'fail', 'fail'])
})

test('preflight reports unrelated bad rows while live recovery and conformance remain scoped to their exact entries', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const kid = 'signed-recovery'
  const record = { ...recovery, publicKey: { ...publicKey.export({ format: 'jwk' }), kid } }
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = encode({ alg: 'Ed25519', typ: 'partner-recovery+jwt', kid }) + '.' + encode({ proof: 'ok' })
  const token = unsigned + '.' + sign(null, Buffer.from(unsigned), privateKey).toString('base64url')
  const keys = 'TASK_PARTNER_RECOVERY_KEYS', fixtures = 'TASK_PARTNER_VERIFIER_FIXTURES'
  const before = { [keys]: process.env[keys], [fixtures]: process.env[fixtures] }
  try {
    process.env[keys] = JSON.stringify([record, { ...record, partnerId: 'other', publicKey: null }])
    process.env[fixtures] = JSON.stringify([fixture, { rule: { ...rule, version: 2 }, samples: [] }])
    const report = inspect({ ...configured, [keys]: process.env[keys], [fixtures]: process.env[fixtures] })
    assert.equal(report.recovery_keys, 'fail')
    assert.equal(report.verifier_samples, 'fail')
    assert.deepEqual(verifyOfflineStatement('production', recovery.partnerId, token).claims, { proof: 'ok' })
    assert.throws(() => verifyOfflineStatement('sandbox', recovery.partnerId, token))
    assert.deepEqual(samplesFor(rule, deploymentVerifierSamples), samples)
    process.env[keys] = JSON.stringify([record, record])
    process.env[fixtures] = JSON.stringify([fixture, fixture])
    assert.throws(() => verifyOfflineStatement('production', recovery.partnerId, token), /Ambiguous/)
    assert.throws(() => samplesFor(rule, deploymentVerifierSamples), /configure positive and negative samples/)
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})
