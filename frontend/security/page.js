import { ApiError, api, describeApiError } from "../api/client.js";
import { badge, emptyState, escapeHtml, loadingState, pageHeader, sectionHeading, statusBanner } from "../components/ui.js";
import { icon } from "../components/icons.js";
import { demoAuditEntries, demoConsents } from "../demo/data.js";
import { compactId, formatDateTime, titleCase } from "../utils/format.js";
import "../dashboard/operations.css";

const CONSENT_COPY={"Consultation notes":"Let your assigned doctor keep consultation notes and send them to your linked health record.","Conversation history":"Allow authorized doctors to review your saved question and answer history.","Body map reports":"This permission does not send a report. Live report sharing with doctors is currently unavailable. Attaching body-map context to chat is separate.","Profile information":"Allow authorized doctors to view the profile details attached to your patient record."};
const DEFAULTS={displayName:"",timezone:"Africa/Cairo",language:"English",appointmentReminders:true,productUpdates:false,compactLayout:false};
const sessionSettings = new WeakMap();

function auditRows(entries,compact=false){return `<div class="audit-list${compact?" audit-list--compact":""}">${entries.map((entry)=>`<article class="audit-entry"><div class="audit-entry__marker" aria-hidden="true">${icon("audit",17)}</div><div class="audit-entry__main"><div class="audit-entry__title"><strong>${escapeHtml(titleCase(entry.action))}</strong><time datetime="${escapeHtml(entry.timestamp)}">${escapeHtml(formatDateTime(entry.timestamp))}</time></div><dl class="audit-entry__details"><div><dt>Actor</dt><dd title="${escapeHtml(entry.actor_id)}">${escapeHtml(compactId(entry.actor_id))}</dd></div><div><dt>Target</dt><dd title="${escapeHtml(entry.target_id||"")}">${escapeHtml(compactId(entry.target_id))}</dd></div>${compact?"":`<div><dt>Entry</dt><dd title="${escapeHtml(entry.id)}">${escapeHtml(compactId(entry.id))}</dd></div>`}</dl>${compact?"":`<div class="hash-meta"><span><small>Previous hash</small><code title="${escapeHtml(entry.prev_hash||"No previous hash")}">${escapeHtml(compactId(entry.prev_hash,6))}</code></span><span aria-hidden="true">→</span><span><small>Entry hash</small><code title="${escapeHtml(entry.hash)}">${escapeHtml(compactId(entry.hash,6))}</code></span></div>`}</div></article>`).join("")}</div>`}
function toggle(setting,description,pending){return `<div class="toggle-row"><div><strong>${escapeHtml(titleCase(setting.data_category||setting.label))}</strong><p>${escapeHtml(description)}</p></div><button type="button" class="toggle" role="switch" aria-checked="${setting.shared}" aria-label="${escapeHtml(setting.data_category||setting.label)}: ${setting.shared?"shared":"not shared"}" data-toggle-id="${escapeHtml(setting.id)}"${pending?" disabled":""}><span></span></button></div>`}
function loadPreferences(userId){try{return {...DEFAULTS,...JSON.parse(localStorage.getItem(`medassist:preferences:${userId}`)||"{}")}}catch{return {...DEFAULTS}}}

