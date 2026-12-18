import { ApiError, api, describeApiError } from "../api/client.js";
import { badge, emptyState, escapeHtml, loadingState, pageHeader, sectionHeading, statusBanner } from "../components/ui.js";
import { icon } from "../components/icons.js";
import { demoAnalytics, demoAuditEntries, demoQueue, demoUsers } from "../demo/data.js";
import { compactId, formatDateTime, relativeTime, titleCase } from "../utils/format.js";

function statusDot(status){return `<span class="status-dot status-dot--${escapeHtml(status)}"><span aria-hidden="true"></span>${escapeHtml(titleCase(status))}</span>`}
function urgency(value){return value?badge(`${titleCase(value)} · demo`,value==="urgent"?"red":value==="priority"?"amber":"neutral"):'<span class="not-provided">Not provided</span>'}

const newest = (a, b) => new Date(b.created_at) - new Date(a.created_at) || a.id.localeCompare(b.id);
const urgencyOrder = { urgent: 0, priority: 1, routine: 2 };
const queueSort = {
  newest,
  oldest: (a, b) => -newest(a, b),
  status: (a, b) => a.status.localeCompare(b.status) || newest(a, b),
  urgency: (a, b) => (urgencyOrder[a.urgency] ?? 2) - (urgencyOrder[b.urgency] ?? 2) || newest(a, b),
};
const queueStatuses = ["pending", "answered", "abstained", "failed"];

function mountDoctorDashboard(container, isDemo) {
  let rows = [], state = "loading", error = "", search = "", status = "all", urgencyFilter = "all";
  let sort = isDemo ? "urgency" : "newest";
  const request = new AbortController();

  function filtered() {
    const query = search.trim().toLowerCase();
    return rows.filter((row) =>
      (status === "all" || row.status === status)
      && (!isDemo || urgencyFilter === "all" || row.urgency === urgencyFilter)
      && (!query || [row.patient_name, row.patient_id, row.text].some(
        (value) => typeof value === "string" && value.toLowerCase().includes(query),
      )),
    ).sort(queueSort[sort] ?? newest);
  }
  function results(){if(state==="loading")return loadingState("Loading triage queue");if(state==="unavailable")return statusBanner({title:"Triage queue unavailable",body:error});if(state==="error")return statusBanner({tone:"error",title:"Could not load the triage queue",body:error,action:'<button class="button button--secondary button--small" data-action="reload" type="button">Retry</button>'});if(state==="empty")return emptyState("The queue is clear","There are no patient questions right now.");const list=filtered();if(!list.length)return emptyState("No matching questions","Adjust the search or filters to see more of the queue.");return `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Patient</th><th>Question</th><th>Status</th>${isDemo ? "<th>Urgency</th>" : ""}<th>Received</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>${list.map(rowTable).join("")}</tbody></table></div><div class="queue-cards">${list.map(rowCard).join("")}</div>`}
  function rowName(row){return escapeHtml(row.patient_name||`Patient ${compactId(row.patient_id,8)}`)}
  function rowTable(row){return `<tr><td><strong>${rowName(row)}</strong><span class="table-subline mono">${escapeHtml(row.patient_id)}</span></td><td class="question-cell">${escapeHtml(row.text)}</td><td>${statusDot(row.status)}</td>${isDemo ? `<td>${urgency(row.urgency)}</td>` : ""}<td><time datetime="${escapeHtml(row.created_at)}">${escapeHtml(relativeTime(row.created_at))}</time><span class="table-subline">${escapeHtml(formatDateTime(row.created_at))}</span></td><td><a class="row-link" href="/doctor/chat?patient=${encodeURIComponent(row.patient_id)}" data-link aria-label="Open thread for ${rowName(row)}">${icon("chevron",18)}</a></td></tr>`}
  function rowCard(row){return `<article class="queue-card"><div class="queue-card__top"><div><strong>${rowName(row)}</strong><span>${escapeHtml(relativeTime(row.created_at))}</span><span class="table-subline mono">${escapeHtml(row.patient_id)}</span></div>${statusDot(row.status)}</div><p>${escapeHtml(row.text)}</p><div class="queue-card__footer">${isDemo ? urgency(row.urgency) : ""}<a href="/doctor/chat?patient=${encodeURIComponent(row.patient_id)}" data-link>Open thread ${icon("chevron",15)}</a></div></article>`}
  function render(){const pending=rows.filter((r)=>r.status==="pending").length,answered=rows.filter((r)=>r.status==="answered").length,patients=new Set(rows.map((r)=>r.patient_id)).size;container.innerHTML=`<div class="content-page content-page--wide">${pageHeader({eyebrow:"Clinical workspace",title:"Triage queue",description:"Review submitted questions and open patient conversations.",actions:'<a class="button button--primary" href="/doctor/chat" data-link>Open patient threads</a>'})}<section class="metric-strip" aria-label="Queue summary"><div><span>Total questions</span><strong>${rows.length}</strong></div><div><span>Awaiting review</span><strong>${pending}</strong></div><div><span>Answered</span><strong>${answered}</strong></div><div><span>Patients</span><strong>${patients}</strong></div></section><section class="content-section queue-section">${sectionHeading("Patient questions",state==="ready"?`${filtered().length} of ${rows.length} shown`:"Loading queue")}<div class="toolbar toolbar--queue"><label class="search-field">${icon("search")}<span class="sr-only">Search queue</span><input id="queue-search" type="search" value="${escapeHtml(search)}" placeholder="Search patient or question"></label><label class="filter-field"><span>Status</span><select id="queue-status"><option value="all">All statuses</option>${queueStatuses.map((value) => `<option value="${value}"${status === value ? " selected" : ""}>${titleCase(value)}</option>`).join("")}</select></label>${isDemo?`<label class="filter-field"><span>Urgency</span><select id="queue-urgency"><option value="all">All urgency</option>${["urgent","priority","routine"].map(v=>`<option value="${v}"${urgencyFilter===v?" selected":""}>${titleCase(v)}</option>`).join("")}</select></label>`:""}<label class="filter-field"><span>Sort</span><select id="queue-sort">${isDemo?`<option value="urgency"${sort==="urgency"?" selected":""}>Demo urgency</option>`:""}<option value="newest"${sort==="newest"?" selected":""}>Newest first</option><option value="oldest"${sort==="oldest"?" selected":""}>Oldest first</option><option value="status"${sort==="status"?" selected":""}>Status</option></select></label></div><div id="queue-results">${results()}</div></section></div>`;bind()}
  function update(){container.querySelector("#queue-results").innerHTML=results();container.querySelector(".section-heading p").textContent=`${filtered().length} of ${rows.length} shown`;container.querySelector('[data-action="reload"]')?.addEventListener("click",load)}
  function bind(){container.querySelector("#queue-search")?.addEventListener("input",e=>{search=e.target.value;update()});container.querySelector("#queue-status")?.addEventListener("change",e=>{status=e.target.value;update()});container.querySelector("#queue-urgency")?.addEventListener("change",e=>{urgencyFilter=e.target.value;update()});container.querySelector("#queue-sort")?.addEventListener("change",e=>{sort=e.target.value;update()});container.querySelector('[data-action="reload"]')?.addEventListener("click",load)}
  async function load() {
    state = "loading";
    render();
    try {
      rows = isDemo ? structuredClone(demoQueue) : await api.getQueue({ signal: request.signal });
      state = rows.length ? "ready" : "empty";
    } catch (caught) {
      if (request.signal.aborted) return;
      error = describeApiError(caught);
      state = caught instanceof ApiError && caught.kind === "unavailable" ? "unavailable" : "error";
    }
    if (!request.signal.aborted) render();
  }

  load();
  return () => request.abort();
}

