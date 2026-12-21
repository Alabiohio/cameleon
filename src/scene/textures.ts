import * as THREE from 'three';

// Deterministic hash for repeatable organic patterns
function hash2(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

export interface ChameleonTextureSet {
  scaleNormalMap: THREE.DataTexture;
  scaleRoughnessMap: THREE.DataTexture;
  scaleMaskMap: THREE.DataTexture;
  irisMap: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  leafAlbedo: THREE.CanvasTexture;
  leafBump: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates tileable Voronoi beaded reptile scales (normal + roughness + height/mask).
 * Scale bead tops are glossy and convex; skin interstitial grooves are matte and darker.
 */
function generateScaleMaps(size = 512, cells = 28): {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  maskMap: THREE.DataTexture;
} {
  // Precompute jittered Voronoi cell centers on a toroidal grid for seamless tiling
  const fx = new Float32Array(cells * cells);
  const fy = new Float32Array(cells * cells);
  const cellTint = new Float32Array(cells * cells);

  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const idx = cy * cells + cx;
      fx[idx] = cx + 0.16 + hash2(cx * 3.1, cy * 5.7) * 0.68;
      fy[idx] = cy + 0.16 + hash2(cx * 7.3, cy * 2.9) * 0.68;
      cellTint[idx] = hash2(cx * 11.4, cy * 13.7);
    }
  }

  const height = new Float32Array(size * size);
  const roughnessData = new Uint8Array(size * size * 4);
  const maskData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const py = (y / size) * cells;
    const baseCy = Math.floor(py);

    for (let x = 0; x < size; x++) {
      const px = (x / size) * cells;
      const baseCx = Math.floor(px);

      let d1 = 999.0;
      let d2 = 999.0;
      let closestTint = 0.5;

      // Search 3x3 neighborhood with toroidal wrap
      for (let oy = -1; oy <= 1; oy++) {
        const ny = (baseCy + oy + cells) % cells;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (baseCx + ox + cells) % cells;
          const idx = ny * cells + nx;

          let dx = fx[idx] - px;
          let dy = fy[idx] - py;
          if (dx > cells * 0.5) dx -= cells;
          if (dx < -cells * 0.5) dx += cells;
          if (dy > cells * 0.5) dy -= cells;
          if (dy < -cells * 0.5) dy += cells;

          // Slightly anisotropic oval reptile scale
          const dist = Math.sqrt(dx * dx * 1.15 + dy * dy * 0.92);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            closestTint = cellTint[idx];
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      const edge = d2 - d1;
      // Convex dome profile per scale
      const dome = Math.max(0, Math.min(1, edge / 0.34));
      const smoothDome = dome * dome * (3 - 2 * dome);
      const beadCenter = Math.max(0, 1 - d1 * 1.35);
      const h = Math.min(1, smoothDome * 0.72 + beadCenter * beadCenter * 0.38);

      const pIdx = y * size + x;
      height[pIdx] = h;

      // Roughness: smooth glossy dome tops (~0.24), matte skin valleys (~0.84)
      const rVal = Math.round((0.84 - h * 0.58 + (closestTint - 0.5) * 0.08) * 255);
      const outIdx = pIdx * 4;
      roughnessData[outIdx] = rVal;
      roughnessData[outIdx + 1] = rVal;
      roughnessData[outIdx + 2] = rVal;
      roughnessData[outIdx + 3] = 255;

      // Mask texture: R = dome height, G = groove mask (1 in cracks), B = per-scale brightness variation
      const groove = Math.max(0, Math.min(1, 1 - smoothDome * 1.18));
      maskData[outIdx] = Math.round(h * 255);
      maskData[outIdx + 1] = Math.round(groove * 255);
      maskData[outIdx + 2] = Math.round((0.76 + closestTint * 0.44) * 255 * 0.8);
      maskData[outIdx + 3] = 255;
    }
  }

  // Sobel normal map derivation from heightfield
  const normalData = new Uint8Array(size * size * 4);
  const strength = 5.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const outIdx = (y * size + x) * 4;
      normalData[outIdx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      normalData[outIdx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      normalData[outIdx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      normalData[outIdx + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(3, 2);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 2);
  roughnessMap.needsUpdate = true;

  const maskMap = new THREE.DataTexture(maskData, size, size, THREE.RGBAFormat);
  maskMap.wrapS = maskMap.wrapT = THREE.RepeatWrapping;
  maskMap.repeat.set(3, 2);
  maskMap.needsUpdate = true;

  return { normalMap, roughnessMap, maskMap };
}

function generateIrisTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#0e110c';
  ctx.fillRect(0, 0, size, size);

  // Outer warm golden-amber sclera/iris ring
  const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.48);
  grad.addColorStop(0.0, '#070806');
  grad.addColorStop(0.18, '#0c0d09');
  grad.addColorStop(0.24, '#f0a824');
  grad.addColorStop(0.45, '#c77114');
  grad.addColorStop(0.72, '#69400f');
  grad.addColorStop(1.0, '#18241b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Radial organic golden iris fibers
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const jitter = (hash2(i, 3.3) - 0.5) * 0.03;
    const r0 = size * (0.19 + hash2(i, 7.1) * 0.04);
    const r1 = size * (0.34 + hash2(i, 11.9) * 0.12);
    ctx.strokeStyle =
      i % 3 === 0 ? 'rgba(255, 224, 128, 0.32)' : 'rgba(92, 42, 6, 0.42)';
    ctx.lineWidth = 1.2 + hash2(i, 2.2) * 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a + jitter) * r0, cy + Math.sin(a + jitter) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Crisp glossy pupil core
  ctx.fillStyle = '#030404';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.18, 0, Math.PI * 2);
  ctx.fill();

  // Warm rim ring around pupil
  ctx.strokeStyle = '#ffcf5c';
  ctx.lineWidth = 5;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.186, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function generateBarkTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const cAlbedo = document.createElement('canvas');
  cAlbedo.width = w;
  cAlbedo.height = h;
  const aCtx = cAlbedo.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = w;
  cBump.height = h;
  const bCtx = cBump.getContext('2d')!;

  aCtx.fillStyle = '#382c22';
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, w, h);

  // Longitudinal bark ridges
  for (let i = 0; i < 240; i++) {
    const x = hash2(i, 1.1) * w;
    const width = 4 + hash2(i, 2.3) * 18;
    const dark = hash2(i, 3.7);
    const shade = Math.round(30 + dark * 36);
    aCtx.fillStyle = `rgba(${shade + 18}, ${shade + 8}, ${shade - 4}, 0.55)`;
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 32) {
      const wave = Math.sin(y * 0.025 + i) * 7;
      aCtx.lineTo(x + wave + width * 0.5, y);
    }
    for (let y = h; y >= 0; y -= 32) {
      const wave = Math.sin(y * 0.025 + i) * 7;
      aCtx.lineTo(x + wave - width * 0.5, y);
    }
    aCtx.closePath();
    aCtx.fill();

    const bShade = Math.round(50 + dark * 165);
    bCtx.fillStyle = `rgba(${bShade}, ${bShade}, ${bShade}, 0.45)`;
    bCtx.fillRect(x - width * 0.35, 0, width * 0.7, h);
  }

  // Mossy lichen patches along branch
  for (let i = 0; i < 65; i++) {
    const x = hash2(i, 8.2) * w;
    const y = hash2(i, 9.4) * h;
    const r = 8 + hash2(i, 4.9) * 32;
    const g = aCtx.createRadialGradient(x, y, 0, x, y, r);
    const mossType = hash2(i, 12.1);
    if (mossType > 0.35) {
      g.addColorStop(0, 'rgba(64, 94, 48, 0.58)');
      g.addColorStop(0.65, 'rgba(46, 68, 36, 0.25)');
    } else {
      g.addColorStop(0, 'rgba(116, 128, 96, 0.35)');
      g.addColorStop(0.65, 'rgba(84, 92, 68, 0.12)');
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
  }

  const albedo = new THREE.CanvasTexture(cAlbedo);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(6, 2);

  const bump = new THREE.CanvasTexture(cBump);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(6, 2);

  return { albedo, bump };
}

function generateLeafTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const cA = document.createElement('canvas');
  cA.width = size;
  cA.height = size;
  const ctxA = cA.getContext('2d')!;

  const cB = document.createElement('canvas');
  cB.width = size;
  cB.height = size;
  const ctxB = cB.getContext('2d')!;

  const grad = ctxA.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#1f4a2a');
  grad.addColorStop(0.5, '#2b6137');
  grad.addColorStop(1, '#193b22');
  ctxA.fillStyle = grad;
  ctxA.fillRect(0, 0, size, size);

  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, size, size);

  // Midrib vein
  ctxA.strokeStyle = '#3f7848';
  ctxA.lineWidth = 4;
  ctxA.beginPath();
  ctxA.moveTo(size / 2, 0);
  ctxA.lineTo(size / 2, size);
  ctxA.stroke();

  ctxB.strokeStyle = '#d8d8d8';
  ctxB.lineWidth = 4;
  ctxB.beginPath();
  ctxB.moveTo(size / 2, 0);
  ctxB.lineTo(size / 2, size);
  ctxB.stroke();

  // Lateral veins
  for (let i = 1; i <= 9; i++) {
    const y = (i / 10) * size;
    ctxA.strokeStyle = 'rgba(68, 128, 76, 0.52)';
    ctxA.lineWidth = 2;
    ctxA.beginPath();
    ctxA.moveTo(size / 2, y);
    ctxA.quadraticCurveTo(size * 0.28, y - 10, 8, y - 28);
    ctxA.moveTo(size / 2, y);
    ctxA.quadraticCurveTo(size * 0.72, y - 10, size - 8, y - 28);
    ctxA.stroke();

    ctxB.strokeStyle = 'rgba(205, 205, 205, 0.65)';
    ctxB.lineWidth = 2;
    ctxB.beginPath();
    ctxB.moveTo(size / 2, y);
    ctxB.quadraticCurveTo(size * 0.28, y - 10, 8, y - 28);
    ctxB.moveTo(size / 2, y);
    ctxB.quadraticCurveTo(size * 0.72, y - 10, size - 8, y - 28);
    ctxB.stroke();
  }

  const albedo = new THREE.CanvasTexture(cA);
  albedo.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(cB);
  return { albedo, bump };
}

