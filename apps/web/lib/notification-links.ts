// Where a notification links to (audit IN-06).
//
// The API writes the identifiers of the exact row an event is about into the
// notification's `data` column, so the inbox can land on that row instead of
// on the channel dashboard. Kept out of `app/notifications/page.tsx` because
// Next.js page modules may only export the page itself.

export function notificationData(n: any): Record<string, any> {
  let d: any = n?.data || {};
  if (typeof d === "string") {
    try { d = JSON.parse(d); } catch { d = {}; }
  }
  return d && typeof d === "object" ? d : {};
}

export function hrefFor(n: any): string | null {
  const d = notificationData(n);
  const type = String(n?.type || "");
  const channelId = n?.channel_id;
  if (type.startsWith("clip") && d.import_id) return `/clips?import=${encodeURIComponent(d.import_id)}`;
  if (!channelId) return null;
  const base = `/channels/${channelId}`;
  if (type.startsWith("publish") || type === "job_dead") {
    return `${base}/pipeline${d.production_id ? `?production=${encodeURIComponent(d.production_id)}` : ""}`;
  }
  if (type.includes("review")) return `${base}/pipeline`;
  // a failing provider is fixed on the platforms panel, not on the dashboard
  if (type === "provider_failing") return `${base}/settings?section=platforms`;
  return `${base}/overview`;
}
