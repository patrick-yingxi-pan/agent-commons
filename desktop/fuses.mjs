import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import {
  FuseState,
  FuseV1Options,
  FuseVersion,
  flipFuses,
  getCurrentFuseWire,
} from '@electron/fuses'
import { DESKTOP_PRODUCT_NAME } from './packager.config.mjs'

export function packagedElectronTarget({
  buildPath,
  platform,
  productName = DESKTOP_PRODUCT_NAME,
} = {}) {
  if (typeof buildPath !== 'string' || !isAbsolute(buildPath)) {
    throw new Error('The packaged Electron build path must be absolute.')
  }
  if (platform === 'darwin' || platform === 'mas') {
    return join(buildPath, `${productName}.app`)
  }
  if (platform === 'win32') {
    return join(buildPath, `${productName}.exe`)
  }
  return join(buildPath, productName)
}

/** Canonical Electron v1 fuse posture for Agent Commons desktop builds.
 *  - `RunAsNode`, `EnableNodeOptionsEnvironmentVariable`, and
 *    `GrantFileProtocolExtraPrivileges` are disabled in every build.
 *  - `EnableCookieEncryption`, `OnlyLoadAppFromAsar`, and
 *    `EnableEmbeddedAsarIntegrityValidation` are enabled in every build.
 *  - `EnableNodeCliInspectArguments` is disabled on signed release candidates
 *    (`release: true`) and retained only on unsigned local smoke artifacts so
 *    Playwright `_electron.launch` and startup-restore inspector harnesses run.
 */
export function desktopFuseConfig({ release = false } = {}) {
  return {
    version: FuseVersion.V1,
    // Never run `codesign --deep` across the outer `.app`, which would replace
    // the custom ad-hoc broker CDHash inside `Contents/Helpers/Agent Commons PDF OCR.app`.
    resetAdHocDarwinSignature: false,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: !release,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  }
}

export async function verifyPackagedDesktopFuses({ targetPath, release = false } = {}) {
  if (typeof targetPath !== 'string' || !isAbsolute(targetPath)) {
    throw new Error('The packaged Electron target path must be absolute.')
  }
  const expected = desktopFuseConfig({ release })
  const wire = await getCurrentFuseWire(targetPath)
  const checks = [
    [FuseV1Options.RunAsNode, 'RunAsNode'],
    [FuseV1Options.EnableCookieEncryption, 'EnableCookieEncryption'],
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable, 'EnableNodeOptionsEnvironmentVariable'],
    [FuseV1Options.EnableNodeCliInspectArguments, 'EnableNodeCliInspectArguments'],
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, 'EnableEmbeddedAsarIntegrityValidation'],
    [FuseV1Options.OnlyLoadAppFromAsar, 'OnlyLoadAppFromAsar'],
    [FuseV1Options.GrantFileProtocolExtraPrivileges, 'GrantFileProtocolExtraPrivileges'],
  ]
  for (const [option, label] of checks) {
    const expectedState = expected[option] ? FuseState.ENABLE : FuseState.DISABLE
    if (wire[option] !== expectedState) {
      throw new Error(`Packaged Electron fuse ${label} did not match expected state (${wire[option]} !== ${expectedState}).`)
    }
  }
  return wire
}

export async function applyDesktopFusesAfterCopyExtraResources({
  buildPath,
  platform,
  release = false,
} = {}) {
  const targetPath = packagedElectronTarget({ buildPath, platform })
  if (!existsSync(targetPath)) {
    throw new Error(`Packaged Electron target is missing before fuse hardening: ${targetPath}`)
  }
  await flipFuses(targetPath, desktopFuseConfig({ release }))
  if (platform === 'darwin' && !release) {
    const frameworkPath = join(targetPath, 'Contents', 'Frameworks', 'Electron Framework.framework')
    if (existsSync(frameworkPath)) {
      const signed = spawnSync('/usr/bin/codesign', [
        '--sign',
        '-',
        '--force',
        '--deep',
        '--preserve-metadata=entitlements,requirements,flags,runtime',
        frameworkPath,
      ])
      if (signed.error || signed.status !== 0) {
        const detail = signed.error?.message ?? signed.stderr?.toString()?.trim() ?? signed.status
        throw new Error(`Failed to refresh ad-hoc signature on Electron Framework: ${detail}`)
      }
    }
  }
  await verifyPackagedDesktopFuses({ targetPath, release })
  return targetPath
}
