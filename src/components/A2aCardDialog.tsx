import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ExternalLink, MinusCircle, Share2, X } from 'lucide-react'
import type { A2aAgentCard } from '../../contract/index.ts'
import { SOFT_BUTTON_CLASS } from '../lib/button'
import {
  BOUNDED_DIALOG_BODY_CLASS,
  BOUNDED_DIALOG_LAYER_CLASS,
  BOUNDED_DIALOG_PANEL_CLASS,
  DIALOG_SURFACE_CLASS,
  dialogReadRegionProps,
} from '../lib/dialog'
import { SCRIM_CLASS } from '../lib/scrim'
import { useBoundedDialog } from '../lib/useBoundedDialog'
import { useFocusTrap } from '../lib/useFocusTrap'
import { CopyButton } from './CopyButton'
import { Spinner } from './Spinner'

const CARD_FACT_CLASS = 'rounded-md bg-panel-2 px-1.5 py-0.5 text-[11px] text-ink-soft'
const CARD_LABEL_CLASS = 'mb-1 text-[11px] font-medium uppercase tracking-wide text-ink-faint'

function CapabilityFact({ label, on }: { label: string; on: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      {on ? (
        <Check size={12} className="text-ok-strong" />
      ) : (
        <MinusCircle size={12} className="text-ink-faint" />
      )}
      <span className={on ? 'text-ink' : 'text-ink-faint'}>{label}</span>
    </span>
  )
}

