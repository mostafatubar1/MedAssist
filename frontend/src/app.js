import { ApiError, api, authStorage, demoStorage, AUTH_TOKEN_STORAGE_KEY } from "../api/client.js";
import { mountPublicHome } from "../components/public-home.js";
import { shell } from "../components/shell.js";
import { mountForgotPassword, mountLogin, mountSignup, mountVerifyEmail } from "../auth/pages.js";
import { BODY_MAP_CONTEXT_KEY, DEMO_DATA_ENABLED } from "../config.js";
import { mountPatientChat } from "../rag_core/page.js";
import { mountBodyMap } from "../body_map/page.js";
import { mountSettings, mountSecurity } from "../security/page.js";
import { mountThreads } from "../patient_memory/page.js";
import { mountDashboard } from "../dashboard/page.js";
import { mountEvaluation } from "../eval/page.js";
import { mountForum } from "../forum/page.js";
import { allowedMenuPaths, isPathAllowed, menuForUser, menuHome } from "../components/navigation.js";
import { installKeyboardHelpers, noticeController } from "../components/ui.js";

const ROUTES = {
  "/patient/chat": ["patient", mountPatientChat], "/patient/body-map": ["patient", mountBodyMap], "/patient/consent": ["patient", mountSettings], "/patient/forum": ["patient", mountForum],
  "/doctor/questions": ["doctor", mountPatientChat], "/doctor/chat": ["doctor", mountThreads], "/doctor/dashboard": ["doctor", mountDashboard], "/doctor/forum": ["doctor", mountForum],
  "/admin/security": ["admin", mountSecurity], "/admin/dashboard": ["admin", mountDashboard], "/admin/evaluation": ["admin", mountEvaluation], "/admin/forum": ["admin", mountForum],
};

