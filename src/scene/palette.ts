import * as THREE from 'three';

export interface ChameleonPalette {
  id: 'green' | 'turquoise' | 'orange' | 'yellow' | 'blue';
  name: string;
  base: THREE.Color;
  band: THREE.Color;
  crest: THREE.Color;
  belly: THREE.Color;
  interstitial: THREE.Color;
  hexSwatch: string;
}

export const CHAMELEON_PALETTES: ChameleonPalette[] = [
  {
    id: 'green',
    name: 'Emerald Canopy',
    base: new THREE.Color('#277d42'),
    band: new THREE.Color('#74b838'),
    crest: new THREE.Color('#1d5e35'),
    belly: new THREE.Color('#b6d496'),
    interstitial: new THREE.Color('#143b24'),
    hexSwatch: '#3aa856',
  },
  {
    id: 'turquoise',
    name: 'Lagoon Turquoise',
    base: new THREE.Color('#0d8586'),
    band: new THREE.Color('#3de0cb'),
    crest: new THREE.Color('#125c73'),
    belly: new THREE.Color('#a4ebe1'),
    interstitial: new THREE.Color('#083d46'),
    hexSwatch: '#27c9bc',
  },
  {
    id: 'orange',
    name: 'Solar Ember',
    base: new THREE.Color('#c94a16'),
    band: new THREE.Color('#f79628'),
    crest: new THREE.Color('#8f2f12'),
    belly: new THREE.Color('#f2c99b'),
    interstitial: new THREE.Color('#f5c542'),
    hexSwatch: '#e86e24',
  },
  {
    id: 'yellow',
    name: 'Sunburst Ochre',
    base: new THREE.Color('#c99a10'),
    band: new THREE.Color('#f5df4d'),
    crest: new THREE.Color('#8c6b12'),
    belly: new THREE.Color('#f7edb5'),
    interstitial: new THREE.Color('#d95b1e'),
    hexSwatch: '#e8c229',
  },
  {
    id: 'blue',
    name: 'Cerulean Tide',
    base: new THREE.Color('#174f96'),
    band: new THREE.Color('#3ea8eb'),
    crest: new THREE.Color('#132f63'),
    belly: new THREE.Color('#a3cdf2'),
    interstitial: new THREE.Color('#0b244a'),
    hexSwatch: '#2e86de',
  },
];

// Reusable color objects for zero-GC sampling
export function sampleChameleonPalette(
  t: number,
  outBase: THREE.Color,
  outBand: THREE.Color,
  outCrest: THREE.Color,
  outBelly: THREE.Color,
  outInterstitial: THREE.Color
): ChameleonPalette {
  const count = CHAMELEON_PALETTES.length;
  const clamped = THREE.MathUtils.clamp(t, 0, 1);
  // Map 0..1 across all 5 palettes (0 -> 4)
  const scaled = clamped * (count - 1);
  const idxA = Math.floor(scaled);
  const idxB = Math.min(count - 1, idxA + 1);
  const localT = THREE.MathUtils.smoothstep(scaled - idxA, 0, 1);

  const a = CHAMELEON_PALETTES[idxA];
  const b = CHAMELEON_PALETTES[idxB];

  outBase.copy(a.base).lerp(b.base, localT);
  outBand.copy(a.band).lerp(b.band, localT);
  outCrest.copy(a.crest).lerp(b.crest, localT);
  outBelly.copy(a.belly).lerp(b.belly, localT);
  outInterstitial.copy(a.interstitial).lerp(b.interstitial, localT);

  return localT < 0.5 ? a : b;
}

export const DEFENSIVE_PALETTE = {
  base: new THREE.Color('#d94614'),
  band: new THREE.Color('#fae03c'),
  crest: new THREE.Color('#a3200f'),
  belly: new THREE.Color('#f7d099'),
  interstitial: new THREE.Color('#ff8f1f'),
};
