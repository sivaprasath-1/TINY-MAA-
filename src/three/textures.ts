import * as THREE from 'three';
import { ISLAND_WIDTH, SATELLITE_MAP_URL } from '../data/airportLayout';
import { AirlineCode } from '../data/flightService';

export interface PbrTexturePair {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function configureColorTexture(tex: THREE.CanvasTexture, maxAnisotropy: number): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureDataTexture(tex: THREE.CanvasTexture, maxAnisotropy: number): THREE.CanvasTexture {
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Loads the attached high-resolution Chennai Airport satellite image as the ground map,
 * with SRGBColorSpace and maximum anisotropic filtering for crisp grazing-angle sharpness.
 */
export function loadSatelliteGroundTexture(maxAnisotropy: number): THREE.Texture {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(SATELLITE_MAP_URL);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * Generates paired albedo and roughness maps for weathered dark asphalt runways
 * with touchdown tire skid marks, piano keys, aiming bars, and runway designations.
 */
export function createRunwayTextures(
  numWest: string,
  numEast: string,
  maxAnisotropy: number,
): PbrTexturePair {
  const w = 2048;
  const h = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  const rand = seededRand(numWest.charCodeAt(0) * 997 + numEast.charCodeAt(0));

  ctx.fillStyle = '#2b2f36';
  ctx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#cccccc';
  rCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 10000; i++) {
    const gx = rand() * w;
    const gy = rand() * h;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.065)';
    ctx.fillRect(gx, gy, 2.5, 2);
  }

  const drawSkidZone = (cx: number) => {
    const g = ctx.createLinearGradient(cx - 190, 0, cx + 230, 0);
    g.addColorStop(0, 'rgba(12,14,18,0)');
    g.addColorStop(0.22, 'rgba(12,14,18,0.55)');
    g.addColorStop(0.75, 'rgba(12,14,18,0.3)');
    g.addColorStop(1, 'rgba(12,14,18,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 190, 70, 420, 38);
    ctx.fillRect(cx - 190, 148, 420, 38);

    const rg = rCtx.createLinearGradient(cx - 190, 0, cx + 230, 0);
    rg.addColorStop(0, 'rgba(190,190,190,0)');
    rg.addColorStop(0.25, 'rgba(92,92,92,0.82)');
    rg.addColorStop(1, 'rgba(190,190,190,0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(cx - 190, 70, 420, 38);
    rCtx.fillRect(cx - 190, 148, 420, 38);
  };
  drawSkidZone(340);
  drawSkidZone(w - 340);

  const fillPaintedRect = (x: number, y: number, rw: number, rh: number) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x, y, rw, rh);
    rCtx.fillStyle = '#999999';
    rCtx.fillRect(x, y, rw, rh);
  };

  fillPaintedRect(22, 14, w - 44, 6);
  fillPaintedRect(22, h - 20, w - 44, 6);

  for (let i = 0; i < 8; i++) {
    const y = 30 + i * 25;
    fillPaintedRect(34, y, 68, 13);
    fillPaintedRect(w - 102, y, 68, 13);
  }

  const drawNumber = (text: string, cx: number, rot: number) => {
    for (const [targetCtx, fill] of [
      [ctx, '#f8fafc'],
      [rCtx, '#999999'],
    ] as const) {
      targetCtx.save();
      targetCtx.fillStyle = fill;
      targetCtx.font = '700 68px "Plus Jakarta Sans", Arial, sans-serif';
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.translate(cx, h / 2);
      targetCtx.rotate(rot);
      targetCtx.fillText(text, 0, 0);
      targetCtx.restore();
    }
  };
  drawNumber(numWest, 168, Math.PI / 2);
  drawNumber(numEast, w - 168, -Math.PI / 2);

  fillPaintedRect(340, 44, 92, 22);
  fillPaintedRect(340, h - 66, 92, 22);
  fillPaintedRect(w - 432, 44, 92, 22);
  fillPaintedRect(w - 432, h - 66, 92, 22);

  for (let b = 0; b < 2; b++) {
    const bx = 250 + b * 195;
    fillPaintedRect(bx, 66, 44, 9);
    fillPaintedRect(bx, h - 75, 44, 9);
    const bxE = w - 294 - b * 195;
    fillPaintedRect(bxE, 66, 44, 9);
    fillPaintedRect(bxE, h - 75, 44, 9);
  }

  for (let x = 235; x < w - 235; x += 72) {
    fillPaintedRect(x, h / 2 - 4, 42, 8);
  }

