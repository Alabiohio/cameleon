import * as THREE from 'three';
import type { ChameleonTextureSet } from './textures';

export const MAX_RIPPLES = 4;

export interface ChameleonShaderUniforms {
  uTime: { value: number };
  uBaseColor: { value: THREE.Color };
  uBandColor: { value: THREE.Color };
  uCrestColor: { value: THREE.Color };
  uBellyColor: { value: THREE.Color };
  uInterstitialColor: { value: THREE.Color };
  uScaleMaskMap: { value: THREE.DataTexture };
  uBreath: { value: number };
  uInflate: { value: number };
  uHoverPos: { value: THREE.Vector3 };
  uHoverStrength: { value: number };
  uHoverColor: { value: THREE.Color };
  uRippleOrigins: { value: THREE.Vector3[] };
  uRippleTimes: { value: number[] };
  uRippleColors: { value: THREE.Color[] };
  uRippleStrengths: { value: number[] };
}

export function createChameleonUniforms(textures: ChameleonTextureSet): ChameleonShaderUniforms {
  return {
    uTime: { value: 0 },
    uBaseColor: { value: new THREE.Color('#277d42') },
    uBandColor: { value: new THREE.Color('#74b838') },
    uCrestColor: { value: new THREE.Color('#1d5e35') },
    uBellyColor: { value: new THREE.Color('#b6d496') },
    uInterstitialColor: { value: new THREE.Color('#143b24') },
    uScaleMaskMap: { value: textures.scaleMaskMap },
    uBreath: { value: 0 },
    uInflate: { value: 0 },
    uHoverPos: { value: new THREE.Vector3(0, 10, 0) },
    uHoverStrength: { value: 0 },
    uHoverColor: { value: new THREE.Color('#3de0cb') },
    uRippleOrigins: {
      value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector3(0, -10, 0)),
    },
    uRippleTimes: { value: [99, 99, 99, 99] },
    uRippleColors: {
      value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Color('#3de0cb')),
    },
    uRippleStrengths: { value: [0, 0, 0, 0] },
  };
}

/**
 * Creates a PBR MeshPhysicalMaterial enhanced via onBeforeCompile with:
 * - Organic 3D Voronoi/hex beaded reptile scales (normal + roughness + interstitial skin)
 * - Lateral Panther Chameleon vertical banding & dorsal crest shading
 * - Noise-perturbed expanding 3D chromatic ripple waves from tap/click points
 * - Cursor proximity blush localized directly on the 3D surface
 * - Vertex breathing & defensive inflation displacement driven by aInflateWeight attribute
 */
