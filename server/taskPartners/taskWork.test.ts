import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { PartnerWorkService } from './taskWork.ts'
import { partnerHealth } from './health.ts'
import { verifiedJws } from './protocol.ts'
import { hash } from './taskTerms.ts'
import { SITE_CUSTODIAN_ID, SITE_WORK_CREDIT } from '../../contract/taskPartnerWork.ts'

const alice = { userId: 'alice', tenantId: 'alpha' },
  bob = { userId: 'bob', tenantId: 'beta' },
  carol = { userId: 'carol', tenantId: 'gamma' }
const project = 'project-1',
  env = 'production',
  custodian = 'orchard',
  provider = 'acorn',
  verifier = 'maple'
const payer = { partnerId: custodian },
  model = { partnerId: provider },
  checker = { partnerId: verifier }
const rule = { ruleId: 'syntax', version: 1, digest: hash('valid syntax') }
const asset = { assetId: 'orchard.voucher', unit: 'voucher', quantity: '3' }
const at = Date.parse('2026-11-19T09:00:00Z')
const iso = (date) => new Date(date).toISOString()
const version = (t) => ({ taskId: t.taskId, termsDigest: t.termsDigest, termsVersion: t.termsVersion })
const updated = (t) => ({ termsDigest: t.termsDigest, termsVersion: t.termsVersion })

test('rehydrating a workspace without a partner slice replaces all prior task records', () => {
  const { service } = fixture()
  const empty = service.snapshot()
  service.createDraft(alice, project, { description: 'Draft in the previous workspace' })
  assert.equal(service.list(alice, project).length, 1)
  service.restore(undefined)
  assert.deepEqual(service.snapshot(), empty)
})
const jws = (typ, claims, keys) => {
  const payload = [{ alg: 'Ed25519', typ, kid: 'k1' }, claims]
    .map((x) => Buffer.from(JSON.stringify(x)).toString('base64url'))
    .join('.')
  return payload + '.' + sign(null, Buffer.from(payload), keys.privateKey).toString('base64url')
}
function fixture(extra = {}) {
  const keys = generateKeyPairSync('ed25519'),
    recoveryKeys = generateKeyPairSync('ed25519')
  const clock = { now: at },
    audience = 'https://commons.example/production',
    hidden = new Set()
  const profiles = Object.fromEntries(
    [custodian, provider, verifier].map((partnerId) => [
      partnerId,
      {
        partnerId,
        status: 'active',
        displayName: 'Orchard Works',
        capabilities: partnerId === provider ? ['model-provider'] : ['custodian', 'verifier'],
        identity: {
          domainAscii: partnerId + '.example',
          identityRevision: 1,
          asOf: iso(at),
          verifiedAt: iso(at),
          validUntil: iso(at + 86_400_000),
          profilePath: '/partners/' + partnerId,
          collisionSignals: [],
          relatedPartners: [],
        },
      },
    ]),
  )
  const decode = (token, typ, k) =>
    verifiedJws(token, typ, () => ({ ...k.publicKey.export({ format: 'jwk' }), kid: 'k1' }))
  const directory = {
    publicProfile: (partnerId) => profiles[partnerId],
    machineEnrollment: (env, partnerId) => {
      const p = profiles[partnerId]
      if (!p || p.status !== 'active') throw Object.assign(new Error('inactive'), { status: 409 })
      return {
        domainAscii: p.identity.domainAscii,
        identityRevision: p.identity.identityRevision,
        capabilities: p.capabilities,
        handoffUrl: 'https://' + partnerId + '.example/authorize',
        catalog: {
          models: [{ model: 'oak', efforts: ['high'] }],
          assets: [{ assetId: asset.assetId, unit: 'voucher' }],
          rules: [rule],
        },
      }
    },
    verifyPartnerJws: (env, partnerId, token, typ) => decode(token, typ, keys),
  }
  const opts = {
    directory,
    now: () => clock.now,
    audience,
    canAccessProject: (actor, p) => p === project && !hidden.has(actor.userId),
    verifyRecovery: (_env, _partner, token) => decode(token, 'partner-recovery+jwt', recoveryKeys),
    ...extra,
  }
  const service = new PartnerWorkService(opts)
  function authorize(actor, t, worker, purpose, expectedIdentity?) {
    const begin = service.startHandoff(actor, env, {
      ...version(t),
      partnerId: worker.partnerId,
      purpose,
      ...(expectedIdentity && { expectedIdentity }),
    })
    const offer = service.exchange(worker, env, begin.handoffId, { startCode: begin.startCode })
    assert.throws(() => service.exchange(worker, env, begin.handoffId, { startCode: begin.startCode }))
    const { grant, actorRef, nonce } = offer
    const signedGrant = jws(
      'partner-handoff+jwt',
      {
        iss: worker.partnerId,
        aud: audience,
        iat: Math.floor(clock.now / 1000),
        jti: randomUUID(),
        exp: Date.parse(offer.expiresAt) / 1000,
        ...version(t),
        environment: env,
        handoffId: offer.handoffId,
        actorRef,
        nonce,
        grant,
        grantRef: randomUUID(),
        accountLabel: 'Account ••19',
      },
      keys,
    )
    assert.equal(service.attest(worker, env, begin.handoffId, { signedGrant }).state, 'attested')
    service.decideHandoff(actor, env, begin.handoffId, { decision: 'confirm', termsDigest: t.termsDigest })
    return begin
  }
  const signedReceipt = (cmd, outcome, overrides = {}) =>
    jws(
      'partner-receipt+jwt',
      {
        ...version(cmd),
        iss: cmd.partnerId,
        aud: audience,
        iat: Math.floor(clock.now / 1000),
        jti: randomUUID(),
        commandId: cmd.commandId,
        environment: env,
        outcome,
        ...overrides,
      },
      keys,
    )
  return { service, opts, authorize, signedReceipt, clock, profiles, hidden, keys, recoveryKeys, audience }
}
const funded = {
  description: 'Find a nonce',
  acceptance: { kind: 'sha256-prefix', prefix: 'ac:', difficultyBits: 4 },
  deadline: iso(at + 3_600_000),
  reward: { partnerId: custodian, asset, holdUntil: iso(at + 7_200_000) },
}
test('booting an existing starter preserves the requester’s edited terms and published offer', () => {
  const f = fixture()
  const key = 'task-' + 'a'.repeat(32)
  const draft = f.service.createDraft(alice, project, { description: 'First review' }, key)
  const revised = f.service.saveTerms(alice, project, key, {
    expectedVersion: draft.termsVersion, terms: { description: 'My edited review' },
  })
  f.service.publish(alice, project, key, updated(revised))
  const restored = new PartnerWorkService(f.opts)
  restored.restore(f.service.snapshot())
  const original = restored.createDraft(alice, project, { description: 'First review' }, key)
  assert.equal(original.terms.description, 'My edited review')
  assert.equal(original.status, 'published')
  assert.equal(restored.list(alice, project).length, 1)
})