function mountAdminDashboard(container, isDemo) {
  let queue = [];
  let auditCount = 0;
  let users = isDemo ? structuredClone(demoUsers) : [];
  let tab = "overview";
  let userSearch = "";
  let userRole = "all";
  let notice = "";
  let operationError = "";
  let settings = { patientSignup: true, doctorSignup: true, forumPosting: true, digest: "weekly" };
  let usersState = "idle", usersError = "";
  let settingsState = "idle", settingsError = "";
  let analyticsState = "idle", analyticsError = "";
  let reviews = [], reviewsState = "idle", reviewsError = "";
  let adminAnalytics = null;
  let evaluatedSample = null;
  let reviewOffset = 0, reviewsHaveMore = false;
  let invitationBusy = false;
  let invitationError = "";
  let mutationBusy = false;
  let sectionRequest;
  let checks = {
    queue: { state: "checking", detail: "Checking endpoint…" },
    audit: { state: "checking", detail: "Checking endpoint…" },
    evaluation: { state: "checking", detail: "Checking endpoint…" },
  };
  let activeRequest;

  const classify = (error) => ({ state: error instanceof ApiError && error.kind === "unavailable" ? "unavailable" : "error", detail: describeApiError(error) });

  function tabsMarkup() {
    const tabs = [["overview", "Overview"], ["users", "Users"], ["submissions", "Questions"], ["analytics", "Analytics"], ["reviews", "Review queue"], ["settings", "Settings"]];
    return `<div class="view-tabs admin-tabs" role="tablist" aria-label="Administration sections">${tabs.map(([key, label]) => `<button type="button" role="tab" data-admin-tab="${key}" aria-selected="${tab === key}" tabindex="${tab === key ? "0" : "-1"}" class="${tab === key ? "is-active" : ""}">${label}</button>`).join("")}</div>`;
  }

  function overviewMarkup() {
    const pending = queue.filter((question) => question.status === "pending").length;
    const cards = [["queue", "Triage queue", "submissions"], ["audit", "Audit log", "/admin/security"], ["evaluation", "Evaluation status", "/admin/evaluation"]]
      .map(([key, label, target]) => {
        const check = checks[key];
        const tone = check.state === "reachable" ? "green" : check.state === "demo" || check.state === "unavailable" ? "amber" : check.state === "error" ? "red" : "neutral";
        const action = target.startsWith("/") ? `<a href="${target}" data-link>View details ${icon("chevron", 15)}</a>` : `<button class="text-button" type="button" data-open-admin-tab="${target}">View details ${icon("chevron", 15)}</button>`;
        return `<article class="service-card"><div class="service-card__top"><h3>${label}</h3>${badge(titleCase(check.state), tone)}</div><p>${escapeHtml(check.detail)}</p>${action}</article>`;
      }).join("");
    const hasQueueData = ["reachable", "demo"].includes(checks.queue.state);
    const hasAuditData = ["reachable", "demo"].includes(checks.audit.state);
    return `<section class="metric-strip" aria-label="Operational summary"><div><span>Queue items</span><strong>${hasQueueData ? queue.length : "—"}</strong></div><div><span>Pending questions</span><strong>${hasQueueData ? pending : "—"}</strong></div><div><span>Audit entries</span><strong>${hasAuditData ? auditCount : "—"}</strong></div><div><span>Evaluation</span><strong>${["reachable", "demo"].includes(checks.evaluation.state) ? (checks.evaluation.result || "Not run") : "—"}</strong><small>${escapeHtml(titleCase(checks.evaluation.state))}</small></div></section><section class="content-section">${sectionHeading("Services")}<div class="service-grid">${cards}</div></section>`;
  }

  function usersMarkup() {
    if (!isDemo && usersState === "loading") return loadingState("Loading user directory");
    if (!isDemo && usersState === "error") return statusBanner({ tone: "error", title: "User directory unavailable", body: usersError, action: '<button class="button button--small button--secondary" type="button" data-action="reload-users">Retry</button>' });
    if (!isDemo && usersState !== "ready") return emptyState("User directory unavailable", "Open this section to load account information.");
    const query = userSearch.trim().toLowerCase();
    const filteredUsers = users.filter((user) => (userRole === "all" || user.role === userRole) && (!query || [user.name, user.display_name, user.email].filter(Boolean).some((value) => value.toLowerCase().includes(query))));
    const doctors = users.filter((user) => user.role === "doctor" && user.is_active && user.email_verified);
    const invitation = isDemo ? "" : `<form class="content-section" id="admin-invite-form"><div class="section-heading"><div><h2>Invite a member</h2></div></div><div class="toolbar"><label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" required maxlength="320"></label><label class="filter-field"><span>Role</span><select name="role"><option value="patient">Patient</option><option value="doctor">Doctor</option><option value="admin">Administrator</option></select></label><button class="button button--primary" type="submit"${invitationBusy ? " disabled" : ""}>Send invitation</button></div></form>`;
    const list = filteredUsers.length ? filteredUsers.map((user) => {
      const archived = !isDemo && Boolean(user.archived_at);
      const active = isDemo ? user.status === "active" : user.is_active && !archived;
      const verified = isDemo ? user.verified : user.email_verified;
      const name = isDemo ? user.name : (user.display_name || user.email);
      const assignment = !isDemo && user.role === "patient" ? `<label class="filter-field user-assignment"><span>Assigned doctor</span><select data-assignment="${user.patient_id || ""}"${!user.patient_id || mutationBusy ? " disabled" : ""}><option value="">Unassigned</option>${doctors.map((doctor) => `<option value="${doctor.id}"${doctor.id === user.doctor_id ? " selected" : ""}>${escapeHtml(doctor.email)}</option>`).join("")}</select></label>` : "";
      return `<article class="user-row"><span class="user-row__avatar" aria-hidden="true">${escapeHtml(name.charAt(0).toUpperCase())}</span><div class="user-row__identity"><strong>${escapeHtml(name)}</strong>${isDemo || user.display_name ? `<span>${escapeHtml(user.email)}</span>` : ""}<small>${isDemo ? `Joined ${escapeHtml(formatDateTime(user.joined_at))}` : `Account ${escapeHtml(compactId(user.id))}${user.patient_id ? ` · Patient ${escapeHtml(compactId(user.patient_id))}` : ""}`}</small>${assignment}${!isDemo ? `<button class="text-button" type="button" data-user-label="${user.id}">Edit display name</button>` : ""}</div><div class="user-row__meta">${badge(titleCase(user.role), user.role === "doctor" ? "teal" : user.role === "patient" ? "blue" : "neutral")}${badge(verified ? "Verified" : "Unverified", verified ? "green" : "amber")}${archived ? badge("Archived", "neutral") : badge(active ? "Active" : "Suspended", active ? "green" : "red")}${!isDemo && !archived ? `<button class="text-button" type="button" data-archive-user="${user.id}">Archive</button>` : ""}</div><button class="button button--small button--${active ? "danger" : "secondary"}" type="button" data-user-status="${user.id}"${mutationBusy ? " disabled" : ""}>${active ? "Suspend" : "Restore"}</button></article>`;
    }).join("") : emptyState("No matching users", "Adjust the search or role filter.");
    return `${invitationError ? statusBanner({ tone: "error", title: "Invitation was not sent", body: invitationError }) : ""}${invitation}<section class="content-section admin-panel">${sectionHeading("Users", `${filteredUsers.length} of ${users.length} shown`)}<div class="toolbar"><label class="search-field">${icon("search")}<span class="sr-only">Search users</span><input id="admin-user-search" type="search" value="${escapeHtml(userSearch)}" placeholder="Search name or email"></label><label class="filter-field"><span>Role</span><select id="admin-user-role"><option value="all">All roles</option><option value="patient"${userRole === "patient" ? " selected" : ""}>Patients</option><option value="doctor"${userRole === "doctor" ? " selected" : ""}>Doctors</option><option value="admin"${userRole === "admin" ? " selected" : ""}>Administrators</option></select></label></div><div class="user-list">${list}</div></section>`;
  }

  function submissionsMarkup() {
    if (checks.queue.state === "checking") return loadingState("Loading question submissions");
    if (!["reachable", "demo"].includes(checks.queue.state)) return statusBanner({ tone: checks.queue.state === "error" ? "error" : "warning", title: "Question queue unavailable", body: checks.queue.detail, action: '<button class="button button--small button--secondary" type="button" data-action="refresh">Retry</button>' });
    if (!queue.length) return emptyState("No submitted questions", "The current queue response is empty.");
    const cards = queue.map((question) => `<article class="queue-card"><div class="queue-card__top"><div><strong>${escapeHtml(isDemo ? (question.patient_name || `Patient ${compactId(question.patient_id, 4)}`) : `Submission ${compactId(question.id)}`)}</strong><span>${escapeHtml(relativeTime(question.created_at))}</span></div>${statusDot(question.status)}</div><p>${isDemo ? escapeHtml(question.text) : "Restricted content"}</p><div class="queue-card__footer"><span class="mono">${escapeHtml(compactId(isDemo ? question.patient_id : question.id))}</span><time datetime="${escapeHtml(question.created_at)}">${escapeHtml(formatDateTime(question.created_at))}</time></div></article>`).join("");
    return `<section class="content-section admin-panel">${sectionHeading("Question submissions", `${queue.length} item${queue.length === 1 ? "" : "s"}`)}<div class="data-table-wrap"><table class="data-table"><thead><tr><th>${isDemo ? "Patient" : "Submission"}</th><th>Question</th><th>Status</th><th>Submitted</th></tr></thead><tbody>${queue.map((question) => `<tr><td><strong>${escapeHtml(isDemo ? (question.patient_name || `Patient ${compactId(question.patient_id, 4)}`) : `Submission ${compactId(question.id)}`)}</strong><span class="table-subline mono">${escapeHtml(compactId(isDemo ? question.patient_id : question.id))}</span></td><td class="question-cell">${isDemo ? escapeHtml(question.text) : "Restricted content"}</td><td>${statusDot(question.status)}</td><td><time datetime="${escapeHtml(question.created_at)}">${escapeHtml(formatDateTime(question.created_at))}</time></td></tr>`).join("")}</tbody></table></div><div class="queue-cards admin-submission-cards">${cards}</div></section>`;
  }

  function analyticsMarkup() {
    if (!isDemo && analyticsState === "loading") return loadingState("Loading usage analytics");
    if (!isDemo && analyticsState === "error") return statusBanner({ tone: "error", title: "Analytics unavailable", body: analyticsError, action: '<button class="button button--small button--secondary" type="button" data-action="reload-analytics">Retry</button>' });
    if (!isDemo && !adminAnalytics) return emptyState("Analytics unavailable", "Open this section to load the available aggregates.");
    if (!isDemo) {
      const data = adminAnalytics;
      const rate = data.questions ? Math.round(data.answered / data.questions * 100) : null;
      const accuracy = evaluatedSample?.accuracy;
      const categories = new Map();
      for (const row of data.daily) categories.set(row.category, (categories.get(row.category) || 0) + row.count);
      const max = Math.max(1, ...categories.values());
      const roles = new Map();
      for (const row of data.daily) roles.set(row.role, (roles.get(row.role) || 0) + row.count);
      const roleVolume = [...roles].map(([role, count]) => `<span>${escapeHtml(titleCase(role))} <strong>${count}</strong></span>`).join(" · ");
      const concernList = (title, values = {}) => Object.keys(values).length
        ? `<div><h3>${title}</h3><ul>${Object.entries(values).map(([label, count]) => `<li>${escapeHtml(label)} · ${count}</li>`).join("")}</ul></div>`
        : "";
      return `<section class="metric-strip" aria-label="Usage analytics"><div><span>Active submitters</span><strong>${data.active_submitters}</strong><small>${escapeHtml(formatDateTime(data.since))} – ${escapeHtml(formatDateTime(data.until))}</small></div><div><span>Questions</span><strong>${data.questions}</strong><small>Within this period</small></div><div><span>Answer rate</span><strong>${rate === null ? "—" : `${rate}%`}</strong><small>${data.answered} of ${data.questions} submitted</small></div><div><span>Accuracy</span><strong>${accuracy == null ? "Not measured" : `${(accuracy * 100).toFixed(1)}%`}</strong>
      <small>${accuracy == null ? "No reviewed sample" : `${evaluatedSample.accuracy_correct} of ${evaluatedSample.accuracy_reviewed} reviewed · ${escapeHtml(evaluatedSample.date)}`}</small>
      <a href="/admin/evaluation" data-link>Evaluation details</a></div></section><section class="content-section analytics-panel">${sectionHeading("Question categories", "Last 30 days")}${roleVolume ? `<p>${roleVolume}</p>` : ""}${categories.size ? `<div class="analytics-bars">${[...categories].map(([label, value]) => `<div><span>${escapeHtml(label)}</span><div aria-label="${escapeHtml(label)}: ${value} questions"><i style="width:${value / max * 100}%"></i></div><strong>${value}</strong></div>`).join("")}</div>` : emptyState("No questions in this period", "Category counts will appear after questions are submitted.")}</section><section class="content-section">${sectionHeading("Feedback concerns", "Counts from submitted feedback")}<div class="metric-strip"><div><span>Helpful</span><strong>${data.helpful}</strong></div><div><span>Not helpful</span><strong>${data.not_helpful}</strong></div><div><span>Accuracy concerns</span><strong>${data.accuracy_concerns}</strong></div></div>
      ${concernList("Concerns by category", data.concerns_by_category)}${concernList("Concerns by cited source", data.concerns_by_source)}</section>`;
    }
    const max = Math.max(...demoAnalytics.categories.map((item) => item.value));
    return `<section class="metric-strip" aria-label="Analytics"><div><span>Active users</span><strong>${demoAnalytics.activeUsers}</strong><small>Last 30 days</small></div><div><span>Questions</span><strong>${demoAnalytics.questionsThisWeek}</strong><small>This week</small></div><div><span>Answer rate</span><strong>${demoAnalytics.answeredRate}%</strong><small>Questions answered</small></div><div><span>Helpful feedback</span><strong>${demoAnalytics.helpfulRate}%</strong><small>Positive ratings</small></div></section><section class="content-section analytics-panel">${sectionHeading("Question categories", "Share of submitted questions")}<div class="analytics-bars">${demoAnalytics.categories.map((item) => `<div><span>${escapeHtml(item.label)}</span><div aria-label="${escapeHtml(item.label)}: ${item.value} percent"><i style="width:${item.value / max * 100}%"></i></div><strong>${item.value}%</strong></div>`).join("")}</div></section>`;
  }

  function settingsMarkup() {
    if (!isDemo && settingsState === "loading") return loadingState("Loading system settings");
    if (!isDemo && settingsState === "error") return statusBanner({ tone: "error", title: "Settings unavailable", body: settingsError, action: '<button class="button button--small button--secondary" type="button" data-action="reload-settings">Retry</button>' });
    const disabled = isDemo ? "" : settingsState !== "ready" || mutationBusy ? " disabled" : "";
    return `<form class="content-section system-settings" id="system-settings-form"><div class="section-heading"><div><h2>Access and community</h2><p>${isDemo ? "Changes apply to this session." : "These controls apply to new registrations and community posts."}</p></div></div>${isDemo ? `<label class="setting-toggle"><span><strong>Patient registration</strong><small>Allow new patient account requests.</small></span><input type="checkbox" name="patientSignup"${settings.patientSignup ? " checked" : ""}><i aria-hidden="true"></i></label><label class="setting-toggle"><span><strong>Healthcare provider registration</strong><small>Allow new provider account requests pending verification.</small></span><input type="checkbox" name="doctorSignup"${settings.doctorSignup ? " checked" : ""}><i aria-hidden="true"></i></label><label class="field setting-select"><span>Administration summary</span><select name="digest"><option value="daily"${settings.digest === "daily" ? " selected" : ""}>Daily</option><option value="weekly"${settings.digest === "weekly" ? " selected" : ""}>Weekly</option><option value="never"${settings.digest === "never" ? " selected" : ""}>Never</option></select></label>` : `<label class="setting-toggle"><span><strong>Account registration</strong><small>Allow new patient and doctor account requests.</small></span><input type="checkbox" name="registrationOpen"${settings.registrationOpen ? " checked" : ""}${disabled}><i aria-hidden="true"></i></label>`}<label class="setting-toggle"><span><strong>Community posting</strong><small>Allow signed-in members to create and reply to topics.</small></span><input type="checkbox" name="forumPosting"${settings.forumPosting ? " checked" : ""}${disabled}><i aria-hidden="true"></i></label><div class="form-actions"><button class="button button--primary" type="submit"${disabled}>${mutationBusy ? "Saving…" : "Save settings"}</button></div></form>`;
  }

  function reviewsMarkup() {
    if (!isDemo && reviewsState === "loading") return loadingState("Loading answer review queue");
    if (!isDemo && reviewsState === "error") return statusBanner({ tone: "error", title: "Review queue unavailable", body: reviewsError, action: '<button class="button button--small button--secondary" type="button" data-action="reload-reviews">Retry</button>' });
    if (isDemo) return statusBanner({ tone: "warning", title: "Review queue is live only", body: "Demo sessions do not save assessment records." });
    if (!reviews.length && !reviewOffset) return emptyState("No feedback to review", "Submitted feedback will appear here for triage.");
    const actions = [[ "referred", "Refer for follow-up" ], [ "resolved", "Mark follow-up complete" ]];
    return `<section class="content-section admin-panel">
      ${sectionHeading("Answer feedback triage", reviews.length ? `Items ${reviewOffset + 1}–${reviewOffset + reviews.length}` : "No items on this page")}
      <p class="review-note">Use the answer ID and public sources to refer a concern for independent review. Accuracy results come from the reviewed sample in <a href="/admin/evaluation" data-link>RAG evaluation</a>.</p>
      <div class="user-list">${reviews.map((item) => `<article class="user-row">
        <span class="user-row__avatar" aria-hidden="true">${icon("chat", 17)}</span>
        <div class="user-row__identity"><strong>${escapeHtml(item.category || "General question")}</strong>
          <span>${item.sources.length ? escapeHtml(item.sources.join(" · ")) : "No source titles available"}</span>
          <small>Answer ${escapeHtml(item.answer_id)} · ${escapeHtml(formatDateTime(item.created_at))}</small>
          ${item.passage_ids.length ? `<details><summary>Passage identifiers</summary>
            <ul>${item.passage_ids.map((id) => `<li class="mono">${escapeHtml(id)}</li>`).join("")}</ul></details>` : ""}
        </div>
        <div class="user-row__meta">${badge(titleCase(item.rating.replaceAll("-", " ")), item.rating === "helpful" ? "green" : "amber")}
          ${item.accuracy_concern ? badge("Accuracy concern", "red") : ""}${badge(item.status ? titleCase(item.status) : "Awaiting triage")}</div>
        <label class="filter-field"><span class="sr-only">Triage for answer ${escapeHtml(item.answer_id)}</span>
          <select data-review="${escapeHtml(item.answer_id)}"${mutationBusy ? " disabled" : ""}><option value="">Choose action</option>
            ${actions.filter(([value]) => value !== item.status).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
          </select></label></article>`).join("")}</div>
      <div class="form-actions">
        <button class="button button--secondary" type="button" data-review-page="previous"${reviewOffset ? "" : " disabled"}>Previous page</button>
        <button class="button button--secondary" type="button" data-review-page="next"${reviewsHaveMore ? "" : " disabled"}>Next page</button>
      </div></section>`;

  }

  function currentPanel() {
    if (tab === "users") return usersMarkup();
    if (tab === "submissions") return submissionsMarkup();
    if (tab === "analytics") return analyticsMarkup();
    if (tab === "reviews") return reviewsMarkup();
    if (tab === "settings") return settingsMarkup();
    return overviewMarkup();
  }

  function render() {
    const actions = tab === "overview" || tab === "submissions" ? '<button class="button button--secondary" type="button" data-action="refresh">Refresh data</button>' : "";
    container.innerHTML = `<div class="content-page content-page--wide admin-dashboard">${pageHeader({ title: "Admin dashboard", actions })}${tabsMarkup()}${notice ? statusBanner({ tone: "success", title: "Changes saved", body: notice, transient: true }) : ""}${operationError ? statusBanner({ tone: "error", title: "Action failed", body: operationError }) : ""}<div class="admin-panel-content">${currentPanel()}</div></div>`;
    bind();
  }

  function bind() {
    container.querySelectorAll("[data-admin-tab]").forEach((button) => button.addEventListener("click", () => { tab = button.dataset.adminTab; notice = ""; render(); if (!isDemo && ["users", "analytics", "reviews", "settings"].includes(tab)) loadAdminSection(tab); }));
    container.querySelectorAll("[data-open-admin-tab]").forEach((button) => button.addEventListener("click", () => { tab = button.dataset.openAdminTab; render(); }));
    container.querySelectorAll('[data-action="refresh"]').forEach((button) => button.addEventListener("click", load));
    container.querySelectorAll('[data-action="reload-users"]').forEach((button) => button.addEventListener("click", () => loadAdminSection("users")));
    container.querySelectorAll('[data-action="reload-settings"]').forEach((button) => button.addEventListener("click", () => loadAdminSection("settings")));
    container.querySelectorAll('[data-action="reload-analytics"]').forEach((button) => button.addEventListener("click", () => loadAdminSection("analytics")));
    container.querySelectorAll('[data-action="reload-reviews"]').forEach((button) => button.addEventListener("click", () => loadAdminSection("reviews")));
    container.querySelector("#admin-user-search")?.addEventListener("input", (event) => { userSearch = event.target.value; render(); container.querySelector("#admin-user-search")?.focus(); });
    container.querySelector("#admin-user-role")?.addEventListener("change", (event) => { userRole = event.target.value; render(); });
    container.querySelectorAll("[data-user-status]").forEach((button) => button.addEventListener("click", () => {
      const user = users.find((item) => item.id === button.dataset.userStatus);
      if (!user) return;
      if (isDemo) {
        user.status = user.status === "active" ? "suspended" : "active";
        notice = `${user.name} was ${user.status === "active" ? "restored" : "suspended"} for this session.`;
        render();
        return;
      }
      const isActive = user.is_active;
      if (!globalThis.confirm(`${isActive ? "Suspend" : "Restore"} ${user.email}?`)) return;
      void mutateAdmin(async () => {
        await api.updateUserStatus(user.id, { is_active: !isActive });
        notice = `${user.email} was ${isActive ? "suspended" : "restored"}.`;
        await loadAdminSection("users", false);
      });
    }));
    container.querySelectorAll("[data-user-label]").forEach((button) => button.addEventListener("click", () => {
      const user = users.find((item) => item.id === button.dataset.userLabel);
      if (!user || isDemo) return;
      const displayName = globalThis.prompt("Display name (leave empty to clear)", user.display_name || "");
      if (displayName === null) return;
      void mutateAdmin(async () => {
        await api.updateUserLabel(user.id, { display_name: displayName.trim() });
        notice = displayName.trim() ? "Display name updated." : "Display name cleared.";
        await loadAdminSection("users", false);
      });
    }));
    container.querySelectorAll("[data-archive-user]").forEach((button) => button.addEventListener("click", () => {
      const user = users.find((item) => item.id === button.dataset.archiveUser);
      if (!user || isDemo || !globalThis.confirm(`Archive ${user.email}? They will not be able to sign in until an administrator restores the account.`)) return;
      void mutateAdmin(async () => {
        await api.archiveUser(user.id);
        notice = `${user.email} was archived.`;
        await loadAdminSection("users", false);
      });
    }));
    container.querySelectorAll("[data-assignment]").forEach((select) => select.addEventListener("change", () => {
      const patientId = select.dataset.assignment;
      if (!patientId) return;
      const doctorId = select.value || null;
      void mutateAdmin(async () => {
        await api.assignDoctor(patientId, { doctor_id: doctorId });
        notice = doctorId ? "Doctor assignment updated." : "Doctor assignment removed.";
        await loadAdminSection("users", false);
      });
    }));
    container.querySelector("#admin-invite-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const data = { email: String(form.get("email")).trim(), role: String(form.get("role")) };
      invitationBusy = true;
      invitationError = "";
      render();
      api.createInvitation(data).then((result) => {
        notice = result.message || "Invitation request accepted.";
        return loadAdminSection("users", false);
      }).catch((error) => { invitationError = describeApiError(error); }).finally(() => { invitationBusy = false; render(); });
    });
    container.querySelector("#system-settings-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      if (isDemo) {
        settings = { patientSignup: form.has("patientSignup"), doctorSignup: form.has("doctorSignup"), forumPosting: form.has("forumPosting"), digest: String(form.get("digest")) };
        notice = "System settings were saved for this session.";
        render();
        return;
      }
      void mutateAdmin(async () => {
        const result = await api.updateAdminSettings({ registration_open: form.has("registrationOpen"), forum_posting: form.has("forumPosting") });
        applyLiveSettings(result);
        notice = "System settings saved.";
        settingsState = "ready";
        render();
      });
    });
    container.querySelectorAll("[data-review]").forEach((select) => select.addEventListener("change", () => {
      const status = select.value;
      const item = reviews.find((entry) => entry.answer_id === select.dataset.review);
      if (!status || !item) return;
      void mutateAdmin(async () => {
        await api.reviewFeedback(item.answer_id, { status, version: item.version });
        await loadAdminSection("reviews", false);
        notice = "Feedback triage updated.";
      });
    }));
    container.querySelectorAll("[data-review-page]").forEach((button) => button.addEventListener("click", () => {
      reviewOffset = Math.max(0, reviewOffset + (button.dataset.reviewPage === "next" ? 25 : -25));
      loadAdminSection("reviews");
    }));
  }

  function applyLiveSettings(result) {
    settings = { ...settings, registrationOpen: result.registration_open, forumPosting: result.forum_posting };
  }

  async function mutateAdmin(work) {
    mutationBusy = true;
    notice = "";
    operationError = "";
    render();
    try { await work(); }
    catch (error) {
      notice = "";
      operationError = describeApiError(error);
    } finally { mutationBusy = false; render(); }
  }

  async function loadAdminSection(section, showLoading = true) {
    sectionRequest?.abort();
    const request = new AbortController();
    sectionRequest = request;
    if (showLoading) {
      if (section === "users") { usersState = "loading"; usersError = ""; }
      if (section === "settings") { settingsState = "loading"; settingsError = ""; }
      if (section === "analytics") { analyticsState = "loading"; analyticsError = ""; }
      if (section === "reviews") { reviewsState = "loading"; reviewsError = ""; }
      render();
    }
    try {
      const options = { signal: request.signal };
      if (section === "users") { users = await api.getAdminUsers(options); usersState = "ready"; }
      if (section === "settings") {
        const result = await api.getAdminSettings(options);
        applyLiveSettings(result);
        settingsState = "ready";
      }
      if (section === "analytics") {
        const [usage, evaluation] = await Promise.allSettled([api.getAdminAnalytics(options), api.getEvaluationStatus(options)]);
        if (request.signal.aborted) return;
        if (usage.status === "rejected") throw usage.reason;
        adminAnalytics = usage.value;
        evaluatedSample = evaluation.status === "fulfilled" ? evaluation.value.run : null;
        analyticsState = "ready";
      }
      if (section === "reviews") {
        const result = await api.getFeedbackReviews(reviewOffset, options);
        if (request.signal.aborted) return;
        reviews = result.items;
        reviewsHaveMore = result.has_more;
        reviewsState = "ready";
      }
    } catch (error) {
      if (request.signal.aborted) return;
      if (section === "users") { usersState = "error"; usersError = describeApiError(error); }
      if (section === "settings") { settingsState = "error"; settingsError = describeApiError(error); }
      if (section === "analytics") { analyticsState = "error"; analyticsError = describeApiError(error); }
      if (section === "reviews") { reviewsState = "error"; reviewsError = describeApiError(error); }
    }
    if (!request.signal.aborted && tab === section) render();
  }

  function load() {
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    checks = {
      queue: { state: "checking", detail: "Checking endpoint…" },
      audit: { state: "checking", detail: "Checking endpoint…" },
      evaluation: { state: "checking", detail: "Checking endpoint…" },
    };
    notice = "";
    render();
    if (isDemo) {
      queue = structuredClone(demoQueue);
      auditCount = demoAuditEntries.length;
      checks = {
        queue: { state: "demo", detail: `${queue.length} questions available.` },
        audit: { state: "demo", detail: `${auditCount} audit entries available.` },
        evaluation: { state: "demo", detail: "No evaluation has been run." },
      };
      render();
      return;
    }
    const options = { signal: request.signal };
    function show(key, promise, onSuccess) {
      promise.then((result) => {
        if (request.signal.aborted) return;
        checks[key] = { state: "reachable", ...onSuccess(result) };
        if (tab === "overview" || tab === "submissions") render();
      }, (error) => {
        if (request.signal.aborted) return;
        checks[key] = classify(error);
        if (tab === "overview" || tab === "submissions") render();
      });
    }

    show("queue", api.getQueue(options), (rows) => {
      queue = rows;
      return { detail: `${rows.length} question${rows.length === 1 ? "" : "s"} returned.` };
    });
    show("audit", api.getAuditLog(options), (entries) => {
      auditCount = entries.length;
      return { detail: `${entries.length} audit entr${entries.length === 1 ? "y" : "ies"} returned.` };
    });
    show("evaluation", api.getEvaluationStatus(options), ({ run }) => run
      ? { result: "Reviewed results", detail: `Reviewed Plain RAG results · ${run.date} · n = ${run.n}` }
      : { detail: "No reviewed evaluation summary is available." });
  }

  load();
  return () => { activeRequest?.abort(); sectionRequest?.abort(); };
}

export function mountDashboard(container, { user, isDemo }) {
  return user.role === "admin"
    ? mountAdminDashboard(container, isDemo)
    : mountDoctorDashboard(container, isDemo);
}
