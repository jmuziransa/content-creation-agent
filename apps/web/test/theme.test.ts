// Frontend unit tests — audit TE-07 (theme tokens, audit WE-05).
//
// The regression guard for the palette: the point of the token block in
// `globals.css` is that the app has ONE palette. A test is the only thing
// that keeps it true — a code review cannot stop 400 scattered literals.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx?|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = [
  ...walk(path.join(WEB_ROOT, "app")),
  ...walk(path.join(WEB_ROOT, "components")),
  ...walk(path.join(WEB_ROOT, "lib"))
];

const globalsCss = fs.readFileSync(path.join(WEB_ROOT, "app", "globals.css"), "utf8");

/** The `:root { … }` block — where the palette is defined. */
function rootBlock(src: string): string {
  const m = src.match(/:root\s*\{([\s\S]*?)\n\}/);
  return m ? m[1] : "";
}

/** The `@theme inline { … }` block — where Tailwind is pointed at the palette. */
function themeBlock(src: string): string {
  const m = src.match(/@theme\s+inline\s*\{([\s\S]*?)\n\}/);
  return m ? m[1] : "";
}

test("theme: no hard-coded colour survives outside the token block", () => {
  // the per-mode identity palette is data, not theme: MODE_META concatenates
  // an alpha suffix onto each accent, which a CSS custom property cannot do
  const allowed = new Set([
    path.join(WEB_ROOT, "components", "mode-views.tsx")
  ]);

  const offenders: string[] = [];
  for (const file of files) {
    if (allowed.has(file)) continue;
    let src = fs.readFileSync(file, "utf8");
    if (file.endsWith("globals.css")) {
      // the palette definition itself is allowed to hold literals
      src = src.replace(/:root\s*\{[\s\S]*?\n\}/, "").replace(/@theme\s+inline\s*\{[\s\S]*?\n\}/, "");
    }
    const matches = src.match(/#[0-9a-fA-F]{3,8}\b/g);
    if (matches) {
      offenders.push(`${path.relative(WEB_ROOT, file)}: ${[...new Set(matches)].join(", ")}`);
    }
  }
  assert.deepEqual(offenders, [], `hard-coded colours found:\n${offenders.join("\n")}`);
});

test("theme: the token block declares every colour the app uses", () => {
  const root = rootBlock(globalsCss);
  assert.ok(root, "globals.css has no :root token block");
  for (const token of ["--canvas", "--canvas-raised", "--hairline", "--primary", "--on-canvas", "--error", "--ok"]) {
    assert.ok(root.includes(`${token}:`), `missing token ${token}`);
  }
});

test("theme: every Tailwind colour token resolves to a declared custom property", () => {
  const root = rootBlock(globalsCss);
  const theme = themeBlock(globalsCss);
  assert.ok(theme, "globals.css has no @theme inline block");
  let checked = 0;
  for (const m of theme.matchAll(/--color-([a-z0-9-]+):\s*var\(--([a-z0-9-]+)\)/g)) {
    assert.ok(root.includes(`--${m[2]}:`), `theme token --color-${m[1]} points at a missing --${m[2]}`);
    checked++;
  }
  assert.ok(checked >= 15, `only ${checked} theme tokens checked`);
});