export function A2aCardDialog({
  url,
  load,
  title = 'A2A Agent Card',
  onClose,
}: {
  url: string
  load: (signal: AbortSignal) => Promise<unknown>
  title?: string
  onClose: () => void
}) {
  const [card, setCard] = useState<A2aAgentCard | null>(null)
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading')
  const dialogRef = useRef<HTMLDivElement>(null)
  useFocusTrap(dialogRef, onClose)
  useBoundedDialog(dialogRef)
  const safeExternalUrl = /^https?:\/\//i.test(url) ? url : undefined

  useEffect(() => {
    const controller = new AbortController()
    let live = true
    setState('loading')
    setCard(null)
    load(controller.signal)
      .then((data) => {
        if (!live) return
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a card')
        setCard(data as A2aAgentCard)
        setState('loaded')
      })
      .catch(() => {
        if (live) setState('error')
      })
    return () => {
      live = false
      controller.abort()
    }
  }, [load, url])

  const rawJson = card ? JSON.stringify(card, null, 2) : ''
  const skills = (Array.isArray(card?.skills) ? card!.skills : []).filter(
    (s): s is NonNullable<typeof s> => !!s && typeof s === 'object',
  )
  const schemes =
    card?.securitySchemes && typeof card.securitySchemes === 'object' ? Object.entries(card.securitySchemes) : []
  const modes = card
    ? [
        ...(Array.isArray(card.defaultInputModes) ? card.defaultInputModes : []).map((m) => `in: ${m}`),
        ...(Array.isArray(card.defaultOutputModes) ? card.defaultOutputModes : []).map((m) => `out: ${m}`),
      ]
    : []

  return createPortal(
    <div
      className={BOUNDED_DIALOG_LAYER_CLASS}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className={`${SCRIM_CLASS} backdrop-blur-[1px]`}
        aria-hidden
        onMouseDown={onClose}
      />
      <div
        ref={dialogRef}
        data-bounded-dialog="a2a-card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`${BOUNDED_DIALOG_PANEL_CLASS} w-[560px] ${DIALOG_SURFACE_CLASS}`}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Share2 size={18} className="text-ink-soft" />
            <span className="text-[15px] font-semibold text-ink">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        <div className={`${BOUNDED_DIALOG_BODY_CLASS} space-y-4 p-5`} aria-live="polite">
          <div>
            <p className={CARD_LABEL_CLASS}>Card URL — hand this to a foreign agent framework</p>
            <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2">
              <code tabIndex={0} className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px] text-ink">{url}</code>
              <CopyButton text={url} label="Copy" ariaLabel="Copy card URL" />
            </div>
          </div>

          {state === 'loading' && (
            <div className="flex items-center gap-2 py-6 text-[13px] text-ink-faint">
              <Spinner size={15} /> Loading the card…
            </div>
          )}

          {state === 'error' && (
            <div className="rounded-lg border border-line bg-panel-2 px-3 py-2.5 text-[12px] leading-relaxed text-ink-soft">
              Couldn’t read the card from here — a foreign instance may be unreachable or block cross-origin
              reads. Copy the URL above to hand it on{safeExternalUrl ? (
                <>
                  , or{' '}
                  <a href={safeExternalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline">
                    open it raw <ExternalLink size={11} />
                  </a>
                </>
              ) : null}
              .
            </div>
          )}

          {state === 'loaded' && card && (
            <>
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-[15px] font-semibold text-ink">{card.name}</span>
                  {card.version && <span className="text-[12px] text-ink-faint">v{card.version}</span>}
                </div>
                {card.provider?.organization && <p className="text-[12px] text-ink-faint">by {card.provider.organization}</p>}
                {card.description && <p className="text-[12px] leading-relaxed text-ink-soft">{card.description}</p>}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {card.protocolVersion && <span className={CARD_FACT_CLASS}>A2A {card.protocolVersion}</span>}
                {card.preferredTransport && <span className={CARD_FACT_CLASS}>{card.preferredTransport}</span>}
                {modes.map((m) => (
                  <span key={m} className={CARD_FACT_CLASS}>
                    {m}
                  </span>
                ))}
              </div>

              {card.capabilities && (
                <div>
                  <p className={CARD_LABEL_CLASS}>Capabilities</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-ink-soft">
                    <CapabilityFact label="Streaming" on={card.capabilities.streaming === true} />
                    <CapabilityFact label="Push notifications" on={card.capabilities.pushNotifications === true} />
                  </div>
                </div>
              )}

              {skills.length > 0 && (
                <div>
                  <p className={CARD_LABEL_CLASS}>Skills ({skills.length})</p>
                  <ul className="space-y-1.5">
                    {skills.map((s) => (
                      <li key={s.id} className="rounded-lg border border-line bg-panel-2 px-2.5 py-1.5">
                        <div className="text-[12px] font-medium text-ink">{s.name || s.id}</div>
                        {s.description && <div className="text-[11px] leading-snug text-ink-soft">{s.description}</div>}
                        {Array.isArray(s.tags) && s.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {s.tags.map((t) => (
                              <span key={t} className="rounded bg-panel px-1 py-px text-[10px] text-ink-faint">
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <p className={CARD_LABEL_CLASS}>Authentication</p>
                {schemes.length > 0 ? (
                  <div className="space-y-0.5">
                    {schemes.map(([name, s]) => (
                      <p key={name} className="text-[12px] text-ink-soft">
                        <span className="font-medium text-ink">{name}</span>
                        {s && [s.type, s.scheme].filter(Boolean).length > 0
                          ? ` — ${[s.type, s.scheme].filter(Boolean).join(' ')}`
                          : ''}
                        {card.security ? ' · required' : ' · optional'}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-ink-soft">Open — no authentication advertised.</p>
                )}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <p className={`${CARD_LABEL_CLASS} mb-0`}>Raw card (JSON)</p>
                  <div className="flex items-center gap-3">
                    {safeExternalUrl && (
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-ink-faint transition hover:text-ink"
                      >
                        <ExternalLink size={11} /> Open raw
                      </a>
                    )}
                    <CopyButton text={rawJson} label="Copy JSON" ariaLabel="Copy raw card JSON" />
                  </div>
                </div>
                <pre
                  {...dialogReadRegionProps('Raw card JSON')}
                  className="max-h-52 overflow-auto rounded-lg border border-line bg-panel p-3 font-mono text-[11px] leading-relaxed text-ink-soft"
                >
                  {rawJson}
                </pre>
              </div>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end border-t border-line bg-panel px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className={`${SOFT_BUTTON_CLASS} px-3.5 py-1.5 text-[13px]`}
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
