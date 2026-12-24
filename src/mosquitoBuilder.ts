import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MosquitoMaterials } from './mosquitoMaterials';

const FLOOR_Y = -1.10;

function normalizeForMerge(raw: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  g.applyMatrix4(matrix);
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function mergeGroupByMaterial(group: THREE.Group, skipObjects: THREE.Object3D[] = []): void {
  const skipSet = new Set<THREE.Object3D>(skipObjects);
  group.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(group.matrixWorld).invert();

  const buckets = new Map<THREE.Material, { geoms: THREE.BufferGeometry[]; noShadow: boolean }>();
  const toRemove: THREE.Object3D[] = [];

  const isSkipped = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== group) {
      if (skipSet.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };

  group.traverse((obj) => {
    if (obj === group || isSkipped(obj)) return;
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      if (Array.isArray(m.material)) return;
      const mat = m.material;
      const relMat = new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld);
      const norm = normalizeForMerge(m.geometry, relMat);
      let b = buckets.get(mat);
      if (!b) {
        b = { geoms: [], noShadow: Boolean(m.userData.noShadow) };
        buckets.set(mat, b);
      }
      b.geoms.push(norm);
      toRemove.push(m);
    }
  });

  if (toRemove.length === 0) return;
  for (const obj of toRemove) obj.parent?.remove(obj);
  for (const child of [...group.children]) {
    if (!skipSet.has(child) && !(child as THREE.Mesh).isMesh && child.children.length === 0) {
      group.remove(child);
    }
  }

  for (const [mat, b] of buckets.entries()) {
    const merged = mergeGeometries(b.geoms, false);
    b.geoms.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    if (b.noShadow) mesh.userData.noShadow = true;
    group.add(mesh);
  }
}

/**
 * Parametric organic shell with exact dorsal-aligned UV mapping & selectable circumferential arc!
 *   u in [0, 1] = anterior (-X) -> posterior (+X)
 *   v in [0, 1] maps phi in [phiStart, phiEnd] where phi = 0 is DORSAL TOP (+Y), +/-PI is VENTRAL!
 */
