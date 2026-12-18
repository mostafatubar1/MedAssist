import { API_BASE_URL } from "../config.js";

export const AUTH_TOKEN_STORAGE_KEY = "medassist_token";
const DEMO_USER_KEY = "medassist_demo_user";
const kinds = {
  400: "validation",
  401: "authentication",
  403: "authorization",
  404: "not-found",
  409: "conflict",
  422: "validation",
  429: "rate-limit",
  501: "unavailable",
  503: "unavailable",
};

let memoryToken;
let memoryDemoUser;

export class ApiError extends Error {
  constructor(message, kind, status = null, retryAfterMs = null) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export const authStorage = {
  getToken() {
    if (memoryToken !== undefined) return memoryToken;
    try {
      const token = globalThis.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
      if (token?.startsWith("medassist_demo_")) {
        globalThis.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
        memoryToken = null;
      } else {
        memoryToken = token;
      }
    } catch {
      memoryToken = null;
    }
    return memoryToken;
  },
  setToken(token) {
    if (typeof token !== "string" || !token || token.startsWith("medassist_demo_")) return;
    memoryToken = token;
    try {
      globalThis.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } catch {
      // Sign-in stays available for this tab when browser storage is blocked.
    }
  },
  clearToken() {
    const token = this.getToken();
    memoryToken = null;
    try {
      if (token && globalThis.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) === token) {
        globalThis.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      }
    } catch {
      // The tab no longer has a credential.
    }
  },
  invalidateSession() {
    memoryToken = null;
  },
};

export const demoStorage = {
  getUser() {
    if (memoryDemoUser !== undefined) return memoryDemoUser;
    try {
      return JSON.parse(globalThis.sessionStorage.getItem(DEMO_USER_KEY));
    } catch {
      return null;
    }
  },
  setUser(user) {
    try {
      globalThis.sessionStorage.setItem(DEMO_USER_KEY, JSON.stringify(user));
      memoryDemoUser = undefined;
    } catch {
      memoryDemoUser = user;
    }
  },
  clearUser() {
    try {
      globalThis.sessionStorage.removeItem(DEMO_USER_KEY);
      memoryDemoUser = undefined;
    } catch {
      memoryDemoUser = null;
    }
  },
};

function readableDetail(body, fallback) {
  if (!body || typeof body !== "object") return fallback;
  if (typeof body.detail === "string") return body.detail;
  if (Array.isArray(body.detail)) {
    const messages = body.detail.map((item) => item?.msg).filter((message) => typeof message === "string");
    if (messages.length) return messages.join(" ");
  }
  return fallback;
}

