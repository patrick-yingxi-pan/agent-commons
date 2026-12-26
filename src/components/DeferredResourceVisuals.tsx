import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { Lock, Play } from 'lucide-react'
import type {
  AttentionLedger,
  Commission,
  Delegation,
  ProjectSubGoal,
} from '../../contract/index.ts'
import { SOFT_BUTTON_CLASS } from '../lib/button.ts'
import { STANDING_DOOR_CLASS } from '../lib/textDoor.ts'
import type * as RV from './ResourceVisuals.tsx'

/* ── Synchronous Frame-0 ProjectDetail bands (zero post-mount layout shift) ─ */

export function ProjectPulseBand({
  openWorkCount,
  inReviewCount,
  landedCount,
  sessionCount,
  guarded,
  own,
  ledger,
  onStartSession,
  onJumpToSection,
}: {
  openWorkCount: number
  inReviewCount: number
  landedCount: number
  sessionCount: number
  guarded: boolean
  own: boolean
  ledger?: AttentionLedger
  onStartSession?: () => void
  onJumpToSection?: (sectionTitle: string) => void
}) {
  const asksCount = ledger?.asks.length ?? 0
  const humanActs = ledger?.humanActs ?? 0
  const delegatedActs = ledger?.delegatedActs ?? 0
  const machineActs = ledger?.machineActs ?? 0
  const escalations = ledger?.escalations ?? 0
  const govTotal = humanActs + delegatedActs + machineActs
  const humanPct = govTotal > 0 ? Math.round((humanActs / govTotal) * 100) : 0
  const delegatedPct = govTotal > 0 ? Math.round((delegatedActs / govTotal) * 100) : 0
  const machinePct = govTotal > 0 ? Math.max(0, 100 - humanPct - delegatedPct) : 0

  const pill = 'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] transition'
  const dot = (on: boolean, tone: string) => (
    <span className={`h-2 w-2 rounded-full ${on ? tone : 'bg-line-strong'}`} aria-hidden="true" />
  )

  return (
    <div data-project-pulse className="mb-6 space-y-3 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onJumpToSection?.('Attention')}
            className={`${pill} ${
              asksCount > 0
                ? 'border-warn/40 bg-warn-tint font-medium text-warn-text hover:border-warn'
                : 'border-line bg-panel/40 text-ink-soft hover:border-line-strong'
            }`}
          >
            {dot(asksCount > 0, 'bg-warn')}
            <span className="font-semibold tabular-nums">{asksCount}</span>
            <span>needs you</span>
          </button>
          <button
            type="button"
            onClick={() => onJumpToSection?.('Open work')}
            className={`${pill} border-line bg-panel/60 text-ink hover:border-line-strong`}
          >
            {dot(openWorkCount > 0, 'bg-co')}
            <span className="font-semibold tabular-nums">{openWorkCount}</span>
            <span className="text-ink-soft">open work</span>
          </button>
          <button
            type="button"
            onClick={() => onJumpToSection?.('Changes')}
            className={`${pill} border-line bg-panel/60 text-ink hover:border-line-strong`}
          >
            {dot(inReviewCount > 0, 'bg-accent')}
            <span className="font-semibold tabular-nums">{inReviewCount}</span>
            <span className="text-ink-soft">in review</span>
          </button>
          <button
            type="button"
            onClick={() => onJumpToSection?.('Changes')}
            className={`${pill} border-line bg-panel/30 text-ink-soft hover:border-line-strong hover:text-ink`}
          >
            <span className="font-semibold tabular-nums text-ok-text">{landedCount}</span>
            <span>landed</span>
          </button>
          <span className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[12px] text-ink-soft">
            <Lock size={12} className={guarded ? 'text-ok-text' : 'text-ink-faint'} aria-hidden="true" />
            {guarded ? 'Guarded' : 'Unguarded'}
          </span>
        </div>

        {own && onStartSession && (
          <button
            type="button"
            onClick={onStartSession}
            className={`${SOFT_BUTTON_CLASS} inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]`}
          >
            <Play size={12} aria-hidden="true" />
            Start session{sessionCount > 0 ? ` (${sessionCount})` : ''}
          </button>
        )}
      </div>

      <div className="space-y-1.5 border-t border-line/70 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-ink-soft">Recorded governance acts</span>
          <div className="flex flex-wrap items-center gap-2.5 tabular-nums text-ink-faint">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-co" aria-hidden="true" />
              {humanActs} human
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-accent" aria-hidden="true" />
              {delegatedActs} delegated
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-ok" aria-hidden="true" />
              {machineActs} automated
            </span>
            {escalations > 0 && (
              <span className="rounded bg-warn-tint px-1.5 font-medium text-warn-text">
                {escalations} escalation{escalations === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
        <div
          role="img"
          aria-label={`Governance balance: ${humanActs} human, ${delegatedActs} delegated, ${machineActs} automated`}
          className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-panel-2"
        >
          {humanActs > 0 && <div style={{ width: `${humanPct}%` }} className="bg-co" />}
          {delegatedActs > 0 && <div style={{ width: `${delegatedPct}%` }} className="bg-accent" />}
          {machineActs > 0 && <div style={{ width: `${machinePct}%` }} className="bg-ok" />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/70 pt-2 text-[11px] text-ink-faint">
        <span className="font-semibold uppercase tracking-wide">Jump to</span>
        <button type="button" onClick={() => onJumpToSection?.('About')} className={STANDING_DOOR_CLASS}>
          Overview &amp; Coordination
        </button>
        {own && (
          <>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => onJumpToSection?.('Instructions')} className={STANDING_DOOR_CLASS}>
              Configuration
            </button>
          </>
        )}
        <span aria-hidden="true">·</span>
        <button type="button" onClick={() => onJumpToSection?.('Changes')} className={STANDING_DOOR_CLASS}>
          History &amp; Discussion
        </button>
      </div>
    </div>
  )
}

export function SubGoalLeaseHorizonBar({
  at,
  expiresAt,
  status,
  now = Date.now(),
}: {
  at?: number
  expiresAt?: number
  status: string
  now?: number
}) {
  if (at == null || expiresAt == null || expiresAt <= at) return null
  const total = expiresAt - at
  const remaining = Math.max(0, expiresAt - now)
  const pct = Math.max(4, Math.min(100, Math.round((remaining / total) * 100)))
  const expiringSoon = remaining > 0 && remaining / total < 0.2
  const barTone =
    remaining === 0 ? 'bg-line-strong' : expiringSoon ? 'bg-warn' : status === 'committed' ? 'bg-accent' : 'bg-ok'

  return (
    <div className="mt-1.5 flex max-w-xs items-center gap-2" aria-label={`Sub-goal lease ${pct}% remaining`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-2">
        <div style={{ width: `${pct}%` }} className={`h-full rounded-full ${barTone}`} />
      </div>
      <span className={`font-mono text-[10px] tabular-nums ${expiringSoon ? 'font-medium text-warn-text' : 'text-ink-faint'}`}>
        {remaining === 0 ? 'lapsed' : `${pct}%`}
      </span>
    </div>
  )
}

export function CoordinationGovernanceStrip({
  commissions,
  subGoals,
  delegations,
  agentLabels,
}: {
  commissions: readonly Commission[]
  subGoals: readonly ProjectSubGoal[]
  delegations: readonly Delegation[]
  agentLabels: ReadonlyMap<string, string>
}) {
  const standingAgents = commissions.filter((c) => c.standing === true)
  const activeHolders = new Set(subGoals.map((s) => s.holder))
  const decideCount = delegations.filter((d) => d.mode === 'decide').length
  const draftCount = delegations.filter((d) => d.mode === 'draft').length
  const gateLabel =
    decideCount > 0
      ? `Delegated decide (${decideCount})`
      : draftCount > 0
        ? `Agent draft → Human approve (${draftCount})`
        : 'Human approval'

  return (
    <div className="mt-3 flex min-h-6 flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5 text-[11px] text-ink-soft">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="shrink-0 font-medium text-ink-faint">Pool:</span>
        <span className="shrink-0">{commissions.length} commissioned</span>
        {standingAgents.length > 0 && (
          <span
            className="min-w-0 truncate rounded-md border border-line bg-panel px-2 text-ink-soft"
            title="Development simulates standing dispatch in role-rank order; release profiles keep posted work open (MOCK-9)."
          >
            {standingAgents.map((c) => {
              const name = agentLabels.get(c.agentId) ?? c.agentLabel ?? c.agentId
              const busy = activeHolders.has(c.id)
              return `${name} (${busy ? 'active' : 'standing · dev-sim'})`
            }).join(', ')}
          </span>
        )}
      </div>
      <span className="shrink-0 text-ink-faint">
        Judgment gate: <strong className="font-medium text-ink">{gateLabel}</strong>
      </span>
    </div>
  )
}

/* ── Deferred heavy resource visuals ('resource-visuals' chunk) ───────────── */

const load = () => import('./ResourceVisuals.tsx')
function defer<K extends keyof typeof RV>(key: K, fallback: ReactNode = null) {
  const Comp = lazy(() => load().then((m) => ({ default: m[key] as unknown as ComponentType<any> })))
  return ((props: any) => <Suspense fallback={fallback}><Comp {...props} /></Suspense>) as (typeof RV)[K]
}

export const RoutineRowRunGlyphs = defer('RoutineRowRunGlyphs')
export const RoutineFusedTraceBand = defer(
  'RoutineFusedTraceBand',
  <div className="mb-6 min-h-[138px] rounded-xl border border-line bg-surface p-3.5" aria-hidden="true" />,
)
export const AuthoritySieveAndBulletCard = defer('AuthoritySieveAndBulletCard')
export const ProvenanceBreadcrumbTrail = defer('ProvenanceBreadcrumbTrail')
export const ObservedRateLimitBars = defer('ObservedRateLimitBars')
export const SessionRelaySlotStrip = defer('SessionRelaySlotStrip')
export const McpAdmissionWafer = defer('McpAdmissionWafer')
export const A2aImportEdgeBadge = defer('A2aImportEdgeBadge')
export const ConnectedResourcesEgoStrip = defer(
  'ConnectedResourcesEgoStrip',
  <div className="mb-5 min-h-[42px] rounded-xl border border-line bg-surface px-3.5 py-2.5" aria-hidden="true" />,
)
