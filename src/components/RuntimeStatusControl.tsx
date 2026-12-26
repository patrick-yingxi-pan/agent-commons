import { lazy, Suspense, useState } from 'react'
import { Layers } from 'lucide-react'
import { useProviders, useRunners } from '../api'
import { useDismissable } from '../lib/useDismissable'
import { POPOVER_SURFACE } from '../lib/popover'
import { usePopoverShift } from '../lib/usePopoverShift'
import { DeferredLoadBoundary } from './DeferredLoadBoundary'

const ProvidersControlBody = lazy(() =>
  import('./ProvidersControlBody').then((module) => ({ default: module.ProvidersControlBody })),
)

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
              <ProvidersControlBody providers={providers} runners={runners} onlineCount={online.length} runnersError={runnersQ.status === 'error'} />
            </Suspense>
          </DeferredLoadBoundary>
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
