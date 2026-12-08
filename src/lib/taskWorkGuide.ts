/** Step guides for the two people on a task offer: the requester who publishes
 * it and a contributor who takes part. Each step is a pure projection of the
 * server's task view, read on every render; nothing here is stored or
 * dismissed. The predicates that enable the page's controls live here too, so
 * a step marked "Your next step" always has a control on the page. Funding and
 * verdict sentences come from taskWorkPresentation, never a second copy. */
import { SITE_CUSTODIAN_ID, formatTaskAsset, type PartnerTaskView } from '../../contract/taskPartnerWork.ts'
import {
  acceptanceSummary,
  canAuthorizeAnotherRun,
  fundingSummary,
  provenanceSummary,
  rewardHolderName,
  taskPartnerName,
} from './taskWorkPresentation.ts'

export type TaskGuideStatus = 'done' | 'ready' | 'waiting' | 'blocked' | 'later'
export type TaskGuideStepId =
  | 'terms'
  | 'reward'
  | 'publish'
  | 'results'
  | 'payout'
  | 'claim'
  | 'submit'
  | 'acceptance'
  | 'receive'
export interface TaskGuideStep {
  step: TaskGuideStepId
  status: TaskGuideStatus
  message: string
  /** A deadline or hold the step must finish before. */
  until?: string
}

export const taskGuideTitles: Record<TaskGuideStepId, string> = {
  terms: 'Complete the terms',
  reward: 'Reserve the reward',
  publish: 'Publish the offer',
  results: 'Receive results',
  payout: 'Deliver the reward',
  claim: 'Claim the task',
  submit: 'Submit your result',
  acceptance: 'Acceptance check',
  receive: 'Receive the reward',
}

export function taskGuideStatusLabel(status: TaskGuideStatus) {
  return { done: 'Done', ready: 'Your next step', waiting: 'Waiting', blocked: 'Not available', later: 'Later' }[status]
}

/** What a step's `until` time means: the reward hold or the submission deadline. */
export function taskGuideUntilLabel(step: Pick<TaskGuideStep, 'step'>) {
  return ['reward', 'payout', 'receive'].includes(step.step) ? 'Reward held until' : 'Submission deadline'
}

/** Index of the first step that is not done, or -1 when all are. */
export function currentTaskGuideStep(steps: readonly TaskGuideStep[]) {
  return steps.findIndex((s) => s.status !== 'done')
}

type Task = Pick<
  PartnerTaskView,
  'terms' | 'status' | 'requester' | 'claim' | 'funding' | 'publicationBlockers' | 'winnerId' | 'submissions' | 'partners'
>

/** Publish is enabled once the server reports no blocker. Without a blocker
 * list (an older server), a reward must be held. */
export function canPublish(task: Pick<Task, 'requester' | 'status' | 'publicationBlockers' | 'terms' | 'funding'>) {
  if (!task.requester || task.status !== 'draft') return false
  return task.publicationBlockers ? task.publicationBlockers.length === 0 : !task.terms.reward || task.funding === 'held'
}
export function canClaim(task: Pick<Task, 'status' | 'terms' | 'claim'>) {
  return task.status === 'published' && task.terms.participation === 'single-claim' && task.claim === 'available'
}
export function canSubmitWork(task: Pick<Task, 'status' | 'terms' | 'claim'>) {
  return task.status === 'published' && (task.terms.participation !== 'single-claim' || task.claim === 'mine')
}
/** A partner-held reward waits for its winner to choose a destination. The
 * site's own credits are delivered at the win, with nothing to choose. */
export function canReceiveReward(task: Pick<Task, 'terms' | 'submissions' | 'winnerId' | 'funding'>) {
  const reward = task.terms.reward
  return (
    !!reward &&
    reward.partnerId !== SITE_CUSTODIAN_ID &&
    task.funding === 'held' &&
    task.submissions.some((s) => s.mine && s.submissionId === task.winnerId)
  )
}

const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')
const unfinished = (s: Task['submissions'][number]) => s.verdict === 'pending' || s.provenance === 'pending'
const failed = (s: Task['submissions'][number]) =>
  s.verdict === 'rejected' || s.verdict === 'unavailable' || s.provenance === 'failed'

/** Reward step for a draft: the server's own blocker sentence when there is
 * one, otherwise the funding projection. */
function draftReward(task: Task, liveHolder?: string): TaskGuideStep {
  const blocker = task.publicationBlockers?.find((b) => b.field === 'reward')
  const until = task.terms.reward!.holdUntil
  if (!blocker)
    return {
      step: 'reward',
      status: task.funding === 'held' ? 'done' : 'ready',
      message: fundingSummary(task, liveHolder).text,
      until,
    }
  const status: TaskGuideStatus =
    blocker.code === 'reward_unconfirmed'
      ? 'waiting'
      : ['reward_uncertain', 'reward_unavailable', 'recovery_open'].includes(blocker.code)
        ? 'blocked'
        : 'ready'
  return { step: 'reward', status, message: blocker.message, until }
}

