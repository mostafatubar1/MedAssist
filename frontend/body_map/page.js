import { BACK_MUSCLES, FRONT_MUSCLES } from "body-muscles";
import { badge, escapeHtml, pageHeader, statusBanner } from "../components/ui.js";
import { icon } from "../components/icons.js";
import { HEAD_OUTLINES, HEAD_ZONES } from "./detail-assets.js";
import { EXTREMITY_ZONES, FOOT_OUTLINE, HAND_OUTLINE } from "./extremity-assets.js";
import { BODY_MAP_PAIN_TYPES, markBodyMapSeen, readBodyMapContext, saveBodyMapContext } from "./storage.js";
import "./view.css";

const LOW = { r: 242, g: 201, b: 76 };
const MID = { r: 218, g: 58, b: 52 };
const HIGH = { r: 91, g: 20, b: 37 };
const DEMO_DOCTOR = "Dr. Lina Farouk";
const PAIN_OPTIONS = [["Aching", "aching"], ["Burning", "burning"], ["Cramping", "cramping"], ["Pressure", "pressure"], ["Sharp", "sharp"], ["Tingling", "tingling"], ["Other", "other"]];

function sideOf(id) {
  if (id.includes("right")) return "right";
  if (id.includes("left")) return "left";
  return "";
}

function focusFor(muscle) {
  if (/^(head|face|nape)/.test(muscle.id) || muscle.id.startsWith("neck-")) return "head";
  if (/^(chest|abs|serratus|obliques|traps|lats|spine|lower-back)/.test(muscle.id)) return "torso";
  const side = sideOf(muscle.id);
  if (!side) return "";
  if (muscle.id.includes("hand")) return `${side}-hand`;
  if (muscle.id.includes("foot")) return `${side}-foot`;
  if (/biceps|triceps|forearm|elbow|shoulder|deltoid/.test(muscle.id)) return `${side}-arm`;
  if (/quad|adductor|hip-flexor|knee|calves|hamstring|gluteus|tibialis/.test(muscle.id)) return `${side}-leg`;
  return "";
}

function simpleMeta(muscle) {
  const id = muscle.id;
  const side = sideOf(id);
  const Side = side ? side.charAt(0).toUpperCase() + side.slice(1) : "";
  const focus = focusFor(muscle);
  if (id.includes("shoulder") || id.includes("deltoid")) return { id: `${side}-shoulder`, label: `${Side} shoulder`, focus };
  if (id.startsWith("biceps")) return { id: `${side}-upper-arm-front`, label: `${Side} front upper arm`, focus };
  if (id.startsWith("triceps")) return { id: `${side}-upper-arm-back`, label: `${Side} back upper arm`, focus };
  if (id === `forearm-${side}`) return { id: `${side}-forearm-front`, label: `${Side} front forearm`, focus };
  if (id.includes("forearm-flexors") || id.includes("forearm-extensors")) return { id: `${side}-forearm-back`, label: `${Side} back forearm`, focus };
  if (id.includes("elbow")) return { id: `${side}-elbow`, label: `${Side} elbow`, focus };
  if (id === `hand-${side}`) return { id: `${side}-palm`, label: `${Side} palm`, focus };
  if (id === `hand-back-${side}`) return { id: `${side}-hand-back`, label: `Back of ${side} hand`, focus };
  if (id.startsWith("gluteus")) return { id: `${side}-buttock`, label: `${Side} buttock`, focus };
  if (id.startsWith("quads")) return { id: `${side}-upper-thigh-front`, label: `${Side} front thigh`, focus };
  if (id.startsWith("hamstrings")) return { id: `${side}-upper-thigh-back`, label: `${Side} back thigh`, focus };
  if (id.startsWith("adductors") || id.startsWith("hip-flexor")) return { id: `${side}-inner-thigh`, label: `${Side} inner thigh`, focus };
  if (id.includes("knee")) return { id: `${side}-knee`, label: `${Side} knee`, focus };
  if (id.startsWith("tibialis")) return { id: `${side}-shin`, label: `${Side} shin`, focus };
  if (id.startsWith("calves")) return { id: `${side}-calf`, label: `${Side} calf`, focus };
  if (id === `foot-${side}`) return { id: `${side}-foot-top`, label: `Top of ${side} foot`, focus };
  if (id === `foot-back-${side}`) return { id: `${side}-sole`, label: `Sole of ${side} foot`, focus };
  if (id.startsWith("chest-upper")) return { id, label: `${Side} upper chest`, focus };
  if (id.startsWith("chest-lower")) return { id, label: `${Side} lower chest`, focus };
  if (id.startsWith("abs-upper")) return { id, label: `${Side} upper abdomen`, focus };
  if (id.startsWith("abs-lower")) return { id, label: `${Side} lower abdomen`, focus };
  if (id.startsWith("serratus")) return { id, label: `${Side} side ribs`, focus };
  if (id.startsWith("obliques")) return { id, label: `${Side} side abdomen`, focus };
  if (id.startsWith("traps-upper")) return { id, label: `${Side} upper back`, focus };
  if (id.startsWith("traps-mid")) return { id, label: `${Side} shoulder blade`, focus };
  if (id.startsWith("traps-lower")) return { id, label: `${Side} center back`, focus };
  if (id.startsWith("lats-upper")) return { id, label: `${Side} upper side back`, focus };
  if (id.startsWith("lats-mid")) return { id, label: `${Side} middle side back`, focus };
  if (id.startsWith("lats-lower")) return { id, label: `${Side} lower side back`, focus };
  if (id.startsWith("lower-back-erectors")) return { id, label: `${Side} lower back`, focus };
  if (id.startsWith("lower-back-ql")) return { id, label: `${Side} side lower back`, focus };
  if (id === "spine") return { id, label: "Center spine", focus };
  const label = muscle.name
    .replace(" (Clavicular)", "")
    .replace(" (Sternal)", "")
    .replace("External Oblique", "side abdomen")
    .replace("Serratus Anterior", "side ribs")
    .replace("Quadratus Lumborum", "lower back")
    .replace("Erector Spinae", "lower back")
    .replace("Trapezius", "upper back")
    .replace("Lats", "back")
    .replace(/ \((Upper|Mid|Lower)\)/, " $1");
  return { id, label, focus };
}

