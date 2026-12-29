import type {
  ContextStatus,
  ContextTypeId,
  DeleteSavedContextRequest,
  PushRecentRequest,
  RecentsSnapshot,
  SavedContext,
  SavedContextsSnapshot,
  SetConnectorStatusRequest,
} from '../../../contract/index.ts'
import { ApiRequestError, apiDelete, apiGet, apiPatch, apiPost } from '../client.ts'
import { invalidate, mutate, peek, setData } from '../cache.ts'
import { keys, paths } from '../keys.ts'
import { mergeSavedContextConnection, mergeSavedContextConnectionSnapshot } from '../savedContextRevision.ts'

// ── Saved contexts (the Contexts page) ──────────────────────────────────────

/** Publish one status acknowledgement through its orthogonal monotonic fence.
 * A removed row is never resurrected by a late response. */
function acceptSavedContextConnection(incoming: SavedContext): SavedContext {
  const current = peek<SavedContextsSnapshot>(keys.savedContexts)
    ?.contexts.find((context) => context.id === incoming.id)
  const accepted = current ? mergeSavedContextConnection(current, incoming) : incoming
  mutate<SavedContextsSnapshot>(keys.savedContexts, (snapshot) =>
    snapshot
      ? mergeSavedContextConnectionSnapshot(snapshot, incoming.id, incoming)
      : snapshot as unknown as SavedContextsSnapshot,
  )
  return accepted
}

/** Re-read only one Context connection after conflict or uncertainty. The GET is
 * a full registry for API compatibility, but applying it cannot rewind sibling
 * rows or resurrect a locally acknowledged removal. */
export async function reconcileSavedContextConnection(id: string): Promise<SavedContext | undefined> {
  const incomingSnapshot = await apiGet<SavedContextsSnapshot>(paths.savedContexts)
  const incoming = incomingSnapshot.contexts.find((context) => context.id === id)
  const currentSnapshot = peek<SavedContextsSnapshot>(keys.savedContexts)
  if (!currentSnapshot) {
    setData(keys.savedContexts, incomingSnapshot)
    return incoming
  }
  mutate<SavedContextsSnapshot>(keys.savedContexts, (snapshot) =>
    snapshot
      ? mergeSavedContextConnectionSnapshot(snapshot, id, incoming)
      : snapshot as unknown as SavedContextsSnapshot,
  )
  return incoming
}

/** Transport one revision-checked connect/disconnect intent. The controller
 * owns serialization and recovery; this door publishes only acknowledged state. */
export async function patchSavedContextConnection(
  id: string,
  status: ContextStatus,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<SavedContext> {
  const snapshot = await apiPatch<SavedContextsSnapshot>(
    paths.savedContext(id),
    { status, expectedRevision } satisfies SetConnectorStatusRequest,
    { idempotencyKey },
  )
  const incoming = snapshot.contexts.find((context) => context.id === id)
  if (!incoming) throw new ApiRequestError('internal', 'The updated context was missing from its acknowledgement.', 500)
  return acceptSavedContextConnection(incoming)
}

/** Delete one reviewed reusable setup. The controller owns confirmation,
 * retry, and lost-ack reconciliation; absence is published only after the
 * server acknowledges the pinned logical mutation. */
export async function deleteSavedContext(
  id: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(
    paths.savedContext(id),
    { expectedRevision } satisfies DeleteSavedContextRequest,
    { idempotencyKey },
  )
  mutate<SavedContextsSnapshot>(keys.savedContexts, (snapshot) =>
    snapshot
      ? mergeSavedContextConnectionSnapshot(snapshot, id, undefined)
      : snapshot as unknown as SavedContextsSnapshot,
  )
}

// ── Recents (Add-context shortcut lists) ────────────────────────────────────

/** Promote an id to the front of its type's recents (non-evicting). Optimistic
 *  so the quick list flips instantly, then POSTs the canonical write (the server
 *  broadcasts recents.changed, reconciling this + any other client). */
export function pushRecentId(type: ContextTypeId, id: string): void {
  mutate<RecentsSnapshot>(keys.recents, (snap) => {
    if (!snap) return snap as unknown as RecentsSnapshot
    const cur = snap[type] ?? []
    return { ...snap, [type]: [id, ...cur.filter((x) => x !== id)] }
  })
  apiPost(paths.recentsType(type), { id } satisfies PushRecentRequest).catch(() => invalidate(keys.recents))
}
