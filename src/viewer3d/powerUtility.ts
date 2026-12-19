// High-detail Rig Power & Utility Area upgrade:
// 1. Diesel-Electric Generator Sets (3x industrial gen-sets on I-beam skids with louvered radiators,
//    exhaust mufflers/stacks, side service doors, control cabinets & walkways)
// 2. SCR / VFD Power Control House (corrugated steel switchgear building, dual rooftop HVAC units,
//    transformer louvers, double doors, stairs with safety-yellow handrails, high-voltage placards)
// 3. Diesel Fuel Tank & Secondary Containment Berm (double-walled horizontal tank on steel saddles,
//    top catwalk & ladder, sight gauge, fuel transfer pump & filter skid, supply manifold to generators)
// 4. Overhead Power Cable Tray & Utility Bus (steel H-frame stanchions carrying armored HV cables to rig)
// 5. Koomey BOP Accumulator Unit (12 nitrogen-charged hydraulic bottles, pumps, gauges & crash frame)
// Clean industrial materials only — NO rust.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
} from "three";

function createLouverTexture(): CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, size, size);
  for (let y = 4; y < size; y += 12) {
    ctx.fillStyle = "#64748b";
    ctx.fillRect(6, y, size - 12, 5);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(6, y, size - 12, 2);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  return tex;
}