  return {
    map: configureColorTexture(new THREE.CanvasTexture(colorCanvas), maxAnisotropy),
    roughnessMap: configureDataTexture(new THREE.CanvasTexture(roughCanvas), maxAnisotropy),
  };
}

/**
 * Generates a transparent yellow taxiway centerline ribbon texture so the underlying
 * satellite pavement texture remains visible while displaying crisp 3D yellow lines.
 */
export function createTaxiwayCenterlineTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(20, 22, 26, 0.72)';
  ctx.fillRect(0, h / 2 - 8, w, 16);
  ctx.fillStyle = '#f5b82e';
  ctx.fillRect(0, h / 2 - 4.5, w, 9);

  const tex = configureColorTexture(new THREE.CanvasTexture(canvas), maxAnisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates an airline-specific cylindrical fuselage livery texture matching the 2D reference sheet.
 * Circumference u=[0..1]: 0/1 = +Z Starboard, 0.25 = -Y Belly, 0.5 = -Z Port, 0.75 = +Y Crown.
 * Vertical v=[1..0] (canvas y=[0..512]): y=0 is Nose (+X), y=512 is Tail (-X).
 */
export function createAirlineFuselageTexture(
  airline: AirlineCode,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const baseWhite = airline === 'AIC' ? '#fdf6e9' : '#fbfdff';
  ctx.fillStyle = baseWhite;
  ctx.fillRect(0, 0, w, h);

  // Belly color zones: centered at x=256 (0.25), extending up sides toward x=80..432
  // Also subtle wrap near x=0/1024 is not needed because belly is x=256, crown is x=768!
  // Let's double check:
  // u = 0.0 -> +Z (Starboard midline)
  // u = 0.25 -> -Y (Belly bottom)
  // u = 0.50 -> -Z (Port midline)
  // u = 0.75 -> +Y (Crown top)
  // So Starboard lower half is [0..256], Port lower half is [256..512].
  // Starboard upper half is [768..1024], Port upper half is [512..768].

  const drawSideWindows = (xPos: number) => {
    ctx.fillStyle = '#1e293b';
    for (let y = 115; y < 395; y += 13) {
      if (y > 238 && y < 258) continue;
      ctx.beginPath();
      ctx.roundRect(xPos - 4, y, 8, 7, 2);
      ctx.fill();
    }
  };

  if (airline === 'IGO') {
    // IndiGo: Royal indigo lower belly + curved sweep up toward tail + cyan & indigo wordmark
    ctx.fillStyle = '#1a3280';
    ctx.fillRect(20, 0, 472, h);
    // Curved upward sweep on tail section (y > 370)
    ctx.beginPath();
    ctx.moveTo(0, 385);
    ctx.lineTo(0, h);
    ctx.lineTo(150, h);
    ctx.quadraticCurveTo(85, 425, 0, 385);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(512, 385);
    ctx.lineTo(512, h);
    ctx.lineTo(362, h);
    ctx.quadraticCurveTo(427, 425, 512, 385);
    ctx.fill();

    ctx.fillRect(960, 0, 64, h);
    ctx.fillRect(492, 0, 40, h);

    // Light cyan accent ribbon along waistline
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(20, 75, 10, 340);
    ctx.fillRect(482, 75, 10, 340);

    drawSideWindows(952);
    drawSideWindows(572);

    // Bold "IndiGo" wordmark on forward upper fuselage
    ctx.save();
    ctx.translate(908, 175);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#1a3280';
    ctx.font = '700 32px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IndiGo', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(616, 175);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#1a3280';
    ctx.font = '700 32px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IndiGo', 0, 0);
    ctx.restore();
  } else if (airline === 'AIC') {
    // Air India: Crimson red belly & sweeping tail flare + golden trim + AIR INDIA title
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(40, 0, 432, h);

    // Red tail sweep up toward crown
    ctx.fillRect(0, 375, 95, 137);
    ctx.fillRect(417, 375, 95, 137);
    ctx.fillRect(935, 375, 89, 137);
    ctx.fillRect(512, 375, 89, 137);

    // Gold Konark trim line
    ctx.fillStyle = '#eab308';
    ctx.fillRect(36, 65, 6, 360);
    ctx.fillRect(470, 65, 6, 360);

    drawSideWindows(954);
    drawSideWindows(570);

    ctx.save();
    ctx.translate(904, 170);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#b91c1c';
    ctx.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AIR INDIA', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(620, 170);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#b91c1c';
    ctx.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AIR INDIA', 0, 0);
    ctx.restore();
  } else if (airline === 'BDA') {
    // Blue Dart B757-200F: Crisp white upper hull, cobalt blue lower belly, sharp gold cheatline, BLUE DART text
    ctx.fillStyle = '#184491';
    ctx.fillRect(8, 0, 496, h);
    ctx.fillRect(975, 0, 49, h);
    ctx.fillRect(512, 0, 49, h);

    // Golden-yellow cheatline separating white and blue
    ctx.fillStyle = '#eab308';
    ctx.fillRect(965, 45, 12, 435);
    ctx.fillRect(559, 45, 12, 435);

    ctx.save();
    ctx.translate(914, 175);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#184491';
    ctx.font = '800 27px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BLUE DART', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(610, 175);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#184491';
    ctx.font = '800 27px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BLUE DART', 0, 0);
    ctx.restore();
  } else if (airline === 'UAE') {
    // Emirates B777: Crisp white fuselage, metallic gold "Emirates" script, subtle red tail-root accent
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(85, 0, 342, h);

    // Red Emirates belly flare at rear
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(140, 395, 232, 117);

    drawSideWindows(962);
    drawSideWindows(562);

    ctx.save();
    ctx.translate(906, 175);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#b45309';
    ctx.font = '700 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Emirates', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(618, 175);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#b45309';
    ctx.font = '700 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Emirates', 0, 0);
    ctx.restore();
  } else {
    // Alliance Air ATR 72-600: White hull with royal blue & gold rear sweep
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(90, 0, 332, h);

    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 385, 115, 127);
    ctx.fillRect(397, 385, 115, 127);
    ctx.fillRect(925, 385, 99, 127);
    ctx.fillRect(512, 385, 99, 127);

    ctx.fillStyle = '#eab308';
    ctx.fillRect(915, 370, 10, 142);
    ctx.fillRect(611, 370, 10, 142);

    drawSideWindows(960);
    drawSideWindows(564);
  }

  return configureColorTexture(new THREE.CanvasTexture(canvas), maxAnisotropy);
}

