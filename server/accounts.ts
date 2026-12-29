/** ── The account registry (multi-account P7 — real, persisted accounts) ──────
 *  Users, tenants (workspaces), and memberships as STORE-OWNED entities, replacing
 *  the seeded constants that used to live in server/identity.ts. The seeds are
 *  still here — loaded on first boot and marked `seeded`, so every existing flow
 *  (the demo, the dev switcher, the co-authoring E2E's header identities) works
 *  unchanged — but around them real accounts can now be CREATED (onboarding),
 *  hold a credential (scrypt — node:crypto, no new dependency), and persist
 *  across restarts (additive slices in server/persistence/format.ts).
 *
 *  A LEAF module (contract + node:crypto only — like data/providers.ts), so the
 *  persistence format can import its types without a cycle.
 *
 *  Credential posture: scrypt with a per-user random salt, constant-time compare.
 *  The hash never leaves this module (listing/identity faces carry no credential
 *  fields); `/v1/identities` lists SEEDED rows only — real accounts are never
 *  enumerable. In a real deployment an IdP replaces the credential entirely; the
 *  registry (users/tenants/memberships) is what carries over. */
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import type {
  AdminInviteRow,
  AdminTenantRow,
  AdminTokenRow,
  AdminUserRow,
  ApiToken,
  Capabilities,
  Identity,
  MyInvite,
  MyInviteReceipt,
  MyOrg,
  OrgInviteRow,
  OrgMemberRow,
  Tenant,
  TenantRole,
  User,
} from '../contract/index.ts'

type Backend = Capabilities['backend']

/** A stored user — the contract `User` plus the server-only credential. */
export interface AccountUser extends User {
  /** hex scrypt(password, salt); absent on seeded/credential-less users. */
  passwordHash?: string
  /** hex per-user random salt. */
  passwordSalt?: string
  /** Seeded rows power the dev switcher directory and are never listed to
   *  onboarded users as switch targets — nor deletable. */
  seeded?: boolean
  /** Sign-in disabled by a maintainer (`POST /admin/users/:id/deactivate`):
   *  credential stripped, tokens revoked. The lockout itself is the existing
   *  stale-credential fall-through (`identityFor` answers null), not a new
   *  enforcement path. */
  deactivated?: boolean
}

export interface AccountTenant extends Tenant {
  seeded?: boolean
}

/** FWD-5 Phase 2 collapsed this to one row per user; FWD-6 (orgs) re-opened it
 *  under a refined invariant: every user holds exactly ONE **home** membership —
 *  their namespace (`home: true`, what `homeOf` resolves and sign-in lands in) —
 *  plus any number of ORG seats (O-D2). `rehydrate` enforces the shape: one home
 *  per user, and an org seat never lands in a tenant that is somebody's
 *  namespace (that wall is what keeps a pre-collapse snapshot's echo — Grace's
 *  old Acme seat — from resurrecting workspace multiplicity). */
export interface Membership {
  userId: string
  tenantId: string
  role: TenantRole
  /** True on the user's NAMESPACE membership (exactly one per user). Absent on
   *  org seats — and on pre-FWD-6 persisted rows, where "the user's first row"
   *  is the legacy home rule `rehydrate` normalizes from. */
  home?: boolean
  seeded?: boolean
}

/** An org invitation as STORED (FWD-6 O-D3) — the wire row plus its org. The
 *  registry keys nothing by account existence: the email is matched lazily at
 *  read/accept time, so inviting an address reveals nothing about it. */
export interface StoredOrgInvite extends OrgInviteRow {
  orgId: string
}

export type OrgInviteIssueResult =
  | { kind: 'represented'; invite: StoredOrgInvite; changed: boolean }
  | { kind: 'duplicate' }
  | { kind: 'capped' }
  | { kind: 'invalid' }

export type OrgInviteRevokeResult =
  | { kind: 'revoked'; invite: OrgInviteRow; changed: boolean }
  | { kind: 'closed' }
  | undefined

export type AccountCreationRecovery =
  | { kind: 'absent' }
  | { kind: 'duplicate' }
  | { kind: 'represented'; user: AccountUser; tenant: AccountTenant }
  | { kind: 'conflict' }

/** Durable acknowledgement record for one keyed access-token mint. The raw
 * idempotency key and bearer value never enter storage: a fixed-size digest
 * locates the ceremony, while the token can be reconstructed from the row's
 * stable id/creation time and the server signing secret. */
export interface StoredApiTokenMintReceipt {
  keyDigest: string
  tokenId: string
  label?: string
  createdAt: number
  state: 'active' | 'cancelled'
}

/** Bounds: an org's PENDING invites are capped (a queue, not a spam cannon);
 *  resolved rows are kept for the member panel's history but bounded too. */
const MAX_PENDING_ORG_INVITES = 20
const MAX_ORG_INVITE_ROWS = 100

/** Bearer-token registry rows per user (machine sign-ins repeat; bounded like
 *  every standing store). At the cap the oldest row is evicted = revoked. */
const API_TOKEN_CAP = 32
/** Cancelled mint receipts prevent a late/retried request from recreating a
 * credential the user explicitly made safe. Active receipts are retained for
 * as long as their registry row; only cancelled history competes for this cap. */
const CANCELLED_API_TOKEN_MINT_RECEIPT_CAP = 128

function apiTokenMintKeyDigest(userId: string, idempotencyKey: string): string {
  return createHash('sha256')
    .update(`api-token-mint:v1\0${userId}\0${idempotencyKey}`)
    .digest('hex')
}

const SCRYPT_LEN = 64
/** Burned on unknown-email logins so failure timing is uniform (see verifyPassword). */
const DUMMY_SALT = 'a'.repeat(32)

function hashPassword(password: string, saltHex: string): string {
  return scryptSync(password, Buffer.from(saltHex, 'hex'), SCRYPT_LEN).toString('hex')
}

/** Credential-less `user-local` (`'You'`, `tenant-personal`) exists only for the
 *  ungated local desktop/mock sidecar (`via: 'default'`). Hosted web deployments
 *  (`BACKEND=remote`) and auth-gated boots must never expose it in Maintain · Accounts. */
function hideLocalPlaceholder(): boolean {
  return process.env.BACKEND === 'remote' || process.env.AUTH_GATE === 'require'
}

