/** The left panel (sidebar) shares one hover cue across all its clickable elements
 *  — sourced from src/lib/sidebar.ts so it can't drift between the header icon
 *  buttons, nav rows, list rows, and the Scheduled fold header. These lock that:
 *    1. the token is a real hover-background utility,
 *    2. the sidebar sources its hover from the token — it hardcodes no copy,
 *    3. it imports the shared module.
 *
 *  (As with the fold headers, a real :hover can't run under the DOM-less node:test
 *  runner; the single-owner invariant is the thing that regresses on a re-copy.) */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'
import {
  SIDEBAR_ACTIVE,
  SIDEBAR_BRANCH,
  SIDEBAR_CREATE_BUTTON,
  SIDEBAR_ENTRY_LEAD,
  SIDEBAR_FOCUS_WITHIN,
  SIDEBAR_GROUP_ENTRY_LAYOUT,
  SIDEBAR_HOVER,
  SIDEBAR_NESTED_ENTRY_LAYOUT,
  SIDEBAR_TOOLBAR_BUTTON,
  sidebarEntryClass,
} from './sidebar.ts'

const sidebarSrc = () => stripComments(read(join(ROOT, 'src', 'components', 'Sidebar.tsx')))
const componentSrc = (name: string) => stripComments(read(join(ROOT, 'src', 'components', name)))

test('the sidebar hover token is a real hover-background utility', () => {
  assert.match(SIDEBAR_HOVER, /\bhover:bg-/, 'SIDEBAR_HOVER highlights the background on hover')
  assert.equal(SIDEBAR_HOVER, 'hover:bg-panel-2', 'SIDEBAR_HOVER uses the full calibrated panel-2 hover seat across all 4 rail treatments')
  assert.equal(SIDEBAR_FOCUS_WITHIN, 'focus-within:bg-panel-2', 'keyboard focus-within shares the calibrated panel-2 wash')
  assert.match(SIDEBAR_TOOLBAR_BUTTON, /\bdata-\[open=true\]:bg-panel-2\b/, 'open rail toolbar menus hold the calibrated panel-2 wash')
})

test('the expanded rail toolbar has one compact, keyboard-visible button funnel', () => {
  assert.match(SIDEBAR_TOOLBAR_BUTTON, /\bh-7\b/, 'the constrained header uses a 28px rhythm')
  assert.match(SIDEBAR_TOOLBAR_BUTTON, /\bw-7\b/, 'each control has one fixed compact width')
  assert.match(SIDEBAR_TOOLBAR_BUTTON, /\bshrink-0\b/, 'icons never compress into misaligned shapes')
  assert.match(SIDEBAR_TOOLBAR_BUTTON, /focus-visible:ring-2/, 'keyboard focus remains visible')
  assert.match(SIDEBAR_TOOLBAR_BUTTON, /data-\[open=true\]:bg-/, 'an open grouped menu retains its cue')
})

test('the left panel sources its hover from the shared token — no element re-hardcodes it', () => {
  const src = sidebarSrc()
  assert.ok(src.includes('SIDEBAR_HOVER'), 'Sidebar.tsx applies SIDEBAR_HOVER')
  // No interactive element in the left panel may hardcode a surface-hover
  // background — it must come from the token, so a re-pasted copy fails here.
  assert.ok(
    !src.includes('hover:bg-surface'),
    'no sidebar element hardcodes hover:bg-surface — it must come from lib/sidebar',
  )
})

