/** Source & bundle-boundary locks for the S1–S10 perceptually matched visuals. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT, read, stripComments } from '../../tests/helpers/source.ts'

const source = (...parts: string[]) => stripComments(read(join(ROOT, ...parts)))

test('WorkspaceTopologyVisual stays behind a lazy boundary and cold shell files never import ResourceVisuals', () => {
  const sectionView = source('src', 'components', 'SectionView.tsx')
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

test('review-earned locks: pane-scoped jumps, run ordinals, routineAgentSelection parity, domain-search guard, and deferred boundaries', () => {
  const sectionView = source('src', 'components', 'SectionView.tsx')
  const sectionPane = source('src', 'components', 'SectionPane.tsx')
  const visuals = source('src', 'components', 'ResourceVisuals.tsx')
  const deferredVisuals = source('src', 'components', 'DeferredResourceVisuals.tsx')
  const topology = source('src', 'components', 'WorkspaceTopologyVisual.tsx')
  const taskPartners = source('src', 'components', 'TaskPartnersPage.tsx')

  // Split-pane locality + reduced-motion + auto-unfold on ProjectDetail Jump to
  assert.doesNotMatch(
    sectionView,
    /document\s*\.\s*querySelector\(\s*`\[data-resource-section=/,
    'ProjectDetail section jumps never query global document across split panes',
  )
  assert.match(sectionView, /detailSectionsRef\.current\?\.querySelector/, 'ProjectDetail jumps scope to the active pane')
  assert.match(sectionView, /prefers-reduced-motion:\s*reduce/, 'smooth scrolling honors prefers-reduced-motion')

  // Governance terminology parity, 24px WCAG 2.2 AA touch targets, & DeferredLoadBoundary isolation
  const pulseSources = `${deferredVisuals}\n${visuals}`
  assert.match(pulseSources, /\{machineActs\}\s*machine/, 'ProjectPulseBand matches AttentionPanel machine terminology')
  assert.doesNotMatch(pulseSources, /\{machineActs\}\s*automated/, 'ProjectPulseBand avoids conflicting automated label')
  assert.equal(
    (pulseSources.match(/inline-flex min-h-6 items-center \$\{STANDING_DOOR_CLASS\}/g) ?? []).length,
    3,
    'ProjectPulseBand Jump to doors enforce 24px WCAG 2.2 AA touch-target minimums at 320x700',
  )
  assert.match(deferredVisuals, /<DeferredLoadBoundary\b/, 'deferred visual wrappers isolate async chunk load errors')

  // RoutineFusedTraceBand run-ID selection stability & full-history ordinals
  assert.match(visuals, /selectedRunId/, 'RoutineFusedTraceBand tracks selection by run id across navigation and Run now')
  assert.doesNotMatch(visuals, /selectedIdx/, 'RoutineFusedTraceBand avoids stale array-index selection')
  assert.match(visuals, /#\{task\.runs\.length - idx\}/, 'RoutineFusedTraceBand numbers runs against total recorded history')

  // WorkspaceTopologyVisual & ego strips share routineAgentSelection without fabricated edges
  assert.match(topology, /routineAgentSelection\(agents,\s*s\.agentId\)\.agentId/, 'topology routines use canonical routineAgentSelection')
  assert.doesNotMatch(topology, /\?\?\s*t1\[0\]/, 'topology never fabricates fallback edges to t1[0]')
  assert.doesNotMatch(topology, /pComms\.length === 0 && t1\[0\]/, 'uncommissioned projects never draw fake capability edges')
  assert.match(topology, /var\(--color-ink-faint\)/, 'resting topology Bezier strokes maintain legibility in dark mode')

  // PartnerDirectory exact-domain mode never fires partial keystroke 400 queries
  assert.match(
    taskPartners,
    /if \(mode === 'name' \|\| trimmed === ''\)/,
    'PartnerDirectory live-queries on keystroke only in organization-name mode or on clear',
  )

  // Messages -> Cross-agent requests direct subview door & self-recipient guard
  assert.match(sectionPane, /sub:\s*'requests'/, 'SectionPane routes Open cross-agent requests directly to /agents/requests')
  assert.match(sectionView, /Open cross-agent requests/, 'MessagesSection names the exact cross-agent requests destination')
  assert.match(sectionView, /new Set\(\[myNameLower,\s*'personal',\s*'built in'\]\)/, 'MessagesSection excludes self and synthetic namespaces from suggested DM recipients')

  // ContributorRow keeps MCP approval private while exposing read-only authority sieve to shared viewers
  assert.match(
    sectionView,
    /commission\.mine !== true && \(reach !== undefined \|\| ownAgent !== undefined\)/,
    'read-only authority sieve remains inspectable when commission.mine is not true',
  )
})

test('data-model conformance locks: UILIB-D2 topology resolution, upstream Bridge ego wiring, split-pane keyboard focus, and fork/visitor attribution', () => {
  const topology = source('src', 'components', 'WorkspaceTopologyVisual.tsx')
  const sectionView = source('src', 'components', 'SectionView.tsx')
  const mainSplit = source('src', 'components', 'MainSplit.tsx')
  const titleBar = source('src', 'components', 'SessionTitleBar.tsx')
  const message = source('src', 'components', 'Message.tsx')
  const bridgesSection = source('src', 'components', 'BridgesSection.tsx')

  const checkTopologyConformance = (topo: string) => {
    assert.match(topo, /resolveSavedContext\(savedContexts,\s*pc\.label,\s*pc\.source\?\.id\)/, 'topology resolves project contexts through canonical UILIB-D2')
    assert.doesNotMatch(topo, /wiredViaMcp/, 'topology never fabricates MCP capability edges from built-in Agent.tools')
    assert.match(topo, /intersectAuthority\(agentRow\?\.authority \?\? \{\},\s*c\.authority \?\? \{\}\)/, 'commissioned context edges respect D8/D12 authority attenuation')
    assert.match(topo, /useBridges\(\)/, 'topology surfaces Layer-1 Bridges')
  }
  checkTopologyConformance(topology)
  assert.throws(
    () => checkTopologyConformance(`${topology}\nconst wiredViaMcp = true`),
    /never fabricates MCP capability edges/,
  )

  // ProviderDetailPage and ContextDetail both wire upstream Layer-1 Bridge provenance into ConnectedResourcesEgoStrip,
  // and AdminAuditPanel wires AuditContingencyMatrix.
  assert.match(sectionView, /upstreamLabel=\{provider\.bridge \? 'Provisioned by' : undefined\}/, 'ProviderDetailPage wires upstream Bridge into ConnectedResourcesEgoStrip')
  assert.match(sectionView, /ctx\.bridge \? 'Provisioned by' : 'Depends on'/, 'ContextDetail wires upstream Bridge into ConnectedResourcesEgoStrip')
  assert.match(sectionView, /function AdminAuditPanel[\s\S]*?<AuditContingencyMatrix\b/, 'AdminAuditPanel mounts interactive AuditContingencyMatrix')

  // BridgesSection projects typed offering descriptors, host capability boundaries, recency, and effect status receipts.
  for (const symbol of ['bridgeOfferingDescriptorChips', 'bridgeCapabilitySummary', 'bridgeEffectStatusVisual', 'bridgeRecencyLabel']) {
    assert.match(bridgesSection, new RegExp(`\\b${symbol}\\(`), `BridgesSection renders ${symbol}`)
  }

  // MainSplit synchronizes keyboard focus across panes, resolves dynamic breadcrumbs, and uses shared button tokens.
  const checkMainSplit = (split: string) => {
    assert.match(split, /onPointerDownCapture=\{\(\) => onFocusPane\(path\)\}[\s\S]*?onFocusCapture=\{\(\) => onFocusPane\(path\)\}/, 'MainSplit synchronizes pointer and keyboard focus')
    assert.match(split, /resolveSectionPaneTitle\(/, 'MainSplit resolves context-aware split-pane breadcrumbs')
    assert.doesNotMatch(split, /\bbg-raised\b|\bhover:bg-hover\b/, 'MainSplit uses defined theme tokens')
  }
  checkMainSplit(mainSplit)
  assert.throws(() => checkMainSplit(mainSplit + ' bg-raised'), /defined theme tokens/)

  // SessionTitleBar surfaces Session.forkedFrom lineage, and Message labels non-owned user turns honestly.
  assert.match(titleBar, /data-fork-lineage-door[\s\S]*?Branched from/, 'SessionTitleBar surfaces forked conversation lineage')
  assert.match(message, /\{own \? 'You' : 'Author'\}/, 'Message distinguishes owner vs shared-visitor user turn attribution')
})

test('Wave 1F polish locks: Atelier Customize craft, embedded duet topology, @container Bezier geometry, quiet zero-states, WCAG ARIA, and dark-mode IdentityMark', () => {
  const appearance = source('src', 'components', 'AppearanceCard.tsx')
  const bridgesSection = source('src', 'components', 'BridgesSection.tsx')
  const bridgeDiagram = source('src', 'components', 'BridgeTopologyDiagram.tsx')
  const workspaceTopology = source('src', 'components', 'WorkspaceTopologyVisual.tsx')
  const visuals = source('src', 'components', 'ResourceVisuals.tsx')
  const deferredVisuals = source('src', 'components', 'DeferredResourceVisuals.tsx')
  const publicFace = source('src', 'components', 'PublicFace.tsx')

  // 1. AppearanceCard: 2-line Atelier blurbs, non-duplicated Atelier active row, and Plane-2 SubTabs track contrast
  const checkAppearance = (src: string) => {
    assert.match(
      src,
      /line-clamp-2 text-\[11px\] leading-snug text-ink-faint">\{option\.blurb\}/,
      'Atelier cards render 2-line luxury material descriptions without single-line mid-word truncation',
    )
    assert.doesNotMatch(
      src,
      /truncate[^>]*>\{option\.blurb\}/,
      'Atelier card descriptions must not use single-line truncate',
    )
    assert.match(
      src,
      /preset\.family === 'atelier'[\s\S]*?Classic &amp; Vivid archive/,
      'Atelier selection avoids echoing the active preset title and blurb twice',
    )
    assert.match(
      src,
      /function SubTabs[\s\S]*?rounded-lg border border-line bg-panel-2\/70 p-1/,
      'SubTabs seats its segmented track on bg-panel-2/70 so active bg-surface pills have crisp contrast',
    )
  }
  checkAppearance(appearance)
  assert.throws(
    () => checkAppearance(appearance.replace('line-clamp-2 text-[11px] leading-snug text-ink-faint">{option.blurb}', 'truncate text-[11px]">{option.blurb}')),
    /2-line luxury material descriptions/,
  )

  // 2. BridgesSection & BridgeTopologyDiagram: embedded FoldSection variant, Bindery duet tokens, and sr-only relationship list
  const checkBridgeTopology = (sectionSrc: string, diagramSrc: string) => {
    assert.match(
      sectionSrc,
      /<FoldSection[\s\S]*?title="Bridge fan-out"[\s\S]*?<BridgeTopologyDiagram[^>]*\bembedded\b/,
      'Bridge detail FoldSection mounts the embedded frameless BridgeTopologyDiagram variant',
    )
    assert.match(diagramSrc, /var\(--color-co\)/, 'Layer-1 machine runtime signal wears --color-co')
    assert.match(diagramSrc, /var\(--color-accent\)/, 'Layer-2 human-provisioned commitment wears --color-accent')
    assert.match(diagramSrc, /aria-describedby=\{summaryId\}[\s\S]*?className="sr-only"/, 'BridgeTopologyDiagram exposes an sr-only topology summary')
  }
  checkBridgeTopology(bridgesSection, bridgeDiagram)
  assert.throws(
    () => checkBridgeTopology(bridgesSection.replace(/\bembedded\b/g, ''), bridgeDiagram),
    /embedded frameless BridgeTopologyDiagram/,
  )

  // 3. WorkspaceTopologyVisual: @container root, @md responsive switch, widened Bezier gutters, +N more matrix overflow, and sr-only edge summary
  const checkWorkspaceTopology = (topoSrc: string) => {
    assert.match(
      topoSrc,
      /data-workspace-topology[\s\S]*?className="@container\b/,
      'WorkspaceTopologyVisual roots its own @container for split-pane responsiveness',
    )
    assert.match(
      topoSrc,
      /@md:grid-cols-3 @md:gap-x-9 @xl:gap-x-12/,
      'WorkspaceTopologyVisual switches at @md and widens horizontal Bezier gutters',
    )
    assert.match(topoSrc, /data-workspace-topology-summary/, 'WorkspaceTopologyVisual provides an sr-only edge summary')
    assert.match(topoSrc, /data-matrix-overflow-agents/, 'Commission Matrix surfaces +N more agent overflow instead of silently truncating')
  }
  checkWorkspaceTopology(workspaceTopology)
  assert.throws(
    () => checkWorkspaceTopology(workspaceTopology.replace('@md:gap-x-9 @xl:gap-x-12', '@xl:gap-5')),
    /widens horizontal Bezier gutters/,
  )

  // 4. Quiet zero-states & WCAG 2.2 AA ARIA roles/labels
  const checkVisualsAndAria = (visSrc: string, defSrc: string) => {
    assert.match(defSrc, /data-project-pulse="quiet"/, 'ProjectPulseBand collapses zero-activity projects into a single-line quiet status strip')
    assert.match(visSrc, /if \(!centerLabel \|\| !hasConnections\) return null/, 'ConnectedResourcesEgoStrip collapses when 0 resources are connected')
    assert.match(visSrc, /if \(total === 0\) return null[\s\S]*?data-mcp-admission-visual="quiet"/, 'McpAdmissionWafer collapses on 0 discovered tools and quiets on 0 admitted tools')
    assert.match(
      visSrc,
      /<div\s+role="img"\s+aria-label=\{`Sub-goal lease/,
      'SubGoalLeaseHorizonBar pairs aria-label with valid role="img"',
    )
    assert.match(
      visSrc,
      /<span\s+data-routine-run-glyphs\s+role="img"\s+aria-label=/,
      'RoutineRowRunGlyphs pairs aria-label with valid role="img"',
    )
    assert.match(
      visSrc,
      /aria-label=\{`\$\{channelLabel\} — \$\{o\.label\}: \$\{count\}/,
      'AuditContingencyMatrix cell filter buttons announce channel, outcome, and count',
    )
  }
  checkVisualsAndAria(visuals, deferredVisuals)
  assert.throws(
    () => checkVisualsAndAria(visuals.replace('role="img"', ''), deferredVisuals),
    /SubGoalLeaseHorizonBar pairs aria-label with valid role="img"/,
  )

  // 5. Dark-mode-adaptive IdentityMark contrast >= 4.5:1 across all 360 hues in both Light and Dark modes
  const match = publicFace.match(
    /backgroundColor:\s*`light-dark\(hsl\(\$\{hue\}\s+(\d+)%\s+(\d+)%\),\s*hsl\(\$\{hue\}\s+(\d+)%\s+(\d+)%\)\)`[\s\S]*?color:\s*`light-dark\(hsl\(\$\{hue\}\s+(\d+)%\s+(\d+)%\),\s*hsl\(\$\{hue\}\s+(\d+)%\s+(\d+)%\)\)`/,
  )
  assert.ok(match, 'IdentityMark uses CSS light-dark() HSL ramps for Light and Dark modes')
  const [, lBgS, lBgL, dBgS, dBgL, lFgS, lFgL, dFgS, dFgL] = match.map(Number)
  const hslLum = (h: number, sPct: number, lPct: number) => {
    const s = sPct / 100
    const l = lPct / 100
    const k = (n: number) => (n + h / 30) % 12
    const a = s * Math.min(l, 1 - l)
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
    const [r, g, b] = [f(0), f(8), f(4)].map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const cr = (l1: number, l2: number) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  for (let hue = 0; hue < 360; hue += 1) {
    const lightContrast = cr(hslLum(hue, lBgS!, lBgL!), hslLum(hue, lFgS!, lFgL!))
    const darkContrast = cr(hslLum(hue, dBgS!, dBgL!), hslLum(hue, dFgS!, dFgL!))
    assert.ok(lightContrast >= 4.5, `IdentityMark light contrast at hue ${hue} clears 4.5:1 (got ${lightContrast.toFixed(2)})`)
    assert.ok(darkContrast >= 4.5, `IdentityMark dark contrast at hue ${hue} clears 4.5:1 (got ${darkContrast.toFixed(2)})`)
  }
})
