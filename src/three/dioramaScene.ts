import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  ATC_TOWER_POS,
  CARGO_HUB_POS,
  ISLAND_DEPTH,
  ISLAND_THICKNESS,
  ISLAND_WIDTH,
  RWY_07_25,
  RWY_12_30,
  TAXIWAYS,
  TERMINALS,
} from '../data/airportLayout';
import { AirlineCode, SimulatedFlightState, getSimulatedFlights } from '../data/flightService';
import {
  AirlineLiveryTextures,
  AircraftRig,
  createAircraftModel,
} from './aircraftModels';
import {
  createApronLightPoles,
  createGroundVehicles,
  updateGroundVehicles,
} from './groundVehicles';
import {
  createAirlineFuselageTexture,
  createAirlineTailTexture,
  createMistCloudTexture,
  createPlinthSideTexture,
  createRunwayTextures,
  createSoftShadowTexture,
  createTaxiwayCenterlineTexture,
  loadSatelliteGroundTexture,
} from './textures';

export type CameraPresetId = 'overview' | 'runways' | 'terminals' | 'tower';

interface CameraPreset {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  overview: {
    pos: new THREE.Vector3(78, 76, 98),
    target: new THREE.Vector3(-4, 0, 8),
  },
  runways: {
    pos: new THREE.Vector3(-34, 48, 86),
    target: new THREE.Vector3(-8, 0, 12),
  },
  terminals: {
    pos: new THREE.Vector3(-46, 26, 68),
    target: new THREE.Vector3(-26, 1, 36),
  },
  tower: {
    pos: new THREE.Vector3(12, 24, 34),
    target: new THREE.Vector3(-18, 3, 2),
  },
};

interface MistLayer {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  speed: number;
  bobOffset: number;
  span: number;
}

