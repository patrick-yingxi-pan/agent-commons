import type {
  Agent,
  AgentConfigurationPatch,
  Commission,
  CommissionConfigurationPatch,
  DeleteAgentRequest,
  DeleteCommissionRequest,
  DeleteSystemPromptRequest,
  ModelProvider,
  PromptProbeRequest,
  PromptProbeResult,
  ProviderDefinitionMutationPatch,
  ProviderDeletionPrecondition as ProviderDeletePrecondition,
  RefreshProviderModelsRequest,
  SystemPromptDefinitionMutationPatch,
  SystemPromptEntry,
  UpdateAgentRequest,
  UpdateCommissionRequest,
  UpdateProviderRequest,
  UpdateSystemPromptRequest,
} from '../../../contract/index.ts'
import { API_BASE, ApiRequestError, apiDelete, apiGet, apiPatch, apiPost } from '../client.ts'
import { invalidate, invalidatePrefix, mutate, peek } from '../cache.ts'
import { keys, paths } from '../keys.ts'
import { mergeAgentConfiguration } from '../agentRevision.ts'
import { mergeProviderConnection, mergeProviderDefinition } from '../providerRevision.ts'
import { mergeSystemPromptDefinition } from '../systemPromptRevision.ts'
import { newestCommissionConfiguration } from '../commissionRevision.ts'
import { mergeCommissionIntoCachedRosters } from '../commissionRosterCache.ts'

/** Re-grant a commission (narrow / restore its Project-clamped reach, D12). Refreshes the
 *  Project's Contributor list, the global list, and the commission's effective authority. */
function acceptCommissionConfiguration(commission: Commission, projectId: string): Commission {
  mergeCommissionIntoCachedRosters(commission, projectId)
  invalidatePrefix(keys.commissionMcpPermission())
  return newestCommissionConfiguration(
    peek<Commission[]>(keys.commissions(projectId))?.find((row) => row.id === commission.id),
    peek<Commission[]>(keys.commissions())?.find((row) => row.id === commission.id),
  ) ?? commission
}

/** Publish one proven Contributor absence without replacing either roster.
 * Coordination refreshes with it because un-commissioning releases every work
 * item held by that assignment in the same server commit. */
function acceptCommissionAbsence(id: string, projectId: string): void {
  for (const key of [keys.commissions(projectId), keys.commissions()]) {
    mutate<Commission[]>(key, (rows) => (rows ?? []).filter((row) => row.id !== id))
  }
  invalidate(keys.commissionAuthority(id))
  invalidatePrefix(keys.commissionMcpPermission())
  invalidate(keys.projectSubGoals(projectId))
  invalidatePrefix(keys.directoryProjects())
}

/** Re-read only the addressed contributor before Retry/Dismiss. */
export async function reconcileCommissionConfiguration(
  id: string,
  projectId: string,
): Promise<Commission | undefined> {
  let incoming: Commission | undefined
  try {
    incoming = await apiGet<Commission>(paths.commission(id))
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) throw error
  }
  if (!incoming) {
    acceptCommissionAbsence(id, projectId)
    return undefined
  }
  return acceptCommissionConfiguration(incoming, projectId)
}

/** Patch sparse contributor intent against the revision the editor read. */
export async function patchCommissionConfiguration(
  id: string,
  projectId: string,
  patch: CommissionConfigurationPatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<Commission> {
  const request = { ...patch, expectedRevision } satisfies UpdateCommissionRequest
  const commission = await apiPatch<Commission>(paths.commission(id), request, { idempotencyKey })
  const accepted = acceptCommissionConfiguration(commission, projectId)
  invalidate(keys.commissionAuthority(id))
  invalidatePrefix(keys.directoryProjects())
  return accepted
}

/** Delete the reviewed Contributor assignment. The controller owns confirmation,
 * Retry/Dismiss, and reconciliation; absence is published only after an
 * acknowledgement or authoritative 404 proves the cascade landed. */
export async function deleteCommission(
  id: string,
  projectId: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(
    paths.commission(id),
    { expectedRevision } satisfies DeleteCommissionRequest,
    { idempotencyKey },
  )
  acceptCommissionAbsence(id, projectId)
}

// ── Model providers (the Agents hub — docs/agent-commons.md, D9) ─────────────

export function acceptProviderConnection(provider: ModelProvider): ModelProvider {
  invalidatePrefix(keys.commissionMcpPermission())
  const rows = peek<ModelProvider[]>(keys.providers)
  const index = rows?.findIndex((candidate) => candidate.id === provider.id) ?? -1
  if (!rows || index < 0) return provider
  const merged = mergeProviderConnection(rows[index]!, provider)
  mutate<ModelProvider[]>(keys.providers, (currentRows) => {
    const current = currentRows ?? []
    return current.map((candidate) => candidate.id === provider.id ? merged : candidate)
  })
  return merged
}

function acceptProviderAbsence(id: string): void {
  mutate<ModelProvider[]>(keys.providers, (current) =>
    (current ?? []).filter((candidate) => candidate.id !== id))
}

async function readProviderExact(id: string): Promise<ModelProvider | undefined> {
  try {
    return await apiGet<ModelProvider>(paths.provider(id))
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) throw error
    acceptProviderAbsence(id)
    return undefined
  }
}

