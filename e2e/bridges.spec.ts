/** Rendered E2E coverage for Two-Layer Bridges (`/bridges` & `/bridges/:id`):
 *   • Layer 1 overview + `BridgeTopologyDiagram` (`Both layers` / `Layer 1` / `Layer 2`)
 *     across desktop (`1280×800`) and narrow mobile (`320×700`) with zero horizontal
 *     overflow and exclusion-free WCAG 2.2 AA compliance.
 *   • Non-deletable co-located Bridge custody (`data-bridge-non-deletable`) vs.
 *     deletable paired Bridges (`Pair bridge` → one-time `br_live_…` reveal →
 *     secret rotation → confirmed removal).
 *   • Live CAS offering provisioning (`Provisioned` ↔ `Provision`) projecting into
 *     Layer-2 `Models` (`/models`) and `Contexts` (`/contexts`) with standing
 *     `via <Bridge>` provenance doors back to `/bridges/:id`. */
import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { assertWcag22Aa } from './accessibility-helpers.ts'
import { ms } from './budget.ts'
import { newUser } from './social-helpers.ts'

test('Two-layer Bridges topology, CAS Layer-2 provisioning, provenance doors, and Responsive/AA', async ({ page }) => {
  test.setTimeout(ms(90_000))

  // Ensure a co-located Bridge is present alongside Ada's seeded VPC Bridge so both
  // non-deletable co-located custody and service/paired Bridges render together.
  const colocatedId = 'bridge-e2e-colocated'
  const reg = await page.request.post('/api/v1/bridges/register', {
    data: {
      id: colocatedId,
      tenantId: 'tenant-acme',
      kind: 'co-located',
      label: 'This Device (E2E)',
      host: '127.0.0.1:8787',
      capabilities: [{ type: 'fs.read', scopes: ['~/projects'] }],
      offerings: [
        {
          offeringId: 'local-fs',
          family: 'filesystem',
          label: 'Local Projects',
          detail: 'Confined project directory',
          deliveryMode: 'snapshot',
          monotonic: true,
          scopes: ['~/projects'],
          descriptor: {
            family: 'filesystem',
            rootLabel: '~/projects',
            writable: false,
          },
        },
      ],
      provisionAll: true,
    },
  })
  expect(reg.ok()).toBe(true)

  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/bridges')

    await expect(page.getByRole('heading', { name: 'Bridges', exact: true })).toBeVisible()
    const diagram = page.locator('[data-bridge-topology]')
    await expect(diagram).toBeVisible()
    await expect(diagram.locator('[data-topology-layer="1"]')).toBeVisible()
    await expect(diagram.locator('[data-topology-layer="2"]')).toBeVisible()
    await expect(diagram.locator('[data-topology-bridge="bridge-vpc-analytics"]')).toBeVisible()

    // Layer view switcher updates visible columns deterministically.
    await diagram.locator('[data-topology-tab="layer1"]').click()
    await expect(diagram.locator('[data-topology-layer="1"]')).toBeVisible()
    await expect(diagram.locator('[data-topology-layer="2"]')).toHaveCount(0)

    await diagram.locator('[data-topology-tab="layer2"]').click()
    await expect(diagram.locator('[data-topology-layer="2"]')).toBeVisible()
    await expect(diagram.locator('[data-topology-layer="1"]')).toHaveCount(0)

    await diagram.locator('[data-topology-tab="both"]').click()
    await expect(diagram.locator('[data-topology-layer="1"]')).toBeVisible()
    await expect(diagram.locator('[data-topology-layer="2"]')).toBeVisible()

    await assertWcag22Aa(page, 'Bridges overview 1280x800')

    // Narrow mobile viewport (320×700): zero horizontal overflow + WCAG 2.2 AA.
    await page.setViewportSize({ width: 320, height: 700 })
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      )
      .toBe(true)
    await assertWcag22Aa(page, 'Bridges overview 320x700')

    // Restore desktop viewport and verify non-deletable built-in co-located Bridge custody.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/bridges/${colocatedId}`)
    await expect(page.getByRole('heading', { name: 'This Device (E2E)', exact: true })).toBeVisible()
    await expect(page.locator('[data-bridge-non-deletable]')).toBeVisible()
    await expect(page.locator('[data-request-delete-bridge]')).toHaveCount(0)
    await expect(page.getByText('root ~/projects')).toBeVisible()
    await expect(page.getByText('CALM read', { exact: true })).toBeVisible()

    // Verify live Layer-2 provisioning toggle and typed offering descriptors on Analytics VPC Bridge (`vpc-vllm` -> Models).
    await page.goto('/bridges/bridge-vpc-analytics')
    await expect(page.getByRole('heading', { name: 'Analytics VPC Bridge', exact: true })).toBeVisible()
    await expect(page.getByText('Anthropic Messages')).toBeVisible()
    await expect(page.getByText('Tools: lookup_service_owner, list_deploy_windows')).toBeVisible()
    const vllmToggle = page.locator('[data-provision-toggle="vpc-vllm"]')
    await expect(vllmToggle).toHaveAttribute('aria-pressed', 'true')

    // Unprovision `vpc-vllm` -> verify it disappears from `/models`, then re-provision!
    await vllmToggle.click()
    await expect(vllmToggle).toHaveAttribute('aria-pressed', 'false')

    await page.goto('/models')
    await expect(page.getByRole('heading', { name: 'Models', exact: true })).toBeVisible()
    await expect(page.getByText('VPC vLLM Cluster', { exact: true })).toHaveCount(0)

    await page.goto('/bridges/bridge-vpc-analytics')
    await page.locator('[data-provision-toggle="vpc-vllm"]').click()
    await expect(page.locator('[data-provision-toggle="vpc-vllm"]')).toHaveAttribute('aria-pressed', 'true')

    // Verify Layer-2 provenance door on `/models` (`via Analytics VPC Bridge`) jumps straight back to `/bridges/bridge-vpc-analytics`.
    await page.goto('/models')
    await expect(page.getByText('VPC vLLM Cluster', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'via Analytics VPC Bridge', exact: true }).first().click()
    await expect(page).toHaveURL(/\/bridges\/bridge-vpc-analytics$/)
    await expect(page.getByRole('heading', { name: 'Analytics VPC Bridge', exact: true })).toBeVisible()

    // Verify Layer-2 provenance door on `/contexts` (`via Analytics VPC Bridge`) jumps straight back to `/bridges/bridge-vpc-analytics`.
    await page.goto('/contexts')
    await expect(page.getByText('Metrics Warehouse Replica', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'via Analytics VPC Bridge', exact: true }).first().click()
    await expect(page).toHaveURL(/\/bridges\/bridge-vpc-analytics$/)
  } finally {
    await page.request.delete(`/api/v1/bridges/${colocatedId}/session`).catch(() => undefined)
  }
})

