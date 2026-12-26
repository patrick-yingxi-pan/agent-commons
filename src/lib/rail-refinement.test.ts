/** UI-32 — the left panel is one legible resource forest, not an inventory
 * plus duplicated utility panes. These source locks enumerate the funnels that
 * make depth, location, leaf density, and toolbar roles consistent. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'
import { SECTION_INSTANCE_KEY } from './subviews.ts'
import {
  SIDEBAR_ACTIVE,
  SIDEBAR_BRANCH,
  SIDEBAR_ENTRY_LEAD,
  SIDEBAR_FOCUS_WITHIN,
  SIDEBAR_GROUP_ENTRY_LAYOUT,
  SIDEBAR_NESTED_ENTRY_LAYOUT,
  sidebarEntryClass,
} from './sidebar.ts'

const sidebar = stripComments(read(join(ROOT, 'src', 'components', 'Sidebar.tsx')))
const children = stripComments(read(join(ROOT, 'src', 'components', 'SectionTreeChildren.tsx')))
const sectionView = stripComments(read(join(ROOT, 'src', 'components', 'SectionView.tsx')))

test('Routines is one instance branch in Sections, never a duplicate pane', () => {
  assert.equal(SECTION_INSTANCE_KEY.scheduled, 'scheduleId')
  assert.match(sidebar, /id === 'scheduled' \? \(\s*<ScheduledTreeChildren/)
  assert.match(sidebar, /<ScheduledFilterMenu/)
  assert.doesNotMatch(sidebar, /data-rail-pane="scheduled"|Resize Scheduled pane|railScheduledH|schedOpen/)
  assert.match(sidebar, /id === 'sessions' \? \(\s*<SessionTreeChildren/, 'Sessions is a peer resource branch')
  assert.doesNotMatch(sidebar, /PaneFoldHeader|Expand Recents|Collapse Recents/)
})

test('the resizable rail has one visible seam, owned by its resize handle', () => {
  assert.match(sidebar, /resizable \? '' : 'border-r border-line'/, 'a fixed-width drawer keeps its own edge')
  assert.doesNotMatch(
    sidebar,
    /<aside className="[^"]*border-r border-line/,
    'the resizable desktop rail does not stack a border behind its handle',
  )
  assert.match(sidebar, /label="Resize sidebar"\s+ownsEdge/, 'the rail assigns its one edge to the handle')
  const resizeHandle = stripComments(read(join(ROOT, 'src', 'components', 'ResizeHandle.tsx')))
  assert.match(
    resizeHandle,
    /side === 'left' \? 'left-0' : 'right-0'/,
    'an edge-owning handle aligns its hairline with the actual panel boundary',
  )
  assert.match(resizeHandle, /w-px bg-line group-hover:/, 'the owned edge remains one persistent hairline')
})

test('every disclosed level composes the same visible branch guide', () => {
  assert.match(SIDEBAR_BRANCH, /border-l/)
  assert.match(children, /export function RailTreeBranch/)
  assert.match(sidebar, /<RailTreeBranch data-section-tree=\{id\}>/, 'section → instance uses the guide')
  assert.match(children, /<RailTreeBranch data-project-tree=\{project\.id\}>/, 'project → section uses it')
  assert.match(children, /data-project-section-resources=\{section\.id\}/, 'section → resource uses it')
  assert.match(sidebar, /<RailTreeBranch data-routine-tree=\{task\.id\}>/, 'routine → section uses it')
})

test('resource leaves spend width on identity, not a repeated kind label', () => {
  const start = children.indexOf('export function SubNavRow')
  const end = children.indexOf('\nexport ', start + 1)
  assert.ok(start >= 0 && end > start, 'SubNavRow has an enumerable source body')
  const row = children.slice(start, end)
  assert.doesNotMatch(row, />\s*\{kind\}\s*</, 'the semantic style role is never printed as a redundant label')
  assert.match(row, /min-w-0 flex-1 truncate text-left/, 'the resource name owns remaining width')
  assert.match(row, /<RailEntryLead\s*\/>/, 'an atomic leaf keeps the shared lead column')
})

test('every leaf-like rail row keeps the lead column and mirrored partitions remain disclosure lists', () => {
  assert.match(SIDEBAR_ENTRY_LEAD, /\bw-6\b/, 'one fixed, touch-safe lead width owns horizontal alignment')
  for (const name of ['ShowAllRow', 'NoRowsRow'] as const) {
    const start = children.indexOf(`export function ${name}`)
    const end = children.indexOf('\nexport ', start + 1)
    assert.ok(start >= 0 && end > start, `${name} has an enumerable source body`)
    assert.match(children.slice(start, end), /<RailEntryLead\s*\/>/, `${name} aligns with the rows it describes`)
  }
  const sessionStart = sidebar.indexOf('function SessionRow')
  const sessionEnd = sidebar.indexOf('\nfunction ', sessionStart + 1)
  assert.ok(sessionStart >= 0 && sessionEnd > sessionStart, 'SessionRow has an enumerable source body')
  assert.match(sidebar.slice(sessionStart, sessionEnd), /<RailEntryLead\s*\/>/, 'sessions do not skip the lead column')

  const partitionStart = children.indexOf('export function RailListPartition')
  const partitionEnd = children.indexOf('\nexport function ', partitionStart + 1)
  assert.ok(partitionStart >= 0 && partitionEnd > partitionStart, 'RailListPartition has an enumerable source body')
  const partition = children.slice(partitionStart, partitionEnd)
  assert.match(partition, /<h3[\s\S]*data-rail-list-heading/, 'a partition is introduced by a real heading')
  assert.match(partition, /data-rail-node-row[\s\S]*data-rail-entry-kind="group"/, 'a list heading declares the shared row role')
  assert.match(partition, /SIDEBAR_GROUP_ENTRY_LAYOUT/, 'a static list heading uses the shared group-heading layout')
  assert.match(partition, /data-rail-list-disclosure/, 'a mirrored foldable list is an actual rail disclosure')
  assert.match(partition, /aria-expanded=\{expanded\}/, 'the disclosure announces its state')
  assert.match(partition, /aria-controls=\{listId\}/, 'the disclosure names the list it controls')
  assert.match(partition, /<RailEntryLead disclosureExpanded=\{expanded\}\s*\/>/, 'the one button carries its caret in the shared lead column')
  assert.match(
    partition,
    /<RailTreeBranch id=\{listId\} role="list" aria-labelledby=\{headingId\}/,
    'the visible heading owns a semantically named, visibly nested resource list',
  )
  assert.match(partition, /const listItems = Children\.map\(children,[\s\S]*role="listitem"/,
    'every direct resource-list child receives the required list-item role')
  assert.match(partition, /aria-label=\{fallbackLabel\}>\s*\{listItems\}/,
    'an unlabelled static partition keeps the same direct list-item ownership')
  assert.match(partition, /aria-labelledby=\{headingId\}>\s*\{listItems\}/,
    'a labelled partition keeps the same direct list-item ownership')
  const scheduledStart = sidebar.indexOf('function ScheduledTreeChildren')
  const scheduledEnd = sidebar.indexOf('\nfunction ', scheduledStart + 1)
  const scheduled = sidebar.slice(scheduledStart, scheduledEnd)
  assert.match(scheduled, /partitionedCollectionProjection\(/, 'routine states are declared as lists in the shared projection model')
  assert.match(scheduled, /label: group\.label \|\| 'Routines'/, 'the projection keeps the same named list the page renders')
  assert.match(scheduled, /presentation: 'foldable'/, 'routine state lists declare disclosure as data')
  assert.match(scheduled, /<RailCollectionTemplate[\s\S]*?foldSignal=\{foldSignal\}/,
    'routine lists delegate disclosure and focused bulk folding to the shared rail template')
  const railTemplateStart = children.indexOf('export function RailCollectionTemplate')
  const railTemplateEnd = children.indexOf('\nexport function ', railTemplateStart + 1)
  const railTemplate = children.slice(railTemplateStart, railTemplateEnd)
  assert.match(railTemplate, /group\.presentation === 'foldable'/,
    'the common template derives partition disclosure from the runtime projection')
  assert.doesNotMatch(sidebar, /function GroupHeader/, 'state labels do not use a one-off tag-like renderer')
})

test('empty rail rows admit flow content such as deferred recovery controls', () => {
  const start = children.indexOf('export function NoRowsRow')
  const end = children.indexOf('\nexport ', start + 1)
  assert.ok(start >= 0 && end > start, 'NoRowsRow has an enumerable source body')
  const row = children.slice(start, end)
  assert.match(
    row,
    /<div className=\{`\$\{SIDEBAR_NESTED_ENTRY_LAYOUT\} text-ink-faint`\}>\s*<RailEntryLead\s*\/>\s*<div>\{children\}<\/div>\s*<\/div>/,
    'the shared row uses flow containers so status/recovery content is valid HTML',
  )
  assert.doesNotMatch(row, /<p\b|<span>\{children\}<\/span>/,
    'arbitrary row children are not constrained to phrasing content')
})

test('every resource-forest row uses role-appropriate hierarchy without decorative selection bullets', () => {
  const rootIdle = sidebarEntryClass('root', false)
  assert.match(rootIdle, /min-h-8/, 'root rows keep the 32px primary rhythm')
  assert.match(rootIdle, /text-\[13px\] font-medium/, 'root rows lead at 13px medium')
  assert.match(rootIdle, /rounded-lg/, 'root rows share one radius')
  assert.match(rootIdle, /text-ink-soft/, 'root rows keep quiet resting ink')

  const groupIdle = sidebarEntryClass('group', false)
  assert.ok(groupIdle.includes(SIDEBAR_GROUP_ENTRY_LAYOUT), 'group rows source the group sub-heading anatomy')
  assert.match(groupIdle, /min-h-7/, 'group rows use the compact 28px nested rhythm')
  assert.match(groupIdle, /text-ink-faint/, 'group rows sit muted behind leaves and roots')

  const leaves = (['item', 'view'] as const).map((kind) => sidebarEntryClass(kind, false))
  assert.equal(new Set(leaves).size, 1, 'item and view leaves share one exact nested-row class')
  assert.ok(leaves.every((row) => row.includes(SIDEBAR_NESTED_ENTRY_LAYOUT)), 'leaf roles source one anatomy')
  assert.match(children, /ShowAllRow[\s\S]*SIDEBAR_NESTED_ENTRY_LAYOUT/, 'tail actions reuse the nested leaf anatomy')
  assert.match(children, /NoRowsRow[\s\S]*SIDEBAR_NESTED_ENTRY_LAYOUT/, 'empty copy reuses the nested leaf anatomy')

  for (const [name, source] of [['Sidebar', sidebar], ['SectionTreeChildren', children]] as const) {
    assert.equal(
      source.match(/data-rail-node-row/g)?.length,
      source.match(/data-rail-entry-kind=/g)?.length,
      `${name} gives every rendered tree row an explicit semantic role`,
    )
  }

  assert.doesNotMatch(children, /h-1\.5 w-1\.5[^\n]*rounded-full/, 'generic leaf bullets are absent')
  assert.doesNotMatch(sidebar, /function Dot\(/, 'session selection does not mint a second active marker')
  assert.doesNotMatch(sidebar, /function RoutineDot\(/, 'routine health does not mint a second dot signal')
  assert.match(children, /data-routine-state-group=\{routineState\}/, 'routine state is carried by named lists')
  assert.match(sectionView, /data-routine-lead/, 'the page exposes the routine lead for rendered dot-absence review')
  const scheduledStart = sectionView.indexOf('function ScheduledRow')
  const scheduledEnd = sectionView.indexOf('\nfunction ', scheduledStart + 1)
  assert.ok(scheduledStart >= 0 && scheduledEnd > scheduledStart, 'ScheduledRow has an enumerable source body')
  const scheduledRow = sectionView.slice(scheduledStart, scheduledEnd)
  assert.doesNotMatch(scheduledRow, /const dot\s*=|absolute -bottom-/, 'the page lead has no routine-health dot')
  assert.match(sidebar, /session\.pinned/, 'pin state remains visible metadata')
})

test('standing location, keyboard focus, and toolbar roles have distinct cues', () => {
  assert.match(SIDEBAR_ACTIVE, /before:left-0/, 'location has a persistent marker')
  assert.match(SIDEBAR_FOCUS_WITHIN, /focus-within:bg-/, 'focus washes the row without becoming location')
  assert.doesNotMatch(SIDEBAR_FOCUS_WITHIN, /before:/)
  assert.match(sidebar, /data-rail-toolbar-group="global"/)
  assert.match(sidebar, /data-rail-toolbar-group="view"/)
  assert.match(sidebar, /border-l border-line/, 'pane actions have a visible group boundary')
  assert.match(sidebar, /ariaLabel="Organize pane"/, 'paired disclosure commands share one focused menu')
  assert.match(sidebar, /ariaLabel="Split pane"/, 'paired split directions share one labeled menu')
  assert.match(sidebar, /<PaneActionButtons[\s\S]*?compact/, 'the constrained header selects the compact projection')
})
