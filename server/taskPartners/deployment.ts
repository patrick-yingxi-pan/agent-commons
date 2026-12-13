import type { PartnerEnvironment, PartnerPublicKey } from '../../contract/taskPartners.ts'
import { fail, fields, publicKey, tokenId, verifiedJws } from './protocol.ts'
import { partnerOrigins } from './publicHttp.ts'

export function deploymentAudience(env: PartnerEnvironment) {
  const origins = partnerOrigins()
  const origin = env === 'sandbox' ? origins.sandboxOrigin : origins.webOrigin
  if (!origin) return fail(503, 'deployment_unconfigured',
    'The site operator must configure the ' + env + ' partner origin before this service can issue credentials.')
  return origin + '/v1/task-partners'
}

/** Preflight inspects the whole list. A live verification only depends on the
 * requested partner's keys, even if an unrelated entry is misconfigured. */
export function recoveryAuthorities(config: string | undefined, scope?: { environment: PartnerEnvironment; partnerId: string }) {
  if (!config) return fail(503, 'recovery_unconfigured', 'No independent recovery signatory has been configured.')
  let raw: unknown
  try { raw = JSON.parse(config) } catch { return fail(503, 'recovery_unconfigured', 'Invalid recovery key configuration.') }
  if (!Array.isArray(raw) || raw.length > 1000) return fail(503, 'recovery_unconfigured', 'Invalid recovery key configuration.')
  const seen = new Set<string>()
  const keys: { environment: PartnerEnvironment; partnerId: string; key: PartnerPublicKey }[] = []
  for (const entry of raw) {
    if (scope && (entry?.environment !== scope.environment || entry?.partnerId !== scope.partnerId)) continue
    if (!scope) {
      fields(entry, ['environment', 'partnerId', 'publicKey'])
      tokenId(entry.partnerId)
      if (entry.environment !== 'sandbox' && entry.environment !== 'production')
        return fail(503, 'recovery_unconfigured', 'Invalid recovery key configuration.')
    }
    const key = publicKey(entry.publicKey)
    const id = JSON.stringify([entry.environment, entry.partnerId, key.kid])
    if (seen.has(id)) return fail(503, 'recovery_unconfigured', 'Ambiguous recovery key configuration.')
    seen.add(id)
    keys.push({ environment: entry.environment, partnerId: entry.partnerId, key })
  }
  return keys
}

/** Recovery evidence uses a separately provisioned offline trust root. Online
 * enrollment changes cannot issue or replace a recovery signatory. */
export function verifyOfflineStatement(env: PartnerEnvironment, partnerId: string, jws: string) {
  const keys = recoveryAuthorities(process.env.TASK_PARTNER_RECOVERY_KEYS, { environment: env, partnerId })
  return verifiedJws(jws, 'partner-recovery+jwt', kid => keys.find(row => row.key.kid === kid)?.key)
}