test('contextual rail-row buttons share one enforced resting-display funnel', () => {
  const filter = componentSrc('FilterMenu.tsx')
  assert.match(filter, /placement === 'rail' \? HOVER_REVEAL/, 'every rail filter hides at rest, regardless of state')
  assert.doesNotMatch(filter, /placement === 'rail' && !active/, 'active state cannot opt a rail filter out of the funnel')
  assert.match(filter, /has-\[\[data-open=true\]\]:opacity-100/, 'an open filter remains visible')
  assert.match(filter, /focus-within:opacity-100/, 'a keyboard-focused filter remains visible')
  assert.match(filter, /data-contextual-action=\{placement === 'rail'/, 'rail filters identify the governed role')
  assert.match(filter, /className="[^"]*\bh-6\b[^\"]*\bw-6\b/, 'filter targets meet the shared 24px accessibility floor')

  const rowMenu = componentSrc('RowMenu.tsx')
  assert.match(rowMenu, /data-contextual-action=\{triggerClassName == null/, 'default row menus identify the same role')
  assert.match(rowMenu, /\$\{HOVER_REVEAL\}/, 'default row menus use the shared resting-display cue')

  const sidebar = sidebarSrc()
  const start = sidebar.indexOf('trailing={')
  const end = sidebar.indexOf('\n              />', start)
  assert.ok(start >= 0 && end > start, 'the root-row trailing action cluster is enumerable')
  const trailing = sidebar.slice(start, end)
  const allowed = ['CompositeRailControls', 'ScheduledFilterMenu', 'SectionFilterMenu', 'SessionFilterMenu']
  const rendered = [...trailing.matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)].map((match) => match[1]).sort()
  assert.deepEqual(rendered, allowed, 'the complete root action cluster uses only the governed components')
  for (const component of allowed) {
    assert.ok(trailing.includes(`<${component}`), `${component} is routed through an enforced action primitive`)
  }
  assert.doesNotMatch(trailing, /<button\b|<FilterMenu\b|<RowMenu\b/, 'the rail root cannot hand-roll a trailing button')
})

test('the sidebar imports the shared hover module', () => {
  assert.match(sidebarSrc(), /from\s+'\.\.\/lib\/sidebar'/, 'Sidebar.tsx imports the shared sidebar module')
})

test('the create action is an aligned rail row without ornamental icon chrome', () => {
  assert.match(SIDEBAR_CREATE_BUTTON, /min-h-8/, 'the action follows the shared 32px rhythm')
  assert.match(SIDEBAR_CREATE_BUTTON, /items-center/, 'the glyph and type share one vertical centre')
  assert.match(SIDEBAR_CREATE_BUTTON, /rounded-lg/, 'it shares the rail row radius')
  const source = sidebarSrc()
  const start = source.indexOf('data-rail-create')
  const end = source.indexOf('</button>', start)
  assert.ok(start >= 0 && end > start, 'the create action has an enumerable source body')
  const create = source.slice(start, end)
  assert.match(create, /<Plus[^>]*\/>\s*<span>New session<\/span>/, 'icon and label are direct siblings')
  assert.doesNotMatch(create, /rounded-full|ring-1/, 'the plus has no decorative container')
})

test('the rail marks WHERE YOU ARE with an elevated surface pill and co-color location bar', () => {
  assert.match(SIDEBAR_ACTIVE, /\bbg-surface\b/, 'the active row elevates onto Plane-2 surface')
  assert.match(SIDEBAR_ACTIVE, /\bring-1\b/, 'the active pill carries a crisp hairline boundary')
  assert.match(SIDEBAR_ACTIVE, /before:left-0\.5/, 'the persistent location marker is distinct from keyboard focus')
  assert.match(SIDEBAR_ACTIVE, /before:bg-co\b/, 'standing location uses the co-color bar')
  assert.ok(!SIDEBAR_ACTIVE.includes('accent'), `places never wear the action accent: "${SIDEBAR_ACTIVE}"`)

  const src = sidebarSrc()
  assert.ok(!src.includes("'bg-panel-2 ring-1 ring-line-strong'"), 'the legacy ringed active fill stays retired')
  assert.ok(src.includes('SIDEBAR_ACTIVE'), 'Sidebar.tsx applies the shared active cue')
})

test('focus and tree depth each have one rail-wide cue', () => {
  assert.match(SIDEBAR_FOCUS_WITHIN, /focus-within:bg-/, 'focus washes the containing row')
  assert.doesNotMatch(SIDEBAR_FOCUS_WITHIN, /before:/, 'focus never impersonates the standing location marker')
  assert.match(SIDEBAR_BRANCH, /border-l/, 'a disclosed branch carries one visible guide')
  const src = sidebarSrc()
  assert.ok(sidebarEntryClass('item', false).includes(SIDEBAR_FOCUS_WITHIN), 'the shared row funnel owns focus')
  assert.ok(src.includes('sidebarEntryClass'), 'Sidebar rows use the shared row funnel')
})

test('every non-root entry reserves one fixed lead column', () => {
  assert.match(SIDEBAR_ENTRY_LEAD, /\bh-6\b/, 'the lead seat meets the 24px disclosure target floor')
  assert.match(SIDEBAR_ENTRY_LEAD, /\bw-6\b/, 'the lead seat has one fixed, touch-safe width')
  assert.match(SIDEBAR_ENTRY_LEAD, /\bshrink-0\b/, 'long labels cannot consume the hierarchy column')
  assert.match(SIDEBAR_ENTRY_LEAD, /items-center/, 'a caret and an empty seat share one centre')
})

test('semantic roles differentiate structural groups from leaves while sharing one horizontal grid', () => {
  const group = sidebarEntryClass('group', false)
  const item = sidebarEntryClass('item', false)
  const view = sidebarEntryClass('view', false)
  assert.notEqual(group, item, 'structural sub-headings visually distinguish themselves from leaf items')
  assert.equal(item, view, 'items and views share one compact leaf row class')
  for (const layout of [SIDEBAR_GROUP_ENTRY_LAYOUT, SIDEBAR_NESTED_ENTRY_LAYOUT]) {
    assert.match(layout, /\bmin-h-7\b/, 'nested entries share a compact 28px vertical rhythm')
    assert.match(layout, /\bgap-2\b/, 'every nested identity follows the same 8px lead gap')
    assert.match(layout, /\bpx-2\b/, 'every nested row uses the same 8px horizontal inset')
  }
  assert.match(SIDEBAR_GROUP_ENTRY_LAYOUT, /text-\[11px\] font-semibold/, 'group headers read as compact semibold sub-headings')
  assert.match(SIDEBAR_NESTED_ENTRY_LAYOUT, /text-\[12px\]/, 'leaf items use the 12px secondary step')
  assert.doesNotMatch(SIDEBAR_NESTED_ENTRY_LAYOUT, /font-/, 'leaf items keep regular resting weight')
})

test('routine disclosure reads rail context on every render before combining local state', () => {
  const src = sidebarSrc()
  const start = src.indexOf('function RoutineRow(')
  const end = src.indexOf('\nfunction RoutineSectionRows(', start)
  assert.ok(start >= 0 && end > start, 'the routine row has an enumerable source body')
  const routineRow = src.slice(start, end)
  assert.match(
    routineRow,
    /const rootAncestorKeys = useRailRootAncestorKeys\(\)/,
    'the context hook is unconditional even when the row is already expanded',
  )
  assert.match(
    routineRow,
    /const disclosed = expanded \|\| rootAncestorKeys\.has\(nodeKey\)/,
    'rendered disclosure combines the unconditional context read with local state',
  )
  assert.doesNotMatch(routineRow, /\|\|\s*use[A-Z]/, 'boolean short-circuiting never controls a hook call')
})