function createCorrugatedWallTexture(): CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#dde3ea";
  ctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += 16) {
    ctx.fillStyle = "#eef2f6";
    ctx.fillRect(x, 0, 6, size);
    ctx.fillStyle = "#bcc6d3";
    ctx.fillRect(x + 8, 0, 4, size);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

function createWarningSignTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 96;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#facc15";
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 120, 88);
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 18px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("DANGER", 64, 34);
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("HIGH", 64, 56);
  ctx.fillText("VOLTAGE", 64, 76);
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
): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function buildPowerUtilityArea(root: Object3D): Group {
  const hideNodes = [
    "Generator_Engines",
    "SCR_VFD_House",
    "SCR_Door_Window",
    "Fuel_Tank",
    "Power_Roof_Units_Berm",
    "Power_Skids",
    "Exhaust_CableTray",
    "Accumulator_Koomey",
  ];
  for (const name of hideNodes) {
    const n = root.getObjectByName(name);
    if (n) n.visible = false;
  }

  const group = new Group();
  group.name = "Power_Utility_Area_HD";

  const matSkidDark = new MeshStandardMaterial({ color: "#334155", metalness: 0.72, roughness: 0.38 });
  const matSteelMid = new MeshStandardMaterial({ color: "#64748b", metalness: 0.68, roughness: 0.34 });
  const matSteelLight = new MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.62, roughness: 0.32 });
  const matStainless = new MeshStandardMaterial({ color: "#e2e8f0", metalness: 0.84, roughness: 0.22 });
  const matGenGreen = new MeshStandardMaterial({ color: "#2d6a4f", metalness: 0.42, roughness: 0.36 });
  const matGenAccent = new MeshStandardMaterial({ color: "#1b4332", metalness: 0.48, roughness: 0.38 });
  const matYellow = new MeshStandardMaterial({ color: "#eab308", metalness: 0.26, roughness: 0.4 });
  const matHouseWall = new MeshStandardMaterial({ map: createCorrugatedWallTexture(), color: "#e5ebf2", metalness: 0.35, roughness: 0.42 });
  const matHouseRoof = new MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.5, roughness: 0.38 });
  const matLouver = new MeshStandardMaterial({ map: createLouverTexture(), metalness: 0.55, roughness: 0.42 });
  const matSign = new MeshStandardMaterial({ map: createWarningSignTexture(), roughness: 0.35, metalness: 0.1 });
  const matFuelWhite = new MeshStandardMaterial({ color: "#f1f5f9", metalness: 0.32, roughness: 0.32 });
  const matBermGrey = new MeshStandardMaterial({ color: "#94a3b8", metalness: 0.22, roughness: 0.74 });
  const matRed = new MeshStandardMaterial({ color: "#dc2626", metalness: 0.38, roughness: 0.36 });
  const matCableOrange = new MeshStandardMaterial({ color: "#ea580c", metalness: 0.2, roughness: 0.5 });
  const matCableBlack = new MeshStandardMaterial({ color: "#1e293b", metalness: 0.25, roughness: 0.55 });
  const matLedGreen = new MeshStandardMaterial({ color: "#22c55e", emissive: "#16a34a", emissiveIntensity: 0.8 });

  // =========================================================================
  // 1. THREE DIESEL-ELECTRIC GENERATOR SETS (x: -25.2 .. -14.8, z: -21 .. -12)
  // =========================================================================
  const gensGroup = new Group();
  gensGroup.name = "Generators_HD";
  gensGroup.userData.pickGroup = true;

  // Common oilfield skid pad runners under the 3 gen-sets
  gensGroup.add(makePart(new BoxGeometry(11.0, 0.18, 9.6), matSkidDark, -20.0, 0.09, -16.5));

  const genXs = [-23.4, -20.0, -16.6];
  genXs.forEach((gx) => {
    const g = new Group();
    g.position.set(gx, 0.18, -16.5);

    // Heavy twin I-beam skid rails
    g.add(makePart(new BoxGeometry(0.24, 0.26, 8.8), matSkidDark, -0.96, 0.13, 0));
    g.add(makePart(new BoxGeometry(0.24, 0.26, 8.8), matSkidDark, 0.96, 0.13, 0));
    g.add(makePart(new BoxGeometry(2.26, 0.12, 8.6), matSteelMid, 0, 0.28, 0));

    // Main acoustic diesel generator enclosure
    g.add(makePart(new BoxGeometry(2.12, 2.08, 7.6), matGenGreen, 0, 1.38, 0.1));
    // Roof trim cap
    g.add(makePart(new BoxGeometry(2.20, 0.10, 7.72), matGenAccent, 0, 2.46, 0.1));

    // Front louvered radiator grille + heavy shroud (facing +Z toward rig)
    g.add(makePart(new BoxGeometry(1.76, 1.56, 0.14), matSkidDark, 0, 1.36, 3.92));
    g.add(makePart(new BoxGeometry(1.62, 1.42, 0.06), matLouver, 0, 1.36, 3.99));

    // Rear alternator housing & louvered air intake (facing -Z)
    g.add(makePart(new CylinderGeometry(0.76, 0.76, 0.65, 20), matGenAccent, 0, 1.25, -3.88, Math.PI / 2, 0, 0));
    g.add(makePart(new BoxGeometry(1.42, 0.96, 0.08), matLouver, 0, 1.32, -4.18));

    // 4 recessed side access service doors with stainless handles on both sides
    for (const side of [-1, 1]) {
      for (const dz of [-2.4, -0.8, 0.8, 2.4]) {
        g.add(makePart(new BoxGeometry(0.04, 1.58, 1.28), matGenAccent, side * 1.07, 1.32, dz));
        g.add(makePart(new BoxGeometry(0.05, 0.18, 0.05), matStainless, side * 1.10, 1.30, dz + 0.44));
      }
      // Side upper ventilation louvers
      g.add(makePart(new BoxGeometry(0.05, 0.36, 2.4), matLouver, side * 1.07, 2.14, 1.4));
    }

    // Roof-mounted cylindrical exhaust silencer / muffler + tall vertical stack with angled rain cap
    g.add(makePart(new CylinderGeometry(0.32, 0.32, 2.4, 18), matStainless, 0, 2.86, 0.4, Math.PI / 2, 0, 0));
    g.add(makePart(new CylinderGeometry(0.14, 0.16, 1.65, 16), matStainless, 0, 3.68, -0.6));
    g.add(makePart(new CylinderGeometry(0.18, 0.18, 0.04, 16), matSkidDark, 0, 4.54, -0.58, 0.32, 0, 0));
    // Twin roof air-cleaner intake canisters
    g.add(makePart(new CylinderGeometry(0.20, 0.20, 0.72, 14), matSkidDark, -0.62, 2.74, -1.8, Math.PI / 2, 0, 0));
    g.add(makePart(new CylinderGeometry(0.20, 0.20, 0.72, 14), matSkidDark, 0.62, 2.74, -1.8, Math.PI / 2, 0, 0));

    // Digital engine control cabinet on front-right corner with status LED
    g.add(makePart(new BoxGeometry(0.54, 0.76, 0.22), matSteelLight, 0.62, 1.42, 3.96));
    g.add(makePart(new BoxGeometry(0.36, 0.26, 0.04), matSkidDark, 0.62, 1.56, 4.08));
    g.add(makePart(new SphereGeometry(0.03, 8, 8), matLedGreen, 0.48, 1.28, 4.08));
    g.add(makePart(new BoxGeometry(0.26, 0.20, 0.03), matSign, -0.68, 1.72, 3.96));

    // Safety-yellow step & handrail at front end
    g.add(makePart(new BoxGeometry(2.16, 0.06, 0.55), matSteelMid, 0, 0.32, 4.25));
    g.add(makePart(new BoxGeometry(0.05, 0.96, 0.05), matYellow, -1.04, 0.80, 4.48));
    g.add(makePart(new BoxGeometry(0.05, 0.96, 0.05), matYellow, 1.04, 0.80, 4.48));

    gensGroup.add(g);
  });
  group.add(gensGroup);

  // =========================================================================
  // 2. SCR / VFD POWER CONTROL HOUSE (x: -32.8 .. -29.2, z: -22 .. -10)
  // =========================================================================
  const scr = new Group();
  scr.name = "SCR_VFD_House_HD";
  scr.userData.pickGroup = true;
  scr.position.set(-31.0, 0, -16.0);

  // Heavy oilfield I-beam skid
  scr.add(makePart(new BoxGeometry(3.9, 0.36, 12.4), matSkidDark, 0, 0.18, 0));
  // Main corrugated steel electrical switchgear building
  scr.add(makePart(new BoxGeometry(3.6, 3.16, 12.0), matHouseWall, 0, 1.94, 0));
  // Roof parapet & clean overhang
  scr.add(makePart(new BoxGeometry(3.84, 0.18, 12.24), matHouseRoof, 0, 3.58, 0));
  // Accent safety stripe around upper wall
  scr.add(makePart(new BoxGeometry(3.64, 0.14, 12.04), matGenGreen, 0, 3.24, 0));

  // Dual Rooftop HVAC Cooling Units (critical for keeping SCR/VFD drives cool)
  for (const hz of [-3.2, 3.2]) {
    scr.add(makePart(new BoxGeometry(2.15, 0.92, 2.55), matSteelLight, 0, 4.12, hz));
    scr.add(makePart(new BoxGeometry(2.20, 0.08, 2.60), matSteelMid, 0, 4.60, hz));
    scr.add(makePart(new BoxGeometry(0.06, 0.64, 2.10), matLouver, 1.08, 4.12, hz));
    scr.add(makePart(new BoxGeometry(0.06, 0.64, 2.10), matLouver, -1.08, 4.12, hz));
    // Twin circular top condenser fan shrouds
    scr.add(makePart(new CylinderGeometry(0.46, 0.46, 0.12, 16), matSkidDark, 0, 4.68, hz - 0.58));
    scr.add(makePart(new CylinderGeometry(0.46, 0.46, 0.12, 16), matSkidDark, 0, 4.68, hz + 0.58));
  }

  // East-facing personnel doors, stair landing & safety-yellow handrails (facing generators)
  for (const dz of [-2.8, 2.4]) {
    scr.add(makePart(new BoxGeometry(0.08, 2.16, 1.10), matSteelMid, 1.81, 1.44, dz));
    scr.add(makePart(new BoxGeometry(0.06, 0.52, 0.54), matSkidDark, 1.84, 1.94, dz));
    scr.add(makePart(new BoxGeometry(0.06, 0.08, 0.72), matStainless, 1.86, 1.28, dz));
    // High-voltage warning placard beside each door
    scr.add(makePart(new BoxGeometry(0.04, 0.34, 0.44), matSign, 1.82, 1.82, dz + 0.88));
  }
  // Steel entry landing & steps on east side
  scr.add(makePart(new BoxGeometry(1.10, 0.12, 6.8), matSteelMid, 2.35, 0.42, -0.2));
  scr.add(makePart(new BoxGeometry(0.05, 1.05, 0.05), matYellow, 2.86, 0.96, -3.55));
  scr.add(makePart(new BoxGeometry(0.05, 1.05, 0.05), matYellow, 2.86, 0.96, 3.15));
  scr.add(makePart(new BoxGeometry(0.05, 0.05, 6.75), matYellow, 2.86, 1.46, -0.2));
  scr.add(makePart(new BoxGeometry(0.05, 0.05, 6.75), matYellow, 2.86, 0.96, -0.2));

  // Large transformer cooling louver bays on west side & ends
  for (const lz of [-3.6, 0, 3.6]) {
    scr.add(makePart(new BoxGeometry(0.08, 1.65, 2.2), matLouver, -1.82, 1.88, lz));
  }
  scr.add(makePart(new BoxGeometry(2.1, 1.35, 0.08), matLouver, 0, 1.92, 6.02));
  scr.add(makePart(new BoxGeometry(0.85, 0.56, 0.45), matSkidDark, 1.2, 2.85, 6.22)); // Power busway exit
  group.add(scr);

  // =========================================================================
  // 3. DIESEL FUEL TANK & SECONDARY CONTAINMENT BERM (x: -43 .. -34.4, z: -22.5 .. -9.5)
  // =========================================================================
  const fuel = new Group();
  fuel.name = "Fuel_Tank_HD";
  fuel.userData.pickGroup = true;
  fuel.position.set(-38.2, 0, -16.0);

  // Clean secondary containment berm (perimeter walls + sealed floor)
  fuel.add(makePart(new BoxGeometry(8.6, 0.10, 13.0), matBermGrey, -0.4, 0.05, 0));
  fuel.add(makePart(new BoxGeometry(8.6, 0.62, 0.34), matBermGrey, -0.4, 0.31, -6.33));
  fuel.add(makePart(new BoxGeometry(8.6, 0.62, 0.34), matBermGrey, -0.4, 0.31, 6.33));
  fuel.add(makePart(new BoxGeometry(0.34, 0.62, 13.0), matBermGrey, -4.53, 0.31, 0));
  fuel.add(makePart(new BoxGeometry(0.34, 0.62, 13.0), matBermGrey, 3.73, 0.31, 0));

  // Heavy steel skid & 3 curved tank cradles
  fuel.add(makePart(new BoxGeometry(3.2, 0.24, 9.6), matSkidDark, 0.2, 0.22, 0));
  for (const sz of [-3.3, 0, 3.3]) {
    fuel.add(makePart(new BoxGeometry(2.75, 0.72, 0.32), matSkidDark, 0.2, 0.68, sz));
  }

  // Horizontal cylindrical double-walled diesel fuel tank (radius 1.48 m, length 9.0 m)
  fuel.add(makePart(new CylinderGeometry(1.48, 1.48, 8.8, 28), matFuelWhite, 0.2, 2.08, 0, Math.PI / 2, 0, 0));
  fuel.add(makePart(new SphereGeometry(1.48, 24, 14), matFuelWhite, 0.2, 2.08, -4.4));
  fuel.add(makePart(new SphereGeometry(1.48, 24, 14), matFuelWhite, 0.2, 2.08, 4.4));
  // Reinforcing circumferential bands
  for (const bz of [-3.3, 0, 3.3]) {
    fuel.add(makePart(new CylinderGeometry(1.52, 1.52, 0.10, 28), matSteelMid, 0.2, 2.08, bz, Math.PI / 2, 0, 0));
  }
  // Top bolted manways, breather vents & fill hatch
  for (const mz of [-2.4, 2.4]) {
    fuel.add(makePart(new CylinderGeometry(0.34, 0.34, 0.18, 16), matSteelMid, 0.2, 3.60, mz));
    fuel.add(makePart(new CylinderGeometry(0.40, 0.40, 0.05, 16), matSkidDark, 0.2, 3.70, mz));
  }
  fuel.add(makePart(new CylinderGeometry(0.06, 0.06, 0.82, 12), matStainless, 0.2, 3.92, 0));
  fuel.add(makePart(new CylinderGeometry(0.11, 0.11, 0.14, 12), matRed, 0.2, 4.34, 0));

  // Top inspection catwalk & vertical steel access ladder with safety-yellow handrails
  fuel.add(makePart(new BoxGeometry(0.86, 0.07, 6.4), matSteelMid, 0.2, 3.62, 0));
  for (const rz of [-3.1, 0, 3.1]) {
    fuel.add(makePart(new BoxGeometry(0.04, 0.96, 0.04), matYellow, -0.22, 4.10, rz));
    fuel.add(makePart(new BoxGeometry(0.04, 0.96, 0.04), matYellow, 0.62, 4.10, rz));
  }
  fuel.add(makePart(new BoxGeometry(0.04, 0.04, 6.24), matYellow, -0.22, 4.56, 0));
  fuel.add(makePart(new BoxGeometry(0.04, 0.04, 6.24), matYellow, 0.62, 4.56, 0));
  // Ladder on +Z end
  fuel.add(makePart(new BoxGeometry(0.045, 3.55, 0.045), matYellow, -0.05, 1.92, 5.95));
  fuel.add(makePart(new BoxGeometry(0.045, 3.55, 0.045), matYellow, 0.45, 1.92, 5.95));
  for (let ry = 0.45; ry <= 3.45; ry += 0.38) {
    fuel.add(makePart(new BoxGeometry(0.50, 0.035, 0.035), matYellow, 0.2, ry, 5.95));
  }

  // Fuel transfer pump & duplex filter skid inside berm + fuel supply line toward generators
  fuel.add(makePart(new BoxGeometry(1.45, 0.14, 1.85), matSkidDark, 2.55, 0.18, 2.4));
  fuel.add(makePart(new CylinderGeometry(0.18, 0.18, 0.56, 14), matGenGreen, 2.45, 0.46, 2.0, 0, 0, Math.PI / 2));
  fuel.add(makePart(new CylinderGeometry(0.13, 0.13, 0.68, 14), matRed, 2.65, 0.64, 2.85));
  fuel.add(makePart(new CylinderGeometry(0.13, 0.13, 0.68, 14), matRed, 2.65, 0.64, 3.18));
  // Sight level gauge on side of tank
  fuel.add(makePart(new CylinderGeometry(0.035, 0.035, 1.95, 10), matStainless, 1.72, 2.08, 1.6));
  // Fuel supply & return header routed cleanly around the NORTH side of SCR House (z = -22.8, never clipping SCR!)
  // Local z = -6.8 maps to world z = -22.8; fuel skid local x = 2.55 -> world x = -35.65.
  fuel.add(makePart(new CylinderGeometry(0.055, 0.055, 9.2, 12), matSteelLight, 2.55, 0.36, -2.2, Math.PI / 2, 0, 0));
  // Steel bulkhead collar where fuel line exits north berm wall (local z = -6.33)
  fuel.add(makePart(new CylinderGeometry(0.11, 0.11, 0.44, 14), matSkidDark, 2.55, 0.36, -6.33, Math.PI / 2, 0, 0));
  // East run behind SCR house (local x = 2.55 .. 21.6 => world x = -35.65 .. -16.6, world z = -22.8)
  fuel.add(makePart(new CylinderGeometry(0.055, 0.055, 19.1, 12), matSteelLight, 12.08, 0.36, -6.8, 0, 0, Math.PI / 2));
  for (const sx of [5.5, 10.5, 15.5, 19.5]) {
    fuel.add(makePart(new BoxGeometry(0.28, 0.32, 0.42), matBermGrey, sx, 0.16, -6.8));
  }
  // 3 clean branch stubs turning south into the rear fuel manifold of all 3 generators (world x = -23.4, -20.0, -16.6)
  for (const gx of [-23.4, -20.0, -16.6]) {
    const lx = gx - (-38.2);
    fuel.add(makePart(new CylinderGeometry(0.045, 0.045, 1.85, 10), matSteelLight, lx, 0.36, -5.88, Math.PI / 2, 0, 0));
    fuel.add(makePart(new CylinderGeometry(0.09, 0.09, 0.14, 10), matRed, lx, 0.42, -5.05));
  }
  group.add(fuel);

  // =========================================================================
  // 4. OVERHEAD POWER CABLE TRAY & UTILITY BUS (SCR/Generators -> Doghouse & Substructure)
  //    Cleanly connects SCR House, all 3 Generators, and climbs a vertical steel riser
  //    outside Doghouse_Posts (x = -9.45) into a NEMA 4X junction box on the Doghouse wall.
  // =========================================================================
  const tray = new Group();
  tray.name = "Power_CableTray_HD";
  tray.userData.pickGroup = true;

  // Weatherproof cable-entry junction box bolted flush to East wall of SCR House (x = -29.2, z = -10.8)
  tray.add(makePart(new BoxGeometry(0.46, 0.72, 1.05), matSkidDark, -29.10, 3.18, -10.8));
  tray.add(makePart(new BoxGeometry(0.06, 0.34, 0.44), matSign, -28.86, 3.22, -10.8));

  // Segment 1: Runs East from SCR/VFD house across front of generators (-29.0 -> -13.0 at z = -10.8, y = 3.18)
  tray.add(makePart(new BoxGeometry(16.2, 0.10, 0.72), matSteelLight, -21.0, 3.18, -10.8));
  tray.add(makePart(new BoxGeometry(16.2, 0.18, 0.06), matSteelMid, -21.0, 3.24, -11.16));
  tray.add(makePart(new BoxGeometry(16.2, 0.18, 0.06), matSteelMid, -21.0, 3.24, -10.44));
  // Multi-colored heavy armored power cables laid neatly inside Segment 1
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 16.1, 10), matCableOrange, -21.0, 3.28, -10.96, 0, 0, Math.PI / 2));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 16.1, 10), matCableOrange, -21.0, 3.28, -10.84, 0, 0, Math.PI / 2));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 16.1, 10), matCableBlack, -21.0, 3.28, -10.72, 0, 0, Math.PI / 2));
  tray.add(makePart(new CylinderGeometry(0.040, 0.040, 16.1, 10), matYellow, -21.0, 3.28, -10.60, 0, 0, Math.PI / 2));

  // 3 clean overhead generator bus feeder drops from Segment 1 (z = -10.8) into each Generator's front roof junction box (z = -12.6)
  for (const gx of [-23.4, -20.0, -16.6]) {
    tray.add(makePart(new BoxGeometry(0.46, 0.08, 1.85), matSteelLight, gx, 3.16, -11.72));
    tray.add(makePart(new CylinderGeometry(0.04, 0.04, 1.82, 8), matCableOrange, gx - 0.10, 3.24, -11.72, Math.PI / 2, 0, 0));
    tray.add(makePart(new CylinderGeometry(0.04, 0.04, 1.82, 8), matCableBlack, gx + 0.10, 3.24, -11.72, Math.PI / 2, 0, 0));
    tray.add(makePart(new BoxGeometry(0.36, 0.68, 0.36), matSkidDark, gx, 2.86, -12.56));
  }

  // Structural H-frame stanchions supporting Segment 1
  for (const sx of [-28.2, -24.8, -21.2, -17.6, -13.3]) {
    tray.add(makePart(new BoxGeometry(0.12, 3.20, 0.12), matSkidDark, sx, 1.60, -11.12));
    tray.add(makePart(new BoxGeometry(0.12, 3.20, 0.12), matSkidDark, sx, 1.60, -10.48));
    tray.add(makePart(new BoxGeometry(0.12, 0.12, 0.84), matSkidDark, sx, 3.10, -10.80));
  }

  // Segment 2: Turns South (+Z) from (-13.0, -10.8) to (-13.0, -2.2) — cleanly clear of Doghouse_Posts (x = -9.1)
  tray.add(makePart(new BoxGeometry(0.72, 0.10, 9.0), matSteelLight, -13.0, 3.18, -6.5));
  tray.add(makePart(new BoxGeometry(0.06, 0.18, 9.0), matSteelMid, -13.36, 3.24, -6.5));
  tray.add(makePart(new BoxGeometry(0.06, 0.18, 9.0), matSteelMid, -12.64, 3.24, -6.5));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 8.9, 10), matCableOrange, -13.16, 3.28, -6.5, Math.PI / 2, 0, 0));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 8.9, 10), matCableBlack, -13.00, 3.28, -6.5, Math.PI / 2, 0, 0));
  tray.add(makePart(new CylinderGeometry(0.040, 0.040, 8.9, 10), matYellow, -12.84, 3.28, -6.5, Math.PI / 2, 0, 0));
  for (const sz of [-6.8, -2.2]) {
    tray.add(makePart(new BoxGeometry(0.12, 3.20, 0.12), matSkidDark, -13.32, 1.60, sz));
    tray.add(makePart(new BoxGeometry(0.12, 3.20, 0.12), matSkidDark, -12.68, 1.60, sz));
    tray.add(makePart(new BoxGeometry(0.84, 0.12, 0.12), matSkidDark, -13.0, 3.10, sz));
  }

  // Segment 3: Horizontal feeder east from x = -13.0 to x = -9.45 at z = -2.2, y = 3.18
  // Stops cleanly 0.35 m OUTSIDE Doghouse_Posts (x = -9.1) — ZERO column collision, ZERO dangling end!
  tray.add(makePart(new BoxGeometry(3.65, 0.10, 0.68), matSteelLight, -11.22, 3.18, -2.2));
  tray.add(makePart(new BoxGeometry(3.65, 0.18, 0.06), matSteelMid, -11.22, 3.24, -2.54));
  tray.add(makePart(new BoxGeometry(3.65, 0.18, 0.06), matSteelMid, -11.22, 3.24, -1.86));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 3.60, 10), matCableOrange, -11.22, 3.28, -2.34, 0, 0, Math.PI / 2));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 3.60, 10), matCableBlack, -11.22, 3.28, -2.20, 0, 0, Math.PI / 2));
  tray.add(makePart(new CylinderGeometry(0.040, 0.040, 3.60, 10), matYellow, -11.22, 3.28, -2.06, 0, 0, Math.PI / 2));

  // Vertical steel cable-tray riser climbing cleanly up from y = 0.0 (footing) -> y = 3.18 -> y = 9.45 at x = -9.45, z = -2.2
  // Ground-anchored H-frame base + vertical ladder rails + armored cables running straight up into the Doghouse NEMA junction box
  tray.add(makePart(new BoxGeometry(0.42, 0.14, 0.92), matBermGrey, -9.45, 0.07, -2.2));
  tray.add(makePart(new BoxGeometry(0.10, 9.45, 0.10), matSkidDark, -9.45, 4.78, -2.52));
  tray.add(makePart(new BoxGeometry(0.10, 9.45, 0.10), matSkidDark, -9.45, 4.78, -1.88));
  // Ladder rungs every 0.75 m up the vertical riser
  for (let ry = 3.5; ry <= 9.2; ry += 0.75) {
    tray.add(makePart(new BoxGeometry(0.06, 0.06, 0.64), matSteelLight, -9.45, ry, -2.2));
  }
  // Armored power cables climbing inside the vertical riser (y = 3.18 .. 9.35)
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 6.22, 10), matCableOrange, -9.38, 6.28, -2.34));
  tray.add(makePart(new CylinderGeometry(0.045, 0.045, 6.22, 10), matCableBlack, -9.38, 6.28, -2.20));
  tray.add(makePart(new CylinderGeometry(0.040, 0.040, 6.22, 10), matYellow, -9.38, 6.28, -2.06));
  // 90° elbow cover at bottom of riser (y = 3.18)
  tray.add(makePart(new BoxGeometry(0.28, 0.28, 0.72), matSteelMid, -9.45, 3.24, -2.2));

  // NEMA 4X Steel Electrical Distribution / Junction Box mounted flush on West wall of Doghouse (x = -9.0, y = 9.55, z = -2.2)
  tray.add(makePart(new BoxGeometry(0.46, 0.96, 1.04), matSteelLight, -9.23, 9.55, -2.2));
  tray.add(makePart(new BoxGeometry(0.06, 0.86, 0.92), matSteelMid, -9.47, 9.55, -2.2));
  // High-voltage placard & disconnect switch handle on NEMA box
  tray.add(makePart(new BoxGeometry(0.03, 0.24, 0.30), matSign, -9.51, 9.72, -2.2));
  tray.add(makePart(new BoxGeometry(0.08, 0.16, 0.06), matRed, -9.51, 9.42, -1.92));
  // Cable entry glands entering bottom of NEMA box
  for (const gz of [-2.34, -2.20, -2.06]) {
    tray.add(makePart(new CylinderGeometry(0.065, 0.065, 0.14, 10), matStainless, -9.36, 9.04, gz));
  }
  group.add(tray);

  // =========================================================================
  // 5. KOOMEY BOP ACCUMULATOR UNIT (x: -15.75 .. -12.25, z: 2.2 .. 3.8)
  // =========================================================================
  const koomey = new Group();
  koomey.name = "Accumulator_Koomey_HD";
  koomey.userData.pickGroup = true;
  koomey.position.set(-14.0, 0, 3.0);

  // Heavy skid + protective red crash frame
  koomey.add(makePart(new BoxGeometry(3.55, 0.18, 1.65), matSkidDark, 0, 0.09, 0));
  for (const [fx, fz] of [[-1.70, -0.76], [1.70, -0.76], [-1.70, 0.76], [1.70, 0.76]]) {
    koomey.add(makePart(new BoxGeometry(0.08, 1.82, 0.08), matRed, fx, 1.04, fz));
  }
  koomey.add(makePart(new BoxGeometry(3.48, 0.08, 0.08), matRed, 0, 1.94, -0.76));
  koomey.add(makePart(new BoxGeometry(3.48, 0.08, 0.08), matRed, 0, 1.94, 0.76));
  koomey.add(makePart(new BoxGeometry(0.08, 0.08, 1.56), matRed, -1.70, 1.94, 0));
  koomey.add(makePart(new BoxGeometry(0.08, 0.08, 1.56), matRed, 1.70, 1.94, 0));

  // 12 vertical nitrogen-precharged hydraulic accumulator bottles (2 rows × 6)
  for (const rz of [-0.36, 0.36]) {
    for (let i = 0; i < 6; i++) {
      const bx = -1.35 + i * 0.34;
      koomey.add(makePart(new CylinderGeometry(0.125, 0.125, 1.38, 14), matRed, bx, 0.90, rz));
      koomey.add(makePart(new SphereGeometry(0.125, 12, 8), matRed, bx, 1.59, rz));
      koomey.add(makePart(new CylinderGeometry(0.032, 0.032, 0.16, 10), matStainless, bx, 1.74, rz));
    }
  }
  // Hydraulic reservoir tank, electric triplex pump, and 4-way selector valve manifold
  koomey.add(makePart(new BoxGeometry(0.95, 0.76, 1.24), matRed, 1.05, 0.58, 0));
  koomey.add(makePart(new CylinderGeometry(0.16, 0.16, 0.48, 14), matSkidDark, 1.05, 1.16, -0.32, 0, 0, Math.PI / 2));
  koomey.add(makePart(new BoxGeometry(0.74, 0.38, 0.22), matSteelLight, 1.05, 1.36, 0.52));
  for (let v = 0; v < 4; v++) {
    koomey.add(makePart(new CylinderGeometry(0.03, 0.03, 0.20, 10), matYellow, 0.78 + v * 0.18, 1.58, 0.52));
  }
  // Hydraulic manifold junction coupling bridging seamlessly into BOP_Hydraulic_Lines (world x = -12.26, z = 3.0)
  koomey.add(makePart(new BoxGeometry(0.32, 0.34, 0.56), matSkidDark, 1.78, 0.42, 0));
  for (const hz of [-0.14, -0.05, 0.05, 0.14]) {
    koomey.add(makePart(new CylinderGeometry(0.025, 0.025, 0.55, 8), hz < 0 ? matRed : matCableBlack, 1.54, 0.42, hz, 0, 0, Math.PI / 2));
  }
  group.add(koomey);

  root.add(group);
  return group;
}
