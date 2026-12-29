import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import React, { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { transformWithEsbuild } from 'vite'
import { read, ROOT, stripComments } from '../../tests/helpers/source.ts'

async function loadInlineMarkdownRuntime() {
  const raw = read(join(ROOT, 'src', 'components', 'artifactPreview.tsx'))
  const start = raw.indexOf('const DOC = {')
  const end = raw.indexOf('export interface DocEdit')
  assert.ok(start > 0 && end > start, 'locate DocBlockView and inline Markdown parser slice')
  const harness = `
    import React, { Fragment } from 'react'
    const useArtifactSearchFields = () => ({ props: (field: string) => ({ 'data-artifact-search-field': field }) })
    type Size = 'thumb' | 'compact' | 'full'
    type DocBlock = any
    ${raw.slice(start, end)}
    export { DOC, DocBlockView }
  `
  const transformed = await transformWithEsbuild(harness, 'artifactPreviewInlineHarness.tsx', {
    loader: 'tsx',
    jsx: 'transform',
    format: 'cjs',
  })
  const exportsObj: Record<string, any> = {}
  const moduleObj = { exports: exportsObj }
  const req = (specifier: string) => {
    if (specifier === 'react') return React
    throw new Error(`Unexpected dependency in inline harness: ${specifier}`)
  }
  const loader = new globalThis.Function('exports', 'module', 'require', transformed.code)
  loader(exportsObj, moduleObj, req)
  return moduleObj.exports as {
    INLINE_CODE_CLASS: string
    sanitizeInlineHref: (raw: string) => { href: string; external: boolean } | null
    renderInlineMarkdown: (text: string) => React.ReactNode
    DocBlockView: (props: { block: any; size: 'thumb' | 'compact' | 'full'; index?: number }) => React.ReactElement
  }
}

test('unordered list bullets align to the first-line box without sunken mt-[3px] baseline shift', () => {
  const preview = stripComments(read(join(ROOT, 'src', 'components', 'artifactPreview.tsx')))
  const docBlockSection = preview.slice(preview.indexOf('function DocBlockView'), preview.indexOf('export interface DocEdit'))

  assert.doesNotMatch(docBlockSection, /\bmt-\[3px\]/, 'sunken bullet offset mt-[3px] must not push • onto the text baseline')
  assert.match(preview, /bullet:\s*'h-\[1\.375em\]'/, 'thumb list bullets match leading-snug line height')
  assert.match(preview, /bullet:\s*'h-\[1\.625em\]'/, 'compact and full list bullets match leading-relaxed line height')
  assert.match(docBlockSection, /<li\b[^>]*className=\{`flex items-start \$\{size === 'thumb' \? 'gap-1' : 'gap-2'\}`\}/,
    'multi-line wrapped items keep the bullet anchored to the first line')
  assert.match(docBlockSection, /aria-hidden="true"[^>]*className=\{`inline-flex \$\{t\.bullet\} shrink-0 select-none items-center leading-none text-accent`\}/,
    'bullet glyph centers cleanly inside the first line box')
})

test('renderInlineMarkdown parses inline code, bold, italic, and safe links while blocking XSS schemes', async () => {
  const { INLINE_CODE_CLASS, sanitizeInlineHref, renderInlineMarkdown } = await loadInlineMarkdownRuntime()
  const render = (input: string) => renderToStaticMarkup(createElement(Fragment, null, renderInlineMarkdown(input)))

  assert.equal(INLINE_CODE_CLASS, 'rounded bg-panel-2/70 px-1 py-0.5 font-mono text-[0.9em] text-ink')

  // Plain prose passes through unchanged without extra wrappers
  assert.equal(renderInlineMarkdown('Plain document prose without tokens.'), 'Plain document prose without tokens.')

  // Inline code, bold, italic, bold+italic, and nested spans
  assert.equal(
    render('Week 1 — ship behind the `insights` flag to **5 design-partner** workspaces (*early* cohort).'),
    `Week 1 — ship behind the <code class="${INLINE_CODE_CLASS}">insights</code> flag to <strong class="font-semibold text-ink">5 design-partner</strong> workspaces (<em class="italic">early</em> cohort).`,
  )
  assert.equal(
    render('Use ***critical***, **bold *italic***, *italic **bold***, and **bold with `a * b` inside** safely.'),
    `Use <strong class="font-semibold text-ink"><em class="italic">critical</em></strong>, <strong class="font-semibold text-ink">bold <em class="italic">italic</em></strong>, <em class="italic">italic <strong class="font-semibold text-ink">bold</strong></em>, and <strong class="font-semibold text-ink">bold with <code class="${INLINE_CODE_CLASS}">a * b</code> inside</strong> safely.`,
  )
  // Spaced multiplication asterisks and unclosed delimiters remain literal
  assert.equal(render('2 * 3 * 4 = 24 and `unclosed'), '2 * 3 * 4 = 24 and `unclosed')

  // Safe external and relative links
  assert.deepEqual(sanitizeInlineHref('https://example.com/docs?tab=1'), { href: 'https://example.com/docs?tab=1', external: true })
  assert.deepEqual(sanitizeInlineHref('/artifacts/a1'), { href: '/artifacts/a1', external: false })
  assert.deepEqual(sanitizeInlineHref('#launch-plan'), { href: '#launch-plan', external: false })
  assert.match(
    render('Read [the `v2` spec](https://example.com/spec) or [jump](#filters).'),
    /<a href="https:\/\/example\.com\/spec" target="_blank" rel="noopener noreferrer" class="[^"]+">Read <code class="[^"]+">v2<\/code> spec<\/a>|Read <a href="https:\/\/example\.com\/spec" target="_blank" rel="noopener noreferrer" class="[^"]+">the <code class="[^"]+">v2<\/code> spec<\/a> or <a href="#filters" class="[^"]+">jump<\/a>\./,
  )

  // Dangerous URLs and raw HTML never produce executable anchors or tags
  for (const bad of [
    'javascript:void(1)',
    'JAVASCRIPT:void(1)',
    'data:text/html,<script>void(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.example/phish',
    'https://',
  ]) {
    assert.equal(sanitizeInlineHref(bad), null, bad)
  }
  const xssAttempt = render('[click](javascript:void(1)) and [smuggle](//evil.example/x) <img src=x onerror=void(1)>')
  assert.doesNotMatch(xssAttempt, /<a\b|<img\b|<script\b/i)
  assert.ok(xssAttempt.includes('&lt;img src=x onerror=void(1)&gt;'))

  // Pathological malformed link prefixes complete in linear O(n) time (no ReDoS backtracking)
  const started = performance.now()
  const redos1 = render('[' + '`a'.repeat(500))
  const redos2 = render('[x](' + 'a'.repeat(10_000) + ' trailing')
  assert.ok(performance.now() - started < 100, 'inline link scanner executes in linear time')
  assert.doesNotMatch(redos1 + redos2, /<a\b/i)
})

