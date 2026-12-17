import { ISLAND_DEPTH, ISLAND_WIDTH } from './airportLayout';
import {
  AircraftModelType,
  AirlineCode,
  GroundFlightStatus,
  SimulatedFlightState,
} from './flightService';
import { geoToWorld } from './maaGeoJson';

export type OpenSkyStateVector = [
  icao24: string,
  callsign: string | null,
  origin_country: string,
  time_position: number | null,
  last_contact: number,
  longitude: number | null,
  latitude: number | null,
  baro_altitude: number | null,
  on_ground: boolean,
  velocity: number | null,
  true_track: number | null,
  vertical_rate: number | null,
  sensors: number[] | null,
  geo_altitude: number | null,
  squawk: string | null,
  spi: boolean,
  position_source: number,
];

interface OpenSkyApiResponse {
  time?: number;
  states?: OpenSkyStateVector[] | null;
}

interface InterpolatedTrack {
  id: string;
  icao24: string;
  callsign: string;
  flight: string;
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
  beaconPhase: number;
}

export const OPENSKY_POLL_INTERVAL_MS = 12000;
const CHENNAI_ELEVATION_M = 16;

const AIRLINE_MAP: Record<
  string,
  { code: AirlineCode; name: string; model: AircraftModelType; typeCode: string; label: string }
> = {
  IGO: { code: 'IGO', name: 'IndiGo', model: 'A320', typeCode: 'A20N', label: 'Airbus A320neo' },
  AIC: { code: 'AIC', name: 'Air India', model: 'A321', typeCode: 'A21N', label: 'Airbus A321neo' },
  AXB: { code: 'AIC', name: 'Air India Express', model: 'A320', typeCode: 'B738', label: 'Boeing 737-800' },
  VTI: { code: 'AIC', name: 'Vistara', model: 'A320', typeCode: 'A20N', label: 'Airbus A320neo' },
  BDA: { code: 'BDA', name: 'Blue Dart Aviation', model: 'B757', typeCode: 'B752', label: 'Boeing 757-200F' },
  UAE: { code: 'UAE', name: 'Emirates', model: 'B777', typeCode: 'B77W', label: 'Boeing 777-300ER' },
  LLR: { code: 'LLR', name: 'Alliance Air', model: 'ATR72', typeCode: 'AT76', label: 'ATR 72-600' },
  AKJ: { code: 'LLR', name: 'Akasa Air', model: 'A320', typeCode: 'B38M', label: 'Boeing 737 MAX 8' },
  SEJ: { code: 'AIC', name: 'SpiceJet', model: 'A320', typeCode: 'B738', label: 'Boeing 737-800' },
  SIA: { code: 'UAE', name: 'Singapore Airlines', model: 'B777', typeCode: 'A359', label: 'Airbus A350-900' },
  QTR: { code: 'UAE', name: 'Qatar Airways', model: 'B777', typeCode: 'B77W', label: 'Boeing 777-300ER' },
  ETH: { code: 'UAE', name: 'Etihad Airways', model: 'B777', typeCode: 'B789', label: 'Boeing 787-9' },
};

const FALLBACK_CODES: AirlineCode[] = ['IGO', 'AIC', 'BDA', 'UAE', 'LLR'];

