export interface InteractionEvent {
  label: string;
  color: string;
  screenX?: number;
  screenY?: number;
  id: number;
}

export interface RippleSlot {
  originX: number;
  originY: number;
  originZ: number;
  age: number;
  strength: number;
  colorHex: string;
}

export interface ChameleonSharedState {
  // Scrubbed by GSAP ScrollTrigger (0..1)
  scrollProgress: number;
  // Smoothly damped scroll progress used by the render loop
  smoothScroll: number;
  // Pointer NDC (-1..1) and active state
  pointerX: number;
  pointerY: number;
  pointerActive: boolean;
  // Interactive overrides (additive, conflict-free)
  headSwipeYaw: number;
  headSwipePitch: number;
  tailToggleCurled: boolean;
  tailToggleOffset: number;
  tailWhipImpulse: number;
  // Defensive inflation state (press-and-hold body)
  isInflatingHold: boolean;
  inflateTarget: number;
  inflateCurrent: number;
  jawOpenCurrent: number;
  // Subtle startle/nod impulse on tap
  nodImpulse: number;
  crouchImpulse: number;
  // Manual palette nudge index offset from taps (optional)
  rippleColorCycle: number;
  // Active color readout for subtle swatch sync
  activeSwatchHex: string;
  activePaletteName: string;
  // Reduced motion preference
  reducedMotion: boolean;
}

export function createInitialSharedState(): ChameleonSharedState {
  return {
    scrollProgress: 0,
    smoothScroll: 0,
    pointerX: 0,
    pointerY: 0,
    pointerActive: false,
    headSwipeYaw: 0,
    headSwipePitch: 0,
    tailToggleCurled: true,
    tailToggleOffset: 0,
    tailWhipImpulse: 0,
    isInflatingHold: false,
    inflateTarget: 0,
    inflateCurrent: 0,
    jawOpenCurrent: 0,
    nodImpulse: 0,
    crouchImpulse: 0,
    rippleColorCycle: 1,
    activeSwatchHex: '#3aa856',
    activePaletteName: 'Emerald Canopy',
    reducedMotion: false,
  };
}
