/**
 * Minimal MyGeotab API client built on global fetch so the same code runs in
 * Node 18+ (stdio / .mcpb) and on Cloudflare Workers (custom connector).
 *
 * Protocol: JSON-RPC over HTTPS POST to https://{server}/apiv1
 *   Authenticate -> { path, credentials: { userName, database, sessionId } }
 *   If path !== "ThisServer", all subsequent calls go to https://{path}/apiv1
 *   Get -> { typeName, search?, resultsLimit?, credentials }
 *   Errors -> { error: { message, data: { type: "InvalidUserException", ... } } }
 */

export interface GeotabConfig {
  server: string;
  database: string;
  username: string;
  password: string;
}

interface GeotabCredentials {
  userName: string;
  database: string;
  sessionId: string;
}

export interface GeotabApiError extends Error {
  geotabType?: string;
  isNetwork?: boolean;
}

function apiUrl(server: string): string {
  const host = server.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `https://${host}/apiv1`;
}

function makeError(message: string, geotabType?: string, isNetwork?: boolean): GeotabApiError {
  const err = new Error(message) as GeotabApiError;
  err.geotabType = geotabType;
  err.isNetwork = isNetwork;
  return err;
}

export class GeotabClient {
  private config: GeotabConfig;
  private credentials: GeotabCredentials | null = null;
  private activeUrl: string;
  private hadGoodSession = false;

  constructor(config: GeotabConfig) {
    this.config = config;
    this.activeUrl = apiUrl(config.server);
  }

  private async rpc<T>(url: string, method: string, params: Record<string, unknown>): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, params }),
      });
    } catch (e) {
      throw makeError(
        `Could not reach the Geotab server at ${url}. Check the server address (default is my.geotab.com) and your internet connection.`,
        undefined,
        true
      );
    }

    if (!res.ok && res.status !== 200) {
      if (res.status === 429) {
        throw makeError(
          "Geotab rate limit reached. Wait a minute and try again, or narrow the date range.",
          "OverLimitException"
        );
      }
      throw makeError(`Geotab server returned HTTP ${res.status}.`);
    }

    let body: { result?: T; error?: { message?: string; data?: { type?: string } } };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      throw makeError("Geotab server returned an unreadable response.");
    }

    if (body.error) {
      const type = body.error.data?.type;
      throw makeError(body.error.message || "Geotab API error", type);
    }
    return body.result as T;
  }

  /** Authenticate and cache session credentials. Follows server redirection. */
  async authenticate(): Promise<{ server: string; database: string }> {
    const result = await this.rpc<{
      path: string;
      credentials: GeotabCredentials;
    }>(apiUrl(this.config.server), "Authenticate", {
      database: this.config.database,
      userName: this.config.username,
      password: this.config.password,
    });

    this.credentials = result.credentials;
    this.hadGoodSession = true;
    if (result.path && result.path !== "ThisServer") {
      this.activeUrl = apiUrl(result.path);
    } else {
      this.activeUrl = apiUrl(this.config.server);
    }
    return {
      server: this.activeUrl.replace("https://", "").replace("/apiv1", ""),
      database: result.credentials.database,
    };
  }

  /** Call any MyGeotab method with credentials injected; re-auth once on expired session. */
  async call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.credentials) {
      await this.authenticate();
    }
    try {
      return await this.rpc<T>(this.activeUrl, method, {
        ...params,
        credentials: this.credentials,
      });
    } catch (e) {
      const err = e as GeotabApiError;
      const expired =
        err.geotabType === "InvalidUserException" || err.geotabType === "SessionExpiredException";
      // Only retry if we previously had a working session (a genuinely wrong
      // password fails on authenticate() and never loops).
      if (expired && this.hadGoodSession) {
        this.credentials = null;
        await this.authenticate();
        return await this.rpc<T>(this.activeUrl, method, {
          ...params,
          credentials: this.credentials,
        });
      }
      throw e;
    }
  }

  /** Get entities of a MyGeotab type. */
  async get<T>(typeName: string, search?: Record<string, unknown>, resultsLimit?: number): Promise<T[]> {
    const params: Record<string, unknown> = { typeName };
    if (search && Object.keys(search).length > 0) params.search = search;
    if (resultsLimit) params.resultsLimit = resultsLimit;
    return await this.call<T[]>("Get", params);
  }

  /** Batch multiple Get calls in one request (used to resolve diagnostic names). */
  async multiCall<T>(calls: Array<{ method: string; params: Record<string, unknown> }>): Promise<T[]> {
    if (!this.credentials) {
      await this.authenticate();
    }
    return await this.call<T[]>("ExecuteMultiCall", { calls });
  }
}

/** Map a Geotab error to a short, actionable explanation for the user. */
export function explainGeotabError(e: unknown): string {
  const err = e as GeotabApiError;
  switch (err.geotabType) {
    case "InvalidUserException":
      return (
        "Geotab rejected the login. Check all three values: database (the company name shown in your MyGeotab URL), " +
        "username (the API user's email) and password. If they look right, the API user may be locked or deactivated in MyGeotab."
      );
    case "DbUnavailableException":
      return "Geotab could not find that database. Check the database name. It is the company name that appears in your MyGeotab web address.";
    case "ExpiredPasswordException":
      return "The API user's password has expired. Log in to MyGeotab as that user once and set a new password, then update it here.";
    case "OverLimitException":
      return "Geotab rate limit reached. Wait a minute and try again, or narrow the date range.";
    default:
      if (err.isNetwork) return err.message;
      return err.message || "Unexpected Geotab error.";
  }
}