/**
 * Generates tail fin livery CanvasTexture matching the 2D reference sheet.
 */
export function createAirlineTailTexture(
  airline: AirlineCode,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  if (airline === 'IGO') {
    ctx.fillStyle = '#1a3280';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, s);
    ctx.quadraticCurveTo(s * 0.45, s * 0.45, s * 0.85, 0);
    ctx.lineTo(s, 0);
    ctx.lineTo(s * 0.35, s);
    ctx.closePath();
    ctx.fill();
  } else if (airline === 'AIC') {
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, s, s);
    // Golden Konark sunburst rays
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 8;
    const cx = s * 0.55;
    const cy = s * 0.55;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 7) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140);
      ctx.stroke();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fill();
  } else if (airline === 'BDA') {
    ctx.fillStyle = '#184491';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, s - 28, s, 28);
  } else if (airline === 'UAE') {
    // Flowing UAE Flag motif
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#15803d'; // green top
    ctx.fillRect(0, 0, s, s * 0.34);
    ctx.fillStyle = '#111827'; // black bottom
    ctx.fillRect(0, s * 0.66, s, s * 0.34);
    ctx.fillStyle = '#dc2626'; // red leading stripe
    ctx.fillRect(s * 0.65, 0, s * 0.35, s);
  } else {
    // Alliance Air blue & gold tail
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.moveTo(0, s);
    ctx.lineTo(s, s * 0.2);
    ctx.lineTo(s, s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(s * 0.45, s * 0.45, 36, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureColorTexture(new THREE.CanvasTexture(canvas), maxAnisotropy);
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(14, 20, 30, 0.45)');
  grad.addColorStop(0.55, 'rgba(14, 20, 30, 0.18)');
  grad.addColorStop(1, 'rgba(14, 20, 30, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createMistCloudTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(3301);

  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 28; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * 115;
    const px = size / 2 + Math.cos(angle) * dist;
    const py = size / 2 + Math.sin(angle) * dist * 0.72;
    const rad = 75 + rand() * 85;
    const grad = ctx.createRadialGradient(px, py, 6, px, py, rad);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    grad.addColorStop(0.5, 'rgba(244, 248, 255, 0.09)');
    grad.addColorStop(1, 'rgba(240, 246, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPlinthSideTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#536e42';
  ctx.fillRect(0, 0, canvas.width, 16);
  ctx.fillStyle = '#9e7454';
  ctx.fillRect(0, 16, canvas.width, 46);
  ctx.fillStyle = '#6e5745';
  ctx.fillRect(0, 62, canvas.width, 66);

  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, 18 + i * 2.6, canvas.width, 1.5);
  }

  const tex = configureColorTexture(new THREE.CanvasTexture(canvas), maxAnisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(Math.round(ISLAND_WIDTH / 28), 1);
  return tex;
}
