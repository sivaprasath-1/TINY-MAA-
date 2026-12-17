import * as THREE from 'three';
import { ParsedAirportGeoJson, ParsedRunway, ParsedTaxiway } from '../data/maaGeoJson';

export interface GeoJsonBuildMaterials {
  limestoneWallMat: THREE.Material;
  brushedMetalRoofMat: THREE.Material;
  darkSlateMat: THREE.Material;
  copperAccentMat: THREE.Material;
  cargoRoofMat: THREE.Material;
  curtainGlassMat: THREE.Material;
  edgeLightGeo: THREE.BufferGeometry;
  edgeLightMat: THREE.Material;
  taxiCenterTexBase: THREE.Texture;
  rwy1230Tex: { map: THREE.Texture; roughnessMap: THREE.Texture };
  rwy0725Tex: { map: THREE.Texture; roughnessMap: THREE.Texture };
  createSignTexture: (text: string, bgHex: string, fgHex: string) => THREE.CanvasTexture;
}

/**
 * Builds a single merged BufferGeometry ribbon for all GeoJSON taxiway polylines,
 * with continuous UVs so the yellow centerline texture tiles cleanly along curves.
 */
function buildTaxiwayRibbonGeometry(taxiways: ParsedTaxiway[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let vertexOffset = 0;

  for (const twy of taxiways) {
    const pts = twy.points;
    if (pts.length < 2) continue;

    const halfW = twy.width / 2;
    let distAccum = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-4) continue;

      const nx = (-dz / segLen) * halfW;
      const nz = (dx / segLen) * halfW;

      const u0 = distAccum / 8;
      distAccum += segLen;
      const u1 = distAccum / 8;

      // 4 vertices for this quad segment
      positions.push(
        x0 - nx, 0, z0 - nz,
        x0 + nx, 0, z0 + nz,
        x1 - nx, 0, z1 - nz,
        x1 + nx, 0, z1 + nz,
      );
      for (let k = 0; k < 4; k++) {
        normals.push(0, 1, 0);
      }
      uvs.push(
        u0, 0,
        u0, 1,
        u1, 0,
        u1, 1,
      );

      indices.push(
        vertexOffset, vertexOffset + 2, vertexOffset + 1,
        vertexOffset + 1, vertexOffset + 2, vertexOffset + 3,
      );
      vertexOffset += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Extrudes a 2D world-space (x, z) polygon ring upward along +Y.
 */
function createExtrudedPolygonGeometry(
  ring: Array<[number, number]>,
  height: number,
  bevel = false,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  ring.forEach(([wx, wz], idx) => {
    // RotateX(-PI/2) maps (x, y) -> (x, 0, -y), so pass (wx, -wz)
    if (idx === 0) {
      shape.moveTo(wx, -wz);
    } else {
      shape.lineTo(wx, -wz);
    }
  });
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel,
    bevelThickness: bevel ? 0.08 : 0,
    bevelSize: bevel ? 0.1 : 0,
    bevelSegments: bevel ? 2 : 1,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function addRunwayEdgeLights(
  parent: THREE.Group,
  rwy: ParsedRunway,
  edgeLightGeo: THREE.BufferGeometry,
  edgeLightMat: THREE.Material,
) {
  const dirX = Math.cos(rwy.angle);
  const dirZ = -Math.sin(rwy.angle);
  const perpX = -dirZ;
  const perpZ = dirX;
  const halfRwyW = rwy.width / 2 + 0.25;

  const coords: Array<[number, number]> = [];
  for (let d = 3; d <= rwy.length - 3; d += 5.5) {
    const cx = rwy.x1 + dirX * d;
    const cz = rwy.z1 + dirZ * d;
    coords.push([cx + perpX * halfRwyW, cz + perpZ * halfRwyW]);
    coords.push([cx - perpX * halfRwyW, cz - perpZ * halfRwyW]);
  }

  if (coords.length === 0) return;

  const inst = new THREE.InstancedMesh(edgeLightGeo, edgeLightMat, coords.length);
  const dummy = new THREE.Object3D();
  coords.forEach(([lx, lz], i) => {
    dummy.position.set(lx, 0.08, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  parent.add(inst);
}

export function populateGeoJsonAirport(
  parent: THREE.Group,
  data: ParsedAirportGeoJson,
  mats: GeoJsonBuildMaterials,
  disposables: Array<{ dispose: () => void }>,
) {
  // 1. Taxiways (merged ribbon mesh aligned to OSM LineStrings)
  if (data.taxiways.length > 0) {
    const twyGeo = buildTaxiwayRibbonGeometry(data.taxiways);
    const twyMat = new THREE.MeshBasicMaterial({
      map: mats.taxiCenterTexBase,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    disposables.push(twyGeo, twyMat);

    const twyMesh = new THREE.Mesh(twyGeo, twyMat);
    twyMesh.position.y = 0.025;
    parent.add(twyMesh);
  }

  // 2. Runway 12/30
  if (data.rwy1230) {
    const rwy = data.rwy1230;
    const geo = new THREE.PlaneGeometry(rwy.length, rwy.width);
    const mat = new THREE.MeshStandardMaterial({
      map: mats.rwy1230Tex.map,
      roughnessMap: mats.rwy1230Tex.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    disposables.push(geo, mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rwy.angle;
    mesh.position.set(rwy.centerX, 0.032, rwy.centerZ);
    mesh.receiveShadow = true;
    parent.add(mesh);

    addRunwayEdgeLights(parent, rwy, mats.edgeLightGeo, mats.edgeLightMat);
  }

  // 3. Runway 07/25
  if (data.rwy0725) {
    const rwy = data.rwy0725;
    const geo = new THREE.PlaneGeometry(rwy.length, rwy.width);
    const mat = new THREE.MeshStandardMaterial({
      map: mats.rwy0725Tex.map,
      roughnessMap: mats.rwy0725Tex.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    disposables.push(geo, mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rwy.angle;
    mesh.position.set(rwy.centerX, 0.044, rwy.centerZ);
    mesh.receiveShadow = true;
    parent.add(mesh);

    addRunwayEdgeLights(parent, rwy, mats.edgeLightGeo, mats.edgeLightMat);
  }

  // 4. Terminal Buildings (extruded from OSM polygons with glass curtain walls & metallic roofs)
  const labeledCodes = new Set<string>();
  for (const term of data.terminals) {
    const bodyH = term.height * 0.82;

    // Lower concrete plinth
    const plinthH = 0.35;
    const plinthGeo = createExtrudedPolygonGeometry(term.ring, plinthH, false);
    disposables.push(plinthGeo);
    const plinthMesh = new THREE.Mesh(plinthGeo, mats.darkSlateMat);
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    parent.add(plinthMesh);

    // Main architectural concrete core
    const bodyGeo = createExtrudedPolygonGeometry(term.ring, bodyH, false);
    disposables.push(bodyGeo);
    const bodyMesh = new THREE.Mesh(bodyGeo, mats.limestoneWallMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    parent.add(bodyMesh);

    // Tinted glass curtain-wall band wrapping the upper facade (bevel pushes glass 0.06 proud of core)
    const glassH = bodyH * 0.48;
    const glassGeo = createExtrudedPolygonGeometry(term.ring, glassH, true);
    disposables.push(glassGeo);
    const glassMesh = new THREE.Mesh(glassGeo, mats.curtainGlassMat);
    glassMesh.position.y = bodyH * 0.32;
    parent.add(glassMesh);

    // Ribbed metallic roof cap
    const roofGeo = createExtrudedPolygonGeometry(term.ring, 0.24, true);
    disposables.push(roofGeo);

    const roofMat =
      term.code === 'T4'
        ? mats.copperAccentMat
        : term.code === 'CARGO'
          ? mats.cargoRoofMat
          : mats.brushedMetalRoofMat;

    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.y = bodyH;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    parent.add(roofMesh);

    // Subtle dark slate rooftop parapet / rib accent (inset relative to beveled roof)
    const parapetGeo = createExtrudedPolygonGeometry(term.ring, 0.08, false);
    disposables.push(parapetGeo);
    const parapetMesh = new THREE.Mesh(parapetGeo, mats.darkSlateMat);
    parapetMesh.position.y = bodyH + 0.24;
    parapetMesh.castShadow = true;
    parent.add(parapetMesh);

    if (!labeledCodes.has(term.code)) {
      labeledCodes.add(term.code);
      const signTex = mats.createSignTexture(
        term.label,
        term.code === 'T2' ? '#0f172a' : '#1e293b',
        term.code === 'T2' ? '#fbbf24' : '#f8fafc',
      );
      const signGeo = new THREE.PlaneGeometry(2.2, 0.85);
      const signMat = new THREE.MeshBasicMaterial({ map: signTex });
      disposables.push(signTex, signGeo, signMat);

      const signPlate = new THREE.Mesh(signGeo, signMat);
      signPlate.rotation.x = -Math.PI / 2;
      signPlate.position.set(term.centroid[0], bodyH + 0.36, term.centroid[1]);
      parent.add(signPlate);
    }
  }

  // 5. Hangars (extruded from OSM polygons with metallic roofs & dark concrete plinths)
  for (const hangar of data.hangars) {
    const bodyGeo = createExtrudedPolygonGeometry(hangar.ring, hangar.height, false);
    const roofGeo = createExtrudedPolygonGeometry(hangar.ring, 0.16, true);
    disposables.push(bodyGeo, roofGeo);

    const bodyMesh = new THREE.Mesh(bodyGeo, mats.limestoneWallMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    parent.add(bodyMesh);

    const roofMesh = new THREE.Mesh(roofGeo, mats.brushedMetalRoofMat);
    roofMesh.position.y = hangar.height;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    parent.add(roofMesh);
  }
}
