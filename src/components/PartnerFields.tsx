import { CopyButton } from './CopyButton'
import { Spinner } from './Spinner'
import { STANDING_DOOR_CLASS } from '../lib/textDoor'
import { openAuthScreen } from '../controller/useAuthScreen'
import { useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { FORM_INPUT_CLASS } from '../lib/formInput'
import { SECONDARY_BUTTON_CLASS } from '../lib/button'
import { SECTION_BODY_CLASS } from '../lib/foldHeader'
import { LEDGER_RULE_CLASS } from '../lib/ledger'
import type { PartnerApplication, PartnerCapability, PartnerCatalog } from '../../contract/taskPartners'
import type { QueryState } from '../api/cache'

export const roleNames: Record<PartnerCapability, string> = {
  'model-provider': 'Model provider',
  custodian: 'Reward custodian',
  verifier: 'Acceptance verifier',
}
export const applicationStates: Record<PartnerApplication['state'], string> = {
  awaiting_proof: 'Proof required',
  sandbox_testing: 'Sandbox testing',
  in_review: 'In review',
  active: 'Active',
  rejected: 'Rejected',
  suspended: 'Suspended',
  revoked: 'Revoked',
}
export function applicationStateBadgeClass(state: PartnerApplication['state']): string {
  if (state === 'active') return 'border-ok/35 bg-ok-tint text-ok-text'
  if (state === 'awaiting_proof' || state === 'in_review') return 'border-warn/40 bg-warn-tint text-warn-text'
  if (state === 'rejected' || state === 'suspended' || state === 'revoked') {
    return 'border-danger/40 bg-danger-tint text-danger-text'
  }
  return 'border-line bg-panel-2 text-ink-soft'
}
export const environmentName = (env: string) => (env === 'sandbox' ? 'Sandbox' : 'Production')
export function PartnerField({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <label className="grid min-w-0 gap-1 text-[13px] text-ink">
      <span>{label}</span>
      <input {...props} className={FORM_INPUT_CLASS + ' w-full'} aria-describedby={hint ? id : undefined} />
      {hint && (
        <span id={id} className="text-[12px] text-ink-faint">
          {hint}
        </span>
      )}
    </label>
  )
}
export function PartnerSelect({
  label,
  value,
  onChange,
  children,
  required = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
  required?: boolean
}) {
  const labelId = useId()
  return (
    <label className="grid min-w-0 gap-1 text-[13px]">
      <span id={labelId}>{label}</span>
      <select
        aria-labelledby={labelId}
        className={FORM_INPUT_CLASS + ' w-full'}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </label>
  )
}
export function PartnerNotice({
  action,
}: {
  action: { pending: boolean; error: string; notice: string; signInRequired?: boolean }
}) {
  return (
    <>
      {action.error && (
        <p role="alert" className="break-words text-[13px] text-removed">
          {action.error}
        </p>
      )}
      {action.signInRequired && (
        <button
          type="button"
          className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
          onClick={() => openAuthScreen({ kind: 'signin' })}
        >
          Sign in again
        </button>
      )}
      <p role="status" className="text-[13px] text-ink-faint">
        {action.pending ? 'Working…' : action.notice}
      </p>
    </>
  )
}
export function PartnerQueryStatus({
  query,
  retry,
}: {
  query: Pick<QueryState<unknown>, 'status' | 'data' | 'error'>
  retry: () => void
}) {
  if (query.status === 'error')
    return (
      <div role="alert" className="space-y-2 rounded-xl border border-danger/35 bg-danger-tint/40 p-3.5 text-[13px] text-ink">
        <p>{query.error?.message ?? 'Could not load this information.'}</p>
        <div className="flex flex-wrap gap-2">
          {(query.error as { status?: number })?.status === 401 && (
            <button
              className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
              onClick={() => openAuthScreen({ kind: 'signin' })}
            >
              Sign in
            </button>
          )}
          <button className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`} onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    )
  if (!query.data)
    return (
      <p role="status" className="inline-flex items-center gap-2 py-2 text-[13px] text-ink-faint">
        <Spinner size={13} />
        Loading…
      </p>
    )
  return null
}
export function PartnerGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 min-w-0 first:mt-0">
      <h2 className={`mb-3 pb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-soft ${LEDGER_RULE_CLASS}`}>
        {title}
      </h2>
      <div className={`${SECTION_BODY_CLASS} space-y-3`}>{children}</div>
    </section>
  )
}
export function CopyPartnerValue({ label, value }: { label: string; value: string }) {
  const id = useId()
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={id} className="text-[13px]">
        {label}
      </label>
      <textarea id={id} className={FORM_INPUT_CLASS + ' w-full font-mono'} rows={2} value={value} readOnly />
      <CopyButton text={value} label={'Copy ' + label} />
    </div>
  )
}

export function PartnerPagination({
  next,
  cursors,
  set,
}: {
  next?: string | null
  cursors: string[]
  set: (c: string[]) => void
}) {
  if (!next && !cursors.length) return null
  return (
    <nav aria-label="Results pages" className="flex gap-2">
      {cursors.length > 0 && (
        <button
          className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
          onClick={() => set(cursors.slice(0, -1))}
        >
          Previous page
        </button>
      )}
      {next && (
        <button
          className={`${SECONDARY_BUTTON_CLASS} min-h-8 px-3 py-1 text-[13px]`}
          onClick={() => set([...cursors, next])}
        >
          Next page
        </button>
      )}
    </nav>
  )
}

export function PartnerProfileName({
  name,
  domain,
  path,
  origin,
}: {
  name: string
  domain: string
  path: string
  origin?: string | null
}) {
  if (!origin)
    return (
      <strong>
        <bdi>{name}</bdi>
      </strong>
    )
  return (
    <a
      className={STANDING_DOOR_CLASS + ' font-semibold text-accent-strong'}
      href={new URL(path, origin).href}
      aria-label={name + ' · ' + domain}
      target="_blank"
      rel="noopener noreferrer"
    >
      <bdi>{name}</bdi>
    </a>
  )
}

export function PartnerCatalogDetails({ catalog, title }: { catalog: PartnerCatalog; title: string }) {
  return (
    <details className="mt-2 text-[13px]">
      <summary className="cursor-pointer">{title}</summary>
      <dl className="mt-2 space-y-2">
        {catalog.models.length > 0 && (
          <div>
            <dt className="font-semibold">Attested models</dt>
            {catalog.models.map((entry) => (
              <dd key={entry.model} className="break-words">
                {entry.model}{entry.efforts.length > 0 && ' · ' + entry.efforts.join(', ')}
              </dd>
            ))}
          </div>
        )}
        {catalog.assets.length > 0 && (
          <div>
            <dt className="font-semibold">Reward assets</dt>
            {catalog.assets.map((entry) => (
              <dd key={JSON.stringify([entry.assetId, entry.unit])} className="break-words">
                {entry.assetId} · {entry.unit}
              </dd>
            ))}
          </div>
        )}
        {catalog.rules.length > 0 && (
          <div>
            <dt className="font-semibold">Executable rules</dt>
            {catalog.rules.map((entry) => (
              <dd key={JSON.stringify([entry.ruleId, entry.version])} className="break-words">
                {entry.ruleId} · version {entry.version}
                <span className="block break-all font-mono text-[12px] text-ink-faint">SHA-256 · {entry.digest}</span>
              </dd>
            ))}
          </div>
        )}
      </dl>
    </details>
  )
}
