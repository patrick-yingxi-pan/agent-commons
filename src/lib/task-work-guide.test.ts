/** Requester and contributor step guides are pure projections of the task
 *  view. A step marked "Your next step" always has its control on the page,
 *  because the guide and the page share one predicate per control. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PartnerTaskView, PartnerSubmission } from '../../contract/taskPartnerWork.ts'
import {
  canClaim,
  canPublish,
  canReceiveReward,
  canSubmitWork,
  contributorGuide,
  currentTaskGuideStep,
  requesterGuide,
  taskGuideStatusLabel,
  taskGuideUntilLabel,
  type TaskGuideStep,
} from './taskWorkGuide.ts'
import { canAuthorizeAnotherRun } from './taskWorkPresentation.ts'

const now = Date.parse('2026-12-07T12:00:00.000Z')
const coop = {
  partnerId: 'coop',
  displayName: 'Orchard Work',
  domainAscii: 'orchard-coop.example.com',
  identityRevision: 1,
  profilePath: '/partners/coop',
  status: 'active' as const,
}
const labs = { ...coop, partnerId: 'labs', displayName: 'Summit Models', domainAscii: 'summit.example.com' }
const voucher = { assetId: 'review-voucher', unit: 'voucher', quantity: '3' }
const partnerReward = { partnerId: 'coop', asset: voucher, holdUntil: '2026-12-31T00:00:00.000Z' }
const siteReward = {
  partnerId: 'agent-commons',
  asset: { assetId: 'commons.work-credit', unit: 'credit', quantity: '5' },
  holdUntil: '2026-12-31T00:00:00.000Z',
}
const partnerRule = {
  kind: 'partner' as const,
  partnerId: 'coop',
  rule: { ruleId: 'ready', version: 1, digest: 'a'.repeat(64) },
}
const base = {
  taskId: 'task-1',
  projectId: 'p1',
  termsVersion: 1,
  termsDigest: 'd'.repeat(64),
  terms: { description: 'Review the summary' },
  status: 'draft',
  requester: true,
  claim: 'available',
  funding: 'volunteer',
  submissions: [],
  partners: [],
} satisfies PartnerTaskView
const task = (over: Partial<PartnerTaskView> = {}): PartnerTaskView => ({ ...base, ...over }) as PartnerTaskView
const sub = (over: Partial<PartnerSubmission>): PartnerSubmission => ({
  submissionId: 'sub-1',
  submittedAt: '2026-12-07T10:00:00.000Z',
  mine: true,
  verdict: 'pending',
  provenance: 'optional',
  ...over,
})
const rewarded = (over: Partial<PartnerTaskView> = {}) =>
  task({
    status: 'published',
    requester: false,
    funding: 'held',
    partners: [coop],
    terms: { description: 'Review', reward: partnerReward, acceptance: partnerRule },
    ...over,
  })
const shape = (steps: TaskGuideStep[] | undefined) => steps?.map((s) => s.step + ':' + s.status)
const step = (steps: TaskGuideStep[] | undefined, id: string) => steps?.find((s) => s.step === id)

test('a volunteer draft goes straight to publishing and has no reward steps', () => {
  const steps = requesterGuide(task({ publicationBlockers: [] }))
  assert.deepEqual(shape(steps), ['terms:done', 'publish:ready', 'results:later'])
  assert.equal(currentTaskGuideStep(steps!), 1)
  assert.equal(taskGuideStatusLabel(steps![1]!.status), 'Your next step')
})

test('a reward draft repeats the server blocker sentence and its owner', () => {
  const draft = (code: string, message: string) =>
    requesterGuide(
      task({
        terms: { description: 'Review', reward: siteReward, acceptance: { kind: 'sha256-prefix', prefix: 'x', difficultyBits: 8 } },
        funding: 'awaiting',
        publicationBlockers: [{ field: 'reward', code, message }],
      }),
    )
  const unreserved = draft('reward_unreserved', 'Reserve 5 credits from your work-credit balance before publishing.')
  assert.deepEqual(shape(unreserved), ['terms:done', 'reward:ready', 'publish:later', 'results:later', 'payout:later'])
  assert.equal(step(unreserved, 'reward')!.message, 'Reserve 5 credits from your work-credit balance before publishing.')
  assert.equal(step(unreserved, 'reward')!.until, siteReward.holdUntil)
  assert.equal(taskGuideUntilLabel(step(unreserved, 'reward')!), 'Reward held until')
  assert.equal(taskGuideUntilLabel({ step: 'submit' }), 'Submission deadline')
  assert.equal(step(unreserved, 'payout')!.message, 'When a result passes, Agent Commons delivers the reward to it.')
  assert.equal(step(draft('reward_unconfirmed', 'Waiting for Orchard Work to confirm all 3 vouchers.'), 'reward')!.status, 'waiting')
  assert.equal(step(draft('reward_authorizing', 'Finish authorizing.'), 'reward')!.status, 'ready')
  for (const code of ['reward_uncertain', 'reward_unavailable', 'recovery_open'])
    assert.equal(step(draft(code, 'Reconcile.'), 'reward')!.status, 'blocked')
})

test('a draft names its unpinned reward holder from the directory, as its terms do', () => {
  // Drafts pin partners only at publication, so the task view has no partners yet.
  const draft = task({
    terms: { description: 'Review', reward: partnerReward, acceptance: partnerRule },
    funding: 'awaiting',
    publicationBlockers: [],
  })
  assert.equal(step(requesterGuide(draft, 'Orchard Work'), 'reward')!.message, '3 vouchers not yet reserved with Orchard Work')
  assert.equal(
    step(requesterGuide(draft, 'Orchard Work'), 'payout')!.message,
    'When a result passes, Orchard Work delivers the reward to it.',
  )
  // Before the directory answers, the fallback never opens a sentence.
  assert.equal(
    step(requesterGuide(draft), 'payout')!.message,
    'When a result passes, the selected partner delivers the reward to it.',
  )
  // A pinned holder keeps the name frozen on the task, whatever the directory says now.
  const published = rewarded({ requester: true, winnerId: undefined })
  assert.equal(step(requesterGuide(published, 'Renamed Co'), 'payout')!.message, 'When a result passes, Orchard Work delivers the reward to it.')
})

test('no guide sentence opens with a partner name, resolved or not', () => {
  const names = [coop.displayName, labs.displayName, 'Agent Commons', 'the selected partner']
  const unpinned = { terms: { description: 'Review', reward: partnerReward, acceptance: partnerRule }, partners: [] }
  const run = { partnerId: 'labs', model: 'summit-1', maxInputTokens: 10, maxOutputTokens: 10 }
  const attested = { description: 'Review', reward: partnerReward, acceptance: partnerRule, provenance: run }
  // A record over the union, so a new funding state cannot be left out.
  const fundingStates: Record<Exclude<PartnerTaskView['funding'], 'volunteer'>, true> = {
    awaiting: true,
    reserving: true,
    held: true,
    delivering: true,
    delivered: true,
    returning: true,
    returned: true,
    uncertain: true,
  }
  // Verdict and receipt sentences name their issuer too.
  const outcomes = [
    [],
    [sub({ verdict: 'passed' })],
    [sub({ verdict: 'rejected' })],
    [sub({ verdict: 'unavailable', provenance: 'failed' })],
    [sub({ verdict: 'pending', provenance: 'pending' })],
  ]
  const cases: (TaskGuideStep[] | undefined)[] = []
  for (const funding of Object.keys(fundingStates) as (keyof typeof fundingStates)[]) {
    cases.push(requesterGuide(task({ ...unpinned, funding, publicationBlockers: [] })))
    cases.push(requesterGuide(rewarded({ requester: true, funding, terms: { description: 'Review', reward: siteReward } })))
    cases.push(contributorGuide(rewarded({ funding, partners: [{ ...coop, status: 'suspended' }] }), now))
    for (const submissions of outcomes) {
      const winnerId = submissions[0]?.verdict === 'passed' ? 'sub-1' : undefined
      const theirs = submissions.map((s) => ({ ...s, mine: false }))
      cases.push(requesterGuide(rewarded({ requester: true, funding, submissions: theirs, winnerId })))
      cases.push(contributorGuide(rewarded({ funding, submissions, winnerId }), now))
      cases.push(contributorGuide(rewarded({ funding, submissions, winnerId, terms: attested, partners: [coop, labs] }), now))
    }
  }
  const messages = cases.flatMap((steps) => steps?.map((s) => s.message) ?? [])
  assert.ok(messages.length > 300, String(messages.length))
  for (const message of messages) {
    assert.match(message, /^[A-Z0-9]/, message)
    for (const name of names) assert.ok(!message.startsWith(name), message)
  }
})

test('term blockers other than the reward point at the terms', () => {
  const steps = requesterGuide(
    task({
      publicationBlockers: [
        { field: 'deadline', code: 'deadline_passed', message: 'The deadline has passed. Choose a later one.' },
        { field: 'acceptance', code: 'rule', message: 'Choose a rule.' },
      ],
    }),
  )
  assert.deepEqual(step(steps, 'terms'), {
    step: 'terms',
    status: 'ready',
    message: '2 terms need changes. The deadline has passed. Choose a later one.',
  })
  assert.equal(step(steps, 'publish')!.status, 'later')
})

test('after publication the requester waits on contributors, checks and delivery', () => {
  const pub = (over: Partial<PartnerTaskView>) => requesterGuide(rewarded({ requester: true, ...over }))
  assert.deepEqual(shape(pub({})), ['terms:done', 'reward:done', 'publish:done', 'results:waiting', 'payout:later'])
  assert.equal(step(pub({}), 'reward')!.message, '3 vouchers held by Orchard Work')
  assert.equal(
    step(pub({ submissions: [sub({ mine: false })] }), 'results')!.message,
    '1 submission in progress. Waiting for Orchard Work to check this result.',
  )
  assert.equal(
    step(pub({ submissions: [sub({ mine: false, verdict: 'rejected' })] }), 'results')!.message,
    'No result has passed yet. The first passing submission wins.',
  )
  const won = { status: 'closed' as const, winnerId: 'sub-1', submissions: [sub({ mine: false, verdict: 'passed' })] }
  assert.deepEqual(shape(pub(won)).slice(3), ['results:done', 'payout:waiting'])
  assert.equal(step(pub(won), 'payout')!.message, 'Waiting for the winner to choose where Orchard Work sends the reward.')
  assert.equal(step(pub({ ...won, funding: 'delivered' }), 'payout')!.status, 'done')
  assert.equal(step(pub({ ...won, funding: 'uncertain' }), 'payout')!.status, 'blocked')
})

test('a volunteer offer never chooses a winner, so the requester reviews submissions', () => {
  const steps = requesterGuide(
    task({ status: 'published', submissions: [sub({ mine: false, verdict: 'open' }), sub({ submissionId: 'b', mine: false, verdict: 'open' })] }),
  )
  assert.deepEqual(shape(steps), ['terms:done', 'publish:done', 'results:ready'])
  assert.equal(step(steps, 'results')!.message, 'Review 2 submissions below and discuss them in the work item.')
})

test('each viewer gets one guide, and cancelled or unopened offers get none', () => {
  assert.equal(requesterGuide(task({ requester: false })), undefined)
  assert.equal(requesterGuide(task({ status: 'cancelled' })), undefined)
  assert.equal(contributorGuide(task({ status: 'published' }), now), undefined)
  assert.equal(contributorGuide(task({ requester: false }), now), undefined)
  assert.equal(contributorGuide(rewarded({ status: 'cancelled' }), now), undefined)
})

test('an exclusive task asks for the claim before submission', () => {
  const single = (claim: PartnerTaskView['claim']) =>
    contributorGuide(task({ status: 'published', requester: false, claim, terms: { description: 'x', participation: 'single-claim' } }), now)
  assert.deepEqual(shape(single('available')), ['claim:ready', 'submit:later'])
  assert.deepEqual(shape(single('mine')), ['claim:done', 'submit:ready'])
  assert.deepEqual(shape(single('taken')), ['claim:blocked', 'submit:blocked'])
  assert.equal(step(single('mine'), 'submit')!.message, 'Write your result below and submit it. Volunteer · No reward promised.')
})

test('a contributor follows a rewarded offer from submission to delivery', () => {
  const guide = (over: Partial<PartnerTaskView>) => contributorGuide(rewarded(over), now)
  assert.deepEqual(shape(guide({})), ['submit:ready', 'acceptance:later', 'receive:later'])
  assert.equal(
    step(guide({}), 'submit')!.message,
    'Write your result below and submit it. The first passing result receives 3 vouchers.',
  )
  assert.equal(step(guide({}), 'acceptance')!.message, 'Each result you submit is checked by Orchard Work.')
  assert.equal(step(guide({}), 'receive')!.message, 'The first result that passes receives 3 vouchers from Orchard Work.')
  assert.deepEqual(shape(guide({ submissions: [sub({})] })), ['submit:done', 'acceptance:waiting', 'receive:later'])
  const rejected = guide({ submissions: [sub({ verdict: 'rejected' })] })
  assert.deepEqual(shape(rejected), ['submit:ready', 'acceptance:blocked', 'receive:later'])
  assert.equal(step(rejected, 'submit')!.message, 'Your last result did not pass. You can submit again.')
  assert.equal(step(rejected, 'acceptance')!.message, 'Rejected by Orchard Work.')
  const won = { status: 'closed' as const, winnerId: 'sub-1', submissions: [sub({ verdict: 'passed' })] }
  assert.deepEqual(shape(guide(won)), ['submit:done', 'acceptance:done', 'receive:ready'])
  assert.equal(step(guide(won), 'receive')!.message, 'Choose where Orchard Work sends your 3 vouchers.')
  assert.equal(step(guide({ ...won, funding: 'delivering' }), 'receive')!.status, 'waiting')
  assert.equal(step(guide({ ...won, funding: 'delivered' }), 'receive')!.message, '3 vouchers delivered to the winner by Orchard Work')
  const lost = { ...won, submissions: [sub({ mine: false, verdict: 'passed' })] }
  assert.deepEqual(shape(guide(lost)), ['submit:blocked', 'acceptance:later', 'receive:blocked'])
})

test('site credits are delivered at the win, with nothing for the winner to choose', () => {
  const steps = contributorGuide(
    rewarded({
      status: 'closed',
      funding: 'delivered',
      winnerId: 'sub-1',
      partners: [],
      terms: { description: 'x', reward: siteReward, acceptance: { kind: 'sha256-prefix', prefix: 'x', difficultyBits: 8 } },
      submissions: [sub({ verdict: 'passed' })],
    }),
    now,
  )
  assert.deepEqual(shape(steps), ['submit:done', 'acceptance:done', 'receive:done'])
  assert.equal(step(steps, 'acceptance')!.message, 'Accepted by Agent Commons.')
})

test('deadlines, lapsed partners, reconciliation and running receipts stop new work', () => {
  const guide = (over: Partial<PartnerTaskView>) => step(contributorGuide(rewarded(over), now), 'submit')
  const late = guide({ terms: { description: 'x', reward: partnerReward, deadline: '2026-12-07T11:00:00.000Z' } })
  assert.equal(late!.status, 'blocked')
  assert.equal(late!.message, 'The submission deadline has passed.')
  assert.equal(guide({ terms: { description: 'x', deadline: '2026-12-08T00:00:00.000Z' }, funding: 'volunteer' })!.until, '2026-12-08T00:00:00.000Z')
  assert.equal(
    guide({ partners: [{ ...coop, status: 'suspended' }] })!.message,
    'New work waits until Orchard Work is active again.',
  )
  assert.equal(guide({ funding: 'uncertain' })!.status, 'blocked')
  const running = guide({
    partners: [coop, labs],
    terms: {
      description: 'x',
      reward: partnerReward,
      provenance: { partnerId: 'labs', model: 'summit-1', maxInputTokens: 10, maxOutputTokens: 10 },
    },
    submissions: [sub({ provenance: 'pending' })],
  })
  assert.deepEqual([running!.status, running!.message], ['waiting', 'Execution receipt pending from Summit Models.'])
})

test('a required run names the provider, model and receipt', () => {
  const steps = contributorGuide(
    rewarded({
      partners: [coop, labs],
      terms: {
        description: 'x',
        reward: partnerReward,
        acceptance: partnerRule,
        provenance: { partnerId: 'labs', model: 'summit-1', maxInputTokens: 10, maxOutputTokens: 10 },
      },
    }),
    now,
  )
  assert.equal(
    step(steps, 'submit')!.message,
    'Authorize Summit Models to run summit-1 on your account. It submits the result with an execution receipt. The first passing result receives 3 vouchers.',
  )
  assert.equal(
    step(steps, 'receive')!.message,
    'The first result that passes with an execution receipt receives 3 vouchers from Orchard Work.',
  )
})

test('a step is "Your next step" exactly when its control is enabled', () => {
  const claims = ['available', 'mine', 'taken'] as const
  const statuses = ['draft', 'published', 'closed'] as const
  const fundings = ['volunteer', 'awaiting', 'held', 'delivering', 'delivered'] as const
  const subsets = [[], [sub({})], [sub({ verdict: 'rejected' })], [sub({ verdict: 'passed' })], [sub({ mine: false, verdict: 'passed' })]]
  let checked = 0
  for (const claim of claims)
    for (const status of statuses)
      for (const funding of fundings)
        for (const submissions of subsets)
          for (const participation of ['first-valid', 'single-claim'] as const) {
            const winnerId = submissions[0]?.verdict === 'passed' && status === 'closed' ? 'sub-1' : undefined
            const reward = funding === 'volunteer' ? undefined : partnerReward
            const view = task({
              status,
              claim,
              funding,
              submissions,
              requester: false,
              partners: [coop],
              terms: { description: 'x', participation, ...(reward && { reward, acceptance: partnerRule }) },
              ...(winnerId && { winnerId }),
            })
            const steps = contributorGuide(view, now)
            if (steps) {
              assert.equal(step(steps, 'claim')?.status === 'ready', participation === 'single-claim' && canClaim(view))
              if (step(steps, 'submit')!.status === 'ready') assert.ok(canSubmitWork(view) && canAuthorizeAnotherRun(view))
              assert.equal(step(steps, 'receive')?.status === 'ready', canReceiveReward(view))
            }
            const own = requesterGuide({ ...view, requester: true, publicationBlockers: status === 'draft' ? [] : undefined })
            if (own) assert.equal(step(own, 'publish')!.status === 'ready', canPublish({ ...view, requester: true, publicationBlockers: [] }) && status === 'draft')
            checked++
          }
  assert.equal(checked, 3 * 3 * 5 * 5 * 2)
})
