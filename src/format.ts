/** Formatting helpers shared by all tools. Geotab returns SI units (km, km/h). */

export function kmToMi(km: number): number {
  return Math.round(km * 0.621371 * 10) / 10;
}

export function kmhToMph(kmh: number): number {
  return Math.round(kmh * 0.621371);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Parse a Geotab TimeSpan string ("HH:MM:SS" or "d.HH:MM:SS") into seconds. */
export function timeSpanToSeconds(span?: string): number {
  if (!span) return 0;
  let days = 0;
  let rest = span;
  if (span.includes(".") && span.indexOf(".") < span.indexOf(":")) {
    const [d, r] = span.split(/\.(.+)/);
    days = parseInt(d, 10) || 0;
    rest = r;
  }
  const parts = rest.split(":").map((p) => parseFloat(p) || 0);
  const [h = 0, m = 0, s = 0] = parts;
  return days * 86400 + h * 3600 + m * 60 + s;
}

/** "2h 15m" style duration from seconds. */
export function humanDuration(totalSeconds: number): string {
  const s = Math.round(totalSeconds);
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

/** "5 min ago" style age from an ISO timestamp. */
export function humanAge(iso?: string): string {
  if (!iso) return "unknown";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "unknown";
  const diffSec = Math.max(0, (Date.now() - then) / 1000);
  if (diffSec < 90) return "just now";
  if (diffSec < 3600) return `${Math.round(diffSec / 60)} min ago`;
  if (diffSec < 86400) return `${Math.round(diffSec / 3600)} hr ago`;
  return `${Math.round(diffSec / 86400)} days ago`;
}

/** Short readable UTC timestamp from ISO. */
export function shortDateTime(iso?: string): string {
  if (!iso) return "unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function mapsLink(lat?: number, lon?: number): string | undefined {
  if (lat === undefined || lon === undefined) return undefined;
  return `https://www.google.com/maps?q=${lat.toFixed(5)},${lon.toFixed(5)}`;
}

/** Truncate an items array so its JSON stays under the character limit. */
export function fitToLimit<T>(items: T[], limit: number, render: (items: T[]) => string): {
  text: string;
  shown: number;
  truncated: boolean;
} {
  let shown = items.length;
  let text = render(items);
  while (text.length > limit && shown > 1) {
    shown = Math.max(1, Math.floor(shown / 2));
    text = render(items.slice(0, shown));
  }
  return { text, shown, truncated: shown < items.length };
}
