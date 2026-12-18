// 6-Stage Telescoping Drilling & Casing Animation + Half-Pipe Cross-Section Cutaway + Synced Top-Side Rig Motion.
// Real relative diameters (x20 scale): 311mm -> 244.5mm (9-5/8") -> 222mm -> 177.8mm (7") -> 159mm -> 114.3mm (4-1/2").
import {
  Box3,
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  TorusGeometry,
  Vector3,
} from "three";

export type SequenceAction = "Drilling" | "Tripping Out" | "Tripping In" | "Running Casing" | "Cementing" | "Standby";

export interface SequenceStageDef {
  id: number;
  short: string;
  label: string;
  kind: "drill" | "casing";
  fromDepthM: number;
  toDepthM: number;
  fromY: number;
  toY: number;
  toolSizeLabel: string;
  radius: number;
}

export const SEQUENCE_STAGES: SequenceStageDef[] = [
  { id: 0, short: "1. Surface Hole", label: "1. Drill Surface Hole", kind: "drill", fromDepthM: 0, toDepthM: 600, fromY: -1, toY: -60, toolSizeLabel: '311 mm (12-1/4") bit', radius: 3.11 },
  { id: 1, short: "2. Surface Casing", label: "2. Run & Cement Surface Casing", kind: "casing", fromDepthM: 0, toDepthM: 600, fromY: -1, toY: -60, toolSizeLabel: '244.5 mm (9-5/8") casing', radius: 2.445 },
  { id: 2, short: "3. Inter. Hole", label: "3. Drill Intermediate Hole", kind: "drill", fromDepthM: 600, toDepthM: 1400, fromY: -60, toY: -140, toolSizeLabel: '222 mm (8-3/4") bit', radius: 2.223 },
  { id: 3, short: "4. Inter. Casing", label: "4. Run & Cement Inter. Casing", kind: "casing", fromDepthM: 0, toDepthM: 1400, fromY: -1, toY: -140, toolSizeLabel: '177.8 mm (7" 23#) casing', radius: 1.778 },
  { id: 4, short: "5. Main Hole", label: "5. Drill Main Hole", kind: "drill", fromDepthM: 1400, toDepthM: 2800, fromY: -140, toY: -220, toolSizeLabel: '159 mm (6-1/4") bit', radius: 1.59 },
  { id: 5, short: "6. Main Casing", label: "6. Run & Cement Main Casing", kind: "casing", fromDepthM: 0, toDepthM: 2800, fromY: -1, toY: -220, toolSizeLabel: '114.3 mm (4-1/2") liner', radius: 1.143 },
];

export type SequenceCameraPreset = "follow-bit" | "half-pipe" | "rig-floor" | "full-wellbore";

export interface SequenceStatus {
  active: boolean;
  playing: boolean;
  speed: number;
  halfPipe: boolean;
  progress: number; // 0..1 across all 6 stages
  stageIndex: number; // 0..5
  stageLabel: string;
  action: SequenceAction;
  depthM: number; // live real-world MD/TVD in metres (0..2800)
  toolSizeLabel: string;
  standNumber: number;
  rackedStands: number;
  focusY: number; // live scene Y of bit/casing shoe for camera tracking
}

const TOTAL_BASE_SECONDS = 48; // 8 s per stage at 1x speed
const MAX_RACKED_STANDS = 24;

// Half-pipe cylinder oriented so the OPEN cross-section faces +Z (towards the viewer!)
function makeShell(radiusTop: number, radiusBottom: number, openHalf: boolean, radialSegs = 28) {
  return new CylinderGeometry(
    radiusTop,
    radiusBottom,
    1,
    radialSegs,
    1,
    true,
    openHalf ? Math.PI * 0.5 : 0,
    openHalf ? Math.PI : Math.PI * 2,
  );
}

/** Places a vertical cylinder mesh (unit height 1) spanning cleanly from yTop down to yBottom. */
function spanY(mesh: Object3D, yTop: number, yBottom: number) {
  const len = Math.max(0.001, yTop - yBottom);
  mesh.visible = len > 0.05;
  mesh.scale.y = len;
  mesh.position.y = (yTop + yBottom) * 0.5;
}

