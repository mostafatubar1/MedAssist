import { badge, emptyState, escapeHtml, pageHeader, statusBanner } from "../components/ui.js";
import { citationsMarkup } from "../components/citations.js";
import { icon } from "../components/icons.js";
import { DEMO_DATA_ENABLED } from "../config.js";
import { demoPatientMessages, demoQuestionHistory, demoRelatedQuestions } from "../demo/data.js";
import { formatDateTime, relativeTime, titleCase } from "../utils/format.js";
import { bodyMapSummaryIcon, BODY_MAP_REGION_CATALOG } from "../body_map/page.js";
import { readBodyMapContext, clearBodyMapContext } from "../body_map/storage.js";
import { api, describeApiError } from "../api/client.js";

const MAX_QUESTION_MAP_AREAS = 24;
const returningDrafts = new WeakMap();

const CATEGORIES = ["Symptoms", "Treatments", "Drug interactions", "Preventive care"];
const FEEDBACK_OPTIONS = [
  ["helpful", "Helpful", "thumb"],
  ["not-helpful", "Not helpful", "thumb"],
  ["accuracy-concern", "Accuracy concern", "flag"],
];
const STARTERS = {
  Symptoms: "Why do different conditions sometimes cause the same symptoms?",
  Treatments: "How are the benefits and risks of a treatment compared?",
  "Drug interactions": "What information helps a pharmacist check for drug interactions?",
  "Preventive care": "What is the difference between screening and diagnostic testing?",
};

