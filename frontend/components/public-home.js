import { DEMO_DATA_ENABLED } from "../config.js";

let publicFigurePlaying = true;

export function mountPublicHome(root) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let viewer = null;
  let disposed = false;
  let starting = false;
  let playing = publicFigurePlaying;
  try { playing = sessionStorage.getItem("medassist:public-figure-paused") !== "true"; } catch { /* Retain the in-memory choice. */ }

  root.innerHTML = `<main class="public-home" id="main-content">
    <a class="public-home__skip" href="#public-actions">Skip to account actions</a>
    <div class="public-home__frame">
      <div class="public-home__masthead"><span>MEDASSIST</span></div>
      ${DEMO_DATA_ENABLED ? '<div class="public-home__demo"><i></i>Demo data enabled</div>' : ""}
      <div class="public-home__figure" aria-hidden="true"><img class="public-home__poster" src="/anatomy/poster.webp" alt="" fetchpriority="high"><div class="public-home__viewer" data-public-anatomy></div><div class="public-home__light"></div></div>
      <section class="public-home__content" aria-labelledby="public-title">
        <h1 id="public-title">Understand<br>more.</h1>
        <p class="public-home__purpose">Explore health education with context, built for patients and care teams.</p>
        <p class="public-home__safety">For education only. Not a diagnosis or emergency service. In an emergency, contact local emergency services.</p>
        <nav class="public-home__actions" id="public-actions" tabindex="-1" aria-label="Account actions"><a class="public-home__create" href="/signup" data-link>Create account <span aria-hidden="true">↗</span></a><a class="public-home__signin" href="/login" data-link>Sign in</a></nav>
      </section>
      <button class="public-home__motion" type="button" data-motion aria-pressed="false" aria-label="Pause figure motion"><span aria-hidden="true">Ⅱ</span><span data-motion-label>Pause</span></button>
    </div>
  </main>`;

  const stage = root.querySelector(".public-home");
  stage.classList.toggle("public-home--reduced", reduceMotion.matches);
  const motionButton = root.querySelector("[data-motion]");
  const setPlaying = (next) => {
    playing = Boolean(next);
    publicFigurePlaying = playing;
    try { sessionStorage.setItem("medassist:public-figure-paused", String(!playing)); } catch { /* Storage can be unavailable. */ }
    motionButton.setAttribute("aria-pressed", String(!playing));
    motionButton.setAttribute("aria-label", playing ? "Pause figure motion" : "Play figure motion");
    motionButton.querySelector("[data-motion-label]").textContent = playing ? "Pause" : "Play";
    motionButton.querySelector("[aria-hidden]").textContent = playing ? "Ⅱ" : "▶";
    onVisibility();
  };
  const toggleMotion = () => setPlaying(!playing);
  const onMotionPreference = () => {
    stage.classList.toggle("public-home--reduced", reduceMotion.matches);
    onVisibility();
    if (!reduceMotion.matches) startViewer();
  };
  const onVisibility = () => viewer?.setPlaying(playing && !document.hidden && !reduceMotion.matches);
  setPlaying(playing);
  const showStill = () => {
    stage.classList.add("public-home--still");
    viewer?.dispose();
    viewer = null;
  };
  async function startViewer() {
    if (starting || disposed || reduceMotion.matches || !stage.isConnected) return;
    starting = true;
    try {
      const { mountAnatomy } = await import("./anatomy.js");
      if (disposed) return;
      viewer = mountAnatomy(root.querySelector("[data-public-anatomy]"), {
        mode: "landing",
        onUnavailable: showStill,
      });
      onVisibility();
    } catch {
      if (!disposed) showStill();
    }
  }
  motionButton.addEventListener("click", toggleMotion);
  reduceMotion.addEventListener?.("change", onMotionPreference);
  document.addEventListener("visibilitychange", onVisibility);

  // The still is already visible before the viewer code or WebGL is requested.
  requestAnimationFrame(startViewer);

  return () => {
    disposed = true;
    motionButton.removeEventListener("click", toggleMotion);
    reduceMotion.removeEventListener?.("change", onMotionPreference);
    document.removeEventListener("visibilitychange", onVisibility);
    viewer?.dispose?.();
  };
}