export class AccountRegistry {
  readonly users = new Map<string, AccountUser>()
  readonly tenants = new Map<string, AccountTenant>()
  memberships: Membership[] = []
  orgInvites: StoredOrgInvite[] = []
  /** Minted bearer-token registry rows, keyed by userId (credential plane, so
   *  it lives with the accounts). The registry is the REVOCATION AUTHORITY: a
   *  jti-carrying token resolves only while its row exists (identity.ts checks
   *  on every request), so deleting a row kills the credential immediately —
   *  no blocklist, no TTL wait. Metadata only; the token value is never stored. */
  apiTokens = new Map<string, ApiToken[]>()
  /** Keyed mint receipts, private to the credential plane. Active receipts make
   * response-loss recovery restart-safe; cancelled tombstones make Dismiss a
   * real safety action rather than permission to orphan a live credential. */
  apiTokenMintReceipts = new Map<string, StoredApiTokenMintReceipt[]>()
  /** Tombstones for deleted keyed organization foundings (`tenant-org-new-*`) so
   *  a late retry of `POST /orgs` with the same Idempotency-Key never resurrects it. */
  retiredOrgCreationIds = new Set<string>()
  private userSeq = 0
  private tenantSeq = 0
  private inviteSeq = 0

  constructor() {
    this.seed(true, process.env.BACKEND !== 'remote')
  }

  /** The seeds — the desktop's local user when selected, optionally the SIX demo accounts
   *  (docs/demo-accounts.md): each a themed principal with a documented demo
   *  credential and exactly ONE namespace (FWD-5 Phase 2 — the workspace
   *  collapse: account = namespace, 1:1). Ada's namespace is the flagship
   *  dataset (`tenant-acme`); Grace's is her platform world (`tenant-beta` —
   *  also the co-authoring E2E's "Bo"); the other four each own one themed
   *  world. The pre-collapse second seats (local's "Acme (work)" membership,
   *  Grace's Acme membership) are gone — cross-account collaboration is shared
   *  projects, not shared tenancy.
   *
   *  **A namespace WEARS ITS PERSON'S NAME** (2026-08-09). These six shipped
   *  named "Acme, Inc.", "Beta Platform", … and stamped `kind: 'org'` — seed
   *  residue from the pre-collapse model, which O-D7 declined to re-seed as
   *  real orgs (it would orphan the flagship dataset from Ada's rail, since
   *  sessions are person-owned). But O-D7 declined the STRUCTURAL change; the
   *  display name was never the thing defended, and it was the thing that
   *  lied: the namespace name IS the public face (`tenantName` signs every
   *  post, comment, follow and @-mention), so the flagship demo showed a
   *  COMPANY performing acts that §2.1 of principals-and-namespaces.md says
   *  never leave the person. `createUser` below has always named a runtime
   *  namespace after its person — the seeds were the outlier, not the target.
   *  Tenant IDs are deliberately unchanged (`tenant-acme` stays Ada's id):
   *  ownership is by id, so a rename moves no rows and keeps every persisted
   *  snapshot readable. "Acme" survives where it was always true — Ada's email
   *  domain and her connector fixtures name the company she works at. */
  seed(includeDemo = true, includeLocal = true): void {
    this.users.clear()
    this.tenants.clear()
    this.memberships = []
    this.orgInvites = []
    this.apiTokens.clear()
    this.retiredOrgCreationIds.clear()
    this.apiTokenMintReceipts.clear()
    this.userSeq = 0
    this.tenantSeq = 0
    this.inviteSeq = 0
    const put = (u: AccountUser, t: AccountTenant, role: TenantRole) => {
      if (!this.users.has(u.id)) this.users.set(u.id, u)
      if (!this.tenants.has(t.id)) this.tenants.set(t.id, t)
      // Every seed membership IS the user's namespace (FWD-6: `home`).
      this.memberships.push({ userId: u.id, tenantId: t.id, role, home: true, seeded: true })
    }
    if (includeLocal) {
      const local: AccountUser = { id: 'user-local', name: 'You', seeded: true }
      put(local, { id: 'tenant-personal', name: 'Personal', kind: 'personal', seeded: true }, 'owner')
    }
    if (!includeDemo) return
    // The web principals carry DEMO CREDENTIALS (P9 — the dev enumeration
    // directory retired): since multi-account went real, the only way to act
    // as a seed is the same way as any account — sign in. The hashes are
    // precomputed constants (fixed salts) so boot and every test process skip
    // the scrypt cost; the passwords are documented in docs/demo-accounts.md.
    // The desktop's `user-local` stays credential-less
    // on purpose — the loopback sidecar's device owner never signs in.
    const ada: AccountUser = {
      id: 'user-ada',
      name: 'Ada Lovelace',
      email: 'ada@acme.example',
      seeded: true,
      passwordSalt: '736565642d6164612d73616c742d3030', // "ada-demo-password"
      passwordHash:
        'facc8d801fae0c215ff760fc0bb972a64335ebed3bc7e6ca3365324916278130b671117e5ad909445eb302f374aa73b1d88b86463eb89c461e1b78565fc55aa7',
    }
    const grace: AccountUser = {
      id: 'user-grace',
      name: 'Grace Hopper',
      email: 'grace@acme.example',
      seeded: true,
      passwordSalt: '736565642d67726163652d73616c742d', // "grace-demo-password"
      passwordHash:
        '16b1e455462e376846f1beceff05330d967adfb03b81725f8ce2b292239cf40971cb1b7a6f40222915f6cf2ab0c22d3d90d52103be4fb676fc38feaadd077dc1',
    }
    const acme: AccountTenant = { id: 'tenant-acme', name: 'Ada Lovelace', kind: 'personal', seeded: true }
    put(ada, acme, 'owner')
    put(grace, { id: 'tenant-beta', name: 'Grace Hopper', kind: 'personal', seeded: true }, 'owner')
    // The other four demo principals (docs/demo-accounts.md) — one themed
    // namespace each, same precomputed-credential pattern as ada/grace above.
    const maya: AccountUser = {
      id: 'user-maya',
      name: 'Maya Chen',
      email: 'maya@growthworks.example',
      seeded: true,
      passwordSalt: '736565642d6d6179612d73616c742d30', // "maya-demo-password"
      passwordHash:
        '877fe51eef0e931f089009293d2ca3fa6b9556f6a55edb5b06148c3f7d1f86b9562595917ee21d430d0ceeffd6b7d24900ef8e33e2bbd47b224df802fa34f324',
    }
    put(maya, { id: 'tenant-growthworks', name: 'Maya Chen', kind: 'personal', seeded: true }, 'owner')
    const noor: AccountUser = {
      id: 'user-noor',
      name: 'Noor Haddad',
      email: 'noor@northlight.example',
      seeded: true,
      passwordSalt: '736565642d6e6f6f722d73616c742d30', // "noor-demo-password"
      passwordHash:
        '9503160c2d4679b8bfdc27167a3ccb2f0ecb73a2087095d8fd1a3b504500e692432aba369841719cf6f90798e4459421e9595a5b0d10565ddb0ec5a066c5a112',
    }
    put(noor, { id: 'tenant-northlight', name: 'Noor Haddad', kind: 'personal', seeded: true }, 'owner')
    const omar: AccountUser = {
      id: 'user-omar',
      name: 'Omar Diaz',
      email: 'omar@harborsupport.example',
      seeded: true,
      passwordSalt: '736565642d6f6d61722d73616c742d30', // "omar-demo-password"
      passwordHash:
        '649b3db5310aded9715cfe8221591ec594d132c6a37949350cb43a34ea0b02c1602aa7bd0b5d09670a937fd8f612908b18984118567b37850ec8170a31b9973f',
    }
    put(omar, { id: 'tenant-harbor', name: 'Omar Diaz', kind: 'personal', seeded: true }, 'owner')
    const rei: AccountUser = {
      id: 'user-rei',
      name: 'Rei Tanaka',
      email: 'rei@reislab.example',
      seeded: true,
      passwordSalt: '736565642d7265692d73616c742d3030', // "rei-demo-password"
      passwordHash:
        '5ccd796b9b5fd9344f34f31628ad1510bf6dd82c06c88a5affc174caf3bdf5dcf1f685bbb585b99b97845a89a7a80176a6d187fae8c9f08fedc0393974b2ff18',
    }
    put(rei, { id: 'tenant-reislab', name: 'Rei Tanaka', kind: 'personal', seeded: true }, 'owner')
  }

