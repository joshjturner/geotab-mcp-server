#!/usr/bin/env node
/**
 * stdio entry point - used by the .mcpb bundle in Claude Desktop.
 * Credentials arrive as environment variables set from the extension's
 * user config (see mcpb/manifest.json).
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRuntime, buildServer } from "./server.js";
import { DEFAULT_GEOTAB_SERVER } from "./constants.js";

async function main(): Promise<void> {
  const missing = ["GEOTAB_DATABASE", "GEOTAB_USERNAME", "GEOTAB_PASSWORD"].filter((k) => !process.env[k]);
  if (missing.length > 0) {
    // stderr only - stdout belongs to the MCP protocol
    console.error(
      `Geotab MCP server cannot start. Missing settings: ${missing.join(", ")}. ` +
        `Open the extension settings in Claude Desktop and fill in your Geotab database, username and password.`
    );
    process.exit(1);
  }

  const runtime = createRuntime({
    server: process.env.GEOTAB_SERVER || DEFAULT_GEOTAB_SERVER,
    database: process.env.GEOTAB_DATABASE!,
    username: process.env.GEOTAB_USERNAME!,
    password: process.env.GEOTAB_PASSWORD!,
  });

  const server = buildServer(runtime);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Geotab MCP server running (stdio)");
}

main().catch((error) => {
  console.error("Geotab MCP server error:", error instanceof Error ? error.message : error);
  process.exit(1);
});