test('DocBlockView applies inline Markdown across headings, paragraphs, list items, and email callouts while keeping code blocks verbatim', async () => {
  const { DocBlockView, INLINE_CODE_CLASS } = await loadInlineMarkdownRuntime()
  const renderBlock = (block: any, size: 'thumb' | 'compact' | 'full' = 'full') =>
    renderToStaticMarkup(createElement(DocBlockView, { block, size, index: 2 }))

  const headingHtml = renderBlock({ h: 'Rollout for `refreshSession()`' })
  assert.ok(headingHtml.includes(`<code class="${INLINE_CODE_CLASS}">refreshSession()</code>`))

  const paragraphHtml = renderBlock({ p: 'Collapsed **two** paths into `refreshSession()` — see [RFC](https://example.com/rfc).' })
  assert.ok(paragraphHtml.includes('<strong class="font-semibold text-ink">two</strong>'))
  assert.ok(paragraphHtml.includes(`<code class="${INLINE_CODE_CLASS}">refreshSession()</code>`))
  assert.ok(paragraphHtml.includes('href="https://example.com/rfc"'))

  const listHtml = renderBlock({ ul: ['Week 1 — ship behind the `insights` flag', 'Wrap *multi-line* item cleanly'] })
  assert.ok(listHtml.includes('class="inline-flex h-[1.625em] shrink-0 select-none items-center leading-none text-accent"'))
  assert.ok(listHtml.includes(`<code class="${INLINE_CODE_CLASS}">insights</code>`))
  assert.ok(listHtml.includes('<em class="italic">multi-line</em>'))
  assert.ok(!listHtml.includes('mt-[3px]'))

  const emailHtml = renderBlock({ email: { to: '**Workspace** admins', subject: 'Enable `insights` today' } })
  assert.ok(emailHtml.includes('<strong class="font-semibold text-ink">Workspace</strong>'))
  assert.ok(emailHtml.includes(`<code class="${INLINE_CODE_CLASS}">insights</code>`))

  // Code blocks must NEVER strip or parse literal backticks or asterisks
  const codeHtml = renderBlock({ code: ['const md = "**not bold** and `not span`"', 'deploy --flag *'] })
  assert.doesNotMatch(codeHtml, /<strong\b|<em\b|<code\b/)
  assert.ok(codeHtml.includes('**not bold** and `not span`'))
})
