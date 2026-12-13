const DATE_OPTS = { month: "short", day: "numeric", timeZone: "UTC" };
const DATE_LONG_OPTS = { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" };
const DATETIME_OPTS = {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
};
const TIME_OPTS = { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" };

export function fmtMoney(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  return `$${Number(n).toFixed(digits)}`;
}

export function fmtCompact(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(Math.round(v));
}

export function fmtDuration(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (!s) return "—";
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return m > 0 ? `${m}:${String(sec).padStart(2, "0")}` : `${sec}s`;
}

export function fmtWatchTime(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (!s) return "—";
  const h = Math.floor(s / 3600);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h >= 1) return `${h}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 60)}m`;
}

export function fmtDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", DATE_OPTS);
}

export function fmtDateLong(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", DATE_LONG_OPTS);
}

export function fmtDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", DATETIME_OPTS);
}

export function fmtTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", TIME_OPTS);
}

export function fmtPct(n, digits = 0) {
  if (n === null || n === undefined) return "—";
  return `${(Number(n) * 100).toFixed(digits)}%`;
}

export function initials(name = "") {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}