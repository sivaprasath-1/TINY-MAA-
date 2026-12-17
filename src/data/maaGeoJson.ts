import { ISLAND_WIDTH, uvToWorld } from './airportLayout';

export interface GeoJsonGeometry {
  type: 'Point' | 'LineString' | 'Polygon' | 'MultiPolygon';
  coordinates: unknown;
}

export interface GeoJsonFeature {
  type: 'Feature';
  id?: string;
  properties?: Record<string, unknown>;
  geometry: GeoJsonGeometry;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

export interface ParsedRunway {
  ref: '07/25' | '12/30';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  centerX: number;
  centerZ: number;
  length: number;
  width: number;
  angle: number;
  points: Array<[number, number]>;
}

export interface ParsedTaxiway {
  id: string;
  ref?: string;
  points: Array<[number, number]>;
  width: number;
}

export interface ParsedTerminal {
  id: string;
  label: string;
  code: 'T1' | 'T2' | 'T4' | 'CARGO';
  ring: Array<[number, number]>;
  centroid: [number, number];
  height: number;
}

export interface ParsedBuilding {
  id: string;
  ring: Array<[number, number]>;
  centroid: [number, number];
  height: number;
}

export interface ParsedAirportGeoJson {
  rwy0725: ParsedRunway | null;
  rwy1230: ParsedRunway | null;
  taxiways: ParsedTaxiway[];
  terminals: ParsedTerminal[];
  hangars: ParsedBuilding[];
  tower: ParsedBuilding | null;
}

/**
 * Least-squares affine mapping from WGS84 (lon, lat) in maa_layout.geojson
 * to normalized [0, 1] UV coordinates on MAA_HIGH_QUALITY_MAP_1afec8c8.png.
 */
const GEO_TO_UV = {
  uA: 26.081533322198847,
  uB: -2090.477374316997,
  vA: -30.581547029838912,
  vB: 397.8484837061423,
};

// Approximate world units per meter on the diorama plane
const METERS_TO_WORLD = (GEO_TO_UV.uA * ISLAND_WIDTH) / (111320 * Math.cos((12.99 * Math.PI) / 180));

export function geoToUV(lon: number, lat: number): [number, number] {
  return [GEO_TO_UV.uA * lon + GEO_TO_UV.uB, GEO_TO_UV.vA * lat + GEO_TO_UV.vB];
}

export function geoToWorld(lon: number, lat: number): [number, number] {
  const [u, v] = geoToUV(lon, lat);
  return uvToWorld(u, v);
}

function ringToWorld(ring: Array<[number, number]>): Array<[number, number]> {
  return ring.map(([lon, lat]) => geoToWorld(lon, lat));
}

function computeCentroid(pts: Array<[number, number]>): [number, number] {
  if (pts.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (const [x, z] of pts) {
    sx += x;
    sz += z;
  }
  return [sx / pts.length, sz / pts.length];
}

function buildRunwayFromEndpoints(
  ref: '07/25' | '12/30',
  p1: [number, number],
  p2: [number, number],
  widthMeters: number,
  points: Array<[number, number]>,
): ParsedRunway {
  const [x1, z1] = p1;
  const [x2, z2] = p2;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.hypot(dx, dz);
  const angle = Math.atan2(-dz, dx);
  // Scale runway width slightly for diorama readability while keeping real proportions
  const worldWidth = Math.max(1.85, widthMeters * METERS_TO_WORLD * 1.35);
  return {
    ref,
    x1,
    z1,
    x2,
    z2,
    centerX: (x1 + x2) / 2,
    centerZ: (z1 + z2) / 2,
    length,
    width: worldWidth,
    angle,
    points,
  };
}

function classifyTerminal(name: string, ref: string): { code: 'T1' | 'T2' | 'T4' | 'CARGO'; label: string; height: number } {
  const lower = `${name} ${ref}`.toLowerCase();
  if (lower.includes('cargo')) {
    return { code: 'CARGO', label: 'CARGO', height: 2.2 };
  }
  if (lower.includes('terminal 1') || lower.includes('kamaraj') || lower.includes('t1')) {
    return { code: 'T1', label: 'T1', height: 2.5 };
  }
  if (lower.includes('terminal 4') || lower.includes('t4')) {
    return { code: 'T4', label: 'T4', height: 2.7 };
  }
  return { code: 'T2', label: 'T2', height: 3.1 };
}

export function parseMaaGeoJson(fc: GeoJsonFeatureCollection): ParsedAirportGeoJson {
  let rwy0725: ParsedRunway | null = null;
  let rwy1230: ParsedRunway | null = null;
  const rwy1230Points: Array<[number, number]> = [];
  let rwy1230WidthMeters = 45;

  const taxiways: ParsedTaxiway[] = [];
  const terminals: ParsedTerminal[] = [];
  const hangars: ParsedBuilding[] = [];
  let tower: ParsedBuilding | null = null;

  for (const feature of fc.features) {
    const props = feature.properties ?? {};
    const aeroway = typeof props.aeroway === 'string' ? props.aeroway : '';
    const geom = feature.geometry;
    if (!geom) continue;

    if (aeroway === 'runway' && geom.type === 'LineString') {
      const coords = geom.coordinates as Array<[number, number]>;
      const worldPts = coords.map(([lon, lat]) => geoToWorld(lon, lat));
      const ref = String(props.ref ?? '');
      const widthMeters = Number(props.width) || 45;

      if (ref === '07/25' && worldPts.length >= 2) {
        // Orient West -> East (RWY 07 -> RWY 25)
        const first = worldPts[0];
        const last = worldPts[worldPts.length - 1];
        const ordered = first[0] <= last[0] ? worldPts : [...worldPts].reverse();
        rwy0725 = buildRunwayFromEndpoints(
          '07/25',
          ordered[0],
          ordered[ordered.length - 1],
          widthMeters,
          ordered,
        );
      } else if (ref === '12/30' && worldPts.length >= 2) {
        rwy1230WidthMeters = widthMeters;
        rwy1230Points.push(...worldPts);
      }
    } else if (aeroway === 'taxiway' && geom.type === 'LineString') {
      const coords = geom.coordinates as Array<[number, number]>;
      if (coords.length >= 2) {
        const worldPts = coords.map(([lon, lat]) => geoToWorld(lon, lat));
        const widthMeters = Number(props.width) || 23;
        taxiways.push({
          id: String(feature.id ?? `twy-${taxiways.length}`),
          ref: typeof props.ref === 'string' ? props.ref : undefined,
          points: worldPts,
          width: Math.max(0.78, Math.min(1.15, widthMeters * METERS_TO_WORLD * 1.15)),
        });
      }
    } else if (aeroway === 'terminal' && geom.type === 'Polygon') {
      const rings = geom.coordinates as Array<Array<[number, number]>>;
      if (rings[0] && rings[0].length >= 3) {
        const worldRing = ringToWorld(rings[0]);
        const name = String(props.name ?? props.alt_name ?? '');
        const ref = String(props.ref ?? '');
        const info = classifyTerminal(name, ref);
        terminals.push({
          id: String(feature.id ?? `term-${terminals.length}`),
          label: info.label,
          code: info.code,
          ring: worldRing,
          centroid: computeCentroid(worldRing),
          height: info.height,
        });
      }
    } else if (aeroway === 'hangar' && geom.type === 'Polygon') {
      const rings = geom.coordinates as Array<Array<[number, number]>>;
      if (rings[0] && rings[0].length >= 3) {
        const worldRing = ringToWorld(rings[0]);
        hangars.push({
          id: String(feature.id ?? `hangar-${hangars.length}`),
          ring: worldRing,
          centroid: computeCentroid(worldRing),
          height: 1.45,
        });
      }
    } else if (aeroway === 'tower' && geom.type === 'Polygon') {
      const rings = geom.coordinates as Array<Array<[number, number]>>;
      if (rings[0] && rings[0].length >= 3) {
        const worldRing = ringToWorld(rings[0]);
        tower = {
          id: String(feature.id ?? 'tower'),
          ring: worldRing,
          centroid: computeCentroid(worldRing),
          height: 10.0,
        };
      }
    }
  }

  if (rwy1230Points.length >= 2) {
    // Find NW-most (smallest x) and SE-most (largest x) points across all 12/30 segments
    let nw = rwy1230Points[0];
    let se = rwy1230Points[0];
    for (const pt of rwy1230Points) {
      if (pt[0] < nw[0]) nw = pt;
      if (pt[0] > se[0]) se = pt;
    }
    rwy1230 = buildRunwayFromEndpoints('12/30', nw, se, rwy1230WidthMeters, [nw, se]);
  }

  return {
    rwy0725,
    rwy1230,
    taxiways,
    terminals,
    hangars,
    tower,
  };
}

export async function loadMaaGeoJson(url = '/data/maa_layout.geojson'): Promise<ParsedAirportGeoJson> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url}: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as GeoJsonFeatureCollection;
  return parseMaaGeoJson(data);
}
