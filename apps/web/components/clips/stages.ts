// Clip Studio progress model.
//
// Audit CS-U4: this used to live inside the 637-line page component, which
// meant the stage vocabulary was defined in the same file as the form that
// posts the import. The data is now its own module: one place to change a
// stage name, and the page no longer has to know how a progress bar works.

export const STAGE_LABELS: Record<string, string> = {
  queued: "queued…",
  meta: "Fetching video info…",
  subs: "Reading subtitles…",
  download: "Downloading video…",
  probe: "Probing uploaded file…",
  analyse: "Scoring moments…",
  cut: "Cutting clips…",
  done: "Finishing up…"
};

// ordered stages + the % the bar shows when a stage begins
export const URL_STAGES = ["queued", "meta", "subs", "download", "analyse", "cut", "done"];
export const UPLOAD_STAGES = ["queued", "probe", "analyse", "cut", "done"];
export const STAGE_PCT: Record<string, number> = {
  queued: 3, meta: 12, subs: 28, download: 55, probe: 40, analyse: 75, cut: 90, done: 100
};

export const SHORT_STAGE: Record<string, string> = {
  queued: "queued", meta: "info", subs: "subtitles", download: "download",
  probe: "probe", analyse: "analyse", cut: "cut", done: "done"
};

export function fmtDur(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m ? `${m}:${String(sec).padStart(2, "0")}` : `${sec}s`;
}