test('a simulated issuer is disclosed in the handoff, saved task identity and private operations', () => {
  const f = fixture()
  f.profiles[custodian].demo = true
  const draft = f.service.createDraft(alice, project, funded)
  const begin = f.service.startHandoff(alice, env, { ...version(draft), partnerId: custodian, purpose: 'reserve' })
  assert.equal(begin.demo, true)
  assert.equal(f.service.handoff(alice, env, begin.handoffId).demo, true)
  const { cmd, signedReceipt } = reserve(f, draft)
  f.service.receipt(payer, env, cmd.commandId, { signedReceipt })
  f.service.publish(alice, project, draft.taskId, updated(draft))
  const restored = new PartnerWorkService(f.opts)
  restored.restore(f.service.snapshot())
  assert.equal(restored.view(bob, project, draft.taskId).partners.find(p => p.partnerId === custodian).demo, true)
  assert.deepEqual(restored.recentPartnerActivity(custodian), [
    { kind: 'reserve', state: 'succeeded', issuedAt: cmd.issuedAt, commandId: cmd.commandId, taskId: draft.taskId },
  ])
  assert.deepEqual(restored.recentPartnerActivity(provider), [])
})
function reserve(f, t) {
  f.authorize(alice, t, payer, 'reserve')
  const [cmd] = f.service.commands(payer, env)
  assert.equal(cmd.action.kind, 'reserve')
  const outcome = { ...cmd.action, reservationId: randomUUID() }
  const signedReceipt = f.signedReceipt(cmd, outcome)
  return { cmd, outcome, signedReceipt }
}
const nonce = () => {
  for (let i = 0; ; i++) if (hash('ac:' + i).startsWith('0')) return String(i)
}

test('a private draft publishes open-ended volunteer work, preserves exact bytes and excludes inaccessible Projects', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, { description: 'Comment on the guide' })
  assert.equal(t.funding, 'volunteer')
  assert.deepEqual(s.list(bob, project), [])
  assert.throws(() => s.view(bob, project, t.taskId), { status: 404 })
  assert.throws(() => s.publish(bob, project, t.taskId, updated(t)), { status: 404 })
  const updatedTerms = s.saveTerms(alice, project, t.taskId, {
    expectedVersion: 1,
    terms: { description: 'Review the guide' },
  })
  assert.throws(() => s.publish(alice, project, t.taskId, {}), { status: 400 })
  assert.throws(() => s.publish(alice, project, t.taskId, updated(t)), { status: 409 })
  s.publish(alice, project, t.taskId, updated(updatedTerms))
  const result = s.submit(bob, project, t.taskId, { ...updated(updatedTerms), text: 'Good\n' })
  assert.deepEqual(
    result.submissions.map((x) => [x.mine, x.text, x.verdict, x.provenance]),
    [[true, 'Good\n', 'open', 'optional']],
  )
  assert.equal(s.view(carol, project, t.taskId).submissions[0].mine, false)
  f.hidden.add('bob')
  assert.throws(() => s.view(bob, project, t.taskId), { status: 404 })
  assert.throws(() => s.submit(bob, project, t.taskId, { ...updated(updatedTerms), text: 'again' }), { status: 404 })
})

test('reward requires executable terms and the exact reserve; authorization can be withdrawn before dispatch and duplicate delivery stays single after restart', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded)
  assert.throws(() => s.publish(alice, project, t.taskId, {}), { status: 400 })
  assert.throws(() => s.publish(alice, project, t.taskId, updated(t)), { status: 409 })
  const noRule = s.createDraft(alice, project, { ...funded, acceptance: undefined })
  assert.throws(() => s.publish(alice, project, noRule.taskId, updated(noRule)), { code: 'acceptance_required' })
  f.profiles[custodian].identity.collisionSignals = ['exact_name']
  assert.throws(() => s.startHandoff(alice, env, { ...version(t), partnerId: custodian, purpose: 'reserve' }), {
    code: 'identity_confirmation_required',
  })
  const withdrawn = f.authorize(alice, t, payer, 'reserve', { domainAscii: 'orchard.example', identityRevision: 1 })
  assert.equal(s.hasCurrentPin(alice, custodian, f.profiles[custodian].identity), true)
  assert.equal(s.hasCurrentPin(bob, custodian, f.profiles[custodian].identity), false)
  s.decideHandoff(alice, env, withdrawn.handoffId, { decision: 'withdraw', termsDigest: t.termsDigest })
  assert.deepEqual(s.commands(payer, env), [])
  const { cmd, signedReceipt, outcome } = reserve(f, t)
  assert.throws(
    () =>
      s.receipt(payer, env, cmd.commandId, {
        signedReceipt: f.signedReceipt(cmd, { ...outcome, asset: { ...asset, quantity: '2' } }),
      }),
    { code: 'receipt_mismatch' },
  )
  assert.throws(() => s.publish(alice, project, t.taskId, {}), { status: 400 })
  assert.throws(() => s.publish(alice, project, t.taskId, updated(t)), { status: 409 })
  const ack = s.receipt(payer, env, cmd.commandId, { signedReceipt })
  s.publish(alice, project, t.taskId, updated(t))
  assert.equal(s.list(bob, project).length, 1)
  let wrong = 'bad'
  while (hash('ac:' + wrong).startsWith('0')) wrong += 'x'
  assert.equal(s.submit(carol, project, t.taskId, { ...updated(t), text: wrong }).submissions[0].verdict, 'rejected')
  const winner = s.submit(bob, project, t.taskId, { ...updated(t), text: nonce() })
  assert.equal(winner.winnerId, winner.submissions[1].submissionId)
  assert.throws(() => s.submit(carol, project, t.taskId, { ...updated(t), text: nonce() }), { status: 409 })
  assert.throws(() => s.cancel(alice, project, t.taskId, updated(t)), { status: 409 })
  f.authorize(bob, t, payer, 'receive', { domainAscii: 'orchard.example', identityRevision: 1 })
  const [release] = s.commands(payer, env)
  assert.equal(release.action.kind, 'release')
  assert.equal(release.action.reservationId, outcome.reservationId)
  const paid = f.signedReceipt(release, { ...release.action, transferRef: 'payout' })
  const paidAck = s.receipt(payer, env, release.commandId, { signedReceipt: paid })
  const restored = new PartnerWorkService(f.opts)
  restored.restore(s.snapshot())
  assert.deepEqual(restored.receipt(payer, env, cmd.commandId, { signedReceipt }), ack)
  assert.deepEqual(restored.receipt(payer, env, release.commandId, { signedReceipt: paid }), paidAck)
  assert.deepEqual(restored.commands(payer, env), [])
  assert.equal(restored.view(alice, project, t.taskId).funding, 'delivered')
  assert.equal(restored.obligations({ ...alice, operator: true }, env)[0].state, 'closed')
})

