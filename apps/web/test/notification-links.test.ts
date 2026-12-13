// Frontend unit tests — audit TE-07 (notification routing, audit IN-06).

import test from "node:test";
import assert from "node:assert/strict";

import { hrefFor, notificationData } from "../lib/notification-links.ts";

test("notifications: a clip event lands on the import", () => {
  assert.equal(
    hrefFor({ type: "clip_ready", data: { import_id: "imp_1" } }),
    "/clips?import=imp_1"
  );
});

test("notifications: a publish event lands on the production row", () => {
  assert.equal(
    hrefFor({ type: "publish_failed", channel_id: "ch_1", data: { production_id: "pr_9" } }),
    "/channels/ch_1/pipeline?production=pr_9"
  );
  assert.equal(
    hrefFor({ type: "job_dead", channel_id: "ch_1", data: { production_id: "pr_9" } }),
    "/channels/ch_1/pipeline?production=pr_9"
  );
});

test("notifications: a publish event without a production still lands on the pipeline", () => {
  assert.equal(
    hrefFor({ type: "publish_failed", channel_id: "ch_1", data: {} }),
    "/channels/ch_1/pipeline"
  );
});

test("notifications: review events land on the pipeline, providers on the platform panel", () => {
  assert.equal(hrefFor({ type: "review_required", channel_id: "ch_1" }), "/channels/ch_1/pipeline");
  assert.equal(
    hrefFor({ type: "provider_failing", channel_id: "ch_1" }),
    "/channels/ch_1/settings?section=platforms"
  );
});

test("notifications: anything else lands on the channel overview", () => {
  assert.equal(hrefFor({ type: "info", channel_id: "ch_1" }), "/channels/ch_1/overview");
});

test("notifications: without a channel there is nowhere to go", () => {
  assert.equal(hrefFor({ type: "info" }), null);
  assert.equal(hrefFor({ type: "publish_failed" }), null);
});

test("notifications: the data column may arrive as a JSON string", () => {
  const n = { type: "publish_failed", channel_id: "ch_1", data: JSON.stringify({ production_id: "pr_3" }) };
  assert.equal(hrefFor(n), "/channels/ch_1/pipeline?production=pr_3");
  assert.deepEqual(notificationData(n), { production_id: "pr_3" });
});

test("notifications: unparseable data does not throw", () => {
  assert.deepEqual(notificationData({ data: "{not json" }), {});
  assert.equal(hrefFor({ type: "info", channel_id: "ch_1", data: "{not json" }), "/channels/ch_1/overview");
});
