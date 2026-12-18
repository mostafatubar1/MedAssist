import "./view.css";
import { escapeHtml } from "../components/ui.js";
import { citationsMarkup } from "../components/citations.js";
import { icon } from "../components/icons.js";
import { DEMO_DATA_ENABLED } from "../config.js";
import { demoPatientMessages, demoQuestionHistory } from "../demo/data.js";
import { formatDateTime, relativeTime, titleCase } from "../utils/format.js";
import { newRequestId } from "../utils/request-id.js";
import { BODY_MAP_REGION_CATALOG } from "../body_map/page.js";
import { bodyMapOnboardingPath, readBodyMapContext, clearBodyMapContext } from "../body_map/storage.js";
import { api, describeApiError } from "../api/client.js";
import { inferQuestionCategory, QUESTION_CATEGORIES } from "./categories.js";

const MAX_QUESTION_MAP_AREAS = 24;
const returningDrafts = new WeakMap();
const RATINGS = [
  ["helpful", "Helpful", "thumb"],
  ["not-helpful", "Not helpful", "thumb"],
  ["accuracy-concern", "Accuracy concern", "flag"],
];
const STARTERS = {
  patient: {
    Symptoms: "What details belong in a headache diary before a doctor's visit?",
    "Drug interactions": "Why can grapefruit interact with some medicines?",
    "Preventive care": "Why is blood pressure screening useful even when there are no symptoms?",
    Treatments: "What is the difference between asthma relief and controller medicines?",
  },
  doctor: {
    Symptoms: "What symptoms are common in orthostatic hypotension?",
    Treatments: "How do rescue and controller medications differ in asthma care?",
    "Preventive care": "Which risk factors affect colorectal cancer screening recommendations?",
    "Drug interactions": "Why can NSAIDs interact with anticoagulants?",
  },
};
const COMMON_WORDS = new Set([
  "about", "between", "could", "difference", "does", "from", "have", "should", "that",
  "their", "these", "this", "what", "when", "where", "which", "with", "would",
]);

function topicWords(text) {
  return new Set((text.toLowerCase().match(/[a-z]{4,}/g) || []).filter((word) => !COMMON_WORDS.has(word)));
}

function relatedQuestions(history, role, draft) {
  const starters = STARTERS[role];
  const text = draft.trim().toLowerCase();
  if (!text) return Object.values(starters).slice(0, 3);
  const category = inferQuestionCategory(draft);
  const seen = new Set([text]);
  const words = topicWords(draft);
  const related = history.flatMap((item) => {
    const key = item.text.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    const overlap = [...topicWords(key)].filter((word) => words.has(word)).length;
    if (!overlap) return [];
    return [{ text: item.text, score: overlap * 2 + Number(item.category === category) }];
  }).sort((a, b) => b.score - a.score).slice(0, 3).map((item) => item.text);
  if (related.length) return related;
  const starter = starters[category];
  return starter.toLowerCase() === text ? [] : [starter];
}

function answerMarkup(answer, notice, { inHistory = false } = {}) {
  const sources = Array.isArray(answer.sources) ? answer.sources : [];
  const paragraphs = answer.text.split(/\n[ \t]*\n/).map((text) => `<p>${escapeHtml(text)}</p>`).join("");
  const scored = Number.isFinite(answer.grounding_confidence);
  const score = scored ? Math.min(1, Math.max(0, answer.grounding_confidence)) : null;
  return `<article class="qa-answer" data-answer-id="${escapeHtml(answer.id || "")}">
    ${inHistory ? "" : `<div class="qa-assistant-mark" role="img" aria-label="MedAssist">${icon("activity", 20)}</div>`}
    <div class="qa-answer-content">
      <div class="qa-answer-text">${paragraphs}</div>
      ${sources.length ? `<details class="qa-sources"><summary>${icon("audit", 15)} Sources <span>${sources.length}</span></summary>
        ${citationsMarkup(sources, { heading: false })}
        ${scored ? `<p class="qa-grounding">Source grounding ${Math.round(score * 100)}% · ${score >= .8 ? "Strong" : score >= .55 ? "Moderate" : "Limited"}</p>` : ""}
        <p class="qa-grounding">Source grounding is not medical certainty.</p>
      </details>` : ""}
      <div class="qa-answer-tools" role="group" aria-label="Answer actions">
        ${RATINGS.map(([rating, label, symbol]) => {
          const pressed = rating === answer.rating || (rating === "accuracy-concern" && Boolean(answer.accuracy_concern));
          return `<button type="button" class="qa-icon-button qa-rating-${rating}" data-feedback="${rating}"
            aria-label="${label}" title="${label}" aria-pressed="${pressed}">${icon(symbol, 17)}</button>`;
        }).join("")}
        <button class="qa-icon-button" type="button" data-action="retry" aria-label="Reuse question" title="Reuse question">${icon("refresh", 17)}</button>
        ${notice?.answerId === answer.id ? `<span class="qa-feedback${notice.error ? " qa-feedback--error" : ""}" role="${notice.error ? "alert" : "status"}">${escapeHtml(notice.text)}</span>` : ""}
      </div>
    </div>
  </article>`;
}