export function mountSettings(container,context){
  const { user, isDemo } = context;
  const requests = new AbortController();
  const settings = sessionSettings.get(user) ?? { prefs: loadPreferences(user.id) };
  sessionSettings.set(user, settings);
  const { prefs } = settings;
  let tab="account",localSave=null,deletion=false,consents=[],audits=[],consentState="loading",auditState="loading",consentError="",auditError="",pending="",message=null;
  function savePrefs() {
    document.documentElement.classList.toggle("compact-data", prefs.compactLayout === true);
    try {
      localStorage.setItem(`medassist:preferences:${user.id}`, JSON.stringify(prefs));
      return true;
    } catch {
      localSave = { tone: "error", message: "This browser blocked local preference storage. Your change is available for this session." };
      return false;
    }
  }
  function tabs(){return [["account","Account","user"],["preferences","Preferences","sliders"],["privacy","Privacy & consent","shield"],["history","Access history","audit"]].map(([id,label,name])=>`<button id="settings-tab-${id}" class="settings-tab${tab===id?" is-active":""}" type="button" role="tab" aria-selected="${tab===id}" tabindex="${tab===id?"0":"-1"}" aria-controls="settings-panel-${id}" data-tab="${id}">${icon(name,19)}<span><strong>${label}</strong></span></button>`).join("")}
  function panel(){if(tab==="account")return accountPanel();if(tab==="preferences")return preferencesPanel();if(tab==="privacy")return privacyPanel();return historyPanel()}
  function header(title, description = "") {
    return `<div class="settings-section__header"><div><h2>${title}</h2>${description ? `<p>${description}</p>` : ""}</div></div>`;
  }
  function accountPanel(){return `<section id="settings-panel-account" role="tabpanel" aria-labelledby="settings-tab-account" class="settings-section">${header("Profile")}${localSave?statusBanner({tone:localSave.tone,title:localSave.tone==="success"?"Changes saved":"Could not save changes",body:localSave.message,transient:localSave.tone==="success"}):""}<form class="settings-form" id="profile-form"><label class="field"><span>Preferred display name</span><input id="display-name" type="text" value="${escapeHtml(prefs.displayName)}" maxlength="60" autocomplete="name" placeholder="How should we address you?"><small class="field__hint">Saved on this device.</small></label><label class="field"><span>Email address</span><input type="email" value="${escapeHtml(user.email)}" readonly aria-describedby="email-edit-note"><small class="field__hint" id="email-edit-note">Email cannot be changed here.</small></label><label class="field"><span>Time zone</span><select id="timezone">${[["Africa/Cairo","Cairo (UTC+2/+3)"],["Europe/London","London"],["America/New_York","New York"],["Asia/Dubai","Dubai"]].map(([v,l])=>`<option value="${v}"${prefs.timezone===v?" selected":""}>${l}</option>`).join("")}</select></label><div class="account-facts"><div><span>Member since</span><strong>${escapeHtml(formatDateTime(user.created_at))}</strong></div><div><span>Account ID</span><strong class="mono" title="${escapeHtml(user.id)}">${escapeHtml(compactId(user.id))}</strong></div></div><div class="form-actions"><button class="button button--primary" type="submit">Save profile</button></div></form><div class="danger-zone"><div><span class="danger-zone__icon">${icon("trash")}</span><div><h3>Delete account</h3><p>Account deletion is currently unavailable.</p></div></div><button class="button button--secondary" type="button" data-action="open-deletion">Delete account</button></div></section>`}
  function prefRow(id,label,desc,checked){return toggle({id,label,shared:checked},desc,false)}
  function preferencesPanel(){return `<section id="settings-panel-preferences" role="tabpanel" aria-labelledby="settings-tab-preferences" class="settings-section">${header("Preferences")}${localSave?.tone==="error"?statusBanner({tone:"error",title:"Could not save changes",body:localSave.message}):""}<div class="preference-group"><div class="preference-group__heading">${icon("bell")}<div><h3>Notifications</h3></div></div>${prefRow("appointmentReminders","Care reminders","Show care and appointment reminders.",prefs.appointmentReminders)}${prefRow("productUpdates","Product updates","Show occasional product updates.",prefs.productUpdates)}</div><div class="preference-group"><div class="preference-group__heading">${icon("sliders")}<div><h3>Display</h3></div></div>${prefRow("compactLayout","Compact data views","Use tighter spacing in lists and history.",prefs.compactLayout)}<label class="preference-select"><span><strong>Saved language preference</strong><small>Saved on this device. The interface is currently available in English only.</small></span><select id="language"><option${prefs.language==="English"?" selected":""}>English</option><option${prefs.language==="Arabic"?" selected":""}>Arabic</option></select></label></div></section>`}
  function consentBody(){if(consentState==="loading")return loadingState("Loading sharing preferences");if(consentState==="unavailable")return statusBanner({title:"Sharing preferences unavailable",body:consentError});if(consentState==="error")return statusBanner({tone:"error",title:"Could not load sharing preferences",body:consentError,action:'<button class="button button--secondary button--small" data-action="reload" type="button">Retry</button>'});if(consentState==="empty")return emptyState("No sharing preferences","No sharing categories are available for this account.");return `<div class="consent-list">${consents.map((setting)=>toggle(setting,CONSENT_COPY[setting.data_category]||"Control whether this data category is available to authorized doctors.",Boolean(pending))).join("")}</div>`}
  function privacyPanel(){return `<section id="settings-panel-privacy" role="tabpanel" aria-labelledby="settings-tab-privacy" class="settings-section">${header("Privacy & consent", "Choose what authorized doctors can access. You can change each category at any time.")}${message?statusBanner({...message,transient:message.tone==="success"}):""}${pending?statusBanner({title:"Saving preference",body:"Saving your change…"}):""}<div class="settings-subsection">${sectionHeading("Sharing preferences")}${consentBody()}</div></section>`}
  function historyPanel(){let body=auditState==="loading"?loadingState("Loading access history"):auditState==="unavailable"?statusBanner({title:"Access history unavailable",body:auditError}):auditState==="error"?statusBanner({tone:"error",title:"Could not load access history",body:auditError,action:'<button class="button button--secondary button--small" data-action="reload" type="button">Retry</button>'}):auditState==="empty"?emptyState("No recorded activity","No recent account activity was found."):auditRows(audits.slice(0,8),true);return `<section id="settings-panel-history" role="tabpanel" aria-labelledby="settings-tab-history" class="settings-section">${header("Access history")}<div class="settings-subsection settings-subsection--history">${body}</div></section>`}
  function deletionModal(){return `<div class="modal-backdrop" data-action="deletion-backdrop"><section tabindex="-1" class="review-dialog deletion-dialog" role="dialog" aria-modal="true" aria-labelledby="deletion-title"><div class="review-dialog__header"><div><h2 id="deletion-title">Delete your account</h2></div><button class="icon-button" type="button" data-action="close-deletion" aria-label="Close dialog">×</button></div><div class="deletion-dialog__notice">${icon("trash",24)}<p>Account deletion is not available right now.</p></div><div class="form-actions"><button class="button button--secondary" type="button" data-action="close-deletion">Close</button><button class="button button--danger" type="button" disabled>Delete account</button></div></section></div>`}
  function render(){container.innerHTML=`<div class="content-page settings-page ops-settings">${pageHeader({eyebrow:"Patient workspace",title:"Settings",description:"Manage your account, preferences, and privacy."})}<div class="settings-layout"><aside class="settings-nav" aria-label="Settings sections"><div class="settings-nav__identity"><span class="settings-avatar" aria-hidden="true">${escapeHtml((prefs.displayName||user.email||"P").charAt(0).toUpperCase())}</span><div><strong>${escapeHtml(prefs.displayName||"Your account")}</strong><span>${escapeHtml(user.email)}</span></div></div><div class="settings-tabs" role="tablist" aria-orientation="vertical">${tabs()}</div></aside><div class="settings-panel">${panel()}</div></div>${deletion?deletionModal():""}</div>`;bind()}
  function closeDeletion() {
    deletion = false;
    render();
    container.querySelector('[data-action="open-deletion"]')?.focus();
  }

  function bind() {
    for (const button of container.querySelectorAll("[data-tab]")) {
      button.addEventListener("click", () => { tab = button.dataset.tab; render(); });
    }
    container.querySelector("#profile-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      prefs.displayName = container.querySelector("#display-name").value;
      prefs.timezone = container.querySelector("#timezone").value;
      if (savePrefs()) localSave = { tone: "success", message: "Your profile was updated on this device." };
      render();
    });
    container.querySelector("#language")?.addEventListener("change", (event) => {
      prefs.language = event.target.value;
      savePrefs();
      render();
      container.querySelector("#language")?.focus();
    });
    for (const button of container.querySelectorAll("[data-toggle-id]")) {
      button.addEventListener("click", () => changeToggle(button.dataset.toggleId));
    }
    container.querySelector('[data-action="open-deletion"]')?.addEventListener("click", () => {
      deletion = true;
      render();
      container.querySelector(".deletion-dialog")?.focus();
    });
    for (const button of container.querySelectorAll('[data-action="close-deletion"]')) {
      button.addEventListener("click", closeDeletion);
    }
    container.querySelector('[data-action="deletion-backdrop"]')?.addEventListener("click", (event) => {
      if (event.target === event.currentTarget) closeDeletion();
    });
    container.querySelector('[data-action="reload"]')?.addEventListener("click", loadData);
  }

  function restoreToggleFocus(id) {
    [...container.querySelectorAll("[data-toggle-id]")].find((button) => button.dataset.toggleId === id)?.focus();
  }

  async function changeToggle(id) {
    if (tab === "preferences") {
      prefs[id] = !prefs[id];
      savePrefs();
      render();
      restoreToggleFocus(id);
      return;
    }
    const setting = consents.find((item) => item.id === id);
    if (!setting || pending) return;
    pending = id;
    message = null;
    render();
    const shared = !setting.shared;
    try {
      const saved = isDemo
        ? { shared }
        : await api.updateConsent({
          patient_id: setting.patient_id, data_category: setting.data_category, shared,
        }, { signal: requests.signal });
      if (requests.signal.aborted) return;
      Object.assign(setting, saved);
      message = {
        tone: "success",
        title: "Preference saved",
        body: `${setting.data_category} is now ${shared ? "shared" : "not shared"}.${isDemo ? " This change applies to the demo session." : ""}`,
      };
    } catch (error) {
      if (requests.signal.aborted) return;
      message = { tone: "error", title: "Preference not saved", body: describeApiError(error) };
    }
    pending = "";
    if (tab === "privacy") {
      render();
      restoreToggleFocus(id);
    }
  }

  async function loadData() {
    consentState = "loading";
    if (tab === "privacy" || tab === "history") render();
    try {
      if (isDemo) {
        settings.demoConsents ??= structuredClone(demoConsents);
        consents = settings.demoConsents;
        audits = structuredClone(demoAuditEntries);
        auditState = audits.length ? "ready" : "empty";
      } else {
        auditState = "unavailable";
        auditError = "Access history is not available for patient accounts yet.";
        consents = await api.getConsents({ signal: requests.signal });
      }
      consentState = consents.length ? "ready" : "empty";
    } catch (error) {
      if (requests.signal.aborted) return;
      consentError = describeApiError(error);
      consentState = error instanceof ApiError && error.kind === "unavailable" ? "unavailable" : "error";
    }
    if (!requests.signal.aborted && (tab === "privacy" || tab === "history")) render();
  }

  render();
  loadData();
  return () => requests.abort();
}

