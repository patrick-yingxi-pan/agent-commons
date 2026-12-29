import {
  isAnonymousSharedLinkProjection,
  type AnonymousSharedLinkProjection,
} from '../../contract/index.ts'
import { API_BASE } from './client.ts'

export type AnonymousSharedLinkPreviewResult =
  | { status: 'ready'; projection: AnonymousSharedLinkProjection }
  | { status: 'unavailable' }
  | { status: 'error' }

/** Pre-auth stateless share-link read (`SOCIAL-10`). Uses `API_BASE` so web
 *  and packaged desktop targets resolve identically, and carries the token
 *  exclusively in `X-Share-Link-Token` (never in a query string). */
export async function fetchAnonymousSharedLinkPreview(
  token: string,
  signal?: AbortSignal,
): Promise<AnonymousSharedLinkPreviewResult> {
  const res = await fetch(`${API_BASE}/social/shared-link`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Share-Link-Token': token,
    },
    signal,
  })
  if (res.status === 400 || res.status === 404) return { status: 'unavailable' }
  if (!res.ok) return { status: 'error' }
  const payload: unknown = await res.json()
  if (!isAnonymousSharedLinkProjection(payload)) return { status: 'error' }
  return { status: 'ready', projection: payload }
}
