import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'
import { isClippedVertically } from '../lib/focusContext.ts'
const source = (name: string) => stripComments(read(join(ROOT, `src/components/${name}.tsx`)))

test('every saved conversation Find shares a deferred pane-scoped exact-turn door', () => {
  const pane = source('ConversationPane')
  assert.match(pane, /onFind=\{!isDraft && row/)
  assert.match(pane, /tool\?\.sessionId === sessionId && tool\.kind === 'search' && <DeferredConversationSearch key=\{sessionId\}/)
  assert.match(pane, /onSelect=\{\(messageId\) => nav\.onFocusHere\(\{ messageId \}\)\}/)
  const deferred = source('DeferredConversationSearch')
  assert.match(deferred, /lazy\(\(\) => import\('\.\/ConversationSearch\.tsx'\)/)
  assert.match(deferred, /<DeferredConversationFeature feature="search" onClose=\{props\.onClose\}/)
  const boundary = source('DeferredConversationFeature')
  assert.match(boundary, /getDerivedStateFromError/)
  assert.match(boundary, /Copy any unsent text before reloading/)
  assert.match(boundary, /Loading conversation \$\{feature\}…/)
  const view = source('ConversationView')
  assert.match(view, /conversationFocusState\(focusedTurn, live\.messages, history, \{ reconciled, error: initialReadError \}\)/)
  assert.match(view, /Retry finding message/)
  assert.match(view, /Cancel finding/)
  assert.match(view, /This message is no longer in the current conversation/)
  assert.match(view, /Couldn’t load this conversation yet\./)
  assert.match(view, /Retry loading conversation/)
  assert.match(view, /label: 'Dismiss', onClick: pendingFocus\.consume/)
  const conversationPane = source('ConversationPane')
  assert.match(conversationPane, /reconciled=\{conv\.reconciled\}/)
  assert.match(conversationPane, /initialReadError=\{conv\.initialReadError\}/)
  assert.match(conversationPane, /onRetryInitialRead=\{conv\.retryInitialRead\}/)
  const summary = source('ConversationSummary')
  assert.match(summary, /useFocusFlash\(pending\?\.messageId === message\.id, rowRef, \(\) => setExpanded\(true\)\)/)
  assert.match(summary, /data-turn=\{message\.id\}/)
})

test('Find uses one bounded keyboard-accessible dialog and refuses stale answers', () => {
  const search = source('ConversationSearch')
  for (const name of ['BOUNDED_DIALOG_LAYER_CLASS', 'BOUNDED_DIALOG_PANEL_CLASS', 'BOUNDED_DIALOG_BODY_CLASS', 'DIALOG_SURFACE_CLASS', 'useBoundedDialog', 'useFocusTrap']) assert.ok(search.includes(name), name)
  assert.match(search, /conversationSearchMatches\(server\.data, needle, offset\)/)
  assert.match(search, /const hits = settled \? server\.data!\.hits : \[\]/)
  assert.match(search, /event\.nativeEvent\.isComposing/)
  assert.match(search, /data-conversation-search-result=\{hit\.messageId\}/)
  assert.match(search, /scrollIntoView\(\{ block: 'nearest' \}\)/)
  assert.match(search, /role="dialog" aria-modal="true" aria-label="Find in conversation"/)
})

test('focus scroll detects targets clipped behind title bars or composers, and title-bar pane controls keep static names', () => {
  const scrollBounds = { top: 52, bottom: 590 }
  assert.equal(isClippedVertically({ top: -20, bottom: 30 }, scrollBounds), true, 'hidden behind title bar')
  assert.equal(isClippedVertically({ top: 590, bottom: 640 }, scrollBounds), true, 'hidden behind composer')
  assert.equal(isClippedVertically({ top: 10, bottom: 700 }, scrollBounds), false, 'tall visible row stays put')
  assert.equal(isClippedVertically({ top: 120, bottom: 180 }, scrollBounds), false, 'centered row stays put')

  const focusSrc = stripComments(read(join(ROOT, 'src/lib/focusContext.ts')))
  assert.match(focusSrc, /isClippedVertically\(r, visibleVerticalBounds\(el\)\)/)

  const titleBar = source('SessionTitleBar')
  assert.match(titleBar, /aria-label="Split conversation right"/)
  assert.match(titleBar, /aria-label="Close conversation pane"/)
  assert.doesNotMatch(titleBar, /aria-label=\{`(?:Split|Close) \$\{session\.title\}/)
})