test('the run and its external verifier can only read assigned bytes, and require separate provenance and acceptance evidence', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, {
    description: 'Produce a review',
    participation: 'single-claim',
    acceptance: { kind: 'partner', partnerId: verifier, rule },
    provenance: { partnerId: provider, model: 'oak', effort: 'high', maxInputTokens: 120, maxOutputTokens: 80 },
  })
  s.publish(alice, project, t.taskId, updated(t))
  s.claim(bob, project, t.taskId, updated(t))
  assert.throws(() => s.claim(carol, project, t.taskId, updated(t)), { status: 409 })
  f.authorize(bob, t, model, 'run')
  const [cmd] = s.commands(model, env)
  assert.equal(s.artifact(model, env, cmd.commandId, cmd.action.input.artifactId).bytes.toString(), 'Produce a review')
  assert.throws(() => s.artifact(payer, env, cmd.commandId, cmd.action.input.artifactId), { status: 404 })
  const bytes = Buffer.from('My review'),
    ref = s.upload(model, env, cmd.commandId, 'text/plain', bytes, hash(bytes))
  const outcome = {
    kind: 'run',
    submissionId: cmd.action.submissionId,
    grantRef: cmd.action.grantRef,
    providerRunId: 'run-1',
    inputDigest: cmd.action.input.digest,
    actualModel: 'oak',
    actualEffort: 'high',
    output: ref,
  }
  assert.throws(
    () =>
      s.receipt(model, env, cmd.commandId, {
        signedReceipt: f.signedReceipt(cmd, { ...outcome, output: { ...ref, artifactId: 'other' } }),
      }),
    { code: 'artifact_mismatch' },
  )
  assert.throws(
    () =>
      s.receipt(model, env, cmd.commandId, {
        signedReceipt: f.signedReceipt(cmd, { ...outcome, grantRef: 'another-grant' }),
      }),
    { code: 'receipt_mismatch' },
  )
  // A truthful receipt for a different effort is recorded, not refused: the
  // shortfall is failed provenance, and the checker still runs on the output.
  f.clock.now += 1000
  const lowEffort = f.signedReceipt(cmd, { ...outcome, actualEffort: 'low' })
  const ack = s.receipt(model, env, cmd.commandId, { signedReceipt: lowEffort })
  assert.deepEqual(s.receipt(model, env, cmd.commandId, { signedReceipt: lowEffort }), ack)
  const [submission] = s.view(alice, project, t.taskId).submissions
  assert.deepEqual([submission.text, submission.provenance, submission.verdict], ['My review', 'failed', 'pending'])
  assert.deepEqual(submission.provenanceEvidence, {
    issuer: {
      partnerId: provider,
      displayName: 'Orchard Works',
      domainAscii: 'acorn.example',
      identityRevision: 1,
      profilePath: '/partners/acorn',
    },
    recordedAt: iso(f.clock.now),
    actualModel: 'oak',
    actualEffort: 'low',
    shortfall: 'effort_mismatch',
  })
  assert.equal(JSON.stringify(s.view(bob, project, t.taskId)).includes('run-1'), false)
  const [verify] = s.commands(checker, env)
  assert.deepEqual(s.artifact(checker, env, verify.commandId, ref.artifactId).bytes, bytes)
  const verdict = {
    kind: 'verify',
    submissionId: submission.submissionId,
    submissionDigest: ref.digest,
    rule,
    verdict: 'rejected',
    detailCode: 'incomplete',
  }
  f.profiles[verifier].displayName = 'Maple Checks'
  s.receipt(checker, env, verify.commandId, { signedReceipt: f.signedReceipt(verify, verdict) })
  f.profiles[verifier].displayName = 'Renamed Later'
  const checked = s.view(bob, project, t.taskId).submissions[0]
  assert.equal(checked.verdict, 'rejected')
  // The verifier is frozen as it stood when its signed verdict was accepted.
  assert.deepEqual(checked.acceptanceEvidence, {
    issuer: {
      partnerId: verifier,
      displayName: 'Maple Checks',
      domainAscii: 'maple.example',
      identityRevision: 1,
      profilePath: '/partners/maple',
    },
    recordedAt: iso(f.clock.now),
    detailCode: 'incomplete',
  })
  const restored = new PartnerWorkService(f.opts)
  restored.restore(s.snapshot())
  assert.deepEqual(restored.view(bob, project, t.taskId).submissions[0], checked)
})

test('a run for another model never wins a reward; a later attested run does, and a failed run records its reason', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, {
    ...funded,
    provenance: { partnerId: provider, model: 'oak', effort: 'high', maxInputTokens: 120, maxOutputTokens: 80 },
  })
  const { cmd: reserveCmd, signedReceipt } = reserve(f, t)
  s.receipt(payer, env, reserveCmd.commandId, { signedReceipt })
  s.publish(alice, project, t.taskId, updated(t))
  assert.equal(s.publishedThread(project, t.taskId).target, '3 vouchers')
  const run = (actor, text, claim) => {
    f.authorize(actor, t, model, 'run')
    const cmd = s.commands(model, env).find((c) => c.action.kind === 'run' && c.state === 'requested')
    const bytes = Buffer.from(text),
      ref = s.upload(model, env, cmd.commandId, 'text/plain', bytes, hash(bytes))
    const outcome = {
      kind: 'run',
      submissionId: cmd.action.submissionId,
      grantRef: cmd.action.grantRef,
      providerRunId: randomUUID(),
      inputDigest: cmd.action.input.digest,
      actualModel: 'oak',
      actualEffort: 'high',
      output: ref,
      ...claim,
    }
    s.receipt(model, env, cmd.commandId, { signedReceipt: f.signedReceipt(cmd, outcome) })
    return s.view(alice, project, t.taskId).submissions.find((x) => x.submissionId === cmd.action.submissionId)
  }
  const birch = run(bob, nonce(), { actualModel: 'birch', actualEffort: undefined })
  assert.deepEqual([birch.verdict, birch.provenance], ['passed', 'failed'])
  assert.equal(birch.provenanceEvidence.shortfall, 'model_mismatch')
  assert.equal(birch.provenanceEvidence.actualModel, 'birch')
  assert.equal('actualEffort' in birch.provenanceEvidence, false)
  // The sha256 check ran here, so its evidence names no external issuer.
  assert.deepEqual(birch.acceptanceEvidence, { recordedAt: iso(f.clock.now) })
  let view = s.view(alice, project, t.taskId)
  assert.deepEqual([view.status, view.winnerId, view.funding], ['published', undefined, 'held'])
  // A provider-reported failure is kept with its reason, never as an attestation.
  f.authorize(carol, t, model, 'run')
  const failing = s.commands(model, env).find((c) => c.action.kind === 'run' && c.state === 'requested')
  s.receipt(model, env, failing.commandId, {
    signedReceipt: f.signedReceipt(failing, { kind: 'failed', actionKind: 'run', reasonCode: 'quota_exceeded' }),
  })
  const failed = s.view(alice, project, t.taskId).submissions.find((x) => x.submissionId === failing.action.submissionId)
  assert.deepEqual([failed.provenance, failed.verdict], ['failed', 'unavailable'])
  assert.deepEqual(
    [failed.provenanceEvidence.issuer.partnerId, failed.provenanceEvidence.shortfall, failed.provenanceEvidence.reasonCode],
    [provider, 'run_failed', 'quota_exceeded'],
  )
  const oak = run(bob, nonce(), {})
  assert.deepEqual([oak.verdict, oak.provenance, oak.provenanceEvidence.shortfall], ['passed', 'attested', undefined])
  view = s.view(alice, project, t.taskId)
  assert.deepEqual([view.status, view.winnerId], ['closed', oak.submissionId])
  const restored = new PartnerWorkService(f.opts)
  const row = (snapshot) => snapshot.tasks.find(([key]) => key === t.taskId)[1]
  for (const tamper of [
    (task) => delete task.submissions[0].provenanceEvidence.shortfall,
    (task) => (task.submissions[0].provenanceEvidence.shortfall = 'close_enough'),
    (task) => (task.submissions[0].acceptanceEvidence.recordedAt = 'yesterday'),
    (task) => (task.fundingConfirmedAt = 'soon'),
  ]) {
    const corrupt = s.snapshot()
    tamper(row(corrupt))
    assert.throws(() => restored.restore(corrupt), /Inconsistent partner work journal/)
  }
  restored.restore(s.snapshot())
  assert.deepEqual(restored.view(alice, project, t.taskId), view)
  // A journal written before evidence and confirmation time existed still
  // admits passed, attested, failed and held rows.
  const legacy = s.snapshot()
  const old = row(legacy)
  delete old.fundingConfirmedAt
  for (const sub of old.submissions) {
    delete sub.acceptanceEvidence
    delete sub.provenanceEvidence
  }
  assert.deepEqual(
    [...new Set(old.submissions.map((x) => x.provenance))].sort(),
    ['attested', 'failed'],
  )
  restored.restore(legacy)
  const plain = restored.view(alice, project, t.taskId)
  assert.equal(plain.fundingConfirmedAt, undefined)
  assert.ok(plain.submissions.every((x) => !x.acceptanceEvidence && !x.provenanceEvidence))
})

