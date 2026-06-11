# Install for Cowork (hosted connector, ~30 minutes)

Cowork only accepts hosted connectors, so this version runs on a small free server in your own Cloudflare account. You own it, nobody else holds your credentials, and once it's up the connector works in Cowork, claude.ai web, mobile and Desktop.

No coding involved, but you will click through two account signups. Follow in order.

Before you start: create the Geotab API user ([GEOTAB-API-USER.md](GEOTAB-API-USER.md)) and do the Desktop install first if you can. It proves your three Geotab values are right before we put them in the cloud.

## Step 1: Accounts (skip what you have)

1. **Cloudflare** (free): sign up at dash.cloudflare.com
2. **GitHub** (free): sign up at github.com. The deploy button uses it to give you your own copy of the connector code

## Step 2: Deploy

1. Click the **Deploy to Cloudflare** button in the repo README
2. Sign in to Cloudflare if asked, connect your GitHub account when prompted
3. Accept the defaults and deploy. Wait for it to finish (a minute or two)
4. At the end you get a worker URL like `https://geotab-mcp.yourname.workers.dev`. Save it

## Step 3: Add your secrets

1. In the Cloudflare dashboard: **Workers & Pages**, click your **geotab-mcp** worker
2. Go to **Settings > Variables and Secrets**
3. Add these four, each as type **Secret**:

| Name | Value |
|---|---|
| `GEOTAB_DATABASE` | your company/database name |
| `GEOTAB_USERNAME` | the API user email |
| `GEOTAB_PASSWORD` | the API user password |
| `MCP_TOKEN` | a long random string you generate. Use a password generator, 30+ characters, letters and numbers only. This becomes part of your private connector URL |

4. Save. The worker restarts itself

## Step 4: Check it

Open your worker URL in a browser. You get a status page showing each setting as set or missing. When all four show "set", click **Run live connection check**. It should say Connected with your database name.

If the check fails, the page tells you which value to fix. Fix it in Variables and Secrets and run the check again.

## Step 5: Connect Claude

1. In Claude (web or Desktop): **Settings > Connectors > Add custom connector**
2. URL: your worker URL plus `/mcp/` plus your MCP_TOKEN value:

```
https://geotab-mcp.yourname.workers.dev/mcp/YOUR-TOKEN-HERE
```

3. Add it. Claude will show the Geotab tools as available
4. In Cowork, enable the connector for your session if it isn't already on

## Test it

Ask Claude:

> Run a Geotab connection check

Then:

> Any active fault codes across the fleet this week?

## Keeping it safe

- Treat the full connector URL like a password. Anyone who has it can read (never change) your fleet data
- To rotate: change the `MCP_TOKEN` secret to a new random string, then update the URL in Claude's connector settings
- To shut it all down: deactivate the API user in MyGeotab, or delete the worker in Cloudflare
- Cloudflare's free plan covers this comfortably. There is nothing to pay

## If you get stuck

Screenshot the worker status page (it never shows your secrets) and send it over. It says exactly what's missing.