const FRONT = FRONT_MUSCLES.map((muscle) => ({ muscle, meta: simpleMeta(muscle) }));
const BACK = BACK_MUSCLES.map((muscle) => ({ muscle, meta: simpleMeta(muscle) }));
const HEAD_REGIONS = Object.entries(HEAD_ZONES).flatMap(([view, zones]) => zones.map((zone) => ({ ...zone, id: `head-${zone.id}`, focus: "head", view })));
const EXTRA_REGIONS = ["right", "left"].flatMap((side) => {
  const Side = side.charAt(0).toUpperCase() + side.slice(1);
  return [
    { id: `${side}-thumb`, label: `${Side} thumb`, focus: `${side}-hand` },
    { id: `${side}-index-finger`, label: `${Side} index finger`, focus: `${side}-hand` },
    { id: `${side}-middle-finger`, label: `${Side} middle finger`, focus: `${side}-hand` },
    { id: `${side}-ring-finger`, label: `${Side} ring finger`, focus: `${side}-hand` },
    { id: `${side}-little-finger`, label: `${Side} little finger`, focus: `${side}-hand` },
    { id: `${side}-wrist`, label: `${Side} wrist`, focus: `${side}-hand` },
    { id: `${side}-big-toe`, label: `${Side} big toe`, focus: `${side}-foot` },
    { id: `${side}-second-toe`, label: `${Side} second toe`, focus: `${side}-foot` },
    { id: `${side}-middle-toe`, label: `${Side} middle toe`, focus: `${side}-foot` },
    { id: `${side}-fourth-toe`, label: `${Side} fourth toe`, focus: `${side}-foot` },
    { id: `${side}-little-toe`, label: `${Side} little toe`, focus: `${side}-foot` },
    { id: `${side}-ankle`, label: `${Side} ankle`, focus: `${side}-foot` },
    { id: `${side}-heel`, label: `${Side} heel`, focus: `${side}-foot` },
  ];
});
const ALL_REGIONS = [...FRONT, ...BACK].map(({ meta }) => meta).concat(EXTRA_REGIONS, HEAD_REGIONS);
const REGION_BY_ID = Object.fromEntries(ALL_REGIONS.map((meta) => [meta.id, meta]));
export const BODY_MAP_REGION_CATALOG = Object.freeze(Object.values(REGION_BY_ID).map(({ id, label }) => Object.freeze({ id, label })));

