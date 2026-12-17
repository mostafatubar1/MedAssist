export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}

export const safeText = escapeHtml;

export function safeUrl(value) {
  try {
    const url = new URL(String(value));
    return ["http:", "https:"].includes(url.protocol) ? escapeHtml(url.href) : "#";
  } catch { return "#"; }
}

export function brand(compact = false) {
  return `<a class="brand${compact ? " brand--compact" : ""}" href="/" data-link aria-label="MedAssist home"><span class="brand__mark"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 3.5a10.5 10.5 0 1 0 10.5 10.5A10.5 10.5 0 0 0 14 3.5Z"/><path d="M14 8v12M8 14h12"/></svg></span><span class="brand__text">MedAssist</span></a>`;
}

export function badge(text, tone = "neutral") { return `<span class="badge badge--${tone}">${escapeHtml(text)}</span>`; }

export function pageHeader({ title, actions = "" }) {
  return `<header class="page-header"><h1>${escapeHtml(title)}</h1>${actions ? `<div class="page-header__actions">${actions}</div>` : ""}</header>`;
}

export function statusBanner({ tone = "info", title, body, action = "", transient = false, timeout = 4500 }) {
  const symbol = tone === "success" ? "✓" : tone === "error" ? "!" : "i";
  const lifecycle = transient ? ` data-transient data-timeout="${Math.max(1000, Number(timeout) || 4500)}"` : "";
  const dismiss = transient ? '<button class="status-banner__dismiss" type="button" data-action="dismiss-notice" aria-label="Dismiss notification">×</button>' : "";
  return `<section class="status-banner status-banner--${tone}" role="${tone === "error" ? "alert" : "status"}"${lifecycle}><span class="status-banner__icon" aria-hidden="true">${symbol}</span><div class="status-banner__content"><strong>${escapeHtml(title)}</strong><div>${escapeHtml(body)}</div></div>${action ? `<div class="status-banner__action">${action}</div>` : dismiss}</section>`;
}

export function loadingState(label = "Loading") {
  return `<div class="state-block" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><strong>${escapeHtml(label)}</strong></div>`;
}

export function emptyState(title, description, action = "") {
  return `<div class="state-block state-block--empty"><strong>${escapeHtml(title)}</strong>${description ? `<span>${escapeHtml(description)}</span>` : ""}${action}</div>`;
}

export function sectionHeading(title, description = "", action = "") {
  return `<div class="section-heading"><div><h2>${escapeHtml(title)}</h2>${description ? `<p>${escapeHtml(description)}</p>` : ""}</div>${action}</div>`;
}

export function field({ label, id, type = "text", value = "", autocomplete = "", placeholder = "", hint = "", error = "", required = false, readonly = false }) {
  const description = error || hint;
  return `<div class="field${error ? " field--error" : ""}"><label for="${id}">${escapeHtml(label)}${required ? '<span aria-hidden="true"> *</span>' : ""}</label><input id="${id}" name="${id}" type="${type}" value="${escapeHtml(value)}"${autocomplete ? ` autocomplete="${autocomplete}"` : ""}${placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : ""}${required ? " required" : ""}${readonly ? " readonly" : ""}${description ? ` aria-describedby="${id}-description"` : ""}>${description ? `<p id="${id}-description" class="${error ? "field__error" : "field__hint"}">${escapeHtml(description)}</p>` : ""}</div>`;
}

export function noticeController(root) {
  const states = new WeakMap();
  const dismiss = (notice) => {
    if (!notice || notice.classList.contains("is-dismissing")) return;
    const state = states.get(notice);
    if (state?.timer) window.clearTimeout(state.timer);
    notice.classList.add("is-dismissing");
    const remove = () => notice.remove();
    notice.addEventListener("animationend", remove, { once: true });
    window.setTimeout(remove, 300);
  };
  const start = (notice) => {
    if (!(notice instanceof HTMLElement) || states.has(notice)) return;
    const state = { remaining: Math.max(1000, Number(notice.dataset.timeout) || 4500), started: 0, timer: 0 };
    states.set(notice, state);
    const resume = () => {
      if (!notice.isConnected || state.timer || notice.classList.contains("is-dismissing")) return;
      state.started = performance.now();
      state.timer = window.setTimeout(() => dismiss(notice), state.remaining);
    };
    const pause = () => {
      if (!state.timer) return;
      window.clearTimeout(state.timer);
      state.timer = 0;
      state.remaining = Math.max(0, state.remaining - (performance.now() - state.started));
    };
    notice.addEventListener("pointerenter", pause);
    notice.addEventListener("pointerleave", resume);
    notice.addEventListener("focusin", pause);
    notice.addEventListener("focusout", (event) => { if (!notice.contains(event.relatedTarget)) resume(); });
    resume();
  };
  const scan = (node) => {
    if (!(node instanceof Element)) return;
    if (node.matches("[data-transient]")) start(node);
    node.querySelectorAll("[data-transient]").forEach(start);
  };
  const observer = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(scan)));
  observer.observe(root, { childList: true, subtree: true });
  scan(root);
  return { dismiss, disconnect: () => observer.disconnect() };
}

export function installKeyboardHelpers(root) {
  const onKeydown = (event) => {
    const dialog = event.target.closest?.('[role="dialog"][aria-modal="true"]');
    if (dialog) {
      if (event.key === "Escape") {
        const close = dialog.querySelector('[data-action^="close-"]');
        if (close) { event.preventDefault(); close.click(); }
        return;
      }
      if (event.key === "Tab") {
        const focusable = [...dialog.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
          .filter((element) => element.getClientRects().length);
        if (!focusable.length) { event.preventDefault(); dialog.focus(); return; }
        const first = focusable[0];
        const last = focusable.at(-1);
        if (document.activeElement === dialog) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
        else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    const tab = event.target.closest?.('[role="tab"]');
    if (!tab || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const tablist = tab.closest('[role="tablist"]');
    if (!tablist) return;
    const tabs = [...tablist.querySelectorAll('[role="tab"]:not(:disabled)')];
    const current = tabs.indexOf(tab);
    if (current < 0) return;
    event.preventDefault();
    const backwards = event.key === "ArrowLeft" || event.key === "ArrowUp";
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (backwards ? -1 : 1) + tabs.length) % tabs.length;
    const tablistIndex = [...root.querySelectorAll('[role="tablist"]')].indexOf(tablist);
    tabs[nextIndex].click();
    requestAnimationFrame(() => {
      const currentList = root.querySelectorAll('[role="tablist"]')[tablistIndex];
      currentList?.querySelector('[role="tab"][aria-selected="true"]')?.focus();
    });
  };
  root.addEventListener("keydown", onKeydown);
  return () => root.removeEventListener("keydown", onKeydown);
}
