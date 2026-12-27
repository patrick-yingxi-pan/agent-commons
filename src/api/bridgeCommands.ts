/** Deferred Layer-1 Bridge & mediated-capability write commands.
 *  Kept outside the cold `commands.ts` barrel so conversation boots do not
 *  evaluate Bridge pairing, rotation, provisioning, or effect-sync writers. */
import type {
  Bridge,
  BridgeSecretRecovery,
  CreateBridgeRequest,
  CreatedBridgeResponse,
  DeleteBridgeRequest,
  RotateBridgeSecretRequest,
  RotatedBridgeSecretResponse,
  UpdateBridgeRequest,
} from '../../contract/index.ts'
import { evictPrefix, invalidate, invalidatePrefix } from './cache.ts'
import { apiDelete, apiGet, apiPatch, apiPost } from './client.ts'
import { keys, paths } from './keys.ts'

export function invalidateBridgeProjections(): void {
  invalidate(keys.bridges)
  invalidate(keys.providers)
  invalidate(keys.savedContexts)
  invalidate(keys.fsSources)
  evictPrefix('fs-catalog')
  evictPrefix('fs-folder')
  evictPrefix('fs-text')
  evictPrefix('provider-usage')
  invalidatePrefix(keys.usage(), true)
  invalidatePrefix(keys.scheduleMcpPermission())
  invalidatePrefix(keys.commissionMcpPermission())
  invalidatePrefix('connector-detail')
  invalidatePrefix(keys.search())
}

export async function fetchBridge(
  bridgeId: string,
  options?: { signal?: AbortSignal; expectedSessionUserId?: string | null },
): Promise<Bridge> {
  return apiGet<Bridge>(paths.bridge(bridgeId), options)
}

export async function createBridge(
  request: CreateBridgeRequest,
  options?: { idempotencyKey?: string; expectedSessionUserId?: string | null; signal?: AbortSignal },
): Promise<CreatedBridgeResponse> {
  const created = await apiPost<CreatedBridgeResponse>(paths.bridges, request, options)
  invalidateBridgeProjections()
  return created
}

export async function recoverBridgeSecret(
  logicalKey: string,
  options?: { expectedSessionUserId?: string | null; signal?: AbortSignal },
): Promise<BridgeSecretRecovery> {
  return apiGet<BridgeSecretRecovery>(paths.bridgeCreationSecret(logicalKey), options)
}

export async function updateBridge(
  bridgeId: string,
  patch: UpdateBridgeRequest,
  options?: { idempotencyKey?: string; expectedSessionUserId?: string | null; signal?: AbortSignal },
): Promise<Bridge> {
  const updated = await apiPatch<Bridge>(paths.bridge(bridgeId), patch, options)
  invalidateBridgeProjections()
  return updated
}

export async function rotateBridgeSecret(
  bridgeId: string,
  request: RotateBridgeSecretRequest,
  options?: { idempotencyKey?: string; expectedSessionUserId?: string | null; signal?: AbortSignal },
): Promise<RotatedBridgeSecretResponse> {
  const rotated = await apiPost<RotatedBridgeSecretResponse>(paths.bridgeRotateSecret(bridgeId), request, options)
  invalidateBridgeProjections()
  return rotated
}

export async function deleteBridge(
  bridgeId: string,
  request: DeleteBridgeRequest,
  options?: { idempotencyKey?: string; expectedSessionUserId?: string | null; signal?: AbortSignal },
): Promise<{ ok: true }> {
  const res = await apiDelete<{ ok: true }>(paths.bridge(bridgeId), request, options)
  invalidateBridgeProjections()
  return res
}
