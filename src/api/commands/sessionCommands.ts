import type {
  DeleteSessionRequest,
  Session,
  SessionContextState,
  SessionMetadataPatch,
  SessionPreferences,
  UpdateSessionContextStateRequest,
  UpdateSessionPreferencesRequest,
  UpdateSessionRequest,
} from '../../../contract/index.ts'
import type { Identity } from '../../../contract/identity.ts'
import { AccountSwitchedError, ApiRequestError, apiDelete, apiGet, apiPatch, apiPost } from '../client.ts'
import { accountGeneration } from '../account.ts'
import { invalidate, mutate, peek, setData } from '../cache.ts'
import { keys, paths } from '../keys.ts'
import { MESSAGE_PAGE_SIZE } from '../sessionPaging.ts'
import { shouldAcceptEntityRevision } from '../entityRevision.ts'

// Bind first-party session writes to the principal visible when intent is
// dispatched. Cookie changes in another tab must not move captured content to
// a different account before this tab learns about that transition.
function sessionWriteSourceForSession(expectedSessionUserId?: string | null, freezeWhenAbsent = false) {
  if (freezeWhenAbsent) return expectedSessionUserId === undefined ? {} : { expectedSessionUserId }
  if (expectedSessionUserId !== undefined) return { expectedSessionUserId }
  const me = peek<Identity>(keys.me)
  return me ? { expectedSessionUserId: me.via === 'session' ? me.user.id : null } : {}
}

// ── Sessions (the conversation, server-owned) ───────────────────────────────

/** Materialize a draft into a real persisted session on its first send. The
 *  server owns the id (deriving it from a logical key when supplied) and titles
 *  the row from the first message; we prime the caches so the controller can
 *  resolve the new session immediately and the sidebar shows it. */
export interface CreateSessionOptions {
  agentId?: string
  providerId?: string
  modelId?: string
  idempotencyKey?: string
  /** Commit the title seed as an unresolved first user turn in the same durable
   *  write as the Session. Reserved for recovery-safe handoffs; an ordinary
   *  draft still lets the send route append its first turn. */
  persistFirstMessage?: true
  /** The identity visible when this draft send began; retries reuse it. */
  expectedSessionUserId?: string | null
  /** Preserve an uncached source as absent across automatic same-key retries. */
  freezeSessionWriteSource?: true
}

export async function createSession(
  firstMessage?: string,
  options: CreateSessionOptions = {},
): Promise<Session> {
  const session = await apiPost<Session>(
    paths.sessions,
    {
      firstMessage,
      agentId: options.agentId,
      providerId: options.providerId,
      modelId: options.modelId,
      persistFirstMessage: options.persistFirstMessage,
    },
    { idempotencyKey: options.idempotencyKey, ...sessionWriteSourceForSession(options.expectedSessionUserId, options.freezeSessionWriteSource) },
  )
  setData(keys.session(session.id), session)
  invalidate(keys.sessions)
  return session
}

/** Read a session's newest bounded thread tail from the server (the system of
 *  record) and prime the cache. The controller calls this on select; older pages
 *  are requested explicitly and merged in its keyed conversation store. */
export async function loadSession(id: string, signal?: AbortSignal): Promise<Session> {
  const issuedGeneration = accountGeneration()
  const session = await apiGet<Session>(paths.session(id, { limit: MESSAGE_PAGE_SIZE }), { signal })
  if (signal?.aborted) throw new ApiRequestError('internal', 'Session read aborted before publication.', 0)
  if (accountGeneration() !== issuedGeneration) throw new AccountSwitchedError('switched before session publication')
  setData(keys.session(id), session)
  return session
}

/** Continue a session's message stream toward its beginning. Deliberately does
 *  not replace the by-id cache: that cache represents the newest projection
 *  used by ownership/title readers, while the controller owns page merging. */
export function loadEarlierSession(id: string, cursor: string): Promise<Session> {
  return apiGet<Session>(paths.session(id, { limit: MESSAGE_PAGE_SIZE, cursor }))
}

/** Commit a session's effect-mediation bindings and visible workspace through
 * one atomic server transaction. The controller acknowledgement-gates its local
 * projection and owns serialized retry; this door only transports the contract
 * and refreshes the two read projections. */
export async function updateSessionContextState(
  id: string,
  request: UpdateSessionContextStateRequest,
  expectedSessionUserId?: string | null,
): Promise<SessionContextState> {
  const explicitSource = arguments.length >= 3
  const next = await apiPatch<SessionContextState>(paths.sessionContextState(id), request, sessionWriteSourceForSession(expectedSessionUserId, explicitSource))
  setData(keys.sessionContexts(id), next.contexts)
  // The open controller lands the acknowledged workspace directly. Other
  // readers reconcile through the bounded session projection / ambient event.
  invalidate(keys.session(id))
  return next
}

/** Persist this viewer's panel intent. Presentation preferences are deliberately
 * separate from the shared session PATCH: collaborators may view the same
 * conversation differently. The controller owns optimistic/offline retry. */
export function patchSessionPreferences(
  id: string,
  request: UpdateSessionPreferencesRequest,
): Promise<SessionPreferences> {
  return apiPatch<SessionPreferences>(paths.sessionPreferences(id), request)
}

// ── Sessions (the sidebar row menu's edits) ─────────────────────────────────

/** Project an acknowledged session-metadata response into every live cache
 * without replacing the bounded transcript/workspace carried by a by-id read. */
export function acceptSessionMetadata(session: Session): void {
  const merge = (current: Session): Session =>
    shouldAcceptEntityRevision(current.metadataRevision, session.metadataRevision)
      ? {
          ...current,
          title: session.title,
          status: session.status,
          pinned: session.pinned,
          agentId: session.agentId,
          providerId: session.providerId,
          modelId: session.modelId,
          updatedAt: session.updatedAt,
          metadataRevision: session.metadataRevision,
        }
      : current
  mutate<Session[]>(keys.sessions, (list) =>
    (list ?? []).map((candidate) => (candidate.id === session.id ? merge(candidate) : candidate)),
  )
  mutate<Session>(keys.session(session.id), (current) => merge(current ?? session))
}

/** Patch a session's row fields with the revision the controller read. The
 * controller owns serialization/retry; this backend door transports one
 * logical mutation and publishes only its acknowledged response. */
export async function patchSession(
  id: string,
  patch: SessionMetadataPatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<Session> {
  const session = await apiPatch<Session>(
    paths.session(id),
    { ...patch, expectedRevision } satisfies UpdateSessionRequest,
    { idempotencyKey },
  )
  acceptSessionMetadata(session)
  // A model pick changes what the usage gauge measures against (the provider-
  // sourced context window) — refresh the snapshot the composer strip reads.
  if (patch.providerId !== undefined || patch.modelId !== undefined) invalidate(keys.usage(id))
  return session
}

/** Delete one reviewed conversation row. The controller owns retry,
 * reconciliation, and pane eviction; this door publishes absence only after
 * the server acknowledges the pinned logical mutation. */
export async function deleteSession(
  id: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(
    paths.session(id),
    { expectedRevision } satisfies DeleteSessionRequest,
    { idempotencyKey },
  )
  mutate<Session[]>(keys.sessions, (list) => (list ?? []).filter((session) => session.id !== id))
  invalidate(keys.session(id))
}
