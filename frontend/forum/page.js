import "./view.css";
import { badge, emptyState, escapeHtml, pageHeader, statusBanner } from "../components/ui.js";
import { icon } from "../components/icons.js";
import { demoForumPosts } from "../demo/data.js";
import { api, describeApiError } from "../api/client.js";
import { formatDateTime, relativeTime, titleCase } from "../utils/format.js";

const CATEGORIES = ["All topics", "Appointments", "Evidence", "Preventive care", "Treatments"];

function mountForumDemo(container, context) {
  const role = context.user.role;
  const { isDemo } = context;
  let posts = isDemo ? structuredClone(demoForumPosts) : [];
  let selectedId = posts[0]?.id || null;
  let search = "";
  let category = "All topics";
  let composing = false;
  let feedback = "";
  const localReplies = new Map();

  function filteredPosts() {
    const query = search.trim().toLowerCase();
    return posts.filter((post) => (role === "admin" || !post.moderated) && (category === "All topics" || post.category === category) && (!query || [post.title, post.body, post.author].some((value) => value.toLowerCase().includes(query))));
  }

  function feedMarkup() {
    const filtered = filteredPosts();
    if (!filtered.length) return emptyState("No matching discussions", "Try a different search or topic filter.");
    return filtered.map((post) => `<button class="forum-post${post.id === selectedId ? " is-selected" : ""}" type="button" data-post-id="${post.id}" aria-pressed="${post.id === selectedId}"><span class="forum-post__meta">${badge(post.category, "neutral")}<time datetime="${post.created_at}">${escapeHtml(relativeTime(post.created_at))}</time></span><strong>${escapeHtml(post.title)}</strong><span>${escapeHtml(post.body)}</span><small>${escapeHtml(post.author)} · ${post.replies} repl${post.replies === 1 ? "y" : "ies"}${post.moderated ? " · hidden by moderator" : ""}</small></button>`).join("");
  }

  function detailMarkup() {
    const post = posts.find((item) => item.id === selectedId);
    if (!post) return emptyState("Choose a discussion", "Select a topic to read and join the conversation.");
    const addedReplies = localReplies.get(post.id) || [];
    const replies = addedReplies.map((reply) => `<div class="forum-reply forum-reply--new"><span class="forum-reply__avatar">${escapeHtml(reply.author.charAt(0).toUpperCase())}</span><div><div><strong>${escapeHtml(reply.author)}</strong><time datetime="${escapeHtml(reply.created_at)}">${escapeHtml(relativeTime(reply.created_at))}</time></div><p>${escapeHtml(reply.body)}</p></div></div>`).join("");
    const controls = role === "admin"
      ? `<div class="moderation-bar">${icon("shield", 18)}<div><strong>Moderation</strong><span>Manage this discussion.</span></div><button class="button button--${post.moderated ? "secondary" : "danger"} button--small" type="button" data-action="moderate">${post.moderated ? "Restore topic" : "Hide topic"}</button></div>`
      : `<div class="forum-safety-actions"><span>See private information or unsafe advice?</span><button class="text-button" type="button" data-action="report-topic">Report this topic</button></div>`;
    return `<article class="forum-detail__post"><div class="forum-detail__meta">${badge(post.category, "blue")}${badge(titleCase(post.role), post.role === "doctor" ? "teal" : "neutral")}<time datetime="${post.created_at}">${escapeHtml(formatDateTime(post.created_at))}</time></div><h2>${escapeHtml(post.title)}</h2><p>${escapeHtml(post.body)}</p><div class="forum-author"><span>${escapeHtml(post.author.charAt(0))}</span><div><strong>${escapeHtml(post.author)}</strong><small>${escapeHtml(titleCase(post.role))}</small></div></div></article><section class="forum-replies" aria-labelledby="replies-title"><div class="section-heading"><div><h2 id="replies-title">Discussion</h2><p>${post.replies} repl${post.replies === 1 ? "y" : "ies"}</p></div></div><div class="forum-reply"><span class="forum-reply__avatar">M</span><div><div><strong>MedAssist community member</strong><time>${escapeHtml(relativeTime(post.created_at))}</time></div><p>I found it helpful to write down my questions before the appointment so I did not forget anything important.</p></div></div>${replies}<form class="forum-reply-form" id="reply-form"><label for="forum-reply">Add to this discussion</label><textarea id="forum-reply" rows="3" maxlength="600" required placeholder="Share a general, respectful response"${postingEnabled ? "" : " disabled"}>${escapeHtml(replyDraft)}</textarea>${formError && !composing && !reporting ? `<p role="alert">${escapeHtml(formError)}</p>` : ""}<div><small>Do not post private patient information or request emergency help here.</small><button class="button button--primary button--small" type="submit">Post reply</button></div></form></section>${controls}`;
  }

  function composerMarkup() {
    if (!composing) return "";
    return `<div class="modal-backdrop" data-action="composer-backdrop"><section class="review-dialog" role="dialog" aria-modal="true" aria-labelledby="new-topic-title" tabindex="-1"><div class="review-dialog__header"><div><h2 id="new-topic-title">New topic</h2></div><button class="icon-button" type="button" data-action="close-composer" aria-label="Close">×</button></div><form class="forum-topic-form" id="topic-form"><label class="field"><span>Topic</span><select id="topic-category">${CATEGORIES.slice(1).map((item) => `<option>${item}</option>`).join("")}</select></label><label class="field"><span>Title</span><input id="topic-title" maxlength="100" required></label><label class="field"><span>Discussion</span><textarea id="topic-body" rows="5" maxlength="900" required></textarea></label><p class="review-note">Keep discussions general and do not include private patient information.</p><div class="form-actions"><button class="button button--secondary" type="button" data-action="close-composer">Cancel</button><button class="button button--primary" type="submit">Publish topic</button></div></form></section></div>`;
  }

  function render() {
    if (!isDemo) {
      container.innerHTML = `<div class="content-page content-page--wide">${pageHeader({ title: role === "admin" ? "Forum moderation" : "Community" })}<section class="content-section">${emptyState("Community unavailable", "Discussions are not available right now.")}</section></div>`;
      return;
    }
    container.innerHTML = `<div class="content-page content-page--wide forum-page">${pageHeader({ title: role === "admin" ? "Forum moderation" : "Community", actions: `<button class="button button--primary" type="button" data-action="new-topic">Start a topic</button>` })}${feedback ? statusBanner({ tone: "success", title: "Done", body: feedback, transient: true }) : ""}<div class="forum-workspace${!selected ? " forum-workspace--empty" : ""}"><aside class="forum-feed" aria-label="Discussion topics"><div class="forum-toolbar"><label class="search-field">${icon("search")}<span class="sr-only">Search discussions</span><input id="forum-search" type="search" value="${escapeHtml(search)}" placeholder="Search discussions"></label><select id="forum-category" aria-label="Filter by topic">${CATEGORIES.map((item) => `<option${category === item ? " selected" : ""}>${item}</option>`).join("")}</select></div><div id="forum-posts">${feedMarkup()}</div></aside><section class="forum-detail" aria-label="Selected discussion">${detailMarkup()}</section></div>${composerMarkup()}</div>`;
    bind();
  }

  function bind() {
    container.querySelector("#forum-search")?.addEventListener("input", (event) => { search = event.target.value; container.querySelector("#forum-posts").innerHTML = feedMarkup(); bindPostButtons(); });
    container.querySelector("#forum-category")?.addEventListener("change", (event) => { category = event.target.value; container.querySelector("#forum-posts").innerHTML = feedMarkup(); bindPostButtons(); });
    bindPostButtons();
    container.querySelector('[data-action="new-topic"]')?.addEventListener("click", () => { composing = true; render(); requestAnimationFrame(() => container.querySelector(".review-dialog")?.focus()); });
    container.querySelectorAll('[data-action="close-composer"]').forEach((button) => button.addEventListener("click", () => { composing = false; render(); requestAnimationFrame(() => container.querySelector('[data-action="new-topic"]')?.focus()); }));
    container.querySelector('[data-action="composer-backdrop"]')?.addEventListener("click", (event) => { if (event.target === event.currentTarget) { composing = false; render(); requestAnimationFrame(() => container.querySelector('[data-action="new-topic"]')?.focus()); } });
    container.querySelector("#topic-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const post = { id: `forum-${Date.now()}`, author: context.user.email, role, category: container.querySelector("#topic-category").value, title: container.querySelector("#topic-title").value.trim(), body: container.querySelector("#topic-body").value.trim(), created_at: new Date().toISOString(), replies: 0, moderated: false };
      posts = [post, ...posts]; selectedId = post.id; composing = false; feedback = "Topic added for this session."; render();
    });
    container.querySelector("#reply-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const post = posts.find((item) => item.id === selectedId);
      const reply = container.querySelector("#forum-reply").value.trim();
      if (!post || !reply) return;
      const added = localReplies.get(post.id) || [];
      added.push({ author: context.user.email, body: reply, created_at: new Date().toISOString() });
      localReplies.set(post.id, added);
      post.replies += 1;
      feedback = "Reply added for this session.";
      render();
    });
    container.querySelector('[data-action="report-topic"]')?.addEventListener("click", () => { feedback = "Report saved for this session."; render(); });
    container.querySelector('[data-action="moderate"]')?.addEventListener("click", () => { const post = posts.find((item) => item.id === selectedId); if (post) post.moderated = !post.moderated; feedback = post?.moderated ? "Topic hidden for this session." : "Topic restored for this session."; render(); });
  }

  function bindPostButtons() {
    container.querySelectorAll("[data-post-id]").forEach((button) => button.addEventListener("click", () => {
      selectedId = button.dataset.postId;
      render();
      requestAnimationFrame(() => {
        const selected = [...container.querySelectorAll("[data-post-id]")].find((item) => item.dataset.postId === selectedId);
        selected?.focus({ preventScroll: true });
        selected?.scrollIntoView({ block: "nearest", inline: "center" });
      });
    }));
  }

  render();
}