  membership(userId: string, tenantId: string): Membership | undefined {
    return this.memberships.find((m) => m.userId === userId && m.tenantId === tenantId)
  }

  /** Resolve verified claims to an Identity — the cookie path's directory. Null
   *  when the user is gone or holds no membership for the tenant (a stale
   *  credential resolves to NOTHING, not to a guess). Strips credential fields. */
  identityFor(userId: string, tenantId: string): Identity | null {
    const u = this.users.get(userId)
    const t = this.tenants.get(tenantId)
    const m = this.membership(userId, tenantId)
    if (!u || u.deactivated || !t || !m) return null
    const user: User = { id: u.id, name: u.name, ...(u.email ? { email: u.email } : {}) }
    return { user, tenant: { id: t.id, name: t.name, kind: t.kind }, role: m.role, local: u.id === 'user-local' }
  }

  findByEmail(email: string): AccountUser | undefined {
    const needle = email.trim().toLowerCase()
    return [...this.users.values()].find((u) => u.email?.toLowerCase() === needle)
  }

  /** Onboard a real account: user + their ONE namespace, credential hashed.
   *  The namespace bears the person's display name (GitHub-style — your
   *  namespace IS you; FWD-5 Phase 2 dropped the "(personal)" suffix with the
   *  workspace framing). Returns null on a duplicate email (the route 409s). */
  createUser(
    name: string,
    email: string,
    password: string,
    logicalIds?: { userId: string; tenantId: string },
  ): { user: AccountUser; tenant: AccountTenant } | null {
    if (this.findByEmail(email)) return null
    if (logicalIds && (this.users.has(logicalIds.userId) || this.tenants.has(logicalIds.tenantId))) return null
    if (!logicalIds) {
      this.userSeq += 1
      this.tenantSeq += 1
    }
    const salt = randomBytes(16).toString('hex')
    const user: AccountUser = {
      id: logicalIds?.userId ?? `user-${this.userSeq}`,
      name: name.trim(),
      email: email.trim(),
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
    }
    const tenant: AccountTenant = {
      id: logicalIds?.tenantId ?? `tenant-u${this.userSeq}-personal`,
      name: user.name,
      kind: 'personal',
    }
    this.users.set(user.id, user)
    this.tenants.set(tenant.id, tenant)
    this.memberships.push({ userId: user.id, tenantId: tenant.id, role: 'owner', home: true })
    return { user, tenant }
  }

  /** Resolve a deterministic signup identity after acknowledgement loss. Exact
   * body equality is proved without storing the raw retry key or password; any
   * partial row, reused email, or changed input is a conflict, never a guess. */
  recoverUserCreation(
    userId: string,
    tenantId: string,
    name: string,
    email: string,
    password: string,
  ): AccountCreationRecovery {
    const user = this.users.get(userId)
    const tenant = this.tenants.get(tenantId)
    const membership = this.membership(userId, tenantId)
    const emailOwner = this.findByEmail(email)
    if (!user && !tenant && !membership) return emailOwner ? { kind: 'duplicate' } : { kind: 'absent' }
    if (
      !user || !tenant || !membership || emailOwner?.id !== userId ||
      user.name !== name.trim() || user.email?.trim().toLowerCase() !== email.trim().toLowerCase() ||
      tenant.name !== user.name || tenant.kind !== 'personal' ||
      membership.role !== 'owner' || membership.home !== true ||
      this.verifyPassword(email, password)?.id !== userId
    ) {
      return { kind: 'conflict' }
    }
    return { kind: 'represented', user, tenant }
  }

  /** Credential check that is indistinguishable across failure modes: unknown
   *  email, credential-less (seeded) user, and wrong password all burn the SAME
   *  scrypt work before failing — the equalized 401 body would otherwise be
   *  defeated by a timing oracle (scrypt is deliberately slow, so "instant 401"
   *  vs "slow 401" reads as "no such account" vs "wrong password"). */
  verifyPassword(email: string, password: string): AccountUser | null {
    const u = this.findByEmail(email)
    const salt = u?.passwordSalt ?? DUMMY_SALT
    const given = Buffer.from(hashPassword(password, salt), 'hex') // constant work, hit or miss
    if (!u?.passwordHash || !u.passwordSalt || u.deactivated) return null
    const stored = Buffer.from(u.passwordHash, 'hex')
    return given.length === stored.length && timingSafeEqual(given, stored) ? u : null
  }

