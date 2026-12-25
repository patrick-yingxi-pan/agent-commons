import { useLayoutEffect, useRef, type RefObject } from 'react'
import { POPOVER_MARGIN, shiftIntoSpan } from './popover'

/** ── Keep an anchored popover inside the viewport ─────────────────────────────
 *  The behavioural half of lib/popover.ts: attach the returned ref to a
 *  CSS-anchored surface (absolute bottom-full/top-full + left-0/right-0) and,
 *  while `open`, the hook measures the anchored rect before paint, clamps the
 *  surface's height to the available workspace (scrolling inside when taller), and applies
 *  a `translate(dx, dy)` that brings it inside the viewport margins. Re-runs on
 *  window, workspace, or surface resize and when scrolling or reflow moves
 *  the anchored surface.
 *
 *  The transform is written to the element directly (not React state): the
 *  correction is derived layout, never rendering input, so a state round-trip
 *  would only add re-renders and a frame of flicker. Setting a transform does
 *  not change the element's size, so the ResizeObserver cannot loop.
 *
 *  It also stamps `data-popover` on the surface — the enumeration handle that
 *  lets browser tests find *every* live popover generically and assert the
 *  containment invariant, instead of maintaining a hand-list
 *  (e2e/responsive.spec.ts). */
export function usePopoverShift<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
): RefObject<T | null> {
  const ref = useRef<T>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!open || !el) return
    const viewport = el.closest<HTMLElement>('[data-conversation-body], [data-popover-viewport]')
    let placed: DOMRect
    const apply = () => {
      // The conversation body starts below its title bar. Other surfaces
      // use the workspace body below shell notices.
      const bounds = viewport?.getBoundingClientRect()
      const top = Math.max(0, bounds?.top ?? 0)
      const bottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight)
      const height = Math.max(0, bottom - top)
      // Height clamp: a popover taller than the viewport can't be *shifted*
      // into it — cap it and let it scroll (shiftIntoSpan would otherwise pin
      // the top and leave the bottom unreachable — found by /ui-review at
      // 844×390, where the usage popover outgrows a landscape phone). Inline
      // styles so the clamp beats any overflow utility deterministically, and
      // set unconditionally (idempotent) so the ResizeObserver can't ping-pong
      // on a clear-measure-reset cycle; when content fits, auto ≡ no scrollbar.
      el.style.maxHeight = `${Math.max(0, height - 2 * POPOVER_MARGIN)}px`
      el.style.setProperty('--popover-available-height', el.style.maxHeight)
      // A bottom-full menu can give its scrollable body less than the full
      // viewport so fixed actions stay clear of the row that opened it.
      const anchor = el.hasAttribute('data-popover-above') && el.offsetParent
      if (anchor) {
        const gap = parseFloat(getComputedStyle(el).marginBottom)
        const above = anchor.getBoundingClientRect().top - gap - top - POPOVER_MARGIN
        el.style.setProperty('--popover-height-above', `${Math.max(0, above)}px`)
      }
      el.style.overflowY = 'auto'
      // Measure the natural anchored position, without a previous shift.
      el.style.transform = ''
      const r = el.getBoundingClientRect()
      let dx = shiftIntoSpan(r.left, r.right, window.innerWidth)
      let dy = shiftIntoSpan(r.top - top, r.bottom - top, height)
      if (dx || dy) {
        el.style.transform = `translate(${dx}px, ${dy}px)`
        placed = el.getBoundingClientRect()
        // Shifting an anchored popover back inside the viewport can shrink an
        // ancestor scroll container's scrollable overflow, clamping scrollTop
        // upward and pushing the popover down past the bottom margin. Re-check
        // the placed rect until it settles inside the span.
        for (let pass = 0; pass < 3; pass++) {
          const extraDx = shiftIntoSpan(placed.left, placed.right, window.innerWidth)
          const extraDy = shiftIntoSpan(placed.top - top, placed.bottom - top, height)
          if (!extraDx && !extraDy) break
          dx += extraDx
          dy += extraDy
          el.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : ''
          placed = el.getBoundingClientRect()
        }
      } else {
        placed = r
      }
    }
    el.dataset.popover = 'true'
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    if (viewport) ro.observe(viewport)
    // A pane can scroll or a sibling can reflow without any observed box
    // resizing. While the menu is open, read its painted origin each frame.
    // A stationary menu (including a scroll inside its choices) needs no writes.
    let frame: number
    const followAnchor = () => {
      const rect = el.getBoundingClientRect()
      if (rect.x !== placed.x || rect.y !== placed.y) apply()
      frame = requestAnimationFrame(followAnchor)
    }
    frame = requestAnimationFrame(followAnchor)
    window.addEventListener('resize', apply)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', apply)
    }
  }, [open])

  return ref
}
