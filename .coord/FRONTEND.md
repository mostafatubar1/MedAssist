# MedAssist frontend overhaul

**15 December 2026.** [Implementation status and checks](BOARD.md) · [Route inventory](../docs/SRS.md#33-route-inventory) · [API contract](../shared/CONTRACTS.md)

Keep all 16 routes. Use the local app for current behavior, including live questions, history, feedback CRUD and consent where the Phase I SRS still describes placeholders. Keep Vite, handwritten HTML/CSS, vanilla ES modules, the existing icons and `body-muscles`. Leave API calls, schemas, backend, storage and role rules intact.

## What changes on screen

**Landing.** Open directly on a full-height ink-black stage. A pearl anatomical figure turns slowly under a narrow teal rim light. Set **MedAssist** large in the negative space beside the torso. Fade the wordmark in once, then settle it at a readable contrast. On phones put the wordmark above the figure and keep the actions clear of its feet. Replace the simulated chat, score, feature tiles and repeated links with one short purpose line naming patients, doctors and administrators, the education/diagnosis/emergency warning, then **Create account** and **Sign in**. All remain available from first paint.

One small Pause/Play control. Stop when hidden. Continuous rotation is the landing-only exception to SRS NFUR-13. Reduced motion uses a still, no automatic rotation, no smooth scrolling and transitions ≤1 ms.

**Inside.** Carry the same charcoal canvas, off-white type, teal focus and thin dividers through every route. Retain the current font stack. Replace hard-coded light surfaces as well as CSS variables, including native controls, SVGs, dialogs and loading states. Use one heading, direct action verbs and visible field labels. Cut repeated titles, subtitles, ornamental badges and nested cards. Reserve color for actions, safety and severity. Keep explicit demo and unavailable states.

| Surface | Layout and behavior to preserve |
|---|---|
| Auth and shell | Single-column forms, patient/doctor signup, honest reset and verification states. Retain hierarchical role navigation, identity, logout and compact mode. At ≤800 px use the mobile header and bottom navigation. Body map stays under Chatbot. |
| Patient | Map beside the active editor, stacked on phones. In chat, keep emergency and educational warnings before the composer, attached areas and one-use permission beside submission. Retain categories, 1,200-character limit, citations, abstention, history filters and feedback. Use aligned settings rows for account, preferences, consent and access history. Failed saves retain the old value. |
| Doctor | Search, filters, totals and sort above the queue. Open one read-only thread via `?patient=`. Preserve record preview, separate draft notes and urgency in demo only. |
| Admin | Independent service states, metadata-only queue and filterable audit rows. Keep demo users, analytics and settings, unavailable verification, evaluation comparison and **Not run** metrics. Queue rows become equivalent mobile entries at ≤620 px. |
| Community across roles | Topic list and reading pane, stacked on mobile. Preserve privacy guidance and session-only demo search, posts, replies, reports and moderation. Keep live unavailability explicit. |

## One body, two uses

1. **Use one local asset.** The [Human Atlas manifest](https://github.com/ashemag/human-atlas/blob/1c38bf35c254a891200d3cedecfd57abebe83d8d/public/models/atlas.json) identifies the [BodyParts3D 4.0](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) skin and superficial muscles. MedAssist repackages that subset as a 2.19 MB GLB and a matching still. The adult male reference is illustrative. See the [shipped credits](../frontend/public/anatomy/README.md) for the source, license and adaptations.
2. **Share one viewer.** Lazy-load only `three` and its bundled [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html), [OrbitControls](https://threejs.org/docs/pages/OrbitControls.html) and [Raycaster](https://threejs.org/docs/pages/Raycaster.html) on home and map. Home paints the still first. The map starts stationary, renders on change and offers Front, Back, Reset view and 2D. Keep the canvas mounted across form redraws. Use `src/app.js` route cleanup for both mounts, ignoring late loads and releasing listeners, frames and GPU resources.
3. **Pick the surface.** Atlas skin is one mesh (`FJ2810`). Divide it offline into named hit zones. A tap on the patient's left shoulder calls the existing `select("left-shoulder")` regardless of camera angle. Drag and pinch never select. Broad or uncertain hits open the current drill-down and shortcuts, including face, fingers, palms, soles and toes. Ignore unknown IDs. Keep SVG and keyboard selection available throughout, including failed loads or WebGL loss.
4. **Keep one report.** Both views reflect `reports` and `activeId` in [body_map/page.js](../frontend/body_map/page.js). Highlight selected zones and show their names. Preserve onboarding/skip, per-area pain type, numeric 1–10 severity with the yellow-to-dark-red scale, duration, edit/remove/clear, first-error focus and review. Attach patient-provided context through [existing storage](../frontend/body_map/storage.js). Never infer a diagnosis, urgency or treatment. Keep report delivery unavailable and demo preview clearly unsent.

## Reuse decisions

- [Human Atlas](https://github.com/ashemag/human-atlas) ships ~33 MB of custom compressed geometry. Skip the full bundle and React shell. Its [tap guard](https://github.com/ashemag/human-atlas/blob/main/app/pointer-tap.ts) can be adapted to JS with the [MIT notice](https://github.com/ashemag/human-atlas/blob/main/LICENSE). Its [exploded inventory](https://github.com/ashemag/human-atlas/blob/main/app/explosion-layout.ts) packs parts into rows, losing the body silhouette.
- [Anatomy Explorer](https://github.com/ArianArsenal/anatomy-explorer) offers seven layer GLBs under [CC BY-SA 4.0](https://github.com/ArianArsenal/anatomy-explorer/blob/main/CREDITS.md). [Upstream credits](https://github.com/Z-Anatomy/Models-of-human-anatomy#attributions) also flag some noncommercial material. Its [radial separation](https://github.com/ArianArsenal/anatomy-explorer/blob/main/src/app.js) informed the optional exploded view in the interactive map. Region selection uses the assembled surface, and existing pain details carry across both modes.
