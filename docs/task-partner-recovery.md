# Restoring a deployment that coordinates task partners

An accepted partner key can authorize work. A task journal can represent a debit, an outstanding reservation or a completed transfer. Restoring an older local record cannot undo one of those external effects. The portable restore entry point checks the current backend before writing a replacement. Ordinary workspaces with no partner records keep the existing backup procedure.

## Preview the partner decision offline

Place protected copies of the managed exports in `SNAPSHOT_DIR` on the operator machine. Supply their names without the JSON extension. Use a fresh current export from the stopped deployment when that store is readable.

```bash
npm run --silent partners:ops -- plan-restore candidate --current current-export
```

Only after establishing that the authoritative store is lost, use the following form. It assumes a protected partner deployment even if the backup predates the first enrollment.

```bash
npm run --silent partners:ops -- plan-restore candidate --lost-store
```

| Decision | Operator action |
| --- | --- |
| `ordinary` | Neither export has partner activity. Follow normal backup procedures. |
| `identical` | Both complete fingerprints and the protected journals match. Recheck the current store at restore time. |
| `conflict` | Stop. Preserve the live journal. Even an offline signature cannot override a mismatch. |
| `authorization_required` | The partner journal matches but the surrounding workspace differs. Reconcile permissions and obtain independent authorization. |
| `disaster_recovery` | There is no current partner journal to compare against. Reconcile independently, review the projected quarantine counts, then follow the procedure below. |

The first two decisions exit with code `0`. Findings requiring intervention exit with `1`. A missing or invalid export exits with `2` and never selects lost-store mode. The preview prints `snapshotDigest` and `liveDigest` for the migrated states. Only explicit loss sets `liveDigest` to JSON `null`. Quarantine counts include affected worker tokens, previously verified domain records, active partners, selection pins, handoffs, commands and obligations.

The preview uses no signing key, consumes no approval and writes nothing. It addresses the partner check only. Actual restore checks the live backend again, validates any required authorization and runs the other workspace safeguards.

## With a readable live store

Stop all writers and keep a separate copy of the live database and its accompanying files. A restore may reuse the exact current state. If the incoming partner registry or work journal differs, the restore refuses it, including when someone has signed the older backup. Preserve the current ledger and reconcile differences with the original issuer or custodian. When just the surrounding workspace differs, a restore still needs the authorization below because account records, permissions and Project membership govern access to the ledger.

## After loss of the authoritative store

1. Isolate the site from partner workers and stop every service that can write its database. Recover the latest protected backup and independently retained issuer, site-credit and counterparty journals. Establish which operations occurred after the backup, including uncertain model charges, credit grants, award decisions and custody transfers. Reconcile every such operation against its original command and effect reference. An unresolved gap in the source records prevents a safe restore. Keep the reconciliation record outside the portable file.
2. Use the preview fingerprints from the independent operator machine. The shared `partnerRestoreDigest` function computes lowercase SHA-256 over UTF-8 JSON with object keys sorted recursively and array order preserved. The operator provisions the deployment's pinned offline Ed25519 public JWK in `TASK_PARTNER_RESTORE_PUBLIC_KEY`. An archive cannot supply its own authority.
3. Use the offline recovery key to sign a compact JWS. Its protected header contains exactly `alg=Ed25519`, `typ=partner-restore+jwt` and the pinned `kid`. Set `iss` to `deployment-operator`, `aud` to the deployment's exact canonical `TASK_PARTNER_WEB_ORIGIN`, and `iat` and `exp` to integer epoch seconds with a maximum five-minute lifetime. Include a unique `jti`, the full `snapshotDigest`, the expected `liveDigest` and a `reconciliationRef` identifying the independent review. Set `TASK_PARTNER_RESTORE_AUTHORIZATION` in the restore process environment through the operator's secret-management system. Keep the private key outside the application and backup.
4. Run the repository's managed restore against the stopped deployment. After loss of the live journal, the restore clears worker tokens and stored user selection pins, withdraws unconsumed handoffs, marks pending external commands uncertain, and retains or creates the associated recovery obligations. Active organizations enter suspension and need fresh proof of their domains. The site credit ledger retains its reconciled entries. Remove the short-lived authorization from the environment.
5. Compare the restored obligations with the independent reconciliation record before allowing new work. Resume eligible organizations through the normal operator review after fresh DNS verification. Look up uncertain effects under their original command IDs. The independent custodian recovery key and two-operator evidence procedure apply to settlement. A genuine backup and an approved restore do not establish that a specific transfer occurred.

Keep `TASK_PARTNER_WEB_ORIGIN` and the public restore trust configuration with the deployment, outside portable storage. A site with an unreadable database uses these to recognize the protected deployment even if someone presents a backup from before its first partner. A site unable to establish its last externally reconciled credit balance or custody checkpoint must recover those records before it can accept new financial work.
