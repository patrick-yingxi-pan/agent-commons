import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'

const source = (name: string) => stripComments(read(join(ROOT, 'src/components', name)))

test('composer Send button preserves 44px touch target below lg and balances desktop 1-line drafts at lg:h-9', () => {
  const composer = source('Composer.tsx')

  const checkSend = (src: string) => {
    const sendStart = src.indexOf('aria-label="Send message"')
    assert.ok(sendStart > 0)
    const sendButton = src.slice(sendStart, src.indexOf('</button>', sendStart))
    assert.match(sendButton, /\bh-11\b[\s\S]*\bmin-w-11\b/, 'Send button holds 44×44px touch target on mobile/tablet')
    assert.match(sendButton, /\blg:h-9\b[\s\S]*\blg:min-w-9\b/, 'Send button proportions to 36px on desktop')
  }
  checkSend(composer)
  assert.throws(
    () => checkSend(composer.replace('lg:h-9 lg:min-w-9', '')),
    assert.AssertionError,
  )

  const checkChipRemove = (src: string) => {
    const removeStart = src.indexOf('aria-label={`Remove ${only.label} from the conversation`}')
    assert.ok(removeStart > 0)
    const removeButton = src.slice(removeStart, src.indexOf('</button>', removeStart))
    assert.match(removeButton, /\bh-6\s+w-6\b/, 'chip remove hit area is at least 24×24px (WCAG 2.5.8)')
    assert.doesNotMatch(removeButton, /\bh-4\s+w-4\b/, '16×16px touch-inaccessible remove badge stays retired')
    assert.doesNotMatch(removeButton, /\bopacity-0\b/, 'remove control remains discoverable on touch screens')
    assert.match(removeButton, /\[@media\(hover:none\)\]:opacity-100/, 'touch screens render chip remove at full opacity')
    assert.match(removeButton, /focus-visible:opacity-100/, 'keyboard focus renders chip remove at full opacity')
  }
  checkChipRemove(composer)
  assert.throws(
    () => checkChipRemove(composer.replace('h-6 w-6', 'h-4 w-4')),
    assert.AssertionError,
  )
})

test('conversation tool and relation cards sit on Plane-2 bg-surface with recessed bg-panel-2/45 detail drawers', () => {
  const toolCard = source('ToolActivityCard.tsx')
  const relationCard = source('RelationActionCard.tsx')

  for (const [name, src] of [['ToolActivityCard.tsx', toolCard], ['RelationActionCard.tsx', relationCard]] as const) {
    assert.match(src, /rounded-xl border border-line bg-surface shadow-2xs/, `${name} elevates to Plane-2 bg-surface`)
    assert.doesNotMatch(src, /rounded-xl border border-line bg-panel-2\/30/, `${name} no longer sinks into bg-panel-2/30`)
  }
  assert.match(toolCard, /bg-panel-2\/45/, 'ToolActivityCard keeps internal code/result drawers recessed on bg-panel-2/45')
})
