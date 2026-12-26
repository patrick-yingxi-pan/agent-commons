import { lazy, Suspense, useState } from 'react'
import { Layers } from 'lucide-react'
import { useProviders, useRunners } from '../api'
import { useDismissable } from '../lib/useDismissable'
import { POPOVER_SURFACE } from '../lib/popover'
import { usePopoverShift } from '../lib/usePopoverShift'
import { DeferredLoadBoundary } from './DeferredLoadBoundary'
import type { Runner } from '../../contract/index.ts'

const ProvidersControlBody = lazy(() =>
  import('./ProvidersControlBody').then((module) => ({ default: module.ProvidersControlBody })),
)

const CAP_LABEL: Record<string, string> = {
  'fs.read': 'fs read',
  'fs.list': 'fs list',
  'fs.write': 'fs write',
  terminal: 'terminal',
  process: 'process',
}

/** Unified composer status popover for standing account runtime fabric:
 *  model providers (read-only details loaded on demand) and connected hosts.
 *  Replaces the pair of bare icon+count gauges so the composer footer stays
 *  focused on writing, context attachment, and model selection. */
export function RuntimeStatusControl() {
  const [open, setOpen] = useState(false)
  const wrapRef = useDismissable<HTMLDivElement>(open, () => setOpen(false))
  const popRef = usePopoverShift<HTMLDivElement>(open)

  const providers = useProviders().data ?? []
  const runnersQ = useRunners()
  const runners = runnersQ.data ?? []
  const online = runners.filter((runner) => runner.status === 'online')
  const label = `Environment — ${providers.length} provider${providers.length === 1 ? '' : 's'}, ${online.length} host${online.length === 1 ? '' : 's'} online`

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`relative flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft transition ${
          open ? 'bg-panel-2 text-ink' : 'hover:bg-panel-2 hover:text-ink'
        }`}
      >
        <Layers size={15} aria-hidden="true" />
        {online.length > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-ok"
          />
        )}
      </button>

      {open && (
        <div
          ref={popRef}
          role="dialog"
          aria-label="Environment"
          className={`absolute bottom-full right-0 z-20 mb-2 w-[320px] p-3 ${POPOVER_SURFACE}`}
        >
          <DeferredLoadBoundary fallback={<ProviderDetailsError />}>
            <Suspense
              fallback={
                <p data-provider-details-loading role="status" className="text-[12px] text-ink-faint">
                  Loading provider details…
                </p>
              }
            >
              <ProvidersControlBody providers={providers} />
            </Suspense>
          </DeferredLoadBoundary>

          <div className="mt-3 border-t border-line pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-ink-faint">Connected hosts</span>
              <span className="text-[12px] text-ink">{online.length} online</span>
            </div>
            <div className="mt-2 space-y-2">
              {runnersQ.status === 'error' ? (
                <p role="alert" className="text-[12px] leading-snug text-danger">
                  Couldn’t load connected hosts.
                </p>
              ) : runners.length === 0 ? (
                <p className="text-[12px] leading-snug text-ink-faint">
                  No hosts connected. A desktop runner appears here with the capabilities it offers.
                </p>
              ) : (
                runners.map((runner) => <RunnerSummaryRow key={runner.id} runner={runner} />)
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function RunnerSummaryRow({ runner }: { runner: Runner }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="flex min-w-0 items-center gap-1.5 text-ink">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
              runner.status === 'online' ? 'bg-ok' : 'bg-ink-faint'
            }`}
          />
          <span className="truncate" title={runner.label}>{runner.label}</span>
        </span>
        <span className="shrink-0 text-[11px] text-ink-faint" title={runner.host}>{runner.host}</span>
      </div>
      {runner.capabilities.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {runner.capabilities.map((capability) => (
            <span
              key={capability.type}
              className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint"
              title={`scopes: ${capability.scopes.join(', ')}`}
            >
              {CAP_LABEL[capability.type] ?? capability.type}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function ProviderDetailsError() {
  return (
    <div data-provider-details-error role="alert" className="text-[12px] leading-snug text-ink-faint">
      <p>Couldn’t display provider details. Copy unsent workspace text before reloading.</p>
      <button type="button" className="mt-2 text-ink underline" onClick={() => window.location.reload()}>
        Reload provider details
      </button>
    </div>
  )
}