export function mountSecurity(container, { isDemo }){let entries=[],state="loading",error="",search="",filter="all",active=true;function body(){if(state==="loading")return loadingState("Loading audit entries");if(state==="unavailable")return statusBanner({title:"Audit log unavailable",body:error});if(state==="error")return statusBanner({tone:"error",title:"Could not load audit entries",body:error,action:'<button class="button button--secondary button--small" data-action="reload" type="button">Retry</button>'});if(state==="empty")return emptyState("No audit entries","No security events were found.");const q=search.toLowerCase().trim(),filtered=entries.filter((e)=>(filter==="all"||e.action===filter)&&(!q||[e.actor_id,e.target_id||"",e.action,e.hash].some((v)=>v.toLowerCase().includes(q))));return filtered.length?auditRows(filtered):emptyState("No matching entries","Try a broader search or choose all actions.")}
  function render(){const actions=[...new Set(entries.map((e)=>e.action))].sort();container.innerHTML=`<div class="content-page content-page--wide ops-security">${pageHeader({eyebrow:"Administration",title:"Security console",description:"Review account access and security events. Verification unavailable; displayed hashes are metadata only."})}<section class="content-section">${sectionHeading("Audit entries",`${entries.length} entr${entries.length===1?"y":"ies"}`)}<div class="toolbar"><label class="search-field">${icon("search")}<span class="sr-only">Search audit entries</span><input id="audit-search" type="search" value="${escapeHtml(search)}" placeholder="Search actor, action, target, or hash"></label><label class="filter-field"><span>Action</span><select id="audit-filter"><option value="all">All actions</option>${actions.map((a)=>`<option value="${escapeHtml(a)}"${filter===a?" selected":""}>${escapeHtml(titleCase(a))}</option>`).join("")}</select></label></div><div id="audit-results">${body()}</div></section></div>`;container.querySelector("#audit-search")?.addEventListener("input",(e)=>{search=e.target.value;container.querySelector("#audit-results").innerHTML=body()});container.querySelector("#audit-filter")?.addEventListener("change",(e)=>{filter=e.target.value;container.querySelector("#audit-results").innerHTML=body()});container.querySelector('[data-action="reload"]')?.addEventListener("click",load)}
  async function load(){state="loading";render();try{entries=isDemo?structuredClone(demoAuditEntries):await api.getAuditLog();state=entries.length?"ready":"empty"}catch(caught){error=describeApiError(caught);state=caught instanceof ApiError&&caught.kind==="unavailable"?"unavailable":"error"}if(active)render()}
  render();load();return()=>{active=false}
}
