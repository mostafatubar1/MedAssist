import test from "node:test";
import assert from "node:assert/strict";
import {
  BODY_MAP_PAIN_TYPES,
  bodyMapOnboardingPath,
  clearBodyMapContext,
  markBodyMapSeen,
  parseBodyMapContext,
  readBodyMapContext,
  saveBodyMapContext,
} from "../body_map/storage.js";

class SessionStore {
  data = new Map();
  blocked = false;
  get length() { if (this.blocked) throw new Error("storage denied"); return this.data.size; }
  getItem(key) { if (this.blocked) throw new Error("storage denied"); return this.data.get(key) ?? null; }
  setItem(key, value) { if (this.blocked) throw new Error("storage denied"); this.data.set(key, String(value)); }
  removeItem(key) { if (this.blocked) throw new Error("storage denied"); this.data.delete(key); }
  key(index) { if (this.blocked) throw new Error("storage denied"); return [...this.data.keys()][index] ?? null; }
}

class LocalStore extends SessionStore {}

globalThis.sessionStorage = new SessionStore();
globalThis.localStorage = new LocalStore();

const catalog = [
  { id: "left-knee", label: "Left knee" },
  { id: "right-palm", label: "Right palm" },
];
const context = {
  createdAt: "2026-12-14T12:30:00.000Z",
  areas: [
    { id: "left-knee", region: "Left knee", painType: "Aching", severity: 5, duration: "  2 days  " },
    { id: "right-palm", region: "Right palm", painType: "Other", severity: 10, duration: "today" },
  ],
};

test("canonical parser checks catalog identity and normalizes bounded fields", () => {
  assert.deepEqual(parseBodyMapContext(context, catalog), {
    createdAt: context.createdAt,
    areas: [
      { id: "left-knee", region: "Left knee", painType: "Aching", severity: 5, duration: "2 days" },
      { id: "right-palm", region: "Right palm", painType: "Other", severity: 10, duration: "today" },
    ],
  });
  assert.deepEqual(BODY_MAP_PAIN_TYPES, ["Aching", "Burning", "Cramping", "Pressure", "Sharp", "Tingling", "Other"]);
});

test("parser rejects malformed timestamps, unknown or duplicate IDs, mismatched labels and invalid details", () => {
  const invalid = [
    { ...context, createdAt: "not a date" },
    { ...context, areas: [{ ...context.areas[0], id: "unknown" }] },
    { ...context, areas: [context.areas[0], { ...context.areas[1], id: "left-knee", region: "Left knee" }] },
    { ...context, areas: [{ ...context.areas[0], region: "Right knee" }] },
    { ...context, areas: [{ ...context.areas[0], painType: "Diagnosis" }] },
    { ...context, areas: [{ ...context.areas[0], severity: "5" }] },
    { ...context, areas: [{ ...context.areas[0], severity: 1.5 }] },
    { ...context, areas: [{ ...context.areas[0], severity: 0 }] },
    { ...context, areas: [{ ...context.areas[0], duration: "  " }] },
    { ...context, areas: [{ ...context.areas[0], duration: "x".repeat(81) }] },
  ];
  for (const candidate of invalid) assert.equal(parseBodyMapContext(candidate, catalog), null);
});

test("context is scoped to the current user and explicit removal stays removed", () => {
  clearBodyMapContext();
  assert.ok(saveBodyMapContext("patient-a", context, catalog));
  assert.ok(saveBodyMapContext("patient-b", { ...context, areas: [context.areas[1]] }, catalog));
  assert.equal(readBodyMapContext("patient-a", catalog).areas[0].id, "left-knee");
  assert.equal(readBodyMapContext("patient-b", catalog).areas[0].id, "right-palm");

  clearBodyMapContext("patient-a");
  assert.equal(readBodyMapContext("patient-a", catalog), null);
  assert.equal(readBodyMapContext("patient-b", catalog).areas[0].id, "right-palm");
});

test("blocked tab storage retains current tab context in memory and logout clears it", () => {
  clearBodyMapContext();
  sessionStorage.blocked = true;
  assert.ok(saveBodyMapContext("patient-a", context, catalog));
  assert.equal(readBodyMapContext("patient-a", catalog).areas.length, 2);
  clearBodyMapContext();
  assert.equal(readBodyMapContext("patient-a", catalog), null);
  sessionStorage.blocked = false;
});

test("medassist:session-ended clears user contexts even when map is not mounted", async () => {
  const previous = globalThis.addEventListener;
  const listeners = new Map();
  globalThis.addEventListener = (type, listener) => listeners.set(type, listener);
  try {
    const isolated = await import(`../body_map/storage.js?session-cleanup=${Date.now()}`);
    assert.ok(isolated.saveBodyMapContext("patient-a", context, catalog));
    listeners.get("medassist:session-ended")();
    assert.equal(isolated.readBodyMapContext("patient-a", catalog), null);
  } finally {
    if (previous) globalThis.addEventListener = previous;
    else delete globalThis.addEventListener;
  }
});

test("onboarding-seen state remains keyed to the user", () => {
  assert.equal(bodyMapOnboardingPath({ id: "patient-new", role: "patient" }), "/patient/body-map?onboarding=1");
  markBodyMapSeen("patient-new");
  assert.equal(bodyMapOnboardingPath({ id: "patient-new", role: "patient" }), null);
  assert.equal(bodyMapOnboardingPath({ id: "patient-other", role: "patient" }), "/patient/body-map?onboarding=1");
});
