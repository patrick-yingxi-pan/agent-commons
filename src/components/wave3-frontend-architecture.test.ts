/** Wave 3A architectural & UI-craft locks:
 *  1. `SectionView.tsx` (< 1,200 lines) + `src/components/sections/*.tsx` (< 150 KB, < 3,000 lines, acyclic DAG)
 *  2. Token-driven `ProviderMark` across Anthropic, session-relay, Bridge, and custom endpoint providers (`INV-1` clean)
 *  3. `StepsEditor` >= 24×24px WCAG 2.2 AA 2.5.8 button targets + Routine detail single-pipeline consolidation
 *  4. Typed declarative `SHELL_MUTATION_NOTICE_REGISTRY` in `ShellMutationNotices.tsx`
 *  5. Modularized `src/api/commands.ts` + `src/api/commands/*.ts` with complete re-export parity */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'
import { ROOT, sectionViewComponent, stripComments } from '../../tests/helpers/source.ts'
import * as commandsIndex from '../api/commands.ts'

const SECTION_VIEW_FILE = join(ROOT, 'src', 'components', 'SectionView.tsx')
const SECTIONS_DIR = join(ROOT, 'src', 'components', 'sections')
const SHELL_NOTICES_FILE = join(ROOT, 'src', 'components', 'ShellMutationNotices.tsx')
const COMMANDS_FILE = join(ROOT, 'src', 'api', 'commands.ts')
const COMMANDS_DIR = join(ROOT, 'src', 'api', 'commands')

function assertAcyclicGraph(edges: ReadonlyMap<string, readonly string[]>): void {
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const dfs = (node: string, trail: string[]): void => {
    if (visiting.has(node)) {
      throw new Error(`Circular dependency detected: ${[...trail, node].join(' -> ')}`)
    }
    if (visited.has(node)) return
    visiting.add(node)
    for (const dep of edges.get(node) ?? []) {
      dfs(dep, [...trail, node])
    }
    visiting.delete(node)
    visited.add(node)
  }
  for (const node of edges.keys()) dfs(node, [])
}

test('SectionView.tsx is decomposed below 1,200 lines into < 150 KB acyclic domain modules', () => {
  const checkBudgets = (
    dispatcherLines: number,
    slices: readonly { name: string; bytes: number; lines: number }[],
  ) => {
    assert.ok(
      dispatcherLines < 1_200,
      `SectionView.tsx must stay < 1,200 lines (got ${dispatcherLines})`,
    )
    assert.ok(slices.length >= 7, `expected >= 7 extracted section modules (got ${slices.length})`)
    for (const slice of slices) {
      assert.ok(
        slice.bytes < 150_000,
        `${slice.name} must stay < 150 KB to avoid Babel >500KB deoptimization (got ${slice.bytes} B)`,
      )
      assert.ok(
        slice.lines < 3_000,
        `${slice.name} must stay < 3,000 lines (got ${slice.lines})`,
      )
    }
  }

  const dispatcherRaw = readFileSync(SECTION_VIEW_FILE, 'utf8')
  const sliceFiles = readdirSync(SECTIONS_DIR)
    .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
    .sort()
  const sliceStats = sliceFiles.map((name) => {
    const full = join(SECTIONS_DIR, name)
    return {
      name,
      bytes: statSync(full).size,
      lines: readFileSync(full, 'utf8').split('\n').length,
    }
  })

  checkBudgets(dispatcherRaw.split('\n').length, sliceStats)
  assert.throws(
    () => checkBudgets(1_501, sliceStats),
    /SectionView\.tsx must stay < 1,200 lines/,
  )
  assert.throws(
    () => checkBudgets(500, [...sliceStats, { name: 'Monolith.tsx', bytes: 505_000, lines: 2_000 }]),
    /must stay < 150 KB/,
  )

  // Verify the relative import graph across SectionView.tsx + sections/*.tsx is strictly acyclic.
  const allSectionNodes = new Set<string>([
    normalize(SECTION_VIEW_FILE),
    ...sliceFiles.map((name) => normalize(join(SECTIONS_DIR, name))),
  ])
  const edges = new Map<string, string[]>()
  for (const file of allSectionNodes) {
    const src = stripComments(readFileSync(file, 'utf8'))
    const deps: string[] = []
    for (const match of src.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)) {
      const spec = match[1]!
      const base = resolve(dirname(file), spec)
      for (const candidate of [base, `${base}.tsx`, `${base}.ts`].map(normalize)) {
        if (allSectionNodes.has(candidate)) {
          deps.push(candidate)
          break
        }
      }
    }
    edges.set(file, deps)
  }
  assertAcyclicGraph(edges)
  assert.throws(
    () =>
      assertAcyclicGraph(
        new Map([
          ['SectionView.tsx', ['ProjectsSection.tsx']],
          ['ProjectsSection.tsx', ['SectionView.tsx']],
        ]),
      ),
    /Circular dependency detected/,
  )
})

