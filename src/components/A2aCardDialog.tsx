import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bot, Check, ExternalLink, MinusCircle, Share2, X } from 'lucide-react'
import type { A2aAgentCard, AgentDirectoryEntry, ProposeAgentChangeRequest } from '../../contract/index.ts'
import { useMe } from '../api/hooks.ts'
import {
  enqueueAgentProposalCreation,
  isAgentProposalCreationHeld,
} from '../controller/agentProposalCreationMutations.ts'
import { useRelations } from '../controller/useRelations.tsx'
import { SOFT_BUTTON_CLASS } from '../lib/button.ts'
import { DIALOG_SURFACE_CLASS } from '../lib/dialog.ts'
import { FORM_INPUT_CLASS } from '../lib/formInput.ts'
import { INLINE_ACTION_CLASS } from '../lib/inlineAction.ts'
import { SCRIM_CLASS } from '../lib/scrim'
import { useFocusTrap } from '../lib/useFocusTrap.ts'
import { CopyButton } from './CopyButton.tsx'
import { FormDialog, FormField } from './FormDialog.tsx'
import { OwnerLink } from './PublicFace.tsx'
import { Spinner } from './Spinner.tsx'

const CARD_FACT_CLASS = 'rounded-md bg-panel-2 px-1.5 py-0.5 text-[11px] text-ink-soft'
const CARD_LABEL_CLASS = 'mb-1 text-[11px] font-medium uppercase tracking-wide text-ink-faint'

function CapabilityFact({ label, on }: { label: string; on: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      {on ? <Check size={12} className="text-ok-strong" /> : <MinusCircle size={12} className="text-ink-faint" />}
      <span className={on ? 'text-ink' : 'text-ink-faint'}>{label}</span>
    </span>
  )
}

export default function A2aCardDialog({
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
      className="fixed inset-0 z-50 flex justify-center px-4 pt-[10dvh]"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={`${SCRIM_CLASS} backdrop-blur-[1px]`} aria-hidden onMouseDown={onClose} />
      <div ref={dialogRef} className={`relative flex max-h-[80dvh] w-[560px] max-w-full flex-col ${DIALOG_SURFACE_CLASS}`}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Share2 size={18} className="text-ink-soft" />
            <span className="text-[15px] font-semibold text-ink">{title}</span>
          </div>
          <button
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
          <div>
            <p className={CARD_LABEL_CLASS}>Card URL — hand this to a foreign agent framework</p>
            <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px] text-ink">{url}</code>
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
              reads. Copy the URL above to hand it on, or{' '}
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline">
                open it raw <ExternalLink size={11} />
              </a>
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
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-ink-faint transition hover:text-ink"
                    >
                      <ExternalLink size={11} /> Open raw
                    </a>
                    <CopyButton text={rawJson} label="Copy JSON" ariaLabel="Copy raw card JSON" />
                  </div>
                </div>
                <pre className="max-h-52 overflow-auto rounded-lg border border-line bg-panel p-3 font-mono text-[11px] leading-relaxed text-ink-soft">
                  {rawJson}
                </pre>
              </div>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end border-t border-line bg-panel px-5 py-3">
          <button onClick={onClose} className={`${SOFT_BUTTON_CLASS} px-3.5 py-1.5 text-[13px]`}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function ProposeChangeDialog({
  entry,
  heldRequest,
  onBack,
  onClose,
}: {
  entry: AgentDirectoryEntry
  heldRequest?: ProposeAgentChangeRequest
  onBack: () => void
  onClose: () => void
}) {
  const rel = useRelations()
  const me = useMe().data
  const [prompt, setPrompt] = useState(() => heldRequest?.fields.systemPrompt ?? entry.systemPrompt)
  const [instructions, setInstructions] = useState(() => heldRequest?.fields.instructions ?? entry.instructions)
  const [note, setNote] = useState(() => heldRequest?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const held = heldRequest !== undefined || isAgentProposalCreationHeld(entry.id)
  const promptChanged = prompt.trim() !== '' && prompt.trim() !== entry.systemPrompt
  const instructionsChanged = instructions.trim() !== entry.instructions
  const changed = promptChanged || instructionsChanged
  const submit = async () => {
    if (busy || held || !changed) return
    if (!me) {
      setError('Sign in again before opening this proposal.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const outcome = await enqueueAgentProposalCreation({
        tenantId: me.tenant.id,
        agentId: entry.id,
        request: {
          fields: {
            ...(promptChanged ? { systemPrompt: prompt } : {}),
            ...(instructionsChanged ? { instructions } : {}),
          },
          note,
        },
      })
      if (outcome === 'applied') onClose()
      else setError('The proposal was not opened. Review your changes and try again when ready.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open this proposal.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDialog
      title={`Propose a change — ${entry.label}`}
      icon={<Bot size={18} />}
      kind="agent-proposal-creation"
      submitLabel={held || busy ? 'Opening proposal…' : 'Open proposal'}
      canSubmit={!busy && !held && !!me && changed}
      onSubmit={submit}
      onClose={() => {
        if (!held) onClose()
      }}
      error={error}
      busy={held || busy}
    >
      <p className="text-[12px] text-ink-faint">
        Against v{entry.version}{' '}
        <OwnerLink
          ownerName={entry.owner}
          own={entry.own}
          onClick={() => {
            onClose()
            rel.openOwner(entry.owner)
          }}
        />{' '}
        — the owner reviews and merges or declines.{' '}
        <button
          onClick={() => {
            if (!held) onBack()
          }}
          disabled={held}
          className={`${INLINE_ACTION_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
        >
          Back to the definition
        </button>
      </p>
      <FormField label="System prompt">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={6}
          disabled={held || busy}
          aria-label="Proposed system prompt"
          className={`${FORM_INPUT_CLASS} resize-none font-mono text-[12px] leading-relaxed disabled:cursor-wait disabled:opacity-70`}
        />
      </FormField>
      <FormField label="Instructions" optional>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          rows={3}
          disabled={held || busy}
          aria-label="Proposed instructions"
          className={`${FORM_INPUT_CLASS} resize-none leading-relaxed disabled:cursor-wait disabled:opacity-70`}
        />
      </FormField>
      <FormField label="Why this change" optional>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={held || busy}
          placeholder="e.g. tightens the intro, drops the filler"
          aria-label="Proposal note"
          className={`${FORM_INPUT_CLASS} disabled:cursor-wait disabled:opacity-70`}
        />
      </FormField>
    </FormDialog>
  )
}
