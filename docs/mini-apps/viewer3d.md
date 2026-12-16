# 3D (`viewer3d`)

Assigned staff and super admins. One route, `/3d`, with the chosen model in `?model=<id>` (default: the first model, the Rig; `?model=uniq-group` shows the Uniq Group). It does not use `PageShell`: it draws its own Back link and UniqEnergy logo at the top left of the stage. Back goes to `/dashboard`.

## Screens

One full-screen viewer (Rambod, Dec 15, 2026). The 3D stage fills the whole window edge to edge. The only chrome over it is top left: a small Back link to the dashboard and the UniqEnergy logo, and top right: the light/dark switch. All controls (Models, then the open model's tabs) are in one panel docked on the right, beside the canvas on desktop. On phones and narrow windows (up to 800px) the stage stays full screen and the right panel slides in from the right over it (86vw wide, at most 340 px) when the Options button at the top right is tapped; the panel's X closes it. It starts closed, and the open/closed state is saved in `localStorage` key `uniqenergy-3d-panel`. The stage resizes with a ResizeObserver when the panel opens, closes or the window changes. No drawers or modals. The panel follows the light/dark theme; the stage stays dark.

The **Models** list at the top of the right panel switches models (Rig first, then Uniq Group; switching replaces `?model=` in the URL and does not add history). It is the only way to switch (Rambod, Dec 16, 2026).

Tabs are per model (`tabs` in `src/viewer3d/models.ts`). Rig has:

- **Views**: camera views (Overview, Inside mast, Downhole) with eased, gently arcing fly-to moves, Reset view, Labels (off by default) and Mud flow. Double-click or double-tap a part to fly to it.
- **Look**: Quality (Auto, Low, Medium, High, Ultra), Time of day slider (Day, Golden, Dusk, Night), and one toggle each for HDRI light, Soft shadows (VSM, blurred), Contact shadows, Ambient occlusion (N8AO), Bloom, Fog, Depth of field (focus on the orbit target), Vignette, SMAA and Ray-traced (three-gpu-pathtracer; refines while the camera is still, back to raster on any move; the top drive and mud flow pause while it shows). Ground: Gravel pad, Grass, Rig mats (PBR textures) or Off.
- **Downhole**: Follow the hole (the camera flies beside the wellbore along `MUD_PATH_05_drillstring_down`, ground cut away, earth slabs hidden, dark fog falloff, lights travelling with the camera), Play/Pause, a depth slider (MD, with TVD shown) and Depth markers every 100 m MD.
- **Info**: facts about the model and the mud-flow legend.

Quality: Auto picks a preset from the GPU name (phones Medium at most, software GL Low, integrated Medium, Apple silicon and discrete GPUs High) and steps down one preset when the frame rate stays under about 40 for 4 s. Picking a preset sets the effect toggles; each toggle can then be changed. Phones keep the 1.5 pixel-ratio cap; Low uses 1. Rendering stops while the tab is hidden. Every choice is saved in `localStorage` key `uniqenergy-3d-settings-v1`.

While the model loads, the shared `BrandLoader` (no backdrop) sits in the middle of the stage with a percentage. Small badges on the stage show ray-tracing progress, the depth while following, and when Auto lowered the quality.

### Uniq Group

Moved here from the old standalone UniqGroup Logo mini app (Dec 16, 2026). The old route `/uniqgroup-logo` and its registry entry `uniqGroupLogo` are gone, with no redirect; only people who can open 3D see it. While Uniq Group is showing, the right panel keeps only the Models list: the rig's tabs and Look controls do not apply.

The stage shows the Uniq Group scene on a solid black background: the UniqEnergy mark in the centre (about 70% of its original size), with UniqEnergy, Uniquem, Kemko, Alchem, and Mud Master on a tilted ring (spaced evenly; adding a company re-spaces them). Drag turns the view. Clicking a logo opens that company's site in a new tab. A caption at the bottom and a text nav (visible only when focused) list the same five links. Reduced motion holds a still frame. If WebGL is missing, the stage shows the centre mark as an image. A halo and an array of light rays sit directly behind the centre mark; orbit lines and comet trails stay. A faint starfield sits behind the scene on desktop; it is hidden on phones, tablets, and narrow windows because the points look like grain. The 3D app's Back, logo, theme switch and (on phones) Options button stay over the scene.

There is no Firestore collection, no Storage path and no Cloud Function.

## Code

- `src/viewer3d/Viewer3DApp.tsx` — page, panel, tabs, stage, badges, and the Uniq Group view (stage plus the Models-only panel).
- `src/viewer3d/UniqGroupStage.tsx` — the Uniq Group stage: canvas, still frame, caption, company links.
- `src/viewer3d/groupScene.ts` — the Uniq Group Three.js scene (`createGroupScene`). Centre artwork is `/brand/uniqenergy-logo-dark-text.png`, cropped to the globe. Orbit logos and sites:

  | id | name | file | site |
  | --- | --- | --- | --- |
  | alchem | Alchem Energy Services | `/brand/group/alchem.png` | https://alchem.ca/ |
  | uniquem | Uniquem | `/brand/group/uniquem-orbit.png` | https://uniquem.ca/ |
  | uniqenergy | UniqEnergy | `/brand/group/uniqenergy.png` | https://uniqenergy.com/ |
  | kemko | Kemko | `/brand/group/kemko.png` | https://www.kemko.ca/ |
  | mudmaster | Mud Master | `/brand/group/mudmaster.png` | https://mudmaster.ca/ |
- `src/viewer3d/modelScene.ts` — Three.js scene (`createModelScene`): loading, time-of-day lighting, floodlights, shadows, ground styles, camera moves and focus, follow the hole, flow tubes, labels, auto quality.
- `src/viewer3d/models.ts` — the model list (tabs, views, ground nodes, downhole path, info).
- `src/viewer3d/settings.ts` — presets, GPU detection, saved settings.
- `src/viewer3d/effects.ts` — postprocessing + N8AO composer. Lazy-loaded only when an effect is on.
- `src/viewer3d/pathTracer.ts` — three-gpu-pathtracer wrapper. Lazy-loaded only when Ray-traced is on.
- `src/viewer3d/contactShadows.ts` — contact shadows rendered once from below.
- `src/viewer3d/hole.ts` — `buildHolePath(points, holeLength?)`: the hole length is a parameter (trim, or extend the last section straight) for a later depth change.
- `src/viewer3d/viewer3d.css` — also the Uniq Group stage styles (`ug-` classes)
- `public/viewer3d/rig.glb` (Draco), `public/viewer3d/rig_meta.json` (paths, labels, cameras), `public/viewer3d/draco/` (decoder), `public/viewer3d/env/spruit_sunrise_1k.hdr` (Poly Haven, CC0), `public/viewer3d/ground/*.jpg` (Poly Haven gravel_floor_02, sparse_grass, weathered_planks, CC0, 512 px). Source: Rambod's Blender file `drilling_rig.blend` (not in the repo).

The kelly hose curve is not animated (glTF cannot carry curve-shape animation).

## Add a model

Export a Draco GLB (Y-up, metres) to `public/viewer3d/<id>.glb`, optionally a meta JSON with the same shape as `rig_meta.json`, and add one entry to `MODELS` with its tabs.
