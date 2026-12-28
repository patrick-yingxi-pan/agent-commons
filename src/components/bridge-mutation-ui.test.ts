/** UI contract lock for Two-Layer Bridges (`BridgesSection.tsx`, `SectionView.tsx`,
 *  `BridgeMutationNotice.tsx`, `ShellMutationNotices.tsx`):
 *  - Ensures `BridgesSection` stays lazily code-split behind `DeferredLoadBoundary` + `Suspense`.
 *  - Ensures `BridgesSection` never calls raw `api/bridgeCommands.ts` directly, routing
 *    all mutations through the held-recovery controller (`controller/bridgeMutations.ts`).
 *  - Ensures `BridgeMutationNotice` is mounted once in `ShellMutationNotices.tsx`.
 *  - Ensures non-deletable co-located Bridges omit deletion controls (`!bridge.deletable`). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { read, ROOT, stripComments } from '../../tests/helpers/source.ts'

test('Bridges UI stays deferred, routes all writes through held recovery, and protects non-deletable custody', () => {
  const sectionView = stripComments(read(join(ROOT, 'src', 'components', 'SectionView.tsx')))
  const bridgesSection = stripComments(read(join(ROOT, 'src', 'components', 'BridgesSection.tsx')))
  const notice = stripComments(read(join(ROOT, 'src', 'components', 'BridgeMutationNotice.tsx')))
  const shell = stripComments(read(join(ROOT, 'src', 'components', 'ShellMutationNotices.tsx')))

  const checkDeferred = (view: string) => {
    assert.match(view, /const BridgesSection = lazy\(\(\) => import\('\.\/BridgesSection\.tsx'\)/, 'BridgesSection loads on demand')
    assert.doesNotMatch(view, /import \{[^}]*BridgesSection[^}]*\} from '\.\/BridgesSection/, 'SectionView cannot eagerly bundle BridgesSection')
    assert.match(view, /<DeferredLoadBoundary[\s\S]*?<Suspense fallback=\{<p role="status">Loading bridges…<\/p>\}>[\s\S]*?<BridgesSection/, 'lazy Bridges surface has accessible status + error recovery')
  }
  checkDeferred(sectionView)
  assert.throws(
    () => checkDeferred("import { BridgesSection } from './BridgesSection.tsx'"),
    /loads on demand/,
  )

  const checkMutations = (ui: string) => {
    assert.doesNotMatch(ui, /from '\.\.\/api\/bridgeCommands/, 'UI must not bypass the held-mutation controller')
    for (const action of [
      'enqueuePairBridge',
      'enqueueUpdateBridge',
      'enqueueRotateBridgeSecret',
      'enqueueDeleteBridge',
    ]) {
      assert.match(ui, new RegExp(`\\b${action}\\(`), `BridgesSection wires ${action}`)
    }
    assert.match(ui, /data-bridge-non-deletable/, 'non-deletable custody renders an explicit disclosure')
    assert.match(ui, /bridge\.deletable[\s\S]*?data-request-delete-bridge/, 'deletion trigger is gated by bridge.deletable')
  }
  checkMutations(bridgesSection)
  assert.throws(
    () => checkMutations(`${bridgesSection}\nimport { deleteBridge } from '../api/bridgeCommands.ts'`),
    /must not bypass the held-mutation controller/,
  )

  assert.match(notice, /kind="bridge"/, 'Bridge recovery owns a dedicated shell notice kind')
  assert.equal(
    (shell.match(/<BridgeMutationNotice \/>/g) ?? []).length,
    1,
    'BridgeMutationNotice is mounted exactly once in ShellMutationNotices',
  )
})