/** What the requester does next, from draft to delivery. Absent for
 * contributors and for a cancelled offer, whose return the funding line shows.
 * `liveHolder` names a draft's not-yet-pinned reward holder, as in the terms. */
export function requesterGuide(task: Task, liveHolder?: string): TaskGuideStep[] | undefined {
  if (!task.requester || task.status === 'cancelled') return undefined
  const draft = task.status === 'draft',
    reward = task.terms.reward
  const termBlockers = (task.publicationBlockers ?? []).filter((b) => b.field !== 'reward')
  const steps: TaskGuideStep[] = [
    termBlockers.length && draft
      ? {
          step: 'terms',
          status: 'ready',
          message:
            termBlockers.length === 1
              ? termBlockers[0]!.message
              : plural(termBlockers.length, 'term') + ' need changes. ' + termBlockers[0]!.message,
        }
      : { step: 'terms', status: 'done', message: draft ? 'The terms are ready.' : 'Terms version saved with the offer.' },
  ]
  if (reward)
    steps.push(
      draft
        ? draftReward(task, liveHolder)
        : {
            step: 'reward',
            status: 'done',
            message: task.funding === 'held' ? fundingSummary(task).text : 'Reserved before publication.',
          },
    )
  steps.push(
    draft
      ? canPublish(task)
        ? { step: 'publish', status: 'ready', message: 'Publish when you are ready. Project members can then take part.' }
        : { step: 'publish', status: 'later', message: 'Finish the steps above first.' }
      : { step: 'publish', status: 'done', message: 'Published to this project.' },
  )
  steps.push(results(task))
  if (reward) steps.push(payout(task, liveHolder))
  return steps
}

function results(task: Task): TaskGuideStep {
  if (task.status === 'draft')
    return { step: 'results', status: 'later', message: 'Contributors can submit once the offer is published.' }
  const subs = task.submissions
  const winner = subs.find((s) => s.submissionId === task.winnerId)
  if (winner)
    return { step: 'results', status: 'done', message: 'A result passed and won. ' + acceptanceSummary(task, winner) + '.' }
  if (!subs.length)
    return {
      step: 'results',
      status: 'waiting',
      message: "Waiting for contributors. The offer is listed in this project's work.",
      until: task.terms.deadline,
    }
  const pending = subs.filter(unfinished)
  if (pending.length)
    return {
      step: 'results',
      status: 'waiting',
      message: plural(pending.length, 'submission') + ' in progress. ' + acceptanceSummary(task, pending[0]!) + '.',
      until: task.terms.deadline,
    }
  if (!task.terms.reward)
    return {
      step: 'results',
      status: 'ready',
      message: 'Review ' + plural(subs.length, 'submission') + ' below and discuss them in the work item.',
    }
  return {
    step: 'results',
    status: 'waiting',
    message: 'No result has passed yet. The first passing submission wins.',
    until: task.terms.deadline,
  }
}

function payout(task: Task, liveHolder?: string): TaskGuideStep {
  const reward = task.terms.reward!,
    holder = rewardHolderName(task, reward.partnerId, liveHolder)
  // The holder never opens the sentence: an unresolved name reads "the selected partner".
  if (!task.winnerId)
    return { step: 'payout', status: 'later', message: 'When a result passes, ' + holder + ' delivers the reward to it.' }
  if (task.funding === 'held')
    return {
      step: 'payout',
      status: 'waiting',
      message: 'Waiting for the winner to choose where ' + holder + ' sends the reward.',
      until: reward.holdUntil,
    }
  const status: TaskGuideStatus =
    task.funding === 'delivered' ? 'done' : task.funding === 'uncertain' ? 'blocked' : 'waiting'
  return { step: 'payout', status, message: fundingSummary(task).text }
}

/** How someone other than the requester takes part. Absent for the requester
 * and for offers that never opened or were cancelled. */
export function contributorGuide(task: Task, now: number): TaskGuideStep[] | undefined {
  if (task.requester || task.status === 'draft' || task.status === 'cancelled') return undefined
  const steps: TaskGuideStep[] = []
  if (task.terms.participation === 'single-claim') steps.push(claimStep(task))
  steps.push(submitStep(task, now))
  if (task.terms.acceptance) steps.push(acceptanceStep(task))
  if (task.terms.reward) steps.push(receiveStep(task))
  return steps
}

