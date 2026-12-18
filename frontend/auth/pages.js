import { ApiError, api, authStorage, demoStorage, describeApiError } from "../api/client.js";
import { DEMO_DATA_ENABLED } from "../config.js";
import { brand, statusBanner } from "../components/ui.js";
import { icon } from "../components/icons.js";
import { roleHome } from "../utils/format.js";
import { bodyMapOnboardingPath } from "../body_map/storage.js";

let verificationAddress = "";

const resendLink = '<p class="auth-switch"><a href="/verify-email" data-link>Resend verification email</a></p>';

function signedInDestination(user, requested) {
  return bodyMapOnboardingPath(user) || (requested?.startsWith(`/${user.role}/`) ? requested : roleHome(user.role));
}

function authHomeLink() { return `<div class="auth-home-link">${brand()}</div>`; }

function demoIndicator() {
  return DEMO_DATA_ENABLED ? '<span class="demo-pill"><span></span>Demo data enabled</span>' : "";
}

function passwordField(id, autocomplete, confirm = false, requireEight = true) {
  const hint = confirm ? "Enter the same password again." : requireEight ? "Use at least 8 characters." : "Enter the password for your account.";
  const description = confirm || requireEight ? ` aria-describedby="${id}-description"` : "";
  return `<div class="field"><label for="${id}">${confirm ? "Confirm password" : "Password"} <span aria-hidden="true">*</span></label><div class="password-field"><input id="${id}" name="${id}" type="password" autocomplete="${autocomplete}"${description}${requireEight && !confirm ? " minlength=\"8\"" : ""} required><button type="button" data-action="toggle-password" aria-label="Show password">${icon("eye")}</button></div>${description ? `<p id="${id}-description" class="field__hint">${hint}</p>` : ""}</div>`;
}

export function mountLogin(container, context) {
  const message = context.sessionNotice || context.navigationState?.message || "";
  container.innerHTML = `<main class="auth-layout">${authHomeLink()}<section class="auth-panel" aria-labelledby="login-title"><div class="auth-card">${demoIndicator()}<div class="auth-card__heading"><h1 id="login-title">Sign in</h1></div><div id="auth-feedback">${message ? statusBanner({title:"Account update",body:message,transient:true}) : ""}</div><form class="auth-form" id="login-form"><div class="field"><label for="login-email">Email address <span aria-hidden="true">*</span></label><input id="login-email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" required></div>${passwordField("login-password", "current-password", false, false)}<div class="auth-form__utility"><a href="/forgot-password" data-link>Forgot password?</a></div><button class="button button--primary button--wide" type="submit">Sign in</button></form>${DEMO_DATA_ENABLED ? `<section class="demo-access" aria-label="Fictional demo workspaces"><div><button type="button" data-demo-role="patient">Patient</button><button type="button" data-demo-role="doctor">Doctor</button><button type="button" data-demo-role="admin">Admin</button></div></section>` : ""}<p class="auth-switch">New to MedAssist? <a href="/signup" data-link>Create an account</a></p></div></section></main>`;
  const form = container.querySelector("#login-form");
  const feedback = container.querySelector("#auth-feedback");
  bindPasswordToggle(container);
  container.querySelectorAll("[data-demo-role]").forEach((button) => button.addEventListener("click", () => startDemoSession(button.dataset.demoRole, `${button.dataset.demoRole}@demo.medassist.test`, context, "Welcome back.")));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true; button.innerHTML = '<span class="spinner spinner--button"></span> Signing in…';
    const email = form.querySelector("#login-email").value.trim();
    const password = form.querySelector("#login-password").value;
    try {
      const result = await api.login({ email, password });
      if (!form.isConnected) return;
      verificationAddress = "";
      demoStorage.clearUser();
      authStorage.setToken(result.access_token);
      context.setUser(result.user);
      const from = context.navigationState?.from;
      const destination = signedInDestination(result.user, from);
      context.navigate(destination, { replace: true, state: { flash: "Signed in successfully." } });
    } catch (error) {
      if (!form.isConnected) return;
      const unverified = error instanceof ApiError && error.status === 403 && error.message === "Verify your email before signing in.";
      verificationAddress = unverified ? email : "";
      feedback.innerHTML = statusBanner({ tone: "error", title: "Sign in failed", body: describeApiError(error) })
        + (unverified ? resendLink : "");
      button.disabled = false; button.textContent = "Sign in";
    }
  });
}