function retryDelay(value) {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

async function request(path, { method = "GET", body, signal, publicRequest = false } = {}) {
  const token = publicRequest ? null : authStorage.getToken();
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, {
      method,
      signal,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("The MedAssist service could not be reached. Check your connection and try again.", "network");
  }

  if (!response.ok) {
    const kind = kinds[response.status] ?? (response.status >= 500 ? "server" : "unknown");
    const fallback = kind === "unavailable"
      ? "This feature is currently unavailable."
      : `The request failed (${response.status}).`;
    const detail = await response.json().catch(() => null);
    if (response.status === 401 && token && authStorage.getToken() === token) {
      authStorage.clearToken();
      globalThis.dispatchEvent?.(new Event("medassist:session-expired"));
    }
    throw new ApiError(
      readableDetail(detail, fallback),
      kind,
      response.status,
      response.status === 429 ? retryDelay(response.headers.get("Retry-After")) : null,
    );
  }
  if (response.status === 204) return undefined;
  try {
    return await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("The MedAssist service returned an invalid response.", "server", response.status);
  }
}

export function describeApiError(error) {
  return error instanceof ApiError ? error.message : "Something unexpected happened. Please try again.";
}

function feedbackPath(answerId) {
  return `/rag/answers/${encodeURIComponent(answerId)}/feedback`;
}

function queryPath(path, query) {
  const params = Object.entries(query || {}).filter(([, value]) => value !== undefined && value !== null);
  const search = new URLSearchParams(params).toString();
  return search ? `${path}?${search}` : path;
}

export const api = {
  verifyEmail: (body) => request("/auth/verify-email", { method: "POST", body, publicRequest: true }),
  resendVerification: (body) => request("/auth/verification/resend", { method: "POST", body, publicRequest: true }),
  requestPasswordReset: (body) => request("/auth/password-reset/request", { method: "POST", body, publicRequest: true }),
  confirmPasswordReset: (body) => request("/auth/password-reset/confirm", { method: "POST", body, publicRequest: true }),
  createInvitation: (body) => request("/auth/invitations", { method: "POST", body }),
  listForumTopics: (query, options) => request(queryPath("/forum/topics", query), options),
  getForumTopic: (id, options) => request(`/forum/topics/${encodeURIComponent(id)}`, options),
  createForumTopic: (body, options) => request("/forum/topics", { ...options, method: "POST", body }),
  updateForumTopic: (id, body, options) => request(`/forum/topics/${encodeURIComponent(id)}`, { ...options, method: "PATCH", body }),
  deleteForumTopic: (id, options) => request(`/forum/topics/${encodeURIComponent(id)}`, { ...options, method: "DELETE" }),
  createForumReply: (id, body, options) => request(`/forum/topics/${encodeURIComponent(id)}/replies`, { ...options, method: "POST", body }),
  updateForumReply: (id, body, options) => request(`/forum/replies/${encodeURIComponent(id)}`, { ...options, method: "PATCH", body }),
  deleteForumReply: (id, options) => request(`/forum/replies/${encodeURIComponent(id)}`, { ...options, method: "DELETE" }),
  reportForumTopic: (id, body, options) => request(`/forum/topics/${encodeURIComponent(id)}/reports`, { ...options, method: "POST", body }),
  listForumReports: (query, options) => request(queryPath("/forum/reports", query), options),
  updateForumReport: (id, body, options) => request(`/forum/reports/${encodeURIComponent(id)}`, { ...options, method: "PATCH", body }),
  moderateForumTopic: (id, body, options) => request(`/forum/topics/${encodeURIComponent(id)}/moderation`, { ...options, method: "PATCH", body }),
  moderateForumReply: (id, body, options) => request(`/forum/replies/${encodeURIComponent(id)}/moderation`, { ...options, method: "PATCH", body }),
  getRegistrationStatus: (options) => request("/auth/registration", { ...options, publicRequest: true }),
  signup: (body) => request("/auth/signup", { method: "POST", body, publicRequest: true }),
  login: (body) => request("/auth/login", { method: "POST", body, publicRequest: true }),
  me: (options) => request("/auth/me", options),
  askQuestion: (body, options) => request("/rag/questions", { ...options, method: "POST", body }),
  getQuestions: (options) => request("/rag/questions", options),
  getFeedback: (answerId, options) => request(feedbackPath(answerId), options),
  createFeedback: (answerId, body, options) => request(feedbackPath(answerId), { ...options, method: "POST", body }),
  updateFeedback: (answerId, body, options) => request(feedbackPath(answerId), { ...options, method: "PUT", body }),
  deleteFeedback: (answerId, options) => request(feedbackPath(answerId), { ...options, method: "DELETE" }),
  createPainReport: (body, options) => request("/body-map/pain-reports", { ...options, method: "POST", body }),
  listNotes: (patientId, options) => request(`/patient-memory/${encodeURIComponent(patientId)}/notes`, options),
  getChart: (patientId, options) => request(`/patient-memory/${encodeURIComponent(patientId)}/chart`, options),
  saveNote: (patientId, noteId, body, options) => request(
    `/patient-memory/${encodeURIComponent(patientId)}/notes${noteId ? `/${encodeURIComponent(noteId)}` : ""}`,
    { ...options, method: noteId ? "PUT" : "POST", body }),
  deleteNote: (patientId, noteId, options) => request(
    `/patient-memory/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`, { ...options, method: "DELETE" }),
  exportNote: (patientId, noteId, chartId, options) => request(
    `/patient-memory/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}/export`,
    { ...options, method: "POST", body: { confirm: true, chart_id: chartId } }),
  listSharedPatients: (options) => request("/patient-memory/patients", options),
  getPatientMemory: (patientId, options) => request(`/patient-memory/${encodeURIComponent(patientId)}`, options),
  getConsents: (options) => request("/security/consents", options),
  updateConsent: (body, options) => request("/security/consents", { ...options, method: "PUT", body }),
  getAuditLog: (options) => request("/security/audit-log", options),
  getQueue: (options) => request("/dashboard/queue", options),
  getAdminUsers: (options) => request("/admin/users", options),
  updateUserLabel: (id, body) => request(`/admin/users/${encodeURIComponent(id)}/label`, { method: "PATCH", body }),
  archiveUser: (id) => request(`/admin/users/${encodeURIComponent(id)}/archive`, { method: "POST" }),
  updateUserStatus: (id, body) => request(`/admin/users/${encodeURIComponent(id)}/status`, { method: "PATCH", body }),
  assignDoctor: (patientId, body) => request(`/admin/patients/${encodeURIComponent(patientId)}/assignment`, { method: "PUT", body }),
  getAdminSettings: (options) => request("/admin/settings", options),
  updateAdminSettings: (body) => request("/admin/settings", { method: "PUT", body }),
  getAdminAnalytics: (options) => request("/admin/analytics", options),
  getFeedbackReviews: (offset, options) => request(queryPath("/admin/reviews", { offset }), options),
  reviewFeedback: (id, body) => request(`/admin/reviews/${encodeURIComponent(id)}`, { method: "PUT", body }),
  getEvaluationStatus: (options) => request("/eval/status", options),
};
