/** ── The solid button ─────────────────────────────────────────────────────────
 *  The one face for a SOLID action button (form follows function, like
 *  lib/textDoor and lib/ledger). Before this funnel the app spoke two primary
 *  languages at once — nineteen ink-dark solids (`bg-ink text-canvas
 *  hover:opacity-90`, the former page-header button included) beside the claret solids the
 *  consent cards wore — plus a third spelling on the destructive confirm
 *  (`bg-removed`, the DIFF hue, where the token contract says destructive is
 *  the danger ramp). Under the Atelier duet token system, the affirmative solid
 *  is `--color-accent-solid` ("go"), the destructive solid is
 *  `--color-danger-solid` ("danger"), and the two never share a surface at the
 *  same weight (src/index.css).
 *
 *  The cue owns COLOR, WEIGHT, RADIUS and the hover (state change by ramp, not
 *  opacity — an opacity hover washes the label too). Radius is rounded-md: a
 *  button is a control, on the collections step of the radius scale
 *  (lib/ledger), not a card. Callers own SIZE (padding + text) and LAYOUT
 *  (flex, gap, shrink), which genuinely vary by container — the textDoor
 *  lesson. Ghost/text buttons (INLINE_ACTION_CLASS) and bordered secondaries
 *  are different roles, deliberately not here.
 *
 *  Plain strings so the DOM-less runner can scan — src/lib/button.test.ts locks
 *  the recipe and forbids the dead spellings tree-wide. */

/** The affirmative solid: `--color-accent-solid`, deepening on hover through the
 *  accent ramp's SOLID seat. The fill is `*-solid`, not `accent`, because it
 *  carries `on-solid` text: `accent` is tuned to be READ on the canvas, which in
 *  dark mode makes it far too light to sit white text on (this button once
 *  shipped at 2.20:1 on Forest dark, 1.74:1 on hover). Invariant UI-20, locked
 *  by src/lib/contrast.test.ts. */
export const SOLID_BUTTON_CLASS =
  'rounded-md bg-accent-solid font-medium tracking-[0.01em] text-on-solid transition hover:bg-accent-solid-strong'

/** The destructive solid: same anatomy on the danger ramp's solid seat — Delete,
 *  a dangerous Confirm. Pair with a plain-text Cancel, never with another solid. */
export const DANGER_BUTTON_CLASS =
  'rounded-md bg-danger-solid font-medium text-on-solid transition hover:bg-danger-solid-strong'

/** The SOFT verb — an affirmative action below the CTA tier (owner directive
 *  2026-08-03: opaque solid fills read heavy when repeated inside cards and
 *  forms). Approve on a consent card, Save/Post/Apply in forms and dialogs:
 *  same action voice at a third of the weight — tinted fill, strong text, the
 *  fill deepening (never lifting) on hover. TRUE solids remain reserved for a
 *  surface's primary standing act (`PAGE_ACTION_BUTTON_CLASS`), the auth Sign
 *  in, and danger confirms. */
export const SOFT_BUTTON_CLASS =
  'rounded-md bg-accent-tint font-medium text-accent-strong transition hover:bg-accent/20'

/** The PAGE verb — one stable, theme-driven shape for an index or hub's
 *  standing primary action ("New project", "Add context", "New routine"). It
 *  wears the affirmative SOLID face at a fixed 32px control height so every
 *  page header has one clear chromatic focal point (UI-20 guarantees 4.5:1
 *  on-solid contrast across every palette and mode). Unlike the bare face
 *  constants above, this is a complete ROLE: page headers must not choose
 *  their own size, icon gap, or focus treatment. */
export const PAGE_ACTION_BUTTON_CLASS =
  `inline-flex h-8 shrink-0 items-center justify-center gap-1.5 ${SOLID_BUTTON_CLASS} px-3.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50`

/** The bordered SECONDARY: a neutral alternative such as Cancel beside a form's
 *  affirmative Save, or a secondary page-header verb beside a primary solid CTA. */
export const SECONDARY_BUTTON_CLASS =
  'rounded-md border border-line-strong bg-surface font-medium text-ink transition hover:border-accent/75 hover:text-accent-strong disabled:cursor-not-allowed disabled:opacity-50'

/** Complete page-header secondary role when a header already hosts a primary solid action. */
export const PAGE_SECONDARY_ACTION_BUTTON_CLASS =
  `inline-flex h-8 shrink-0 items-center justify-center gap-1.5 ${SECONDARY_BUTTON_CLASS} px-3.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35`

/** Related form decisions remain separate controls when they share or wrap a
 * row. The caller owns placement, not the space between alternatives. */
export const FORM_ACTION_GROUP_CLASS = 'flex flex-wrap items-center gap-2'

/** Retained unavailable choices keep their labels and selection but visibly
 * distinguish the hold from an available action. Native disabled owns behavior. */
export const DISABLED_CONTROL_CLASS = 'disabled:cursor-not-allowed disabled:opacity-50'
