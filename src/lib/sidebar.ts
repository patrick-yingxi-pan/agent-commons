/** ── Left-panel (sidebar) interaction styling ─────────────────────────────────
 *  Every clickable element in the left rail — the header icon buttons, the nav
 *  rows, the Sessions and Routines rows, and every branch control — shares
 *  one hover cue, so the whole panel reads as a single, consistent surface. It
 *  lives here as one string so it can't drift between those elements; locked by
 *  src/lib/sidebar.test.ts.
 *
 *  The hover is a STEP OFF THE GROUND, not a direction (owner directive
 *  2026-08-10). It used to be 70% `surface` over a rail that sat a step darker
 *  than the page; that premise died when the rail went FLUSH, because
 *  `--color-sidebar` is now `--color-canvas` itself — so a surface tint paints
 *  the rail in its own colour and the hover disappears.
 *
 *  `panel-2` is the neutral one step off the canvas, and which WAY it steps is
 *  the mode's business: darker in light (#efe8e5 on #fbf9f8), lighter in dark
 *  (#352d2e on #272122). Saying this cue "darkens" would be true of half the
 *  matrix and wrong about the other half — what it actually promises is
 *  separation from the ground, in whichever direction that mode has room for.
 *
 *  Which also collapses the reason this cue was kept apart from the page's fold
 *  headers (lib/foldHeader): that note read "the rail's darker surface wants a
 *  lightening hover, the near-white page wants a darkening one, and one tint
 *  can't be visible on both". Both grounds are now the same colour, and both
 *  cues are `panel-2/70`. They stay two constants because they dress different
 *  elements (FOLD_HOVER carries its own `transition` and a panel variant), but
 *  the VALUES have converged — if a third caller ever wants it, unify them.
 *
 *  Text-color hovers stay per-element (faint→ink for nav/icon, →ink-soft for the
 *  uppercase fold header) — only the background is unified here.
 *
 *  Plain string (no JSX, no imports) so the DOM-less Node test runner can import
 *  and assert it directly. */

/** The hover background shared by every interactive element in the left panel. */
export const SIDEBAR_HOVER = 'hover:bg-panel-2/70'

/** A stacked rail split is a seam, not a rule wedged against content. The one
 * edge-owned hairline stays on the exact boundary while each neighbouring view
 * contributes eight pixels of breathing room. */
export const SIDEBAR_SPLIT_BEFORE = 'flex min-h-0 min-w-0 pb-2'
export const SIDEBAR_SPLIT_AFTER = 'relative flex min-h-0 min-w-0 pt-2'

/** The rail's ACTIVE row — elevated Plane-2 surface slab with a crisp 2px
 *  architectural location bar (`--color-co`) so standing location reads clearly. */
export const SIDEBAR_ACTIVE =
  "relative bg-surface font-medium text-ink ring-1 ring-inset ring-line/90 before:absolute before:inset-y-1.5 before:left-0.5 before:w-[2px] before:rounded-none before:bg-co before:content-['']"

/** Focus belongs to the control that received it; its containing row gets only
 *  the shared soft wash. This keeps keyboard response visibly distinct from
 *  SIDEBAR_ACTIVE's persistent fill + location marker. */
export const SIDEBAR_FOCUS_WITHIN = 'focus-within:bg-panel-2/70'

/** The pinned create action sits on the elevated Plane-2 surface as a calm
 *  matte launcher with sharp hairline accent response on hover. */
export const SIDEBAR_CREATE_BUTTON =
  `flex min-h-8 w-full items-center gap-2 rounded-lg border border-line-strong/90 bg-surface px-2.5 text-[13px] font-medium text-ink transition hover:border-accent/60 hover:bg-panel/45 ${SIDEBAR_FOCUS_WITHIN}`

/** The resource forest has four semantic roles, each earned by the node's place
 * in the ontology rather than by the component that happened to render it:
 *
 * - root: a top-level resource kind (Sessions, Projects, Models) — 13px medium
 * - group: a structural section inside a composite resource — 11px semibold muted
 * - item: a canonical resource instance — 12px regular leaf
 * - view: a lightweight lens over a resource root — 12px regular leaf */
export type SidebarEntryKind = 'root' | 'group' | 'item' | 'view'

const SIDEBAR_ROOT_ENTRY_LAYOUT =
  'group flex min-h-8 w-full items-center rounded-lg pr-2 text-[13px] font-medium transition'

/** Compact structural sub-heading anatomy for projected groups and partitions. */
export const SIDEBAR_GROUP_ENTRY_LAYOUT =
  'flex min-h-7 w-full items-center gap-2 rounded-lg px-2 text-[11px] font-semibold'

/** Compact leaf anatomy for items, lenses, tail disclosures, and empty rows. */
export const SIDEBAR_NESTED_ENTRY_LAYOUT =
  'flex min-h-7 w-full items-center gap-2 rounded-lg px-2 text-[12px]'

const sidebarEntryLayout = (kind: SidebarEntryKind): string =>
  kind === 'root'
    ? SIDEBAR_ROOT_ENTRY_LAYOUT
    : kind === 'group'
      ? `group ${SIDEBAR_GROUP_ENTRY_LAYOUT} transition`
      : `group ${SIDEBAR_NESTED_ENTRY_LAYOUT} transition`

/** One class funnel for every row in the resource forest. */
export function sidebarEntryClass(kind: SidebarEntryKind, active: boolean): string {
  const idleTone =
    kind === 'group'
      ? `text-ink-faint ${SIDEBAR_HOVER} hover:text-ink-soft`
      : `text-ink-soft ${SIDEBAR_HOVER} hover:text-ink`
  return `${sidebarEntryLayout(kind)} ${SIDEBAR_FOCUS_WITHIN} ${
    active ? SIDEBAR_ACTIVE : idleTone
  }`
}

/** One guide for every disclosed branch. Nesting this primitive produces the
 *  depth grammar; rows no longer hand-calculate four unrelated left paddings. */
export const SIDEBAR_BRANCH = 'ml-2.5 border-l border-line/70 pl-1.5'

/** Every non-root rail row begins with one fixed lead column. A branch may put
 * its disclosure caret here; a foldable list heading uses it too, while an
 * atomic leaf, static heading, empty state, or tail row keeps it empty. Reserving
 * the seat is what makes each additional
 * branch guide produce a real indentation step instead of letting a child with
 * no caret jump left of its parent label. */
export const SIDEBAR_ENTRY_LEAD = 'flex h-6 w-6 shrink-0 items-center justify-center'

/** The expanded rail header uses a denser 28px control rhythm. Its standing
 * utilities must coexist with the focused-pane actions at LEFT_MIN without
 * clipping the terminal Close action; open menus keep the same hover face and
 * add a persistent state cue while their portaled body is active. */
export const SIDEBAR_TOOLBAR_BUTTON = `flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-faint transition ${SIDEBAR_HOVER} hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-co/35 data-[open=true]:bg-panel-2/70 data-[open=true]:text-ink`

/** The rail's h-8 ghost icon button — the collapsed mini-rail's vertical
 * column and any unconstrained icon-action host: one role, one look. */
export const SIDEBAR_ICON_BUTTON = `flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition ${SIDEBAR_HOVER} hover:text-ink`
