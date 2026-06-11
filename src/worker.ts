/**
 * Cloudflare Workers entry point - the hosted version used as a Claude custom
 * connector (works in Cowork, claude.ai web and mobile).
 *
 * Routes:
 *   GET  /              friendly status page (no secrets shown)
 *   GET  /status        live connection check against Geotab
 *   ANY  /mcp/:token    the MCP endpoint; token must match the MCP_TOKEN secret
 *
 * Secrets (Cloudflare dashboard > Settings > Variables and Secrets):
 *   GEOTAB_DATABASE, GEOTAB_USERNAME, GEOTAB_PASSWORD, MCP_TOKEN
 * Optional: GEOTAB_SERVER (defaults to my.geotab.com)
 */

import { Hono } from "hono";
import { StreamableHTTPTransport } from "@hono/mcp";
import { createRuntime, buildServer, GeotabRuntime } from "./server.js";
import { explainGeotabError } from "./geotab/client.js";
import { DEFAULT_GEOTAB_SERVER, SERVER_VERSION } from "./constants.js";

interface Env {
  GEOTAB_SERVER?: string;
  GEOTAB_DATABASE?: string;
  GEOTAB_USERNAME?: string;
  GEOTAB_PASSWORD?: string;
  MCP_TOKEN?: string;
}

// One Geotab runtime per isolate so the session and lookup caches are reused
// across requests instead of re-authenticating every call.
let runtime: GeotabRuntime | null = null;

function getRuntime(env: Env): GeotabRuntime {
  if (!runtime) {
    runtime = createRuntime({
      server: env.GEOTAB_SERVER || DEFAULT_GEOTAB_SERVER,
      database: env.GEOTAB_DATABASE || "",
      username: env.GEOTAB_USERNAME || "",
      password: env.GEOTAB_PASSWORD || "",
    });
  }
  return runtime;
}

function missingVars(env: Env): string[] {
  const required: Array<keyof Env> = ["GEOTAB_DATABASE", "GEOTAB_USERNAME", "GEOTAB_PASSWORD", "MCP_TOKEN"];
  return required.filter((k) => !env[k]);
}

/** Length-safe comparison so the token check does not leak timing information. */
function tokenMatches(supplied: string, expected: string): boolean {
  const enc = new TextEncoder();
  const a = enc.encode(supplied);
  const b = enc.encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function statusBadge(okFlag: boolean): string {
  return okFlag
    ? `<span style="color:#1a7f37;font-weight:600">set ✓</span>`
    : `<span style="color:#b42318;font-weight:600">missing ✗</span>`;
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f5f6f8;color:#1d2e55;margin:0;padding:40px 16px}
  .card{max-width:640px;margin:0 auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 4px rgba(29,46,85,.12)}
  h1{font-size:22px;margin:0 0 4px}
  .sub{color:#6b7280;font-size:14px;margin:0 0 24px}
  table{width:100%;border-collapse:collapse;font-size:15px}
  td{padding:8px 4px;border-bottom:1px solid #eef0f3}
  td:first-child{color:#4b5563}
  .btn{display:inline-block;margin-top:20px;background:#de8241;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:15px}
  .note{margin-top:20px;font-size:14px;color:#6b7280;line-height:1.5}
  code{background:#eef0f3;padding:2px 6px;border-radius:4px;font-size:13px}
  .ok{color:#1a7f37;font-weight:600}.bad{color:#b42318;font-weight:600}
</style></head><body><div class="card">${body}</div></body></html>`;
}

const app = new Hono<{ Bindings: Env }>();

app.get("/", (c) => {
  const env = c.env;
  const missing = missingVars(env);
  const body = `
    <h1>Geotab MCP Connector</h1>
    <p class="sub">v${SERVER_VERSION} - read-only fleet data for Claude</p>
    <table>
      <tr><td>GEOTAB_SERVER</td><td>${env.GEOTAB_SERVER ? `<span class="ok">${env.GEOTAB_SERVER}</span>` : `default (${DEFAULT_GEOTAB_SERVER})`}</td></tr>
      <tr><td>GEOTAB_DATABASE</td><td>${statusBadge(!!env.GEOTAB_DATABASE)}</td></tr>
      <tr><td>GEOTAB_USERNAME</td><td>${statusBadge(!!env.GEOTAB_USERNAME)}</td></tr>
      <tr><td>GEOTAB_PASSWORD</td><td>${statusBadge(!!env.GEOTAB_PASSWORD)}</td></tr>
      <tr><td>MCP_TOKEN</td><td>${statusBadge(!!env.MCP_TOKEN)}</td></tr>
    </table>
    ${
      missing.length > 0
        ? `<p class="note"><span class="bad">Setup incomplete.</span> Add the missing value(s) in Cloudflare: your worker &gt; Settings &gt; Variables and Secrets. Then refresh this page.</p>`
        : `<a class="btn" href="/status">Run live connection check</a>
           <p class="note">All settings present. In Claude, add a custom connector with this URL:<br>
           <code>${"https://<this-domain>/mcp/<your MCP_TOKEN value>"}</code><br>
           The token is the MCP_TOKEN secret you set. This page never displays it.</p>`
    }`;
  return c.html(page("Geotab MCP Connector", body));
});

app.get("/status", async (c) => {
  const env = c.env;
  const missing = missingVars(env).filter((k) => k !== "MCP_TOKEN");
  if (missing.length > 0) {
    return c.html(
      page(
        "Geotab connection check",
        `<h1>Connection check</h1><p class="sub bad">Cannot run: missing ${missing.join(", ")}</p>
         <p class="note">Add the missing secrets in Cloudflare, then try again.</p>`
      )
    );
  }
  const t0 = Date.now();
  try {
    const rt = getRuntime(env);
    const session = await rt.client.authenticate();
    const ms = Date.now() - t0;
    return c.html(
      page(
        "Geotab connection check",
        `<h1>Connection check</h1>
         <p class="sub ok">Connected ✓</p>
         <table>
           <tr><td>Geotab server</td><td>${session.server}</td></tr>
           <tr><td>Database</td><td>${session.database}</td></tr>
           <tr><td>Response time</td><td>${ms}ms</td></tr>
         </table>
         <p class="note">The connector is ready. Add it to Claude as a custom connector and ask something like "Where are all our vehicles right now?"</p>`
      )
    );
  } catch (e) {
    return c.html(
      page(
        "Geotab connection check",
        `<h1>Connection check</h1>
         <p class="sub bad">Failed ✗</p>
         <p class="note">${explainGeotabError(e)}</p>
         <p class="note">Fix the value in Cloudflare (your worker &gt; Settings &gt; Variables and Secrets), then run this check again.</p>`
      )
    );
  }
});

app.all("/mcp/:token", async (c) => {
  const env = c.env;
  if (missingVars(env).length > 0) {
    return c.json({ error: "Connector not configured. Open the worker root URL for setup status." }, 503);
  }
  const supplied = c.req.param("token");
  if (!supplied || !tokenMatches(supplied, env.MCP_TOKEN!)) {
    // 404 (not 401) so the endpoint does not advertise itself to probing
    return c.notFound();
  }

  const rt = getRuntime(env);
  const server = buildServer(rt);
  const transport = new StreamableHTTPTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(c);
});

export default app;
