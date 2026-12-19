// Real-time WebGL downhole bit-nozzle fluid jets & formation-matched rock-cuttings particle system.
// Uses pre-allocated Float32Arrays, reusable math temporaries, and THREE.InstancedMesh for zero per-frame
// heap allocations. Works along vertical, build-curve, and horizontal lateral wellbore sections.
import {
  NormalBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { getFormationUnitAtDepth } from "./formationWall";

export interface PathFrame {
  p: Vector3;
  t: Vector3;
  n: Vector3;
  b: Vector3;
}

export type SamplePathInto = (s: number, out: PathFrame) => void;

export interface DownholeFluidJetsInput {
  dt: number;
  active: boolean;
  playing: boolean;
  speed: number;
  spinEnabled: boolean;
  spinPhase: number;
  bitS: number;
  sTop: number;
  holeR: number;
  pipeR: number;
}

export interface DownholeFluidJets {
  readonly root: Group;
  /** Pre-populate jets & spiral cuttings at the current bit position (called on stage jump / progress scrub). */
  prewarm(bitS: number, sTop: number, holeR: number, pipeR: number, spinPhase: number): void;
  update(input: DownholeFluidJetsInput): void;
  dispose(): void;
}

const NOZZLE_COUNT = 3;
const JET_SPRAY_COUNT = 200;
const CUTTINGS_COUNT = 220;

const JET_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const JET_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform vec3 uColorCore;
  uniform vec3 uColorOuter;
  varying vec2 vUv;
  void main() {
    // vUv.y: 0 at nozzle mouth, 1 at bottomhole impingement flare
    float edgeIn = smoothstep(0.0, 0.10, vUv.y);
    float edgeOut = 1.0 - smoothstep(0.76, 1.0, vUv.y);
    float streak1 = 0.52 + 0.48 * sin(vUv.y * 24.0 - uTime * 26.0 + uPhase);
    float streak2 = 0.62 + 0.38 * sin(vUv.x * 18.85 + vUv.y * 12.0 - uTime * 19.0 - uPhase * 1.7);
    float core = (1.0 - vUv.y * 0.45) * streak1 * streak2;
    vec3 col = mix(uColorOuter, uColorCore, clamp(core * 1.15, 0.0, 1.0));
    float alpha = edgeIn * edgeOut * (0.52 + 0.40 * streak1 * streak2);
    gl_FragColor = vec4(col, alpha);
  }
`;

function makePrng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Faceted, jagged angular rock-cutting chip geometry (non-spherical). */
function createCuttingGeometry(): IcosahedronGeometry {
  const geo = new IcosahedronGeometry(1, 0);
  const pos = geo.getAttribute("position");
  const rand = makePrng(90210);
  const v = new Vector3();
  // Perturb identical vertices consistently by rounding key so faces stay watertight
  const cache = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${Math.round(v.x * 100)},${Math.round(v.y * 100)},${Math.round(v.z * 100)}`;
    let p = cache.get(key);
    if (!p) {
      const s = 0.72 + rand() * 0.52;
      p = [v.x * 1.18 * s, v.y * 0.68 * s, v.z * 0.96 * s];
      cache.set(key, p);
    }
    pos.setXYZ(i, p[0], p[1], p[2]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export function createDownholeFluidJets(samplePathInto: SamplePathInto): DownholeFluidJets {
  const root = new Group();
  root.name = "Downhole_FluidJets_And_Cuttings";
  root.visible = false;

  const rand = makePrng(20261219);

  // ---------- 1. Three high-velocity nozzle fluid jet cones ----------
  // Cylinder along +Y from y=0 (nozzle mouth) to y=1 (bottomhole impingement)
  const coneGeo = new CylinderGeometry(1.0, 0.22, 1.0, 12, 1, true);
  coneGeo.translate(0, 0.5, 0);
  const coneMats: ShaderMaterial[] = [];
  const coneMeshes: Mesh[] = [];
  for (let i = 0; i < NOZZLE_COUNT; i++) {
    const mat = new ShaderMaterial({
      vertexShader: JET_VERTEX,
      fragmentShader: JET_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      side: DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: i * 2.1 },
        uColorCore: { value: new Color("#d6fcff") },
        uColorOuter: { value: new Color("#00a8e8") },
      },
    });
    const mesh = new Mesh(coneGeo, mat);
    mesh.name = `Bit_Nozzle_Jet_${i + 1}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    root.add(mesh);
    coneMats.push(mat);
    coneMeshes.push(mesh);
  }

  // ---------- 2. Jet spray & bottomhole impingement fluid streaks ----------
  const sprayGeo = new CylinderGeometry(0.18, 0.48, 1.0, 6);
  const sprayMat = new MeshBasicMaterial({
    color: "#24dcff",
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    blending: NormalBlending,
  });
  const sprayMesh = new InstancedMesh(sprayGeo, sprayMat, JET_SPRAY_COUNT);
  sprayMesh.name = "Bit_Jet_Spray_Particles";
  sprayMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  sprayMesh.frustumCulled = false;
  sprayMesh.renderOrder = 9;
  root.add(sprayMesh);

  const spAge = new Float32Array(JET_SPRAY_COUNT);
  const spLife = new Float32Array(JET_SPRAY_COUNT);
  const spNozzle = new Uint8Array(JET_SPRAY_COUNT);
  const spAngleOff = new Float32Array(JET_SPRAY_COUNT);
  const spRadSpread = new Float32Array(JET_SPRAY_COUNT);
  const spSpeed = new Float32Array(JET_SPRAY_COUNT);

  function seedSpray(i: number, initialFrac: number) {
    spLife[i] = 0.55 + rand() * 0.45;
    spAge[i] = initialFrac * spLife[i];
    spNozzle[i] = i % NOZZLE_COUNT;
    spAngleOff[i] = (rand() - 0.5) * 0.85;
    spRadSpread[i] = 0.68 + rand() * 0.28;
    spSpeed[i] = 0.85 + rand() * 0.45;
  }
  for (let i = 0; i < JET_SPRAY_COUNT; i++) seedSpray(i, rand());

  // ---------- 3. Formation-matched angular rock cuttings ----------
  const cutGeo = createCuttingGeometry();
  const cutMat = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.04,
  });
  const cutMesh = new InstancedMesh(cutGeo, cutMat, CUTTINGS_COUNT);
  cutMesh.name = "Downhole_Rock_Cuttings";
  cutMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  cutMesh.frustumCulled = false;
  cutMesh.renderOrder = 5;
  root.add(cutMesh);

  const ctAge = new Float32Array(CUTTINGS_COUNT);
  const ctLife = new Float32Array(CUTTINGS_COUNT);
  const ctSpawnS = new Float32Array(CUTTINGS_COUNT);
  const ctBaseAngle = new Float32Array(CUTTINGS_COUNT);
  const ctSpiralRate = new Float32Array(CUTTINGS_COUNT);
  const ctRadFrac = new Float32Array(CUTTINGS_COUNT);
  const ctSize = new Float32Array(CUTTINGS_COUNT);
  const ctRotX = new Float32Array(CUTTINGS_COUNT);
  const ctRotY = new Float32Array(CUTTINGS_COUNT);
  const ctRotZ = new Float32Array(CUTTINGS_COUNT);
  const ctSpinX = new Float32Array(CUTTINGS_COUNT);
  const ctSpinY = new Float32Array(CUTTINGS_COUNT);
  const ctTravel = new Float32Array(CUTTINGS_COUNT);

  // Reusable zero-allocation math temporaries
  const UP_Y = new Vector3(0, 1, 0);
  const frameA: PathFrame = { p: new Vector3(), t: new Vector3(), n: new Vector3(), b: new Vector3() };
  const frameB: PathFrame = { p: new Vector3(), t: new Vector3(), n: new Vector3(), b: new Vector3() };
  const vOrigin = new Vector3();
  const vTarget = new Vector3();
  const vDir = new Vector3();
  const vPos = new Vector3();
  const vPrevPos = new Vector3();
  const vScale = new Vector3();
  const qTmp = new Quaternion();
  const eTmp = new Euler();
  const mTmp = new Matrix4();
  const cTmp = new Color();
  const cDark = new Color();
  const cBase = new Color();
  const cLight = new Color();

  let simTime = 0;
  let lastBitS = -999;
  let colorDirty = false;

  function assignCuttingColor(i: number, depthSceneUnits: number) {
    const unit = getFormationUnitAtDepth(depthSceneUnits);
    cDark.set(unit.dark);
    cBase.set(unit.base);
    cLight.set(unit.light);
    const r = rand();
    if (r < 0.35) {
      cTmp.copy(cDark).lerp(cBase, r / 0.35);
    } else {
      cTmp.copy(cBase).lerp(cLight, (r - 0.35) / 0.65);
    }
    // Slight brightness lift so dark shale chips still read cleanly against the dark borehole backing
    cTmp.offsetHSL(0, 0.02, 0.06);
    cutMesh.setColorAt(i, cTmp);
    colorDirty = true;
  }

  function spawnCutting(i: number, bitS: number, initialFrac: number, spinPhase: number) {
    ctLife[i] = 2.4 + rand() * 1.8;
    ctAge[i] = initialFrac * ctLife[i];
    ctSpawnS[i] = bitS;
    const nozzle = i % NOZZLE_COUNT;
    ctBaseAngle[i] = spinPhase + (nozzle * Math.PI * 2) / NOZZLE_COUNT + (rand() - 0.5) * 1.1;
    ctSpiralRate[i] = (3.6 + rand() * 2.4) * (rand() > 0.15 ? 1 : -0.6);
    ctRadFrac[i] = 0.25 + rand() * 0.72;
    ctSize[i] = 0.65 + rand() * 0.65;
    ctRotX[i] = rand() * Math.PI * 2;
    ctRotY[i] = rand() * Math.PI * 2;
    ctRotZ[i] = rand() * Math.PI * 2;
    ctSpinX[i] = (rand() - 0.5) * 6.0;
    ctSpinY[i] = (rand() - 0.5) * 6.0;
    ctTravel[i] = 10 + rand() * 14;
    samplePathInto(bitS, frameA);
    assignCuttingColor(i, Math.max(0, -frameA.p.y));
  }

  function updateAllTransforms(bitS: number, sTop: number, holeR: number, pipeR: number, spinPhase: number) {
    // 1. Update 3 nozzle jet cones — shoot clearly out past the bit cones to the bottomhole rock face
    const sNozzle = Math.max(sTop, bitS - holeR * 0.22);
    const sFace = bitS + holeR * 0.92;
    samplePathInto(sNozzle, frameA);
    samplePathInto(sFace, frameB);

    for (let i = 0; i < NOZZLE_COUNT; i++) {
      const a0 = spinPhase + (i * Math.PI * 2) / NOZZLE_COUNT;
      const a1 = a0 - 0.16;
      const r0 = holeR * 0.36;
      const r1 = holeR * 0.92;

      vOrigin
        .copy(frameA.p)
        .addScaledVector(frameA.n, Math.cos(a0) * r0)
        .addScaledVector(frameA.b, Math.sin(a0) * r0);

      vTarget
        .copy(frameB.p)
        .addScaledVector(frameB.n, Math.cos(a1) * r1)
        .addScaledVector(frameB.b, Math.sin(a1) * r1);

      vDir.subVectors(vTarget, vOrigin);
      const len = Math.max(0.05, vDir.length());
      vDir.divideScalar(len);

      const mesh = coneMeshes[i];
      mesh.position.copy(vOrigin);
      mesh.quaternion.setFromUnitVectors(UP_Y, vDir);
      const coneRad = Math.max(0.085, holeR * 0.27);
      mesh.scale.set(coneRad, len, coneRad);
      coneMats[i].uniforms.uTime.value = simTime;
    }

    // 2. Update jet spray & bottomhole impingement streaks
    const annInner = Math.max(pipeR * 1.12, holeR * 0.50);
    const annOuter = holeR * 0.94;
    const streakThick = Math.max(0.026, holeR * 0.062);

    for (let i = 0; i < JET_SPRAY_COUNT; i++) {
      const u = Math.min(0.999, spAge[i] / spLife[i]);
      const aBase = spinPhase + (spNozzle[i] * Math.PI * 2) / NOZZLE_COUNT + spAngleOff[i];

      let sCur: number;
      let rCur: number;
      let aCur: number;
      let sPrev: number;
      let rPrev: number;
      let aPrev: number;
      let streakLen: number;

      if (u < 0.28) {
        // High-speed downward jet from nozzle to bottomhole rock face
        const k = u / 0.28;
        const kPrev = Math.max(0, k - 0.18);
        sCur = bitS - holeR * 0.22 + holeR * 1.12 * k;
        sPrev = bitS - holeR * 0.22 + holeR * 1.12 * kPrev;
        rCur = holeR * (0.34 + (spRadSpread[i] * 0.90 - 0.34) * k);
        rPrev = holeR * (0.34 + (spRadSpread[i] * 0.90 - 0.34) * kPrev);
        aCur = aBase - k * 0.18;
        aPrev = aBase - kPrev * 0.18;
        streakLen = Math.max(0.16, holeR * 0.48);
      } else if (u < 0.54) {
        // Bottomhole impingement: radial flare & upward curl into the annulus
        const k = (u - 0.28) / 0.26;
        const kPrev = Math.max(0, k - 0.16);
        sCur = bitS + holeR * 0.90 - holeR * 1.55 * k * k;
        sPrev = bitS + holeR * 0.90 - holeR * 1.55 * kPrev * kPrev;
        rCur = holeR * (spRadSpread[i] * 0.90 + (0.96 - spRadSpread[i] * 0.90) * Math.sin(k * Math.PI * 0.5));
        rPrev = holeR * (spRadSpread[i] * 0.90 + (0.96 - spRadSpread[i] * 0.90) * Math.sin(kPrev * Math.PI * 0.5));
        aCur = aBase - 0.18 + k * 0.72;
        aPrev = aBase - 0.18 + kPrev * 0.72;
        streakLen = Math.max(0.14, holeR * 0.38);
      } else {
        // Turbulent upward sweep along the lower annulus
        const k = (u - 0.54) / 0.46;
        const kPrev = Math.max(0, k - 0.12);
        const sweepDist = Math.min(Math.max(1.2, bitS - sTop), holeR * 8.5);
        sCur = Math.max(sTop, bitS - holeR * 0.69 - sweepDist * k);
        sPrev = Math.max(sTop, bitS - holeR * 0.69 - sweepDist * kPrev);
        const rTarget = annInner + (annOuter - annInner) * (0.35 + 0.55 * (spRadSpread[i] - 0.68) / 0.28);
        rCur = rTarget;
        rPrev = rTarget;
        aCur = aBase + 0.47 + k * 2.4;
        aPrev = aBase + 0.47 + kPrev * 2.4;
        streakLen = Math.max(0.10, holeR * 0.30) * (1 - k * 0.55);
      }

      samplePathInto(sCur, frameA);
      vPos
        .copy(frameA.p)
        .addScaledVector(frameA.n, Math.cos(aCur) * rCur)
        .addScaledVector(frameA.b, Math.sin(aCur) * rCur);

      samplePathInto(sPrev, frameB);
      vPrevPos
        .copy(frameB.p)
        .addScaledVector(frameB.n, Math.cos(aPrev) * rPrev)
        .addScaledVector(frameB.b, Math.sin(aPrev) * rPrev);

      vDir.subVectors(vPos, vPrevPos);
      if (vDir.lengthSq() > 1e-6) {
        vDir.normalize();
        qTmp.setFromUnitVectors(UP_Y, vDir);
      } else {
        qTmp.setFromUnitVectors(UP_Y, frameA.t);
      }

      const fade = u < 0.08 ? u / 0.08 : u > 0.78 ? (1 - u) / 0.22 : 1;
      vScale.set(streakThick * fade, streakLen * fade, streakThick * fade);
      mTmp.compose(vPos, qTmp, vScale);
      sprayMesh.setMatrixAt(i, mTmp);
    }
    sprayMesh.instanceMatrix.needsUpdate = true;

    // 3. Update formation-matched angular rock cuttings spiraling up the annulus
    const cutAnnInner = Math.max(pipeR * 1.15, holeR * 0.54);
    const cutAnnOuter = holeR * 0.90;
    const baseChipR = Math.max(0.048, holeR * 0.115);

    for (let i = 0; i < CUTTINGS_COUNT; i++) {
      const u = Math.min(0.999, ctAge[i] / ctLife[i]);
      const maxAvail = Math.max(0.8, bitS - sTop - 0.3);
      const travel = Math.min(ctTravel[i], maxAvail);

      let sCur: number;
      let rCur: number;
      let aCur: number;

      if (u < 0.10) {
        // Blast outward from bottomhole rock face into the annulus
        const k = u / 0.10;
        sCur = bitS + holeR * 0.08 - holeR * 0.48 * k;
        const rStart = holeR * (0.38 + ctRadFrac[i] * 0.30);
        const rEnd = cutAnnInner + (cutAnnOuter - cutAnnInner) * ctRadFrac[i];
        rCur = rStart + (rEnd - rStart) * k;
        aCur = ctBaseAngle[i] + k * 0.55;
      } else {
        // Spiral upward along the wellbore spline tangent (works in vertical, curve, and lateral!)
        const k = (u - 0.10) / 0.90;
        sCur = Math.max(sTop, bitS - holeR * 0.40 - travel * k);
        const rBase = cutAnnInner + (cutAnnOuter - cutAnnInner) * ctRadFrac[i];
        const wobble = Math.sin(k * 12.0 + ctBaseAngle[i]) * (cutAnnOuter - cutAnnInner) * 0.14;
        rCur = Math.max(cutAnnInner, Math.min(cutAnnOuter, rBase + wobble));
        aCur = ctBaseAngle[i] + 0.55 + ctSpiralRate[i] * k * 2.2;
      }

      samplePathInto(sCur, frameA);
      vPos
        .copy(frameA.p)
        .addScaledVector(frameA.n, Math.cos(aCur) * rCur)
        .addScaledVector(frameA.b, Math.sin(aCur) * rCur);

      eTmp.set(
        ctRotX[i] + ctSpinX[i] * ctAge[i],
        ctRotY[i] + ctSpinY[i] * ctAge[i],
        ctRotZ[i] + ctSpinX[i] * 0.6 * ctAge[i],
      );
      qTmp.setFromEuler(eTmp);

      const fadeIn = u < 0.06 ? u / 0.06 : 1;
      const fadeOut = u > 0.85 ? (1 - u) / 0.15 : 1;
      const sc = baseChipR * ctSize[i] * Math.min(fadeIn, fadeOut);
      vScale.setScalar(sc);
      mTmp.compose(vPos, qTmp, vScale);
      cutMesh.setMatrixAt(i, mTmp);
    }
    cutMesh.instanceMatrix.needsUpdate = true;
    if (colorDirty && cutMesh.instanceColor) {
      cutMesh.instanceColor.needsUpdate = true;
      colorDirty = false;
    }
  }

  function prewarm(bitS: number, sTop: number, holeR: number, pipeR: number, spinPhase: number) {
    lastBitS = bitS;
    for (let i = 0; i < JET_SPRAY_COUNT; i++) seedSpray(i, rand());
    for (let i = 0; i < CUTTINGS_COUNT; i++) spawnCutting(i, bitS, rand(), spinPhase);
    updateAllTransforms(bitS, sTop, holeR, pipeR, spinPhase);
  }

  function update(input: DownholeFluidJetsInput) {
    root.visible = input.active;
    if (!input.active) return;

    // If bit jumped significantly (e.g. stage switch or timeline scrub), re-seed cuttings to match new formation!
    if (Math.abs(input.bitS - lastBitS) > 8) {
      prewarm(input.bitS, input.sTop, input.holeR, input.pipeR, input.spinPhase);
    }
    lastBitS = input.bitS;

    // Drive particle simulation rate from Speed (0.5x..4x) and Play/Pause state.
    // When paused on a drilling stage, keep a gentle live circulation so jets & cuttings stay legible while inspecting.
    const rate = Math.max(0.5, input.speed) * (input.playing ? 1.0 : 0.45);
    const step = Math.min(input.dt, 0.08) * rate;
    simTime += step;

    for (let i = 0; i < JET_SPRAY_COUNT; i++) {
      spAge[i] += step * spSpeed[i];
      if (spAge[i] >= spLife[i]) seedSpray(i, 0);
    }

    for (let i = 0; i < CUTTINGS_COUNT; i++) {
      ctAge[i] += step;
      if (ctAge[i] >= ctLife[i]) spawnCutting(i, input.bitS, 0, input.spinPhase);
    }

    updateAllTransforms(input.bitS, input.sTop, input.holeR, input.pipeR, input.spinPhase);
  }

  function dispose() {
    coneGeo.dispose();
    for (const m of coneMats) m.dispose();
    sprayGeo.dispose();
    sprayMat.dispose();
    cutGeo.dispose();
    cutMat.dispose();
  }

  return { root, prewarm, update, dispose };
}
