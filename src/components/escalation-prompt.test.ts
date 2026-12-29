import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'

test('EscalationPrompt guards mount auto-focus against stealing focus from background split panes or active inputs', () => {
  const prompt = stripComments(read(join(ROOT, 'src/components/EscalationPrompt.tsx')))
  const message = stripComments(read(join(ROOT, 'src/components/Message.tsx')))
  const summary = stripComments(read(join(ROOT, 'src/components/ConversationSummary.tsx')))
  const view = stripComments(read(join(ROOT, 'src/components/ConversationView.tsx')))

  for (const [name, src] of [
    ['EscalationPrompt.tsx', prompt],
    ['Message.tsx', message],
    ['ConversationSummary.tsx', summary],
    ['ConversationView.tsx', view],
  ] as const) {
    assert.doesNotMatch(src, /framer-motion/, `${name} eliminates framer-motion`)
  }
  for (const [name, src] of [
    ['EscalationPrompt.tsx', prompt],
    ['Message.tsx', message],
    ['ConversationSummary.tsx', summary],
  ] as const) {
    assert.match(src, /motion-reduce:transition-none/, `${name} disables entrance transitions under prefers-reduced-motion`)
  }

  const checkFocusGuard = (src: string) => {
    assert.match(src, /export function canClaimEscalationFocus\(root: HTMLElement \| null\): boolean/)
    assert.match(src, /root\.closest<HTMLElement>\('\[data-main-pane\]'\)/)
    assert.match(src, /pane && pane\.getAttribute\('data-focused'\) !== 'true'\) return false/,
      'an unfocused split pane cannot steal focus when an escalation arrives')
    assert.match(src, /tag === 'TEXTAREA' \|\| tag === 'INPUT' \|\| tag === 'SELECT' \|\| active\.isContentEditable/,
      'an active composer or input keeps keyboard focus')
    assert.match(src, /if \(denied \|\| !canClaimEscalationFocus\(rootRef\.current\)\) return/,
      'the mount/transition focus effect is gated by canClaimEscalationFocus')
  }
  checkFocusGuard(prompt)
  assert.throws(
    () => checkFocusGuard(prompt.replace('!canClaimEscalationFocus(rootRef.current)', 'false')),
    assert.AssertionError,
  )
})
