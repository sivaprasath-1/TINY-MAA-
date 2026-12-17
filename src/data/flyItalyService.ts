import {
  ISLAND_DEPTH,
  ISLAND_WIDTH,
  PARKING_STANDS,
  RWY_07_25,
  worldToGeo,
  worldYawToTrack,
} from './airportLayout';
import {
  AircraftModelType,
  AirlineCode,
  GroundFlightStatus,
  SimulatedFlightState,
} from './flightService';
import { geoToWorld } from './maaGeoJson';

export interface FlyItalyAircraft {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  lat?: number;
  lon?: number;
  lastPosition?: {
    lat?: number;
    lon?: number;
  };
  alt_baro?: number | 'ground';
  alt_geom?: number;
  gs?: number;
  track?: number;
  true_heading?: number;
  mag_heading?: number;
  baro_rate?: number;
  squawk?: string;
  category?: string;
}

export type LiveProviderName = 'FlyItalyADSB' | 'adsb.lol' | 'OpenSky';

interface FlyItalyApiResponse {
  provider?: LiveProviderName | null;
  now?: number;
  count?: number;
  total?: number;
  ac?: FlyItalyAircraft[];
  error?: string;
}

interface InterpolatedTrack {
  id: string;
  hex: string;
  callsign: string;
  flight: string;
  reg: string;
  airlineCode: AirlineCode;
  airlineName: string;
  modelType: AircraftModelType;
  typeCode: string;
  aircraftLabel: string;
  squawk: string;
  lat: number;
  lon: number;
  trackDeg: number;
  altFeet: number;
  gspeedKt: number;
  vspeedFpm: number;
  onGround: boolean;
  status: GroundFlightStatus;
  prevX: number;
  prevY: number;
  prevZ: number;
  prevYaw: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  pollTimestamp: number;
  lastSeenMs: number;
  beaconPhase: number;
  mode: 'live' | 'landing';
  landingStartMs: number;
  landingStartX: number;
  landingStartY: number;
  landingStartZ: number;
  landingStartYaw: number;
  landingDir: 1 | -1;
}

export const FLYITALY_POLL_INTERVAL_MS = 12000;
const RETAIN_LIVE_MS = 120000;
const MAX_CONSECUTIVE_FAILS = 3;
const LANDING_GLIDE_MS = 8000;
const LANDING_ROLLOUT_MS = 20000;
const LANDING_TOTAL_MS = 80000; // 20s glide+rollout + 60s apron hold
const CHENNAI_ELEVATION_FT = 52;
// Runway 07/25 surface sits at y = 0.044; keep ground aircraft at GROUND_Y + 0.15 above tarmac & runway
export const GROUND_Y = 0.044;
export const MIN_AIRCRAFT_Y = GROUND_Y + 0.15;

const AIRLINE_MAP: Record<string, { code: AirlineCode; name: string }> = {
  IGO: { code: 'IGO', name: 'IndiGo' },
  AIC: { code: 'AIC', name: 'Air India' },
  AXB: { code: 'AIC', name: 'Air India Express' },
  VTI: { code: 'AIC', name: 'Vistara' },
  BDA: { code: 'BDA', name: 'Blue Dart Aviation' },
  UAE: { code: 'UAE', name: 'Emirates' },
  LLR: { code: 'LLR', name: 'Alliance Air' },
  AKJ: { code: 'LLR', name: 'Akasa Air' },
  SEJ: { code: 'AIC', name: 'SpiceJet' },
  SIA: { code: 'UAE', name: 'Singapore Airlines' },
  QTR: { code: 'UAE', name: 'Qatar Airways' },
  ETH: { code: 'UAE', name: 'Etihad Airways' },
  THA: { code: 'UAE', name: 'Thai Airways' },
  CSS: { code: 'BDA', name: 'SF Airlines' },
};

const FALLBACK_CODES: AirlineCode[] = ['IGO', 'AIC', 'BDA', 'UAE', 'LLR'];

interface ParkedGateTemplate {
  id: string;
  standId: string;
  flight: string;
  callsign: string;
  reg: string;
  hex: string;
  airlineCode: AirlineCode;
  airlineName: string;
  modelType: AircraftModelType;
  typeCode: string;
  aircraftLabel: string;
  origIata: string;
  destIata: string;
}