export function createChameleonSkinMaterial(
  textures: ChameleonTextureSet,
  uniforms: ChameleonShaderUniforms,
  options?: {
    roughness?: number;
    clearcoat?: number;
    normalScale?: number;
    enableInflation?: boolean;
  }
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: options?.roughness ?? 0.72,
    metalness: 0.04,
    clearcoat: options?.clearcoat ?? 0.28,
    clearcoatRoughness: 0.36,
    iridescence: 0.32,
    iridescenceIOR: 1.38,
    normalMap: textures.scaleNormalMap,
    normalScale: new THREE.Vector2(
      options?.normalScale ?? 1.25,
      options?.normalScale ?? 1.25
    ),
    roughnessMap: textures.scaleRoughnessMap,
    sheen: 0.22,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#d9f5e6'),
  });

  const enableInflation = options?.enableInflation ?? true;

  mat.onBeforeCompile = (shader) => {
    // Share uniform references directly so a single update animates the whole creature
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uBaseColor = uniforms.uBaseColor;
    shader.uniforms.uBandColor = uniforms.uBandColor;
    shader.uniforms.uCrestColor = uniforms.uCrestColor;
    shader.uniforms.uBellyColor = uniforms.uBellyColor;
    shader.uniforms.uInterstitialColor = uniforms.uInterstitialColor;
    shader.uniforms.uScaleMaskMap = uniforms.uScaleMaskMap;
    shader.uniforms.uBreath = uniforms.uBreath;
    shader.uniforms.uInflate = uniforms.uInflate;
    shader.uniforms.uHoverPos = uniforms.uHoverPos;
    shader.uniforms.uHoverStrength = uniforms.uHoverStrength;
    shader.uniforms.uHoverColor = uniforms.uHoverColor;
    shader.uniforms.uRippleOrigins = uniforms.uRippleOrigins;
    shader.uniforms.uRippleTimes = uniforms.uRippleTimes;
    shader.uniforms.uRippleColors = uniforms.uRippleColors;
    shader.uniforms.uRippleStrengths = uniforms.uRippleStrengths;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
        #include <common>
        uniform float uBreath;
        uniform float uInflate;
        varying vec3 vChamWorldPos;
        varying vec3 vChamLocalPos;
        varying vec3 vChamNormal;
        varying vec2 vChamUv;
        ${enableInflation ? 'attribute float aInflateWeight;' : ''}
        `
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vChamUv = uv;
        vChamLocalPos = position;
        vChamNormal = normalize(normal);
        ${
          enableInflation
            ? `
            float w = aInflateWeight;
            // Ribcage breathing + dramatic defensive lateral & ventral puffing
            vec3 inflateDir = normalize(vec3(normal.x * 0.15, normal.y * 0.85, normal.z * 1.45) + 0.0001);
            float disp = (uBreath * 0.022 + uInflate * 0.23) * w;
            transformed += inflateDir * disp;
            `
            : ''
        }
        vec4 chamWp = modelMatrix * vec4(transformed, 1.0);
        vChamWorldPos = chamWp.xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
        #include <common>
        uniform float uTime;
        uniform vec3 uBaseColor;
        uniform vec3 uBandColor;
        uniform vec3 uCrestColor;
        uniform vec3 uBellyColor;
        uniform vec3 uInterstitialColor;
        uniform sampler2D uScaleMaskMap;
        uniform float uInflate;
        uniform vec3 uHoverPos;
        uniform float uHoverStrength;
        uniform vec3 uHoverColor;
        uniform vec3 uRippleOrigins[${MAX_RIPPLES}];
        uniform float uRippleTimes[${MAX_RIPPLES}];
        uniform vec3 uRippleColors[${MAX_RIPPLES}];
        uniform float uRippleStrengths[${MAX_RIPPLES}];

        varying vec3 vChamWorldPos;
        varying vec3 vChamLocalPos;
        varying vec3 vChamNormal;
        varying vec2 vChamUv;

        float chamHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float chamNoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(chamHash(i + vec3(0,0,0)), chamHash(i + vec3(1,0,0)), f.x),
              mix(chamHash(i + vec3(0,1,0)), chamHash(i + vec3(1,1,0)), f.x),
              f.y
            ),
            mix(
              mix(chamHash(i + vec3(0,0,1)), chamHash(i + vec3(1,0,1)), f.x),
              mix(chamHash(i + vec3(0,1,1)), chamHash(i + vec3(1,1,1)), f.x),
              f.y
            ),
            f.z
          );
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec3 sMask = texture2D(uScaleMaskMap, vChamUv * vec2(3.0, 2.0)).rgb;
        float beadHeight = sMask.r;
        float grooveMask = sMask.g;
        float cellVar = sMask.b;

        // Organic 3D noise for Panther Chameleon vertical bars and mottling
        float nBig = chamNoise(vChamWorldPos * 2.15 + vec3(0.0, uTime * 0.02, 0.0));
        float nFine = chamNoise(vChamWorldPos * 6.8 + vec3(2.4, 0.0, 1.3));

        // Lateral tiger-bar bands running along the chameleon X axis
        float stripeWave = sin(vChamWorldPos.x * 5.6 + nBig * 3.1);
        float bandMask = smoothstep(-0.18, 0.56, stripeWave);
        // Stronger bands along the flank, softer near spine & belly
        float flankFactor = 1.0 - abs(vChamNormal.y);
        bandMask *= (0.45 + flankFactor * 0.65);

        // Pale lateral mid-flank racing stripe (signature Panther Chameleon trait)
        float midStripe = exp(-pow((vChamNormal.y + 0.05) * 4.2, 2.0)) * smoothstep(0.28, 0.72, nBig);

        // Dorsal crest vs ventral belly gradient
        float dorsalFactor = smoothstep(0.32, 0.88, vChamNormal.y);
        float ventralFactor = smoothstep(-0.22, -0.82, vChamNormal.y);

        vec3 skinCol = mix(uBaseColor, uBandColor, bandMask * 0.85 + midStripe * 0.42);
        skinCol = mix(skinCol, uCrestColor, dorsalFactor * 0.58);
        skinCol = mix(skinCol, uBellyColor, ventralFactor * 0.62);

        // Per-scale micro-variation so adjacent beads shimmer organically
        skinCol *= (0.82 + cellVar * 0.36);

        // Hover proximity chromatic blush right on the 3D scales
        float hDist = distance(vChamWorldPos, uHoverPos);
        float hNoise = (nFine - 0.5) * 0.32;
        float hMask = smoothstep(1.35, 0.05, hDist + hNoise) * uHoverStrength;
        skinCol = mix(skinCol, mix(uHoverColor, skinCol, 0.25), hMask * 0.78);

        // Multi-ripple organic tap/click color waves radiating across actual 3D scales
        float rippleHighlight = 0.0;
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          float str = uRippleStrengths[i];
          if (str > 0.001) {
            float age = uRippleTimes[i];
            float dist = distance(vChamWorldPos, uRippleOrigins[i]);
            float organicDist = dist + (nBig - 0.5) * 0.48 + (nFine - 0.5) * 0.2;
            float waveRadius = age * 2.45;
            float trailing = smoothstep(waveRadius + 0.14, waveRadius - 0.58, organicDist);
            float leadingEdge = exp(-pow((organicDist - waveRadius) * 4.5, 2.0));
            // Smooth radial fadeout after wave passes
            float fade = clamp(str * smoothstep(3.8, 0.35, age), 0.0, 1.0);
            vec3 rCol = uRippleColors[i];
            skinCol = mix(skinCol, mix(rCol, skinCol * 1.15, bandMask * 0.28), trailing * fade * 0.92);
            rippleHighlight += leadingEdge * fade;
          }
        }

        // Interstitial skin grooves darken calmly, or glow warm during defensive inflation
        float grooveDarken = grooveMask * mix(0.54, 0.15, uInflate);
        skinCol = mix(skinCol, uInterstitialColor * (1.0 + uInflate * 0.55), grooveDarken);

        // Subtle iridescent leading edge glow on living pigment waves
        skinCol += uBandColor * rippleHighlight * 0.26;
        // Micro subsurface warmth on bead crowns
        skinCol *= (0.94 + beadHeight * 0.14);

        diffuseColor.rgb = skinCol;
        `
      );
  };

  mat.customProgramCacheKey = () => `chameleon-skin-v1-${enableInflation ? 'inf' : 'std'}`;
  return mat;
}
