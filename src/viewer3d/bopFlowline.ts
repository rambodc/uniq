// High-detail Wellhead, Cellar, BOP Stack (Drilling Spool + Choke/Kill Valves + Double Ram BOP + Annular Preventer),
// Bell Nipple, and Sloped Mud Return Flowline into the Shale Shaker Possum Belly.
// All components align strictly on the wellbore centerline (x = 0, z = 0) with zero collisions.
import {
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from "three";

function makePart(
  geo: BoxGeometry | CylinderGeometry | SphereGeometry,
  mat: Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}

/** Places a cylinder neatly between two 3D world points a and b. */
function makePipeBetween(a: Vector3, b: Vector3, radius: number, mat: Material, radialSegments = 14) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const mesh = new Mesh(new CylinderGeometry(radius, radius, len, radialSegments), mat);
  mesh.position.copy(mid);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Adds a clean API circular flange ring at height y along (0, y, 0) (no individual bolt meshes). */
function addApiFlange(parent: Group, y: number, radius: number, thickness: number, matBody: Material) {
  parent.add(makePart(new CylinderGeometry(radius, radius, thickness, 18), matBody, 0, y, 0));
}

export function buildBopAndFlowline(root: Object3D): Group {
  // Hide the rough original GLB cellar/wellhead/BOP/flowline meshes so our aligned HD stack replaces them cleanly
  const hideNames = [
    "Cellar",
    "Wellhead_DrillingSpool",
    "BOP_Stack_Annular_Rams",
    "MUD_Flowline_BellNipple_to_Shakers",
    "MUD_Annulus_Return_Surface",
  ];
  for (const name of hideNames) {
    const o = root.getObjectByName(name);
    if (o) o.visible = false;
  }

  const matConcrete = new MeshStandardMaterial({ color: "#8e959e", roughness: 0.86, metalness: 0.05 });
  const matGrate = new MeshStandardMaterial({ color: "#4d5663", roughness: 0.58, metalness: 0.68 });
  const matBopRed = new MeshStandardMaterial({ color: "#c42b23", roughness: 0.36, metalness: 0.42 });
  const matBopDarkRed = new MeshStandardMaterial({ color: "#8f1d17", roughness: 0.44, metalness: 0.46 });
  const matWellheadBlue = new MeshStandardMaterial({ color: "#2b5b84", roughness: 0.42, metalness: 0.52 });
  const matBellSteel = new MeshStandardMaterial({ color: "#365f82", roughness: 0.38, metalness: 0.62 });
  const matFlowPipe = new MeshStandardMaterial({ color: "#476a85", roughness: 0.36, metalness: 0.66 });
  const matSteelDark = new MeshStandardMaterial({ color: "#2c3440", roughness: 0.46, metalness: 0.72 });
  const matStainless = new MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.28, metalness: 0.88 });
  const matYellow = new MeshStandardMaterial({ color: "#eab308", roughness: 0.38, metalness: 0.38 });

  const container = new Group();
  container.name = "BOP_Wellhead_Flowline_HD";

  // =========================================================================
  // 1. CONCRETE CELLAR BOX & SAFETY GRATING (y: 0.0 .. 0.36, centered at 0,0)
  // =========================================================================
  const cellar = new Group();
  cellar.name = "Cellar_HD";
  const CW = 3.2;
  const CT = 0.26;
  const CH = 0.36;
  // Perimeter concrete cellar curb walls around open wellhead pit
  cellar.add(makePart(new BoxGeometry(CW, CH, CT), matConcrete, 0, CH * 0.5, -CW * 0.5 + CT * 0.5));
  cellar.add(makePart(new BoxGeometry(CW, CH, CT), matConcrete, 0, CH * 0.5, CW * 0.5 - CT * 0.5));
  cellar.add(makePart(new BoxGeometry(CT, CH, CW - CT * 2), matConcrete, -CW * 0.5 + CT * 0.5, CH * 0.5, 0));
  cellar.add(makePart(new BoxGeometry(CT, CH, CW - CT * 2), matConcrete, CW * 0.5 - CT * 0.5, CH * 0.5, 0));
  // Dark cellar pit floor & two galvanized steel grating side covers framing the wellhead
  cellar.add(makePart(new BoxGeometry(CW - CT * 2, 0.04, CW - CT * 2), matSteelDark, 0, 0.02, 0));
  cellar.add(makePart(new BoxGeometry(0.92, 0.05, 2.55), matGrate, -0.98, CH - 0.03, 0));
  cellar.add(makePart(new BoxGeometry(0.92, 0.05, 2.55), matGrate, 0.98, CH - 0.03, 0));
  container.add(cellar);

  // =========================================================================
  // 2. WELLHEAD / CASING HEAD & BOP STACK (x = 0, z = 0, y = 0.0 .. 5.85)
  // =========================================================================
  const bop = new Group();
  bop.name = "BOP_Stack_HD";
  bop.userData.pickGroup = true;

  // Conductor / Surface Casing Head & Wellhead Spool (y: 0.0 .. 1.55)
  bop.add(makePart(new CylinderGeometry(0.42, 0.46, 0.65, 18), matWellheadBlue, 0, 0.34, 0));
  addApiFlange(bop, 0.68, 0.58, 0.11, matWellheadBlue);
  bop.add(makePart(new CylinderGeometry(0.36, 0.38, 0.72, 18), matWellheadBlue, 0, 1.08, 0));
  addApiFlange(bop, 1.48, 0.56, 0.11, matWellheadBlue);
  // Casing-head annulus wing valves (±X)
  for (const sx of [-1, 1]) {
    bop.add(makePart(new CylinderGeometry(0.08, 0.08, 0.46, 12), matWellheadBlue, sx * 0.56, 1.05, 0, 0, 0, Math.PI / 2));
    bop.add(makePart(new CylinderGeometry(0.14, 0.14, 0.06, 14), matWellheadBlue, sx * 0.80, 1.05, 0, 0, 0, Math.PI / 2));
    bop.add(makePart(new CylinderGeometry(0.14, 0.14, 0.03, 14), matYellow, sx * 0.94, 1.05, 0, 0, 0, Math.PI / 2));
  }

  // Drilling Spool (y: 1.55 .. 2.38) with flanged Choke & Kill Line outlets
  bop.add(makePart(new CylinderGeometry(0.38, 0.38, 0.76, 18), matBopDarkRed, 0, 1.94, 0));
  addApiFlange(bop, 2.36, 0.58, 0.12, matBopRed);

  // Choke Line (+X side outlet from drilling spool, routing cleanly out with HCR + manual gate valves)
  bop.add(makePart(new CylinderGeometry(0.10, 0.10, 0.86, 14), matBopRed, 0.76, 1.94, 0, 0, 0, Math.PI / 2));
  bop.add(makePart(new BoxGeometry(0.28, 0.34, 0.28), matBopDarkRed, 0.82, 1.94, 0)); // Manual gate valve
  bop.add(makePart(new CylinderGeometry(0.13, 0.13, 0.42, 14), matYellow, 0.82, 2.26, 0)); // Valve actuator
  bop.add(makePart(new BoxGeometry(0.28, 0.34, 0.28), matBopRed, 1.24, 1.94, 0)); // HCR hydraulic valve
  bop.add(makePart(new CylinderGeometry(0.12, 0.12, 0.36, 14), matSteelDark, 1.24, 2.24, 0));
  bop.add(makePart(new CylinderGeometry(0.17, 0.17, 0.06, 16), matStainless, 1.44, 1.94, 0, 0, 0, Math.PI / 2));

  // Kill Line (-X side outlet from drilling spool with check valve + manual valve)
  bop.add(makePart(new CylinderGeometry(0.09, 0.09, 0.82, 14), matBopRed, -0.74, 1.94, 0, 0, 0, Math.PI / 2));
  bop.add(makePart(new BoxGeometry(0.26, 0.30, 0.26), matBopDarkRed, -0.80, 1.94, 0));
  bop.add(makePart(new CylinderGeometry(0.14, 0.14, 0.04, 14), matYellow, -0.80, 2.24, 0));
  bop.add(makePart(new CylinderGeometry(0.16, 0.16, 0.06, 16), matStainless, -1.20, 1.94, 0, 0, 0, Math.PI / 2));

  // Double Ram BOP Preventer (Lower Blind/Shear Rams at y = 2.86, Upper Pipe Rams at y = 3.74)
  for (const ry of [2.86, 3.74]) {
    // Central cast-steel ram preventer body
    bop.add(makePart(new BoxGeometry(1.36, 0.68, 1.18), matBopRed, 0, ry, 0));
    bop.add(makePart(new CylinderGeometry(0.56, 0.56, 0.72, 18), matBopRed, 0, ry, 0));
    // Twin horizontal hydraulic operating bonnets & locking shafts (±X)
    for (const sx of [-1, 1]) {
      bop.add(makePart(new BoxGeometry(0.26, 0.56, 0.84), matBopDarkRed, sx * 0.78, ry, 0));
      bop.add(makePart(new CylinderGeometry(0.20, 0.20, 0.88, 16), matBopRed, sx * 1.32, ry, 0, 0, 0, Math.PI / 2));
      bop.add(makePart(new CylinderGeometry(0.11, 0.11, 0.22, 14), matStainless, sx * 1.84, ry, 0, 0, 0, Math.PI / 2));
    }
  }
  addApiFlange(bop, 3.30, 0.60, 0.10, matBopDarkRed);
  addApiFlange(bop, 4.24, 0.62, 0.13, matBopRed);

  // Annular Blowout Preventer (y: 4.30 .. 5.82)
  bop.add(makePart(new CylinderGeometry(0.68, 0.62, 0.62, 16), matBopRed, 0, 4.64, 0));
  bop.add(makePart(new CylinderGeometry(0.64, 0.68, 0.56, 16), matBopRed, 0, 5.22, 0));
  bop.add(makePart(new CylinderGeometry(0.50, 0.64, 0.28, 16), matBopDarkRed, 0, 5.62, 0));
  addApiFlange(bop, 5.82, 0.58, 0.13, matBopRed);
  container.add(bop);

  // =========================================================================
  // 3. BELL NIPPLE & SLOPED MUD RETURN FLOWLINE (y: 5.88 .. 8.68 -> Shakers)
  // =========================================================================
  const flowline = new Group();
  flowline.name = "BellNipple_Flowline_HD";
  flowline.userData.pickGroup = true;

  // Vertical Bell Nipple riser bolted atop Annular Preventer up to underside of Rotary Table (y = 8.68)
  flowline.add(makePart(new CylinderGeometry(0.32, 0.34, 2.74, 18), matBellSteel, 0, 7.25, 0));
  // Flared upper bell collar just under the rotary table
  flowline.add(makePart(new CylinderGeometry(0.46, 0.32, 0.32, 18), matBellSteel, 0, 8.52, 0));
  addApiFlange(flowline, 5.95, 0.54, 0.10, matBellSteel);

  // Small 2" Fill-up line stub on -X side of Bell Nipple (y = 6.85)
  flowline.add(makePart(new CylinderGeometry(0.055, 0.055, 0.64, 12), matFlowPipe, -0.56, 6.85, 0, 0, 0, Math.PI / 2));
  flowline.add(makePart(new CylinderGeometry(0.11, 0.11, 0.05, 12), matYellow, -0.88, 6.85, 0, 0, 0, Math.PI / 2));

  // Main 10" Flanged Mud-Return Side Outlet Tee (y = 7.45) -> Sloped Gravity Flowline -> Shaker Possum Belly
  const outletStart = new Vector3(0.0, 7.45, 0.0);
  const outletFlange = new Vector3(0.56, 7.45, 0.58);
  const shakerInlet = new Vector3(9.85, 3.85, 10.18);

  // Flanged horizontal stub exiting Bell Nipple cleanly toward shakers
  flowline.add(makePipeBetween(outletStart, outletFlange, 0.21, matBellSteel, 18));
  const stubDir = outletFlange.clone().sub(outletStart).normalize();
  const flangeMesh = new Mesh(new CylinderGeometry(0.30, 0.30, 0.09, 16), matStainless);
  flangeMesh.position.copy(outletFlange);
  flangeMesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), stubDir);
  flangeMesh.castShadow = false;
  flowline.add(flangeMesh);

  // Flexible mud-return hose from the Bell Nipple outlet flange down into the Shaker Possum Belly.
  // Routed around the +Z open side of the substructure: it leaves the bell nipple toward +Z, passes outside the
  // substructure legs and diagonal bracing (z > 6.2) and then turns into the shaker header, never crossing steel.
  const hoseCurve = new CatmullRomCurve3([
    outletFlange.clone(),
    new Vector3(1.0, 7.2, 2.4),
    new Vector3(1.0, 6.6, 4.5),
    new Vector3(1.4, 5.8, 6.9),
    new Vector3(3.5, 5.0, 8.4),
    new Vector3(6.5, 4.3, 9.2),
    shakerInlet.clone(),
  ], false, "centripetal");
  const matHose = new MeshStandardMaterial({ color: "#1f242b", roughness: 0.82, metalness: 0.08 });
  const matCollar = new MeshStandardMaterial({ color: "#8b95a3", roughness: 0.42, metalness: 0.7 });
  const hose = new Mesh(new TubeGeometry(hoseCurve, 96, 0.21, 16, false), matHose);
  hose.name = "MudReturn_FlexibleHose";
  hose.castShadow = false;
  hose.receiveShadow = true;
  flowline.add(hose);
  // Subtle coupling collars at both ends (bell nipple flange and shaker header inlet)
  const addCollar = (t: number) => {
    const p = hoseCurve.getPointAt(t), tan = hoseCurve.getTangentAt(t).normalize();
    const c = new Mesh(new CylinderGeometry(0.27, 0.27, 0.16, 16), matCollar);
    c.position.copy(p);
    c.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tan);
    c.castShadow = false;
    flowline.add(c);
  };
  addCollar(0.012);
  addCollar(0.975);

  // One steel saddle support under the hose where it runs outside the substructure toward the shakers
  {
    const sp = hoseCurve.getPointAt(0.8);
    const postH = sp.y - 0.21 - 0.12;
    flowline.add(makePart(new BoxGeometry(0.58, 0.12, 0.58), matConcrete, sp.x, 0.06, sp.z));
    flowline.add(makePart(new CylinderGeometry(0.08, 0.09, postH, 12), matSteelDark, sp.x, 0.12 + postH * 0.5, sp.z));
    flowline.add(makePart(new BoxGeometry(0.52, 0.12, 0.52), matYellow, sp.x, sp.y - 0.21 - 0.06, sp.z));
  }

  container.add(flowline);
  root.add(container);
  return container;
}
