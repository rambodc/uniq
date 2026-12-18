// Drilling fluid chemicals yard for the 3D rig viewer (Rambod, Dec 18, 2026).
// Replaces the plain boxes/cylinders under the chemical shelter with realistic IBC totes, steel drums,
// pails and bag pallets modelled on the Inventory Bot product pictures (public/images/inventory/pallets/*).
// Everything is instanced and shares a few geometries/materials so phones stay smooth.
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, LatheGeometry, Matrix4,
  Euler, MeshStandardMaterial, Object3D, Quaternion, TorusGeometry, Vector2, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Old placeholder meshes in rig.glb that the new yard replaces. */
const OLD_MESHES = ["Chemical_Drums", "IBC_Totes", "Pallets", "Sack_Stacks_Mud_Chemicals"];

// Colours picked from the Inventory Bot product pictures (no logos or text on any package).
const C = {
  blue: "#1d63cf", white: "#eceeec", black: "#1b1c1e", red: "#c8201a", yellow: "#e0b51a", green: "#2f8a3a",
  orange: "#dc6a1c", tan: "#b39a73", kraft: "#b08a5a",
};

function place(geo: BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, "XYZ")), new Vector3(sx, sy, sz));
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(m);
  g.deleteAttribute("uv");
  return g;
}

function merge(parts: BufferGeometry[]) {
  const list = parts.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); return n; });
  const out = mergeGeometries(list, false)!;
  out.computeBoundingSphere();
  return out;
}

