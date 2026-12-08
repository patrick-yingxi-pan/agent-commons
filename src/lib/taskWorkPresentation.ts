/** Plain-language projections of a task offer's funding and per-submission
 * evidence. Every sentence names who holds the reward or who issued the
 * evidence; issuers come from the identity frozen with the evidence, never
 * from a later directory read. */
import {
  SITE_CUSTODIAN_ID,
  formatTaskAsset,
  type PartnerSubmission,
  type PartnerTaskView,
  type PublicationBlockerField,
} from '../../contract/taskPartnerWork.ts'

/** The display name of a partner pinned on this task, or Agent Commons. */
export function taskPartnerName(task: Pick<PartnerTaskView, 'partners'>, partnerId: string) {
  if (partnerId === SITE_CUSTODIAN_ID) return 'Agent Commons'
  return task.partners.find((p) => p.partnerId === partnerId)?.displayName ?? 'the selected partner'
}

/** Who holds a task's reward. Drafts pin partners only at publication, so a
 * requester's draft passes the holder's current directory name as `liveHolder`. */
export function rewardHolderName(task: Pick<PartnerTaskView, 'partners'>, partnerId: string, liveHolder?: string) {
  const pinned = partnerId === SITE_CUSTODIAN_ID || task.partners.some((p) => p.partnerId === partnerId)
  return pinned || !liveHolder ? taskPartnerName(task, partnerId) : liveHolder
}

export interface FundingSummary {
  text: string
  /** Label for `fundingConfirmedAt`, when the state carries one. */
  timeLabel?: 'Requested' | 'Confirmed' | 'Last confirmed'
  /** An external confirmation is outstanding; offer Check status. */
  awaitingHolder: boolean
}

/** `liveHolder` is passed through to {@link rewardHolderName}. */
export function fundingSummary(
  task: Pick<PartnerTaskView, 'terms' | 'funding' | 'partners'>,
  liveHolder?: string,
): FundingSummary {
  const reward = task.terms.reward
  if (!reward || task.funding === 'volunteer') return { text: 'Volunteer · No reward promised', awaitingHolder: false }
  const holder = rewardHolderName(task, reward.partnerId, liveHolder),
    amount = formatTaskAsset(reward.asset)
  switch (task.funding) {
    case 'awaiting':
      return { text: amount + ' not yet reserved with ' + holder, awaitingHolder: false }
    case 'reserving':
      return { text: 'Reservation pending with ' + holder, timeLabel: 'Requested', awaitingHolder: true }
    case 'held':
      return { text: amount + ' held by ' + holder, timeLabel: 'Confirmed', awaitingHolder: false }
    case 'delivering':
      return { text: 'Delivery to the winner pending with ' + holder, timeLabel: 'Requested', awaitingHolder: true }
    case 'delivered':
      return { text: amount + ' delivered to the winner by ' + holder, timeLabel: 'Confirmed', awaitingHolder: false }
    case 'returning':
      return { text: 'Return to the requester pending with ' + holder, timeLabel: 'Requested', awaitingHolder: true }
    case 'returned':
      return { text: amount + ' returned to the requester by ' + holder, timeLabel: 'Confirmed', awaitingHolder: false }
    case 'uncertain':
      return {
        text: 'The last operation with ' + holder + ' is not confirmed yet. It is being reconciled.',
        timeLabel: 'Last confirmed',
        awaitingHolder: true,
      }
  }
}


/** Who decided acceptance, and what they reported. */
export function acceptanceSummary(
  task: Pick<PartnerTaskView, 'terms' | 'partners'>,
  s: Pick<PartnerSubmission, 'verdict' | 'provenance' | 'acceptanceEvidence'>,
) {
  const evidence = s.acceptanceEvidence,
    rule = task.terms.acceptance
  const checker =
    rule?.kind === 'partner' ? taskPartnerName(task, rule.partnerId) : rule ? 'Agent Commons' : undefined
  // Evidence recorded before issuers were frozen falls back to the task's
  // own checker, never to Agent Commons for a partner rule.
  const issuer = evidence?.issuer?.displayName ?? checker
  const detail = evidence?.detailCode ? ' · ' + evidence.detailCode.replaceAll('_', ' ') : ''
  switch (s.verdict) {
    case 'open':
      return 'Open-ended · no acceptance check'
    case 'pending':
      return s.provenance === 'pending'
        ? 'Acceptance check by ' + checker + ' starts after the run receipt'
        : 'Waiting for ' + checker + ' to check this result'
    case 'passed':
      return 'Accepted by ' + issuer + detail
    case 'rejected':
      return 'Rejected by ' + issuer + detail
    case 'unavailable':
      if (evidence?.issuer)
        return (
          'No verdict · ' +
          evidence.issuer.displayName +
          ' could not check this result' +
          (evidence.reasonCode ? ' (' + evidence.reasonCode.replaceAll('_', ' ') + ')' : '')
        )
      return s.provenance === 'failed' ? 'No verdict · the run did not produce a result' : 'No verdict · checker unavailable'
  }
}

/** Whether execution was attested as agreed, by whom, and how it fell short.
 * Absent when the task asks for no execution evidence. */
export function provenanceSummary(
  task: Pick<PartnerTaskView, 'terms' | 'partners'>,
  s: Pick<PartnerSubmission, 'provenance' | 'provenanceEvidence'>,
) {
  const agreed = task.terms.provenance
  if (s.provenance === 'optional' || !agreed) return undefined
  const evidence = s.provenanceEvidence,
    who = evidence ? evidence.issuer.displayName : taskPartnerName(task, agreed.partnerId)
  if (s.provenance === 'pending') return 'Execution receipt pending from ' + who
  if (s.provenance === 'attested')
    return (
      'Execution attested by ' +
      who +
      ' · ' +
      (evidence?.actualModel ?? agreed.model) +
      ((evidence?.actualEffort ?? agreed.effort) ? ', ' + (evidence?.actualEffort ?? agreed.effort) : '')
    )
  switch (evidence?.shortfall) {
    case 'model_mismatch':
      return 'Not attested · ' + who + ' ran ' + evidence.actualModel + ' instead of ' + agreed.model
    case 'effort_missing':
      return 'Not attested · ' + who + ' did not attest the agreed ' + agreed.effort + ' effort'
    case 'effort_mismatch':
      return 'Not attested · ' + who + ' ran ' + evidence.actualEffort + ' effort instead of ' + agreed.effort
    case 'run_failed':
      return (
        'Not attested · ' +
        who +
        ' reported the run failed' +
        (evidence.reasonCode ? ' (' + evidence.reasonCode.replaceAll('_', ' ') + ')' : '')
      )
    default:
      return 'Not attested · no valid execution receipt'
  }
}

/** The service admits one pending run per contributor, so a fresh run
 * authorization is offered only once the viewer's last run has settled. */
export function canAuthorizeAnotherRun(task: Pick<PartnerTaskView, 'submissions'>) {
  return !task.submissions.some((s) => s.mine && s.provenance === 'pending')
}

/** Blocker messages for one term field, in server order. */
export function blockersFor(task: Pick<PartnerTaskView, 'publicationBlockers'>, field: PublicationBlockerField) {
  return (task.publicationBlockers ?? []).filter((b) => b.field === field).map((b) => b.message)
}
