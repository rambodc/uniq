// Procedural geometry fixes & 3D rectangular bedrock slab for the drilling rig scene:
// 1. Reposition white vertical TripTank cleanly away from the mud-tank containment berm wall.
// 2. Replace the GLB Containment_Berm with a clean cast-concrete secondary containment berm whose
//    east wall sits cleanly inside MUD_Discharge_Header_To_Standpipe & MUD_Discharge_Supports,
//    with notched bolted steel bulkhead pipe sleeves where MUD_Suction_PumpA & PumpB pass through.
// 3. Close the open yellow safety railing gaps beside the elevated doghouse walkway.
// 4. Extend the 3 high-side posts of the chemical shelter so they meet the underside of its sloped roof.
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from "three";

function makePart(
  geo: BoxGeometry | CylinderGeometry,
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

/**
 * Adds a clean safety-yellow industrial guardrail run between (x0, z0) and (x1, z1) at deck height baseY.
 */
function addYellowRailingRun(
  parent: Group,
  matYellow: Material,
  matPost: Material,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  baseY: number,
) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const yaw = Math.atan2(dx, dz);

  const run = new Group();
  run.position.set(cx, baseY, cz);
  run.rotation.y = yaw;

  const H = 1.08;
  // Top rail & mid rail (tubular steel)
  run.add(makePart(new CylinderGeometry(0.032, 0.032, len + 0.04, 10), matYellow, 0, H, 0, Math.PI / 2, 0, 0));
  run.add(makePart(new CylinderGeometry(0.026, 0.026, len + 0.04, 10), matYellow, 0, H * 0.52, 0, Math.PI / 2, 0, 0));
  // Kickplate / toe board
  run.add(makePart(new BoxGeometry(0.024, 0.14, len + 0.02), matYellow, 0, 0.075, 0));

  // Vertical stanchion posts spaced <= 1.55 m
  const spans = Math.max(1, Math.ceil(len / 1.55));
  for (let i = 0; i <= spans; i++) {
    const pz = -len * 0.5 + (i / spans) * len;
    run.add(makePart(new CylinderGeometry(0.032, 0.032, H + 0.02, 10), matPost, 0, H * 0.5, pz));
    // Base flange plate
    run.add(makePart(new BoxGeometry(0.11, 0.02, 0.11), matPost, 0, 0.01, pz));
  }
  parent.add(run);
}

/**
 * Applies all physical geometry & clipping fixes to the loaded rig GLB scene:
 * - Item 1: Repositions white vertical TripTank away from containment berm wall.
 * - Item 2: Replaces clipping Containment_Berm with clean concrete berm + bolted steel pipe sleeves
 *           and solid concrete footing pads under MUD_Discharge_Supports.
 * - Item 10: Closes open yellow safety railing gaps beside the doghouse walkway.
 */
