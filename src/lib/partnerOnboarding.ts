/** Presentation of the server-derived partner enrollment steps. The server
 * decides each step's status from current evidence; this module only names the
 * step and who acts, in text, for the person viewing it. */
import type {
  PartnerApplication,
  PartnerApplicationRequest,
  PartnerOnboardingStep,
  PartnerOnboardingStepId,
  PartnerPublicKey,
} from '../../contract/taskPartners.ts'

export const onboardingStepTitles: Record<PartnerOnboardingStepId, string> = {
  signing_key: 'Prove your signing key',
  website_domain: 'Verify your website',
  handoff_domain: 'Verify your authorization site',
  conformance: 'Pass the sandbox checks',
  production_application: 'Apply for production',
  review: 'Site operator review',
  publication: 'Public profile and badge',
}

export interface OnboardingViewer {
  canManage: boolean
  canReview: boolean
}

/** Who acts next, from the viewer's side. Color never carries this. */
export function onboardingStepStatus(step: PartnerOnboardingStep, viewer: OnboardingViewer): string {
  if (step.status === 'done') return 'Done'
  if (step.status === 'blocked') return 'Blocked'
  const operator = step.actor === 'site_operator'
  const mine = operator ? viewer.canReview : viewer.canManage
  if (step.status === 'ready')
    return mine ? 'Your next step' : operator ? 'Site operator to act' : 'Organization to act'
  if (mine) return operator ? 'Ready for your review' : 'In progress'
  return operator ? 'Waiting for a site operator' : 'Waiting for the organization'
}

/** Label for a step's `until` time: a satisfied proof stays valid until then;
 * an open challenge or report expires then. */
export function onboardingUntilLabel(step: PartnerOnboardingStep): string | undefined {
  if (!step.until) return undefined
  return step.status === 'done' ? 'Valid until' : 'Expires'
}

/** The first step that is not done, or -1 when every step is complete. */
export function currentOnboardingStep(steps: readonly PartnerOnboardingStep[]): number {
  return steps.findIndex((s) => s.status !== 'done')
}

/** One line for an application row: the next step and who acts. */
export function onboardingSummary(app: Pick<PartnerApplication, 'onboarding' | 'viewer'>): string | undefined {
  const steps = app.onboarding?.steps
  if (!steps) return undefined
  const index = currentOnboardingStep(steps)
  if (index < 0) return 'All steps complete'
  const step = steps[index]
  return (
    onboardingStepTitles[step.step] +
    ' · ' +
    onboardingStepStatus(step, app.viewer ?? { canManage: false, canReview: false })
  )
}

/** What the operator review queue says when no application on the current
 * page needs this operator. A later page may still hold one, so the queue
 * only claims emptiness on its last page. */
export function reviewQueueEmptyText(hasLaterPage: boolean): string {
  return hasLaterPage
    ? 'None of the applications on this page needs your review. Check the next page.'
    : 'No production applications are waiting for an independent review.'
}

/** A production application that repeats the sandbox enrollment exactly, so
 * its catalog digest matches the passing report. Only the key is new. */
export function productionApplicationRequest(
  sandbox: PartnerApplication,
  reportId: string,
  publicKey: PartnerPublicKey,
): PartnerApplicationRequest {
  return {
    displayName: sandbox.displayName,
    organization: sandbox.organization,
    organizationUrl: sandbox.organizationUrl,
    handoffUrl: sandbox.handoffUrl,
    contact: sandbox.contact,
    recoveryContact: sandbox.recoveryContact,
    capabilities: [...sandbox.requestedCapabilities],
    catalog: structuredClone(sandbox.catalog),
    publicKey,
    sandboxReportId: reportId,
  }
}
