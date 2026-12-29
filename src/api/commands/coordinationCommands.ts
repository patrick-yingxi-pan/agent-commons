import type {
  ApplyOpRequest,
  DeleteScheduleRequest,
  Project,
  RelationGraph,
  RelationOp,
  SchedulePatch,
  ScheduledTask,
  UpdateScheduleRequest,
} from '../../../contract/index.ts'
import { apiDelete, apiGet, apiPatch, apiPost } from '../client.ts'
import { invalidate, invalidatePrefix, mutate, peek, setData } from '../cache.ts'
import { keys, paths } from '../keys.ts'
import { invalidateForCommonsOp } from '../commonsInvalidation.ts'
import { shouldAcceptRelationGraph } from '../relationRevision.ts'
import { mergeScheduleDefinition } from '../scheduleRevision.ts'

/** Send one relation edit without projecting it. The controller serializes
 * these calls and retains `idempotencyKey` across an uncertain retry; only its
 * acknowledgement path may publish the returned full graph. */
export function applyRelationOp(op: RelationOp, idempotencyKey: string): Promise<RelationGraph> {
  const body: ApplyOpRequest = { op }
  return apiPost<RelationGraph>(paths.relationOps, body, { idempotencyKey })
}

/** Project an acknowledged relation mutation without letting an older full
 * response roll back a newer graph already obtained through ambient sync. */
export function acceptRelationOp(op: RelationOp, updated: RelationGraph): void {
  if (shouldAcceptRelationGraph(peek<RelationGraph>(keys.relations), updated)) {
    setData(keys.relations, updated)
  }
  // Agent Commons CRUD ops edit registries rather than graph slices.
  invalidateForCommonsOp(op)
  invalidateForProjectProse(op)
  invalidatePrefix(keys.commissionMcpPermission())
}

function invalidateForProjectProse(op: RelationOp): void {
  if (op.kind !== 'set-project-description') return
  invalidatePrefix(keys.ownerProfile())
  invalidatePrefix(keys.search())
  invalidatePrefix(keys.directoryProjects())
}

/** Re-read after a discarded/uncertain relation mutation. The server may have
 * committed even when the acknowledgement was lost. Return the newest accepted
 * snapshot so a conflict-safe caller can rebase a held field precondition. */
export async function reconcileRelationOp(op: RelationOp): Promise<RelationGraph> {
  const incoming = await apiGet<RelationGraph>(paths.relations)
  const cached = peek<RelationGraph>(keys.relations)
  const current = shouldAcceptRelationGraph(cached, incoming) ? incoming : (cached ?? incoming)
  if (current === incoming) setData(keys.relations, incoming)
  invalidateForCommonsOp(op)
  invalidateForProjectProse(op)
  invalidatePrefix(keys.commissionMcpPermission())
  return current
}

/** Refresh and replace only a Project prose precondition. The desired text is
 * held verbatim; Retry is therefore an explicit "apply mine over latest" act,
 * while unrelated relation operations never acquire invented preconditions. */
export async function rebaseRelationOp(op: RelationOp): Promise<RelationOp> {
  if (op.kind !== 'set-project-description' && op.kind !== 'set-project-instructions') return op
  const [graph, projects] = await Promise.all([
    reconcileRelationOp(op),
    apiGet<Project[]>(paths.projects),
  ])
  setData(keys.projects, projects)
  const project = graph.extraProjects.find((candidate) => candidate.id === op.projectId)
    ?? projects.find((candidate) => candidate.id === op.projectId)
  if (op.kind === 'set-project-description') {
    return {
      ...op,
      expectedDescription: graph.projectDescriptions[op.projectId] ?? project?.description ?? '',
    }
  }
  return {
    ...op,
    expectedInstructions: graph.projectInstructions[op.projectId] ?? project?.instructions ?? '',
  }
}

// ── Scheduled routines ──────────────────────────────────────────────────────

/** Project an acknowledged routine-definition response without replacing run
 * progress/history that a newer ambient fetch may already have published. */
export function acceptScheduleDefinition(task: ScheduledTask): void {
  mutate<ScheduledTask[]>(keys.schedules, (list) =>
    (list ?? []).map((candidate) =>
      candidate.id === task.id ? mergeScheduleDefinition(candidate, task) : candidate,
    ),
  )
}

/** Reconcile one routine definition after a conflict or uncertain
 * acknowledgement. The v1 surface has no by-id read, so we fetch the registry
 * but project only the addressed row: replacing the whole list here could let
 * this response rewind unrelated definition or run updates that landed while
 * the request was in flight. */
export async function reconcileScheduleDefinition(id: string): Promise<ScheduledTask | undefined> {
  const tasks = await apiGet<ScheduledTask[]>(paths.schedules)
  const incoming = tasks.find((candidate) => candidate.id === id)
  const currentList = peek<ScheduledTask[]>(keys.schedules)
  if (!currentList) {
    setData(keys.schedules, tasks)
    return incoming
  }
  if (!incoming) {
    mutate<ScheduledTask[]>(keys.schedules, (list) => (list ?? []).filter((task) => task.id !== id))
    return undefined
  }
  const current = currentList.find((candidate) => candidate.id === id)
  const accepted = current ? mergeScheduleDefinition(current, incoming) : incoming
  mutate<ScheduledTask[]>(keys.schedules, (list) =>
    (list ?? []).map((candidate) => candidate.id === id ? accepted : candidate),
  )
  return accepted
}

/** Transport one revision-checked routine definition edit. The controller owns
 * serialization and recovery; this door publishes only the acknowledgement. */
export async function patchSchedule(
  id: string,
  patch: SchedulePatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<ScheduledTask> {
  const task = await apiPatch<ScheduledTask>(
    paths.schedule(id),
    { ...patch, expectedRevision } satisfies UpdateScheduleRequest,
    { idempotencyKey },
  )
  acceptScheduleDefinition(task)
  return task
}

/** Delete one reviewed routine definition. The controller owns confirmation,
 * retry, reconciliation, and navigation; the cache publishes absence only
 * after the server acknowledges the complete run-session cascade. */
export async function deleteSchedule(
  id: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await apiDelete(
    paths.schedule(id),
    { expectedRevision } satisfies DeleteScheduleRequest,
    { idempotencyKey },
  )
  mutate<ScheduledTask[]>(keys.schedules, (tasks) =>
    (tasks ?? []).filter((task) => task.id !== id),
  )
  // Deletion also removes the routine's Project edge. Revalidate the graph
  // even when the routine had no run Session (and therefore no
  // `session.removed` event) to carry the ordinary relation refresh.
  invalidate(keys.relations)
}