/** Box with softly bevelled edges (rounded-looking packages without heavy geometry). */
function bevelBox(w: number, h: number, d: number, r = 0.02) {
  const g = new BoxGeometry(w, h, d, 2, 2, 2);
  const p = g.getAttribute("position");
  const hw = w / 2, hh = h / 2, hd = d / 2;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const onX = Math.abs(x) > hw - 1e-6, onY = Math.abs(y) > hh - 1e-6, onZ = Math.abs(z) > hd - 1e-6;
    if (onX && onY) { x -= Math.sign(x) * r * 0.5; y -= Math.sign(y) * r * 0.5; }
    if (onX && onZ) { x -= Math.sign(x) * r * 0.5; z -= Math.sign(z) * r * 0.5; }
    if (onY && onZ) { y -= Math.sign(y) * r * 0.5; z -= Math.sign(z) * r * 0.5; }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

const PALLET_H = 0.144;

/** Wooden pallet (1.2 x 1.0 m, 0.144 m high): top deck boards, three bearers, bottom boards. */
function palletGeometry() {
  const parts: BufferGeometry[] = [];
  const L = 1.2, W = 1.0;
  const board = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
  // top deck: 7 boards along X
  for (let i = 0; i < 7; i++) {
    const z = -W / 2 + 0.05 + i * ((W - 0.1) / 6);
    parts.push(place(board(L, 0.022, i === 0 || i === 6 ? 0.1 : 0.095), 0, PALLET_H - 0.011, z));
  }
  // bearers along X
  for (const z of [-W / 2 + 0.05, 0, W / 2 - 0.05]) parts.push(place(board(L, 0.078, 0.1), 0, 0.022 + 0.039, z));
  // bottom boards along Z
  for (const x of [-L / 2 + 0.05, 0, L / 2 - 0.05]) parts.push(place(board(0.1, 0.022, W), x, 0.011, 0));
  return merge(parts);
}

/** IBC tote (1000 L): translucent plastic bottle with ribs, steel tube cage, top lid and bottom valve. Origin at pallet top centre. */
function toteParts(): { bottle: BufferGeometry; cage: BufferGeometry; fittings: BufferGeometry } {
  const bw = 1.1, bd = 0.92, bh = 1.0;
  const bottleParts: BufferGeometry[] = [place(bevelBox(bw, bh - 0.04, bd, 0.06), 0, bh / 2 + 0.005, 0)];
  // shoulder taper toward the lid
  bottleParts.push(place(new CylinderGeometry(0.12, 0.17, 0.05, 20), 0, bh + 0.005, 0));
  const bottle = merge(bottleParts);
  const cage: BufferGeometry[] = [];
  const cw = 1.16, cd = 0.98, tube = 0.018;
  const bar = (len: number) => new BoxGeometry(tube, len, tube);
  const top = bh + 0.03;
  // vertical bars
  const xs = [-cw / 2, -cw / 6, cw / 6, cw / 2];
  for (const x of xs) for (const z of [-cd / 2, cd / 2]) cage.push(place(bar(top), x, top / 2, z));
  for (const z of [-cd / 6, cd / 6]) for (const x of [-cw / 2, cw / 2]) cage.push(place(bar(top), x, top / 2, z));
  // horizontal bands
  for (const y of [0.03, 0.27, 0.52, 0.77, top]) {
    for (const z of [-cd / 2, cd / 2]) cage.push(place(new BoxGeometry(cw + tube, tube, tube), 0, y, z));
    for (const x of [-cw / 2, cw / 2]) cage.push(place(new BoxGeometry(tube, tube, cd + tube), x, y, 0));
  }
  // top grid bars across
  for (const x of [-cw / 6, cw / 6]) cage.push(place(new BoxGeometry(tube, tube, cd + tube), x, top, 0));
  for (const z of [-cd / 6, cd / 6]) cage.push(place(new BoxGeometry(cw + tube, tube, tube), 0, top, z));
  // corner feet on the pallet
  for (const x of [-cw / 2 + 0.03, cw / 2 - 0.03]) for (const z of [-cd / 2 + 0.03, cd / 2 - 0.03]) cage.push(place(new BoxGeometry(0.08, 0.02, 0.08), x, 0.01, z));
  const fittings: BufferGeometry[] = [
    place(new CylinderGeometry(0.115, 0.115, 0.035, 20), 0, bh + 0.04, 0), // lid
    place(new CylinderGeometry(0.045, 0.045, 0.1, 12), 0, 0.1, bd / 2 + 0.03, Math.PI / 2), // valve
    place(new BoxGeometry(0.02, 0.02, 0.09), 0.05, 0.15, bd / 2 + 0.05), // valve lever
  ];
  return { bottle, cage: merge(cage), fittings: merge(fittings) };
}

/** 205 L steel drum: body with rolled chimes, two rolling hoops and a top bung. Origin at its base centre. */
function drumGeometry() {
  const R = 0.286, H = 0.88;
  const pts: Vector2[] = [
    new Vector2(0, 0), new Vector2(R - 0.012, 0), new Vector2(R, 0.012), new Vector2(R, 0.03),
  ];
  const hoop = (y: number) => { pts.push(new Vector2(R, y - 0.03), new Vector2(R + 0.014, y - 0.018), new Vector2(R + 0.014, y + 0.018), new Vector2(R, y + 0.03)); };
  hoop(H * 0.34); hoop(H * 0.66);
  pts.push(new Vector2(R, H - 0.03), new Vector2(R + 0.006, H - 0.012), new Vector2(R - 0.004, H), new Vector2(R - 0.03, H - 0.004), new Vector2(0, H - 0.006));
  const body = new LatheGeometry(pts, 28);
  const bung = place(new CylinderGeometry(0.032, 0.032, 0.012, 12), 0.17, H - 0.002, 0.05);
  return merge([body, bung]);
}

/** 20 L plastic pail: slightly tapered body, lid rim, and a wire bail handle. Origin at its base centre. */
function pailParts(): { body: BufferGeometry; handle: BufferGeometry } {
  const pts: Vector2[] = [
    new Vector2(0, 0), new Vector2(0.13, 0), new Vector2(0.134, 0.012), new Vector2(0.143, 0.2), new Vector2(0.146, 0.3),
    new Vector2(0.153, 0.31), new Vector2(0.153, 0.345), new Vector2(0.146, 0.352), new Vector2(0.14, 0.35), new Vector2(0.138, 0.342), new Vector2(0, 0.342),
  ];
  const body = new LatheGeometry(pts, 22);
  const bail = new TorusGeometry(0.152, 0.006, 5, 20, Math.PI);
  const handle = merge([
    place(bail, 0, 0.33, 0),
    place(new CylinderGeometry(0.013, 0.013, 0.075, 8), 0, 0.482, 0, 0, 0, Math.PI / 2),
  ]);
  return { body, handle };
}

/**
 * One bag/sack lying flat, like the stacked sacks in the Inventory Bot pictures: a soft pillow.
 * Superellipsoid profile (puffy middle, tucked-in ends) with a slightly flattened top.
 */
function sackGeometry(w: number, h: number, d: number) {
  const g = new BoxGeometry(w, h, d, 10, 5, 7);
  const p = g.getAttribute("position");
  const n = 3.2;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / (w / 2), v = p.getY(i) / (h / 2), t = p.getZ(i) / (d / 2);
    const k = Math.pow(Math.abs(u) ** n + Math.abs(v) ** n + Math.abs(t) ** n, -1 / n);
    const x = u * k * (w / 2), y = v * k * (h / 2) * (v > 0 ? 0.92 : 1), z = t * k * (d / 2);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

type Inst = { m: Matrix4; color?: string };

function instanced(geo: BufferGeometry, mat: MeshStandardMaterial, items: Inst[], name: string) {
  const mesh = new InstancedMesh(geo, mat, items.length);
  mesh.name = name;
  items.forEach((it, i) => { mesh.setMatrixAt(i, it.m); if (it.color) mesh.setColorAt(i, new Color(it.color)); });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

const M = (x: number, y: number, z: number, ry = 0, s = 1) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ry), new Vector3(s, s, s));

/** Builds the drilling fluid chemicals yard and hides the old placeholder meshes. Returns the group (already added to root). */
export function buildChemicalYard(root: Object3D): Group | null {
  if (!root.getObjectByName("Chemical_Drums")) return null;
  for (const n of OLD_MESHES) { const o = root.getObjectByName(n); if (o) o.visible = false; }

  const group = new Group();
  group.name = "Chemical_Yard_Drilling_Fluid_Chemicals";

  const wood = new MeshStandardMaterial({ color: "#c9a473", roughness: 0.85, metalness: 0 });
  const steel = new MeshStandardMaterial({ color: "#c9ccd0", roughness: 0.38, metalness: 0.75 });
  const plastic = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.42, metalness: 0.02 });
  const bottleMat = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.3, metalness: 0, transparent: true, opacity: 0.88 });
  const fitting = new MeshStandardMaterial({ color: "#2a2c2f", roughness: 0.5, metalness: 0.1 });
  const sackMat = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.8, metalness: 0 });
  const wrap = new MeshStandardMaterial({ color: "#e8f1f7", roughness: 0.12, metalness: 0, transparent: true, opacity: 0.13, depthWrite: false, side: DoubleSide });
  const bigBag = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, metalness: 0 });
  const strap = new MeshStandardMaterial({ color: "#e9e7df", roughness: 0.85 });

  const pallets: Inst[] = [], bottles: Inst[] = [], cages: Inst[] = [], fittings: Inst[] = [];
  const drums: Inst[] = [], pailBodies: Inst[] = [], pailHandles: Inst[] = [];
  const sacks: Inst[] = [], wraps: Inst[] = [], bulk: Inst[] = [], straps: Inst[] = [];

  // Shelter floor runs x 19.1..29.1, z -16.9..-11.1 (posts at x 19, 24, 29 / z -17, -11).
  // Back row (toward the lease edge): IBC totes. Front rows: bag pallets, pails, drums.
  const addPallet = (x: number, z: number, ry = 0) => pallets.push({ m: M(x, 0, z, ry) });

  // ---- IBC totes: back row along z = -16.0 ----
  const tote = toteParts();
  const toteColors = [C.white, C.blue, C.tan, C.orange, C.green];
  toteColors.forEach((col, i) => {
    const x = 19.95 + i * 1.32, z = -16.0;
    addPallet(x, z);
    const m = M(x, PALLET_H, z);
    bottles.push({ m, color: col }); cages.push({ m }); fittings.push({ m });
  });
  // two more totes at the right end, turned to face out
  [[28.25, -14.55, C.red], [28.25, -13.25, C.yellow], [28.25, -11.95, C.black]].forEach(([x, z, col]) => {
    addPallet(x as number, z as number, Math.PI / 2);
    const m = M(x as number, PALLET_H, z as number, Math.PI / 2);
    bottles.push({ m, color: col as string }); cages.push({ m }); fittings.push({ m });
  });

  // ---- bag pallets (sacks stacked 4 high, shrink wrapped) ----
  const sack = sackGeometry(0.58, 0.215, 0.38);
  const sackPallet = (x: number, z: number, col: string, ry = 0) => {
    addPallet(x, z, ry);
    for (let layer = 0; layer < 4; layer++) {
      const y = PALLET_H + 0.105 + layer * 0.215;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 3; b++) {
        // alternate the stacking pattern per layer
        const odd = layer % 2 === 1;
        const lx = odd ? -0.37 + a * 0.37 : -0.29 + b * 0.29;
        const lz = odd ? -0.29 + b * 0.29 : -0.185 + a * 0.37;
        const rot = ry + (odd ? Math.PI / 2 : 0);
        const jx = ((layer * 7 + a * 3 + b) % 5 - 2) * 0.004;
        sacks.push({ m: M(x + lx * Math.cos(ry) + lz * Math.sin(ry) + jx, y, z - lx * Math.sin(ry) + lz * Math.cos(ry), rot), color: col });
      }
    }
    wraps.push({ m: M(x, PALLET_H + 0.44, z, ry) });
  };
  sackPallet(19.95, -14.35, C.kraft);
  sackPallet(21.25, -14.35, C.white);
  sackPallet(22.55, -14.35, C.blue);
  sackPallet(19.95, -12.35, C.orange);
  sackPallet(21.25, -12.35, C.green);

  // ---- one bulk bag (FIBC, 1 t) on a pallet ----
  {
    const x = 22.55, z = -12.35;
    addPallet(x, z);
    bulk.push({ m: M(x, PALLET_H, z), color: C.white });
  }

  // ---- pails: pallets of 20 L pails, 3 high ----
  const pail = pailParts();
  const pailPallet = (x: number, z: number, cols: string[]) => {
    addPallet(x, z);
    let k = 0;
    for (let layer = 0; layer < 3; layer++) {
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const m = M(x - 0.34 + a * 0.34, PALLET_H + layer * 0.352, z - 0.32 + b * 0.32, (k * 0.7) % 6.28);
        const col = cols[(layer + a + b) % cols.length];
        pailBodies.push({ m, color: col }); pailHandles.push({ m }); k++;
      }
    }
  };
  pailPallet(23.95, -14.35, [C.blue, C.blue, C.white]);
  pailPallet(23.95, -12.35, [C.red, C.yellow, C.black, C.green]);

  // ---- steel drums: 4 per pallet, standing ----
  const drumPallet = (x: number, z: number, cols: string[]) => {
    addPallet(x, z);
    let k = 0;
    for (const dx of [-0.3, 0.3]) for (const dz of [-0.25, 0.25]) {
      drums.push({ m: M(x + dx, PALLET_H, z + dz, k * 1.1), color: cols[k % cols.length] }); k++;
    }
  };
  drumPallet(25.35, -14.35, [C.blue, C.blue, C.white, C.blue]);
  drumPallet(26.65, -14.35, [C.black, C.red, C.black, C.orange]);
  drumPallet(25.35, -12.35, [C.yellow, C.green, C.tan, C.white]);
  drumPallet(26.65, -12.35, [C.red, C.orange, C.blue, C.green]);

  group.add(instanced(palletGeometry(), wood, pallets, "Chemical_Pallets"));
  group.add(instanced(tote.bottle, bottleMat, bottles, "Chemical_Tote_Bottles"));
  group.add(instanced(tote.cage, steel, cages, "Chemical_Tote_Cages"));
  group.add(instanced(tote.fittings, fitting, fittings, "Chemical_Tote_Fittings"));
  group.add(instanced(drumGeometry(), plastic, drums, "Chemical_Drums_New"));
  group.add(instanced(pail.body, plastic, pailBodies, "Chemical_Pails"));
  group.add(instanced(pail.handle, steel, pailHandles, "Chemical_Pail_Handles"));
  group.add(instanced(sack, sackMat, sacks, "Chemical_Sacks"));
  group.add(instanced(new BoxGeometry(1.17, 0.88, 1.0), wrap, wraps, "Chemical_Shrink_Wrap"));
  // bulk bag: rounded cube with a top spout and four lifting loops
  {
    const parts: BufferGeometry[] = [place(bevelBox(0.92, 0.95, 0.92, 0.08), 0, 0.475, 0), place(new CylinderGeometry(0.17, 0.2, 0.22, 14), 0, 1.03, 0)];
    const bag = instanced(merge(parts), bigBag, bulk, "Chemical_Bulk_Bags");
    group.add(bag);
    const loop = new TorusGeometry(0.09, 0.018, 5, 12, Math.PI);
    for (const b of bulk) for (const [dx, dz, r] of [[-0.4, -0.4, 0], [0.4, -0.4, 0], [-0.4, 0.4, 0], [0.4, 0.4, 0]] as const) {
      straps.push({ m: b.m.clone().multiply(M(dx, 0.95, dz, r)) });
    }
    group.add(instanced(merge([loop]), strap, straps, "Chemical_Bulk_Bag_Loops"));
  }

  root.add(group);
  return group;
}