function relatedQuestions(history, category, draft) {
  const seen = new Set([draft.trim().toLowerCase()]);
  const words = new Set(draft.toLowerCase().match(/[a-z]{4,}/g) || []);
  const related = (history || []).flatMap((item) => {
    const key = item.text.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    const overlap = [...new Set(key.match(/[a-z]{4,}/g) || [])].filter((word) => words.has(word)).length;
    const score = (item.category === category ? 3 : 0) + overlap;
    return score ? [{ text: item.text, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 3).map(({ text }) => text);
  return related.length ? related : (seen.has(STARTERS[category].toLowerCase()) ? [] : [STARTERS[category]]);
}

function confidenceDetails(value) {
  const safe = Math.min(1, Math.max(0, Number(value) || 0));
  if (safe >= .8) return [safe, "Strong grounding", "green"];
  if (safe >= .55) return [safe, "Moderate grounding", "amber"];
  return [safe, "Limited grounding", "red"];
}

function answerDetailsMarkup(answer) {
  const scored = Number.isFinite(answer.grounding_confidence);
  const [value, label, tone] = scored ? confidenceDetails(answer.grounding_confidence) : [0, "Grounding unscored", "neutral"];
  const sources = Array.isArray(answer.sources) ? answer.sources : [];
  const paragraphs = answer.text.split(/\n[ \t]*\n/).map((text) => `<p>${escapeHtml(text)}</p>`).join("");
  return `<div class="answer-details">
    <div class="answer-text">${paragraphs}</div>
    ${citationsMarkup(sources)}
    <div class="confidence">
      ${badge(scored ? `${label} · ${Math.round(value * 100)}%` : label, tone)}
      <small>Source grounding is not medical certainty.</small>
    </div>
  </div>`;
}

function feedbackMarkup(answer, { history = false, demoRating = "", notice } = {}) {
  const attribute = history ? "data-history-feedback" : "data-answer-feedback";
  return `<fieldset class="feedback-control" ${history ? `data-history-answer="${escapeHtml(answer.id)}"` : ""}>
    <legend>Rate this answer</legend>
    <div class="feedback-control__choices">
      ${FEEDBACK_OPTIONS.map(([rating, label, symbol]) => {
        const pressed = rating === answer.rating || rating === demoRating
          || (rating === "accuracy-concern" && Boolean(answer.accuracy_concern));
        return `<button type="button" class="feedback-choice feedback-choice--${rating}" ${attribute}="${rating}" aria-pressed="${pressed}">
          ${icon(symbol, 16)}<span>${label}</span>
        </button>`;
      }).join("")}
    </div>
    ${notice?.answerId && notice.answerId === answer.id ? `<p class="feedback-message feedback-message--${notice.tone}" role="${notice.tone === "error" ? "alert" : "status"}">
      <strong>${escapeHtml(notice.title)}</strong>${notice.body ? ` <span>${escapeHtml(notice.body)}</span>` : ""}
    </p>` : ""}
  </fieldset>`;
}

function answerMarkup(answer, responseFeedback, notice) {
  const feedbackLabel = FEEDBACK_OPTIONS.find(([rating]) => rating === responseFeedback)?.[1];
  return `<article class="chat-message chat-message--assistant" data-answer-id="${escapeHtml(answer.id || "")}">
    <header class="answer-header">
      <span class="chat-message__avatar">${icon("spark", 18)}</span>
      <strong>MedAssist</strong>
      <time datetime="${escapeHtml(answer.created_at)}">${escapeHtml(formatDateTime(answer.created_at))}</time>
    </header>
    ${answerDetailsMarkup(answer)}
    <footer class="answer-actions">
      ${feedbackMarkup(answer, { demoRating: responseFeedback, notice })}
      <button class="answer-retry" type="button" data-action="retry-answer">
        ${icon("refresh", 15)}<span>Retry response</span>
      </button>
      ${feedbackLabel ? `<p class="feedback-confirmation" role="status">Feedback saved for this session · ${feedbackLabel}</p>` : ""}
    </footer>
  </article>`;
}

export function mountPatientChat(container, context) {
  const isDemo = Boolean(DEMO_DATA_ENABLED && context.isDemo);
  const isPatient = context.user.role !== "doctor";
  let messages = isDemo && isPatient ? structuredClone(demoPatientMessages) : [];
  let history = isDemo && isPatient ? structuredClone(demoQuestionHistory) : [];
  let bodyMapContext = isPatient ? readBodyMapContext(context.user.id, BODY_MAP_REGION_CATALOG) : null;
  let tab = "ask";
  const account = context.user;
  const restored = returningDrafts.get(account);
  returningDrafts.delete(account);
  let category = restored?.category || "Symptoms";
  let responseFeedback = "";
  let draftText = restored?.text || "";
  let excludeMap = false;
  let historySearch = "";
  let historyStatus = "all";
  let historyCategory = "all";
  let feedback = null;
  let busy = false;
  const routeRequests = new AbortController();

  function tabsMarkup() {
    return `<div class="view-tabs" role="tablist" aria-label="Question workspace"><button type="button" role="tab" data-tab="ask" aria-selected="${tab === "ask"}" tabindex="${tab === "ask" ? "0" : "-1"}" class="${tab === "ask" ? "is-active" : ""}">Ask a question</button><button type="button" role="tab" data-tab="history" aria-selected="${tab === "history"}" tabindex="${tab === "history" ? "0" : "-1"}" class="${tab === "history" ? "is-active" : ""}">My submissions <span>${history?.length || 0}</span></button></div>`;
  }

  function relatedMarkup() {
    const questions = isDemo
      ? (demoRelatedQuestions[category] || []).filter((question) => question.toLowerCase() !== draftText.trim().toLowerCase())
      : relatedQuestions(history, category, draftText);
    return questions.length ? `<section class="related-questions" aria-labelledby="related-title">
      <h2 id="related-title">Related questions</h2><div>${questions.map((question) => `<button type="button" data-related-question="${escapeHtml(question)}">${escapeHtml(question)}<span aria-hidden="true">→</span></button>`).join("")}</div>
    </section>` : "";
  }

  function refreshRelatedQuestions() {
    const historyCount = container.querySelector('[data-tab="history"] span');
    if (historyCount) historyCount.textContent = String(history?.length || 0);
    const related = container.querySelector("#related-questions");
    if (related) related.innerHTML = relatedMarkup();
  }

  function bodyMapContextMarkup() {
    if (!bodyMapContext) return "";
    return `<section class="chat-body-context" aria-labelledby="body-context-title"><header><span class="chat-body-context__icon" aria-hidden="true">${icon("body", 20)}</span><div><p class="step-label">Attached</p><h2 id="body-context-title">Body map</h2><span>${bodyMapContext.areas.length} area${bodyMapContext.areas.length === 1 ? "" : "s"} · ${escapeHtml(relativeTime(bodyMapContext.createdAt))}</span></div><button class="text-button" type="button" data-action="remove-body-context">Remove</button></header><div class="chat-body-context__areas">${bodyMapContext.areas.map((area) => `<article><div><strong>${escapeHtml(area.region)}</strong><span>${escapeHtml(area.painType)} · ${escapeHtml(area.duration)}</span></div>${badge(`${area.severity}/10`, area.severity >= 8 ? "red" : area.severity >= 5 ? "amber" : "teal")}</article>`).join("")}</div><footer>${icon("activity", 15)}<span>Stays attached for subsequent questions until removed or replaced.</span></footer></section>`;
  }

  function patientQuestionMarkup(message) {
    return `<article class="chat-message chat-message--patient"><div class="chat-message__content"><div class="message-meta"><strong>You</strong><span>${escapeHtml(formatDateTime(message.created_at))}</span></div><p>${escapeHtml(message.text)}</p>${message.bodyMapAreas ? `<div class="message-attachment">${icon("body", 15)}<span>Body map attached · ${message.bodyMapAreas} area${message.bodyMapAreas === 1 ? "" : "s"}</span></div>` : ""}</div></article>`;
  }

  function askMarkup() {
    const conversation = messages.map((message) => {
      if (message.kind === "answer") return answerMarkup(message.answer, isDemo ? responseFeedback : "", feedback);
      if (message.kind === "notice") return `<div class="chat-system-note">${icon("activity", 18)}<span>${escapeHtml(message.text)}</span></div>`;
      return patientQuestionMarkup(message);
    }).join("");
    return `
      <aside class="chat-safety" aria-label="Medical safety">
        ${icon("shield", 19)}
        <p><strong>Educational information only.</strong> Answers do not provide diagnosis or personal treatment advice.
          For severe, life-threatening, or rapidly worsening symptoms, contact local emergency services.</p>
      </aside>
      ${feedback && !feedback.answerId ? statusBanner({ ...feedback, transient: feedback.tone === "info" || feedback.tone === "success" }) : ""}
      ${bodyMapContextMarkup()}
      ${conversation || busy ? `<section class="conversation" aria-label="Question and answer conversation" aria-live="polite">
        ${conversation}
        ${busy ? '<div class="chat-typing" role="status"><span class="spinner"></span><span>Checking local evidence…</span></div>' : ""}
      </section>` : ""}
      <form class="composer" id="question-form">
        <div class="composer__header">
          <label for="patient-question">Your question</label>
          <label class="composer-category" for="question-category">
            <span>Category</span>
            <select id="question-category">${CATEGORIES.map((item) => `<option${category === item ? " selected" : ""}>${item}</option>`).join("")}</select>
          </label>
        </div>
        <textarea id="patient-question" rows="3" placeholder="${bodyMapContext ? "What would you like to understand about these details?" : "Ask a general health question"}" maxlength="1200"${busy ? " disabled" : ""}>${escapeHtml(draftText)}</textarea>
        ${bodyMapContext ? `<label class="permission-check">
          <input id="exclude-body-map" type="checkbox"${excludeMap ? " checked" : ""}>
          <span><strong>Exclude the body map from this question</strong>
            <span>${bodyMapContext.areas.length > MAX_QUESTION_MAP_AREAS
              ? `A question can include up to ${MAX_QUESTION_MAP_AREAS} areas. Edit the map to include it.`
              : `${bodyMapContext.areas.length} selected area${bodyMapContext.areas.length === 1 ? "" : "s"}`}</span></span>
        </label>` : ""}
        ${isDemo ? "" : `<label class="permission-check">
          <input id="external-approval" type="checkbox" aria-labelledby="approval-label" aria-describedby="approval-detail">
          <span>
            <strong id="approval-label">Allow one request to Groq</strong>
            <span id="approval-detail">Send this general, non-identifying question and limited local evidence for one answer. Your identity, body map, history, and notes stay in MedAssist.</span>
          </span>
        </label>`}
        <div class="composer__footer">
          <div class="composer__meta">
            <span id="question-count">${draftText.length}/1200</span>
            <span class="composer__shortcut">Shift + Enter for a new line</span>
          </div>
          <button class="button button--primary" type="submit"${!draftText.trim() || busy ? " disabled" : ""}>
            <span>${busy ? "Checking…" : "Ask MedAssist"}</span><span aria-hidden="true">↑</span>
          </button>
        </div>
      </form>
      <div id="related-questions">${relatedMarkup()}</div>`;
  }

  function historyMarkup() {
    if (!isDemo && history === null) return `${statusBanner({ title: "Submission history unavailable", body: "Check the service and reload." })}${emptyState("History could not be loaded", "Check the connection and try reloading this page.")}`;
    if (!isDemo && Array.isArray(history) && history.length === 0) return emptyState("No submission history", "Your submitted questions will appear here.");
    const query = historySearch.trim().toLowerCase();
    const filtered = history.filter((item) => (historyStatus === "all" || item.status === historyStatus) && (historyCategory === "all" || item.category === historyCategory) && (!query || item.text.toLowerCase().includes(query)));
    const cards = filtered.map((item) => {
      const { answer } = item;
      return `<article>
        <div class="submission-meta">
          <span class="status-dot status-dot--${item.status}"><span aria-hidden="true"></span>${escapeHtml(titleCase(item.status))}</span>
          ${badge(item.category || "General", "neutral")}
          ${item.bodyMapAreas ? badge(`Body map · ${item.bodyMapAreas}`, "teal") : ""}
        </div>
        <h3>${escapeHtml(item.text)}</h3>
        <time datetime="${escapeHtml(item.created_at)}">${escapeHtml(relativeTime(item.created_at))}</time>
        ${item.reason ? `<p>${escapeHtml(item.reason)}</p>` : ""}
        ${answer ? `<div class="submission-answer">
          ${answerDetailsMarkup(answer)}
          <div class="answer-actions">${feedbackMarkup(answer, { history: true, notice: feedback })}</div>
        </div>` : ""}
      </article>`;
    }).join("");
    const list = cards ? `<div class="submission-list">${cards}</div>`
      : emptyState("No matching submissions", "Try a different search, status, or category.");
    return `${feedback && !feedback.answerId ? statusBanner({ ...feedback, transient: feedback.tone === "success" }) : ""}<section class="content-section submission-history"><div class="section-heading"><div><h2>My submissions</h2><p>${filtered.length} of ${history.length} shown</p></div></div><div class="toolbar"><label class="search-field">${icon("search")}<span class="sr-only">Search submissions</span><input id="history-search" type="search" value="${escapeHtml(historySearch)}" placeholder="Search questions"></label><label class="filter-field"><span>Status</span><select id="history-status"><option value="all">All statuses</option><option value="pending"${historyStatus === "pending" ? " selected" : ""}>Pending</option>${["answered", "abstained", "failed"].map((status) => `<option value="${status}"${historyStatus === status ? " selected" : ""}>${titleCase(status)}</option>`).join("")}</select></label><label class="filter-field"><span>Category</span><select id="history-category"><option value="all">All categories</option>${CATEGORIES.map((item) => `<option value="${item}"${historyCategory === item ? " selected" : ""}>${item}</option>`).join("")}</select></label></div><div id="history-results">${list}</div></section>`;
  }

  function render() {
    const count = bodyMapContext?.areas.length || 0;
    const mapLabel = count ? `Edit body map, ${count} selected area${count === 1 ? "" : "s"}` : "Open body map";
    const headerActions = `<button class="button button--secondary body-map-launcher${count ? " has-selection" : ""}" type="button"${busy ? " disabled" : ""} data-action="open-body-map" aria-label="${mapLabel}">${bodyMapSummaryIcon(bodyMapContext)}<span>Body map</span>${count ? `<strong>${count}</strong>` : ""}</button>`;
    container.innerHTML = `<div class="content-page chat-page">${pageHeader({ title: isPatient ? "Chatbot" : "My questions", actions: isPatient ? headerActions : "" })}${tabsMarkup()}${tab === "ask" ? askMarkup() : historyMarkup()}</div>`;
    bind();
  }

  function bind() {
    container.querySelector('[data-action="open-body-map"]')?.addEventListener("click", () => {
      returningDrafts.set(account, { text: draftText, category });
      context.navigate("/patient/body-map?return=chat");
    });
    container.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => { tab = button.dataset.tab; feedback = null; render(); }));
    const input = container.querySelector("#patient-question");
    const form = container.querySelector("#question-form");
    input?.addEventListener("input", () => {
      draftText = input.value;
      container.querySelector("#question-count").textContent = `${draftText.length}/1200`;
      form.querySelector('button[type="submit"]').disabled = !draftText.trim() || busy;
      const approval = container.querySelector("#external-approval");
      if (approval) approval.checked = false;
      refreshRelatedQuestions();
    });
    input?.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); } });
    container.querySelector("#exclude-body-map")?.addEventListener("change", (event) => {
      excludeMap = event.target.checked;
      const approval = container.querySelector("#external-approval");
      if (approval) approval.checked = false;
    });
    form?.addEventListener("submit", (event) => submit(event, input.value.trim()));
    container.querySelector("#question-category")?.addEventListener("change", (event) => { category = event.target.value; render(); requestAnimationFrame(() => container.querySelector("#patient-question")?.focus()); });
    container.querySelector('[data-action="remove-body-context"]')?.addEventListener("click", () => {
      bodyMapContext = null;
      clearBodyMapContext(context.user.id);
      feedback = { tone: "info", title: "Body map removed", body: "New questions will no longer include the body-map details." };
      render();
    });
    container.querySelector("#related-questions")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-related-question]");
      if (!button) return;
      input.value = button.dataset.relatedQuestion;
      input.dispatchEvent(new Event("input"));
      input.focus();
    });
    container.querySelector("#history-search")?.addEventListener("input", (event) => { historySearch = event.target.value; render(); requestAnimationFrame(() => { const searchInput = container.querySelector("#history-search"); searchInput?.focus(); searchInput?.setSelectionRange(historySearch.length, historySearch.length); }); });
    container.querySelector("#history-status")?.addEventListener("change", (event) => { historyStatus = event.target.value; render(); });
    container.querySelector("#history-category")?.addEventListener("change", (event) => { historyCategory = event.target.value; render(); });
    container.querySelectorAll("[data-answer-feedback]").forEach((button) => button.addEventListener("click", () => {
      const card = button.closest("[data-answer-id]");
      if (isDemo) { responseFeedback = button.dataset.answerFeedback; render(); return; }
      if (card?.dataset.answerId) saveFeedback(card.dataset.answerId, button.dataset.answerFeedback, button);
    }));
    container.querySelectorAll("[data-history-feedback]").forEach((button) => button.addEventListener("click", () => {
      const answerId = button.closest("[data-history-answer]")?.dataset.historyAnswer;
      if (!answerId) return;
      if (isDemo) { feedback = { answerId, tone: "success", title: "Feedback saved", body: "Demo feedback is kept for this session." }; return render(); }
      saveFeedback(answerId, button.dataset.historyFeedback, button);
    }));
    container.querySelectorAll('[data-action="retry-answer"]').forEach((button) => button.addEventListener("click", () => {
      const targetId = button.closest("[data-answer-id]")?.dataset.answerId;
      const answer = messages.find((message) => message.kind === "answer" && message.answer.id === targetId)?.answer;
      const previous = messages.find((message) => message.kind === "question" && message.id === answer?.question_id);
      if (previous) draftText = previous.text;
      tab = "ask"; feedback = { tone: "info", title: "Review before resubmitting", body: "The question is back in the composer. Submit it again only if you want a new request." };
      render(); container.querySelector("#patient-question")?.focus();
    }));
  }

  async function submit(event, text) {
    event.preventDefault();
    if (!text || busy) return;
    const includedMap = excludeMap ? null : bodyMapContext;
    feedback = null;
    if (includedMap?.areas.length > MAX_QUESTION_MAP_AREAS) {
      feedback = { tone: "warning", title: "Too many attached areas", body: `Edit the map to at most ${MAX_QUESTION_MAP_AREAS} areas or exclude it for this question.` };
      render();
      container.querySelector("#exclude-body-map")?.focus();
      return;
    }
    if (!isDemo && !container.querySelector("#external-approval")?.checked) {
      feedback = { tone: "warning", title: "Permission required", body: "Confirm permission for this one submission before asking." }; render(); return;
    }
    if (isDemo) {
      busy = true; render(); await delay(250);
      const created_at = new Date().toISOString();
      const bodyMapAreas = includedMap?.areas.length || 0;
      messages.push({ id: `q-${Date.now()}`, kind: "question", text, created_at, bodyMapAreas }, { id: `n-${Date.now()}`, kind: "notice", text: "No answer was generated in demo mode.", created_at });
      history.unshift({ id: `history-${Date.now()}`, category, text, status: "pending", created_at, helpful: null, bodyMapAreas });
      draftText = ""; excludeMap = false; busy = false; render(); container.querySelector("#patient-question")?.focus(); return;
    }
    busy = true; render();
    try {
      const mapPayload = includedMap ? {
        created_at: includedMap.createdAt,
        areas: includedMap.areas.map(({ id, region, painType, severity, duration }) => ({ id, region, pain_type: painType, severity, duration })),
      } : undefined;
      const result = await api.askQuestion({ request_id: crypto.randomUUID(), text, category, ...(mapPayload ? { body_map: mapPayload } : {}), external_ok: true });
      if (routeRequests.signal.aborted) return;
      const q = result.question;
      messages.push({ id: q.id, kind: "question", text: q.text, created_at: q.created_at, bodyMapAreas: mapPayload?.areas.length || 0 });
      if (result.answer) messages.push({ id: result.answer.id, kind: "answer", answer: result.answer });
      else messages.push({ id: `n-${q.id}`, kind: "notice", text: result.reason || "No supported answer was available." });
      history = [{ ...q, answer: result.answer, reason: result.reason, status: q.status }, ...(Array.isArray(history) ? history : [])];
      draftText = ""; excludeMap = false; busy = false; tab = "ask"; feedback = result.answer ? null : { tone: "info", title: "No answer generated", body: result.reason || "The evidence did not support an answer." };
    } catch (error) {
      if (routeRequests.signal.aborted) return;
      await loadHistory().catch(() => {});
      busy = false;
      feedback = { tone: "error", title: "Question could not be completed", body: describeApiError(error) };
    }
    if (!routeRequests.signal.aborted) {
      render(); container.querySelector("#patient-question")?.focus({ preventScroll: true });
    }
  }

  async function saveFeedback(answerId, clicked, button) {
    if (busy) return;
    const saved = history?.find((item) => item.answer?.id === answerId)?.answer;
    const visible = messages.find((item) => item.kind === "answer" && item.answer.id === answerId)?.answer;
    const current = saved || visible;
    if (!current) return;
    const usefulness = current.rating === "accuracy-concern" ? null : current.rating;
    const concern = Boolean(current.accuracy_concern || current.rating === "accuracy-concern");
    const nextUsefulness = clicked === "accuracy-concern" ? usefulness : (usefulness === clicked ? null : clicked);
    const nextConcern = clicked === "accuracy-concern" ? !concern : concern;
    const body = { rating: nextUsefulness || (nextConcern ? "accuracy-concern" : null), accuracy_concern: nextConcern };
    busy = true;
    try {
      if (!body.rating) await api.deleteFeedback(answerId);
      else if (current.rating) await api.updateFeedback(answerId, body);
      else await api.createFeedback(answerId, body);
      if (saved) Object.assign(saved, body);
      if (visible) Object.assign(visible, body);
      feedback = { answerId, tone: "success", title: "Feedback saved" };
    } catch (error) {
      feedback = { answerId, tone: "error", title: "Feedback not saved", body: describeApiError(error) };
    } finally {
      busy = false;
      if (!routeRequests.signal.aborted) {
        const restoreFocus = document.activeElement === button;
        render();
        if (restoreFocus) {
          const id = CSS.escape(answerId);
          const action = `[data-answer-id="${id}"] [data-answer-feedback="${clicked}"]`;
          const historyAction = `[data-history-answer="${id}"] [data-history-feedback="${clicked}"]`;
          container.querySelector(`${action}, ${historyAction}`)?.focus({ preventScroll: true });
        }
      }
    }
  }

  async function loadHistory() {
    const items = await api.getQuestions({ signal: routeRequests.signal });
    history = items.map((item) => ({ ...item.question, answer: item.answer, reason: item.reason }));
  }

  render();
  if (restored) requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!routeRequests.signal.aborted) container.querySelector("#patient-question")?.focus({ preventScroll: true });
  }));
  if (!isDemo) loadHistory().then(() => {
    if (routeRequests.signal.aborted) return;
    if (tab === "history") render();
    else refreshRelatedQuestions();
  }).catch((error) => {
    if (routeRequests.signal.aborted) return;
    history = null;
    feedback = { tone: "warning", title: "History unavailable", body: describeApiError(error) };
    if (!busy) render();
  });
  return () => routeRequests.abort();
}

function delay(ms) { return new Promise((resolve) => window.setTimeout(resolve, ms)); }
