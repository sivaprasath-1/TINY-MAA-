import * as THREE from 'three';
import { AircraftModelType, AirlineCode } from '../data/flightService';

export interface AirlineLiveryTextures {
  fuselage: THREE.Texture;
  tail: THREE.Texture;
}

export interface AircraftRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  selectionRing: THREE.Mesh;
  beaconLight: THREE.Mesh;
  shadowPlane: THREE.Mesh;
  propellers: THREE.Group[];
  materials: THREE.Material[];
}

interface LiveryColors {
  fuselageBase: number;
  tail: number;
  engine: number;
  winglet: number;
}

const LIVERY_COLORS: Record<AirlineCode, LiveryColors> = {
  IGO: {
    fuselageBase: 0xfbfdff,
    tail: 0x1a3280,
    engine: 0x1a3280,
    winglet: 0x1a3280,
  },
  AIC: {
    fuselageBase: 0xfdf6e9,
    tail: 0xb91c1c,
    engine: 0xb91c1c,
    winglet: 0xb91c1c,
  },
  BDA: {
    fuselageBase: 0xfbfdff,
    tail: 0x184491,
    engine: 0xdbe2ea,
    winglet: 0x184491,
  },
  UAE: {
    fuselageBase: 0xffffff,
    tail: 0xdc2626,
    engine: 0xf8fafc,
    winglet: 0xdc2626,
  },
  LLR: {
    fuselageBase: 0xfbfdff,
    tail: 0x1d4ed8,
    engine: 0x1d4ed8,
    winglet: 0x1d4ed8,
  },
};

function makeGlossMat(
  color: number,
  roughness: number,
  metalness: number,
  clearcoat: number,
  list: THREE.Material[],
  map?: THREE.Texture,
) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : color,
    map: map ?? null,
    roughness,
    metalness,
    clearcoat,
    clearcoatRoughness: 0.14,
    transparent: true,
    opacity: 1,
  });
  list.push(mat);
  return mat;
}

function makeStdMat(
  color: number,
  roughness: number,
  metalness: number,
  list: THREE.Material[],
) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    transparent: true,
    opacity: 1,
  });
  list.push(mat);
  return mat;
}

/**
 * Generates a smooth, continuous aerospace fuselage LatheGeometry oriented along +X.
 * Note: Radial UVs map cleanly for fuselage livery wordmarks & belly bands.
 */