export function mountSignup(container, context) {
  const inviteToken = new URLSearchParams(globalThis.location?.search ?? "").get("invite");
  const action = inviteToken ? "Accept invitation" : "Create account";
  container.innerHTML = `<main class="auth-layout">${authHomeLink()}<section class="auth-panel" aria-labelledby="signup-title"><div class="auth-card">${demoIndicator()}<div class="auth-card__heading"><p class="eyebrow">Create account</p><h1 id="signup-title">Create your account</h1><p>${inviteToken ? "Use the email address that received your invitation." : "Choose your account type and enter your details."}</p></div><div id="auth-feedback"></div><form class="auth-form" id="signup-form">${inviteToken ? "" : `<fieldset class="role-choice"><legend>Account type</legend><label class="is-selected"><input type="radio" name="role" value="patient" checked><span><strong>Patient</strong><small>Questions and sharing</small></span></label><label><input type="radio" name="role" value="doctor"><span><strong>Doctor</strong><small>Clinical workspace</small></span></label></fieldset>`}<div class="field"><label for="signup-email">Email address <span aria-hidden="true">*</span></label><input id="signup-email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" required></div>${passwordField("signup-password", "new-password")}${passwordField("signup-confirm", "new-password", true)}<button class="button button--primary button--wide" type="submit">${inviteToken ? "Accept invitation" : "Create account"}</button></form><p class="auth-switch">Already registered? <a href="/login" data-link>Sign in</a> · <a href="/verify-email" data-link>Resend verification email</a></p></div></section></main>`;
  const form = container.querySelector("#signup-form");
  const feedback = container.querySelector("#auth-feedback");
  bindPasswordToggle(container);
  function showRegistrationClosed() {
    feedback.innerHTML = statusBanner({ title: "Registration closed", body: "New patient and doctor registrations are paused. Existing accounts can still sign in." });
    form.remove();
  }

  if (!inviteToken && !DEMO_DATA_ENABLED) {
    api.getRegistrationStatus().then(({ registration_open }) => {
      if (form.isConnected && !registration_open) showRegistrationClosed();
    }).catch(() => { /* Signup still reports the service error if attempted. */ });
  }
  form.querySelectorAll('input[name="role"]').forEach((input) => input.addEventListener("change", () => form.querySelectorAll(".role-choice label").forEach((label) => label.classList.toggle("is-selected", label.contains(input)))));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = form.querySelector("#signup-email").value.trim();
    const password = form.querySelector("#signup-password").value;
    const confirm = form.querySelector("#signup-confirm").value;
    if (password.length < 8 || password !== confirm) {
      feedback.innerHTML = statusBanner({ tone: "error", title: "Check your details", body: password.length < 8 ? "Use at least 8 characters for your password." : "The passwords do not match." });
      return;
    }
    const role = inviteToken ? "patient" : form.querySelector('input[name="role"]:checked')?.value;
    if (!inviteToken && role !== "patient" && role !== "doctor") {
      feedback.innerHTML = statusBanner({ tone: "error", title: "Choose an account type", body: "Select Patient or Doctor." });
      return;
    }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true; button.innerHTML = `<span class="spinner spinner--button"></span> ${inviteToken ? "Accepting invitation…" : "Creating account…"}`;
    if (DEMO_DATA_ENABLED) {
      if (inviteToken) {
        feedback.innerHTML = statusBanner({ tone: "error", title: "Invitation unavailable in demo", body: "Invitation links work with the live account service." });
        button.disabled = false; button.textContent = "Accept invitation";
        return;
      }
      startDemoSession(role, email, context, "Fictional workspace opened for this session.");
      return;
    }
    try {
      const result = await api.signup({ email, password, role, ...(inviteToken ? { invite_token: inviteToken } : {}) });
      if (!form.isConnected) return;
      if (result?.status === "verification_required") {
        verificationAddress = email;
        const heading = container.querySelector("#signup-title");
        heading.textContent = "Check your email";
        heading.nextElementSibling.textContent = "Open the verification link we sent before signing in.";
        form.remove();
        heading.focus({ preventScroll: true });
        return;
      }
      verificationAddress = "";
      demoStorage.clearUser();
      authStorage.setToken(result.access_token); context.setUser(result.user);
      context.navigate(signedInDestination(result.user), { replace: true, state: { flash: "Account created successfully. Your workspace is ready." } });
    } catch (error) {
      if (!form.isConnected) return;
      if (!inviteToken && error instanceof ApiError && error.status === 403 && error.message === "New account registration is closed.") {
        showRegistrationClosed();
        return;
      }
      feedback.innerHTML = statusBanner({ tone: "error", title: "Account could not be created", body: describeApiError(error) });
      button.disabled = false; button.textContent = action;
    }
  });
}

function startDemoSession(role, email, context, flash) {
  const demoUser = { id: `demo-${role}`, email, role, is_demo: true, created_at: new Date().toISOString() };
  authStorage.clearToken();
  demoStorage.setUser(demoUser);
  context.setUser(demoUser);
  context.navigate(signedInDestination(demoUser), { replace: true, state: { flash } });
}