  /** A user's ONE namespace (FWD-5 Phase 2 — account = namespace). Undefined only
   *  for a gone user or a dangling membership; every minted account has exactly
   *  one. The `home` flag discriminates it from org seats (FWD-6); the first-row
   *  fallback covers a legacy in-memory shape that predates the flag. */
  homeOf(userId: string): { tenant: Tenant; role: TenantRole } | undefined {
    const m =
      this.memberships.find((x) => x.userId === userId && x.home) ??
      this.memberships.find((x) => x.userId === userId)
    const t = m && this.tenants.get(m.tenantId)
    return t ? { tenant: { id: t.id, name: t.name, kind: t.kind }, role: m.role } : undefined
  }

  /** Resolve only a person's canonical namespace back to its account address.
   * Used by the invitation event gate; organization seats never qualify. */
  emailOfHomeTenant(tenantId: string): string | undefined {
    const home = this.memberships.find((membership) => membership.home && membership.tenantId === tenantId)
    return home ? this.users.get(home.userId)?.email : undefined
  }

  /** Whether a tenant is somebody's NAMESPACE (home) — the wall that keeps org
   *  machinery (invites, seats) out of person namespaces (FWD-6 O-D1/O-D5). */
  isNamespace(tenantId: string): boolean {
    return this.memberships.some((m) => m.home && m.tenantId === tenantId)
  }

  /** FWD-6 O-D5 — the role the account behind a NAMESPACE holds in `target`
   *  (their own namespace answers with the home seat's role). Undefined = no
   *  seat — including when the caller tenant is nobody's namespace (a dev-seam
   *  synthetic), which keeps the union walls inert for impersonated tenants. */
  seatIn(namespaceTenantId: string, target: string): TenantRole | undefined {
    const home = this.memberships.find((m) => m.home && m.tenantId === namespaceTenantId)
    if (!home) return undefined
    return this.membership(home.userId, target)?.role
  }

  // ── FWD-6 — organizations (namespaces with members, never worlds) ───────────

  /** Found an org: a new org tenant + the founder's `owner` seat (O-D2). The
   *  org is a NAMESPACE — it never logs in and is never switched into. */
  createOrg(
    founderUserId: string,
    name: string,
    options: { logicalId?: string } = {},
  ): AccountTenant | null {
    if (!this.users.has(founderUserId)) return null
    let id = options.logicalId
    if (id) {
      // Existing keyed truth is handled by the route before this first-write
      // path. Never overwrite an unrelated tenant or resurrect a deleted org.
      if (this.tenants.has(id) || this.retiredOrgCreationIds.has(id)) return null
    } else {
      this.tenantSeq += 1
      id = `tenant-org-${this.tenantSeq}`
    }
    const tenant: AccountTenant = { id, name: name.trim(), kind: 'org' }
    this.tenants.set(tenant.id, tenant)
    this.memberships.push({ userId: founderUserId, tenantId: tenant.id, role: 'owner' })
    return tenant
  }

  /** Recover a keyed founding only when its durable tenant and founder-owner
   * seat agree. `invalid` distinguishes a collision/inconsistent snapshot from
   * authoritative absence without exposing any other tenant. */
  getOrgCreation(
    founderUserId: string,
    tenantId: string,
  ): AccountTenant | 'invalid' | undefined {
    if (this.retiredOrgCreationIds.has(tenantId)) return 'invalid'
    const tenant = this.tenants.get(tenantId)
    if (!tenant) return undefined
    const seat = this.membership(founderUserId, tenantId)
    if (
      tenant.kind !== 'org' ||
      this.isNamespace(tenantId) ||
      seat?.home ||
      seat?.role !== 'owner'
    ) return 'invalid'
    return tenant
  }

  /** The caller's org seats (`GET /me/orgs`) — home excluded by definition. */
  orgsOf(userId: string): MyOrg[] {
    return this.memberships
      .filter((m) => m.userId === userId && !m.home)
      .map((m) => {
        const t = this.tenants.get(m.tenantId)
        return t ? { tenant: { id: t.id, name: t.name, kind: t.kind }, role: m.role } : null
      })
      .filter((x): x is MyOrg => !!x)
  }

  /** Durable lookup for a keyed invitation issue. The id already binds actor,
   * org, and logical key; the stored row is its restart-safe receipt even after
   * the invitation reaches a terminal state. */
  orgInviteCreation(orgId: string, logicalId: string): StoredOrgInvite | 'invalid' | undefined {
    const invite = this.orgInvites.find((candidate) => candidate.id === logicalId)
    if (!invite) return undefined
    return invite.orgId === orgId ? invite : 'invalid'
  }

  /** Invite an email into an org (O-D3) — EXISTENCE-HIDDEN: the registry never
   * checks whether an account bears the email. A keyed issue owns a durable id;
   * a different logical issue cannot silently adopt an existing pending row. */
  issueInvite(
    orgId: string,
    email: string,
    invitedByName: string,
    options: { logicalId?: string } = {},
  ): OrgInviteIssueResult {
    const normalized = email.trim().toLowerCase()
    const existing = this.orgInvites.find((i) => i.orgId === orgId && i.email === normalized && i.status === 'invited')
    if (existing) {
      return options.logicalId
        ? { kind: 'duplicate' }
        : { kind: 'represented', invite: existing, changed: false }
    }
    const pending = this.orgInvites.filter((i) => i.orgId === orgId && i.status === 'invited').length
    if (pending >= MAX_PENDING_ORG_INVITES) return { kind: 'capped' }
    if (options.logicalId && this.orgInvites.some((invite) => invite.id === options.logicalId)) {
      return { kind: 'invalid' }
    }
    if (!options.logicalId) this.inviteSeq += 1
    const invite: StoredOrgInvite = {
      id: options.logicalId ?? `invite-${this.inviteSeq}`,
      orgId,
      email: normalized,
      role: 'member',
      invitedBy: invitedByName,
      at: Date.now(),
      status: 'invited',
    }
    this.orgInvites.push(invite)
    // Bound the per-org history: drop the oldest RESOLVED rows past the cap
    // (pending rows are already capped above and are never dropped).
    const rows = this.orgInvites.filter((i) => i.orgId === orgId)
    if (rows.length > MAX_ORG_INVITE_ROWS) {
      const drop = rows.filter((i) => i.status !== 'invited').slice(0, rows.length - MAX_ORG_INVITE_ROWS)
      this.orgInvites = this.orgInvites.filter((i) => !drop.includes(i))
    }
    return { kind: 'represented', invite, changed: true }
  }

