/** ── Bridge daemon setup manual (`GET /api/v1/bridge-connector/setup`) ────────
 *  Public markdown setup guide explaining how a paired Bridge daemon connects
 *  an external machine or private VPC environment over an outbound long-poll
 *  and advertises offerings for Layer-2 workspace provisioning. */

export function shSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export function renderBridgeConnectorSetup(apiBase: string): string {
  const origin = apiBase.replace(/\/api\/v1\/?$/, '')
  return `# Pairing an Agent Commons Bridge

A **Bridge** is a foundational Layer-1 edge connector that links a machine or private network environment to your Agent Commons workspace over an **outbound** HTTPS long-poll — without opening inbound firewall ports or uploading raw credentials to the web tier.

## 1. Download and run the self-contained Bridge daemon

Requires **Node.js 18+** (zero external npm packages):

\`\`\`bash
curl -fsSL ${shSingleQuote(`${apiBase}/bridge-connector`)} -o bridge-connector.mjs
BRIDGE_URL=${shSingleQuote(origin)} BRIDGE_SECRET='br_live_...' node bridge-connector.mjs --root . --label "$(hostname)"
\`\`\`

### Non-negotiable edge security rules

1. **Startup latch**: \`BRIDGE_URL\`, \`BRIDGE_SECRET\`, and \`--root\` bind once at process boot. All \`fs.list\` and \`fs.read\` operations are confined strictly within \`realpathSync(--root)\`.
2. **Least-privilege provisioning**: Advertised offerings start **unprovisioned**. Open **Configure → Bridges** in Agent Commons to toggle individual offerings into **Models**, **Contexts**, or **File pickers**.
3. **Instant revocation**: Rotating the Bridge secret or deleting the Bridge invalidates the active \`br_live_…\` bearer immediately; the daemon exits cleanly on \`403\`.

## 2. Direct HTTPS protocol (for custom VPC service bridges)

Any service capable of HTTPS requests can speak the two-endpoint rendezvous protocol directly using \`Authorization: Bearer <BRIDGE_SECRET>\`:

- **Poll & advertise**: \`POST ${apiBase}/bridges/poll\` with \`{ "host": "vpc-eu-west", "offerings": [...], "waitMs": 15000 }\`. Returns \`{ "status": "idle", "bridgeId": "..." }\` or \`{ "status": "command", "bridgeId": "...", "command": { "commandId": "...", "capability": "...", "target": "..." } }\`.
- **Reply**: \`POST ${apiBase}/bridges/reply\` with \`{ "commandId": "...", "ok": true, "output": ... }\`.
`
}
