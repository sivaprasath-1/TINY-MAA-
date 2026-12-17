import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  ATC_TOWER_POS,
  ISLAND_DEPTH,
  ISLAND_THICKNESS,
  ISLAND_WIDTH,
} from '../data/airportLayout';
import { loadMaaGeoJson } from '../data/maaGeoJson';
import { AirlineCode, SimulatedFlightState, getSimulatedFlights } from '../data/flightService';
import { FlyItalyLiveTracker, LiveProviderName } from '../data/flyItalyService';
import {
  AirlineLiveryTextures,
  AircraftRig,
  createAircraftModel,
} from './aircraftModels';
import { populateGeoJsonAirport } from './geoJsonBuilder';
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

export interface DioramaController {
  setSelectedFlight: (id: string | null) => void;
  setPaused: (paused: boolean) => void;
  setCameraPreset: (preset: CameraPresetId) => void;
  focusFlight: (id: string) => void;
  dispose: () => void;
}

export type FlightDataSource = 'live' | 'mock';

export interface DioramaCallbacks {
  onFlightsUpdated: (
    flights: SimulatedFlightState[],
    source: FlightDataSource,
    fallbackReason: string,
    staleSeconds: number,
    liveProvider: LiveProviderName,
  ) => void;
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
  scene.fog = new THREE.FogExp2(0xd7e7f5, 0.0024);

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
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.68;
  pmremGenerator.dispose();

