import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { read, stripComments, ROOT } from '../../tests/helpers/source.ts'
import { isAnonymousSharedLinkProjection } from '../../contract/social.ts'

test('share-link redemption gates workspace boot and exposes explicit recovery without projecting the token', () => {
  const app = stripComments(read(join(ROOT, 'src', 'App.tsx')))
  const gate = stripComments(read(join(ROOT, 'src', 'components', 'SharedLinkGate.tsx')))
  const controller = stripComments(read(join(ROOT, 'src', 'controller', 'useSharedLinkRedemption.ts')))
  const screen = stripComments(read(join(ROOT, 'src', 'components', 'AppBootstrapScreen.tsx')))

  assert.match(
    app,
    /<SharedLinkGate[\s\S]*<Workspace instanceAdmin=\{resolvedIdentity\.instanceAdmin === true\}\s*\/>[\s\S]*<\/SharedLinkGate>/,
  )
  assert.doesNotMatch(app, /SHARED_BOOT_TOKEN|sharedBootConsumed/, 'the workspace no longer races a module-scoped token')
  assert.match(gate, /phase === 'pending'[\s\S]*status="shared-loading"/)
  assert.match(gate, /phase === 'retryable'[\s\S]*onRetry=\{redemption\.retry\}[\s\S]*onExit=\{redemption\.dismiss\}/)
  assert.match(controller, /replaceState\(null, '', sharedSubjectPath\(subject\)\)[\s\S]*setPhase\('complete'\)/,
    'the secret-bearing history entry is replaced before the workspace mounts')
  assert.match(controller, /if \(failure === 'unavailable'\) window\.history\.replaceState\(null, '', '\/'\)/)
  assert.doesNotMatch(controller, /interface SharedLinkRedemption[\s\S]{[^}]*token:/,
    'the render projection cannot expose the capability token')
  assert.match(screen, /Opening shared item/)
  assert.match(screen, /Couldn’t open shared item/)
  assert.match(screen, /This share link is no longer available/)
  assert.match(screen, /Go to Agent Commons/)
})

test('share-link redemption binds a verified-session request to its initiating account', () => {
  const app = stripComments(read(join(ROOT, 'src', 'App.tsx')))
  const client = stripComments(read(join(ROOT, 'src', 'api', 'client.ts')))
  const commands = stripComments(read(join(ROOT, 'src', 'api', 'commands.ts')))
  const routes = stripComments(read(join(ROOT, 'server', 'routes', 'index.ts')))
  const redeemStart = routes.indexOf("r.post('/grants/redeem'")
  const redeemEnd = routes.indexOf("r.delete('/grants/:gid'", redeemStart)
  const redeemRoute = routes.slice(redeemStart, redeemEnd)

  assert.match(app, /expectedSessionUserId=\{resolvedIdentity\.via === 'session'/)
  assert.match(client, /'X-Account-Transition-Source': options\.expectedSessionUserId === null \? 'unsigned' : `session:\$\{options\.expectedSessionUserId\}`/)
  assert.match(commands, /redeemShareLink\(token: string, expectedSessionUserId\?: string\)/)
  assert.match(redeemRoute, /accountTransitionSourceMatches\(req, res\)/)
})

test('pre-auth share-link arrival renders AnonymousSharedLinkView with header-only token transport and sign-in handoff', () => {
  const app = stripComments(read(join(ROOT, 'src', 'App.tsx')))
  const anonymousView = stripComments(read(join(ROOT, 'src', 'components', 'AnonymousSharedLinkView.tsx')))
  const previewApi = stripComments(read(join(ROOT, 'src', 'api', 'sharedLinkPreview.ts')))

  assert.match(
    app,
    /if \(gated && !authView && !handoff && sharedAddress\.kind !== 'none'\)[\s\S]*<AnonymousSharedLinkView[\s\S]*address=\{sharedAddress\}[\s\S]*onSignIn=\{\(\) => openAuthScreen\(\{ kind: 'signin' \}\)\}[\s\S]*<AuthScreen/,
    'anonymous share-link arrivals preview before falling through to AuthScreen while preserving URL handoff into SharedLinkGate',
  )
  assert.doesNotMatch(anonymousView, /\bfetch\(/, 'UI components delegate transport to src/api/')
  assert.match(anonymousView, /fetchAnonymousSharedLinkPreview\(address\.token, controller\.signal\)/)
  assert.match(previewApi, /fetch\(`\$\{API_BASE\}\/social\/shared-link`/)
  assert.match(previewApi, /'X-Share-Link-Token': token/)
  assert.doesNotMatch(previewApi, /\/social\/shared-link\?/, 'capability token never rides in a query string')
  assert.match(anonymousView, /new AbortController\(\)[\s\S]*controller\.abort\(\)/, 'unmount aborts an in-flight preview read')
  assert.match(previewApi, /isAnonymousSharedLinkProjection\(payload\)/)
  assert.match(anonymousView, /role="status"/)
  assert.match(anonymousView, /Shared by \{state\.projection\.grantedBy\} · Read-only link preview/)
  assert.match(anonymousView, /Sign in to open in workspace/)

  const narrowBar = app.slice(app.indexOf('function NarrowBar('))
  assert.doesNotMatch(narrowBar, /\bfont-serif\b/, 'NarrowBar chrome wears closed-scale sans-serif, reserving serif for PageHeader titles')
})

test('isAnonymousSharedLinkProjection accepts only strict view-tier preview payloads', () => {
  const valid = {
    subject: { kind: 'project', id: 'p-1' },
    name: 'Release readiness',
    kindLabel: 'Project',
    grantedBy: 'Ada Lovelace',
    grantedAt: 1_700_000_000_000,
    tier: 'view',
    note: 'Read-only check',
    summary: 'Cross-team launch checklist.',
    excerpts: ['Item one', 'Item two'],
  }
  assert.equal(isAnonymousSharedLinkProjection(valid), true)
  assert.equal(isAnonymousSharedLinkProjection({ ...valid, tier: 'co-own' }), false)
  assert.equal(isAnonymousSharedLinkProjection({ ...valid, subject: { kind: 'unknown', id: 'x' } }), false)
  assert.equal(isAnonymousSharedLinkProjection({ ...valid, excerpts: [123] }), false)
})