test('Pair bridge ceremony reveals one-time br_live secret, supports secret rotation, and removes paired Bridge', async ({ page }) => {
  test.setTimeout(ms(60_000))
  const label = `Studio Edge ${randomUUID().slice(0, 6)}`

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/bridges')
  await page.getByRole('button', { name: 'Pair bridge', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Pair a new Bridge', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Bridge name').fill(label)
  await dialog.getByLabel(/Host hint/).fill('studio-mac.local')
  await dialog.getByRole('button', { name: 'Create & reveal command', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  const reveal = page.locator('[data-bridge-secret-reveal="paired"]')
  await expect(reveal).toBeVisible()
  await expect(reveal).toContainText('br_live_')
  await expect(reveal).toContainText('bridge-connector.mjs')

  // Open the newly paired Bridge from the reveal card's standing door.
  await reveal.getByRole('button', { name: `Open ${label}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()

  // Dismiss the initial reveal, then rotate the pairing secret and confirm a fresh rotated secret is revealed.
  await page.getByRole('button', { name: 'I’ve saved it', exact: true }).click()
  await expect(page.locator('[data-bridge-secret-reveal]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Rotate pairing secret', exact: true }).click()
  const rotatedReveal = page.locator('[data-bridge-secret-reveal="rotated"]')
  await expect(rotatedReveal).toBeVisible()
  await expect(rotatedReveal).toContainText('br_live_')

  // Confirm deletion of the paired Bridge returns cleanly to `/bridges` and removes the row.
  await page.locator('[data-request-delete-bridge]').click()
  await page.locator('[data-confirm-delete-bridge]').click()
  await expect(page).toHaveURL(/\/bridges$/)
  await expect(page.getByText(label, { exact: true })).toHaveCount(0)
})

test('Multi-tenant isolation walls Bridges and their Layer-2 projections across browser tenants', async ({ browser }) => {
  test.setTimeout(ms(90_000))
  const ada = await newUser(browser)
  const maya = await newUser(browser, {
    'x-tenant-id': 'tenant-growthworks',
    'x-user-id': 'user-maya',
  })
  const privateLabel = `Acme Private Edge ${randomUUID().slice(0, 6)}`
  const privateModelLabel = `Acme Private Qwen ${randomUUID().slice(0, 6)}`
  let adaBridgeId: string | null = null

  try {
    const created = await ada.page.request.post('/api/v1/bridges', {
      data: {
        label: privateLabel,
        host: 'acme-private.internal',
        offerings: [
          {
            offeringId: 'private-qwen',
            family: 'model',
            label: privateModelLabel,
            detail: '127.0.0.1:11434',
            scopes: ['qwen-coder'],
            monotonic: true,
            deliveryMode: 'live',
            descriptor: {
              family: 'model',
              protocol: 'anthropic-messages',
              modelFamily: 'qwen',
              defaultModelId: 'qwen-coder',
              models: [{ id: 'qwen-coder', label: 'Qwen Coder' }],
            },
          },
        ],
      },
    })
    expect(created.ok()).toBe(true)
    const createdJson = (await created.json()) as { bridge: { id: string } }
    adaBridgeId = createdJson.bridge.id

    const provisioned = await ada.page.request.patch(`/api/v1/bridges/${adaBridgeId}`, {
      data: {
        provisions: [{ offeringId: 'private-qwen', provisioned: true }],
        expectedRevision: 0,
      },
    })
    expect(provisioned.ok()).toBe(true)

    // Ada sees her Bridge on /bridges and its provisioned model on /models.
    await ada.page.setViewportSize({ width: 1280, height: 800 })
    await ada.page.goto('/bridges')
    await expect(ada.page.getByText(privateLabel, { exact: true }).first()).toBeVisible()
    await ada.page.goto('/models')
    await expect(ada.page.getByText(privateModelLabel, { exact: true }).first()).toBeVisible()

    // Foreign tenant Maya sees zero Acme Bridges on /bridges and zero Acme Layer-2 projections on /models or /contexts.
    await maya.page.setViewportSize({ width: 1280, height: 800 })
    await maya.page.goto('/bridges')
    await expect(maya.page.getByRole('heading', { name: 'Bridges', exact: true })).toBeVisible()
    await expect(maya.page.getByText(privateLabel)).toHaveCount(0)
    await expect(maya.page.getByText('Analytics VPC Bridge')).toHaveCount(0)

    await maya.page.goto('/models')
    await expect(maya.page.getByRole('heading', { name: 'Models', exact: true })).toBeVisible()
    await expect(maya.page.getByText(privateModelLabel)).toHaveCount(0)
    await expect(maya.page.getByText('VPC vLLM Cluster')).toHaveCount(0)

    await maya.page.goto('/contexts')
    await expect(maya.page.getByRole('heading', { name: 'Contexts', exact: true })).toBeVisible()
    await expect(maya.page.getByText('Metrics Warehouse Replica')).toHaveCount(0)

    // Deep-linking Maya directly to Ada's Bridge renders the unavailable face with zero metadata leakage.
    await maya.page.goto(`/bridges/${adaBridgeId}`)
    await expect(maya.page.locator('[data-resource-unavailable]')).toBeVisible()
    await expect(maya.page.getByText(privateLabel)).toHaveCount(0)
    await expect(maya.page.getByText('acme-private.internal')).toHaveCount(0)
  } finally {
    if (adaBridgeId) {
      await ada.page.request.delete(`/api/v1/bridges/${adaBridgeId}`, { data: {} }).catch(() => undefined)
    }
    await ada.context.close()
    await maya.context.close()
  }
})

test('Layer-2 Bridge resources attach via conversation Add-context and enforce Agent-binding conflict recovery', async ({ page }) => {
  test.setTimeout(ms(90_000))
  let sessionId: string | null = null
  let agentId: string | null = null

  try {
    // 1. Create an isolated conversation and attach Ada's provisioned Bridge connector via `+ Add context`.
    const sessionRes = await page.request.post('/api/v1/sessions', {
      data: { title: `Bridge Context Walk ${randomUUID().slice(0, 6)}` },
    })
    expect(sessionRes.ok()).toBe(true)
    sessionId = ((await sessionRes.json()) as { id: string }).id

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/s/${sessionId}`)
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled()

    await page.getByRole('button', { name: 'Add context' }).click()
    const picker = page.getByRole('dialog', { name: 'Add context' })
    await expect(picker).toBeVisible()
    await picker.getByRole('button', { name: /^Connector/ }).click()

    const moreBtn = picker.getByRole('button', { name: /More connected/ })
    await expect(moreBtn).toBeVisible()
    await moreBtn.hover()
    const moreFlyout = page.getByRole('dialog', { name: 'More connected' })
    await expect(moreFlyout).toBeVisible()
    await moreFlyout.getByRole('button', { name: /Metrics Warehouse Replica/ }).click()
    await picker.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(picker).toHaveCount(0)
    await expect(page.getByText('Metrics Warehouse Replica').first()).toBeVisible()

    // 2. Bind an Agent to Ada's provisioned Bridge model (`vpc-vllm`) and verify unprovisioning surfaces the 409 conflict hold.
    const bridgeRes = await page.request.get('/api/v1/bridges/bridge-vpc-analytics')
    expect(bridgeRes.ok()).toBe(true)
    const bridgeJson = (await bridgeRes.json()) as {
      provisions: Array<{ offeringId: string; projectedId: string }>
    }
    const vllmProviderId = bridgeJson.provisions.find((p) => p.offeringId === 'vpc-vllm')?.projectedId
    expect(Boolean(vllmProviderId)).toBe(true)

    const promptsRes = await page.request.get('/api/v1/system-prompts')
    expect(promptsRes.ok()).toBe(true)
    const promptsJson = (await promptsRes.json()) as Array<{ id: string }>
    expect(promptsJson.length).toBeGreaterThan(0)

    const agentRes = await page.request.post('/api/v1/agents', {
      data: {
        label: `VPC Bound Agent ${randomUUID().slice(0, 6)}`,
        providerId: vllmProviderId,
        systemPromptId: promptsJson[0]!.id,
        tools: [],
      },
    })
    expect(agentRes.ok(), await agentRes.text()).toBe(true)
    agentId = ((await agentRes.json()) as { id: string }).id

    await page.goto('/bridges/bridge-vpc-analytics')
    await expect(page.getByRole('heading', { name: 'Analytics VPC Bridge', exact: true })).toBeVisible()
    const vllmToggle = page.locator('[data-provision-toggle="vpc-vllm"]')
    await expect(vllmToggle).toHaveAttribute('aria-pressed', 'true')

    await vllmToggle.click()
    const notice = page.locator('[data-revisioned-mutation="bridge"][data-bridge-mutation="failed"]')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText(/still uses? this provisioned model/)

    await notice.getByRole('button', { name: 'Dismiss', exact: true }).click()
    await expect(notice).toHaveCount(0)
    await expect(vllmToggle).toHaveAttribute('aria-pressed', 'true')
  } finally {
    if (agentId) {
      await page.request.delete(`/api/v1/agents/${agentId}`, { data: { expectedRevision: 0 } }).catch(() => undefined)
    }
    if (sessionId) {
      await page.request.delete(`/api/v1/sessions/${sessionId}`, { data: {} }).catch(() => undefined)
    }
  }
})
