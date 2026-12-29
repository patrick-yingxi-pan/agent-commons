import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ComponentProps, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { ResizeHandle } from './ResizeHandle'
import { PaneChromeContext } from './paneChrome'
import { clamp, getLayout, setLayout } from '../lib/uiPrefs'
import { PANEL_MIN, PANEL_MAX, panelWidthFor, useViewport } from '../lib/viewport'
import { scopePanelPresence } from '../lib/panelPresence'

export interface PanelPresence {
  isPresent: boolean
  register: (id: string | number) => () => void
  onExitComplete?: (id: string | number) => void
}

export const PanelPresenceContext = createContext<PanelPresence | null>(null)

function useIsPanelPresent(): boolean {
  const presence = useContext(PanelPresenceContext)
  return presence === null ? true : presence.isPresent
}

/** Default before the user has dragged: a fluid ~34vw, clamped. */
function defaultWidth() {
  if (typeof window === 'undefined') return 388
  return clamp(Math.round(window.innerWidth * 0.34), PANEL_MIN, PANEL_MAX)
}

/** The sliding right-hand sidebar chrome shared by every context panel
 *  (workspace, repo, connector, file, photo): same animation, close button, and
 *  a drag handle on its left edge to resize. Width persists across panels and
 *  reloads. The body is supplied per context.
 *
 *  On the narrow tier (FWD-3) the panel takes over the whole viewport instead:
 *  full width, slid in as a transform (animating `width` on a full-viewport
 *  surface re-layouts every frame on mobile), no resize handle. The two modes
 *  render under different keys so framer never tweens px↔% when the tier flips
 *  mid-open. */
export function PanelShell(props: ComponentProps<typeof PanelShellBody>) {
  const parent = useContext(PanelPresenceContext)
  const active = useRef(new Set<string | number>()).current
  const scoped = useMemo(() => parent && scopePanelPresence(parent, active), [parent, active])
  return <PanelPresenceContext.Provider value={scoped}><PanelShellBody {...props} /></PanelPresenceContext.Provider>
}

function PanelShellBody({
  icon,
  title,
  count,
  headerRight,
  onClose,
  children,
}: {
  icon: ReactNode
  title: ReactNode
  count?: number
  headerRight?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const present = useIsPanelPresent()
  const admittedAtMount = useRef(present).current
  // Suspense can resolve after Close, replacing an exiting fallback with a new
  // shell. That late shell must not enter or leak a presence claim.
  const presence = useContext(PanelPresenceContext)
  const presenceId = useId()
  useEffect(() => {
    if (admittedAtMount || !presence || presence.isPresent) return
    const unregister = presence.register(presenceId)
    presence.onExitComplete?.(presenceId)
    return unregister
  }, [admittedAtMount, presence, presenceId])
  const { tier } = useViewport()
  const takeover = tier === 'narrow'
  // The universal-tree pane adaptation (src/components/paneChrome.ts): an embedded
  // panel fills its split node instead of owning width / motion, and shows no
  // close X of its own (the rail cluster closes the focused pane). Default (the
  // overlay tiers' docked / takeover shell) keeps its width, slide, and X.
  const chrome = useContext(PaneChromeContext)
  const [width, setWidth] = useState(() =>
    clamp(getLayout('rightW', defaultWidth()), PANEL_MIN, PANEL_MAX),
  )
  const [dragging, setDragging] = useState(false)
  const widthRef = useRef(width)
  widthRef.current = width
  // A keyboard step runs start → move → end in ONE tick; committing dragging=false
  // in that same batch would spring-animate the step (and the handle's rect — a
  // child of the animated motion.div — would lag the committed width, making the
  // next press re-snap to a stale position and swallow motion under key repeat).
  // Dropping the flag a frame later keeps the keyboard gesture on the pointer
  // path's duration:0, with no pending width change left to animate.
  const dropDragRaf = useRef(0)
  useEffect(() => () => cancelAnimationFrame(dropDragRaf.current), [])

  // Keep the panel within the viewport if the window shrinks under it.
  useEffect(() => {
    const onResize = () => setWidth((w) => panelWidthFor('wide', window.innerWidth, w))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // The handle sits on the panel's left edge; the panel is flush-right, so the
  // width is the distance from the pointer to the right of the viewport. It
  // refreshes the persist ref itself (not just at render): a keyboard step runs
  // resize → the persisting onEnd in one tick, before React re-renders.
  const resize = (clientX: number) => {
    const w = panelWidthFor(tier, window.innerWidth, window.innerWidth - clientX)
    widthRef.current = w
    setWidth(w)
  }

  if (!admittedAtMount) return null

  const closeAction = chrome.embedded ? chrome.onClosePane : onClose
  const header = (
    <div className="flex min-h-12 min-w-0 shrink-0 items-center gap-2 border-b border-line px-3 py-1">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[15px] font-semibold text-ink">
        <span className="shrink-0">{icon}</span>
        {/* A squeezed pane truncates the title — keep the full value reachable
            (A-7: truncate with the value on `title`, string titles only). */}
        <span className="min-w-0 truncate" title={typeof title === 'string' ? title : undefined}>
          {title}
        </span>
      </span>
      {count != null && <span className="shrink-0 text-[11px] text-ink-faint">{count}</span>}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {headerRight}
        {closeAction && (
          <button
            type="button"
            onClick={closeAction}
            aria-label="Close"
            className={`flex shrink-0 items-center justify-center rounded-lg text-ink-soft transition hover:bg-panel-2 hover:text-ink ${
              takeover ? 'h-9 w-9' : 'h-7 w-7'
            }`}
            title="Close"
          >
            <X size={takeover ? 18 : 16} />
          </button>
        )}
      </div>
    </div>
  )

  // Inside a split-frame pane: the pane's node owns geometry — plain fill, no
  // width state, no slide animation (the frame mounts/unmounts panes in place).
  if (chrome.embedded) {
    return (
      <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-panel">
        {header}
        <div data-panel-body className="flex min-h-0 flex-1 flex-col">{children}</div>
        {chrome.footer}
      </div>
    )
  }

  if (takeover) {
    return (
      <div
        key="takeover"
        className="relative flex h-full w-full min-w-0 flex-col overflow-hidden border-l border-line bg-panel transition-transform duration-200 ease-out starting:translate-x-full motion-reduce:transition-none"
      >
        {header}
        <div data-panel-body className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
        {chrome.footer}
      </div>
    )
  }

  return (
    <div
      key="docked"
      style={{ '--panel-w': `${width}px` } as CSSProperties}
      className={`relative flex h-full w-(--panel-w) shrink-0 flex-col overflow-hidden border-l border-line bg-panel ${
        dragging
          ? 'transition-none'
          : 'transition-[width,opacity] duration-200 ease-out starting:w-0 starting:opacity-0 motion-reduce:transition-none'
      }`}
    >
      <ResizeHandle
        side="left"
        label="Resize panel"
        value={width}
        min={PANEL_MIN}
        max={PANEL_MAX}
        onStart={() => setDragging(true)}
        onMove={resize}
        onEnd={() => {
          dropDragRaf.current = requestAnimationFrame(() => setDragging(false))
          setLayout('rightW', widthRef.current)
        }}
      />
      {/* The animated border-box includes its 1px leading border. Keep the
          stable inner width inside that box while the shell animates. */}
      <div className="flex min-h-0 flex-1 flex-col" style={{ width: width - 1 }}>
        {header}
        <div data-panel-body className="flex min-h-0 flex-1 flex-col">{children}</div>
        {chrome.footer}
      </div>
    </div>
  )
}
