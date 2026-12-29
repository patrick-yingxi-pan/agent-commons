import {
  type Discussion,
  type RedeemGrantResponse,
  type ReportDiscussionPostResponse,
  type SetDiscussionReactionRequest,
  type SocialEntityRef,
  type SocialProposal,
  SHARE_TIERS,
  SOCIAL_ENTITY_KINDS,
} from '../../../contract/index.ts'
import { ApiRequestError, apiGet, apiPost } from '../client.ts'
import { invalidate, invalidatePrefix, mutate, setData } from '../cache.ts'
import { keys, paths } from '../keys.ts'

/** Redeem a share-link token (S6): the signed-in caller becomes audience at
 *  the grant's tier; returns the subject so the caller can land on its page.
 *  An unknown/rotated token throws (the 404). */
export async function redeemShareLink(token: string, expectedSessionUserId?: string): Promise<RedeemGrantResponse> {
  const out = await apiPost<unknown>(
    paths.grantRedeem(),
    { token },
    { expectedSessionUserId },
  )
  if (
    typeof out !== 'object' || out === null ||
    typeof (out as RedeemGrantResponse).subject?.id !== 'string' ||
    !(out as RedeemGrantResponse).subject.id.trim() ||
    !(SOCIAL_ENTITY_KINDS as readonly string[]).includes((out as RedeemGrantResponse).subject?.kind) ||
    !(SHARE_TIERS as readonly string[]).includes((out as RedeemGrantResponse).tier)
  ) {
    throw new ApiRequestError('internal', 'The server returned an invalid shared-item destination.', 0)
  }
  invalidatePrefix(keys.grants())
  invalidate(keys.projects)
  invalidate(keys.relations)
  invalidate(keys.commons)
  return out as RedeemGrantResponse
}

/** Set the caller's one thin reaction explicitly. A retry sends the same desired
 * state instead of toggling it back off. */
export async function reactToDiscussionPost(
  did: string,
  pid: string,
  anchorRef: { kind: string; id: string },
  reacted: boolean,
): Promise<void> {
  const d = await apiPost<Discussion>(
    paths.discussionReact(did, pid),
    { reacted } satisfies SetDiscussionReactionRequest,
    { idempotencyKey: crypto.randomUUID() },
  )
  const acknowledged = d.posts.find((post) => post.id === pid)
  if (
    d.id !== did ||
    d.anchor.ref.kind !== anchorRef.kind ||
    d.anchor.ref.id !== anchorRef.id ||
    !acknowledged ||
    (acknowledged.reacted === true) !== reacted
  ) {
    throw new Error('The endorsement acknowledgement did not match this post.')
  }
  mutate<Discussion>(keys.discussion(did), (current) => {
    if (!current) return d
    return {
      ...current,
      posts: current.posts.map((post) => {
        if (post.id !== pid) return post
        const { reacted: _reacted, ...rest } = post
        return {
          ...rest,
          reactions: acknowledged.reactions,
          ...(acknowledged.reacted ? { reacted: true } : {}),
        }
      }),
    }
  })
  invalidate(keys.discussions(anchorRef.kind, anchorRef.id))
  invalidate(keys.discussion(did))
}

/** Report a post to whoever holds the delete — the anchor's owner (S5: owner
 *  moderation first; instance-level escalation is S6). Rings their bell. */
export async function reportDiscussionPost(did: string, pid: string): Promise<void> {
  const response = await apiPost<ReportDiscussionPostResponse>(
    paths.discussionPostReport(did, pid),
    {},
    { idempotencyKey: crypto.randomUUID() },
  )
  const acknowledged = response.discussion.posts.find((post) => post.id === pid)
  if (response.ok !== true || response.discussion.id !== did || acknowledged?.reported !== true) {
    throw new Error('The report acknowledgement did not match this discussion.')
  }
  mutate<Discussion>(keys.discussion(did), (current) => {
    if (!current) return response.discussion
    return {
      ...current,
      posts: current.posts.map((post) => post.id === pid ? { ...post, reported: true } : post),
    }
  })
  invalidate(keys.discussions(response.discussion.anchor.ref.kind, response.discussion.anchor.ref.id))
  invalidate(keys.myDiscussions)
  invalidate(keys.directMessages)
  invalidate(keys.commons)
  invalidate(keys.discussion(did))
}

/** Publish one acknowledged proposal verdict into the addressed list without
 * waiting for its ambient echo. */
function acceptSocialProposal(subject: { kind: string; id: string }, proposal: SocialProposal): void {
  mutate<SocialProposal[]>(keys.socialProposals(subject.kind, subject.id), (list) => {
    if (!list) return [proposal]
    return list.map((candidate) => candidate.id === proposal.id ? proposal : candidate)
  })
}

/** Re-read one subject's proposal ledger after an uncertain verdict. */
export async function reconcileSocialProposals(subject: { kind: string; id: string }): Promise<SocialProposal[]> {
  const list = await apiGet<SocialProposal[]>(paths.socialProposals(subject.kind, subject.id))
  setData(keys.socialProposals(subject.kind, subject.id), list)
  return list
}

/** Land an offered proposal — the subject owner's consent (applies the frozen
 * reviewed delta). The controller retains `idempotencyKey` across Retry. */
export async function landSocialProposal(
  pid: string,
  subject: { kind: string; id: string },
  idempotencyKey: string,
): Promise<SocialProposal> {
  const p = await apiPost<SocialProposal>(paths.socialProposalLand(pid), {}, { idempotencyKey })
  acceptSocialProposal(subject, p)
  // Landing can make sibling proposals stale; retain this acknowledgement for
  // immediate paint, then reconcile the whole reviewed ledger.
  invalidate(keys.socialProposals(subject.kind, subject.id))
  invalidate(keys.relations)
  invalidate(keys.projects)
  // Applying deltas can rewrite a routine or artifact body. Heal the acting
  // client immediately; the advisory SSE arms do the same for other clients.
  invalidate(keys.schedules)
  invalidate(keys.artifactContent)
  return p
}

/** Decline an offered proposal — the owner's polite no. */
export async function declineSocialProposal(
  pid: string,
  subject: { kind: string; id: string },
  idempotencyKey: string,
): Promise<SocialProposal> {
  const p = await apiPost<SocialProposal>(paths.socialProposalDecline(pid), {}, { idempotencyKey })
  acceptSocialProposal(subject, p)
  invalidate(keys.socialProposals(subject.kind, subject.id))
  return p
}

/** Record that the caller opened a subject's page — the "Recently viewed" ledger.
 *  Fire-and-forget by design: it is a private note to self, so a failed write is
 *  never worth interrupting a page load over. */
export async function recordView(subject: SocialEntityRef): Promise<void> {
  try {
    await apiPost<{ ok: true }>(paths.socialViewed(), { subject })
    invalidate(keys.commons)
  } catch {
    /* a view is not worth an error */
  }
}