function generateDustSprite(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 245, 210, 0.95)');
  g.addColorStop(0.35, 'rgba(235, 242, 215, 0.42)');
  g.addColorStop(1, 'rgba(235, 242, 215, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createChameleonTextures(maxAnisotropy = 4): ChameleonTextureSet {
  const { normalMap, roughnessMap, maskMap } = generateScaleMaps(512, 26);
  const irisMap = generateIrisTexture();
  const bark = generateBarkTextures();
  const leaf = generateLeafTextures();
  const dustSprite = generateDustSprite();

  [normalMap, roughnessMap, maskMap, irisMap, bark.albedo, bark.bump, leaf.albedo, leaf.bump].forEach(
    (tex) => {
      tex.anisotropy = Math.min(8, maxAnisotropy);
    }
  );

  return {
    scaleNormalMap: normalMap,
    scaleRoughnessMap: roughnessMap,
    scaleMaskMap: maskMap,
    irisMap,
    barkAlbedo: bark.albedo,
    barkBump: bark.bump,
    leafAlbedo: leaf.albedo,
    leafBump: leaf.bump,
    dustSprite,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
      maskMap.dispose();
      irisMap.dispose();
      bark.albedo.dispose();
      bark.bump.dispose();
      leaf.albedo.dispose();
      leaf.bump.dispose();
      dustSprite.dispose();
    },
  };
}
