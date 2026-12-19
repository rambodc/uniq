// Educational rig & downhole equipment encyclopedia for floating 3D glass teaching cards.
export interface EquipmentInfo {
  id: string;
  title: string;
  category: string;
  summary: string;
  role: string;
}

const CATALOG: { match: RegExp; info: EquipmentInfo }[] = [
  {
    match: /FOCUS_MudPumps|MudPump|MUD_Discharge_Pump|MUD_Suction_Pump/i,
    info: {
      id: "mud-pumps",
      title: "Triplex Mud Pumps",
      category: "Mud Circulation",
      summary: "Heavy-duty three-piston positive-displacement pumps that pressurize drilling fluid up to several thousand psi. Two pumps work together or in backup to maintain steady circulation down the well.",
      role: "Mud Tanks → Suction → Triplex Pumps → High-Pressure Discharge → Standpipe",
    },
  },
  {
    match: /FOCUS_Shakers|Shale_Shakers_HD|Shale_Shakers|MUD_Shaker_Header|MUD_Return_Shaker/i,
    info: {
      id: "shale-shakers",
      title: "Shale Shakers (Primary Solids Control)",
      category: "Solids Control",
      summary: "First-stage linear-motion vibrating screens mounted over a possum-belly header box. Returning mud flows across fine wire-mesh decks so clean fluid drops into the tank while drilled rock cuttings and sand vibrate off the discharge lip into the chute.",
      role: "Flowline → Possum Belly → Vibrating Screen Decks (>74 µm cut) → Clean Mud / Cuttings Chute",
    },
  },
  {
    match: /Cuttings_Bin_HD|Cuttings_Bin/i,
    info: {
      id: "cuttings-bin",
      title: "Drill Cuttings Bin & Discharge Chute",
      category: "Solids Control",
      summary: "Heavy-duty steel skip positioned beneath the shale shaker discharge chute to collect separated rock cuttings and sand. Full bins are hauled off lease or routed to cuttings treatment for environmental compliance.",
      role: "Shaker Discharge Lip → Cuttings Chute → Cuttings Skip / Waste Hauling",
    },
  },
  {
    match: /Vacuum_Degasser_HD|Degasser/i,
    info: {
      id: "vacuum-degasser",
      title: "Vacuum Degasser",
      category: "Solids Control",
      summary: "Draws gas-cut drilling mud into a sealed vacuum vessel over internal thin-film baffles, pulling entrained formation gas bubbles out of the fluid before it reaches the hydrocyclones and mud pumps.",
      role: "Sand Trap → Vacuum Vessel → Gas Vented Safely / Degassed Mud to Next Pit",
    },
  },
  {
    match: /Desander_HD|Desander/i,
    info: {
      id: "desander",
      title: "Desander (10″–12″ Hydrocyclones)",
      category: "Solids Control",
      summary: "Bank of large conical hydrocyclones that spin mud at high centrifugal force to strip abrasive sand-sized solids (45–75 microns) missed by the shakers. Clean overflow returns to the pit while sand exits the bottom apex nozzles.",
      role: "Centrifugal Pump → 10″–12″ Cones (45–75 µm) → Protects Mud Pumps & Bit Nozzles",
    },
  },
  {
    match: /Desilter_MudCleaner_HD|Desilter/i,
    info: {
      id: "desilter-mud-cleaner",
      title: "Desilter & Mud Cleaner (4″ Hydrocyclones)",
      category: "Solids Control",
      summary: "A 10-cone bank of 4″ hydrocyclones mounted directly over a fine-mesh vibrating shaker screen. Removes fine silt (15–45 microns) while the bottom screen recovers valuable drilling fluid and barite weighting material.",
      role: "Desander Pit → 4″ Hydrocyclone Bank (15–45 µm) → Fine Screen Underflow Recovery",
    },
  },
  {
    match: /Decanter_Centrifuge_HD|Centrifuge/i,
    info: {
      id: "decanter-centrifuge",
      title: "Decanter Centrifuge",
      category: "Solids Control",
      summary: "High-G horizontal cylindrical-conical bowl with an internal differential-speed scroll conveyor. Separates ultra-fine colloidal solids (2–5 microns) to control mud rheology and viscosity, or recovers barite in weighted muds.",
      role: "2–5 µm Ultra-Fine Solids Removal → Clean Centrate to Active Pit / Dry Solids Out",
    },
  },
  {
    match: /Mud_Agitator/i,
    info: {
      id: "mud-agitators",
      title: "Mud Tank Agitators",
      category: "Mud Conditioning",
      summary: "Top-mounted electric motor and right-angle gearbox driving a vertical shaft and canted-blade impeller submerged inside the drilling fluid. Continuous agitation prevents barite and bentonite from settling and keeps mud density uniform.",
      role: "Motor & Gearbox → Submerged Impeller → Keeps Weighting Agents Suspended",
    },
  },
  {
    match: /FOCUS_MudTanks|MudTank|MudTank_Grating|MudTank_Drilling_Fluid|TripTank|MUD_Baffle|MUD_Tank_Equalizer|Mixing_Hopper/i,
    info: {
      id: "mud-tanks",
      title: "Mud Tanks, Mesh Grating & Active Pits",
      category: "Mud Circulation",
      summary: "Compartmentalized steel pits topped with see-through steel bar grating walkways so crews can inspect drilling fluid level, flow across over/under baffles, and spinning agitators while conditioning mud before pump suction.",
      role: "Shakers → Degasser → Desander → Desilter → Centrifuge → Active Suction Pit",
    },
  },
  {
    match: /FOCUS_RigFloor|RigFloor|Rotary|Iron_Roughneck|Mousehole|Floor_Handrails|Doghouse/i,
    info: {
      id: "rig-floor",
      title: "Rig Floor & Doghouse",
      category: "Drilling Operations",
      summary: "The elevated main work deck where crews make up and break out drill pipe connections and monitor drilling parameters. The driller's doghouse overlooks the rotary table and wellhead.",
      role: "Primary control center for hoisting, rotating, and pipe handling",
    },
  },
  {
    match: /TopDrive|Quill_SaverSub|Swivel|Kelly/i,
    info: {
      id: "top-drive",
      title: "Top Drive System",
      category: "Hoisting & Rotation",
      summary: "A high-torque motor suspended from the travelling block that rotates the drill string directly from the top of the mast. It allows drilling with full 3-joint stands and circulating while tripping.",
      role: "Travelling Block → Top Drive → Rotates & Pumps into Drill String",
    },
  },
  {
    match: /Drawworks|Drill_Lines|Crown|Travelling/i,
    info: {
      id: "drawworks",
      title: "Drawworks & Hoisting Line",
      category: "Hoisting & Rotation",
      summary: "The massive winch drum and brake system that spools steel drill line over the crown block to raise and lower hundreds of tons of drill pipe and casing with precision.",
      role: "Controls hook load, weight on bit, and tripping speed",
    },
  },
  {
    match: /Mast|Derrick|Substructure/i,
    info: {
      id: "mast",
      title: "Mast & Substructure",
      category: "Rig Structure",
      summary: "The tall steel lattice tower supports the crown block, top drive, and racked stands of drill pipe. The substructure elevates the rig floor above the wellhead and BOP stack.",
      role: "Carries full hook load, setback pipe weight, and provides BOP clearance",
    },
  },
  {
    match: /BOP|Wellhead|Choke|Accumulator|Wellcontrol/i,
    info: {
      id: "bop-stack",
      title: "BOP Stack & Well Control",
      category: "Well Control",
      summary: "High-pressure blowout preventer rams and annular sealers mounted directly on the wellhead beneath the rig floor. They seal the wellbore instantly if unexpected formation pressure enters the hole.",
      role: "Primary pressure barrier → Choke Manifold → Gas Separator / Flare",
    },
  },
  {
    match: /MUD_Standpipe|MUD_Discharge_Header/i,
    info: {
      id: "standpipe",
      title: "Standpipe & Discharge Manifold",
      category: "Mud Circulation",
      summary: "High-pressure steel piping that routes mud from the triplex pumps up the side of the mast into the flexible rotary hose. Manifold valves let the driller isolate pumps and monitor standpipe pressure.",
      role: "Triplex Pumps → Overhead Discharge Header → Standpipe → Rotary Hose",
    },
  },
  {
    match: /MUD_Flowline|MUD_Annulus_Return/i,
    info: {
      id: "flowline",
      title: "Mud Return Flowline",
      category: "Mud Circulation",
      summary: "A gravity-fed large-diameter trough pipe carrying returning mud and rock cuttings from the bell nipple above the BOP straight to the shale shakers.",
      role: "Wellbore Annulus → Bell Nipple → Flowline → Shale Shakers",
    },
  },
  {
    match: /FOCUS_Trailers|Trailer_/i,
    info: {
      id: "camp-trailers",
      title: "Rig Camp & Office Trailers",
      category: "Site Support",
      summary: "On-site mobile offices and crew quarters housing the wellsite supervisor, directional drillers, mud engineer, and geological workstations around the clock.",
      role: "24/7 engineering, mud testing, and operations command hub",
    },
  },
  {
    match: /Catwalk|Pipe_Rack|Drill_Pipe_And_Racked|Casing_Rack|Casing_Joints|VDoor/i,
    info: {
      id: "pipe-handling",
      title: "Catwalk, V-Door & Pipe Racks",
      category: "Pipe Handling",
      summary: "Horizontal racks stage drill pipe and steel casing joints before they are lifted up the catwalk and V-door ramp onto the rig floor for connection.",
      role: "Pipe Racks → Catwalk → V-Door Ramp → Rig Floor",
    },
  },
  {
    match: /Flare/i,
    info: {
      id: "flare-stack",
      title: "Flare Stack & Pit",
      category: "Safety & Well Control",
      summary: "Positioned safely downwind at the edge of the lease to safely combust separated formation gas routed from the mud-gas separator during well control events.",
      role: "Mud-Gas Separator → Flare Line → Safe Combustion",
    },
  },
  {
    // Checked before the power/bulk storage entry so the chemical shelter gets its own card.
    match: /Chemical|Chem_Shelter|Sack_Stacks|IBC_Tote|FOCUS_DrillingFluidChemicals/i,
    info: {
      id: "drilling-fluid-chemicals",
      title: "Drilling fluid chemicals",
      category: "Drilling Fluids",
      summary: "Covered storage beside the mud tanks for drilling fluid chemicals: IBC totes, drums, pails and bagged products on pallets, kept dry and ready to mix into the mud system.",
      role: "Chemical yard → Mixing hopper → Mud tanks",
    },
  },
  {
    match: /Generators_HD|Generator_Engines|Generator/i,
    info: {
      id: "generators",
      title: "Diesel-Electric Generator Sets",
      category: "Rig Power",
      summary: "Three heavy-duty skid-mounted diesel-electric generator sets producing multi-megawatt AC power for the drawworks, top drive, triplex mud pumps, and solids-control motors. Redundant units let crews service one engine without interrupting drilling.",
      role: "Diesel Fuel → 3× Gen-Sets → AC Bus to SCR/VFD Power House",
    },
  },
  {
    match: /SCR_VFD_House_HD|SCR_VFD_House|SCR_Door/i,
    info: {
      id: "scr-vfd-house",
      title: "SCR / VFD Power Control House",
      category: "Rig Power",
      summary: "Climate-controlled switchgear building housing step-down transformers, silicon-controlled rectifiers, and variable-frequency drives. Regulates electrical power, speed, and torque to every major rig motor and pump.",
      role: "Generators → Transformers & VFD Drives → Controlled Power to Rig Drives",
    },
  },
  {
    match: /Fuel_Tank_HD|Fuel_Tank|Power_Roof_Units_Berm/i,
    info: {
      id: "fuel-tank",
      title: "Diesel Fuel Tank & Containment Berm",
      category: "Rig Power",
      summary: "Double-walled horizontal steel diesel storage tank mounted inside a secondary containment berm with transfer pumps, duplex filtration, and level sight-gauge to feed the generator sets continuously.",
      role: "Bulk Diesel Storage → Filtration & Transfer Pumps → Generator Supply",
    },
  },
  {
    match: /Power_CableTray_HD|Exhaust_CableTray/i,
    info: {
      id: "power-cable-tray",
      title: "Power Cable Tray & Utility Bus",
      category: "Rig Power",
      summary: "Elevated galvanized steel ladder rack routing armored high-voltage power feeders and control cables safely off the lease pad from the generators and SCR/VFD house to the rig floor, mud pumps, and mud tanks.",
      role: "SCR/VFD House → Overhead Armored Cable Bus → Substructure & Mud System",
    },
  },
  {
    match: /Accumulator_Koomey_HD|Accumulator_Koomey/i,
    info: {
      id: "koomey-accumulator",
      title: "Koomey BOP Accumulator Unit",
      category: "Safety & Well Control",
      summary: "High-pressure hydraulic closing unit with banks of nitrogen-precharged accumulator bottles and redundant electric/air pumps. Stores enough hydraulic energy to close the Blowout Preventer rams in seconds even if rig power fails.",
      role: "3,000 psi Hydraulic Reserve → Emergency BOP Closing Lines",
    },
  },
  {
    match: /Water_Tank|Silo|Barite/i,
    info: {
      id: "bulk-silos",
      title: "Bulk Barite & Bentonite Silos",
      category: "Drilling Fluids",
      summary: "Pneumatic vertical storage silos holding bulk barite and bentonite weighting agents for rapid transfer into the mixing hopper whenever mud weight must be increased.",
      role: "Pneumatic Bulk Storage → Mixing Hopper → Active Mud Pits",
    },
  },
  {
    match: /FOCUS_TriconeBit|TriconeBit/i,
    info: {
      id: "tricone-bit",
      title: "6-1/4″ TCI Tricone Drill Bit",
      category: "Downhole BHA",
      summary: "Three interlocking tungsten-carbide insert (TCI) cones crush and shear rock at the bottom of the hole as the bit rotates. Recessed nozzle ports jet drilling fluid to clean the cones and lift cuttings.",
      role: "Cuts 159 mm main hole · Fluid jets out nozzles into the annulus",
    },
  },
  {
    match: /BHA_Assembly|BHA_Drill_Collars/i,
    info: {
      id: "bha",
      title: "Bottom Hole Assembly (BHA)",
      category: "Downhole BHA",
      summary: "Heavy drill collars, mud motor, spiral stabilizer, and MWD survey tools directly behind the bit. The BHA applies weight on bit, steers the horizontal curve, and transmits real-time inclination data.",
      role: "Drill Pipe → Collars & MWD → Stabilizer & Motor → Bit Sub → Tricone Bit",
    },
  },
  {
    match: /DrillString/i,
    info: {
      id: "drill-pipe",
      title: "101.6 mm (4″) Drill Pipe",
      category: "Downhole String",
      summary: "High-strength hollow steel tubing connecting the surface top drive to the downhole BHA. Clean mud is pumped downward strictly inside its 84.8 mm internal bore all the way to the bit.",
      role: "Transmits torque & pumps mud down inside bore (101.6 mm OD / 84.8 mm ID)",
    },
  },
  {
    match: /Casing_Surface|Hole_Surface/i,
    info: {
      id: "surface-casing",
      title: "Surface Casing (244.5 mm)",
      category: "Wellbore & Casing",
      summary: "Cemented inside the 311 mm surface hole down to 60 m to isolate shallow freshwater aquifers and provide a strong foundation for the wellhead and BOP stack.",
      role: "311 mm hole / 244.5 mm OD casing (0–60 m)",
    },
  },
  {
    match: /Casing_Intermediate|Hole_Intermediate/i,
    info: {
      id: "intermediate-casing",
      title: "Intermediate Casing (177.8 mm)",
      category: "Wellbore & Casing",
      summary: "Telescoped inside the surface casing down to 140 m to seal off unstable formations and pressure zones before drilling the main horizontal production section.",
      role: "222 mm hole / 177.8 mm OD casing (0–140 m)",
    },
  },
  {
    match: /Wellbore_OpenHole/i,
    info: {
      id: "main-hole",
      title: "159 mm Open-Hole Lateral",
      category: "Wellbore & Casing",
      summary: "The uncased 159 mm production section curving from vertical into the horizontal target zone. Returning mud and cuttings flow upward in the annulus between the drill pipe and hole wall.",
      role: "Annulus carries cuttings up from the bit to surface shakers",
    },
  },
];

const FALLBACK_INFO = (rawName: string): EquipmentInfo => {
  const clean = rawName
    .replace(/^(FOCUS_|DET_|MUD_|P1_)/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    id: rawName.toLowerCase(),
    title: clean || "Rig Equipment",
    category: "Drilling Rig",
    summary: "Part of the land drilling rig assembly supporting safe hoisting, fluid circulation, and wellbore construction on the lease pad.",
    role: "Click any other part to fly in and inspect its role in the drilling system",
  };
};

export function resolveEquipmentInfo(name: string, focusName?: string): EquipmentInfo {
  if (focusName) {
    const f = CATALOG.find((c) => c.match.test(focusName));
    if (f) return f.info;
  }
  const hit = CATALOG.find((c) => c.match.test(name));
  return hit ? hit.info : FALLBACK_INFO(name);
}
