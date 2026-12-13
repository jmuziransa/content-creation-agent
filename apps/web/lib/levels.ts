// Notification / job levels, as words.
//
// Audit WE-06: severity was communicated by a coloured dot alone, so a
// screen-reader user could not tell an error from an informational item.
// Every place that renders a level now pairs the colour with this text.

export const LEVEL_LABEL: Record<string, string> = {
  error: "Error",
  warn: "Warning",
  success: "Success",
  info: "Information",
};

export function levelLabel(level: string | null | undefined): string {
  return LEVEL_LABEL[String(level || "")] || LEVEL_LABEL.info;
}

/** Tailwind class for the level dot, shared so it cannot drift per screen. */
export function levelDotClass(level: string | null | undefined): string {
  switch (String(level || "")) {
    case "error": return "bg-error";
    case "warn": return "bg-warn";
    case "success": return "bg-ok";
    default: return "bg-hairline-warm";
  }
}
