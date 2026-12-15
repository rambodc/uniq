# 3D (`viewer3d`)

Assigned staff and super admins. One route, `/3d`, with the chosen model in `?model=<id>` (default: the first model). It uses `PageShell` (same top bar, logo and Back as Profile); Back goes to `/dashboard`.

## Screens

One full-page viewer. Desktop: a left panel (Models, Views, Show toggles, legend) and the 3D stage filling the rest of the window. Phones (up to 800px): the panel becomes one compact, sideways-scrolling bar above the stage (no drawer). The panel and top bar follow the light/dark theme; the stage stays dark.

- **Models**: data-driven from `MODELS` in `src/viewer3d/models.ts` (id, name, description, glb, meta, views, ground nodes). Today: **Rig**.
- **Views**: one button per view (the rig has Overview, Inside mast, Downhole). Positions come from the meta file's cameras; targets live in `models.ts`. Downhole fits the wellbore width and hides the ground.
- **Show**: Labels (HTML labels from the meta file; underground labels show when zoomed out far or the ground is off), Ground (hides `Prairie_Ground`, `Lease_Pad_Gravel`, `Lease_Road`), Mud flow.
- **Mud flow**: tubes along the meta file's mud paths with a scrolling shader. Blue = supply (suction, pumps, standpipe, kelly hose, down the drill string); orange = return (up the annulus, flowline, shakers to tanks). Underground tubes are thicker to match the exaggerated (about 10x) pipe.
- The top-drive animation in the GLB plays on loop. The kelly hose curve is not animated (glTF cannot carry curve-shape animation).
- While the model loads, the shared `BrandLoader` (no backdrop) sits in the middle of the stage with a percentage.

Quality: pixel ratio capped at 1.5 on phones (2 on desktop), shadows only on desktop, no post-processing, ACES tone mapping, dusk sky and light. Rendering stops while the tab is hidden.

There is no Firestore collection, no Storage path and no Cloud Function.

## Code

- `src/viewer3d/Viewer3DApp.tsx` — page, panel, stage, loader.
- `src/viewer3d/modelScene.ts` — Three.js scene (`createModelScene`): GLTF + Draco loading, lights, OrbitControls, views, flow tubes, CSS2D labels.
- `src/viewer3d/models.ts` — the model list.
- `src/viewer3d/viewer3d.css`
- `public/viewer3d/rig.glb` (Draco), `public/viewer3d/rig_meta.json` (paths, labels, cameras), `public/viewer3d/draco/` (Draco decoder copied from `three/examples/jsm/libs/draco/gltf`). Source: Rambod's Blender file `drilling_rig.blend` (not in the repo).

## Add a model

Export a Draco GLB (Y-up, metres) to `public/viewer3d/<id>.glb`, optionally a meta JSON with the same shape as `rig_meta.json`, and add one entry to `MODELS`.
