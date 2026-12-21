import * as THREE from 'three';
import type { ChameleonTextureSet } from './textures';

export interface BranchEnvironment {
  group: THREE.Group;
  leavesGroup: THREE.Group;
  pollenPoints: THREE.Points;
  branchCurve: THREE.CatmullRomCurve3;
  getBranchTopAtX: (x: number) => THREE.Vector3;
  getBranchRadiusAtX: (x: number) => number;
  dispose: () => void;
}

const BRANCH_BASE_RADIUS = 0.34;

// Sweeping gnarled tropical branch extending far beyond viewport sides so nothing floats
export function createBranchCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(-9.5, -1.85, -1.4),
    new THREE.Vector3(-5.2, -0.82, -0.55),
    new THREE.Vector3(-2.4, -0.22, -0.08),
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(2.8, 0.14, 0.08),
    new THREE.Vector3(5.8, 0.72, -0.45),
    new THREE.Vector3(9.6, 1.55, -1.35),
  ]);
}

function branchRadiusAtT(t: number): number {
  // Thickest toward the left trunk base (-X), gently tapering right (+X)
  return BRANCH_BASE_RADIUS * (1.28 - t * 0.56) + Math.sin(t * 28.0) * 0.018;
}

function buildOrganicBranchGeometry(curve: THREE.CatmullRomCurve3): THREE.BufferGeometry {
  const segs = 96;
  const radSegs = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const frames = curve.computeFrenetFrames(segs, false);
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const baseR = branchRadiusAtT(t);

    for (let j = 0; j <= radSegs; j++) {
      const a = (j / radSegs) * Math.PI * 2;
      // Subtle bark knurls and organic oval flattening
      const noise =
        Math.sin(t * 42.0 + a * 3.0) * 0.02 +
        Math.cos(t * 19.0 - a * 5.0) * 0.016;
      const r = baseR + noise;
      v.copy(p)
        .addScaledVector(N, Math.cos(a) * r * 1.04)
        .addScaledVector(B, Math.sin(a) * r * 0.96);
      positions.push(v.x, v.y, v.z);
      uvs.push(t * 4.0, j / radSegs);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createLeafGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.45, 0.36, 0.38, 1.05);
  shape.quadraticCurveTo(0.18, 1.58, 0, 1.85);
  shape.quadraticCurveTo(-0.18, 1.58, -0.38, 1.05);
  shape.quadraticCurveTo(-0.45, 0.36, 0, 0);

  const geo = new THREE.ShapeGeometry(shape, 10);
  // Add gentle natural downward arch/cup curvature to the leaf blade
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const arch = -Math.pow(ly / 1.85, 2) * 0.42;
    const cup = Math.abs(lx) * 0.14;
    pos.setZ(i, arch + cup);
  }
  geo.computeVertexNormals();
  // Normalize UVs into 0..1 for vein texture
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / 0.9 + 0.5, pos.getY(i) / 1.85);
  }
  return geo;
}

