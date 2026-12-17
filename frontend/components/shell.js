import { brand, escapeHtml } from "./ui.js";
import { icon } from "./icons.js";
import { menuTree } from "./navigation.js";

function navigationItems(tree, path, mobile = false) {
  return tree.map((item) => {
    const active = path === item.path || item.children.some((child) => child.path === path);
    const klass = mobile ? "mobile-nav__link" : "nav-link";
    return `<div class="nav-item"><a href="${escapeHtml(item.path)}" data-link class="${klass}${active ? " is-active" : ""}"${active ? ' aria-current="page"' : ""}>${icon(item.icon, mobile ? 19 : 20)}<span>${escapeHtml(item.label)}</span></a></div>`;
  }).join("");
}

export function shell(user, path, flash = "", menu = []) {
  const isDemo = Boolean(user.is_demo) || String(user.id || "").startsWith("demo-");
  const demo = isDemo ? '<span class="demo-pill"><span></span>Demo data</span>' : "";
  const email = escapeHtml(String(user.email || "Account"));
  const tree = menuTree(menu);
  return `<div class="app-shell">
    <a class="sr-only" href="#main-content">Skip to main content</a>
    <aside class="sidebar"><div class="sidebar__brand">${brand()}</div>${demo ? `<div class="workspace-label">${demo}</div>` : ""}
      <nav class="primary-nav" aria-label="Primary navigation">${navigationItems(tree, path)}</nav>
      <div class="sidebar__account"><div class="avatar" aria-hidden="true">${escapeHtml(email.charAt(0).toUpperCase())}</div><div class="account-copy"><strong title="${email}">${email}</strong><span>${escapeHtml(user.role)}</span></div><button class="icon-button" data-action="logout" type="button" aria-label="Log out" title="Log out">${icon("logout")}</button></div>
    </aside>
    <header class="mobile-header">${brand(true)}<div class="mobile-header__actions">${isDemo ? '<span class="demo-pill"><span></span>Demo</span>' : ""}<button class="icon-button" data-action="logout" type="button" aria-label="Log out">${icon("logout")}</button></div></header>
    <nav class="mobile-nav" aria-label="Mobile navigation" style="--mobile-nav-count:${Math.max(1, tree.length)}">${navigationItems(tree, path, true)}</nav>
    <main class="app-main" id="main-content">${flash ? `<div class="app-toast" role="status" data-transient data-timeout="4500"><span aria-hidden="true">✓</span><span>${escapeHtml(flash)}</span><button type="button" data-action="dismiss-notice" aria-label="Dismiss notification">×</button></div>` : ""}<div id="route-outlet"></div></main>
  </div>`;
}
