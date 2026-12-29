/** Shared route helpers, dependencies, and rate-limit scoping for modular route groups. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  Agent,
  BudgetWindow,
  Contribution,
  Identity,
  ModelProvider,
  Session,
  SessionWorkspace,
  SocialEntityKind,
  SocialEntityRef,
  ToolActivity,
} from '../../contract/index.ts'
import { SOCIAL_ENTITY_KINDS } from '../../contract/index.ts'
import { accounts, type StoredOrgInvite } from '../accounts.ts'
import { agentPerson } from '../agentPerson.ts'
import { AUTOMATION_RUNTIME_UNAVAILABLE, automationRuntimeMode, type AutomationFixtureKind } from '../automationRuntime.ts'
import type { ReplySession } from '../generate.ts'
import { headerValue, sendError, sendJson, type Ctx } from '../http/respond.ts'
import type { Router } from '../http/router.ts'
import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IdempotencyCache,
  IdempotencyCapacityError,
  IdempotencyConflictError,
  captureResponse,
  idempotencyPrincipalKey,
  idempotencyRequestFingerprint,
  idempotencyRequestScope,
  replayResponse,
  type CachedResponse,
} from '../idempotency.ts'
import { orgInviteAddressAudience } from '../orgInviteCreationIdentity.ts'
import { MAX_PAGE_LIMIT, pageParams, paginate } from '../pagination.ts'
import { store } from '../store/index.ts'
import type { ReplayVisibility } from './replayVisibility.ts'

export type IdempotentWrapper = (
  handler: (ctx: Ctx) => void | Promise<void>,
  visible?: ReplayVisibility,
  replayCurrent?: (ctx: Ctx, response: CachedResponse) => void,
) => (ctx: Ctx) => Promise<void>

export interface RouterDeps {
  r: Router
  idempotent: IdempotentWrapper
  accountTransitionSourceMatches: (req: IncomingMessage, res: ServerResponse) => boolean
  sendList: <T>(res: Ctx['res'], url: URL, items: T[], keyOf: (item: T) => string) => void
  denyForeignEntry: <T extends { id: string; tenantId?: string }>(
    req: IncomingMessage,
    res: ServerResponse,
    id: string,
    visible: (tenantId: string) => T[],
    label: string,
  ) => boolean
  denyForeignSession: (req: IncomingMessage, res: ServerResponse, id: string) => boolean
  commissionActorDenied: (
    req: IncomingMessage,
    res: ServerResponse,
    holder: string,
    actedProjectId?: string,
  ) => boolean
  projectHiddenFrom: (req: IncomingMessage, projectId: string) => boolean
  agentCreationPerson: (who: ReturnType<typeof store.identity>) => string | undefined
  emitOrgInviteChange: (
    invite: StoredOrgInvite,
    change: 'issued' | 'accepted' | 'declined' | 'revoked',
  ) => void
  startedAt: number
  requestsByMethod: Map<string, number>
  activeCompactions: Set<string>
  registerBridgeCreationSecretRoute: () => void
  registerBridgeRotateSecretRoute: () => void
  registerOriginalImageAssetRoute: () => void
  registerToolActivityEligibilityRoute: () => void
  sessionImagesAttachable: (
    ws: Pick<SessionWorkspace, 'attachments'>,
    params: Record<string, string>,
    tenantId: string,
  ) => boolean
  replySessionInput: (known: Session) => ReplySession
  checkTurnSpendLimit: (
    agent: Agent,
    providerFace: ModelProvider | undefined,
    tenantId: string,
  ) => BudgetWindow | null
  checkCompactionSpendLimit: (
    agent: Agent,
    providerFace: ModelProvider | undefined,
    tenantId: string,
  ) => BudgetWindow | null
  runApprovedMcpTool: (
    forms: boolean,
    sessionId: string,
    tenantId: string,
    running: ToolActivity,
    userId: string,
  ) => Promise<Parameters<typeof store.settleMcpToolActivityExecution>[4]>
}

export type RateLimitRouteBucket = 'auth' | 'bridges' | 'relay' | 'a2a' | 'other'

export function rateLimitRouteBucket(pathname: string): RateLimitRouteBucket {
  if (pathname === '/auth' || pathname.startsWith('/auth/')) return 'auth'
  if (pathname === '/bridges' || pathname.startsWith('/bridges/')) return 'bridges'
  if (pathname === '/relay' || pathname.startsWith('/relay/')) return 'relay'
  if (pathname === '/a2a' || pathname.startsWith('/a2a/')) return 'a2a'
  return 'other'
}

/** Non-cryptographic 64-bit FNV-1a bucket tag used solely to partition
 *  machine-edge rate-limit buckets without hashing credentials through crypto digests. */
