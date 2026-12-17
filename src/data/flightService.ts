import {
  PARKING_STANDS,
  RWY_07_25,
  uvToWorld,
  worldToGeo,
  worldYawToTrack,
} from './airportLayout';

export type AircraftModelType = 'A320' | 'A321' | 'B757' | 'B777' | 'ATR72';

export type AirlineCode = 'IGO' | 'AIC' | 'BDA' | 'UAE' | 'LLR';

export type GroundFlightStatus =
  | 'Parked at Gate'
  | 'Taxiing'
  | 'Lining Up RWY 07'
  | 'Taking Off'
  | 'Climbing'
  | 'Final Approach'
  | 'Landing RWY 07';

export interface Fr24FlightPosition {
  fr24_id: string;
  flight: string;
  callsign: string;
  lat: number;
  lon: number;
  track: number;
  alt: number;
  gspeed: number;
  vspeed: number;
  squawk: string;
  timestamp: string;
  source: 'ADSB' | 'MLAT';
  hex: string;
  type: string;
  reg: string;
  painted_as: AirlineCode;
  operating_as: AirlineCode;
  orig_iata: string;
  orig_icao: string;
  dest_iata: string;
  dest_icao: string;
  eta: string;
}

export interface Fr24ResponsePayload {
  data: Fr24FlightPosition[];
}

export interface SimulatedFlightState {
  id: string;
  fr24: Fr24FlightPosition;
  airlineName: string;
  aircraftLabel: string;
  modelType: AircraftModelType;
  status: GroundFlightStatus;
  standLabel?: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  opacity: number;
  propellerSpeed: number;
  beaconPhase: number;
}

interface PathWaypoint {
  x: number;
  y: number;
  z: number;
  t: number;
  gspeed: number;
  vspeed: number;
  pitchDeg: number;
  status: GroundFlightStatus;
  opacity?: number;
}

interface FlightDefinition {
  id: string;
  fr24_id: string;
  flight: string;
  callsign: string;
  hex: string;
  typeCode: string;
  aircraftLabel: string;
  modelType: AircraftModelType;
  reg: string;
  airlineCode: AirlineCode;
  airlineName: string;
  squawk: string;
  origIata: string;
  origIcao: string;
  destIata: string;
  destIcao: string;
  mode: 'parked' | 'loop';
  standId?: string;
  loopDurationSec?: number;
  phaseOffsetSec?: number;
  waypoints?: PathWaypoint[];
}

function wpUV(
  u: number,
  v: number,
  y: number,
  t: number,
  gspeed: number,
  vspeed: number,
  pitchDeg: number,
  status: GroundFlightStatus,
  opacity = 1,
): PathWaypoint {
  const [x, z] = uvToWorld(u, v);
  return { x, y, z, t, gspeed, vspeed, pitchDeg, status, opacity };
}

// Compute extended approach & departure points collinear with RWY 07/25
const rwyDirX = Math.cos(RWY_07_25.angle);
const rwyDirZ = -Math.sin(RWY_07_25.angle);

function wpRwyOffset(
  distFromRwy07: number,
  y: number,
  t: number,
  gspeed: number,
  vspeed: number,
  pitchDeg: number,
  status: GroundFlightStatus,
  opacity = 1,
): PathWaypoint {
  return {
    x: RWY_07_25.x1 + rwyDirX * distFromRwy07,
    y,
    z: RWY_07_25.z1 + rwyDirZ * distFromRwy07,
    t,
    gspeed,
    vspeed,
    pitchDeg,
    status,
    opacity,
  };
}

// Runway 07/25 full circuit aligned to satellite runway + North parallel taxiway Alpha
const RWY07_FULL_CIRCUIT: PathWaypoint[] = [
  wpRwyOffset(-34, 19.0, 0, 138, -720, -3.0, 'Final Approach', 0),
  wpRwyOffset(-16, 10.5, 3.5, 134, -680, -2.5, 'Final Approach', 1),
  wpRwyOffset(2, 2.0, 8.5, 128, -420, 3.5, 'Landing RWY 07', 1),
  wpRwyOffset(18, 0.0, 12.0, 110, 0, 1.4, 'Landing RWY 07', 1),
  wpRwyOffset(56, 0.0, 20.0, 44, 0, 0, 'Landing RWY 07', 1),
  wpRwyOffset(84, 0.0, 28.0, 22, 0, 0, 'Taxiing', 1),
  // Exit onto Parallel Taxiway Alpha (East -> West)
  wpUV(0.735, 0.427, 0.0, 34.0, 16, 0, 0, 'Taxiing', 1),
  wpUV(0.420, 0.573, 0.0, 47.0, 18, 0, 0, 'Taxiing', 1),
  wpUV(0.135, 0.706, 0.0, 60.0, 14, 0, 0, 'Taxiing', 1),
  // Turn onto RWY 07 threshold lineup
  wpUV(0.135, 0.732, 0.0, 65.0, 8, 0, 0, 'Lining Up RWY 07', 1),
  wpRwyOffset(15, 0.0, 68.5, 4, 0, 0, 'Lining Up RWY 07', 1),
  wpRwyOffset(45, 0.0, 74.0, 92, 0, 0, 'Taking Off', 1),
  wpRwyOffset(78, 0.25, 79.5, 148, 920, 9.5, 'Taking Off', 1),
  wpRwyOffset(116, 9.5, 86.0, 172, 1950, 13.0, 'Climbing', 1),
  wpRwyOffset(146, 19.5, 92.5, 196, 2200, 12.0, 'Climbing', 1),
  wpRwyOffset(162, 24.0, 95.5, 205, 2300, 12.0, 'Climbing', 0),
];

