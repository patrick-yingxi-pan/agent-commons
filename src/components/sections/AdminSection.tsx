import { lazy, Suspense, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { SECTION_META } from '../../lib/sections'
import { SECTION_BODY_CLASS } from '../../lib/foldHeader'
import { DeferredLoadBoundary } from '../DeferredLoadBoundary.tsx'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { identityTitleProps } from '../../lib/identityTitle'
import { DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { LEDGER_ROW_CLASS, QUIET_CARD_CLASS } from '../../lib/ledger'
import { DANGER_BUTTON_CLASS } from '../../lib/button'
import { BackButton } from '../BackButton'
import { AtomicResourcePage, CompositeResourcePage, ResourcePageEmpty as PageEmpty, ResourcePageHeader as PageHeader, ResourcePageList as CardList, ResourcePageSection as FoldSection } from '../ResourcePage'
import type { NavLocation } from '../../lib/nav'
import { relativeTime } from '../../lib/relativeTime'
import { useMe, useAdminUsers, useAdminTenants, useAdminInvites, useAdminTokens, useAdminAudit, useAdminOps } from '../../api/hooks.ts'
import { invalidate } from '../../api/cache.ts'
import { keys } from '../../api/keys.ts'
import { adminActionResourceId, enqueueAdminAction, heldAdminAction, useAdminActionStatus, type AdminActionTarget } from '../../controller/adminActionMutations.ts'
import { AUDIT_CHANNEL_LABEL, type AuditEntry, type AdminInviteRow, type AdminTenantRow, type AdminUserRow } from '../../../contract/index.ts'
import { useRelations } from '../../controller/useRelations'

const AuditContingencyMatrix = lazy(() =>
  import('../ResourceVisuals.tsx').then((m) => ({ default: m.AuditContingencyMatrix })),
)

const { MetricTile, Empty } = {
  MetricTile: ({ children }: { children: ReactNode }) => <div className={`${QUIET_CARD_CLASS} p-3`}>{children}</div>,
  Empty: ({ children }: { children: ReactNode }) => <div className="py-1.5 text-[13px] text-ink-faint">{children}</div>,
}

/** The detective audit trail (docs/agent-commons.md, D15/OQ7) — a read-only watch over
 *  cross-user effects (proxy / Project effect / commissioned host invoke), newest first,
 *  recording denied attempts as well as fulfilled ones. Refreshes live on `audit.entry`.
 *  The honest framing: a detective *backstop*, not the wall — attenuation (D12) is the wall. */
/* ─────────────── The maintainer console (the `admin` section) ─────────────── */

/** The instance-operator console (contract/admin.ts) — five surfaces over the
 *  maintainer-walled `/admin/*` reads, plus the account DETAIL page
 *  (`/admin/users/:id`, FWD-7 v1.1 — a canonical, addressable page like every
 *  detail, ADAPT-15). Rendered without the grant (a pasted URL — the rail
 *  hides the row) it degrades to an explanatory empty state; the server's 404
 *  wall keeps the data unreachable regardless. */
function AdminSection({
  subview,
  adminUserId = null,
  subtitle,
  onBack,
  backTo,
}: {
  subview: string
  /** The open account detail (null = the console's panels) — the controlled
   *  focus id, set by the controller however the page was reached. */
  adminUserId?: string | null
  subtitle?: string
  onBack: () => void
  backTo: NavLocation | null
}) {
  const granted = useMe().data?.instanceAdmin === true
  const meta = SECTION_META.admin
  // The detail page — a STALE id (a bookmark to a since-gone account) degrades
  // to the panels once the list has loaded and cannot resolve it (the
  // ContextsSection idiom); while the list is still loading, the detail shows
  // its own loading state rather than flashing the list.
  const usersQ = useAdminUsers(granted)
  const openDetail = granted && adminUserId && !(usersQ.data && !usersQ.data.some((u) => u.user.id === adminUserId))
  if (openDetail) return <AdminUserDetail userId={adminUserId} onBack={onBack} backTo={backTo} />
  const surfaceTitle =
    subview === 'orgs'
      ? 'Organizations'
      : subview === 'credentials'
        ? 'Credentials'
        : subview === 'audit'
          ? 'Audit'
          : subview === 'ops'
            ? 'Ops'
            : 'Accounts'
  return (
    <CompositeResourcePage section="admin">
      <PageHeader title={`${meta.label} · ${surfaceTitle}`} subtitle={subtitle} />
      {!granted ? (
        <PageEmpty>
          This console is for instance maintainers. Sign in as an account on the server’s
          MAINTAINERS allowlist to use it.
        </PageEmpty>
      ) : (
        subview === 'ops' ? (
          <AdminOpsPanel />
        ) : (
          <div className={SECTION_BODY_CLASS}>
            {subview === 'orgs' ? (
              <AdminOrgsPanel />
            ) : subview === 'credentials' ? (
              <AdminCredentialsPanel />
            ) : subview === 'audit' ? (
              <AdminAuditPanel />
            ) : (
              <AdminAccountsPanel />
            )}
          </div>
        )
      )}
    </CompositeResourcePage>
  )
}

/** An account's own page in the maintainer console (FWD-7 v1.1): the full
 *  identity facts, its namespace and org seats, ITS bearer-token registry
 *  (revocable per row), and the deactivate act — everything the list rows
 *  abbreviate. Reads the same two list hooks the panels read (the registry
 *  has one home; no per-entity endpoint needed). */
function AdminUserDetail({ userId, onBack, backTo }: { userId: string; onBack: () => void; backTo: NavLocation | null }) {
  const usersQ = useAdminUsers(true)
  const row = usersQ.data?.find((u) => u.user.id === userId)
  const tokens = (useAdminTokens(true).data ?? []).filter((t) => t.userId === userId)
  return (
    <AtomicResourcePage>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-1">
          {/* Back follows real history (ADAPT-18); the structural fallback is
              the console's Accounts list. */}
          <BackButton
            to={backTo ?? { kind: 'section', section: 'admin', projectId: null, scheduleId: null }}
            onBack={onBack}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 {...identityTitleProps(row ? row.user.name : 'Account')} className={`${PAGE_TITLE_CLASS} truncate`}>{row ? row.user.name : 'Account'}</h1>
              {row?.seeded && <AdminBadge>Seeded</AdminBadge>}
              {row?.deactivated && <AdminBadge tone="danger">Deactivated</AdminBadge>}
            </div>
            <p className="mt-1 text-[13px] text-ink-soft">
              {row?.user.email ?? 'no credential'} · <span className="font-mono text-[12px]">{userId}</span>
            </p>
          </div>
        </div>
      </header>
      {!row ? (
        <PageEmpty>{usersQ.error ? 'The account read failed — are you still on the maintainer allowlist?' : 'Loading account…'}</PageEmpty>
      ) : (
        <div>
          <FoldSection
            title="Namespace"
            summary={row.homeTenant ? `${row.homeTenant.name} · ${row.homeTenant.kind}` : 'No home namespace'}
          >
            <CardList>
              {row.homeTenant ? (
                <div className={`${LEDGER_ROW_CLASS} items-center`}>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{row.homeTenant.name}</span>
                  <AdminBadge>{row.homeTenant.kind}</AdminBadge>
                  <span className="shrink-0 font-mono text-[11px] text-ink-faint">{row.homeTenant.id}</span>
                </div>
              ) : (
                <p className={`${LEDGER_ROW_CLASS} text-[13px] text-ink-faint`}>No home namespace (a dangling membership).</p>
              )}
            </CardList>
          </FoldSection>
          <FoldSection
            title="Organization seats"
            summary={`${row.orgSeats.length} seat${row.orgSeats.length === 1 ? '' : 's'}`}
          >
            {row.orgSeats.length === 0 ? (
              <Empty>No org seats beyond the home namespace.</Empty>
            ) : (
              <CardList>
                {row.orgSeats.map((s) => (
                  <div key={s.tenant.id} className="flex items-center gap-2.5 py-2.5">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{s.tenant.name}</span>
                    <AdminBadge>{s.role}</AdminBadge>
                    <span className="shrink-0 font-mono text-[11px] text-ink-faint">{s.tenant.id}</span>
                  </div>
                ))}
              </CardList>
            )}
          </FoldSection>
          <FoldSection
            title="Bearer tokens"
            summary={`${tokens.length} token${tokens.length === 1 ? '' : 's'}`}
          >
            {tokens.length === 0 ? (
              <Empty>No bearer tokens on this account.</Empty>
            ) : (
              <CardList>
                {tokens.map((t) => (
                  <div key={t.id} data-admin-token-id={t.id} className="flex items-center gap-2.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-ink">{t.label ?? 'Unlabeled token'}</div>
                      <div className="truncate text-[11px] text-ink-faint">
                        minted {relativeTime(t.createdAt)} · <span className="font-mono">{t.id}</span>
                      </div>
                    </div>
                    <AdminConfirmAction
                      label="Revoke"
                      confirmLabel="Revoke token"
                      pendingLabel="Revoking…"
                      action={{ kind: 'revoke-token', userId, tokenId: t.id }}
                    />
                  </div>
                ))}
              </CardList>
            )}
          </FoldSection>
          {!row.seeded && !row.deactivated && (
            <FoldSection title="Danger zone" summary="Deactivate this account" defaultFolded>
              <div className="flex items-center gap-2.5 py-2.5">
                <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-ink-soft">
                  Deactivating disables sign-in and revokes every bearer token. No data is deleted.
                </p>
                <AdminConfirmAction
                  label="Deactivate"
                  confirmLabel="Deactivate account"
                  pendingLabel="Deactivating…"
                  action={{ kind: 'deactivate-user', userId }}
                />
              </div>
            </FoldSection>
          )}
        </div>
      )}
    </AtomicResourcePage>
  )
}

/** The two-step inline confirm every destructive console act wears (the
 *  Composer chip-remove shape): first click arms, Cancel disarms — no new
 *  dialog primitive for a transient act. */
function AdminConfirmAction({
  label,
  confirmLabel,
  pendingLabel,
  action,
}: {
  label: string
  confirmLabel: string
  pendingLabel: string
  action: AdminActionTarget
}) {
  const me = useMe().data
  const mutation = useAdminActionStatus()
  const held = heldAdminAction(action)
  const resourceId = adminActionResourceId(action)
  const active = mutation.activeResourceId === resourceId
  const failed = active && mutation.error !== null
  const phase = held ? (!active ? 'queued' : failed ? 'failed' : 'pending') : undefined
  const [armed, setArmed] = useState(false)
  if (held) {
    return (
      <button
        type="button"
        data-admin-action={phase}
        data-admin-action-resource={resourceId}
        disabled
        aria-busy={active && !failed || undefined}
        title={failed ? 'Use Retry or Dismiss in the recovery banner' : undefined}
        className={`${DANGER_BUTTON_CLASS} shrink-0 px-2 py-0.5 text-[11px] disabled:opacity-55`}
      >
        {!active ? `${label} queued` : failed ? 'Waiting for Retry' : pendingLabel}
      </button>
    )
  }
  if (!armed) {
    return (
      <button
        type="button"
        data-admin-action-resource={resourceId}
        onClick={() => setArmed(true)}
        disabled={!me}
        className="shrink-0 rounded-md border border-line px-2 py-0.5 text-[11px] font-medium text-ink-soft transition hover:border-removed hover:text-removed"
      >
        {label}
      </button>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        data-admin-action-resource={resourceId}
        onClick={() => {
          setArmed(false)
          if (me) void enqueueAdminAction({ ...action, tenantId: me.tenant.id })
        }}
        disabled={!me}
        className={`${DANGER_BUTTON_CLASS} px-2 py-0.5 text-[11px]`}
      >
        {confirmLabel}
      </button>
      <button
        type="button"
        onClick={() => setArmed(false)}
        className="rounded-md px-1.5 py-0.5 text-[11px] text-ink-faint transition hover:text-ink"
      >
        Cancel
      </button>
    </span>
  )
}

/** A small badge for account/tenant facts (seeded / deactivated / kind). */
function AdminBadge({ tone = 'neutral', children }: { tone?: 'neutral' | 'danger'; children: ReactNode }) {
  return (
    <span
      className={`shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium uppercase tracking-wide ${
        tone === 'danger' ? 'bg-removed/10 text-removed' : 'bg-ink/5 text-ink-soft'
      }`}
    >
      {children}
    </span>
  )
}

/** Accounts — every user + namespace on the instance, with the one v1 user
 *  mutation (deactivate, refused on seeded rows server-side). */
function AdminAccountsPanel() {
  const usersQ = useAdminUsers(true)
  const users = usersQ.data ?? []
  const tenants = useAdminTenants(true).data ?? []
  // The row door — through the pane bridge (ADAPT-17/18), so the detail opens
  // IN this pane with back history, exactly like every other section's rows.
  const rel = useRelations()
  return (
    <div className="space-y-5">
      {users.length === 0 ? (
        <Empty>{usersQ.error ? 'The accounts read failed — are you still on the maintainer allowlist?' : 'Loading accounts…'}</Empty>
      ) : (
        <CardList>
          {users.map((u) => (
            <AdminUserRowView key={u.user.id} row={u} onOpen={() => rel.navigate('admin', u.user.id)} />
          ))}
        </CardList>
      )}
      <div>
        <h2 className="mb-2 text-[13px] font-semibold text-ink">Tenants</h2>
        <CardList>
          {tenants.map((t) => (
            <AdminTenantRowView key={t.tenant.id} row={t} users={users} />
          ))}
        </CardList>
      </div>
    </div>
  )
}

function AdminUserRowView({ row, onOpen }: { row: AdminUserRow; onOpen: () => void }) {
  return (
    // The whole row opens the account (UI-17); the chevron that used to be a
    // second button to the same place is now the drill-in HINT it always read as.
    <div
      onClick={cardDoor.cardDoorClick(onOpen)}
      className={`${LEDGER_ROW_CLASS} items-center ${cardDoor.ROW_DOOR_CLASS}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {/* Title-as-door (the titles-are-doors rule): the name opens the
              account's own page; the row's acts live there now. */}
          <button onClick={onOpen} className={`min-w-0 truncate text-left text-[13px] text-ink ${DOOR_CLASS}`}>
            {row.user.name}
          </button>
          {row.seeded && <AdminBadge>Seeded</AdminBadge>}
          {row.deactivated && <AdminBadge tone="danger">Deactivated</AdminBadge>}
        </div>
        <div className="truncate text-[11px] text-ink-faint">
          {row.user.email ?? 'no credential'}
          {row.homeTenant ? ` · ${row.homeTenant.name}` : ''}
          {row.orgSeats.length > 0
            ? ` · ${row.orgSeats.map((s) => `${s.tenant.name} (${s.role})`).join(', ')}`
            : ''}
        </div>
      </div>
      <span className="shrink-0 text-[11px] text-ink-faint">
        {row.tokenCount} {row.tokenCount === 1 ? 'token' : 'tokens'}
      </span>
      {/* Static, not HOVER_CUE: the chevron is a drill-in hint, not a second
          destination. It still yields its width below `sm`. */}
      <ChevronRight size={14} className="shrink-0 text-ink-faint max-sm:hidden" />
    </div>
  )
}

/** A tenant row that EXPANDS in place to its member roster (a disclosure, not
 *  a page — the roster is derived from the same live users read). */
function AdminTenantRowView({ row, users }: { row: AdminTenantRow; users: AdminUserRow[] }) {
  const [open, setOpen] = useState(false)
  const members = users
    .flatMap((u) => [
      ...(u.homeTenant?.id === row.tenant.id ? [{ user: u.user, role: 'namespace owner' }] : []),
      ...u.orgSeats.filter((s) => s.tenant.id === row.tenant.id).map((s) => ({ user: u.user, role: s.role as string })),
    ])
  return (
    <div className="py-2.5">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center justify-between gap-x-2.5 gap-y-1 text-left">
        <span className="flex min-w-[8rem] flex-1 items-center gap-2">
          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-ink-faint">
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <span className="min-w-0 truncate text-[13px] text-ink">{row.tenant.name}</span>
        </span>
        {/* An org-KIND tenant can still be one person's namespace (Acme);
            the shared-org badge follows the `namespace` fact, not `kind`. */}
        <span className="flex shrink-0 items-center gap-1.5 pl-6 @sm:pl-0">
          <AdminBadge>{row.namespace ? 'namespace' : 'organization'}</AdminBadge>
          {row.seeded && <AdminBadge>Seeded</AdminBadge>}
          <span className="shrink-0 text-[11px] text-ink-faint">
            {row.members} {row.members === 1 ? 'member' : 'members'}
          </span>
        </span>
      </button>
      {open && (
        <div className="mt-1.5 space-y-1 pl-6">
          <div className="font-mono text-[11px] text-ink-faint">{row.tenant.id}</div>
          {members.length === 0 ? (
            <div className="text-[11px] text-ink-faint">No resolvable members (a legacy snapshot echo).</div>
          ) : (
            members.map((m, i) => (
              <div key={`${m.user.id}-${i}`} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{m.user.name}</span>
                <AdminBadge>{m.role}</AdminBadge>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

/** Organizations — orgs across the instance + the invite ledger (revoke on
 *  pending rows; the org-owner face stays `DELETE /orgs/:id/invites/:iid`). */
function AdminOrgsPanel() {
  const tenants = useAdminTenants(true).data ?? []
  const users = useAdminUsers(true).data ?? []
  const invites = useAdminInvites(true).data ?? []
  // TRUE orgs only: an org-kind tenant that is somebody's namespace (the Acme
  // seed world) is not an organization — the `namespace` fact discriminates —
  // and a seatless legacy tenant (a pre-collapse snapshot echo) has no roster
  // to show.
  const orgs = tenants.filter((t) => t.tenant.kind === 'org' && !t.namespace && t.members > 0)
  const membersOf = (orgId: string) =>
    users.flatMap((u) => u.orgSeats.filter((s) => s.tenant.id === orgId).map((s) => ({ user: u.user, role: s.role })))
  return (
    <div className="space-y-5">
      {orgs.length === 0 ? (
        <Empty>No organizations founded yet.</Empty>
      ) : (
        orgs.map((o) => (
          <div key={o.tenant.id}>
            <h2 className="mb-2 text-[13px] font-semibold text-ink">{o.tenant.name}</h2>
            <CardList>
              {membersOf(o.tenant.id).map((m) => (
                <div key={m.user.id} className="flex items-center gap-2.5 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{m.user.name}</span>
                  <AdminBadge>{m.role}</AdminBadge>
                </div>
              ))}
            </CardList>
          </div>
        ))
      )}
      <div>
        <h2 className="mb-2 text-[13px] font-semibold text-ink">Invitations</h2>
        {invites.length === 0 ? (
          <Empty>No invitations yet.</Empty>
        ) : (
          <CardList>
            {invites.map((i) => (
              <AdminInviteRowView key={i.id} row={i} />
            ))}
          </CardList>
        )}
      </div>
    </div>
  )
}

function AdminInviteRowView({ row }: { row: AdminInviteRow }) {
  return (
    <div data-admin-invite-id={row.id} className="flex items-center gap-2.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-ink">
          {row.email} <span className="text-ink-faint">→ {row.orgName}</span>
        </div>
        <div className="text-[11px] text-ink-faint">
          invited by {row.invitedBy} · {relativeTime(row.at)}
        </div>
      </div>
      <AdminBadge tone={row.status === 'revoked' ? 'danger' : 'neutral'}>{row.status}</AdminBadge>
      {row.status === 'invited' && (
        <AdminConfirmAction
          label="Revoke"
          confirmLabel="Revoke invite"
          pendingLabel="Revoking…"
          action={{ kind: 'revoke-invite', inviteId: row.id }}
        />
      )}
    </div>
  )
}

/** Credentials — every user's bearer-token registry rows (metadata only), with
 *  instance-side revocation. Peer + provider secrets keep their own surfaces. */
function AdminCredentialsPanel() {
  const tokens = useAdminTokens(true).data ?? []
  return (
    <div className="space-y-3">
      <p className="text-[12px] leading-relaxed text-ink-soft">
        Minted bearer tokens across every account — <span className="font-medium text-ink">metadata only</span>
        {' '}(the value is shown once, at mint). Revoking a row kills the credential immediately. A2A peer
        credentials and relay rendezvous secrets are administered on their own surfaces (Agents and Models).
      </p>
      {tokens.length === 0 ? (
        <Empty>No bearer tokens minted on this instance.</Empty>
      ) : (
        <CardList>
          {tokens.map((t) => (
            <div key={`${t.userId}:${t.id}`} data-admin-token-id={t.id} className="flex items-center gap-2.5 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-ink">{t.label ?? 'Unlabeled token'}</div>
                <div className="truncate text-[11px] text-ink-faint">
                  {t.userName} · minted {relativeTime(t.createdAt)}
                </div>
              </div>
              <AdminConfirmAction
                label="Revoke"
                confirmLabel="Revoke token"
                pendingLabel="Revoking…"
                action={{ kind: 'revoke-token', userId: t.userId, tokenId: t.id }}
              />
            </div>
          ))}
        </CardList>
      )}
    </div>
  )
}

/** Audit — the instance-wide (unscoped) read of the detective trail; the same
 *  row primitive as the Agents hub's tenant-scoped surface, plus the tenant. */
function AdminAuditPanel() {
  const entries = useAdminAudit(true).data ?? []
  const [selectedCell, setSelectedCell] = useState<{ channel?: AuditEntry['channel']; outcome?: AuditEntry['outcome'] } | null>(null)
  const filtered = entries.filter(
    (e) =>
      (!selectedCell?.channel || e.channel === selectedCell.channel) &&
      (!selectedCell?.outcome || e.outcome === selectedCell.outcome),
  )
  return (
    <div className="space-y-3">
      <p className="text-[12px] leading-relaxed text-ink-soft">
        The detective audit trail across <span className="font-medium text-ink">every tenant</span> — the
        instance-wide view of the same ledger each tenant reads scoped on the Agents hub’s Audit surface.
      </p>
      <DeferredLoadBoundary fallback={null}>
        <Suspense fallback={null}>
          <AuditContingencyMatrix entries={entries} selectedCell={selectedCell} onSelectCell={setSelectedCell} />
        </Suspense>
      </DeferredLoadBoundary>
      {entries.length === 0 ? (
        <Empty>No cross-user effects recorded yet.</Empty>
      ) : filtered.length === 0 ? (
        <Empty>No audit entries match the selected channel and outcome.</Empty>
      ) : (
        <CardList>
          {filtered.map((e) => (
            <AdminAuditRowView key={e.id} entry={e} />
          ))}
        </CardList>
      )}
    </div>
  )
}

function AuditEntryRow({ entry, actor }: { entry: AuditEntry; actor?: string }) {
  const dotTone =
    entry.outcome === 'denied' || entry.outcome === 'failed'
      ? 'bg-removed'
      : entry.outcome === 'uncertain'
        ? 'bg-warn'
        : 'bg-ok'
  const textTone =
    entry.outcome === 'denied' || entry.outcome === 'failed'
      ? 'text-removed'
      : entry.outcome === 'uncertain'
        ? 'text-warn-text'
        : 'text-ok-text'
  return (
    <div className="flex items-center gap-2.5 py-2.5">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-ink-soft">
            {AUDIT_CHANNEL_LABEL[entry.channel]}
          </span>
          <span className={`shrink-0 text-[11px] font-medium ${textTone}`}>
            {entry.outcome}
          </span>
          <span className="truncate text-[13px] text-ink">
            {entry.capability} on <span className="font-medium">{entry.target}</span>
          </span>
        </div>
        {actor && <div className="text-[11px] text-ink-faint">by {actor}</div>}
      </div>
      <span className="shrink-0 text-[11px] text-ink-faint">{relativeTime(entry.at)}</span>
    </div>
  )
}

/** An audit row that EXPANDS in place to the entry's full record — the ids and
 *  exact timestamp the one-line summary abbreviates (a transient disclosure;
 *  an audit entry is a moment, not a lifecycle — no page, no URL). */
function AdminAuditRowView({ entry }: { entry: AuditEntry }) {
  const [open, setOpen] = useState(false)
  const facts: [string, string][] = [
    ['Entry id', entry.id],
    ['Channel', AUDIT_CHANNEL_LABEL[entry.channel]],
    ['Outcome', entry.outcome],
    ['Capability', entry.capability],
    ['Target', entry.target],
    ...(entry.actorAgentId ? ([['Acting agent', entry.actorAgentId]] as [string, string][]) : []),
    ...(entry.commissionId ? ([['Commission', entry.commissionId]] as [string, string][]) : []),
    ['Tenant', entry.tenantId],
    ['At', new Date(entry.at).toLocaleString()],
  ]
  return (
    // The divider list rhythm lives here; AuditEntryRow remains the semantic
    // content while this wrapper owns disclosure and its hit target.
    <div className="py-2.5">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-1 text-left">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-ink-faint">
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <div className="min-w-0 flex-1">
          <AuditEntryRow entry={entry} actor={`${entry.actorAgentId ?? entry.commissionId ?? 'a Contributor'} · ${entry.tenantId}`} />
        </div>
      </button>
      {open && (
        <div className="mb-2 ml-5 space-y-0.5 rounded-lg bg-panel-2 px-3 py-2">
          {facts.map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-2">
              <span className="w-24 shrink-0 text-[11px] text-ink-faint">{k}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink">{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Ops — the health face as stat tiles, from the same derivation `/metrics`
 *  renders (`GET /admin/ops`). Refresh re-reads on demand (no admin SSE, v1). */
function AdminOpsPanel() {
  const opsQ = useAdminOps(true)
  const ops = opsQ.data
  if (!ops) {
    return (
      <Empty>
        {opsQ.error ? 'The ops read failed — are you still on the maintainer allowlist?' : 'Loading the ops snapshot…'}
      </Empty>
    )
  }
  const uptime =
    ops.uptimeSeconds >= 3600
      ? `${Math.floor(ops.uptimeSeconds / 3600)}h ${Math.floor((ops.uptimeSeconds % 3600) / 60)}m`
      : ops.uptimeSeconds >= 60
        ? `${Math.floor(ops.uptimeSeconds / 60)}m ${Math.floor(ops.uptimeSeconds % 60)}s`
        : `${Math.floor(ops.uptimeSeconds)}s`
  const counts = (rec: Record<string, number>) =>
    Object.entries(rec)
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ') || 'none'
  const tiles: { label: string; value: string }[] = [
    { label: 'Status', value: ops.draining ? 'Draining' : 'Serving' },
    { label: 'Backend', value: ops.backend },
    { label: 'Uptime', value: uptime },
    { label: 'Store epoch', value: String(ops.epoch) },
    { label: 'Bridges', value: counts(ops.bridgesByStatus) },
    { label: 'Dispatch runs', value: counts(ops.dispatchByStatus) },
    { label: 'Model turns', value: counts(ops.turnsByOutcome) },
    { label: 'Requests', value: counts(ops.requestsByMethod) },
  ]
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          onClick={() => invalidate(keys.adminOps)}
          className="rounded-md border border-line px-2 py-0.5 text-[11px] font-medium text-ink-soft transition hover:border-accent hover:text-ink"
        >
          Refresh
        </button>
      </div>
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
        {tiles.map((t) => (
          <MetricTile key={t.label}>
            <div className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">{t.label}</div>
            <div className="mt-1 text-[13px] font-medium text-ink">{t.value}</div>
          </MetricTile>
        ))}
      </div>
    </div>
  )
}

export { AdminSection }
