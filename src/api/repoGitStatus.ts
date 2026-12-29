import type { FsGitStatus } from '../../contract/fs.ts'
import { apiGet } from './client.ts'
import { paths } from './keys.ts'

/** Read live Git branch, file status, and unified diff for a permitted local or
 *  Bridge-served repository path. Degrades cleanly to `{ live: false }` when
 *  the target is not a Git working tree or has no host-mapped checkout. */
export async function fetchRepoGitStatus(
  repoPath: string,
  sourceId?: string,
  signal?: AbortSignal,
): Promise<FsGitStatus> {
  const trimmed = repoPath.trim()
  if (!trimmed) return { live: false }
  const params = new URLSearchParams({ path: trimmed })
  if (sourceId && sourceId.trim()) params.set('source', sourceId.trim())
  try {
    return await apiGet<FsGitStatus>(
      `${paths.fsSources.replace('/sources', '/git-status')}?${params.toString()}`,
      { signal },
    )
  } catch {
    return { live: false }
  }
}
