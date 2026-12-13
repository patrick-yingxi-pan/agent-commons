/** Offline operator diagnostics. Only managed portable exports are read. In
 * particular, opening a SQLite backend here could create or migrate a store. */
import { snapshotPath } from '../server/persistence/backup.ts'
import { readPortableSnapshot } from '../server/persistence/portable.ts'
import { planTaskPartnerRestore } from '../server/persistence/taskPartnerRestore.ts'
import { partnerHealth } from '../server/taskPartners/health.ts'
import { partnerPreflight } from '../server/taskPartners/preflight.ts'

const usage = [
  'preflight',
  'health <snapshot>',
  'plan-restore <backup> --current <current-export>',
  'plan-restore <backup> --lost-store',
]

function report(args: string[]) {
  const [command, name, mode, current] = args
  if (command === '--help' && args.length === 1) return { ok: true, usage }
  if (command === 'preflight' && args.length === 1) return partnerPreflight(process.env)
  const health = command === 'health' && args.length === 2
  const plan = command === 'plan-restore' && (
    (mode === '--lost-store' && args.length === 3) ||
    (mode === '--current' && args.length === 4 && !current.startsWith('--'))
  )
  if ((!health && !plan) || !name || name.startsWith('--')) return { ok: false, error: 'usage', usage }

  // Do not surface file paths, raw JSON parser excerpts or private record contents.
  let snapshot
  try {
    snapshot = readPortableSnapshot(snapshotPath(name))
    if (health) return partnerHealth(snapshot, Date.now())
  } catch {
    return { ok: false, error: 'invalid_snapshot' }
  }
  let live = null
  if (mode === '--current') {
    try {
      live = readPortableSnapshot(snapshotPath(current))
    } catch {
      return { ok: false, error: 'invalid_current' }
    }
  }
  return planTaskPartnerRestore(snapshot, live)
}

if (import.meta.main) {
  try {
    const result = report(process.argv.slice(2))
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = result.ok ? 0 : 'error' in result ? 2 : 1
  } catch {
    console.log(JSON.stringify({ ok: false, error: 'inspection_failed' }))
    process.exitCode = 2
  }
}