function mix(from, to, amount) { return { r: Math.round(from.r + (to.r - from.r) * amount), g: Math.round(from.g + (to.g - from.g) * amount), b: Math.round(from.b + (to.b - from.b) * amount) }; }
function rgb(color) { return `rgb(${color.r} ${color.g} ${color.b})`; }
function palette(severity) {
  const main = severity <= 5 ? mix(LOW, MID, (severity - 1) / 4) : mix(MID, HIGH, (severity - 5) / 5);
  return { light: rgb(mix(main, { r: 255, g: 245, b: 220 }, .24)), main: rgb(main), dark: rgb(mix(main, { r: 48, g: 8, b: 21 }, .3)) };
}
function stops(regionId, colors, reversed = false) {
  const tones = reversed ? ["dark", "main", "light"] : ["light", "main", "dark"];
  return `<stop class="severity-stop" data-tone="${tones[0]}" data-color-region="${regionId}" stop-color="${colors[tones[0]]}"></stop><stop class="severity-stop" data-tone="${tones[1]}" data-color-region="${regionId}" offset=".55" stop-color="${colors[tones[1]]}"></stop><stop class="severity-stop" data-tone="${tones[2]}" data-color-region="${regionId}" offset="1" stop-color="${colors[tones[2]]}"></stop>`;
}
function paintDefinition(prefix, regionId, report) {
  const colors = palette(report.severity);
  const style = PAIN_OPTIONS.find((option) => option[0] === report.painType)?.[1] || "selected";
  const id = `${prefix}-${regionId}`;
  if (style === "aching") return `<radialGradient id="${id}">${stops(regionId, colors, true)}</radialGradient>`;
  if (style === "burning") return `<linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0">${stops(regionId, colors, true)}</linearGradient>`;
  if (style === "cramping") return `<radialGradient id="${id}"><stop data-tone="dark" data-color-region="${regionId}" stop-color="${colors.dark}"></stop><stop data-tone="main" data-color-region="${regionId}" offset=".38" stop-color="${colors.main}"></stop><stop data-tone="light" data-color-region="${regionId}" offset=".52" stop-color="${colors.light}"></stop><stop data-tone="dark" data-color-region="${regionId}" offset="1" stop-color="${colors.dark}"></stop></radialGradient>`;
  if (style === "sharp") return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop data-tone="dark" data-color-region="${regionId}" stop-color="${colors.dark}"></stop><stop data-tone="main" data-color-region="${regionId}" offset=".45" stop-color="${colors.main}"></stop><stop offset=".52" stop-color="#fff4cf"></stop><stop data-tone="dark" data-color-region="${regionId}" offset="1" stop-color="${colors.dark}"></stop></linearGradient>`;
  if (["pressure", "tingling", "other"].includes(style)) {
    const base = `${id}-base`;
    const overlay = style === "pressure" ? `<path d="M0 3h12M0 8h12" data-stroke-region="${regionId}" stroke="${colors.dark}" stroke-width="2"></path>` : style === "tingling" ? '<path class="pain-pattern-tingling" d="m1 11 5-7 3 10 5-9 5 6" fill="none" stroke="#fff5cf" stroke-width="2"></path>' : '<circle cx="3" cy="3" r="1.5" fill="#fff8df"></circle><circle cx="10" cy="10" r="1.5" fill="#fff8df"></circle>';
    const size = style === "pressure" ? [12, 12] : style === "tingling" ? [20, 18] : [13, 13];
    return `<linearGradient id="${base}">${stops(regionId, colors)}</linearGradient><pattern id="${id}" width="${size[0]}" height="${size[1]}" patternUnits="userSpaceOnUse"><rect width="${size[0]}" height="${size[1]}" fill="url(#${base})"></rect>${overlay}</pattern>`;
  }
  return `<linearGradient id="${id}">${stops(regionId, colors)}</linearGradient>`;
}

function figureLabels(side, focus) {
  if (focus === "head") return side === "front" ? ["Face", "Face"] : ["Back of head", "Back of head"];
  if (focus === "torso") return side === "front" ? ["Chest and abdomen", "Front torso"] : ["Back", "Back torso"];
  if (focus?.endsWith("-hand")) return side === "front" ? ["Palm", "Front"] : ["Back of hand", "Back"];
  if (focus?.endsWith("-foot")) return side === "front" ? ["Top", "Front"] : ["Sole", "Back"];
  return side === "front" ? ["Front", "Front"] : ["Back", "Back"];
}

function visualReport(meta, reports, activeId) {
  if (reports[meta.id]) return { id: meta.id, report: reports[meta.id] };
  if (!meta.focus) return null;
  const children = ALL_REGIONS.filter((item) => item.focus === meta.focus && reports[item.id]);
  const selected = children.find((item) => item.id === activeId) || children[0];
  return selected ? { id: selected.id, report: reports[selected.id] } : null;
}

function anatomyFigure(side, reports, activeId, focus) {
  const source = side === "front" ? FRONT : BACK;
  const prefix = `${side}-${focus || "all"}`;
  const visible = focus ? source.filter(({ meta }) => meta.focus === focus) : source;
  const definitions = new Map();
  visible.forEach(({ meta }) => { const visual = visualReport(meta, reports, activeId); if (visual) definitions.set(visual.id, visual.report); });
  const [title, aria] = figureLabels(side, focus);
  const focusHasSelection = (group) => Object.keys(reports).some((id) => REGION_BY_ID[id]?.focus === group);
  return `<figure class="body-figure${focus ? " body-figure--detail" : ""}"><figcaption><strong>${title}</strong></figcaption><svg class="body-diagram body-diagram--anatomy" data-anatomy-map${focus ? ' data-detail-map="true"' : ""} viewBox="${side === "front" ? "0 0 35 93" : "37 0 35 93"}" role="group" aria-label="${aria} body view"><defs>${[...definitions].map(([id, report]) => paintDefinition(prefix, id, report)).join("")}</defs><g class="anatomy-base" aria-hidden="true">${source.map(({ muscle }) => `<path d="${muscle.path}"></path>`).join("")}</g><g class="anatomy-interactive">${visible.map(({ muscle, meta }) => {
    const visual = visualReport(meta, reports, activeId);
    const report = visual?.report || null;
    const visualId = visual?.id || meta.id;
    const isDrill = !focus && Boolean(meta.focus);
    const selected = report || (isDrill && focusHasSelection(meta.focus));
    const colors = report ? palette(report.severity) : null;
    const data = isDrill ? `data-drill="${meta.focus}"` : `data-region="${meta.id}"`;
    const action = isDrill ? `Open ${meta.focus.replace("-", " ")}` : `${report ? "Edit" : "Select"} ${meta.label}`;
    return `<g class="body-region${isDrill ? " body-region--drill" : ""}${report ? " is-selected" : ""}${selected && isDrill ? " has-selection" : ""}${meta.id === activeId || visualId === activeId ? " is-active" : ""}" role="button" tabindex="0" ${data}${focus ? ' data-detail-path="true"' : ""} aria-label="${escapeHtml(action)}"${report ? ` style="fill:url(#${prefix}-${visualId});--pain-strength:${.7 + report.severity * .027};--pain-dark:${colors.dark}"` : ""}><title>${escapeHtml(meta.label)}</title><path class="body-region__shape" d="${muscle.path}"></path></g>`;
  }).join("")}</g></svg></figure>`;
}

function extremityFigure(side, reports, activeId, focus) {
  const subjectSide = focus.split("-")[0];
  const kind = focus.endsWith("-hand") ? "hand" : "foot";
  const outline = kind === "hand" ? HAND_OUTLINE : FOOT_OUTLINE;
  const asset = EXTREMITY_ZONES[kind];
  const primaryId = kind === "hand"
    ? `${subjectSide}-${side === "front" ? "palm" : "hand-back"}`
    : `${subjectSide}-${side === "front" ? "foot-top" : "sole"}`;
  const zones = asset.zones.map((zone) => ({
    ...zone,
    id: zone.part === "center" ? primaryId : `${subjectSide}-${zone.part}`,
  }));
  const prefix = `${side}-${focus}`;
  const [title, aria] = figureLabels(side, focus);
  const definitions = zones.filter(({ id }) => reports[id]).map(({ id }) => paintDefinition(prefix, id, reports[id])).join("");
  const clipId = `${prefix}-outline`;
  const mirrored = kind === "hand"
    ? (side === "front" ? subjectSide === "left" : subjectSide === "right")
    : (side === "front" ? subjectSide === "right" : subjectSide === "left");
  const transform = mirrored ? (kind === "hand" ? "translate(128 0) scale(-1 1)" : "translate(491.365 0) scale(-1 1)") : "";
  return `<figure class="body-figure body-figure--detail body-figure--extremity"><figcaption><strong>${title}</strong></figcaption><svg class="body-diagram body-diagram--extremity" viewBox="${asset.viewBox}" role="group" aria-label="${aria} ${kind} view"><defs><clipPath id="${clipId}"><path d="${outline}"></path></clipPath>${definitions}</defs><g${transform ? ` transform="${transform}"` : ""}><path class="extremity-silhouette" d="${outline}"></path><g clip-path="url(#${clipId})">${zones.map(({ id, path }) => {
    const report = reports[id];
    const colors = report ? palette(report.severity) : null;
    return `<g class="body-region${report ? " is-selected" : ""}${id === activeId ? " is-active" : ""}" role="button" tabindex="0" data-region="${id}" aria-label="${report ? "Edit" : "Select"} ${escapeHtml(REGION_BY_ID[id].label)}"${report ? ` style="fill:url(#${prefix}-${id});--pain-strength:${.7 + report.severity * .027};--pain-dark:${colors.dark}"` : ""}><title>${escapeHtml(REGION_BY_ID[id].label)}</title><path class="body-region__shape" d="${path}"></path></g>`;
  }).join("")}</g><path class="extremity-contour" d="${outline}"></path></g></svg></figure>`;
}

function headFigure(side, reports, activeId) {
  const zones = HEAD_ZONES[side].map((zone) => ({ ...zone, id: `head-${zone.id}` }));
  const prefix = `${side}-head`;
  const [title, aria] = figureLabels(side, "head");
  const definitions = zones.filter(({ id }) => reports[id]).map(({ id }) => paintDefinition(prefix, id, reports[id])).join("");
  return `<figure class="body-figure body-figure--detail body-figure--head"><figcaption><strong>${title}</strong></figcaption><svg class="body-diagram body-diagram--head" viewBox="20 0 160 235" role="group" aria-label="${aria}"><defs>${definitions}</defs><path class="head-silhouette" d="${HEAD_OUTLINES[side]}"></path><g class="head-interactive">${zones.map(({ id, label, path }) => {
    const report = reports[id];
    const colors = report ? palette(report.severity) : null;
    return `<g class="body-region${report ? " is-selected" : ""}${id === activeId ? " is-active" : ""}" role="button" tabindex="0" data-region="${id}" aria-label="${report ? "Edit" : "Select"} ${escapeHtml(label)}"${report ? ` style="fill:url(#${prefix}-${id});--pain-strength:${.7 + report.severity * .027};--pain-dark:${colors.dark}"` : ""}><title>${escapeHtml(label)}</title><path class="body-region__shape" d="${path}"></path></g>`;
  }).join("")}</g><path class="head-contour" d="${HEAD_OUTLINES[side]}"></path></svg></figure>`;
}

export function bodyMapSummaryIcon(contextValue) {
  const reports = Object.fromEntries((contextValue?.areas || []).map((area) => [area.id, area]));
  const view = (source, viewBox, label) => `<svg viewBox="${viewBox}" aria-hidden="true"><g>${source.map(({ muscle, meta }) => {
    const visual = visualReport(meta, reports, null);
    const fill = visual ? palette(visual.report.severity).main : "#dce6e3";
    return `<path d="${muscle.path}" fill="${fill}" stroke="${visual ? "#5b1425" : "#91a8a3"}" stroke-width=".45"></path>`;
  }).join("")}</g><title>${label}</title></svg>`;
  return `<span class="body-map-summary" aria-hidden="true">${view(FRONT, "0 0 35 93", "Front")}${view(BACK, "37 0 35 93", "Back")}</span>`;
}

function readStoredReports(userId) {
  return Object.fromEntries((readBodyMapContext(userId, BODY_MAP_REGION_CATALOG)?.areas || []).map((area) => [area.id, {
    painType: BODY_MAP_PAIN_TYPES.includes(area.painType) ? area.painType : "",
    severity: area.severity,
    duration: area.duration,
  }]));
}

export function mountBodyMap(container, context) {
  const userId = context.user?.id;
  let reports = readStoredReports(userId);
  let activeId = Object.keys(reports)[0] || null;
  let focus = activeId ? REGION_BY_ID[activeId]?.focus || null : null;
  let errors = {};
  let result = null;
  let choosing = false;
  let mapMotion = "";
  let mapMode = activeId ? "2d" : "3d";
  let anatomyHost = null;
  let anatomyViewer = null;
  let anatomyLoading = false;
  let anatomyFailed = false;
  let alive = true;
  let anatomyNotice = "";
  const params = new URLSearchParams(location.search);
  const returnToChat = params.get("return") === "chat";
  const onboarding = params.get("onboarding") === "1";
  if (onboarding) markBodyMapSeen(userId);
  const selectedIds = () => Object.keys(reports);
  const activeReport = () => activeId ? reports[activeId] : null;

  function selectedMarkup() {
    const ids = selectedIds();
    if (!ids.length) return '<span class="muted">Nothing selected</span>';
    return `<div class="selected-regions__summary"><strong>${ids.length} selected</strong>${ids.length > 1 ? '<button class="text-button" type="button" data-action="clear">Clear all</button>' : ""}</div><div class="region-chip-list">${ids.map((id) => `<span class="region-chip-item${id === activeId ? " is-active" : ""}"><button class="region-chip" type="button" data-edit="${id}"><span>${escapeHtml(REGION_BY_ID[id].label)}</span><small data-chip-severity="${id}">${reports[id].severity}/10</small></button><button class="region-chip-remove" type="button" data-remove="${id}" aria-label="Remove ${escapeHtml(REGION_BY_ID[id].label)}">×</button></span>`).join("")}</div>`;
  }

  function detailRegions() {
    const source = focus === "head" ? HEAD_REGIONS : ALL_REGIONS.filter((meta) => meta.focus === focus);
    return [...new Map(source.map((meta) => [meta.id, meta])).values()];
  }

  function shortcutMarkup() {
    if (!focus) return "";
    return `<div class="body-part-shortcuts" aria-label="Areas in this view">${detailRegions().map((meta) => `<button class="body-part-shortcut${reports[meta.id] ? " is-selected" : ""}${activeId === meta.id ? " is-active" : ""}" type="button" data-region="${meta.id}"><span>${escapeHtml(meta.label)}</span>${reports[meta.id] ? `<small data-shortcut-severity="${meta.id}">${reports[meta.id].severity}/10</small>` : ""}</button>`).join("")}</div>`;
  }

  function mapPanel() {
    const detailFocus = mapMode === "2d" ? focus : null;
    const label = detailFocus === "head" ? "Head and face" : detailFocus ? detailFocus.replace("-", " ").replace(/^./, (letter) => letter.toUpperCase()) : "Where does it hurt?";
    const figure = focus === "head" ? headFigure : focus?.endsWith("-hand") || focus?.endsWith("-foot") ? extremityFigure : anatomyFigure;
    const motionClass = mapMotion ? ` body-map-figures--${mapMotion}` : "";
    const viewerControls = `<div class="body-map-view-controls" role="group" aria-label="Map view"><button class="body-map-view-button${mapMode === "2d" ? " is-active" : ""}" type="button" data-action="map-2d" aria-pressed="${mapMode === "2d"}">2D map</button><button class="body-map-view-button${mapMode === "3d" ? " is-active" : ""}" type="button" data-action="map-3d" aria-pressed="${mapMode === "3d"}"${anatomyLoading || anatomyFailed ? " disabled" : ""}>${anatomyFailed ? "3D unavailable" : anatomyLoading ? "Loading…" : "3D view"}</button></div>`;
    const mapView = mapMode === "3d" ? `<div class="anatomy-view-wrap"><div id="anatomy-placeholder"></div><p class="anatomy-view-note">3D map <span aria-hidden="true">·</span> <a href="/anatomy/README.md" target="_blank" rel="noopener">Credits</a></p></div>` : `<div class="body-map-figures${focus ? " body-map-figures--detail" : ""}${motionClass}">${figure("front", reports, activeId, focus)}${figure("back", reports, activeId, focus)}</div>`;
    return `<section class="body-map-stage" aria-labelledby="map-title"><div class="body-map-title"><div>${detailFocus ? '<button class="text-button" type="button" data-action="zoom-out">← Whole body</button>' : ""}<h2 id="map-title">${label}</h2></div>${viewerControls}</div>${anatomyNotice ? `<p class="anatomy-status" role="status">${escapeHtml(anatomyNotice)}</p>` : ""}${mapView}${detailFocus ? shortcutMarkup() : ""}<div class="selected-regions" aria-live="polite">${selectedMarkup()}</div></section>`;
  }

  function detailsPanel() {
    const report = activeReport();
    if (!report || !activeId) return `<section class="pain-details pain-details--empty"><div><h2>Select an area</h2></div><p class="emergency-note"><strong>Emergency?</strong> Contact local emergency services.</p></section>`;
    const meta = REGION_BY_ID[activeId];
    const issue = errors[activeId] || {};
    return `<section class="pain-details" aria-labelledby="details-title"><div class="pain-details__heading"><h2 id="details-title">${escapeHtml(meta.label)}</h2></div><div class="field${issue.painType ? " field--error" : ""}"><label for="pain-type">Pain type</label><select id="pain-type"${issue.painType ? ' aria-describedby="pain-type-error"' : ""}><option value="">Select</option>${PAIN_OPTIONS.map(([label]) => { const value = label === "Other" ? "Other" : label; return `<option value="${value}"${value === report.painType ? " selected" : ""}>${label === "Other" ? "Other / unsure" : label}</option>`; }).join("")}</select>${issue.painType ? `<p class="field__error" id="pain-type-error">${issue.painType}</p>` : ""}</div><fieldset class="severity-field"><legend>Severity</legend><div class="severity-value"><strong id="severity-value">${report.severity}</strong><span>out of 10</span></div><div class="severity-control"><button class="stepper" type="button" data-step="-1" aria-label="Decrease severity"${report.severity === 1 ? " disabled" : ""}>−</button><input id="severity" type="range" min="1" max="10" value="${report.severity}" aria-label="Pain severity from 1 to 10"><button class="stepper" type="button" data-step="1" aria-label="Increase severity"${report.severity === 10 ? " disabled" : ""}>+</button></div><div class="severity-labels" aria-hidden="true"><span>Mild</span><span>Severe</span></div></fieldset><div class="field${issue.duration ? " field--error" : ""}"><label for="pain-duration">Duration</label><input id="pain-duration" value="${escapeHtml(report.duration)}" maxlength="80" placeholder="e.g. 2 days" aria-describedby="duration-note"><p id="duration-note" class="${issue.duration ? "field__error" : "field__hint"}">${issue.duration || "How long have you felt it?"}</p></div><div class="form-actions"><button class="button button--ghost" type="button" data-action="reset">Reset</button><button class="button button--primary" type="submit">Done</button></div><p class="emergency-note"><strong>Emergency?</strong> Contact local emergency services.</p></section>`;
  }

  function dialog() {
    const reportAction = context.isDemo
      ? `<strong>Create demo preview for ${escapeHtml(DEMO_DOCTOR)}</strong><small>Fictional preview only · nothing will be sent</small>`
      : `<strong>Report not sent</strong><small>Unavailable in live mode · no report will be sent</small>`;
    return `<div class="modal-backdrop" data-action="dialog-backdrop"><section class="review-dialog completion-dialog" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div class="review-dialog__header"><h2 id="dialog-title">Body map ready</h2><button class="icon-button" type="button" data-action="close-dialog" aria-label="Close">×</button></div><div class="multi-area-review">${selectedIds().map((id) => `<article><span class="pain-swatch" style="background:${palette(reports[id].severity).main}" aria-hidden="true"></span><div><strong>${escapeHtml(REGION_BY_ID[id].label)}</strong><p>${escapeHtml(reports[id].painType)} · ${reports[id].severity}/10 · ${escapeHtml(reports[id].duration)}</p></div><button class="text-button" type="button" data-edit="${id}">Edit</button></article>`).join("")}</div><div class="completion-actions"><button class="completion-choice completion-choice--chat" type="button" data-action="attach"><span class="completion-choice__icon">${icon("chat", 22)}</span><span><strong>Attach to chatbot</strong><small>Keep these details attached until you remove or replace them.</small></span><span aria-hidden="true">→</span></button><button class="completion-choice" type="button" data-action="report"><span class="completion-choice__icon">${icon("user", 22)}</span><span>${reportAction}</span><span aria-hidden="true">→</span></button></div><p class="review-note">This is patient-provided context. It does not provide a diagnosis.</p><div class="form-actions"><button class="button button--secondary" type="button" data-action="close-dialog">Back</button></div></section></div>`;
  }

  function render() {
    const actions = `<button class="button button--secondary" type="button" data-action="back-chat">${icon("chat", 17)} ${onboarding ? "Skip for now" : returnToChat ? "Back to chatbot" : "Open chatbot"}</button>`;
    anatomyHost?.remove();
    container.innerHTML = `<div class="content-page body-map-page">${pageHeader({ title: "Body map", actions })}${result ? statusBanner(result) : ""}<form class="body-map-layout" id="body-form" novalidate>${mapPanel()}${detailsPanel()}</form>${choosing ? dialog() : ""}</div>`;
    const hostSlot = container.querySelector("#anatomy-placeholder");
    if (hostSlot && anatomyHost) hostSlot.replaceWith(anatomyHost);
    if (hostSlot && !anatomyHost) {
      anatomyHost = document.createElement("div");
      anatomyHost.className = "anatomy-viewer-host";
      anatomyHost.setAttribute("aria-label", "Interactive 3D anatomy viewer");
      hostSlot.replaceWith(anatomyHost);
    }
    if (mapMode === "3d" && !anatomyViewer && !anatomyLoading) void loadAnatomy();
    anatomyViewer?.setSelection(selectedIds(), activeId);
    bind();
    requestAnimationFrame(zoomDetailMaps);
    mapMotion = "";
  }

  async function loadAnatomy() {
    if (!anatomyHost || anatomyViewer || anatomyLoading) return;
    anatomyLoading = true;
    const slot = container.querySelector("[data-action='map-3d']");
    if (slot) { slot.disabled = true; slot.textContent = "Loading…"; }
    try {
      const { mountAnatomy } = await import("../components/anatomy.js");
      if (!alive) return;
      let unavailableDuringMount = false;
      const viewer = mountAnatomy(anatomyHost, {
        mode: "map",
        onPick: ({ id, drill }) => {
          if (!alive) return;
          if (id && REGION_BY_ID[id]) select(id);
          else if (drill) {
            const target = drill.replace(/^head-/, "head");
            if (["head", "torso", "right-arm", "left-arm", "right-leg", "left-leg", "right-hand", "left-hand", "right-foot", "left-foot"].includes(target)) {
              focus = target;
              mapMotion = "detail-enter";
            } else {
              focus = null;
              anatomyNotice = "Choose an area in the 2D map.";
            }
            mapMode = "2d";
            render();
          }
        },
        onUnavailable: () => {
          if (!alive) return;
          unavailableDuringMount = true;
          const failedViewer = anatomyViewer;
          anatomyViewer = null;
          failedViewer?.dispose();
          anatomyFailed = true;
          mapMode = "2d";
          anatomyNotice = "3D view unavailable. Use the 2D map.";
          render();
        },
      });
      if (unavailableDuringMount || !alive) { viewer?.dispose(); return; }
      anatomyViewer = viewer;
      anatomyViewer.setSelection(selectedIds(), activeId);
      anatomyViewer.setPlaying(false);
    } catch {
      if (!alive) return;
      anatomyFailed = true;
      mapMode = "2d";
      anatomyNotice = "3D view unavailable. Use the 2D map.";
      render();
    } finally {
      anatomyLoading = false;
      if (alive) render();
    }
  }

  function zoomDetailMaps() {
    container.querySelectorAll('[data-detail-map="true"]').forEach((svg) => {
      const paths = [...svg.querySelectorAll('[data-detail-path="true"] .body-region__shape')];
      if (!paths.length) return;
      const boxes = paths.map((path) => path.getBBox());
      const left = Math.min(...boxes.map((box) => box.x));
      const top = Math.min(...boxes.map((box) => box.y));
      const right = Math.max(...boxes.map((box) => box.x + box.width));
      const bottom = Math.max(...boxes.map((box) => box.y + box.height));
      const width = right - left;
      const height = bottom - top;
      const padX = Math.max(1.8, width * .35);
      const padY = Math.max(2.5, height * .14);
      svg.setAttribute("viewBox", `${left - padX} ${top - padY} ${width + padX * 2} ${height + padY * 2}`);
    });
  }

  function select(id) {
    if (!reports[id]) reports = { ...reports, [id]: { painType: "", severity: 5, duration: "" } };
    activeId = id;
    result = null;
    render();
  }
  function edit(id) { activeId = id; const nextFocus = REGION_BY_ID[id]?.focus || null; if (nextFocus !== focus) mapMotion = "detail-enter"; focus = nextFocus; choosing = false; render(); }
  function remove(id) { const next = { ...reports }; delete next[id]; reports = next; delete errors[id]; if (activeId === id) activeId = selectedIds().at(-1) || null; render(); }
  function changeSeverity(value) {
    const report = activeReport();
    if (!report || !activeId) return;
    report.severity = Math.max(1, Math.min(10, value));
    const colors = palette(report.severity);
    container.querySelector("#severity-value").textContent = String(report.severity);
    container.querySelectorAll(`[data-color-region="${activeId}"]`).forEach((stop) => stop.setAttribute("stop-color", colors[stop.dataset.tone]));
    container.querySelectorAll(`[data-stroke-region="${activeId}"]`).forEach((path) => path.setAttribute("stroke", colors.dark));
    container.querySelectorAll(`[data-region="${activeId}"]`).forEach((group) => { group.style.setProperty("--pain-strength", String(.7 + report.severity * .027)); group.style.setProperty("--pain-dark", colors.dark); });
    const chip = container.querySelector(`[data-chip-severity="${activeId}"]`); if (chip) chip.textContent = `${report.severity}/10`;
    const shortcut = container.querySelector(`[data-shortcut-severity="${activeId}"]`); if (shortcut) shortcut.textContent = `${report.severity}/10`;
    container.querySelectorAll("[data-step]").forEach((button) => { button.disabled = report.severity === (Number(button.dataset.step) < 0 ? 1 : 10); });
  }
  function valid() {
    errors = {};
    if (!selectedIds().length) return false;
    selectedIds().forEach((id) => { const issue = {}; if (!reports[id].painType) issue.painType = "Choose a pain type."; if (!reports[id].duration.trim()) issue.duration = "Add a duration."; if (Object.keys(issue).length) errors[id] = issue; });
    const first = selectedIds().find((id) => errors[id]);
    if (first) { activeId = first; focus = REGION_BY_ID[first]?.focus || null; }
    return !first;
  }
  function contextValue() { return { createdAt: new Date().toISOString(), areas: selectedIds().map((id) => ({ id, region: REGION_BY_ID[id].label, painType: reports[id].painType, severity: reports[id].severity, duration: reports[id].duration.trim() })) }; }
  function attach() {
    markBodyMapSeen(userId);
    const value = saveBodyMapContext(userId, contextValue(), BODY_MAP_REGION_CATALOG);
    if (!value) { result = { tone: "error", title: "Body map could not be attached", body: "Review the selected areas and try again." }; choosing = false; render(); return; }
    context.navigate("/patient/chat", { state: { flash: "Body map attached." } });
  }
  function report() {
    markBodyMapSeen(userId);
    choosing = false;
    if (context.isDemo) {
      const value = saveBodyMapContext(userId, contextValue(), BODY_MAP_REGION_CATALOG);
      if (!value) { result = { tone: "error", title: "Demo preview unavailable", body: "Review the selected areas and try again." }; render(); return; }
      context.navigate("/patient/chat", { state: { flash: `Fictional report preview for ${DEMO_DOCTOR}. Nothing was sent.` } });
      return;
    }
    result = { tone: "info", title: "Report not sent", body: "No patient profile is linked to this account. Nothing was sent." };
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function changeMapMode(mode) {
    if (mapMode === mode) return;
    mapMode = mode;
    if (mode === "3d") anatomyNotice = "";
    render();
    container.querySelector(`[data-action="map-${mode}"]:not(:disabled)`)?.focus();
  }

  function closeReview() {
    choosing = false;
    render();
    container.querySelector('#body-form button[type="submit"]')?.focus();
  }

  function bind() {
    container.querySelector('[data-action="map-2d"]')?.addEventListener("click", () => changeMapMode("2d"));
    container.querySelector('[data-action="map-3d"]')?.addEventListener("click", () => changeMapMode("3d"));
    const keyboardDestinations = new Set();
    container.querySelectorAll("[data-drill]").forEach((element) => {
      if (keyboardDestinations.has(element.dataset.drill)) {
        element.setAttribute("tabindex", "-1");
        element.setAttribute("aria-hidden", "true");
      } else {
        keyboardDestinations.add(element.dataset.drill);
      }
      const open = (event) => {
        focus = element.dataset.drill;
        mapMotion = "detail-enter";
        render();
        if (event.type === "keydown") container.querySelector(".body-part-shortcut")?.focus();
      };
      element.addEventListener("click", open);
      element.addEventListener("keydown", (event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); open(event); } });
    });
    container.querySelectorAll("[data-region]").forEach((element) => {
      const choose = (event) => {
        select(element.dataset.region);
        if (event.type === "keydown" || event.detail === 0) container.querySelector("#pain-type")?.focus();
      };
      element.addEventListener("click", choose);
      if (element.getAttribute("role") === "button") element.addEventListener("keydown", (event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); choose(event); } });
    });
    container.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => edit(button.dataset.edit)));
    container.querySelectorAll("[data-remove]").forEach((button) => button.addEventListener("click", () => remove(button.dataset.remove)));
    container.querySelector('[data-action="zoom-out"]')?.addEventListener("click", () => { focus = null; mapMotion = "whole-enter"; render(); });
    container.querySelector('[data-action="back-chat"]')?.addEventListener("click", () => context.navigate("/patient/chat"));
    container.querySelector('[data-action="clear"]')?.addEventListener("click", () => { reports = {}; activeId = null; errors = {}; render(); });
    container.querySelector('[data-action="reset"]')?.addEventListener("click", () => { reports = {}; activeId = null; focus = null; errors = {}; result = null; render(); });
    container.querySelector("#pain-type")?.addEventListener("change", (event) => {
      activeReport().painType = event.target.value;
      delete (errors[activeId] || {}).painType;
      render();
      container.querySelector("#pain-type")?.focus({ preventScroll: true });
    });
    container.querySelector("#pain-duration")?.addEventListener("input", (event) => { activeReport().duration = event.target.value; delete (errors[activeId] || {}).duration; });
    container.querySelector("#severity")?.addEventListener("input", (event) => changeSeverity(Number(event.target.value)));
    container.querySelectorAll("[data-step]").forEach((button) => button.addEventListener("click", () => changeSeverity(activeReport().severity + Number(button.dataset.step))));
    container.querySelector("#body-form")?.addEventListener("submit", (event) => { event.preventDefault(); if (activeReport()) activeReport().duration = container.querySelector("#pain-duration")?.value || activeReport().duration; if (valid()) { choosing = true; render(); requestAnimationFrame(() => container.querySelector(".completion-dialog")?.focus()); } else { render(); requestAnimationFrame(() => container.querySelector(".field--error select, .field--error input")?.focus()); } });
    container.querySelectorAll('[data-action="close-dialog"]').forEach((button) => button.addEventListener("click", closeReview));
    container.querySelector('[data-action="dialog-backdrop"]')?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeReview(); });
    container.querySelector('[data-action="attach"]')?.addEventListener("click", attach);
    container.querySelector('[data-action="report"]')?.addEventListener("click", report);
  }
  render();
  return () => {
    alive = false;
    anatomyViewer?.dispose();
    anatomyViewer = null;
    anatomyHost?.remove();
  };
}
