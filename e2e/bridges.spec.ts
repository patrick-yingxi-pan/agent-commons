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

    // Verify live Layer-2 provisioning toggle on Analytics VPC Bridge (`vpc-vllm` -> Models).
    await page.goto('/bridges/bridge-vpc-analytics')
    await expect(page.getByRole('heading', { name: 'Analytics VPC Bridge', exact: true })).toBeVisible()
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