test('requester, submitter and visitor task views conform to the published TaskOfferView contract', () => {
  const doc = JSON.parse(readFileSync(new URL('../../docs/design/task-partner-api.openapi.json', import.meta.url), 'utf8'))
  const ajv = new Ajv2020({ strict: false, validateFormats: false })
  ajv.addSchema({ components: { schemas: doc.components.schemas } }, 'contract')
  const conform = ajv.getSchema('contract#/components/schemas/TaskOfferView')
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, { ...funded, acceptance: { kind: 'partner', partnerId: verifier, rule } })
  const views = [s.view(alice, project, t.taskId)]
  const { cmd, signedReceipt } = reserve(f, t)
  s.receipt(payer, env, cmd.commandId, { signedReceipt })
  s.publish(alice, project, t.taskId, updated(t))
  const sub = s.submit(bob, project, t.taskId, { ...updated(t), text: 'Answer' }).submissions[0]
  const [verify] = s.commands(checker, env)
  s.receipt(checker, env, verify.commandId, {
    signedReceipt: f.signedReceipt(verify, {
      kind: 'verify', submissionId: sub.submissionId, submissionDigest: sub.digest, rule, verdict: 'passed', detailCode: 'exact',
    }),
  })
  views.push(s.view(alice, project, t.taskId), s.view(bob, project, t.taskId), s.view(carol, project, t.taskId))
  assert.ok(views[0].publicationBlockers.length > 0)
  assert.equal(views[2].submissions[0].acceptanceEvidence.issuer.partnerId, verifier)
  for (const view of views) assert.ok(conform(view), ajv.errorsText(conform.errors))
})

test('a requester draft names every publication blocker beside its field, and confirmation time survives uncertainty', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded)
  assert.deepEqual(s.view(alice, project, t.taskId).publicationBlockers, [
    { field: 'reward', code: 'reward_unreserved', message: 'Reserve all 3 vouchers with Orchard Works before publishing.' },
  ])
  const noRule = s.createDraft(alice, project, { ...funded, acceptance: undefined })
  assert.deepEqual(
    s.view(alice, project, noRule.taskId).publicationBlockers.map((b) => [b.field, b.code]),
    [
      ['acceptance', 'acceptance_required'],
      ['reward', 'reward_unreserved'],
    ],
  )
  const otherRule = s.createDraft(alice, project, {
    description: 'Check it',
    acceptance: { kind: 'partner', partnerId: verifier, rule: { ...rule, version: 2 } },
    provenance: { partnerId: provider, model: 'elm', maxInputTokens: 10, maxOutputTokens: 10 },
  })
  assert.deepEqual(s.view(alice, project, otherRule.taskId).publicationBlockers, [
    { field: 'acceptance', code: 'unavailable_rule', message: 'Orchard Works cannot currently run this rule version.' },
    { field: 'provenance', code: 'unavailable_model', message: 'Orchard Works cannot currently attest this model and effort.' },
  ])
  f.profiles[custodian].status = 'suspended'
  assert.deepEqual(s.view(alice, project, t.taskId).publicationBlockers, [
    { field: 'reward', code: 'partner_unavailable', message: 'Orchard Works is not currently available.' },
  ])
  f.profiles[custodian].status = 'active'
  const started = s.startHandoff(alice, env, { ...version(t), partnerId: custodian, purpose: 'reserve' })
  assert.deepEqual(s.view(alice, project, t.taskId).publicationBlockers, [
    { field: 'reward', code: 'reward_authorizing', message: 'Finish authorizing the reservation with Orchard Works.' },
  ])
  s.decideHandoff(alice, env, started.handoffId, { decision: 'decline', termsDigest: t.termsDigest })
  f.authorize(alice, t, payer, 'reserve')
  // Confirmed but not yet collected by the holder: already waiting on it.
  const confirmed = s.view(alice, project, t.taskId)
  assert.deepEqual([confirmed.funding, confirmed.fundingConfirmedAt], ['awaiting', undefined])
  assert.deepEqual(confirmed.publicationBlockers, [
    { field: 'reward', code: 'reward_unconfirmed', message: 'Waiting for Orchard Works to confirm all 3 vouchers.' },
  ])
  const [cmd] = s.commands(payer, env)
  const reserving = s.view(alice, project, t.taskId)
  assert.deepEqual([reserving.funding, reserving.fundingConfirmedAt], ['reserving', iso(at)])
  assert.deepEqual(reserving.publicationBlockers, confirmed.publicationBlockers)
  f.clock.now += 60_000
  s.receipt(payer, env, cmd.commandId, {
    signedReceipt: f.signedReceipt(cmd, { kind: 'unknown', actionKind: 'reserve', reasonCode: 'timeout' }),
  })
  const uncertain = s.view(alice, project, t.taskId)
  assert.equal(uncertain.funding, 'uncertain')
  assert.equal(uncertain.fundingConfirmedAt, iso(at))
  assert.equal(uncertain.publicationBlockers[0].code, 'reward_uncertain')
  f.clock.now = Date.parse(funded.deadline) + 1
  assert.equal(
    s.view(alice, project, t.taskId).publicationBlockers.some((b) => b.field === 'deadline' && b.code === 'deadline_passed'),
    true,
  )
  const restored = new PartnerWorkService(f.opts)
  restored.restore(s.snapshot())
  assert.equal(restored.view(alice, project, t.taskId).fundingConfirmedAt, iso(at))
})