  /** Compatibility projection for deterministic fixtures and unkeyed callers. */
  createInvite(orgId: string, email: string, invitedByName: string): StoredOrgInvite | null {
    const result = this.issueInvite(orgId, email, invitedByName)
    return result.kind === 'represented' ? result.invite : null
  }

  /** The org side of the invite ledger (owner-only at the route). */
  invitesOfOrg(orgId: string): OrgInviteRow[] {
    return this.orgInvites.filter((i) => i.orgId === orgId).map(({ orgId: _org, ...row }) => row)
  }

  /** The org's member roster (any seat may read it at the route) — display
   *  names and member user ids for seat administration. */
  membersOf(orgId: string): OrgMemberRow[] {
    const out: OrgMemberRow[] = []
    for (const m of this.memberships) {
      if (m.home || m.tenantId !== orgId) continue
      const u = this.users.get(m.userId)
      if (u) out.push({ userId: u.id, name: u.name, role: m.role })
    }
    return out
  }

  /** Rename an organization namespace (FWD-6 v2 — owner or admin at the route). */
  renameOrg(orgId: string, name: string): AccountTenant | undefined {
    const t = this.tenants.get(orgId)
    if (!t || t.kind !== 'org' || this.isNamespace(orgId)) return undefined
    t.name = name.trim()
    return t
  }

  /** Delete an organization namespace, its memberships, and its invite ledger
   *  (FWD-6 v2 — owner-only at the route). Person namespaces can never be deleted here. */
  deleteOrg(orgId: string): boolean {
    const t = this.tenants.get(orgId)
    if (!t || t.kind !== 'org' || this.isNamespace(orgId)) return false
    this.tenants.delete(orgId)
    if (/^tenant-org-new-[a-f0-9]{24}$/.test(orgId)) {
      this.retiredOrgCreationIds.add(orgId)
    }
    this.memberships = this.memberships.filter((m) => m.tenantId !== orgId)
    this.orgInvites = this.orgInvites.filter((i) => i.orgId !== orgId)
    return true
  }

  /** Update a non-owner member's seat role (`'admin' | 'member'`; owner-only at route). */
  updateOrgMemberRole(
    orgId: string,
    userId: string,
    role: 'admin' | 'member',
  ): { kind: 'updated'; member: OrgMemberRow; changed: boolean } | { kind: 'owner' } | undefined {
    const t = this.tenants.get(orgId)
    if (!t || t.kind !== 'org' || this.isNamespace(orgId)) return undefined
    const m = this.membership(userId, orgId)
    if (!m || m.home) return undefined
    if (m.role === 'owner') return { kind: 'owner' }
    const changed = m.role !== role
    m.role = role
    const u = this.users.get(userId)
    return {
      kind: 'updated',
      member: { userId, name: u?.name ?? userId, role: m.role },
      changed,
    }
  }

  /** Leave an organization (`targetUserId === actorUserId`, refused when sole `owner`)
   *  or remove another seat (`owner` removes `admin` | `member` | non-sole `owner`;
   *  `admin` removes `member` only). */
  removeOrgMember(
    orgId: string,
    targetUserId: string,
    actorUserId: string,
    actorRole: TenantRole,
  ): { kind: 'removed' } | { kind: 'sole_owner' } | { kind: 'forbidden' } | undefined {
    const t = this.tenants.get(orgId)
    if (!t || t.kind !== 'org' || this.isNamespace(orgId)) return undefined
    if (targetUserId === actorUserId) {
      const m = this.membership(targetUserId, orgId)
      if (!m || m.home) return undefined
      if (m.role === 'owner') {
        const owners = this.memberships.filter(
          (x) => !x.home && x.tenantId === orgId && x.role === 'owner',
        ).length
        if (owners <= 1) return { kind: 'sole_owner' }
      }
      this.memberships = this.memberships.filter(
        (x) => !(x.userId === targetUserId && x.tenantId === orgId && !x.home),
      )
      return { kind: 'removed' }
    }
    if (actorRole !== 'owner' && actorRole !== 'admin') return { kind: 'forbidden' }
    const target = this.membership(targetUserId, orgId)
    if (!target || target.home) return undefined
    if (actorRole === 'admin' && target.role !== 'member') return { kind: 'forbidden' }
    if (target.role === 'owner') {
      const owners = this.memberships.filter(
        (x) => !x.home && x.tenantId === orgId && x.role === 'owner',
      ).length
      if (owners <= 1) return { kind: 'sole_owner' }
    }
    this.memberships = this.memberships.filter(
      (x) => !(x.userId === targetUserId && x.tenantId === orgId && !x.home),
    )
    return { kind: 'removed' }
  }

  /** The INVITEE's pending invites — matched lazily by the signed-in account's
   *  email (a credential-less account, e.g. the desktop user, has none). */
  myInvites(email: string | undefined): MyInvite[] {
    if (!email) return []
    const needle = email.trim().toLowerCase()
    return this.orgInvites
      .filter((i) => i.status === 'invited' && i.email === needle)
      .map((i) => ({
        id: i.id,
        orgId: i.orgId,
        orgName: this.tenants.get(i.orgId)?.name ?? i.orgId,
        role: i.role,
        invitedBy: i.invitedBy,
        at: i.at,
      }))
  }

