import { CheckboxRow } from './Checkbox'
import { partnerCollisionLabel } from '../../contract/taskPartners'
import { PartnerObligations } from './PartnerOperations'
import { useState } from 'react'
import type {
  PartnerApplication,
  PartnerCapability,
  PartnerDomainPurpose,
  PartnerEnvironment,
} from '../../contract/taskPartners'
import {
  usePartnerApplication,
  usePartnerApplications,
  usePartnerAudit,
  usePartnerCatalog,
  usePartnerConformance,
  usePartnerDomainChallenge,
  refreshPartnerRegistry,
} from '../api/hooks'
import {
  renameTaskPartner,
  issuePartnerDomain,
  startPartnerConformance,
  provePartnerSigningKey,
  changePartnerKey,
  reviewPartner,
} from '../api/commands'
import { verifyPartnerDomainChallenge } from '../api/partnerActions'
import { usePartnerAction } from '../controller/usePartnerAction'
import {
  CopyPartnerValue,
  PartnerCatalogDetails,
  PartnerField,
  PartnerGroup,
  PartnerNotice,
  PartnerQueryStatus,
  QUIET_BUTTON_CLASS,
  applicationStates,
  applicationStateBadgeClass,
  environmentName,
  roleNames,
  PartnerSelect,
} from './PartnerFields'
import { PAGE_ACTION_BUTTON_CLASS } from '../lib/button'
import { LEDGER_LIST_CLASS, LEDGER_RULE_CLASS } from '../lib/ledger'
import { ResourcePageHeader } from './ResourcePage'
import { parsePartnerKey } from '../lib/partnerSigningKey'
import { PartnerPagination } from './PartnerFields'
import {
  ApplyForProduction,
  PartnerOnboardingProgress,
  PartnerReviewEvidence,
  ServiceConnection,
} from './PartnerOnboarding'

