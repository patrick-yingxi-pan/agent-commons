import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'

const source = (name: string) => stripComments(read(join(ROOT, 'src/components', name)))

test('SessionTitleBar uses sans-serif chrome typography and aligns to the shared 48px split-pane horizon', () => {
  const titleBar = source('SessionTitleBar.tsx')
  const mainSplit = source('MainSplit.tsx')
  const panelShell = source('PanelShell.tsx')

  const checkTypographyAndHorizon = (bar: string, split: string, panel: string) => {
    const h1Match = bar.match(/<h1\b[^>]*>/u)
    assert.ok(h1Match, 'SessionTitleBar renders an h1 heading')
    assert.doesNotMatch(h1Match[0], /\bfont-serif\b/, 'compact chrome bars reserve display serif for full PageHeader titles')
    assert.match(h1Match[0], /\bfont-semibold\b/, 'session chrome heading uses semibold sans-serif')

    assert.match(bar, /flex min-h-12 shrink-0[\s\S]*?data-session-title-bar/, 'SessionTitleBar uses the 48px horizon')
    assert.doesNotMatch(bar, /min-h-\[52px\]/, 'retired 52px stair-step height stays absent')

    const paneBarStart = split.indexOf('data-pane-bar')
    assert.ok(paneBarStart > 0)
    const paneBarTag = split.slice(paneBarStart, split.indexOf('>', paneBarStart))
    assert.match(paneBarTag, /\bmin-h-12\b/, 'MainSplit section pane chrome aligns to the 48px horizon')
    assert.doesNotMatch(paneBarTag, /\bh-9\b/, 'retired 36px pane-bar stair-step stays absent')

    const panelHeaderStart = panel.indexOf('const header = (')
    assert.ok(panelHeaderStart > 0)
    const panelHeader = panel.slice(panelHeaderStart, panel.indexOf('</span>', panelHeaderStart))
    assert.match(panelHeader, /\bmin-h-12\b/, 'PanelShell header aligns to the 48px horizon')
  }

  checkTypographyAndHorizon(titleBar, mainSplit, panelShell)
  assert.throws(
    () => checkTypographyAndHorizon(titleBar.replace('truncate text-[15px]', 'truncate font-serif text-[15px]'), mainSplit, panelShell),
    assert.AssertionError,
  )
})
