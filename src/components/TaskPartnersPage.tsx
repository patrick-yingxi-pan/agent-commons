import { CheckboxRow } from './Checkbox'
import { partnerCollisionLabel } from '../../contract/taskPartners'
import { DOOR_CLASS } from '../lib/textDoor'
import { parsePartnerKey } from '../lib/partnerSigningKey'
import { PartnerCredits } from './PartnerOperations'
import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { PartnerCapability, PartnerEnvironment } from '../../contract/taskPartners'
import { usePartnerApplications, usePartnerCatalog, refreshPartnerRegistry } from '../api/hooks'
import {
  roleNames,
  applicationStates,
  applicationStateBadgeClass,
  PartnerGroup,
  PartnerNotice,
  PartnerSelect,
  PartnerField,
  PartnerProfileName,
  PartnerCatalogDetails,
  PartnerPagination,
  PartnerQueryStatus,
} from './PartnerFields'
import { usePartnerAction } from '../controller/usePartnerAction'
import { registerPartner } from '../api/commands'
import { FORM_INPUT_CLASS } from '../lib/formInput'
import { SECONDARY_BUTTON_CLASS, PAGE_ACTION_BUTTON_CLASS } from '../lib/button'
import { SECTION_BODY_CLASS } from '../lib/foldHeader'
import { LEDGER_LIST_CLASS } from '../lib/ledger'
import { AtomicResourcePage, CompositeResourcePage, ResourcePageEmpty, ResourcePageHeader } from './ResourcePage'
import PartnerApplicationDetail from './PartnerApplicationDetail'
import type { PartnerApplication, PartnerApplicationRequest } from '../../contract/taskPartners'
import { onboardingSummary, reviewQueueEmptyText } from '../lib/partnerOnboarding'