function resolveAirlineInfo(callsign: string, icao24: string) {
  const prefix = callsign.slice(0, 3).toUpperCase();
  if (AIRLINE_MAP[prefix]) {
    return AIRLINE_MAP[prefix];
  }
  const hash = icao24.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const code = FALLBACK_CODES[hash % FALLBACK_CODES.length];
  return {
    code,
    name: prefix ? `Live Traffic (${prefix})` : 'Live Traffic',
    model: 'A320' as AircraftModelType,
    typeCode: 'A320',
    label: 'Commercial Jet',
  };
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
    const compressed = (overshoot / (1 + overshoot / MAX_APPROACH_MARGIN));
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

export class OpenSkyLiveTracker {
  private tracks = new Map<string, InterpolatedTrack>();
  private timerId: number | null = null;
  private isLive = false;
  private disposed = false;
  private fallbackReason = 'Connecting to OpenSky Network…';

  start() {
    this.poll();
    this.timerId = window.setInterval(() => this.poll(), OPENSKY_POLL_INTERVAL_MS);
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

  getFallbackReason(): string {
    return this.fallbackReason;
  }

  private async poll() {
    if (this.disposed) return;
    try {
      const res = await fetch('/api/opensky/states', { cache: 'no-store' });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        let detail = bodyText || res.statusText;
        try {
          const parsed = JSON.parse(bodyText) as { error?: string };
          if (parsed.error) detail = parsed.error;
        } catch {
          // keep raw bodyText
        }
        console.error(`[OpenSky] HTTP ${res.status} ${res.statusText}:`, detail);
        this.fallbackReason = `HTTP ${res.status}: ${detail}`;
        this.isLive = false;
        return;
      }
      const data = (await res.json()) as OpenSkyApiResponse;
      const states = data.states;
      if (!Array.isArray(states) || states.length === 0) {
        console.info('[OpenSky] HTTP 200 OK — 0 aircraft in VOMM bounding box; using mock fallback.');
        this.fallbackReason = 'No live aircraft currently in VOMM bounding box (states: empty/null)';
        this.isLive = false;
        this.tracks.clear();
        return;
      }

      const now = performance.now();
      const nextIds = new Set<string>();

      for (const sv of states) {
        const icao24 = sv[0];
        const lon = sv[5];
        const lat = sv[6];
        if (!icao24 || lon === null || lat === null) continue;

        const id = `live-${icao24}`;
        nextIds.add(id);

        const rawCallsign = (sv[1] ?? '').trim();
        const callsign = rawCallsign || icao24.toUpperCase();
        const baroAltM = sv[7] ?? 0;
        const onGround = Boolean(sv[8]);
        const velocityMs = sv[9] ?? 0;
        const trueTrack = sv[10] ?? 0;
        const vertRateMs = sv[11] ?? 0;
        const squawk = (sv[14] ?? '0000').trim() || '0000';

        const [rawX, rawZ] = geoToWorld(lon, lat);
        const [targetX, targetZ] = softClampToDioramaBounds(rawX, rawZ);
        const targetY = onGround ? 0 : Math.min(28, Math.max(0.2, (baroAltM - CHENNAI_ELEVATION_M) / 45));
        const targetYaw = trackDegToWorldYaw(trueTrack);
        const altFeet = onGround ? 0 : Math.max(0, Math.round(baroAltM * 3.28084));
        const gspeedKt = Math.max(0, Math.round(velocityMs * 1.94384));
        const vspeedFpm = Math.round(vertRateMs * 196.85);

        let status: GroundFlightStatus = 'Taxiing';
        if (onGround) {
          status = gspeedKt < 3 ? 'Parked at Gate' : 'Taxiing';
        } else if (vspeedFpm > 250) {
          status = 'Climbing';
        } else if (altFeet < 2200) {
          status = 'Final Approach';
        } else {
          status = 'Climbing';
        }

        const airline = resolveAirlineInfo(callsign, icao24);
        const existing = this.tracks.get(id);

        if (existing) {
          const alpha = Math.min(1, (now - existing.pollTimestamp) / OPENSKY_POLL_INTERVAL_MS);
          existing.prevX = lerp(existing.prevX, existing.targetX, alpha);
          existing.prevY = lerp(existing.prevY, existing.targetY, alpha);
          existing.prevZ = lerp(existing.prevZ, existing.targetZ, alpha);
          existing.prevYaw = lerpAngle(existing.prevYaw, existing.targetYaw, alpha);
          existing.targetX = targetX;
          existing.targetY = targetY;
          existing.targetZ = targetZ;
          existing.targetYaw = targetYaw;
          existing.pollTimestamp = now;
          existing.callsign = callsign;
          existing.flight = callsign;
          existing.squawk = squawk;
          existing.lat = Number(lat.toFixed(5));
          existing.lon = Number(lon.toFixed(5));
          existing.trackDeg = Math.round(((trueTrack % 360) + 360) % 360);
          existing.altFeet = altFeet;
          existing.gspeedKt = gspeedKt;
          existing.vspeedFpm = vspeedFpm;
          existing.onGround = onGround;
          existing.status = status;
        } else {
          this.tracks.set(id, {
            id,
            icao24,
            callsign,
            flight: callsign,
            airlineCode: airline.code,
            airlineName: airline.name,
            modelType: airline.model,
            typeCode: airline.typeCode,
            aircraftLabel: airline.label,
            squawk,
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            trackDeg: Math.round(((trueTrack % 360) + 360) % 360),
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
            beaconPhase: (this.tracks.size * 0.9) % (Math.PI * 2),
          });
        }
      }

      for (const id of this.tracks.keys()) {
        if (!nextIds.has(id)) {
          this.tracks.delete(id);
        }
      }

      this.isLive = this.tracks.size > 0;
      this.fallbackReason = this.isLive
        ? 'Connected to OpenSky Network'
        : 'OpenSky returned states without valid coordinates';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      console.error('[OpenSky] Fetch error:', msg);
      this.fallbackReason = `Network error: ${msg}`;
      this.isLive = false;
    }
  }

  getInterpolatedFlights(nowMs: number): SimulatedFlightState[] {
    const isoNow = new Date().toISOString();
    const result: SimulatedFlightState[] = [];

    for (const tr of this.tracks.values()) {
      const alpha = Math.min(1, Math.max(0, (nowMs - tr.pollTimestamp) / OPENSKY_POLL_INTERVAL_MS));
      const x = lerp(tr.prevX, tr.targetX, alpha);
      const y = lerp(tr.prevY, tr.targetY, alpha);
      const z = lerp(tr.prevZ, tr.targetZ, alpha);
      const yaw = lerpAngle(tr.prevYaw, tr.targetYaw, alpha);
      const pitch = tr.onGround ? 0 : Math.max(-0.12, Math.min(0.18, tr.vspeedFpm / 12000));

      result.push({
        id: tr.id,
        fr24: {
          fr24_id: tr.icao24,
          flight: tr.flight,
          callsign: tr.callsign,
          lat: tr.lat,
          lon: tr.lon,
          track: tr.trackDeg,
          alt: tr.altFeet,
          gspeed: tr.gspeedKt,
          vspeed: tr.vspeedFpm,
          squawk: tr.squawk,
          timestamp: isoNow,
          source: 'ADSB',
          hex: tr.icao24.toUpperCase(),
          type: tr.typeCode,
          reg: tr.icao24.toUpperCase(),
          painted_as: tr.airlineCode,
          operating_as: tr.airlineCode,
          orig_iata: 'MAA',
          orig_icao: 'VOMM',
          dest_iata: 'LIVE',
          dest_icao: 'OPENSKY',
          eta: isoNow,
        },
        airlineName: tr.airlineName,
        aircraftLabel: tr.aircraftLabel,
        modelType: tr.modelType,
        status: tr.status,
        x,
        y,
        z,
        yaw,
        pitch,
        roll: 0,
        opacity: 1,
        propellerSpeed: tr.modelType === 'ATR72' ? (tr.gspeedKt < 3 ? 2.5 : 22) : 0,
        beaconPhase: tr.beaconPhase,
      });
    }

    return result;
  }
}
