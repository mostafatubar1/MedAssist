import { BODY_MAP_CONTEXT_KEY } from "../config.js";

const ONBOARDING_PREFIX = "medassist:body-map-seen:";
const CONTEXT_PREFIX = `${BODY_MAP_CONTEXT_KEY}:`;
const seenInMemory = new Set();
const contextsInMemory = new Map();
export const BODY_MAP_PAIN_TYPES = Object.freeze([
  "Aching", "Burning", "Cramping", "Pressure", "Sharp", "Tingling", "Other",
]);

function ownerKey(userId) {
  return typeof userId === "string" && userId ? `${CONTEXT_PREFIX}${encodeURIComponent(userId)}` : null;
}

export function bodyMapOnboardingPath(user) {
  if (!user || user.role !== "patient" || hasSeenBodyMap(user.id)) return null;
  return "/patient/body-map?onboarding=1";
}

export function hasSeenBodyMap(userId) {
  if (!userId) return true;
  if (seenInMemory.has(userId)) return true;
  try {
    if (globalThis.localStorage.getItem(`${ONBOARDING_PREFIX}${userId}`) === "1") return true;
  } catch { /* Continue to the session fallback. */ }
  try { return globalThis.sessionStorage.getItem(`${ONBOARDING_PREFIX}${userId}`) === "1"; }
  catch { return false; }
}

export function markBodyMapSeen(userId) {
  if (!userId) return;
  seenInMemory.add(userId);
  try { globalThis.localStorage.setItem(`${ONBOARDING_PREFIX}${userId}`, "1"); }
  catch { /* The in-memory and session fallbacks still allow this visit to continue. */ }
  try { globalThis.sessionStorage.setItem(`${ONBOARDING_PREFIX}${userId}`, "1"); }
  catch { /* The in-memory fallback remains available for this page. */ }
}

export function parseBodyMapContext(candidate, regionCatalog) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  if (!Array.isArray(regionCatalog) || !Array.isArray(candidate.areas) || candidate.areas.length < 1 || candidate.areas.length > 256) return null;
  if (typeof candidate.createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(candidate.createdAt)) return null;
  const createdMillis = Date.parse(candidate.createdAt);
  if (!Number.isFinite(createdMillis)) return null;
  const catalog = new Map(regionCatalog.filter((item) => item && typeof item.id === "string" && typeof item.label === "string").map((item) => [item.id, item.label]));
  const seen = new Set();
  const areas = [];
  for (const area of candidate.areas) {
    if (!area || typeof area !== "object" || Array.isArray(area)) return null;
    if (typeof area.id !== "string" || !catalog.has(area.id) || seen.has(area.id)) return null;
    const label = catalog.get(area.id);
    if (area.region !== label || !BODY_MAP_PAIN_TYPES.includes(area.painType)) return null;
    if (typeof area.severity !== "number" || !Number.isInteger(area.severity) || area.severity < 1 || area.severity > 10) return null;
    if (typeof area.duration !== "string") return null;
    const duration = area.duration.trim();
    if (!duration || duration.length > 80) return null;
    seen.add(area.id);
    areas.push({ id: area.id, region: label, painType: area.painType, severity: area.severity, duration });
  }
  return { createdAt: new Date(createdMillis).toISOString(), areas };
}

export function readBodyMapContext(userId, regionCatalog) {
  // Drop the pre-user-scoped key instead of risking a cross-account restore.
  try { globalThis.sessionStorage.removeItem(BODY_MAP_CONTEXT_KEY); } catch { /* Storage may be blocked. */ }
  if (!ownerKey(userId)) return null;
  const inMemory = contextsInMemory.get(userId);
  if (inMemory) {
    const parsed = parseBodyMapContext(inMemory, regionCatalog);
    if (parsed) return parsed;
    contextsInMemory.delete(userId);
  }
  let raw = null;
  try { raw = globalThis.sessionStorage.getItem(ownerKey(userId)); }
  catch { return null; }
  if (!raw) return null;
  try {
    const parsed = parseBodyMapContext(JSON.parse(raw), regionCatalog);
    if (parsed) {
      contextsInMemory.set(userId, parsed);
      return parsed;
    }
  } catch { /* Discard malformed restored data below. */ }
  try { globalThis.sessionStorage.removeItem(ownerKey(userId)); } catch { /* Best effort cleanup. */ }
  return null;
}

export function saveBodyMapContext(userId, candidate, regionCatalog) {
  const key = ownerKey(userId);
  const parsed = parseBodyMapContext(candidate, regionCatalog);
  if (!key || !parsed) return null;
  contextsInMemory.set(userId, parsed);
  try { globalThis.sessionStorage.setItem(key, JSON.stringify(parsed)); }
  catch { /* The in-memory copy lasts until this tab closes or the session ends. */ }
  return parsed;
}

export function clearBodyMapContext(userId) {
  try { globalThis.sessionStorage.removeItem(BODY_MAP_CONTEXT_KEY); } catch { /* Storage may be blocked. */ }
  if (userId == null) {
    contextsInMemory.clear();
    try {
      for (let index = globalThis.sessionStorage.length - 1; index >= 0; index -= 1) {
        const key = globalThis.sessionStorage.key(index);
        if (key?.startsWith(CONTEXT_PREFIX)) globalThis.sessionStorage.removeItem(key);
      }
    } catch { /* In-memory context is still cleared. */ }
    return;
  }
  contextsInMemory.delete(userId);
  try { globalThis.sessionStorage.removeItem(ownerKey(userId)); } catch { /* In-memory context is still cleared. */ }
}

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("medassist:session-ended", () => clearBodyMapContext());
}
