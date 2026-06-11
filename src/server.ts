import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { GeotabClient, GeotabConfig } from "./geotab/client.js";
import { registerAllTools, FleetCache } from "./tools.js";
import { SERVER_NAME, SERVER_VERSION } from "./constants.js";

export interface GeotabRuntime {
  client: GeotabClient;
  cache: FleetCache;
}

export function createRuntime(config: GeotabConfig): GeotabRuntime {
  return { client: new GeotabClient(config), cache: new FleetCache() };
}

/**
 * Build an McpServer wired to a shared Geotab runtime. The runtime (client +
 * caches) can outlive the server: the worker keeps one runtime per isolate and
 * builds a fresh stateless server per request.
 */
export function buildServer(runtime: GeotabRuntime): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerAllTools(server, runtime.client, runtime.cache);
  return server;
}
