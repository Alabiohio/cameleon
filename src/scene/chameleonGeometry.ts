import * as THREE from 'three';
import { createChameleonSkinMaterial, type ChameleonShaderUniforms } from './chameleonShader';
import type { ChameleonTextureSet } from './textures';

export interface LimbRig {
  side: 'left' | 'right';
  position: 'front' | 'back';
  hip: THREE.Group;
  knee: THREE.Group;
  foot: THREE.Group;
  baseHipPos: THREE.Vector3;
  phaseOffset: number;
}

export interface EyeRig {
  side: 'left' | 'right';
  turret: THREE.Group;
  pupilMesh: THREE.Mesh;
  baseLocalPos: THREE.Vector3;
  baseDir: THREE.Vector3;
  currentYaw: number;
  currentPitch: number;
  overrideTimer: number;
  overrideYaw: number;
  overridePitch: number;
}

export interface ChameleonRig {
  root: THREE.Group;
  torsoGroup: THREE.Group;
  neckGroup: THREE.Group;
  headGroup: THREE.Group;
  jawGroup: THREE.Group;
  leftEye: EyeRig;
  rightEye: EyeRig;
  limbs: LimbRig[];
  tailRoot: THREE.Group;
  tailSegments: THREE.Group[];
  dorsalSpines: THREE.InstancedMesh;
  throatSpines: THREE.InstancedMesh;
  interactiveMeshes: THREE.Mesh[];
  skinMaterials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  dispose: () => void;
}

/**
 * Helper to loft an organic closed-ended cross-section tube with custom per-vertex inflation weight.
 */
