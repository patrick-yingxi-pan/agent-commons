/** Source & bundle-boundary locks for the S1–S10 perceptually matched visuals. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'

const source = (...parts: string[]) => stripComments(read(join(ROOT, ...parts)))

test('WorkspaceTopologyVisual stays behind a lazy boundary and cold shell files never import ResourceVisuals', () => {
  const sectionView = source('src', 'components', 'SectionView.tsx')
  const appearanceCard = source('src', 'components', 'AppearanceCard.tsx')
  assert.match(
    sectionView,
    /const DeferredWorkspaceTopologyVisual = lazy\(\(\) => import\('\.\/WorkspaceTopologyVisual\.tsx'\)\)/,
    'the 3-tier topology map loads lazily on /agents rather than widening SectionPane',
  )
  for (const coldFile of ['App.tsx', 'components/Sidebar.tsx', 'components/Composer.tsx', 'components/Message.tsx']) {
    const body = source('src', ...coldFile.split('/'))
    assert.doesNotMatch(
      body,
      /ResourceVisuals|WorkspaceTopologyVisual/,
      `${coldFile} must never pull visual summary modules into the cold initial bundle`,
    )
  }
})

test('S1–S10 visual primitives obey semantic tokens, contract honesty, and shape+color encoding', () => {
  const visuals = source('src', 'components', 'ResourceVisuals.tsx')
  const deferredVisuals = source('src', 'components', 'DeferredResourceVisuals.tsx')
  const topology = source('src', 'components', 'WorkspaceTopologyVisual.tsx')
  const combinedVisuals = `${visuals}\n${deferredVisuals}`

  for (const [name, body] of [
    ['ResourceVisuals.tsx', visuals],
    ['DeferredResourceVisuals.tsx', deferredVisuals],
    ['WorkspaceTopologyVisual.tsx', topology],
  ] as const) {
    assert.doesNotMatch(body, /\bdark:/, `${name} derives dark mode solely from semantic CSS tokens`)
    assert.doesNotMatch(
      body,
      /\b(?:bg|text|border)-(?:emerald|amber|red|slate|zinc|gray|blue|green|indigo|violet)-/,
      `${name} uses semantic palette tokens rather than raw Tailwind colors`,
    )
    assert.doesNotMatch(body, /rounded-(?:2xl|3xl)|\bshadow\b/, `${name} preserves resting Plane-2 ledger geometry`)
  }

  // S5 shape + color distinct glyphs for accessibility (never color-only)
  for (const glyph of ["glyph: '✓'", "glyph: '✗'", "glyph: '■'", "glyph: '–'"]) {
    assert.ok(visuals.includes(glyph), `Routine run outcomes encode distinct shape ${glyph}`)
  }

  // S2 explicit MOCK-9 disclosure on standing pool
  assert.ok(combinedVisuals.includes('standing · dev-sim'), 'standing dispatch is explicitly labeled dev-simulated (MOCK-9)')

  // S8 relay-not-execute honesty (no fabricated framing-cache telemetry)
  assert.ok(visuals.includes('Relay-Not-Execute'), 'session relay visual states the local tool-consent boundary')
  assert.doesNotMatch(combinedVisuals, /cacheHit|framingCache/i, 'session relay visual never fabricates unobserved wire cache hits')
})

test('canonical resource pages mount their perceptually matched S1–S10 visuals', () => {
  const sectionView = source('src', 'components', 'SectionView.tsx')
  const appearanceCard = source('src', 'components', 'AppearanceCard.tsx')
  const agentRequests = source('src', 'components', 'AgentRequestsPageRuntime.tsx')
  const mcpPanel = source('src', 'components', 'McpConnectionPanel.tsx')
  const taskWork = source('src', 'components', 'TaskWorkPage.tsx')
  const partnerOnboarding = source('src', 'components', 'PartnerOnboarding.tsx')
  const artifactPreview = source('src', 'components', 'artifactPreview.tsx')
  const changesPanel = source('src', 'components', 'ChangesPanel.tsx')

  assert.match(sectionView, /<ProjectPulseBand\b/, 'S1 ProjectPulseBand is wired onto ProjectDetail')
  assert.match(sectionView, /<SubGoalLeaseHorizonBar\b/, 'S2 SubGoalLeaseHorizonBar is wired onto CoordinationPanel')
  assert.match(sectionView, /<CoordinationGovernanceStrip\b/, 'S2 CoordinationGovernanceStrip is wired onto CoordinationPanel')
  assert.match(sectionView, /<AuthoritySieveAndBulletCard\b/, 'S3 AuthoritySieveAndBulletCard is wired onto Agent runtime & Commissions')
  assert.match(agentRequests, /<AgentRequestPrivacySwimlane\b/, 'S4 AgentRequestPrivacySwimlane is wired onto RequestDetail')
  assert.match(sectionView, /<RoutineFusedTraceBand\b/, 'S5 RoutineFusedTraceBand is wired onto ScheduledDetail')
  assert.match(sectionView, /<RoutineRowRunGlyphs\b/, 'S5 RoutineRowRunGlyphs is wired onto ScheduledRow')
  assert.match(artifactPreview, /data-provenance-trail/, 'S6 inline provenance trail is wired onto ArtifactDetailPage')
  assert.match(changesPanel, /<ContributionDiffMicroBar\b/, 'S6 ContributionDiffMicroBar is wired onto ChangesPanel')
  assert.match(appearanceCard, /<AuditContingencyMatrix\b/, 'S7 AuditContingencyMatrix is wired onto AuditTab')
  assert.match(sectionView, /<ObservedRateLimitBars\b/, 'S7 ObservedRateLimitBars is wired onto ProviderDetailSections')
  assert.match(sectionView, /<SessionRelaySlotStrip\b/, 'S8 SessionRelaySlotStrip is wired onto Provider surfaces')
  assert.match(mcpPanel, /<McpAdmissionWafer\b/, 'S8 McpAdmissionWafer is wired onto McpConnectionDetail')
  assert.match(sectionView, /<A2aImportEdgeBadge\b/, 'S8 A2aImportEdgeBadge is wired onto AgentPublicPage')
  assert.match(taskWork, /<ConvergentWitnessGate\b/, 'S9 ConvergentWitnessGate is wired onto TaskWorkDetail')
  assert.match(partnerOnboarding, /<PartnerMilestoneHandoffRail\b/, 'S9 PartnerMilestoneHandoffRail is wired onto PartnerOnboardingProgress')
  assert.match(sectionView, /<DeferredWorkspaceTopologyVisual\b/, 'S10 WorkspaceTopologyVisual is wired onto /agents')
  assert.match(sectionView, /<ConnectedResourcesEgoStrip\b/, 'S10 ConnectedResourcesEgoStrip is wired onto detail pages')
  assert.match(mcpPanel, /<ConnectedResourcesEgoStrip\b/, 'S10 ConnectedResourcesEgoStrip is wired onto McpConnectionDetail')
})