export function mountForgotPassword(container) {
  const token = new URLSearchParams(globalThis.location?.search ?? "").get("token");
  container.innerHTML = `<main class="auth-layout">${authHomeLink()}<section class="auth-panel" aria-labelledby="reset-title"><div class="auth-card">${demoIndicator()}<div class="auth-card__heading"><p class="eyebrow">Account recovery</p><h1 id="reset-title">${token ? "Choose a new password" : "Reset your password"}</h1><p>${token ? "Set a new password for your account." : "Enter the email address associated with your MedAssist account."}</p></div><div id="auth-feedback"></div><form class="auth-form" id="reset-form">${token ? `${passwordField("reset-password", "new-password")}${passwordField("reset-confirm", "new-password", true)}` : `<div class="field"><label for="reset-email">Email address <span aria-hidden="true">*</span></label><input id="reset-email" type="email" inputmode="email" autocomplete="email" required placeholder="you@example.com"></div>`}<button class="button button--primary button--wide" type="submit">${token ? "Save new password" : "Send reset link"}</button></form><p class="auth-switch"><a href="/login" data-link>Return to sign in</a></p></div></section></main>`;
  const form = container.querySelector("#reset-form");
  const feedback = container.querySelector("#auth-feedback");
  bindPasswordToggle(container);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      if (token) {
        const password = form.querySelector("#reset-password").value;
        if (password.length < 8 || password !== form.querySelector("#reset-confirm").value) {
          throw new Error(password.length < 8 ? "Use at least 8 characters for your password." : "The passwords do not match.");
        }
        await api.confirmPasswordReset({ token, new_password: password });
        feedback.innerHTML = statusBanner({ title: "Password updated", body: "Your password has been changed. Sign in with your new password." });
        form.remove();
        globalThis.history?.replaceState?.({}, "", "/forgot-password");
      } else {
        await api.requestPasswordReset({ email: form.querySelector("#reset-email").value.trim() });
        feedback.innerHTML = statusBanner({ title: "Check your email", body: "If an account matches that address, a password reset link will arrive shortly." });
        form.remove();
      }
    } catch (error) {
      if (!form.isConnected) return;
      feedback.innerHTML = statusBanner({ tone: "error", title: "Password reset failed", body: error instanceof Error ? error.message : describeApiError(error) });
      button.disabled = false;
    }
  });
}

export function mountVerifyEmail(container) {
  const params = new URLSearchParams(globalThis.location?.search ?? "");
  const token = params.get("token");
  container.innerHTML = `<main class="auth-layout">${authHomeLink()}<section class="auth-panel" aria-labelledby="verify-title"><div class="auth-card">${demoIndicator()}<div class="auth-card__heading"><p class="eyebrow">Email verification</p><h1 id="verify-title">Verify your email address</h1><p>${token ? "Confirm the address used to create your account." : "Verification helps protect your account."}</p></div><div id="verify-feedback"></div>${token ? "" : `<form class="auth-form" id="resend-form"><div class="field"><label for="verify-email">Email address <span aria-hidden="true">*</span></label><input id="verify-email" type="email" inputmode="email" autocomplete="email" required placeholder="you@example.com"></div><button class="button button--secondary button--wide" type="submit">Resend verification email</button></form>`}<p class="auth-switch"><a href="/login" data-link>Return to sign in</a></p></div></section></main>`;
  const feedback = container.querySelector("#verify-feedback");
  const resendForm = container.querySelector("#resend-form");
  if (resendForm) resendForm.elements[0].value = verificationAddress;
  if (token) {
    api.verifyEmail({ token }).then(() => {
      if (!feedback.isConnected) return;
      verificationAddress = "";
      feedback.innerHTML = statusBanner({ title: "Email verified", body: "Your account is ready. You can now sign in." });
      globalThis.history?.replaceState?.({}, "", "/verify-email");
    }).catch((error) => {
      if (!feedback.isConnected) return;
      feedback.innerHTML = statusBanner({ tone: "error", title: "Verification failed", body: describeApiError(error) }) + resendLink;
    });
  }
  resendForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await api.resendVerification({ email: form.querySelector("#verify-email").value.trim() });
      feedback.innerHTML = statusBanner({ title: "Request received", body: "If that account needs verification, an email will arrive shortly." });
    } catch (error) {
      feedback.innerHTML = statusBanner({ tone: "error", title: "Request failed", body: describeApiError(error) });
      button.disabled = false;
    }
  });
}

function bindPasswordToggle(container) {
  container.querySelectorAll('[data-action="toggle-password"]').forEach((button) => button.addEventListener("click", () => {
    const input = button.parentElement.querySelector("input");
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    button.innerHTML = icon(showing ? "eye" : "eyeOff");
    button.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  }));
}
