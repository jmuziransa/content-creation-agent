// Frontend unit tests — audit TE-07.
//
// Every test in the repo was API-side: `find apps/web -name '*.test.*'`
// returned nothing, so a broken colour token, a mis-mapped notification link
// or a raw SQLSTATE on screen could not fail a build.
//
// These run under `node --test` with Node's built-in type stripping (Node
// 22.18+ enables it by default), so there is no test framework to install
// and no bundler in the loop. They cover the pure modules the web app
// actually renders with; anything that needs a DOM is covered by the
// Playwright smoke script in apps/web/e2e.

import test from "node:test";
import assert from "node:assert/strict";

import { friendly } from "../lib/errors.ts";

test("errors: a SQLSTATE never reaches the screen", () => {
  assert.equal(friendly("23505"), "That already exists.");
  assert.equal(
    friendly("duplicate key value violates unique constraint \"provider_configs_pkey\""),
    "That already exists."
  );
  assert.equal(
    friendly("insert or update on table \"productions\" violates foreign key constraint \"productions_channel_id_fkey\""),
    "That record is still referenced elsewhere."
  );
});

test("errors: a command line is not shown to a person", () => {
  const msg = friendly("ffmpeg exited with code 1: /usr/bin/ffmpeg -i /tmp/source.mp4 -vf scale=1080:1920");
  assert.ok(!/ffmpeg/i.test(msg), `leaked a command line: ${msg}`);
  assert.match(msg, /media step failed/i);
});

test("errors: transport failures are explained", () => {
  assert.match(friendly("fetch failed"), /can't reach the api/i);
  assert.match(friendly("request timed out"), /too long/i);
  assert.match(friendly("Authentication required"), /session expired/i);
  assert.match(friendly("forbidden: viewer cannot do that"), /permission/i);
});

test("errors: long messages are truncated, short ones are untouched", () => {
  assert.equal(friendly(""), "Something went wrong.");
  assert.equal(friendly("channel name already taken"), "channel name already taken");
  const long = "x".repeat(400);
  const out = friendly(long);
  assert.ok(out.length < 200, `not truncated: ${out.length}`);
  assert.ok(out.endsWith("…"));
});