// Ground taxiway loop along TWY A <-> Central Spine C1 <-> Central Apron C2
const GROUND_TAXI_CENTRAL_LOOP: PathWaypoint[] = [
  wpUV(0.346, 0.608, 0, 0, 15, 0, 0, 'Taxiing', 1),
  wpUV(0.346, 0.455, 0, 12, 16, 0, 0, 'Taxiing', 1),
  wpUV(0.515, 0.530, 0, 25, 15, 0, 0, 'Taxiing', 1),
  wpUV(0.420, 0.573, 0, 35, 17, 0, 0, 'Taxiing', 1),
  wpUV(0.346, 0.608, 0, 44, 15, 0, 0, 'Taxiing', 1),
];

// Ground taxiway loop along South Terminal Apron Lane (TWY B) <-> TWY A
const GROUND_TAXI_TERMINAL_LOOP: PathWaypoint[] = [
  wpUV(0.185, 0.768, 0, 0, 14, 0, 0, 'Taxiing', 1),
  wpUV(0.415, 0.661, 0, 18, 16, 0, 0, 'Taxiing', 1),
  wpUV(0.430, 0.569, 0, 26, 13, 0, 0, 'Taxiing', 1),
  wpUV(0.175, 0.688, 0, 46, 17, 0, 0, 'Taxiing', 1),
  wpUV(0.185, 0.768, 0, 54, 14, 0, 0, 'Taxiing', 1),
];