function fnv1a64Hex(input: string): string {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const mask = 0xffffffffffffffffn
  const limit = Math.min(input.length, 128)
  for (let i = 0; i < limit; i += 1) {
    hash ^= BigInt(input.charCodeAt(i))
    hash = (hash * prime) & mask
  }
  return hash.toString(16).padStart(16, '0')
}

/** Authenticated principals meter per tenant. Unauthenticated `/auth/*` and
 *  general anonymous routes meter strictly per `(routeBucket, remoteIp)` so a
 *  caller cannot rotate `Authorization` headers to bypass login rate limits, while
 *  machine-edge daemon buckets (`bridges`, `relay`, `a2a`) isolate distinct
 *  daemon bearers from one another and from login traffic. */
export function rateLimitKeyFor(req: IncomingMessage, pathname: string, identity: Identity): string {
  if (identity.via !== 'default' && identity.tenant.id !== 'tenant-anonymous') {
    return identity.tenant.id
  }
  const bucket = rateLimitRouteBucket(pathname)
  if (bucket === 'bridges' || bucket === 'relay' || bucket === 'a2a') {
    const authz = headerValue(req.headers, 'authorization')
    const bearer = authz ? /^Bearer\s+(\S+)/i.exec(authz.trim())?.[1] : undefined
    const edgeToken = bearer || headerValue(req.headers, 'x-bridge-token')?.trim()
    if (edgeToken) {
      return `anon:${bucket}:bearer:${fnv1a64Hex(edgeToken)}`
    }
  }
  const remote = (req as { socket?: { remoteAddress?: string } }).socket?.remoteAddress?.trim() || 'local'
  return `anon:${bucket}:ip:${remote}`
}

export function createIdempotent(idem: IdempotencyCache): IdempotentWrapper {
  return (handler, visible, replayCurrent) =>
    async (ctx: Ctx): Promise<void> => {
      const replay = (response: CachedResponse): void => {
        if (response.status >= 200 && response.status < 300 && visible && !visible(ctx, response)) {
          return sendError(ctx.res, 'not_found', 'This saved response is no longer available. Review the current workspace state.')
        }
        if (response.status >= 200 && response.status < 300 && replayCurrent) return replayCurrent(ctx, response)
        replayResponse(ctx.res, response)
      }
      const key = headerValue(ctx.req.headers, 'idempotency-key')
      if (!key) return handler(ctx)
      if (key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
        return sendError(ctx.res, 'bad_request', `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters.`)
      }
      const identity = store.identity(ctx.req.headers)
      const cacheKey = idempotencyPrincipalKey(identity.user.id, identity.tenant.id, key)
      const method = ctx.req.method ?? ''
      const target = `${ctx.url.pathname}${ctx.url.search}`
      const scope = idempotencyRequestScope(method, target)
      try {
        const completed = idem.replay(cacheKey, scope)
        if (completed) return replay(completed)
        const parsedBody = await ctx.body<unknown>()
        const bufferedBody = async <T>(): Promise<T> => parsedBody as T
        const fingerprint = idempotencyRequestFingerprint(method, target, parsedBody)
        const result = await idem.execute(cacheKey, scope, fingerprint, async () => {
          const cap = captureResponse(ctx.res)
          await handler({ ...ctx, res: cap.res, body: bufferedBody })
          return cap.record()
        })
        if (result.replayed && result.response) replay(result.response)
      } catch (error) {
        if (error instanceof IdempotencyConflictError) {
          return sendError(ctx.res, 'conflict', error.message)
        }
        if (error instanceof IdempotencyCapacityError) {
          ctx.res.setHeader('Retry-After', '1')
          return sendError(ctx.res, 'limit_exceeded', 'Too many idempotent requests are in flight. Retry shortly.')
        }
        throw error
      }
    }
}

export function gate(res: ServerResponse, feature: 'localFs' | 'localGit' | 'osPicker' | 'clipboard'): boolean {
  if (store.can(feature)) return true
  sendError(res, 'capability_unavailable', `'${feature}' needs the native backend; this is a remote web server.`)
  return false
}

export function sendContribution(res: ServerResponse, contribution: Contribution, who: ReturnType<typeof store.identity>): void {
  const current = store.contributionForViewer(contribution.projectId, contribution.id, who.tenant.id, who.user.id)
  if (current) sendJson(res, current)
  else sendError(res, 'not_found', `No contribution '${contribution.id}'`)
}

export function replayContribution(ctx: Ctx, response: CachedResponse): void {
  const contribution = JSON.parse(response.body) as Contribution
  ctx.res.setHeader('idempotency-replayed', 'true')
  sendContribution(ctx.res, contribution, store.identity(ctx.req.headers))
}

