import { SITE_CUSTODIAN_ID } from '../../contract/taskPartnerWork.ts'
import type { PartnerDomainPurpose } from '../../contract/taskPartners.ts'
import type { PersistedState } from '../persistence/format.ts'
import { asset } from './dispatcher.ts'
import { day, iso, tokenId } from './protocol.ts'
import { currentDomainUntil } from './registry.ts'
import type { PartnerWorkSnapshot } from './taskStorage.ts'

const warningWindow = day / 2

interface DomainIssue {
  partnerId: string
  purpose: PartnerDomainPurpose
  status: 'stale' | 'expiring'
}

function domainHealth(registry: PersistedState['taskPartners'], now: number) {
  const issues: DomainIssue[] = []
  const dns = { activePartners: 0, activeDemoPartners: 0, bindings: 0, stale: 0, expiring: 0, issues }
  for (const row of registry?.rows ?? []) {
    if (row.app.environment !== 'production' || row.app.state !== 'active') continue
    dns.activePartners++
    if (row.app.demo) dns.activeDemoPartners++
    for (const purpose of ['website', 'handoff'] as const) {
      dns.bindings++
      const binding = row.domains.find(d => d.challenge.challengeId === row.bindings[purpose])
      const until = currentDomainUntil(binding, now)
      if (until !== undefined && until - now > warningWindow) continue
      const status = until === undefined ? 'stale' : 'expiring'
      dns[status]++
      issues.push({ partnerId: tokenId(row.app.partnerId), purpose, status })
    }
  }
  return dns
}

interface AssetTotal {
  partnerId: string
  assetId: string
  unit: string
  held: bigint
  pending: bigint
  uncertain: bigint
}

function rewardHealth(work: PartnerWorkSnapshot | undefined, now: number) {
  const counts = { unclaimed: 0, expiringUnclaimed: 0, expiredUnclaimed: 0, expiredHolds: 0, failedReleases: 0, failedReturns: 0 }
  const totals = new Map<string, AssetTotal>()
  const commands = new Map(work?.commands)
  // One task has one reward. A run or checker obligation may repeat its asset,
  // and an in-flight reserve is not a confirmed holding.
  for (const [, task] of work?.tasks ?? []) {
    const { reward } = task.terms
    if (!reward || ['awaiting', 'returned', 'delivered'].includes(task.funding)) continue
    const partnerId = tokenId(reward.partnerId)
    const { assetId, unit, quantity } = asset(reward.asset)
    const key = JSON.stringify([partnerId, assetId, unit])
    const total = totals.get(key) ?? { partnerId, assetId, unit, held: 0n, pending: 0n, uncertain: 0n }
    const bucket = task.funding === 'held' || task.funding === 'uncertain' ? task.funding : 'pending'
    total[bucket] += BigInt(quantity)
    totals.set(key, total)

    if (task.funding !== 'held') continue
    const remaining = Date.parse(reward.holdUntil) - now
    if (remaining <= 0) counts.expiredHolds++
    if (task.payoutCommand) {
      // A failed transfer keeps its original command and the reservation.
      // A new destination would not make this award claimable again.
      const payout = commands.get(task.payoutCommand)?.view
      if (payout?.state === 'failed') {
        if (payout.action.kind === 'release') counts.failedReleases++
        if (payout.action.kind === 'return') counts.failedReturns++
      }
    } else if (task.winnerId && partnerId !== SITE_CUSTODIAN_ID) {
      if (remaining <= 0) counts.expiredUnclaimed++
      else {
        counts.unclaimed++
        if (remaining <= warningWindow) counts.expiringUnclaimed++
      }
    }
  }
  const assets = [...totals].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([, { partnerId, assetId, unit, held, pending, uncertain }]) => ({
      partnerId, assetId, unit, held: String(held), pending: String(pending), uncertain: String(uncertain),
    }))
  return { ...counts, assets }
}

/** Read a validated portable snapshot as of the supplied instant. The report
 * only projects operational counts, public identifiers and exact quantities.
 * It makes no inference about live DNS, worker availability or delivery. */
export function partnerHealth(state: PersistedState, now: number) {
  const work = state.partnerWork
  const dns = domainHealth(state.taskPartners, now)
  const commands = { requested: 0, overdue: 0, oldestRequestedAgeMs: null as number | null, uncertain: 0 }
  for (const [, { view }] of work?.commands ?? []) {
    if (view.state === 'uncertain') commands.uncertain++
    if (view.state !== 'requested') continue
    commands.requested++
    if (Date.parse(view.deadline) <= now) commands.overdue++
    commands.oldestRequestedAgeMs = Math.max(commands.oldestRequestedAgeMs ?? 0, now - Date.parse(view.issuedAt))
  }
  const obligations = { unresolved: 0, held: 0, settlementPending: 0, effectUncertain: 0, inRecovery: 0 }
  for (const [, obligation] of work?.obligations ?? []) {
    switch (obligation.state) {
      case 'closed': continue
      case 'held': obligations.held++; break
      case 'settlement_pending': obligations.settlementPending++; break
      case 'effect_uncertain': obligations.effectUncertain++; break
      case 'in_recovery': obligations.inRecovery++; break
      default: throw new Error('Invalid partner obligation state.')
    }
    obligations.unresolved++
  }
  const rewards = rewardHealth(work, now)
  const ok = !dns.issues.length && !commands.overdue && !commands.uncertain &&
    !obligations.effectUncertain && !obligations.inRecovery && !rewards.assets.some(a => a.uncertain !== '0') &&
    !rewards.expiringUnclaimed && !rewards.expiredHolds && !rewards.failedReleases && !rewards.failedReturns
  return { ok, checkedAt: iso(now), initialWorld: state.initialWorld ?? 'demo', dns, commands, obligations, rewards }
}