test('a held reward clears its blocker with a confirmation time, and only the requester draft carries blockers', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded)
  const { cmd, signedReceipt } = reserve(f, t)
  f.clock.now += 5_000
  s.receipt(payer, env, cmd.commandId, { signedReceipt })
  const held = s.view(alice, project, t.taskId)
  assert.deepEqual([held.funding, held.fundingConfirmedAt, held.publicationBlockers], ['held', iso(f.clock.now), []])
  s.publish(alice, project, t.taskId, updated(t))
  assert.equal('publicationBlockers' in s.view(alice, project, t.taskId), false)
  assert.equal('publicationBlockers' in s.view(bob, project, t.taskId), false)
})

test('ambiguous external settlement freezes the hold; recovery requires separate operators, a recovery signature and the original command', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded),
    { cmd, signedReceipt } = reserve(f, t)
  s.receipt(payer, env, cmd.commandId, { signedReceipt })
  s.publish(alice, project, t.taskId, updated(t))
  s.cancel(alice, project, t.taskId, updated(t))
  const [refund] = s.commands(payer, env)
  s.receipt(payer, env, refund.commandId, {
    signedReceipt: f.signedReceipt(refund, { kind: 'unknown', actionKind: 'return', reasonCode: 'ack_lost' }),
  })
  const incident = { ...alice, operator: true, freshAuth: true, recoveryRole: 'incident' },
    settlement = { ...bob, operator: true, freshAuth: true, recoveryRole: 'settlement' }
  const [o] = s.obligations(incident, env)
  const r = s.recover(incident, env, o.obligationId, {
    action: 'open',
    mode: 'lookup',
    reason: 'Look up transfer',
    commandId: refund.commandId,
    expectedRevision: o.revision,
  })
  assert.throws(
    () =>
      s.recover({ ...incident, recoveryRole: 'settlement' }, env, o.obligationId, {
        action: 'authorize',
        recoveryId: r.recoveryId,
        expectedRevision: 1,
      }),
    { status: 403 },
  )
  s.recover(settlement, env, o.obligationId, { action: 'authorize', recoveryId: r.recoveryId, expectedRevision: 1 })
  const claims = {
    ...version(t),
    jti: 'receipt-offline',
    iss: custodian,
    aud: f.audience,
    iat: at / 1000,
    environment: env,
    commandId: refund.commandId,
    recoveryId: r.recoveryId,
    outcome: { ...refund.action, transferRef: 'return-1' },
  }
  const signed = jws('partner-recovery+jwt', claims, f.recoveryKeys),
    ed = hash(signed)
  f.profiles[custodian].status = 'suspended'
  s.recover(incident, env, o.obligationId, {
    action: 'submit_evidence',
    recoveryId: r.recoveryId,
    expectedRevision: 2,
    externalEvidence: signed,
    evidenceDigest: ed,
    sourceReference: 'ledger-71',
  })
  assert.throws(
    () =>
      s.recover({ ...incident, recoveryRole: 'settlement' }, env, o.obligationId, {
        action: 'confirm_evidence',
        recoveryId: r.recoveryId,
        expectedRevision: 3,
        evidenceDigest: ed,
      }),
    { status: 403 },
  )
  s.recover(settlement, env, o.obligationId, {
    action: 'confirm_evidence',
    recoveryId: r.recoveryId,
    expectedRevision: 3,
    evidenceDigest: ed,
  })
  assert.equal(s.view(alice, project, t.taskId).funding, 'returned')
  assert.equal(s.obligations(incident, env)[0].state, 'closed')
})

test('a failed durable write leaves no task, command or artifact behind', () => {
  const f = fixture({
      changed: () => {
        throw new Error('storage full')
      },
    }),
    before = f.service.snapshot()
  assert.throws(() => f.service.createDraft(alice, project, { description: 'Save this' }), /storage full/)
  assert.deepEqual(f.service.snapshot(), before)
})

test('site-issued credits conserve spendable balances through reserve, competing drafts, payout, reuse and return', () => {
  const f = fixture(),
    s = f.service,
    issuer = { ...carol, operator: true }
  const siteTerms = {
    ...funded,
    reward: { ...funded.reward, partnerId: SITE_CUSTODIAN_ID, asset: { ...SITE_WORK_CREDIT, quantity: '3' } },
  }
  const a = s.createDraft(alice, project, siteTerms),
    b = s.createDraft(alice, project, siteTerms)
  const issuance = { reference: 'pilot-001', quantity: '3', reason: 'Three study credits' }
  assert.throws(() => s.issueCredits(alice, alice, issuance), { status: 403 })
  assert.throws(() => s.fundFromBalance(alice, project, a.taskId, updated(a)), { status: 409 })
  s.issueCredits(issuer, alice, issuance)
  s.issueCredits(issuer, alice, issuance)
  assert.throws(() => s.issueCredits(issuer, bob, issuance), { status: 409 })
  s.fundFromBalance(alice, project, a.taskId, updated(a))
  assert.deepEqual(s.balance(alice), { ...SITE_WORK_CREDIT, available: '0', held: '3' })
  assert.throws(() => s.fundFromBalance(alice, project, b.taskId, updated(b)), { status: 409 })
  assert.throws(() => s.publish(alice, project, b.taskId, updated(b)), { status: 409 })
  s.publish(alice, project, a.taskId, updated(a))
  const award = s.submit(bob, project, a.taskId, { ...updated(a), text: nonce() })
  assert.equal(award.funding, 'delivered')
  assert.equal(s.balance(alice).held, '0')
  assert.equal(s.balance(bob).available, '3')
  const restored = new PartnerWorkService(f.opts)
  restored.restore(s.snapshot())
  assert.deepEqual(restored.balance(bob), s.balance(bob))
  const next = restored.createDraft(bob, project, siteTerms)
  restored.fundFromBalance(bob, project, next.taskId, updated(next))
  const cancelled = restored.cancel(bob, project, next.taskId, updated(next))
  assert.equal(cancelled.funding, 'returned')
  assert.deepEqual(restored.balance(bob), { ...SITE_WORK_CREDIT, available: '3', held: '0' })
  restored.restore(restored.snapshot())
  const corrupt = restored.snapshot()
  corrupt.creditEntries[0][1].amount = '1'
  assert.throws(() => restored.restore(corrupt), /Inconsistent partner work journal/)
  assert.equal(restored.balance(bob).available, '3')
})

test('maintenance returns unawarded expired site holds and preserves uncertain external effects for reconciliation', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded),
    { cmd } = reserve(f, t)
  const site = s.createDraft(bob, project, {
    ...funded,
    reward: { ...funded.reward, partnerId: SITE_CUSTODIAN_ID, asset: { ...SITE_WORK_CREDIT, quantity: '1' } },
  })
  s.issueCredits({ ...carol, operator: true }, bob, {
    reference: 'pilot-2',
    quantity: '1',
    reason: 'Study participation',
  })
  s.fundFromBalance(bob, project, site.taskId, updated(site))
  s.publish(bob, project, site.taskId, updated(site))
  f.clock.now += 8_000_000
  assert.equal(s.maintain(), 2)
  assert.equal(s.maintain(), 0)
  assert.equal(s.view(alice, project, t.taskId).funding, 'uncertain')
  assert.equal(s.command(payer, env, cmd.commandId).state, 'uncertain')
  assert.equal(
    s.obligations({ ...carol, operator: true }, env).find((o) => o.taskId === t.taskId).state,
    'effect_uncertain',
  )
  assert.equal(s.view(bob, project, site.taskId).funding, 'returned')
  assert.equal(s.balance(bob).available, '1')
})

