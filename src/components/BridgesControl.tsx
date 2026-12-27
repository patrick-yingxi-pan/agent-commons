import { Network } from 'lucide-react'
import { useBridges } from '../api'
import { useRelations } from '../controller/useRelations'
import { STANDING_DOOR_CLASS } from '../lib/textDoor'
import { GaugePopover } from './GaugePopover'
import type { Bridge } from '../../contract/index.ts'

/** Deferred read-only Bridge list inside `RuntimeStatusControl` popover. */
export function BridgesControlBody({
  bridges,
  failed,
  onClose,
}: {
  bridges: Bridge[]
  failed: boolean
  onClose: () => void
}) {
  const rel = useRelations()
  const online = bridges.filter((b) => b.status === 'online')
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-ink-faint">Connected bridges</span>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-ink">{online.length} online</span>
          <button
            type="button"
            onClick={() => {
              onClose()
              rel.navigate('bridges')
            }}
            className={`inline-flex min-h-6 min-w-6 items-center px-1 text-[11px] text-ink-soft hover:text-ink ${STANDING_DOOR_CLASS}`}
          >
            Manage
          </button>
        </div>
      </div>
      <div className="mt-2 space-y-2">
        {failed ? (
          <p role="alert" className="text-[12px] leading-snug text-danger">
            Couldn’t load connected bridges.
          </p>
        ) : bridges.length === 0 ? (
          <p className="text-[12px] leading-snug text-ink-faint">
            No Bridges connected. Pair a machine or private VPC Bridge to provision resources into your workspace.
          </p>
        ) : (
          bridges.map((bridge) => (
            <BridgeSummaryRow
              key={bridge.id}
              bridge={bridge}
              onOpen={() => {
                onClose()
                rel.navigate('bridges', bridge.id)
              }}
            />
          ))
        )}
      </div>
    </div>
  )
}

function BridgeSummaryRow({ bridge, onOpen }: { bridge: Bridge; onOpen: () => void }) {
  const provisioned = bridge.provisions.filter((p) => p.provisioned).length
  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <button
          type="button"
          onClick={onOpen}
          className={`flex min-h-6 min-w-6 items-center gap-1.5 text-left text-ink hover:text-accent-strong ${STANDING_DOOR_CLASS}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
              bridge.status === 'online' ? 'bg-ok' : 'bg-ink-faint'
            }`}
          />
          <span className="truncate" title={bridge.label}>
            {bridge.label}
          </span>
        </button>
        <span className="max-w-[120px] shrink-0 truncate text-[11px] text-ink-faint" title={bridge.host}>
          {bridge.host}
        </span>
      </div>
      <div className="pl-3.5 text-[11px] text-ink-faint">
        {provisioned}/{bridge.offerings.length} provisioned into Layer 2
      </div>
    </div>
  )
}

/** Bridges gauge: ambient indicator of Layer-1 Bridges connected to this
 *  workspace and the offerings each provisions into Layer 2. Reads `useBridges()`;
 *  `bridge.changed` keeps it live. */
export function BridgesControl() {
  const bridges = useBridges().data ?? []
  const online = bridges.filter((b) => b.status === 'online')

  return (
    <GaugePopover
      icon={<Network size={15} className="text-ink-faint" />}
      count={online.length}
      title={`Bridges — ${online.length} online`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-ink-faint">Connected bridges</span>
        <span className="text-[12px] text-ink">{online.length} online</span>
      </div>

      <div className="mt-2.5 space-y-2.5">
        {bridges.length === 0 && (
          <p className="text-[12px] leading-snug text-ink-faint">
            No Bridges connected. Pair a machine or private VPC Bridge to provision resources into your workspace.
          </p>
        )}
        {bridges.map((b) => (
          <BridgeGaugeRow key={b.id} bridge={b} />
        ))}
      </div>

      <p className="mt-3 border-t border-line pt-2.5 text-[11px] leading-tight text-ink-faint">
        Bridges connect machines and networks at Layer 1 and provision resources into Layer 2.
      </p>
    </GaugePopover>
  )
}

function BridgeGaugeRow({ bridge }: { bridge: Bridge }) {
  const provisioned = bridge.provisions.filter((p) => p.provisioned).length
  return (
    <div>
      <div className="flex items-center justify-between text-[12px]">
        <span className="flex items-center gap-1.5 text-ink">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 rounded-full ${
              bridge.status === 'online' ? 'bg-ok' : 'bg-ink-faint'
            }`}
          />
          {bridge.label}
        </span>
        <span className="text-ink-faint">{bridge.host}</span>
      </div>
      <div className="mt-1 text-[11px] text-ink-faint">
        {provisioned} of {bridge.offerings.length} offering{bridge.offerings.length === 1 ? '' : 's'} provisioned
      </div>
    </div>
  )
}
