/** Test helper: read the repo's own source as data, so "meta" tests can enforce
 *  structural contracts (no framework imports in the contract, every declared SSE
 *  event has a producer + consumer, …). Comments are stripped first so prose or a
 *  commented-out line can't satisfy — or trip — a scan. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Repo root (this file lives at tests/helpers/). */
export const ROOT = join(import.meta.dirname, '..', '..')

const ROUTES_INDEX = resolve(ROOT, 'server', 'routes', 'index.ts')
const EXTRACTED_ROUTE_SLICES = [
  'context.ts',
  'authAndOrgs.ts',
  'opsAndAdmin.ts',
  'bridges.ts',
  'providersAndRelay.ts',
  'agentsPromptsCommissions.ts',
  'social.ts',
  'contributionsAndA2a.ts',
  'fsEventsAndGuardians.ts',
  'sessions.ts',
  'entitiesAndSchedules.ts',
]

const SECTION_VIEW_INDEX = resolve(ROOT, 'src', 'components', 'SectionView.tsx')
const SECTIONS_DIR = resolve(ROOT, 'src', 'components', 'sections')
const SECTION_SLICE_ORDER = [
  'sectionShared.tsx',
  'ProjectsSection.tsx',
  'ProjectContributionsSection.tsx',
  'SocialAndCommonsSection.tsx',
  'ArtifactsSection.tsx',
  'ContextsAndBridgesSection.tsx',
  'AgentsAndCognitionSection.tsx',
  'AdminSection.tsx',
  'RoutinesAndDispatchSection.tsx',
]

const COMMANDS_INDEX = resolve(ROOT, 'src', 'api', 'commands.ts')
const COMMANDS_DIR = resolve(ROOT, 'src', 'api', 'commands')

function orderedSlices(dir, preferredOrder = []) {
  if (!existsSync(dir)) return []
  const orderMap = new Map(preferredOrder.map((name, idx) => [name, idx]))
  return readdirSync(dir)
    .filter(
      (f) =>
        typeof f === 'string' &&
        (f.endsWith('.ts') || f.endsWith('.tsx')) &&
        !f.endsWith('.d.ts') &&
        !f.endsWith('.test.ts') &&
        !f.endsWith('.test.tsx'),
    )
    .sort((a, b) => {
      const ai = orderMap.get(a)
      const bi = orderMap.get(b)
      if (ai !== undefined && bi !== undefined) return ai - bi
      if (ai !== undefined) return -1
      if (bi !== undefined) return 1
      return a < b ? -1 : a > b ? 1 : 0
    })
    .map((f) => readFileSync(join(dir, f), 'utf8'))
}

/** Absolute paths of every source file under `dir` (recursive), excluding ambient
 *  `.d.ts` declarations (which are erased and never executed) and the SUITES
 *  themselves.
 *
 *  Suites are excluded because every lock built on this helper asks a question
 *  about the SHIPPED source — "does any surface still use `pl-14`", "does
 *  anything here use non-erasable TypeScript". Once the suites colocated into
 *  `src/` and `server/`, this walk started reaching them, and a suite that
 *  QUOTES the string it forbids became its own counter-example: the `pl-14`
 *  lock failed by finding the sentence in which it names `pl-14`. That is a
 *  false positive with a nasty shape, because the honest fix looks like
 *  weakening the rule. Excluded here, once, rather than at each of the dozen
 *  call sites — and no coverage is lost, since a suite proves itself by
 *  running. */
export function filesUnder(dir, exts = ['.ts', '.tsx']) {
  const base = join(ROOT, dir)
  const found = readdirSync(base, { recursive: true })
    .filter(
      (f) =>
        typeof f === 'string' &&
        exts.some((e) => f.endsWith(e)) &&
        !f.endsWith('.d.ts') &&
        !f.endsWith('.test.ts') &&
        !f.endsWith('.test.tsx') &&
        !/(^|[\\/])testkit[\\/]/.test(f),
    )
    .map((f) => join(base, f))
  // A source scan that finds NOTHING passes every assertion it was going to
  // make, having checked nothing — the vacuity that green suites hide. This
  // helper backs a dozen enumerating locks, so one guard here makes all of them
  // fail loudly instead (a moved directory, a changed extension, a bad `dir`).
  if (found.length === 0) {
    throw new Error(
      `filesUnder('${dir}') matched no ${exts.join('/')} files — a scan over nothing would pass vacuously. Check the path.`,
    )
  }
  return found
}

export const read = (p) => {
  const resolved = resolve(p)
  if (resolved === ROUTES_INDEX) {
    return [
      readFileSync(ROUTES_INDEX, 'utf8'),
      ...EXTRACTED_ROUTE_SLICES.map((slice) => readFileSync(join(ROOT, 'server', 'routes', slice), 'utf8')),
    ].join('\n')
  }
  if (resolved === SECTION_VIEW_INDEX) {
    return [
      ...orderedSlices(SECTIONS_DIR, SECTION_SLICE_ORDER),
      readFileSync(SECTION_VIEW_INDEX, 'utf8'),
    ].join('\n')
  }
  if (resolved === COMMANDS_INDEX) {
    return [
      readFileSync(COMMANDS_INDEX, 'utf8'),
      ...orderedSlices(COMMANDS_DIR),
    ].join('\n')
  }
  return readFileSync(p, 'utf8')
}

/** Strip block + line comments. Line comments are matched only when `//` follows
 *  start-of-line or whitespace, so a `https://` inside a string survives. */
export function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

/** Every file under `dir`, comment-stripped and concatenated — for substring/regex
 *  contract scans across a whole component. */
export function concatSource(dir, exts) {
  return filesUnder(dir, exts).map((f) => stripComments(read(f))).join('\n')
}

/** One named top-level component's body out of `src/components/SectionView.tsx`
 *  — the file is one big module of column-0 declarations, so "everything from
 *  this declaration to the next" IS the component.
 *
 *  Shared because two suites parse it (thread-composer and social-ui), and two
 *  copies of a parser drift: when SectionView's declaration style changes, the
 *  copy that isn't updated silently returns the WRONG body, and a scan over the
 *  wrong body passes vacuously — the exact failure tests/CLAUDE.md warns about.
 *  Asserts the component exists, so an assertion over it can never read nothing. */
function topLevelComponent(src, owner, name) {
  const bodies = src.split(/\n(?=(?:export )?(?:function|const) [A-Za-z])/)
  // Matched with plain string work, NOT `new RegExp(\`…${name}\\b\`)`: inside a
  // template literal `\b` is the BACKSPACE character, so that pattern silently
  // matches nothing and every scan over the result passes vacuously. This file's
  // own first draft shipped exactly that — the hazard tests/CLAUDE.md names.
  const heads = ['export function ', 'export const ', 'function ', 'const ']
  const hit = bodies.find((b) =>
    heads.some((h) => {
      if (!b.startsWith(h + name)) return false
      const next = b[h.length + name.length] // the boundary `\b` was meant to assert
      return next === undefined || !/[A-Za-z0-9_$]/.test(next)
    }),
  )
  if (!hit) throw new Error(`${owner} has no top-level component '${name}' — this scan has no subject`)
  return hit
}

export function sectionViewComponent(name) {
  return topLevelComponent(read(join(ROOT, 'src', 'components', 'SectionView.tsx')), 'SectionView', name)
}

/** One named component from the shared atomic/composite main-page templates. */
export function resourcePageComponent(name) {
  return topLevelComponent(read(join(ROOT, 'src', 'components', 'ResourcePage.tsx')), 'ResourcePage', name)
}
