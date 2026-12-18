import { ApiError, api, describeApiError } from "../api/client.js";
import { escapeHtml, loadingState, pageHeader, statusBanner } from "../components/ui.js";
import "../dashboard/operations.css";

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
    const notice = state === "loading" ? loadingState("Checking evaluation status")
      : state === "reachable" && !run ? statusBanner({ title: "No reviewed results", body: "The evaluation service is reachable. No reviewed Plain RAG sample is available yet." })
      : state === "unavailable" ? statusBanner({ title: "Evaluation unavailable", body: detail, action: retry })
      : state === "error" ? statusBanner({ tone: "error", title: "Could not check evaluation status", body: detail, action: retry }) : "";
    const metadata = run ? `<dl class="eval-evidence-meta"><div><dt>Run date</dt><dd>${escapeHtml(run.date)}</dd></div><div><dt>Sample</dt><dd class="mono">${escapeHtml(run.sample_id)}</dd></div><div><dt>Cases</dt><dd>${escapeHtml(String(run.n))}</dd></div><div><dt>Index digest</dt><dd class="mono" title="${escapeHtml(run.index_digest)}">${escapeHtml(run.index_digest)}</dd></div>${run.accuracy_reviewed ? `<div><dt>Accuracy review</dt><dd>${escapeHtml(String(run.accuracy_correct))} of ${escapeHtml(String(run.accuracy_reviewed))}</dd></div>` : ""}</dl>` : "";
    container.innerHTML = `<div class="content-page content-page--wide ops-evaluation">
      ${pageHeader({ eyebrow: "Administration", title: "RAG evaluation" })}
      ${notice}
      ${metadata}
      <section class="content-section eval-evidence-section" aria-label="Evaluation evidence">
        <div class="measure-table-wrap"><table class="measure-table"><caption>Evaluation measures · Plain RAG results are shown only when supplied by the reviewed sample.</caption><thead><tr><th scope="col">Measure</th><th scope="col">Definition</th><th scope="col">Plain RAG</th><th scope="col">Agentic RAG</th></tr></thead>
        <tbody>${measures.map(([label, definition, key]) => `<tr><th scope="row">${label}</th><td>${definition}</td><td>${escapeHtml(state === "reachable" ? measureValue(run, key) : state === "loading" ? "Checking" : "Not run")}</td><td>Not run</td></tr>`).join("")}</tbody></table></div>
      </section>
      <details class="eval-approach-disclosure"><summary>Comparison approaches</summary><div><p><strong>Plain RAG:</strong> retrieve matching local context once, then generate an answer.</p><p><strong>Agentic RAG:</strong> may check context quality and repeat retrieval before generating an answer. It is outside current scope; no results are available.</p></div></details>
    </div>`;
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
