import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { Lock, Play } from 'lucide-react'
import type { AttentionLedger } from '../../contract/index.ts'
import { SOFT_BUTTON_CLASS } from '../lib/button.ts'
import { STANDING_DOOR_CLASS } from '../lib/textDoor.ts'
import { DeferredLoadBoundary } from './DeferredLoadBoundary.tsx'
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

  const startBtn = own && onStartSession && (
    <button
      type="button"
      onClick={onStartSession}
      className={`${SOFT_BUTTON_CLASS} inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px]`}
    >
      <Play size={12} aria-hidden="true" />
      Start session{sessionCount > 0 ? ` (${sessionCount})` : ''}
    </button>
  )

  if (!asksCount && !openWorkCount && !inReviewCount && !landedCount && !govTotal && !escalations) {
    return (
      <div
        data-project-pulse="quiet"
        className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-[12px] text-ink-soft"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Lock size={12} className={guarded ? 'text-ok-text' : 'text-ink-faint'} aria-hidden="true" />
            {guarded ? 'Guarded' : 'Unguarded'}
          </span>
          <span className="text-ink-faint">· No open work or pending asks</span>
          {sessionCount > 0 && (
            <span className="tabular-nums text-ink-faint">
              · {sessionCount} session{sessionCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
        {startBtn}
      </div>
    )
  }

  const humanPct = govTotal > 0 ? Math.round((humanActs / govTotal) * 100) : 0
  const delegatedPct = govTotal > 0 ? Math.round((delegatedActs / govTotal) * 100) : 0
  const machinePct = govTotal > 0 ? Math.max(0, 100 - humanPct - delegatedPct) : 0
  const pills: readonly [string, number, string, string, string?][] = [
    [
      'Attention',
      asksCount,
      'needs you',
      asksCount > 0
        ? 'border-warn/40 bg-warn-tint font-medium text-warn-text hover:border-warn'
        : 'border-line bg-panel/40 text-ink-soft hover:border-line-strong',
      asksCount > 0 ? 'bg-warn' : 'bg-line-strong',
    ],
    ['Open work', openWorkCount, 'open work', 'border-line bg-panel/60 text-ink hover:border-line-strong', openWorkCount > 0 ? 'bg-co' : 'bg-line-strong'],
    ['Changes', inReviewCount, 'in review', 'border-line bg-panel/60 text-ink hover:border-line-strong', inReviewCount > 0 ? 'bg-accent' : 'bg-line-strong'],
    ['Changes', landedCount, 'landed', 'border-line bg-panel/30 text-ink-soft hover:border-line-strong hover:text-ink'],
  ]

  return (
    <div data-project-pulse className="mb-6 space-y-3 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {pills.map(([target, count, text, cls, dotTone]) => (
            <button
              key={text}
              type="button"
              onClick={() => onJumpToSection?.(target)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] transition ${cls}`}
            >
              {dotTone && <span className={`h-2 w-2 rounded-full ${dotTone}`} aria-hidden="true" />}
              <span className={`font-semibold tabular-nums ${!dotTone ? 'text-ok-text' : ''}`}>{count}</span>
              <span>{text}</span>
            </button>
          ))}
          <span className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[12px] text-ink-soft">
            <Lock size={12} className={guarded ? 'text-ok-text' : 'text-ink-faint'} aria-hidden="true" />
            {guarded ? 'Guarded' : 'Unguarded'}
          </span>
        </div>
        {startBtn}
      </div>

      <div className="space-y-1.5 border-t border-line/70 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-ink-soft">Recorded governance acts</span>
          <div className="flex flex-wrap items-center gap-2.5 tabular-nums text-ink-faint">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-co" aria-hidden="true" />{humanActs} human</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-accent" aria-hidden="true" />{delegatedActs} delegated</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-ok" aria-hidden="true" />{machineActs} machine</span>
            {escalations > 0 && (
              <span className="rounded bg-warn-tint px-1.5 font-medium text-warn-text">
                {escalations} escalation{escalations === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
        {govTotal > 0 && (
          <div
            role="img"
            aria-label={`Governance balance: ${humanActs} human, ${delegatedActs} delegated, ${machineActs} machine`}
            className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-panel-2"
          >
            {humanActs > 0 && <div style={{ width: `${humanPct}%` }} className="bg-co" />}
            {delegatedActs > 0 && <div style={{ width: `${delegatedPct}%` }} className="bg-accent" />}
            {machineActs > 0 && <div style={{ width: `${machinePct}%` }} className="bg-ok" />}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-line/70 pt-2 text-[11px] text-ink-faint">
        <span className="font-semibold uppercase tracking-wide">Jump to</span>
        <button type="button" onClick={() => onJumpToSection?.('About')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
          Overview &amp; Coordination
        </button>
        {own && (
          <button type="button" onClick={() => onJumpToSection?.('Instructions')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
            Configuration
          </button>
        )}
        <button type="button" onClick={() => onJumpToSection?.('Changes')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
          History &amp; Discussion
        </button>
      </div>
    </div>
  )
}

/* ── Deferred heavy resource visuals ('resource-visuals' chunk) ───────────── */

const load = () => import('./ResourceVisuals.tsx')
function defer<K extends keyof typeof RV>(key: K, fallback: ReactNode = null) {
  const Comp = lazy(() => load().then((m) => ({ default: m[key] as unknown as ComponentType<any> })))
  return ((props: any) => (
    <DeferredLoadBoundary fallback={null}>
      <Suspense fallback={fallback}><Comp {...props} /></Suspense>
    </DeferredLoadBoundary>
  )) as (typeof RV)[K]
}

const LazySubGoalLeaseHorizonBar = defer(
  'SubGoalLeaseHorizonBar',
  <div className="mt-1.5 h-4 max-w-xs" aria-hidden="true" />,
)

export function SubGoalLeaseHorizonBar(props: {
  at?: number
  expiresAt?: number
  status: string
  now?: number
}) {
  if (props.at == null || props.expiresAt == null || props.expiresAt <= props.at) return null
  return <LazySubGoalLeaseHorizonBar {...props} />
}

export const CoordinationGovernanceStrip = defer(
  'CoordinationGovernanceStrip',
  <div className="mt-3 min-h-6 border-t border-line/70 pt-2.5" aria-hidden="true" />,
)

export const RoutineRowRunGlyphs = defer('RoutineRowRunGlyphs')
export const RoutineFusedTraceBand = defer(
  'RoutineFusedTraceBand',
  <div className="mb-6 min-h-[138px] rounded-xl border border-line bg-surface p-3.5" aria-hidden="true" />,
)
export const AuthoritySieveAndBulletCard = defer('AuthoritySieveAndBulletCard')
export const AuditContingencyMatrix = defer('AuditContingencyMatrix')
export const ProvenanceBreadcrumbTrail = defer('ProvenanceBreadcrumbTrail')
export const ObservedRateLimitBars = defer('ObservedRateLimitBars')
export const SessionRelaySlotStrip = defer('SessionRelaySlotStrip')
export const McpAdmissionWafer = defer('McpAdmissionWafer')
export const A2aImportEdgeBadge = defer('A2aImportEdgeBadge')
const LazyConnectedResourcesEgoStrip = defer(
  'ConnectedResourcesEgoStrip',
  <div className="mb-5 min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2.5" aria-hidden="true" />,
)
export const ConnectedResourcesEgoStrip: typeof RV.ConnectedResourcesEgoStrip = (props) =>
  !props.centerLabel || (!(props.upstreamItems?.length) && !props.downstreamItems.length)
    ? null
    : <LazyConnectedResourcesEgoStrip {...props} />