function makeDorsalSculptedShell(
  uSegs: number,
  vSegs: number,
  sampleFn: (u: number, phi: number) => [number, number, number],
  phiStart = -Math.PI,
  phiEnd = Math.PI
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSegs; iu++) {
    const u = iu / uSegs;
    for (let iv = 0; iv <= vSegs; iv++) {
      const f = iv / vSegs;
      const phi = phiStart + (phiEnd - phiStart) * f;
      const v = 0.5 + phi / (Math.PI * 2);
      const [x, y, z] = sampleFn(u, phi);
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const row = vSegs + 1;
  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * row + iv;
      const b = (iu + 1) * row + iv;
      const c = (iu + 1) * row + (iv + 1);
      const d = iu * row + (iv + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** Smooth tapered organic curved tube along any 3D spline */
function makeTaperedCurvedTube(
  curve: THREE.CatmullRomCurve3,
  tStart: number,
  tEnd: number,
  rFn: (t: number) => number,
  mat: THREE.Material,
  tubularSegs = 12,
  radialSegs = 8
): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);

  for (let i = 0; i <= tubularSegs; i++) {
    const f = i / tubularSegs;
    const t = tStart + (tEnd - tStart) * f;
    const p = curve.getPoint(Math.max(0, Math.min(1, t)));
    const tan = curve.getTangent(Math.max(0, Math.min(1, t))).normalize();
    const ref = Math.abs(tan.dot(up)) > 0.92 ? altUp : up;
    const n1 = new THREE.Vector3().crossVectors(tan, ref).normalize();
    const n2 = new THREE.Vector3().crossVectors(tan, n1).normalize();
    const r = rFn(t);

    for (let j = 0; j <= radialSegs; j++) {
      const vf = j / radialSegs;
      const ang = vf * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      positions.push(
        p.x + (n1.x * ca + n2.x * sa) * r,
        p.y + (n1.y * ca + n2.y * sa) * r,
        p.z + (n1.z * ca + n2.z * sa) * r
      );
      uvs.push(f * 2, vf);
    }
  }

  const row = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return new THREE.Mesh(geom, mat);
}

/** Smooth cylinder/cone segment connecting two 3D points cleanly */
function makeSegmentMesh(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  r0: number,
  r1: number,
  mat: THREE.Material,
  radialSegs = 8
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = Math.max(0.001, dir.length());
  const geom = new THREE.CylinderGeometry(r1, r0, len, radialSegs, 1);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(p0).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

interface AbdSegmentRef {
  tergite: THREE.Group;
  sternite: THREE.Group;
  basePos: THREE.Vector3;
  baseRotZ: number;
  bellyWeight: number;
}

export class MosquitoRig {
  public readonly root = new THREE.Group();
  private bodyHoverGroup = new THREE.Group();
  private materials: MosquitoMaterials;

  // 8 independently dissectible & spotlightable anatomical systems
  private layers: THREE.Group[] = [];

  // Animated sub-assemblies
  private wingLeftPivot = new THREE.Group();
  private wingRightPivot = new THREE.Group();
  private haltereLeftPivot = new THREE.Group();
  private haltereRightPivot = new THREE.Group();
  private proboscisRoot = new THREE.Group();
  private labiumBasePivot = new THREE.Group();
  private labiumDistalPivot = new THREE.Group();
  private stylets: { mesh: THREE.Object3D; spreadY: number; spreadZ: number }[] = [];
  private abdSegments: AbdSegmentRef[] = [];
  private bloodSacMesh!: THREE.Mesh;
  private midgutOrganMesh!: THREE.Mesh;
  private legPivots: { group: THREE.Group; side: number; pairIdx: number; basePos: THREE.Vector3 }[] = [];
  private antennaPivots: THREE.Group[] = [];

  // 6 independently separating internal organ groups on Dissect/Explode
  private organBrainGrp = new THREE.Group();
  private organMuscleGrp = new THREE.Group();
  private organSalivaryGrp = new THREE.Group();
  private organDigestiveGrp = new THREE.Group();
  private organHeartGrp = new THREE.Group();
  private organNerveTracheaGrp = new THREE.Group();

  private meshesByLayer = new Map<number, THREE.Mesh[]>();
  private layerVis = [true, true, true, true, true, true, true, true];
  private focusedLayer = -1;
  private blueprintOn = false;
  private explodeAmt = 0;
  private wingPhase = 0;

  constructor(materials: MosquitoMaterials) {
    this.materials = materials;
    this.root.add(this.bodyHoverGroup);

    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      this.layers.push(g);
      this.meshesByLayer.set(i, []);
      this.bodyHoverGroup.add(g);
    }

    this.buildHeadAndEyes();       // Layer 0
    this.buildAntennaeAndPalps();  // Layer 1
    this.buildProboscisFascicle(); // Layer 2
    this.buildThoraxAndHalteres(); // Layer 3
    this.buildIridescentWings();   // Layer 4
    this.buildAbdomenAndBlood();   // Layer 5
    this.buildSixBandedLegs();     // Layer 6
    this.buildInternalOrgans();    // Layer 7

    // Merge static geometry per material inside each rigid sub-assembly for silky 60fps & 42+ separating structures!
    mergeGroupByMaterial(this.layers[0]);
    for (const ant of this.antennaPivots) mergeGroupByMaterial(ant);
    mergeGroupByMaterial(this.layers[1], this.antennaPivots);
    mergeGroupByMaterial(this.labiumBasePivot, [this.labiumDistalPivot]);
    mergeGroupByMaterial(this.labiumDistalPivot);
    mergeGroupByMaterial(this.layers[3], [this.haltereLeftPivot, this.haltereRightPivot]);
    mergeGroupByMaterial(this.haltereLeftPivot);
    mergeGroupByMaterial(this.haltereRightPivot);
    for (const seg of this.abdSegments) {
      mergeGroupByMaterial(seg.tergite);
      mergeGroupByMaterial(seg.sternite);
    }
    for (const lp of this.legPivots) mergeGroupByMaterial(lp.group);
    mergeGroupByMaterial(this.organBrainGrp);
    mergeGroupByMaterial(this.organMuscleGrp);
    mergeGroupByMaterial(this.organSalivaryGrp);
    mergeGroupByMaterial(this.organDigestiveGrp, [this.midgutOrganMesh]);
    mergeGroupByMaterial(this.organHeartGrp);
    mergeGroupByMaterial(this.organNerveTracheaGrp);

    for (let i = 0; i < 8; i++) {
      const list = this.meshesByLayer.get(i)!;
      this.layers[i].traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (!m.userData.noShadow) {
            m.castShadow = true;
            m.receiveShadow = true;
          }
          m.userData.baseMat = m.material;
          list.push(m);
        }
      });
    }

    this.syncInternalVisibility();
    this.updatePose(0, 0.18, 0, 0, 0);
  }

  // ── LAYER 0: ANATOMICAL HEAD CAPSULE, CLOSE-SET RENIFORM HEX COMPOUND EYES & RECESS PEDICELS ──
  private buildHeadAndEyes(): void {
    const g = this.layers[0];
    const hx = -0.78;
    const hy = 0.08;

    // Articulated cervical neck membrane + dark cervical sclerites connecting thorax to occiput
    const neck = makeSegmentMesh(
      new THREE.Vector3(-0.56, 0.18, 0),
      new THREE.Vector3(hx + 0.13, hy + 0.02, 0),
      0.082,
      0.068,
      this.materials.jointMembrane,
      10
    );
    g.add(neck);

    // Sculpted scaled occiput / cranium dome
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.20, 22, 16), this.materials.chitinDark);
    cranium.scale.set(0.96, 0.94, 1.02);
    cranium.position.set(hx + 0.02, hy, 0);
    g.add(cranium);

    // Subtle slender silvery median vertex scale stripe + tiny erect forked crown scales
    const vertexStripe = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.022, 0.14, 5, 10),
      this.materials.chitinSilver
    );
    vertexStripe.rotation.z = Math.PI / 2 - 0.32;
    vertexStripe.position.set(hx + 0.02, hy + 0.185, 0);
    g.add(vertexStripe);

    for (let k = 0; k < 5; k++) {
      const a = -0.3 + k * 0.16;
      const p0 = new THREE.Vector3(hx + 0.05 + a * 0.14, hy + 0.18, (k % 2 === 0 ? 1 : -1) * 0.02);
      const p1 = p0.clone().add(new THREE.Vector3(-0.04, 0.055, (k % 2 === 0 ? 1 : -1) * 0.02));
      const tuft = makeSegmentMesh(p0, p1, 0.005, 0.0018, this.materials.chitinSilver, 4);
      tuft.userData.noShadow = true;
      g.add(tuft);
    }

    for (const side of [-1, 1]) {
      // Massive closely-set reniform (kidney-shaped) compound eyes wrapping around cranium sides & top!
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.195, 26, 20), this.materials.compoundEye);
      eye.scale.set(0.96, 1.06, 0.82);
      eye.position.set(hx - 0.035, hy + 0.015, side * 0.118);
      g.add(eye);

      // Subtle dark-chitin recessed antennal pedicel socket (NO bright white cartoon googly circles!)
      const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.048, 14), this.materials.chitinDark);
      socket.rotation.z = Math.PI / 2 - 0.25;
      socket.rotation.y = side * 0.22;
      socket.position.set(hx - 0.168, hy + 0.052, side * 0.064);
      const innerCup = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.024, 12), this.materials.jointMembrane);
      innerCup.rotation.z = Math.PI / 2 - 0.25;
      innerCup.rotation.y = side * 0.22;
      innerCup.position.set(hx - 0.186, hy + 0.056, side * 0.072);
      g.add(socket, innerCup);

      // Fine silvery posterior ocular margin scales behind each eye
      for (let s = 0; s < 5; s++) {
        const ang = -0.8 + s * 0.42;
        const sc = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 6), this.materials.chitinSilver);
        sc.scale.set(1.2, 0.7, 0.5);
        sc.position.set(hx + 0.08 + Math.cos(ang) * 0.05, hy + Math.sin(ang) * 0.15, side * (0.165 - Math.abs(ang) * 0.03));
        g.add(sc);
      }

      // Microscopic silvery clypeal scale fleck
      const clypFleck = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 6), this.materials.chitinSilver);
      clypFleck.position.set(hx - 0.195, hy - 0.045, side * 0.028);
      g.add(clypFleck);
    }

    // Ribbed dark clypeus snout bridge above proboscis base
    const clypeus = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.068, 0.14, 12), this.materials.chitinDark);
    clypeus.rotation.z = Math.PI / 2 - 0.45;
    clypeus.position.set(hx - 0.175, hy - 0.062, 0);
    g.add(clypeus);
  }

  // ── LAYER 1: 13-SEGMENT WHORLED ANTENNAE & ARTICULATED SILVER-TIPPED MAXILLARY PALPS ──
  private buildAntennaeAndPalps(): void {
    const g = this.layers[1];

    for (const side of [-1, 1]) {
      const antPivot = new THREE.Group();
      antPivot.position.set(-0.96, 0.138, side * 0.072);
      const pts: THREE.Vector3[] = [];
      const segCount = 13;
      for (let i = 0; i <= segCount; i++) {
        const t = i / segCount;
        const x = -t * 1.18;
        const y = t * 0.54 + Math.sin(t * Math.PI) * 0.08;
        const z = side * (t * 0.45 + t * t * 0.14);
        pts.push(new THREE.Vector3(x, y, z));
      }

      for (let i = 0; i < segCount; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const r0 = 0.014 * (1 - (i / segCount) * 0.55);
        const r1 = 0.014 * (1 - ((i + 1) / segCount) * 0.55);
        const seg = makeSegmentMesh(p0, p1, r0, r1, this.materials.chitinDark, 6);
        seg.userData.noShadow = true;
        antPivot.add(seg);

        // Beaded flagellomere node + 6 graceful curved sensory setae per whorl
        if (i < segCount - 1) {
          const node = new THREE.Mesh(new THREE.SphereGeometry(r0 * 1.25, 6, 5), this.materials.jointMembrane);
          node.position.copy(p0);
          node.userData.noShadow = true;
          antPivot.add(node);

          const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
          const hairLen = 0.18 * (1 - (i / segCount) * 0.44);
          for (let h = 0; h < 6; h++) {
            const ha = (h / 6) * Math.PI * 2 + i * 0.42;
            const out = new THREE.Vector3(
              dir.x * 0.58,
              dir.y * 0.58 + Math.cos(ha) * 0.80,
              dir.z * 0.58 + Math.sin(ha) * 0.80
            ).normalize();
            const mid = p0.clone().addScaledVector(out, hairLen * 0.55);
            const tip = p0.clone().addScaledVector(out, hairLen).addScaledVector(dir, hairLen * 0.18);
            const h1 = makeSegmentMesh(p0, mid, 0.0042, 0.0024, this.materials.setaeMat, 4);
            const h2 = makeSegmentMesh(mid, tip, 0.0024, 0.0009, this.materials.setaeMat, 4);
            h1.userData.noShadow = true;
            h2.userData.noShadow = true;
            antPivot.add(h1, h2);
          }
        }
      }
      g.add(antPivot);
      this.antennaPivots.push(antPivot);

      // 4-segmented dark maxillary palp with delicate joints & diagnostic gleaming silver apex!
      const palpCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.95, -0.015, side * 0.046),
        new THREE.Vector3(-1.12, -0.10, side * 0.072),
        new THREE.Vector3(-1.24, -0.165, side * 0.088),
        new THREE.Vector3(-1.35, -0.225, side * 0.095),
      ]);
      const pDark = makeTaperedCurvedTube(palpCurve, 0, 0.68, (t) => 0.025 - t * 0.006, this.materials.chitinDark, 8, 8);
      const pSilver = makeTaperedCurvedTube(palpCurve, 0.68, 1.0, (t) => 0.022 - (t - 0.68) * 0.022, this.materials.chitinSilver, 5, 8);
      g.add(pDark, pSilver);
    }
  }

  // ── LAYER 2: 6-STYLET PIERCING PROBOSCIS (SCALY RETRACTING LABIUM + 6 FASCICLE NEEDLES) ──
  private buildProboscisFascicle(): void {
    const g = this.layers[2];
    const len = 1.62;

    this.proboscisRoot.position.set(-0.95, -0.04, 0);
    this.proboscisRoot.rotation.z = 0.50;
    g.add(this.proboscisRoot);

    this.labiumBasePivot.position.set(0, 0, 0);
    this.proboscisRoot.add(this.labiumBasePivot);

    const halfLen = len * 0.50;
    const makeSheathHalf = (segLen: number, rStart: number, rEnd: number) => {
      const geom = new THREE.CylinderGeometry(rEnd, rStart, segLen, 14, 1, false);
      geom.rotateZ(Math.PI / 2);
      geom.translate(-segLen * 0.5, 0, 0);
      return new THREE.Mesh(geom, this.materials.chitinDarkOpen);
    };

    this.labiumBasePivot.add(makeSheathHalf(halfLen, 0.034, 0.029));

    this.labiumDistalPivot.position.set(-halfLen, 0, 0);
    this.labiumBasePivot.add(this.labiumDistalPivot);
    this.labiumDistalPivot.add(makeSheathHalf(halfLen, 0.029, 0.023));

    // Twin velvety sensory labella pads + micro-tactile hairs at tip
    for (const side of [-1, 1]) {
      const labella = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.068, 5, 8), this.materials.chitinDark);
      labella.rotation.z = Math.PI / 2;
      labella.position.set(-halfLen - 0.042, -0.004, side * 0.014);
      this.labiumDistalPivot.add(labella);
    }

    const addStylet = (
      rBase: number,
      rTip: number,
      mat: THREE.Material,
      spreadY: number,
      spreadZ: number,
      serrated = false
    ) => {
      const grp = new THREE.Group();
      const needle = makeSegmentMesh(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-len * 0.99, 0, 0),
        rBase,
        rTip,
        mat,
        8
      );
      needle.userData.noShadow = true;
      grp.add(needle);

      if (serrated) {
        for (let t = 0; t < 8; t++) {
          const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.022, 4), mat);
          tooth.position.set(-len * (0.84 + t * 0.021), 0, spreadZ > 0 ? 0.008 : -0.008);
          tooth.rotation.x = spreadZ > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          tooth.rotation.z = -0.38;
          tooth.userData.noShadow = true;
          grp.add(tooth);
        }
        mergeGroupByMaterial(grp);
      }
      this.proboscisRoot.add(grp);
      this.stylets.push({ mesh: grp, spreadY, spreadZ });
    };

    // #1 Labrum food canal, #2 Hypopharynx saliva duct, #3-4 Mandibles, #5-6 Serrated Maxillae
    addStylet(0.015, 0.0048, this.materials.labrumCanal, 0.075, 0.0);
    addStylet(0.0085, 0.0024, this.materials.styletAmber, -0.025, 0.0);
    addStylet(0.0078, 0.002, this.materials.styletAmber, 0.032, -0.055);
    addStylet(0.0078, 0.002, this.materials.styletAmber, 0.032, 0.055);
    addStylet(0.0098, 0.0028, this.materials.styletAmber, -0.045, -0.075, true);
    addStylet(0.0098, 0.0028, this.materials.styletAmber, -0.045, 0.075, true);
  }

  // ── LAYER 3: MULTI-SCLERITE SCULPTED THORAX, PLEURAL PLATES, SPIRACLES, SWEPT SETAE & HALTERES ──
  private buildThoraxAndHalteres(): void {
    const g = this.layers[3];

    // 1. Sculpted Mesonotum Scutum with organic scutal shoulders, transverse suture indentation & closed poles!
    const thoraxGeom = makeDorsalSculptedShell(34, 28, (u, phi) => {
      const x = -0.62 + u * 1.20;
      const env = Math.pow(Math.sin(Math.max(0.0, Math.min(1.0, u)) * Math.PI), 0.58);
      const dorsalHump = 0.24 + 0.22 * Math.sin(Math.pow(u, 0.72) * Math.PI);

      // Subtle anatomical scutal-angle shoulders near u=0.35 + gentle transverse scutal suture dip near u=0.58
      const scutalShoulder = 1.0 + 0.11 * Math.exp(-((u - 0.34) ** 2) / 0.025) * Math.abs(Math.sin(phi));
      const sutureDip = 1.0 - 0.045 * Math.exp(-((u - 0.58) ** 2) / 0.006) * Math.max(0, Math.cos(phi));
      const dorsalRidge = 1.0 + 0.03 * Math.cos(phi * 2);

      const ryTop = 0.43 * env * sutureDip * dorsalRidge;
      const ryBot = 0.34 * env * (0.86 + 0.16 * Math.sin(u * Math.PI));
      const rz = 0.33 * env * scutalShoulder * (1.0 - 0.14 * Math.max(0, -Math.cos(phi)));

      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const ry = c >= 0 ? ryTop : ryBot;
      return [x, dorsalHump + ry * c, rz * s];
    });
    g.add(new THREE.Mesh(thoraxGeom, this.materials.thoraxLyre));

    // 2. Sculpted Paired Thoracic Sclerite Lobes (Antepronotum collar, Mesokatepisternum, Mesepimeron & Spiracles!)
    for (const side of [-1, 1]) {
      // Anterior antepronotum collar lobe behind neck (iconic silvery shoulder collar!)
      const antePron = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), this.materials.chitinDark);
      antePron.scale.set(0.9, 1.15, 0.85);
      antePron.position.set(-0.54, 0.26, side * 0.16);
      const antePatch = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), this.materials.chitinSilver);
      antePatch.scale.set(1.1, 0.9, 0.5);
      antePatch.position.set(-0.55, 0.27, side * 0.225);

      // Contoured lower mesokatepisternum (sternopleuron) & posterior mesepimeron pleural plates tucked cleanly flush!
      const sterno = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), this.materials.chitinDark);
      sterno.scale.set(1.15, 1.15, 0.45);
      sterno.position.set(-0.08, 0.14, side * 0.205);
      const sternoSilver = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 8), this.materials.chitinSilver);
      sternoSilver.scale.set(1.1, 0.85, 0.36);
      sternoSilver.position.set(-0.06, 0.16, side * 0.258);

      const mesep = new THREE.Mesh(new THREE.SphereGeometry(0.108, 12, 10), this.materials.chitinDark);
      mesep.scale.set(1.1, 1.08, 0.45);
      mesep.position.set(0.24, 0.24, side * 0.195);
      const mesepSilver = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), this.materials.chitinSilver);
      mesepSilver.scale.set(1.0, 0.85, 0.36);
      mesepSilver.position.set(0.24, 0.26, side * 0.245);

      // Oval Mesothoracic & Metathoracic Breathing Spiracles (peritreme ring!)
      for (const [sx, sy, sz] of [[-0.28, 0.36, side * 0.28], [0.34, 0.34, side * 0.25]] as const) {
        const spir = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.011, 6, 12), this.materials.jointMembrane);
        spir.rotation.y = Math.PI / 2;
        spir.scale.set(0.75, 1.25, 1.0);
        spir.position.set(sx, sy, sz);
        g.add(spir);
      }

      // Wing-Root Basal Tegula Sclerite cap right where forewing attaches
      const tegula = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), this.materials.chitinDark);
      tegula.scale.set(1.3, 0.65, 0.8);
      tegula.position.set(0.06, 0.54, side * 0.25);

      g.add(antePron, antePatch, sterno, sternoSilver, mesep, mesepSilver, tegula);
    }

    // 3. Deeply Sculpted Trilobed Posterior Scutellum Shield + Swept Scutellar Bristles
    for (const [sz, scale] of [[-0.13, 0.88], [0, 1.04], [0.13, 0.88]] as const) {
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.076 * scale, 12, 10), this.materials.chitinSilver);
      lobe.scale.set(1.25, 0.72, 0.95);
      lobe.position.set(0.55, 0.43, sz);
      g.add(lobe);

      // Delicate backward-swept scutellar bristle fan (curved naturally posteriorly!)
      for (const dz of [-0.025, 0.025]) {
        const bCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.58, 0.44, sz + dz),
          new THREE.Vector3(0.69, 0.47, sz + dz * 1.3),
          new THREE.Vector3(0.79, 0.46, sz + dz * 1.5),
        ]);
        const br = makeTaperedCurvedTube(bCurve, 0, 1, (t) => 0.004 * (1 - t * 0.75), this.materials.setaeMat, 4, 4);
        br.userData.noShadow = true;
        g.add(br);
      }
    }

    const postnotum = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), this.materials.chitinDark);
    postnotum.position.set(0.49, 0.27, 0);
    g.add(postnotum);

    // 4. Gracefully SWEPT-BACK Curved Dorsal Thoracic Setae (hugging natural ~35 deg arch — NO straight mohawk!)
    for (let i = 0; i < 9; i++) {
      const t = 0.18 + (i / 8) * 0.64;
      const x = -0.62 + t * 1.20;
      const env = Math.pow(Math.sin(t * Math.PI), 0.58);
      const yTop = 0.24 + 0.22 * Math.sin(Math.pow(t, 0.72) * Math.PI) + 0.43 * env;
      for (const side of [-1, 1]) {
        const z = side * (0.09 + 0.11 * Math.sin(t * Math.PI));
        const bCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, yTop - 0.015, z),
          new THREE.Vector3(x + 0.09, yTop + 0.045, z * 1.08),
          new THREE.Vector3(x + 0.19, yTop + 0.055, z * 1.14),
        ]);
        const bristle = makeTaperedCurvedTube(bCurve, 0, 1, (s) => 0.0038 * (1 - s * 0.75), this.materials.setaeMat, 4, 4);
        bristle.userData.noShadow = true;
        g.add(bristle);
      }
    }

    // 5. Detailed Clubbed Gyroscopic Halteres (scabellum base, pedicel stalk, ridged capitellum bulb!)
    const buildHaltere = (pivot: THREE.Group, side: number) => {
      pivot.position.set(0.46, 0.34, side * 0.23);
      const base = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), this.materials.jointMembrane);
      const stalk = makeSegmentMesh(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 0.045, side * 0.18),
        0.011,
        0.007,
        this.materials.halterePale,
        6
      );
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), this.materials.halterePale);
      knob.scale.set(1.3, 0.88, 0.92);
      knob.position.set(0.095, 0.05, side * 0.205);
      base.userData.noShadow = true;
      stalk.userData.noShadow = true;
      knob.userData.noShadow = true;
      pivot.add(base, stalk, knob);
      g.add(pivot);
    };
    buildHaltere(this.haltereLeftPivot, -1);
    buildHaltere(this.haltereRightPivot, 1);
  }

  // ── LAYER 4: CAMBERED IRIDESCENT VEINED FOREWINGS + 3D COSTAL MARGIN RIB & BASAL ALULA ──
  private buildIridescentWings(): void {
    const g = this.layers[4];

    const makeWingAssembly = (side: number) => {
      const wg = new THREE.Group();
      const wLen = 2.48;
      const wWid = 0.84;
      const uSegs = 22;
      const vSegs = 8;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        for (let iv = 0; iv <= vSegs; iv++) {
          const v = iv / vSegs;
          const x = u * wLen;
          const z = side * ((v - 0.74) * wWid);
          const camber = 0.075 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
          const arch = -0.06 * u * u;
          positions.push(x, camber + arch, z);
          uvs.push(u, v);
        }
      }

      const row = vSegs + 1;
      for (let iu = 0; iu < uSegs; iu++) {
        for (let iv = 0; iv < vSegs; iv++) {
          const a = iu * row + iv;
          const b = (iu + 1) * row + iv;
          const c = (iu + 1) * row + (iv + 1);
          const d = iu * row + (iv + 1);
          indices.push(a, b, d);
          indices.push(b, c, d);
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geom.setIndex(indices);
      geom.computeVertexNormals();
      const membrane = new THREE.Mesh(geom, this.materials.wingMembrane);
      membrane.userData.noShadow = true;
      membrane.renderOrder = 4;
      wg.add(membrane);

      // Subtle 3D basal costal leading-edge vein rib + articular wing root sclerite (makes Daylight & edge angles crisp!)
      const costaCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, 0.0, side * 0.04),
        new THREE.Vector3(0.55, 0.02, side * 0.14),
        new THREE.Vector3(1.35, -0.02, side * 0.18),
        new THREE.Vector3(2.15, -0.05, side * 0.14),
      ]);
      const costaRib = makeTaperedCurvedTube(costaCurve, 0, 1, (t) => 0.011 * (1 - t * 0.65), this.materials.chitinDark, 14, 5);
      costaRib.userData.noShadow = true;
      const rootJoint = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), this.materials.jointMembrane);
      rootJoint.scale.set(1.4, 0.7, 0.9);
      rootJoint.userData.noShadow = true;
      wg.add(costaRib, rootJoint);
      return wg;
    };

    this.wingLeftPivot.position.set(0.14, 0.55, -0.22);
    this.wingLeftPivot.add(makeWingAssembly(-1));
    this.wingRightPivot.position.set(0.14, 0.55, 0.22);
    this.wingRightPivot.add(makeWingAssembly(1));
    g.add(this.wingLeftPivot, this.wingRightPivot);
  }

  // ── LAYER 5: ARTICULATED DORSAL TERGITES + MATCHING VENTRAL STERNITES + PLEATED GARNET PLEURA ──
  private buildAbdomenAndBlood(): void {
    const g = this.layers[5];

    const spine = (t: number) =>
      new THREE.Vector3(0.54 + t * 1.76, 0.24 - t * 0.44 - Math.sin(t * Math.PI) * 0.04, 0);

    const segCount = 8;
    for (let s = 0; s < segCount; s++) {
      const t0 = s / segCount;
      const t1 = (s + 1) / segCount;
      const tm = (t0 + t1) * 0.5;
      const p0 = spine(t0);
      const p1 = spine(t1);
      const pm = spine(tm);
      const segLen = p0.distanceTo(p1) * 1.22;
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);

      const radiusAt = (t: number) => {
        const base = 0.245 * Math.sin(Math.pow(Math.max(0.06, Math.min(0.98, t)), 0.72) * Math.PI);
        return Math.max(0.048, base + (t < 0.2 ? 0.09 * (1 - t * 5) : 0));
      };
      const rA = radiusAt(t0);
      const rB = radiusAt(t1);

      // 1. Dorsal Tergite Armor Plate (upper 220-deg overlapping saddle — DoubleSide so looking inside never vanishes!)
      const tergGrp = new THREE.Group();
      tergGrp.position.copy(pm);
      tergGrp.rotation.z = angle;

      const tergGeom = makeDorsalSculptedShell(
        8,
        16,
        (u, phi) => {
          const x = (u - 0.5) * segLen;
          const r = rA + (rB - rA) * u;
          const flare = 1.0 + 0.075 * u;
          return [x, r * 1.04 * flare * Math.cos(phi), r * 0.98 * flare * Math.sin(phi)];
        },
        -Math.PI * 0.64,
        Math.PI * 0.64
      );
      tergGrp.add(new THREE.Mesh(tergGeom, this.materials.tergiteBanded));

      // Tiny lateral abdominal spiracle pore on both flanks of segments 1..6
      if (s >= 1 && s <= 6) {
        const rm = (rA + rB) * 0.5;
        for (const side of [-1, 1]) {
          const spir = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0045, 5, 8), this.materials.jointMembrane);
          spir.rotation.y = Math.PI / 2;
          spir.position.set(0, -rm * 0.16, side * rm * 0.96);
          tergGrp.add(spir);
        }
      }

      // Apical cerci + fine terminal hairs on segment 7
      if (s === segCount - 1) {
        for (const side of [-1, 1]) {
          const cercus = makeSegmentMesh(
            new THREE.Vector3(segLen * 0.42, 0.0, side * 0.025),
            new THREE.Vector3(segLen * 0.80, -0.01, side * 0.048),
            0.022,
            0.008,
            this.materials.chitinDark,
            6
          );
          tergGrp.add(cercus);
        }
      }

      // 2. Matching Overlapping Ventral Sternite Plate (lower 125-deg armor belly plate that rides cleanly on blood swelling!)
      const sternGrp = new THREE.Group();
      sternGrp.position.copy(pm);
      sternGrp.rotation.z = angle;

      const sternGeom = makeDorsalSculptedShell(
        6,
        12,
        (u, phi) => {
          const x = (u - 0.5) * segLen * 0.96;
          const r = (rA + (rB - rA) * u) * 0.96;
          const flare = 1.0 + 0.06 * u;
          return [x, r * 1.02 * flare * Math.cos(phi), r * 0.94 * flare * Math.sin(phi)];
        },
        Math.PI * 0.64,
        Math.PI * 1.36
      );
      sternGrp.add(new THREE.Mesh(sternGeom, this.materials.tergiteBanded));

      const bellyWeight = Math.sin(tm * Math.PI);
      this.abdSegments.push({
        tergite: tergGrp,
        sternite: sternGrp,
        basePos: pm.clone(),
        baseRotZ: angle,
        bellyWeight,
      });
      g.add(tergGrp, sternGrp);
    }

    // 3. Sculpted Pleated Expandable Pleural Blood Meal Membrane (organically ribbed longitudinal folds!)
    const sacGeom = makeDorsalSculptedShell(24, 24, (u, phi) => {
      const x = (u - 0.5) * 1.48;
      const env = Math.pow(Math.sin(Math.max(0.0, Math.min(1.0, u)) * Math.PI), 0.66);
      // Subtle organic intersegmental pleats + longitudinal pleural ripples so it never looks like a plastic egg!
      const segRipple = 1.0 + 0.032 * Math.sin(u * Math.PI * 14);
      const pleat = 1.0 + 0.022 * Math.cos(phi * 10);
      const ry = 0.23 * env * segRipple * pleat;
      const rz = 0.22 * env * segRipple * pleat;
      return [x, ry * Math.cos(phi), rz * Math.sin(phi)];
    });
    this.bloodSacMesh = new THREE.Mesh(sacGeom, this.materials.bloodAbdomen);
    this.bloodSacMesh.position.set(1.36, -0.02, 0);
    this.bloodSacMesh.rotation.z = -0.25;
    g.add(this.bloodSacMesh);
  }

  // ── LAYER 6: 6 ORGANICALLY CURVED WHITE-BANDED LEGS (HINGED CONDYLES, ANATOMICAL COXAE & CLAWS!) ──
  private buildSixBandedLegs(): void {
    const g = this.layers[6];

    /** Curved organic limb span with muscular taper, banded black/silver scale segments, and delicate bristles */
    const addCurvedBandedLimb = (
      parent: THREE.Group,
      pStart: THREE.Vector3,
      pMidBow: THREE.Vector3,
      pEnd: THREE.Vector3,
      rStart: number,
      rMid: number,
      rEnd: number,
      bands: Array<[number, number, boolean]>,
      withBristles = false
    ) => {
      const curve = new THREE.CatmullRomCurve3([pStart, pMidBow, pEnd]);
      const rAt = (t: number) => {
        if (t < 0.5) return rStart + (rMid - rStart) * (t * 2);
        return rMid + (rEnd - rMid) * ((t - 0.5) * 2);
      };
      for (const [t0, t1, isWhite] of bands) {
        const segs = Math.max(3, Math.round((t1 - t0) * 14));
        const mesh = makeTaperedCurvedTube(
          curve,
          t0,
          t1,
          rAt,
          isWhite ? this.materials.chitinSilver : this.materials.chitinDark,
          segs,
          8
        );
        parent.add(mesh);
      }

      // Delicate angled sensory tibial/femoral micro-bristles
      if (withBristles) {
        for (let k = 1; k <= 6; k++) {
          const t = k / 7;
          const p0 = curve.getPoint(t);
          const tan = curve.getTangent(t).normalize();
          const sideAxis = new THREE.Vector3(0, 1, 0).cross(tan).normalize();
          const p1 = p0
            .clone()
            .addScaledVector(tan, 0.068)
            .addScaledVector(sideAxis, (k % 2 === 0 ? 1 : -1) * 0.044);
          const hair = makeSegmentMesh(p0, p1, 0.0034, 0.0009, this.materials.setaeMat, 4);
          hair.userData.noShadow = true;
          parent.add(hair);
        }
      }
    };

    type LegSpec = {
      pairIdx: number;
      coxa: [number, number, number];
      knee: [number, number, number];
      ankle: [number, number, number];
      tarsusMid: [number, number, number];
      foot: [number, number, number];
      hindWhiteTip?: boolean;
    };

    const specs: LegSpec[] = [
      // Pair 0: Forelegs reaching gracefully forward & resting on floor
      {
        pairIdx: 0,
        coxa: [-0.30, 0.08, 0.15],
        knee: [-0.94, 0.78, 0.56],
        ankle: [-1.38, -0.68, 0.88],
        tarsusMid: [-1.78, -1.03, 1.08],
        foot: [-2.26, FLOOR_Y, 1.18],
      },
      // Pair 1: Midlegs splaying wide for steady stance on floor
      {
        pairIdx: 1,
        coxa: [-0.02, 0.05, 0.18],
        knee: [-0.20, 0.82, 0.88],
        ankle: [-0.32, -0.78, 1.34],
        tarsusMid: [-0.52, -1.06, 1.56],
        foot: [-0.82, FLOOR_Y, 1.72],
      },
      // Pair 2: Hindlegs sweeping far backward & curling gracefully UPWARD into air!
      {
        pairIdx: 2,
        coxa: [0.26, 0.06, 0.17],
        knee: [0.80, 0.76, 0.62],
        ankle: [1.86, 0.14, 0.94],
        tarsusMid: [2.52, 0.54, 1.08],
        foot: [3.08, 1.16, 1.14],
        hindWhiteTip: true,
      },
    ];

    for (const sp of specs) {
      for (const side of [-1, 1]) {
        const coxaWorld = new THREE.Vector3(sp.coxa[0], sp.coxa[1], sp.coxa[2] * side);
        const pivot = new THREE.Group();
        pivot.position.copy(coxaWorld);

        const toLocal = (arr: [number, number, number]) =>
          new THREE.Vector3(arr[0] - coxaWorld.x, arr[1] - coxaWorld.y, arr[2] * side - coxaWorld.z);

        const pKnee = toLocal(sp.knee);
        const pAnkle = toLocal(sp.ankle);
        const pTMid = toLocal(sp.tarsusMid);
        const pFoot = toLocal(sp.foot);

        // 1. Sculpted Organic Coxa + Curved Trochanter Condyle (NO blunt cone funnels!)
        const pHipTop = new THREE.Vector3(0, 0.09, -side * 0.05);
        const pHipMid = new THREE.Vector3(0, -0.02, side * 0.02);
        const pTroch = new THREE.Vector3(pKnee.x * 0.09, -0.055, side * 0.065);
        const coxaCurve = new THREE.CatmullRomCurve3([pHipTop, pHipMid, pTroch]);
        const coxaMesh = makeTaperedCurvedTube(
          coxaCurve,
          0,
          1,
          (t) => 0.068 * Math.sin(Math.min(1, t * 0.85 + 0.15) * Math.PI * 0.82) + 0.022,
          this.materials.chitinDark,
          8,
          8
        );
        const coxaSilver = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), this.materials.chitinSilver);
        coxaSilver.scale.set(1.1, 1.25, 0.5);
        coxaSilver.position.set(0, 0.01, side * 0.048);
        const trochJoint = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), this.materials.jointMembrane);
        trochJoint.position.copy(pTroch);
        pivot.add(coxaMesh, coxaSilver, trochJoint);

        // 2. Bowed Muscularly-Tapered Femur (swells slightly mid-shaft, sleekly narrows to hinged knee condyle!)
        const femMid = new THREE.Vector3().lerpVectors(pTroch, pKnee, 0.5).add(new THREE.Vector3(0, 0.09, side * 0.04));
        addCurvedBandedLimb(
          pivot,
          pTroch,
          femMid,
          pKnee,
          0.036,
          0.046,
          0.031,
          [
            [0.0, 0.12, true],
            [0.12, 0.91, false],
            [0.91, 1.0, true],
          ],
          true
        );

        // Sleek Articulated Knee Condyle (dark chitin hinge + tiny amber articular membrane — NO white ping-pong ball!)
        const kneeCondyle = new THREE.Mesh(new THREE.SphereGeometry(0.030, 8, 6), this.materials.jointMembrane);
        kneeCondyle.scale.set(1.1, 0.95, 0.95);
        kneeCondyle.position.copy(pKnee);
        pivot.add(kneeCondyle);

        // 3. Gently Bowed Slender Tibia with apical tibial spurs & fine bristles
        const tibMid = new THREE.Vector3().lerpVectors(pKnee, pAnkle, 0.5).add(new THREE.Vector3(sp.pairIdx === 2 ? 0.04 : -0.03, 0.05, side * 0.04));
        addCurvedBandedLimb(
          pivot,
          pKnee,
          tibMid,
          pAnkle,
          0.028,
          0.026,
          0.021,
          [
            [0.0, 0.06, true],
            [0.06, 0.93, false],
            [0.93, 1.0, true],
          ],
          true
        );

        // Paired microscopic apical tibial spurs at ankle joint
        const tibDir = new THREE.Vector3().subVectors(pAnkle, tibMid).normalize();
        for (const sSide of [-1, 1]) {
          const spurTip = pAnkle.clone().addScaledVector(tibDir, 0.055).add(new THREE.Vector3(0, -0.015, sSide * 0.022));
          const spur = makeSegmentMesh(pAnkle, spurTip, 0.005, 0.001, this.materials.setaeMat, 4);
          spur.userData.noShadow = true;
          pivot.add(spur);
        }

        // 4. Proximal Curved Tarsomeres (1-2: crisp alternating Aedes snow-white basal rings!)
        const t1Mid = new THREE.Vector3().lerpVectors(pAnkle, pTMid, 0.5).add(new THREE.Vector3(0, -0.02, 0));
        addCurvedBandedLimb(pivot, pAnkle, t1Mid, pTMid, 0.020, 0.018, 0.015, [
          [0.0, 0.24, true],
          [0.24, 0.56, false],
          [0.56, 0.78, true],
          [0.78, 1.0, false],
        ]);

        // 5. Distal Curved Tarsomeres (3-5: hind tarsomere 5 pure gleaming white!)
        const t2Mid = new THREE.Vector3().lerpVectors(pTMid, pFoot, 0.5).add(new THREE.Vector3(0, sp.hindWhiteTip ? -0.03 : 0.015, 0));
        addCurvedBandedLimb(
          pivot,
          pTMid,
          t2Mid,
          pFoot,
          0.015,
          0.012,
          0.008,
          sp.hindWhiteTip
            ? [
                [0.0, 0.26, true],
                [0.26, 0.54, false],
                [0.54, 0.74, true],
                [0.74, 0.84, false],
                [0.84, 1.0, true],
              ]
            : [
                [0.0, 0.28, true],
                [0.28, 0.65, false],
                [0.65, 0.84, true],
                [0.84, 1.0, false],
              ]
        );

        // Twin curved ungues (tarsal claws) + central empodium pad at foot apex
        const tipDir = new THREE.Vector3().subVectors(pFoot, t2Mid).normalize();
        for (const cSide of [-1, 1]) {
          const cMid = pFoot.clone().addScaledVector(tipDir, 0.028).add(new THREE.Vector3(0, 0.006, cSide * 0.015));
          const cTip = pFoot.clone().addScaledVector(tipDir, 0.052).add(new THREE.Vector3(0, -0.024, cSide * 0.024));
          const clawCurve = new THREE.CatmullRomCurve3([pFoot, cMid, cTip]);
          const claw = makeTaperedCurvedTube(clawCurve, 0, 1, (t) => 0.0048 * (1 - t * 0.78), this.materials.chitinDark, 4, 4);
          claw.userData.noShadow = true;
          pivot.add(claw);
        }

        g.add(pivot);
        this.legPivots.push({
          group: pivot,
          side,
          pairIdx: sp.pairIdx,
          basePos: coxaWorld.clone(),
        });
      }
    }
  }

  // ── LAYER 7: MUSEUM-GRADE ENTOMOLOGICAL INTERNAL ORGAN CORE (6 SEPARATELY EXPLODING BIOLOGICAL SYSTEMS!) ──
  private buildInternalOrgans(): void {
    const g = this.layers[7];
    g.add(
      this.organBrainGrp,
      this.organMuscleGrp,
      this.organSalivaryGrp,
      this.organDigestiveGrp,
      this.organHeartGrp,
      this.organNerveTracheaGrp
    );

    // 1. Supraesophageal Brain + Paired Optic Lobes + Muscular Cibarial Suction Pump
    const brain = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), this.materials.organBrain);
    brain.scale.set(0.95, 0.85, 1.35);
    brain.position.set(-0.74, 0.12, 0);
    const cibarium = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.10, 6, 8), this.materials.organMuscle);
    cibarium.rotation.z = Math.PI / 2 - 0.35;
    cibarium.position.set(-0.82, 0.03, 0);
    brain.userData.noShadow = true;
    cibarium.userData.noShadow = true;
    this.organBrainGrp.add(brain, cibarium);

    // 2. Striated Thoracic Indirect Flight Muscle Bundles
    for (const side of [-1, 1]) {
      for (let b = 0; b < 3; b++) {
        const dlm = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.48, 6, 10), this.materials.organMuscle);
        dlm.rotation.z = Math.PI / 2 - 0.08;
        dlm.position.set(-0.02, 0.36 + (b - 1) * 0.075, side * (0.065 + (b === 1 ? 0.02 : 0)));
        dlm.userData.noShadow = true;
        this.organMuscleGrp.add(dlm);
      }
      for (const mx of [-0.14, 0.12]) {
        const dvm = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.24, 5, 8), this.materials.organMuscle);
        dvm.position.set(mx, 0.26, side * 0.155);
        dvm.rotation.x = side * 0.18;
        dvm.userData.noShadow = true;
        this.organMuscleGrp.add(dvm);
      }
    }

    // 3. Paired 3-Lobed Acinar (Grape-Clustered!) Salivary Glands + Ducts
    for (const side of [-1, 1]) {
      for (let l = 0; l < 3; l++) {
        const yOff = (l - 1) * 0.055;
        const zOff = side * (0.10 + (l === 1 ? 0.025 : 0));
        for (let a = 0; a < 4; a++) {
          const acinus = new THREE.Mesh(new THREE.SphereGeometry(0.024 - a * 0.002, 8, 6), this.materials.organSalivary);
          acinus.position.set(-0.34 - a * 0.036, 0.16 + yOff + Math.sin(a * 1.4) * 0.012, zOff + (a % 2 === 0 ? 0.008 : -0.008));
          acinus.userData.noShadow = true;
          this.organSalivaryGrp.add(acinus);
        }
      }
      const duct = makeSegmentMesh(
        new THREE.Vector3(-0.46, 0.16, side * 0.085),
        new THREE.Vector3(-0.84, 0.02, side * 0.014),
        0.009,
        0.006,
        this.materials.organSalivary,
        6
      );
      duct.userData.noShadow = true;
      this.organSalivaryGrp.add(duct);
    }

    // 4. Translucent Honey-Amber Nectar Crops, Esophagus, Ribbed Midgut Stomach, Malpighian Tubules & Hindgut
    const cropMain = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), this.materials.organCrop);
    cropMain.scale.set(1.85, 0.82, 0.78);
    cropMain.position.set(0.56, 0.06, 0);
    cropMain.rotation.z = -0.22;
    cropMain.userData.noShadow = true;
    this.organDigestiveGrp.add(cropMain);
    for (const side of [-1, 1]) {
      const dorsalCrop = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), this.materials.organCrop);
      dorsalCrop.scale.set(1.5, 0.85, 0.85);
      dorsalCrop.position.set(0.46, 0.22, side * 0.065);
      dorsalCrop.userData.noShadow = true;
      this.organDigestiveGrp.add(dorsalCrop);
    }

    const esophCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.78, 0.04, 0),
      new THREE.Vector3(-0.12, 0.18, 0),
      new THREE.Vector3(0.45, 0.18, 0),
      new THREE.Vector3(0.88, 0.10, 0),
    ]);
    const esoph = makeTaperedCurvedTube(esophCurve, 0, 1, (t) => 0.016 + t * 0.012, this.materials.organHeart, 16, 7);
    esoph.userData.noShadow = true;
    this.organDigestiveGrp.add(esoph);

    const midgutGeom = makeDorsalSculptedShell(18, 16, (u, phi) => {
      const x = (u - 0.5) * 0.90;
      const env = Math.pow(Math.sin(Math.max(0.0, Math.min(1.0, u)) * Math.PI), 0.65);
      const ripple = 1.0 + 0.055 * Math.sin(u * Math.PI * 10) + 0.03 * Math.cos(phi * 6);
      return [x, 0.155 * env * ripple * Math.cos(phi), 0.145 * env * ripple * Math.sin(phi)];
    });
    this.midgutOrganMesh = new THREE.Mesh(midgutGeom, this.materials.organMidgut);
    this.midgutOrganMesh.position.set(1.26, 0.02, 0);
    this.midgutOrganMesh.rotation.z = -0.24;
    this.midgutOrganMesh.userData.noShadow = true;

    for (let k = 0; k < 4; k++) {
      const tx = -0.24 + k * 0.16;
      const tr = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.0055, 5, 16), this.materials.organTrachea);
      tr.rotation.y = Math.PI / 2;
      tr.rotation.x = 0.25 * (k % 2 === 0 ? 1 : -1);
      tr.position.set(tx, 0, 0);
      tr.userData.noShadow = true;
      this.midgutOrganMesh.add(tr);
    }
    this.organDigestiveGrp.add(this.midgutOrganMesh);

    for (let m = 0; m < 5; m++) {
      const baseAng = (m / 5) * Math.PI * 2;
      const mPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const f = i / 10;
        const a = baseAng + f * Math.PI * 2.4;
        const rad = 0.06 + Math.sin(f * Math.PI) * 0.11;
        mPts.push(new THREE.Vector3(1.68 - f * 0.26 + Math.sin(f * 6) * 0.04, -0.06 + Math.cos(a) * rad, Math.sin(a) * rad));
      }
      const tub = makeTaperedCurvedTube(new THREE.CatmullRomCurve3(mPts), 0, 1, () => 0.0075, this.materials.organMalpighian, 14, 5);
      tub.userData.noShadow = true;
      this.organDigestiveGrp.add(tub);
    }

    const hindCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.68, -0.08, 0),
      new THREE.Vector3(1.92, -0.14, 0),
      new THREE.Vector3(2.14, -0.20, 0),
    ]);
    const hindgut = makeTaperedCurvedTube(hindCurve, 0, 1, (t) => 0.022 + Math.sin(t * Math.PI) * 0.026, this.materials.organHeart, 10, 7);
    hindgut.userData.noShadow = true;
    this.organDigestiveGrp.add(hindgut);

    // 5. Chambered Peristaltic Dorsal Heart Vessel
    const heartCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, 0.20, 0),
      new THREE.Vector3(-0.08, 0.56, 0),
      new THREE.Vector3(0.56, 0.34, 0),
      new THREE.Vector3(1.36, 0.18, 0),
      new THREE.Vector3(2.04, -0.04, 0),
    ]);
    const aorta = makeTaperedCurvedTube(heartCurve, 0, 1, (t) => 0.016 + 0.011 * Math.sin(t * Math.PI * 12) * (t > 0.35 ? 1 : 0.2), this.materials.organHeart, 28, 7);
    aorta.userData.noShadow = true;
    this.organHeartGrp.add(aorta);

    // 6. Double-Cord Ventral Nerve Chain + 7 Ganglia + Silvery Breathing Tracheal Trunks
    const nerveCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.74, 0.06, 0),
      new THREE.Vector3(-0.10, 0.08, 0),
      new THREE.Vector3(0.54, 0.12, 0),
      new THREE.Vector3(1.32, -0.16, 0),
      new THREE.Vector3(1.98, -0.26, 0),
    ]);
    for (const side of [-1, 1]) {
      const cordPts = [0, 0.25, 0.5, 0.75, 1].map((t) => nerveCurve.getPoint(t).add(new THREE.Vector3(0, 0, side * 0.012)));
      const cord = makeTaperedCurvedTube(new THREE.CatmullRomCurve3(cordPts), 0, 1, () => 0.0065, this.materials.organNerve, 18, 5);
      cord.userData.noShadow = true;
      this.organNerveTracheaGrp.add(cord);

      const trachPts = [
        new THREE.Vector3(-0.56, 0.22, side * 0.12),
        new THREE.Vector3(0.02, 0.30, side * 0.18),
        new THREE.Vector3(0.62, 0.20, side * 0.15),
        new THREE.Vector3(1.36, 0.02, side * 0.14),
        new THREE.Vector3(1.94, -0.14, side * 0.09),
      ];
      const trunk = makeTaperedCurvedTube(new THREE.CatmullRomCurve3(trachPts), 0, 1, (t) => 0.012 * (1 - t * 0.35), this.materials.organTrachea, 18, 6);
      trunk.userData.noShadow = true;
      this.organNerveTracheaGrp.add(trunk);
    }

    for (let i = 0; i < 7; i++) {
      const p = nerveCurve.getPoint(0.10 + i * 0.14);
      const gang = new THREE.Mesh(new THREE.SphereGeometry(i < 2 ? 0.032 : 0.022, 8, 6), this.materials.organNerve);
      gang.scale.set(1.2, 0.85, 1.3);
      gang.position.copy(p);
      gang.userData.noShadow = true;
      this.organNerveTracheaGrp.add(gang);
    }
  }

  private syncInternalVisibility(): void {
    const exposed =
      this.explodeAmt > 0.04 ||
      this.focusedLayer === 7 ||
      !this.layerVis[3] ||
      !this.layerVis[5] ||
      this.blueprintOn;
    this.layers[7].visible = this.layerVis[7] && exposed;
  }

  public setLayerVisibility(vis: boolean[]): void {
    for (let i = 0; i < 8; i++) {
      this.layerVis[i] = vis[i];
      this.layers[i].visible = vis[i];
    }
    this.syncInternalVisibility();
  }

  public setFocusLayer(layerId: number): void {
    this.focusedLayer = layerId;
    if (!this.blueprintOn) {
      this.materials.setFocusLayer(layerId, this.meshesByLayer);
    }
    this.syncInternalVisibility();
  }

  public setBlueprint(on: boolean): void {
    this.blueprintOn = on;
    this.root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (!m.userData.baseMat) m.userData.baseMat = m.material;
        m.material = on ? this.materials.blueprint : m.userData.baseMat;
      }
    });
    if (!on && this.focusedLayer >= 0) {
      this.materials.setFocusLayer(this.focusedLayer, this.meshesByLayer);
    }
    this.syncInternalVisibility();
  }

  public updatePose(
    dt: number,
    bloodLevel: number,
    wingSpeed: number,
    explodeAmt: number,
    proboscisOpen: number
  ): void {
    this.explodeAmt = explodeAmt;
    this.syncInternalVisibility();
    this.materials.updateBloodAppearance(bloodLevel);

    const flight = Math.min(1, wingSpeed * 2.2);
    const visualWingHz = wingSpeed <= 0.005 ? 0 : 2.5 + wingSpeed * 11.5;
    this.wingPhase = (this.wingPhase + dt * visualWingHz * Math.PI * 2) % (Math.PI * 200);

    const hoverBob = flight * (0.42 + Math.sin(this.wingPhase * 0.5) * 0.045);
    this.bodyHoverGroup.position.y = hoverBob + explodeAmt * 0.22;

    // 1. MULTI-PART ENTOMOLOGICAL DISSECTION (42+ INDIVIDUALLY SEPARATING STRUCTURES!)
    const e = explodeAmt;
    this.layers[0].position.set(-e * 0.88, e * 0.24, 0);
    this.layers[1].position.set(-e * 1.38, e * 0.58, 0);
    this.layers[2].position.set(-e * 1.12, -e * 0.16, 0);
    this.layers[3].position.set(0, e * 0.68, 0);
    this.layers[4].position.set(e * 0.18, e * 1.12, 0);
    this.layers[5].position.set(e * 0.96, 0.0, 0);
    this.layers[6].position.set(0, -e * 0.42, 0);
    this.layers[7].position.set(0, 0, 0);

    // 6 Internal Organ Systems fan out cleanly inside the exposed cavity!
    this.organBrainGrp.position.set(-e * 0.46, e * 0.28, 0);
    this.organMuscleGrp.position.set(0, e * 0.34, 0);
    this.organSalivaryGrp.position.set(-e * 0.24, -e * 0.30, e * 0.26);
    this.organDigestiveGrp.position.set(e * 0.26, -e * 0.12, 0);
    this.organHeartGrp.position.set(e * 0.22, e * 0.44, 0);
    this.organNerveTracheaGrp.position.set(e * 0.12, -e * 0.52, 0);

    // 2. PROBOSCIS 6-STYLET FASCICLE RETRACTION & WIDE DRAMATIC FAN-OUT
    const open = Math.max(proboscisOpen, Math.min(1, e * 1.25));
    this.labiumBasePivot.rotation.z = open * 0.56;
    this.labiumDistalPivot.rotation.z = -open * 0.98;
    const fanBoost = 1.0 + e * 0.65;
    for (let i = 0; i < this.stylets.length; i++) {
      const st = this.stylets[i];
      st.mesh.visible = open > 0.02;
      st.mesh.position.set(-e * (0.06 + i * 0.03), st.spreadY * open * fanBoost, st.spreadZ * open * fanBoost);
      st.mesh.rotation.y = st.spreadZ * open * 1.65;
      st.mesh.rotation.z = -st.spreadY * open * 1.15;
    }

    // 3. IRIDESCENT WINGS & GYROSCOPIC HALTERES (individual left/right lateral separation!)
    const flap = flight > 0.01 ? Math.sin(this.wingPhase) * 0.62 * flight : 0;
    const pitch = flight > 0.01 ? Math.cos(this.wingPhase) * 0.26 * flight : 0;
    const spreadY = 0.08 + flight * 1.16 + e * 0.58;
    const restPitchZ = -0.14 * (1 - flight) + e * 0.14;

    this.wingLeftPivot.position.set(0.14, 0.55 + e * 0.16, -0.22 - e * 0.42);
    this.wingRightPivot.position.set(0.14, 0.55 + e * 0.16, 0.22 + e * 0.42);
    this.wingLeftPivot.rotation.set(-0.08 * (1 - flight) + flap, spreadY, restPitchZ + pitch);
    this.wingRightPivot.rotation.set(0.08 * (1 - flight) - flap, -spreadY, restPitchZ + pitch);

    this.haltereLeftPivot.position.set(0.46 + e * 0.16, 0.34 + e * 0.18, -0.23 - e * 0.34);
    this.haltereRightPivot.position.set(0.46 + e * 0.16, 0.34 + e * 0.18, 0.23 + e * 0.34);
    const haltOsc = flight > 0.01 ? -Math.sin(this.wingPhase) * 0.55 * flight : 0;
    this.haltereLeftPivot.rotation.x = haltOsc;
    this.haltereRightPivot.rotation.x = -haltOsc;

    const antBreath = Math.sin(performance.now() * 0.0022) * 0.032;
    if (this.antennaPivots.length === 2) {
      this.antennaPivots[0].rotation.z = antBreath;
      this.antennaPivots[1].rotation.z = -antBreath * 0.8;
    }

    // 4. BLOOD MEAL ENGORGEMENT + 16 TELESCOPING DORSAL TERGITE & VENTRAL STERNITE ARMOR PLATES!
    const b = Math.max(0, Math.min(1, bloodLevel));
    this.bloodSacMesh.scale.set(
      0.86 + b * 0.26,
      0.54 + b * 1.44,
      0.66 + b * 1.12
    );
    this.bloodSacMesh.position.set(1.36 + b * 0.05, -0.02 - b * 0.13, 0);

    this.midgutOrganMesh.scale.set(
      0.88 + b * 0.34,
      0.72 + b * 1.18,
      0.76 + b * 1.05
    );

    this.abdSegments.forEach((seg, sIdx) => {
      const spreadX = (seg.basePos.x - 1.35) * (b * 0.07 + e * 0.38);
      const stepWave = (0.55 + 0.45 * seg.bellyWeight) * e;
      // 8 Dorsal tergites lift & telescope cleanly above the blood sac
      const tergLift = seg.bellyWeight * b * 0.11 + stepWave * 0.58 + (sIdx % 2) * e * 0.08;
      seg.tergite.position.set(seg.basePos.x + spreadX, seg.basePos.y + tergLift, 0);
      seg.tergite.scale.set(1.0, 1.0 + seg.bellyWeight * b * 0.18, 1.0 + seg.bellyWeight * b * 0.38);

      // 8 Ventral sternites drop & telescope cleanly below the blood sac
      const sternDrop = -seg.bellyWeight * b * 0.25 - stepWave * 0.56 - (sIdx % 2) * e * 0.06;
      seg.sternite.position.set(seg.basePos.x + spreadX, seg.basePos.y + sternDrop, 0);
      seg.sternite.scale.set(1.0, 1.0 + seg.bellyWeight * b * 0.22, 1.0 + seg.bellyWeight * b * 0.38);
    });

    // 5. ALL 6 INDIVIDUAL WHITE-BANDED LEGS FAN OUT DRAMATICALLY FROM THORACIC SOCKETS
    for (const lp of this.legPivots) {
      const tuckX = lp.side * flight * (lp.pairIdx === 0 ? -0.18 : lp.pairIdx === 1 ? -0.22 : -0.14);
      const tuckZ = flight * (lp.pairIdx === 0 ? 0.56 : lp.pairIdx === 1 ? 0.44 : -0.16);
      lp.group.rotation.set(tuckX, 0, tuckZ);
      lp.group.position.set(
        lp.basePos.x + (lp.pairIdx - 1) * e * 0.48,
        lp.basePos.y - e * 0.18,
        lp.basePos.z + lp.side * e * 0.72
      );
    }
  }
}
