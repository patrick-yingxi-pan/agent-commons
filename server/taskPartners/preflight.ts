import { recoveryAuthorities } from './deployment.ts'
import { identifier, publicKey } from './protocol.ts'
import { partnerOrigins } from './publicHttp.ts'
import { checkVerifierSamples } from './verifierSamples.ts'

type Status = 'pass' | 'fail' | 'unconfigured'
type Check = { code: string; status: Status; message: string }

function operatorIds(value: string | undefined) {
  return (value ?? '').split(',').map(id => id.trim()).filter(Boolean)
}

/** Static checks for a deployment offering all task partner capabilities.
 * These inputs cannot establish account membership, key custody, DNS results
 * or coverage of a live partner catalog. Never return raw parser errors. */
export function partnerPreflight(env: Record<string, string | undefined>) {
  const checks: Check[] = []
  function check(code: string, success: string, guidance: string, inspect: () => Status) {
    let status: Status
    try { status = inspect() } catch { status = 'fail' }
    checks.push({ code, status, message: status === 'pass' ? success : guidance })
  }

  check('origins', 'The three HTTPS hosts are distinct and the web origin matches CORS.',
    'Set TASK_PARTNER_WEB_ORIGIN, TASK_PARTNER_SANDBOX_ORIGIN and TASK_PARTNER_BADGE_ORIGIN to separate HTTPS hosts. Match CORS_ORIGIN to the web origin.', () => {
      const { webOrigin, sandboxOrigin, badgeOrigin } = partnerOrigins(env)
      if (!webOrigin || !sandboxOrigin || !badgeOrigin || !env.CORS_ORIGIN?.trim()) return 'unconfigured'
      return env.CORS_ORIGIN.trim() === webOrigin ? 'pass' : 'fail'
    })

  const maintainers = operatorIds(env.MAINTAINERS)
  check('maintainers', 'Maintainer IDs are configured. Confirm reviewer independence for each application.',
    'List established account IDs in MAINTAINERS. Reviewers must belong to a different tenant from the applicant.', () => {
      if (!maintainers.length) return 'unconfigured'
      return maintainers.every(id => identifier.test(id)) ? 'pass' : 'fail'
    })
  check('recovery_roles', 'Incident and settlement operators are separate maintainer groups.',
    'Set TASK_PARTNER_INCIDENT_OPERATORS and TASK_PARTNER_SETTLEMENT_OPERATORS to disjoint, nonempty lists of maintainer IDs.', () => {
      const incident = operatorIds(env.TASK_PARTNER_INCIDENT_OPERATORS)
      const settlement = operatorIds(env.TASK_PARTNER_SETTLEMENT_OPERATORS)
      if (!incident.length || !settlement.length || !maintainers.length) return 'unconfigured'
      // Recovery role checks compare issued account IDs case-sensitively, so
      // configured recovery IDs must match MAINTAINERS entries verbatim while
      // still remaining disjoint across incident and settlement groups.
      const allowed = new Set(maintainers)
      if (![...incident, ...settlement].every(id => identifier.test(id) && allowed.has(id))) return 'fail'
      const responders = new Set(incident.map(id => id.toLowerCase()))
      return settlement.some(id => responders.has(id.toLowerCase())) ? 'fail' : 'pass'
    })

  let restoreCoordinate: string | undefined
  check('restore_key', 'The restore public key is a valid Ed25519 JWK.',
    'Set TASK_PARTNER_RESTORE_PUBLIC_KEY to the offline site operator’s public Ed25519 JWK.', () => {
      if (!env.TASK_PARTNER_RESTORE_PUBLIC_KEY) return 'unconfigured'
      restoreCoordinate = publicKey(JSON.parse(env.TASK_PARTNER_RESTORE_PUBLIC_KEY)).x
      return 'pass'
    })
  check('recovery_keys', 'Recovery key entries are valid and include a production signatory.',
    'Set TASK_PARTNER_RECOVERY_KEYS to public Ed25519 keys for each custodian. Use distinct key IDs per partner and environment and keep the site restore key separate.', () => {
      if (!env.TASK_PARTNER_RECOVERY_KEYS) return 'unconfigured'
      const keys = recoveryAuthorities(env.TASK_PARTNER_RECOVERY_KEYS)
      if (keys.some(row => row.key.x === restoreCoordinate)) return 'fail'
      return keys.some(row => row.environment === 'production') ? 'pass' : 'unconfigured'
    })
  check('verifier_samples', 'Each configured rule has distinct passing and rejected samples.',
    'Set TASK_PARTNER_VERIFIER_FIXTURES to one sample set per exact rule with both passed and rejected examples.', () => {
      if (!env.TASK_PARTNER_VERIFIER_FIXTURES) return 'unconfigured'
      return checkVerifierSamples(env.TASK_PARTNER_VERIFIER_FIXTURES) ? 'pass' : 'unconfigured'
    })
  return { ok: checks.every(row => row.status === 'pass'), checks }
}
