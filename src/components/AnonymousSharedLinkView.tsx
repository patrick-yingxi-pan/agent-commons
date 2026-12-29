import { useCallback, useEffect, useState } from 'react'
import {
  isAnonymousSharedLinkProjection,
  type AnonymousSharedLinkProjection,
} from '../../contract/index.ts'
import type { SharedLinkAddress } from '../lib/sharedLink.ts'
import { SECONDARY_BUTTON_CLASS, SOLID_BUTTON_CLASS } from '../lib/button.ts'
import { PAGE_TITLE_CLASS } from '../lib/pageHeader.ts'
import { ClaudeMark } from './ClaudeMark.tsx'
import { Spinner } from './Spinner.tsx'

type AnonymousSharedLinkState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error' }
  | { status: 'ready'; projection: AnonymousSharedLinkProjection }

/** Pre-auth read-only viewer for `/shared/:token` (`SOCIAL-10`). Sends the
 * capability secret exclusively via `X-Share-Link-Token` and preserves the
 * browser URL on valid and retryable states so signing in hands off directly to
 * `<SharedLinkGate>` for account redemption. */
export function AnonymousSharedLinkView({
  address,
  onSignIn,
}: {
  address: SharedLinkAddress
  onSignIn: () => void
}) {
  const [state, setState] = useState<AnonymousSharedLinkState>(() =>
    address.kind === 'token' ? { status: 'loading' } : { status: 'unavailable' },
  )
  const [attempt, setAttempt] = useState(0)
  const tokenKey = address.kind === 'token' ? address.token : ''

  useEffect(() => {
    if (address.kind !== 'token') {
      if (address.kind === 'invalid') window.history.replaceState(null, '', '/')
      setState({ status: 'unavailable' })
      return
    }
    const controller = new AbortController()
    setState({ status: 'loading' })
    void fetch('/api/v1/social/shared-link', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Share-Link-Token': address.token,
      },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (controller.signal.aborted) return
        if (res.status === 400 || res.status === 404) {
          window.history.replaceState(null, '', '/')
          setState({ status: 'unavailable' })
          return
        }
        if (!res.ok) {
          setState({ status: 'error' })
          return
        }
        const payload: unknown = await res.json()
        if (controller.signal.aborted) return
        if (!isAnonymousSharedLinkProjection(payload)) {
          setState({ status: 'error' })
          return
        }
        setState({ status: 'ready', projection: payload })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' })
      })
    return () => {
      controller.abort()
    }
  }, [address.kind, tokenKey, attempt])

  const retry = useCallback(() => {
    setAttempt((current) => current + 1)
  }, [])

  return (
    <div
      data-testid="anonymous-shared-link"
      data-shared-link-state={state.status}
      className="flex min-h-dvh w-full items-center justify-center overflow-y-auto bg-canvas px-6 py-10 text-ink"
    >
      {state.status === 'loading' ? (
        <main className="flex w-full max-w-sm flex-col items-center text-center">
          <ClaudeMark size={40} />
          <div aria-hidden="true" className="mt-4 h-[2px] w-7 bg-accent" />
          <div role="status" aria-live="polite" aria-atomic="true" className="mt-4">
            <h1 className="font-serif text-xl font-semibold tracking-[-0.015em]">
              Opening shared item
            </h1>
            <p className="mt-3 inline-flex items-center gap-2 text-[12px] text-ink-faint">
              <Spinner size={13} />
              Loading read-only preview…
            </p>
          </div>
        </main>
      ) : state.status === 'unavailable' ? (
        <main className="flex w-full max-w-sm flex-col items-center text-center">
          <ClaudeMark size={40} />
          <div aria-hidden="true" className="mt-4 h-[2px] w-7 bg-accent" />
          <div role="alert" className="mt-4">
            <h1 className="font-serif text-xl font-semibold tracking-[-0.015em]">
              This share link is no longer available
            </h1>
            <p className="mx-auto mt-2 max-w-[34ch] text-[13px] leading-relaxed text-ink-soft">
              It may have been revoked, replaced, or typed incorrectly.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onSignIn}
                className={`inline-flex items-center justify-center ${SOLID_BUTTON_CLASS} px-3.5 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
              >
                Sign in
              </button>
            </div>
          </div>
        </main>
      ) : state.status === 'error' ? (
        <main className="flex w-full max-w-sm flex-col items-center text-center">
          <ClaudeMark size={40} />
          <div aria-hidden="true" className="mt-4 h-[2px] w-7 bg-accent" />
          <div role="alert" className="mt-4">
            <h1 className="font-serif text-xl font-semibold tracking-[-0.015em]">
              Couldn’t load shared preview
            </h1>
            <p className="mx-auto mt-2 max-w-[34ch] text-[13px] leading-relaxed text-ink-soft">
              The connection was interrupted. Your link is still here—try loading it again or sign in directly.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={retry}
                className={`inline-flex items-center justify-center ${SOLID_BUTTON_CLASS} px-3.5 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
              >
                Try again
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className={`inline-flex items-center justify-center ${SECONDARY_BUTTON_CLASS} px-3.5 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35`}
              >
                Sign in
              </button>
            </div>
          </div>
        </main>
      ) : (
        <main className="w-full max-w-xl">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2.5 text-[13px] font-medium text-ink-soft">
              <ClaudeMark size={22} />
              <span>Agent Commons</span>
            </div>
          </div>
          <article className="rounded-xl border border-line bg-surface p-6">
            <div aria-hidden="true" className="mb-4 h-[2px] w-7 bg-accent" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                {state.projection.kindLabel}
              </span>
            </div>
            <h1 className={`${PAGE_TITLE_CLASS} mt-3 break-words [overflow-wrap:anywhere]`}>
              {state.projection.name}
            </h1>
            <p className="mt-1.5 text-[13px] text-ink-soft">
              Shared by {state.projection.grantedBy} · Read-only link preview
            </p>

            {state.projection.note && (
              <blockquote className="mt-5 rounded-lg border border-line bg-panel px-4 py-3 text-[13px] leading-relaxed text-ink">
                <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {state.projection.note}
                </p>
              </blockquote>
            )}

            {state.projection.summary && (
              <p className="mt-5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[13px] leading-relaxed text-ink">
                {state.projection.summary}
              </p>
            )}

            {state.projection.excerpts && state.projection.excerpts.length > 0 && (
              <ul className="mt-5 space-y-2.5 border-t border-line pt-4">
                {state.projection.excerpts.map((excerpt, index) => (
                  <li
                    key={index}
                    className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg bg-panel-2 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-soft"
                  >
                    {excerpt}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              <p className="text-[12px] text-ink-faint">
                Sign in to redeem this link and open the full resource in your workspace.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className={`inline-flex shrink-0 items-center justify-center ${SOLID_BUTTON_CLASS} px-3.5 py-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
              >
                Sign in to open in workspace
              </button>
            </div>
          </article>
        </main>
      )}
    </div>
  )
}