  /** One invitee-private invitation receipt. Resolved truth remains readable
   * to its addressed account for lost-response recovery; revoked rows retain
   * the historical existence-hiding behavior. */
  myInviteReceipt(inviteId: string, userId: string): MyInviteReceipt | undefined {
    const email = this.users.get(userId)?.email?.toLowerCase()
    const invite = this.orgInvites.find((candidate) => candidate.id === inviteId)
    if (
      !invite ||
      !email ||
      invite.email !== email ||
      invite.status === 'revoked'
    ) return undefined
    const tenant = this.tenants.get(invite.orgId)
    if (!tenant) return undefined
    return {
      id: invite.id,
      orgId: invite.orgId,
      orgName: tenant.name,
      role: invite.role,
      invitedBy: invite.invitedBy,
      at: invite.at,
      status: invite.status,
      ...(invite.resolvedAt === undefined ? {} : { resolvedAt: invite.resolvedAt }),
    }
  }

  /** The invitee's verdict (O-D3): accept mints the seat; decline just closes.
   * Same-action replay returns the exact durable result after response-cache
   * loss; a foreign, revoked, or oppositely resolved row remains the same 404. */
  resolveInvite(
    inviteId: string,
    userId: string,
    action: 'accept' | 'decline',
  ):
    | { kind: 'accepted'; membership: MyOrg; changed: boolean }
    | { kind: 'declined'; changed: boolean }
    | undefined {
    const email = this.users.get(userId)?.email?.toLowerCase()
    const invite = this.orgInvites.find((i) => i.id === inviteId)
    if (!invite || !email || invite.email !== email) return undefined
    // An invite whose org tenant no longer resolves (an inconsistent snapshot —
    // invites restore wholesale, tenants conditionally) is the same 404 as any
    // bad invite, refused BEFORE any state flips — never a mid-mutation throw.
    const t = this.tenants.get(invite.orgId)
    if (!t) return undefined
    const terminal = action === 'accept' ? 'accepted' : 'declined'
    if (invite.status !== 'invited') {
      if (invite.status !== terminal) return undefined
      if (action === 'decline') return { kind: 'declined', changed: false }
      const membership = this.membership(userId, invite.orgId)
      if (!membership || membership.home) return undefined
      return {
        kind: 'accepted',
        membership: {
          tenant: { id: t.id, name: t.name, kind: t.kind },
          role: membership.role,
        },
        changed: false,
      }
    }
    invite.status = action === 'accept' ? 'accepted' : 'declined'
    invite.resolvedAt = Date.now()
    if (action === 'decline') return { kind: 'declined', changed: true }
    if (!this.membership(userId, invite.orgId)) {
      this.memberships.push({ userId, tenantId: invite.orgId, role: invite.role })
    }
    return {
      kind: 'accepted',
      membership: {
        tenant: { id: t.id, name: t.name, kind: t.kind },
        role: this.membership(userId, invite.orgId)!.role,
      },
      changed: true,
    }
  }

  /** The owner's acknowledged close. Keyed retries may replay an already-
   * revoked row; unkeyed compatibility retains the honest `closed` result. */
  revokeInviteCommand(
    orgId: string,
    inviteId: string,
    options: { replayRevoked?: boolean } = {},
  ): OrgInviteRevokeResult {
    const invite = this.orgInvites.find((i) => i.id === inviteId && i.orgId === orgId)
    if (!invite) return undefined
    if (invite.status !== 'invited') {
      if (options.replayRevoked && invite.status === 'revoked') {
        const { orgId: _org, ...row } = invite
        return { kind: 'revoked', invite: row, changed: false }
      }
      return { kind: 'closed' }
    }
    invite.status = 'revoked'
    invite.resolvedAt = Date.now()
    const { orgId: _org, ...row } = invite
    return { kind: 'revoked', invite: row, changed: true }
  }

  /** Compatibility projection used by the instance-admin and fixture seams. */
  revokeInvite(orgId: string, inviteId: string): OrgInviteRow | 'closed' | undefined {
    const result = this.revokeInviteCommand(orgId, inviteId)
    if (!result) return undefined
    return result.kind === 'closed' ? 'closed' : result.invite
  }

  // ── The bearer-token registry (revocation authority — contract `ApiToken`) ──

  /** Mint a registry row for a bearer token about to be signed. Bounded per
   *  user (machine sign-ins repeat); at the cap the OLDEST row is evicted —
   *  which revokes that token, exactly the behavior a bounded credential list
   *  should have (stalest credential dies first). */
  mintApiToken(userId: string, label?: string): ApiToken {
    const rows = this.apiTokens.get(userId) ?? []
    while (rows.length >= API_TOKEN_CAP) {
      const evicted = rows.shift()
      if (evicted) this.retireApiTokenMintReceipt(userId, evicted.id)
    }
    const row: ApiToken = { id: randomUUID(), ...(label ? { label } : {}), createdAt: Date.now() }
    rows.push(row)
    this.apiTokens.set(userId, rows)
    return row
  }

  /** Mint or replay one logical browser credential ceremony. A changed label
   * under the same key is a conflict; a cancelled key can never mint again. */
  mintApiTokenWithReceipt(
    userId: string,
    label: string | undefined,
    idempotencyKey: string,
  ):
    | { kind: 'active'; row: ApiToken; created: boolean }
    | { kind: 'cancelled'; changed?: boolean }
    | { kind: 'conflict' } {
    const keyDigest = apiTokenMintKeyDigest(userId, idempotencyKey)
    const receipts = this.apiTokenMintReceipts.get(userId) ?? []
    const receipt = receipts.find((candidate) => candidate.keyDigest === keyDigest)
    if (receipt) {
      if (receipt.state === 'cancelled') return { kind: 'cancelled' }
      if ((receipt.label ?? '') !== (label ?? '')) return { kind: 'conflict' }
      const row = (this.apiTokens.get(userId) ?? []).find((candidate) => candidate.id === receipt.tokenId)
      if (!row) {
        receipt.state = 'cancelled'
        this.pruneApiTokenMintReceipts(userId, receipts)
        return { kind: 'cancelled', changed: true }
      }
      return { kind: 'active', row, created: false }
    }

    const row = this.mintApiToken(userId, label)
    receipts.push({
      keyDigest,
      tokenId: row.id,
      ...(label ? { label } : {}),
      createdAt: row.createdAt,
      state: 'active',
    })
    this.apiTokenMintReceipts.set(userId, receipts)
    this.pruneApiTokenMintReceipts(userId, receipts)
    return { kind: 'active', row, created: true }
  }