const FLIGHT_DEFINITIONS: FlightDefinition[] = [
  {
    id: 'flight-igo214',
    fr24_id: '38a1c920',
    flight: '6E214',
    callsign: 'IGO214',
    hex: '800C4E',
    typeCode: 'A20N',
    aircraftLabel: 'Airbus A320neo',
    modelType: 'A320',
    reg: 'VT-IVX',
    airlineCode: 'IGO',
    airlineName: 'IndiGo',
    squawk: '4215',
    origIata: 'MAA',
    origIcao: 'VOMM',
    destIata: 'BOM',
    destIcao: 'VABB',
    mode: 'loop',
    loopDurationSec: 95.5,
    phaseOffsetSec: 69.0,
    waypoints: RWY07_FULL_CIRCUIT,
  },
  {
    id: 'flight-aic540',
    fr24_id: '38a1d104',
    flight: 'AI540',
    callsign: 'AIC540',
    hex: '800A19',
    typeCode: 'A21N',
    aircraftLabel: 'Airbus A321neo',
    modelType: 'A321',
    reg: 'VT-PPN',
    airlineCode: 'AIC',
    airlineName: 'Air India',
    squawk: '3104',
    origIata: 'DEL',
    origIcao: 'VIDP',
    destIata: 'MAA',
    destIcao: 'VOMM',
    mode: 'loop',
    loopDurationSec: 95.5,
    phaseOffsetSec: 6.0,
    waypoints: RWY07_FULL_CIRCUIT,
  },
  {
    id: 'flight-igo712',
    fr24_id: '38a1e442',
    flight: '6E712',
    callsign: 'IGO712',
    hex: '8011B2',
    typeCode: 'A20N',
    aircraftLabel: 'Airbus A320neo',
    modelType: 'A320',
    reg: 'VT-ITD',
    airlineCode: 'IGO',
    airlineName: 'IndiGo',
    squawk: '4418',
    origIata: 'MAA',
    origIcao: 'VOMM',
    destIata: 'BLR',
    destIcao: 'VOBL',
    mode: 'loop',
    loopDurationSec: 95.5,
    phaseOffsetSec: 42.0,
    waypoints: RWY07_FULL_CIRCUIT,
  },
  {
    id: 'flight-bda402',
    fr24_id: '38a1f088',
    flight: 'BZ402',
    callsign: 'BDA402',
    hex: '80098C',
    typeCode: 'B752',
    aircraftLabel: 'Boeing 757-200F',
    modelType: 'B757',
    reg: 'VT-BDQ',
    airlineCode: 'BDA',
    airlineName: 'Blue Dart Aviation',
    squawk: '2051',
    origIata: 'MAA',
    origIcao: 'VOMM',
    destIata: 'CCU',
    destIcao: 'VECC',
    mode: 'loop',
    loopDurationSec: 44.0,
    phaseOffsetSec: 18.0,
    waypoints: GROUND_TAXI_CENTRAL_LOOP,
  },
  {
    id: 'flight-igo6318',
    fr24_id: '38a1f812',
    flight: '6E6318',
    callsign: 'IGO6318',
    hex: '8014D0',
    typeCode: 'A20N',
    aircraftLabel: 'Airbus A320neo',
    modelType: 'A320',
    reg: 'VT-IJU',
    airlineCode: 'IGO',
    airlineName: 'IndiGo',
    squawk: '4720',
    origIata: 'MAA',
    origIcao: 'VOMM',
    destIata: 'HYD',
    destIcao: 'VOHS',
    mode: 'loop',
    loopDurationSec: 54.0,
    phaseOffsetSec: 10.0,
    waypoints: GROUND_TAXI_TERMINAL_LOOP,
  },
  {
    id: 'flight-llr518',
    fr24_id: '38a2015a',
    flight: '9I518',
    callsign: 'LLR518',
    hex: '8007F3',
    typeCode: 'AT76',
    aircraftLabel: 'ATR 72-600',
    modelType: 'ATR72',
    reg: 'VT-RKJ',
    airlineCode: 'LLR',
    airlineName: 'Alliance Air',
    squawk: '1532',
    origIata: 'TRZ',
    origIcao: 'VOTR',
    destIata: 'MAA',
    destIcao: 'VOMM',
    mode: 'loop',
    loopDurationSec: 54.0,
    phaseOffsetSec: 36.0,
    waypoints: GROUND_TAXI_TERMINAL_LOOP,
  },
  {
    id: 'flight-uae545',
    fr24_id: '38a214c8',
    flight: 'EK545',
    callsign: 'UAE545',
    hex: '8963A2',
    typeCode: 'B77W',
    aircraftLabel: 'Boeing 777-300ER',
    modelType: 'B777',
    reg: 'A6-EGO',
    airlineCode: 'UAE',
    airlineName: 'Emirates',
    squawk: '5201',
    origIata: 'DXB',
    origIcao: 'OMDB',
    destIata: 'MAA',
    destIcao: 'VOMM',
    mode: 'parked',
    standId: '08',
  },
  {
    id: 'flight-aic430',
    fr24_id: '38a2199b',
    flight: 'AI430',
    callsign: 'AIC430',
    hex: '800C11',
    typeCode: 'A21N',
    aircraftLabel: 'Airbus A321neo',
    modelType: 'A321',
    reg: 'VT-PPL',
    airlineCode: 'AIC',
    airlineName: 'Air India',
    squawk: '3319',
    origIata: 'MAA',
    origIcao: 'VOMM',
    destIata: 'SIN',
    destIcao: 'WSSS',
    mode: 'parked',
    standId: '05',
  },
  {
    id: 'flight-llr502',
    fr24_id: '38a22310',
    flight: '9I502',
    callsign: 'LLR502',
    hex: '800642',
    typeCode: 'AT76',
    aircraftLabel: 'ATR 72-600',
    modelType: 'ATR72',
    reg: 'VT-AIY',
    airlineCode: 'LLR',
    airlineName: 'Alliance Air',
    squawk: '1407',
    origIata: 'MAA',
    origIcao: 'VOMM',
    destIata: 'JAF',
    destIcao: 'VCCJ',
    mode: 'parked',
    standId: '02',
  },
  {
    id: 'flight-bda418',
    fr24_id: '38a2277f',
    flight: 'BZ418',
    callsign: 'BDA418',
    hex: '80091E',
    typeCode: 'B752',
    aircraftLabel: 'Boeing 757-200F',
    modelType: 'B757',
    reg: 'VT-BDN',
    airlineCode: 'BDA',
    airlineName: 'Blue Dart Aviation',
    squawk: '2084',
    origIata: 'BLR',
    origIcao: 'VOBL',
    destIata: 'MAA',
    destIcao: 'VOMM',
    mode: 'parked',
    standId: '12',
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function sampleWaypoints(waypoints: PathWaypoint[], timeInLoop: number) {
  let idx = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    if (timeInLoop >= waypoints[i].t && timeInLoop <= waypoints[i + 1].t) {
      idx = i;
      break;
    }
  }
  const w0 = waypoints[idx];
  const w1 = waypoints[idx + 1];
  const segDur = Math.max(0.001, w1.t - w0.t);
  const rawAlpha = (timeInLoop - w0.t) / segDur;
  const alpha = smoothstep(rawAlpha);

  const x = lerp(w0.x, w1.x, rawAlpha);
  const y = lerp(w0.y, w1.y, alpha);
  const z = lerp(w0.z, w1.z, rawAlpha);
  const gspeed = Math.round(lerp(w0.gspeed, w1.gspeed, rawAlpha));
  const vspeed = Math.round(lerp(w0.vspeed, w1.vspeed, alpha));
  const pitch = (lerp(w0.pitchDeg, w1.pitchDeg, alpha) * Math.PI) / 180;
  const opacity = lerp(w0.opacity ?? 1, w1.opacity ?? 1, rawAlpha);

  const dx = w1.x - w0.x;
  const dz = w1.z - w0.z;
  let yaw = Math.atan2(-dz, dx);

  const cornerWindow = 0.22;
  if (rawAlpha > 1 - cornerWindow && idx + 2 < waypoints.length) {
    const w2 = waypoints[idx + 2];
    const nextYaw = Math.atan2(-(w2.z - w1.z), w2.x - w1.x);
    const blend = smoothstep((rawAlpha - (1 - cornerWindow)) / (cornerWindow * 2));
    yaw = lerpAngle(yaw, nextYaw, blend);
  } else if (rawAlpha < cornerWindow && idx > 0) {
    const wPrev = waypoints[idx - 1];
    const prevYaw = Math.atan2(-(w0.z - wPrev.z), w0.x - wPrev.x);
    const blend = smoothstep((cornerWindow - rawAlpha) / (cornerWindow * 2));
    yaw = lerpAngle(yaw, prevYaw, blend);
  }

  return {
    x,
    y,
    z,
    yaw,
    pitch,
    roll: 0,
    gspeed,
    vspeed,
    status: rawAlpha < 0.7 ? w0.status : w1.status,
    opacity,
  };
}

export function getSimulatedFlights(simTimeSec: number): SimulatedFlightState[] {
  const isoNow = new Date(Date.now()).toISOString();
  const etaDefault = new Date(Date.now() + 95 * 60 * 1000).toISOString();

  return FLIGHT_DEFINITIONS.map((def, idx) => {
    let x = 0;
    let y = 0;
    let z = 0;
    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let gspeed = 0;
    let vspeed = 0;
    let opacity = 1;
    let status: GroundFlightStatus = 'Parked at Gate';
    let standLabel: string | undefined;

    if (def.mode === 'parked' && def.standId) {
      const stand = PARKING_STANDS.find((s) => s.id === def.standId) ?? PARKING_STANDS[0];
      x = stand.x;
      y = 0;
      z = stand.z;
      yaw = stand.yawRad;
      gspeed = 0;
      vspeed = 0;
      status = 'Parked at Gate';
      standLabel = stand.label;
    } else if (def.waypoints && def.loopDurationSec) {
      const phase =
        (((simTimeSec + (def.phaseOffsetSec ?? 0)) % def.loopDurationSec) +
          def.loopDurationSec) %
        def.loopDurationSec;
      const sample = sampleWaypoints(def.waypoints, phase);
      x = sample.x;
      y = sample.y;
      z = sample.z;
      yaw = sample.yaw;
      pitch = sample.pitch;
      roll = sample.roll;
      gspeed = sample.gspeed;
      vspeed = sample.vspeed;
      status = sample.status;
      opacity = sample.opacity;
    }

    const { lat, lon } = worldToGeo(x, z);
    const track = worldYawToTrack(yaw);
    const altFeet = Math.max(0, Math.round(y * 120));

    const fr24: Fr24FlightPosition = {
      fr24_id: def.fr24_id,
      flight: def.flight,
      callsign: def.callsign,
      lat,
      lon,
      track,
      alt: altFeet,
      gspeed,
      vspeed,
      squawk: def.squawk,
      timestamp: isoNow,
      source: 'ADSB',
      hex: def.hex,
      type: def.typeCode,
      reg: def.reg,
      painted_as: def.airlineCode,
      operating_as: def.airlineCode,
      orig_iata: def.origIata,
      orig_icao: def.origIcao,
      dest_iata: def.destIata,
      dest_icao: def.destIcao,
      eta: etaDefault,
    };

    return {
      id: def.id,
      fr24,
      airlineName: def.airlineName,
      aircraftLabel: def.aircraftLabel,
      modelType: def.modelType,
      status,
      standLabel,
      x,
      y,
      z,
      yaw,
      pitch,
      roll,
      opacity,
      propellerSpeed: def.modelType === 'ATR72' ? (def.mode === 'parked' ? 2.5 : 22) : 0,
      beaconPhase: idx * 0.9,
    };
  });
}

export function getFr24PayloadSnapshot(simTimeSec: number): Fr24ResponsePayload {
  return {
    data: getSimulatedFlights(simTimeSec).map((f) => f.fr24),
  };
}
