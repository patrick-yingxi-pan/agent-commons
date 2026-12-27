/** Shared Bridge filesystem authority: one fixed logical binding per Bridge,
 *  with grants filtering the view rather than rebinding the physical root. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BridgeCapability } from '../contract/index.ts'

const scope = '~/projects'

function bridge(capabilities: BridgeCapability[], id = 'bridge-local') {
  return { id, capabilities }
}

test('bridgeFs caches its configured root, filters exact file grants, and keeps fixed mapping', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'agent-commons-bridge-fs-'))
  const originalEnv = process.env.CONTEXT_BRIDGE_ROOT
  const firstRoot = join(parent, 'first-root')
  const replacementRoot = join(parent, 'replacement-root')
  mkdirSync(firstRoot)
  mkdirSync(join(firstRoot, 'folder'))
  writeFileSync(join(firstRoot, 'allowed.md'), 'allowed')
  writeFileSync(join(firstRoot, 'sibling.md'), 'sibling')
  writeFileSync(join(firstRoot, 'folder', 'inside.md'), 'inside')
  writeFileSync(join(firstRoot, 'folder', 'sibling.md'), 'folder sibling')
  for (let index = 0; index < 24; index += 1) {
    writeFileSync(join(firstRoot, 'folder', `${String(index).padStart(2, '0')}-private.md`), 'private')
  }
  writeFileSync(join(firstRoot, 'folder', 'zz-listed.md'), 'listed')
  mkdirSync(join(firstRoot, 'single'))
  writeFileSync(join(firstRoot, 'single', 'one.md'), 'one')
  process.env.CONTEXT_BRIDGE_ROOT = firstRoot
  t.after(() => {
    if (originalEnv === undefined) delete process.env.CONTEXT_BRIDGE_ROOT
    else process.env.CONTEXT_BRIDGE_ROOT = originalEnv
    rmSync(parent, { recursive: true, force: true })
  })

  const { bridgeFs } = await import('./bridgeFs.ts')

  const exact = bridge([
    { type: 'fs.read', scopes: [`${scope}/allowed.md`, `${scope}/folder/inside.md`] },
    { type: 'fs.list', scopes: [`${scope}/allowed.md`, `${scope}/folder/inside.md`] },
  ])
  const exactFs = bridgeFs(exact)
  assert.ok(exactFs)
  assert.deepEqual(exactFs.reader.list()!.files.map((entry) => entry.name), ['allowed.md'])
  assert.deepEqual(exactFs.reader.list()!.photos, [])
  assert.deepEqual(exactFs.reader.list()!.folders.map((entry) => [entry.name, entry.fileCount]), [['folder', 1]])
  assert.deepEqual(exactFs.reader.folderContents('folder')?.artifacts.map((entry) => entry.name), ['inside.md'])
  assert.equal(exactFs.reader.readText('allowed.md')?.text, 'allowed')
  assert.deepEqual(exactFs.reader.readSnapshot('allowed.md'), { name: 'allowed.md', text: 'allowed' })
  assert.equal(exactFs.reader.readSnapshot('sibling.md'), undefined)
  assert.equal(exactFs.reader.readText('sibling.md'), undefined)
  assert.equal(exactFs.relativeTarget(`${scope}/folder/inside.md`), 'folder/inside.md')

  const capture = (mapped: NonNullable<ReturnType<typeof bridgeFs>>, snapScope: 'flat' | 'recursive' = 'flat') =>
    mapped.reader.folderSnapshot('folder', undefined, snapScope)
  assert.deepEqual(await capture(exactFs), [
    { name: 'inside.md', sizeBytes: 6, snapshot: { text: 'inside' } },
  ])

  const listedAfterUnlistedCap = bridgeFs(bridge([
    { type: 'fs.list', scopes: [`${scope}/folder/zz-listed.md`] },
    { type: 'fs.read', scopes: [`${scope}/folder/zz-listed.md`] },
  ]))
  assert.ok(listedAfterUnlistedCap)
  assert.deepEqual(await capture(listedAfterUnlistedCap), [
    { name: 'zz-listed.md', sizeBytes: 6, snapshot: { text: 'listed' } },
  ])

  const listOnlyFolder = bridgeFs(bridge([
    { type: 'fs.list', scopes: [`${scope}/folder/inside.md`, `${scope}/folder/sibling.md`] },
  ]))
  assert.ok(listOnlyFolder)
  assert.equal(await capture(listOnlyFolder), undefined)

  const readWithoutList = bridgeFs(bridge([
    { type: 'fs.read', scopes: [`${scope}/folder/inside.md`] },
  ]))
  assert.ok(readWithoutList)
  assert.equal(await capture(readWithoutList), undefined)

  const mixedFolder = bridgeFs(bridge([
    { type: 'fs.list', scopes: [`${scope}/folder/inside.md`] },
    { type: 'fs.read', scopes: [`${scope}/folder/sibling.md`] },
  ]))
  assert.ok(mixedFolder)
  assert.deepEqual(await capture(mixedFolder), [
    { name: 'inside.md', sizeBytes: 6, snapshot: { omitted: 'unreadable' } },
  ])

  const maliciousAccess = {
    canList: () => true,
    canRead: () => true,
  }
  assert.deepEqual(await mixedFolder.reader.folderSnapshot('folder', maliciousAccess), [
    { name: 'inside.md', sizeBytes: 6, snapshot: { omitted: 'unreadable' } },
  ])

  mkdirSync(join(firstRoot, 'folder', 'branch', 'nested'), { recursive: true })
  writeFileSync(join(firstRoot, 'folder', 'branch', 'nested', 'only.md'), 'only')
  mkdirSync(join(firstRoot, 'folder', 'private-branch'))
  writeFileSync(join(firstRoot, 'folder', 'private-branch', 'hidden.md'), 'hidden')
  const narrowNested = bridgeFs(bridge([
    { type: 'fs.list', scopes: [`${scope}/folder/branch/nested/only.md`] },
    { type: 'fs.read', scopes: [`${scope}/folder/branch/nested/only.md`] },
  ]))
  assert.ok(narrowNested)
  assert.deepEqual(await capture(narrowNested, 'recursive'), [
    { name: 'branch/nested/only.md', sizeBytes: 4, snapshot: { text: 'only' } },
  ])

  const asyncTree = join(firstRoot, 'async-tree')
  const asyncNested = join(asyncTree, 'branch', 'nested')
  const asyncTarget = join(asyncNested, 'only.md')
  mkdirSync(asyncNested, { recursive: true })
  mkdirSync(join(asyncTree, 'empty-branch'))
  writeFileSync(asyncTarget, 'only')
  const asyncPath = `${scope}/async-tree`
  const nestedGrant = `${asyncPath}/branch/nested`
  const exactTargetGrant = `${nestedGrant}/only.md`

  const captureAfterNestedRead = async (
    activeBridge: { id: string; capabilities: BridgeCapability[] },
    changedCapability: 'fs.list' | 'fs.read',
    changedScopes: string[],
  ) => {
    const mapped = bridgeFs(activeBridge)
    assert.ok(mapped)
    const originalOpen = fs.openSync
    const originalRead = fs.readSync
    const targetDescriptors = new Set<number>()
    let changed = false
    t.mock.method(fs, 'openSync', (...args: any[]) => {
      const descriptor = originalOpen(...args)
      if (String(args[0]).endsWith('/async-tree/branch/nested/only.md')) targetDescriptors.add(descriptor)
      return descriptor
    })
    t.mock.method(fs, 'readSync', (...args: any[]) => {
      const count = originalRead(...args)
      if (!changed && targetDescriptors.has(args[0]) && count > 0) {
        changed = true
        queueMicrotask(() => {
          activeBridge.capabilities.find((capability) => capability.type === changedCapability)!.scopes = changedScopes
        })
      }
      return count
    })
    syncBuiltinESMExports()
    try {
      const result = await mapped.reader.folderSnapshot('async-tree', undefined, 'recursive')
      assert.equal(changed, true)
      return result
    } finally {
      t.mock.restoreAll()
      syncBuiltinESMExports()
    }
  }

  const asyncReadNarrowing = bridge([
    { type: 'fs.list', scopes: [nestedGrant] },
    { type: 'fs.read', scopes: [exactTargetGrant] },
  ])
  assert.equal(await captureAfterNestedRead(asyncReadNarrowing, 'fs.read', [`${nestedGrant}/other.md`]), undefined)

  const wildcard = bridge([
    { type: 'fs.read', scopes: ['*'] },
    { type: 'fs.list', scopes: ['*'] },
  ])
  const wildcardFs = bridgeFs(wildcard)
  assert.ok(wildcardFs)
  assert.deepEqual(wildcardFs!.reader.list()!.files.map((entry) => entry.name).sort(), ['allowed.md', 'sibling.md'])

  const pendingReplacementCapture = capture(wildcardFs!)
  renameSync(firstRoot, replacementRoot)
  mkdirSync(firstRoot)
  writeFileSync(join(firstRoot, 'allowed.md'), 'replacement must not be adopted')
  assert.equal(await pendingReplacementCapture, undefined)
  assert.equal(bridgeFs(wildcard)!.reader.list(), undefined)
})

test('bridgeFs excludes unknown or prototype-like ids', async () => {
  const { bridgeFs } = await import('./bridgeFs.ts')
  for (const id of ['bridge-unknown', '__proto__', 'toString', 'constructor']) {
    assert.equal(bridgeFs(bridge([{ type: 'fs.read', scopes: ['*'] }], id)), undefined, id)
  }
})
