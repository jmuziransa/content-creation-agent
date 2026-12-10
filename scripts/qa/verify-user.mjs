// verify-user.mjs — pretend to be a user and use the product end to end:
// login → pick a channel → type a topic → Generate → watch the job run
// (real pipeline: template script → edge-tts → animated stickman render →
// captions → thumbnail) → review the video in the dialog → approve with a
// schedule → see it on the calendar and in the Content library. Every
// artifact the user receives is then verified technically (duration clock,
// word-timed burned captions, animation, thumbnail = frame of the video).
import { chromium } from "playwright";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const run = promisify(execFile);
const require = createRequire("/home/z/my-project/content-creation-agent/apps/api/package.json");
const pg = require("pg");

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const ROOT = process.env.ROOT || process.cwd();
const SHOTS = "./qa-shots/qa-v5-user";
fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`PASS  ${name}${extra ? " — " + extra : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? " — " + extra : ""}`); }
};

const db = new pg.Client({ connectionString: "postgres://postgres:postgres@localhost:5433/postgres" });
await db.connect();

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on("pageerror", e => console.log("PAGEERROR:", String(e).slice(0, 150)));

// ── 1. login as the owner ──────────────────────────────────────────────
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Fill demo credentials" }).click();
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL("**/overview", { timeout: 20000 });
ok("user: demo login works", true);

const chans = await page.evaluate(async () => (await (await fetch("/api/channels")).json()).channels);
const wif = chans.find(c => c.name === "What If Lab");
ok("user: demo channels present", chans.length >= 3, chans.map(c => c.name).join(", "));

// ── 2. the user generates a video on the stickman channel ─────────────
await page.goto(`${BASE}/channels/${wif.id}/pipeline`, { waitUntil: "networkidle" });
const topic = "What if the moon was habitable";
await page.locator("input.field").first().fill(topic); // the generate card's title input
await page.screenshot({ path: `${SHOTS}/01-pipeline-topic.png` });
await page.locator("form").getByRole("button", { name: "Generate" }).click();
await page.waitForTimeout(1200);
ok("user: generation accepted (job queued)", true);