export function socialRef(v: unknown): SocialEntityRef | undefined {
  const o = v as { kind?: unknown; id?: unknown } | null | undefined
  if (!o || typeof o.id !== 'string' || !o.id) return undefined
  if (typeof o.kind !== 'string' || !(SOCIAL_ENTITY_KINDS as readonly string[]).includes(o.kind)) return undefined
  return { kind: o.kind as SocialEntityKind, id: o.id }
}

export function socialRefFromQuery(url: URL): SocialEntityRef | undefined {
  return socialRef({ kind: url.searchParams.get('kind') ?? '', id: url.searchParams.get('id') ?? '' })
}

export function fixtureAutomation(kind: AutomationFixtureKind, handler: (ctx: Ctx) => void | Promise<void>) {
  return (ctx: Ctx) => {
    if (automationRuntimeMode() !== 'fixture') {
      return sendError(ctx.res, 'capability_unavailable', AUTOMATION_RUNTIME_UNAVAILABLE[kind])
    }
    return handler(ctx)
  }
}

export function accountTransitionSourceMatches(req: IncomingMessage, res: ServerResponse): boolean {
  const expected = headerValue(req.headers, 'x-account-transition-source')
  if (expected === undefined) return true
  const me = store.identity(req.headers)
  const current = me.via === 'session' ? `session:${me.user.id}` : 'unsigned'
  if (expected === current) return true
  sendError(res, 'conflict', 'The current account changed before this action arrived.')
  return false
}

export function sendList<T>(res: Ctx['res'], url: URL, items: T[], keyOf: (item: T) => string): void {
  const pp = pageParams(url)
  if (pp === 'invalid') {
    return sendError(res, 'bad_request', `limit must be an integer 1..${MAX_PAGE_LIMIT}`)
  }
  sendJson(res, pp ? paginate(items, keyOf, pp) : items)
}

export function denyForeignEntry<T extends { id: string; tenantId?: string }>(
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
  visible: (tenantId: string) => T[],
  label: string,
): boolean {
  const tenantId = store.identity(req.headers).tenant.id
  const entry = visible(tenantId).find((e) => e.id === id)
  const writable =
    entry !== undefined &&
    (entry.tenantId === tenantId ||
      (entry.tenantId === undefined && tenantId === store.defaultTenantId()))
  if (!writable) {
    sendError(res, 'not_found', `No ${label} '${id}'`)
    return true
  }
  return false
}

export function denyForeignSession(req: IncomingMessage, res: ServerResponse, id: string): boolean {
  const session = store.getSession(id)
  if (session && !store.sessionVisibleToTenant(session, store.identity(req.headers).tenant.id)) {
    sendError(res, 'not_found', `No session '${id}'`)
    return true
  }
  return false
}

export function commissionActorDenied(
  req: IncomingMessage,
  res: ServerResponse,
  holder: string,
  actedProjectId?: string,
): boolean {
  const owner = store.commissionOwnerTenant(holder)
  if (owner === undefined) return false
  const commission = store.getCommission(holder)
  if (actedProjectId !== undefined && commission?.projectId !== actedProjectId) {
    sendError(res, 'forbidden', `Commission '${holder}' is not a Contributor on this Project`)
    return true
  }
  const tenantId = store.identity(req.headers).tenant.id
  if (owner !== tenantId) {
    sendError(res, 'forbidden', `You may not act as commission '${holder}'`)
    return true
  }
  const project = commission?.projectId ? store.findProject(commission.projectId) : undefined
  const projectOwner = project?.tenantId ?? store.defaultTenantId()
  if (owner !== projectOwner && project?.shared !== true) {
    sendError(res, 'forbidden', `Commission '${holder}' may not act on this Project (it is not shared)`)
    return true
  }
  return false
}

export function projectHiddenFrom(req: IncomingMessage, projectId: string): boolean {
  const tenantId = store.identity(req.headers).tenant.id
  return !store.grantSubjectVisible({ kind: 'project', id: projectId }, tenantId)
}

export function agentCreationPerson(who: ReturnType<typeof store.identity>): string | undefined {
  return agentPerson(who, store.capabilities().features.authGate)
}

export function emitOrgInviteChange(
  invite: StoredOrgInvite,
  change: 'issued' | 'accepted' | 'declined' | 'revoked',
): void {
  const parties = new Set<string>()
  for (const seat of accounts.memberships) {
    if (seat.home || seat.tenantId !== invite.orgId || seat.role !== 'owner') continue
    const ownerHome = accounts.homeOf(seat.userId)?.tenant.id
    if (ownerHome) parties.add(ownerHome)
  }
  store.emit({
    type: 'org.invitation.changed',
    orgId: invite.orgId,
    change,
    parties: [...parties],
    addressAudience: orgInviteAddressAudience(invite.email),
  })
}