  /** Recover the exact registry row represented by a keyed mint. Absence is
   * distinct from cancellation so the client knows whether Retry may create. */
  recoverApiTokenMint(
    userId: string,
    idempotencyKey: string,
  ): { kind: 'active'; row: ApiToken } | { kind: 'absent' | 'cancelled'; changed?: boolean } {
    const receipts = this.apiTokenMintReceipts.get(userId) ?? []
    const receipt = receipts.find(
      (candidate) => candidate.keyDigest === apiTokenMintKeyDigest(userId, idempotencyKey),
    )
    if (!receipt) return { kind: 'absent' }
    if (receipt.state === 'cancelled') return { kind: 'cancelled' }
    const row = (this.apiTokens.get(userId) ?? []).find((candidate) => candidate.id === receipt.tokenId)
    if (row) return { kind: 'active', row }
    receipt.state = 'cancelled'
    this.pruneApiTokenMintReceipts(userId, receipts)
    return { kind: 'cancelled', changed: true }
  }

  /** Cancel even an as-yet-unobserved keyed mint. The tombstone is committed
   * before acknowledgement, so a late POST with this key cannot create access. */
  cancelApiTokenMint(userId: string, idempotencyKey: string): boolean {
    const keyDigest = apiTokenMintKeyDigest(userId, idempotencyKey)
    const receipts = this.apiTokenMintReceipts.get(userId) ?? []
    const receipt = receipts.find((candidate) => candidate.keyDigest === keyDigest)
    if (receipt?.state === 'cancelled') {
      const rows = this.apiTokens.get(userId)
      const at = rows?.findIndex((candidate) => candidate.id === receipt.tokenId) ?? -1
      if (rows && at >= 0) {
        rows.splice(at, 1)
        return true
      }
      return false
    }
    if (receipt) {
      const rows = this.apiTokens.get(userId)
      const at = rows?.findIndex((candidate) => candidate.id === receipt.tokenId) ?? -1
      if (rows && at >= 0) rows.splice(at, 1)
      receipt.state = 'cancelled'
    } else {
      receipts.push({
        keyDigest,
        tokenId: randomUUID(),
        createdAt: Date.now(),
        state: 'cancelled',
      })
      this.apiTokenMintReceipts.set(userId, receipts)
    }
    this.pruneApiTokenMintReceipts(userId, receipts)
    return true
  }

  listApiTokens(userId: string): ApiToken[] {
    return [...(this.apiTokens.get(userId) ?? [])]
  }

  /** Revoke ONE token by registry id. True when a row was deleted. */
  revokeApiToken(userId: string, tokenId: string): boolean {
    const rows = this.apiTokens.get(userId)
    if (!rows) return false
    const at = rows.findIndex((r) => r.id === tokenId)
    if (at < 0) return false
    rows.splice(at, 1)
    this.retireApiTokenMintReceipt(userId, tokenId)
    return true
  }

  private retireApiTokenMintReceipt(userId: string, tokenId: string): void {
    const receipts = this.apiTokenMintReceipts.get(userId)
    const receipt = receipts?.find(
      (candidate) => candidate.tokenId === tokenId && candidate.state === 'active',
    )
    if (!receipts || !receipt) return
    receipt.state = 'cancelled'
    this.pruneApiTokenMintReceipts(userId, receipts)
  }

  private pruneApiTokenMintReceipts(
    userId: string,
    receipts: StoredApiTokenMintReceipt[],
  ): void {
    let cancelled = receipts.filter((receipt) => receipt.state === 'cancelled').length
    while (cancelled > CANCELLED_API_TOKEN_MINT_RECEIPT_CAP) {
      const at = receipts.findIndex((receipt) => receipt.state === 'cancelled')
      if (at < 0) break
      receipts.splice(at, 1)
      cancelled -= 1
    }
    if (receipts.length === 0) this.apiTokenMintReceipts.delete(userId)
    else this.apiTokenMintReceipts.set(userId, receipts)
  }

  /** Is this jti-carrying credential still live? (Registry row = authority.) */
  apiTokenLive(userId: string, jti: string): boolean {
    return (this.apiTokens.get(userId) ?? []).some((r) => r.id === jti)
  }

  // ── The maintainer console's projections (contract/admin.ts) ────────────────
  // Instance-wide reads for `/admin/*` — maintainer-walled at the route. Pure
  // projections of registry state, built HERE so the module's credential
  // posture holds: no passwordHash/passwordSalt ever crosses into a row.

  adminListUsers(): AdminUserRow[] {
    const hideLocal = hideLocalPlaceholder()
    return [...this.users.values()]
      .filter((u) => !(hideLocal && u.id === 'user-local'))
      .map((u) => {
        const home = this.homeOf(u.id)
        return {
          user: { id: u.id, name: u.name, ...(u.email ? { email: u.email } : {}) },
          seeded: !!u.seeded,
          ...(u.deactivated ? { deactivated: true } : {}),
          ...(home ? { homeTenant: home.tenant } : {}),
          orgSeats: this.orgsOf(u.id),
          tokenCount: (this.apiTokens.get(u.id) ?? []).length,
        }
      })
  }

  adminListTenants(): AdminTenantRow[] {
    const hideLocal = hideLocalPlaceholder()
    return [...this.tenants.values()]
      .filter((t) => !(hideLocal && t.id === 'tenant-personal'))
      .map((t) => ({
        tenant: { id: t.id, name: t.name, kind: t.kind },
        members: this.memberships.filter((m) => m.tenantId === t.id).length,
        seeded: !!t.seeded,
        namespace: this.isNamespace(t.id),
      }))
  }

  adminListInvites(): AdminInviteRow[] {
    return this.orgInvites.map((i) => ({ ...i, orgName: this.tenants.get(i.orgId)?.name ?? i.orgId }))
  }

  adminListTokens(): AdminTokenRow[] {
    const rows: AdminTokenRow[] = []
    for (const [userId, tokens] of this.apiTokens) {
      const name = this.users.get(userId)?.name ?? userId
      for (const t of tokens) rows.push({ ...t, userId, userName: name })
    }
    return rows
  }