const PARKED_GATE_TEMPLATES: ParkedGateTemplate[] = [
  {
    id: 'gate-igo312',
    standId: '02',
    flight: '6E312',
    callsign: 'IGO312',
    reg: 'VT-IJP',
    hex: '800D14',
    airlineCode: 'IGO',
    airlineName: 'IndiGo',
    modelType: 'A320',
    typeCode: 'A20N',
    aircraftLabel: 'Airbus A320neo',
    origIata: 'MAA',
    destIata: 'DEL',
  },
  {
    id: 'gate-axb618',
    standId: '05',
    flight: 'IX618',
    callsign: 'AXB618',
    reg: 'VT-AXZ',
    hex: '800B22',
    airlineCode: 'AIC',
    airlineName: 'Air India Express',
    modelType: 'A320',
    typeCode: 'B38M',
    aircraftLabel: 'Boeing 737 MAX 8',
    origIata: 'SZX',
    destIata: 'MAA',
  },
  {
    id: 'gate-aic430',
    standId: '07',
    flight: 'AI430',
    callsign: 'AIC430',
    reg: 'VT-PPL',
    hex: '800C11',
    airlineCode: 'AIC',
    airlineName: 'Air India',
    modelType: 'A321',
    typeCode: 'A21N',
    aircraftLabel: 'Airbus A321neo',
    origIata: 'MAA',
    destIata: 'SIN',
  },
  {
    id: 'gate-uae545',
    standId: '09',
    flight: 'EK545',
    callsign: 'UAE545',
    reg: 'A6-EGO',
    hex: '8963A2',
    airlineCode: 'UAE',
    airlineName: 'Emirates',
    modelType: 'B777',
    typeCode: 'B77W',
    aircraftLabel: 'Boeing 777-300ER',
    origIata: 'DXB',
    destIata: 'MAA',
  },
  {
    id: 'gate-bda418',
    standId: '12',
    flight: 'BZ418',
    callsign: 'BDA418',
    reg: 'VT-BDN',
    hex: '80091E',
    airlineCode: 'BDA',
    airlineName: 'Blue Dart Aviation',
    modelType: 'B757',
    typeCode: 'B752',
    aircraftLabel: 'Boeing 757-200F',
    origIata: 'BLR',
    destIata: 'MAA',
  },
];

function resolveAirline(callsign: string, hex: string): { code: AirlineCode; name: string } {
  const prefix = callsign.slice(0, 3).toUpperCase();
  if (AIRLINE_MAP[prefix]) {
    return AIRLINE_MAP[prefix];
  }
  const hash = hex.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const code = FALLBACK_CODES[hash % FALLBACK_CODES.length];
  return {
    code,
    name: prefix ? `Live Traffic (${prefix})` : 'Live Traffic',
  };
}

function resolveAircraftModel(typeCodeRaw: string | undefined): {
  modelType: AircraftModelType;
  typeCode: string;
  label: string;
} {
  const t = (typeCodeRaw ?? '').trim().toUpperCase();
  if (t.startsWith('AT7') || t.startsWith('AT4') || t === 'DH8D') {
    return { modelType: 'ATR72', typeCode: t || 'AT76', label: 'ATR 72-600' };
  }
  if (t === 'A21N' || t === 'A321') {
    return { modelType: 'A321', typeCode: t, label: 'Airbus A321neo' };
  }
  if (t === 'B752' || t === 'B753' || t === 'B763' || t === 'B762') {
    return { modelType: 'B757', typeCode: t, label: `Boeing ${t}` };
  }
  if (t === 'B77W' || t === 'B772' || t === 'B77L' || t === 'B788' || t === 'B789' || t === 'A359' || t === 'A333') {
    return { modelType: 'B777', typeCode: t, label: `Widebody ${t}` };
  }
  return { modelType: 'A320', typeCode: t || 'A20N', label: t ? `Aircraft ${t}` : 'Airbus A320neo' };
}

function trackDegToWorldYaw(trackDeg: number): number {
  return ((90 - trackDeg) * Math.PI) / 180;
}

const HALF_ISLAND_W = ISLAND_WIDTH / 2;
const HALF_ISLAND_D = ISLAND_DEPTH / 2;
const MAX_APPROACH_MARGIN = 34;

/**
 * Keeps coordinates inside the airport island 1:1 exact, while smoothly compressing
 * approaching/departing flights outside the satellite map edges so they remain visible.
 */
