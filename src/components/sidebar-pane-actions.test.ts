import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'

test('PaneActionButtons distinguishes unsplit single-view close tooltips from split-pane close while keeping accessible command parity', () => {
  const sidebar = stripComments(read(join(ROOT, 'src/components/Sidebar.tsx')))

  const checkCloseScope = (src: string) => {
    assert.match(src, /const soloMainView = closeTarget === 'main:'/,
      'root main target identifies an unsplit single workspace view')
    assert.match(src, /const closeTitle = soloMainView \? 'Close current view' : 'Close pane'/,
      'hover tooltip clarifies single-view close vs split-pane close')
    assert.match(src, /const closeScope = soloMainView \? 'view' : 'pane'/)
    assert.equal(
      (src.match(/title=\{closeTitle\}/g) ?? []).length,
      2,
      'both compact toolbar and mini-rail projections use the context-accurate title',
    )
    assert.equal(
      (src.match(/data-close-scope=\{closeScope\}/g) ?? []).length,
      2,
      'both projections stamp close scope',
    )
    assert.equal(
      (src.match(/aria-label="Close pane"/g) ?? []).length,
      2,
      'accessible command name stays unified across rail projections',
    )
  }

  checkCloseScope(sidebar)
  assert.throws(
    () => checkCloseScope(sidebar.replaceAll('title={closeTitle}', 'title="Close pane"')),
    assert.AssertionError,
  )
})