test('ProviderMark distinguishes Anthropic, session-relay, Bridge, and custom endpoint providers with semantic tokens', () => {
  const providerMark = stripComments(sectionViewComponent('ProviderMark'))
  const providerKindFn = stripComments(sectionViewComponent('providerMarkKind'))
  const defaultModelCard = stripComments(sectionViewComponent('DefaultModelCard'))
  const routineModelPanel = stripComments(sectionViewComponent('ModelPanel'))
  const providerRow = stripComments(sectionViewComponent('ProviderRow'))
  const providerDetailPage = stripComments(sectionViewComponent('ProviderDetailPage'))

  const checkProviderMarkTokens = (src: string) => {
    for (const kind of ['anthropic', 'session', 'bridge', 'endpoint']) {
      assert.ok(
        src.includes(`data-provider-mark="${kind}"`),
        `ProviderMark must render a dedicated ${kind} mark`,
      )
    }
    assert.match(src, /<ClaudeMark\s+size=\{size\}\s*\/>/, 'Anthropic providers render ClaudeMark')
    assert.match(src, /aria-hidden="true"/, 'decorative inline SVG marks hide from screen-reader verbosity')
    assert.match(src, /stroke="currentColor"/, 'SVG marks inherit semantic CSS token ink')
    assert.doesNotMatch(src, /\bdark:/, 'ProviderMark must not use raw dark: overrides (INV-1)')
    assert.doesNotMatch(
      src,
      /\b(?:bg|text|border|stroke|fill)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/,
      'ProviderMark must use semantic Atelier tokens rather than raw Tailwind chromatic classes (INV-1)',
    )
  }

  checkProviderMarkTokens(providerMark)
  assert.throws(
    () => checkProviderMarkTokens(`${providerMark}\n<svg className="text-blue-500 dark:text-blue-300" />`),
    /INV-1/,
  )

  assert.match(providerKindFn, /provider\?\.kind === 'session'[\s\S]*?return 'session'/)
  assert.match(providerKindFn, /provider\?\.bridge[\s\S]*?return 'bridge'/)
  assert.match(providerKindFn, /DEFAULT_PROVIDER_ID[\s\S]*?return 'anthropic'/)
  assert.match(providerKindFn, /return 'endpoint'/)

  for (const [surfaceName, surface] of [
    ['DefaultModelCard', defaultModelCard],
    ['ModelPanel', routineModelPanel],
    ['ProviderRow', providerRow],
    ['ProviderDetailPage', providerDetailPage],
  ] as const) {
    assert.match(surface, /<ProviderMark\b/, `${surfaceName} renders dynamic <ProviderMark />`)
    assert.doesNotMatch(surface, /<ClaudeMark\b/, `${surfaceName} no longer hardcodes <ClaudeMark /> for non-Anthropic providers`)
  }
})

