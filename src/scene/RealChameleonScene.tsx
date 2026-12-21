import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CHAMELEON_PALETTES } from './palette';
import type { ChameleonSharedState, InteractionEvent } from './types';

export const REAL_CHAMELEON_IMAGE_URL =
  '/assets/aistudio/24097150384_056e4fe7c8_b_67f11768.jpg';

const MAX_RIPPLES = 4;

// Exact normalized anatomical landmarks on the 1024x1024 real photograph (Three.js UV space: u left->right, v bottom->top)
const LANDMARKS = {
  eyeCenter: new THREE.Vector2(0.818, 0.498),
  eyeRadius: 0.068,
  neckPivot: new THREE.Vector2(0.66, 0.56),
  tailCenter: new THREE.Vector2(0.228, 0.272),
  tailRadius: 0.225,
  bodyCenter: new THREE.Vector2(0.415, 0.65),
  headRegion: new THREE.Vector2(0.79, 0.50),
  frontLeg: new THREE.Vector2(0.54, 0.48),
  backLeg: new THREE.Vector2(0.27, 0.55),
};

// Exact YIQ hue rotation turns from native emerald green (0 = green, 1 = turquoise, 2 = orange, 3 = yellow, 4 = blue)
const PALETTE_HUE_SHIFTS = [0.0, -0.11, 0.30, 0.20, -0.27];
const PALETTE_SAT_BOOST = [1.06, 1.24, 1.38, 1.26, 1.32];

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

// Scroll-driven cinematic camera keyframes targeting landmarks on the real chameleon (plane spans 5x5 world units at z=0)
const CAM_KEYFRAMES = [
  // 0.00 Canopy — Iconic full hero frame showing entire chameleon + coiled spiral tail
  { t: 0.0, pos: [0.0, 0.02, 6.25], look: [0.0, 0.02, 0.0] },
  // 0.25 Chromatics — Glides close onto the emerald-to-turquoise beaded flank & lateral blotches
  { t: 0.25, pos: [-0.28, 0.58, 4.15], look: [-0.35, 0.52, 0.0] },
  // 0.50 Optics — Intimate macro view into the real orange-gold turret eye, casque & snout
  { t: 0.5, pos: [1.32, 0.18, 3.05], look: [1.45, 0.04, 0.0] },
  // 0.75 Gait — Low dynamic perspective emphasizing limbs gripping the dark twig
  { t: 0.75, pos: [0.15, -0.45, 4.35], look: [0.05, 0.08, 0.0] },
  // 1.00 Coil — Sweeping macro portrait framing the 2.5-turn Fibonacci spiral tail
  { t: 1.0, pos: [-1.18, -0.92, 3.35], look: [-1.32, -1.05, 0.0] },
];

const _camPosTarget = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _camLookCurrent = new THREE.Vector3(0, 0.02, 0);
const _tmpColor = new THREE.Color();

function sampleCameraPose(
  progress: number,
  aspect: number,
  outPos: THREE.Vector3,
  outLook: THREE.Vector3
) {
  const clamped = THREE.MathUtils.clamp(progress, 0, 1);
  let i = 0;
  while (i < CAM_KEYFRAMES.length - 2 && clamped > CAM_KEYFRAMES[i + 1].t) i++;
  const a = CAM_KEYFRAMES[i];
  const b = CAM_KEYFRAMES[i + 1];
  const localT = THREE.MathUtils.smoothstep(
    (clamped - a.t) / Math.max(0.0001, b.t - a.t),
    0,
    1
  );

  // Pull camera slightly back on portrait phones so full real chameleon & tail stay framed cleanly
  const mobileZoom = aspect < 0.95 ? Math.min(1.65, 1.06 / Math.max(0.55, aspect)) : 1.0;

  outPos.set(
    THREE.MathUtils.lerp(a.pos[0], b.pos[0], localT),
    THREE.MathUtils.lerp(a.pos[1], b.pos[1], localT),
    THREE.MathUtils.lerp(a.pos[2], b.pos[2], localT) * mobileZoom
  );
  outLook.set(
    THREE.MathUtils.lerp(a.look[0], b.look[0], localT),
    THREE.MathUtils.lerp(a.look[1], b.look[1], localT),
    THREE.MathUtils.lerp(a.look[2], b.look[2], localT)
  );
}

// Compute interpolated hue shift & saturation boost from 0..1 scroll progress
function sampleHueAndSat(t: number): { hue: number; sat: number; paletteIndex: number } {
  const clamped = THREE.MathUtils.clamp(t, 0, 1);
  const count = PALETTE_HUE_SHIFTS.length;
  const scaled = clamped * (count - 1);
  const idxA = Math.floor(scaled);
  const idxB = Math.min(count - 1, idxA + 1);
  const f = THREE.MathUtils.smoothstep(scaled - idxA, 0, 1);

  return {
    hue: THREE.MathUtils.lerp(PALETTE_HUE_SHIFTS[idxA], PALETTE_HUE_SHIFTS[idxB], f),
    sat: THREE.MathUtils.lerp(PALETTE_SAT_BOOST[idxA], PALETTE_SAT_BOOST[idxB], f),
    paletteIndex: f < 0.5 ? idxA : idxB,
  };
}

// Subtle floating 3D dust motes catching rainforest light
function createPollenGeometry(count = 75): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const s = i * 17.31;
    positions[i * 3] = (Math.sin(s * 1.4) * 0.5 + 0.5) * 8.5 - 4.25;
    positions[i * 3 + 1] = (Math.sin(s * 2.9) * 0.5 + 0.5) * 5.8 - 2.9;
    positions[i * 3 + 2] = 0.65 + (Math.sin(s * 3.7) * 0.5 + 0.5) * 1.8;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return g;
}

function createSoftSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 245, 200, 0.9)');
  g.addColorStop(0.4, 'rgba(180, 240, 210, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const VERTEX_SHADER = /* glsl */ `
  uniform sampler2D uPhoto;
  uniform float uTime;
  uniform float uScroll;
  uniform float uBreath;
  uniform float uInflate;
  uniform float uHeadYaw;
  uniform float uHeadPitch;
  uniform float uTailCoil;
  uniform float uGaitPhase;
  uniform float uCrouch;

  varying vec2 vUv;
  varying float vDepth;
  varying float vSkinMask;
  varying vec3 vWorldPos;
  varying vec3 vNormalView;

  // Approximate 3D volumetric depth map matching the exact real chameleon photograph landmarks
  float chameleonDepth(vec2 uv) {
    // Torso arch (rounded lateral body volume)
    vec2 bodyP = (uv - vec2(0.415, 0.645)) / vec2(0.285, 0.215);
    float bodyDist = length(bodyP);
    float bodyD = smoothstep(1.18, 0.15, bodyDist) * 0.56;

    // Dorsal arch crest ridge
    float dorsalArch = exp(-pow((uv.y - (0.76 - pow((uv.x - 0.39) * 2.1, 2.0))) * 14.0, 2.0))
                     * smoothstep(0.14, 0.24, uv.x) * smoothstep(0.69, 0.58, uv.x);
    bodyD += dorsalArch * 0.14;

    // Head & Casque volume
    vec2 headP = (uv - vec2(0.765, 0.505)) / vec2(0.185, 0.17);
    float headD = smoothstep(1.15, 0.12, length(headP)) * 0.64;

    // Protruding conical turret eye dome!
    float eyeDist = distance(uv, vec2(0.818, 0.498));
    float eyeD = smoothstep(0.088, 0.0, eyeDist) * 0.28;

    // Muscular front elbow protruding toward viewer
    vec2 frontLegP = (uv - vec2(0.535, 0.48)) / vec2(0.11, 0.12);
    float frontLegD = smoothstep(1.05, 0.05, length(frontLegP)) * 0.26;

    // Muscular rear leg knee protruding toward viewer
    vec2 backLegP = (uv - vec2(0.26, 0.54)) / vec2(0.115, 0.13);
    float backLegD = smoothstep(1.05, 0.05, length(backLegP)) * 0.22;

    // Coiled Fibonacci spiral tail (gentle 3D tube rounding)
    vec2 tailP = (uv - vec2(0.228, 0.272));
    float tailR = length(tailP);
    float tailRing = exp(-pow((tailR - 0.13) * 14.0, 2.0)) * 0.32
                   + exp(-pow((tailR - 0.062) * 18.0, 2.0)) * 0.24
                   + smoothstep(0.05, 0.0, tailR) * 0.16;
    float tailBase = exp(-pow(length((uv - vec2(0.12, 0.45)) / vec2(0.09, 0.17)), 2.0)) * 0.34;
    float tailD = max(tailRing * smoothstep(0.26, 0.14, tailR), tailBase);

    // Subtle branch ridge depth
    float branchLine = 0.77 - uv.x * 0.62 - pow(max(0.0, uv.x - 0.55), 2.0) * 0.85;
    float branchD = exp(-pow((uv.y - branchLine) * 26.0, 2.0)) * 0.18;

    return max(max(max(bodyD, headD + eyeD), max(frontLegD, backLegD)), max(tailD, branchD));
  }

  void main() {
    vUv = uv;
    vec3 pos = position;

    // Macro 3D depth relief from anatomical map
    float depth = chameleonDepth(uv);

    // Fine per-scale micro-relief sampled directly from real photograph brightness!
    vec3 sampleCol = texture2D(uPhoto, uv).rgb;
    float luma = dot(sampleCol, vec3(0.299, 0.587, 0.114));
    float microBump = (luma - 0.22) * 0.075 * smoothstep(0.12, 0.45, depth);

    // Breathing + dramatic defensive body inflation on torso flanks
    vec2 bP = (uv - vec2(0.415, 0.645)) / vec2(0.25, 0.18);
    float bodyInflateMask = smoothstep(1.08, 0.12, length(bP));
    float puffZ = (uBreath * 0.045 + uInflate * 0.34) * bodyInflateMask;

    // Head subtle 3D parallax turn & nod around the neck pivot
    vec2 neckDelta = uv - vec2(0.66, 0.56);
    float headMask = smoothstep(0.60, 0.73, uv.x) * smoothstep(0.22, 0.42, uv.y) * smoothstep(0.82, 0.66, uv.y);
    float headZ = (neckDelta.x * uHeadYaw * 0.62 + neckDelta.y * uHeadPitch * 0.24) * headMask;

    // Tail subtle 3D twist curl
    float tailDist = distance(uv, vec2(0.228, 0.272));
    float tailMask = smoothstep(0.25, 0.08, tailDist);
    float tailZ = sin(tailDist * 22.0 + uTailCoil * 2.0) * 0.03 * tailMask;

    // Subtle crawling leg rocking depth shift tied to scroll
    float legWave = sin(uGaitPhase) * 0.045;
    float frontLegMask = smoothstep(0.14, 0.03, distance(uv, vec2(0.535, 0.48)));
    float backLegMask = smoothstep(0.14, 0.03, distance(uv, vec2(0.26, 0.54)));
    float gaitZ = (frontLegMask - backLegMask) * legWave;

    // Tap crouch compression
    float crouchDrop = uCrouch * 0.09 * smoothstep(0.14, 0.45, depth);

    pos.z += depth + microBump + puffZ + headZ + tailZ + gaitZ;
    pos.y -= crouchDrop;

    vDepth = depth + puffZ;
    // Skin mask estimate passed to fragment shader
    vSkinMask = smoothstep(0.12, 0.36, depth);

    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    vNormalView = normalize(normalMatrix * normal);

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uPhoto;
  uniform float uTime;
  uniform float uBreath;
  uniform float uInflate;
  uniform float uHueShift;
  uniform float uSatBoost;
  uniform vec2 uEyeOffset;
  uniform float uEyeDilation;
  uniform float uHeadYaw;
  uniform float uHeadPitch;
  uniform float uTailCoil;
  uniform float uGaitPhase;
  uniform float uCrouch;
  uniform vec2 uHoverUv;
  uniform float uHoverStrength;
  uniform float uHoverHue;
  uniform vec2 uRippleUvs[${MAX_RIPPLES}];
  uniform float uRippleTimes[${MAX_RIPPLES}];
  uniform float uRippleHues[${MAX_RIPPLES}];
  uniform float uRippleStrengths[${MAX_RIPPLES}];
  uniform vec2 uLightDir;

  varying vec2 vUv;
  varying float vDepth;
  varying float vSkinMask;
  varying vec3 vWorldPos;

  // Compact RGB <-> YIQ hue rotation (preserves natural photorealistic luminance & micro-contrast!)
  vec3 rotateHue(vec3 col, float angleRad) {
    const mat3 rgb2yiq = mat3(
      0.299,  0.596,  0.211,
      0.587, -0.274, -0.523,
      0.114, -0.322,  0.312
    );
    const mat3 yiq2rgb = mat3(
      1.0,  1.0,    1.0,
      0.956, -0.272, -1.106,
      0.621, -0.647,  1.703
    );
    vec3 yiq = rgb2yiq * col;
    float c = cos(angleRad);
    float s = sin(angleRad);
    yiq.yz = mat2(c, -s, s, c) * yiq.yz;
    return clamp(yiq2rgb * yiq, 0.0, 1.0);
  }

  // Organic 2D hash & value noise for living biological pigment wave edges
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 uv = vUv;

    // ------------------------------------------------------------------
    // 1. REAL BIOMECHANICAL UV DEFORMATIONS (Eye, Head, Tail, Breathing, Gait)
    // ------------------------------------------------------------------

    // A) Prehensile spiral tail curling/uncurling around exact coil center (0.228, 0.272)
    vec2 tailCenter = vec2(0.228, 0.272);
    vec2 tDelta = uv - tailCenter;
    float tDist = length(tDelta);
    float tMask = smoothstep(0.245, 0.055, tDist);
    float swirlAngle = uTailCoil * tMask * (1.25 - tDist * 2.8);
    float tc = cos(swirlAngle);
    float ts = sin(swirlAngle);
    uv = tailCenter + mat2(tc, -ts, ts, tc) * tDelta;

    // B) Head & Casque articulated turn/tilt around neck pivot (0.66, 0.56)
    vec2 neckPivot = vec2(0.66, 0.56);
    float headMask = smoothstep(0.58, 0.72, uv.x) * smoothstep(0.22, 0.44, uv.y) * smoothstep(0.84, 0.64, uv.y);
    vec2 hDelta = uv - neckPivot;
    float hAngle = (uHeadPitch * 0.22 + uHeadYaw * 0.06) * headMask;
    float hc = cos(hAngle);
    float hs = sin(hAngle);
    // Slight horizontal foreshortening when turning head left/right
    vec2 hRot = mat2(hc, -hs, hs, hc) * hDelta;
    hRot.x /= (1.0 - abs(uHeadYaw) * 0.14 * headMask);
    uv = neckPivot + hRot - vec2(uHeadYaw * 0.018 * headMask, uHeadPitch * 0.015 * headMask);

    // C) Ribcage breathing & dramatic defensive inflation puff expansion!
    vec2 bodyCenter = vec2(0.415, 0.645);
    vec2 bVec = uv - bodyCenter;
    float bDist = length(bVec / vec2(0.25, 0.18));
    float bMask = smoothstep(1.08, 0.15, bDist);
    float puffFactor = 1.0 - (uBreath * 0.022 + uInflate * 0.165) * bMask;
    uv = bodyCenter + bVec * puffFactor;

    // D) Subtle crawling leg rock tied directly to scroll gait phase
    float frontLegMask = smoothstep(0.14, 0.03, distance(uv, vec2(0.535, 0.48)));
    float backLegMask = smoothstep(0.14, 0.03, distance(uv, vec2(0.26, 0.54)));
    float stride = sin(uGaitPhase);
    float liftF = max(0.0, cos(uGaitPhase));
    float liftB = max(0.0, -cos(uGaitPhase));
    uv -= vec2(stride * 0.014, liftF * 0.012) * frontLegMask;
    uv -= vec2(-stride * 0.014, liftB * 0.012) * backLegMask;

    // E) Independent real orange-gold turret eye tracking!
    // Exact photo eye center (0.818, 0.498), radius ~0.068
    vec2 eyeCenter = vec2(0.818, 0.498);
    vec2 eDelta = uv - eyeCenter;
    float eDist = length(eDelta);
    float innerIrisMask = smoothstep(0.056, 0.016, eDist);
    float socketMask = smoothstep(0.072, 0.048, eDist);
    // Swivel the real eye iris & pupil cleanly inside its socket!
    uv -= uEyeOffset * 0.024 * innerIrisMask;
    // Slight pupil dilation when tapped or defensively alert
    uv = eyeCenter + (uv - eyeCenter) * (1.0 - uEyeDilation * 0.18 * innerIrisMask);

    vec2 clampedUv = clamp(uv, 0.002, 0.998);
    vec3 photoCol = texture2D(uPhoto, clampedUv).rgb;

    // ------------------------------------------------------------------
    // 2. INTELLIGENT REAL CHAMELEON SKIN MASK
    // Isolates real emerald/teal/dark-green scales while preserving the
    // dark rainforest bokeh, warm brown twig, yellow cheek stripe,
    // peach snout tip, and striped orange-gold eye!
    // ------------------------------------------------------------------
    float luma = dot(photoCol, vec3(0.299, 0.587, 0.114));
    float maxC = max(photoCol.r, max(photoCol.g, photoCol.b));
    float minC = min(photoCol.r, min(photoCol.g, photoCol.b));
    float sat = (maxC - minC) / (maxC + 0.001);

    // Chameleon silhouette region mask so background bokeh leaves NEVER shift color!
    float bodyGeo = smoothstep(1.12, 0.72, length((clampedUv - vec2(0.415, 0.645)) / vec2(0.30, 0.22)));
    float headGeo = smoothstep(1.12, 0.72, length((clampedUv - vec2(0.755, 0.515)) / vec2(0.19, 0.175)));
    float legFGeo = smoothstep(1.08, 0.68, length((clampedUv - vec2(0.535, 0.48)) / vec2(0.12, 0.13)));
    float legBGeo = smoothstep(1.08, 0.68, length((clampedUv - vec2(0.26, 0.54)) / vec2(0.13, 0.14)));
    float tailGeo = smoothstep(0.255, 0.195, distance(clampedUv, vec2(0.228, 0.272)))
                  + smoothstep(1.0, 0.55, length((clampedUv - vec2(0.115, 0.46)) / vec2(0.095, 0.19)));
    float creatureGeo = clamp(max(max(bodyGeo, headGeo), max(max(legFGeo, legBGeo), tailGeo)), 0.0, 1.0);

    // Exclude eye interior iris, peach snout tip, and bright yellow cheek stripe from aggressive hue shifts
    float notEye = 1.0 - smoothstep(0.056, 0.036, distance(clampedUv, eyeCenter));
    float notSnout = 1.0 - smoothstep(0.068, 0.038, distance(clampedUv, vec2(0.905, 0.425)));
    float isGreenDominant = smoothstep(-0.02, 0.08, photoCol.g - max(photoCol.r * 0.92, photoCol.b * 0.85));
    float isBrightScale = smoothstep(0.075, 0.20, luma);
    float isChameleonScale = creatureGeo * notEye * notSnout * isGreenDominant * isBrightScale * smoothstep(0.08, 0.28, sat);

    // Slightly warmer cheek/stripe scales shift gently too for cohesive harmony
    float harmonyMask = clamp(isChameleonScale + creatureGeo * notEye * notSnout * isBrightScale * 0.28, 0.0, 1.0);

    // ------------------------------------------------------------------
    // 3. SELECTIVE HUE TRANSFORMATION + ORGANIC RIPPLE WAVES + PROXIMITY BLUSH
    // ------------------------------------------------------------------
    float totalHueShift = uHueShift;
    float totalSatBoost = uSatBoost;
    float rippleGlow = 0.0;

    float nA = vnoise(clampedUv * 12.0 + vec2(uTime * 0.04, 0.0));
    float nB = vnoise(clampedUv * 28.0 - vec2(0.0, uTime * 0.06));
    float organicNoise = (nA - 0.5) * 0.10 + (nB - 0.5) * 0.045;

    // Cursor proximity localized chromatic blush on nearby real scales
    float hDist = distance(clampedUv, uHoverUv);
    float hMask = smoothstep(0.24, 0.02, hDist + organicNoise * 0.5) * uHoverStrength;
    totalHueShift += (uHoverHue - uHueShift) * hMask * 0.82;
    totalSatBoost = mix(totalSatBoost, totalSatBoost * 1.18, hMask);

    // Up to 4 simultaneous organic tap/click ripple waves radiating across real scale beads!
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      float str = uRippleStrengths[i];
      if (str > 0.001) {
        float age = uRippleTimes[i];
        float rDist = distance(clampedUv, uRippleUvs[i]) + organicNoise;
        float radius = age * 0.42;
        float trailing = smoothstep(radius + 0.045, radius - 0.16, rDist);
        float leadingEdge = exp(-pow((rDist - radius) * 26.0, 2.0));
        float fade = clamp(str * smoothstep(3.6, 0.35, age), 0.0, 1.0);
        totalHueShift = mix(totalHueShift, uRippleHues[i], trailing * fade * 0.92);
        rippleGlow += leadingEdge * fade;
      }
    }

    // Defensive inflation pushes scales toward fiery amber/orange warning contrast!
    float defHue = 0.31 * 6.28318; // Shift emerald -> vivid warning orange-red
    totalHueShift = mix(totalHueShift, defHue, uInflate * 0.80);
    totalSatBoost = mix(totalSatBoost, 1.52, uInflate * 0.72);

    vec3 shiftedCol = rotateHue(photoCol, totalHueShift);
    // Boost chromatic richness slightly on transformed palettes so orange/yellow/blue feel alive
    float shiftedLuma = dot(shiftedCol, vec3(0.299, 0.587, 0.114));
    shiftedCol = mix(vec3(shiftedLuma), shiftedCol, totalSatBoost);

    // Warm golden interstitial scale glow during defensive puff!
    float grooveMask = smoothstep(0.26, 0.08, luma) * creatureGeo;
    shiftedCol += vec3(0.85, 0.42, 0.08) * grooveMask * uInflate * 0.42;

    vec3 finalCol = mix(photoCol, shiftedCol, harmonyMask);

    // ------------------------------------------------------------------
    // 4. REAL-TIME SCALE MICRO-LIGHTING & WET EYE CATCHLIGHT
    // ------------------------------------------------------------------
    // Derive crisp local surface gradient from photo luminance so every real scale bead catches cursor light!
    float eps = 0.0022;
    float lX = dot(texture2D(uPhoto, clamp(clampedUv + vec2(eps, 0.0), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
    float lY = dot(texture2D(uPhoto, clamp(clampedUv + vec2(0.0, eps), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
    vec3 microN = normalize(vec3((luma - lX) * 14.0, (luma - lY) * 14.0, 1.0));
    vec3 lightVec = normalize(vec3(uLightDir.x, uLightDir.y, 0.92));
    float spec = pow(max(0.0, dot(reflect(-lightVec, microN), vec3(0.0, 0.0, 1.0))), 26.0);
    finalCol += vec3(0.92, 0.98, 0.92) * spec * 0.18 * creatureGeo;

    // Subtle iridescent shimmer wave on leading edge of tap ripples
    finalCol += mix(vec3(0.25, 0.95, 0.85), vec3(1.0, 0.72, 0.25), clamp(-totalHueShift * 0.35 + 0.5, 0.0, 1.0))
              * rippleGlow * harmonyMask * 0.28;

    // Glossy corneal catchlight glint on the real turret eye following look direction
    vec2 eyeGlintPos = eyeCenter + uEyeOffset * 0.015 + vec2(-0.013, 0.014);
    float glint = exp(-pow(distance(vUv, eyeGlintPos) * 115.0, 2.0));
    float glintSoft = exp(-pow(distance(vUv, eyeGlintPos + vec2(0.008, -0.012)) * 55.0, 2.0));
    finalCol += vec3(1.0, 0.98, 0.90) * (glint * 0.68 + glintSoft * 0.18) * socketMask;

    // Gentle feathered alpha edge vignette blending the square photo seamlessly into the emerald bokeh backdrop
    float edgeX = smoothstep(0.0, 0.11, vUv.x) * smoothstep(1.0, 0.89, vUv.x);
    float edgeY = smoothstep(0.0, 0.09, vUv.y) * smoothstep(1.0, 0.91, vUv.y);
    float alpha = edgeX * edgeY;

    gl_FragColor = vec4(finalCol, alpha);
  }
`;

interface InnerRealSceneProps {
  sharedStateRef: React.MutableRefObject<ChameleonSharedState>;
  onInteraction: (evt: Omit<InteractionEvent, 'id'>) => void;
  onSwatchUpdate: (hex: string, name: string) => void;
  resetSignal: number;
}

const RealChameleonWorld: React.FC<InnerRealSceneProps> = ({
  sharedStateRef,
  onInteraction,
  onSwatchUpdate,
  resetSignal,
}) => {
  const { gl, camera, size, scene } = useThree();
  const meshRef = useRef<THREE.Mesh>(null);
  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcRef = useRef(new THREE.Vector2());
  const rippleCursorRef = useRef(0);
  const lastSwatchRef = useRef('');
  const holdTimerRef = useRef<number | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const isPointerDownRef = useRef(false);
  const didSwipeRef = useRef(false);
  const eyeOverrideTimerRef = useRef(0);
  const eyeOverrideVecRef = useRef(new THREE.Vector2(0, 0));
  const eyeCurrentRef = useRef(new THREE.Vector2(0, 0));
  const eyeDilationRef = useRef(0);
  const hoverUvTargetRef = useRef(new THREE.Vector2(0.5, 0.5));
  const hoverStrengthTargetRef = useRef(0);
  const pollenRef = useRef<THREE.Points>(null);

  // Load real photograph texture once
  const assets = useMemo(() => {
    const loader = new THREE.TextureLoader();
    const photoTex = loader.load(REAL_CHAMELEON_IMAGE_URL);
    photoTex.colorSpace = THREE.SRGBColorSpace;
    photoTex.minFilter = THREE.LinearMipmapLinearFilter;
    photoTex.magFilter = THREE.LinearFilter;
    photoTex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());

    // Dense 160x160 grid for velvety smooth real-time 3D relief displacement
    const geo = new THREE.PlaneGeometry(5.0, 5.0, 160, 160);

    const uniforms = {
      uPhoto: { value: photoTex },
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uBreath: { value: 0 },
      uInflate: { value: 0 },
      uHueShift: { value: 0 },
      uSatBoost: { value: 1.05 },
      uEyeOffset: { value: new THREE.Vector2(0, 0) },
      uEyeDilation: { value: 0 },
      uHeadYaw: { value: 0 },
      uHeadPitch: { value: 0 },
      uTailCoil: { value: 0 },
      uGaitPhase: { value: 0 },
      uCrouch: { value: 0 },
      uHoverUv: { value: new THREE.Vector2(0.5, 0.5) },
      uHoverStrength: { value: 0 },
      uHoverHue: { value: 0.55 },
      uRippleUvs: {
        value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector2(-10, -10)),
      },
      uRippleTimes: { value: [99, 99, 99, 99] },
      uRippleHues: { value: [0, 0, 0, 0] },
      uRippleStrengths: { value: [0, 0, 0, 0] },
      uLightDir: { value: new THREE.Vector2(0.25, 0.35) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      toneMapped: false,
      transparent: true,
    });

    const pollenGeo = createPollenGeometry(72);
    const spriteTex = createSoftSpriteTexture();
    const pollenMat = new THREE.PointsMaterial({
      map: spriteTex,
      size: 0.085,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: new THREE.Color('#e6f5cc'),
    });

    return { photoTex, geo, mat, uniforms, pollenGeo, pollenMat, spriteTex };
  }, [gl]);

  useEffect(() => {
    scene.background = null;
    return () => {
      assets.photoTex.dispose();
      assets.geo.dispose();
      assets.mat.dispose();
      assets.pollenGeo.dispose();
      assets.pollenMat.dispose();
      assets.spriteTex.dispose();
    };
  }, [assets, scene]);

  const spawnRipple = (uv: THREE.Vector2, forcePaletteIndex?: number) => {
    const s = sharedStateRef.current;
    const idx = rippleCursorRef.current % MAX_RIPPLES;
    rippleCursorRef.current += 1;

    const pIdx =
      typeof forcePaletteIndex === 'number'
        ? forcePaletteIndex
        : s.rippleColorCycle % CHAMELEON_PALETTES.length;
    s.rippleColorCycle = (s.rippleColorCycle + 1) % CHAMELEON_PALETTES.length;

    const pal = CHAMELEON_PALETTES[pIdx];
    const hueRad = PALETTE_HUE_SHIFTS[pIdx] * Math.PI * 2;
    const u = assets.uniforms;
    u.uRippleUvs.value[idx].copy(uv);
    u.uRippleTimes.value[idx] = 0;
    u.uRippleHues.value[idx] = hueRad;
    u.uRippleStrengths.value[idx] = 1.0;

    return pal;
  };

  // Reset pose handler
  useEffect(() => {
    if (resetSignal === 0) return;
    const s = sharedStateRef.current;
    s.headSwipeYaw = 0;
    s.headSwipePitch = 0;
    s.tailToggleCurled = true;
    s.tailToggleOffset = 0;
    s.tailWhipImpulse = 0;
    s.isInflatingHold = false;
    s.inflateTarget = 0;
    s.nodImpulse = 0;
    s.crouchImpulse = 0;
    eyeOverrideTimerRef.current = 0;
    for (let i = 0; i < MAX_RIPPLES; i++) {
      assets.uniforms.uRippleStrengths.value[i] = 0;
      assets.uniforms.uRippleTimes.value[i] = 99;
    }
    spawnRipple(LANDMARKS.bodyCenter, 0);
    onInteraction({ label: 'Pose restored', color: CHAMELEON_PALETTES[0].hexSwatch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  // Unified pointer & touch handlers raycast directly against the real chameleon photograph mesh!
  useEffect(() => {
    const dom = gl.domElement;
    const raycaster = raycasterRef.current;
    const ndc = ndcRef.current;

    const setNdc = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const hitUv = () => {
      if (!meshRef.current) return null;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(meshRef.current, false);
      if (hits.length > 0 && hits[0].uv) return hits[0].uv;
      return null;
    };

    const classifyRegion = (uv: THREE.Vector2): 'eye' | 'tail' | 'head' | 'body' => {
      if (uv.distanceTo(LANDMARKS.eyeCenter) < 0.088) return 'eye';
      if (uv.distanceTo(LANDMARKS.tailCenter) < 0.235) return 'tail';
      if (uv.distanceTo(LANDMARKS.headRegion) < 0.16 && uv.x > 0.65) return 'head';
      return 'body';
    };

    const clearHold = () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (sharedStateRef.current.isInflatingHold) {
        sharedStateRef.current.isInflatingHold = false;
        sharedStateRef.current.inflateTarget = 0;
        onInteraction({ label: 'Exhaling & relaxing', color: '#38d9c4' });
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const s = sharedStateRef.current;
      setNdc(e.clientX, e.clientY);
      s.pointerX = ndc.x;
      s.pointerY = ndc.y;
      s.pointerActive = true;

      if (isPointerDownRef.current && pointerDownPosRef.current) {
        const dx = e.clientX - pointerDownPosRef.current.x;
        const dy = e.clientY - pointerDownPosRef.current.y;
        if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          didSwipeRef.current = true;
          clearHold();
          const dir = Math.sign(dx);
          const mag = THREE.MathUtils.clamp(Math.abs(dx) / 160, 0.3, 1.0);
          s.headSwipeYaw = dir * mag * 0.9;
          s.headSwipePitch = THREE.MathUtils.clamp(-dy / 260, -0.45, 0.45);
          pointerDownPosRef.current.x = e.clientX;
          pointerDownPosRef.current.y = e.clientY;
          onInteraction({
            label: dir > 0 ? 'Head turned right' : 'Head turned left',
            color: s.activeSwatchHex,
          });
        }
      }

      const uv = hitUv();
      if (uv) {
        hoverUvTargetRef.current.copy(uv);
        hoverStrengthTargetRef.current = 0.85;
        const reg = classifyRegion(uv);
        dom.style.cursor = reg === 'eye' || reg === 'tail' || reg === 'head' || uv.y > 0.25 ? 'pointer' : 'default';
      } else {
        hoverStrengthTargetRef.current = 0;
        dom.style.cursor = 'default';
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      setNdc(e.clientX, e.clientY);
      const s = sharedStateRef.current;
      s.pointerX = ndc.x;
      s.pointerY = ndc.y;
      s.pointerActive = true;
      isPointerDownRef.current = true;
      didSwipeRef.current = false;
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY, time: performance.now() };

      const uv = hitUv();
      if (uv) {
        const reg = classifyRegion(uv);
        if (reg === 'body') {
          if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = window.setTimeout(() => {
            s.isInflatingHold = true;
            s.inflateTarget = 1.0;
            const pal = spawnRipple(uv, 2); // vibrant Solar Ember orange warning wave
            onInteraction({
              label: 'Defensive inflation · hold active',
              color: pal.hexSwatch,
              screenX: e.clientX,
              screenY: e.clientY,
            });
          }, 260);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasHolding = sharedStateRef.current.isInflatingHold;
      clearHold();
      isPointerDownRef.current = false;

      const info = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (wasHolding || didSwipeRef.current || !info) return;
      if (performance.now() - info.time > 460) return;

      setNdc(e.clientX, e.clientY);
      const uv = hitUv();
      if (!uv) return;

      const region = classifyRegion(uv);
      const s = sharedStateRef.current;

      if (region === 'tail') {
        s.tailToggleCurled = !s.tailToggleCurled;
        s.tailWhipImpulse = s.tailToggleCurled ? 0.45 : -0.5;
        const pal = spawnRipple(uv, s.tailToggleCurled ? 1 : 3);
        onInteraction({
          label: s.tailToggleCurled ? 'Tail curling tighter' : 'Tail uncurling',
          color: pal.hexSwatch,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else if (region === 'eye') {
        eyeOverrideTimerRef.current = 2.6;
        eyeOverrideVecRef.current.set(
          THREE.MathUtils.clamp((uv.x - LANDMARKS.eyeCenter.x) * 14, -1, 1),
          THREE.MathUtils.clamp((uv.y - LANDMARKS.eyeCenter.y) * 14, -1, 1)
        );
        s.nodImpulse = 0.25;
        const pal = spawnRipple(uv, 2);
        onInteraction({
          label: 'Eye turret locked on touch',
          color: pal.hexSwatch,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else if (region === 'head') {
        s.nodImpulse = 0.48;
        s.headSwipeYaw += (uv.x > LANDMARKS.eyeCenter.x ? 1 : -1) * 0.35;
        const pal = spawnRipple(uv);
        onInteraction({
          label: `Casque tapped · ${pal.name}`,
          color: pal.hexSwatch,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else {
        const pal = spawnRipple(uv);
        s.crouchImpulse = 0.32;
        onInteraction({
          label: `Chromatic ripple · ${pal.name}`,
          color: pal.hexSwatch,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      }
    };

    const onPointerLeave = () => {
      sharedStateRef.current.pointerActive = false;
      hoverStrengthTargetRef.current = 0;
      clearHold();
      isPointerDownRef.current = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    dom.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', clearHold, { passive: true });
    dom.addEventListener('pointerleave', onPointerLeave, { passive: true });

    return () => {
      clearHold();
      window.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', clearHold);
      dom.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [gl, camera, assets, sharedStateRef, onInteraction]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const s = sharedStateRef.current;
    const u = assets.uniforms;

    // 1. Smoothly damped scroll progress (reverses cleanly when scrolling backwards!)
    s.smoothScroll = THREE.MathUtils.damp(s.smoothScroll, s.scrollProgress, 5.2, dt);
    const sp = s.smoothScroll;

    // 2. Smoothly decay additive swipe/tap/crouch impulses
    s.headSwipeYaw = THREE.MathUtils.damp(s.headSwipeYaw, 0, 2.3, dt);
    s.headSwipePitch = THREE.MathUtils.damp(s.headSwipePitch, 0, 2.5, dt);
    s.nodImpulse = THREE.MathUtils.damp(s.nodImpulse, 0, 5.2, dt);
    s.crouchImpulse = THREE.MathUtils.damp(s.crouchImpulse, 0, 5.8, dt);
    s.tailWhipImpulse = THREE.MathUtils.damp(s.tailWhipImpulse, 0, 3.6, dt);

    // Defensive inflation spring (quick puff, slow natural exhale!)
    const infLambda = s.inflateTarget > s.inflateCurrent ? 6.2 : 1.5;
    s.inflateCurrent = THREE.MathUtils.damp(s.inflateCurrent, s.inflateTarget, infLambda, dt);

    // Tail curl toggle spring
    const tailToggleGoal = s.tailToggleCurled ? 0 : -0.78;
    s.tailToggleOffset = THREE.MathUtils.damp(s.tailToggleOffset, tailToggleGoal, 3.5, dt);

    // 3. Scroll-driven palette hue transformation (green -> turquoise -> orange -> yellow -> blue)
    const { hue, sat, paletteIndex } = sampleHueAndSat(sp);
    const targetHueRad = hue * Math.PI * 2;
    u.uHueShift.value = THREE.MathUtils.damp(u.uHueShift.value, targetHueRad, 4.8, dt);
    u.uSatBoost.value = THREE.MathUtils.damp(u.uSatBoost.value, sat, 4.8, dt);
    u.uTime.value = t;
    u.uScroll.value = sp;
    u.uBreath.value = s.reducedMotion ? 0 : Math.sin(t * 1.4) * 0.5 + 0.5;
    u.uInflate.value = s.inflateCurrent;
    u.uCrouch.value = s.crouchImpulse;

    // 4. Head turn (scroll + mouse follow + horizontal swipe)
    const scrollHeadYaw = Math.sin(sp * Math.PI * 2.0) * 0.42;
    const scrollHeadPitch = Math.cos(sp * Math.PI * 2.0) * 0.14;
    const ptrYaw = s.pointerActive ? s.pointerX * 0.25 : 0;
    const ptrPitch = s.pointerActive ? s.pointerY * 0.22 : 0;

    u.uHeadYaw.value = THREE.MathUtils.damp(
      u.uHeadYaw.value,
      scrollHeadYaw + s.headSwipeYaw + ptrYaw,
      5.5,
      dt
    );
    u.uHeadPitch.value = THREE.MathUtils.damp(
      u.uHeadPitch.value,
      scrollHeadPitch + s.headSwipePitch + ptrPitch - s.nodImpulse * 0.5,
      5.8,
      dt
    );

    // 5. Tail coil (scroll + tap toggle)
    const scrollCoil = Math.sin(sp * Math.PI * 1.25) * -0.46 + Math.max(0, sp - 0.62) * 0.85;
    u.uTailCoil.value = THREE.MathUtils.damp(
      u.uTailCoil.value,
      scrollCoil + s.tailToggleOffset + s.tailWhipImpulse,
      5.0,
      dt
    );

    // 6. Scroll crawling gait wave
    u.uGaitPhase.value = sp * Math.PI * 8.0;

    // 7. Living real eye tracking (cursor follow + touch lock + idle micro-saccades)
    let wantEyeX = 0;
    let wantEyeY = 0;
    if (eyeOverrideTimerRef.current > 0) {
      eyeOverrideTimerRef.current = Math.max(0, eyeOverrideTimerRef.current - dt);
      wantEyeX = eyeOverrideVecRef.current.x;
      wantEyeY = eyeOverrideVecRef.current.y;
    } else if (s.pointerActive) {
      wantEyeX = THREE.MathUtils.clamp(s.pointerX * 0.85, -0.85, 0.85);
      wantEyeY = THREE.MathUtils.clamp(s.pointerY * 0.85, -0.85, 0.85);
    } else {
      wantEyeX = Math.sin(t * 0.65) * 0.38;
      wantEyeY = Math.cos(t * 0.48) * 0.25;
    }
    eyeCurrentRef.current.x = THREE.MathUtils.damp(eyeCurrentRef.current.x, wantEyeX, 6.2, dt);
    eyeCurrentRef.current.y = THREE.MathUtils.damp(eyeCurrentRef.current.y, wantEyeY, 6.2, dt);
    u.uEyeOffset.value.copy(eyeCurrentRef.current);

    const targetDilation = s.inflateCurrent * 0.65 + (eyeOverrideTimerRef.current > 1.8 ? 0.55 : 0);
    eyeDilationRef.current = THREE.MathUtils.damp(eyeDilationRef.current, targetDilation, 8, dt);
    u.uEyeDilation.value = eyeDilationRef.current;

    // 8. Cursor proximity blush & dynamic lighting angle on real scales
    u.uHoverUv.value.lerp(hoverUvTargetRef.current, Math.min(1, dt * 10));
    u.uHoverStrength.value = THREE.MathUtils.damp(
      u.uHoverStrength.value,
      hoverStrengthTargetRef.current,
      6.0,
      dt
    );
    const nextHue = PALETTE_HUE_SHIFTS[(paletteIndex + 1) % PALETTE_HUE_SHIFTS.length] * Math.PI * 2;
    u.uHoverHue.value = nextHue;
    u.uLightDir.value.set(
      THREE.MathUtils.damp(u.uLightDir.value.x, s.pointerActive ? s.pointerX * 0.65 : 0.25, 4, dt),
      THREE.MathUtils.damp(u.uLightDir.value.y, s.pointerActive ? s.pointerY * 0.65 : 0.35, 4, dt)
    );

    // Advance active organic tap ripple waves
    for (let i = 0; i < MAX_RIPPLES; i++) {
      if (u.uRippleStrengths.value[i] > 0.001) {
        u.uRippleTimes.value[i] += dt;
        if (u.uRippleTimes.value[i] > 3.8) {
          u.uRippleStrengths.value[i] = 0;
        }
      }
    }

    // Update UI swatch sync quietly
    const activePal = CHAMELEON_PALETTES[paletteIndex];
    if (activePal.hexSwatch !== lastSwatchRef.current) {
      lastSwatchRef.current = activePal.hexSwatch;
      s.activeSwatchHex = activePal.hexSwatch;
      s.activePaletteName = activePal.name;
      _tmpColor.set(activePal.hexSwatch);
      onSwatchUpdate(activePal.hexSwatch, activePal.name);
    }

    // 9. Atmospheric floating canopy dust motes
    if (pollenRef.current && !s.reducedMotion) {
      pollenRef.current.rotation.z = t * 0.015;
      pollenRef.current.position.y = Math.sin(t * 0.35) * 0.14;
    }

    // 10. Cinematic camera choreography & subtle mouse 3D parallax revealing real sculpted depth!
    const aspect = size.width / Math.max(1, size.height);
    sampleCameraPose(sp, aspect, _camPosTarget, _camLookTarget);

    if (s.pointerActive && !s.reducedMotion) {
      _camPosTarget.x += s.pointerX * 0.34;
      _camPosTarget.y += s.pointerY * 0.22;
    }

    // Subtle body orientation sway synced to scroll
    if (meshRef.current) {
      meshRef.current.rotation.y = THREE.MathUtils.damp(
        meshRef.current.rotation.y,
        (s.pointerActive ? s.pointerX * 0.095 : 0) + Math.sin(sp * Math.PI * 2) * 0.11,
        4.0,
        dt
      );
      meshRef.current.rotation.x = THREE.MathUtils.damp(
        meshRef.current.rotation.x,
        (s.pointerActive ? -s.pointerY * 0.065 : 0) + Math.cos(sp * Math.PI) * 0.04,
        4.0,
        dt
      );
    }

    camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPosTarget.x, 4.2, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPosTarget.y, 4.2, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPosTarget.z, 4.2, dt);

    _camLookCurrent.x = THREE.MathUtils.damp(_camLookCurrent.x, _camLookTarget.x, 4.8, dt);
    _camLookCurrent.y = THREE.MathUtils.damp(_camLookCurrent.y, _camLookTarget.y, 4.8, dt);
    _camLookCurrent.z = THREE.MathUtils.damp(_camLookCurrent.z, _camLookTarget.z, 4.8, dt);
    camera.lookAt(_camLookCurrent);
  });

  return (
    <>
      <mesh ref={meshRef} geometry={assets.geo} material={assets.mat} />
      <points ref={pollenRef} geometry={assets.pollenGeo} material={assets.pollenMat} />
    </>
  );
};

interface RealChameleonSceneProps {
  sharedStateRef: React.MutableRefObject<ChameleonSharedState>;
  onInteraction: (evt: Omit<InteractionEvent, 'id'>) => void;
  onSwatchUpdate: (hex: string, name: string) => void;
  resetSignal: number;
}

export const RealChameleonScene: React.FC<RealChameleonSceneProps> = ({
  sharedStateRef,
  onInteraction,
  onSwatchUpdate,
  resetSignal,
}) => {
  const isSoftwareGl = useMemo(() => detectSoftwareGl(), []);
  const [contextLost, setContextLost] = useState(false);

  if (contextLost) {
    return (
      <div className="fixed inset-0 z-0 flex items-center justify-center bg-[#020c0b]">
        <img
          src={REAL_CHAMELEON_IMAGE_URL}
          alt="Panther Chameleon perched on a branch"
          className="h-full w-full object-cover opacity-90"
        />
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-0 touch-pan-y select-none overflow-hidden"
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, #07221d 0%, #031210 56%, #010807 100%)',
      }}
    >
      {/* Seamless soft atmospheric backdrop echoing the real photo's lush emerald bokeh on widescreen monitors */}
      <img
        src={REAL_CHAMELEON_IMAGE_URL}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-28 blur-3xl"
      />
      <Canvas
        dpr={isSoftwareGl ? 1 : [1, 2]}
        camera={{ fov: 38, near: 0.1, far: 40, position: [0, 0.02, 6.25] }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          alpha: true,
        }}
        onCreated={({ gl }) => {
          const canvas = gl.domElement;
          const handleLost = (ev: Event) => {
            ev.preventDefault();
            setContextLost(true);
          };
          const handleRestored = () => setContextLost(false);
          canvas.addEventListener('webglcontextlost', handleLost, false);
          canvas.addEventListener('webglcontextrestored', handleRestored, false);
        }}
      >
        <RealChameleonWorld
          sharedStateRef={sharedStateRef}
          onInteraction={onInteraction}
          onSwatchUpdate={onSwatchUpdate}
          resetSignal={resetSignal}
        />
      </Canvas>
    </div>
  );
};