function createFuselageGeometry(fuseLen: number, radius: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const noseLen = fuseLen * 0.19;
  const bodyHalf = fuseLen * 0.3;
  const tailLen = fuseLen * 0.33;

  const tailSamples = 8;
  for (let i = 0; i <= tailSamples; i++) {
    const t = i / tailSamples;
    const x = -bodyHalf - tailLen * (1 - t);
    const r = radius * (0.06 + 0.94 * Math.pow(t, 0.72));
    pts.push(new THREE.Vector2(r, x));
  }

  pts.push(new THREE.Vector2(radius, 0));
  pts.push(new THREE.Vector2(radius, bodyHalf));

  const noseSamples = 10;
  for (let i = 1; i <= noseSamples; i++) {
    const t = i / noseSamples;
    const angle = (t * Math.PI) / 2;
    const x = bodyHalf + noseLen * Math.sin(angle);
    const r = Math.max(0.001, radius * Math.cos(angle));
    pts.push(new THREE.Vector2(r, x));
  }

  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a precision miniature aircraft model styled after the 2D reference fleet sheet,
 * oriented facing +X with landing gear flush at y = 0.
 */
export function createAircraftModel(
  flightId: string,
  modelType: AircraftModelType,
  airline: AirlineCode,
  shadowTexture: THREE.Texture,
  liveryTex: AirlineLiveryTextures,
): AircraftRig {
  const root = new THREE.Group();
  root.userData.flightId = flightId;

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const materials: THREE.Material[] = [];
  const colors = LIVERY_COLORS[airline];

  const isWide = modelType === 'B777';
  const isStretched = modelType === 'A321' || modelType === 'B757';
  const isProp = modelType === 'ATR72';

  // Proportioned cleanly to the 144x119 satellite airport stands & runways
  const fuseLen = isWide ? 3.2 : isStretched ? 2.65 : isProp ? 2.15 : 2.35;
  const fuseRadius = isWide ? 0.27 : isProp ? 0.165 : 0.195;
  const wingSpan = isWide ? 3.15 : isStretched ? 2.35 : isProp ? 2.1 : 2.2;
  const gearHeight = isWide ? 0.19 : isProp ? 0.12 : 0.15;
  const fuseCenterY = gearHeight + fuseRadius;

  const hullPlainMat = makeGlossMat(colors.fuselageBase, 0.24, 0.14, 0.85, materials);
  const hullLiveryMat = makeGlossMat(0xffffff, 0.24, 0.12, 0.85, materials, liveryTex.fuselage);
  const tailMat = makeGlossMat(colors.tail, 0.26, 0.15, 0.72, materials);
  const tailDecalMat = makeGlossMat(0xffffff, 0.26, 0.12, 0.72, materials, liveryTex.tail);
  const engineMat = makeGlossMat(colors.engine, 0.24, 0.26, 0.8, materials);
  const wingletMat = makeGlossMat(colors.winglet, 0.28, 0.2, 0.75, materials);
  const wingMat = makeStdMat(0xe5e9f0, 0.36, 0.3, materials);
  const chromeMat = makeStdMat(0xe2e8f0, 0.14, 0.92, materials);
  const glassMat = makeGlossMat(0x111827, 0.06, 0.2, 1.0, materials);
  const darkMetalMat = makeStdMat(0x283240, 0.52, 0.65, materials);
  const yellowTipMat = makeStdMat(0xfacc15, 0.4, 0.1, materials);

  // 1. Continuous Lofted Fuselage Hull + Livery Cylindrical Cabin Wrap
  const fuselageMesh = new THREE.Mesh(createFuselageGeometry(fuseLen, fuseRadius), hullPlainMat);
  fuselageMesh.position.set(0, fuseCenterY, 0);
  fuselageMesh.castShadow = true;
  fuselageMesh.receiveShadow = true;
  bodyGroup.add(fuselageMesh);

  const cabinSleeveGeo = new THREE.CylinderGeometry(
    fuseRadius * 1.008,
    fuseRadius * 1.008,
    fuseLen * 0.58,
    28,
    1,
    true,
  );
  cabinSleeveGeo.rotateZ(-Math.PI / 2);
  const cabinSleeve = new THREE.Mesh(cabinSleeveGeo, hullLiveryMat);
  cabinSleeve.position.set(0, fuseCenterY, 0);
  bodyGroup.add(cabinSleeve);

  // 2. Wrap-around Multi-Pane Cockpit Windshield
  const cockpitVisor = new THREE.Mesh(
    new THREE.BoxGeometry(fuseRadius * 0.92, fuseRadius * 0.38, fuseRadius * 1.18),
    glassMat,
  );
  cockpitVisor.position.set(fuseLen * 0.365, fuseCenterY + fuseRadius * 0.34, 0);
  cockpitVisor.rotation.z = -0.34;
  bodyGroup.add(cockpitVisor);

  // 3. Swept Wings with Dihedral & Blended Winglets
  const rootChord = isWide ? 0.86 : isProp ? 0.46 : 0.62;
  const tipChord = isWide ? 0.22 : isProp ? 0.2 : 0.16;
  const sweepBack = isProp ? 0.1 : isWide ? 0.72 : 0.52;
  const halfSpan = wingSpan * 0.5;
  const wingY = isProp ? fuseCenterY + fuseRadius * 0.84 : fuseCenterY - fuseRadius * 0.34;
  const wingX = isWide ? 0.16 : 0.1;

  for (const side of [-1, 1]) {
    const wShape = new THREE.Shape();
    wShape.moveTo(rootChord * 0.5, 0);
    wShape.lineTo(rootChord * 0.5 - sweepBack, halfSpan);
    wShape.lineTo(rootChord * 0.5 - sweepBack - tipChord, halfSpan);
    wShape.lineTo(-rootChord * 0.5, 0);
    wShape.closePath();

    const wGeo = new THREE.ExtrudeGeometry(wShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.014,
      bevelSegments: 2,
    });
    wGeo.rotateX(side > 0 ? Math.PI / 2 : -Math.PI / 2);

    const wing = new THREE.Mesh(wGeo, wingMat);
    wing.position.set(wingX, wingY, 0);
    wing.rotation.x = isProp ? 0 : side * -0.048;
    wing.castShadow = true;
    wing.receiveShadow = true;
    bodyGroup.add(wing);

    if (!isProp) {
      const wingletH = isWide ? 0.16 : 0.145;
      const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.14, wingletH, 0.028), wingletMat);
      winglet.position.set(
        wingX + rootChord * 0.5 - sweepBack - tipChord * 0.45,
        wingY + wingletH * 0.48 + 0.03,
        side * halfSpan,
      );
      winglet.rotation.x = side * 0.22;
      winglet.castShadow = true;
      bodyGroup.add(winglet);
    }

    const navMat = new THREE.MeshBasicMaterial({ color: side < 0 ? 0xef4444 : 0x22c55e });
    materials.push(navMat);
    const navDot = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), navMat);
    navDot.position.set(
      wingX + rootChord * 0.5 - sweepBack - tipChord * 0.2,
      wingY + (isProp ? 0 : 0.035),
      side * halfSpan,
    );
    bodyGroup.add(navDot);
  }

  // 4. Vertical Stabilizer with Painted Livery Tail Emblem + Horizontal Stabilizers
  const vTailH = isWide ? 0.72 : isProp ? 0.56 : 0.58;
  const vTailShape = new THREE.Shape();
  vTailShape.moveTo(0, 0);
  vTailShape.lineTo(-0.36, vTailH);
  vTailShape.lineTo(-0.68, vTailH);
  vTailShape.lineTo(-0.42, 0);
  vTailShape.closePath();

  const vTailGeo = new THREE.ExtrudeGeometry(vTailShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  vTailGeo.translate(0, 0, -0.021);
  const vTail = new THREE.Mesh(vTailGeo, tailMat);
  vTail.position.set(-fuseLen * 0.34, fuseCenterY + fuseRadius * 0.58, 0);
  vTail.castShadow = true;
  bodyGroup.add(vTail);

  // Side emblem decal quads matching the exact swept fin trapezoid
  const finBaseX = -fuseLen * 0.34;
  const finBaseY = fuseCenterY + fuseRadius * 0.58;
  for (const side of [-1, 1]) {
    const zOff = side * 0.033;
    const positions = new Float32Array([
      finBaseX - 0.4, finBaseY + 0.02, zOff,
      finBaseX - 0.03, finBaseY + 0.02, zOff,
      finBaseX - 0.37, finBaseY + vTailH - 0.02, zOff,
      finBaseX - 0.65, finBaseY + vTailH - 0.02, zOff,
    ]);
    const uvs = new Float32Array([
      0, 0,
      1, 0,
      1, 1,
      0, 1,
    ]);
    const finPlateGeo = new THREE.BufferGeometry();
    finPlateGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    finPlateGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    finPlateGeo.setIndex(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    finPlateGeo.computeVertexNormals();

    const finPlate = new THREE.Mesh(finPlateGeo, tailDecalMat);
    bodyGroup.add(finPlate);
  }

  const hStabSpan = wingSpan * 0.36;
  const hStab = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, hStabSpan), wingMat);
  hStab.position.set(
    isProp ? -fuseLen * 0.53 : -fuseLen * 0.47,
    isProp ? fuseCenterY + fuseRadius * 0.58 + vTailH : fuseCenterY + 0.07,
    0,
  );
  hStab.castShadow = true;
  bodyGroup.add(hStab);

  // 5. Detailed Engine Nacelles / 6-Blade Yellow-Tipped Turboprops
  const propellers: THREE.Group[] = [];
  const engOffsetZ = wingSpan * 0.21;
  const engLen = isWide ? 0.48 : isProp ? 0.46 : 0.35;
  const engRad = isWide ? 0.125 : isProp ? 0.07 : 0.088;

  for (const side of [-1, 1]) {
    const engX = isProp ? wingX + 0.2 : wingX + 0.11;
    const engY = isProp ? wingY - 0.025 : wingY - engRad * 1.05;

    const nacelle = new THREE.Mesh(
      new THREE.CylinderGeometry(engRad, engRad * 0.88, engLen, 18),
      engineMat,
    );
    nacelle.rotation.z = Math.PI / 2;
    nacelle.position.set(engX, engY, side * engOffsetZ);
    nacelle.castShadow = true;
    bodyGroup.add(nacelle);

    if (!isProp) {
      const pylon = new THREE.Mesh(
        new THREE.BoxGeometry(engLen * 0.65, engRad * 0.9, 0.034),
        wingMat,
      );
      pylon.position.set(engX - 0.04, engY + engRad * 0.85, side * engOffsetZ);
      bodyGroup.add(pylon);

      const lip = new THREE.Mesh(
        new THREE.TorusGeometry(engRad * 0.94, 0.015, 8, 18),
        chromeMat,
      );
      lip.rotation.y = Math.PI / 2;
      lip.position.set(engX + engLen * 0.5, engY, side * engOffsetZ);
      bodyGroup.add(lip);

      const fan = new THREE.Mesh(
        new THREE.CylinderGeometry(engRad * 0.84, engRad * 0.84, 0.03, 14),
        darkMetalMat,
      );
      fan.rotation.z = Math.PI / 2;
      fan.position.set(engX + engLen * 0.45, engY, side * engOffsetZ);
      bodyGroup.add(fan);
    } else {
      const propGroup = new THREE.Group();
      propGroup.position.set(engX + engLen * 0.52, engY, side * engOffsetZ);
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 10), tailMat);
      spinner.rotation.z = -Math.PI / 2;
      propGroup.add(spinner);

      for (let b = 0; b < 6; b++) {
        const bladePivot = new THREE.Group();
        bladePivot.rotation.x = (b * Math.PI) / 3;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.14, 0.032), darkMetalMat);
        blade.position.y = 0.085;
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.03, 0.032), yellowTipMat);
        tip.position.y = 0.16;
        bladePivot.add(blade, tip);
        propGroup.add(bladePivot);
      }

      bodyGroup.add(propGroup);
      propellers.push(propGroup);
    }
  }

  // 6. Tricycle Landing Gear
  const wheelGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.038, 12);
  wheelGeo.rotateX(Math.PI / 2);

  const noseGear = new THREE.Mesh(wheelGeo, darkMetalMat);
  noseGear.position.set(fuseLen * 0.31, 0.048, 0);
  bodyGroup.add(noseGear);

  for (const side of [-1, 1]) {
    const mainGear = new THREE.Mesh(wheelGeo, darkMetalMat);
    mainGear.position.set(-0.06, 0.048, side * (fuseRadius * 0.92));
    bodyGroup.add(mainGear);
  }

  // 7. Beacon, Ground Contact Shadow, Selection Ring & Raycast Hitbox
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  materials.push(beaconMat);
  const beaconLight = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), beaconMat);
  beaconLight.position.set(0.08, fuseCenterY + fuseRadius + 0.018, 0);
  bodyGroup.add(beaconLight);

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(wingSpan * 1.15, fuseLen * 1.15),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.rotation.z = Math.PI / 2;
  shadowPlane.position.y = 0.035;
  root.add(shadowPlane);

  const ringRadius = Math.max(wingSpan, fuseLen) * 0.65;
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(ringRadius * 0.87, ringRadius, 40),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.06;
  selectionRing.visible = false;
  root.add(selectionRing);

  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(fuseLen * 1.35, 1.15, wingSpan * 1.25),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitBox.position.set(0, fuseCenterY + 0.15, 0);
  hitBox.userData.flightId = flightId;
  hitBox.layers.enable(1);
  bodyGroup.add(hitBox);

  bodyGroup.traverse((child) => {
    child.userData.flightId = flightId;
    if ((child as THREE.Mesh).isMesh) {
      child.layers.enable(1);
    }
  });

  return {
    root,
    bodyGroup,
    selectionRing,
    beaconLight,
    shadowPlane,
    propellers,
    materials,
  };
}