function softClampToDioramaBounds(wx: number, wz: number): [number, number] {
  const clampAxis = (val: number, halfSpan: number) => {
    const absVal = Math.abs(val);
    if (absVal <= halfSpan) return val;
    const overshoot = absVal - halfSpan;
    const compressed = overshoot / (1 + overshoot / MAX_APPROACH_MARGIN);
    return Math.sign(val) * (halfSpan + compressed);
  };
  return [clampAxis(wx, HALF_ISLAND_W), clampAxis(wz, HALF_ISLAND_D)];
}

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

const RWY_DIR_X = Math.cos(RWY_07_25.angle);
const RWY_DIR_Z = -Math.sin(RWY_07_25.angle);
const RWY_PERP_X = -RWY_DIR_Z;
const RWY_PERP_Z = RWY_DIR_X;

function startLandingAnimation(tr: InterpolatedTrack, nowMs: number) {
  if (tr.mode === 'landing') return;
  const alpha = Math.min(1, Math.max(0, (nowMs - tr.pollTimestamp) / FLYITALY_POLL_INTERVAL_MS));
  const curX = lerp(tr.prevX, tr.targetX, alpha);
  const curY = Math.max(lerp(tr.prevY, tr.targetY, alpha), MIN_AIRCRAFT_Y);
  const curZ = lerp(tr.prevZ, tr.targetZ, alpha);
  const curYaw = lerpAngle(tr.prevYaw, tr.targetYaw, alpha);

  const dot = Math.cos(curYaw) * RWY_DIR_X + -Math.sin(curYaw) * RWY_DIR_Z;
  tr.mode = 'landing';
  tr.landingStartMs = nowMs;
  tr.landingStartX = curX;
  tr.landingStartY = curY;
  tr.landingStartZ = curZ;
  tr.landingStartYaw = curYaw;
  tr.landingDir = dot >= 0 ? 1 : -1;
}

function sampleLandingAnimation(tr: InterpolatedTrack, nowMs: number) {
  const elapsed = Math.max(0, nowMs - tr.landingStartMs);
  const dir = tr.landingDir;
  const rwyYaw = dir === 1 ? RWY_07_25.angle : RWY_07_25.angle + Math.PI;

  const thresholdX = dir === 1 ? RWY_07_25.x1 : RWY_07_25.x2;
  const thresholdZ = dir === 1 ? RWY_07_25.z1 : RWY_07_25.z2;
  const tdX = thresholdX + dir * RWY_DIR_X * (RWY_07_25.length * 0.16);
  const tdZ = thresholdZ + dir * RWY_DIR_Z * (RWY_07_25.length * 0.16);
  const rollEndX = thresholdX + dir * RWY_DIR_X * (RWY_07_25.length * 0.68);
  const rollEndZ = thresholdZ + dir * RWY_DIR_Z * (RWY_07_25.length * 0.68);
  // Turn toward South-East terminal apron (+perp)
  const apronX = rollEndX - RWY_PERP_X * 7.5;
  const apronZ = rollEndZ - RWY_PERP_Z * 7.5;

  if (elapsed < LANDING_GLIDE_MS) {
    const t = elapsed / LANDING_GLIDE_MS;
    const s = smoothstep(t);
    return {
      x: lerp(tr.landingStartX, tdX, t),
      y: Math.max(lerp(tr.landingStartY, MIN_AIRCRAFT_Y, s), MIN_AIRCRAFT_Y),
      z: lerp(tr.landingStartZ, tdZ, t),
      yaw: lerpAngle(tr.landingStartYaw, rwyYaw, s),
      pitch: t > 0.7 ? 0.05 : -0.04,
      gspeed: Math.round(lerp(Math.max(115, tr.gspeedKt), 125, t)),
      altFeet: Math.max(0, Math.round(lerp(Math.max(200, tr.altFeet), 0, s))),
      status: 'Landing RWY 07' as GroundFlightStatus,
    };
  }

  if (elapsed < LANDING_ROLLOUT_MS) {
    const t = (elapsed - LANDING_GLIDE_MS) / (LANDING_ROLLOUT_MS - LANDING_GLIDE_MS);
    const decel = 1 - Math.pow(1 - t, 1.8);
    return {
      x: lerp(tdX, rollEndX, decel),
      y: MIN_AIRCRAFT_Y,
      z: lerp(tdZ, rollEndZ, decel),
      yaw: rwyYaw,
      pitch: 0,
      gspeed: Math.round(lerp(125, 14, decel)),
      altFeet: 0,
      status: (t < 0.75 ? 'Landing RWY 07' : 'Taxiing') as GroundFlightStatus,
    };
  }

  const taxiFrac = Math.min(1, (elapsed - LANDING_ROLLOUT_MS) / 8000);
  const sTaxi = smoothstep(taxiFrac);
  const apronYaw = Math.atan2(-(apronZ - rollEndZ), apronX - rollEndX);
  return {
    x: lerp(rollEndX, apronX, sTaxi),
    y: MIN_AIRCRAFT_Y,
    z: lerp(rollEndZ, apronZ, sTaxi),
    yaw: lerpAngle(rwyYaw, apronYaw, sTaxi),
    pitch: 0,
    gspeed: taxiFrac < 1 ? 10 : 0,
    altFeet: 0,
    status: (taxiFrac < 1 ? 'Taxiing' : 'Parked at Gate') as GroundFlightStatus,
  };
}

