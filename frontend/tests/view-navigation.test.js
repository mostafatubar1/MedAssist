import test from "node:test";
import assert from "node:assert/strict";
import { menuForUser, menuHome, menuTree } from "../components/navigation.js";
import { shell } from "../components/shell.js";
import { escapeHtml, safeUrl } from "../components/ui.js";

const routes = {
  "/patient/chat": ["patient"], "/patient/body-map": ["patient"],
  "/doctor/dashboard": ["doctor"], "/admin/security": ["admin"],
};

test("role menu keeps registered same-role routes and drops missing, foreign, and orphan parents", () => {
  const user = { role: "patient", menu: [
    { id: "chat", role: "patient", path: "/patient/chat", label: "Chat", position: 2 },
    { id: "map", parent_id: "chat", role: "patient", path: "/patient/body-map", label: "Map", position: 1 },
    { id: "orphan", parent_id: "missing", role: "patient", path: "/patient/body-map", label: "Orphan" },
    { id: "foreign", role: "doctor", path: "/doctor/dashboard", label: "Foreign" },
    { id: "unknown", role: "patient", path: "/patient/nope", label: "Unknown" },
  ] };
  const menu = menuForUser(user, routes);
  assert.deepEqual(menu.map(({ id }) => id), ["map", "chat"]);
  assert.equal(menuHome(menu, "patient"), "/patient/chat");
  assert.deepEqual(menuTree(menu)[0].children.map(({ id }) => id), ["map"]);
});

test("cyclic menu relationships are omitted instead of making navigation loops", () => {
  const menu = menuForUser({ role: "patient", menu: [
    { id: "a", parent_id: "b", role: "patient", path: "/patient/chat", label: "A" },
    { id: "b", parent_id: "a", role: "patient", path: "/patient/body-map", label: "B" },
  ] }, routes);
  assert.deepEqual(menu, []);
  assert.equal(menuHome(menu, "patient"), "/patient/chat");
});

test("live shell has no fictional-data badge and demo shell labels both desktop and mobile", () => {
  const live = shell({ id: "u1", role: "patient", email: "person@example.test", menu: [] }, "/patient/chat");
  const demo = shell({ id: "demo-patient", role: "patient", email: "patient@demo.medassist.test", menu: [] }, "/patient/chat");
  assert.doesNotMatch(live, /demo-pill|Demo data/);
  assert.match(demo, /Demo data/);
  assert.match(demo, /<span class="demo-pill"><span><\/span>Demo<\/span>/);
});

test("nested Body map route exposes the current child on desktop and highlights the parent on mobile", () => {
  const user = { id: "demo-patient", role: "patient", email: "patient@demo.medassist.test" };
  const menu = menuForUser(user, routes, { demo: true });
  const html = shell(user, "/patient/body-map", "", menu);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 2); // desktop and mobile shells
  assert.equal((html.match(/class="nav-link is-active"/g) || []).length, 1);
  assert.equal((html.match(/class="mobile-nav__link is-active"/g) || []).length, 1);
  assert.match(html, /href="\/patient\/body-map" data-link class="nav-child is-active" aria-current="page"/);
  assert.doesNotMatch(html, /href="\/patient\/chat" data-link class="nav-link is-active" aria-current="page"/);
});

test("dynamic text is escaped and citation links accept only HTTP(S)", () => {
  assert.equal(escapeHtml(`<x a='"'>&`), "&lt;x a=&#39;&quot;&#39;&gt;&amp;");
  assert.equal(safeUrl("javascript:alert(1)"), "#");
  assert.match(safeUrl("https://example.test/source?a=1&b=2"), /^https:\/\/example\.test\//);
});
