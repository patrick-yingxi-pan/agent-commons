/** Partner enrollment copy: the server decides each step; the browser names it,
 *  says who acts from the viewer's side, and never infers completion. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PartnerApplication, PartnerOnboardingStep } from '../../contract/taskPartners.ts'
import {
  currentOnboardingStep,
  onboardingStepStatus,
  onboardingStepTitles,
  onboardingSummary,
  onboardingUntilLabel,
  productionApplicationRequest,
  reviewQueueEmptyText,
} from './partnerOnboarding.ts'

const step = (over: Partial<PartnerOnboardingStep>): PartnerOnboardingStep => ({
  step: 'signing_key',
  status: 'ready',
  actor: 'organization',
  message: 'm',
  ...over,
})
const admin = { canManage: true, canReview: false }
const operator = { canManage: false, canReview: true }

test('the review queue claims emptiness only on its last page', () => {
  assert.equal(reviewQueueEmptyText(false), 'No production applications are waiting for an independent review.')
  assert.equal(reviewQueueEmptyText(true), 'None of the applications on this page needs your review. Check the next page.')
})

test('every step id has a title', () => {
  for (const id of [
    'signing_key',
    'website_domain',
    'handoff_domain',
    'conformance',
    'production_application',
    'review',
    'publication',
  ] as const)
    assert.ok(onboardingStepTitles[id].length > 0)
})

test('status names who acts relative to the viewer', () => {
  assert.equal(onboardingStepStatus(step({ status: 'done' }), admin), 'Done')
  assert.equal(onboardingStepStatus(step({ status: 'blocked' }), admin), 'Blocked')
  assert.equal(onboardingStepStatus(step({}), admin), 'Your next step')
  assert.equal(onboardingStepStatus(step({}), operator), 'Organization to act')
  assert.equal(onboardingStepStatus(step({ status: 'waiting' }), admin), 'In progress')
  assert.equal(onboardingStepStatus(step({ status: 'waiting' }), operator), 'Waiting for the organization')
  const review = step({ step: 'review', status: 'waiting', actor: 'site_operator' })
  assert.equal(onboardingStepStatus(review, admin), 'Waiting for a site operator')
  assert.equal(onboardingStepStatus(review, operator), 'Ready for your review')
  assert.equal(onboardingStepStatus({ ...review, status: 'ready' }, operator), 'Your next step')
  assert.equal(onboardingStepStatus({ ...review, status: 'ready' }, admin), 'Site operator to act')
})

test('until reads as validity for done steps and expiry otherwise', () => {
  assert.equal(onboardingUntilLabel(step({})), undefined)
  assert.equal(onboardingUntilLabel(step({ status: 'done', until: '2026-12-08T00:00:00.000Z' })), 'Valid until')
  assert.equal(onboardingUntilLabel(step({ until: '2026-12-08T00:00:00.000Z' })), 'Expires')
})

test('the current step is the first one not done, or none', () => {
  assert.equal(currentOnboardingStep([step({ status: 'done' }), step({ status: 'blocked' }), step({})]), 1)
  assert.equal(currentOnboardingStep([step({ status: 'done' })]), -1)
  assert.equal(currentOnboardingStep([]), -1)
})

test('row summary names the next step, all complete, or nothing without onboarding', () => {
  assert.equal(onboardingSummary({ viewer: admin }), undefined)
  assert.equal(
    onboardingSummary({
      viewer: admin,
      onboarding: {
        steps: [step({ status: 'done' }), step({ step: 'website_domain' })],
      },
    }),
    'Verify your website · Your next step',
  )
  assert.equal(
    onboardingSummary({ onboarding: { steps: [step({ status: 'done' })] } }),
    'All steps complete',
  )
  // A row without a viewer projection never claims the viewer can act.
  assert.equal(
    onboardingSummary({ onboarding: { steps: [step({})] } }),
    'Prove your signing key · Organization to act',
  )
})

test('production request repeats the sandbox enrollment with a new key and the report', () => {
  const sandbox = {
    displayName: 'Orchard',
    organization: 'Orchard Works',
    organizationUrl: 'https://orchard.example',
    handoffUrl: 'https://auth.orchard.example',
    contact: 'ops@orchard.example',
    recoveryContact: 'recovery@orchard.example',
    requestedCapabilities: ['custodian'],
    catalog: { models: [], assets: [{ assetId: 'credits', unit: 'credit' }], rules: [] },
  } as unknown as PartnerApplication
  const key = { kty: 'OKP', crv: 'Ed25519', x: 'abc', kid: 'prod-1', alg: 'EdDSA', use: 'sig' } as never
  const body = productionApplicationRequest(sandbox, 'rpt_1', key)
  assert.deepEqual(body, {
    displayName: 'Orchard',
    organization: 'Orchard Works',
    organizationUrl: 'https://orchard.example',
    handoffUrl: 'https://auth.orchard.example',
    contact: 'ops@orchard.example',
    recoveryContact: 'recovery@orchard.example',
    capabilities: ['custodian'],
    catalog: sandbox.catalog,
    publicKey: key,
    sandboxReportId: 'rpt_1',
  })
  // Detached: editing the request cannot rewrite the cached sandbox row.
  assert.notEqual(body.catalog, sandbox.catalog)
  assert.notEqual(body.capabilities, sandbox.requestedCapabilities)
})
