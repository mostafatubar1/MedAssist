import { api, describeApiError } from "../api/client.js";
import { escapeHtml, loadingState, statusBanner } from "../components/ui.js";
import { formatDateTime } from "../utils/format.js";

export function mountNotes(host, patient, messages) {
  const { patientId, displayName, nameShared } = patient;
  let notes = [];
  let ehrConfigured = false;
  let chart = null;
  let error = "";
  let notice = "";
  let editing = null;
  let draft = "";
  let answerId = "";
  let pendingAction = null;
  const questions = new Map(messages.filter((message) => message.role === "patient").map(
    (message) => [message.question_id, message.content],
  ));
  const sharedAnswers = messages.filter((message) => message.answer_id).map(
    (message) => ({ ...message, question: questions.get(message.question_id) || "Shared question" }),
  );
  const h = escapeHtml;

  function preview() {
    const answer = sharedAnswers.find((item) => item.answer_id === answerId);
    return answer ? `<p><strong>${h(answer.question)}</strong></p><p>${h(answer.content)}</p>` : "";
  }

  function render() {
    if (!host.isConnected) return;
    host.innerHTML = `<section class="ehr-panel">
      <section><h3>Connected chart</h3>
        <p><strong>${h(displayName)}</strong> · ID <span class="mono">${h(patientId)}</span></p>
        ${nameShared ? "" : '<p class="muted">Match the MedAssist patient ID and verify the linked chart before sharing a note.</p>'}
        ${chart ? `<p>FHIR chart <strong>${h(chart.id)}</strong></p>` : ehrConfigured ?
          '<button class="button button--secondary" type="button" data-chart>Verify linked chart</button>' :
          '<p class="muted">No linked FHIR chart</p>'}
      </section>
      ${error ? statusBanner({ tone: "error", title: "Could not complete action", body: error }) : ""}
      ${notice ? statusBanner({ tone: "success", title: notice }) : ""}
      <form id="consultation-note-form" class="settings-form">
        <label class="field"><span>${editing ? "Edit note" : "New consultation note"}</span>
          <textarea name="text" rows="4" required maxlength="1800">${h(draft)}</textarea></label>
        ${sharedAnswers.length ? `<label class="field"><span>Related answer</span><select name="answer">
          <option value="">None</option>${sharedAnswers.map(({ answer_id, question, timestamp }) =>
            `<option value="${h(answer_id)}"${answer_id === answerId ? " selected" : ""}>${h(question.length > 85 ? question.slice(0, 82) + "…" : question)} · ${h(formatDateTime(timestamp))}</option>`
          ).join("")}</select></label><div class="related-answer-preview" aria-live="polite">${preview()}</div>` : ""}
        <div class="form-actions"><button class="button button--primary" type="submit">Save note</button>
          ${editing ? '<button class="button button--secondary" type="button" data-cancel>Cancel edit</button>' : ""}</div>
      </form>
      <section class="submission-list" aria-label="Saved notes">
        ${notes.map((note) => `<article><time>${h(formatDateTime(note.updated_at))}</time><p>${h(note.text)}</p>
          <div class="form-actions">
            ${note.export_started ? "" : `<button class="text-button" data-edit="${h(note.id)}">Edit</button>
              <button class="text-button" data-delete="${h(note.id)}">Delete</button>`}
            ${note.ehr_document_id ? `<span>FHIR document ${h(note.ehr_document_id)}</span>` : ehrConfigured ?
              `<button class="button button--secondary" data-export="${h(note.id)}">${note.export_started ? "Check or retry delivery" : "Send to EHR"}</button>` :
              (note.export_started ? "<span>Delivery unconfirmed</span>" : "")}
          </div></article>`).join("") || '<p class="muted">No saved notes</p>'}
      </section>
      ${pendingAction ? `<section class="content-section" role="alert">
        <p>${pendingAction.kind === "export" ? `Send this clinician-written note for <strong>${h(displayName)}</strong>
          (MedAssist ID ${h(patientId)}) to FHIR chart <strong>${h(chart.id)}</strong>?` : "Permanently delete this note?"}</p>
        <div class="form-actions"><button class="button button--primary" data-confirm>Confirm</button>
          <button class="button button--secondary" data-dismiss>Cancel</button></div>
      </section>` : ""}
    </section>`;
    const form = host.querySelector("form");
    form.addEventListener("input", () => {
      draft = form.elements.text.value;
      answerId = form.elements.answer?.value || "";
    });
    form.elements.answer?.addEventListener("change", () => {
      answerId = form.elements.answer.value;
      host.querySelector(".related-answer-preview").innerHTML = preview();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      run(async () => {
        await api.saveNote(patientId, editing, { text: draft, answer_id: answerId || null });
        editing = null;
        draft = "";
        answerId = "";
        notice = "Note saved";
        await refresh();
      });
    });
    host.querySelector("[data-chart]")?.addEventListener("click", () => run(async () => {
      chart = await api.getChart(patientId);
    }));
    host.querySelector("[data-cancel]")?.addEventListener("click", () => {
      editing = null; draft = ""; answerId = ""; render();
    });
    host.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => {
      const note = notes.find(({ id }) => id === button.dataset.edit);
      editing = note.id; draft = note.text; answerId = note.answer_id || "";
      render();
      host.querySelector("textarea").focus();
    }));
    for (const kind of ["delete", "export"]) {
      host.querySelectorAll(`[data-${kind}]`).forEach((button) => button.addEventListener("click", async () => {
        if (kind === "export" && !chart) {
          await run(async () => {
            chart = await api.getChart(patientId);
            pendingAction = { kind, id: button.dataset[kind] };
          });
        } else {
          pendingAction = { kind, id: button.dataset[kind] };
          render();
        }
        host.querySelector("[data-dismiss]")?.focus();
      }));
    }
    host.querySelector("[data-dismiss]")?.addEventListener("click", () => { pendingAction = null; render(); });
    host.querySelector("[data-confirm]")?.addEventListener("click", () => run(async () => {
      const { kind, id } = pendingAction;
      pendingAction = null;
      try {
        if (kind === "export") {
          try { await api.exportNote(patientId, id, chart.id); }
          catch (caught) { chart = null; throw caught; }
        }
        else {
          await api.deleteNote(patientId, id);
          if (editing === id) { editing = null; draft = ""; answerId = ""; }
        }
        notice = kind === "export" ? "FHIR delivery confirmed" : "Note deleted";
      } finally {
        await refresh();
      }
    }));
  }

  async function refresh() {
    const result = await api.listNotes(patientId);
    notes = result.notes;
    ehrConfigured = result.ehr_configured;
  }

  async function run(action) {
    host.querySelectorAll("button, textarea, select").forEach((control) => { control.disabled = true; });
    notice = "";
    error = "";
    try { await action(); }
    catch (caught) { error = describeApiError(caught); }
    render();
  }

  host.innerHTML = loadingState("Loading consultation notes");
  refresh().then(render, (caught) => {
    if (host.isConnected) host.innerHTML = statusBanner({
      tone: "warning", title: "Consultation notes unavailable", body: describeApiError(caught),
    });
  });
}
