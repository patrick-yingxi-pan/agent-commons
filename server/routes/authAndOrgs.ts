/** Capabilities, identity, authentication, token ceremony, and organization routes. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  ApiToken,
  AuthAccount,
  BearerSession,
  CreateOrgRequest,
  InviteToOrgRequest,
  LoginRequest,
  SessionTransport,
  SignUpRequest,
  TenantRole,
  TokenMintRecovery,
  TokenMintRequest,
  UpdateOrgMemberRoleRequest,
  UpdateOrgRequest,
} from '../../contract/index.ts'
import { isValidEmailShape } from '../../contract/index.ts'
import { accountCreationIds } from '../accountCreationIdentity.ts'
import { accounts } from '../accounts.ts'
import {
  SESSION_COOKIE,
  STACK_COOKIE,
  parseCookies,
  sessionClearCookie,
  sessionSetCookie,
  signSession,
  stackSetCookie,
  stackWith,
  stackWithout,
  verifyStack,
} from '../auth.ts'
import { BASE_HEADERS, headerValue, sendError, sendJson, sendJsonCached, type Ctx } from '../http/respond.ts'
import { capabilityAlias } from '../http/router.ts'
import { IDEMPOTENCY_KEY_MAX_LENGTH } from '../idempotency.ts'
import { orgCreationId } from '../orgCreationIdentity.ts'
import { orgInviteCreationId } from '../orgInviteCreationIdentity.ts'
import { refreshStoredNames, store } from '../store/index.ts'
import type { RouterDeps } from './context.ts'

export function registerAuthAndOrgsRoutes(deps: RouterDeps): void {
  const { r, idempotent, accountTransitionSourceMatches, emitOrgInviteChange } = deps

  // ── Capabilities ────────────────────────────────────────────────────────
  r.get('/capabilities', (ctx) => {
    sendJsonCached(ctx, store.capabilities())
  })

  // ── Identity (who's talking + which tenant — design F2) ─────────────────────
  r.get('/me', ({ req, res }) => {
    sendJson(res, store.identity(req.headers))
  })

  // ── Verified sessions (multi-account P6 — the production identity seam) ─────
  const mintSession = (
    req: IncomingMessage,
    res: ServerResponse,
    userId: string,
    tenantId: string,
    join: boolean,
    transport: SessionTransport = 'cookie',
  ) => {
    if (transport === 'bearer') {
      const row = accounts.mintApiToken(userId, 'sign-in')
      store.accountsMutated()
      const token = signSession({ userId, tenantId, iat: Date.now(), jti: row.id, ...(join ? { authenticatedAt: Date.now() } : {}) })
      const identity = store.identity({ ...req.headers, cookie: undefined, authorization: `Bearer ${token}` })
      res.setHeader('x-resolved-tenant', identity.tenant.id)
      const session: BearerSession = { token, identity, tokenId: row.id }
      sendJson(res, session)
      return
    }
    const token = signSession({ userId, tenantId, iat: Date.now(), ...(join ? { authenticatedAt: Date.now() } : {}) })
    const stack = verifyStack(parseCookies(headerValue(req.headers, 'cookie'))[STACK_COOKIE])
    const remembered = join || stack.some((e) => e.userId === userId)
    const cookies = [sessionSetCookie(token)]
    if (remembered) cookies.push(stackSetCookie(stackWith(stack, { userId, tenantId, iat: Date.now() })))
    res.setHeader('Set-Cookie', cookies)
    const minted = store.identity({ ...req.headers, cookie: `${SESSION_COOKIE}=${token}` })
    res.setHeader('x-resolved-tenant', minted.tenant.id)
    sendJson(res, minted)
  }

  const transportPick = (res: ServerResponse, transport: unknown): SessionTransport | null => {
    if (transport === undefined || transport === 'cookie') return 'cookie'
    if (transport === 'bearer') return 'bearer'
    sendError(res, 'bad_request', "transport must be 'cookie' or 'bearer' (absent = cookie).")
    return null
  }

  r.uiFormPost('/auth/session', 'browser account-stack switching — identity ceremony before workspace capability use', async ({ req, res, body }) => {
    if (!store.capabilities().features.identitySwitch) {
      return sendError(res, 'capability_unavailable', 'Account switching is disabled on this backend.')
    }
    if (!accountTransitionSourceMatches(req, res)) return
    const { userId, tenantId } = await body<{ userId?: string; tenantId?: string }>()
    if (tenantId !== undefined) {
      return sendError(res, 'bad_request', 'Workspace re-mints are gone (FWD-5): an account has exactly one namespace — omit tenantId.')
    }
    let mint: { userId: string; tenantId: string } | null = null
    if (userId) {
      const stack = verifyStack(parseCookies(headerValue(req.headers, 'cookie'))[STACK_COOKIE])
      const entry = stack.find((e) => e.userId === userId)
      const home = entry && accounts.homeOf(userId)
      if (home) mint = { userId, tenantId: home.tenant.id }
    }
    if (!mint) {
      return sendError(res, 'bad_request', 'Unknown identity — pick an account signed in on this browser.')
    }
    mintSession(req, res, mint.userId, mint.tenantId, false)
  })

  r.uiFormDelete('/auth/session', 'browser sign-out and account-stack cookie ceremony', ({ req, res, url }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const stack = verifyStack(parseCookies(headerValue(req.headers, 'cookie'))[STACK_COOKIE])
    const me = store.identity(req.headers)
    const next = url.searchParams.get('all') ? [] : me.via === 'session' ? stackWithout(stack, me.user.id) : stack
    res.setHeader('Set-Cookie', [sessionClearCookie(), stackSetCookie(next)])
    res.writeHead(204, BASE_HEADERS).end()
  })

  r.uiFormDelete('/auth/accounts/:id', 'browser-local remembered-account ceremony', ({ req, res, params }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const stack = verifyStack(parseCookies(headerValue(req.headers, 'cookie'))[STACK_COOKIE])
    const me = store.identity(req.headers)
    const cookies = [stackSetCookie(stackWithout(stack, params.id))]
    if (me.via === 'session' && me.user.id === params.id) cookies.unshift(sessionClearCookie())
    res.setHeader('Set-Cookie', cookies)
    res.writeHead(204, BASE_HEADERS).end()
  })

  r.uiFormGet('/auth/accounts', 'browser-local remembered-account projection', ({ req, res }) => {
    const entries = verifyStack(parseCookies(headerValue(req.headers, 'cookie'))[STACK_COOKIE])
    const me = store.identity(req.headers)
    const rows: AuthAccount[] = []
    for (const e of entries) {
      const home = accounts.homeOf(e.userId)
      const resolved = home ? accounts.identityFor(e.userId, home.tenant.id) : null
      if (!resolved) continue
      rows.push({
        user: resolved.user,
        tenant: resolved.tenant,
        role: resolved.role,
        current: me.via === 'session' && me.user.id === e.userId,
      })
    }
    sendJson(res, rows)
  })

  // ── Onboarding (multi-account P7 — real, persisted accounts) ────────────────
  r.uiRemoteMcpFormPost('/auth/signup', 'credential entry and account creation occur before an authenticated product session', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const { name, email, password, transport: transportRaw } = await body<SignUpRequest>()
    const transport = transportPick(res, transportRaw)
    if (!transport) return
    if (typeof name !== 'string' || !name.trim()) return sendError(res, 'bad_request', 'A display name is required.')
    if (!isValidEmailShape(email)) return sendError(res, 'bad_request', 'A valid email is required.')
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return sendError(res, 'bad_request', 'Password must be 8–128 characters.')
    }
    const source = headerValue(req.headers, 'x-account-transition-source')
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    let logicalIds: ReturnType<typeof accountCreationIds> | undefined
    if (source && idempotencyKey && transport === 'cookie') {
      if (idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
        return sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
      }
      logicalIds = accountCreationIds(source, idempotencyKey)
      const recovery = accounts.recoverUserCreation(logicalIds.userId, logicalIds.tenantId, name, email, password)
      if (recovery.kind === 'represented') {
        return mintSession(req, res, recovery.user.id, recovery.tenant.id, true, transport)
      }
      if (recovery.kind === 'duplicate') {
        return sendError(res, 'conflict', 'An account with this email already exists — sign in instead.')
      }
      if (recovery.kind === 'conflict') {
        return sendError(res, 'conflict', 'This account-creation attempt no longer matches its original details.')
      }
    }
    const created = accounts.createUser(name, email, password, logicalIds)
    if (!created) return sendError(res, 'conflict', 'An account with this email already exists — sign in instead.')
    store.accountsMutated()
    mintSession(req, res, created.user.id, created.tenant.id, true, transport)
  })

  const verifiedTokenMintIdentity = (req: IncomingMessage, res: ServerResponse) => {
    const me = store.identity(req.headers)
    if (me.via !== 'session') {
      sendError(res, 'unauthorized', 'Sign in first — a token is minted from a verified session.')
      return null
    }
    return me
  }
  const tokenMintKey = (
    req: IncomingMessage,
    res: ServerResponse,
    required: boolean,
  ): string | null | undefined => {
    const key = headerValue(req.headers, 'idempotency-key')
    if (!key) {
      if (required) sendError(res, 'bad_request', 'Idempotency-Key is required for token mint recovery or cancellation.')
      return required ? null : undefined
    }
    if (key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      sendError(res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
      return null
    }
    return key
  }
  const tokenMintSession = (
    me: ReturnType<typeof store.identity>,
    row: ApiToken,
  ): BearerSession => ({
    token: signSession({ userId: me.user.id, tenantId: me.tenant.id, iat: row.createdAt, jti: row.id }),
    identity: me,
    tokenId: row.id,
  })

  r.uiRemoteMcpFormPost('/auth/token', 'one-time bearer credential minting is authentication ceremony, not a workspace capability', async ({ req, res, body }) => {
    const me = verifiedTokenMintIdentity(req, res)
    if (!me) return
    const key = tokenMintKey(req, res, false)
    if (key === null) return
    const { label } = (await body<TokenMintRequest>()) ?? {}
    if (label !== undefined && (typeof label !== 'string' || label.length > 80)) {
      return sendError(res, 'bad_request', 'label must be a string of at most 80 characters')
    }
    const normalizedLabel = label?.trim() || undefined
    if (!key) {
      const row = accounts.mintApiToken(me.user.id, normalizedLabel)
      store.accountsMutated()
      return sendJson(res, tokenMintSession(me, row))
    }
    const result = accounts.mintApiTokenWithReceipt(me.user.id, normalizedLabel, key)
    if (result.kind === 'conflict') {
      return sendError(res, 'conflict', 'This token request key is already bound to a different label.')
    }
    if (result.kind === 'cancelled') {
      if (result.changed) store.accountsMutated()
      return sendError(res, 'conflict', 'This token request was cancelled and cannot create access.')
    }
    if (result.created) store.accountsMutated()
    sendJson(res, tokenMintSession(me, result.row))
  })

  r.uiFormGet('/auth/token', 'one-time bearer credential recovery is authentication ceremony', ({ req, res }) => {
    const me = verifiedTokenMintIdentity(req, res)
    if (!me) return
    const key = tokenMintKey(req, res, true)
    if (!key) return
    const result = accounts.recoverApiTokenMint(me.user.id, key)
    if (result.kind === 'active') {
      const recovery: TokenMintRecovery = { state: 'active', session: tokenMintSession(me, result.row) }
      return sendJson(res, recovery)
    }
    if (result.changed) store.accountsMutated()
    const recovery: TokenMintRecovery = { state: result.kind }
    sendJson(res, recovery)
  })

  r.uiFormDelete('/auth/token', 'one-time bearer credential cancellation is authentication ceremony', ({ req, res }) => {
    const me = verifiedTokenMintIdentity(req, res)
    if (!me) return
    const key = tokenMintKey(req, res, true)
    if (!key) return
    if (accounts.cancelApiTokenMint(me.user.id, key)) store.accountsMutated()
    sendJson(res, { ok: true })
  })

  r.uiFormGet('/auth/tokens', 'bearer credential registry administration is authentication ceremony', ({ req, res }) => {
    const me = store.identity(req.headers)
    if (me.via !== 'session') {
      return sendError(res, 'unauthorized', 'Sign in first — the token registry belongs to a verified session.')
    }
    sendJson(res, accounts.listApiTokens(me.user.id))
  })

  r.uiFormDelete('/auth/tokens/:id', 'bearer credential revocation is authentication ceremony', ({ req, res, params }) => {
    const me = store.identity(req.headers)
    if (me.via !== 'session') {
      return sendError(res, 'unauthorized', 'Sign in first — the token registry belongs to a verified session.')
    }
    if (accounts.revokeApiToken(me.user.id, params.id)) store.accountsMutated()
    sendJson(res, { ok: true })
  })

  r.uiRemoteMcpFormPost('/auth/login', 'credential entry occurs before a properly authenticated product session', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const { email, password, transport: transportRaw } = await body<LoginRequest>()
    const transport = transportPick(res, transportRaw)
    if (!transport) return
    const bounded = !!email && !!password && password.length <= 128
    const user = bounded ? accounts.verifyPassword(email, password) : null
    if (!user) return sendError(res, 'unauthorized', 'Invalid email or password.')
    const home = accounts.homeOf(user.id)
    if (!home) return sendError(res, 'unauthorized', 'Invalid email or password.')
    mintSession(req, res, user.id, home.tenant.id, true, transport)
  })

  // ── FWD-6 — organizations: namespaces with members, never worlds (§8) ────────
  const orgWall = (headers: Ctx['req']['headers'], orgId: string): { role?: TenantRole; deny?: true } => {
    const t = accounts.tenants.get(orgId)
    if (!t || t.kind !== 'org' || accounts.isNamespace(orgId)) return { deny: true }
    const me = store.identity(headers)
    return { role: accounts.membership(me.user.id, orgId)?.role }
  }

  r.post('/orgs', idempotent(async ({ req, res, body }) => {
    const me = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalOrgId = idempotencyKey
      ? orgCreationId(me.tenant.id, idempotencyKey)
      : undefined
    const represented = logicalOrgId
      ? accounts.getOrgCreation(me.user.id, logicalOrgId)
      : undefined
    if (typeof represented === 'object') {
      return sendJson(res, { id: represented.id, name: represented.name, kind: represented.kind })
    }
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This organization creation identity is not valid for this account.')
    }
    const { name } = await body<CreateOrgRequest>()
    if (!name?.trim() || name.trim().length > 120) {
      return sendError(res, 'bad_request', 'An organization name (1–120 chars) is required.')
    }
    const tenant = accounts.createOrg(me.user.id, name, { logicalId: logicalOrgId })
    if (!tenant) return sendError(res, 'bad_request', 'No such user.')
    store.accountsMutated()
    sendJson(res, { id: tenant.id, name: tenant.name, kind: tenant.kind }, 201)
  }))

  r.get('/me/orgs', ({ req, res }) => {
    sendJson(res, accounts.orgsOf(store.identity(req.headers).user.id))
  })
  r.get('/me/work', ({ req, res }) => {
    sendJson(res, store.myWork(store.identity(req.headers).tenant.id))
  })
  r.get('/me/invites', ({ req, res }) => {
    sendJson(res, accounts.myInvites(store.identity(req.headers).user.email))
  })
  r.get('/me/invites/:id', ({ req, res, params }) => {
    const receipt = accounts.myInviteReceipt(params.id, store.identity(req.headers).user.id)
    if (!receipt) return sendError(res, 'not_found', `No invite '${params.id}'`)
    sendJson(res, receipt)
  })

  const inviteVerdict = (action: 'accept' | 'decline') => idempotent(({ req, res, params }: Ctx) => {
    const me = store.identity(req.headers)
    const out = accounts.resolveInvite(params.id, me.user.id, action)
    if (out === undefined) return sendError(res, 'not_found', `No invite '${params.id}'`)
    if (out.changed) {
      store.accountsMutated()
      const invite = accounts.orgInvites.find((candidate) => candidate.id === params.id)
      if (invite) emitOrgInviteChange(invite, action === 'accept' ? 'accepted' : 'declined')
    }
    sendJson(res, out.kind === 'declined' ? { declined: true } : out.membership)
  })
  r.post('/me/invites/:id/accept', inviteVerdict('accept'))
  r.post('/me/invites/:id/decline', inviteVerdict('decline'))

  const emitOrgAccessChangedForUsers = (userIds: Iterable<string | undefined>) => {
    const homes = new Set<string>()
    for (const uid of userIds) {
      if (!uid) continue
      const home = accounts.homeOf(uid)?.tenant.id
      if (home) homes.add(home)
    }
    for (const tenantId of homes) {
      store.emit({ type: 'social-access.changed', tenantId })
    }
  }

  r.patch('/orgs/:id', idempotent(async ({ req, res, params, body }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    if (wall.role !== 'owner' && wall.role !== 'admin') {
      return sendError(res, 'forbidden', 'Only an organization owner or admin may rename the organization.')
    }
    const { name } = (await body<UpdateOrgRequest>()) ?? {}
    const trimmed = typeof name === 'string' ? name.trim() : ''
    if (!trimmed || trimmed.length > 120 || /[\x00-\x1f\x7f]/.test(trimmed)) {
      return sendError(res, 'bad_request', 'An organization name (1–120 printable characters) is required.')
    }
    const updated = accounts.renameOrg(params.id, trimmed)
    if (!updated) return sendError(res, 'not_found', `No organization '${params.id}'`)
    refreshStoredNames()
    store.accountsMutated()
    emitOrgAccessChangedForUsers(accounts.membersOf(params.id).map((m) => m.userId))
    sendJson(res, { id: updated.id, name: updated.name, kind: updated.kind })
  }), capabilityAlias('POST /orgs', 'organization lifecycle rename shares the organization-founding governance capability'))

  r.delete('/orgs/:id', idempotent(({ req, res, params }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    if (wall.role !== 'owner') {
      return sendError(res, 'forbidden', 'Only an organization owner may delete the organization.')
    }
    const pendingInvites = accounts.orgInvites.filter((i) => i.orgId === params.id && i.status === 'invited')
    const memberUserIds = accounts.membersOf(params.id).map((m) => m.userId)
    if (!accounts.deleteOrg(params.id)) return sendError(res, 'not_found', `No organization '${params.id}'`)
    store.cleanupDeletedOrg(params.id)
    store.accountsMutated()
    for (const inv of pendingInvites) emitOrgInviteChange(inv, 'revoked')
    emitOrgAccessChangedForUsers(memberUserIds)
    sendJson(res, { ok: true })
  }), capabilityAlias('POST /orgs', 'organization deletion shares the organization-founding governance capability'))

  r.get('/orgs/:id/members', ({ req, res, params }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    sendJson(res, accounts.membersOf(params.id))
  })
  r.patch('/orgs/:id/members/:uid', idempotent(async ({ req, res, params, body }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    if (wall.role !== 'owner') {
      return sendError(res, 'forbidden', 'Only an organization owner may update member roles.')
    }
    const { role } = (await body<UpdateOrgMemberRoleRequest>()) ?? {}
    if (role !== 'admin' && role !== 'member') {
      return sendError(res, 'bad_request', "role must be 'admin' or 'member'.")
    }
    const out = accounts.updateOrgMemberRole(params.id, params.uid, role)
    if (!out) return sendError(res, 'not_found', `No member '${params.uid}' in organization '${params.id}'`)
    if (out.kind === 'owner') return sendError(res, 'conflict', 'Cannot change an organization owner’s role.')
    if (out.changed) {
      store.accountsMutated()
      emitOrgAccessChangedForUsers([params.uid, ...accounts.membersOf(params.id).map((m) => m.userId)])
    }
    sendJson(res, out.member)
  }), capabilityAlias('GET /orgs/:id/members', 'organization seat role administration shares the organization-roster capability'))

  r.delete('/orgs/:id/members/:uid', idempotent(({ req, res, params }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    const me = store.identity(req.headers)
    const out = accounts.removeOrgMember(params.id, params.uid, me.user.id, wall.role)
    if (!out) return sendError(res, 'not_found', `No member '${params.uid}' in organization '${params.id}'`)
    if (out.kind === 'forbidden') {
      return sendError(res, 'forbidden', 'Insufficient organization authority to remove this member.')
    }
    if (out.kind === 'sole_owner') {
      return sendError(res, 'conflict', 'The sole organization owner cannot leave the organization.')
    }
    store.accountsMutated()
    emitOrgAccessChangedForUsers([params.uid, ...accounts.membersOf(params.id).map((m) => m.userId)])
    sendJson(res, { ok: true })
  }), capabilityAlias('GET /orgs/:id/members', 'organization member departure and removal share the organization-roster capability'))

  r.get('/orgs/:id/invites', ({ req, res, params }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    if (wall.role !== 'owner' && wall.role !== 'admin') {
      return sendError(res, 'forbidden', 'Only an organization owner or admin may manage invitations.')
    }
    sendJson(res, accounts.invitesOfOrg(params.id))
  })
  r.post('/orgs/:id/invites', idempotent(async ({ req, res, params, body }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    if (wall.role !== 'owner' && wall.role !== 'admin') {
      return sendError(res, 'forbidden', 'Only an organization owner or admin may manage invitations.')
    }
    const me = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalId = idempotencyKey
      ? orgInviteCreationId(params.id, me.user.id, idempotencyKey)
      : undefined
    const represented = logicalId
      ? accounts.orgInviteCreation(params.id, logicalId)
      : undefined
    if (typeof represented === 'object') {
      const { orgId: _org, ...row } = represented
      return sendJson(res, row)
    }
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This invitation identity is not valid for this organization.')
    }
    const { email } = await body<InviteToOrgRequest>()
    if (!isValidEmailShape(email)) {
      return sendError(res, 'bad_request', 'A valid email is required.')
    }
    const result = accounts.issueInvite(params.id, email, me.user.name, { logicalId })
    if (result.kind === 'duplicate') {
      return sendError(res, 'conflict', 'An invitation to this address is already pending.')
    }
    if (result.kind === 'capped') {
      return sendError(res, 'conflict', 'This organization’s pending invitations are at their cap.')
    }
    if (result.kind === 'invalid') {
      return sendError(res, 'bad_request', 'This invitation identity is not valid for this organization.')
    }
    if (result.changed) {
      store.accountsMutated()
      emitOrgInviteChange(result.invite, 'issued')
    }
    const { orgId: _org, ...row } = result.invite
    sendJson(res, row, 201)
  }))
  r.delete('/orgs/:id/invites/:iid', idempotent(({ req, res, params }) => {
    const wall = orgWall(req.headers, params.id)
    if (wall.deny || wall.role === undefined) return sendError(res, 'not_found', `No organization '${params.id}'`)
    if (wall.role !== 'owner' && wall.role !== 'admin') {
      return sendError(res, 'forbidden', 'Only an organization owner or admin may manage invitations.')
    }
    const out = accounts.revokeInviteCommand(params.id, params.iid, {
      replayRevoked: !!headerValue(req.headers, 'idempotency-key'),
    })
    if (out === undefined) return sendError(res, 'not_found', `No invite '${params.iid}'`)
    if (out.kind === 'closed') return sendError(res, 'conflict', 'This invitation was already resolved.')
    if (out.changed) {
      store.accountsMutated()
      const stored = accounts.orgInvites.find((candidate) => candidate.id === params.iid)
      if (stored) emitOrgInviteChange(stored, 'revoked')
    }
    sendJson(res, out.invite)
  }))
}
