import { ApiError, api, describeApiError } from "../api/client.js";
import { badge, escapeHtml, loadingState, pageHeader, sectionHeading, statusBanner } from "../components/ui.js";

const measures = [
  ["Answer accuracy", "Matches the reference answer", "accuracy"],
  ["Faithfulness", "Claims are supported by sources", "faithfulness"],
  ["Retrieval quality", "Retrieved context is relevant", "retrieval_quality"],
  ["Latency", "End-to-end response time", "latency_ms"],
];

function measureValue(run, key) {
  const value = run?.[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return "Not run";
  return key === "latency_ms" ? `${value} ms` : `${(value * 100).toFixed(1)}%`;
}

export function mountEvaluation(container, { isDemo }) {
  let state = "loading", detail = "", run = null;
  const request = new AbortController();

  function render() {
    const retry = '<button class="button button--secondary button--small" data-action="retry" type="button">Retry</button>';
    const status = state === "loading" ? loadingState("Checking evaluation status")
      : state === "reachable" ? statusBanner(run
        ? { title: "Reviewed Plain RAG results", body: `Date: ${run.date} · Sample: ${run.sample_id} · Cases: ${run.n}${run.accuracy_reviewed ? ` · Accuracy: ${run.accuracy_correct} of ${run.accuracy_reviewed} reviewed` : ""} · Index digest: ${run.index_digest}` }
        : { title: "No results yet", body: "No reviewed evaluation summary is available." })
      : state === "unavailable" ? statusBanner({ title: "Evaluation unavailable", body: detail, action: retry })
      : statusBanner({ tone: "error", title: "Could not check evaluation status", body: detail,
        action: retry });
    container.innerHTML = `<div class="content-page content-page--wide">
      ${pageHeader({ title: "RAG evaluation", actions: badge(state === "loading" ? "Checking" : state !== "reachable" ? "Unavailable" : run ? "Reviewed results" : "Not run") })}
      ${status}
      <section class="content-section">${sectionHeading("Approaches")}
        <div class="comparison-grid"><article><div class="comparison-grid__heading"><span>Baseline</span>${badge("Plain RAG")}</div><h3>Single retrieval pass</h3><ol><li><span>1</span>Receive the question</li><li><span>2</span>Retrieve matching context</li><li><span>3</span>Generate an answer</li></ol></article>
        <div class="comparison-vs" aria-hidden="true">vs</div>
        <article><div class="comparison-grid__heading"><span>Outside current scope</span>${badge("Agentic RAG", "teal")}</div><h3>Corrective retrieval</h3><ol><li><span>1</span>Retrieve and check context</li><li><span>2</span>Reformulate when needed</li><li><span>3</span>Retry and generate an answer</li></ol></article></div>
      </section>
      <section class="content-section">${sectionHeading("Measures")}
        <div class="measure-table-wrap"><table class="measure-table"><thead><tr><th>Measure</th><th>Definition</th><th>Plain RAG</th><th>Agentic RAG</th></tr></thead>
        <tbody>${measures.map(([label, definition, key]) => `<tr><th scope="row">${label}</th><td>${definition}</td><td>${escapeHtml(state === "reachable" ? measureValue(run, key) : "—")}</td><td>Not run</td></tr>`).join("")}</tbody></table></div>
      </section></div>`;
    container.querySelector('[data-action="retry"]')?.addEventListener("click", load);
  }

  async function load() {
    state = "loading";
    run = null;
    render();
    try {
      const result = isDemo ? { run: null } : await api.getEvaluationStatus({ signal: request.signal });
      run = result.run;
      state = "reachable";
    } catch (error) {
      detail = describeApiError(error);
      state = error instanceof ApiError && error.kind === "unavailable" ? "unavailable" : "error";
    }
    if (!request.signal.aborted) render();
  }

  load();
  return () => request.abort();
}
