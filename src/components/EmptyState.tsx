/** The empty conversation surface — the draft's "What should we work on?"
 *  invitation (with the FWD-1 pre-attach launcher) and the reopened-empty
 *  session's quieter variant. ONE component for every conversation host
 *  (the singleton surface and every split pane) — a draft must look the same
 *  wherever it renders (homogeneity, universal split Phase 6). */
import { AddContextButton } from './AddContextButton'
import { Bot, Box, Cpu, Shapes } from 'lucide-react'
import { DRAFT_ID, type Live } from '../data/liveSession'
import type { AddedContext, SectionId } from '../types'
import { PAGE_ACTION_BUTTON_CLASS } from '../lib/button'

export function EmptyState({
  mode,
  live,
  onNewSessionWith,
  onOpenModelSetup,
  onOpenSection,
}: {
  mode: 'draft' | 'empty'
  /** The draft's live context (drives the launcher's "Added" ticks). Draft mode only. */
  live?: Live
  /** Start a new chat with a context pre-attached (FWD-1). Draft mode only. */
  onNewSessionWith?: (ctx: AddedContext) => void
  /** A resolved provider registry has no runnable entry. Opens the one Models
   * setup surface through this pane's normal, back-carrying navigation door. */
  onOpenModelSetup?: () => void
  /** Optional quick-start jump doors to core workspace surfaces. */
  onOpenSection?: (section: SectionId) => void
}) {
  if (mode === 'draft') {
    if (onOpenModelSetup) {
      return (
        <div className="flex h-full flex-col items-center justify-center px-4 py-6 text-center" data-model-setup>
          <div className="w-full max-w-md rounded-[10px] border border-line bg-surface px-6 py-6 text-left sm:px-7 sm:py-7">
            <div aria-hidden="true" className="mb-4 h-[2px] w-7 bg-accent" />
            <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-md border border-line-strong bg-canvas text-accent">
              <Cpu size={17} aria-hidden />
            </div>
            <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">Connect a model to begin</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
              Add a Messages API endpoint or connect one of your own AI sessions. Where secure device storage is
              available, API keys stay encrypted outside your workspace data.
            </p>
            <button
              type="button"
              onClick={onOpenModelSetup}
              className={`mt-5 ${PAGE_ACTION_BUTTON_CLASS}`}
            >
              Connect a model
            </button>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
              After a connection is verified, this untouched draft reopens ready for your first message.
            </p>
          </div>
        </div>
      )
    }
    return (
      <div className="flex flex-col items-center px-4 pb-2 pt-5 text-center">
        <div className="max-w-lg">
          <div aria-hidden="true" className="mx-auto mb-3 h-[2px] w-7 bg-accent" />
          <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">What should we work on?</h2>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            {live && onNewSessionWith && (
              // Pre-attached entry shortcuts (FWD-1): start this thread already holding a
              // repo / folder / connector — the old per-mode "New Code/Cowork" entries as
              // shortcuts, not tabs. Reuses the one attach funnel + picker.
              <AddContextButton
                sessionId={DRAFT_ID}
                variant="inline"
                label="Start with a repo, folder, or connector…"
                onAttach={onNewSessionWith}
                connectors={live.connectors}
                repos={live.repos}
                attachments={live.attachments}
                workspaces={live.workspaces}
              />
            )}
            {onOpenSection && (
              <div className="flex flex-wrap items-center justify-center gap-1" aria-label="Quick destinations">
                <span aria-hidden="true" className="hidden text-line-strong sm:inline">·</span>
                {([
                  ['projects', 'Projects', Box],
                  ['agents', 'Agents', Bot],
                  ['artifacts', 'Artifacts', Shapes],
                ] as const).map(([section, label, Icon]) => (
                  <button
                    key={section}
                    type="button"
                    aria-label={`Open ${label}`}
                    onClick={() => onOpenSection(section)}
                    className="inline-flex min-h-6 items-center gap-1 rounded-md px-2 py-0.5 text-[12px] text-ink-soft ring-1 ring-inset ring-transparent transition hover:bg-surface hover:text-ink hover:ring-line"
                  >
                    <Icon size={12} aria-hidden="true" className="shrink-0 text-ink-faint" />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="max-w-sm">
        <div aria-hidden="true" className="mx-auto mb-3.5 h-[2px] w-7 bg-accent" />
        <h2 className="font-serif text-xl font-semibold tracking-[-0.015em] text-ink">No messages yet</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
          Start typing below to pick this session back up.
        </p>
      </div>
    </div>
  )
}
