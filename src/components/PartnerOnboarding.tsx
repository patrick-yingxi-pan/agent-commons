/** Enrollment guidance on the canonical partner application page. Every claim
 * here is the server's current evidence (PartnerApplication.onboarding and
 * .review); this file only renders it and offers the next act. */
import { useState } from 'react'
import type { PartnerApplication } from '../../contract/taskPartners'
import { registerPartner } from '../api/commands'
import { usePartnerAction } from '../controller/usePartnerAction'
import {
  currentOnboardingStep,
  onboardingStepStatus,
  onboardingStepTitles,
  onboardingUntilLabel,
  productionApplicationRequest,
} from '../lib/partnerOnboarding'
import { parsePartnerKey } from '../lib/partnerSigningKey'
import { PAGE_ACTION_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../lib/button'
import { CopyPartnerValue, PartnerField, PartnerGroup, PartnerNotice, roleNames } from './PartnerFields'

const when = (iso: string) => new Date(iso).toLocaleString()

export function PartnerOnboardingProgress({ app }: { app: PartnerApplication }) {
  const steps = app.onboarding?.steps
  if (!steps) return null
  const viewer = app.viewer ?? { canManage: false, canReview: false }
  const current = currentOnboardingStep(steps)
  return (
    <PartnerGroup title={app.environment === 'sandbox' ? 'Sandbox enrollment' : 'Production enrollment'}>
      {current < 0 && <p className="text-[13px]">Every step is complete.</p>}
      <ol className="space-y-3" aria-label="Enrollment steps">
        {steps.map((s, i) => {
          const until = onboardingUntilLabel(s)
          return (
            <li
              key={s.step}
              aria-current={i === current ? 'step' : undefined}
              className={
                'grid min-w-0 gap-0.5 border-l-2 pl-3 ' + (i === current ? 'border-ink' : 'border-line')
              }
            >
              <span className="text-[13px] font-medium text-ink">
                {i + 1}. {onboardingStepTitles[s.step]}
              </span>
              <span className="text-[13px] font-medium">{onboardingStepStatus(s, viewer)}</span>
              <span className="text-[13px] text-ink-faint">{s.message}</span>
              {until && s.until && (
                <span className="text-[12px] text-ink-faint">
                  {until} <time dateTime={s.until}>{when(s.until)}</time>
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </PartnerGroup>
  )
}

/** The sandbox application's production step: everything carries over except the
 * signing key, which production must not share with the sandbox. */
export function ApplyForProduction({
  app,
  onOpen,
}: {
  app: PartnerApplication
  onOpen: (address: string) => void
}) {
  const action = usePartnerAction()
  const [keyJson, setKeyJson] = useState('')
  const onboarding = app.onboarding
  const step = onboarding?.steps.find((s) => s.step === 'production_application')
  if (app.environment !== 'sandbox' || !app.viewer?.canManage || !onboarding || !step) return null
  const report = step.status === 'ready' ? onboarding.productionReport : undefined
  const opened = onboarding.productionApplicationId
  if (!report && !opened) return null
  return (
    <PartnerGroup title={report ? 'Apply for production' : 'Production application'}>
      <p className="text-[13px]">{step.message}</p>
      {opened && (
        <button
          className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
          onClick={() => onOpen('production/' + opened)}
        >
          Open production application
        </button>
      )}
      {report && (
        <>
          <dl className="grid gap-1 text-[13px]">
            <div>
              <dt className="inline font-medium">Carries over · </dt>
              <dd className="inline">
                <bdi>{app.displayName}</bdi>, both addresses, contacts,{' '}
                {app.requestedCapabilities.map((c) => roleNames[c]).join(', ')} and the tested catalog
              </dd>
            </div>
            <div>
              <dt className="inline font-medium">Production repeats · </dt>
              <dd className="inline">signing key proof and both domain checks</dd>
            </div>
            <div>
              <dt className="inline font-medium">Passing report · </dt>
              <dd className="inline break-all font-mono">{report.reportId}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Report valid until · </dt>
              <dd className="inline">
                <time dateTime={report.validUntil}>{when(report.validUntil)}</time>
              </dd>
            </div>
          </dl>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(
                ['production', app.applicationId, report.reportId, keyJson],
                (key) =>
                  registerPartner(
                    'production',
                    productionApplicationRequest(app, report.reportId, parsePartnerKey(keyJson)),
                    key,
                  ),
                (created) => onOpen('production/' + created.applicationId),
              )
            }}
          >
            <PartnerField
              label="Production public signing key (JWK)"
              value={keyJson}
              onChange={(e) => setKeyJson(e.target.value)}
              required
              autoComplete="off"
              spellCheck={false}
              hint="Generate a new key pair for production. Keep the private key on your service."
            />
            <button className={PAGE_ACTION_BUTTON_CLASS} disabled={action.pending}>
              Apply for production
            </button>
          </form>
        </>
      )}
      <PartnerNotice action={action} />
    </PartnerGroup>
  )
}

/** What the partner's engineer configures in their service. */
export function ServiceConnection({ app }: { app: PartnerApplication }) {
  const connection = app.onboarding?.connection
  if (!connection || !app.viewer?.canManage) return null
  return (
    <PartnerGroup title="Connect your service">
      <p className="text-[13px]">
        Your service requests an access token with client credentials and a client assertion signed by an
        active key, then polls for its commands. Tokens carry only the scopes below.
      </p>
      <CopyPartnerValue label="Client ID" value={connection.clientId} />
      <CopyPartnerValue label="Token endpoint" value={connection.tokenEndpoint} />
      <CopyPartnerValue label="API base URL" value={connection.apiBase} />
      <p className="text-[13px]">
        Signing key IDs ·{' '}
        {connection.keyIds.length ? (
          <span className="break-all font-mono">{connection.keyIds.join(', ')}</span>
        ) : (
          'None active yet. Prove a signing key first.'
        )}
      </p>
      <p className="text-[13px]">
        Scopes · <span className="break-all font-mono">{connection.scopes.join(' ')}</span>
      </p>
    </PartnerGroup>
  )
}

/** Independent reviewer's evidence checklist above the decision form. */
export function PartnerReviewEvidence({ app }: { app: PartnerApplication }) {
  const review = app.review
  if (!review) return null
  return (
    <div className="space-y-2">
      <h3 className="text-[13px] font-medium text-ink">Evidence</h3>
      <ul className="space-y-1">
        {review.checks.map((c) => (
          <li key={c.check} className="text-[13px]">
            <span className="font-medium">{c.passed ? 'Passed' : 'Not met'}</span> · {c.message}
          </li>
        ))}
      </ul>
      <p className="text-[13px]">
        Capabilities with evidence ·{' '}
        {review.evidencedCapabilities.length
          ? review.evidencedCapabilities.map((c) => roleNames[c]).join(', ')
          : 'none'}
      </p>
    </div>
  )
}