export const roles = Object.keys(roleNames) as PartnerCapability[]
function EnvironmentPicker({
  value,
  onChange,
}: {
  value: PartnerEnvironment
  onChange: (value: PartnerEnvironment) => void
}) {
  return (
    <PartnerSelect label="Environment" value={value} onChange={(v) => onChange(v as PartnerEnvironment)}>
      <option value="sandbox">Sandbox</option>
      <option value="production">Production</option>
    </PartnerSelect>
  )
}
function Registration({ onOpen }: { onOpen: (address: string) => void }) {
  const [env, setEnv] = useState<PartnerEnvironment>('sandbox')
  return (
    <div className="space-y-4">
      <EnvironmentPicker value={env} onChange={setEnv} />
      <RegistrationForm key={env} env={env} onOpen={onOpen} />
    </div>
  )
}
function RegistrationForm({ env, onOpen }: { env: PartnerEnvironment; onOpen: (address: string) => void }) {
  const [selected, setSelected] = useState<PartnerCapability[]>([])
  const [counts, setCounts] = useState({ models: 1, assets: 1, rules: 1 })
  const action = usePartnerAction()
  const access = usePartnerApplications(env)
  const add = (kind: keyof typeof counts) => setCounts({ ...counts, [kind]: counts[kind] + 1 })
  if (!access.data || access.status === 'error')
    return <PartnerQueryStatus query={access} retry={refreshPartnerRegistry} />
  if (access.data.canManage === false)
    return <p>Ask an administrator of your organization to register a task partner.</p>
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const get = (key: string) => String(data.get(key) ?? '').trim()
        void action.run(
          ['register', env, selected, Array.from(data.entries())],
          async (key) => {
            if (!selected.length) throw new Error('Choose at least one capability.')
            const body: PartnerApplicationRequest = {
              displayName: get('displayName'),
              organization: get('organization'),
              organizationUrl: get('website'),
              handoffUrl: get('handoff'),
              contact: get('contact'),
              recoveryContact: get('recovery'),
              publicKey: parsePartnerKey(get('publicKey')),
              capabilities: selected,
              catalog: {
                models: selected.includes('model-provider')
                  ? Array.from({ length: counts.models }, (_, i) => ({
                      model: get('model' + i),
                      efforts: get('effort' + i)
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  : [],
                assets: selected.includes('custodian')
                  ? Array.from({ length: counts.assets }, (_, i) => ({
                      assetId: get('asset' + i),
                      unit: get('unit' + i),
                    }))
                  : [],
                rules: selected.includes('verifier')
                  ? Array.from({ length: counts.rules }, (_, i) => ({
                      ruleId: get('rule' + i),
                      version: Number(get('version' + i)),
                      digest: get('digest' + i),
                    }))
                  : [],
              },
              ...(env === 'production' ? { sandboxReportId: get('report') } : {}),
            }
            return registerPartner(env, body, key)
          },
          (app) => onOpen(env + '/' + app.applicationId),
        )
      }}
    >
      <p className="text-[13px] text-ink-faint">
        {env === 'sandbox'
          ? 'Start in the sandbox to test your integration before applying for production.'
          : 'Use a separate production signing key and your passing sandbox report. Applying from your sandbox application fills in everything except the new key.'}
      </p>
      {env === 'production' && <PartnerField name="report" label="Passing sandbox report ID" required />}
      <PartnerGroup title="Organization">
        <PartnerField name="displayName" label="Public display name" required maxLength={100} />
        <PartnerField name="organization" label="Organization name" required maxLength={160} />
        <PartnerField
          name="website"
          label="Website URL"
          type="url"
          required
          placeholder="https://your-organization.example"
          hint="People will see the full verified domain beside your display name."
        />
        <PartnerField name="contact" label="Operational email" type="email" required />
        <PartnerField
          name="recovery"
          label="Recovery contact"
          required
          hint="How Agent Commons can reach you about outstanding work or rewards."
        />
      </PartnerGroup>
      <PartnerGroup title="Capabilities offered">
        {roles.map((role) => (
          <CheckboxRow
            key={role}
            checked={selected.includes(role)}
            disabled={role === 'custodian' && selected.includes('verifier')}
            onToggle={() => {
              if (selected.includes(role)) setSelected(selected.filter((c) => c !== role))
              else if (role === 'verifier') setSelected([...new Set<PartnerCapability>([...selected, 'custodian', role])])
              else setSelected([...selected, role])
            }}
          >
            {roleNames[role]}
          </CheckboxRow>
        ))}
        {selected.includes('verifier') && <p className="text-[13px] text-ink-faint">Acceptance verifiers must also qualify as custodians.</p>}
        {selected.includes('model-provider') && (
          <fieldset className="space-y-2">
            <legend>Attested models</legend>
            {Array.from({ length: counts.models }, (_, i) => (
              <div key={i} className="grid gap-2 @sm:grid-cols-2">
                <PartnerField label="Model ID" name={'model' + i} required />
                <PartnerField label="Effort levels (comma separated)" name={'effort' + i} />
              </div>
            ))}
            <button
              className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
              type="button"
              onClick={() => add('models')}
            >
              Add another model
            </button>
          </fieldset>
        )}
        {selected.includes('custodian') && (
          <fieldset className="space-y-2">
            <legend>Reward inventory</legend>
            {Array.from({ length: counts.assets }, (_, i) => (
              <div key={i} className="grid gap-2 @sm:grid-cols-2">
                <PartnerField label="Issuer-qualified asset ID" name={'asset' + i} required />
                <PartnerField label="Deliverable unit" name={'unit' + i} required />
              </div>
            ))}
            <button
              className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
              type="button"
              onClick={() => add('assets')}
            >
              Add another asset
            </button>
          </fieldset>
        )}
        {selected.includes('verifier') && (
          <fieldset className="space-y-2">
            <legend>Executable rules</legend>
            {Array.from({ length: counts.rules }, (_, i) => (
              <div key={i} className="grid gap-2">
                <PartnerField label="Rule ID" name={'rule' + i} required />
                <PartnerField
                  label="Rule version"
                  type="number"
                  min={1}
                  step={1}
                  defaultValue={1}
                  name={'version' + i}
                  required
                />
                <PartnerField
                  label="Rule program SHA-256 digest"
                  name={'digest' + i}
                  pattern="[a-f0-9]{64}"
                  required
                />
              </div>
            ))}
            <button
              className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
              type="button"
              onClick={() => add('rules')}
            >
              Add another rule
            </button>
          </fieldset>
        )}
      </PartnerGroup>
      <PartnerGroup title="Technical setup">
        <PartnerField
          name="handoff"
          label="Account authorization URL"
          type="url"
          required
          hint="The HTTPS page where people authorize work on your service."
        />
        <label className="grid gap-1 text-[13px]">
          Public signing key (JWK)
          <textarea
            name="publicKey"
            required
            rows={4}
            className={FORM_INPUT_CLASS + ' font-mono'}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <p className="text-[12px] text-ink-faint">
          Provide the public portion of an Ed25519 key. A private key stays on your server.
        </p>
      </PartnerGroup>
      <PartnerNotice action={action} />
      <button disabled={action.pending} className={PAGE_ACTION_BUTTON_CLASS}>
        Submit application
      </button>
    </form>
  )
}
export function PartnerDirectory() {
  const [mode, setMode] = useState('name')
  const [text, setText] = useState('')
  const [query, setQuery] = useState({ mode: 'name', text: '' })
  const [cursors, setCursors] = useState<string[]>([])
  const options = query.mode === 'domain' ? { domainAscii: query.text.toLowerCase() } : { name: query.text }
  const found = usePartnerCatalog({ ...options, cursor: cursors.at(-1) })
  return (
    <section className="space-y-4">
      <form
        className={`${SECTION_BODY_CLASS} grid gap-2.5 @lg:grid-cols-[minmax(160px,220px)_minmax(0,1fr)_auto] @lg:items-end`}
        onSubmit={(e) => {
          e.preventDefault()
          setCursors([])
          setQuery({ mode, text: text.trim() })
        }}
      >
        <PartnerSelect
          label="Find a partner by"
          value={mode}
          onChange={(nextMode) => {
            setMode(nextMode)
            setCursors([])
            const trimmed = text.trim()
            if (nextMode === 'name' || trimmed === '' || /\.[a-z0-9-]{2,}$/i.test(trimmed)) {
              setQuery({ mode: nextMode, text: trimmed })
            } else {
              setQuery({ mode: nextMode, text: '' })
            }
          }}
        >
          <option value="name">Organization name</option>
          <option value="domain">Exact website domain</option>
        </PartnerSelect>
        <PartnerField
          label={mode === 'domain' ? 'Exact verified domain' : 'Organization name'}
          type="search"
          value={text}
          onChange={(e) => {
            const val = e.target.value
            setText(val)
            setCursors([])
            const trimmed = val.trim()
            if (mode === 'name' || trimmed === '') {
              setQuery({ mode, text: trimmed })
            }
          }}
          maxLength={253}
        />
        <button className={`${SECONDARY_BUTTON_CLASS} min-h-8 justify-self-start px-3 py-1.5 text-[13px]`}>Search partners</button>
      </form>
      <PartnerQueryStatus query={found} retry={refreshPartnerRegistry} />
      {found.data && found.status !== 'error' && (
        <>
          {found.data.items.length === 0 ? (
            <div role="status">
              <ResourcePageEmpty>
                {query.text
                  ? 'No approved partners match this search.'
                  : 'No partners have been approved for production yet.'}
              </ResourcePageEmpty>
            </div>
          ) : (
            <div className={SECTION_BODY_CLASS}>
              <ul className={LEDGER_LIST_CLASS}>
                {found.data.items.map((p) => (
                  <li key={p.partnerId} className="min-w-0 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <PartnerProfileName
                        origin={found.data?.webOrigin}
                        path={p.identity.profilePath}
                        name={p.displayName}
                        domain={p.identity.domainAscii}
                      />
                      {p.trustedForActor && (
                        <span className="text-[12px] font-medium text-ok-text">Previously confirmed by you</span>
                      )}
                    </div>
                    <p className="mt-0.5 break-all font-mono text-[12px] text-ink-soft">
                      <bdi dir="ltr">{p.identity.domainAscii}</bdi>
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md border border-ok/35 bg-ok-tint px-2 py-0.5 font-mono text-[11px] font-medium text-ok-text">
                        <ShieldCheck size={12} aria-hidden="true" />
                        Ed25519 + DNS verified
                      </span>
                      {p.capabilities.map((c) => (
                        <span key={c} className="rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-ink-soft">
                          {roleNames[c]}
                        </span>
                      ))}
                      {p.demo && <span className="text-[11px] text-ink-faint">· Demo organization</span>}
                    </div>
                    {p.identity.collisionSignals.length > 0 && (
                      <p className="mt-2 rounded-md border border-warn/40 bg-warn-tint px-2.5 py-1.5 text-[12px] text-warn-text">
                        {partnerCollisionLabel(p.identity.collisionSignals)}. Check the full domain before choosing this partner.
                      </p>
                    )}
                    <PartnerCatalogDetails title="Approved catalog" catalog={p.catalog} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <PartnerPagination next={found.data.nextCursor} cursors={cursors} set={setCursors} />
        </>
      )}
    </section>
  )
}
function ApplicationRow({ app, onOpen }: { app: PartnerApplication; onOpen: (address: string) => void }) {
  const next = onboardingSummary(app)
  return (
    <li>
      <button
        className={`${DOOR_CLASS} block w-full rounded-md px-1.5 py-2.5 text-left transition hover:bg-panel-2/60`}
        onClick={() => onOpen(app.environment + '/' + app.applicationId)}
      >
        <span className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-[13px] font-semibold text-ink">
            <bdi>{app.displayName}</bdi>
          </strong>
          <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${applicationStateBadgeClass(app.state)}`}>
            {applicationStates[app.state]}
          </span>
        </span>
        <span className="mt-0.5 block break-all font-mono text-[12px] font-normal text-ink-soft">{app.organizationUrl}</span>
        {next && <span className="mt-0.5 block text-[12px] font-normal text-ink-faint">Next · {next}</span>}
      </button>
    </li>
  )
}
/** Production applications an independent site operator can decide now. */
function ReviewQueue({ onOpen }: { onOpen: (address: string) => void }) {
  const [cursors, setCursors] = useState<string[]>([])
  const page = usePartnerApplications('production', cursors.at(-1), 'in_review')
  const items = page.data?.items.filter((a) => a.viewer?.canReview) ?? []
  return (
    <PartnerGroup title="Waiting for your review">
      <PartnerQueryStatus query={page} retry={refreshPartnerRegistry} />
      {page.data && page.status !== 'error' && (
        <>
          {items.length === 0 ? (
            <p className="text-[13px] text-ink-faint">{reviewQueueEmptyText(!!page.data.nextCursor)}</p>
          ) : (
            <ul className={LEDGER_LIST_CLASS}>
              {items.map((a) => (
                <ApplicationRow key={a.applicationId} app={a} onOpen={onOpen} />
              ))}
            </ul>
          )}
          <PartnerPagination cursors={cursors} set={setCursors} next={page.data.nextCursor} />
        </>
      )}
    </PartnerGroup>
  )
}
function Applications({ onOpen, onRegister }: { onOpen: (id: string) => void; onRegister: () => void }) {
  const [env, setEnv] = useState<PartnerEnvironment>('sandbox')
  const [cursors, setCursors] = useState<string[]>([])
  const page = usePartnerApplications(env, cursors.at(-1))
  return (
    <div className="space-y-4">
      {page.data?.canReview && <ReviewQueue onOpen={onOpen} />}
      {page.data && <PartnerCredits canIssue={page.data.canReview} />}
      <PartnerGroup title="Organization applications">
        <EnvironmentPicker
          value={env}
          onChange={(next) => {
            setEnv(next)
            setCursors([])
          }}
        />
        <PartnerQueryStatus query={page} retry={refreshPartnerRegistry} />
        {page.data && page.status !== 'error' && (
          <>
            {page.data.items.length === 0 ? (
              page.data.canManage && !cursors.length ? (
                <div className="space-y-2.5">
                  <p className="text-[13px] text-ink-soft">
                    {env === 'sandbox'
                      ? 'Your organization has no sandbox application yet. Start there to test your service before applying for production.'
                      : 'Your organization has no production application yet. Pass the sandbox checks, then apply from the sandbox application.'}
                  </p>
                  {env === 'sandbox' && (
                    <button className={PAGE_ACTION_BUTTON_CLASS} onClick={onRegister}>
                      Register partner
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-[13px] text-ink-faint">No applications in this environment.</p>
              )
            ) : (
              <ul className={LEDGER_LIST_CLASS}>
                {page.data.items.map((a) => (
                  <ApplicationRow key={a.applicationId} app={a} onOpen={onOpen} />
                ))}
              </ul>
            )}
            <PartnerPagination cursors={cursors} set={setCursors} next={page.data.nextCursor} />
          </>
        )}
      </PartnerGroup>
    </div>
  )
}
export default function TaskPartnersPage({
  subview,
  application,
  onOpen,
  onOpenSubview,
}: {
  subview: string | null
  application: string | null
  onOpen: (id: string) => void
  onOpenSubview: (id: string | null) => void
  onBack?: () => void
}) {
  const [env, id] = (application ?? '').split('/')
  if (id && (env === 'sandbox' || env === 'production'))
    return (
      <AtomicResourcePage>
        <PartnerApplicationDetail key={application} env={env} id={id} onOpen={onOpen} />
      </AtomicResourcePage>
    )
  const title =
    subview === 'register'
      ? 'Register partner'
      : subview === 'applications'
        ? 'Partner applications'
        : 'Task partners'
  return (
    <CompositeResourcePage section="task-partners" projectSections={false}>
      <ResourcePageHeader
        title={title}
        subtitle={
          subview ? undefined : 'Find organizations approved to attest work, check results, or hold rewards.'
        }
      />
      {subview === 'register' ? (
        <Registration onOpen={onOpen} />
      ) : subview === 'applications' ? (
        <Applications onOpen={onOpen} onRegister={() => onOpenSubview('register')} />
      ) : (
        <PartnerDirectory />
      )}
    </CompositeResourcePage>
  )
}
