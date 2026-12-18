import "./view.css";
import { ApiError, api, describeApiError } from "../api/client.js";
import { badge, emptyState, escapeHtml, loadingState, pageHeader, statusBanner } from "../components/ui.js";
import { citationsMarkup } from "../components/citations.js";
import { mountNotes } from "./notes.js";
import { icon } from "../components/icons.js";
import { demoEhrRecord, demoMemories, demoQueue } from "../demo/data.js";
import { compactId, formatDateTime, relativeTime, titleCase } from "../utils/format.js";

function summaries(questions) {
  const latest = new Map();
  [...questions]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .forEach((question) => {
      if (!latest.has(question.patient_id)) latest.set(question.patient_id, question);
    });
  return [...latest.values()].map((question) => ({
    patientId: question.patient_id,
    displayName: question.patient_name || `Patient ${compactId(question.patient_id, 8)}`,
    nameShared: Boolean(question.patient_name),
    preview: question.text,
    updatedAt: question.created_at,
    status: question.status,
    urgency: question.urgency,
  }));
}

const draftsByDoctor = new WeakMap();

export function mountThreads(container, { user, isDemo }) {
  const requestedPatientId = new URLSearchParams(location.search).get("patient");
  let threads = [];
  let threadState = "loading";
  let threadError = "";
  let selectedId = null;
  let memory = null;
  let memoryState = "empty";
  let memoryError = "";
  let search = "";
  let detailTab = "conversation";
  let noteDraft = "";
  let noteStatus = "";
  let unavailableSelection = false;
  const noteDrafts = draftsByDoctor.get(user) ?? new Map();
  if (isDemo) draftsByDoctor.set(user, noteDrafts);
  const queueRequest = new AbortController();
  let memoryRequest;
  let active = true;

  function filtered() {
    const query = search.trim().toLowerCase();
    return query
      ? threads.filter((thread) => [thread.displayName, thread.patientId, thread.preview].some((value) => value.toLowerCase().includes(query)))
      : threads;
  }

  function threadItems() {
    if (threadState === "loading") return loadingState("Loading patient threads");
    if (threadState === "unavailable") return statusBanner({ title: "Threads unavailable", body: threadError });
    if (threadState === "error") return statusBanner({ tone: "error", title: "Could not load threads", body: threadError, action: '<button class="button button--small button--secondary" data-action="reload" type="button">Retry</button>' });
    if (threadState === "empty") return emptyState("No patient threads", "There are no patient conversations right now.");
    const list = filtered();
    if (!list.length) return emptyState("No matching patients", "Try a different name, identifier, or message term.");
    return list.map((thread) => `<button type="button" class="thread-item${selectedId === thread.patientId ? " is-selected" : ""}" data-patient="${escapeHtml(thread.patientId)}" aria-pressed="${selectedId === thread.patientId}"><span class="thread-item__avatar" aria-hidden="true">${escapeHtml(thread.displayName.charAt(0).toUpperCase())}</span><span class="thread-item__copy"><span class="thread-item__top"><strong>${escapeHtml(thread.displayName)}</strong>${thread.updatedAt ? `<time datetime="${escapeHtml(thread.updatedAt)}">${escapeHtml(relativeTime(thread.updatedAt))}</time>` : ""}</span><span class="thread-item__identity">${thread.nameShared ? "Shared name" : "Name withheld"} · ID ${escapeHtml(thread.patientId)}</span><span class="thread-item__preview">${escapeHtml(thread.preview)}</span><span class="thread-item__meta">${thread.status ? badge(titleCase(thread.status), thread.status === "answered" ? "green" : "blue") : ""}${thread.urgency ? badge(`${titleCase(thread.urgency)} · demo`, thread.urgency === "urgent" ? "red" : thread.urgency === "priority" ? "amber" : "neutral") : ""}</span></span></button>`).join("");
  }

  function conversationMarkup() {
    if (memoryState === "loading") return loadingState("Loading conversation");
    if (memoryState === "unavailable") return statusBanner({ title: "Conversation unavailable", body: memoryError });
    if (memoryState === "error") return statusBanner({ tone: "error", title: "Could not load conversation", body: memoryError, action: '<button class="button button--small button--secondary" data-action="reload-memory" type="button">Retry</button>' });
    if (memoryState === "empty") return emptyState("No messages in this thread", "The selected patient has no conversation messages available.");
    const messages = memory.messages.map((message) => {
      const outcome = message.status && message.status !== "answered" ? `<div class="clinical-message__footer">
        ${badge(titleCase(message.status), message.status === "failed" ? "amber" : "neutral")}
        <span>${escapeHtml(message.reason || "Checking evidence.")}</span>
      </div>` : "";
      const sources = message.sources?.length ? `<details><summary>Sources (${message.sources.length})</summary>
        ${citationsMarkup(message.sources)}</details>` : (message.has_reference ? badge("Reference attached", "teal") : "");
      return `<article class="clinical-message clinical-message--${escapeHtml(message.role)}">
        <div class="clinical-message__header"><strong>${escapeHtml(titleCase(message.role))}</strong>
          <time datetime="${escapeHtml(message.timestamp)}">${escapeHtml(formatDateTime(message.timestamp))}</time></div>
        ${message.content.split(/\n[ \t]*\n/).map((text) => `<p>${escapeHtml(text)}</p>`).join("")}
        ${outcome}${sources}</article>`;
    }).join("");
    return `<div class="clinical-thread" aria-live="polite">${messages}</div><footer class="thread-readonly">${icon("lock", 17)}<span>Replies are not available.</span></footer>`;
  }

  function ehrMarkup() {
    if (!isDemo) return memoryState === "loading" ? loadingState("Loading patient record") : '<div id="consultation-notes"></div>';
    return `${noteStatus ? statusBanner({ tone: "success", title: "Draft saved", body: noteStatus, transient: true }) : ""}<div class="ehr-panel"><section aria-labelledby="record-summary-title"><div class="section-heading"><div><h2 id="record-summary-title">Record summary</h2><p>Current patient information</p></div></div><div class="ehr-grid"><article class="ehr-fact"><span>Allergies</span><strong>${escapeHtml(demoEhrRecord.allergies.join(", "))}</strong></article><article class="ehr-fact"><span>Current medications</span><strong>${escapeHtml(demoEhrRecord.medications.join(", "))}</strong></article><article class="ehr-fact"><span>Recent visit</span><strong>${escapeHtml(demoEhrRecord.recentVisit)}</strong></article><article class="ehr-fact"><span>Problem list</span><strong>${escapeHtml(demoEhrRecord.problemList.join(" · "))}</strong></article></div></section><form class="clinical-note-form" id="clinical-note-form"><div><label for="clinical-note">Consultation note</label><span>Saved for this session</span></div><textarea id="clinical-note" rows="6" maxlength="1800" placeholder="Add a consultation note">${escapeHtml(noteDraft)}</textarea><div><small id="note-count">${noteDraft.length}/1800</small><button class="button button--primary button--small" type="submit">Save draft</button></div></form></div>`;
  }

  function detail() {
    const selected = threads.find((thread) => thread.patientId === selectedId);
    if (!selected) return unavailableSelection
      ? emptyState("Requested patient unavailable", "Choose an assigned patient with conversation sharing enabled.")
      : emptyState("Select a patient", "Choose a thread to review its conversation and connected-record state.");
    const summary = isDemo ? memory?.patient_context || "No patient summary available." : selected.nameShared ? "Shared conversation" : "Name withheld. Match the MedAssist patient ID before documenting.";
    return `<header class="patient-context"><div class="patient-context__avatar" aria-hidden="true">${escapeHtml(selected.displayName.charAt(0))}</div><div class="patient-context__identity"><h2>${escapeHtml(selected.displayName)}</h2><span class="patient-context__sharing">${selected.nameShared ? "Patient name shared with this clinician" : "Patient name withheld by sharing settings"}</span><span class="mono">MedAssist patient ID · ${escapeHtml(selected.patientId)}</span></div></header><div class="view-tabs view-tabs--embedded" role="tablist" aria-label="Patient workspace"><button type="button" role="tab" data-detail-tab="conversation" aria-selected="${detailTab === "conversation"}" tabindex="${detailTab === "conversation" ? "0" : "-1"}" class="${detailTab === "conversation" ? "is-active" : ""}">Conversation</button><button type="button" role="tab" data-detail-tab="ehr" aria-selected="${detailTab === "ehr"}" tabindex="${detailTab === "ehr" ? "0" : "-1"}" class="${detailTab === "ehr" ? "is-active" : ""}">Clinical record & notes</button></div><div class="thread-detail__body">${detailTab === "conversation" ? conversationMarkup() : ehrMarkup()}</div>`;
  }

  function render() {
    container.innerHTML = `<div class="content-page content-page--wide thread-page">${pageHeader({ title: "Clinical workspace" })}<div class="thread-workspace"><aside class="thread-list" aria-label="Patient navigator"><div class="thread-list__header"><div><h2>Patients</h2><span>${threads.length} shared thread${threads.length === 1 ? "" : "s"}</span></div><label class="search-field search-field--compact">${icon("search")}<span class="sr-only">Search by patient, ID, or message</span><input id="thread-search" type="search" value="${escapeHtml(search)}" placeholder="Find a patient"></label></div><div class="thread-list__items" id="thread-items">${threadItems()}</div></aside><section class="thread-detail" aria-label="Selected patient workspace" id="thread-detail">${detail()}</section></div></div>`;
    bind();
    const notesHost = container.querySelector("#consultation-notes");
    if (notesHost && selectedId) {
      const patient = threads.find((thread) => thread.patientId === selectedId);
      mountNotes(notesHost, patient, memory?.messages || []);
    }
  }

  function bind() {
    container.querySelector("#thread-search")?.addEventListener("input", (event) => {
      search = event.target.value;
      container.querySelector("#thread-items").innerHTML = threadItems();
      bindThreadButtons();
    });
    bindThreadButtons();
    container.querySelectorAll("[data-detail-tab]").forEach((button) => button.addEventListener("click", () => {
      detailTab = button.dataset.detailTab;
      noteStatus = "";
      render();
    }));
    container.querySelector('[data-action="reload"]')?.addEventListener("click", loadThreads);
    container.querySelector('[data-action="reload-memory"]')?.addEventListener("click", () => loadMemory(selectedId));
    const note = container.querySelector("#clinical-note");
    note?.addEventListener("input", () => {
      noteDraft = note.value;
      if (selectedId) noteDrafts.set(selectedId, noteDraft);
      container.querySelector("#note-count").textContent = `${noteDraft.length}/1800`;
    });
    container.querySelector("#clinical-note-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      noteDraft = note.value.trim();
      if (selectedId) noteDrafts.set(selectedId, noteDraft);
      noteStatus = noteDraft ? "Your note was saved for this session." : "The draft was cleared.";
      render();
    });
  }

  function bindThreadButtons() {
    container.querySelectorAll("[data-patient]").forEach((button) => button.addEventListener("click", () => {
      selectedId = button.dataset.patient;
      unavailableSelection = false;
      memory = null;
      memoryState = "loading";
      detailTab = "conversation";
      noteDraft = noteDrafts.get(selectedId) || "";
      noteStatus = "";
      render();
      loadMemory(selectedId).then(() => requestAnimationFrame(() => {
        const selected = [...container.querySelectorAll("[data-patient]")].find((item) => item.dataset.patient === selectedId);
        selected?.focus({ preventScroll: true });
        selected?.scrollIntoView({ block: "nearest", inline: "center" });
      }));
    }));
  }

  async function loadMemory(id) {
    if (!id || !active) return;
    memoryRequest?.abort();
    const request = new AbortController();
    memoryRequest = request;
    memoryState = "loading";
    render();
    try {
      const next = isDemo
        ? structuredClone(demoMemories.find((item) => item.patient_id === id))
        : await api.getPatientMemory(id, { signal: request.signal });
      if (!active || request.signal.aborted || selectedId !== id) return;
      memory = next;
      memoryState = memory?.messages.length ? "ready" : "empty";
    } catch (error) {
      if (!active || request.signal.aborted || selectedId !== id) return;
      memory = null;
      memoryError = describeApiError(error);
      memoryState = error instanceof ApiError && error.kind === "unavailable" ? "unavailable" : "error";
    }
    render();
  }

  async function loadThreads() {
    threadState = "loading";
    render();
    try {
      const options = { signal: queueRequest.signal };
    const [data, patients] = isDemo ? [demoQueue, []] : await Promise.all([
      api.getQueue(options), api.listSharedPatients(options),
    ]);
      if (!active) return;
      threads = summaries(data);
      const withQuestions = new Set(threads.map((thread) => thread.patientId));
      for (const patient of patients) {
        if (withQuestions.has(patient.patient_id)) continue;
        threads.push({
          patientId: patient.patient_id,
          displayName: patient.patient_name || `Patient ${compactId(patient.patient_id, 8)}`,
          nameShared: Boolean(patient.patient_name),
          preview: "No shared questions",
        });
      }
      threadState = threads.length ? "ready" : "empty";
      const target = selectedId || requestedPatientId;
      const requested = threads.find((thread) => thread.patientId === target);
      unavailableSelection = Boolean(target && !requested);
      selectedId = target ? requested?.patientId ?? null : threads[0]?.patientId ?? null;
      if (selectedId) {
        noteDraft = noteDrafts.get(selectedId) || "";
        loadMemory(selectedId);
        return;
      }
    } catch (error) {
      if (!active) return;
      threadError = describeApiError(error);
      threadState = error instanceof ApiError && error.kind === "unavailable" ? "unavailable" : "error";
    }
    render();
  }

  loadThreads();
  return () => {
    active = false;
    queueRequest.abort();
    memoryRequest?.abort();
  };
}
