import { authorityLabel, providerPlanLabel } from '../lib/agentCommonsLabels'
import type { ModelProvider, Runner } from '../../contract/index.ts'

const CAP_LABEL: Record<string, string> = {
  'fs.read': 'fs read',
  'fs.list': 'fs list',
  'fs.write': 'fs write',
  terminal: 'terminal',
  process: 'process',
}

/** Read-only registry details; the eager gauge owns count, opening and containment. */
export function ProvidersControlBody({
  providers,
  runners,
  onlineCount = 0,
  runnersError = false,
}: {
  providers: ModelProvider[]
  runners?: Runner[]
  onlineCount?: number
  runnersError?: boolean
}) {
  return (
    <>
      <div data-provider-details>
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-ink-faint">Model providers</span>
          <span className="text-[12px] text-ink">{providers.length} registered</span>
        </div>

        <div className="mt-2.5 space-y-2.5">
          {providers.length === 0 && (
            <p className="text-[12px] leading-snug text-ink-faint">
              No providers registered. A cognition source an Agent can run on appears here with
              the effort levels and plan it offers.
            </p>
          )}
          {providers.map((p) => (
            <ProviderRow key={p.id} provider={p} />
          ))}
        </div>

        <p className="mt-3 border-t border-line pt-2.5 text-[11px] leading-tight text-ink-faint">
          An Agent's cognition source — referenced by id, never attached as context.
        </p>
      </div>

      {runners !== undefined && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-ink-faint">Connected hosts</span>
            <span className="text-[12px] text-ink">{onlineCount} online</span>
          </div>
          <div className="mt-2 space-y-2">
            {runnersError ? (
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
      )}
    </>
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

function ProviderRow({ provider }: { provider: ModelProvider }) {
  // The plan is the cascade root (D8): an Agent's budget must attenuate it. The
  // seeded default declares none, inheriting the account plan.
  const planLabel = providerPlanLabel(provider)
  return (
    <div data-provider-details-row={provider.id}>
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-ink">{provider.label}</span>
        <span className="text-ink-faint">{provider.modelFamily}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {provider.effortLevels.map((e) => (
          <span key={e} className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint">
            {e}
          </span>
        ))}
      </div>
      <p className="mt-1 text-[10px] leading-tight text-ink-faint">Grants {authorityLabel(provider.authority)}</p>
      <p className="mt-0.5 text-[10px] leading-tight text-ink-faint">{planLabel}</p>
    </div>
  )
}
