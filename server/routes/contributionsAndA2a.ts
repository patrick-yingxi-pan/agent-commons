/** Contribution ledger, delegations, A2A protocol edges, Agent Card import, and Project effect routes. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  A2aDataPart,
  A2aMessage,
  A2aRpcRequest,
  A2aTextPart,
  ApproveEnvelopeRequest,
  CreateA2aPeerRequest,
  CreateDelegationRequest,
  CrystallizeRequest,
  DeleteDelegationRequest,
  ImportAgentCardRequest,
  OpenContributionRequest,
  PostContributionNoteRequest,
  ProjectEffectRequest,
  ProjectEffectType,
  ProposeEnvelopeRequest,
  ReviewContributionRequest,
  RunEnvelopeEffectRequest,
} from '../../contract/index.ts'
import { A2A_ERROR, PROJECT_EFFECT_TYPES, isProjectEffectMonotonic } from '../../contract/index.ts'
import { agentCard, platformCard, rejectedAgentTask, rpcError, rpcResult, taskFromOpenSubGoal } from '../a2a.ts'
import { agentImportCreationId } from '../agentCreationIdentity.ts'
import { ConflictError, ValidationError } from '../conflict.ts'
import { contributionCommentCreationId } from '../contributionCommentCreationIdentity.ts'
import { contributionCreationId } from '../contributionCreationIdentity.ts'
import { contributionCrystallizationId } from '../contributionCrystallizationIdentity.ts'
import { contributionEffectExecutionId } from '../contributionEffectExecutionIdentity.ts'
import { contributionEnvelopeApprovalId } from '../contributionEnvelopeApprovalIdentity.ts'
import { contributionEnvelopeProposalId } from '../contributionEnvelopeProposalIdentity.ts'
import { contributionLandingId } from '../contributionLandingIdentity.ts'
import { contributionReviewId } from '../contributionReviewIdentity.ts'
import { contributionReviewRequirementId } from '../contributionReviewRequirementIdentity.ts'
import { validReviewerBinding } from '../contributionReviewState.ts'
import { CONTRIBUTION_RUNTIME_UNAVAILABLE, contributionRuntimeMode } from '../contributionRuntime.ts'
import { delegatedJudgmentId } from '../delegatedJudgmentIdentity.ts'
import { validJudgmentRequest } from '../delegatedJudgmentState.ts'
import { delegationCreationId } from '../delegationCreationIdentity.ts'
import { delegationPolicyPatch } from '../delegationPolicy.ts'
import { delegationRevocationId } from '../delegationRevocationIdentity.ts'
import { GuardianError } from '../guardian.ts'
import { headerValue, sendError, sendJson, type Ctx } from '../http/respond.ts'
import { userPrincipal } from '../identity.ts'
import { assertModelEndpointEgress } from '../model/endpointOutbound.ts'
import { OutboundAddressError } from '../outboundAddressCore.mjs'
import { store } from '../store/index.ts'
import { fixtureAutomation, replayContribution, sendContribution, type RouterDeps } from './context.ts'
import { delegationRevocation } from './delegationRevocation.ts'

const MAX_CARD_BYTES = 256 * 1024

async function readCapped(bodyStream: ReadableStream<Uint8Array> | null, cap: number): Promise<string | undefined> {
  if (!bodyStream) return ''
  const reader = bodyStream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > cap) {
      await reader.cancel()
      return undefined
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function registerContributionsAndA2aRoutes(deps: RouterDeps): void {
  const {
    r,
    idempotent,
    accountTransitionSourceMatches,
    commissionActorDenied,
    projectHiddenFrom,
    agentCreationPerson,
  } = deps

  // ── The contribution ledger (agent-contribution workflow Phase A) ───────────
  r.get('/projects/:id/contributions', ({ req, res, params }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    sendJson(res, store.listContributions(params.id, who.tenant.id, who.user.id))
  })

  const openContribution = idempotent(async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalContributionId = idempotencyKey
      ? contributionCreationId(who.tenant.id, params.id, idempotencyKey)
      : undefined
    const represented = logicalContributionId
      ? store.listContributions(params.id, who.tenant.id, who.user.id)
        .find((contribution) => contribution.id === logicalContributionId)
      : undefined
    if (represented) return sendContribution(res, represented, who)
    const input = await body<OpenContributionRequest>()
    if (!accountTransitionSourceMatches(req, res)) return
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    if (typeof input?.title !== 'string' || !input.title.trim()) return sendError(res, 'bad_request', 'a non-empty title is required')
    if (['summary', 'subGoal', 'sessionId', 'workItemId'].some((field) =>
      Object.hasOwn(input, field) && typeof input[field as keyof OpenContributionRequest] !== 'string')) {
      return sendError(res, 'bad_request', 'Contribution text and optional work identity must be strings')
    }
    const request = { ...input, title: input.title.trim(), ...(typeof input.summary === 'string' ? { summary: input.summary.trim() } : {}) }
    const hasInitialMcpProposal = Object.hasOwn(input, 'initialMcpProposal')
    if (hasInitialMcpProposal && !logicalContributionId) {
      return sendError(res, 'bad_request', 'An explicit reviewed MCP proposal requires an Idempotency-Key')
    }
    const out = hasInitialMcpProposal
      ? await store.openContributionWithInitialMcpProposal(
        params.id, request, who.tenant.id, userPrincipal(who),
        { logicalId: logicalContributionId, actorUserId: who.user.id,
          isCurrent: () => accountTransitionSourceMatches(req, res) && !projectHiddenFrom(req, params.id) },
      )
      : store.openContribution(params.id, request, who.tenant.id, userPrincipal(who), { logicalId: logicalContributionId })
    if (res.writableEnded) return
    if (out === 'capped') return sendError(res, 'conflict', 'This project’s ledger is at its open-contribution cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This Contribution identity is not valid for this Project')
    if (out === 'invalid-work') return sendError(res, 'bad_request', 'Select an exact MCP mutation work item in this Project; its sub-goal is fixed by the item')
    if (out === 'closed-work') return sendError(res, 'conflict', 'This work item is no longer open')
    if (out === 'invalid-proposal') return sendError(res, 'bad_request', 'The exact MCP proposal is unavailable, stale, or does not match this work item')
    if (out === 'conflict') return sendError(res, 'conflict', 'The account or Project changed before the reviewed proposal could be published')
    sendContribution(res, out, who)
  }, undefined, replayContribution)

  r.post('/projects/:id/contributions', (ctx) => {
    if (!accountTransitionSourceMatches(ctx.req, ctx.res)) return
    return openContribution(ctx)
  })

  r.post('/projects/:id/contributions/:cid/comments', async ({ req, res, params, body }) => {
    const input = await body<PostContributionNoteRequest>()
    if (typeof input?.body !== 'string' || !input.body.trim()) {
      return sendError(res, 'bad_request', 'a non-empty comment body is required')
    }
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalCommentId = idempotencyKey
      ? contributionCommentCreationId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalCommentId
      ? store.getContributionCommentCreation(
          logicalCommentId,
          params.id,
          params.cid,
          input.body,
          who.tenant.id,
        )
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This comment identity is not valid for this account, Contribution, and exact body')
    }
    const out = store.noteContribution(
      params.id,
      params.cid,
      input.body,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalCommentId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'capped') return sendError(res, 'conflict', 'This contribution’s discussion is at its cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This comment body or durable identity is invalid')
    sendContribution(res, out, who)
  })

  r.get('/projects/:id/attention', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    sendJson(res, store.attentionLedger(params.id, store.identity(req.headers).tenant.id))
  })

  // ── Delegations (CW8, Phase F) — judgment as delegable work ─────────────────
  r.get('/projects/:id/delegations', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    sendJson(res, store.listDelegations(params.id, store.identity(req.headers).tenant.id))
  })
  r.post('/projects/:id/delegations', idempotent(async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalDelegationId = idempotencyKey
      ? delegationCreationId(who.tenant.id, params.id, idempotencyKey)
      : undefined
    const represented = logicalDelegationId
      ? store.listDelegations(params.id, who.tenant.id)
        .find((delegation) => delegation.id === logicalDelegationId)
      : undefined
    if (represented) return sendJson(res, represented)
    const input = await body<CreateDelegationRequest>()
    if (!input?.agentId || !input?.actKind) return sendError(res, 'bad_request', 'agentId and actKind are required')
    const out = store.createDelegation(
      params.id,
      input,
      who.tenant.id,
      { logicalId: logicalDelegationId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No project '${params.id}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the project owner may delegate their judgment')
    if (out === 'capped') return sendError(res, 'conflict', 'This project’s delegation roster is at its cap')
    if (out === 'retired') return sendError(res, 'conflict', 'That Delegation creation was already revoked')
    if (out === 'invalid') return sendError(res, 'bad_request', 'a delegation needs YOUR OWN agent, a valid act kind, a non-empty policy, and known escalation triggers (effectful is always included — the floor is not delegable)')
    sendJson(res, out)
  }))

  r.patch('/projects/:id/delegations/:did', async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    try {
      const input = delegationPolicyPatch(await body<unknown>())
      const out = store.patchDelegation(params.id, params.did, input, store.identity(req.headers).tenant.id)
      if (out === undefined) return sendError(res, 'not_found', `No delegation '${params.did}'`)
      if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the delegator with current Project ownership may edit this policy')
      sendJson(res, out)
    } catch (err) {
      if (err instanceof ConflictError || err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
  })

  r.delete('/projects/:id/delegations/:did', idempotent(async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    let input: DeleteDelegationRequest
    try {
      input = delegationRevocation(await body<unknown>())
    } catch (err) {
      if (err instanceof ValidationError) return sendError(res, err.code, err.message)
      throw err
    }
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const revocationId = idempotencyKey
      ? delegationRevocationId(who.tenant.id, params.id, params.did, idempotencyKey)
      : undefined
    if (revocationId) {
      const represented = store.getDelegationRevocation(
        revocationId,
        params.id,
        params.did,
        input.expectedCreatedAt,
        who.tenant.id,
        input.expectedRevision,
      )
      if (represented === true) return sendJson(res, { ok: true })
      if (represented === 'invalid') return sendError(res, 'conflict', 'That revocation key already represents a different request')
    }
    try {
      const out = store.deleteDelegation(params.id, params.did, who.tenant.id, {
        expectedCreatedAt: input.expectedCreatedAt,
        expectedRevision: input.expectedRevision,
        revocationId,
      })
      if (out === undefined) return sendError(res, 'not_found', `No delegation '${params.did}'`)
      if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the delegator may revoke their delegation')
      if (out === 'invalid') return sendError(res, 'conflict', 'That revocation key already represents a different request')
      sendJson(res, { ok: true })
    } catch (err) {
      if (err instanceof ConflictError) return sendError(res, err.code, err.message)
      throw err
    }
  }))

  r.post('/projects/:id/contributions/:cid/delegated/:did', async (ctx) => {
    const { req, res, params, body } = ctx
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const input = await body<unknown>()
    if (input && typeof input === 'object' && Object.hasOwn(input, 'judgment')) {
      const request = (input as Record<string, unknown>).judgment
      const key = headerValue(req.headers, 'idempotency-key')
      if (!key?.trim() || key.length > 200 || Object.keys(input).length !== 1 || !validJudgmentRequest(request)) {
        return sendError(res, 'bad_request', 'Model judgment requires exact policy/work versions, a reviewer binding, and a bounded idempotency key')
      }
      const who = store.identity(req.headers)
      const out = await store.runDelegatedModelJudgment(params.id, params.cid, params.did, who.tenant.id, userPrincipal(who),
        delegatedJudgmentId(who.tenant.id, params.id, params.cid, params.did, key), request)
      if (out === undefined) return sendError(res, 'not_found', 'The Contribution, Delegation, or bound reviewer is unavailable')
      if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the original delegator with current Project ownership may start judgment using their budget')
      if (out === 'invalid') return sendError(res, 'bad_request', 'This model judgment request is invalid')
      if (out === 'conflict') return sendError(res, 'conflict', 'The policy, work, or reviewer changed, a judgment is running, or the retained judgment limit was reached')
      if (out === 'unconfigured') return sendError(res, 'capability_unavailable', 'The delegate needs a configured endpoint provider. No judgment was run.')
      if (out === 'limit') return sendError(res, 'limit_exceeded', 'The owner’s judgment budget is exhausted. No judgment was run.')
      return sendContribution(res, out, who)
    }
    return idempotent(({ req, res, params }) => {
      if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
      if (contributionRuntimeMode() === 'unconfigured') {
        return sendError(res, 'capability_unavailable', CONTRIBUTION_RUNTIME_UNAVAILABLE.delegation)
      }
      const who = store.identity(req.headers)
      const idempotencyKey = headerValue(req.headers, 'idempotency-key')
      const logicalJudgmentId = idempotencyKey
        ? delegatedJudgmentId(who.tenant.id, params.id, params.cid, params.did, idempotencyKey)
        : undefined
      const represented = logicalJudgmentId
        ? store.getDelegatedJudgment(logicalJudgmentId, params.id, params.cid, params.did, who.tenant.id)
        : undefined
      if (typeof represented === 'object') return sendContribution(res, represented, who)
      if (represented === 'invalid') {
        return sendError(res, 'bad_request', 'This delegated judgment identity is not valid for this account, Contribution, and Delegation')
      }
      const out = store.runDelegation(
        params.id,
        params.cid,
        params.did,
        who.tenant.id,
        userPrincipal(who),
        { logicalId: logicalJudgmentId },
      )
      if (out === undefined) return sendError(res, 'not_found', `No contribution or delegation`)
      if (out === 'self') return sendError(res, 'forbidden', 'Separation of duties — the contributor may not trigger the decision on their own work')
      if (out === 'forbidden') return sendError(res, 'forbidden', 'Not permitted')
      if (out === 'inapplicable') return sendError(res, 'conflict', 'Nothing for this delegation to decide here (no pending act, or the contribution landed)')
      if (out === 'invalid') return sendError(res, 'bad_request', 'This delegated judgment identity is invalid')
      if (out === 'unconfigured') return sendError(res, 'capability_unavailable', CONTRIBUTION_RUNTIME_UNAVAILABLE.delegation)
      sendContribution(res, out, who)
    }, undefined, replayContribution)({ ...ctx, body: async <T>() => input as T })
  })

  r.post('/projects/:id/contributions/:cid/changeset', idempotent(async ({ req, res, params, body }) => {
    const input = await body<CrystallizeRequest>()
    if (!Array.isArray(input?.entries)) return sendError(res, 'bad_request', 'entries (array) is required')
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalCrystallizationId = idempotencyKey
      ? contributionCrystallizationId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalCrystallizationId
      ? store.getContributionCrystallization(
          logicalCrystallizationId,
          params.id,
          params.cid,
          input!,
          who.tenant.id,
        )
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This crystallization identity is not valid for this account, Contribution, and exact changeset')
    }
    const out = store.crystallizeContribution(
      params.id,
      params.cid,
      input!,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalCrystallizationId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the contributor or the project owner may crystallize a changeset')
    if (out === 'closed') return sendError(res, 'conflict', 'A landed contribution’s changeset is immutable history')
    if (out === 'capped') return sendError(res, 'conflict', 'This contribution’s changeset (or timeline) is at its cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'each entry needs a valid kind, a target, and after-text (before optional); one entry per kind+target')
    sendContribution(res, out, who)
  }, undefined, replayContribution))

  r.post('/projects/:id/contributions/:cid/envelope', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    const input = await body<ProposeEnvelopeRequest>()
    if (!Array.isArray(input?.lines)) return sendError(res, 'bad_request', 'lines (array) is required')
    if (
      input.expectedVersion !== undefined &&
      (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0)
    ) {
      return sendError(res, 'bad_request', 'expectedVersion must be a non-negative safe integer')
    }
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalProposalId = idempotencyKey
      ? contributionEnvelopeProposalId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalProposalId
      ? store.getContributionEnvelopeProposal(
          logicalProposalId,
          params.id,
          params.cid,
          input!,
          who.tenant.id,
          who.user.id,
        )
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This envelope proposal identity is not valid for this account, Contribution, base version, and exact payload')
    }
    const proposalArgs = [
      params.id,
      params.cid,
      input!,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalProposalId },
    ] as const
    const out = input!.lines.some((line) => line && Object.hasOwn(line, 'mcp'))
      ? await store.proposeMcpEnvelope(...proposalArgs)
      : store.proposeEnvelope(...proposalArgs)
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'closed') return sendError(res, 'conflict', 'A landed contribution’s plan is immutable history')
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the contributor or the project owner may amend an APPROVED envelope')
    if (out === 'conflict') return sendError(res, 'conflict', 'The effect envelope changed after this draft was opened')
    if (out === 'capped') return sendError(res, 'conflict', 'This contribution’s timeline is at its cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'each distinct line needs a valid type, target, cardinality 1–20, known harness, and text note')
    sendContribution(res, out, who)
  })

  r.post('/projects/:id/contributions/:cid/envelope/approve', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const input = await body<ApproveEnvelopeRequest>()
    const expectedVersion = input?.expectedVersion
    if (
      expectedVersion !== undefined &&
      (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    ) {
      return sendError(res, 'bad_request', 'expectedVersion must be a positive safe integer')
    }
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalApprovalId = idempotencyKey
      ? contributionEnvelopeApprovalId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalApprovalId
      ? store.getContributionEnvelopeApproval(
          logicalApprovalId,
          params.id,
          params.cid,
          who.tenant.id,
          expectedVersion,
          who.user.id,
        )
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This approval identity is not valid for this account, Contribution, and reviewed envelope version')
    }
    const out = store.approveEnvelope(
      params.id,
      params.cid,
      who.tenant.id,
      userPrincipal(who),
      undefined,
      { logicalId: logicalApprovalId, expectedVersion },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the project owner may approve an effect envelope')
    if (out === 'conflict') return sendError(res, 'conflict', 'The reviewed envelope version is no longer awaiting approval')
    sendContribution(res, out, who)
  })

  r.post('/projects/:id/contributions/:cid/effects', async ({ req, res, params, body }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const input = await body<RunEnvelopeEffectRequest>()
    if (typeof input?.lineId !== 'string' || !input.lineId) return sendError(res, 'bad_request', 'lineId is required')
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalExecutionId = idempotencyKey
      ? contributionEffectExecutionId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    if (input.expectedVersion !== undefined) {
      if (!logicalExecutionId || !idempotencyKey || idempotencyKey.length > 200 ||
        !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1 ||
        Object.keys(input).some((key) => key !== 'lineId' && key !== 'expectedVersion')) {
        return sendError(res, 'bad_request', 'A real MCP Run requires lineId, a positive expectedVersion, and an Idempotency-Key of at most 200 characters')
      }
      const out = await store.runContributionMcpEffect(params.id, params.cid, input.lineId, who.tenant.id,
        { logicalId: logicalExecutionId, expectedVersion: input.expectedVersion, actorUserId: who.user.id })
      if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
      if (out === 'forbidden') return sendError(res, 'forbidden', 'Run requires your own current MCP connection and contributor or Project owner permission')
      if (out === 'invalid') return sendError(res, 'bad_request', 'This MCP Run identity or reviewed version is invalid')
      if (out === 'conflict') return sendError(res, 'conflict', 'This exact approved call is no longer available, is already pending, or has no remaining capacity')
      return sendContribution(res, out, who)
    }
    if (contributionRuntimeMode() === 'unconfigured') {
      return sendError(res, 'capability_unavailable', CONTRIBUTION_RUNTIME_UNAVAILABLE.effect)
    }
    const represented = logicalExecutionId
      ? store.getContributionEffectExecution(
          logicalExecutionId,
          params.id,
          params.cid,
          input.lineId,
          who.tenant.id,
        )
      : undefined
    if (typeof represented === 'object') {
      if (represented.result === 'executed') return sendContribution(res, represented.contribution, who)
      if (represented.result === 'unapproved') {
        return sendError(res, 'conflict', 'No approved envelope covers this act — the refusal is on the timeline')
      }
      return sendError(res, 'conflict', 'Outside the approved envelope — the refusal is on the timeline; amend and re-approve')
    }
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This effect identity is not valid for this account, Contribution, and envelope line')
    }
    const out = store.runEnvelopeEffect(
      params.id,
      params.cid,
      input.lineId,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalExecutionId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the contributor or the project owner may fire an envelope act')
    if (out === 'closed') return sendError(res, 'conflict', 'A landed contribution’s plan is immutable — remaining cardinality does not survive the landing')
    if (out === 'unapproved') return sendError(res, 'conflict', 'No approved envelope covers this act — the refusal is on the timeline')
    if (out === 'refused') return sendError(res, 'conflict', 'Outside the approved envelope — the refusal is on the timeline; amend and re-approve')
    if (out === 'unconfigured') return sendError(res, 'capability_unavailable', CONTRIBUTION_RUNTIME_UNAVAILABLE.effect)
    sendContribution(res, out, who)
  })

  r.post('/projects/:id/contributions/:cid/land', ({ req, res, params }) => {
    if (!accountTransitionSourceMatches(req, res)) return
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalLandingId = idempotencyKey
      ? contributionLandingId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalLandingId
      ? store.getContributionLanding(logicalLandingId, params.id, params.cid, who.tenant.id)
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This landing identity is not valid for this account and Contribution')
    }
    const out = store.landContribution(
      params.id,
      params.cid,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalLandingId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the contributor or the project owner may land a contribution')
    if (out === 'closed') return sendError(res, 'conflict', 'This contribution already landed')
    if (out === 'needs-owner') return sendError(res, 'forbidden', 'Tier 2 — irreversible effects land only by the project owner (the floor; no record buys past it)')
    if (out === 'needs-review') return sendError(res, 'conflict', 'Tier 1 — the adversarial review must pass over the latest crystallized version before landing')
    if (out === 'pending-effect') return sendError(res, 'conflict', 'Wait for the pending MCP call to settle before landing this Contribution')
    if (out === 'closed-work') return sendError(res, 'conflict', 'The linked work item is no longer open; it cannot be resolved again')
    if (out === 'needs-work-result') return sendError(res, 'conflict', 'Resolving work requires a matching successful MCP result under the current approved plan, with no pending or uncertain effects')
    sendContribution(res, out, who)
  })

  r.post('/projects/:id/contributions/:cid/require-review', ({ req, res, params }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalRequirementId = idempotencyKey
      ? contributionReviewRequirementId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalRequirementId
      ? store.getContributionReviewRequirement(
          logicalRequirementId,
          params.id,
          params.cid,
          who.tenant.id,
        )
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This review-requirement identity is not valid for this account and Contribution')
    }
    const out = store.requireContributionReview(
      params.id,
      params.cid,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalRequirementId },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the project owner may tighten a contribution’s gate')
    if (out === 'conflict') return sendError(res, 'conflict', 'Already required, or the contribution landed')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This review-requirement identity is not valid for this account and Contribution')
    sendContribution(res, out, who)
  })

  r.post('/projects/:id/contributions/:cid/review', async ({ req, res, params, body }) => {
    if (projectHiddenFrom(req, params.id)) return sendError(res, 'not_found', `No project '${params.id}'`)
    const who = store.identity(req.headers)
    const input = await body<ReviewContributionRequest>()
    if (input && typeof input === 'object' && Object.hasOwn(input, 'reviewer')) {
      if (!store.contributionReviewOwner(params.id, who.tenant.id)) return sendError(res, 'forbidden', 'Only the project owner may start a model review using their budget')
      const key = headerValue(req.headers, 'idempotency-key')
      if (!key?.trim() || key.length > 200 || !validReviewerBinding(input.reviewer) ||
        !Number.isSafeInteger(input.expectedVersion) || (input.expectedVersion ?? 0) < 1 ||
        Object.keys(input).some((field) => !['expectedVersion', 'reviewer'].includes(field))) {
        return sendError(res, 'bad_request', 'A model review requires an exact version, reviewer binding, and bounded idempotency key')
      }
      const out = await store.runContributionModelReview(params.id, params.cid, who.tenant.id,
        contributionReviewId(who.tenant.id, params.id, params.cid, key), input.expectedVersion!, input.reviewer)
      if (out === undefined) return sendError(res, 'not_found', 'The Contribution or selected reviewer is unavailable')
      if (out === 'forbidden') return sendError(res, 'forbidden', 'Only the project owner may start a model review')
      if (out === 'invalid') return sendError(res, 'bad_request', 'This model review request is invalid')
      if (out === 'conflict') return sendError(res, 'conflict', 'The review intent or Contribution changed, a review is running, or the retained review limit was reached')
      if (out === 'unconfigured') return sendError(res, 'capability_unavailable', 'Select an Agent bound to a configured endpoint provider. No review was run.')
      if (out === 'limit') return sendError(res, 'limit_exceeded', 'The owner’s review budget is exhausted. No review was run.')
      return sendContribution(res, out, who)
    }
    if (contributionRuntimeMode() === 'unconfigured') {
      return sendError(res, 'capability_unavailable', CONTRIBUTION_RUNTIME_UNAVAILABLE.review)
    }
    const expectedVersion = input?.expectedVersion
    if (
      expectedVersion !== undefined &&
      (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    ) {
      return sendError(res, 'bad_request', 'expectedVersion must be a positive safe integer')
    }
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalReviewId = idempotencyKey
      ? contributionReviewId(who.tenant.id, params.id, params.cid, idempotencyKey)
      : undefined
    const represented = logicalReviewId
      ? store.getContributionReview(logicalReviewId, params.id, params.cid, who.tenant.id, expectedVersion)
      : undefined
    if (typeof represented === 'object') return sendContribution(res, represented, who)
    if (represented === 'invalid') {
      return sendError(res, 'bad_request', 'This review identity is not valid for this account, Contribution, and changeset version')
    }
    const out = store.reviewContribution(
      params.id,
      params.cid,
      who.tenant.id,
      userPrincipal(who),
      { logicalId: logicalReviewId, expectedVersion },
    )
    if (out === undefined) return sendError(res, 'not_found', `No contribution '${params.cid}'`)
    if (out === 'nothing') return sendError(res, 'conflict', 'Nothing to review — crystallize a changeset first (or the contribution landed)')
    if (out === 'stale') return sendError(res, 'conflict', 'The changeset changed after this review was started')
    if (out === 'conflict') return sendError(res, 'conflict', 'This contribution’s timeline is at its cap')
    if (out === 'invalid') return sendError(res, 'bad_request', 'This review identity or expected version is invalid')
    if (out === 'unconfigured') return sendError(res, 'capability_unavailable', CONTRIBUTION_RUNTIME_UNAVAILABLE.review)
    sendContribution(res, out, who)
  })

  // ── A2A: the protocol edge (docs/a2a-integration.md, D20) ──────────────────
  r.formGet('/a2a/card', 'public Agent-to-Agent protocol card — machine discovery transport', ({ res, url }) => sendJson(res, platformCard(url.origin)))
  r.uiFormGet('/a2a/agents/:id/card', 'public Agent-to-Agent agent card presented by the UI card viewer and machine discovery', ({ req, res, params, url }) => {
    const entry = store.agentDirectory(store.identity(req.headers).tenant.id).find((e) => e.id === params.id)
    if (!entry) return sendError(res, 'not_found', `No agent '${params.id}'`)
    sendJson(res, agentCard(entry, url.origin))
  })
  r.uiFormGet('/agents/:id/imported-card', 'UI preview of an imported external A2A agent card without browser cross-origin CSP bypass', async ({ req, res, params }) => {
    const tenantId = store.identity(req.headers).tenant.id
    const agent = store.listAgents(tenantId).find((candidate) => candidate.id === params.id)
    const cardUrl = agent?.importedFrom?.url?.trim()
    if (!cardUrl) return sendError(res, 'not_found', `No imported Agent Card for '${params.id}'`)
    try {
      await assertModelEndpointEgress(cardUrl)
      const resp = await fetch(cardUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
        redirect: 'error',
      })
      if (!resp.ok) return sendError(res, 'upstream_unavailable', `The Agent Card host returned HTTP ${resp.status}`)
      const text = await readCapped(resp.body, MAX_CARD_BYTES)
      if (text === undefined) return sendError(res, 'upstream_unavailable', 'The Agent Card response was too large')
      const card = JSON.parse(text) as unknown
      if (!card || typeof card !== 'object' || Array.isArray(card)) {
        return sendError(res, 'upstream_unavailable', 'The remote response is not a valid Agent Card')
      }
      sendJson(res, card)
    } catch (error) {
      if (error instanceof OutboundAddressError) return sendError(res, 'bad_request', error.message)
      return sendError(res, 'upstream_unavailable', 'Could not fetch a valid Agent Card from that host')
    }
  })

  const readRpc = async (ctx: Ctx): Promise<A2aRpcRequest | undefined> => {
    let rpc: unknown
    try {
      rpc = await ctx.body<unknown>()
    } catch {
      rpcError(ctx.res, null, A2A_ERROR.parse, 'Parse error')
      return undefined
    }
    const shaped = rpc as A2aRpcRequest
    if (!shaped || typeof shaped !== 'object' || typeof shaped.method !== 'string') {
      const id = shaped && typeof shaped === 'object' && (typeof shaped.id === 'string' || typeof shaped.id === 'number') ? shaped.id : null
      rpcError(ctx.res, id, A2A_ERROR.invalidRequest, 'Invalid JSON-RPC request: an object with a method is required')
      return undefined
    }
    return shaped
  }

  const messageParts = (rpc: A2aRpcRequest): { subGoal?: string; data?: Record<string, unknown> } => {
    const message = rpc.params?.message as A2aMessage | undefined
    const parts = Array.isArray(message?.parts) ? message.parts : []
    const text = parts.find((p) => p?.kind === 'text') as A2aTextPart | undefined
    const data = parts.find((p) => p?.kind === 'data') as A2aDataPart | undefined
    return {
      subGoal: typeof text?.text === 'string' ? text.text.trim() : undefined,
      data: data && typeof data.data === 'object' && data.data !== null ? data.data : undefined,
    }
  }

  // ── D28 — peer credentials (verified identity at the edge) ─────────────────
  r.formPost('/a2a/peers', 'A2A peer-credential enrollment is machine authentication ceremony', async ({ res, body }) => {
    const input = await body<CreateA2aPeerRequest>()
    if (typeof input?.name !== 'string' || !input.name.trim()) {
      return sendError(res, 'bad_request', 'name is required')
    }
    sendJson(res, store.createA2aPeer(input.name))
  })
  r.formGet('/a2a/peers', 'A2A peer-credential registry is machine authentication ceremony', ({ res }) => {
    sendJson(res, store.listA2aPeers())
  })
  r.formDelete('/a2a/peers/:id', 'A2A peer-credential revocation is machine authentication ceremony', ({ res, params }) => {
    if (!store.deleteA2aPeer(params.id)) return sendError(res, 'not_found', `No peer '${params.id}'`)
    sendJson(res, { ok: true })
  })

  const a2aCaller = (req: IncomingMessage, res: ServerResponse): { peer?: ReturnType<typeof store.resolveA2aPeer>; abort: boolean } => {
    const peer = store.resolveA2aPeer(req.headers.authorization as string | undefined)
    if (!peer && process.env.A2A_REQUIRE_AUTH) {
      sendError(res, 'unauthorized', 'This instance requires a peer credential (Authorization: Bearer …) — see the card’s securitySchemes')
      return { abort: true }
    }
    return { peer, abort: false }
  }

  r.formPost('/a2a/projects/:id', 'inbound A2A JSON-RPC transport authenticated as a foreign peer', async (ctx) => {
    const { req, res, params } = ctx
    const { peer, abort } = a2aCaller(req, res)
    if (abort) return
    const rpc = await readRpc(ctx)
    if (!rpc) return
    const id = rpc.id ?? null
    if (projectHiddenFrom(req, params.id)) {
      return rpcError(res, id, A2A_ERROR.taskNotFound, `No Project '${params.id}'`)
    }
    if (rpc.method === 'message/send') {
      const continueTaskId = (rpc.params?.message as { taskId?: unknown } | undefined)?.taskId
      if (typeof continueTaskId === 'string') {
        const { subGoal: text } = messageParts(rpc)
        if (!text) return rpcError(res, id, A2A_ERROR.invalidParams, 'continuing a task needs a text part (the comment body)')
        const out = store.commentOnOpenSubGoal(params.id, continueTaskId, text, store.identity(req.headers).tenant.id, undefined, peer?.name)
        if (out === undefined) return rpcError(res, id, A2A_ERROR.taskNotFound, `No task '${continueTaskId}'`)
        if (out === 'capped') return rpcError(res, id, A2A_ERROR.invalidParams, 'This task’s discussion is at its cap')
        return rpcResult(res, id, taskFromOpenSubGoal(out))
      }
      const { subGoal, data } = messageParts(rpc)
      const type = data?.type as ProjectEffectType | undefined
      const target = data?.target
      if (!subGoal || typeof target !== 'string' || !type || !PROJECT_EFFECT_TYPES.includes(type)) {
        return rpcError(res, id, A2A_ERROR.invalidParams,
          'message/send needs a text part (the sub-goal statement) and a data part {type, target, note?} with a valid effect type')
      }
      const note = typeof data?.note === 'string' ? data.note : undefined
      const item = store.postOpenSubGoal(params.id, { subGoal, type, target, note }, store.identity(req.headers).tenant.id, undefined, 'a2a', peer?.name)
      if (item === 'capped') return rpcError(res, id, A2A_ERROR.invalidParams, 'This project’s backlog is at its open-item cap')
      return rpcResult(res, id, taskFromOpenSubGoal(item))
    }
    if (rpc.method === 'tasks/get') {
      const taskId = rpc.params?.id
      const item = typeof taskId === 'string' ? store.listOpenSubGoals(params.id).find((o) => o.id === taskId) : undefined
      if (!item) return rpcError(res, id, A2A_ERROR.taskNotFound, `No task '${typeof taskId === 'string' ? taskId : ''}'`)
      return rpcResult(res, id, taskFromOpenSubGoal(item))
    }
    if (rpc.method === 'tasks/cancel') {
      const taskId = rpc.params?.id
      const out = typeof taskId === 'string' ? store.retractOpenSubGoal(params.id, taskId, store.identity(req.headers).tenant.id, undefined) : undefined
      if (out === undefined) return rpcError(res, id, A2A_ERROR.taskNotFound, `No task '${typeof taskId === 'string' ? taskId : ''}'`)
      if (out === 'forbidden') return rpcError(res, id, A2A_ERROR.taskNotCancelable, 'Only the poster or the Project owner may cancel a task')
      if (out === 'closed') return rpcError(res, id, A2A_ERROR.taskNotCancelable, 'Only an open task can be canceled — this one already completed or was canceled')
      return rpcResult(res, id, taskFromOpenSubGoal(out))
    }
    rpcError(res, id, A2A_ERROR.methodNotFound, `Unknown method '${rpc.method}'`)
  })

  r.formPost('/a2a/agents/:id', 'inbound A2A JSON-RPC transport authenticated as a foreign peer', async (ctx) => {
    const { req, res, params, url } = ctx
    const rpc = await readRpc(ctx)
    if (!rpc) return
    const id = rpc.id ?? null
    if (!store.agentDirectory(store.identity(req.headers).tenant.id).some((e) => e.id === params.id)) {
      return sendError(res, 'not_found', `No agent '${params.id}'`)
    }
    if (rpc.method === 'message/send') return rpcResult(res, id, rejectedAgentTask(params.id, url.origin))
    if (rpc.method === 'tasks/get') {
      return rpcError(res, id, A2A_ERROR.taskNotFound, 'This endpoint holds no tasks — it never accepts one (a capability never travels)')
    }
    rpcError(res, id, A2A_ERROR.methodNotFound, `Unknown method '${rpc.method}'`)
  })

  r.post('/agents/import-card', async ({ req, res, body }) => {
    const who = store.identity(req.headers)
    const tenantId = who.tenant.id
    const idempotencyKey = headerValue(req.headers, 'idempotency-key')
    const logicalAgentId = idempotencyKey
      ? agentImportCreationId(tenantId, idempotencyKey)
      : undefined
    const represented = logicalAgentId
      ? store.getAgentCreation(logicalAgentId, tenantId)
      : undefined
    if (typeof represented === 'object') return sendJson(res, represented)
    if (represented === 'invalid') return sendError(res, 'bad_request', 'This Agent import identity is not valid for this account')
    if (represented === 'retired') return sendError(res, 'not_found', 'This imported Agent was already removed')

    const input = await body<ImportAgentCardRequest>()
    const cardUrl = typeof input?.url === 'string' ? input.url.trim() : ''
    let parsedUrl: URL
    try {
      parsedUrl = new URL(cardUrl)
    } catch {
      return sendError(res, 'bad_request', 'url must be an http(s) Agent Card URL')
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return sendError(res, 'bad_request', 'url must be an http(s) Agent Card URL')
    }
    if (parsedUrl.username || parsedUrl.password) {
      return sendError(res, 'bad_request', 'Agent Card URLs must not contain embedded credentials')
    }
    let card: unknown
    try {
      await assertModelEndpointEgress(cardUrl)
      const resp = await fetch(cardUrl, { signal: AbortSignal.timeout(5_000), redirect: 'error' })
      if (!resp.ok) return sendError(res, 'upstream_unavailable', `The Agent Card host returned HTTP ${resp.status}`)
      const text = await readCapped(resp.body, MAX_CARD_BYTES)
      if (text === undefined) return sendError(res, 'upstream_unavailable', 'The Agent Card response was too large')
      card = JSON.parse(text)
    } catch (error) {
      if (error instanceof OutboundAddressError) return sendError(res, 'bad_request', error.message)
      return sendError(res, 'upstream_unavailable', 'Could not fetch a valid Agent Card from that host')
    }
    const name = (card as { name?: unknown } | null)?.name
    if (typeof name !== 'string' || !name.trim()) {
      return sendError(res, 'upstream_unavailable', 'The remote response is not an Agent Card: a string `name` is required')
    }
    const shaped = card as { name: string; description?: string; skills?: { id?: string; name?: string }[] }
    try {
      sendJson(res, store.importAgentFromCard(shaped, cardUrl, tenantId, {
        logicalId: logicalAgentId,
        ownerUserId: agentCreationPerson(who),
      }))
    } catch (error) {
      if (error instanceof ValidationError) return sendError(res, 'bad_request', error.message)
      throw error
    }
  })

  r.formPost('/projects/:id/effects', 'commissioned effect-ingress edge used by machine coordination, not a direct UI act', fixtureAutomation('project-effect', async ({ req, res, params, body }) => {
    const { commissionId, subGoal, type, target } = await body<ProjectEffectRequest>()
    if (!commissionId || !subGoal || typeof target !== 'string' || !PROJECT_EFFECT_TYPES.includes(type)) {
      return sendError(res, 'bad_request', 'commissionId, subGoal, target, and a valid type are required')
    }
    if (!store.findProject(params.id)) {
      return sendError(res, 'not_found', `No project '${params.id}'`)
    }
    if (commissionActorDenied(req, res, commissionId, params.id)) return
    const auditTenant = store.commissionOwnerTenant(commissionId)
    const reaches = type.startsWith('connector.') || type.startsWith('mcp.')
    if (reaches && !store.commissionCanReach(commissionId, 'connectors', target)) {
      store.recordAudit({ channel: 'project-effect', commissionId, capability: type, target, outcome: 'denied', tenantId: auditTenant })
      return sendError(res, 'forbidden', `Commission '${commissionId}' may not reach '${target}' on this Project`)
    }
    if (!isProjectEffectMonotonic(type) && !store.commissionRolePermits(commissionId, 'fire')) {
      store.recordAudit({ channel: 'project-effect', commissionId, capability: type, target, outcome: 'denied', tenantId: auditTenant })
      return sendError(res, 'forbidden', `Commission '${commissionId}' (role) may not fire this effect`)
    }
    try {
      sendJson(res, store.runProjectEffect(params.id, commissionId, subGoal, type, target))
    } catch (err) {
      if (err instanceof GuardianError) return sendError(res, err.code, err.message)
      throw err
    }
  }))
}
