const STYLE_ID = "medassist-anatomy-style";
const MODEL_URL = "/anatomy/body.glb";
const POSTER_URL = "/anatomy/poster.webp";

function styles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .anatomy-viewer{position:relative;isolation:isolate;width:100%;height:100%;min-width:0;min-height:300px;overflow:hidden;border:1px solid rgba(125,185,177,.17);border-radius:20px;background:radial-gradient(ellipse at 52% 42%,#182321 0,#111719 43%,#0b0e10 100%);color:#f3f1e8;touch-action:pan-y}
    .anatomy-viewer__poster,.anatomy-viewer__canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
    .anatomy-viewer__poster{opacity:.75;pointer-events:none;transition:opacity .2s ease}
    .anatomy-viewer.is-ready .anatomy-viewer__poster{opacity:0}
    .anatomy-viewer__canvas{display:block;outline:0;cursor:grab;touch-action:none}
    .anatomy-viewer__canvas:active{cursor:grabbing}
    .anatomy-viewer__controls{position:absolute;z-index:2;top:12px;left:12px;right:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;pointer-events:none}
    .anatomy-viewer__control-group{display:flex;gap:6px;pointer-events:auto}
    .anatomy-viewer__controls button{min-height:36px;padding:0 11px;border:1px solid rgba(216,231,222,.18);border-radius:999px;background:rgba(13,19,19,.76);color:#e9eee8;font:600 12px/1 system-ui,sans-serif;backdrop-filter:blur(12px);cursor:pointer}
    .anatomy-viewer__controls button:hover,.anatomy-viewer__controls button[aria-pressed=true]{border-color:#66c6b5;color:#a8eee0}
    .anatomy-viewer__controls button:focus-visible{outline:2px solid #7ce0cf;outline-offset:2px}
    .anatomy-viewer__status{position:absolute;z-index:2;left:14px;bottom:12px;max-width:calc(100% - 28px);padding:6px 10px;border:1px solid rgba(216,231,222,.12);border-radius:999px;background:rgba(13,19,19,.72);color:#c3d1cc;font:500 11px/1.3 system-ui,sans-serif;pointer-events:none}
    .anatomy-viewer__fallback{position:absolute;z-index:3;inset:auto 12px 12px;padding:10px 12px;border:1px solid rgba(216,231,222,.2);border-radius:12px;background:#12191a;color:#e8ece7;font:13px/1.45 system-ui,sans-serif}
    .anatomy-viewer__fallback[hidden]{display:none}
    .anatomy-viewer--landing{height:100%;min-height:0;border:0;border-radius:0;background:transparent;overflow:visible}
    .anatomy-viewer--landing .anatomy-viewer__poster{opacity:.92}
    .anatomy-viewer--landing.is-ready .anatomy-viewer__poster{opacity:0}
    .anatomy-viewer--landing .anatomy-viewer__controls{top:auto;bottom:10px;left:auto;right:4px}
    .anatomy-viewer--landing .anatomy-viewer__control-group:first-child{display:none}
    .anatomy-viewer--landing .anatomy-viewer__status{display:none}
    @media(prefers-reduced-motion:reduce){.anatomy-viewer__poster{transition:none}}
    @media(max-width:600px){.anatomy-viewer{min-height:280px;border-radius:16px}.anatomy-viewer__controls{top:8px;left:8px;right:8px}.anatomy-viewer__control-group{gap:4px}.anatomy-viewer__controls button{min-height:34px;padding:0 9px;font-size:11px}}
  `;
  document.head.append(style);
}

class PointerTap {
  active = new Map();
  blocked = false;
  down(id, x, y) { if (!this.active.size) this.blocked = false; this.active.set(id, { x, y }); if (this.active.size > 1) this.blocked = true; }
  move(id, x, y) { const start = this.active.get(id); if (start && Math.hypot(x - start.x, y - start.y) > 7) this.blocked = true; }
  up(id, x, y) { this.move(id, x, y); const tap = this.active.has(id) && this.active.size === 1 && !this.blocked; this.active.delete(id); return tap; }
  cancel(id) { this.active.delete(id); this.blocked = true; }
}

function regionTag(groupName, point, normal) {
  const name = groupName.toLowerCase();
  const side = point.x < 0 ? "right" : "left";
  const front = normal.z > .22;
  const back = normal.z < -.22;
  if (name.includes("deltoid")) return { id: `${side}-shoulder` };
  if (name.includes("head")) return { drill: "head" };
  if (name.includes("arm")) {
    if (point.y < .77) return { drill: `${side}-hand` };
    if (point.y < .86) return { id: `${side}-elbow` };
    if (point.y < 1.02) return { id: `${side}-forearm-${front ? "front" : "back"}` };
    if (point.y > 1.29) return { id: `${side}-shoulder` };
    return { id: `${side}-upper-arm-${front ? "front" : "back"}` };
  }
  if (name.includes("leg") || name.includes("pelvis") || name.includes("gluteus") || name.includes("gastrocnemius") || name.includes("soleus") || name.includes("vastus") || name.includes("rectus femoris")) {
    if (point.y < .12) return { drill: `${side}-foot` };
    if (point.y < .25) return { id: `${side}-ankle` };
    if (point.y < .43) return { id: front ? `${side}-shin` : `${side}-calf` };
    if (point.y < .52) return { id: `${side}-knee` };
    if (point.y > .72 && back) return { id: `${side}-buttock` };
    if (point.y > .72 && front) return { id: `abs-lower-${side}` };
    return { id: `${side}-upper-thigh-${front ? "front" : "back"}` };
  }
  if (name.includes("torso") || name.includes("pectoral") || name.includes("trapezius") || name.includes("deltoid") || name.includes("sternocleidomastoid")) {
    if (point.y > 1.25 && front) return { id: `chest-upper-${side}` };
    if (point.y > 1.06 && front) return { id: `abs-upper-${side}` };
    if (point.y < .92 && front) return { id: `abs-lower-${side}` };
    if (back && point.y > 1.38) return { id: `traps-upper-${side}` };
    if (back && point.y > 1.13) return { id: `traps-mid-${side}` };
    if (back && point.y > .94) return { id: `lower-back-erectors-${side}` };
    return { drill: "torso" };
  }
  return null;
}

function splitPickableMesh(mesh, groupName, THREE) {
  const geometry = mesh.geometry;
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const positions = source.getAttribute("position");
  const normals = source.getAttribute("normal");
  if (!positions || !normals) return;
  const buckets = new Map();
  mesh.updateWorldMatrix(true, false);
  for (let offset = 0; offset < positions.count; offset += 3) {
    const center = new THREE.Vector3();
    const normal = new THREE.Vector3();
    for (let corner = 0; corner < 3; corner += 1) {
      const index = offset + corner;
      center.add(new THREE.Vector3().fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld));
      normal.add(new THREE.Vector3().fromBufferAttribute(normals, index).transformDirection(mesh.matrixWorld));
    }
    center.multiplyScalar(1 / 3);
    normal.normalize();
    const tag = regionTag(groupName, center, normal);
    if (!tag) continue;
    const key = tag.id || `drill:${tag.drill}`;
    if (!buckets.has(key)) buckets.set(key, { tag, attributes: new Map(Object.keys(source.attributes).map((name) => [name, []])) });
    const bucket = buckets.get(key);
    for (const [name, values] of bucket.attributes) {
      const attribute = source.getAttribute(name);
      for (let corner = 0; corner < 3; corner += 1) {
        const index = offset + corner;
        for (let component = 0; component < attribute.itemSize; component += 1) values.push(attribute.array[index * attribute.itemSize + component]);
      }
    }
  }
  for (const [key, bucket] of buckets) {
    const patchGeometry = new THREE.BufferGeometry();
    for (const [name, values] of bucket.attributes) {
      const sourceAttribute = source.getAttribute(name);
      const array = sourceAttribute.array instanceof Float32Array ? new Float32Array(values) : new sourceAttribute.array.constructor(values);
      patchGeometry.setAttribute(name, new THREE.BufferAttribute(array, sourceAttribute.itemSize, sourceAttribute.normalized));
    }
    patchGeometry.computeBoundingSphere();
    const material = mesh.material.clone();
    const patch = new THREE.Mesh(patchGeometry, material);
    patch.name = `region-patch-${key}`;
    patch.userData.pickTag = bucket.tag;
    patch.userData.baseColor = material.color.clone();
    mesh.add(patch);
  }
  mesh.geometry = new THREE.BufferGeometry();
  source.dispose();
  if (geometry !== source) geometry.dispose();
}

/** Lazily mount the local BodyParts3D viewer. */
export function mountAnatomy(host, { mode = "map", onPick = () => {}, onUnavailable = () => {} } = {}) {
  styles();
  const landing = mode === "landing";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  host.innerHTML = `<section class="anatomy-viewer${landing ? " anatomy-viewer--landing" : ""}" aria-label="${landing ? "Anatomical illustration" : "Interactive 3D body map"}">
    <img class="anatomy-viewer__poster" src="${POSTER_URL}" alt="" aria-hidden="true" fetchpriority="high">
    <canvas class="anatomy-viewer__canvas" aria-hidden="true" tabindex="-1"></canvas>
    <div class="anatomy-viewer__controls">
      <div class="anatomy-viewer__control-group" aria-label="Anatomy view">
        <button type="button" data-view="front" aria-label="Front view">Front</button><button type="button" data-view="back" aria-label="Back view">Back</button><button type="button" data-view="reset" aria-label="Reset view">Reset</button>
      </div>
      <div class="anatomy-viewer__control-group">${landing ? "" : `<button type="button" data-action="explode" aria-pressed="false">Explode layers</button>`}</div>
    </div>
    <div class="anatomy-viewer__status" aria-live="polite">${landing ? "Anatomy" : "Drag to turn · Tap an area"}</div>
    <div class="anatomy-viewer__fallback" role="status" hidden>3D view unavailable. Use the 2D map.</div>
  </section>`;
  const shell = host.querySelector(".anatomy-viewer");
  const canvas = host.querySelector("canvas");
  const fallback = host.querySelector(".anatomy-viewer__fallback");
  const status = host.querySelector(".anatomy-viewer__status");
  let disposed = false, playing = landing && !reducedMotion, exploded = false, frame = 0, visible = true;
  let renderer, controls, scene, camera, anatomyRoot, markerRoot, THREE;
  let activeId = null, selectedIds = [], hoveredKey = null;
  let assemblyTime = 0, lastFrameTime = 0, assemblyParts = [];
  const abortController = new AbortController();
  const pointerTap = new PointerTap();
  const cleanup = [];
  const observer = new ResizeObserver(() => resize());
  observer.observe(shell);
  const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) invalidate(); else if (frame) { cancelAnimationFrame(frame); frame = 0; } });
  intersection.observe(shell);
  const pageVisibility = () => { lastFrameTime = 0; if (document.hidden && frame) { cancelAnimationFrame(frame); frame = 0; } else invalidate(); };
  document.addEventListener("visibilitychange", pageVisibility);
  cleanup.push(() => document.removeEventListener("visibilitychange", pageVisibility));

  const invalidate = () => {
    if (disposed || !renderer || !visible || document.hidden || frame) return;
    frame = requestAnimationFrame((now) => {
      frame = 0;
      if (disposed || !renderer || !visible || document.hidden) return;
      if (playing && landing && anatomyRoot) {
        const delta = lastFrameTime ? (now - lastFrameTime) / 1000 : 0;
        lastFrameTime = now; assemblyTime += delta;
        const cycle = assemblyTime % 24;
        const ease = (value) => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };
        const amount = cycle < 5 ? 1 - ease(cycle / 5) : cycle < 15 ? 0 : cycle < 20 ? ease((cycle - 15) / 5) : 1;
        for (const part of assemblyParts) {
          const name = part.userData.assetName.toLowerCase();
          part.position.copy(part.userData.basePosition);
          if (name.startsWith("skin-group-")) {
            if (name.endsWith("head")) part.position.y += .105 * amount;
            if (name.endsWith("pelvis")) part.position.y -= .055 * amount;
            if (name.endsWith("left-arm")) part.position.x += .15 * amount;
            if (name.endsWith("right-arm")) part.position.x -= .15 * amount;
            if (name.endsWith("left-leg")) { part.position.x += .075 * amount; part.position.y -= .045 * amount; }
            if (name.endsWith("right-leg")) { part.position.x -= .075 * amount; part.position.y -= .045 * amount; }
            part.traverse((patch) => {
              if (!patch.userData.pickTag || !patch.material) return;
              patch.material.transparent = amount > .01;
              patch.material.opacity = .98 - .75 * amount;
              patch.material.depthWrite = amount < .01;
            });
          } else if (name.startsWith("superficial-muscle-")) {
            part.visible = amount > .01;
            part.material.transparent = true; part.material.opacity = amount * .85; part.material.depthWrite = false;
            const side = name.includes("right") ? -1 : name.includes("left") ? 1 : 0;
            part.position.x += side * .055 * amount; part.position.z += .12 * amount;
          }
        }
        anatomyRoot.rotation.y += delta * .06;
      }
      controls?.update();
      renderer.render(scene, camera);
      if (playing && landing) invalidate();
    });
  };
  const resize = () => {
    if (!renderer || !camera) return;
    const width = Math.max(1, shell.clientWidth), height = Math.max(1, shell.clientHeight);
    renderer.setSize(width, height, false);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    invalidate();
  };
  const setView = (view) => {
    if (!camera || !controls) return;
    const target = new THREE.Vector3(0, .86, 0);
    const dist = view === "reset" ? 3.46 : camera.position.distanceTo(controls.target);
    controls.enabled = false;
    camera.position.set(0, .88, view === "back" ? -dist : dist);
    camera.up.set(0, 1, 0);
    controls.target.copy(target);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    controls.enabled = true;
    controls.update();
    anatomyRoot?.updateMatrixWorld(true);
    invalidate();
  };
  const applyExploded = (next) => {
    exploded = Boolean(next);
    shell.querySelector('[data-action="explode"]')?.setAttribute("aria-pressed", String(exploded));
    const button = shell.querySelector('[data-action="explode"]');
    if (button) button.textContent = exploded ? "Reassemble" : "Explode layers";
    if (anatomyRoot) {
      anatomyRoot.traverse((part) => {
        if (!part.userData.basePosition) return;
        const name = (part.userData.assetName || part.name).toLowerCase(), amount = exploded ? 1 : 0;
        part.position.copy(part.userData.basePosition);
        if (name.startsWith("skin-group-")) {
          part.traverse((patch) => {
            if (!patch.userData.pickTag || !patch.material) return;
            patch.material.transparent = exploded;
            patch.material.opacity = exploded ? .14 : .98;
            patch.material.depthWrite = !exploded;
            patch.material.color.set(exploded ? 0xd8cdbb : 0xe6dfd1);
          });
          if (name.endsWith("head")) part.position.y += .105 * amount;
          if (name.endsWith("pelvis")) part.position.y -= .055 * amount;
          if (name.endsWith("left-arm")) part.position.x += .15 * amount;
          if (name.endsWith("right-arm")) part.position.x -= .15 * amount;
          if (name.endsWith("left-leg")) { part.position.x += .075 * amount; part.position.y -= .045 * amount; }
          if (name.endsWith("right-leg")) { part.position.x -= .075 * amount; part.position.y -= .045 * amount; }
        } else if (part.isMesh && name.startsWith("superficial-muscle-")) {
          part.visible = exploded;
          part.material.color.set(exploded ? 0xb27468 : 0xe6dfd1);
          const side = name.includes("right") ? -1 : name.includes("left") ? 1 : 0;
          const anterior = name.includes("pectoralis") || name.includes("biceps") || name.includes("rectus femoris") || name.includes("vastus") || name.includes("gastrocnemius") || name.includes("sternocleidomastoid");
          part.position.x += side * .055 * amount;
          part.position.z += (anterior ? 1 : -1) * .12 * amount;
          if (!side && name.includes("trapezius")) part.position.y += .08 * amount;
        }
      });
    }
    updateHighlights();
    status.textContent = exploded ? "Layers separated" : "Drag to turn · Tap an area";
    invalidate();
  };
  const updateHighlights = () => {
    if (!anatomyRoot) return;
    anatomyRoot.traverse((patch) => {
      const tag = patch.userData.pickTag;
      if (!tag || !patch.material) return;
      patch.material.color.copy(patch.userData.baseColor);
      patch.material.emissive?.set(0x000000);
      patch.material.emissiveIntensity = 0;
      const key = tag.id || `drill:${tag.drill}`;
      if (tag.id && selectedIds.includes(tag.id)) {
        patch.material.color.set(tag.id === activeId ? 0x8ee9d8 : 0xd9b97c);
        patch.material.emissive?.set(tag.id === activeId ? 0x164d46 : 0x392e18);
        patch.material.emissiveIntensity = .36;
      }
      if (key === hoveredKey) {
        patch.material.color.set(0xa5e8dc);
        patch.material.emissive?.set(0x17574e);
        patch.material.emissiveIntensity = .55;
      }
    });
    invalidate();
  };
  const setSelection = (ids = [], nextActiveId = null) => {
    selectedIds = Array.isArray(ids) ? ids : [];
    activeId = nextActiveId || null;
    updateHighlights();
  };

  const buttonView = (event) => { const view = event.currentTarget.dataset.view; setView(view); };
  shell.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", buttonView));
  cleanup.push(() => shell.querySelectorAll("[data-view]").forEach((button) => button.removeEventListener("click", buttonView)));
  const action = (event) => {
    if (event.currentTarget.dataset.action === "explode") applyExploded(!exploded);
    else { playing = !playing; event.currentTarget.setAttribute("aria-pressed", String(playing)); event.currentTarget.textContent = playing ? "Pause" : "Play"; event.currentTarget.setAttribute("aria-label", playing ? "Pause anatomy rotation" : "Play anatomy rotation"); invalidate(); }
  };
  shell.querySelector("[data-action]")?.addEventListener("click", action);
  cleanup.push(() => shell.querySelector("[data-action]")?.removeEventListener("click", action));

  const hitAt = (clientX, clientY) => {
    if (!renderer || !camera || !anatomyRoot || exploded) return null;
    const rect = canvas.getBoundingClientRect();
    camera.updateMatrixWorld(true);
    anatomyRoot.updateMatrixWorld(true);
    const ndc = new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObject(anatomyRoot, true).find((hit) => {
      if (!hit.object.userData.pickTag) return false;
      for (let ancestor = hit.object; ancestor; ancestor = ancestor.parent) if (!ancestor.visible) return false;
      return true;
    }) || null;
  };
  const pointerDown = (e) => { pointerTap.down(e.pointerId, e.clientX, e.clientY); hoveredKey = null; updateHighlights(); };
  const pointerMove = (e) => {
    pointerTap.move(e.pointerId, e.clientX, e.clientY);
    if (pointerTap.active.size) return;
    const hit = hitAt(e.clientX, e.clientY);
    const tag = hit?.object.userData.pickTag;
    const nextKey = tag ? tag.id || `drill:${tag.drill}` : null;
    if (nextKey !== hoveredKey) { hoveredKey = nextKey; updateHighlights(); }
  };
  const pointerCancel = (e) => pointerTap.cancel(e.pointerId);
  const pointerUp = (e) => {
    const wasTap = pointerTap.up(e.pointerId, e.clientX, e.clientY);
    if (!wasTap || landing) return;
    const hit = hitAt(e.clientX, e.clientY);
    const pick = hit?.object.userData.pickTag;
    if (!pick) return;
    setSelection(pick.id ? [...new Set([...selectedIds, pick.id])] : selectedIds, pick.id || activeId);
    onPick(pick);
  };
  const pointerLeave = () => { if (!pointerTap.active.size && hoveredKey) { hoveredKey = null; updateHighlights(); } };
  canvas.addEventListener("pointerdown", pointerDown); canvas.addEventListener("pointermove", pointerMove); canvas.addEventListener("pointerup", pointerUp); canvas.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("pointerleave", pointerLeave);
  cleanup.push(() => { canvas.removeEventListener("pointerdown", pointerDown); canvas.removeEventListener("pointermove", pointerMove); canvas.removeEventListener("pointerup", pointerUp); canvas.removeEventListener("pointercancel", pointerCancel); canvas.removeEventListener("pointerleave", pointerLeave); });
  const contextLost = (event) => { event.preventDefault(); fallback.hidden = false; status.textContent = "2D body map available"; onUnavailable(new Error("The 3D anatomy graphics context was lost.")); };
  canvas.addEventListener("webglcontextlost", contextLost);
  cleanup.push(() => canvas.removeEventListener("webglcontextlost", contextLost));

  const load = async () => {
    try {
      const [THREE_MODULE, { OrbitControls }, { GLTFLoader }] = await Promise.all([import("three"), import("three/addons/controls/OrbitControls.js"), import("three/addons/loaders/GLTFLoader.js")]);
      THREE = THREE_MODULE;
      if (disposed) return;
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.25;
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(34, 1, .01, 20);
      camera.position.set(0, .88, 3.55);
      scene.add(new THREE.HemisphereLight(0xf4ead4, 0x182827, 1.25));
      const key = new THREE.DirectionalLight(0xffeed2, 2.2); key.position.set(-1.6, 2.4, 2.6); scene.add(key);
      const rim = new THREE.DirectionalLight(0x35c6b1, 3.0); rim.position.set(1.8, 1.2, -1.4); scene.add(rim);
      controls = new OrbitControls(camera, canvas); controls.target.set(0, .86, 0); controls.enableDamping = landing; controls.dampingFactor = .09; controls.minDistance = 1.7; controls.maxDistance = 5.2; controls.minPolarAngle = .12; controls.maxPolarAngle = Math.PI - .12; controls.enablePan = false;
      controls.addEventListener("change", invalidate);
      const response = await fetch(MODEL_URL, { cache: "force-cache", signal: abortController.signal });
      if (!response.ok) throw new Error("The local anatomy model could not be loaded.");
      const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), "/anatomy/");
      if (disposed) { gltf.scene.traverse((object) => { object.geometry?.dispose?.(); if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => material.dispose()); }); return; }
      anatomyRoot = gltf.scene; anatomyRoot.name = "BodyParts3D tagged surface"; scene.add(anatomyRoot);
      const originalMaterials = new Set();
      const assetMeshes = [];
      anatomyRoot.traverse((object) => { if (object.isMesh) assetMeshes.push(object); });
      assetMeshes.forEach((object) => {
        object.geometry.computeBoundingBox();
        object.geometry.computeBoundingSphere();
        object.userData.basePosition = object.position.clone();
        if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) originalMaterials.add(material);
        const nodeIndex = gltf.parser.associations.get(object)?.nodes;
        object.userData.assetName = Number.isInteger(nodeIndex) ? gltf.parser.json.nodes[nodeIndex]?.name || object.name : object.name;
        const name = object.userData.assetName.toLowerCase();
        if (name.startsWith("skin-group-")) object.material = new THREE.MeshStandardMaterial({ color: 0xe6dfd1, roughness: .58, metalness: .01, side: THREE.DoubleSide });
        else object.material = new THREE.MeshStandardMaterial({ color: 0xd8a59a, roughness: .72, metalness: 0, side: THREE.DoubleSide });
        object.castShadow = false; object.receiveShadow = false;
        if (name.startsWith("skin-group-")) splitPickableMesh(object, name, THREE);
      });
      originalMaterials.forEach((material) => material.dispose());
      if (landing) anatomyRoot.traverse((part) => { if (part.userData.basePosition && part.userData.assetName) assemblyParts.push(part); });
      shell.classList.add("is-ready");
      applyExploded(exploded);
      if (landing) assemblyParts.filter((part) => part.userData.assetName.toLowerCase().startsWith("superficial-muscle-")).forEach((part) => part.material.color.set(0xb27468));
      if (mode === "map") setSelection(selectedIds, activeId);
      resize(); invalidate();
    } catch (error) {
      if (disposed) return;
      fallback.hidden = false;
      status.textContent = "2D body map available";
      onUnavailable(error instanceof Error ? error : new Error("The 3D anatomy is unavailable."));
    }
  };
  load();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      abortController.abort(); observer.disconnect(); intersection.disconnect();
      cleanup.forEach((fn) => fn());
      controls?.removeEventListener("change", invalidate); controls?.dispose();
      if (anatomyRoot) anatomyRoot.traverse((object) => { object.geometry?.dispose?.(); if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => material.dispose()); });
      markerRoot?.traverse((object) => { object.geometry?.dispose?.(); if (object.material) object.material.dispose(); });
      renderer?.dispose(); renderer?.forceContextLoss();
      host.replaceChildren();
    },
    setView,
    setSelection,
    setExploded: applyExploded,
    setPlaying(next) { lastFrameTime = 0; playing = Boolean(next) && landing && !reducedMotion; const button = shell.querySelector('[data-action="play"]'); if (button) { button.setAttribute("aria-pressed", String(playing)); button.textContent = playing ? "Pause" : "Play"; button.setAttribute("aria-label", playing ? "Pause anatomy rotation" : "Play anatomy rotation"); } invalidate(); },
  };
}
