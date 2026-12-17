import * as THREE from 'three';
import { uvToWorld } from '../data/airportLayout';

export interface GroundVehicleRig {
  group: THREE.Group;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  yaw: number;
  speed: number;
  phase: number;
}

function createFuelTruck(): THREE.Group {
  const g = new THREE.Group();
  g.scale.setScalar(0.72);

  const cabMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.2 });
  const tankMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.25,
    metalness: 0.35,
    clearcoat: 0.7,
  });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.14, 0.56), darkMat);
  chassis.position.set(0, 0.14, 0);
  chassis.castShadow = true;
  g.add(chassis);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.54), cabMat);
  cab.position.set(0.44, 0.38, 0);
  cab.castShadow = true;
  g.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.46), darkMat);
  windshield.position.set(0.64, 0.45, 0);
  g.add(windshield);

  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.85, 14), tankMat);
  tank.rotation.z = Math.PI / 2;
  tank.position.set(-0.22, 0.44, 0);
  tank.castShadow = true;
  g.add(tank);

  const hazardBand = new THREE.Mesh(new THREE.CylinderGeometry(0.246, 0.246, 0.14, 14), stripeMat);
  hazardBand.rotation.z = Math.PI / 2;
  hazardBand.position.set(-0.22, 0.44, 0);
  g.add(hazardBand);

  const wheelGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10);
  wheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-0.42, 0.42]) {
    for (const wz of [-0.28, 0.28]) {
      const w = new THREE.Mesh(wheelGeo, darkMat);
      w.position.set(wx, 0.11, wz);
      g.add(w);
    }
  }

  return g;
}

function createBaggageTugTrain(): THREE.Group {
  const g = new THREE.Group();
  g.scale.setScalar(0.72);

  const tugMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.38, metalness: 0.18 });
  const cartMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.48, metalness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
  const bagColors = [0x2563eb, 0xdc2626, 0x0f766e, 0x7c3aed];

  const tug = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.44), tugMat);
  tug.position.set(0.55, 0.24, 0);
  tug.castShadow = true;
  g.add(tug);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.4), darkMat);
  canopy.position.set(0.5, 0.46, 0);
  g.add(canopy);

  const wheelGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.06, 8);
  wheelGeo.rotateX(Math.PI / 2);

  for (let c = 0; c < 2; c++) {
    const cx = -0.08 - c * 0.68;
    const cart = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.4), cartMat);
    cart.position.set(cx, 0.16, 0);
    cart.castShadow = true;
    g.add(cart);

    for (let b = 0; b < 2; b++) {
      const bag = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.14, 0.26),
        new THREE.MeshStandardMaterial({
          color: bagColors[(c * 2 + b) % bagColors.length],
          roughness: 0.65,
        }),
      );
      bag.position.set(cx - 0.11 + b * 0.22, 0.3, 0);
      bag.castShadow = true;
      g.add(bag);
    }

    for (const wz of [-0.2, 0.2]) {
      const w = new THREE.Mesh(wheelGeo, darkMat);
      w.position.set(cx, 0.08, wz);
      g.add(w);
    }
  }

  return g;
}

/**
 * Instantiates moving ground support vehicles along the angled terminal & cargo service roads.
 */
export function createGroundVehicles(parent: THREE.Object3D): GroundVehicleRig[] {
  const routes = [
    { kind: 'tug' as const, uv1: [0.185, 0.858], uv2: [0.295, 0.807], speed: 1.4, phase: 0.12 },
    { kind: 'fuel' as const, uv1: [0.285, 0.812], uv2: [0.425, 0.747], speed: 1.65, phase: 0.48 },
    { kind: 'tug' as const, uv1: [0.345, 0.784], uv2: [0.440, 0.740], speed: 1.35, phase: 0.78 },
    { kind: 'fuel' as const, uv1: [0.555, 0.602], uv2: [0.625, 0.570], speed: 1.2, phase: 0.3 },
  ];

  return routes.map((r) => {
    const [x1, z1] = uvToWorld(r.uv1[0], r.uv1[1]);
    const [x2, z2] = uvToWorld(r.uv2[0], r.uv2[1]);
    const yaw = Math.atan2(-(z2 - z1), x2 - x1);
    const group = r.kind === 'fuel' ? createFuelTruck() : createBaggageTugTrain();
    group.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
    parent.add(group);
    return { group, x1, z1, x2, z2, yaw, speed: r.speed, phase: r.phase };
  });
}

export function updateGroundVehicles(vehicles: GroundVehicleRig[], simTime: number): void {
  for (const v of vehicles) {
    const len = Math.hypot(v.x2 - v.x1, v.z2 - v.z1);
    const cycle = (simTime * v.speed + v.phase * len * 2) % (len * 2);
    const forward = cycle <= len;
    const t = forward ? cycle / len : 1 - (cycle - len) / len;
    v.group.position.x = v.x1 + (v.x2 - v.x1) * t;
    v.group.position.z = v.z1 + (v.z2 - v.z1) * t;
    v.group.rotation.y = forward ? v.yaw : v.yaw + Math.PI;
  }
}

/**
 * Builds apron floodlight masts aligned along the terminal apron & central remote stands.
 */
export function createApronLightPoles(parent: THREE.Object3D): void {
  const poleUVs: Array<[number, number]> = [
    [0.18, 0.868],
    [0.25, 0.835],
    [0.32, 0.802],
    [0.39, 0.770],
    [0.44, 0.748],
    [0.37, 0.445],
    [0.44, 0.475],
    [0.56, 0.605],
    [0.62, 0.578],
  ];

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.4, metalness: 0.72 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.55 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const mastGeo = new THREE.CylinderGeometry(0.055, 0.09, 3.5, 8);
  const headGeo = new THREE.BoxGeometry(0.75, 0.14, 0.3);
  const bulbGeo = new THREE.BoxGeometry(0.65, 0.06, 0.22);

  for (const [u, v] of poleUVs) {
    const [px, pz] = uvToWorld(u, v);
    const pole = new THREE.Group();
    pole.position.set(px, 0, pz);
    pole.rotation.y = 0.3675;

    const mast = new THREE.Mesh(mastGeo, poleMat);
    mast.position.y = 1.75;
    mast.castShadow = true;
    pole.add(mast);

    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 3.5, -0.1);
    head.rotation.x = -0.25;
    head.castShadow = true;
    pole.add(head);

    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(0, 3.44, -0.12);
    bulb.rotation.x = -0.25;
    pole.add(bulb);

    parent.add(pole);
  }
}
