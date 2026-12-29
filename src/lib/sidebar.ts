/** ── Left-panel (sidebar) interaction styling ─────────────────────────────────
 *  Every clickable element in the left rail — the header icon buttons, the nav
 *  rows, the Sessions and Routines rows, and every branch control — shares
 *  one hover cue, so the whole panel reads as a single, consistent surface. It
 *  lives here as one string so it can't drift between those elements; locked by
 *  src/lib/sidebar.test.ts.
 *
 *  The hover is a STEP OFF THE GROUND, not a direction (owner directive
 *  2026-08-10, generalized across all four Plane-0 rail treatments — `flush`,
 *  `tonal`, `response`, and `contrast` — in src/lib/theme.ts). `panel-2` is
 *  calibrated by `deriveThemeTokens` to keep a clean perceptual step off both
 *  `--color-canvas` and `--color-sidebar` in whichever direction the mode has
 *  room for: deeper silk/stone in Light mode (e.g. `#f4ecdb` on `#fcf5e5`
 *  Parisian Champagne), and lifted jewel/obsidian in Dark mode (e.g. `#172f4e`
 *  on `#070e19` Alpine & Midnight). Meanwhile `SIDEBAR_ACTIVE` elevates onto
 *  Plane-2 `bg-surface` (`#ffffff` in Light, `#101f34` in Dark), whose
 *  luminance strictly exceeds `--color-sidebar` across every preset and rail
 *  treatment.
 *
 *  The rail uses full `hover:bg-panel-2` while page-level fold headers
 *  (lib/foldHeader) soften to `hover:bg-panel-2/70` against the brighter
 *  Plane-1 canvas; both share the `panel-2` token family so interactive hover
 *  stays perceptually calibrated from one token derivation.
 *
 *  Text-color hovers stay per-element (faint→ink for nav/icon, →ink-soft for the
 *  uppercase fold header) — only the background is unified here.
 *
 *  Plain string (no JSX, no imports) so the DOM-less Node test runner can import
 *  and assert it directly. */

/** The hover background shared by every interactive element in the left panel. */
export const SIDEBAR_HOVER = 'hover:bg-panel-2'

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
export const SIDEBAR_FOCUS_WITHIN = 'focus-within:bg-panel-2'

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
export const SIDEBAR_TOOLBAR_BUTTON = `flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-faint transition ${SIDEBAR_HOVER} hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-co/35 data-[open=true]:bg-panel-2 data-[open=true]:text-ink`

/** The rail's h-8 ghost icon button — the collapsed mini-rail's vertical
 * column and any unconstrained icon-action host: one role, one look. */
export const SIDEBAR_ICON_BUTTON = `flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition ${SIDEBAR_HOVER} hover:text-ink`