test('actor-scoped acks never expose unsettled bytes, stale terms or changed domains', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, {
    description: 'Produce evidence',
    provenance: { partnerId: provider, model: 'oak', maxInputTokens: 10, maxOutputTokens: 8 },
  })
  s.publish(alice, project, t.taskId, updated(t))
  const h = f.authorize(bob, t, model, 'run')
  assert.throws(() => s.handoff(carol, env, h.handoffId), { status: 404 })
  f.profiles[provider].identity.identityRevision++
  assert.deepEqual(s.commands(model, env), [])
  assert.equal(s.handoff(bob, env, h.handoffId).state, 'confirmed')
  const status = s.view(alice, project, t.taskId).partners[0]
  assert.deepEqual(
    [status.domainAscii, status.identityRevision, status.status],
    ['acorn.example', 1, 'verification_lapsed'],
  )
  const volunteer = s.createDraft(alice, project, { description: 'Chunk the submitted bytes' })
  s.publish(alice, project, volunteer.taskId, updated(volunteer))
  const sub = s.submit(bob, project, volunteer.taskId, { ...updated(volunteer), text: 'abcde' }).submissions[0]
  assert.deepEqual(s.submissionOutput(bob, project, volunteer.taskId, sub.submissionId, { length: 3 }).nextOffset, 3)
  assert.equal(
    Buffer.from(
      s.submissionOutput(alice, project, volunteer.taskId, sub.submissionId, { offset: 3 }).dataBase64,
      'base64',
    ).toString(),
    'de',
  )
  f.hidden.add('carol')
  assert.throws(() => s.submissionOutput(carol, project, volunteer.taskId, sub.submissionId), { status: 404 })
})

test('revised terms create a private successor and retain the original public agreement and discussion', () => {
  const f = fixture(),
    s = f.service,
    t = s.createDraft(alice, project, { description: 'Feedback for volunteers' })
  s.publish(alice, project, t.taskId, updated(t))
  s.appendThreadComment(project, t.taskId, { id: 'comment-1', author: 'Bob', body: 'Understood', at: at })
  const proposal = { ...updated(t), terms: funded }
  const revised = s.revise(alice, project, t.taskId, proposal)
  assert.deepEqual(revised.previousOffer, version(t))
  assert.notEqual(revised.taskId, t.taskId)
  assert.equal(revised.termsVersion, t.termsVersion + 1)
  assert.equal(s.revise(alice, project, t.taskId, proposal).taskId, revised.taskId)
  assert.equal(s.list(bob, project).length, 1)
  assert.deepEqual(
    s.publishedThreads(project).map((w) => [w.id, w.comments?.length]),
    [[t.taskId, 1]],
  )
  assert.throws(() => s.publish(alice, project, revised.taskId, updated(revised)), { status: 409 })
  const restored = new PartnerWorkService(f.opts)
  restored.restore(s.snapshot())
  assert.equal(restored.view(alice, project, t.taskId).funding, 'volunteer')
  assert.equal(restored.publishedThread(project, t.taskId).comments[0].body, 'Understood')
  assert.equal(restored.publishedThread(project, revised.taskId), undefined)
})

test('a definitive verification failure records unavailable work and permits cancellation', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, {
    description: 'Check syntax',
    acceptance: { kind: 'partner', partnerId: verifier, rule },
  })
  s.publish(alice, project, t.taskId, updated(t))
  s.submit(bob, project, t.taskId, { ...updated(t), text: 'Sample' })
  const [cmd] = s.commands(checker, env)
  s.receipt(checker, env, cmd.commandId, {
    signedReceipt: f.signedReceipt(cmd, { kind: 'failed', actionKind: 'verify', reasonCode: 'rule_unavailable' }),
  })
  assert.equal(s.view(alice, project, t.taskId).submissions[0].verdict, 'unavailable')
  assert.equal(s.cancel(alice, project, t.taskId, updated(t)).status, 'cancelled')
  s.restore(s.snapshot())
})

test('confirming an existing hold by independent lookup never allocates another reservation', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded),
    { cmd, outcome, signedReceipt } = reserve(f, t)
  s.receipt(payer, env, cmd.commandId, { signedReceipt })
  const incident = { ...alice, operator: true, freshAuth: true, recoveryRole: 'incident' }
  const settlement = { ...bob, operator: true, freshAuth: true, recoveryRole: 'settlement' }
  const [o] = s.obligations(incident, env)
  const r = s.recover(incident, env, o.obligationId, {
    action: 'open',
    mode: 'lookup',
    reason: 'Confirm held voucher',
    commandId: cmd.commandId,
    expectedRevision: o.revision,
  })
  const { recoveryId } = r
  assert.deepEqual(r.availableActions, [])
  assert.deepEqual(s.recovery(settlement, env, o.obligationId, recoveryId).availableActions, ['authorize'])
  assert.throws(() => s.publish(alice, project, t.taskId, updated(t)), { status: 409 })
  assert.throws(() => s.cancel(alice, project, t.taskId, updated(t)), { status: 409 })
  s.recover(settlement, env, o.obligationId, { action: 'authorize', recoveryId, expectedRevision: 1 })
  const claims = {
    ...version(t),
    jti: 'reconfirmed',
    iss: custodian,
    aud: f.audience,
    iat: at / 1000,
    environment: env,
    commandId: cmd.commandId,
    recoveryId,
    outcome,
  }
  const signed = jws('partner-recovery+jwt', claims, f.recoveryKeys),
    evidenceDigest = hash(signed)
  s.recover(incident, env, o.obligationId, {
    action: 'submit_evidence',
    recoveryId,
    expectedRevision: 2,
    externalEvidence: signed,
    evidenceDigest,
    sourceReference: 'ledger-18',
  })
  s.recover(settlement, env, o.obligationId, {
    action: 'confirm_evidence',
    recoveryId,
    expectedRevision: 3,
    evidenceDigest,
  })
  assert.deepEqual(
    s.obligations(incident, env).map((o) => [o.reservationId, o.state]),
    [[outcome.reservationId, 'held']],
  )
  assert.equal(s.snapshot().commands.length, 1)
  s.restore(s.snapshot())
  assert.equal(s.publish(alice, project, t.taskId, updated(t)).status, 'published')
})

