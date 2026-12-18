export const DEMO_DATA_ENABLED = import.meta.env?.VITE_ENABLE_DEMO_DATA === "true";

const defaultApiOrigin = import.meta.env?.DEV ? "" : "http://localhost:8000";
const origin = globalThis.MEDASSIST_API_BASE_URL ?? import.meta.env?.VITE_API_BASE_URL ?? defaultApiOrigin;
export const API_BASE_URL = origin.trim().replace(/\/+$/, "").replace(/\/api$/, "");

export const BODY_MAP_CONTEXT_KEY = "medassist_body_map_context";

export const PATIENT_ID_INTEGRATION_GAP =
  "Your patient profile could not be linked to this account. Contact the administrator.";
