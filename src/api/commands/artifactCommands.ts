import type {
  ArtifactContent,
  ArtifactContentLibrary,
  ArtifactContentPatch,
  ArtifactItem,
  RelationGraph,
  UpdateArtifactContentRequest,
} from '../../../contract/index.ts'
import { apiGet, apiPatch } from '../client.ts'
import { invalidate, invalidatePrefix, mutate, peek, setData } from '../cache.ts'
import { keys, paths } from '../keys.ts'
import { registryRows } from '../../lib/registryRows.ts'
import { mergeArtifactContent } from '../artifactContentRevision.ts'

const cachedArtifactRows = (): ArtifactItem[] => registryRows(
  peek<RelationGraph>(keys.relations)?.extraArtifacts ?? [],
  peek<ArtifactItem[]>(keys.artifacts) ?? [],
)

function cachedArtifactBody(
  artifactId: string,
  library: ArtifactContentLibrary | undefined = peek<ArtifactContentLibrary>(keys.artifactContent),
): ArtifactContent | undefined {
  return library?.[artifactId]
}

/** Controller snapshot of the body currently projected for one artifact. */
export const peekArtifactContent = (artifactId: string): ArtifactContent | undefined =>
  cachedArtifactBody(artifactId)

/** Publish one acknowledged body without replacing unrelated bodies from the
 * full library. The exact id key is authoritative; the legacy name key is safe
 * to update only when it names one visible artifact. */
export function acceptArtifactContent(artifactId: string, incoming: ArtifactContent): ArtifactContent {
  const rows = cachedArtifactRows()
  const artifact = rows.find((row) => row.id === artifactId)
  const current = cachedArtifactBody(artifactId)
  const accepted = current ? mergeArtifactContent(current, incoming) : incoming
  const uniqueName = artifact
    ? rows.filter((row) => row.name === artifact.name).length === 1
    : false
  mutate<ArtifactContentLibrary>(keys.artifactContent, (library) => ({
    ...(library ?? {}),
    [artifactId]: accepted,
    ...(artifact && uniqueName ? { [artifact.name]: accepted } : {}),
  }))
  // The PATCH acknowledgement owns same-client freshness too; SSE is advisory
  // and may be recovering. Keep the accepted body in place while asynchronously
  // re-reading only projections derived from the artifact row/timestamp. Cache
  // invalidation never awaits or propagates a follow-up read failure here.
  invalidate(keys.artifacts)
  invalidate(keys.relations)
  invalidate(keys.commons)
  invalidatePrefix(keys.socialProposals())
  invalidatePrefix(keys.socialProposal())
  invalidatePrefix(keys.ownerProfile())
  invalidatePrefix(keys.search())
  return accepted
}

/** Re-read the library after a conflict but project only this artifact. A full
 * response must not rewind a different body that moved while it was in flight. */
export async function reconcileArtifactContent(artifactId: string): Promise<ArtifactContent | undefined> {
  const incomingLibrary = await apiGet<ArtifactContentLibrary>(paths.artifactContent)
  const incoming = cachedArtifactBody(artifactId, incomingLibrary)
  if (!incoming) return undefined
  if (!peek<ArtifactContentLibrary>(keys.artifactContent)) {
    setData(keys.artifactContent, incomingLibrary)
    return incoming
  }
  return acceptArtifactContent(artifactId, incoming)
}

/** Transport one revision-checked block rewrite. The controller owns ordering,
 * retained intent, and retry; this door publishes only the acknowledgement. */
export async function patchArtifactContent(
  artifactId: string,
  patch: ArtifactContentPatch,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<ArtifactContent> {
  const body = await apiPatch<ArtifactContent>(
    paths.artifactContentEdit(artifactId),
    { ...patch, expectedRevision } satisfies UpdateArtifactContentRequest,
    { idempotencyKey },
  )
  acceptArtifactContent(artifactId, body)
  return body
}