  /** Disable an account's sign-in (v1 "delete" — no ownership cascade): strip
   *  the credential, revoke every bearer token, flag the row. Live sessions die
   *  through the existing stale-credential fall-through (`identityFor` → null).
   *  Seeded accounts are refused (the demo roster is code-owned; → 409). */
  deactivateUser(userId: string): 'ok' | 'seeded' | undefined {
    const u = this.users.get(userId)
    if (!u) return undefined
    if (u.seeded) return 'seeded'
    delete u.passwordHash
    delete u.passwordSalt
    u.deactivated = true
    this.apiTokens.delete(userId)
    this.apiTokenMintReceipts.delete(userId)
    return 'ok'
  }

  // ── Persistence faces (additive slices; seeds re-ensured on rehydrate) ──────

  toPersisted(): {
    users: [string, AccountUser][]
    tenants: [string, AccountTenant][]
    memberships: Membership[]
    orgInvites: StoredOrgInvite[]
    apiTokens: [string, ApiToken[]][]
    apiTokenMintReceipts: [string, StoredApiTokenMintReceipt[]][]
    seq: { user: number; tenant: number; orgInvite: number }
  } {
    return {
      users: [...this.users.entries()],
      tenants: [...this.tenants.entries()],
      memberships: this.memberships,
      orgInvites: this.orgInvites,
      apiTokens: [...this.apiTokens.entries()],
      apiTokenMintReceipts: [...this.apiTokenMintReceipts.entries()],
      seq: { user: this.userSeq, tenant: this.tenantSeq, orgInvite: this.inviteSeq },
    }
  }

  rehydrate(s: {
    users?: [string, AccountUser][]
    tenants?: [string, AccountTenant][]
    memberships?: Membership[]
    orgInvites?: StoredOrgInvite[]
    apiTokens?: [string, ApiToken[]][]
    apiTokenMintReceipts?: [string, StoredApiTokenMintReceipt[]][]
    seq?: { user?: number; tenant?: number; orgInvite?: number }
  }, options: { demoSeeds?: boolean; localSeed?: boolean } = {}): void {
    // Replace wholesale when the snapshot carries the slices, then re-ensure the
    // seeds. The CODE's seed rows stay authoritative over their snapshot echoes:
    // a snapshot written by an older build carries the OLD seed shape (e.g.
    // pre-P9 rows without the demo credentials), and letting it overwrite the
    // fresh seeds would pin every clone to whatever build first persisted —
    // so snapshot users/tenants only land on NON-seed ids.
    if (!s.users && !s.tenants && !s.memberships) return
    const snapshotUsers = new Map(s.users ?? [])
    const snapshotTenants = new Map(s.tenants ?? [])
    const includeLocal = options.localSeed ?? process.env.BACKEND !== 'remote'
    const snapshotMemberships = (s.memberships ?? []).filter(
      (m) => includeLocal || (m.userId !== 'user-local' && m.tenantId !== 'tenant-personal'),
    )
    // One account baseline: none (clean hosted), local-only (clean desktop), or
    // the complete demo directory. Snapshot rows merge after this code-owned floor.
    this.seed(options.demoSeeds ?? true, includeLocal)
    for (const [id, u] of snapshotUsers) {
      if (!includeLocal && id === 'user-local') continue
      if (!this.users.get(id)?.seeded) this.users.set(id, u)
    }
    for (const [id, t] of snapshotTenants) {
      if (!includeLocal && id === 'tenant-personal') continue
      if (!this.tenants.get(id)?.seeded) this.tenants.set(id, t)
    }
    // Memberships restore under the FWD-6 shape: exactly one HOME per user (the
    // flagged row, or — legacy snapshots predate the flag — the user's first
    // row), then org seats, which may NEVER land in a tenant that is somebody's
    // namespace. That wall is what keeps a pre-collapse echo (Grace's old seat
    // on Ada's Acme) dropped while a real org seat round-trips freely.
    const homes = new Map<string, string>() // userId → namespace tenant id
    for (const m of this.memberships) if (m.home) homes.set(m.userId, m.tenantId) // the seeds
    // Pass 1 — FLAGGED homes first (order-independent: a seat listed before its
    // user's home row must not be mis-inferred as the namespace).
    for (const m of snapshotMemberships) {
      if (m.home && !homes.has(m.userId)) {
        homes.set(m.userId, m.tenantId)
        this.memberships.push({ ...m, home: true })
      }
    }
    // Pass 2 — legacy inference: a user with NO flagged row anywhere (a pre-FWD-6
    // snapshot) gets their FIRST row as the namespace.
    for (const m of snapshotMemberships) {
      if (m.home || homes.has(m.userId)) continue
      homes.set(m.userId, m.tenantId)
      this.memberships.push({ ...m, home: true })
    }
    // Pass 3 — org seats, walled out of every namespace. (A pre-collapse
    // workspace seat that targeted a since-FWD-6 org-shaped tenant restores as
    // the org seat it should have been; one that targets a person namespace —
    // Grace's old Acme seat — stays dropped.)
    const namespaces = new Set(homes.values())
    for (const m of snapshotMemberships) {
      if (m.home || homes.get(m.userId) === m.tenantId) continue
      if (namespaces.has(m.tenantId)) continue
      if (!this.membership(m.userId, m.tenantId)) this.memberships.push({ ...m, home: undefined })
    }
    this.orgInvites = s.orgInvites ?? []
    // Token rows restore wholesale (revocation must survive a restart — a row
    // absent from the snapshot stays revoked; a pre-field snapshot loads clean).
    this.apiTokens.clear()
    for (const [userId, rows] of s.apiTokens ?? []) this.apiTokens.set(userId, rows)
    this.apiTokenMintReceipts.clear()
    for (const [userId, receipts] of s.apiTokenMintReceipts ?? []) {
      this.apiTokenMintReceipts.set(userId, receipts)
      this.pruneApiTokenMintReceipts(userId, receipts)
    }
    this.userSeq = Math.max(this.userSeq, s.seq?.user ?? 0)
    this.tenantSeq = Math.max(this.tenantSeq, s.seq?.tenant ?? 0)
    this.inviteSeq = Math.max(this.inviteSeq, s.seq?.orgInvite ?? 0)
  }
}

/** The process-wide registry (same singleton pattern as the turn registry and
 *  event log; the store snapshots it into the persisted state). */
export const accounts = new AccountRegistry()
