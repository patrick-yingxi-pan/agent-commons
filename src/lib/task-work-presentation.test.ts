/** Task-offer trust copy: every funding sentence names its holder, every
 *  verdict names the issuer frozen with its evidence, and failed provenance
 *  explains the shortfall instead of a bare status word. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptanceSummary,
  blockersFor,
  canAuthorizeAnotherRun,
  fundingSummary,
  provenanceSummary,
  taskPartnerName,
} from './taskWorkPresentation.ts'

const coop = {
  partnerId: 'coop',
  displayName: 'Orchard Work',
  domainAscii: 'orchard-coop.example.com',
  identityRevision: 1,
  profilePath: '/partners/coop',
  status: 'active' as const,
}
const labs = { ...coop, partnerId: 'labs', displayName: 'Orchard Works', domainAscii: 'orchard-labs.example.com' }
const reward = { partnerId: 'coop', asset: { assetId: 'review-voucher', unit: 'voucher', quantity: '3' }, holdUntil: '2026-12-31T00:00:00.000Z' }
const task = {
  partners: [coop, labs],
  terms: {
    description: 'Review',
    reward,
    acceptance: { kind: 'partner' as const, partnerId: 'coop', rule: { ruleId: 'ready', version: 1, digest: 'a'.repeat(64) } },
    provenance: { partnerId: 'labs', model: 'orchard-demo', effort: 'standard', maxInputTokens: 10, maxOutputTokens: 10 },
  },
}
const { status: _status, ...frozenLabs } = labs
const { status: _s, ...frozenCoop } = coop

test('funding names its holder, exact amount and whether a confirmation is outstanding', () => {
  const at = (funding) => fundingSummary({ ...task, funding })
  assert.deepEqual(at('held'), { text: '3 vouchers held by Orchard Work', timeLabel: 'Confirmed', awaitingHolder: false })
  assert.equal(at('delivered').text, '3 vouchers delivered to the winner by Orchard Work')
  assert.equal(at('returned').text, '3 vouchers returned to the requester by Orchard Work')
  for (const pending of ['reserving', 'delivering', 'returning'])
    assert.deepEqual([at(pending).timeLabel, at(pending).awaitingHolder], ['Requested', true])
  assert.deepEqual(
    [at('uncertain').text, at('uncertain').timeLabel],
    ['The last operation with Orchard Work is not confirmed yet. It is being reconciled.', 'Last confirmed'],
  )
  assert.equal(at('awaiting').text, '3 vouchers not yet reserved with Orchard Work')
  const site = { ...task, terms: { ...task.terms, reward: { ...reward, partnerId: 'agent-commons', asset: { assetId: 'commons.work-credit', unit: 'credit', quantity: '1' } } } }
  assert.equal(fundingSummary({ ...site, funding: 'held' }).text, '1 credit held by Agent Commons')
  assert.equal(fundingSummary({ ...task, terms: { description: 'x' }, funding: 'volunteer' }).text, 'Volunteer · No reward promised')
  assert.equal(taskPartnerName({ partners: [] }, 'gone'), 'the selected partner')
  const draft = { ...task, partners: [], funding: 'awaiting' as const }
  assert.equal(fundingSummary(draft, 'Orchard Work').text, '3 vouchers not yet reserved with Orchard Work')
  assert.equal(fundingSummary(draft).text, '3 vouchers not yet reserved with the selected partner')
  assert.equal(fundingSummary({ ...task, funding: 'held' }, 'Renamed Later').text, '3 vouchers held by Orchard Work')
})

test('a verdict names the issuer frozen with its evidence, not the current task partner name', () => {
  const renamed = { ...task, partners: [{ ...coop, displayName: 'Renamed Later' }, labs] }
  const issuer = { ...frozenCoop, displayName: 'Orchard Work' }
  assert.equal(
    acceptanceSummary(renamed, { verdict: 'passed', provenance: 'attested', acceptanceEvidence: { issuer, recordedAt: 'x', detailCode: 'exact_ready' } }),
    'Accepted by Orchard Work · exact ready',
  )
  const sha = { ...task, terms: { ...task.terms, acceptance: { kind: 'sha256-prefix' as const, prefix: 'r', difficultyBits: 4 } } }
  assert.equal(
    acceptanceSummary(sha, { verdict: 'rejected', provenance: 'optional', acceptanceEvidence: { recordedAt: 'x' } }),
    'Rejected by Agent Commons',
  )
  // A partner verdict recorded before issuers were frozen is never credited to Agent Commons.
  assert.equal(acceptanceSummary(task, { verdict: 'passed', provenance: 'attested' }), 'Accepted by Orchard Work')
  assert.equal(
    acceptanceSummary(task, { verdict: 'pending', provenance: 'pending' }),
    'Acceptance check by Orchard Work starts after the run receipt',
  )
  assert.equal(acceptanceSummary(task, { verdict: 'pending', provenance: 'attested' }), 'Waiting for Orchard Work to check this result')
  assert.equal(
    acceptanceSummary(task, { verdict: 'unavailable', provenance: 'attested', acceptanceEvidence: { issuer, recordedAt: 'x', reasonCode: 'rule_retired' } }),
    'No verdict · Orchard Work could not check this result (rule retired)',
  )
  assert.equal(acceptanceSummary(task, { verdict: 'unavailable', provenance: 'failed' }), 'No verdict · the run did not produce a result')
  assert.equal(acceptanceSummary({ ...task, terms: { description: 'x' } }, { verdict: 'open', provenance: 'optional' }), 'Open-ended · no acceptance check')
})

test('failed provenance explains the exact shortfall and names its provider', () => {
  const ev = (rest) => ({ issuer: frozenLabs, recordedAt: 'x', ...rest })
  const say = (provenance, provenanceEvidence?) => provenanceSummary(task, { provenance, provenanceEvidence })
  assert.equal(say('attested', ev({ actualModel: 'orchard-demo', actualEffort: 'standard' })), 'Execution attested by Orchard Works · orchard-demo, standard')
  assert.equal(say('pending'), 'Execution receipt pending from Orchard Works')
  assert.equal(say('failed', ev({ actualModel: 'birch', shortfall: 'model_mismatch' })), 'Not attested · Orchard Works ran birch instead of orchard-demo')
  assert.equal(say('failed', ev({ actualModel: 'orchard-demo', shortfall: 'effort_missing' })), 'Not attested · Orchard Works did not attest the agreed standard effort')
  assert.equal(
    say('failed', ev({ actualModel: 'orchard-demo', actualEffort: 'low', shortfall: 'effort_mismatch' })),
    'Not attested · Orchard Works ran low effort instead of standard',
  )
  assert.equal(say('failed', ev({ shortfall: 'run_failed', reasonCode: 'quota_exceeded' })), 'Not attested · Orchard Works reported the run failed (quota exceeded)')
  assert.equal(say('failed'), 'Not attested · no valid execution receipt')
  assert.equal(provenanceSummary({ ...task, terms: { description: 'x' } }, { provenance: 'optional' }), undefined)
})

test('another run is offered only after the viewer’s own pending run settles', () => {
  const mine = { mine: true, provenance: 'pending' as const }
  assert.equal(canAuthorizeAnotherRun({ submissions: [mine] }), false)
  assert.equal(canAuthorizeAnotherRun({ submissions: [{ ...mine, mine: false }] }), true)
  assert.equal(canAuthorizeAnotherRun({ submissions: [{ ...mine, provenance: 'failed' as const }] }), true)
})

test('blockers are selected per term field in server order', () => {
  const blockers = [
    { field: 'reward' as const, code: 'a', message: 'First' },
    { field: 'acceptance' as const, code: 'b', message: 'Other' },
    { field: 'reward' as const, code: 'c', message: 'Second' },
  ]
  assert.deepEqual(blockersFor({ publicationBlockers: blockers }, 'reward'), ['First', 'Second'])
  assert.deepEqual(blockersFor({}, 'deadline'), [])
})
