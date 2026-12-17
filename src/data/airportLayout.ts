export interface ParkingStand {
  id: string;
  label: string;
  x: number;
  z: number;
  yawRad: number;
  terminal: 'T1' | 'T2' | 'T4' | 'CARGO';
}

export interface TaxiSegment {
  id: string;
  points: Array<[number, number]>;
  width: number;
}

export interface TerminalSpec {
  id: 'T1' | 'T2' | 'T4';
  name: string;
  subtitle: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  yawRad: number;
  bridgeOffsetsX: number[];
}

// Matches MAA_HIGH_QUALITY_MAP_1afec8c8.png aspect ratio (2240 x 1852 = 1.2095)
export const ISLAND_WIDTH = 144;
export const ISLAND_DEPTH = 119;
export const ISLAND_THICKNESS = 6.0;

export const SATELLITE_MAP_URL = '/assets/aistudio/MAA_HIGH_QUALITY_MAP_1afec8c8.png';

/**
 * Converts normalized image coordinates (u, v in [0,1], top-left origin)
 * directly to Three.js world (x, z) coordinates on the diorama top plane.
 */
export function uvToWorld(u: number, v: number): [number, number] {
  return [(u - 0.5) * ISLAND_WIDTH, (v - 0.5) * ISLAND_DEPTH];
}

// MAA / VOMM reference coordinates (12.9900° N, 80.1693° E)
export const VOMM_CENTER_LAT = 12.99;
export const VOMM_CENTER_LON = 80.1693;

const METERS_PER_UNIT = 32;
const METERS_PER_DEG_LAT = 110574;
const METERS_PER_DEG_LON = 111320 * Math.cos((VOMM_CENTER_LAT * Math.PI) / 180);

export function worldToGeo(x: number, z: number): { lat: number; lon: number } {
  const eastMeters = x * METERS_PER_UNIT;
  const northMeters = -z * METERS_PER_UNIT;
  return {
    lat: Number((VOMM_CENTER_LAT + northMeters / METERS_PER_DEG_LAT).toFixed(5)),
    lon: Number((VOMM_CENTER_LON + eastMeters / METERS_PER_DEG_LON).toFixed(5)),
  };
}

export function worldYawToTrack(yawRad: number): number {
  // World +X = East (090°), World -Z = North (000°)
  const deg = (90 - (yawRad * 180) / Math.PI) % 360;
  return Math.round((deg + 360) % 360);
}

// --- RUNWAY 07/25 (Aligned directly to satellite asphalt strip) ---
const [r07x1, r07z1] = uvToWorld(0.036, 0.778);
const [r07x2, r07z2] = uvToWorld(0.848, 0.400);
const r07dx = r07x2 - r07x1;
const r07dz = r07z2 - r07z1;
export const RWY_07_25_ANGLE = Math.atan2(-r07dz, r07dx); // ~ +0.367 rad (+21 deg ENE)

export const RWY_07_25 = {
  x1: r07x1,
  z1: r07z1,
  x2: r07x2,
  z2: r07z2,
  centerX: (r07x1 + r07x2) / 2,
  centerZ: (r07z1 + r07z2) / 2,
  length: Math.hypot(r07dx, r07dz),
  width: 2.35,
  angle: RWY_07_25_ANGLE,
};

// --- RUNWAY 12/30 (Aligned directly to satellite NW-SE runway) ---
const [r12x1, r12z1] = uvToWorld(0.114, 0.082);
const [r12x2, r12z2] = uvToWorld(0.742, 0.448);
const r12dx = r12x2 - r12x1;
const r12dz = r12z2 - r12z1;
export const RWY_12_30_ANGLE = Math.atan2(-r12dz, r12dx); // ~ -0.449 rad (-25.7 deg ESE)

export const RWY_12_30 = {
  x1: r12x1,
  z1: r12z1,
  x2: r12x2,
  z2: r12z2,
  centerX: (r12x1 + r12x2) / 2,
  centerZ: (r12z1 + r12z2) / 2,
  length: Math.hypot(r12dx, r12dz),
  width: 2.05,
  angle: RWY_12_30_ANGLE,
};