export class FlyItalyLiveTracker {
  private tracks = new Map<string, InterpolatedTrack>();
  private timerId: number | null = null;
  private isLive = false;
  private disposed = false;
  private consecutiveEmptyOrFail = 0;
  private lastLiveSuccessMs = 0;
  private liveProvider: LiveProviderName = 'FlyItalyADSB';
  private fallbackReason = 'Connecting to live ADS-B feeds…';

  start() {
    this.poll();
    this.timerId = window.setInterval(() => this.poll(), FLYITALY_POLL_INTERVAL_MS);
  }

  dispose() {
    this.disposed = true;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.tracks.clear();
  }

  hasLiveFlights(): boolean {
    return this.isLive && this.tracks.size > 0;
  }

  getStaleSeconds(): number {
    if (!this.isLive || this.consecutiveEmptyOrFail === 0 || this.lastLiveSuccessMs === 0) {
      return 0;
    }
    return Math.max(0, Math.floor((performance.now() - this.lastLiveSuccessMs) / 1000));
  }

  getFallbackReason(): string {
    return this.fallbackReason;
  }

  getLiveProvider(): LiveProviderName {
    return this.liveProvider;
  }

  private handleEmptyOrError(reason: string) {
    const now = performance.now();
    this.consecutiveEmptyOrFail += 1;
    this.fallbackReason = reason;

    // Prune expired tracks (>120s retained or completed 60s apron hold)
    for (const [id, tr] of this.tracks.entries()) {
      if (tr.mode === 'landing') {
        if (now - tr.landingStartMs >= LANDING_TOTAL_MS) {
          this.tracks.delete(id);
        }
      } else if (now - tr.lastSeenMs >= RETAIN_LIVE_MS) {
        this.tracks.delete(id);
      }
    }

    if (this.consecutiveEmptyOrFail < MAX_CONSECUTIVE_FAILS && this.tracks.size > 0) {
      // Retain most recent live aircraft for up to 120s before falling back to mock
      this.isLive = true;
      return;
    }

    this.isLive = false;
    this.tracks.clear();
  }