test('StepsEditor enforces >= 24x24px WCAG 2.2 AA button targets and Routine detail consolidates onto one pipeline', () => {
  const stepsEditor = stripComments(sectionViewComponent('StepsEditor'))
  const scheduledDetail = stripComments(sectionViewComponent('ScheduledDetail'))
  const workflowCard = stripComments(sectionViewComponent('WorkflowCard'))

  const checkStepsEditorTargets = (src: string) => {
    assert.doesNotMatch(
      src,
      /<button[\s\S]{0,260}?\bh-5\s+w-5\b/,
      'StepsEditor buttons must not fall back to 20x20px (h-5 w-5)',
    )
    const targetButtons = src.match(/h-6 w-6 min-h-6 min-w-6/g) ?? []
    assert.equal(
      targetButtons.length,
      3,
      'Move up, Move down, and Remove step buttons each enforce >= 24x24px (h-6 w-6 min-h-6 min-w-6)',
    )
    assert.match(src, /aria-label=\{`Move step \$\{i \+ 1\} up`\}/)
    assert.match(src, /aria-label=\{`Move step \$\{i \+ 1\} down`\}/)
    assert.match(src, /aria-label=\{`Remove step \$\{i \+ 1\}`\}/)
  }

  checkStepsEditorTargets(stepsEditor)
  assert.throws(
    () => checkStepsEditorTargets(stepsEditor.replace('h-6 w-6 min-h-6 min-w-6', 'h-5 w-5')),
    /20x20px/,
  )

  // Routine detail overview mounts one authoritative pipeline in WorkflowCard;
  // RoutineFusedTraceBand renders only on the dedicated recent-runs subpage where WorkflowCard is absent.
  assert.match(
    scheduledDetail,
    /selectedSection\?\.id === 'recent-runs' && \(running \|\| task\.runs\.length > 0\) && \(\s*<RoutineFusedTraceBand\b/,
    'Routine overview avoids duplicating the read-only step list above WorkflowCard',
  )
  assert.match(
    workflowCard,
    /editing && task\.own === true \? \(\s*<StepsEditor\b[\s\S]*?\) : \(\s*<div data-workflow-pipeline/,
    'WorkflowCard renders either StepsEditor or the single authoritative read-only pipeline',
  )
  assert.match(
    workflowCard,
    /aria-label="Inspect run on workflow"/,
    'WorkflowCard integrates historical run selection directly on the single pipeline',
  )
})

test('ShellMutationNotices is driven by a typed declarative registry with unique ids and 1-to-1 notice coverage', () => {
  const shellRaw = stripComments(readFileSync(SHELL_NOTICES_FILE, 'utf8'))
  assert.match(shellRaw, /export const SHELL_MUTATION_NOTICE_REGISTRY:\s*readonly ShellMutationNoticeEntry\[\]\s*=\s*\[/)
  assert.match(shellRaw, /SHELL_MUTATION_NOTICE_REGISTRY\.map\(\(entry\)\s*=>\s*\(\s*<Fragment key=\{entry\.id\}>\{entry\.render\(\)\}<\/Fragment>\s*\)\)/)

  const importedNotices = [...shellRaw.matchAll(/import \{\s*([A-Za-z0-9_]+)\s*\} from '\.\/[^']+'/g)].map((m) => m[1]!)
  const entryIds = [...shellRaw.matchAll(/\{\s*id:\s*'([^']+)',\s*domain:\s*'([^']+)',\s*render:\s*\(\)\s*=>\s*<([A-Za-z0-9_]+)\s*\/>\s*\}/g)]

  assert.ok(importedNotices.length >= 70, `expected full shell notice set (got ${importedNotices.length})`)
  assert.equal(entryIds.length, importedNotices.length, 'every imported notice component has one declarative registry entry')
  assert.equal(new Set(entryIds.map((m) => m[1])).size, entryIds.length, 'every notice registry entry has a unique id')
  assert.deepEqual(
    entryIds.map((m) => m[3]).sort(),
    [...importedNotices].sort(),
    'registry render factories cover the exact set of imported shell mutation notices',
  )
})

test('src/api/commands.ts is modularized across src/api/commands/*.ts while re-exporting its complete command surface', async () => {
  const entryRaw = readFileSync(COMMANDS_FILE, 'utf8')
  const entryLines = entryRaw.split('\n').length
  assert.ok(entryLines < 400, `src/api/commands.ts must stay compact (< 400 lines, got ${entryLines})`)

  const sliceFiles = readdirSync(COMMANDS_DIR)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort()
  assert.deepEqual(sliceFiles, [
    'artifactCommands.ts',
    'cognitionCommands.ts',
    'coordinationCommands.ts',
    'sessionCommands.ts',
    'socialCommands.ts',
    'workspaceCommands.ts',
  ])

  const entryExports = new Set(Object.keys(commandsIndex))
  // Internal-only helper exported from cognitionCommands.ts for commands.ts's updateProviderConnection
  const internalHelpers = new Set(['acceptProviderConnection'])

  for (const file of sliceFiles) {
    const mod = await import(`../api/commands/${file}`)
    for (const exportedName of Object.keys(mod)) {
      if (internalHelpers.has(exportedName)) continue
      assert.ok(
        entryExports.has(exportedName),
        `src/api/commands.ts must re-export '${exportedName}' from src/api/commands/${file}`,
      )
    }
  }
})