/** Re-fetch a provider's model catalog from its endpoint's own list API (spec
 *  MODEL-16 — the 'listed' source stamp is earned only by this funnel). Rejects
 *  when the server refuses — a Session provider (nothing to list from, 409) or an
 *  endpoint that doesn't answer a model list (400) — so the card can surface the
 *  reason; the existing catalog stays untouched on failure. */
export async function refreshProviderModels(
  id: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<ModelProvider> {
  const request = { expectedRevision } satisfies RefreshProviderModelsRequest
  const provider = await apiPost<ModelProvider>(
    paths.providerModelsRefresh(id),
    request,
    { idempotencyKey },
  )
  const accepted = acceptProviderConnection(provider)
  invalidate(keys.providers)
  return accepted
}

/** Re-read only the addressed provider after a conflict or uncertain response.
 * Other registry rows remain untouched so one reconciliation cannot rewind an
 * unrelated edit that landed while the list request was in flight. */
export async function reconcileProviderConnection(id: string): Promise<ModelProvider | undefined> {
  const incoming = await readProviderExact(id)
  if (!incoming) return undefined
  return acceptProviderConnection(incoming)
}

function acceptProviderDefinition(provider: ModelProvider): ModelProvider {
  invalidatePrefix(keys.commissionMcpPermission())
  const rows = peek<ModelProvider[]>(keys.providers)
  const index = rows?.findIndex((candidate) => candidate.id === provider.id) ?? -1
  if (!rows || index < 0) return provider
  const merged = mergeProviderDefinition(rows[index]!, provider)
  mutate<ModelProvider[]>(keys.providers, (current) =>
    (current ?? []).map((candidate) => candidate.id === provider.id ? merged : candidate),
  )
  return merged
}

/** Re-read only the addressed provider definition before a Retry/Dismiss. */
export async function reconcileProviderDefinition(id: string): Promise<ModelProvider | undefined> {
  const incoming = await readProviderExact(id)
  if (!incoming) return undefined
  return acceptProviderDefinition(incoming)
}

/** Patch the sparse provider definition against the revision the editor read. */
export async function patchProviderDefinition(
  id: string,
  patch: ProviderDefinitionMutationPatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<ModelProvider> {
  const request = { ...patch, expectedRevision } satisfies UpdateProviderRequest
  const provider = await apiPatch<ModelProvider>(paths.provider(id), request, { idempotencyKey })
  const accepted = acceptProviderDefinition(provider)
  // Default selection and server-computed projections have separate owners;
  // revalidate rather than accepting them from a possibly delayed definition ack.
  invalidate(keys.providers)
  return accepted
}

export type ProviderDeletionPrecondition = ProviderDeletePrecondition

/** Remove the reviewed provider across both definition and connection truth.
 * The deletion controller owns confirmation, device cleanup, and recovery. */
export async function deleteProvider(
  id: string,
  expected: ProviderDeletionPrecondition,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(paths.provider(id), expected, { idempotencyKey })
  acceptProviderAbsence(id)
}

// ── System-prompt library (the Agents hub — docs/agent-commons.md, D10) ──────

/** Run the opt-in prompt-fit probe (docs/agent-commons.md, D10/OQ5) — the deeper, scored
 *  upgrade beside the always-on static tag. An on-demand action (not a cached query), so it
 *  returns the result directly for the picker to show; nothing to invalidate. */
export async function probePrompt(id: string, providerId?: string): Promise<PromptProbeResult> {
  return apiPost<PromptProbeResult>(paths.systemPromptProbe(id), { providerId } satisfies PromptProbeRequest)
}

function acceptSystemPromptDefinition(prompt: SystemPromptEntry): SystemPromptEntry {
  const rows = peek<SystemPromptEntry[]>(keys.systemPrompts)
  const index = rows?.findIndex((candidate) => candidate.id === prompt.id) ?? -1
  if (!rows || index < 0) return prompt
  const merged = mergeSystemPromptDefinition(rows[index]!, prompt)
  mutate<SystemPromptEntry[]>(keys.systemPrompts, (current) =>
    (current ?? []).map((candidate) => candidate.id === prompt.id ? merged : candidate),
  )
  return merged
}

function acceptSystemPromptAbsence(id: string): void {
  mutate<SystemPromptEntry[]>(keys.systemPrompts, (current) =>
    (current ?? []).filter((candidate) => candidate.id !== id))
}

async function readSystemPromptExact(id: string): Promise<SystemPromptEntry | undefined> {
  try {
    return await apiGet<SystemPromptEntry>(paths.systemPrompt(id))
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) throw error
    acceptSystemPromptAbsence(id)
    return undefined
  }
}

/** Re-read only the addressed prompt definition before Retry/Dismiss. */
export async function reconcileSystemPromptDefinition(id: string): Promise<SystemPromptEntry | undefined> {
  const incoming = await readSystemPromptExact(id)
  if (!incoming) return undefined
  return acceptSystemPromptDefinition(incoming)
}

/** Patch sparse prompt intent against the revision the editor read. */
export async function patchSystemPromptDefinition(
  id: string,
  patch: SystemPromptDefinitionMutationPatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<SystemPromptEntry> {
  const request = { ...patch, expectedRevision } satisfies UpdateSystemPromptRequest
  const prompt = await apiPatch<SystemPromptEntry>(paths.systemPrompt(id), request, { idempotencyKey })
  const accepted = acceptSystemPromptDefinition(prompt)
  // Viewer-default state is independently stamped; refresh it after accepting
  // only the definition domain from this acknowledgement.
  invalidate(keys.systemPrompts)
  return accepted
}

/** Remove one reviewed reusable prompt. The deletion controller owns named
 * confirmation, Retry/Dismiss, and exact-absence reconciliation. */
export async function deleteSystemPrompt(
  id: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(
    paths.systemPrompt(id),
    { expectedRevision } satisfies DeleteSystemPromptRequest,
    { idempotencyKey },
  )
  acceptSystemPromptAbsence(id)
}

// ── Worker Agents (the Agents hub — docs/agent-commons.md, D6) ───────────────

/** Project an acknowledged Agent configuration without letting its response
 * rewind independently moving reputation/fork activity. */
export function acceptAgentConfiguration(agent: Agent): void {
  invalidatePrefix(keys.commissionMcpPermission())
  mutate<Agent[]>(keys.workerAgents, (rows) => {
    const current = rows ?? []
    const index = current.findIndex((candidate) => candidate.id === agent.id)
    // PATCH cannot create. If an ambient delete already removed this row while
    // the acknowledgement was in flight, never resurrect it from the delayed
    // response; the controller had loaded the addressed row before mutation.
    if (index < 0) return current
    return current.map((candidate, position) =>
      position === index ? mergeAgentConfiguration(candidate, agent) : candidate,
    )
  })
}

/** Publish one proven Agent absence and invalidate every public/private face
 * derived from that definition. Project delegation lists heal from the
 * server's project-addressed events because their ids are not carried here. */
function acceptAgentAbsence(id: string): void {
  invalidatePrefix(keys.commissionMcpPermission())
  mutate<Agent[]>(keys.workerAgents, (rows) =>
    (rows ?? []).filter((candidate) => candidate.id !== id))
  invalidate(keys.agentProposals(id))
  invalidatePrefix(keys.directoryAgents())
  invalidatePrefix(keys.agentForks())
  invalidatePrefix(keys.ownerProfile())
  invalidatePrefix(keys.search())
}

/** Re-read only the addressed Agent after conflict or uncertain acknowledgement.
 * Replacing the whole registry could rewind an unrelated row that moved while
 * this request was in flight. */
export async function reconcileAgentConfiguration(id: string): Promise<Agent | undefined> {
  let incoming: Agent
  try {
    incoming = await apiGet<Agent>(paths.agent(id))
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) throw error
    acceptAgentAbsence(id)
    return undefined
  }
  acceptAgentConfiguration(incoming)
  return incoming
}

/** Transport one revision-checked Agent configuration edit. The controller
 * owns serialization, retry, and recovery; this door publishes only an
 * acknowledgement that survives the monotonic cache fence. */
export async function patchAgent(
  id: string,
  patch: AgentConfigurationPatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<Agent> {
  const agent = await apiPatch<Agent>(
    paths.agent(id),
    { ...patch, expectedRevision } satisfies UpdateAgentRequest,
    { idempotencyKey },
  )
  acceptAgentConfiguration(agent)
  if ('published' in patch) {
    invalidatePrefix(keys.directoryAgents())
    invalidatePrefix(keys.agentForks())
  }
  return agent
}

/** Remove the reviewed Agent definition. Confirmation and uncertainty remain
 * controller-owned; only acknowledgement or authoritative 404 publishes absence. */
export async function deleteAgent(
  id: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(
    paths.agent(id),
    { expectedRevision } satisfies DeleteAgentRequest,
    { idempotencyKey },
  )
  acceptAgentAbsence(id)
}

/** Absolute URL of a published Agent's A2A card (D20) — a public GET, linkable
 *  from the UI so an owner can hand their agent's front door to a foreign peer.
 *  The card is handed OUT of this browser (pasted into a foreign framework), so a
 *  same-origin relative base must resolve against the page's origin — a bare
 *  `/api/v1/…` path is undialable by the peer and rejected by the import
 *  validator. `new URL` leaves an absolute `VITE_API_BASE` untouched. */
export function a2aAgentCardUrl(id: string): string {
  return new URL(`${API_BASE}${paths.a2aAgentCard(id)}`, window.location.origin).toString()
}

export function loadA2aAgentCard(id: string, signal?: AbortSignal): Promise<unknown> {
  return apiGet<unknown>(paths.a2aAgentCard(id), { signal })
}

export function loadImportedAgentCard(id: string, signal?: AbortSignal): Promise<unknown> {
  return apiGet<unknown>(paths.importedAgentCard(id), { signal })
}