function claimStep(task: Task): TaskGuideStep {
  if (task.claim === 'mine') return { step: 'claim', status: 'done', message: 'You hold the exclusive claim.' }
  if (task.claim === 'taken')
    return { step: 'claim', status: 'blocked', message: 'Another contributor holds the claim.' }
  if (canClaim(task))
    return { step: 'claim', status: 'ready', message: 'Claim the task so only you can submit to it.' }
  return { step: 'claim', status: 'blocked', message: 'This task is no longer accepting work.' }
}

function submitStep(task: Task, now: number): TaskGuideStep {
  const mine = task.submissions.filter((s) => s.mine),
    latest = mine.at(-1),
    until = task.terms.deadline,
    run = task.terms.provenance
  const done = { step: 'submit' as const, status: 'done' as const, message: 'You submitted ' + plural(mine.length, 'result') + '.' }
  if (task.status !== 'published')
    return mine.length ? done : { step: 'submit', status: 'blocked', message: 'This task is no longer accepting work.' }
  if (until && Date.parse(until) <= now)
    return mine.length ? done : { step: 'submit', status: 'blocked', message: 'The submission deadline has passed.', until }
  const lapsed = task.partners.find((p) => p.status !== 'active')
  if (lapsed)
    return {
      step: 'submit',
      status: 'blocked',
      message: lapsed.displayName + ' is not active right now. New work waits until it is.',
    }
  if (task.terms.reward && task.funding !== 'held')
    return { step: 'submit', status: 'blocked', message: 'The reward is being reconciled. New work waits until it is held.' }
  if (!canSubmitWork(task))
    return {
      step: 'submit',
      status: task.claim === 'taken' ? 'blocked' : 'later',
      message: task.claim === 'taken' ? 'Only the claimant can submit.' : 'Claim the task first.',
      until,
    }
  if (run && !canAuthorizeAnotherRun(task)) {
    const pending = mine.find((s) => s.provenance === 'pending')!
    return { step: 'submit', status: 'waiting', message: provenanceSummary(task, pending) + '.', until }
  }
  if (latest && failed(latest))
    return { step: 'submit', status: 'ready', message: 'Your last result did not pass. You can submit again.', until }
  if (latest)
    return {
      ...done,
      message: done.message + (task.terms.reward ? '' : ' You can add more while the task is open.'),
    }
  const how = run
    ? 'Authorize ' +
      taskPartnerName(task, run.partnerId) +
      ' to run ' +
      run.model +
      ' on your account. It submits the result with an execution receipt.'
    : 'Write your result below and submit it.'
  const terms = task.terms.reward
    ? ' The first passing result receives ' + formatTaskAsset(task.terms.reward.asset) + '.'
    : ' Volunteer · No reward promised.'
  return { step: 'submit', status: 'ready', message: how + terms, until }
}

function acceptanceStep(task: Task): TaskGuideStep {
  const rule = task.terms.acceptance!
  const checker = rule.kind === 'partner' ? taskPartnerName(task, rule.partnerId) : 'Agent Commons'
  const mine = task.submissions.filter((s) => s.mine)
  const shown = mine.find((s) => s.verdict === 'passed') ?? mine.find(unfinished) ?? mine.at(-1)
  if (!shown) return { step: 'acceptance', status: 'later', message: 'Each result you submit is checked by ' + checker + '.' }
  const status: TaskGuideStatus =
    shown.verdict === 'passed' ? 'done' : unfinished(shown) ? 'waiting' : 'blocked'
  const receipt = shown.provenance === 'failed' ? ' ' + provenanceSummary(task, shown) + '.' : ''
  return { step: 'acceptance', status, message: acceptanceSummary(task, shown) + '.' + receipt }
}

function receiveStep(task: Task): TaskGuideStep {
  const reward = task.terms.reward!,
    holder = taskPartnerName(task, reward.partnerId),
    amount = formatTaskAsset(reward.asset)
  const winner = task.submissions.find((s) => s.submissionId === task.winnerId)
  if (!winner)
    return {
      step: 'receive',
      status: 'later',
      message:
        'The first result that passes' +
        (task.terms.provenance ? ' with an execution receipt' : '') +
        ' receives ' +
        amount +
        ' from ' +
        holder +
        '.',
    }
  if (!winner.mine) return { step: 'receive', status: 'blocked', message: 'Another submission won this reward.' }
  if (canReceiveReward(task))
    return {
      step: 'receive',
      status: 'ready',
      message: 'Choose where ' + holder + ' sends your ' + amount + '.',
      until: reward.holdUntil,
    }
  const status: TaskGuideStatus =
    task.funding === 'delivered' ? 'done' : task.funding === 'uncertain' ? 'blocked' : 'waiting'
  return { step: 'receive', status, message: fundingSummary(task).text }
}
