import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { createChameleonTextures } from './textures';
import { createChameleonUniforms, MAX_RIPPLES } from './chameleonShader';
import { buildChameleonRig, type ChameleonRig } from './chameleonGeometry';
import { buildBranchEnvironment } from './branchEnvironment';
import {
  CHAMELEON_PALETTES,
  DEFENSIVE_PALETTE,
  sampleChameleonPalette,
} from './palette';
import type { ChameleonSharedState, InteractionEvent } from './types';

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

// Reusable scratch math objects allocated once outside the render loop (zero GC!)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _eyeTargetWorld = new THREE.Vector3();
const _eyeLocalDir = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _colorBase = new THREE.Color();
const _colorBand = new THREE.Color();
const _colorCrest = new THREE.Color();
const _colorBelly = new THREE.Color();
const _colorInter = new THREE.Color();
const _hoverPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.35);
const _camPosTarget = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _camLookCurrent = new THREE.Vector3(0.15, 0.72, 0);

// Scroll keyframes for cinematic camera choreography across 5 sections
const CAM_KEYFRAMES = [
  // 0.00 Canopy — Iconic full-body side-3/4 hero profile filling viewport
  { t: 0.0, pos: [0.35, 1.35, 6.25], look: [0.05, 0.72, 0.0] },
  // 0.25 Chromatics — Glides closer across the emerald-to-turquoise flank
  { t: 0.25, pos: [1.65, 1.55, 5.1], look: [0.22, 0.78, 0.0] },
  // 0.50 Optics — Dramatic macro 3/4 portrait toward casque, snout & turret eyes
  { t: 0.5, pos: [3.25, 1.72, 3.85], look: [1.35, 1.12, 0.0] },
  // 0.75 Gait — Low hero tracking angle showcasing crawling legs & sunburst flank
  { t: 0.75, pos: [-0.85, 0.92, 5.55], look: [0.15, 0.65, 0.0] },
  // 1.00 Coil — Sweeping rear-quarter view celebrating the Fibonacci spiral tail
  { t: 1.0, pos: [-2.95, 1.58, 4.95], look: [-0.95, 0.65, 0.0] },
];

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

  // Pull camera back gracefully on portrait mobile screens so full creature remains visible
  const mobileZoom = aspect < 1.0 ? Math.min(2.1, 1.08 / Math.max(0.42, aspect)) : 1.0;

  outPos.set(
    THREE.MathUtils.lerp(a.pos[0], b.pos[0], localT),
    THREE.MathUtils.lerp(a.pos[1], b.pos[1], localT) * (aspect < 1 ? 1.08 : 1.0),
    THREE.MathUtils.lerp(a.pos[2], b.pos[2], localT) * mobileZoom
  );
  outLook.set(
    THREE.MathUtils.lerp(a.look[0], b.look[0], localT),
    THREE.MathUtils.lerp(a.look[1], b.look[1], localT) + (aspect < 1 ? -0.18 : 0),
    THREE.MathUtils.lerp(a.look[2], b.look[2], localT)
  );
}

interface InnerSceneProps {
  sharedStateRef: React.MutableRefObject<ChameleonSharedState>;
  isSoftwareGl: boolean;
  onInteraction: (evt: Omit<InteractionEvent, 'id'>) => void;
  onSwatchUpdate: (hex: string, name: string) => void;
  resetSignal: number;
}