export function applyRigGeometryFixes(root: Object3D) {
  const fixGroup = new Group();
  fixGroup.name = "Rig_Geometry_Fixes";

  // -------------------------------------------------------------------------
  // 1. Reposition white vertical TripTank cleanly away from west berm wall
  //    Original TripTank bbox: x [7.36..9.00], z [3.20..4.84].
  //    Shifting -0.35 m in X puts it at [7.01..8.65], cleanly off Rig_Mats (7.0)
  //    and 0.45 m clear of the new west berm outer face (x = 9.10).
  // -------------------------------------------------------------------------
  const tripTank = root.getObjectByName("TripTank");
  if (tripTank) {
    tripTank.position.x -= 0.35;
    tripTank.updateMatrixWorld(true);
  }

  // -------------------------------------------------------------------------
  // 2. Replace GLB Containment_Berm with clean concrete berm + pipe sleeves
  //    East wall at x = 15.80 (outer 15.95, inner 15.65) cleanly clears:
  //      - MUD_Discharge_Header_To_Standpipe (x = 16.30..16.50)
  //      - MUD_Discharge_Supports (x = 16.22..16.58)
  //      - Cuttings_Bin_HD (adjusted in solidsControl.ts to x = 13.86..15.58)
  //    West wall at x = 9.25 (outer 9.10, inner 9.40) cleanly clears TripTank (max X 8.65).
  //    South wall at z = -20.15 (outer -20.30) cleanly clears discharge pipe at z = -21.0.
  //    North wall at z = +20.15 (outer +20.30).
  //    Notched bolted steel bulkhead sleeves on east wall at z = 4.50 (Pump A) & z = -0.50 (Pump B).
  // -------------------------------------------------------------------------
  const oldBerm = root.getObjectByName("Containment_Berm");
  if (oldBerm) oldBerm.visible = false;

  const matConcrete = new MeshStandardMaterial({ color: "#9da4ad", roughness: 0.84, metalness: 0.06 });
  const matConcreteCap = new MeshStandardMaterial({ color: "#b1b8c0", roughness: 0.78, metalness: 0.08 });
  const matConcreteFloor = new MeshStandardMaterial({ color: "#7f8791", roughness: 0.90, metalness: 0.04 });
  const matSleeveSteel = new MeshStandardMaterial({ color: "#364152", roughness: 0.42, metalness: 0.78 });
  const matGasketBlack = new MeshStandardMaterial({ color: "#1a1e24", roughness: 0.88, metalness: 0.1 });

  const berm = new Group();
  berm.name = "Containment_Berm_HD";

  const W_X = 9.25;
  const E_X = 15.80;
  const S_Z = -20.15;
  const N_Z = 20.15;
  const WALL_T = 0.30;
  const WALL_H = 0.56;
  const spanX = E_X - W_X + WALL_T;
  const spanZ = N_Z - S_Z + WALL_T;

  // Sealed concrete containment floor pad
  berm.add(makePart(new BoxGeometry(E_X - W_X - WALL_T + 0.04, 0.05, N_Z - S_Z - WALL_T + 0.04), matConcreteFloor, (W_X + E_X) * 0.5, 0.025, (S_Z + N_Z) * 0.5));

  // West wall (continuous)
  berm.add(makePart(new BoxGeometry(WALL_T, WALL_H, spanZ), matConcrete, W_X, WALL_H * 0.5, 0));
  berm.add(makePart(new BoxGeometry(WALL_T + 0.04, 0.05, spanZ + 0.04), matConcreteCap, W_X, WALL_H + 0.025, 0));

  // North & South walls
  for (const wz of [S_Z, N_Z]) {
    berm.add(makePart(new BoxGeometry(spanX, WALL_H, WALL_T), matConcrete, (W_X + E_X) * 0.5, WALL_H * 0.5, wz));
    berm.add(makePart(new BoxGeometry(spanX + 0.04, 0.05, WALL_T + 0.04), matConcreteCap, (W_X + E_X) * 0.5, WALL_H + 0.025, wz));
  }

  // East wall segmented cleanly around suction pipe pass-throughs at z = -0.50 (Pump B) and z = +4.50 (Pump A)
  const pipePassZs = [-0.50, 4.50];
  const notchHalf = 0.34;
  const eastSegs: [number, number][] = [
    [S_Z - WALL_T * 0.5, pipePassZs[0] - notchHalf],
    [pipePassZs[0] + notchHalf, pipePassZs[1] - notchHalf],
    [pipePassZs[1] + notchHalf, N_Z + WALL_T * 0.5],
  ];
  for (const [z0, z1] of eastSegs) {
    const segLen = z1 - z0;
    const cz = (z0 + z1) * 0.5;
    berm.add(makePart(new BoxGeometry(WALL_T, WALL_H, segLen), matConcrete, E_X, WALL_H * 0.5, cz));
    berm.add(makePart(new BoxGeometry(WALL_T + 0.04, 0.05, segLen), matConcreteCap, E_X, WALL_H + 0.025, cz));
  }

  // Steel bulkhead pipe pass-through sleeves (plain flange rings, no bolt detail) at z = -0.50 and z = +4.50 (pipe center y = 0.60, r = 0.17)
  for (const pz of pipePassZs) {
    // Low concrete sill below the pipe (y = 0..0.34, cleanly below pipe bottom at y = 0.43)
    berm.add(makePart(new BoxGeometry(WALL_T, 0.34, notchHalf * 2), matConcrete, E_X, 0.17, pz));
    // Steel bulkhead side jamb plates & flange collars framing the pass-through
    for (const side of [-1, 1]) {
      berm.add(makePart(new BoxGeometry(WALL_T + 0.06, WALL_H + 0.04, 0.04), matSleeveSteel, E_X, WALL_H * 0.5, pz + side * (notchHalf - 0.02)));
    }
    // Outer steel pass-through sleeve & dual bolted flange rings centered on pipe (y = 0.60)
    berm.add(makePart(new CylinderGeometry(0.225, 0.225, WALL_T + 0.16, 20), matSleeveSteel, E_X, 0.60, pz, 0, 0, Math.PI / 2));
    for (const fx of [-WALL_T * 0.5 - 0.06, WALL_T * 0.5 + 0.06]) {
      berm.add(makePart(new CylinderGeometry(0.295, 0.295, 0.035, 20), matSleeveSteel, E_X + fx, 0.60, pz, 0, 0, Math.PI / 2));
      berm.add(makePart(new CylinderGeometry(0.195, 0.195, 0.05, 18), matGasketBlack, E_X + fx + Math.sign(fx) * 0.025, 0.60, pz, 0, 0, Math.PI / 2));
    }
  }

  // Concrete footing pads under MUD_Discharge_Supports (x = 16.40, z = -2.4..2.0) so pipe posts sit squarely on the pad
  for (const sz of [-2.4, -0.5, 1.8]) {
    berm.add(makePart(new BoxGeometry(0.56, 0.10, 0.56), matConcreteCap, 16.40, 0.05, sz));
  }

  fixGroup.add(berm);

  // -------------------------------------------------------------------------
  // 3. Close open yellow safety railing gaps beside the doghouse walkway
  //    RigFloor_Deck spans x [-7.8..6.0], z [-6.0..6.0] at y = 9.0.
  //    Doghouse sits at x [-9.0..-6.0], z [-4.5..1.5].
  //    Main rig stairs arrive at z = 6.0, x [-7.46..-6.34].
  //    Close the west walkway edge (z = 1.50..6.00 at x = -7.76), stair landing
  //    cheeks at z = 5.96, and the back corner behind the doghouse (z = -5.96..-4.50).
  // -------------------------------------------------------------------------
  const matSafetyYellow = new MeshStandardMaterial({ color: "#eab308", roughness: 0.36, metalness: 0.42 });
  const matSafetyPost = new MeshStandardMaterial({ color: "#d4a006", roughness: 0.38, metalness: 0.45 });
  const dogRailings = new Group();
  dogRailings.name = "Doghouse_Walkway_Safety_Railings";

  const DECK_Y = 9.0;
  // Front-west walkway edge between doghouse north wall (z = 1.50) and top of stairs (z = 5.98)
  addYellowRailingRun(dogRailings, matSafetyYellow, matSafetyPost, -7.76, 1.50, -7.76, 5.98, DECK_Y);
  // Stair landing cheeks at z = 5.98 (keeping x = -7.46..-6.34 open for stair entry!)
  addYellowRailingRun(dogRailings, matSafetyYellow, matSafetyPost, -7.76, 5.98, -7.46, 5.98, DECK_Y);
  addYellowRailingRun(dogRailings, matSafetyYellow, matSafetyPost, -6.34, 5.98, -6.00, 5.98, DECK_Y);
  // Back-west corner behind the doghouse (z = -5.98..-4.50 and x = -7.76..-6.00)
  addYellowRailingRun(dogRailings, matSafetyYellow, matSafetyPost, -7.76, -5.98, -7.76, -4.50, DECK_Y);
  addYellowRailingRun(dogRailings, matSafetyYellow, matSafetyPost, -7.76, -5.98, -6.00, -5.98, DECK_Y);

  fixGroup.add(dogRailings);
  root.add(fixGroup);
}

