import { escapeHtml, safeUrl } from "./ui.js";
import { icon } from "./icons.js";

export function citationsMarkup(sources, { heading = true } = {}) {
  const entries = sources.map((source, index) => {
    const url = safeUrl(source.url);
    const title = escapeHtml(source.title);
    const site = url === "#" ? "" : escapeHtml(new URL(source.url).hostname);
    return `<li>
      <span class="citation-index">${index + 1}</span>
      <div class="citation-content">
        ${url === "#" ? `<strong>${title}</strong>` : `<a href="${url}" target="_blank" rel="noreferrer"><span>${title}</span>${icon("external", 14)}</a>`}
        ${site ? `<span class="citation-site">${site}</span>` : ""}
        ${source.snippet ? `<p>${escapeHtml(source.snippet)}</p>` : ""}
      </div>
    </li>`;
  }).join("");
  return `<section class="citations" aria-label="Sources">
    ${heading ? `<div class="citations__heading"><strong>Sources</strong><span>${sources.length} reference${sources.length === 1 ? "" : "s"}</span></div>` : ""}
    ${entries ? `<ol>${entries}</ol>` : '<p class="muted">No sources were included.</p>'}
  </section>`;
}