  // Warm golden-afternoon sunlight + subdued sky/ground HemisphereLight for crisp shadows
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x6e5a47, 0.42);
  hemiLight.position.set(0, 65, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1dc, 2.55);
  sunLight.position.set(74, 68, 52);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 4096;
  sunLight.shadow.mapSize.height = 4096;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 250;
  sunLight.shadow.camera.left = -78;
  sunLight.shadow.camera.right = 78;
  sunLight.shadow.camera.top = 64;
  sunLight.shadow.camera.bottom = -64;
  sunLight.shadow.bias = -0.00028;
  sunLight.shadow.normalBias = 0.015;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0xbfdbfe, 0.44);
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
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.35,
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

  // --- GEOJSON-DRIVEN 3D RUNWAYS (07/25 & 12/30), TAXIWAYS, TERMINALS & HANGARS ---
  const taxiCenterTexBase = createTaxiwayCenterlineTexture(maxAnisotropy);
  const rwy1230Tex = createRunwayTextures('12', '30', maxAnisotropy);
  const rwy0725Tex = createRunwayTextures('07', '25', maxAnisotropy);
  const edgeLightGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.16, 6);
  const edgeLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfde047,
    emissiveIntensity: 1.15,
    roughness: 0.3,
  });
  disposables.push(
    taxiCenterTexBase,
    rwy1230Tex.map,
    rwy1230Tex.roughnessMap,
    rwy0725Tex.map,
    rwy0725Tex.roughnessMap,
    edgeLightGeo,
    edgeLightMat,
  );

  const limestoneWallMat = new THREE.MeshStandardMaterial({
    color: 0xe5dfd5,
    roughness: 0.78,
    metalness: 0.04,
  });
  const brushedMetalRoofMat = new THREE.MeshStandardMaterial({
    color: 0xc5cdd6,
    roughness: 0.34,
    metalness: 0.58,
  });
  const darkSlateMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.48,
    metalness: 0.35,
  });
  const copperAccentMat = new THREE.MeshStandardMaterial({
    color: 0x8c5e47,
    roughness: 0.36,
    metalness: 0.55,
  });
  const cargoRoofMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.42,
    metalness: 0.5,
  });
  const curtainGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x4b8fb8,
    roughness: 0.08,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    ior: 1.52,
    reflectivity: 0.9,
    envMapIntensity: 1.35,
  });
  const mullionMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.32,
    metalness: 0.78,
  });
  disposables.push(
    limestoneWallMat,
    brushedMetalRoofMat,
    darkSlateMat,
    copperAccentMat,
    cargoRoofMat,
    curtainGlassMat,
    mullionMat,
  );

  const geoLayoutGroup = new THREE.Group();
  islandGroup.add(geoLayoutGroup);

  // --- ALIGNED MAA ATC CONTROL TOWER (Central Apron Junction) ---
  const towerGroup = new THREE.Group();
  towerGroup.position.set(ATC_TOWER_POS.x, 0, ATC_TOWER_POS.z);
  islandGroup.add(towerGroup);
  const towerShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(7.5, 7.5),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  towerShadow.rotation.x = -Math.PI / 2;
  towerShadow.position.set(ATC_TOWER_POS.x, 0.012, ATC_TOWER_POS.z);
  islandGroup.add(towerShadow);

  // Load real OSM GeoJSON layout and populate aligned runways, taxiways, terminals, hangars, and tower
  loadMaaGeoJson('/data/maa_layout.geojson')
    .then((geoData) => {
      if (disposed) return;
      populateGeoJsonAirport(
        geoLayoutGroup,
        geoData,
        {
          limestoneWallMat,
          brushedMetalRoofMat,
          darkSlateMat,
          copperAccentMat,
          cargoRoofMat,
          curtainGlassMat,
          edgeLightGeo,
          edgeLightMat,
          taxiCenterTexBase,
          rwy1230Tex,
          rwy0725Tex,
          createSignTexture: createRooftopSignTexture,
        },
        disposables,
      );
      if (geoData.tower) {
        const [tx, tz] = geoData.tower.centroid;
        towerGroup.position.set(tx, 0, tz);
        towerShadow.position.set(tx, 0.012, tz);
      }
    })
    .catch((err) => {
      console.error('Failed to load /data/maa_layout.geojson:', err);
    });

  const atcBase = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 1.5, 3.4),
    limestoneWallMat,
  );
  atcBase.position.y = 0.75;
  atcBase.castShadow = true;
  atcBase.receiveShadow = true;
  towerGroup.add(atcBase);

  const atcBaseTrim = new THREE.Mesh(
    new THREE.BoxGeometry(4.35, 0.22, 3.55),
    darkSlateMat,
  );
  atcBaseTrim.position.y = 1.52;
  atcBaseTrim.castShadow = true;
  towerGroup.add(atcBaseTrim);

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

  // Soft perimeter mist ring hugging the outer edges & corners of the satellite plane
  const edgeMistCount = 24;
  for (let i = 0; i < edgeMistCount; i++) {
    const a = (i / edgeMistCount) * Math.PI * 2;
    const ex = Math.cos(a) * (ISLAND_WIDTH * 0.51);
    const ez = Math.sin(a) * (ISLAND_DEPTH * 0.51);
    const ey = 0.14 + (i % 3) * 0.18;
    const mat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.34 + (i % 2) * 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(mat);

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = a + Math.PI / 2;
    mesh.position.set(ex, ey, ez);
    mistGroup.add(mesh);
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

  const liveTracker = new FlyItalyLiveTracker();
  liveTracker.start();

  function syncAircraftRigs(flights: SimulatedFlightState[]) {
    const activeIds = new Set<string>();
    for (const f of flights) {
      activeIds.add(f.id);
      if (!aircraftMap.has(f.id)) {
        const livery = liveryCache.get(f.fr24.painted_as) ?? liveryCache.get('IGO')!;
        const rig = createAircraftModel(f.id, f.modelType, f.fr24.painted_as, shadowTex, livery);
        aircraftMap.set(f.id, rig);
        aircraftRootGroup.add(rig.root);
      }
    }
    for (const [id, rig] of aircraftMap.entries()) {
      if (!activeIds.has(id)) {
        aircraftRootGroup.remove(rig.root);
        aircraftMap.delete(id);
      }
    }
  }

  function getActiveFlights(nowMs: number): SimulatedFlightState[] {
    if (liveTracker.hasLiveFlights()) {
      return liveTracker.getInterpolatedFlights(nowMs);
    }
    return getSimulatedFlights(simTime);
  }

  syncAircraftRigs(initialFlights);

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

    const flights = getActiveFlights(now);
    syncAircraftRigs(flights);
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
      callbacks.onFlightsUpdated(
        flights,
        liveTracker.hasLiveFlights() ? 'live' : 'mock',
        liveTracker.getFallbackReason(),
        liveTracker.getStaleSeconds(),
        liveTracker.getLiveProvider(),
      );
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  callbacks.onFlightsUpdated(
    initialFlights,
    'mock',
    liveTracker.getFallbackReason(),
    0,
    liveTracker.getLiveProvider(),
  );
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
      const currentFlights = getActiveFlights(performance.now());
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
      liveTracker.dispose();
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
