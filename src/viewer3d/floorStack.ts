// ONE explicit vertical stack for every horizontal floor / ground / map / pad / shadow surface in the 3D rig viewer.
// World Y, scene units (metres). Every layer is listed top-down; each solid layer's [bottom, top] range never
// overlaps or touches the next one, and neighbouring upward-facing surfaces keep a generous gap so the 24-bit
// depth buffer can never confuse them at grazing angles or far distances. Change heights ONLY here.
//
//   Rig matting top ........ +0.20   (GLB Rig_Mats, sits on the lease pad)
//   Contact shadows ........ +0.035  (transparent decal, depthWrite off, over the lease pad)
//   Lease pad slab ......... +0.02  .. -0.18
//   Map satellite ground ... -0.46   (single plane; replaces the prairie while a Map well is open)
//   Prairie ground slab .... -0.50  .. -0.76   (hidden while the Map satellite ground is shown)
//   Bedrock / formations ... top -1.05 and below

export const FLOOR_STACK = {
  /** GLB rig mats under the substructure (0.00 .. 0.20). */
  rigMats: { bottom: 0.0, top: 0.2 },
  /** Contact-shadow decal plane (models.ts ground.contact.y). */
  contactShadowY: 0.035,
  /** Gravel lease pad slab: top matches the equipment bases (y = 0) within 2 cm. */
  leasePad: { top: 0.02, bottom: -0.18 },
  /** Satellite imagery laid on the ground after clicking a well on the Map tab. */
  satelliteMapY: -0.46,
  /** Half-size (metres) of the satellite plane: covers the whole prairie (scaled to +/-1800) out to the horizon. */
  satelliteHalfSpan: 2400,
  /** Outer prairie ground slab. */
  prairie: { top: -0.5, bottom: -0.76 },
  /** Top of the underground bedrock / formation block. */
  bedrockTop: -1.05,
} as const;

/** Minimum vertical gap between neighbouring floor surfaces (scene units). */
export const MIN_FLOOR_GAP = 0.25;
