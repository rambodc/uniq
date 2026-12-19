// High-detail educational Mud Tanks & Solids-Control Equipment for the 3D drilling rig.
// Replaces the coarse GLB solids-control silhouettes and solid tank tops with:
// - See-through galvanized steel bar grating walkways (so you can see inside every pit)
// - Visible animated drilling fluid (mud) with subtle surface flow & agitator vortex swirls
// - 6 spinning Mud Agitators (motor, bevel gearbox, pedestal, shaft & submerged impellers)
// - 3 vibrating linear-motion Shale Shakers with possum-belly header & animated falling drill cuttings/sand
// - Upgraded Cuttings Bin / Skip with mounded granular drill cuttings pile
// - Vacuum Degasser, Desander (3x 10"/12" hydrocyclones), Desilter / Mud Cleaner (10x 4" cones + bottom screen),
//   and elevated Decanter Centrifuge — each individually clickable with clean framing.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";

export interface SolidsControlSystem {
  group: Group;
  /** Advance shaker vibration, agitator rotation, mud swirl, and falling drill cuttings. */
  update(dt: number, elapsed: number, animate: boolean): void;
}

interface ShakerBasketAnim {
  obj: Object3D;
  baseX: number;
  baseY: number;
  phase: number;
  amp: number;
}

interface CuttingsParticle {
  shakerIdx: number;
  t: number; // 0..1 along screen lip -> chute -> bin
  speed: number;
  zOff: number;
  scale: number;
  rotSpeed: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

interface SwirlRing {
  mesh: Mesh;
  speed: number;
}

/** Procedural crisp alpha-cutout steel bar grating texture so you can clearly see down into the mud tanks. */
function createGratingTexture(): CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);

  // Bearing bars (along X) — bright galvanized steel with subtle top bevel highlight
  const barStep = 36;
  const barW = 5;
  for (let y = 0; y < size; y += barStep) {
    ctx.fillStyle = "#9aa6b4";
    ctx.fillRect(0, y, size, barW);
    ctx.fillStyle = "#d5dee8";
    ctx.fillRect(0, y + 1, size, 2);
    ctx.fillStyle = "#5b6572";
    ctx.fillRect(0, y + barW - 1, size, 1);
  }

  // Twisted cross rods (along Z)
  const crossStep = 64;
  const crossW = 4;
  for (let x = 0; x < size; x += crossStep) {
    ctx.fillStyle = "#8592a1";
    ctx.fillRect(x, 0, crossW, size);
    ctx.fillStyle = "#c4cfd9";
    ctx.fillRect(x + 1, 0, 2, size);
  }

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Procedural fine stainless wire-mesh texture for shaker screen decks. */
function createScreenMeshTexture(): CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#48443d";
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "#8f98a3";
  ctx.lineWidth = 1.4;
  for (let i = 0; i < size; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  ctx.strokeStyle = "#2b3038";
  ctx.lineWidth = 5;
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = 8;
  return tex;
}

/** Procedural warm bentonite / barite drilling fluid texture with gentle flow streaks. */
function createDrillingMudTexture(): CanvasTexture {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#7c5b3b");
  grad.addColorStop(0.5, "#8b6742");
  grad.addColorStop(1, "#6f5032");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 42; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    const rx = 38 + (i % 5) * 18;
    const ry = 10 + (i % 4) * 6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((i % 7) * 0.14 - 0.4);
    ctx.fillStyle = i % 2 === 0 ? "rgba(176,138,94,0.16)" : "rgba(74,48,26,0.18)";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(2, 6);
  tex.anisotropy = 4;
  return tex;
}

/** Procedural subtle concentric vortex swirl ring texture for fluid around spinning agitators. */
function createSwirlTexture(): CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);

  for (let arm = 0; arm < 4; arm++) {
    ctx.save();
    ctx.rotate((arm * Math.PI) / 2);
    ctx.strokeStyle = "rgba(218, 184, 138, 0.48)";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let a = 0.25; a < 3.4; a += 0.12) {
      const r = 14 + a * 28;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (a === 0.25) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Procedural white circular pressure/vacuum gauge dial with black ticks and red needle. */
function createGaugeFaceTexture(label: string): CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f4f6f9";
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 5;
  ctx.stroke();

  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = i >= 8 ? "#dc2626" : "#334155";
    ctx.lineWidth = i % 2 === 0 ? 3.5 : 2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40);
    ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
    ctx.stroke();
  }

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 16px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 64, 96);

  ctx.strokeStyle = "#dc2626";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 64);
  ctx.lineTo(64 + Math.cos(-0.6) * 42, 64 + Math.sin(-0.6) * 42);
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(64, 64, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makePart(
  geo: BufferGeometry,
  mat: MeshStandardMaterial,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  name = "",
): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  if (name) m.name = name;
  return m;
}

/**
 * Strip only the opaque horizontal tank-top triangles from the GLB P1_grating mesh so we keep
 * the original end stairways intact while replacing the tank tops with see-through bar grating.
 */
function stripTankTopGrating(mesh: Mesh, zMin: number, zMax: number) {
  const src = mesh.geometry;
  const pos = src.getAttribute("position");
  if (!pos) return;
  const idx = src.getIndex();
  const kept: number[] = [];
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const yAvg = (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3;
    const zAvg = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3;
    if (yAvg > 2.74 && zAvg >= zMin - 0.05 && zAvg <= zMax + 0.05) continue;
    kept.push(i0, i1, i2);
  }
  if (kept.length === 0) {
    mesh.visible = false;
    return;
  }
  const cloned = src.clone();
  cloned.setIndex(kept);
  mesh.geometry = cloned;
}