test('start-code retries keep secrets out of storage and bind reconstruction to a current unconsumed authorization', () => {
  const f = fixture(),
    s = f.service,
    t = s.createDraft(alice, project, funded)
  const body = { ...version(t), partnerId: custodian, purpose: 'reserve' }
  const handle = s.prepareHandoff(alice, env, body)
  assert.deepEqual(Object.keys(handle), ['handoffId'])
  const first = s.startResponse(alice, env, handle)
  const snapshot = s.snapshot()
  assert.equal(JSON.stringify(snapshot).includes(first.startCode), false)
  const restored = new PartnerWorkService(f.opts)
  restored.restore(snapshot)
  assert.deepEqual(restored.startResponse(alice, env, handle), first)
  assert.throws(() => restored.startResponse(bob, env, handle), { status: 404 })
  restored.exchange(payer, env, handle.handoffId, { startCode: first.startCode })
  assert.throws(() => restored.startResponse(alice, env, handle), { status: 409 })
  const waiting = s.prepareHandoff(alice, env, body)
  f.clock.now += 301_000
  assert.throws(() => s.startResponse(alice, env, waiting), { status: 409 })
  const withdrawn = s.prepareHandoff(alice, env, body)
  s.decideHandoff(alice, env, withdrawn.handoffId, { decision: 'decline', termsDigest: t.termsDigest })
  assert.throws(() => s.startResponse(alice, env, withdrawn), { status: 409 })
})

test('uncertain or expired run and verify commands unblock retries and deadline reward return while keeping obligations', () => {
  const f = fixture(),
    s = f.service
  s.issueCredits({ ...carol, operator: true }, alice, {
    reference: 'uncertain-run-credits',
    quantity: '4',
    reason: 'Escrow test',
  })
  const siteRun = s.createDraft(alice, project, {
    ...funded,
    reward: { ...funded.reward, partnerId: SITE_CUSTODIAN_ID, asset: { ...SITE_WORK_CREDIT, quantity: '4' } },
    provenance: { partnerId: provider, model: 'oak', effort: 'high', maxInputTokens: 120, maxOutputTokens: 80 },
  })
  s.fundFromBalance(alice, project, siteRun.taskId, updated(siteRun))
  s.publish(alice, project, siteRun.taskId, updated(siteRun))

  // An unknown run receipt marks the submission failed (keeping the effect_uncertain obligation),
  // so Bob can retry immediately instead of staying stuck in pending forever.
  f.authorize(bob, siteRun, model, 'run')
  const [firstRun] = s.commands(model, env)
  s.receipt(model, env, firstRun.commandId, {
    signedReceipt: f.signedReceipt(firstRun, { kind: 'unknown', actionKind: 'run', reasonCode: 'provider_timeout' }),
  })
  const afterUnknown = s.view(alice, project, siteRun.taskId).submissions[0]
  assert.equal(afterUnknown.provenance, 'failed')
  assert.equal(afterUnknown.verdict, 'unavailable')
  assert.equal(afterUnknown.provenanceEvidence?.reasonCode, 'provider_timeout')
  assert.equal(
    s.obligations({ ...carol, operator: true }, env).find((o) => o.commandId === firstRun.commandId)?.state,
    'effect_uncertain',
  )

  // Start a second run and let it expire at task deadline -> maintain() marks the run uncertain
  // AND closes the task + returns Alice's held site credits in the same sweep.
  f.authorize(bob, siteRun, model, 'run')
  const [secondRun] = s.commands(model, env)
  assert.notEqual(secondRun.commandId, firstRun.commandId)
  f.clock.now = Date.parse(funded.deadline) + 1
  assert.ok(s.maintain() >= 2)
  const closed = s.view(alice, project, siteRun.taskId)
  assert.equal(closed.status, 'closed')
  assert.equal(closed.funding, 'returned')
  assert.equal(closed.submissions[1].provenance, 'failed')
  assert.equal(closed.submissions[1].provenanceEvidence?.reasonCode, 'command_expired')
  assert.equal(s.balance(alice).available, '4')
  assert.equal(s.balance(alice).held, '0')
  assert.equal(
    s.obligations({ ...carol, operator: true }, env).find((o) => o.commandId === secondRun.commandId)?.state,
    'effect_uncertain',
  )
  s.restore(s.snapshot())
})

test('a failed release keeps failedReleases visible while letting the winner supply a new receive destination', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded)
  const { cmd, signedReceipt } = reserve(f, t)
  s.receipt(payer, env, cmd.commandId, { signedReceipt })
  s.publish(alice, project, t.taskId, updated(t))
  s.submit(bob, project, t.taskId, { ...updated(t), text: nonce() })

  f.authorize(bob, t, payer, 'receive')
  const [firstRelease] = s.commands(payer, env)
  assert.equal(firstRelease.action.kind, 'release')
  s.receipt(payer, env, firstRelease.commandId, {
    signedReceipt: f.signedReceipt(firstRelease, { kind: 'failed', actionKind: 'release', reasonCode: 'account_closed' }),
  })
  assert.equal(s.view(bob, project, t.taskId).funding, 'held')
  assert.equal(partnerHealth({ partnerWork: s.snapshot() }, f.clock.now).rewards.failedReleases, 1)

  // Winner authorizes a fresh destination and receives the award.
  f.authorize(bob, t, payer, 'receive')
  const [secondRelease] = s.commands(payer, env)
  assert.equal(secondRelease.action.kind, 'release')
  assert.notEqual(secondRelease.commandId, firstRelease.commandId)
  s.receipt(payer, env, secondRelease.commandId, {
    signedReceipt: f.signedReceipt(secondRelease, { ...secondRelease.action, transferRef: 'payout-retry' }),
  })
  assert.equal(s.view(bob, project, t.taskId).funding, 'delivered')
  assert.equal(partnerHealth({ partnerWork: s.snapshot() }, f.clock.now).rewards.failedReleases, 0)
  s.restore(s.snapshot())
})

test('confirming or failing a reserve handoff supersedes competing unconsumed handoffs for the same task', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded)

  // Start and attest two competing reserve handoffs, then confirm the first and the second.
  const first = f.authorize(alice, t, payer, 'reserve')
  const second = f.authorize(alice, t, payer, 'reserve')
  assert.equal(s.handoff(alice, env, first.handoffId).state, 'withdrawn', 'confirming a newer reserve handoff withdraws the older confirmed one')
  assert.equal(s.handoff(alice, env, second.handoffId).state, 'confirmed')

  // Prepare an extra unconfirmed handoff before dispatching the confirmed one.
  const extra = s.startHandoff(alice, env, { ...version(t), partnerId: custodian, purpose: 'reserve' })
  const [reserveCmd] = s.commands(payer, env)
  assert.equal(s.handoff(alice, env, extra.handoffId).state, 'withdrawn', 'dispatching a reserve handoff withdraws competing unconsumed handoffs')

  // Even if the reserve command fails, no stale handoff remains to auto-dispatch silently.
  s.receipt(payer, env, reserveCmd.commandId, {
    signedReceipt: f.signedReceipt(reserveCmd, { kind: 'failed', actionKind: 'reserve', reasonCode: 'insufficient_funds' }),
  })
  assert.equal(s.view(alice, project, t.taskId).funding, 'awaiting')
  assert.deepEqual(s.commands(payer, env), [])
  s.restore(s.snapshot())
})

