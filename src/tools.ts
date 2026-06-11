/**
 * Tool registration for the Geotab MCP server.
 * All tools are read-only. Shared lookups (devices, drivers, diagnostics)
 * are cached in a FleetCache owned by the caller so both transports reuse them.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GeotabClient, explainGeotabError } from "./geotab/client.js";
import type { Device, DeviceStatusInfo, Trip, FaultData, Diagnostic, User, EntityRef } from "./geotab/types.js";
import {
  kmToMi,
  kmhToMph,
  round1,
  timeSpanToSeconds,
  humanDuration,
  humanAge,
  shortDateTime,
  mapsLink,
  fitToLimit,
} from "./format.js";
import { CHARACTER_LIMIT, MAX_DEVICES, MAX_TRIPS, MAX_FAULTS, MAX_DIAGNOSTIC_LOOKUPS } from "./constants.js";

const DEVICE_CACHE_TTL_MS = 60_000;

export class FleetCache {
  devices: Device[] | null = null;
  devicesAt = 0;
  users: Map<string, User> | null = null;
  diagnostics = new Map<string, Diagnostic>();
}

enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json",
}

const responseFormatField = z
  .nativeEnum(ResponseFormat)
  .default(ResponseFormat.MARKDOWN)
  .describe("Output format: 'markdown' for human-readable text, 'json' for structured data");

const isoDateField = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), "Must be an ISO date or datetime, e.g. 2026-06-10 or 2026-06-10T08:00:00Z");

function toIso(s: string): string {
  return new Date(Date.parse(s)).toISOString();
}

function ok(text: string, structured?: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text }],
    ...(structured ? { structuredContent: structured } : {}),
  };
}

function fail(e: unknown) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: `Error: ${explainGeotabError(e)}` }],
  };
}

function isActive(d: Device): boolean {
  if (!d.activeTo) return true;
  const t = Date.parse(d.activeTo);
  return Number.isNaN(t) || t > Date.now();
}

export function registerAllTools(server: McpServer, client: GeotabClient, cache: FleetCache): void {
  // ---------- shared lookups ----------

  async function getDevices(): Promise<Device[]> {
    const now = Date.now();
    if (cache.devices && now - cache.devicesAt < DEVICE_CACHE_TTL_MS) return cache.devices;
    const devices = await client.get<Device>("Device", undefined, MAX_DEVICES);
    cache.devices = devices;
    cache.devicesAt = now;
    return devices;
  }

  async function getDeviceMap(): Promise<Map<string, Device>> {
    const devices = await getDevices();
    return new Map(devices.map((d) => [d.id, d]));
  }

  /** Resolve a user-supplied vehicle name or id to a single Device. */
  async function resolveVehicle(query: string): Promise<Device> {
    const devices = await getDevices();
    const q = query.trim().toLowerCase();

    const byId = devices.find((d) => d.id.toLowerCase() === q);
    if (byId) return byId;

    const exact = devices.filter((d) => (d.name || "").toLowerCase() === q);
    if (exact.length === 1) return exact[0];

    const contains = devices.filter((d) => (d.name || "").toLowerCase().includes(q));
    if (contains.length === 1) return contains[0];
    if (contains.length > 1) {
      const names = contains.slice(0, 10).map((d) => `"${d.name}"`).join(", ");
      throw new Error(
        `"${query}" matches ${contains.length} vehicles: ${names}${contains.length > 10 ? ", ..." : ""}. Use the exact vehicle name.`
      );
    }

    const sample = devices.slice(0, 10).map((d) => `"${d.name}"`).join(", ");
    throw new Error(
      `No vehicle found matching "${query}". Vehicles visible to this account include: ${sample}${devices.length > 10 ? ", ..." : ""}. Use geotab_list_vehicles to see the full list.`
    );
  }

  async function getDriverName(ref?: EntityRef | "UnknownDriverId"): Promise<string | undefined> {
    if (!ref || ref === "UnknownDriverId" || typeof ref === "string") return undefined;
    if (!cache.users) {
      const users = await client.get<User>("User", undefined, 2000);
      cache.users = new Map(users.map((u) => [u.id, u]));
    }
    const u = cache.users.get(ref.id);
    if (!u) return undefined;
    const full = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
    return full || u.name;
  }

  /** Resolve diagnostic ids to entities via one batched call, with caching. */
  async function resolveDiagnostics(ids: string[]): Promise<Map<string, Diagnostic>> {
    const missing = [...new Set(ids)].filter((id) => !cache.diagnostics.has(id)).slice(0, MAX_DIAGNOSTIC_LOOKUPS);
    if (missing.length > 0) {
      const calls = missing.map((id) => ({
        method: "Get",
        params: { typeName: "Diagnostic", search: { id } },
      }));
      const results = await client.multiCall<Diagnostic[]>(calls);
      results.forEach((arr) => {
        const diag = Array.isArray(arr) ? arr[0] : undefined;
        if (diag?.id) cache.diagnostics.set(diag.id, diag);
      });
    }
    return cache.diagnostics;
  }

  // ---------- 1. connection check ----------

  server.registerTool(
    "geotab_connection_check",
    {
      title: "Check Geotab Connection",
      description: `Verify the Geotab connection is working. Authenticates against the MyGeotab API and reads one vehicle.

Use this first if any other Geotab tool fails, or to confirm setup after installing. Returns the connected server, database, how many vehicles the account can see, and a sample vehicle name. On failure it explains exactly which credential to fix.

Args: none.

Returns: connection status, server, database, vehicle count, response time.`,
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () => {
      try {
        const t0 = Date.now();
        const session = await client.authenticate();
        cache.devices = null; // force a fresh read
        const devices = await getDevices();
        const ms = Date.now() - t0;
        const active = devices.filter(isActive);
        const sample = active[0]?.name || devices[0]?.name || "(no vehicles visible)";
        const structured = {
          ok: true,
          server: session.server,
          database: session.database,
          vehicles_visible: devices.length,
          active_vehicles: active.length,
          sample_vehicle: sample,
          response_ms: ms,
        };
        const text = [
          `Geotab connection OK.`,
          ``,
          `- Server: ${session.server}`,
          `- Database: ${session.database}`,
          `- Vehicles visible to this account: ${devices.length} (${active.length} active)`,
          `- Sample vehicle: ${sample}`,
          `- Response time: ${ms}ms`,
          ``,
          devices.length === 0
            ? `Note: the login works but this API user cannot see any vehicles. In MyGeotab, check the user's group/scope so it covers the vehicles you want.`
            : `Everything looks good. Try: "Where are all our vehicles right now?"`,
        ].join("\n");
        return ok(text, structured);
      } catch (e) {
        return fail(e);
      }
    }
  );

  // ---------- 2. list vehicles ----------

  const listVehiclesShape = {
    name_filter: z.string().min(1).max(100).optional().describe("Only vehicles whose name contains this text (case-insensitive), e.g. 'truck'"),
    include_inactive: z.boolean().default(false).describe("Include retired/deactivated vehicles (default false)"),
    limit: z.number().int().min(1).max(200).default(50).describe("Maximum vehicles to return (default 50)"),
    offset: z.number().int().min(0).default(0).describe("Number of vehicles to skip, for pagination"),
    response_format: responseFormatField,
  };

  server.registerTool(
    "geotab_list_vehicles",
    {
      title: "List Vehicles",
      description: `List vehicles in the Geotab fleet with id, name, VIN, plate and serial number.

Args:
  - name_filter (string, optional): only vehicles whose name contains this text
  - include_inactive (boolean, default false): include retired vehicles
  - limit (number, default 50, max 200), offset (number, default 0): pagination
  - response_format ('markdown' | 'json')

Returns: { total_matching, count, offset, has_more, next_offset?, vehicles: [{ id, name, serial_number, vin, license_plate, active }] }

Example: "What trucks do we have?" -> geotab_list_vehicles with name_filter="truck"`,
      inputSchema: listVehiclesShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const all = await getDevices();
        const q = params.name_filter?.trim().toLowerCase();
        const matching = all
          .filter((d) => (params.include_inactive ? true : isActive(d)))
          .filter((d) => (q ? (d.name || "").toLowerCase().includes(q) : true))
          .sort((a, b) => (a.name || "").localeCompare(b.name || ""));

        const page = matching.slice(params.offset, params.offset + params.limit);
        const hasMore = matching.length > params.offset + page.length;
        const structured = {
          total_matching: matching.length,
          count: page.length,
          offset: params.offset,
          has_more: hasMore,
          ...(hasMore ? { next_offset: params.offset + page.length } : {}),
          vehicles: page.map((d) => ({
            id: d.id,
            name: d.name || "(unnamed)",
            serial_number: d.serialNumber,
            vin: d.vehicleIdentificationNumber,
            license_plate: d.licensePlate,
            active: isActive(d),
          })),
        };

        if (params.response_format === ResponseFormat.JSON) {
          return ok(JSON.stringify(structured, null, 2), structured);
        }
        const lines = [
          `# Vehicles${q ? ` matching "${params.name_filter}"` : ""}`,
          ``,
          `${matching.length} vehicle(s)${hasMore ? `, showing ${page.length} from offset ${params.offset}` : ""}`,
          ``,
          ...page.map((d) => {
            const bits = [
              d.vehicleIdentificationNumber ? `VIN ${d.vehicleIdentificationNumber}` : null,
              d.licensePlate ? `plate ${d.licensePlate}` : null,
              isActive(d) ? null : "INACTIVE",
            ].filter(Boolean);
            return `- **${d.name || "(unnamed)"}** (${d.id})${bits.length ? ` - ${bits.join(", ")}` : ""}`;
          }),
        ];
        if (matching.length === 0) lines.push(`No vehicles matched. Try without name_filter, or include_inactive=true.`);
        return ok(lines.join("\n"), structured);
      } catch (e) {
        return fail(e);
      }
    }
  );

  // ---------- 3. live locations ----------

  const locationsShape = {
    vehicle: z.string().min(1).max(100).optional().describe("Vehicle name or Geotab device id. Leave empty for the whole fleet."),
    limit: z.number().int().min(1).max(200).default(100).describe("Maximum vehicles to return (default 100)"),
    response_format: responseFormatField,
  };

  server.registerTool(
    "geotab_get_vehicle_locations",
    {
      title: "Get Live Vehicle Locations",
      description: `Get the current (live) position and movement state of one vehicle or the whole fleet.

Args:
  - vehicle (string, optional): vehicle name or device id; omit for all vehicles
  - limit (number, default 100, max 200)
  - response_format ('markdown' | 'json')

Returns per vehicle: latitude/longitude with a Google Maps link, speed (km/h and mph), whether it is driving or parked, how long in that state, the current driver if assigned, whether the tracking device is communicating, and when the position was last updated.

Example: "Where is Truck 12?" -> geotab_get_vehicle_locations with vehicle="Truck 12"`,
      inputSchema: locationsShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        let search: Record<string, unknown> | undefined;
        let scopeLabel = "fleet";
        if (params.vehicle) {
          const device = await resolveVehicle(params.vehicle);
          search = { deviceSearch: { id: device.id } };
          scopeLabel = device.name || device.id;
        }
        const statuses = await client.get<DeviceStatusInfo>("DeviceStatusInfo", search, params.limit);
        const deviceMap = await getDeviceMap();

        const rows = [] as Array<Record<string, unknown>>;
        for (const s of statuses) {
          const device = s.device ? deviceMap.get(s.device.id) : undefined;
          const driver = await getDriverName(s.driver);
          rows.push({
            vehicle: device?.name || s.device?.id || "(unknown)",
            device_id: s.device?.id,
            latitude: s.latitude,
            longitude: s.longitude,
            maps_link: mapsLink(s.latitude, s.longitude),
            speed_kmh: s.speed !== undefined ? Math.round(s.speed) : undefined,
            speed_mph: s.speed !== undefined ? kmhToMph(s.speed) : undefined,
            is_driving: s.isDriving ?? false,
            in_state_for: s.currentStateDuration ? humanDuration(timeSpanToSeconds(s.currentStateDuration)) : undefined,
            driver,
            device_communicating: s.isDeviceCommunicating,
            last_update: s.dateTime,
            last_update_age: humanAge(s.dateTime),
          });
        }
        rows.sort((a, b) => String(a.vehicle).localeCompare(String(b.vehicle)));

        const structured = { scope: scopeLabel, count: rows.length, vehicles: rows };
        if (params.response_format === ResponseFormat.JSON) {
          const { text, shown, truncated } = fitToLimit(rows, CHARACTER_LIMIT, (items) =>
            JSON.stringify({ ...structured, count: items.length, vehicles: items }, null, 2)
          );
          return ok(
            truncated ? `${text}\n\nNote: truncated to ${shown} of ${rows.length} vehicles. Use the vehicle or limit parameters to narrow.` : text,
            structured
          );
        }

        const render = (items: typeof rows) => {
          const lines = [`# Live Locations (${scopeLabel})`, ``, `${rows.length} vehicle(s), positions as of now`, ``];
          for (const r of items) {
            const state = r.is_driving
              ? `moving at ${r.speed_kmh} km/h (${r.speed_mph} mph)`
              : `parked${r.in_state_for ? ` for ${r.in_state_for}` : ""}`;
            const extras = [
              r.driver ? `driver ${r.driver}` : null,
              r.device_communicating === false ? "DEVICE NOT COMMUNICATING" : null,
              `updated ${r.last_update_age}`,
            ].filter(Boolean);
            lines.push(`- **${r.vehicle}**: ${state}, ${extras.join(", ")}${r.maps_link ? ` | [Map](${r.maps_link})` : ""}`);
          }
          return lines.join("\n");
        };
        const { text, shown, truncated } = fitToLimit(rows, CHARACTER_LIMIT, render);
        return ok(
          truncated ? `${text}\n\nNote: showing ${shown} of ${rows.length} vehicles. Use the vehicle or limit parameters to narrow.` : text,
          structured
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  // ---------- 4. trips ----------

  const tripsShape = {
    vehicle: z.string().min(1).max(100).describe("Vehicle name or Geotab device id (required)"),
    from_date: isoDateField.optional().describe("Start of the date range, ISO format. Defaults to 24 hours ago."),
    to_date: isoDateField.optional().describe("End of the date range, ISO format. Defaults to now."),
    limit: z.number().int().min(1).max(MAX_TRIPS).default(100).describe(`Maximum trips to return (default 100, max ${MAX_TRIPS})`),
    response_format: responseFormatField,
  };

  server.registerTool(
    "geotab_get_trips",
    {
      title: "Get Vehicle Trips",
      description: `Get the trip history for one vehicle over a date range, with totals.

Args:
  - vehicle (string, required): vehicle name or device id
  - from_date / to_date (ISO date or datetime, optional): range; defaults to the last 24 hours
  - limit (number, default 100, max ${MAX_TRIPS})
  - response_format ('markdown' | 'json')

Returns: { vehicle, from, to, trip_count, totals: { distance_km, distance_mi, driving_time, idling_time, max_speed_kmh }, trips: [{ start, stop, duration, distance_km, distance_mi, max_speed_kmh, avg_speed_kmh, driver }] }

Example: "How far did Truck 12 drive last week?" -> vehicle="Truck 12", from_date=<7 days ago>, to_date=<now>`,
      inputSchema: tripsShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const device = await resolveVehicle(params.vehicle);
        const from = params.from_date ? toIso(params.from_date) : new Date(Date.now() - 24 * 3600_000).toISOString();
        const to = params.to_date ? toIso(params.to_date) : new Date().toISOString();

        const trips = await client.get<Trip>(
          "Trip",
          { deviceSearch: { id: device.id }, fromDate: from, toDate: to },
          params.limit
        );
        trips.sort((a, b) => Date.parse(a.start || "") - Date.parse(b.start || ""));

        let totalKm = 0;
        let totalDriveSec = 0;
        let totalIdleSec = 0;
        let maxSpeed = 0;
        const tripRows = trips.map((t) => {
          const km = t.distance || 0;
          const driveSec = timeSpanToSeconds(t.drivingDuration);
          totalKm += km;
          totalDriveSec += driveSec;
          totalIdleSec += timeSpanToSeconds(t.idlingDuration);
          if ((t.maximumSpeed || 0) > maxSpeed) maxSpeed = t.maximumSpeed || 0;
          const avg = t.averageSpeed ?? (driveSec > 0 ? (km / driveSec) * 3600 : undefined);
          return {
            start: t.start,
            stop: t.stop,
            duration: humanDuration(driveSec),
            distance_km: round1(km),
            distance_mi: kmToMi(km),
            max_speed_kmh: t.maximumSpeed !== undefined ? Math.round(t.maximumSpeed) : undefined,
            avg_speed_kmh: avg !== undefined ? Math.round(avg) : undefined,
            driverRef: t.driver,
          };
        });

        // Resolve driver names only if any trips carry a driver reference.
        const withDrivers = [] as Array<Record<string, unknown>>;
        for (const r of tripRows) {
          const driver = await getDriverName(r.driverRef as EntityRef | "UnknownDriverId" | undefined);
          const { driverRef: _omit, ...rest } = r;
          withDrivers.push({ ...rest, ...(driver ? { driver } : {}) });
        }

        const structured = {
          vehicle: device.name || device.id,
          from,
          to,
          trip_count: trips.length,
          totals: {
            distance_km: round1(totalKm),
            distance_mi: kmToMi(totalKm),
            driving_time: humanDuration(totalDriveSec),
            idling_time: humanDuration(totalIdleSec),
            max_speed_kmh: Math.round(maxSpeed),
          },
          trips: withDrivers,
        };

        if (params.response_format === ResponseFormat.JSON) {
          const { text, shown, truncated } = fitToLimit(withDrivers, CHARACTER_LIMIT, (items) =>
            JSON.stringify({ ...structured, trips: items }, null, 2)
          );
          return ok(
            truncated ? `${text}\n\nNote: truncated to ${shown} of ${trips.length} trips. Narrow the date range.` : text,
            structured
          );
        }

        const render = (items: typeof withDrivers) => {
          const lines = [
            `# Trips: ${device.name || device.id}`,
            ``,
            `Range: ${shortDateTime(from)} to ${shortDateTime(to)}`,
            ``,
            `**${trips.length} trips | ${round1(totalKm)} km (${kmToMi(totalKm)} mi) | driving ${humanDuration(totalDriveSec)} | idling ${humanDuration(totalIdleSec)} | top speed ${Math.round(maxSpeed)} km/h**`,
            ``,
          ];
          for (const r of items) {
            const drv = r.driver ? `, driver ${r.driver}` : "";
            lines.push(
              `- ${shortDateTime(r.start as string)} to ${shortDateTime(r.stop as string)}: ${r.distance_km} km (${r.distance_mi} mi) in ${r.duration}, max ${r.max_speed_kmh} km/h${drv}`
            );
          }
          if (trips.length === 0) lines.push(`No trips in this range. The vehicle may not have moved, or widen the dates.`);
          return lines.join("\n");
        };
        const { text, shown, truncated } = fitToLimit(withDrivers, CHARACTER_LIMIT, render);
        return ok(
          truncated ? `${text}\n\nNote: showing ${shown} of ${trips.length} trips. Narrow the date range for full detail.` : text,
          structured
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  // ---------- 5. fault codes ----------

  const faultsShape = {
    vehicle: z.string().min(1).max(100).optional().describe("Vehicle name or device id. Leave empty for the whole fleet."),
    days_back: z.number().int().min(1).max(90).default(7).describe("How many days back to look (default 7). Ignored if from_date is set."),
    from_date: isoDateField.optional().describe("Start of range, ISO format (overrides days_back)"),
    to_date: isoDateField.optional().describe("End of range, ISO format. Defaults to now."),
    state_filter: z.enum(["active", "pending", "cleared", "all"]).default("all").describe("Only faults in this state (default all)"),
    response_format: responseFormatField,
  };

  server.registerTool(
    "geotab_get_fault_codes",
    {
      title: "Get Engine Fault Codes",
      description: `Get engine/diagnostic fault codes recorded by Geotab for one vehicle or the whole fleet, grouped by vehicle with the fault name resolved (e.g. "Engine coolant temperature high").

Args:
  - vehicle (string, optional): vehicle name or device id; omit for all vehicles
  - days_back (number, default 7, max 90): lookback window; or set from_date/to_date explicitly
  - state_filter ('active' | 'pending' | 'cleared' | 'all', default 'all')
  - response_format ('markdown' | 'json')

Returns: { from, to, fault_count, vehicles: [{ vehicle, faults: [{ diagnostic, state, occurrences, last_seen, warning_lamps }] }] }
Repeated occurrences of the same fault are grouped, newest first. Vehicles with a check-engine (MIL) or red stop lamp are called out.

Example: "Any active fault codes across the fleet this week?" -> defaults are already right`,
      inputSchema: faultsShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        let search: Record<string, unknown> = {};
        let scopeLabel = "fleet";
        if (params.vehicle) {
          const device = await resolveVehicle(params.vehicle);
          search.deviceSearch = { id: device.id };
          scopeLabel = device.name || device.id;
        }
        const from = params.from_date
          ? toIso(params.from_date)
          : new Date(Date.now() - params.days_back * 86400_000).toISOString();
        const to = params.to_date ? toIso(params.to_date) : new Date().toISOString();
        search = { ...search, fromDate: from, toDate: to };

        let faults = await client.get<FaultData>("FaultData", search, MAX_FAULTS);
        if (params.state_filter !== "all") {
          faults = faults.filter((f) => (f.faultState || "").toLowerCase() === params.state_filter);
        }

        const deviceMap = await getDeviceMap();
        const diagMap = await resolveDiagnostics(faults.map((f) => f.diagnostic?.id).filter((id): id is string => !!id));

        // Group: vehicle -> diagnostic+state -> { occurrences, last_seen, lamps }
        type Grouped = {
          diagnostic: string;
          code?: number;
          state: string;
          occurrences: number;
          last_seen: string;
          warning_lamps: string[];
        };
        const byVehicle = new Map<string, Map<string, Grouped>>();
        for (const f of faults) {
          const vName = (f.device && deviceMap.get(f.device.id)?.name) || f.device?.id || "(unknown)";
          const diag = f.diagnostic ? diagMap.get(f.diagnostic.id) : undefined;
          const diagName = diag?.name || f.diagnostic?.id || "Unknown fault";
          const state = f.faultState || "Unknown";
          const key = `${diagName}|${state}`;
          const lamps = [
            f.malfunctionLamp ? "check engine" : null,
            f.amberWarningLamp ? "amber warning" : null,
            f.redStopLamp ? "RED STOP" : null,
          ].filter((l): l is string => !!l);

          if (!byVehicle.has(vName)) byVehicle.set(vName, new Map());
          const group = byVehicle.get(vName)!;
          const existing = group.get(key);
          if (existing) {
            existing.occurrences += 1;
            if ((f.dateTime || "") > existing.last_seen) existing.last_seen = f.dateTime || existing.last_seen;
            for (const l of lamps) if (!existing.warning_lamps.includes(l)) existing.warning_lamps.push(l);
          } else {
            group.set(key, {
              diagnostic: diagName,
              ...(diag?.code !== undefined ? { code: diag.code } : {}),
              state,
              occurrences: 1,
              last_seen: f.dateTime || "",
              warning_lamps: lamps,
            });
          }
        }

        const vehicles = [...byVehicle.entries()]
          .map(([vehicle, groups]) => ({
            vehicle,
            faults: [...groups.values()].sort((a, b) => b.last_seen.localeCompare(a.last_seen)),
          }))
          .sort((a, b) => (b.faults[0]?.last_seen || "").localeCompare(a.faults[0]?.last_seen || ""));

        const structured = { scope: scopeLabel, from, to, fault_count: faults.length, vehicles };

        if (params.response_format === ResponseFormat.JSON) {
          const { text, shown, truncated } = fitToLimit(vehicles, CHARACTER_LIMIT, (items) =>
            JSON.stringify({ ...structured, vehicles: items }, null, 2)
          );
          return ok(
            truncated ? `${text}\n\nNote: truncated to ${shown} of ${vehicles.length} vehicles. Narrow with the vehicle or state_filter parameters.` : text,
            structured
          );
        }

        const render = (items: typeof vehicles) => {
          const lines = [
            `# Fault Codes (${scopeLabel})`,
            ``,
            `Range: ${shortDateTime(from)} to ${shortDateTime(to)}${params.state_filter !== "all" ? ` | state: ${params.state_filter}` : ""}`,
            ``,
            faults.length === 0
              ? `No fault codes recorded in this range. Good news.`
              : `${faults.length} fault record(s) across ${vehicles.length} vehicle(s):`,
            ``,
          ];
          for (const v of items) {
            lines.push(`## ${v.vehicle}`);
            for (const g of v.faults) {
              const lamps = g.warning_lamps.length ? ` [${g.warning_lamps.join(", ")}]` : "";
              const times = g.occurrences > 1 ? `, seen ${g.occurrences}x` : "";
              lines.push(`- ${g.diagnostic} (${g.state}${times}) last ${shortDateTime(g.last_seen)}${lamps}`);
            }
            lines.push("");
          }
          return lines.join("\n");
        };
        const { text, shown, truncated } = fitToLimit(vehicles, CHARACTER_LIMIT, render);
        return ok(
          truncated ? `${text}\n\nNote: showing ${shown} of ${vehicles.length} vehicles with faults. Use the vehicle parameter to narrow.` : text,
          structured
        );
      } catch (e) {
        return fail(e);
      }
    }
  );
}
