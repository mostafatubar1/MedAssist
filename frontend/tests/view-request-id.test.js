import assert from "node:assert/strict";
import test from "node:test";
import { newRequestId } from "../utils/request-id.js";

test("request ID uses the native UUID generator when available", () => {
  const expected = "91699f4a-a503-4d5b-b14f-30ad873804b8";
  assert.equal(newRequestId({ randomUUID: () => expected }), expected);
});

test("HTTP fallback sets UUIDv4 version and variant bits on random bytes", () => {
  const random = { getRandomValues: (bytes) => bytes.fill(255) };
  assert.equal(newRequestId(random), "ffffffff-ffff-4fff-bfff-ffffffffffff");
});