test('expired external holds give return commands a 24h settlement window instead of expiring dead-on-arrival', () => {
  const f = fixture(),
    s = f.service
  const t = s.createDraft(alice, project, funded)
  const { cmd, signedReceipt } = reserve(f, t)
  s.receipt(payer, env, cmd.commandId, { signedReceipt })
  s.publish(alice, project, t.taskId, updated(t))

  // Advance past BOTH submission deadline and holdUntil.
  f.clock.now = Date.parse(funded.reward.holdUntil) + 5_000
  assert.equal(s.maintain(), 1)
  // A second maintain() right away must NOT mark the new return command uncertain!
  assert.equal(s.maintain(), 0)
  assert.equal(s.view(alice, project, t.taskId).funding, 'returning')

  const [ret] = s.commands(payer, env)
  assert.ok(ret, 'custodian worker receives the return command within its 24h settlement window')
  assert.equal(ret.action.kind, 'return')
  assert.equal(ret.deadline, iso(f.clock.now + 86_400_000))
  s.receipt(payer, env, ret.commandId, {
    signedReceipt: f.signedReceipt(ret, { ...ret.action, transferRef: 'expired-unawarded-return' }),
  })
  assert.equal(s.view(alice, project, t.taskId).funding, 'returned')
  s.restore(s.snapshot())
})

test('unclaimed expired awards transition out of deadlock via maintain or explicit return and admit 4-eyes return recovery', () => {
  const f = fixture(),
    s = f.service

  // Case 1: Winner never completes receive handoff before holdUntil; explicit returnExpiredAward enqueues return.
  const t1 = s.createDraft(alice, project, funded)
  const r1 = reserve(f, t1)
  s.receipt(payer, env, r1.cmd.commandId, { signedReceipt: r1.signedReceipt })
  s.publish(alice, project, t1.taskId, updated(t1))
  const won1 = s.submit(bob, project, t1.taskId, { ...updated(t1), text: nonce() })
  assert.equal(won1.status, 'closed')
  assert.ok(won1.winnerId)
  // Start an unfinished receive handoff before expiry; returning after expiry withdraws it.
  const pendingReceive = s.startHandoff(bob, env, { ...version(won1), partnerId: custodian, purpose: 'receive' })

  // Before holdUntil, returnExpiredAward is refused.
  assert.throws(() => s.returnExpiredAward(alice, project, t1.taskId, updated(won1)), { status: 409 })
  // Unrelated project member cannot return the expired award even after expiry.
  f.clock.now = Date.parse(funded.reward.holdUntil) + 1_000
  assert.throws(() => s.returnExpiredAward(carol, project, t1.taskId, updated(won1)), { status: 403 })

  const returning1 = s.returnExpiredAward(alice, project, t1.taskId, updated(won1))
  assert.equal(returning1.funding, 'returning')
  assert.equal(returning1.status, 'closed')
  assert.equal(returning1.winnerId, won1.winnerId)
  assert.equal(s.handoff(bob, env, pendingReceive.handoffId).state, 'withdrawn')
  // Idempotent when called again while already returning.
  assert.equal(s.returnExpiredAward(bob, project, t1.taskId, updated(won1)).funding, 'returning')

  const [ret1] = s.commands(payer, env)
  assert.equal(ret1.action.kind, 'return')
  s.receipt(payer, env, ret1.commandId, {
    signedReceipt: f.signedReceipt(ret1, { ...ret1.action, transferRef: 'unclaimed-award-return-1' }),
  })
  assert.equal(s.view(alice, project, t1.taskId).funding, 'returned')

  // Case 2: Prior release failed before holdUntil, winner never supplies a replacement before holdUntil ->
  // maintain() transitions to returning, and if that return becomes uncertain, 4-eyes mode:'return' recovery settles it.
  const laterFunded = {
    ...funded,
    deadline: iso(f.clock.now + 3_600_000),
    reward: { ...funded.reward, holdUntil: iso(f.clock.now + 7_200_000) },
  }
  const t2 = s.createDraft(alice, project, laterFunded)
  const r2 = reserve(f, t2)
  s.receipt(payer, env, r2.cmd.commandId, { signedReceipt: r2.signedReceipt })
  s.publish(alice, project, t2.taskId, updated(t2))
  const won2 = s.submit(bob, project, t2.taskId, { ...updated(t2), text: nonce() })
  f.authorize(bob, won2, payer, 'receive')
  const [failedRel] = s.commands(payer, env).filter((c) => c.taskId === t2.taskId)
  s.receipt(payer, env, failedRel.commandId, {
    signedReceipt: f.signedReceipt(failedRel, { kind: 'failed', actionKind: 'release', reasonCode: 'account_closed' }),
  })
  assert.equal(s.view(alice, project, t2.taskId).funding, 'held')

  f.clock.now = Date.parse(laterFunded.reward.holdUntil) + 1_000
  assert.equal(s.maintain(), 1)
  assert.equal(s.view(alice, project, t2.taskId).funding, 'returning')
  const [ret2] = s.commands(payer, env).filter((c) => c.taskId === t2.taskId)
  assert.equal(ret2.action.kind, 'return')

  // Suppose the return command fails while custodian is suspended -> 4-eyes mode:'return' recovery settles it.
  s.receipt(payer, env, ret2.commandId, {
    signedReceipt: f.signedReceipt(ret2, { kind: 'failed', actionKind: 'return', reasonCode: 'temporary_halt' }),
  })
  const incident = { ...alice, operator: true, freshAuth: true, recoveryRole: 'incident' as const }
  const settlement = { ...bob, operator: true, freshAuth: true, recoveryRole: 'settlement' as const }
  const obligation = s.obligations(incident, env).find((o) => o.taskId === t2.taskId)!
  const rec = s.recover(incident, env, obligation.obligationId, {
    action: 'open',
    mode: 'return',
    reason: 'Offline return after expired unclaimed award',
    commandId: ret2.commandId,
    expectedRevision: obligation.revision,
  })
  s.recover(settlement, env, obligation.obligationId, {
    action: 'authorize',
    recoveryId: rec.recoveryId,
    expectedRevision: 1,
  })
  const offlineClaims = {
    ...version(t2),
    jti: 'offline-expired-award-return',
    iss: custodian,
    aud: f.audience,
    iat: Math.floor(f.clock.now / 1000),
    environment: env,
    commandId: ret2.commandId,
    recoveryId: rec.recoveryId,
    outcome: { ...ret2.action, transferRef: 'offline-return-2' },
  }
  const signedOffline = jws('partner-recovery+jwt', offlineClaims, f.recoveryKeys)
  const evidenceDigest = hash(signedOffline)
  s.recover(incident, env, obligation.obligationId, {
    action: 'submit_evidence',
    recoveryId: rec.recoveryId,
    expectedRevision: 2,
    externalEvidence: signedOffline,
    evidenceDigest,
    sourceReference: 'ledger-expired-award-2',
  })
  s.recover(settlement, env, obligation.obligationId, {
    action: 'confirm_evidence',
    recoveryId: rec.recoveryId,
    expectedRevision: 3,
    evidenceDigest,
  })
  assert.equal(s.view(alice, project, t2.taskId).funding, 'returned')
  assert.equal(s.obligations(incident, env).find((o) => o.taskId === t2.taskId)?.state, 'closed')
  s.restore(s.snapshot())
})