export function buildBranchEnvironment(textures: ChameleonTextureSet): BranchEnvironment {
  const group = new THREE.Group();
  group.name = 'branchEnvironment';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const branchCurve = createBranchCurve();
  const branchGeo = buildOrganicBranchGeometry(branchCurve);
  geometries.push(branchGeo);

  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.barkAlbedo,
    bumpMap: textures.barkBump,
    bumpScale: 0.08,
    roughness: 0.92,
    metalness: 0.02,
  });
  materials.push(barkMat);

  const branchMesh = new THREE.Mesh(branchGeo, barkMat);
  branchMesh.receiveShadow = true;
  branchMesh.castShadow = true;
  group.add(branchMesh);

  // Secondary twig fork rising on the left behind the tail for composition depth
  const twigCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.2, -0.58, -0.38),
    new THREE.Vector3(-5.0, 0.25, -0.95),
    new THREE.Vector3(-5.8, 1.35, -1.65),
  ]);
  const twigGeo = new THREE.TubeGeometry(twigCurve, 24, 0.095, 10, false);
  geometries.push(twigGeo);
  const twigMesh = new THREE.Mesh(twigGeo, barkMat);
  twigMesh.castShadow = true;
  twigMesh.receiveShadow = true;
  group.add(twigMesh);

  // Secondary twig fork extending right-rear past head
  const twigCurve2 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(3.6, 0.25, 0.02),
    new THREE.Vector3(4.6, -0.25, -0.85),
    new THREE.Vector3(5.8, -0.65, -1.55),
  ]);
  const twigGeo2 = new THREE.TubeGeometry(twigCurve2, 20, 0.075, 10, false);
  geometries.push(twigGeo2);
  const twigMesh2 = new THREE.Mesh(twigGeo2, barkMat);
  twigMesh2.castShadow = true;
  twigMesh2.receiveShadow = true;
  group.add(twigMesh2);

  // Sculpted tropical leaves framing the edges (never blocking the chameleon!)
  const leavesGroup = new THREE.Group();
  leavesGroup.name = 'leavesGroup';
  group.add(leavesGroup);

  const leafGeo = createLeafGeometry();
  geometries.push(leafGeo);

  const leafPlacements: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    scale: number;
    tint: string;
  }> = [
    { pos: [-4.95, 0.15, -0.9], rot: [0.65, 0.55, 0.35], scale: 1.05, tint: '#2d5c38' },
    { pos: [-5.4, 0.72, -1.25], rot: [0.42, 1.15, -0.28], scale: 1.25, tint: '#21472c' },
    { pos: [-3.65, -0.28, -0.68], rot: [1.05, -0.5, 0.85], scale: 0.92, tint: '#386b3f' },
    { pos: [3.95, 0.32, -0.45], rot: [0.85, -0.95, -0.42], scale: 0.95, tint: '#2f613b' },
    { pos: [4.65, -0.2, -0.92], rot: [1.18, -1.45, -0.15], scale: 1.18, tint: '#244f30' },
    { pos: [5.15, 0.55, -0.78], rot: [0.58, 0.35, -0.68], scale: 1.08, tint: '#1f4428' },
    { pos: [2.85, -0.15, -0.65], rot: [1.32, -0.2, -1.1], scale: 0.78, tint: '#3b7040' },
  ];

  leafPlacements.forEach((p, idx) => {
    const lMat = new THREE.MeshStandardMaterial({
      map: textures.leafAlbedo,
      bumpMap: textures.leafBump,
      bumpScale: 0.03,
      color: new THREE.Color(p.tint),
      roughness: 0.52 + (idx % 3) * 0.08,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    materials.push(lMat);
    const leaf = new THREE.Mesh(leafGeo, lMat);
    leaf.position.set(...p.pos);
    leaf.rotation.set(...p.rot);
    leaf.scale.setScalar(p.scale);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.userData.baseRotZ = p.rot[2];
    leaf.userData.swayPhase = idx * 1.17;
    leavesGroup.add(leaf);
  });

  // Subtle floating canopy pollen/dust motes catching warm sunbeams
  const moteCount = 95;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const seed = i * 19.31;
    motePositions[i * 3] = (Math.sin(seed * 1.7) * 0.5 + 0.5) * 14 - 7;
    motePositions[i * 3 + 1] = (Math.sin(seed * 3.1) * 0.5 + 0.5) * 6.5 - 1.5;
    motePositions[i * 3 + 2] = (Math.sin(seed * 2.3) * 0.5 + 0.5) * 8 - 4.5;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  geometries.push(moteGeo);

  const moteMat = new THREE.PointsMaterial({
    map: textures.dustSprite,
    size: 0.14,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#f7eac6'),
  });
  materials.push(moteMat);
  const pollenPoints = new THREE.Points(moteGeo, moteMat);
  group.add(pollenPoints);

  // Subtle misty canopy backdrop sphere (seamless gradient, no flat void)
  const skyGeo = new THREE.SphereGeometry(28, 24, 16);
  geometries.push(skyGeo);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#13241c') },
      uMidColor: { value: new THREE.Color('#0c1512') },
      uBotColor: { value: new THREE.Color('#060a08') },
      uGlowColor: { value: new THREE.Color('#2d4a35') },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBotColor;
      uniform vec3 uGlowColor;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = mix(uMidColor, uTopColor, smoothstep(0.0, 0.72, h));
        col = mix(col, uBotColor, smoothstep(0.0, -0.58, h));
        // Subtle warm diffused canopy light break high-left-behind
        float sunBreak = pow(max(0.0, dot(vDir, normalize(vec3(0.38, 0.52, -0.76)))), 5.0);
        col += uGlowColor * sunBreak * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  materials.push(skyMat);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  // Fast binary search on branch curve so chameleon feet track exact branch height at any x
  const _samplePt = new THREE.Vector3();
  const getTForX = (targetX: number) => {
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) * 0.5;
      branchCurve.getPointAt(mid, _samplePt);
      if (_samplePt.x < targetX) lo = mid;
      else hi = mid;
    }
    return (lo + hi) * 0.5;
  };

  const getBranchRadiusAtX = (x: number) => {
    const t = getTForX(x);
    return branchRadiusAtT(t);
  };

  const getBranchTopAtX = (x: number) => {
    const t = getTForX(x);
    const pt = branchCurve.getPointAt(t);
    pt.y += branchRadiusAtT(t) * 0.98;
    return pt;
  };

  return {
    group,
    leavesGroup,
    pollenPoints,
    branchCurve,
    getBranchTopAtX,
    getBranchRadiusAtX,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