export function buildSolidsControl(root: Object3D): SolidsControlSystem {
  const hideNodes = [
    "Shale_Shakers",
    "Cuttings_Bin",
    "Degasser",
    "Desander",
    "Desilter",
    "Centrifuge",
  ];
  for (const name of hideNodes) {
    const n = root.getObjectByName(name);
    if (n) n.visible = false;
  }

  const tankRanges: Record<string, [number, number]> = {
    MudTank_1: [6.4, 18.4],
    MudTank_2: [-6.0, 6.0],
    MudTank_3: [-18.4, -6.4],
  };
  for (const [tankName, [zMin, zMax]] of Object.entries(tankRanges)) {
    const tank = root.getObjectByName(tankName);
    if (!tank) continue;
    tank.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      const mName = mat?.name || "";
      if (mName === "P1_grating") {
        stripTankTopGrating(m, zMin, zMax);
      } else if (mName === "P1_tank") {
        stripTankTopGrating(m, zMin, zMax);
        if (mat && "side" in mat) (mat as MeshStandardMaterial).side = DoubleSide;
      } else if (mName === "P1_agit" || mName === "P1_steel_dark" || mName === "P1_chrome") {
        m.visible = false;
      }
    });
  }

  const group = new Group();
  group.name = "Solids_Control_System_HD";

  // Clean, realistic multi-light industrial materials (NO rust)
  const matSteelClean = new MeshStandardMaterial({ color: "#cfd6df", metalness: 0.65, roughness: 0.34 });
  const matSteelDark = new MeshStandardMaterial({ color: "#364152", metalness: 0.72, roughness: 0.38 });
  const matSteelMid = new MeshStandardMaterial({ color: "#64748b", metalness: 0.68, roughness: 0.36 });
  const matStainless = new MeshStandardMaterial({ color: "#dce4ee", metalness: 0.85, roughness: 0.22 });
  const matSafetyYellow = new MeshStandardMaterial({ color: "#eab308", metalness: 0.25, roughness: 0.42 });
  const matShakerBlue = new MeshStandardMaterial({ color: "#1d5fa8", metalness: 0.45, roughness: 0.36 });
  const matMotorTeal = new MeshStandardMaterial({ color: "#0f766e", metalness: 0.48, roughness: 0.36 });
  const matCycloneOrange = new MeshStandardMaterial({ color: "#ea580c", metalness: 0.32, roughness: 0.38 });
  const matDegasserBlue = new MeshStandardMaterial({ color: "#2563eb", metalness: 0.42, roughness: 0.36 });
  const matCentrifugeGreen = new MeshStandardMaterial({ color: "#15803d", metalness: 0.45, roughness: 0.36 });
  const matPipeGrey = new MeshStandardMaterial({ color: "#94a3b8", metalness: 0.72, roughness: 0.3 });
  const matValveRed = new MeshStandardMaterial({ color: "#dc2626", metalness: 0.35, roughness: 0.4 });
  const matBinSlate = new MeshStandardMaterial({ color: "#475569", metalness: 0.55, roughness: 0.44 });
  const matCuttings = new MeshStandardMaterial({ color: "#8c7256", metalness: 0.05, roughness: 0.88 });
  const matCuttingsWet = new MeshStandardMaterial({ color: "#6e553b", metalness: 0.08, roughness: 0.52 });

  const gratingTex = createGratingTexture();
  const matGrating = new MeshStandardMaterial({
    map: gratingTex,
    alphaTest: 0.42,
    transparent: false,
    side: DoubleSide,
    metalness: 0.72,
    roughness: 0.36,
  });

  const screenTex = createScreenMeshTexture();
  const matScreen = new MeshStandardMaterial({
    map: screenTex,
    metalness: 0.65,
    roughness: 0.42,
  });

  const mudTex = createDrillingMudTexture();
  const matMudFluid = new MeshStandardMaterial({
    map: mudTex,
    color: "#9a744c",
    metalness: 0.08,
    roughness: 0.26,
  });

  const swirlTex = createSwirlTexture();
  const matSwirl = new MeshStandardMaterial({
    map: swirlTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    roughness: 0.25,
    metalness: 0.05,
  });

  const gaugePsiMat = new MeshStandardMaterial({ map: createGaugeFaceTexture("PSI"), roughness: 0.25, metalness: 0.1 });
  const gaugeVacMat = new MeshStandardMaterial({ map: createGaugeFaceTexture("inHg"), roughness: 0.25, metalness: 0.1 });

  const shakerBaskets: ShakerBasketAnim[] = [];
  const agitatorSpinners: Object3D[] = [];
  const swirlRings: SwirlRing[] = [];

  // =========================================================================
  // A. SEE-THROUGH STEEL BAR GRATING WALKWAYS + VISIBLE DRILLING FLUID
  // =========================================================================
  const walkwayGroup = new Group();
  walkwayGroup.name = "MudTank_Grating_Walkway";
  const fluidGroup = new Group();
  fluidGroup.name = "MudTank_Drilling_Fluid";

  const tankSpecs: { name: string; zMin: number; zMax: number }[] = [
    { name: "Tank1", zMin: 6.4, zMax: 18.4 },
    { name: "Tank2", zMin: -6.0, zMax: 6.0 },
    { name: "Tank3", zMin: -18.4, zMax: -6.4 },
  ];

  for (const tk of tankSpecs) {
    const len = tk.zMax - tk.zMin;
    const zMid = (tk.zMin + tk.zMax) / 2;

    const gTexClone = gratingTex.clone();
    gTexClone.needsUpdate = true;
    gTexClone.repeat.set(3.2, len * 1.15);
    const gMat = matGrating.clone();
    gMat.map = gTexClone;
    const grate = new Mesh(new PlaneGeometry(2.86, len - 0.12), gMat);
    grate.rotation.x = -Math.PI / 2;
    grate.position.set(11.5, 2.825, zMid);
    grate.receiveShadow = true;
    grate.castShadow = false;
    grate.name = "MudTank_Grating_" + tk.name;
    walkwayGroup.add(grate);

    const sideBeamGeo = new BoxGeometry(0.08, 0.09, len);
    walkwayGroup.add(makePart(sideBeamGeo, matSteelDark, 10.06, 2.81, zMid));
    walkwayGroup.add(makePart(sideBeamGeo, matSteelDark, 12.94, 2.81, zMid));
    const kickGeo = new BoxGeometry(0.025, 0.11, len - 0.08);
    walkwayGroup.add(makePart(kickGeo, matSafetyYellow, 10.02, 2.89, zMid));
    walkwayGroup.add(makePart(kickGeo, matSafetyYellow, 12.98, 2.89, zMid));

    const joistGeo = new BoxGeometry(2.84, 0.075, 0.07);
    for (let z = tk.zMin + 0.06; z <= tk.zMax - 0.04; z += 2.0) {
      walkwayGroup.add(makePart(joistGeo, matSteelDark, 11.5, 2.785, z));
    }

    const mudSurface = new Mesh(new PlaneGeometry(2.82, len - 0.14), matMudFluid);
    mudSurface.rotation.x = -Math.PI / 2;
    mudSurface.position.set(11.5, 2.34, zMid);
    mudSurface.receiveShadow = true;
    mudSurface.name = "MudTank_Drilling_Fluid_" + tk.name;
    fluidGroup.add(mudSurface);

    const innerGlow = new Mesh(
      new BoxGeometry(2.8, 0.04, len - 0.16),
      new MeshStandardMaterial({ color: "#5e4329", roughness: 0.35, metalness: 0.05 }),
    );
    innerGlow.position.set(11.5, 2.30, zMid);
    fluidGroup.add(innerGlow);
  }
  group.add(walkwayGroup, fluidGroup);

  // =========================================================================
  // B. 6 HIGH-DETAIL SPINNING MUD AGITATORS (2 per tank, submerged impellers)
  // =========================================================================
  const agitatorZPositions = [17.35, 13.35, 5.0, -5.0, -14.4, -17.4];
  agitatorZPositions.forEach((zPos, idx) => {
    const ag = new Group();
    ag.name = "Mud_Agitator_" + (idx + 1);
    ag.userData.pickGroup = true;
    ag.position.set(11.5, 2.83, zPos);

    ag.add(makePart(new BoxGeometry(1.18, 0.07, 0.08), matSteelDark, 0, 0.035, -0.24));
    ag.add(makePart(new BoxGeometry(1.18, 0.07, 0.08), matSteelDark, 0, 0.035, 0.24));
    ag.add(makePart(new BoxGeometry(0.56, 0.04, 0.56), matSteelMid, 0, 0.09, 0));
    ag.add(makePart(new CylinderGeometry(0.14, 0.17, 0.26, 16), matSteelDark, 0, 0.24, 0));
    ag.add(makePart(new BoxGeometry(0.32, 0.28, 0.30), matMotorTeal, 0, 0.49, 0));
    ag.add(makePart(new CylinderGeometry(0.11, 0.11, 0.10, 14), matSteelDark, 0, 0.37, 0));
    ag.add(makePart(new CylinderGeometry(0.15, 0.15, 0.46, 16), matMotorTeal, -0.37, 0.50, 0, 0, 0, Math.PI / 2));
    ag.add(makePart(new CylinderGeometry(0.165, 0.155, 0.10, 16), matSteelDark, -0.62, 0.50, 0, 0, 0, Math.PI / 2));
    for (let f = -0.52; f <= -0.22; f += 0.075) {
      ag.add(makePart(new CylinderGeometry(0.165, 0.165, 0.015, 16), matMotorTeal, f, 0.50, 0, 0, 0, Math.PI / 2));
    }
    ag.add(makePart(new BoxGeometry(0.14, 0.10, 0.12), matSteelDark, -0.35, 0.67, 0));
    ag.add(makePart(new CylinderGeometry(0.085, 0.085, 0.12, 12), matSafetyYellow, -0.17, 0.50, 0, 0, 0, Math.PI / 2));

    const spinner = new Group();
    spinner.name = "Mud_Agitator_Spinner_" + (idx + 1);
    spinner.add(makePart(new CylinderGeometry(0.036, 0.036, 2.35, 12), matStainless, 0, -0.85, 0));
    for (const impY of [-0.56, -1.52]) {
      spinner.add(makePart(new CylinderGeometry(0.085, 0.085, 0.12, 12), matSteelDark, 0, impY, 0));
      for (let b = 0; b < 4; b++) {
        const ang = (b * Math.PI) / 2;
        const bladeHolder = new Group();
        bladeHolder.position.set(0, impY, 0);
        bladeHolder.rotation.y = ang;
        const blade = makePart(new BoxGeometry(0.44, 0.14, 0.025), matStainless, 0.25, 0, 0, 0.55, 0, 0);
        bladeHolder.add(blade);
        spinner.add(bladeHolder);
      }
    }
    ag.add(spinner);
    agitatorSpinners.push(spinner);

    const swirl = new Mesh(new PlaneGeometry(1.45, 1.45), matSwirl);
    swirl.rotation.x = -Math.PI / 2;
    swirl.position.set(11.5, 2.355, zPos);
    fluidGroup.add(swirl);
    swirlRings.push({ mesh: swirl, speed: idx % 2 === 0 ? 1.85 : -1.85 });

    group.add(ag);
  });

  // =========================================================================
  // C. VIBRATING SHALE SHAKERS (3x Linear-Motion) + FALLING DRILL CUTTINGS
  // =========================================================================
  const shakersGroup = new Group();
  shakersGroup.name = "Shale_Shakers_HD";
  shakersGroup.userData.pickGroup = true;

  shakersGroup.add(makePart(new BoxGeometry(3.85, 0.16, 4.35), matSteelDark, 11.8, 2.91, 10.18));
  shakersGroup.add(makePart(new BoxGeometry(0.68, 1.12, 4.28), matShakerBlue, 10.18, 3.55, 10.18));
  shakersGroup.add(makePart(new BoxGeometry(0.72, 0.06, 4.32), matSteelDark, 10.18, 4.13, 10.18));
  shakersGroup.add(makePart(new CylinderGeometry(0.20, 0.20, 0.42, 16), matPipeGrey, 9.76, 3.80, 10.18, 0, 0, Math.PI / 2));
  shakersGroup.add(makePart(new CylinderGeometry(0.26, 0.26, 0.05, 16), matSteelDark, 9.84, 3.80, 10.18, 0, 0, Math.PI / 2));
  for (const vz of [8.75, 10.18, 11.61]) {
    shakersGroup.add(makePart(new CylinderGeometry(0.025, 0.025, 0.26, 10), matStainless, 10.18, 4.26, vz));
    shakersGroup.add(makePart(new TorusGeometry(0.11, 0.018, 8, 16), matValveRed, 10.18, 4.38, vz, Math.PI / 2, 0, 0));
  }

  const shakerZs = [8.75, 10.18, 11.61];
  shakerZs.forEach((sz, idx) => {
    for (const [sx, dz] of [[10.75, -0.52], [10.75, 0.52], [13.15, -0.52], [13.15, 0.52]]) {
      shakersGroup.add(makePart(new CylinderGeometry(0.085, 0.085, 0.04, 12), matSteelDark, sx, 3.01, sz + dz));
      for (let c = 0; c < 4; c++) {
        shakersGroup.add(makePart(new TorusGeometry(0.062, 0.018, 6, 12), matSafetyYellow, sx, 3.06 + c * 0.055, sz + dz, Math.PI / 2, 0, 0));
      }
      shakersGroup.add(makePart(new CylinderGeometry(0.085, 0.085, 0.04, 12), matSteelDark, sx, 3.28, sz + dz));
    }

    const basket = new Group();
    basket.name = "Shaker_Basket_" + (idx + 1);
    basket.position.set(11.98, 3.44, sz);
    basket.rotation.z = -0.055;

    basket.add(makePart(new BoxGeometry(2.75, 0.44, 0.08), matShakerBlue, 0, 0.14, -0.56));
    basket.add(makePart(new BoxGeometry(2.75, 0.44, 0.08), matShakerBlue, 0, 0.14, 0.56));
    basket.add(makePart(new BoxGeometry(0.08, 0.42, 1.18), matShakerBlue, -1.36, 0.14, 0));
    basket.add(makePart(new BoxGeometry(0.46, 0.045, 1.12), matStainless, 1.54, -0.06, 0, 0, 0, -0.22));
    basket.add(makePart(new BoxGeometry(2.68, 0.04, 1.04), matScreen, 0, 0.02, 0));
    for (const wz of [-0.50, 0.50]) {
      basket.add(makePart(new BoxGeometry(2.62, 0.06, 0.04), matStainless, 0, 0.08, wz));
      for (const wx of [-0.85, 0, 0.85]) {
        basket.add(makePart(new BoxGeometry(0.10, 0.09, 0.07), matSafetyYellow, wx, 0.12, wz));
      }
    }
    basket.add(makePart(new BoxGeometry(1.15, 0.035, 0.96), matCuttingsWet, -0.65, 0.05, 0));
    basket.add(makePart(new BoxGeometry(1.30, 0.045, 0.96), matCuttings, 0.62, 0.055, 0));
    for (let k = -3; k <= 3; k++) {
      basket.add(makePart(
        new SphereGeometry(0.048 + (Math.abs(k) % 2) * 0.015, 7, 6),
        matCuttings,
        1.48 + (k % 2) * 0.08,
        -0.01,
        k * 0.14,
      ));
    }

    basket.add(makePart(new BoxGeometry(0.62, 0.16, 1.24), matSteelDark, -0.05, 0.44, 0));
    for (const mx of [-0.22, 0.14]) {
      basket.add(makePart(new CylinderGeometry(0.14, 0.14, 0.84, 14), matMotorTeal, mx, 0.64, 0, Math.PI / 2, 0, 0));
      basket.add(makePart(new CylinderGeometry(0.165, 0.165, 0.13, 14), matSafetyYellow, mx, 0.64, -0.45, Math.PI / 2, 0, 0));
      basket.add(makePart(new CylinderGeometry(0.165, 0.165, 0.13, 14), matSafetyYellow, mx, 0.64, 0.45, Math.PI / 2, 0, 0));
    }

    shakersGroup.add(basket);
    shakerBaskets.push({ obj: basket, baseX: basket.position.x, baseY: basket.position.y, phase: idx * 2.1, amp: 0.022 });
  });

  const chute = new Group();
  chute.position.set(13.94, 2.38, 10.18);
  chute.rotation.z = -0.96;
  chute.add(makePart(new BoxGeometry(2.15, 0.05, 4.18), matStainless, 0, 0, 0));
  chute.add(makePart(new BoxGeometry(2.15, 0.24, 0.06), matSteelDark, 0, 0.12, -2.09));
  chute.add(makePart(new BoxGeometry(2.15, 0.24, 0.06), matSteelDark, 0, 0.12, 2.09));
  chute.add(makePart(new BoxGeometry(1.98, 0.04, 3.96), matCuttings, 0, 0.035, 0));
  shakersGroup.add(chute);

  const PARTICLE_COUNT = 54;
  const particleGeo = new SphereGeometry(0.055, 6, 5);
  const particleInst = new InstancedMesh(particleGeo, matCuttings, PARTICLE_COUNT);
  particleInst.instanceMatrix.setUsage(DynamicDrawUsage);
  particleInst.castShadow = true;
  particleInst.name = "Shaker_Cuttings_Stream";
  const particleColors = [new Color("#8c7256"), new Color("#a18463"), new Color("#6e5a44"), new Color("#b39674")];
  const cuttingsParticles: CuttingsParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const shakerIdx = i % 3;
    particleInst.setColorAt(i, particleColors[i % particleColors.length]);
    cuttingsParticles.push({
      shakerIdx,
      t: (i / PARTICLE_COUNT + (i % 7) * 0.07) % 1,
      speed: 0.42 + (i % 5) * 0.06,
      zOff: ((i * 0.37) % 0.84) - 0.42,
      scale: 0.65 + (i % 4) * 0.28,
      rotSpeed: 2.0 + (i % 3) * 1.4,
      rotX: i * 0.7,
      rotY: i * 1.1,
      rotZ: i * 0.4,
    });
  }
  if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
  shakersGroup.add(particleInst);
  group.add(shakersGroup);

  // =========================================================================
  // D. UPGRADED CUTTINGS BIN / SKIP (granular cuttings/sand pile)
  // =========================================================================
  const binGroup = new Group();
  binGroup.name = "Cuttings_Bin_HD";
  binGroup.userData.pickGroup = true;
  binGroup.position.set(14.72, 0, 10.18);
  binGroup.scale.set(0.84, 1, 1);

  binGroup.add(makePart(new BoxGeometry(2.04, 0.12, 4.62), matSteelDark, 0, 0.06, 0));
  binGroup.add(makePart(new BoxGeometry(0.10, 1.32, 4.62), matBinSlate, -0.97, 0.72, 0));
  binGroup.add(makePart(new BoxGeometry(0.10, 1.32, 4.62), matBinSlate, 0.97, 0.72, 0));
  binGroup.add(makePart(new BoxGeometry(2.04, 1.32, 0.10), matBinSlate, 0, 0.72, -2.26));
  binGroup.add(makePart(new BoxGeometry(2.04, 1.32, 0.10), matBinSlate, 0, 0.72, 2.26));
  binGroup.add(makePart(new BoxGeometry(2.12, 0.08, 0.09), matSafetyYellow, 0, 1.39, -2.26));
  binGroup.add(makePart(new BoxGeometry(2.12, 0.08, 0.09), matSafetyYellow, 0, 1.39, 2.26));
  binGroup.add(makePart(new BoxGeometry(0.09, 0.08, 4.68), matSafetyYellow, -0.97, 1.39, 0));
  binGroup.add(makePart(new BoxGeometry(0.09, 0.08, 4.68), matSafetyYellow, 0.97, 1.39, 0));
  for (let rz = -1.6; rz <= 1.61; rz += 0.8) {
    binGroup.add(makePart(new BoxGeometry(0.06, 1.24, 0.08), matSteelDark, 1.03, 0.70, rz));
    binGroup.add(makePart(new BoxGeometry(0.06, 1.24, 0.08), matSteelDark, -1.03, 0.70, rz));
  }
  binGroup.add(makePart(new BoxGeometry(1.84, 0.86, 4.40), matCuttingsWet, 0, 0.55, 0));
  // Irregular granular cuttings & sand heap (displaced vertices so it reads as rough drilled rock cuttings)
  const heapGeo = new PlaneGeometry(1.82, 4.38, 14, 28);
  heapGeo.rotateX(-Math.PI / 2);
  const hp = heapGeo.getAttribute("position");
  for (let i = 0; i < hp.count; i++) {
    const hx = hp.getX(i);
    const hz = hp.getZ(i);
    // 3 natural peaks under the 3 shakers + rough granular rock noise
    let h = 0.14;
    for (const mz of [-1.43, 0, 1.43]) {
      const d2 = (hx + 0.12) * (hx + 0.12) * 1.4 + (hz - mz) * (hz - mz) * 0.9;
      h += Math.exp(-d2 * 1.35) * 0.44;
    }
    const edgeFade = Math.max(0, 1 - Math.max(Math.abs(hx) / 0.92, Math.abs(hz) / 2.2) ** 4);
    const noise = (Math.sin(hx * 17.3 + hz * 11.7) * 0.045 + Math.cos(hx * 29.1 - hz * 23.4) * 0.032) * edgeFade;
    hp.setY(i, 0.94 + h * edgeFade + noise);
  }
  heapGeo.computeVertexNormals();
  const heapMesh = new Mesh(heapGeo, matCuttings);
  heapMesh.castShadow = true;
  heapMesh.receiveShadow = true;
  binGroup.add(heapMesh);
  // Scattered angular rocky drill cuttings & sand clumps across the pile
  for (const mz of [-1.43, 0, 1.43]) {
    for (let c = 0; c < 14; c++) {
      const a = (c / 14) * Math.PI * 2 + mz;
      const r = 0.14 + (c % 4) * 0.16;
      const chunk = makePart(
        new BoxGeometry(0.11 + (c % 3) * 0.035, 0.07 + (c % 2) * 0.03, 0.09 + ((c + 1) % 3) * 0.03),
        c % 3 === 0 ? matCuttingsWet : matCuttings,
        -0.12 + Math.cos(a) * r,
        1.42 - r * 0.36 + (c % 2) * 0.03,
        mz + Math.sin(a) * r,
        c * 0.5,
        c * 0.8,
        c * 0.3,
      );
      binGroup.add(chunk);
    }
  }
  group.add(binGroup);

  // =========================================================================
  // E. VACUUM DEGASSER (Tank 1, z: 14.3 .. 16.1)
  // =========================================================================
  const degasser = new Group();
  degasser.name = "Vacuum_Degasser_HD";
  degasser.userData.pickGroup = true;
  degasser.position.set(11.55, 2.83, 15.20);

  degasser.add(makePart(new BoxGeometry(1.85, 0.12, 1.65), matSteelDark, 0, 0.06, 0));
  degasser.add(makePart(new CylinderGeometry(0.56, 0.56, 1.72, 24), matDegasserBlue, 0.24, 1.08, 0));
  degasser.add(makePart(new SphereGeometry(0.56, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), matDegasserBlue, 0.24, 1.94, 0));
  degasser.add(makePart(new CylinderGeometry(0.62, 0.62, 0.06, 24), matSteelClean, 0.24, 1.94, 0));
  degasser.add(makePart(new CylinderGeometry(0.62, 0.62, 0.06, 24), matSteelClean, 0.24, 0.24, 0));
  for (const [lx, lz] of [[-0.25, -0.35], [-0.25, 0.35], [0.72, -0.35], [0.72, 0.35]]) {
    degasser.add(makePart(new CylinderGeometry(0.045, 0.045, 0.28, 10), matSteelDark, lx, 0.18, lz));
  }
  degasser.add(makePart(new CylinderGeometry(0.22, 0.22, 0.10, 16), matSteelClean, 0.24, 1.05, 0.55, Math.PI / 2, 0, 0));
  degasser.add(makePart(new CylinderGeometry(0.14, 0.14, 0.06, 16), matStainless, 0.24, 1.05, 0.60, Math.PI / 2, 0, 0));
  degasser.add(makePart(new CylinderGeometry(0.14, 0.14, 0.06, 18), matSteelDark, 0.24, 1.58, 0.60, Math.PI / 2, 0, 0));
  degasser.add(makePart(new CylinderGeometry(0.125, 0.125, 0.02, 18), gaugeVacMat, 0.24, 1.58, 0.635, Math.PI / 2, 0, 0));
  degasser.add(makePart(new BoxGeometry(0.76, 0.10, 0.72), matSteelDark, -0.50, 0.17, 0));
  degasser.add(makePart(new CylinderGeometry(0.18, 0.18, 0.52, 16), matMotorTeal, -0.56, 0.44, -0.14, 0, 0, Math.PI / 2));
  degasser.add(makePart(new CylinderGeometry(0.16, 0.16, 0.36, 16), matSteelMid, -0.52, 0.44, 0.22, 0, 0, Math.PI / 2));
  degasser.add(makePart(new BoxGeometry(0.12, 0.34, 0.54), matSafetyYellow, -0.25, 0.44, 0.04));
  degasser.add(makePart(new CylinderGeometry(0.085, 0.085, 1.45, 14), matPipeGrey, -0.45, -0.35, -0.48));
  degasser.add(makePart(new CylinderGeometry(0.085, 0.085, 1.35, 14), matPipeGrey, 0.62, -0.30, -0.52));
  degasser.add(makePart(new CylinderGeometry(0.065, 0.065, 0.78, 12), matPipeGrey, 0.24, 2.55, 0));
  degasser.add(makePart(new CylinderGeometry(0.065, 0.065, 0.85, 12), matPipeGrey, -0.15, 2.90, 0, 0, 0, Math.PI / 2));
  degasser.add(makePart(new CylinderGeometry(0.09, 0.09, 0.10, 12), matValveRed, 0.24, 2.38, 0));
  group.add(degasser);

  // =========================================================================
  // F. DESANDER (Tank 2, z: 1.75 .. 4.05 — 3x Large 10"/12" Hydrocyclones)
  // =========================================================================
  const desander = new Group();
  desander.name = "Desander_HD";
  desander.userData.pickGroup = true;
  desander.position.set(11.55, 2.83, 2.90);

  desander.add(makePart(new BoxGeometry(1.55, 0.10, 2.25), matSteelDark, 0, 0.05, 0));
  for (const lz of [-0.95, 0.95]) {
    desander.add(makePart(new BoxGeometry(0.09, 1.55, 0.09), matSteelDark, -0.48, 0.82, lz));
    desander.add(makePart(new BoxGeometry(0.09, 1.55, 0.09), matSteelDark, 0.48, 0.82, lz));
    desander.add(makePart(new BoxGeometry(1.04, 0.08, 0.08), matSteelDark, 0, 1.56, lz));
  }
  desander.add(makePart(new CylinderGeometry(0.11, 0.11, 2.18, 16), matPipeGrey, -0.44, 1.48, 0, Math.PI / 2, 0, 0));
  desander.add(makePart(new CylinderGeometry(0.11, 0.11, 1.45, 16), matPipeGrey, -0.44, 0.72, -1.04));
  desander.add(makePart(new TorusGeometry(0.11, 0.02, 8, 16), matValveRed, -0.62, 0.95, -1.04, 0, Math.PI / 2, 0));
  desander.add(makePart(new CylinderGeometry(0.12, 0.12, 0.05, 16), matSteelDark, -0.44, 1.72, 0.98, Math.PI / 2, 0, 0));
  desander.add(makePart(new CylinderGeometry(0.105, 0.105, 0.02, 16), gaugePsiMat, -0.44, 1.72, 1.01, Math.PI / 2, 0, 0));
  desander.add(makePart(new CylinderGeometry(0.12, 0.12, 2.18, 16), matPipeGrey, 0.46, 1.62, 0, Math.PI / 2, 0, 0));
  desander.add(makePart(new CylinderGeometry(0.12, 0.12, 1.90, 16), matPipeGrey, 0.46, 0.65, 1.04));

  for (const cz of [-0.66, 0, 0.66]) {
    desander.add(makePart(new CylinderGeometry(0.19, 0.19, 0.36, 18), matCycloneOrange, 0.02, 1.42, cz));
    desander.add(makePart(new CylinderGeometry(0.23, 0.23, 0.045, 18), matSteelClean, 0.02, 1.60, cz));
    desander.add(makePart(new CylinderGeometry(0.22, 0.22, 0.045, 18), matSteelClean, 0.02, 1.24, cz));
    desander.add(makePart(new CylinderGeometry(0.18, 0.048, 0.88, 18), matCycloneOrange, 0.02, 0.80, cz));
    desander.add(makePart(new CylinderGeometry(0.065, 0.042, 0.14, 14), matSteelDark, 0.02, 0.32, cz));
    desander.add(makePart(new CylinderGeometry(0.055, 0.055, 0.44, 12), matPipeGrey, -0.22, 1.48, cz, 0, 0, Math.PI / 2));
    desander.add(makePart(new CylinderGeometry(0.06, 0.06, 0.28, 12), matPipeGrey, 0.02, 1.74, cz));
    desander.add(makePart(new CylinderGeometry(0.06, 0.06, 0.48, 12), matPipeGrey, 0.24, 1.85, cz, 0, 0, Math.PI / 2));
    desander.add(makePart(new CylinderGeometry(0.06, 0.06, 0.24, 12), matPipeGrey, 0.46, 1.74, cz));
  }
  desander.add(makePart(new BoxGeometry(0.46, 0.12, 2.04), matStainless, 0.02, 0.18, 0, 0, 0, -0.10));
  desander.add(makePart(new BoxGeometry(0.38, 0.04, 1.92), matCuttings, 0.02, 0.24, 0, 0, 0, -0.10));
  group.add(desander);

  // =========================================================================
  // G. DESILTER / MUD CLEANER (Tank 2, z: -3.90 .. -0.45 — 10x 4" Cones + Bottom Shaker)
  // =========================================================================
  const desilter = new Group();
  desilter.name = "Desilter_MudCleaner_HD";
  desilter.userData.pickGroup = true;
  desilter.position.set(11.60, 2.83, -2.18);

  desilter.add(makePart(new BoxGeometry(1.75, 0.10, 3.28), matSteelDark, 0, 0.05, 0));
  for (const [px, pz] of [[-0.68, -1.48], [0.68, -1.48], [-0.68, 1.48], [0.68, 1.48]]) {
    desilter.add(makePart(new BoxGeometry(0.08, 1.72, 0.08), matSteelDark, px, 0.92, pz));
  }
  desilter.add(makePart(new BoxGeometry(1.44, 0.08, 0.08), matSteelDark, 0, 1.76, -1.48));
  desilter.add(makePart(new BoxGeometry(1.44, 0.08, 0.08), matSteelDark, 0, 1.76, 1.48));

  for (const [sx, sz] of [[-0.56, -1.15], [0.56, -1.15], [-0.56, 1.15], [0.56, 1.15]]) {
    desilter.add(makePart(new CylinderGeometry(0.06, 0.06, 0.18, 10), matSafetyYellow, sx, 0.19, sz));
  }
  const mcBasket = new Group();
  mcBasket.position.set(0, 0.36, 0);
  mcBasket.rotation.z = -0.04;
  mcBasket.add(makePart(new BoxGeometry(1.36, 0.24, 2.68), matShakerBlue, 0, 0, 0));
  mcBasket.add(makePart(new BoxGeometry(1.22, 0.05, 2.52), matScreen, 0, 0.11, 0));
  mcBasket.add(makePart(new BoxGeometry(1.12, 0.03, 2.38), matCuttingsWet, 0.04, 0.14, 0));
  mcBasket.add(makePart(new BoxGeometry(0.32, 0.04, 2.46), matStainless, 0.78, 0.07, 0, 0, 0, -0.22));
  mcBasket.add(makePart(new CylinderGeometry(0.09, 0.09, 0.48, 12), matMotorTeal, 0, 0.24, 1.38, 0, 0, Math.PI / 2));
  desilter.add(mcBasket);
  shakerBaskets.push({ obj: mcBasket, baseX: mcBasket.position.x, baseY: mcBasket.position.y, phase: 1.3, amp: 0.012 });

  desilter.add(makePart(new CylinderGeometry(0.09, 0.09, 2.75, 14), matPipeGrey, 0, 1.48, 0, Math.PI / 2, 0, 0));
  desilter.add(makePart(new CylinderGeometry(0.11, 0.11, 2.75, 14), matPipeGrey, 0, 1.82, 0, Math.PI / 2, 0, 0));
  desilter.add(makePart(new CylinderGeometry(0.11, 0.11, 0.05, 16), matSteelDark, 0, 1.66, 1.42, Math.PI / 2, 0, 0));
  desilter.add(makePart(new CylinderGeometry(0.095, 0.095, 0.02, 16), gaugePsiMat, 0, 1.66, 1.45, Math.PI / 2, 0, 0));

  for (const rowX of [-0.30, 0.30]) {
    for (let i = 0; i < 5; i++) {
      const cz = -1.04 + i * 0.52;
      desilter.add(makePart(new CylinderGeometry(0.085, 0.085, 0.20, 14), matCycloneOrange, rowX, 1.44, cz));
      desilter.add(makePart(new CylinderGeometry(0.082, 0.028, 0.58, 14), matCycloneOrange, rowX, 1.05, cz));
      desilter.add(makePart(new CylinderGeometry(0.04, 0.025, 0.08, 10), matSteelDark, rowX, 0.74, cz));
      desilter.add(makePart(new CylinderGeometry(0.028, 0.028, 0.26, 10), matPipeGrey, rowX * 0.5, 1.48, cz, 0, 0, Math.PI / 2));
      desilter.add(makePart(new CylinderGeometry(0.032, 0.032, 0.30, 10), matPipeGrey, rowX, 1.68, cz));
      desilter.add(makePart(new CylinderGeometry(0.032, 0.032, 0.30, 10), matPipeGrey, rowX * 0.5, 1.82, cz, 0, 0, Math.PI / 2));
    }
  }
  group.add(desilter);

  // =========================================================================
  // H. DECANTER CENTRIFUGE (Tank 3, z: -12.35 .. -8.45)
  // =========================================================================
  const centrifuge = new Group();
  centrifuge.name = "Decanter_Centrifuge_HD";
  centrifuge.userData.pickGroup = true;
  centrifuge.position.set(11.55, 2.83, -10.40);

  centrifuge.add(makePart(new BoxGeometry(1.58, 0.10, 3.85), matSteelDark, 0, 0.05, 0));
  for (const [lx, lz] of [[-0.62, -1.72], [0.62, -1.72], [-0.62, 1.72], [0.62, 1.72], [-0.62, 0], [0.62, 0]]) {
    centrifuge.add(makePart(new BoxGeometry(0.09, 0.62, 0.09), matSteelDark, lx, 0.38, lz));
  }
  centrifuge.add(makePart(new BoxGeometry(1.48, 0.10, 3.70), matSteelMid, 0, 0.70, 0));

  centrifuge.add(makePart(new CylinderGeometry(0.42, 0.42, 1.38, 22), matStainless, 0, 1.18, 0.25, Math.PI / 2, 0, 0));
  centrifuge.add(makePart(new CylinderGeometry(0.24, 0.42, 0.84, 22), matStainless, 0, 1.18, -0.86, Math.PI / 2, 0, 0));
  for (const rz of [-1.24, -0.44, 0.25, 0.92]) {
    const rad = rz < -0.5 ? 0.28 : 0.46;
    centrifuge.add(makePart(new CylinderGeometry(rad, rad, 0.06, 20), matCentrifugeGreen, 0, 1.18, rz, Math.PI / 2, 0, 0));
  }
  centrifuge.add(makePart(new BoxGeometry(0.46, 0.42, 0.24), matCentrifugeGreen, 0, 0.96, 1.08));
  centrifuge.add(makePart(new BoxGeometry(0.46, 0.42, 0.24), matCentrifugeGreen, 0, 0.96, -1.36));

  centrifuge.add(makePart(new CylinderGeometry(0.22, 0.22, 0.68, 16), matCentrifugeGreen, 0.46, 1.02, 1.36, Math.PI / 2, 0, 0));
  centrifuge.add(makePart(new BoxGeometry(0.16, 0.14, 0.18), matSteelDark, 0.46, 1.28, 1.36));
  centrifuge.add(makePart(new CylinderGeometry(0.20, 0.20, 0.34, 16), matSteelDark, 0, 1.18, -1.58, Math.PI / 2, 0, 0));
  centrifuge.add(makePart(new CylinderGeometry(0.15, 0.15, 0.44, 14), matMotorTeal, -0.44, 0.98, -1.48, Math.PI / 2, 0, 0));
  centrifuge.add(makePart(new BoxGeometry(0.78, 0.48, 0.16), matSafetyYellow, 0.24, 1.10, 1.66));
  centrifuge.add(makePart(new BoxGeometry(0.68, 0.40, 0.14), matSafetyYellow, -0.22, 1.08, -1.78));

  centrifuge.add(makePart(new CylinderGeometry(0.055, 0.055, 1.40, 12), matPipeGrey, -0.58, 0.72, 1.56));
  centrifuge.add(makePart(new CylinderGeometry(0.055, 0.055, 0.60, 12), matPipeGrey, -0.30, 1.38, 1.56, 0, 0, Math.PI / 2));
  centrifuge.add(makePart(new TorusGeometry(0.09, 0.018, 8, 14), matValveRed, -0.58, 1.12, 1.56, 0, Math.PI / 2, 0));
  centrifuge.add(makePart(new CylinderGeometry(0.09, 0.09, 1.30, 14), matPipeGrey, 0, 0.22, 0.76));
  centrifuge.add(makePart(new BoxGeometry(0.36, 0.48, 0.36), matStainless, 0.38, 0.56, -1.04, 0, 0, 0.36));

  centrifuge.add(makePart(new BoxGeometry(0.34, 0.56, 0.44), matStainless, -0.64, 1.16, 0.32));
  centrifuge.add(makePart(new BoxGeometry(0.04, 0.18, 0.26), matSteelDark, -0.82, 1.24, 0.32));
  centrifuge.add(makePart(new SphereGeometry(0.024, 8, 8), new MeshStandardMaterial({ color: "#22c55e", emissive: "#16a34a", emissiveIntensity: 0.7 }), -0.82, 1.04, 0.24));
  centrifuge.add(makePart(new SphereGeometry(0.024, 8, 8), new MeshStandardMaterial({ color: "#f59e0b", emissive: "#d97706", emissiveIntensity: 0.5 }), -0.82, 1.04, 0.36));
  group.add(centrifuge);

  root.add(group);

  const tmpMat = new Matrix4();
  const tmpPos = new Vector3();
  const tmpScale = new Vector3();
  const tmpRotX = new Matrix4();
  const tmpRotY = new Matrix4();

  function updateParticles(dt: number, animate: boolean) {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = cuttingsParticles[i];
      if (animate) {
        p.t = (p.t + p.speed * dt) % 1;
        p.rotX += p.rotSpeed * dt;
        p.rotY += p.rotSpeed * 0.7 * dt;
      }
      const sz = shakerZs[p.shakerIdx] + p.zOff;
      if (p.t < 0.28) {
        const u = p.t / 0.28;
        tmpPos.set(13.40 + u * 0.28, 3.38 - u * 0.14 + Math.sin(u * Math.PI) * 0.03, sz);
      } else if (p.t < 0.82) {
        const u = (p.t - 0.28) / 0.54;
        tmpPos.set(13.68 + u * 0.98, 3.24 - u * 1.62, sz);
      } else {
        const u = (p.t - 0.82) / 0.18;
        tmpPos.set(14.66 + u * 0.38, 1.62 - u * u * 0.48, sz);
      }
      tmpScale.set(p.scale, p.scale * 0.82, p.scale * 0.92);
      tmpMat.makeTranslation(tmpPos.x, tmpPos.y, tmpPos.z);
      tmpRotX.makeRotationX(p.rotX);
      tmpRotY.makeRotationY(p.rotY);
      tmpMat.multiply(tmpRotX).multiply(tmpRotY);
      tmpMat.scale(tmpScale);
      particleInst.setMatrixAt(i, tmpMat);
    }
    particleInst.instanceMatrix.needsUpdate = true;
  }

  updateParticles(0, false);

  return {
    group,
    update(dt: number, elapsed: number, animate: boolean) {
      if (!animate) return;
      for (let i = 0; i < agitatorSpinners.length; i++) {
        agitatorSpinners[i].rotation.y += (i % 2 === 0 ? 2.4 : -2.4) * dt;
      }
      for (const s of swirlRings) {
        s.mesh.rotation.z += s.speed * dt;
      }
      mudTex.offset.y = (elapsed * 0.04) % 1;
      mudTex.offset.x = Math.sin(elapsed * 0.35) * 0.03;

      for (const sb of shakerBaskets) {
        const v = Math.sin(elapsed * 42 + sb.phase) * sb.amp;
        sb.obj.position.x = sb.baseX + v * 0.85;
        sb.obj.position.y = sb.baseY + v * 0.52;
      }

      updateParticles(dt, true);
    },
  };
}
