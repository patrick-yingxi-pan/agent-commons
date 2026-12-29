/** Social grants, stateless share-link preview, discussions, Commons feed, and social proposals routes. */
import type {
  CommonsLikeState,
  CreateGrantRequest,
  DeleteDiscussionPostRequest,
  DeleteDiscussionPostResponse,
  MarkDiscussionReadRequest,
  OpenDiscussionRequest,
  OpenProposalRequest,
  PostToDiscussionRequest,
  RecordViewRequest,
  ReportDiscussionPostResponse,
  SetCommonsLikeRequest,
  SetDiscussionReactionRequest,
  SetDiscussionStateRequest,
  SetFollowRequest,
  SetSocialWatchRequest,
  SocialCapability,
} from '../../contract/index.ts'
import { MAX_DISCUSSION_POSTS, isAnchorLocus } from '../../contract/index.ts'
import { discussionPostId } from '../discussionPostIdentity.ts'
import { headerValue, sendError, sendJson } from '../http/respond.ts'
import { socialProposalCreationId } from '../socialProposalCreationIdentity.ts'
import { store } from '../store/index.ts'
import { socialRef, socialRefFromQuery, type RouterDeps } from './context.ts'
import { discussionReplayVisible, grantReplayVisible, proposalReplayVisible } from './replayVisibility.ts'

