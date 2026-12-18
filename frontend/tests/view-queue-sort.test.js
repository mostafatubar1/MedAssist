import assert from "node:assert/strict";
import test from "node:test";
import { queueSort } from "../dashboard/queue-sort.js";

const rows = [
  { id: "b", created_at: "2026-12-18T08:00:00Z", status: "pending", urgency: "urgent" },
  { id: "a", created_at: "2026-12-18T08:00:00Z", status: "pending", urgency: "urgent" },
  { id: "c", created_at: "2026-12-18T10:00:00Z", status: "answered", urgency: "routine" },
  { id: "d", created_at: "2026-12-18T09:00:00Z", status: "failed", urgency: "priority" },
  { id: "e", created_at: "2026-12-18T11:00:00Z", status: "answered" },
];
const order = (key) => [...rows].sort(queueSort[key]).map(({ id }) => id);

test("newest and oldest sort by time and provide deterministic ID ties", () => {
  assert.deepEqual(order("newest"), ["e", "c", "d", "a", "b"]);
  assert.deepEqual(order("oldest"), ["b", "a", "d", "c", "e"]);
});

test("status grouping uses newest-first order within a status", () => {
  assert.deepEqual(order("status"), ["e", "c", "d", "a", "b"]);
});

test("demo urgency orders urgent, priority, then routine and missing", () => {
  assert.deepEqual(order("urgency"), ["a", "b", "d", "e", "c"]);
});