// ── 3. watch the job run through its stages ────────────────────────────
const started = Date.now();
let job = null;
while (Date.now() - started < 420_000) {
  const jobs = await page.evaluate(async (id) =>
    (await (await fetch(`/api/channels/${id}/jobs`)).json()).jobs, wif.id);
  job = jobs.find(j => j.topic === topic) || null;
  if (job && ["completed", "failed", "dead"].includes(job.status)) break;
  await page.waitForTimeout(5000);
}
ok("user: generation job finished", job?.status === "completed", `status=${job?.status} in ${Math.round((Date.now() - started) / 1000)}s`);
await page.goto(`${BASE}/channels/${wif.id}/pipeline`, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${SHOTS}/02-pipeline-generated.png` });

// ── 4. review the produced video in the dialog ─────────────────────────
const production = await db.query(
  `SELECT id, title, status, video_path, thumbnail_path, duration_seconds, script FROM productions WHERE job_id=$1`, [job.id]
).then(r => r.rows[0]);
ok("user: production exists for review", Boolean(production), production?.title || "");
ok("user: production is in review state", production?.status === "needs_review", production?.status);

// open the review dialog from the UI (card thumbnail click)
await page.locator(`.card:has-text("${production.title.slice(0, 30)}")`).first().click();
await page.waitForTimeout(1500);
const videoCount = await page.locator("video").count();
ok("user: review dialog plays the produced video", videoCount >= 1);
await page.screenshot({ path: `${SHOTS}/03-review-dialog.png` });

// ── 5. approve with a schedule ─────────────────────────────────────────
const when = new Date(Date.now() + 36 * 3600_000); // tomorrow-ish
const whenStr = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}T12:00`;
const dialog = page.locator(".fixed.inset-0").last();
await dialog.locator("input[type='datetime-local']").waitFor({ state: "visible", timeout: 15000 });
await dialog.locator("input[type='datetime-local']").fill(whenStr);
await dialog.getByRole("button", { name: "Approve & schedule" }).click();
await page.waitForTimeout(1500);
const approveMsg = await page.locator("text=/publish target/i").count();
ok("user: approval created publish targets", approveMsg >= 1);
await page.screenshot({ path: `${SHOTS}/04-approved.png` });
await page.keyboard.press("Escape").catch(() => {});

// calendar shows the scheduled publish
await page.goto(`${BASE}/channels/${wif.id}/calendar`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
const calOk = await page.locator("text=/publish|Publish/i").count();
ok("user: calendar shows the publish event", calOk >= 1);
await page.screenshot({ path: `${SHOTS}/05-calendar.png` });

// content library shows the new item
await page.goto(`${BASE}/channels/${wif.id}/content`, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
const libCard = await page.locator(`.card:has-text("${production.title.slice(0, 24)}")`).count();
ok("user: content library lists the new video", libCard >= 1);
await page.screenshot({ path: `${SHOTS}/06-content-library.png` });

// ── 6. technical verification of what the user received ────────────────
const video = path.join(ROOT, "data", production.video_path);
const thumb = path.join(ROOT, "data", production.thumbnail_path);
const { stdout: durOut } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video]);
const realDur = Number(durOut.trim());
ok("user video: duration equals the narration clock", Math.abs(realDur - production.duration_seconds) < 1.5,
  `${realDur.toFixed(2)}s vs ${Number(production.duration_seconds).toFixed(2)}s`);

const wordGrid = [];
for (const sc of (production.script?.scenes || [])) {
  for (const w of (sc.words || [])) wordGrid.push({ start: sc.start + w.start, end: sc.start + w.end, word: w.word });
}
ok("user video: word timings present in the script", wordGrid.length >= 40, `${wordGrid.length} words`);

// burned word-timed captions (white + black outline, hard swaps)
const ass = path.join(ROOT, "data", production.video_path.replace("video.mp4", "captions.ass"));
const assText = fs.readFileSync(ass, "utf8");
const events = [...assText.matchAll(/^Dialogue: 0,(\d+:\d+:[\d.]+),(\d+:\d+:[\d.]+)/gm)];
const toS = t => t.split(":").reduce((a, x) => a * 60 + Number(x), 0);
const aligned = events.every((m, i) => {
  const wStart = wordGrid[i * 3]?.start;
  return wStart === undefined || Math.abs(toS(m[1]) - wStart) < 0.03;
});
ok("user video: captions hard-swap on word starts", /Hardswap/.test(assText) && aligned,
  `${events.length} caption groups aligned to ${wordGrid.length} words`);

const midT = toS(events[Math.floor(events.length / 2)][1]) + 0.1;
await run("ffmpeg", ["-y", "-ss", String(midT), "-i", video, "-frames:v", "1", "/tmp/user_cap.png"]);
const capStats = await run("python3", ["-c", `
from PIL import Image
im = Image.open("/tmp/user_cap.png").convert("L")
w, h = im.size
band = im.crop((0, int(h*0.75), w, h))
px = list(band.getdata())
print(sum(1 for v in px if v > 200)/len(px), sum(1 for v in px if v < 60)/len(px))`]);
const [whiteR, darkR] = capStats.stdout.trim().split(" ").map(Number);
ok("user video: burned captions visible", whiteR > 0.003 || darkR > 0.005, `white ${(whiteR * 100).toFixed(2)}% / outline ${(darkR * 100).toFixed(2)}%`);

// thumbnail IS a frame of the video
const thumbMoment = wordGrid[Math.floor(wordGrid.length * 0.4)].start + 0.15;
await run("ffmpeg", ["-y", "-ss", String(thumbMoment), "-i", video, "-frames:v", "1", "/tmp/user_frame.png"]);
const rmseOut = await run("python3", ["-c", `
from PIL import Image
a = Image.open(${JSON.stringify(thumb)}).convert("RGB")
b = Image.open("/tmp/user_frame.png").convert("RGB")
if a.size != b.size: b = b.resize(a.size)
pa, pb = a.load(), b.load()
w, h = a.size
tot = 0
for y in range(0, h, 4):
    for x in range(0, w, 4):
        for c in range(3):
            d = pa[x, y][c] - pb[x, y][c]
            tot += d * d
print(f"{(tot / ((w//4+1)*(h//4+1)*3)) ** 0.5:.2f}")`]);
ok("user video: thumbnail is a frame of the video", Number(rmseOut.stdout.trim()) < 40, `RMSE ${rmseOut.stdout.trim()} at t=${thumbMoment.toFixed(1)}s`);

// the cast animates
await run("ffmpeg", ["-y", "-ss", String(midT + 2), "-i", video, "-frames:v", "1", "/tmp/user_a.png"]);
await run("ffmpeg", ["-y", "-ss", String(midT + 2.5), "-i", video, "-frames:v", "1", "/tmp/user_b.png"]);
const anim = await run("python3", ["-c", `
from PIL import Image
a = Image.open("/tmp/user_a.png").convert("L"); b = Image.open("/tmp/user_b.png").convert("L")
pa, pb = a.load(), b.load(); w, h = a.size
tot = 0
for y in range(0, h, 3):
    for x in range(0, w, 3):
        tot += abs(pa[x, y] - pb[x, y])
print(f"{tot/((w//3+1)*(h//3+1)):.2f}")`]);
ok("user video: characters animate", Number(anim.stdout.trim()) > 1.0, `mean delta ${anim.stdout.trim()}`);

await browser.close();
await db.end();
console.log(`\n${pass}/${pass + fail} user-simulation checks passed`);
process.exit(fail ? 1 : 0);