export function registerSocialRoutes(deps: RouterDeps): void {
  const { r, idempotent, accountTransitionSourceMatches } = deps

  // ── Social-layer grants (S1 — docs/design/social-layer.md) ──────────────────
  r.get('/grants', ({ req, res, url }) => {
    const ref = socialRefFromQuery(url)
    if (!ref) return sendError(res, 'bad_request', 'kind (a social entity kind) and id are required')
    const tenant = store.identity(req.headers).tenant.id
    if (!store.grantSubjectVisible(ref, tenant)) return sendError(res, 'not_found', `No ${ref.kind} '${ref.id}'`)
    sendJson(res, store.listGrants(ref, tenant))
  })
  r.post('/grants', idempotent(async ({ req, res, body }) => {
    const input = await body<CreateGrantRequest>()
    if (!input?.subject?.kind || !input.subject.id || !input.audience?.kind || !input.tier) {
      return sendError(res, 'bad_request', 'subject {kind,id}, audience, and tier are required')
    }
    const tenant = store.identity(req.headers).tenant.id
    const out = store.createGrant(input, tenant)
    if (out === undefined) return sendError(res, 'not_found', `No ${input.subject.kind} '${input.subject.id}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the subject’s owner may share it')
    if (out === 'invalid') return sendError(res, 'bad_request', 'a valid tier and a known principal/org audience are required (link audiences arrive with the public phase; discussion subjects with S2)')
    if (out === 'capped') return sendError(res, 'conflict', 'This resource’s grant roster is at its cap')
    sendJson(res, out)
  }, grantReplayVisible))

  r.post('/grants/redeem', async ({ req, res, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const input = await body<{ token?: string }>()
    if (typeof input?.token !== 'string' || !input.token) return sendError(res, 'bad_request', 'token is required')
    const out = store.redeemGrant(input.token, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', 'This link is unknown — or was rotated')
    sendJson(res, out)
  })
  r.delete('/grants/:gid', idempotent(({ req, res, params }) => {
    const out = store.revokeGrant(params.gid, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No grant '${params.gid}'`)
    sendJson(res, { ok: true })
  }))

  r.get('/social/capability', ({ req, res, url }) => {
    const ref = socialRefFromQuery(url)
    if (!ref) return sendError(res, 'bad_request', 'kind (a social entity kind) and id are required')
    const tenant = store.identity(req.headers).tenant.id
    if (!store.grantSubjectVisible(ref, tenant)) return sendError(res, 'not_found', `No ${ref.kind} '${ref.id}'`)
    sendJson(res, {
      canComment: store.socialSubjectCommentable(ref, tenant),
      canPropose: store.socialSubjectProposable(ref, tenant),
    } satisfies SocialCapability)
  })

  // SOCIAL-10: Stateless anonymous share-link capability preview.
  // Accepts 16–128 URL-safe base64url token characters (matching randomBytes(16).toString('base64url')
  // minted by store.createGrant as well as prefixed fixture/test tokens).
  const SHARE_LINK_TOKEN_SHAPE = /^[A-Za-z0-9_-]{16,128}$/
  r.formGet('/social/shared-link', 'stateless anonymous share-link capability preview', ({ req, res }) => {
    res.setHeader('Cache-Control', 'no-store')
    const token = headerValue(req.headers, 'x-share-link-token')
    if (typeof token !== 'string' || !SHARE_LINK_TOKEN_SHAPE.test(token)) {
      return sendError(res, 'bad_request', 'A valid X-Share-Link-Token (16–128 URL-safe characters) is required.')
    }
    const view = store.anonymousSharedLinkView(token)
    if (view === undefined || view === null) {
      return sendError(res, 'not_found', 'This shared link is unavailable.')
    }
    sendJson(res, view)
  })

  // ── Social-layer discussions (S2) ───────────────────────────────────────────
  r.get('/discussions', ({ req, res, url }) => {
    if (url.searchParams.get('direct') === '1') {
      return sendJson(res, store.listDirectMessages(store.identity(req.headers).tenant.id))
    }
    if (url.searchParams.get('mine') === '1') {
      return sendJson(res, store.listMyDiscussions(store.identity(req.headers).tenant.id))
    }
    const ref = socialRefFromQuery(url)
    if (!ref) return sendError(res, 'bad_request', 'kind (a social entity kind) and id are required')
    const tenant = store.identity(req.headers).tenant.id
    if (!store.grantSubjectVisible(ref, tenant)) return sendError(res, 'not_found', `No ${ref.kind} '${ref.id}'`)
    sendJson(res, store.listDiscussions(ref, tenant))
  })

  r.post('/posts', idempotent(async ({ req, res, body }) => {
    const input = await body<{ body?: string }>()
    if (typeof input?.body !== 'string' || !input.body.trim()) {
      return sendError(res, 'bad_request', 'a non-empty body is required')
    }
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const out = store.openWallPost(
      input.body,
      tenantId,
      idempotencyKey ? discussionPostId(tenantId, idempotencyKey) : undefined,
    )
    if (out === 'capped') return sendError(res, 'conflict', 'Your wall is at its post cap')
    if (!out) return sendError(res, 'bad_request', 'a non-empty body is required')
    sendJson(res, out)
  }))

  r.post('/discussions', idempotent(async ({ req, res, body }) => {
    const input = await body<OpenDiscussionRequest>()
    if (!input?.anchor?.ref?.kind || !input.anchor.ref.id || typeof input.firstPost !== 'string' || !input.firstPost.trim()) {
      return sendError(res, 'bad_request', 'anchor {ref} and a non-empty firstPost are required')
    }
    if (input.anchor.locus !== undefined && !isAnchorLocus(input.anchor.locus)) {
      return sendError(res, 'bad_request', 'anchor.locus must be a declared AnchorLocus variant')
    }
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const out = store.openDiscussion(
      { ...input, firstPost: input.firstPost.trim() },
      tenantId,
      idempotencyKey ? discussionPostId(tenantId, idempotencyKey) : undefined,
    )
    if (out === undefined) return sendError(res, 'not_found', `No ${input.anchor.ref.kind} '${input.anchor.ref.id}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Commenting needs the comment tier (a view grant reads silently)')
    if (out === 'capped') return sendError(res, 'conflict', 'This subject’s discussions are at their cap')
    sendJson(res, out)
  }, discussionReplayVisible))

  r.get('/discussions/:did', ({ req, res, params }) => {
    const out = store.getDiscussion(params.did, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No discussion '${params.did}'`)
    sendJson(res, out)
  })

  r.post('/discussions/:did/posts', idempotent(async ({ req, res, params, body }) => {
    const input = await body<PostToDiscussionRequest>()
    if (typeof input?.body !== 'string' || !input.body.trim()) return sendError(res, 'bad_request', 'a non-empty body is required')
    if (input.replyTo !== undefined && typeof input.replyTo !== 'string') {
      return sendError(res, 'bad_request', 'replyTo must be the id of a post in this discussion')
    }
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const out = store.postToDiscussion(
      params.did,
      input.body.trim(),
      tenantId,
      input.replyTo,
      idempotencyKey ? discussionPostId(tenantId, idempotencyKey) : undefined,
    )
    if (out === undefined) return sendError(res, 'not_found', `No discussion '${params.did}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Commenting needs the comment tier (a view grant reads silently)')
    if (out === 'capped') return sendError(res, 'conflict', 'This discussion is at its post cap')
    if (out === 'no-parent') return sendError(res, 'bad_request', 'replyTo must name a post in this discussion')
    sendJson(res, out)
  }, discussionReplayVisible))

  r.post('/discussions/:did/posts/:pid/react', idempotent(async ({ req, res, params, body }) => {
    const input = await body<SetDiscussionReactionRequest | undefined>()
    if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input))) {
      return sendError(res, 'bad_request', 'reaction input must be an object')
    }
    if (input !== undefined && Object.keys(input).some((key) => key !== 'reacted')) {
      return sendError(res, 'bad_request', 'reaction input contains an unknown field')
    }
    if (input?.reacted !== undefined && typeof input.reacted !== 'boolean') {
      return sendError(res, 'bad_request', 'reacted must be a boolean')
    }
    const out = store.setDiscussionReaction(
      params.did,
      params.pid,
      store.identity(req.headers).tenant.id,
      input?.reacted,
    )
    if (out === undefined) return sendError(res, 'not_found', `No discussion post '${params.pid}'`)
    sendJson(res, out)
  }, discussionReplayVisible))

  r.delete('/discussions/:did/posts/:pid', idempotent(async ({ req, res, params, url, body }) => {
    const cascade = url.searchParams.get('cascade') === '1'
    const input = await body<DeleteDiscussionPostRequest | undefined>()
    const expectedPostIds = input?.expectedPostIds
    if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input))) {
      return sendError(res, 'bad_request', 'deletion input must be an object')
    }
    if (input !== undefined && Object.keys(input).some((key) => key !== 'expectedPostIds')) {
      return sendError(res, 'bad_request', 'deletion input contains an unknown field')
    }
    if (expectedPostIds !== undefined) {
      if (
        !Array.isArray(expectedPostIds) ||
        expectedPostIds.length === 0 ||
        expectedPostIds.length > MAX_DISCUSSION_POSTS ||
        expectedPostIds.some((id) => typeof id !== 'string' || !id.trim()) ||
        new Set(expectedPostIds).size !== expectedPostIds.length ||
        !expectedPostIds.includes(params.pid) ||
        (!cascade && (expectedPostIds.length !== 1 || expectedPostIds[0] !== params.pid))
      ) {
        return sendError(
          res,
          'bad_request',
          'expectedPostIds must be a unique non-empty reviewed set containing the target (and only the target without cascade)',
        )
      }
    }
    const out = store.deleteDiscussionPost(
      params.did,
      params.pid,
      store.identity(req.headers).tenant.id,
      cascade,
      expectedPostIds,
    )
    if (out === undefined) return sendError(res, 'not_found', `No discussion post '${params.pid}'`)
    if (out === 'forbidden') {
      return sendError(
        res,
        'forbidden',
        cascade
          ? 'Only the author or the subject’s owner may delete a post — and a cascade needs that standing over every reply underneath it'
          : 'Only the author or the subject’s owner may delete a post',
      )
    }
    if (out === 'conflict') {
      return sendError(res, 'conflict', 'This reply branch changed. Review it again before deleting.')
    }
    sendJson(res, { ok: true, discussion: out } satisfies DeleteDiscussionPostResponse)
  }, discussionReplayVisible))

  r.post('/discussions/:did/posts/:pid/report', idempotent(async ({ req, res, params, body }) => {
    const input = await body<unknown>()
    if (
      input !== undefined &&
      (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).length > 0)
    ) {
      return sendError(res, 'bad_request', 'report input must be an empty object')
    }
    const out = store.reportDiscussionPost(params.did, params.pid, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No discussion post '${params.pid}'`)
    sendJson(res, { ok: true, discussion: out } satisfies ReportDiscussionPostResponse)
  }, discussionReplayVisible))

  r.get('/me/follows', ({ req, res }) => {
    sendJson(res, store.listFollows(store.identity(req.headers).tenant.id))
  })
  r.post('/social/follow', async ({ req, res, body }) => {
    const input = await body<SetFollowRequest>()
    if (typeof input?.name !== 'string' || !input.name.trim() || typeof input.following !== 'boolean') {
      return sendError(res, 'bad_request', 'name and following (boolean) are required')
    }
    const out = store.setFollow(input.name.trim(), input.following, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No workspace '${input.name.trim()}'`)
    if (out === 'self') return sendError(res, 'bad_request', 'You cannot follow yourself')
    sendJson(res, out)
  })

  r.aliasGet('/discussions/:did/read', 'POST /discussions/:did/read', 'discussion read-cursor recovery is the exact read form of the same viewer-private triage capability', ({ req, res, params, url }) => {
    const through = url.searchParams.getAll('throughPostId')
    if (through.length !== 1 || !through[0]) {
      return sendError(res, 'bad_request', 'throughPostId must name exactly one post')
    }
    sendJson(res, store.discussionReadState(params.did, store.identity(req.headers).tenant.id, through[0]))
  })
  r.post('/discussions/:did/read', async ({ req, res, params, body }) => {
    const input = await body<MarkDiscussionReadRequest>()
    if (input?.throughPostId !== undefined && (typeof input.throughPostId !== 'string' || !input.throughPostId)) {
      return sendError(res, 'bad_request', 'throughPostId must be a post id')
    }
    store.markDiscussionRead(params.did, store.identity(req.headers).tenant.id, input?.throughPostId)
    sendJson(res, { ok: true })
  })
  r.formGet('/me/mutes', 'reserved social-guardrail projection; excluded until the UI has a mute-management surface', ({ req, res }) => {
    sendJson(res, store.listMutes(store.identity(req.headers).tenant.id))
  })
  r.formPatch('/me/mutes', 'reserved social-guardrail mutation; excluded until the UI has a mute-management surface', async ({ req, res, body }) => {
    const input = await body<{ name?: string; muted?: boolean }>()
    if (typeof input?.name !== 'string' || !input.name.trim() || typeof input.muted !== 'boolean') {
      return sendError(res, 'bad_request', 'name and muted (boolean) are required')
    }
    sendJson(res, store.setMute(input.name.trim(), input.muted, store.identity(req.headers).tenant.id))
  })

  r.post('/discussions/:did/resolve', idempotent(async ({ req, res, params, body }) => {
    const input = await body<SetDiscussionStateRequest | undefined>()
    if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input))) {
      return sendError(res, 'bad_request', 'discussion state input must be an object')
    }
    if (input !== undefined && Object.keys(input).some((key) => key !== 'state' && key !== 'expectedStateRevision')) {
      return sendError(res, 'bad_request', 'discussion state input contains an unknown field')
    }
    const state = input?.state ?? 'resolved'
    if (state !== 'open' && state !== 'resolved') return sendError(res, 'bad_request', 'state must be open or resolved')
    if (
      input?.expectedStateRevision !== undefined &&
      (!Number.isInteger(input.expectedStateRevision) || input.expectedStateRevision < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedStateRevision must be a non-negative integer')
    }
    const out = store.setDiscussionState(
      params.did,
      state,
      store.identity(req.headers).tenant.id,
      input?.expectedStateRevision,
    )
    if (out === undefined) return sendError(res, 'not_found', `No discussion '${params.did}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the opener or the subject’s owner may resolve a discussion')
    if (out === 'conflict') return sendError(res, 'conflict', 'This discussion changed. Review it again before changing its state.')
    sendJson(res, out)
  }, discussionReplayVisible))

  // ── The Commons feed (S4) — a projection over the social primitives ─────────
  r.get('/commons', ({ req, res }) => {
    sendJson(res, store.listCommons(store.identity(req.headers).tenant.id))
  })
  r.aliasGet('/commons/:itemId/like', 'POST /commons/:itemId/like', 'like-state reading and mutation are two forms of the same visible Commons endorsement capability', ({ req, res, params }) => {
    const out = store.commonsLikeState(params.itemId, store.identity(req.headers).tenant.id)
    if (!out) return sendError(res, 'not_found', `No feed item '${params.itemId}'`)
    sendJson(res, out satisfies CommonsLikeState)
  })
  r.post('/commons/:itemId/like', async ({ req, res, params, body }) => {
    const input = await body<SetCommonsLikeRequest>()
    if (typeof input?.liked !== 'boolean') return sendError(res, 'bad_request', 'liked (boolean) is required')
    const out = store.setCommonsLike(params.itemId, store.identity(req.headers).tenant.id, input.liked)
    if (!out) return sendError(res, 'not_found', `No feed item '${params.itemId}'`)
    sendJson(res, out)
  })
  r.aliasGet('/social/watch', 'POST /social/watch', 'watch-state reading and mutation are two forms of the same visible social-watch capability', ({ req, res, url }) => {
    const ref = socialRefFromQuery(url)
    if (!ref) return sendError(res, 'bad_request', 'kind (a social entity kind) and id are required')
    const tenant = store.identity(req.headers).tenant.id
    if (!store.grantSubjectVisible(ref, tenant)) return sendError(res, 'not_found', `No ${ref.kind} '${ref.id}'`)
    sendJson(res, store.watchState(ref, tenant))
  })
  r.post('/social/watch', async ({ req, res, body }) => {
    const input = await body<SetSocialWatchRequest>()
    const ref = socialRef(input?.subject)
    if (!ref || typeof input?.watching !== 'boolean') {
      return sendError(res, 'bad_request', 'subject (kind + id) and watching (boolean) are required')
    }
    const tenant = store.identity(req.headers).tenant.id
    if (!store.grantSubjectVisible(ref, tenant)) return sendError(res, 'not_found', `No ${ref.kind} '${ref.id}'`)
    sendJson(res, store.setWatch(ref, tenant, input.watching))
  })
  r.post('/social/viewed', async ({ req, res, body }) => {
    const input = await body<RecordViewRequest>()
    const ref = socialRef(input?.subject)
    if (!ref) return sendError(res, 'bad_request', 'subject (kind + id) is required')
    store.recordView(ref, store.identity(req.headers).tenant.id)
    sendJson(res, { ok: true })
  })

  // ── Social-layer proposals (S3) ─────────────────────────────────────────────
  r.get('/proposals', ({ req, res, url }) => {
    const ref = socialRefFromQuery(url)
    if (!ref) return sendError(res, 'bad_request', 'kind (a social entity kind) and id are required')
    const tenant = store.identity(req.headers).tenant.id
    if (!store.grantSubjectVisible(ref, tenant)) return sendError(res, 'not_found', `No ${ref.kind} '${ref.id}'`)
    sendJson(res, store.listSocialProposals(ref, tenant))
  })
  r.post('/proposals', async ({ req, res, body }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalProposalId = idempotencyKey
      ? socialProposalCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalProposalId
      ? store.getSocialProposalCreation(logicalProposalId, tenantId)
      : undefined
    if (represented && represented !== 'invalid') return sendJson(res, represented)
    if (represented === 'invalid') return sendError(res, 'bad_request', 'This change-offer identity is not valid for this account')
    const input = await body<OpenProposalRequest>()
    if (!input?.subject?.kind || !input.subject.id || !input.delta?.kind || typeof input.rationale !== 'string' || !input.rationale.trim()) {
      return sendError(res, 'bad_request', 'subject {kind,id}, a typed delta, and a non-empty rationale are required')
    }
    const out = store.openSocialProposal(
      { ...input, rationale: input.rationale.trim() },
      tenantId,
      { logicalId: logicalProposalId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No ${input.subject.kind} '${input.subject.id}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Proposing needs the propose tier')
    if (out === 'capped') return sendError(res, 'conflict', 'This subject’s proposals are at their cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'the delta must be a non-empty suggestion or a well-formed typed change')
    sendJson(res, out)
  })
  r.aliasGet('/proposals/:pid', 'GET /proposals', 'the by-id proposal read is a focused projection of the proposal collection visible in the UI', ({ req, res, params }) => {
    const out = store.getSocialProposal(params.pid, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No proposal '${params.pid}'`)
    sendJson(res, out)
  })
  r.post('/proposals/:pid/land', idempotent(({ req, res, params }) => {
    const out = store.landSocialProposal(params.pid, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No proposal '${params.pid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the subject’s owner lands a proposal')
    if (out === 'closed') return sendError(res, 'conflict', 'Only an offered proposal can land')
    if (out === 'inapplicable') return sendError(res, 'conflict', 'This proposal cannot be applied safely with the current access. Review it and ask for a new proposal.')
    if (out === 'stale') return sendError(res, 'conflict', 'This proposal is outdated because its target changed after it was offered. Review the current version and ask for a new proposal.')
    sendJson(res, out)
  }, proposalReplayVisible))
  r.post('/proposals/:pid/decline', idempotent(({ req, res, params }) => {
    const out = store.declineSocialProposal(params.pid, store.identity(req.headers).tenant.id)
    if (out === undefined) return sendError(res, 'not_found', `No proposal '${params.pid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the subject’s owner declines a proposal')
    if (out === 'closed') return sendError(res, 'conflict', 'Only an offered proposal can be declined')
    sendJson(res, out)
  }, proposalReplayVisible))
}