  private async poll() {
    if (this.disposed) return;
    try {
      const res = await fetch('/api/flyitaly/traffic', { cache: 'no-store' });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        let detail = bodyText || res.statusText;
        try {
          const parsed = JSON.parse(bodyText) as { error?: string };
          if (parsed.error) detail = parsed.error;
        } catch {
          // keep raw bodyText
        }
        console.error(`[FlyItalyADSB] HTTP ${res.status} ${res.statusText}:`, detail);
        this.handleEmptyOrError(`HTTP ${res.status}: ${detail}`);
        return;
      }

      const data = (await res.json()) as FlyItalyApiResponse;
      const acList = data.ac;
      if (!Array.isArray(acList) || acList.length === 0) {
        const msg = data.error || '0 aircraft across FlyItalyADSB, adsb.lol, and OpenSky';
        console.info(`[Live ADS-B] ${msg}`);
        this.handleEmptyOrError(msg);
        return;
      }

      if (data.provider) {
        this.liveProvider = data.provider;
      }

      const now = performance.now();
      const nextIds = new Set<string>();
      let airborneCount = 0;
      let groundCount = 0;

      for (const ac of acList) {
        const hex = ac.hex?.trim();
        if (!hex) continue;

        const rawLat =
          typeof ac.lat === 'number' && Number.isFinite(ac.lat)
            ? ac.lat
            : typeof ac.lastPosition?.lat === 'number' && Number.isFinite(ac.lastPosition.lat)
              ? ac.lastPosition.lat
              : null;
        const rawLon =
          typeof ac.lon === 'number' && Number.isFinite(ac.lon)
            ? ac.lon
            : typeof ac.lastPosition?.lon === 'number' && Number.isFinite(ac.lastPosition.lon)
              ? ac.lastPosition.lon
              : null;

        if (rawLat === null || rawLon === null) continue;

        const id = `live-${hex}`;
        nextIds.add(id);

        const existing = this.tracks.get(id);
        const callsign = (ac.flight ?? '').trim() || (ac.r ?? '').trim() || hex.toUpperCase();
        const reg = (ac.r ?? '').trim() || hex.toUpperCase();

        let onGround = false;
        let altFeet = 0;
        if (ac.alt_baro === 'ground' || typeof ac.alt_baro !== 'number') {
          if (
            ac.alt_baro !== 'ground' &&
            typeof ac.alt_geom === 'number' &&
            Number.isFinite(ac.alt_geom)
          ) {
            altFeet = Math.max(0, Math.round(ac.alt_geom));
          } else {
            onGround = true;
            altFeet = 0;
          }
        } else {
          altFeet = Number.isFinite(ac.alt_baro) ? Math.max(0, Math.round(ac.alt_baro)) : 0;
          if (!Number.isFinite(ac.alt_baro)) {
            onGround = true;
          }
        }

        const gspeedKt =
          typeof ac.gs === 'number' && Number.isFinite(ac.gs) ? Math.max(0, Math.round(ac.gs)) : 0;
        const trackDeg =
          typeof ac.track === 'number' && Number.isFinite(ac.track)
            ? ac.track
            : typeof ac.true_heading === 'number' && Number.isFinite(ac.true_heading)
              ? ac.true_heading
              : typeof ac.mag_heading === 'number' && Number.isFinite(ac.mag_heading)
                ? ac.mag_heading
                : existing?.trackDeg ?? 0;
        const vspeedFpm =
          typeof ac.baro_rate === 'number' && Number.isFinite(ac.baro_rate)
            ? Math.round(ac.baro_rate)
            : 0;
        const squawk = (ac.squawk ?? '0000').trim() || '0000';

        const [rawX, rawZ] = geoToWorld(rawLon, rawLat);
        const [targetX, targetZ] = softClampToDioramaBounds(rawX, rawZ);
        const rawTargetY = onGround
          ? MIN_AIRCRAFT_Y
          : Math.min(28, MIN_AIRCRAFT_Y + Math.max(0, (altFeet - CHENNAI_ELEVATION_FT) / 145));
        const targetY = Number.isFinite(rawTargetY)
          ? Math.max(rawTargetY, MIN_AIRCRAFT_Y)
          : MIN_AIRCRAFT_Y;
        const targetYaw = trackDegToWorldYaw(trackDeg);

        let status: GroundFlightStatus = 'Taxiing';
        if (onGround || altFeet <= CHENNAI_ELEVATION_FT + 30) {
          onGround = true;
          groundCount += 1;
          status = gspeedKt < 3 ? 'Parked at Gate' : 'Taxiing';
        } else {
          airborneCount += 1;
          if (vspeedFpm > 250) {
            status = 'Climbing';
          } else if (altFeet < 3500) {
            status = 'Final Approach';
          } else {
            status = 'Climbing';
          }
        }

        const airline = resolveAirline(callsign, hex);
        const modelInfo = resolveAircraftModel(ac.t);

        if (existing) {
          if (existing.mode === 'landing' && (onGround || altFeet < 800)) {
            // Let active landing rollout continue smoothly
            existing.lastSeenMs = now;
            continue;
          }
          existing.mode = 'live';
          const alpha = Math.min(1, (now - existing.pollTimestamp) / FLYITALY_POLL_INTERVAL_MS);
          existing.prevX = lerp(existing.prevX, existing.targetX, alpha);
          existing.prevY = Math.max(lerp(existing.prevY, existing.targetY, alpha), MIN_AIRCRAFT_Y);
          existing.prevZ = lerp(existing.prevZ, existing.targetZ, alpha);
          existing.prevYaw = lerpAngle(existing.prevYaw, existing.targetYaw, alpha);
          existing.targetX = targetX;
          existing.targetY = targetY;
          existing.targetZ = targetZ;
          existing.targetYaw = targetYaw;
          existing.pollTimestamp = now;
          existing.lastSeenMs = now;
          existing.callsign = callsign;
          existing.flight = callsign;
          existing.reg = reg;
          existing.squawk = squawk;
          existing.lat = Number(rawLat.toFixed(5));
          existing.lon = Number(rawLon.toFixed(5));
          existing.trackDeg = Math.round(((trackDeg % 360) + 360) % 360);
          existing.altFeet = altFeet;
          existing.gspeedKt = gspeedKt;
          existing.vspeedFpm = vspeedFpm;
          existing.onGround = onGround;
          existing.status = status;

          // Descending below 800 ft near Chennai Airport -> trigger smooth landing animation
          const nearVomm =
            rawLat >= 12.91 && rawLat <= 13.07 && rawLon >= 80.04 && rawLon <= 80.30;
          if (nearVomm && !onGround && altFeet < 800 && vspeedFpm <= 100) {
            startLandingAnimation(existing, now);
          }
        } else {
          const newTrack: InterpolatedTrack = {
            id,
            hex,
            callsign,
            flight: callsign,
            reg,
            airlineCode: airline.code,
            airlineName: airline.name,
            modelType: modelInfo.modelType,
            typeCode: modelInfo.typeCode,
            aircraftLabel: modelInfo.label,
            squawk,
            lat: Number(rawLat.toFixed(5)),
            lon: Number(rawLon.toFixed(5)),
            trackDeg: Math.round(((trackDeg % 360) + 360) % 360),
            altFeet,
            gspeedKt,
            vspeedFpm,
            onGround,
            status,
            prevX: targetX,
            prevY: targetY,
            prevZ: targetZ,
            prevYaw: targetYaw,
            targetX,
            targetY,
            targetZ,
            targetYaw,
            pollTimestamp: now,
            lastSeenMs: now,
            beaconPhase: (this.tracks.size * 0.9) % (Math.PI * 2),
            mode: 'live',
            landingStartMs: 0,
            landingStartX: targetX,
            landingStartY: targetY,
            landingStartZ: targetZ,
            landingStartYaw: targetYaw,
            landingDir: 1,
          };
          this.tracks.set(id, newTrack);
        }
      }

      // Transition disappearing aircraft inside airport zone into smooth landing/apron hold
      for (const [id, tr] of this.tracks.entries()) {
        if (!nextIds.has(id)) {
          const inAirportZone =
            tr.lat >= 12.94 &&
            tr.lat <= 13.04 &&
            tr.lon >= 80.08 &&
            tr.lon <= 80.26 &&
            (tr.onGround || tr.altFeet < 2500);

          if (tr.mode === 'landing') {
            if (now - tr.landingStartMs >= LANDING_TOTAL_MS) {
              this.tracks.delete(id);
            } else {
              groundCount += 1;
            }
          } else if (inAirportZone) {
            startLandingAnimation(tr, now);
            groundCount += 1;
          } else if (now - tr.lastSeenMs >= RETAIN_LIVE_MS) {
            this.tracks.delete(id);
          }
        }
      }

      const parkedCount = PARKED_GATE_TEMPLATES.length;
      console.info(
        `[${this.liveProvider}] Active aircraft — Airborne: ${airborneCount}, Ground: ${groundCount}, Parked at gates: ${parkedCount}`,
      );

      if (this.tracks.size > 0) {
        this.consecutiveEmptyOrFail = 0;
        this.lastLiveSuccessMs = now;
        this.isLive = true;
        this.fallbackReason = `Connected to ${this.liveProvider}`;
      } else {
        this.handleEmptyOrError(`${this.liveProvider} returned aircraft without valid lat/lon`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      console.error('[FlyItalyADSB] Fetch error:', msg);
      this.handleEmptyOrError(`Network error: ${msg}`);
    }
  }

  getInterpolatedFlights(nowMs: number): SimulatedFlightState[] {
    const isoNow = new Date().toISOString();
    const result: SimulatedFlightState[] = [];

    for (const tr of this.tracks.values()) {
      let x: number;
      let y: number;
      let z: number;
      let yaw: number;
      let pitch: number;
      let altFeet = tr.altFeet;
      let gspeedKt = tr.gspeedKt;
      let status = tr.status;

      if (tr.mode === 'landing') {
        if (nowMs - tr.landingStartMs >= LANDING_TOTAL_MS) continue;
        const l = sampleLandingAnimation(tr, nowMs);
        x = l.x;
        y = l.y;
        z = l.z;
        yaw = l.yaw;
        pitch = l.pitch;
        altFeet = l.altFeet;
        gspeedKt = l.gspeed;
        status = l.status;
      } else {
        const alpha = Math.min(1, Math.max(0, (nowMs - tr.pollTimestamp) / FLYITALY_POLL_INTERVAL_MS));
        x = lerp(tr.prevX, tr.targetX, alpha);
        y = Math.max(lerp(tr.prevY, tr.targetY, alpha), MIN_AIRCRAFT_Y);
        z = lerp(tr.prevZ, tr.targetZ, alpha);
        yaw = lerpAngle(tr.prevYaw, tr.targetYaw, alpha);
        pitch = tr.onGround ? 0 : Math.max(-0.12, Math.min(0.18, tr.vspeedFpm / 12000));
      }

      result.push({
        id: tr.id,
        fr24: {
          fr24_id: tr.hex,
          flight: tr.flight,
          callsign: tr.callsign,
          lat: tr.lat,
          lon: tr.lon,
          track: tr.trackDeg,
          alt: altFeet,
          gspeed: gspeedKt,
          vspeed: tr.vspeedFpm,
          squawk: tr.squawk,
          timestamp: isoNow,
          source: 'ADSB',
          hex: tr.hex.toUpperCase(),
          type: tr.typeCode,
          reg: tr.reg,
          painted_as: tr.airlineCode,
          operating_as: tr.airlineCode,
          orig_iata: 'MAA',
          orig_icao: 'VOMM',
          dest_iata: 'LIVE',
          dest_icao: 'ADSB',
          eta: isoNow,
        },
        airlineName: tr.airlineName,
        aircraftLabel: tr.aircraftLabel,
        modelType: tr.modelType,
        status,
        x,
        y,
        z,
        yaw,
        pitch,
        roll: 0,
        opacity: 1,
        propellerSpeed: tr.modelType === 'ATR72' ? (gspeedKt < 3 ? 2.5 : 22) : 0,
        beaconPhase: tr.beaconPhase,
      });
    }

    // Populate static parked gate aircraft at terminal apron stands (skipping any stand occupied by live traffic)
    for (let i = 0; i < PARKED_GATE_TEMPLATES.length; i++) {
      const tpl = PARKED_GATE_TEMPLATES[i];
      const stand = PARKING_STANDS.find((s) => s.id === tpl.standId);
      if (!stand) continue;

      const occupiedByLive = result.some(
        (live) => Math.hypot(live.x - stand.x, live.z - stand.z) < 2.6,
      );
      if (occupiedByLive) continue;

      const { lat, lon } = worldToGeo(stand.x, stand.z);
      result.push({
        id: tpl.id,
        fr24: {
          fr24_id: tpl.hex,
          flight: tpl.flight,
          callsign: tpl.callsign,
          lat,
          lon,
          track: worldYawToTrack(stand.yawRad),
          alt: 0,
          gspeed: 0,
          vspeed: 0,
          squawk: '0000',
          timestamp: isoNow,
          source: 'ADSB',
          hex: tpl.hex,
          type: tpl.typeCode,
          reg: tpl.reg,
          painted_as: tpl.airlineCode,
          operating_as: tpl.airlineCode,
          orig_iata: tpl.origIata,
          orig_icao: 'VOMM',
          dest_iata: tpl.destIata,
          dest_icao: 'VOMM',
          eta: isoNow,
        },
        airlineName: tpl.airlineName,
        aircraftLabel: tpl.aircraftLabel,
        modelType: tpl.modelType,
        status: 'Parked at Gate',
        standLabel: stand.label,
        x: stand.x,
        y: MIN_AIRCRAFT_Y,
        z: stand.z,
        yaw: stand.yawRad,
        pitch: 0,
        roll: 0,
        opacity: 1,
        propellerSpeed: 0,
        beaconPhase: i * 1.1,
      });
    }

    return result;
  }
}