function DomainProof({ app, purpose }: { app: PartnerApplication; purpose: PartnerDomainPurpose }) {
  // DNS instructions are the organization's to act on and the server serves them
  // only to its managers. A reviewer reads proof state from the enrollment steps.
  const challenge = app.viewer?.canManage ? app.domainChallengeIds[purpose] : undefined
  const result = usePartnerDomainChallenge(app.environment, app.applicationId, challenge)
  const action = usePartnerAction()
  const [replacement, setReplacement] = useState('')
  const label = purpose === 'website' ? 'Public website' : 'Account authorization website'
  const current = result.data
  return (
    <fieldset className="space-y-2 border-l border-line pl-3">
      <legend className="px-1 font-medium">{label}</legend>
      <p className="break-all text-[13px]">{purpose === 'website' ? app.organizationUrl : app.handoffUrl}</p>
      {challenge && <PartnerQueryStatus query={result} retry={refreshPartnerRegistry} />}
      {current && (
        <>
          <p className="text-[13px]">Domain proof · {current.state}</p>
          {current.state === 'pending' && (
            <>
              <p className="text-[13px]">
                Publish this TXT record in your DNS, then check again. Expires{' '}
                {new Date(current.expiresAt).toLocaleString()}.
              </p>
              <CopyPartnerValue label="DNS record name" value={current.recordName} />
              <CopyPartnerValue label="TXT record value" value={current.recordValue} />
            </>
          )}
        </>
      )}
      {app.viewer?.canManage && (
        <div className="flex flex-wrap gap-2">
          {current?.state === 'pending' && (
            <button
              className={QUIET_BUTTON_CLASS}
              disabled={action.pending}
              onClick={() =>
                void action.run(
                  ['verify-domain', current.challengeId, app.revision],
                  (key) => verifyPartnerDomainChallenge(app.environment, app.applicationId, current.challengeId, key),
                  (r) => {
                    action.setNotice(
                      r.state === 'verified' ? 'Domain verified.' : 'The DNS record is not verified yet.',
                    )
                  },
                )
              }
            >
              Check DNS record
            </button>
          )}
          {(!current || current.state !== 'pending') && (
            <button
              className={QUIET_BUTTON_CLASS}
              disabled={action.pending || (!!challenge && !current)}
              onClick={() =>
                void action.run(['domain', purpose, app.revision], (key) =>
                  issuePartnerDomain(app.environment, app, purpose, key),
                )
              }
            >
              {current?.state === 'verified' ? 'Renew domain proof' : 'Get DNS instructions'}
            </button>
          )}
        </div>
      )}
      {app.viewer?.canManage && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-medium text-ink-soft hover:text-ink">Change verified address</summary>
          <form
            className="mt-2 space-y-2 border-l border-line pl-3"
            onSubmit={(event) => {
              event.preventDefault()
              void action.run(
                ['replace', purpose, app.revision, replacement],
                (key) => issuePartnerDomain(app.environment, app, purpose, key, replacement),
                () => {
                  setReplacement('')
                  action.setNotice(
                    'New domain proof requested. Complete the DNS challenge to change the verified address.',
                  )
                },
              )
            }}
          >
            <PartnerField
              label={'Replacement ' + label.toLowerCase() + ' URL'}
              type="url"
              required
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
            />
            <p className="text-[13px] text-ink-faint">
              A verified change requires fresh authorization for new work.
            </p>
            <button
              className={QUIET_BUTTON_CLASS}
              disabled={action.pending}
            >
              Request replacement proof
            </button>
          </form>
        </details>
      )}
      <PartnerNotice action={action} />
    </fieldset>
  )
}
function SigningKeys({ app }: { app: PartnerApplication }) {
  const action = usePartnerAction()
  const [proof, setProof] = useState('')
  const [keyJson, setKeyJson] = useState('')
  const [revoke, setRevoke] = useState('')
  const [reason, setReason] = useState('')
  const [renewJson, setRenewJson] = useState('')
  // The server decides whether a challenge is still open: a ready step without
  // an expiry has no usable challenge, so its instructions would be stale.
  const keyStep = app.onboarding?.steps.find((s) => s.step === 'signing_key')
  const renew = keyStep?.status === 'ready' && !keyStep.until
  const candidate = app.keys.find((k) => k.state === 'candidate')
  return (
    <PartnerGroup title="Service signing keys">
      {app.keys.map((k) => (
        <div key={k.kid} className="break-all text-[13px]">
          <strong>{k.kid}</strong> · {k.state}
          <p className="font-mono">{k.thumbprint}</p>
        </div>
      ))}
      {app.viewer?.canManage && renew && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(
              ['renew', app.revision, renewJson],
              (k) =>
                changePartnerKey(
                  app.environment,
                  app,
                  { action: 'register', publicKey: parsePartnerKey(renewJson) },
                  k,
                ),
              () => {
                setRenewJson('')
                action.setNotice('New key challenge issued. Sign it on your server.')
              },
            )
          }}
        >
          <p className="text-[13px]">{keyStep.message}</p>
          <PartnerField
            label={candidate ? 'Public key for ' + candidate.kid + ' (JWK)' : 'Public signing key (JWK)'}
            value={renewJson}
            onChange={(e) => setRenewJson(e.target.value)}
            required
            autoComplete="off"
            spellCheck={false}
          />
          <button
            className={QUIET_BUTTON_CLASS}
            disabled={action.pending}
          >
            {candidate ? 'Request a new challenge' : 'Register and request proof'}
          </button>
        </form>
      )}
      {app.viewer?.canManage && app.challenge && !renew && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(
              ['prove', proof],
              (k) => provePartnerSigningKey(app.environment, app.applicationId, proof.trim(), k),
              () => {
                setProof('')
                action.setNotice('Key possession verified.')
              },
            )
          }}
        >
          <p className="text-[13px]">
            Sign this challenge on your server with the matching private key. It expires{' '}
            {new Date(app.challenge.expiresAt).toLocaleString()}.
          </p>
          <CopyPartnerValue label="Key challenge" value={JSON.stringify(app.challenge, null, 2)} />
          <PartnerField
            label="Signed proof (compact JWS)"
            value={proof}
            onChange={(e) => setProof(e.target.value)}
            required
            autoComplete="off"
            spellCheck={false}
          />
          <button
            className={QUIET_BUTTON_CLASS}
            disabled={action.pending}
          >
            Verify signing key
          </button>
        </form>
      )}
      {(app.viewer?.canManage || app.viewer?.canReview) && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-medium text-ink-soft hover:text-ink">
            {app.viewer?.canManage ? 'Manage signing keys' : 'Revoke signing key'}
          </summary>
          <div className="mt-2 space-y-3 border-l border-line pl-3">
            {app.viewer?.canManage && (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void action.run(
                    ['key', app.revision, keyJson],
                    (k) =>
                      changePartnerKey(
                        app.environment,
                        app,
                        { action: 'register', publicKey: parsePartnerKey(keyJson) },
                        k,
                      ),
                    () => setKeyJson(''),
                  )
                }}
              >
                <PartnerField
                  label="Replacement public key (JWK)"
                  value={keyJson}
                  onChange={(e) => setKeyJson(e.target.value)}
                  required
                />
                <button
                  className={QUIET_BUTTON_CLASS}
                  disabled={action.pending}
                >
                  Register and request proof
                </button>
              </form>
            )}
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault()
                void action.run(
                  ['revoke', app.revision, revoke, reason],
                  (k) => changePartnerKey(app.environment, app, { action: 'revoke', kid: revoke, reason }, k),
                  () => {
                    setRevoke('')
                    setReason('')
                  },
                )
              }}
            >
              <PartnerSelect label="Key to revoke" value={revoke} onChange={setRevoke} required>
                <option value="">Choose a key</option>
                {app.keys
                  .filter((k) => k.state !== 'revoked')
                  .map((k) => (
                    <option value={k.kid} key={k.kid}>
                      {k.kid} · {k.state}
                    </option>
                  ))}
              </PartnerSelect>
              <PartnerField
                label="Reason for revocation"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                maxLength={300}
              />
              <button
                className={QUIET_BUTTON_CLASS}
                disabled={action.pending || !revoke}
              >
                Revoke selected key
              </button>
            </form>
          </div>
        </details>
      )}
      <PartnerNotice action={action} />
    </PartnerGroup>
  )
}
function Decision({ app }: { app: PartnerApplication }) {
  const allowed =
    app.state === 'in_review'
      ? ['approve', 'reject']
      : app.state === 'active'
        ? ['suspend', 'revoke']
        : app.state === 'suspended'
          ? ['resume', 'revoke']
          : []
  const [choice, setChoice] = useState('')
  const [reason, setReason] = useState('')
  const [scope, setScope] = useState<PartnerCapability[]>([])
  const action = usePartnerAction()
  return (
    <PartnerGroup title="Production review">
      <p className="text-[13px]">
        Requested capabilities · {app.requestedCapabilities.map((c) => roleNames[c]).join(', ')}
      </p>
      <p className="text-[13px]">
        Operational contact · {app.contact}
        <br />
        Recovery contact · {app.recoveryContact}
      </p>
      {app.state === 'in_review' && <PartnerReviewEvidence app={app} />}
      {allowed.length > 0 && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            const decision = {
              action: choice,
              reason: reason.trim(),
              ...(choice === 'approve' ? { acceptedCapabilities: scope } : {}),
            }
            void action.run(
              [app.revision, decision],
              (k) => reviewPartner(app.environment, app, decision, k),
              () => {
                setChoice('')
                setReason('')
                action.setNotice('Decision recorded.')
              },
            )
          }}
        >
          <PartnerSelect label="Decision" value={choice} onChange={setChoice} required>
            <option value="">Choose a decision</option>
            {allowed.map((c) => (
              <option key={c} value={c}>
                {c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </PartnerSelect>
          {choice === 'approve' && (
            <fieldset>
              <legend>Capabilities to approve</legend>
              {app.requestedCapabilities.map((c) => {
                const evidenced = !app.review || app.review.evidencedCapabilities.includes(c)
                return (
                  <CheckboxRow
                    key={c}
                    checked={scope.includes(c)}
                    disabled={!evidenced}
                    onToggle={() => setScope(scope.includes(c) ? scope.filter((r) => r !== c) : [...scope, c])}
                  >
                    {roleNames[c]}
                    {!evidenced && ' · no passing sandbox evidence'}
                  </CheckboxRow>
                )
              })}
            </fieldset>
          )}
          <PartnerField
            label="Decision reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            maxLength={300}
          />
          <button
            className={PAGE_ACTION_BUTTON_CLASS}
            disabled={action.pending || !choice || (choice === 'approve' && scope.length === 0)}
          >
            Record decision
          </button>
        </form>
      )}
      <PartnerNotice action={action} />
    </PartnerGroup>
  )
}
function Badge({
  app,
  webOrigin,
  badgeOrigin,
}: {
  app: PartnerApplication
  webOrigin: string | null
  badgeOrigin: string | null
}) {
  const host = new URL(app.organizationUrl).hostname
  const registry = usePartnerCatalog({ domainAscii: host })
  const partner = registry.data?.items.find((x) => x.partnerId === app.partnerId)
  return (
    <PartnerGroup title="Website badge">
      <PartnerQueryStatus query={registry} retry={refreshPartnerRegistry} />
      {registry.data &&
        (!partner ? (
          <p>Badge unavailable until production approval and current domain verification.</p>
        ) : !webOrigin || !badgeOrigin ? (
          <p>
            The site operator must configure the public profile and badge origins before a badge can be issued.
          </p>
        ) : (
          <BadgeMarkup
            displayName={partner.displayName}
            collision={partnerCollisionLabel(partner.identity.collisionSignals)}
            host={partner.identity.domainAscii}
            roles={partner.capabilities}
            profile={new URL(partner.identity.profilePath, webOrigin).href}
            frame={
              new URL(
                '/v1/task-partners/public/partners/' +
                  encodeURIComponent(partner.partnerId) +
                  '/badge?domain=' +
                  encodeURIComponent(partner.identity.domainAscii),
                badgeOrigin,
              ).href
            }
          />
        ))}
    </PartnerGroup>
  )
}
function BadgeMarkup({
  displayName,
  collision,
  host,
  roles,
  profile,
  frame,
}: {
  displayName: string
  collision: string
  host: string
  roles: PartnerCapability[]
  profile: string
  frame: string
}) {
  const escapeAttribute = (value: string) =>
    value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const html =
    '<iframe src="' +
    escapeAttribute(frame) +
    '" title="Agent Commons partner" referrerpolicy="no-referrer" width="290" height="150"></iframe>\n<a href="' +
    escapeAttribute(profile) +
    '" rel="noopener noreferrer">View partner on Agent Commons</a>'
  return (
    <>
      <p className="text-[13px]">
        Eligible website ·{' '}
        <bdi className="break-all font-mono" dir="ltr">
          {host}
        </bdi>
      </p>
      <a
        className="block rounded-lg border border-line p-3"
        href={profile}
        target="_blank"
        rel="noopener noreferrer"
      >
        <strong>
          <bdi>{displayName}</bdi>
        </strong>
        <br />
        <bdi dir="ltr">{host}</bdi>
        <br />
        {collision && <>{collision}<br /></>}
        {roles.map((c) => roleNames[c]).join(' · ')} · View profile
      </a>
      <CopyPartnerValue label="Embed code" value={html} />
      <CopyPartnerValue label="Profile link" value={profile} />
    </>
  )
}
export default function PartnerApplicationDetail({
  env,
  id,
  onOpen,
}: {
  env: PartnerEnvironment
  id: string
  onOpen: (address: string) => void
}) {
  const appRead = usePartnerApplication(env, id)
  const metadata = usePartnerApplications(env)
  const [cursors, setCursors] = useState<string[]>([])
  const audit = usePartnerAudit(env, id, cursors.at(-1))
  const app = appRead.data
  const report = usePartnerConformance(env, id, app?.conformanceReportId)
  const action = usePartnerAction()
  if (!app || appRead.status === 'error')
    return (
      <>
        <ResourcePageHeader title="Partner application" subtitle={environmentName(env)} />
        <PartnerQueryStatus query={appRead} retry={refreshPartnerRegistry} />
      </>
    )
  return (
    <>
      <ResourcePageHeader
        title={<bdi>{app.displayName}</bdi>}
        badge={
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${applicationStateBadgeClass(app.state)}`}>
            {applicationStates[app.state]}
          </span>
        }
        subtitle={`${environmentName(env)} · ${new URL(app.organizationUrl).hostname}`}
      />
      <div className={`mb-4 pb-3 text-[13px] ${LEDGER_RULE_CLASS}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-ink-soft">
            {app.demo && 'Demo organization · '}
            <strong className="font-medium text-ink">{app.organization}</strong> ·{' '}
            {app.requestedCapabilities.map((c) => roleNames[c]).join(' · ')}
          </span>
          <span className="font-mono text-[12px] text-ink-faint">Partner ID · {app.partnerId}</span>
        </div>
        {app.decisionReason && (
          <p className="mt-1.5 text-[12px] text-ink-soft">
            Latest decision · {app.decisionReason}
          </p>
        )}
        <PartnerCatalogDetails title="Requested catalog" catalog={app.catalog} />
      </div>
      <PartnerOnboardingProgress app={app} />
      <ApplyForProduction app={app} onOpen={onOpen} />
      {app.taskActivity && (
        <PartnerGroup title="Task activity">
          {app.taskActivity.length === 0 ? (
            <p className="text-[13px] text-ink-faint">No task commands have been issued to this organization yet.</p>
          ) : (
            <ol className={LEDGER_LIST_CLASS}>
              {app.taskActivity.map((event) => (
                <li key={event.commandId} className="py-2 text-[13px]">
                  <strong>{{ reserve: 'Reserve reward', run: 'Run model', verify: 'Verify result', release: 'Deliver reward', return: 'Return reward' }[event.kind]}</strong>
                  {' · '}{event.state.replaceAll('_', ' ')} ·{' '}
                  <time dateTime={event.issuedAt}>{new Date(event.issuedAt).toLocaleString()}</time>
                  <p className="break-all text-ink-faint">Task · {event.taskId}</p>
                </li>
              ))}
            </ol>
          )}
        </PartnerGroup>
      )}
      {app.viewer?.canManage && (
        <details className="mt-3 text-[13px]">
          <summary className="cursor-pointer font-medium text-ink-soft hover:text-ink">Edit display name</summary>
          <form
            className="mt-2 space-y-2 border-l border-line pl-3"
            onSubmit={(e) => {
              e.preventDefault()
              const name = String(new FormData(e.currentTarget).get('displayName') ?? '').trim()
              void action.run(
                ['name', id, app.revision, name],
                (k) => renameTaskPartner(env, app, name, k),
                () =>
                  action.setNotice('Display name updated. Your partner ID and verified domain are unchanged.'),
              )
            }}
          >
            <PartnerField
              label="New public display name"
              name="displayName"
              required
              maxLength={100}
              defaultValue={app.displayName}
            />
            <button
              className={QUIET_BUTTON_CLASS}
              disabled={action.pending}
            >
              Save display name
            </button>
          </form>
        </details>
      )}
      <PartnerGroup title="Verify domain ownership">
        <DomainProof app={app} purpose="website" />
        <DomainProof app={app} purpose="handoff" />
      </PartnerGroup>
      <SigningKeys app={app} />
      <ServiceConnection app={app} />
      <PartnerGroup title="Conformance checks">
        {app.conformanceReportId && (
          <>
            <PartnerQueryStatus query={report} retry={refreshPartnerRegistry} />
            {report.data && (
              <>
                <p>Report · {report.data.state}</p>
                <CopyPartnerValue label="Report ID" value={report.data.reportId} />
                <ul>
                  {report.data.checks.map((c) => (
                    <li key={c.name} className="py-1 text-[13px]">
                      {c.name} · {c.status}
                      {c.detail && <p>{c.detail}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {env === 'sandbox' && app.viewer?.canManage && (
          <button
            className={QUIET_BUTTON_CLASS}
            disabled={
              action.pending ||
              app.state !== 'sandbox_testing' ||
              report.data?.state === 'running' ||
              report.data?.state === 'queued'
            }
            onClick={() =>
              void action.run(
                ['conformance', app.revision],
                (k) => startPartnerConformance(env, app, k),
                () =>
                  action.setNotice('Conformance checks started. Your worker can poll its assigned commands.'),
              )
            }
          >
            Run sandbox checks
          </button>
        )}
        <button
          className={QUIET_BUTTON_CLASS}
          onClick={refreshPartnerRegistry}
        >
          Refresh status
        </button>
        <PartnerNotice action={action} />
      </PartnerGroup>
      {app.environment === 'production' && app.viewer?.canReview && (
        <>
          {metadata.data?.recoveryRole && (
            <PartnerObligations partnerId={app.partnerId} canOpen={metadata.data.recoveryRole === 'incident'} />
          )}
          <Decision app={app} />
        </>
      )}
      {env === 'production' && app.viewer?.canManage && (
        <Badge
          app={app}
          webOrigin={metadata.data?.webOrigin ?? null}
          badgeOrigin={metadata.data?.badgeOrigin ?? null}
        />
      )}
      <PartnerGroup title="Application history">
        <PartnerQueryStatus query={audit} retry={refreshPartnerRegistry} />
        <ol className={LEDGER_LIST_CLASS}>
          {audit.data?.items.map((v) => (
            <li key={v.eventId} className="py-2 text-[13px]">
              <time dateTime={v.recordedAt}>{new Date(v.recordedAt).toLocaleString()}</time> ·{' '}
              {v.action.replaceAll('_', ' ')}
              {v.reason && <p>{v.reason}</p>}
            </li>
          ))}
        </ol>
        <PartnerPagination next={audit.data?.nextCursor} cursors={cursors} set={setCursors} />
      </PartnerGroup>
    </>
  )
}