function buildLoftedGeometry(
  stations: number,
  rings: number,
  samplePoint: (
    u: number,
    theta: number,
    outPos: THREE.Vector3,
    outInflate: { value: number }
  ) => void,
  flipWinding = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const inflateWeights: number[] = [];
  const indices: number[] = [];
  const tmpPos = new THREE.Vector3();
  const tmpInflate = { value: 0 };

  for (let i = 0; i <= stations; i++) {
    const u = i / stations;
    for (let j = 0; j <= rings; j++) {
      const v = j / rings;
      const theta = v * Math.PI * 2;
      samplePoint(u, theta, tmpPos, tmpInflate);
      positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
      uvs.push(u, v);
      inflateWeights.push(tmpInflate.value);
    }
  }

  const rowStride = rings + 1;
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < rings; j++) {
      const a = i * rowStride + j;
      const b = (i + 1) * rowStride + j;
      const c = (i + 1) * rowStride + (j + 1);
      const d = i * rowStride + (j + 1);
      if (flipWinding) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aInflateWeight', new THREE.Float32BufferAttribute(inflateWeights, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds a default aInflateWeight = 0 attribute to non-torso geometries using the shared skin shader.
 */
function ensureInflateAttribute(geo: THREE.BufferGeometry, value = 0): THREE.BufferGeometry {
  if (!geo.getAttribute('aInflateWeight')) {
    const count = geo.getAttribute('position').count;
    const arr = new Float32Array(count);
    arr.fill(value);
    geo.setAttribute('aInflateWeight', new THREE.BufferAttribute(arr, 1));
  }
  return geo;
}

function tagInteractive(
  mesh: THREE.Mesh,
  region: 'body' | 'head' | 'tail' | 'leftEye' | 'rightEye' | 'legs',
  list: THREE.Mesh[]
) {
  mesh.userData.region = region;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  list.push(mesh);
}

/**
 * Builds an articulated, multi-part Panther Chameleon (Furcifer pardalis).
 * Local coords: +X forward (snout), +Y dorsal (up), +Z right flank (viewer side).
 */
export function buildChameleonRig(
  textures: ChameleonTextureSet,
  uniforms: ChameleonShaderUniforms
): ChameleonRig {
  const root = new THREE.Group();
  root.name = 'chameleonRoot';

  const geometries: THREE.BufferGeometry[] = [];
  const skinMaterials: THREE.Material[] = [];
  const interactiveMeshes: THREE.Mesh[] = [];

  // Main body skin (supports vertex breathing & inflation)
  const torsoSkinMat = createChameleonSkinMaterial(textures, uniforms, {
    roughness: 0.72,
    clearcoat: 0.3,
    normalScale: 1.35,
    enableInflation: true,
  });
  skinMaterials.push(torsoSkinMat);

  // Secondary limb / tail / head skin (slightly crisper scales)
  const limbSkinMat = createChameleonSkinMaterial(textures, uniforms, {
    roughness: 0.68,
    clearcoat: 0.28,
    normalScale: 1.2,
    enableInflation: false,
  });
  skinMaterials.push(limbSkinMat);

  // Crest & casque keratinized scale finish (slightly glossier contrast)
  const crestMat = createChameleonSkinMaterial(textures, uniforms, {
    roughness: 0.44,
    clearcoat: 0.52,
    normalScale: 0.9,
    enableInflation: false,
  });
  skinMaterials.push(crestMat);

  // Eyelid turret fleshy wrinkled ring
  const eyelidMat = createChameleonSkinMaterial(textures, uniforms, {
    roughness: 0.58,
    clearcoat: 0.38,
    normalScale: 1.45,
    enableInflation: false,
  });
  skinMaterials.push(eyelidMat);

  // Glossy cornea & iris materials
  const irisMat = new THREE.MeshPhysicalMaterial({
    map: textures.irisMap,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  skinMaterials.push(irisMat);

  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.02,
    metalness: 0.0,
    transparent: true,
    opacity: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    depthWrite: false,
  });
  skinMaterials.push(corneaMat);

  const clawMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d2c29d'),
    roughness: 0.38,
    metalness: 0.08,
  });
  skinMaterials.push(clawMat);

  const mouthInnerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#692329'),
    roughness: 0.52,
    metalness: 0.0,
  });
  skinMaterials.push(mouthInnerMat);

  // ==========================================================
  // 1. TORSO — Laterally compressed arched chameleon body
  // ==========================================================
  const torsoGroup = new THREE.Group();
  torsoGroup.name = 'torsoGroup';
  root.add(torsoGroup);

  const torsoGeo = buildLoftedGeometry(52, 36, (u, theta, outPos, outInflate) => {
    // u: 0 = tail base (-X), 1 = neck junction (+X)
    const x = THREE.MathUtils.lerp(-1.46, 1.38, u);
    // Smooth teardrop capsule profile tapering at pelvis and neck
    const endTaper = Math.pow(Math.sin(Math.PI * THREE.MathUtils.clamp(u, 0.002, 0.998)), 0.58);
    // Fuller chest toward front (+X)
    const chestBulge = 0.78 + 0.34 * Math.sin(u * Math.PI * 0.85 + 0.25);

    // Tall laterally compressed leaf-like body (real chameleon anatomy!)
    const ry = 0.72 * endTaper * chestBulge;
    const rz = 0.44 * endTaper * (0.85 + 0.28 * Math.sin(u * Math.PI));

    // Arched spine height curve
    const spineArch = Math.sin(u * Math.PI) * 0.26 - 0.06 * (1 - u);

    const cosT = Math.cos(theta); // +1 top (dorsal), -1 bottom (ventral)
    const sinT = Math.sin(theta); // +1 right flank (+Z), -1 left flank (-Z)

    // Subtle sharp dorsal ridge keel & gentle rounded belly
    const keelPinch = cosT > 0 ? Math.pow(1 - Math.abs(cosT), 0.78) * Math.sign(sinT) : sinT;
    const topPinch = cosT > 0.65 ? Math.pow((cosT - 0.65) / 0.35, 1.4) * 0.1 : 0;

    // Slight ribcage contour ripples along flank
    const ribRipple = Math.sin(u * Math.PI * 10) * 0.012 * Math.max(0, 1 - Math.abs(cosT));

    // Slight gular chest drop near u = 0.76..0.95
    const chestDrop = Math.exp(-Math.pow((u - 0.82) * 5.2, 2)) * (cosT < 0 ? Math.abs(cosT) * 0.14 : 0);

    outPos.set(x, spineArch + cosT * ry + topPinch - chestDrop, (keelPinch * rz) + Math.sign(sinT) * ribRipple);

    // Inflation mask peaks at mid-body flanks & chest, fades cleanly at neck & tail roots
    const longMask = Math.sin(Math.PI * u);
    const flankMask = Math.pow(Math.max(0, 1 - Math.abs(cosT - 0.05) * 0.88), 0.9);
    outInflate.value = longMask * longMask * flankMask;
  });
  geometries.push(torsoGeo);

  const torsoMesh = new THREE.Mesh(torsoGeo, torsoSkinMat);
  torsoMesh.name = 'torsoMesh';
  tagInteractive(torsoMesh, 'body', interactiveMeshes);
  torsoGroup.add(torsoMesh);

  // Subtle dorsal crest serrated conical spines via InstancedMesh
  const spineCount = 28;
  const spineGeo = ensureInflateAttribute(new THREE.ConeGeometry(0.05, 0.18, 7));
  geometries.push(spineGeo);
  const dorsalSpines = new THREE.InstancedMesh(spineGeo, crestMat, spineCount);
  dorsalSpines.castShadow = true;
  dorsalSpines.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spineCount; i++) {
    const u = THREE.MathUtils.lerp(0.07, 0.93, i / (spineCount - 1));
    const x = THREE.MathUtils.lerp(-1.46, 1.38, u);
    const endTaper = Math.pow(Math.sin(Math.PI * u), 0.58);
    const chestBulge = 0.78 + 0.34 * Math.sin(u * Math.PI * 0.85 + 0.25);
    const ry = 0.72 * endTaper * chestBulge;
    const spineArch = Math.sin(u * Math.PI) * 0.26 - 0.06 * (1 - u);
    const scaleY = (0.48 + 0.72 * Math.sin(Math.PI * u)) * (i % 2 === 0 ? 1.0 : 0.82);

    dummy.position.set(x, spineArch + ry + 0.08 * scaleY, 0);
    dummy.rotation.set(0, 0, -0.22 - (1 - u) * 0.28);
    dummy.scale.set(0.68, scaleY, 0.52);
    dummy.updateMatrix();
    dorsalSpines.setMatrixAt(i, dummy.matrix);
  }
  dorsalSpines.computeBoundingSphere();
  torsoGroup.add(dorsalSpines);

  // Ventral belly ridge bead spines
  const bellyCount = 16;
  const throatSpines = new THREE.InstancedMesh(spineGeo, crestMat, bellyCount);
  for (let i = 0; i < bellyCount; i++) {
    const u = THREE.MathUtils.lerp(0.28, 0.92, i / (bellyCount - 1));
    const x = THREE.MathUtils.lerp(-1.46, 1.38, u);
    const endTaper = Math.pow(Math.sin(Math.PI * u), 0.58);
    const chestBulge = 0.78 + 0.34 * Math.sin(u * Math.PI * 0.85 + 0.25);
    const ry = 0.72 * endTaper * chestBulge;
    const spineArch = Math.sin(u * Math.PI) * 0.26 - 0.06 * (1 - u);
    const chestDrop = Math.exp(-Math.pow((u - 0.82) * 5.2, 2)) * 0.14;
    const s = 0.32 + 0.28 * Math.pow(u, 2);

    dummy.position.set(x, spineArch - ry - chestDrop - 0.02, 0);
    dummy.rotation.set(0, 0, Math.PI + 0.35);
    dummy.scale.set(0.48, s, 0.38);
    dummy.updateMatrix();
    throatSpines.setMatrixAt(i, dummy.matrix);
  }
  throatSpines.computeBoundingSphere();
  torsoGroup.add(throatSpines);

  // ==========================================================
  // 2. NECK, HEAD, CASQUE, JAW & INDEPENDENT TURRET EYES
  // ==========================================================
  const neckGroup = new THREE.Group();
  neckGroup.name = 'neckGroup';
  neckGroup.position.set(1.26, 0.26, 0);
  torsoGroup.add(neckGroup);

  const neckGeo = buildLoftedGeometry(14, 24, (u, theta, outPos, outInflate) => {
    const x = THREE.MathUtils.lerp(-0.18, 0.42, u);
    const ry = THREE.MathUtils.lerp(0.46, 0.42, u);
    const rz = THREE.MathUtils.lerp(0.32, 0.30, u);
    outPos.set(x, Math.cos(theta) * ry + u * 0.06, Math.sin(theta) * rz);
    outInflate.value = Math.sin(u * Math.PI) * 0.28 * Math.max(0, -Math.cos(theta));
  });
  geometries.push(neckGeo);
  const neckMesh = new THREE.Mesh(neckGeo, torsoSkinMat);
  tagInteractive(neckMesh, 'head', interactiveMeshes);
  neckGroup.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.name = 'headGroup';
  headGroup.position.set(0.34, 0.08, 0);
  neckGroup.add(headGroup);

  // Sculpted angular reptilian skull & snout
  const skullGeo = buildLoftedGeometry(28, 28, (u, theta, outPos, outInflate) => {
    // u: 0 = rear skull (-0.18), 1 = snout tip (+1.06)
    const x = THREE.MathUtils.lerp(-0.22, 1.06, u);
    const tipTaper = Math.pow(Math.max(0.002, 1 - Math.pow(u, 2.15)), 0.52);
    const backTaper = Math.pow(Math.min(1, u * 5.2 + 0.08), 0.45);
    const profile = tipTaper * backTaper;

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Flat top skull slope tapering to snout
    const heightScale = THREE.MathUtils.lerp(0.48, 0.22, Math.pow(u, 1.1));
    const widthScale = THREE.MathUtils.lerp(0.40, 0.14, Math.pow(u, 1.15));

    // Prominent lateral brow ridges over the eyes (around u = 0.25..0.55)
    const browBump =
      Math.exp(-Math.pow((u - 0.36) * 4.2, 2)) *
      Math.max(0, cosT) *
      Math.pow(Math.abs(sinT), 1.2) *
      0.095;

    // Slight snout tip upturned nose ridge
    const noseRidge = Math.exp(-Math.pow((u - 0.9) * 8, 2)) * Math.max(0, cosT) * 0.035;

    // Flatten ventral side slightly for crisp upper jaw line
    const yRaw = cosT > 0 ? cosT * heightScale + noseRidge : cosT * heightScale * 0.55;
    const zRaw = sinT * widthScale;

    outPos.set(x, yRaw * profile + browBump + 0.06 * (1 - u), zRaw * profile);
    outInflate.value = 0;
  });
  geometries.push(skullGeo);
  const skullMesh = new THREE.Mesh(skullGeo, limbSkinMat);
  tagInteractive(skullMesh, 'head', interactiveMeshes);
  headGroup.add(skullMesh);

  // Iconic Panther Chameleon swept-back Casque (helmet crest)
  const casqueShape = new THREE.Shape();
  casqueShape.moveTo(0.32, 0.22);
  casqueShape.quadraticCurveTo(0.08, 0.62, -0.32, 0.72);
  casqueShape.quadraticCurveTo(-0.56, 0.72, -0.52, 0.44);
  casqueShape.quadraticCurveTo(-0.4, 0.18, -0.1, 0.05);
  casqueShape.lineTo(0.32, 0.22);

  const casqueGeo = ensureInflateAttribute(
    new THREE.ExtrudeGeometry(casqueShape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 2,
      bevelSize: 0.08,
      bevelThickness: 0.08,
    })
  );
  casqueGeo.translate(0, 0, -0.13);
  geometries.push(casqueGeo);
  const casqueMesh = new THREE.Mesh(casqueGeo, crestMat);
  casqueMesh.rotation.z = -0.12;
  casqueMesh.position.set(0.02, 0.14, 0);
  tagInteractive(casqueMesh, 'head', interactiveMeshes);
  headGroup.add(casqueMesh);

  // Lateral parietal brow ridge arches framing each side of the face
  [-1, 1].forEach((s) => {
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 0.66, s * 0.12),
      new THREE.Vector3(-0.02, 0.44, s * 0.28),
      new THREE.Vector3(0.38, 0.26, s * 0.26),
      new THREE.Vector3(0.76, 0.12, s * 0.12),
    ]);
    const browGeo = ensureInflateAttribute(new THREE.TubeGeometry(browCurve, 18, 0.052, 10, false));
    geometries.push(browGeo);
    const browMesh = new THREE.Mesh(browGeo, crestMat);
    tagInteractive(browMesh, 'head', interactiveMeshes);
    headGroup.add(browMesh);
  });

  // Articulated lower jaw & gular throat pouch
  const jawGroup = new THREE.Group();
  jawGroup.name = 'jawGroup';
  jawGroup.position.set(0.06, -0.09, 0);
  headGroup.add(jawGroup);

  const jawGeo = buildLoftedGeometry(20, 22, (u, theta, outPos, outInflate) => {
    const x = THREE.MathUtils.lerp(-0.14, 0.96, u);
    const taper = Math.pow(Math.max(0.002, 1 - Math.pow(u, 2.0)), 0.54);
    const back = Math.pow(Math.min(1, u * 4.5 + 0.1), 0.42);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const gularPouch = Math.exp(-Math.pow((u - 0.34) * 3.1, 2)) * Math.max(0, -cosT) * 0.19;
    const ry = THREE.MathUtils.lerp(0.24, 0.11, u) * taper * back;
    const rz = THREE.MathUtils.lerp(0.31, 0.12, u) * taper * back;
    const y = cosT > 0 ? cosT * 0.05 * taper : cosT * ry - gularPouch;

    outPos.set(x, y, sinT * rz);
    // Throat pouch puffs dramatically downward when inflating defensively!
    outInflate.value = Math.max(0, -cosT) * Math.exp(-Math.pow((u - 0.36) * 2.8, 2)) * 1.15;
  });
  geometries.push(jawGeo);
  const jawMesh = new THREE.Mesh(jawGeo, torsoSkinMat);
  tagInteractive(jawMesh, 'head', interactiveMeshes);
  jawGroup.add(jawMesh);

  // Subtle dark mouth interior visible when jaw opens defensively
  const mouthGeo = new THREE.BoxGeometry(0.76, 0.07, 0.24);
  geometries.push(mouthGeo);
  const mouthMesh = new THREE.Mesh(mouthGeo, mouthInnerMat);
  mouthMesh.position.set(0.36, 0.01, 0);
  jawGroup.add(mouthMesh);

  // Gular chin beard spikes
  const chinSpikeCount = 8;
  const chinSpines = new THREE.InstancedMesh(spineGeo, crestMat, chinSpikeCount);
  for (let i = 0; i < chinSpikeCount; i++) {
    const t = i / (chinSpikeCount - 1);
    const x = THREE.MathUtils.lerp(-0.02, 0.62, t);
    const y = -0.22 + t * 0.08 - Math.sin(t * Math.PI) * 0.11;
    dummy.position.set(x, y, 0);
    dummy.rotation.set(0, 0, Math.PI + 0.45);
    dummy.scale.set(0.42, 0.56 - t * 0.18, 0.36);
    dummy.updateMatrix();
    chinSpines.setMatrixAt(i, dummy.matrix);
  }
  chinSpines.computeBoundingSphere();
  jawGroup.add(chinSpines);

  // ==========================================================
  // Independent Eye Turrets (Conical fleshy lids + glossy iris)
  // Oriented with local +Z facing outward through the pupil!
  // ==========================================================
  const turretProfile = [
    new THREE.Vector2(0.24, -0.09),
    new THREE.Vector2(0.245, -0.02),
    new THREE.Vector2(0.215, 0.05),
    new THREE.Vector2(0.175, 0.115),
    new THREE.Vector2(0.135, 0.165),
    new THREE.Vector2(0.086, 0.195),
    new THREE.Vector2(0.072, 0.18),
    new THREE.Vector2(0.078, 0.11),
  ];
  const turretGeo = ensureInflateAttribute(new THREE.LatheGeometry(turretProfile, 28));
  turretGeo.rotateX(Math.PI / 2); // Align lathe axis (+Y) to local +Z forward!
  geometries.push(turretGeo);

  // Curved iris disc + glossy cornea dome oriented strictly forward along local +Z
  const eyeballGeo = new THREE.SphereGeometry(0.105, 24, 24);
  geometries.push(eyeballGeo);

  const irisDiscGeo = new THREE.CircleGeometry(0.078, 28);
  geometries.push(irisDiscGeo);

  const corneaGeo = new THREE.SphereGeometry(0.106, 24, 24);
  geometries.push(corneaGeo);

  const pupilGeo = new THREE.CircleGeometry(0.032, 20);
  const pupilMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#020303') });
  const eyeScleraMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#18211b'),
    roughness: 0.42,
    metalness: 0.05,
  });
  geometries.push(pupilGeo);
  skinMaterials.push(pupilMat, eyeScleraMat);

  function buildEye(side: 'left' | 'right'): EyeRig {
    const signZ = side === 'right' ? 1 : -1;
    const baseLocalPos = new THREE.Vector3(0.28, 0.16, signZ * 0.28);
    // Outward lateral default direction slightly angled forward
    const baseDir = new THREE.Vector3(0.25, 0.06, signZ).normalize();

    const mount = new THREE.Group();
    mount.name = `${side}EyeMount`;
    mount.position.copy(baseLocalPos);
    headGroup.add(mount);

    const turret = new THREE.Group();
    turret.name = `${side}EyeTurret`;
    // Rotate turret rest pose to face slightly forward and laterally outward
    mount.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), baseDir);
    mount.add(turret);

    const lidMesh = new THREE.Mesh(turretGeo, eyelidMat);
    tagInteractive(lidMesh, side === 'left' ? 'leftEye' : 'rightEye', interactiveMeshes);
    turret.add(lidMesh);

    const eyeballMesh = new THREE.Mesh(eyeballGeo, eyeScleraMat);
    eyeballMesh.position.set(0, 0, 0.078);
    tagInteractive(eyeballMesh, side === 'left' ? 'leftEye' : 'rightEye', interactiveMeshes);
    turret.add(eyeballMesh);

    const irisDisc = new THREE.Mesh(irisDiscGeo, irisMat);
    irisDisc.position.set(0, 0, 0.178);
    tagInteractive(irisDisc, side === 'left' ? 'leftEye' : 'rightEye', interactiveMeshes);
    turret.add(irisDisc);

    const pupilMesh = new THREE.Mesh(pupilGeo, pupilMat);
    pupilMesh.position.set(0, 0, 0.183);
    turret.add(pupilMesh);

    const corneaMesh = new THREE.Mesh(corneaGeo, corneaMat);
    corneaMesh.position.set(0, 0, 0.095);
    turret.add(corneaMesh);

    return {
      side,
      turret,
      pupilMesh,
      baseLocalPos,
      baseDir,
      currentYaw: 0,
      currentPitch: 0,
      overrideTimer: 0,
      overrideYaw: 0,
      overridePitch: 0,
    };
  }

  const leftEye = buildEye('left');
  const rightEye = buildEye('right');

  // ==========================================================
  // 3. FOUR ARTICULATED ZYGODACTYL LEGS (with pincer claws!)
  // ==========================================================
  const upperLimbGeo = buildLoftedGeometry(12, 16, (u, theta, outPos, outInflate) => {
    const y = THREE.MathUtils.lerp(0, -0.58, u);
    const r = THREE.MathUtils.lerp(0.165, 0.115, u) * (1 + Math.sin(u * Math.PI) * 0.12);
    outPos.set(Math.cos(theta) * r * 1.15, y, Math.sin(theta) * r);
    outInflate.value = 0;
  });
  geometries.push(upperLimbGeo);

  const lowerLimbGeo = buildLoftedGeometry(12, 16, (u, theta, outPos, outInflate) => {
    const y = THREE.MathUtils.lerp(0, -0.58, u);
    const r = THREE.MathUtils.lerp(0.115, 0.088, u);
    outPos.set(Math.cos(theta) * r * 1.12, y, Math.sin(theta) * r);
    outInflate.value = 0;
  });
  geometries.push(lowerLimbGeo);

  const kneeJointGeo = ensureInflateAttribute(new THREE.SphereGeometry(0.115, 14, 14));
  geometries.push(kneeJointGeo);

  // Opposing zygodactyl mitten-like fused claw pad curving tightly around the branch
  const clawPadShape = new THREE.Shape();
  clawPadShape.moveTo(-0.07, 0.04);
  clawPadShape.quadraticCurveTo(0.06, 0.06, 0.14, -0.08);
  clawPadShape.quadraticCurveTo(0.12, -0.22, -0.02, -0.22);
  clawPadShape.quadraticCurveTo(0.04, -0.1, -0.07, -0.02);
  clawPadShape.closePath();

  const clawPadGeo = ensureInflateAttribute(
    new THREE.ExtrudeGeometry(clawPadShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.025,
      bevelThickness: 0.025,
    })
  );
  clawPadGeo.translate(0, 0, -0.06);
  geometries.push(clawPadGeo);

  const talonGeo = new THREE.ConeGeometry(0.018, 0.085, 6);
  geometries.push(talonGeo);

  const limbs: LimbRig[] = [];
  const limbDefs: Array<{
    side: 'left' | 'right';
    position: 'front' | 'back';
    pos: [number, number, number];
    phase: number;
  }> = [
    { side: 'right', position: 'front', pos: [0.88, -0.14, 0.34], phase: 0 },
    { side: 'left', position: 'front', pos: [0.88, -0.14, -0.34], phase: Math.PI },
    { side: 'right', position: 'back', pos: [-0.84, -0.18, 0.30], phase: Math.PI },
    { side: 'left', position: 'back', pos: [-0.84, -0.18, -0.30], phase: 0 },
  ];

  limbDefs.forEach((def) => {
    const signZ = def.side === 'right' ? 1 : -1;
    const hip = new THREE.Group();
    hip.name = `${def.position}_${def.side}_hip`;
    hip.position.set(...def.pos);
    torsoGroup.add(hip);

    const upperMesh = new THREE.Mesh(upperLimbGeo, limbSkinMat);
    tagInteractive(upperMesh, 'legs', interactiveMeshes);
    hip.add(upperMesh);

    const shoulderCap = new THREE.Mesh(kneeJointGeo, limbSkinMat);
    shoulderCap.scale.setScalar(1.15);
    hip.add(shoulderCap);

    const knee = new THREE.Group();
    knee.name = `${def.position}_${def.side}_knee`;
    knee.position.set(0, -0.54, 0);
    hip.add(knee);

    const kneeCap = new THREE.Mesh(kneeJointGeo, limbSkinMat);
    knee.add(kneeCap);

    const lowerMesh = new THREE.Mesh(lowerLimbGeo, limbSkinMat);
    tagInteractive(lowerMesh, 'legs', interactiveMeshes);
    knee.add(lowerMesh);

    const foot = new THREE.Group();
    foot.name = `${def.position}_${def.side}_foot`;
    foot.position.set(0, -0.55, 0);
    knee.add(foot);

    // Outer & inner zygodactyl pincer pads clasping around the branch
    const outerPad = new THREE.Mesh(clawPadGeo, limbSkinMat);
    outerPad.rotation.y = Math.PI * 0.5 * signZ;
    outerPad.position.set(0, 0.02, signZ * 0.03);
    tagInteractive(outerPad, 'legs', interactiveMeshes);
    foot.add(outerPad);

    const innerPad = new THREE.Mesh(clawPadGeo, limbSkinMat);
    innerPad.rotation.y = -Math.PI * 0.5 * signZ;
    innerPad.position.set(0, 0.02, -signZ * 0.03);
    tagInteractive(innerPad, 'legs', interactiveMeshes);
    foot.add(innerPad);

    // Delicate pale claws at tips
    [-0.04, 0, 0.04].forEach((offsetX) => {
      const talon = new THREE.Mesh(talonGeo, clawMat);
      talon.position.set(offsetX, -0.18, signZ * 0.14);
      talon.rotation.x = -0.75 * signZ;
      foot.add(talon);
    });

    limbs.push({
      side: def.side,
      position: def.position,
      hip,
      knee,
      foot,
      baseHipPos: new THREE.Vector3(...def.pos),
      phaseOffset: def.phase,
    });
  });

  // ==========================================================
  // 4. PREHENSILE 18-SEGMENT SPIRAL TAIL
  // ==========================================================
  const tailRoot = new THREE.Group();
  tailRoot.name = 'tailRoot';
  tailRoot.position.set(-1.34, -0.06, 0);
  torsoGroup.add(tailRoot);

  const tailSegments: THREE.Group[] = [];
  const segCount = 18;
  let parent: THREE.Group = tailRoot;

  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const segLen = THREE.MathUtils.lerp(0.26, 0.135, t);
    const rStart = THREE.MathUtils.lerp(0.28, 0.042, Math.pow(t, 0.85));
    const rEnd = THREE.MathUtils.lerp(0.245, 0.022, Math.pow(t, 0.85));

    const segGroup = new THREE.Group();
    segGroup.name = `tailSeg_${i}`;
    if (i > 0) {
      const prevT = (i - 1) / (segCount - 1);
      segGroup.position.set(-THREE.MathUtils.lerp(0.26, 0.135, prevT) * 0.88, 0, 0);
    }
    parent.add(segGroup);

    const segGeo = buildLoftedGeometry(
      6,
      16,
      (u, theta, outPos, outInflate) => {
        const x = -u * segLen;
        const r = THREE.MathUtils.lerp(rStart, rEnd, u);
        // Slight lateral compression matching torso
        outPos.set(x, Math.cos(theta) * r * 1.12, Math.sin(theta) * r * 0.86);
        outInflate.value = 0;
      },
      true
    );
    geometries.push(segGeo);

    const segMesh = new THREE.Mesh(segGeo, limbSkinMat);
    tagInteractive(segMesh, 'tail', interactiveMeshes);
    segGroup.add(segMesh);

    // Seamless overlapping joint sphere to prevent cracks when tightly coiled!
    const capGeo = ensureInflateAttribute(new THREE.SphereGeometry(rStart * 0.96, 12, 12));
    geometries.push(capGeo);
    const capMesh = new THREE.Mesh(capGeo, limbSkinMat);
    capMesh.scale.set(0.95, 1.1, 0.85);
    tagInteractive(capMesh, 'tail', interactiveMeshes);
    segGroup.add(capMesh);

    // Delicate dorsal ridge scale along the proximal half of tail
    if (i < 11) {
      const bumpGeo = ensureInflateAttribute(new THREE.ConeGeometry(rStart * 0.22, rStart * 0.45, 5));
      geometries.push(bumpGeo);
      const bump = new THREE.Mesh(bumpGeo, crestMat);
      bump.position.set(-segLen * 0.45, rStart * 1.18, 0);
      bump.rotation.z = 0.35;
      segGroup.add(bump);
    }

    tailSegments.push(segGroup);
    parent = segGroup;
  }

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    skinMaterials.forEach((m) => m.dispose());
  };

  return {
    root,
    torsoGroup,
    neckGroup,
    headGroup,
    jawGroup,
    leftEye,
    rightEye,
    limbs,
    tailRoot,
    tailSegments,
    dorsalSpines,
    throatSpines,
    interactiveMeshes,
    skinMaterials,
    geometries,
    dispose,
  };
}