export interface DownholeSequenceController {
  readonly root: Group;
  readonly active: boolean;
  readonly halfPipe: boolean;
  readonly status: SequenceStatus;
  bindRig(modelRoot: Object3D): void;
  setActive(on: boolean): void;
  setPlaying(on: boolean): void;
  setSpeed(speed: number): void;
  setHalfPipe(on: boolean): void;
  setProgress(p: number): void;
  jumpToStage(stageIndex: number): void;
  update(dt: number, spinEnabled: boolean, flowEnabled: boolean): void;
  dispose(): void;
}

export function createDownholeSequence(): DownholeSequenceController {
  const root = new Group();
  root.name = "DownholeSequence_Root";
  root.visible = false;

  // ---------- 1. Procedural Concentric Wellbore & Half-Pipe Cutaway ----------
  const wellboreGroup = new Group();
  wellboreGroup.name = "DownholeSequence_Wellbore";
  root.add(wellboreGroup);

  // Materials
  const strataColors = ["#6e5845", "#5a4b3f", "#4c4a46", "#3f464e", "#353d47"];
  const strataMats = strataColors.map((c) => new MeshStandardMaterial({ color: c, roughness: 0.94, metalness: 0.04, side: DoubleSide }));
  const holeWallMat = new MeshStandardMaterial({ color: "#2d2620", roughness: 0.95, metalness: 0.02, side: DoubleSide });
  const cementMat = new MeshStandardMaterial({ color: "#cfd5dc", roughness: 0.85, metalness: 0.05, side: DoubleSide });
  const casingSurfMat = new MeshStandardMaterial({ color: "#6d88a8", roughness: 0.34, metalness: 0.78, side: DoubleSide });
  const casingInterMat = new MeshStandardMaterial({ color: "#4e92b8", roughness: 0.30, metalness: 0.82, side: DoubleSide });
  const casingMainMat = new MeshStandardMaterial({ color: "#38a39e", roughness: 0.28, metalness: 0.84, side: DoubleSide });
  const drillPipeMat = new MeshStandardMaterial({ color: "#9aa5b4", roughness: 0.32, metalness: 0.82 });
  const bhaBodyMat = new MeshStandardMaterial({ color: "#c89b3c", roughness: 0.28, metalness: 0.85 });
  const spiralBladeMat = new MeshStandardMaterial({ color: "#e8b94f", roughness: 0.24, metalness: 0.88 });
  const bitBodyMat = new MeshStandardMaterial({ color: "#d65a2a", roughness: 0.32, metalness: 0.76 });
  const coneMat = new MeshStandardMaterial({ color: "#424a54", roughness: 0.35, metalness: 0.86 });
  const toothMat = new MeshStandardMaterial({ color: "#e6edf5", roughness: 0.25, metalness: 0.9 });
  const mudDownMat = new MeshStandardMaterial({ color: "#38a6ff", emissive: "#1565c0", emissiveIntensity: 0.9, roughness: 0.2, transparent: true, opacity: 0.88 });
  const mudUpMat = new MeshStandardMaterial({ color: "#ff9b3d", emissive: "#d95b12", emissiveIntensity: 0.85, roughness: 0.3, transparent: true, opacity: 0.85 });
  const standMat = new MeshStandardMaterial({ color: "#8d99a8", roughness: 0.36, metalness: 0.78 });

  // Outer geological strata half-cylinder background (shows real sedimentary layers behind the borehole)
  const strataGroup = new Group();
  wellboreGroup.add(strataGroup);
  const strataBands: [number, number][] = [[-0.5, -35], [-35, -75], [-75, -125], [-125, -175], [-175, -225]];
  const strataMeshes: Mesh[] = [];
  for (let i = 0; i < strataBands.length; i++) {
    const [yT, yB] = strataBands[i];
    const m = new Mesh(makeShell(8.5, 8.5, true, 24), strataMats[i]);
    spanY(m, yT, yB);
    strataGroup.add(m);
    strataMeshes.push(m);
  }

  // Borehole walls (3 telescoping diameters: 3.11, 2.223, 1.59)
  const holeSurf = new Mesh(makeShell(3.11, 3.11, true), holeWallMat);
  const holeInter = new Mesh(makeShell(2.223, 2.223, true), holeWallMat);
  const holeMain = new Mesh(makeShell(1.59, 1.59, true), holeWallMat);
  wellboreGroup.add(holeSurf, holeInter, holeMain);

  // Cement sheaths (sitting snugly between hole wall and casing OD)
  const cemSurf = new Mesh(makeShell(2.96, 2.96, true), cementMat);
  const cemInter = new Mesh(makeShell(2.12, 2.12, true), cementMat);
  const cemMain = new Mesh(makeShell(1.50, 1.50, true), cementMat);
  wellboreGroup.add(cemSurf, cemInter, cemMain);

  // Steel casing strings (real OD radii: 2.445, 1.778, 1.143)
  const casSurf = new Mesh(makeShell(2.445, 2.445, true), casingSurfMat);
  const casInter = new Mesh(makeShell(1.778, 1.778, true), casingInterMat);
  const casMain = new Mesh(makeShell(1.143, 1.143, true), casingMainMat);
  wellboreGroup.add(casSurf, casInter, casMain);

  // Casing shoe rings so each telescoping step pops visually
  const shoeSurf = new Mesh(new TorusGeometry(2.445, 0.14, 10, 24, Math.PI), casingSurfMat);
  shoeSurf.rotation.x = Math.PI / 2;
  const shoeInter = new Mesh(new TorusGeometry(1.778, 0.13, 10, 24, Math.PI), casingInterMat);
  shoeInter.rotation.x = Math.PI / 2;
  const shoeMain = new Mesh(new TorusGeometry(1.143, 0.11, 10, 24, Math.PI), casingMainMat);
  shoeMain.rotation.x = Math.PI / 2;
  wellboreGroup.add(shoeSurf, shoeInter, shoeMain);

  // ---------- 2. Active Drill String + Spinning Spiral MWD/Stabilizer + 3-Cone Tricone Bit ----------
  const drillPipeMesh = new Mesh(new CylinderGeometry(0.86, 0.86, 1, 20), drillPipeMat);
  wellboreGroup.add(drillPipeMesh);

  // Spinning BHA group: Spiral Stabilizer / MWD + Mud Motor + Tricone Bit
  const bhaRoot = new Group();
  bhaRoot.name = "DownholeSequence_BHA";
  wellboreGroup.add(bhaRoot);

  // MWD / Mud Motor Collar (8.5 m long behind bit)
  const mwdCollar = new Mesh(new CylinderGeometry(0.95, 0.95, 8.5, 20), bhaBodyMat);
  mwdCollar.position.y = 5.5;
  bhaRoot.add(mwdCollar);

  // Helical Spiral Stabilizer / MWD Swirl Blades (3 helical flutes wrapping 270 deg around the collar!)
  const spiralGroup = new Group();
  spiralGroup.name = "DownholeSequence_SpiralMWD";
  bhaRoot.add(spiralGroup);
  const segGeo = new BoxGeometry(0.32, 0.72, 0.42);
  for (let blade = 0; blade < 3; blade++) {
    const baseAngle = (blade * Math.PI * 2) / 3;
    for (let s = 0; s < 14; s++) {
      const frac = s / 13;
      const angle = baseAngle + frac * Math.PI * 1.65;
      const seg = new Mesh(segGeo, spiralBladeMat);
      const r = 1.06;
      seg.position.set(Math.cos(angle) * r, 2.0 + frac * 6.8, Math.sin(angle) * r);
      seg.rotation.y = -angle;
      seg.rotation.z = 0.42;
      spiralGroup.add(seg);
    }
  }

  // Tricone Bit assembly at bottom of BHA (scales horizontally to match 311mm / 222mm / 159mm!)
  const bitGroup = new Group();
  bitGroup.name = "DownholeSequence_TriconeBit";
  bhaRoot.add(bitGroup);
  const bitShank = new Mesh(new CylinderGeometry(0.96, 1.18, 1.5, 18), bitBodyMat);
  bitShank.position.y = 0.85;
  bitGroup.add(bitShank);

  const bitCones: Group[] = [];
  const coneGeo = new ConeGeometry(0.68, 1.25, 14);
  const toothGeo = new CylinderGeometry(0.08, 0.1, 0.18, 6);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const pivot = new Group();
    pivot.position.set(Math.cos(a) * 0.62, -0.05, Math.sin(a) * 0.62);
    pivot.rotation.y = -a;
    pivot.rotation.z = 0.58;
    const cone = new Mesh(coneGeo, coneMat);
    pivot.add(cone);
    for (let t = 0; t < 6; t++) {
      const ta = (t * Math.PI * 2) / 6;
      const tooth = new Mesh(toothGeo, toothMat);
      tooth.position.set(Math.cos(ta) * 0.42, -0.18, Math.sin(ta) * 0.42);
      tooth.rotation.z = Math.PI / 2;
      tooth.rotation.y = -ta;
      pivot.add(tooth);
    }
    bitGroup.add(pivot);
    bitCones.push(pivot);
  }

  // ---------- 3. Animated Mud Circulation Beads (Blue down inside pipe, Amber up annulus) ----------
  const flowGroup = new Group();
  wellboreGroup.add(flowGroup);
  const downRings: Mesh[] = [];
  const upBeads: Mesh[] = [];
  const downGeo = new CylinderGeometry(0.45, 0.45, 2.2, 12);
  const upGeo = new CylinderGeometry(0.22, 0.22, 1.8, 10);
  for (let i = 0; i < 16; i++) {
    const dm = new Mesh(downGeo, mudDownMat);
    flowGroup.add(dm);
    downRings.push(dm);
  }
  for (let i = 0; i < 32; i++) {
    const um = new Mesh(upGeo, mudUpMat);
    flowGroup.add(um);
    upBeads.push(um);
  }

  // ---------- 4. Racked Pipe Stands in the Derrick Fingerboard (Top-Side Sync) ----------
  const rackedGroup = new Group();
  rackedGroup.name = "DownholeSequence_RackedStands";
  root.add(rackedGroup);
  const standGeo = new CylinderGeometry(0.085, 0.085, 27.0, 8);
  const stands: Mesh[] = [];
  for (let i = 0; i < MAX_RACKED_STANDS; i++) {
    const row = Math.floor(i / 8); // 3 rows in setback
    const col = i % 8;
    const m = new Mesh(standGeo, standMat);
    // Stands rest on the rig floor setback (y=9.0) and lean cleanly into DET_Racking_Board_Fingers (y=36.0, z=1.1..2.4)
    m.position.set(-1.95 + col * 0.56, 22.5, 1.25 + row * 0.46);
    m.visible = false;
    rackedGroup.add(m);
    stands.push(m);
  }

  // ---------- 5. Bound GLB Top-Side & Static Downhole Meshes ----------
  const topDriveObjs: { obj: Object3D; baseY: number }[] = [];
  const drawworksObjs: { obj: Object3D; basePos: Vector3; baseRotX: number; center: Vector3 }[] = [];
  const staticDownholeObjs: Object3D[] = [];
  const extraSpinObjs: { obj: Object3D; baseRotX: number }[] = [];

  function bindRig(modelRoot: Object3D) {
    topDriveObjs.length = 0;
    drawworksObjs.length = 0;
    staticDownholeObjs.length = 0;
    extraSpinObjs.length = 0;

    const topRe = /^(Traveling_Block|DET_TravelingBlock_Sheave_Rims|Hook|TopDrive_Motor_Gearbox|TopDrive_Gooseneck_Links_Elevator|DET_TopDrive_|DrillString_Surface)/;
    const dwRe = /^(DET_Drawworks_Line_Wraps|DET_Drawworks_Brakes)/;
    const staticDhRe = /^(Hole_Surface|Hole_Intermediate|Casing_Surface|Casing_Intermediate|Wellbore_OpenHole|DrillString_Wellpath|BHA_Assembly|BHA_Drill_Collars|TriconeBit)/;

    modelRoot.traverse((o) => {
      if (topRe.test(o.name)) {
        topDriveObjs.push({ obj: o, baseY: o.position.y });
      }
      if (dwRe.test(o.name)) {
        const box = new Box3().setFromObject(o);
        const center = box.getCenter(new Vector3());
        drawworksObjs.push({ obj: o, basePos: o.position.clone(), baseRotX: o.rotation.x, center });
      }
      if (staticDhRe.test(o.name)) {
        staticDownholeObjs.push(o);
      }
      if (o.name === "BHA_Assembly") {
        extraSpinObjs.push({ obj: o, baseRotX: o.rotation.x });
      }
    });
  }

  // ---------- State ----------
  let active = false;
  let playing = false;
  let speed = 1;
  let halfPipe = true;
  let progress = 0.08; // start mid-Surface Hole drilling so activating immediately shows live action
  let spinPhase = 0;
  let flowPhase = 0;
  let drumAngle = 0;

  const status: SequenceStatus = {
    active: false,
    playing: false,
    speed: 1,
    halfPipe: true,
    progress: 0.08,
    stageIndex: 0,
    stageLabel: SEQUENCE_STAGES[0].label,
    action: "Drilling",
    depthM: 280,
    toolSizeLabel: SEQUENCE_STAGES[0].toolSizeLabel,
    standNumber: 10,
    rackedStands: 0,
    focusY: -28,
  };

  function rebuildShellGeometries(openHalf: boolean) {
    const swap = (m: Mesh, r: number, segs = 28) => {
      m.geometry.dispose();
      m.geometry = makeShell(r, r, openHalf, segs);
    };
    for (const sm of strataMeshes) swap(sm, 8.5, 24);
    swap(holeSurf, 3.11);
    swap(holeInter, 2.223);
    swap(holeMain, 1.59);
    swap(cemSurf, 2.96);
    swap(cemInter, 2.12);
    swap(cemMain, 1.50);
    swap(casSurf, 2.445);
    swap(casInter, 1.778);
    swap(casMain, 1.143);

    for (const [shoe, r, t] of [[shoeSurf, 2.445, 0.14], [shoeInter, 1.778, 0.13], [shoeMain, 1.143, 0.11]] as [Mesh, number, number][]) {
      shoe.geometry.dispose();
      shoe.geometry = new TorusGeometry(r, t, 10, 24, openHalf ? Math.PI : Math.PI * 2);
    }

    // When full 360° pipe mode is chosen, make outer shells semi-transparent so the inside still reads
    for (const m of [holeWallMat, cementMat, casingSurfMat, casingInterMat, casingMainMat, ...strataMats]) {
      m.transparent = !openHalf;
      m.opacity = openHalf ? 1.0 : 0.42;
      m.depthWrite = openHalf;
      m.needsUpdate = true;
    }
  }

  function restoreRig() {
    for (const t of topDriveObjs) t.obj.position.y = t.baseY;
    for (const d of drawworksObjs) {
      d.obj.position.copy(d.basePos);
      d.obj.rotation.x = d.baseRotX;
    }
    for (const o of staticDownholeObjs) o.visible = true;
  }

  function applyPose(dt: number, spinEnabled: boolean, flowEnabled: boolean) {
    const clamped = Math.max(0, Math.min(0.9999, progress));
    const stageFloat = clamped * SEQUENCE_STAGES.length;
    const stageIndex = Math.min(SEQUENCE_STAGES.length - 1, Math.floor(stageFloat));
    const localT = stageFloat - stageIndex; // 0..1 within current stage
    const st = SEQUENCE_STAGES[stageIndex];

    // Defaults for each telescoping section
    let surfHoleY = -0.5;
    let surfCasY = -0.5;
    let surfCemY = -0.5;
    let interHoleY = -60;
    let interCasY = -0.5;
    let interCemY = -60;
    let mainHoleY = -140;
    let mainCasY = -0.5;
    let mainCemY = -140;

    let showDrillString = false;
    let bitY = -1;
    let bitScaleR = 1.0;
    let action: SequenceAction = "Drilling";
    let depthM = 0;
    let rackedCount = 0;
    let topDriveCycle = 0; // -1..+1 relative to neutral

    if (stageIndex === 0) {
      // Stage 1: Drill Surface Hole (0 -> 600 m, 311 mm)
      action = "Drilling";
      showDrillString = true;
      bitY = st.fromY + (st.toY - st.fromY) * localT;
      surfHoleY = bitY;
      depthM = st.fromDepthM + (st.toDepthM - st.fromDepthM) * localT;
      bitScaleR = 3.11 / 1.59;
      // 6 smooth pipe-connection cycles during surface drilling
      const cyc = (localT * 6) % 1;
      topDriveCycle = cyc < 0.82 ? 1 - (cyc / 0.82) * 2 : -1 + ((cyc - 0.82) / 0.18) * 2;
      rackedCount = 0;
    } else if (stageIndex === 1) {
      // Stage 2: Trip Out, Run 9-5/8" Surface Casing, Cement
      surfHoleY = -60;
      if (localT < 0.36) {
        const u = localT / 0.36;
        action = "Tripping Out";
        showDrillString = true;
        bitY = -60 + 59 * u;
        depthM = 600 * (1 - u);
        bitScaleR = 3.11 / 1.59;
        rackedCount = Math.round(u * 8);
        topDriveCycle = Math.sin(u * Math.PI * 12);
      } else if (localT < 0.76) {
        const u = (localT - 0.36) / 0.40;
        action = "Running Casing";
        surfCasY = -1 + (-60 - -1) * u;
        bitY = surfCasY;
        depthM = 600 * u;
        rackedCount = 8;
        const cyc = (u * 5) % 1;
        topDriveCycle = 1 - cyc * 2;
      } else {
        const u = (localT - 0.76) / 0.24;
        action = "Cementing";
        surfCasY = -60;
        surfCemY = -60 + 59.5 * u; // cement rises from shoe up annulus
        bitY = -60;
        depthM = 600;
        rackedCount = 8;
        topDriveCycle = -0.6;
      }
    } else if (stageIndex === 2) {
      // Stage 3: Drill Intermediate Hole (600 -> 1400 m, 222 mm)
      surfHoleY = -60; surfCasY = -60; surfCemY = -0.5;
      showDrillString = true;
      bitScaleR = 2.223 / 1.59;
      if (localT < 0.22) {
        const u = localT / 0.22;
        action = "Tripping In";
        bitY = -1 + (-60 - -1) * u;
        depthM = 600 * u;
        rackedCount = Math.round((1 - u) * 8);
        topDriveCycle = -Math.sin(u * Math.PI * 8);
      } else {
        const u = (localT - 0.22) / 0.78;
        action = "Drilling";
        bitY = -60 + (-140 - -60) * u;
        interHoleY = bitY;
        depthM = 600 + 800 * u;
        rackedCount = 0;
        const cyc = (u * 8) % 1;
        topDriveCycle = cyc < 0.82 ? 1 - (cyc / 0.82) * 2 : -1 + ((cyc - 0.82) / 0.18) * 2;
      }
    } else if (stageIndex === 3) {
      // Stage 4: Trip Out, Run 7" Intermediate Casing, Cement
      surfHoleY = -60; surfCasY = -60; surfCemY = -0.5;
      interHoleY = -140;
      if (localT < 0.36) {
        const u = localT / 0.36;
        action = "Tripping Out";
        showDrillString = true;
        bitY = -140 + 139 * u;
        depthM = 1400 * (1 - u);
        bitScaleR = 2.223 / 1.59;
        rackedCount = Math.round(u * 16);
        topDriveCycle = Math.sin(u * Math.PI * 14);
      } else if (localT < 0.76) {
        const u = (localT - 0.36) / 0.40;
        action = "Running Casing";
        interCasY = -1 + (-140 - -1) * u;
        bitY = interCasY;
        depthM = 1400 * u;
        rackedCount = 16;
        const cyc = (u * 7) % 1;
        topDriveCycle = 1 - cyc * 2;
      } else {
        const u = (localT - 0.76) / 0.24;
        action = "Cementing";
        interCasY = -140;
        interCemY = -140 + 80 * u;
        bitY = -140;
        depthM = 1400;
        rackedCount = 16;
        topDriveCycle = -0.6;
      }
    } else if (stageIndex === 4) {
      // Stage 5: Drill Main Hole (1400 -> 2800 m, 159 mm)
      surfHoleY = -60; surfCasY = -60; surfCemY = -0.5;
      interHoleY = -140; interCasY = -140; interCemY = -60;
      showDrillString = true;
      bitScaleR = 1.0;
      if (localT < 0.22) {
        const u = localT / 0.22;
        action = "Tripping In";
        bitY = -1 + (-140 - -1) * u;
        depthM = 1400 * u;
        rackedCount = Math.round((1 - u) * 16);
        topDriveCycle = -Math.sin(u * Math.PI * 10);
      } else {
        const u = (localT - 0.22) / 0.78;
        action = "Drilling";
        bitY = -140 + (-220 - -140) * u;
        mainHoleY = bitY;
        depthM = 1400 + 1400 * u;
        rackedCount = 0;
        const cyc = (u * 10) % 1;
        topDriveCycle = cyc < 0.82 ? 1 - (cyc / 0.82) * 2 : -1 + ((cyc - 0.82) / 0.18) * 2;
      }
    } else {
      // Stage 6: Trip Out, Run 4-1/2" Main Casing/Liner, Cement
      surfHoleY = -60; surfCasY = -60; surfCemY = -0.5;
      interHoleY = -140; interCasY = -140; interCemY = -60;
      mainHoleY = -220;
      if (localT < 0.36) {
        const u = localT / 0.36;
        action = "Tripping Out";
        showDrillString = true;
        bitY = -220 + 219 * u;
        depthM = 2800 * (1 - u);
        bitScaleR = 1.0;
        rackedCount = Math.round(u * MAX_RACKED_STANDS);
        topDriveCycle = Math.sin(u * Math.PI * 16);
      } else if (localT < 0.76) {
        const u = (localT - 0.36) / 0.40;
        action = "Running Casing";
        mainCasY = -1 + (-220 - -1) * u;
        bitY = mainCasY;
        depthM = 2800 * u;
        rackedCount = MAX_RACKED_STANDS;
        const cyc = (u * 8) % 1;
        topDriveCycle = 1 - cyc * 2;
      } else {
        const u = (localT - 0.76) / 0.24;
        action = "Cementing";
        mainCasY = -220;
        mainCemY = -220 + 80 * u;
        bitY = -220;
        depthM = 2800;
        rackedCount = MAX_RACKED_STANDS;
        topDriveCycle = -0.6;
      }
    }

    // Apply telescoping wellbore spans
    spanY(holeSurf, -0.5, surfHoleY);
    spanY(casSurf, -0.5, surfCasY);
    shoeSurf.visible = surfCasY < -2;
    shoeSurf.position.y = surfCasY;
    spanY(cemSurf, stageIndex > 1 ? -0.5 : surfCemY, stageIndex >= 1 && surfCasY < -58 ? -60 : -0.5);

    spanY(holeInter, -60, interHoleY);
    spanY(casInter, -0.5, interCasY);
    shoeInter.visible = interCasY < -2;
    shoeInter.position.y = interCasY;
    spanY(cemInter, stageIndex > 3 ? -60 : interCemY, stageIndex >= 3 && interCasY < -138 ? -140 : -60);

    spanY(holeMain, -140, mainHoleY);
    spanY(casMain, -0.5, mainCasY);
    shoeMain.visible = mainCasY < -2;
    shoeMain.position.y = mainCasY;
    spanY(cemMain, mainCemY, stageIndex === 5 && mainCasY < -218 ? -220 : -140);

    // Apply Drill String + Spinning Spiral MWD + Scaled Tricone Bit
    drillPipeMesh.visible = showDrillString && bitY < -10;
    if (drillPipeMesh.visible) spanY(drillPipeMesh, 8.8, bitY + 9.2);
    bhaRoot.visible = showDrillString;
    if (showDrillString) {
      bhaRoot.position.y = bitY + 0.9;
      bitGroup.scale.set(bitScaleR, Math.min(1.45, Math.max(0.95, bitScaleR * 0.85)), bitScaleR);
      const collarScale = Math.min(1.38, Math.max(0.92, bitScaleR * 0.78));
      mwdCollar.scale.set(collarScale, 1, collarScale);
      spiralGroup.scale.set(collarScale, 1, collarScale);
      if (spinEnabled && (action === "Drilling" || !playing)) {
        const rate = action === "Drilling" ? 3.8 * Math.max(0.5, speed) : 1.4;
        spinPhase += dt * rate;
        bhaRoot.rotation.y = spinPhase;
        for (const c of bitCones) c.rotation.y = -spinPhase * 2.2;
      }
    }

    // Apply animated mud flow beads inside the cutaway
    const showFlow = flowEnabled && (action === "Drilling" || action === "Cementing");
    flowGroup.visible = showFlow;
    if (showFlow) {
      flowPhase += dt * (1.8 * Math.max(0.5, speed));
      const topY = -1;
      const botY = Math.min(-10, bitY);
      const span = Math.max(10, topY - botY);
      for (let i = 0; i < downRings.length; i++) {
        const frac = (i / downRings.length + flowPhase * 0.14) % 1;
        downRings[i].position.set(0, topY - frac * span, 0.35);
      }
      for (let i = 0; i < upBeads.length; i++) {
        const frac = (i / upBeads.length + flowPhase * 0.11) % 1;
        const y = botY + frac * span;
        const r = y > -60 ? 1.85 : y > -140 ? 1.42 : 1.24;
        const ang = (i % 2 === 0 ? 0.35 : Math.PI - 0.35) + Math.sin(frac * 12 + i) * 0.15;
        upBeads[i].position.set(Math.cos(ang) * r, y, Math.sin(ang) * r * 0.45);
      }
    }

    // Apply Racked Pipe Stands in the Derrick Fingerboard
    for (let i = 0; i < stands.length; i++) stands[i].visible = i < rackedCount;

    // Apply Synced Top-Side Rig Motion (Top Drive/Swivel traveling vertically + Drawworks drum spinning!)
    const dy = topDriveCycle * 9.5; // +-9.5 m travel up & down the mast
    for (const t of topDriveObjs) t.obj.position.y = t.baseY + dy;

    if (playing) drumAngle += dt * (action === "Drilling" ? 2.8 : 5.2) * speed * (topDriveCycle >= 0 ? 1 : -1);
    for (const d of drawworksObjs) {
      // Rotate around drum center
      d.obj.rotation.x = d.baseRotX + drumAngle;
    }

    // Update live readout status
    status.active = active;
    status.playing = playing;
    status.speed = speed;
    status.halfPipe = halfPipe;
    status.progress = clamped;
    status.stageIndex = stageIndex;
    status.stageLabel = st.label;
    status.action = action;
    status.depthM = Math.round(depthM);
    status.toolSizeLabel = st.toolSizeLabel;
    status.standNumber = Math.max(1, Math.round(depthM / 27.5));
    status.rackedStands = rackedCount;
    status.focusY = bitY;
  }

  return {
    root,
    get active() { return active; },
    get halfPipe() { return halfPipe; },
    status,
    bindRig,
    setActive(on: boolean) {
      if (on === active) return;
      active = on;
      root.visible = on;
      if (on) {
        for (const o of staticDownholeObjs) o.visible = false;
        applyPose(0, true, true);
      } else {
        playing = false;
        status.active = false;
        status.playing = false;
        restoreRig();
      }
    },
    setPlaying(on: boolean) {
      if (on && !active) {
        active = true;
        root.visible = true;
        for (const o of staticDownholeObjs) o.visible = false;
      }
      if (on && progress >= 0.995) progress = 0;
      playing = on;
      status.playing = playing;
      status.active = active;
    },
    setSpeed(s: number) {
      speed = Math.max(0.25, Math.min(8, s));
      status.speed = speed;
    },
    setHalfPipe(on: boolean) {
      if (on === halfPipe) return;
      halfPipe = on;
      status.halfPipe = on;
      rebuildShellGeometries(on);
    },
    setProgress(p: number) {
      if (!active) {
        active = true;
        root.visible = true;
        for (const o of staticDownholeObjs) o.visible = false;
      }
      progress = Math.max(0, Math.min(0.9999, p));
      applyPose(0, true, true);
    },
    jumpToStage(stageIndex: number) {
      const idx = Math.max(0, Math.min(SEQUENCE_STAGES.length - 1, stageIndex));
      if (!active) {
        active = true;
        root.visible = true;
        for (const o of staticDownholeObjs) o.visible = false;
      }
      // Jump to 35% into that stage so the action (bit drilling or casing running) is immediately visible!
      const frac = SEQUENCE_STAGES[idx].kind === "casing" ? 0.58 : 0.38;
      progress = (idx + frac) / SEQUENCE_STAGES.length;
      applyPose(0, true, true);
    },
    update(dt: number, spinEnabled: boolean, flowEnabled: boolean) {
      // Even when sequence is OFF, spin the GLB's BHA_Assembly (spiral MWD/stabilizer behind TriconeBit) when spin is enabled!
      if (!active) {
        if (spinEnabled) {
          for (const ex of extraSpinObjs) ex.obj.rotation.x += dt * 1.6;
        }
        return;
      }
      if (playing) {
        progress += (dt * speed) / TOTAL_BASE_SECONDS;
        if (progress >= 0.9999) {
          progress = 0.9999;
          playing = false;
        }
      }
      applyPose(dt, spinEnabled, flowEnabled);
    },
    dispose() {
      restoreRig();
      root.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m.dispose();
      });
    },
  };
}
