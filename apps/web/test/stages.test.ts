// Frontend unit tests — audit TE-07 (Clip Studio stage model).

import test from "node:test";
import assert from "node:assert/strict";

import {
  STAGE_LABELS,
  STAGE_PCT,
  SHORT_STAGE,
  URL_STAGES,
  UPLOAD_STAGES,
  fmtDur
} from "../components/clips/stages.ts";

test("clip stages: every stage in a pipeline has a label and a percentage", () => {
  for (const stage of [...URL_STAGES, ...UPLOAD_STAGES]) {
    assert.ok(STAGE_LABELS[stage], `no label for stage ${stage}`);
    assert.ok(SHORT_STAGE[stage], `no short label for stage ${stage}`);
    assert.equal(typeof STAGE_PCT[stage], "number", `no percentage for stage ${stage}`);
  }
});

test("clip stages: the percentage never goes backwards", () => {
  const pcts = URL_STAGES.map(s => STAGE_PCT[s]);
  for (let i = 1; i < pcts.length; i++) {
    assert.ok(pcts[i] > pcts[i - 1], `stage ${URL_STAGES[i]} (${pcts[i]}) is not past ${URL_STAGES[i - 1]} (${pcts[i - 1]})`);
  }
  assert.equal(STAGE_PCT.done, 100);
});

test("clip stages: an upload skips the URL-only stages", () => {
  assert.ok(!UPLOAD_STAGES.includes("download"));
  assert.ok(!UPLOAD_STAGES.includes("subs"));
  assert.ok(UPLOAD_STAGES.includes("probe"));
  assert.equal(UPLOAD_STAGES[0], "queued");
  assert.equal(UPLOAD_STAGES[UPLOAD_STAGES.length - 1], "done");
});

test("clip stages: durations are formatted for a human", () => {
  assert.equal(fmtDur(0), "0s");
  assert.equal(fmtDur(45), "45s");
  assert.equal(fmtDur(60), "1:00");
  assert.equal(fmtDur(125), "2:05");
});
