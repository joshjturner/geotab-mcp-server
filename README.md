# Geotab Fleet MCP Server

Connect Claude to your Geotab (MyGeotab) account and ask about your fleet in plain English. Read-only: it can look at your fleet data, it can never change anything.

Things you can ask once it's connected:

- "Where are all our vehicles right now?"
- "Is Truck 12 moving? Who's driving it?"
- "How far did the F-550 drive last week and how much of that was idling?"
- "Any active engine fault codes across the fleet?"
- "Which vehicles have a check-engine light on?"

## Two ways to run it

| | Local (Claude Desktop) | Hosted (Cowork, web, mobile) |
|---|---|---|
| Install | Download one file, double-click | Deploy button, ~30 min guided |
| Works in | Claude Desktop chat, Claude Code | Cowork, claude.ai, mobile, Desktop |
| Runs on | Your computer | Your free Cloudflare account |
| Guide | [docs/INSTALL-DESKTOP.md](docs/INSTALL-DESKTOP.md) | [docs/INSTALL-COWORK.md](docs/INSTALL-COWORK.md) |

Start with the Desktop install. It takes five minutes and proves everything works. Add the hosted version after if you want it inside Cowork.

Both need a Geotab API user first: [docs/GEOTAB-API-USER.md](docs/GEOTAB-API-USER.md) (a 5-minute admin task in MyGeotab, view-only access, revocable any time).

## Quick start: Claude Desktop

1. Create the API user in MyGeotab ([guide](docs/GEOTAB-API-USER.md))
2. Download `geotab-fleet.mcpb` from [Releases](../../releases)
3. Double-click it. Claude Desktop opens an install screen
4. Fill in your database, API user email and password. Done
5. Test it: ask Claude "Run a Geotab connection check"

Full guide with screenshots: [docs/INSTALL-DESKTOP.md](docs/INSTALL-DESKTOP.md)

## Quick start: Hosted (for Cowork)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/joshjturner/geotab-mcp-server)

1. Click the button (free Cloudflare account needed, it walks you through)
2. Add four secrets in the Cloudflare dashboard: `GEOTAB_DATABASE`, `GEOTAB_USERNAME`, `GEOTAB_PASSWORD`, `MCP_TOKEN`
3. Open your worker's URL. The status page tells you if anything is missing and has a live connection check
4. In Claude, add a custom connector: `https://<your-worker-url>/mcp/<your MCP_TOKEN>`

Full guide: [docs/INSTALL-COWORK.md](docs/INSTALL-COWORK.md)

## Tools

| Tool | What it does |
|---|---|
| `geotab_connection_check` | Verifies the connection, reports server/database/vehicle count, explains exactly what to fix if it fails |
| `geotab_list_vehicles` | Fleet list with name, VIN, plate, serial |
| `geotab_get_vehicle_locations` | Live position, speed, driving state, driver, with a Google Maps link per vehicle |
| `geotab_get_trips` | Trip history for a vehicle over a date range, with distance and time totals |
| `geotab_get_fault_codes` | Engine fault codes grouped by vehicle, plain-English fault names, warning lamps called out |

## Security notes, in plain English

- **Read-only by design.** The server only ever calls Geotab's `Get` methods. There is no code path that writes to your Geotab database. Pair it with a view-only API user and it's read-only twice over.
- **Desktop version:** your password is stored in your operating system's keychain by Claude Desktop and only ever sent to Geotab. Nothing else sees it.
- **Hosted version:** credentials live as encrypted secrets in your own Cloudflare account. The connector URL contains a long random token; treat that URL like a password. Anyone with the full URL can read (not change) your fleet data, so don't post it anywhere public. You can rotate the token in 30 seconds by changing the `MCP_TOKEN` secret.
- **Kill switch:** deactivate the API user in MyGeotab and both versions stop working instantly.

## Development

```bash
npm install
npm run build              # compile the stdio version
npm run typecheck:worker   # typecheck the Cloudflare version
npm run pack:mcpb          # build geotab-fleet.mcpb
npx wrangler dev           # run the hosted version locally
```

Built with the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk). One shared core (`src/geotab/`, `src/tools.ts`), two entry points: `src/index.ts` (stdio / .mcpb) and `src/worker.ts` (Cloudflare Workers via Hono).

## License

MIT