export async function startApp(root) {
  let user = null;
  let sessionNotice = "";
  let cleanup = null;
  let navigationState = history.state || {};
  const notices = noticeController(root);
  installKeyboardHelpers(root);
  let renderVersion = 0;
  let restoreController = null;
  let liveSessionBlocked = false;
  const isDemoUser = (account) => Boolean(account && (account.is_demo === true || String(account.id || "").startsWith("demo-")));
  const safeRemoveSessionData = (key) => { try { globalThis.sessionStorage.removeItem(key); } catch { /* storage may be disabled */ } };

  function applyInterfacePreferences(account) {
    let compact = false;
    if (account) {
      try {
        const saved = JSON.parse(localStorage.getItem(`medassist:preferences:${account.id}`) || "{}");
        compact = saved.compactLayout === true;
      } catch {
        compact = false;
      }
    }
    document.documentElement.classList.toggle("compact-data", compact);
  }
  function setUser(nextUser) {
    user = nextUser;
    if (nextUser) { liveSessionBlocked = false; sessionNotice = ""; }
    if (isDemoUser(nextUser)) demoStorage.setUser(nextUser);
    applyInterfacePreferences(nextUser);
  }
  function navigate(path, options = {}) {
    navigationState = options.state || {};
    history[options.replace ? "replaceState" : "pushState"](navigationState, "", path);
    render();
  }
  function finishPage(title) {
    document.title = title;
    requestAnimationFrame(() => {
      const heading = root.querySelector("h1");
      if (!heading) return;
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    });
  }
  const endSession = (notice = "Your session has ended. Sign in again to continue.") => {
    restoreController?.abort();
    if (isDemoUser(user)) demoStorage.clearUser();
    authStorage.clearToken();
    safeRemoveSessionData(BODY_MAP_CONTEXT_KEY);
    setUser(null);
    liveSessionBlocked = false;
    sessionNotice = notice;
    window.dispatchEvent(new Event("medassist:session-ended"));
    navigate("/login", { replace: true });
  };
  const context = Object.freeze({ get user() { return user; }, get isDemo() { return isDemoUser(user); }, get sessionNotice() { return sessionNotice; }, get navigationState() { return navigationState; }, session: Object.freeze({ end: endSession }), setUser, navigate });
  const roleMenu = (account) => menuForUser(account, ROUTES, { demo: isDemoUser(account) });
  const landingPath = (account) => menuHome(roleMenu(account), account.role);

  async function render() {
    const currentRender = ++renderVersion;
    cleanup?.(); cleanup = null;
    const path = location.pathname.replace(/\/$/, "") || "/";
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if ((path === "/login" || path === "/signup") && user) { navigate(landingPath(user), { replace: true }); return; }
    if (path === "/") {
      if (user) { navigate(landingPath(user), { replace: true }); return; }
      cleanup = mountPublicHome(root);
      finishPage("MedAssist");
      return;
    }
    if (path === "/login") { mountLogin(root, context); finishPage("Sign in · MedAssist"); return; }
    if (path === "/signup") { mountSignup(root, context); finishPage("Create account · MedAssist"); return; }
    if (path === "/forgot-password") { mountForgotPassword(root); finishPage("Reset password · MedAssist"); return; }
    if (path === "/verify-email") { mountVerifyEmail(root); finishPage("Verify email · MedAssist"); return; }
    const route = ROUTES[path];
    if (!route) { navigate(user ? landingPath(user) : "/", { replace: true }); return; }
    if (!user) { navigate("/login", { replace: true, state: { from: `${path}${location.search}`, message: "Sign in to continue." } }); return; }
    const menu = roleMenu(user);
    if (user.role !== route[0]) { navigate(menuHome(menu, user.role), { replace: true, state: { flash: "That workspace is not available for your account role." } }); return; }
    if (currentRender !== renderVersion || liveSessionBlocked) return;
    const flash = navigationState?.flash || "";
    root.innerHTML = shell(user, path, flash, menu);
    const outlet = root.querySelector("#route-outlet");
    const result = route[1](outlet, context);
    cleanup = typeof result === "function" ? result : null;
    finishPage(`${outlet.querySelector("h1")?.textContent || "Workspace"} · MedAssist`);
  }

  root.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-link]");
    if (link && link.origin === location.origin && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const target = `${link.pathname}${link.search}${link.hash}`;
      const accountPages = ["/login", "/signup"];
      const fromLanding = location.pathname === "/" && accountPages.includes(link.pathname);
      const toLanding = accountPages.includes(location.pathname) && link.pathname === "/";
      if ((fromLanding || toLanding) && document.startViewTransition
          && window.matchMedia("(min-width: 900px) and (prefers-reduced-motion: no-preference)").matches) {
        document.startViewTransition(() => navigate(target));
      } else {
        navigate(target);
      }
      return;
    }
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "logout") {
      endSession("You have been signed out.");
    }
    if (action === "dismiss-notice") notices.dismiss(event.target.closest("[data-transient]"));
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== AUTH_TOKEN_STORAGE_KEY) return;
    authStorage.invalidateSession();
    if (isDemoUser(user)) return;
    if (!user && !restoreController) return;
    restoreController?.abort();
    liveSessionBlocked = true;
    safeRemoveSessionData(BODY_MAP_CONTEXT_KEY);
    setUser(null);
    sessionNotice = "Your session changed in another tab. Sign in again to continue.";
    liveSessionBlocked = false;
    navigate("/login", { replace: true });
  });
  window.addEventListener("popstate", (event) => { navigationState = event.state || {}; render(); });
  window.addEventListener("medassist:session-expired", () => {
    if (isDemoUser(user)) return;
    endSession("Your session expired. Sign in again to continue.");
  });

  root.innerHTML = '<main class="route-loading" aria-busy="true"><span class="spinner"></span><span>Opening MedAssist…</span></main>';
  const token = authStorage.getToken();
  const demoUser = DEMO_DATA_ENABLED ? demoStorage.getUser() : null;
  if (demoUser) {
    authStorage.invalidateSession();
    setUser(demoUser);
  } else if (token) {
    restoreController = new AbortController();
    try {
      const identity = await api.me({ signal: restoreController.signal });
      if (restoreController.signal.aborted || authStorage.getToken() !== token || liveSessionBlocked) return;
      setUser(identity);
    }
    catch (error) {
      if (restoreController.signal.aborted) return;
      if (authStorage.getToken() !== token) {
        sessionNotice = "Your session changed in another tab. Sign in again to continue.";
        setUser(null);
      } else {
        if (error instanceof ApiError && error.kind === "authentication") authStorage.clearToken();
        sessionNotice = error instanceof ApiError ? error.message : "We could not restore your session. Check the service connection and sign in again.";
      }
    }
  }
  render();
}