// --- TAXIWAYS (Aligned to satellite taxiway network) ---
export const TAXIWAYS: TaxiSegment[] = [
  // Parallel Taxiway Alpha (North of RWY 07/25)
  {
    id: 'TWY_A',
    points: [uvToWorld(0.135, 0.706), uvToWorld(0.735, 0.427)],
    width: 1.05,
  },
  // South Terminal Apron Lane (T1 -> T4 -> T2)
  {
    id: 'TWY_B',
    points: [uvToWorld(0.155, 0.782), uvToWorld(0.455, 0.642)],
    width: 1.0,
  },
  // West connector (RWY 07 <-> TWY A)
  {
    id: 'A1',
    points: [uvToWorld(0.135, 0.732), uvToWorld(0.135, 0.706)],
    width: 0.95,
  },
  // Terminal West entry (TWY A <-> TWY B)
  {
    id: 'B1',
    points: [uvToWorld(0.175, 0.688), uvToWorld(0.185, 0.768)],
    width: 0.95,
  },
  // Mid Rapid Exit (RWY 07/25 <-> TWY A)
  {
    id: 'A2',
    points: [uvToWorld(0.38, 0.618), uvToWorld(0.355, 0.604)],
    width: 0.95,
  },
  // Mid Terminal Connector (TWY B <-> RWY 07/25 / TWY A)
  {
    id: 'B2',
    points: [uvToWorld(0.415, 0.661), uvToWorld(0.43, 0.569)],
    width: 0.95,
  },
  // Central Spine Taxiway (North-South link from TWY A to Central Apron & RWY 12/30)
  {
    id: 'C1',
    points: [uvToWorld(0.346, 0.608), uvToWorld(0.346, 0.220)],
    width: 0.95,
  },
  // Central Apron East Cross Link
  {
    id: 'C2',
    points: [uvToWorld(0.346, 0.455), uvToWorld(0.515, 0.530)],
    width: 0.95,
  },
  // East Rapid Exit to Cargo Apron
  {
    id: 'A3',
    points: [uvToWorld(0.535, 0.545), uvToWorld(0.585, 0.576)],
    width: 0.95,
  },
  // East End Connector (RWY 25 <-> TWY A)
  {
    id: 'A4',
    points: [uvToWorld(0.735, 0.452), uvToWorld(0.735, 0.427)],
    width: 0.95,
  },
];

// --- TERMINALS (Footprints aligned directly to T1, T4, T2 on satellite map) ---
function terminalAt(
  id: 'T1' | 'T2' | 'T4',
  name: string,
  subtitle: string,
  u: number,
  v: number,
  width: number,
  depth: number,
  height: number,
  bridgeOffsetsX: number[],
): TerminalSpec {
  const [x, z] = uvToWorld(u, v);
  return {
    id,
    name,
    subtitle,
    x,
    z,
    width,
    depth,
    height,
    yawRad: RWY_07_25_ANGLE,
    bridgeOffsetsX,
  };
}

export const TERMINALS: TerminalSpec[] = [
  terminalAt('T1', 'Terminal 1', 'Domestic Concourse', 0.218, 0.878, 10.5, 4.6, 2.5, [-3.0, 0.0, 3.0]),
  terminalAt('T4', 'Terminal 4', 'Domestic & Regional', 0.304, 0.838, 9.6, 4.6, 2.7, [-2.8, 0.0, 2.8]),
  terminalAt('T2', 'Terminal 2', 'Integrated International', 0.392, 0.796, 13.8, 5.2, 3.1, [-4.5, -1.5, 1.5, 4.5]),
];

// Helper to compute apron stand coordinates offset perpendicular (NW) from terminal face
function standAtUV(
  id: string,
  u: number,
  v: number,
  yawRad: number,
  terminal: 'T1' | 'T2' | 'T4' | 'CARGO',
): ParkingStand {
  const [x, z] = uvToWorld(u, v);
  return { id, label: id, x, z, yawRad, terminal };
}

// Nose-in heading toward South-East terminals: -90° + RWY angle
const TERM_STAND_YAW = -Math.PI / 2 + RWY_07_25_ANGLE;

export const PARKING_STANDS: ParkingStand[] = [
  // T1 Stands (01 - 03)
  standAtUV('01', 0.190, 0.840, TERM_STAND_YAW, 'T1'),
  standAtUV('02', 0.212, 0.830, TERM_STAND_YAW, 'T1'),
  standAtUV('03', 0.234, 0.820, TERM_STAND_YAW, 'T1'),
  // T4 Stands (04 - 06)
  standAtUV('04', 0.275, 0.800, TERM_STAND_YAW, 'T4'),
  standAtUV('05', 0.296, 0.790, TERM_STAND_YAW, 'T4'),
  standAtUV('06', 0.317, 0.780, TERM_STAND_YAW, 'T4'),
  // T2 Stands (07 - 10)
  standAtUV('07', 0.352, 0.764, TERM_STAND_YAW, 'T2'),
  standAtUV('08', 0.373, 0.754, TERM_STAND_YAW, 'T2'),
  standAtUV('09', 0.394, 0.744, TERM_STAND_YAW, 'T2'),
  standAtUV('10', 0.415, 0.734, TERM_STAND_YAW, 'T2'),
  // Cargo Stands (11 - 12, in front of Cargo Terminal SE of RWY 07/25)
  standAtUV('11', 0.566, 0.584, TERM_STAND_YAW, 'CARGO'),
  standAtUV('12', 0.602, 0.568, TERM_STAND_YAW, 'CARGO'),
];

const [atcX, atcZ] = uvToWorld(0.378, 0.514);
export const ATC_TOWER_POS = { x: atcX, z: atcZ };

const [cargoX, cargoZ] = uvToWorld(0.588, 0.618);
export const CARGO_HUB_POS = { x: cargoX, z: cargoZ, yawRad: RWY_07_25_ANGLE };