const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1440, 900) },
    uStrength: { value: 1.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uStrength;
    varying vec2 vUv;

    void main() {
      float distFromFocus = abs(vUv.y - 0.5);
      float blur = smoothstep(0.24, 0.49, distFromFocus) * 2.0 * uStrength;

      if (blur <= 0.01) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec2 texel = blur / uResolution;
      vec4 sum = vec4(0.0);
      sum += texture2D(tDiffuse, vUv + vec2(-1.5, -1.5) * texel) * 0.08;
      sum += texture2D(tDiffuse, vUv + vec2( 0.0, -1.5) * texel) * 0.12;
      sum += texture2D(tDiffuse, vUv + vec2( 1.5, -1.5) * texel) * 0.08;
      sum += texture2D(tDiffuse, vUv + vec2(-1.5,  0.0) * texel) * 0.12;
      sum += texture2D(tDiffuse, vUv) * 0.20;
      sum += texture2D(tDiffuse, vUv + vec2( 1.5,  0.0) * texel) * 0.12;
      sum += texture2D(tDiffuse, vUv + vec2(-1.5,  1.5) * texel) * 0.08;
      sum += texture2D(tDiffuse, vUv + vec2( 0.0,  1.5) * texel) * 0.12;
      sum += texture2D(tDiffuse, vUv + vec2( 1.5,  1.5) * texel) * 0.08;

      gl_FragColor = sum;
    }
  `,
};

function createRooftopSignTexture(text: string, bgHex: string, fgHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = fgHex;
  ctx.font = '700 46px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function addContactShadow(
  parent: THREE.Object3D,
  tex: THREE.Texture,
  x: number,
  z: number,
  w: number,
  d: number,
  rotY = 0,
  opacity = 0.42,
) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity,
      depthWrite: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = rotY;
  m.position.set(x, 0.012, z);
  parent.add(m);
}

export interface DioramaController {
  setSelectedFlight: (id: string | null) => void;
  setPaused: (paused: boolean) => void;
  setCameraPreset: (preset: CameraPresetId) => void;
  focusFlight: (id: string) => void;
  dispose: () => void;
}

export interface DioramaCallbacks {
  onFlightsUpdated: (flights: SimulatedFlightState[]) => void;
  onSelectFlight: (id: string | null) => void;
  onHoverFlight: (id: string | null) => void;
}

export function initDioramaScene(
  container: HTMLElement,
  callbacks: DioramaCallbacks,
): DioramaController {
  const isSoftwareGl = (() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  })();

  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;

  const scene = new THREE.Scene();
  const skyColor = new THREE.Color(0xd7e7f5);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0xd7e7f5, 0.0017);

  const camera = new THREE.PerspectiveCamera(24, width / height, 2, 640);
  camera.position.copy(CAMERA_PRESETS.overview.pos);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
  renderer.setSize(width, height);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;
  pmremGenerator.dispose();

  // Warm golden-afternoon daylight + cool sky/ground HemisphereLight
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x9b7e61, 0.72);
  hemiLight.position.set(0, 65, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffedd5, 2.2);
  sunLight.position.set(78, 72, 54);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 4096;
  sunLight.shadow.mapSize.height = 4096;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 260;
  sunLight.shadow.camera.left = -88;
  sunLight.shadow.camera.right = 88;
  sunLight.shadow.camera.top = 74;
  sunLight.shadow.camera.bottom = -74;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.018;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0xbfdbfe, 0.58);
  rimLight.position.set(-72, 42, -58);
  scene.add(rimLight);

  let composer: EffectComposer | null = null;
  let tiltShiftPass: ShaderPass | null = null;
  let renderTarget: THREE.WebGLRenderTarget | null = null;

  if (!isSoftwareGl) {
    renderTarget = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(scene, camera));

    tiltShiftPass = new ShaderPass(TiltShiftShader);
    tiltShiftPass.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
    composer.addPass(tiltShiftPass);
    composer.addPass(new OutputPass());
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(CAMERA_PRESETS.overview.target);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.065;
  controls.enableRotate = true;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.screenSpacePanning = false;
  controls.minDistance = 26;
  controls.maxDistance = 250;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI / 2 - 0.14;
  controls.update();

  let activeCamTargetPos: THREE.Vector3 | null = null;
  let activeOrbitTarget: THREE.Vector3 | null = null;
  let followFlightId: string | null = null;

  controls.addEventListener('start', () => {
    activeCamTargetPos = null;
    activeOrbitTarget = null;
    followFlightId = null;
  });

  const disposables: Array<{ dispose: () => void }> = [];
  const shadowTex = createSoftShadowTexture();
  disposables.push(shadowTex);

  // --- DIORAMA ISLAND WITH SATELLITE TOP-DOWN GROUND MAP ---
  const islandGroup = new THREE.Group();
  scene.add(islandGroup);

  const satelliteTex = loadSatelliteGroundTexture(maxAnisotropy);
  const plinthSideTex = createPlinthSideTexture(maxAnisotropy);
  disposables.push(satelliteTex, plinthSideTex);

  const topSatelliteMat = new THREE.MeshStandardMaterial({
    map: satelliteTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const sideMat = new THREE.MeshStandardMaterial({
    map: plinthSideTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const bottomMat = new THREE.MeshStandardMaterial({
    color: 0x6b5446,
    roughness: 0.95,
  });

  const islandMesh = new THREE.Mesh(
    new THREE.BoxGeometry(ISLAND_WIDTH, ISLAND_THICKNESS, ISLAND_DEPTH),
    [sideMat, sideMat, topSatelliteMat, bottomMat, sideMat, sideMat],
  );
  islandMesh.position.y = -ISLAND_THICKNESS / 2;
  islandMesh.receiveShadow = true;
  islandGroup.add(islandMesh);

  const rimMesh = new THREE.Mesh(
    new THREE.BoxGeometry(ISLAND_WIDTH + 1.0, 1.0, ISLAND_DEPTH + 1.0),
    new THREE.MeshStandardMaterial({ color: 0x4b3b2f, roughness: 0.78, metalness: 0.05 }),
  );
  rimMesh.position.y = -ISLAND_THICKNESS + 0.5;
  islandGroup.add(rimMesh);

  // --- ALIGNED 3D TAXIWAY YELLOW CENTERLINES OVER SATELLITE PAVEMENT ---
  const taxiCenterTexBase = createTaxiwayCenterlineTexture(maxAnisotropy);
  disposables.push(taxiCenterTexBase);

  for (const seg of TAXIWAYS) {
    const [x1, z1] = seg.points[0];
    const [x2, z2] = seg.points[1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(-dz, dx);

    const map = taxiCenterTexBase.clone();
    map.repeat.set(Math.max(1, len / 8), 1);
    map.needsUpdate = true;
    disposables.push(map);

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(len, seg.width),
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = angle;
    mesh.position.set((x1 + x2) / 2, 0.025, (z1 + z2) / 2);
    islandGroup.add(mesh);
  }

  // --- ALIGNED 3D RUNWAYS (12/30 and 07/25) DIRECTLY ON TOP OF SATELLITE RUNWAYS ---
  const rwy1230Tex = createRunwayTextures('12', '30', maxAnisotropy);
  const rwy0725Tex = createRunwayTextures('07', '25', maxAnisotropy);
  disposables.push(
    rwy1230Tex.map,
    rwy1230Tex.roughnessMap,
    rwy0725Tex.map,
    rwy0725Tex.roughnessMap,
  );

  const rwy1230Mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(RWY_12_30.length, RWY_12_30.width),
    new THREE.MeshStandardMaterial({
      map: rwy1230Tex.map,
      roughnessMap: rwy1230Tex.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  rwy1230Mesh.rotation.x = -Math.PI / 2;
  rwy1230Mesh.rotation.z = RWY_12_30.angle;
  rwy1230Mesh.position.set(RWY_12_30.centerX, 0.032, RWY_12_30.centerZ);
  rwy1230Mesh.receiveShadow = true;
  islandGroup.add(rwy1230Mesh);

  const rwy0725Mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(RWY_07_25.length, RWY_07_25.width),
    new THREE.MeshStandardMaterial({
      map: rwy0725Tex.map,
      roughnessMap: rwy0725Tex.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  rwy0725Mesh.rotation.x = -Math.PI / 2;
  rwy0725Mesh.rotation.z = RWY_07_25.angle;
  rwy0725Mesh.position.set(RWY_07_25.centerX, 0.044, RWY_07_25.centerZ);
  rwy0725Mesh.receiveShadow = true;
  islandGroup.add(rwy0725Mesh);

  // Runway 07/25 Edge Lights (aligned along angled runway edges)
  const edgeLightGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.16, 6);
  const edgeLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfde047,
    emissiveIntensity: 1.15,
    roughness: 0.3,
  });
  const dirX = Math.cos(RWY_07_25.angle);
  const dirZ = -Math.sin(RWY_07_25.angle);
  const perpX = -dirZ;
  const perpZ = dirX;
  const halfRwyW = RWY_07_25.width / 2 + 0.25;

  const rwyLightCoords: Array<[number, number]> = [];
  for (let d = 3; d <= RWY_07_25.length - 3; d += 5.5) {
    const cx = RWY_07_25.x1 + dirX * d;
    const cz = RWY_07_25.z1 + dirZ * d;
    rwyLightCoords.push([cx + perpX * halfRwyW, cz + perpZ * halfRwyW]);
    rwyLightCoords.push([cx - perpX * halfRwyW, cz - perpZ * halfRwyW]);
  }
  const edgeLights = new THREE.InstancedMesh(edgeLightGeo, edgeLightMat, rwyLightCoords.length);
  const dummy = new THREE.Object3D();
  rwyLightCoords.forEach(([lx, lz], i) => {
    dummy.position.set(lx, 0.08, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    edgeLights.setMatrixAt(i, dummy.matrix);
  });
  edgeLights.instanceMatrix.needsUpdate = true;
  edgeLights.computeBoundingSphere();
  islandGroup.add(edgeLights);

  // --- ALIGNED 3D TERMINALS (T1, T4, T2) ---
  const limestoneWallMat = new THREE.MeshStandardMaterial({
    color: 0xf0ebe1,
    roughness: 0.68,
    metalness: 0.04,
  });
  const brushedMetalRoofMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee6,
    roughness: 0.28,
    metalness: 0.62,
  });
  const darkSlateMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.48,
    metalness: 0.35,
  });
  const copperAccentMat = new THREE.MeshStandardMaterial({
    color: 0xc26d3d,
    roughness: 0.28,
    metalness: 0.62,
  });
  const curtainGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x56a8d6,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    ior: 1.52,
    reflectivity: 0.92,
    envMapIntensity: 1.45,
  });
  const mullionMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.32,
    metalness: 0.78,
  });
  const bridgeBodyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.38,
    metalness: 0.42,
  });

  for (const term of TERMINALS) {
    const tGroup = new THREE.Group();
    tGroup.position.set(term.x, 0, term.z);
    tGroup.rotation.y = term.yawRad;
    islandGroup.add(tGroup);

    addContactShadow(
      islandGroup,
      shadowTex,
      term.x,
      term.z,
      term.width + 3.5,
      term.depth + 3.5,
      term.yawRad,
      0.38,
    );

    const baseH = term.height * 0.78;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(term.width, baseH, term.depth),
      limestoneWallMat,
    );
    base.position.y = baseH / 2;
    base.castShadow = true;
    base.receiveShadow = true;
    tGroup.add(base);

    // Physical tinted glass curtain wall + aluminum mullions facing NW apron (-localZ)
    const glassH = term.height * 0.62;
    const facade = new THREE.Mesh(
      new THREE.BoxGeometry(term.width - 0.4, glassH, 0.2),
      curtainGlassMat,
    );
    facade.position.set(0, glassH / 2 + 0.22, -term.depth / 2 - 0.03);
    tGroup.add(facade);

    for (let mx = -term.width / 2 + 0.8; mx <= term.width / 2 - 0.8; mx += 1.4) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, glassH + 0.06, 0.26), mullionMat);
      mullion.position.set(mx, glassH / 2 + 0.22, -term.depth / 2 - 0.04);
      tGroup.add(mullion);
    }

    if (term.id === 'T2') {
      // Undulating metallic wing canopy for Terminal 2
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-term.depth / 2 - 0.7, 0);
      roofShape.quadraticCurveTo(0, 1.35, term.depth / 2 + 0.8, 0.25);
      roofShape.lineTo(term.depth / 2 + 0.8, -0.25);
      roofShape.quadraticCurveTo(0, 0.85, -term.depth / 2 - 0.7, -0.3);
      roofShape.closePath();

      const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
        depth: term.width + 0.9,
        bevelEnabled: true,
        bevelThickness: 0.1,
        bevelSize: 0.1,
        bevelSegments: 2,
      });
      roofGeo.rotateY(Math.PI / 2);
      roofGeo.translate(-(term.width + 0.9) / 2, baseH, 0);

      const t2Roof = new THREE.Mesh(roofGeo, brushedMetalRoofMat);
      t2Roof.castShadow = true;
      t2Roof.receiveShadow = true;
      tGroup.add(t2Roof);

      for (let rx = -term.width * 0.44; rx <= term.width * 0.44; rx += 2.2) {
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(0.2, 0.18, term.depth + 1.4),
          copperAccentMat,
        );
        rib.position.set(rx, term.height * 0.98, 0);
        rib.castShadow = true;
        tGroup.add(rib);
      }
    } else {
      const roofCap = new THREE.Mesh(
        new THREE.BoxGeometry(term.width + 0.7, 0.35, term.depth + 0.8),
        term.id === 'T4' ? copperAccentMat : brushedMetalRoofMat,
      );
      roofCap.position.y = baseH + 0.18;
      roofCap.castShadow = true;
      roofCap.receiveShadow = true;
      tGroup.add(roofCap);

      for (let rx = -term.width / 2 + 0.6; rx <= term.width / 2 - 0.6; rx += 1.5) {
        const seam = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.1, term.depth + 0.75),
          darkSlateMat,
        );
        seam.position.set(rx, baseH + 0.38, 0);
        tGroup.add(seam);
      }

      for (const hx of [-term.width * 0.25, term.width * 0.25]) {
        const hvacBox = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 1.3), brushedMetalRoofMat);
        hvacBox.position.set(hx, baseH + 0.56, 0.4);
        hvacBox.castShadow = true;
        tGroup.add(hvacBox);

        for (const fx of [-0.35, 0.35]) {
          const fanRing = new THREE.Mesh(
            new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12),
            darkSlateMat,
          );
          fanRing.position.set(hx + fx, baseH + 0.82, 0.4);
          tGroup.add(fanRing);
        }
      }
    }

    // Rooftop Terminal Label Plaque
    const signTex = createRooftopSignTexture(
      term.id,
      term.id === 'T2' ? '#0f172a' : '#1e293b',
      term.id === 'T2' ? '#fbbf24' : '#f8fafc',
    );
    disposables.push(signTex);
    const signPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 0.85),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    signPlate.rotation.x = -Math.PI / 2;
    signPlate.position.set(0, term.id === 'T2' ? term.height * 1.07 : baseH + 0.42, -0.5);
    tGroup.add(signPlate);

    // Articulated Jetbridges extending NW (-localZ) toward parked aircraft
    for (const bx of term.bridgeOffsetsX) {
      const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.6, 12), darkSlateMat);
      rotunda.position.set(bx, 0.8, -term.depth / 2 - 0.5);
      rotunda.castShadow = true;
      tGroup.add(rotunda);

      const innerSpan = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.52, 2.6), bridgeBodyMat);
      innerSpan.position.set(bx, 1.25, -term.depth / 2 - 1.8);
      innerSpan.castShadow = true;
      tGroup.add(innerSpan);

      const bridgeWindow = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.2, 2.0),
        curtainGlassMat,
      );
      bridgeWindow.position.set(bx, 1.3, -term.depth / 2 - 1.8);
      tGroup.add(bridgeWindow);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.15, 8), mullionMat);
      strut.position.set(bx, 0.58, -term.depth / 2 - 2.9);
      strut.castShadow = true;
      tGroup.add(strut);
    }
  }

  // --- ALIGNED CARGO HUB (SE of RWY 07/25) ---
  const cargoGroup = new THREE.Group();
  cargoGroup.position.set(CARGO_HUB_POS.x, 0, CARGO_HUB_POS.z);
  cargoGroup.rotation.y = CARGO_HUB_POS.yawRad;
  islandGroup.add(cargoGroup);
  addContactShadow(
    islandGroup,
    shadowTex,
    CARGO_HUB_POS.x,
    CARGO_HUB_POS.z,
    11,
    6.5,
    CARGO_HUB_POS.yawRad,
    0.38,
  );

  const cargoHangar = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.2, 4.4), limestoneWallMat);
  cargoHangar.position.y = 1.1;
  cargoHangar.castShadow = true;
  cargoHangar.receiveShadow = true;
  cargoGroup.add(cargoHangar);

  const cargoRoof = new THREE.Mesh(
    new THREE.BoxGeometry(9.6, 0.34, 4.8),
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.36, metalness: 0.45 }),
  );
  cargoRoof.position.y = 2.35;
  cargoRoof.castShadow = true;
  cargoGroup.add(cargoRoof);

  // --- ALIGNED MAA ATC CONTROL TOWER (Central Apron Junction) ---
  const towerGroup = new THREE.Group();
  towerGroup.position.set(ATC_TOWER_POS.x, 0, ATC_TOWER_POS.z);
  islandGroup.add(towerGroup);
  addContactShadow(islandGroup, shadowTex, ATC_TOWER_POS.x, ATC_TOWER_POS.z, 7.5, 7.5, 0, 0.5);

  const atcBase = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 1.5, 3.4),
    new THREE.MeshStandardMaterial({ color: 0xc85a3a, roughness: 0.65 }),
  );
  atcBase.position.y = 0.75;
  atcBase.castShadow = true;
  atcBase.receiveShadow = true;
  towerGroup.add(atcBase);

  const shaftProfile = [
    new THREE.Vector2(1.0, 0),
    new THREE.Vector2(0.72, 2.0),
    new THREE.Vector2(0.64, 6.4),
    new THREE.Vector2(1.12, 8.0),
    new THREE.Vector2(1.38, 8.6),
    new THREE.Vector2(0, 8.6),
  ];
  const shaftMesh = new THREE.Mesh(
    new THREE.LatheGeometry(shaftProfile, 12),
    limestoneWallMat,
  );
  shaftMesh.castShadow = true;
  shaftMesh.receiveShadow = true;
  towerGroup.add(shaftMesh);

  const catwalk = new THREE.Mesh(
    new THREE.CylinderGeometry(1.68, 1.68, 0.16, 12),
    darkSlateMat,
  );
  catwalk.position.y = 8.65;
  catwalk.castShadow = true;
  towerGroup.add(catwalk);

  const cabMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1.58, 1.24, 1.05, 12),
    curtainGlassMat,
  );
  cabMesh.position.y = 9.22;
  cabMesh.castShadow = true;
  towerGroup.add(cabMesh);

  for (let m = 0; m < 12; m++) {
    const a = (m / 12) * Math.PI * 2;
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.1), mullionMat);
    mullion.position.set(Math.cos(a) * 1.42, 9.22, Math.sin(a) * 1.42);
    mullion.rotation.y = -a;
    mullion.rotation.z = -0.3;
    towerGroup.add(mullion);
  }

  const cabRoof = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 1.78, 0.64, 12),
    darkSlateMat,
  );
  cabRoof.position.y = 10.02;
  cabRoof.castShadow = true;
  towerGroup.add(cabRoof);

  const radarSpinner = new THREE.Group();
  radarSpinner.position.y = 10.65;
  const radarBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.35, 0.2, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.3, metalness: 0.35 }),
  );
  radarSpinner.add(radarBar);
  towerGroup.add(radarSpinner);

  // --- GROUND LIFE: MOVING SERVICE VEHICLES & APRON LIGHT POLES ---
  const groundVehicles = createGroundVehicles(islandGroup);
  createApronLightPoles(islandGroup);

  // --- SOFT LAYERED ATMOSPHERIC MIST / CLOUD PLANES ---
  const mistGroup = new THREE.Group();
  scene.add(mistGroup);

  const mistTex = createMistCloudTexture();
  disposables.push(mistTex);

  const mistLayers: MistLayer[] = [];
  const mistPlaneCount = 18;
  for (let i = 0; i < mistPlaneCount; i++) {
    const angle = (i / mistPlaneCount) * Math.PI * 2 + (i % 2) * 0.14;
    const rx = 82 + (i % 3) * 15;
    const rz = 68 + ((i + 1) % 3) * 14;
    const mx = Math.cos(angle) * rx;
    const mz = Math.sin(angle) * rz;
    const my = -7.2 + ((i * 17) % 10) * 0.52;

    const planeW = 48 + (i % 4) * 12;
    const planeD = 34 + ((i + 1) % 3) * 8;
    const mat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.4 + (i % 3) * 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(mat);

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeD), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = (i * 0.65) % Math.PI;
    mesh.position.set(mx, my, mz);
    mistGroup.add(mesh);

    mistLayers.push({
      mesh,
      baseX: mx,
      baseY: my,
      speed: 0.4 + (i % 4) * 0.14,
      bobOffset: i * 0.9,
      span: 240,
    });
  }

  // --- AIRCRAFT FLEET WITH CACHED AIRLINE LIVERY TEXTURES ---
  const liveryCache = new Map<AirlineCode, AirlineLiveryTextures>();
  for (const code of ['IGO', 'AIC', 'BDA', 'UAE', 'LLR'] as AirlineCode[]) {
    const fuselage = createAirlineFuselageTexture(code, maxAnisotropy);
    const tail = createAirlineTailTexture(code, maxAnisotropy);
    disposables.push(fuselage, tail);
    liveryCache.set(code, { fuselage, tail });
  }

  const initialFlights = getSimulatedFlights(0);
  const aircraftMap = new Map<string, AircraftRig>();
  const aircraftRootGroup = new THREE.Group();
  scene.add(aircraftRootGroup);

  for (const f of initialFlights) {
    const livery = liveryCache.get(f.fr24.painted_as)!;
    const rig = createAircraftModel(f.id, f.modelType, f.fr24.painted_as, shadowTex, livery);
    aircraftMap.set(f.id, rig);
    aircraftRootGroup.add(rig.root);
  }

  // --- INTERACTION & RAYCASTING ---
  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(1);
  const pointer = new THREE.Vector2();
  let selectedId: string | null = null;
  let hoveredId: string | null = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let lastHoverCheck = 0;

  function updatePointer(ev: PointerEvent) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function findHitFlightId(ev: PointerEvent): string | null {
    updatePointer(ev);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(aircraftRootGroup.children, true);
    for (const h of hits) {
      if (h.object.userData.flightId) {
        return h.object.userData.flightId as string;
      }
    }
    return null;
  }

  function applySelectionVisuals() {
    aircraftMap.forEach((rig, id) => {
      const isSelected = id === selectedId;
      const isHovered = id === hoveredId && !isSelected;
      rig.selectionRing.visible = isSelected || isHovered;
      const ringMat = rig.selectionRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(isSelected ? 0xf59e0b : 0x38bdf8);
      ringMat.opacity = isSelected ? 0.95 : 0.62;
    });
  }

  const onPointerDown = (ev: PointerEvent) => {
    pointerDownX = ev.clientX;
    pointerDownY = ev.clientY;
  };

  const onPointerUp = (ev: PointerEvent) => {
    const moved = Math.hypot(ev.clientX - pointerDownX, ev.clientY - pointerDownY);
    if (moved > 6) return;
    const hitId = findHitFlightId(ev);
    selectedId = hitId;
    applySelectionVisuals();
    callbacks.onSelectFlight(hitId);
  };

  const onPointerMove = (ev: PointerEvent) => {
    const now = performance.now();
    if (now - lastHoverCheck < 50) return;
    lastHoverCheck = now;

    const hitId = findHitFlightId(ev);
    if (hitId !== hoveredId) {
      hoveredId = hitId;
      renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
      applySelectionVisuals();
      callbacks.onHoverFlight(hitId);
    }
  };

  renderer.domElement.style.cursor = 'grab';
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let simTime = 0;
  let paused = false;
  let lastWallTime = performance.now();
  let lastUiNotify = 0;
  let frameId = 0;
  let disposed = false;

  const _tempTarget = new THREE.Vector3();

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;

    const now = performance.now();
    const dt = Math.min(0.1, (now - lastWallTime) / 1000);
    lastWallTime = now;

    if (!paused) {
      simTime += dt;
    }

    radarSpinner.rotation.y += dt * 1.45;
    updateGroundVehicles(groundVehicles, simTime);

    for (const m of mistLayers) {
      const drift = ((simTime * m.speed + m.baseX + m.span / 2) % m.span) - m.span / 2;
      m.mesh.position.x = drift;
      m.mesh.position.y = m.baseY + Math.sin(simTime * 0.35 + m.bobOffset) * 0.32;
    }

    const flights = getSimulatedFlights(simTime);
    for (const flight of flights) {
      const rig = aircraftMap.get(flight.id);
      if (!rig) continue;

      rig.root.visible = flight.opacity > 0.03;
      rig.root.position.set(flight.x, 0, flight.z);
      rig.root.rotation.y = flight.yaw;

      rig.bodyGroup.position.y = flight.y;
      rig.bodyGroup.rotation.z = flight.pitch;
      rig.bodyGroup.rotation.x = flight.roll;

      const altFactor = Math.max(0.2, 1 - flight.y / 14);
      rig.shadowPlane.scale.setScalar(1 + flight.y * 0.035);
      (rig.shadowPlane.material as THREE.MeshBasicMaterial).opacity =
        0.5 * altFactor * flight.opacity;

      rig.selectionRing.position.y = 0.06;
      if (rig.selectionRing.visible) {
        const pulse = 1 + Math.sin(now * 0.004) * 0.04;
        rig.selectionRing.scale.setScalar(pulse);
      }

      for (const mat of rig.materials) {
        if ('opacity' in mat) {
          mat.opacity = flight.opacity;
        }
      }

      if (flight.propellerSpeed > 0) {
        for (const prop of rig.propellers) {
          prop.rotation.x += dt * flight.propellerSpeed;
        }
      }

      const beaconOn = Math.sin(now * 0.006 + flight.beaconPhase) > 0.72;
      (rig.beaconLight.material as THREE.MeshStandardMaterial).emissiveIntensity = beaconOn
        ? 2.4
        : 0.2;
    }

    if (followFlightId) {
      const tracked = flights.find((f) => f.id === followFlightId);
      if (tracked && tracked.opacity > 0.15) {
        _tempTarget.set(tracked.x, tracked.y * 0.4, tracked.z);
        controls.target.lerp(_tempTarget, 1 - Math.exp(-4.5 * dt));
      }
    }

    if (activeCamTargetPos && activeOrbitTarget) {
      const lambda = 4.5;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, activeCamTargetPos.x, lambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, activeCamTargetPos.y, lambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, activeCamTargetPos.z, lambda, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, activeOrbitTarget.x, lambda, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, activeOrbitTarget.y, lambda, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, activeOrbitTarget.z, lambda, dt);

      if (
        camera.position.distanceTo(activeCamTargetPos) < 0.25 &&
        controls.target.distanceTo(activeOrbitTarget) < 0.25
      ) {
        activeCamTargetPos = null;
        activeOrbitTarget = null;
      }
    }

    controls.update();

    if (composer && !isSoftwareGl) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    if (now - lastUiNotify >= 100) {
      lastUiNotify = now;
      callbacks.onFlightsUpdated(flights);
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  callbacks.onFlightsUpdated(initialFlights);
  tick();

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const pr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    if (composer && tiltShiftPass) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      tiltShiftPass.uniforms.uResolution.value.set(w * pr, h * pr);
    }
  };
  window.addEventListener('resize', handleResize);

  return {
    setSelectedFlight: (id: string | null) => {
      selectedId = id;
      applySelectionVisuals();
    },
    setPaused: (nextPaused: boolean) => {
      paused = nextPaused;
    },
    setCameraPreset: (presetId: CameraPresetId) => {
      followFlightId = null;
      const preset = CAMERA_PRESETS[presetId];
      activeCamTargetPos = preset.pos.clone();
      activeOrbitTarget = preset.target.clone();
    },
    focusFlight: (id: string) => {
      selectedId = id;
      followFlightId = id;
      applySelectionVisuals();
      const currentFlights = getSimulatedFlights(simTime);
      const targetFlight = currentFlights.find((f) => f.id === id);
      if (targetFlight) {
        activeOrbitTarget = new THREE.Vector3(targetFlight.x, targetFlight.y * 0.4, targetFlight.z);
        activeCamTargetPos = new THREE.Vector3(
          targetFlight.x + 22,
          20 + targetFlight.y * 0.5,
          targetFlight.z + 24,
        );
      }
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      composer?.dispose();
      renderTarget?.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
