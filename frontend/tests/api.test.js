import assert from "node:assert/strict";
import { test } from "node:test";

const stored = new Map();
const dispatched = [];
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key),
  },
});
globalThis.MEDASSIST_API_BASE_URL = "https://medassist.invalid/api/";
globalThis.dispatchEvent = (event) => dispatched.push(event.type);

const { api, authStorage, AUTH_TOKEN_STORAGE_KEY } = await import("../api/client.js");

function fakeJson(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

test("client sends one API prefix, typed JSON and the current tab credential", async (t) => {
  authStorage.setToken("test-tab-token");
  t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(url, "https://medassist.invalid/api/rag/questions");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.Authorization, "Bearer test-tab-token");
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(request.body), { text: "Local test" });
    return fakeJson({ reason: null }, { status: 201 });
  });

  assert.deepEqual(await api.askQuestion({ text: "Local test" }), { reason: null });
});

test("rate limiting exposes the retry delay and later responses stay explicit", async (t) => {
  t.mock.method(globalThis, "fetch", async () => fakeJson({ detail: "Try again later" }, {
    status: 429, headers: { "Retry-After": "20" },
  }));
  await assert.rejects(api.askQuestion({ text: "Local test" }), {
    name: "ApiError",
    kind: "rate-limit",
    retryAfterMs: 20_000,
    message: "Try again later",
  });
});

test("an expired old-tab token does not delete the new tab's credential", async (t) => {
  authStorage.setToken("expiring-tab-one");
  stored.set(AUTH_TOKEN_STORAGE_KEY, "new-tab-two");
  dispatched.length = 0;

  t.mock.method(globalThis, "fetch", async (_url, request) => {
    const oldCredential = request.headers.Authorization === "Bearer expiring-tab-one";
    assert.ok(!request.headers.Authorization || oldCredential);
    return fakeJson({ detail: "Expired" }, { status: 401 });
  });

  await assert.rejects(api.me(), { kind: "authentication" });
  assert.equal(authStorage.getToken(), null);
  assert.equal(stored.get(AUTH_TOKEN_STORAGE_KEY), "new-tab-two");
  assert.deepEqual(dispatched, ["medassist:session-expired"]);
  await assert.rejects(api.me(), { kind: "authentication" });
  assert.deepEqual(dispatched, ["medassist:session-expired"]);
});

test("public authentication never includes a live or demo token", async (t) => {
  authStorage.setToken("test-live-token");
  authStorage.setToken("medassist_demo_patient_session");
  t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(url, "https://medassist.invalid/api/auth/login");
    assert.equal(request.headers.Authorization, undefined);
    return fakeJson({ detail: "Invalid email or password" }, { status: 401 });
  });
  dispatched.length = 0;
  await assert.rejects(api.login({ email: "test@example.org", password: "local-test-only" }), {
    kind: "authentication",
  });
  assert.equal(authStorage.getToken(), "test-live-token");
  assert.deepEqual(dispatched, []);
});

test("forum listing omits unselected filters", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://medassist.invalid/api/forum/topics?q=clinical+evidence");
    return fakeJson({ items: [], posting_enabled: false });
  });
  assert.deepEqual(await api.listForumTopics({ q: "clinical evidence", category: undefined }), { items: [], posting_enabled: false });
});
