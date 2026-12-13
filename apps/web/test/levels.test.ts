// Frontend unit tests — audit TE-07 (notification levels, audit WE-06).

import test from "node:test";
import assert from "node:assert/strict";

import { LEVEL_LABEL, levelDotClass, levelLabel } from "../lib/levels.ts";

test("levels: every level has a word, not just a colour", () => {
  assert.equal(levelLabel("error"), "Error");
  assert.equal(levelLabel("warn"), "Warning");
  assert.equal(levelLabel("success"), "Success");
  assert.equal(levelLabel("info"), "Information");
  assert.equal(levelLabel(undefined), "Information");
  assert.equal(levelLabel("nonsense"), "Information");
});

test("levels: the label table covers the levels the API emits", () => {
  for (const level of ["error", "warn", "success", "info"]) {
    assert.ok(LEVEL_LABEL[level], `no label for ${level}`);
  }
});

test("levels: each level has its own colour", () => {
  const classes = ["error", "warn", "success", "info"].map(levelDotClass);
  assert.equal(new Set(classes).size, 4, `levels share a colour: ${classes.join(", ")}`);
});