/**
 * Chemical shelter (GLB Chem_Shelter_Frame_Silo_Legs / Chem_Shelter_Roof): the roof slopes up toward the back
 * (z = -17.3, underside y = 4.51) from the front (z = -10.7, underside y = 4.04). All six posts stop at y = 4.2,
 * so the 3 back (high-side) posts at z = -17 end in mid-air. Stretch only those 3 posts upward so their tops
 * tuck just into the roof underside (no gap, nothing poking through the roof top).
 */
export function fixChemicalShelterPosts(root: Object3D) {
  const frame = root.getObjectByName("Chem_Shelter_Frame_Silo_Legs") as Mesh | undefined;
  const roof = root.getObjectByName("Chem_Shelter_Roof") as Mesh | undefined;
  if (!frame?.isMesh || !roof?.isMesh) return;
  root.updateMatrixWorld(true);
  roof.geometry.computeBoundingBox();
  const rb = roof.geometry.boundingBox!.clone().applyMatrix4(roof.matrixWorld);
  // Roof underside plane: linear in z between the front low edge and the back high edge.
  const zLow = rb.max.z, zHigh = rb.min.z;
  const yLow = 4.04, yHigh = 4.51;
  const underside = (z: number) => yLow + (yHigh - yLow) * ((z - zLow) / (zHigh - zLow));

  const geo = frame.geometry;
  const pos = geo.getAttribute("position");
  frame.updateMatrixWorld(true);
  const inv = frame.matrixWorld.clone().invert();
  const v = new Vector3();
  let moved = 0;
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(frame.matrixWorld);
    const backPost = v.z < -16.5 && v.z > -17.5 && v.x > 18.5 && v.x < 29.5;
    if (!backPost || v.y < 4.0) continue;
    // Target: 2 cm into the roof slab above the underside.
    v.y = underside(v.z) + 0.02;
    v.applyMatrix4(inv);
    pos.setY(i, v.y);
    moved++;
  }
  if (moved) { pos.needsUpdate = true; geo.computeBoundingBox(); geo.computeBoundingSphere(); }
}