const ChameleonWorld: React.FC<InnerSceneProps> = ({
  sharedStateRef,
  isSoftwareGl,
  onInteraction,
  onSwatchUpdate,
  resetSignal,
}) => {
  const { gl, scene, camera, size } = useThree();
  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcRef = useRef(new THREE.Vector2());
  const rippleCursorRef = useRef(0);
  const lastSwatchRef = useRef('');
  const holdTimerRef = useRef<number | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const isPointerDownRef = useRef(false);
  const didSwipeRef = useRef(false);
  const lastHoverCheckRef = useRef(0);
  const hoveredStrengthTargetRef = useRef(0);
  const hoverWorldPosTargetRef = useRef(new THREE.Vector3(0, 10, 0));

  // Build procedural textures, shader uniforms, environment, and chameleon rig once
  const assets = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    const textures = createChameleonTextures(maxAniso);
    const uniforms = createChameleonUniforms(textures);
    const rig = buildChameleonRig(textures, uniforms);
    const branch = buildBranchEnvironment(textures);
    return { textures, uniforms, rig, branch };
  }, [gl]);

  // Studio PMREM environment map + fog + tone mapping
  useEffect(() => {
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.12;

    const pmrem = new THREE.PMREMGenerator(gl);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.72;
    pmrem.dispose();

    scene.fog = new THREE.FogExp2('#0b1310', 0.052);
    scene.background = new THREE.Color('#0b110f');

    let softbox: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      softbox = new THREE.RectAreaLight('#fff3db', 2.4, 5.0, 2.2);
      softbox.position.set(1.8, 4.2, 4.5);
      softbox.lookAt(0, 0.7, 0);
      scene.add(softbox);
    }

    return () => {
      if (softbox) scene.remove(softbox);
      envTex.dispose();
      scene.environment = null;
    };
  }, [gl, scene, isSoftwareGl]);

  // Dispose procedural geometries, materials, and textures on unmount
  useEffect(() => {
    return () => {
      assets.rig.dispose();
      assets.branch.dispose();
      assets.textures.dispose();
    };
  }, [assets]);

  // Helper to spawn an organic noise-perturbed color ripple on the 3D chameleon
  const triggerRipple = (worldPoint: THREE.Vector3, colorHex?: string) => {
    const s = sharedStateRef.current;
    const idx = rippleCursorRef.current % MAX_RIPPLES;
    rippleCursorRef.current += 1;

    const chosenColor =
      colorHex ??
      CHAMELEON_PALETTES[s.rippleColorCycle % CHAMELEON_PALETTES.length].band.getHexString();
    s.rippleColorCycle = (s.rippleColorCycle + 1) % CHAMELEON_PALETTES.length;

    const u = assets.uniforms;
    u.uRippleOrigins.value[idx].copy(worldPoint);
    u.uRippleTimes.value[idx] = 0;
    u.uRippleColors.value[idx].set(chosenColor.startsWith('#') ? chosenColor : `#${chosenColor}`);
    u.uRippleStrengths.value[idx] = 1.0;

    return chosenColor.startsWith('#') ? chosenColor : `#${chosenColor}`;
  };

  // Reset pose & ripple when user clicks Reset Pose in top bar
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
    const u = assets.uniforms;
    for (let i = 0; i < MAX_RIPPLES; i++) {
      u.uRippleStrengths.value[i] = 0;
      u.uRippleTimes.value[i] = 99;
    }
    triggerRipple(_vec3A.set(0.2, 0.85, 0.35), CHAMELEON_PALETTES[0].band.getHexString());
    onInteraction({ label: 'Pose restored', color: '#3aa856' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  // Unified pointer & touch handlers bound to the WebGL canvas element
  useEffect(() => {
    const dom = gl.domElement;
    const raycaster = raycasterRef.current;
    const ndc = ndcRef.current;

    const setNdcFromClient = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const raycastChameleon = () => {
      raycaster.setFromCamera(ndc, camera);
      return raycaster.intersectObjects(assets.rig.interactiveMeshes, false);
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
      setNdcFromClient(e.clientX, e.clientY);
      s.pointerX = ndc.x;
      s.pointerY = ndc.y;
      s.pointerActive = true;

      // Detect horizontal swipe while dragging with pointer/touch
      if (isPointerDownRef.current && pointerDownPosRef.current) {
        const dx = e.clientX - pointerDownPosRef.current.x;
        const dy = e.clientY - pointerDownPosRef.current.y;
        if (Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          didSwipeRef.current = true;
          clearHold();
          const dir = Math.sign(dx);
          const mag = THREE.MathUtils.clamp(Math.abs(dx) / 160, 0.25, 1.0);
          s.headSwipeYaw = dir * mag * 0.82;
          s.headSwipePitch = THREE.MathUtils.clamp(-dy / 260, -0.35, 0.35);
          pointerDownPosRef.current.x = e.clientX;
          pointerDownPosRef.current.y = e.clientY;
          onInteraction({
            label: dir > 0 ? 'Head turned right' : 'Head turned left',
            color: s.activeSwatchHex,
          });
        }
      }

      // Throttled proximity blush raycast (~25fps) for smooth performance
      const now = performance.now();
      if (now - lastHoverCheckRef.current > 38) {
        lastHoverCheckRef.current = now;
        const hits = raycastChameleon();
        if (hits.length > 0) {
          hoverWorldPosTargetRef.current.copy(hits[0].point);
          hoveredStrengthTargetRef.current = 0.92;
          dom.style.cursor = 'pointer';
        } else {
          // Soft ambient proximity check on the vertical plane cutting through the chameleon
          raycaster.setFromCamera(ndc, camera);
          if (raycaster.ray.intersectPlane(_hoverPlane, _vec3B)) {
            const dx = Math.abs(_vec3B.x - assets.rig.root.position.x);
            const dy = Math.abs(_vec3B.y - (assets.rig.root.position.y + 0.75));
            const dist = Math.hypot(dx * 0.52, dy);
            if (dist < 1.95) {
              hoverWorldPosTargetRef.current.copy(_vec3B);
              hoveredStrengthTargetRef.current = THREE.MathUtils.clamp(1 - dist / 1.95, 0, 0.62);
            } else {
              hoveredStrengthTargetRef.current = 0;
            }
          }
          dom.style.cursor = 'default';
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      setNdcFromClient(e.clientX, e.clientY);
      const s = sharedStateRef.current;
      s.pointerX = ndc.x;
      s.pointerY = ndc.y;
      s.pointerActive = true;
      isPointerDownRef.current = true;
      didSwipeRef.current = false;
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY, time: performance.now() };

      const hits = raycastChameleon();
      if (hits.length > 0) {
        const region = hits[0].object.userData.region as string;
        if (region === 'body' || region === 'legs') {
          // Press-and-hold triggers defensive body inflation!
          if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = window.setTimeout(() => {
            s.isInflatingHold = true;
            s.inflateTarget = 1.0;
            const hex = triggerRipple(hits[0].point, '#f79628');
            onInteraction({
              label: 'Defensive inflation · hold active',
              color: hex,
              screenX: e.clientX,
              screenY: e.clientY,
            });
          }, 260);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasHoldingInflate = sharedStateRef.current.isInflatingHold;
      clearHold();
      isPointerDownRef.current = false;

      const downInfo = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (wasHoldingInflate || didSwipeRef.current || !downInfo) return;

      const elapsed = performance.now() - downInfo.time;
      if (elapsed > 450) return;

      setNdcFromClient(e.clientX, e.clientY);
      const hits = raycastChameleon();
      if (hits.length === 0) return;

      const hit = hits[0];
      const region = hit.object.userData.region as
        | 'body'
        | 'head'
        | 'tail'
        | 'leftEye'
        | 'rightEye'
        | 'legs';
      const s = sharedStateRef.current;

      if (region === 'tail') {
        s.tailToggleCurled = !s.tailToggleCurled;
        s.tailWhipImpulse = s.tailToggleCurled ? 0.55 : -0.6;
        const hex = triggerRipple(hit.point, s.tailToggleCurled ? '#3de0cb' : '#f5df4d');
        onInteraction({
          label: s.tailToggleCurled ? 'Tail curling inward' : 'Tail uncurling',
          color: hex,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else if (region === 'leftEye' || region === 'rightEye') {
        const eye = region === 'leftEye' ? assets.rig.leftEye : assets.rig.rightEye;
        eye.overrideTimer = 2.6;
        eye.overrideYaw = THREE.MathUtils.clamp(ndc.x * 0.95, -0.95, 0.95);
        eye.overridePitch = THREE.MathUtils.clamp(ndc.y * 0.65, -0.58, 0.58);
        s.nodImpulse = 0.22;
        const hex = triggerRipple(hit.point, '#f79628');
        onInteraction({
          label: region === 'leftEye' ? 'Left eye locked on touch' : 'Right eye locked on touch',
          color: hex,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else if (region === 'head') {
        s.nodImpulse = 0.42;
        s.headSwipeYaw += (Math.random() > 0.5 ? 1 : -1) * 0.3;
        const pal = CHAMELEON_PALETTES[s.rippleColorCycle % CHAMELEON_PALETTES.length];
        const hex = triggerRipple(hit.point, `#${pal.band.getHexString()}`);
        onInteraction({
          label: `Casque tapped · ${pal.name}`,
          color: hex,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else {
        // Body or legs tap: organic wave from exact touched 3D point!
        const pal = CHAMELEON_PALETTES[s.rippleColorCycle % CHAMELEON_PALETTES.length];
        const hex = triggerRipple(hit.point, `#${pal.band.getHexString()}`);
        s.crouchImpulse = 0.28;
        onInteraction({
          label: `Chromatic ripple · ${pal.name}`,
          color: hex,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      }
    };

    const onPointerLeave = () => {
      sharedStateRef.current.pointerActive = false;
      hoveredStrengthTargetRef.current = 0;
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

  // Helper to update a single eye turret independently toward a target
  const aimEyeTurret = (
    eye: ChameleonRig['leftEye'],
    targetWorld: THREE.Vector3,
    dt: number,
    idlePhase: number,
    isInflated: number
  ) => {
    let wantYaw = 0;
    let wantPitch = 0;

    if (eye.overrideTimer > 0) {
      eye.overrideTimer = Math.max(0, eye.overrideTimer - dt);
      wantYaw = eye.overrideYaw;
      wantPitch = eye.overridePitch;
    } else if (sharedStateRef.current.pointerActive) {
      // Transform world target into eye mount local frame (where +Z is resting pupil axis)
      eye.turret.parent!.getWorldPosition(_vec3C);
      _eyeLocalDir.copy(targetWorld).sub(_vec3C).normalize();
      eye.turret.parent!.getWorldQuaternion(_quatA).invert();
      _eyeLocalDir.applyQuaternion(_quatA);

      wantYaw = THREE.MathUtils.clamp(
        Math.atan2(_eyeLocalDir.x, Math.max(0.25, _eyeLocalDir.z)),
        -0.88,
        0.88
      );
      wantPitch = THREE.MathUtils.clamp(
        Math.asin(THREE.MathUtils.clamp(_eyeLocalDir.y, -0.82, 0.82)),
        -0.58,
        0.58
      );
    } else {
      // Authentic independent chameleon micro-saccades when idle
      wantYaw = Math.sin(idlePhase * 0.65) * 0.36 + Math.sin(idlePhase * 1.9) * 0.08;
      wantPitch = Math.cos(idlePhase * 0.52) * 0.18;
    }

    const dampLambda = eye.overrideTimer > 0 ? 11 : 5.8;
    eye.currentYaw = THREE.MathUtils.damp(eye.currentYaw, wantYaw, dampLambda, dt);
    eye.currentPitch = THREE.MathUtils.damp(eye.currentPitch, wantPitch, dampLambda, dt);
    eye.turret.rotation.set(-eye.currentPitch, eye.currentYaw, 0);

    // Subtle pupil dilation during defensive alert or direct eye tap
    const pupilScale =
      1.0 + isInflated * 0.28 + (eye.overrideTimer > 1.8 ? 0.22 : 0.0);
    eye.pupilMesh.scale.setScalar(
      THREE.MathUtils.damp(eye.pupilMesh.scale.x, pupilScale, 8, dt)
    );
  };

  // Main real-time animation loop (zero GC!)
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.getElapsedTime();
    const s = sharedStateRef.current;
    const { rig, branch, uniforms } = assets;

    // 1. Smoothly damp scroll progress (reverses seamlessly when scrolling back!)
    s.smoothScroll = THREE.MathUtils.damp(s.smoothScroll, s.scrollProgress, 5.2, dt);
    const sp = s.smoothScroll;

    // 2. Smoothly decay additive tap/swipe impulses back toward scroll pose
    s.headSwipeYaw = THREE.MathUtils.damp(s.headSwipeYaw, 0, 2.2, dt);
    s.headSwipePitch = THREE.MathUtils.damp(s.headSwipePitch, 0, 2.4, dt);
    s.nodImpulse = THREE.MathUtils.damp(s.nodImpulse, 0, 5.4, dt);
    s.crouchImpulse = THREE.MathUtils.damp(s.crouchImpulse, 0, 5.8, dt);
    s.tailWhipImpulse = THREE.MathUtils.damp(s.tailWhipImpulse, 0, 3.6, dt);

    // Defensive inflation spring (fast puff-up, slow natural exhale relaxation!)
    const infLambda = s.inflateTarget > s.inflateCurrent ? 6.5 : 1.7;
    s.inflateCurrent = THREE.MathUtils.damp(s.inflateCurrent, s.inflateTarget, infLambda, dt);
    const jawTarget = s.inflateCurrent * 0.36;
    s.jawOpenCurrent = THREE.MathUtils.damp(s.jawOpenCurrent, jawTarget, infLambda, dt);

    // Tail toggle smooth offset
    const tailToggleGoal = s.tailToggleCurled ? 0 : -0.78;
    s.tailToggleOffset = THREE.MathUtils.damp(s.tailToggleOffset, tailToggleGoal, 3.6, dt);

    // 3. Position chameleon along the curved mossy branch (crawls gracefully forward & back with scroll!)
    const bodyX = THREE.MathUtils.lerp(-0.95, 1.05, sp);
    const branchTop = branch.getBranchTopAtX(bodyX);
    const aheadTop = branch.getBranchTopAtX(bodyX + 0.45);
    const branchSlope = Math.atan2(aheadTop.y - branchTop.y, 0.45);

    // Characteristic gentle chameleon forward-back rocking sway while walking
    const gaitPhase = sp * Math.PI * 10.0;
    const walkBob = Math.abs(Math.sin(gaitPhase)) * 0.045;
    const breathWave = s.reducedMotion ? 0 : Math.sin(t * 1.45) * 0.5 + 0.5;
    const crouchDrop = s.crouchImpulse * 0.14;

    rig.root.position.set(
      bodyX,
      branchTop.y + 0.99 + walkBob - crouchDrop,
      branchTop.z
    );
    // Subtle orientation sweep along the branch + slight dramatic lean across chapters
    rig.root.rotation.set(
      Math.sin(sp * Math.PI * 2) * 0.045,
      Math.sin(sp * Math.PI) * 0.16,
      branchSlope - s.crouchImpulse * 0.06
    );

    // Subtle body roll sway
    rig.torsoGroup.rotation.x = Math.sin(gaitPhase * 0.5) * 0.04;
    rig.torsoGroup.rotation.z =
      Math.sin(t * 0.9) * 0.015 + s.inflateCurrent * 0.055;

    // 4. Neck & Head orientation (scroll base + mouse follow + horizontal swipe!)
    const scrollHeadYaw =
      Math.sin(sp * Math.PI * 2.0) * 0.34 - (sp > 0.35 && sp < 0.65 ? 0.36 : 0);
    const scrollHeadPitch = Math.cos(sp * Math.PI * 2.0) * 0.09;

    const ptrHeadYaw = s.pointerActive ? s.pointerX * 0.24 : 0;
    const ptrHeadPitch = s.pointerActive ? s.pointerY * 0.14 : 0;

    const targetNeckYaw = scrollHeadYaw * 0.42 + s.headSwipeYaw * 0.42 + ptrHeadYaw * 0.32;
    const targetHeadYaw = scrollHeadYaw * 0.58 + s.headSwipeYaw * 0.58 + ptrHeadYaw * 0.68;
    const targetHeadPitch =
      scrollHeadPitch + s.headSwipePitch + ptrHeadPitch - s.nodImpulse * 0.34 + s.inflateCurrent * 0.16;

    rig.neckGroup.rotation.y = THREE.MathUtils.damp(rig.neckGroup.rotation.y, targetNeckYaw, 5.2, dt);
    rig.headGroup.rotation.y = THREE.MathUtils.damp(rig.headGroup.rotation.y, targetHeadYaw, 6.0, dt);
    rig.headGroup.rotation.z = THREE.MathUtils.damp(rig.headGroup.rotation.z, targetHeadPitch, 6.0, dt);
    rig.jawGroup.rotation.z = -s.jawOpenCurrent;

    // 5. Independent Eyeball Turrets tracking cursor in 3D space
    ndcRef.current.set(s.pointerX, s.pointerY);
    raycasterRef.current.setFromCamera(ndcRef.current, camera);
    raycasterRef.current.ray.at(3.6, _eyeTargetWorld);

    aimEyeTurret(rig.leftEye, _eyeTargetWorld, dt, t * 0.9 + 1.4, s.inflateCurrent);
    aimEyeTurret(rig.rightEye, _eyeTargetWorld, dt, t * 1.07 + 4.1, s.inflateCurrent);

    // 6. Articulated Crawling Gait (opposite pairs move together, fully reversible!)
    rig.limbs.forEach((limb) => {
      const p = gaitPhase + limb.phaseOffset;
      const swing = Math.sin(p) * 0.36;
      const lift = Math.max(0, Math.cos(p)) * 0.28;
      // Front elbows bend backward, rear knees bend forward (true reptile anatomy!)
      const isFront = limb.position === 'front';
      const baseShoulderAngle = isFront ? 0.26 : -0.22;
      const baseKneeAngle = isFront ? -0.52 : 0.48;

      limb.hip.rotation.z = baseShoulderAngle + swing + s.crouchImpulse * (isFront ? 0.18 : -0.18);
      limb.knee.rotation.z = baseKneeAngle - lift * (isFront ? 0.85 : -0.85) - swing * 0.32;
      limb.foot.rotation.z = -(limb.hip.rotation.z + limb.knee.rotation.z) + branchSlope * 0.5;
    });

    // 7. 18-Segment Prehensile Logarithmic Spiral Tail
    // Scroll curls & uncurls dynamically across chapters + tap toggle offset
    const scrollCoil =
      0.86 -
      Math.sin(sp * Math.PI * 1.15) * 0.34 +
      Math.max(0, sp - 0.68) * 0.95;
    const finalCoil = THREE.MathUtils.clamp(
      scrollCoil + s.tailToggleOffset + s.tailWhipImpulse * 0.38,
      0.1,
      1.26
    );
    const swayTail = s.reducedMotion ? 0 : Math.sin(t * 0.85) * 0.018;

    rig.tailSegments.forEach((seg, idx) => {
      const frac = idx / (rig.tailSegments.length - 1);
      // Tighter curl toward tip = authentic Fibonacci/logarithmic chameleon coil!
      const perSegCurl = (0.14 + frac * 0.34) * finalCoil + swayTail;
      // Curl gracefully downward & forward under the branch (+Z rotation in -X frame)
      seg.rotation.z = THREE.MathUtils.damp(seg.rotation.z, perSegCurl, 6.2, dt);
      seg.rotation.y = Math.sin(t * 0.55 + idx * 0.25) * 0.014;
    });

    // 8. Skin Chromatic Timeline + Defensive Warning Blend + Organic Ripple Updates
    const activePal = sampleChameleonPalette(
      sp,
      _colorBase,
      _colorBand,
      _colorCrest,
      _colorBelly,
      _colorInter
    );

    if (s.inflateCurrent > 0.01) {
      const d = s.inflateCurrent * 0.88;
      _colorBase.lerp(DEFENSIVE_PALETTE.base, d);
      _colorBand.lerp(DEFENSIVE_PALETTE.band, d);
      _colorCrest.lerp(DEFENSIVE_PALETTE.crest, d);
      _colorBelly.lerp(DEFENSIVE_PALETTE.belly, d);
      _colorInter.lerp(DEFENSIVE_PALETTE.interstitial, d);
    }

    uniforms.uTime.value = t;
    uniforms.uBaseColor.value.copy(_colorBase);
    uniforms.uBandColor.value.copy(_colorBand);
    uniforms.uCrestColor.value.copy(_colorCrest);
    uniforms.uBellyColor.value.copy(_colorBelly);
    uniforms.uInterstitialColor.value.copy(_colorInter);
    uniforms.uBreath.value = breathWave;
    uniforms.uInflate.value = s.inflateCurrent;

    // Smooth hover proximity blush on 3D scales
    uniforms.uHoverPos.value.lerp(hoverWorldPosTargetRef.current, Math.min(1, dt * 10));
    uniforms.uHoverStrength.value = THREE.MathUtils.damp(
      uniforms.uHoverStrength.value,
      hoveredStrengthTargetRef.current,
      6.5,
      dt
    );
    uniforms.uHoverColor.value.copy(
      CHAMELEON_PALETTES[(Math.floor(sp * 4) + 1) % CHAMELEON_PALETTES.length].band
    );

    // Advance expanding organic ripple ring buffer
    for (let i = 0; i < MAX_RIPPLES; i++) {
      if (uniforms.uRippleStrengths.value[i] > 0.001) {
        uniforms.uRippleTimes.value[i] += dt;
        if (uniforms.uRippleTimes.value[i] > 4.2) {
          uniforms.uRippleStrengths.value[i] = 0;
        }
      }
    }

    // Throttled swatch update to minimal UI header/chapter label
    const swatchKey = activePal.hexSwatch;
    if (swatchKey !== lastSwatchRef.current) {
      lastSwatchRef.current = swatchKey;
      s.activeSwatchHex = activePal.hexSwatch;
      s.activePaletteName = activePal.name;
      onSwatchUpdate(activePal.hexSwatch, activePal.name);
    }

    // 9. Subtle organic environment motion (leaves sway + pollen drifts)
    if (!s.reducedMotion) {
      branch.leavesGroup.children.forEach((leaf) => {
        const base = leaf.userData.baseRotZ as number;
        const phase = leaf.userData.swayPhase as number;
        leaf.rotation.z = base + Math.sin(t * 0.65 + phase) * 0.032;
      });
      branch.pollenPoints.rotation.y = t * 0.018;
      branch.pollenPoints.position.y = Math.sin(t * 0.35) * 0.18;
    }

    // 10. Cinematic camera choreography tracking the chameleon + subtle mouse parallax
    const aspect = size.width / Math.max(1, size.height);
    sampleCameraPose(sp, aspect, _camPosTarget, _camLookTarget);
    // Shift look slightly right/left around the chameleon smoothly
    _camLookTarget.x += bodyX * 0.38;
    _camPosTarget.x += bodyX * 0.38;

    if (s.pointerActive && !s.reducedMotion) {
      _camPosTarget.x += s.pointerX * 0.28;
      _camPosTarget.y += s.pointerY * 0.16;
    }

    camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPosTarget.x, 4.2, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPosTarget.y, 4.2, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPosTarget.z, 4.2, dt);

    _camLookCurrent.x = THREE.MathUtils.damp(_camLookCurrent.x, _camLookTarget.x, 4.6, dt);
    _camLookCurrent.y = THREE.MathUtils.damp(_camLookCurrent.y, _camLookTarget.y, 4.6, dt);
    _camLookCurrent.z = THREE.MathUtils.damp(_camLookCurrent.z, _camLookTarget.z, 4.6, dt);
    camera.lookAt(_camLookCurrent);
  });

  return (
    <>
      {/* 3-Point Warm/Cool Cinematic Rainforest Studio Lighting Rig */}
      <hemisphereLight args={['#a4d4c6', '#1e1912', 0.85]} />

      {/* Warm golden canopy Key Light with crisp soft shadows */}
      <directionalLight
        position={[4.8, 7.5, 5.2]}
        intensity={2.65}
        color="#ffefd4"
        castShadow={!isSoftwareGl}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-6.5}
        shadow-camera-right={6.5}
        shadow-camera-top={5.5}
        shadow-camera-bottom={-3.5}
        shadow-camera-near={1}
        shadow-camera-far={22}
        shadow-bias={-0.0005}
        shadow-normalBias={0.025}
      />

      {/* Cool jade-teal Rim/Backlight tracing the serrated dorsal crest & casque */}
      <directionalLight position={[-4.5, 4.2, -5.0]} intensity={1.85} color="#7ce3d2" />

      {/* Subtle warm bounce light from below the branch */}
      <directionalLight position={[1.2, -2.5, 2.8]} intensity={0.48} color="#9e8762" />

      {/* Hero subject & natural mossy branch environment */}
      <primitive object={assets.branch.group} />
      <primitive object={assets.rig.root} />
    </>
  );
};

interface ChameleonSceneProps {
  sharedStateRef: React.MutableRefObject<ChameleonSharedState>;
  onInteraction: (evt: Omit<InteractionEvent, 'id'>) => void;
  onSwatchUpdate: (hex: string, name: string) => void;
  resetSignal: number;
}

export const ChameleonScene: React.FC<ChameleonSceneProps> = ({
  sharedStateRef,
  onInteraction,
  onSwatchUpdate,
  resetSignal,
}) => {
  const isSoftwareGl = useMemo(() => detectSoftwareGl(), []);
  const [contextLost, setContextLost] = useState(false);

  if (contextLost) {
    return (
      <div
        className="fixed inset-0 z-0 flex items-center justify-center bg-[#0b110f] text-center px-6"
        aria-label="3D viewport fallback"
      >
        <div className="max-w-md space-y-2">
          <p className="font-display text-2xl text-[#f4f3ee]">Graphics context paused</p>
          <p className="text-sm text-[#99a89f]">
            Reload or return to this tab to restore the interactive chameleon scene.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-0 touch-pan-y select-none">
      <Canvas
        shadows={!isSoftwareGl}
        dpr={isSoftwareGl ? 1 : [1, 2]}
        camera={{ fov: 36, near: 0.1, far: 60, position: [0.35, 1.35, 6.25] }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          alpha: false,
        }}
        onCreated={({ gl }) => {
          const canvas = gl.domElement;
          const handleLost = (ev: Event) => {
            ev.preventDefault();
            setContextLost(true);
          };
          const handleRestored = () => {
            setContextLost(false);
          };
          canvas.addEventListener('webglcontextlost', handleLost, false);
          canvas.addEventListener('webglcontextrestored', handleRestored, false);
        }}
      >
        <ChameleonWorld
          sharedStateRef={sharedStateRef}
          isSoftwareGl={isSoftwareGl}
          onInteraction={onInteraction}
          onSwatchUpdate={onSwatchUpdate}
          resetSignal={resetSignal}
        />
      </Canvas>
    </div>
  );
};