export function mountPatientChat(container, context) {
  const account = context.user;
  const isDemo = Boolean(DEMO_DATA_ENABLED && context.isDemo);
  const isPatient = account.role === "patient";
  const restored = returningDrafts.get(account);
  returningDrafts.delete(account);
  const routeRequests = new AbortController();
  const title = "My questions";
  let draft = restored?.draft ?? "";
  let messages = restored?.messages ?? (isDemo && isPatient ? structuredClone(demoPatientMessages) : []);
  let history = isDemo && isPatient ? structuredClone(demoQuestionHistory) : [];
  let bodyMap = isPatient ? readBodyMapContext(account.id, BODY_MAP_REGION_CATALOG) : null;
  let excludeMap = context.navigationState?.bodyMapAttached ? false : (restored?.excludeMap ?? false);
  let busy = false;
  let submitted = null;
  let loadingHistory = !isDemo;
  let historyError = "";
  let view = "conversation";
  let notice = null;
  let mapDetailsOpen = false;
  let historyQuery = "";
  let historyStatus = "";
  let historyCategory = "";
  const openRows = new Set();
  const openSources = new Set();
  let savingRating = false;

  function relatedMarkup() {
    const questions = relatedQuestions(history, isPatient ? "patient" : "doctor", draft);
    return questions.map((question) => `<button type="button" data-related-question="${escapeHtml(question)}"><span>${escapeHtml(question)}</span>${icon("arrow-up-right", 14)}</button>`).join("");
  }

  function attachmentMarkup() {
    if (!isPatient) return "";
    if (!bodyMap) return `<button type="button" class="qa-attach" data-action="open-body-map" title="Attach body map" aria-label="Attach body map"${busy ? " disabled" : ""}>${icon("paperclip", 17)}<span>Body map</span></button>`;
    const count = bodyMap.areas.length;
    return `<details class="qa-attachment"${mapDetailsOpen ? " open" : ""}>
      <summary>${icon("body", 17)} Body map <span>${excludeMap ? "Excluded" : `${count} area${count === 1 ? "" : "s"}`}</span></summary>
      <div class="qa-attachment-details">
        <p>Attached until removed or replaced.</p>
        <ul>${bodyMap.areas.map((area) => `<li><strong>${escapeHtml(area.region)}</strong><span>${escapeHtml(area.painType)} · ${area.severity}/10 · ${escapeHtml(area.duration)}</span></li>`).join("")}</ul>
        <label class="qa-include"><input id="exclude-body-map" type="checkbox"${excludeMap ? " checked" : ""}${busy ? " disabled" : ""}> Exclude from this question</label>
        <div class="qa-attachment-actions"><button type="button" data-action="open-body-map"${busy ? " disabled" : ""}>Edit map</button><button type="button" data-action="remove-body-map"${busy ? " disabled" : ""}>Remove</button></div>
      </div>
    </details>`;
  }

  function questionMarkup(question) {
    return `<div class="qa-question"><p>${escapeHtml(question.text)}</p>
      ${question.bodyMapAreas ? `<small>${icon("body", 14)} Body map · ${question.bodyMapAreas} area${question.bodyMapAreas === 1 ? "" : "s"}</small>` : ""}
    </div>`;
  }

  function conversationMarkup() {
    const transcript = messages.map((message) => {
      if (message.kind === "answer") return answerMarkup(message.answer, notice);
      if (message.kind === "notice") return `<p class="qa-outcome">${escapeHtml(message.text)}</p>`;
      return questionMarkup(message);
    }).join("");
    return `<div class="qa-column${transcript || busy ? " qa-column--active" : ""}">
      ${transcript || busy ? `<section class="qa-transcript" aria-label="Conversation" aria-live="polite">${transcript}
        ${submitted ? questionMarkup(submitted) : ""}${busy ? '<p class="qa-outcome" role="status"><span class="qa-progress"></span> Checking local evidence…</p>' : ""}
      </section>` : `<div class="qa-welcome"><h2>What would you like to understand?</h2></div>`}
      <div class="qa-composer-dock">
        ${notice && !notice.answerId ? `<p class="qa-notice" role="${notice.error ? "alert" : "status"}">${escapeHtml(notice.text)}</p>` : ""}
        <form id="question-form" class="qa-composer" aria-describedby="question-safety">
          <label class="sr-only" for="patient-question">Your question</label>
          <textarea id="patient-question" rows="2" maxlength="1200" placeholder="Ask a general health question"${busy ? " disabled" : ""}>${escapeHtml(draft)}</textarea>
          <div class="qa-composer-tools">${attachmentMarkup()}
            ${transcript && !busy ? `<details class="qa-quick-prompts"><summary class="qa-icon-button" aria-label="Suggested questions" title="Suggested questions">${icon("spark", 17)}</summary><div class="qa-related" id="qa-related">${relatedMarkup()}</div></details>` : ""}
            <span class="qa-limit" id="question-count"${draft.length < 1050 ? " hidden" : ""}>${draft.length}/1200</span>
            <button class="qa-send" type="submit" aria-label="Send question" title="Send question"${!draft.trim() || busy ? " disabled" : ""}>${icon("arrow-up", 22)}</button>
          </div>
        </form>
        <p class="qa-safety" id="question-safety"><strong>Educational only.</strong> No diagnosis or personal treatment advice. For severe or rapidly worsening symptoms, contact local emergency services.</p>
      </div>
      ${!transcript && !busy ? `<div class="qa-related" id="qa-related" aria-label="Suggested questions">${relatedMarkup()}</div>` : ""}
    </div>`;
  }

  function historyRows() {
    if (loadingHistory) return '<p class="qa-empty" role="status">Loading questions…</p>';
    if (historyError) return `<p class="qa-empty" role="alert">${escapeHtml(historyError)}</p><button class="qa-text-button" data-action="reload-history" type="button">Try again</button>`;
    const search = historyQuery.trim().toLowerCase();
    const matching = history.filter((item) => (!search || item.text.toLowerCase().includes(search)) &&
      (!historyStatus || item.status === historyStatus) && (!historyCategory || item.category === historyCategory));
    if (!matching.length) return `<p class="qa-empty">${history.length ? "No matching questions." : "No questions yet."}</p>`;
    return matching.map((item) => `<details class="qa-history-row" data-history-row="${escapeHtml(item.id)}"${openRows.has(item.id) ? " open" : ""}>
      <summary><span class="qa-history-question">${escapeHtml(item.text)}</span>
        <time datetime="${escapeHtml(item.created_at)}" title="${escapeHtml(formatDateTime(item.created_at))}">${escapeHtml(relativeTime(item.created_at))}</time>
        ${icon("chevron", 15)}
      </summary>
      <div class="qa-history-detail"><p class="qa-history-meta">${escapeHtml(item.category || "General")} · <span>${escapeHtml(titleCase(item.status))}</span></p>
        ${item.reason ? `<p class="qa-outcome">${escapeHtml(item.reason)}</p>` : ""}
        ${item.answer ? answerMarkup(item.answer, notice, { inHistory: true }) : `<button class="qa-text-button" type="button" data-reuse-id="${escapeHtml(item.id)}">Reuse question</button>`}
      </div>
    </details>`).join("");
  }

  function historyMarkup() {
    return `<section class="qa-history" aria-label="Question history">
      <div class="qa-history-filters">
        <label class="qa-search">${icon("search", 17)}<span class="sr-only">Search question history</span><input type="search" id="history-search" placeholder="Search questions" value="${escapeHtml(historyQuery)}"></label>
        <label><span class="sr-only">Category</span><select id="history-category"><option value="">All categories</option>${QUESTION_CATEGORIES.map((name) => `<option${name === historyCategory ? " selected" : ""}>${name}</option>`).join("")}</select></label>
        <label><span class="sr-only">Status</span><select id="history-status"><option value="">All statuses</option>${["pending", "answered", "abstained", "failed"].map((status) => `<option value="${status}"${status === historyStatus ? " selected" : ""}>${titleCase(status)}</option>`).join("")}</select></label>
      </div>
      <div id="qa-history-results">${historyRows()}</div>
    </section>`;
  }

  function render({ focus = false, scroll = false } = {}) {
    container.innerHTML = `<div class="qa-workspace">
      <header class="qa-topbar"><h1>${title}</h1>
        <button class="qa-history-toggle" type="button" data-action="toggle-history">${icon(view === "history" ? "chat" : "audit", 18)}${view === "history" ? "Conversation" : "History"}</button>
      </header>
      ${view === "history" ? historyMarkup() : conversationMarkup()}
      ${isDemo ? "" : `<dialog id="question-permission" class="qa-permission" aria-labelledby="qa-permission-title" aria-describedby="qa-permission-detail">
        <form method="dialog">
          <h2 id="qa-permission-title">Send this question?</h2>
          <p id="qa-permission-detail">Groq receives this question and limited local evidence for one answer. Keep personal identifiers out. Your identity, body map, history and notes stay in MedAssist.</p>
          <div><button value="cancel" class="qa-cancel" autofocus>Cancel</button><button value="send" class="qa-confirm">Allow and send</button></div>
        </form>
      </dialog>`}
    </div>`;
    synchronizeDetails();
    if (focus) container.querySelector("#patient-question")?.focus({ preventScroll: true });
    if (scroll) container.querySelector(".qa-transcript")?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }

  function synchronizeDetails() {
    container.querySelectorAll("[data-answer-id]").forEach((answer) => {
      const sources = answer.querySelector(".qa-sources");
      if (sources) sources.open = openSources.has(answer.dataset.answerId);
    });
  }

  function refreshHistoryRows() {
    const target = container.querySelector("#qa-history-results");
    if (!target) return;
    target.innerHTML = historyRows();
    synchronizeDetails();
  }

  function updateDraft(value) {
    draft = value;
    const composer = container.querySelector(".qa-composer");
    if (!composer) return;
    const count = composer.querySelector("#question-count");
    count.hidden = draft.length < 1050;
    count.textContent = `${draft.length}/1200`;
    composer.querySelector(".qa-send").disabled = !draft.trim() || busy;
    const suggestions = container.querySelector("#qa-related");
    if (suggestions) suggestions.innerHTML = relatedMarkup();
  }

  function reuseQuestion(text) {
    if (!text || busy) return;
    view = "conversation";
    draft = text;
    notice = null;
    render({ focus: true });
  }

  async function ask() {
    const text = draft.trim();
    if (!text || busy) return;
    const includedMap = excludeMap ? null : bodyMap;
    const category = inferQuestionCategory(text);
    const bodyMapAreas = includedMap?.areas.length ?? 0;
    // A single explicit permission confirmation is consumed by this request.
    busy = true;
    notice = null;
    submitted = { text, bodyMapAreas };
    render({ scroll: true });
    try {
      if (isDemo) {
        const id = newRequestId();
        const created_at = new Date().toISOString();
        messages.push(
          { id, kind: "question", text, created_at, bodyMapAreas },
          { kind: "notice", text: "No answer was generated in demo mode." },
        );
        history.unshift({ id, text, category, status: "pending", created_at, bodyMapAreas });
      } else {
        const mapPayload = includedMap ? {
          created_at: includedMap.createdAt,
          areas: includedMap.areas.map(({ id, region, painType, severity, duration }) => ({ id, region, pain_type: painType, severity, duration })),
        } : undefined;
        const result = await api.askQuestion({
          request_id: newRequestId(), text, category, external_ok: true,
          ...(mapPayload ? { body_map: mapPayload } : {}),
        });
        if (routeRequests.signal.aborted) return;
        const question = result.question;
        messages.push({ ...question, kind: "question", bodyMapAreas });
        if (result.answer) messages.push({ kind: "answer", answer: result.answer });
        else messages.push({ kind: "notice", text: result.reason || "No supported answer was available." });
        history = [{ ...question, answer: result.answer, reason: result.reason }, ...history.filter(({ id }) => id !== question.id)];
      }
      draft = "";
      excludeMap = false;
    } catch (error) {
      if (routeRequests.signal.aborted) return;
      notice = { error: true, text: describeApiError(error) };
      void loadHistory();
    } finally {
      submitted = null;
      busy = false;
      if (!routeRequests.signal.aborted) render({ focus: view === "conversation", scroll: true });
    }
  }

  async function saveFeedback(answerId, rating) {
    if (savingRating) return;
    const saved = history.find((item) => item.answer?.id === answerId)?.answer;
    const visible = messages.find((item) => item.answer?.id === answerId)?.answer;
    const current = saved || visible;
    if (!current) return;
    const usefulness = current.rating === "accuracy-concern" ? null : current.rating;
    const concern = Boolean(current.accuracy_concern || current.rating === "accuracy-concern");
    const nextUsefulness = rating === "accuracy-concern" ? usefulness : (usefulness === rating ? null : rating);
    const nextConcern = rating === "accuracy-concern" ? !concern : concern;
    const body = { rating: nextUsefulness || (nextConcern ? "accuracy-concern" : null), accuracy_concern: nextConcern };
    savingRating = true;
    try {
      if (!isDemo) {
        if (!body.rating) await api.deleteFeedback(answerId);
        else if (current.rating) await api.updateFeedback(answerId, body);
        else await api.createFeedback(answerId, body);
      }
      if (saved) Object.assign(saved, body);
      if (visible) Object.assign(visible, body);
      notice = { answerId, text: isDemo ? "Saved for this session" : "Saved" };
    } catch (error) {
      notice = { answerId, error: true, text: describeApiError(error) };
    } finally {
      savingRating = false;
      if (!routeRequests.signal.aborted) {
        const restore = document.activeElement?.dataset.feedback === rating;
        render();
        if (restore) container.querySelector(`[data-answer-id="${CSS.escape(answerId)}"] [data-feedback="${rating}"]`)?.focus({ preventScroll: true });
      }
    }
  }

  async function loadHistory() {
    loadingHistory = true;
    historyError = "";
    refreshHistoryRows();
    try {
      const items = await api.getQuestions({ signal: routeRequests.signal });
      if (!routeRequests.signal.aborted) {
        const latest = items.map((item) => ({ ...item.question, answer: item.answer, reason: item.reason }));
        // A request can complete while the initial history read is in flight.
        const present = new Set(latest.map(({ id }) => id));
        history = [...history.filter(({ id }) => !present.has(id)), ...latest];
      }
    } catch (error) {
      if (!routeRequests.signal.aborted) historyError = describeApiError(error);
    } finally {
      loadingHistory = false;
      if (!routeRequests.signal.aborted) {
        refreshHistoryRows();
        const related = container.querySelector("#qa-related");
        if (related) related.innerHTML = relatedMarkup();
      }
    }
  }

  container.addEventListener("submit", (event) => {
    if (event.target.id !== "question-form") return;
    event.preventDefault();
    if (!draft.trim() || busy) return;
    if (!excludeMap && bodyMap?.areas.length > MAX_QUESTION_MAP_AREAS) {
      notice = { error: true, text: `Attach up to ${MAX_QUESTION_MAP_AREAS} areas. Edit the map or exclude it from this question.` };
      mapDetailsOpen = true;
      render();
      container.querySelector("#exclude-body-map")?.focus();
      return;
    }
    if (isDemo) {
      void ask();
      return;
    }
    const dialog = container.querySelector("#question-permission");
    if (dialog.open) return;
    dialog.returnValue = "";
    dialog.addEventListener("close", () => {
      if (!routeRequests.signal.aborted && dialog.returnValue === "send") void ask();
    }, { once: true });
    dialog.showModal();
  }, { signal: routeRequests.signal });
  container.addEventListener("keydown", (event) => {
    if (event.target.id === "patient-question" && event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      event.target.form.requestSubmit();
    }
  }, { signal: routeRequests.signal });
  container.addEventListener("input", (event) => {
    if (event.target.id === "patient-question") updateDraft(event.target.value);
    if (event.target.id === "history-search") {
      historyQuery = event.target.value;
      refreshHistoryRows();
    }
  }, { signal: routeRequests.signal });
  container.addEventListener("change", (event) => {
    if (event.target.id === "history-status") {
      historyStatus = event.target.value;
      refreshHistoryRows();
    } else if (event.target.id === "history-category") {
      historyCategory = event.target.value;
      refreshHistoryRows();
    } else if (event.target.id === "exclude-body-map") {
      excludeMap = event.target.checked;
      const summary = container.querySelector(".qa-attachment summary span");
      if (summary) summary.textContent = excludeMap ? "Excluded" : `${bodyMap.areas.length} area${bodyMap.areas.length === 1 ? "" : "s"}`;
    }
  }, { signal: routeRequests.signal });
  container.addEventListener("toggle", (event) => {
    const target = event.target;
    if (target.dataset.historyRow) {
      if (target.open) openRows.add(target.dataset.historyRow);
      else openRows.delete(target.dataset.historyRow);
    } else if (target.classList.contains("qa-attachment")) {
      mapDetailsOpen = target.open;
    } else if (target.classList.contains("qa-sources")) {
      const answerId = target.closest("[data-answer-id]").dataset.answerId;
      if (target.open) openSources.add(answerId);
      else openSources.delete(answerId);
    }
  }, { capture: true, signal: routeRequests.signal });
  container.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "toggle-history") {
      view = view === "history" ? "conversation" : "history";
      render();
      container.querySelector(view === "history" ? "#history-search" : ".qa-history-toggle")?.focus();
    } else if (action === "open-body-map") {
      returningDrafts.set(account, { draft, messages, excludeMap });
      context.navigate(bodyMapOnboardingPath(account) ? "/patient/body-map?onboarding=1&return=chat" : "/patient/body-map?return=chat");
    } else if (action === "remove-body-map") {
      bodyMap = null;
      excludeMap = false;
      mapDetailsOpen = false;
      clearBodyMapContext(account.id);
      render({ focus: true });
    } else if (action === "reload-history") {
      void loadHistory();
    } else if (button.dataset.relatedQuestion) {
      const input = container.querySelector("#patient-question");
      input.value = button.dataset.relatedQuestion;
      updateDraft(input.value);
      const prompts = container.querySelector(".qa-quick-prompts");
      if (prompts) prompts.open = false;
      input.focus();
    } else if (button.dataset.reuseId) {
      reuseQuestion(history.find((item) => item.id === button.dataset.reuseId)?.text);
    } else if (action === "retry" || button.dataset.feedback) {
      const answerId = button.closest("[data-answer-id]").dataset.answerId;
      if (button.dataset.feedback) void saveFeedback(answerId, button.dataset.feedback);
      else {
        const item = history.find((entry) => entry.answer?.id === answerId);
        const answer = messages.find((message) => message.answer?.id === answerId)?.answer;
        reuseQuestion(item?.text || messages.find((message) => message.id === answer?.question_id)?.text);
      }
    }
  }, { signal: routeRequests.signal });

  render();
  if (restored) requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!routeRequests.signal.aborted) container.querySelector("#patient-question")?.focus({ preventScroll: true });
  }));
  if (!isDemo) void loadHistory();
  return () => {
    if (isPatient && location.pathname === "/patient/body-map") {
      returningDrafts.set(account, { draft, messages, excludeMap });
    }
    routeRequests.abort();
  };
}