export function mountForum(container, context) {
  if (context.isDemo) return mountForumDemo(container, context);
  return mountForumLive(container, context);
}

function mountForumLive(container, context) {
  const role = context.user.role;
  const admin = role === "admin";
  let topics = [];
  let reports = [];
  let selectedId = null;
  let selected = null;
  let q = "";
  let category = "";
  let reportStatus = "open";
  let busy = false;
  let feedback = "";
  let failure = "";
  let composing = false;
  let postingEnabled = false;
  let postingKnown = false;
  let topicDraft = { category: "Appointments", title: "", body: "" };
  let replyDraft = "";
  let formError = "";
  let reporting = false;
  let reportDraft = { reason: "Private information", details: "" };
  let returnReportId = null;

  const authorLabel = (authorRole) => authorRole === "doctor" ? "Provider member" : "Patient member";
  const categories = ["Appointments", "Evidence", "Preventive care", "Treatments"];

  async function loadTopics() {
    const result = await api.listForumTopics({ q, category: category || undefined });
    topics = result.items;
    postingEnabled = result.posting_enabled;
    postingKnown = true;
    if (!selectedId || !topics.some((post) => post.id === selectedId)) selectedId = topics[0]?.id || null;
    selected = selectedId ? await api.getForumTopic(selectedId) : null;
  }

  async function loadReports() {
    if (admin) reports = (await api.listForumReports({ status: reportStatus })).items;
  }

  async function refresh() {
    failure = "";
    try {
      await loadTopics();
      await loadReports();
    } catch (error) {
      failure = describeApiError(error);
      topics = [];
      selected = null;
    }
    render();
  }

  function topicList() {
    if (!topics.length) {
      const filtered = Boolean(q.trim() || category);
      return `<section class="forum-empty-state" aria-live="polite"><h2>${filtered ? "No discussions match these filters" : "Start the first discussion"}</h2><p>${filtered ? "Clear your search or choose another topic." : "Share a general question for the community. Keep personal medical details private."}</p>${filtered ? '<button class="text-button" type="button" data-clear-filters>Clear search and topic</button>' : ""}</section>`;
    }
    return topics.map((post) => `<button class="forum-post${post.id === selectedId ? " is-selected" : ""}" type="button" data-post-id="${post.id}" aria-pressed="${post.id === selectedId}"><span class="forum-post__meta">${badge(post.category, "neutral")}<time datetime="${post.created_at}">${escapeHtml(relativeTime(post.created_at))}</time></span><strong>${escapeHtml(post.title)}</strong><span>${escapeHtml(post.body)}</span><small>${escapeHtml(authorLabel(post.author_role))} · ${post.reply_count} repl${post.reply_count === 1 ? "y" : "ies"}${post.hidden ? " · hidden" : ""}</small></button>`).join("");
  }

  function reportPanel() {
    if (!admin) return "";
    return `<section class="forum-reports" aria-labelledby="forum-reports-title"><div class="section-heading"><div><h2 id="forum-reports-title">Reports</h2><p>Review community reports and record their outcome.</p></div><select id="forum-report-status" aria-label="Filter reports"><option value="open"${reportStatus === "open" ? " selected" : ""}>Open</option><option value="resolved"${reportStatus === "resolved" ? " selected" : ""}>Resolved</option></select></div>${reports.length ? `<div class="forum-report-list">${reports.map((report) => `<article class="forum-report-card"><div class="forum-detail__meta">${badge(report.reason, "blue")}${badge(report.status, report.status === "open" ? "warning" : "neutral")}<time>${escapeHtml(formatDateTime(report.created_at))}</time></div><h3>${escapeHtml(report.topic_title)}</h3><p>${escapeHtml(report.details || "No extra details provided.")}</p><div class="forum-report-card__actions"><button class="text-button" type="button" data-report-id="${report.id}" data-open-topic="${report.topic_id}">Open discussion</button>${report.status === "open" ? `<button class="button button--secondary button--small" type="button" data-resolve-report="${report.id}">Resolve report</button>` : ""}</div></article>`).join("")}</div>` : emptyState("No reports", "There are no reports in this queue.")}</section>`;
  }

  function detail() {
    const post = selected;
    if (!post) return `<section class="forum-detail">${emptyState("Choose a discussion", "Select a topic to read and join the conversation.")}</section>`;
    const canPost = !admin;
    const replies = post.replies.map((reply) => `<div class="forum-reply"><span class="forum-reply__avatar">${escapeHtml(authorLabel(reply.author_role).charAt(0))}</span><div><div><strong>${escapeHtml(authorLabel(reply.author_role))}</strong><time datetime="${reply.created_at}">${escapeHtml(relativeTime(reply.created_at))}</time></div><p>${escapeHtml(reply.body)}</p>${reply.is_owner && canPost && postingEnabled ? `<div><button class="text-button" type="button" data-edit-reply="${reply.id}">Edit</button> <button class="text-button" type="button" data-delete-reply="${reply.id}">Delete</button></div>` : ""}${admin ? `<button class="button button--secondary button--small" type="button" data-moderate-reply="${reply.id}" data-hidden="${reply.hidden}">${reply.hidden ? "Restore reply" : "Hide reply"}</button>` : ""}</div></div>`).join("");
    const moderator = admin ? `<div class="moderation-bar">${icon("shield", 18)}<div><strong>Moderation</strong><span>Manage visibility for this discussion.</span></div><button class="button button--${post.hidden ? "secondary" : "danger"} button--small" type="button" data-moderate-topic="${post.id}" data-hidden="${post.hidden}">${post.hidden ? "Restore topic" : "Hide topic"}</button></div>` : `<div class="forum-safety-actions"><span>See private information or unsafe advice?</span><button class="text-button" type="button" data-report-topic="${post.id}"${postingEnabled ? "" : " disabled"}>Report this topic</button></div>`;
    return `<section class="forum-detail" tabindex="-1" aria-label="Selected discussion">${returnReportId ? `<button class="text-button" type="button" data-return-report>Return to report</button>` : ""}<article class="forum-detail__post"><div class="forum-detail__meta">${badge(post.category, "blue")}${badge(authorLabel(post.author_role), post.author_role === "doctor" ? "teal" : "neutral")}${post.hidden ? badge("Hidden", "warning") : ""}<time datetime="${post.created_at}">${escapeHtml(formatDateTime(post.created_at))}</time></div><h2 id="forum-detail-title" tabindex="-1">${escapeHtml(post.title)}</h2><p>${escapeHtml(post.body)}</p><div class="forum-author"><span>${escapeHtml(authorLabel(post.author_role).charAt(0))}</span><div><strong>${escapeHtml(authorLabel(post.author_role))}</strong><small>${escapeHtml(titleCase(post.author_role))}</small></div></div>${post.is_owner && canPost && postingEnabled ? `<div><button class="text-button" type="button" data-edit-topic="${post.id}">Edit topic</button> <button class="text-button" type="button" data-delete-topic="${post.id}">Delete topic</button></div>` : ""}</article><section class="forum-replies" aria-labelledby="replies-title"><div class="section-heading"><div><h2 id="replies-title">Discussion</h2><p>${post.reply_count} repl${post.reply_count === 1 ? "y" : "ies"}</p></div></div>${replies || emptyState("No replies yet", "Start a general, respectful conversation.")}${canPost ? `<form class="forum-reply-form" id="reply-form"><label for="forum-reply">Add to this discussion</label><textarea id="forum-reply" rows="3" maxlength="600" required placeholder="Share a general, respectful response"${postingEnabled ? "" : " disabled"}>${escapeHtml(replyDraft)}</textarea>${formError && !composing && !reporting ? `<p role="alert">${escapeHtml(formError)}</p>` : ""}<div><small>Keep personal medical details out of posts.</small><button class="button button--primary button--small" type="submit"${busy || !postingEnabled ? " disabled" : ""}>Post reply</button></div></form>` : ""}</section>${moderator}${reporting ? `<form id="report-form" class="forum-report-form"><h3>Report this topic</h3><label class="field"><span>Reason</span><select id="report-reason">${["Private information", "Unsafe advice", "Harassment", "Other"].map((reason) => `<option${reportDraft.reason === reason ? " selected" : ""}>${reason}</option>`).join("")}</select></label><label class="field"><span>Details (optional)</span><textarea id="report-details" maxlength="500">${escapeHtml(reportDraft.details)}</textarea></label><p>Do not include private medical information.</p>${formError ? `<p role="alert">${escapeHtml(formError)}</p>` : ""}<button class="button button--secondary" type="button" data-cancel-report>Cancel</button> <button class="button button--primary" type="submit"${postingEnabled ? "" : " disabled"}>Send report</button></form>` : ""}</section>`;
  }

  function composer() {
    if (!composing) return "";
    return `<div class="modal-backdrop" data-action="composer-backdrop"><section class="review-dialog" role="dialog" aria-modal="true" aria-labelledby="new-topic-title" tabindex="-1"><div class="review-dialog__header"><div><h2 id="new-topic-title">New topic</h2></div><button class="icon-button" type="button" data-action="close-composer" aria-label="Close">×</button></div><form class="forum-topic-form" id="topic-form"><label class="field"><span>Topic</span><select id="topic-category">${categories.map((item) => `<option${topicDraft.category === item ? " selected" : ""}>${item}</option>`).join("")}</select></label><label class="field"><span>Title</span><input id="topic-title" maxlength="100" required value="${escapeHtml(topicDraft.title)}"></label><label class="field"><span>Discussion</span><textarea id="topic-body" rows="5" maxlength="900" required>${escapeHtml(topicDraft.body)}</textarea>${formError ? `<p role="alert" tabindex="-1">${escapeHtml(formError)}</p>` : ""}</label><p class="review-note">Keep discussions general and do not include private patient information.</p><div class="form-actions"><button class="button button--secondary" type="button" data-action="close-composer">Cancel</button>${postingKnown && !postingEnabled ? '<button class="button button--secondary" type="button" data-refresh-posting>Check posting status</button>' : ""}<button class="button button--primary" type="submit"${busy || !postingEnabled ? " disabled" : ""}>Publish topic</button></div></form></section></div>`;
  }

  function render() {
    const title = admin ? "Forum moderation" : "Community";
    container.innerHTML = `<div class="content-page content-page--wide forum-page">${pageHeader({ title, actions: admin ? "" : `<button class="button button--primary" type="button" data-action="new-topic"${postingEnabled ? "" : " disabled"}>Start a topic</button>` })}${!admin && postingKnown && !postingEnabled && !failure ? `<div class="forum-paused" role="status"><span>Posting is paused. You can still read discussions.</span><button class="text-button" type="button" data-refresh-posting>Check again</button></div>` : ""}${failure ? statusBanner({ tone: "warning", title: "Community unavailable", body: failure }) : ""}${feedback ? statusBanner({ tone: "success", title: "Done", body: feedback, transient: true }) : ""}<div class="forum-workspace${!selected ? " forum-workspace--empty" : ""}"><aside class="forum-feed" aria-label="Discussion topics"><div class="forum-toolbar"><label class="search-field">${icon("search")}<span class="sr-only">Search discussions</span><input id="forum-search" type="search" value="${escapeHtml(q)}" placeholder="Search discussions"></label><select id="forum-category" aria-label="Filter by topic"><option value="">All topics</option>${categories.map((item) => `<option${category === item ? " selected" : ""}>${item}</option>`).join("")}</select></div><div id="forum-posts">${topicList()}</div></aside>${selected ? detail() : ""}</div>${reportPanel()}${composer()}</div>`;
    bind();
  }

  async function action(work, message) {
    if (busy) return;
    busy = true;
    feedback = "";
    for (const control of container.querySelectorAll("button, input, select, textarea")) control.disabled = true;
    try {
      await work();
      feedback = message;
      busy = false;
      await refresh();
    } catch (error) {
      if (error.status === 403 && error.message === "Community posting is currently disabled.") {
        postingEnabled = false;
        postingKnown = true;
      }
      if (composing || reporting || container.querySelector("#reply-form")) formError = describeApiError(error);
      else failure = describeApiError(error);
      busy = false;
      render();
      container.querySelector("[role=alert]")?.focus();
    }
  }

  function bind() {
    container.querySelector("[data-clear-filters]")?.addEventListener("click", () => { q = ""; category = ""; void refresh(); });
    container.querySelectorAll("[data-refresh-posting]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      if (postingEnabled === false) formError = "";
      await refresh();
      if (composing) container.querySelector("#topic-title")?.focus();
    }));
    container.querySelector("#topic-title")?.addEventListener("input", (event) => { topicDraft.title = event.target.value; });
    container.querySelector("#topic-body")?.addEventListener("input", (event) => { topicDraft.body = event.target.value; });
    container.querySelector("#topic-category")?.addEventListener("change", (event) => { topicDraft.category = event.target.value; });
    container.querySelector("#forum-reply")?.addEventListener("input", (event) => { replyDraft = event.target.value; });
    container.querySelector("#report-details")?.addEventListener("input", (event) => { reportDraft.details = event.target.value; });
    container.querySelector("#report-reason")?.addEventListener("change", (event) => { reportDraft.reason = event.target.value; });
    container.querySelector("#forum-search")?.addEventListener("change", (event) => { q = event.target.value; void refresh(); });
    container.querySelector("#forum-category")?.addEventListener("change", (event) => { category = event.target.value; void refresh(); });
    container.querySelector("#forum-report-status")?.addEventListener("change", (event) => { reportStatus = event.target.value; void refresh(); });
    container.querySelectorAll("[data-post-id]").forEach((button) => button.addEventListener("click", () => { selectedId = button.dataset.postId; replyDraft = ""; reporting = false; formError = ""; returnReportId = null; void refresh(); }));
    container.querySelector('[data-action="new-topic"]')?.addEventListener("click", () => { composing = true; render(); container.querySelector(".review-dialog")?.focus(); });
    container.querySelectorAll('[data-action="close-composer"]').forEach((button) => button.addEventListener("click", () => { composing = false; render(); }));
    container.querySelector('[data-action="composer-backdrop"]')?.addEventListener("click", (event) => { if (event.target === event.currentTarget) { composing = false; render(); } });
    container.querySelector("#topic-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      topicDraft = { category: container.querySelector("#topic-category").value, title: container.querySelector("#topic-title").value, body: container.querySelector("#topic-body").value };
      void action(async () => { const topic = await api.createForumTopic(topicDraft); selectedId = topic.id; composing = false; topicDraft = { category: "Appointments", title: "", body: "" }; formError = ""; }, "Topic published.");
    });
    container.querySelector("#reply-form")?.addEventListener("submit", (event) => { event.preventDefault(); replyDraft = container.querySelector("#forum-reply").value; void action(async () => { await api.createForumReply(selectedId, { body: replyDraft }); replyDraft = ""; formError = ""; }, "Reply posted."); });
    container.querySelectorAll("[data-report-topic]").forEach((button) => button.addEventListener("click", () => { reporting = true; formError = ""; render(); container.querySelector("#report-reason")?.focus(); }));
    container.querySelector("[data-cancel-report]")?.addEventListener("click", () => { reporting = false; formError = ""; render(); container.querySelector("[data-report-topic]")?.focus(); });
    container.querySelector("#report-form")?.addEventListener("submit", (event) => { event.preventDefault(); reportDraft = { reason: container.querySelector("#report-reason").value, details: container.querySelector("#report-details").value }; void action(async () => { await api.reportForumTopic(selectedId, { ...reportDraft, details: reportDraft.details || null }); reporting = false; formError = ""; reportDraft = { reason: "Private information", details: "" }; }, "Report sent for review."); });
    container.querySelectorAll("[data-moderate-topic], [data-moderate-reply]").forEach((button) => button.addEventListener("click", () => {
      const hidden = button.dataset.hidden !== "true";
      const work = button.dataset.moderateTopic ? api.moderateForumTopic(button.dataset.moderateTopic, { hidden }) : api.moderateForumReply(button.dataset.moderateReply, { hidden });
      void action(() => work, hidden ? "Content hidden." : "Content restored.");
    }));
    container.querySelectorAll("[data-resolve-report]").forEach((button) => button.addEventListener("click", () => void action(() => api.updateForumReport(button.dataset.resolveReport, { status: "resolved" }), "Report resolved.")));
    container.querySelectorAll("[data-open-topic]").forEach((button) => button.addEventListener("click", async () => { try { selectedId = button.dataset.openTopic; selected = await api.getForumTopic(selectedId); returnReportId = button.dataset.reportId; render(); container.querySelector("#forum-detail-title")?.focus(); } catch (error) { failure = describeApiError(error); render(); } }));
    container.querySelector("[data-return-report]")?.addEventListener("click", () => { const id = returnReportId; returnReportId = null; render(); [...container.querySelectorAll("[data-report-id]")].find((button) => button.dataset.reportId === id)?.focus(); });
    container.querySelectorAll("[data-delete-topic]").forEach((button) => button.addEventListener("click", () => { if (globalThis.confirm("Delete this topic and its replies?")) void action(() => api.deleteForumTopic(button.dataset.deleteTopic), "Topic deleted."); }));
    container.querySelectorAll("[data-delete-reply]").forEach((button) => button.addEventListener("click", () => { if (globalThis.confirm("Delete this reply?")) void action(() => api.deleteForumReply(button.dataset.deleteReply), "Reply deleted."); }));
    container.querySelectorAll("[data-edit-topic]").forEach((button) => button.addEventListener("click", () => {
      const title = globalThis.prompt("Edit topic title", selected.title);
      if (title === null) return;
      const body = globalThis.prompt("Edit topic discussion", selected.body);
      if (body === null) return;
      void action(() => api.updateForumTopic(button.dataset.editTopic, { title, body }), "Topic updated.");
    }));
    container.querySelectorAll("[data-edit-reply]").forEach((button) => button.addEventListener("click", () => {
      const reply = selected.replies.find((item) => item.id === button.dataset.editReply);
      const body = globalThis.prompt("Edit reply", reply.body);
      if (body !== null) void action(() => api.updateForumReply(reply.id, { body }), "Reply updated.");
    }));
  }

  void refresh();
  return () => {};
}
