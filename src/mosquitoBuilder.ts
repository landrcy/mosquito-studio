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

  for (const obj of toRemove) {
    obj.parent?.remove(obj);
  }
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
 * Parametric organic tube/shell geometry with exact dorsal-aligned UV mapping:
 *   u in [0, 1] = anterior (-X) -> posterior (+X)
 *   v in [0, 1] = circumference where v = 0.5 is DORSAL TOP (+Y), 0.25/0.75 are LEFT/RIGHT flanks, 0/1 is VENTRAL!
 */
function makeDorsalSculptedShell(
  uSegs: number,
  vSegs: number,
  sampleFn: (u: number, phi: number) => [number, number, number]
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSegs; iu++) {
    const u = iu / uSegs;
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const phi = (v - 0.5) * Math.PI * 2;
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

interface TergiteRef {
  group: THREE.Group;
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
  private tergites: TergiteRef[] = [];
  private bloodSacMesh!: THREE.Mesh;
  private midgutOrganMesh!: THREE.Mesh;
  private legPivots: { group: THREE.Group; side: number; pairIdx: number; basePos: THREE.Vector3 }[] = [];
  private antennaPivots: THREE.Group[] = [];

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

    // Merge static geometry per material inside each rigid assembly for silky 60fps & fast WebGL!
    mergeGroupByMaterial(this.layers[0]);
    for (const ant of this.antennaPivots) mergeGroupByMaterial(ant);
    mergeGroupByMaterial(this.layers[1], this.antennaPivots);
    mergeGroupByMaterial(this.labiumBasePivot, [this.labiumDistalPivot]);
    mergeGroupByMaterial(this.labiumDistalPivot);
    mergeGroupByMaterial(this.layers[3], [this.haltereLeftPivot, this.haltereRightPivot]);
    mergeGroupByMaterial(this.haltereLeftPivot);
    mergeGroupByMaterial(this.haltereRightPivot);
    for (const t of this.tergites) mergeGroupByMaterial(t.group);
    for (const lp of this.legPivots) mergeGroupByMaterial(lp.group);
    mergeGroupByMaterial(this.layers[7], [this.midgutOrganMesh]);

    // Register meshes per layer & shadows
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

  // ── LAYER 0: HEAD CAPSULE, HEXAGONAL COMPOUND EYES, VERTEX SCALES & PEDICELS ──
  private buildHeadAndEyes(): void {
    const g = this.layers[0];
    const hx = -0.78;
    const hy = 0.08;

    // Slender dark cervical neck connecting thorax to head
    const neck = makeSegmentMesh(
      new THREE.Vector3(-0.56, 0.18, 0),
      new THREE.Vector3(hx + 0.14, hy + 0.02, 0),
      0.10,
      0.085,
      this.materials.chitinDark,
      12
    );
    g.add(neck);

    // Dark scaled occiput / cranium capsule
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.21, 22, 16), this.materials.chitinDark);
    cranium.scale.set(0.95, 0.96, 1.05);
    cranium.position.set(hx, hy, 0);
    g.add(cranium);

    // Diagnostic gleaming silvery-white vertex stripe & posterior ocular margin ring!
    const vertexStripe = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.036, 0.14, 6, 12),
      this.materials.chitinSilver
    );
    vertexStripe.rotation.z = Math.PI / 2 - 0.35;
    vertexStripe.position.set(hx + 0.01, hy + 0.195, 0);
    g.add(vertexStripe);

    for (const side of [-1, 1]) {
      // Huge kidney-shaped compound eye with hexagonal convex ommatidia normal map!
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.185, 24, 18), this.materials.compoundEye);
      eye.scale.set(0.94, 1.04, 0.80);
      eye.position.set(hx - 0.03, hy + 0.01, side * 0.132);
      g.add(eye);

      // Silvery-white orbital scale border curving behind each eye (matches reference!)
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.175, 0.018, 8, 22, Math.PI * 1.15),
        this.materials.chitinSilver
      );
      rim.position.set(hx + 0.02, hy + 0.01, side * 0.115);
      rim.rotation.y = side * 0.55;
      rim.rotation.z = -Math.PI * 0.55;
      g.add(rim);

      // Swollen globular antennal pedicel (torus) between eyes with silvery inner rim
      const torus = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 12), this.materials.chitinDark);
      torus.position.set(hx - 0.155, hy + 0.06, side * 0.078);
      const torusRim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.014, 6, 14), this.materials.chitinSilver);
      torusRim.position.set(hx - 0.18, hy + 0.068, side * 0.088);
      torusRim.rotation.y = Math.PI / 2 + side * 0.35;
      g.add(torus, torusRim);

      // Silvery white scale tufts on the clypeus (distinctive Aedes aegypti ID feature!)
      const clypTuft = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), this.materials.chitinSilver);
      clypTuft.position.set(hx - 0.19, hy - 0.04, side * 0.035);
      g.add(clypTuft);
    }

    // Clypeus snout bridge above proboscis base
    const clypeus = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.068, 0.13, 12), this.materials.chitinDark);
    clypeus.rotation.z = Math.PI / 2 - 0.45;
    clypeus.position.set(hx - 0.17, hy - 0.06, 0);
    g.add(clypeus);
  }

  // ── LAYER 1: 13-SEGMENT WHORLED ANTENNAE & SILVER-TIPPED MAXILLARY PALPS ──
  private buildAntennaeAndPalps(): void {
    const g = this.layers[1];

    for (const side of [-1, 1]) {
      // Graceful arched female antenna with 13 beaded flagellomeres & whorled sensory setae
      const antPivot = new THREE.Group();
      antPivot.position.set(-0.94, 0.145, side * 0.082);
      const pts: THREE.Vector3[] = [];
      const segCount = 13;
      for (let i = 0; i <= segCount; i++) {
        const t = i / segCount;
        const x = -t * 1.15;
        const y = t * 0.56 + Math.sin(t * Math.PI) * 0.06;
        const z = side * (t * 0.46 + t * t * 0.12);
        pts.push(new THREE.Vector3(x, y, z));
      }

      for (let i = 0; i < segCount; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const r0 = 0.015 * (1 - (i / segCount) * 0.55);
        const r1 = 0.015 * (1 - ((i + 1) / segCount) * 0.55);
        const seg = makeSegmentMesh(p0, p1, r0, r1, this.materials.chitinDark, 6);
        seg.userData.noShadow = true;
        antPivot.add(seg);

        // Delicate sensory setae whorl radiating from every joint ring
        if (i < segCount - 1) {
          const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
          const hairLen = 0.17 * (1 - (i / segCount) * 0.45);
          for (let h = 0; h < 5; h++) {
            const ha = (h / 5) * Math.PI * 2 + i * 0.45;
            const out = new THREE.Vector3(
              dir.x * 0.55,
              dir.y * 0.55 + Math.cos(ha) * 0.82,
              dir.z * 0.55 + Math.sin(ha) * 0.82
            ).normalize();
            const tip = p0.clone().addScaledVector(out, hairLen);
            const hair = makeSegmentMesh(p0, tip, 0.0045, 0.0012, this.materials.setaeMat, 4);
            hair.userData.noShadow = true;
            antPivot.add(hair);
          }
        }
      }
      g.add(antPivot);
      this.antennaPivots.push(antPivot);

      // Short dark maxillary palp flanking proboscis base with bright snow-white silver tip!
      const pStart = new THREE.Vector3(-0.95, -0.01, side * 0.048);
      const pMid = new THREE.Vector3(-1.20, -0.145, side * 0.088);
      const pTip = new THREE.Vector3(-1.31, -0.205, side * 0.098);
      const palpDark = makeSegmentMesh(pStart, pMid, 0.025, 0.022, this.materials.chitinDark, 8);
      const palpSilver = makeSegmentMesh(pMid, pTip, 0.023, 0.016, this.materials.chitinSilver, 8);
      const palpCap = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), this.materials.chitinSilver);
      palpCap.position.copy(pTip);
      g.add(palpDark, palpSilver, palpCap);
    }
  }

  // ── LAYER 2: 6-STYLET PIERCING PROBOSCIS (RETRACTING LABIUM + 6 FASCICLE NEEDLES) ──
  private buildProboscisFascicle(): void {
    const g = this.layers[2];
    const len = 1.62;

    // Pivot at base of mouthparts, angled smoothly downward-forward (-X, -Y)
    this.proboscisRoot.position.set(-0.95, -0.04, 0);
    this.proboscisRoot.rotation.z = 0.50; // Local -X points forward-downward ~29 deg!
    g.add(this.proboscisRoot);

    // 1. OUTER SCALY LABIUM SHEATH (hinged in 2 articulated halves so it bends back like real feeding!)
    this.labiumBasePivot.position.set(0, 0, 0);
    this.proboscisRoot.add(this.labiumBasePivot);

    // Closed scaly labium sheath wrapping snugly around the 6 stylets at rest, elbowing back on feed/dissect!
    const halfLen = len * 0.50;
    const makeSheathHalf = (segLen: number, rStart: number, rEnd: number) => {
      const geom = new THREE.CylinderGeometry(rEnd, rStart, segLen, 14, 1, false);
      geom.rotateZ(Math.PI / 2); // Align along -X
      geom.translate(-segLen * 0.5, 0, 0);
      return new THREE.Mesh(geom, this.materials.chitinDark);
    };

    const sheathProx = makeSheathHalf(halfLen, 0.036, 0.031);
    this.labiumBasePivot.add(sheathProx);

    this.labiumDistalPivot.position.set(-halfLen, 0, 0);
    this.labiumBasePivot.add(this.labiumDistalPivot);
    const sheathDist = makeSheathHalf(halfLen, 0.031, 0.024);
    this.labiumDistalPivot.add(sheathDist);

    // Twin velvety tip labella pads at proboscis apex
    for (const side of [-1, 1]) {
      const labella = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.065, 5, 8), this.materials.chitinDark);
      labella.rotation.z = Math.PI / 2;
      labella.position.set(-halfLen - 0.04, -0.005, side * 0.014);
      this.labiumDistalPivot.add(labella);
    }

    // 2. INTERNAL 6-STYLET HYPODERMIC FASCICLE (nested completely inside sheath at rest, fanned cleanly when retracted!)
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

      // Microscopic cutting saw-teeth along the tip of the paired Maxillae!
      if (serrated) {
        for (let t = 0; t < 7; t++) {
          const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.022, 4), mat);
          tooth.position.set(-len * (0.86 + t * 0.022), 0, spreadZ > 0 ? 0.008 : -0.008);
          tooth.rotation.x = spreadZ > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          tooth.rotation.z = -0.35;
          tooth.userData.noShadow = true;
          grp.add(tooth);
        }
        mergeGroupByMaterial(grp);
      }
      this.proboscisRoot.add(grp);
      this.stylets.push({ mesh: grp, spreadY, spreadZ });
    };

    // #1 Labrum (main dorsal food-sucking canal — shifts crimson with blood meal!)
    addStylet(0.016, 0.005, this.materials.labrumCanal, 0.075, 0.0);
    // #2 Hypopharynx (central saliva duct)
    addStylet(0.009, 0.0025, this.materials.styletAmber, -0.025, 0.0);
    // #3 & #4 Mandibles (left & right piercing needles)
    addStylet(0.008, 0.002, this.materials.styletAmber, 0.032, -0.055);
    addStylet(0.008, 0.002, this.materials.styletAmber, 0.032, 0.055);
    // #5 & #6 Maxillae / Laciniae (paired micro-serrated tissue saws!)
    addStylet(0.010, 0.003, this.materials.styletAmber, -0.045, -0.075, true);
    addStylet(0.010, 0.003, this.materials.styletAmber, -0.045, 0.075, true);
  }

  // ── LAYER 3: ARCHED THORAX (SILVERY-WHITE DORSAL LYRE), SCUTELLUM, COXAE & HALTERES ──
  private buildThoraxAndHalteres(): void {
    const g = this.layers[3];

    // Sculpted arched pear-shaped Aedes aegypti Thorax with exact dorsal-lyre UV alignment!
    const thoraxGeom = makeDorsalSculptedShell(30, 28, (u, phi) => {
      // x spans anterior pronotum (-0.62) -> posterior scutellum (+0.58)
      const x = -0.62 + u * 1.20;
      // Classic humped mosquito mesonotum arch: rises steep in front, rounds high at u=0.40, tapers down back
      const env = Math.pow(Math.sin(Math.max(0.001, Math.min(0.999, u)) * Math.PI), 0.62);
      const dorsalHump = 0.24 + 0.22 * Math.sin(Math.pow(u, 0.72) * Math.PI);
      const ryTop = 0.44 * env;
      const ryBot = 0.36 * env * (0.88 + 0.18 * Math.sin(u * Math.PI));
      const rz = 0.34 * env * (1.0 - 0.16 * Math.max(0, -Math.cos(phi))); // Pinches slightly toward ventral coxae

      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const ry = c >= 0 ? ryTop : ryBot;
      const y = dorsalHump + ry * c;
      const z = rz * s;
      return [x, y, z];
    });
    const thoraxMesh = new THREE.Mesh(thoraxGeom, this.materials.thoraxLyre);
    g.add(thoraxMesh);

    // Trilobed Posterior Scutellum shield tipped with silvery-white scales
    for (const [sz, scale] of [[-0.12, 0.85], [0, 1.0], [0.12, 0.85]] as const) {
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.075 * scale, 12, 10), this.materials.chitinSilver);
      lobe.scale.set(1.2, 0.75, 0.95);
      lobe.position.set(0.55, 0.43, sz);
      g.add(lobe);
    }

    // Lower postnotum bridge connecting thorax cleanly into abdomen base
    const postnotum = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), this.materials.chitinDark);
    postnotum.scale.set(1.0, 0.9, 1.0);
    postnotum.position.set(0.49, 0.27, 0);
    g.add(postnotum);

    // Delicate arched dorsal thoracic bristles (acrostichal & dorsocentral setae!)
    for (let i = 0; i < 14; i++) {
      const t = 0.14 + (i / 13) * 0.72;
      const x = -0.62 + t * 1.20;
      const env = Math.pow(Math.sin(t * Math.PI), 0.62);
      const yTop = 0.24 + 0.22 * Math.sin(Math.pow(t, 0.72) * Math.PI) + 0.44 * env;
      for (const side of [-1, 1]) {
        const z = side * (0.09 + 0.12 * Math.sin(t * Math.PI));
        const p0 = new THREE.Vector3(x, yTop - 0.02, z);
        const p1 = new THREE.Vector3(x + 0.12, yTop + 0.11, z * 1.12);
        const bristle = makeSegmentMesh(p0, p1, 0.005, 0.0012, this.materials.setaeMat, 4);
        bristle.userData.noShadow = true;
        g.add(bristle);
      }
    }

    // Paired Gyroscopic Halteres (clubbed balancing organs right behind wing roots!)
    const buildHaltere = (pivot: THREE.Group, side: number) => {
      pivot.position.set(0.46, 0.34, side * 0.23);
      const stalk = makeSegmentMesh(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 0.04, side * 0.17),
        0.011,
        0.007,
        this.materials.halterePale,
        6
      );
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), this.materials.halterePale);
      knob.scale.set(1.25, 0.9, 0.95);
      knob.position.set(0.09, 0.045, side * 0.19);
      stalk.userData.noShadow = true;
      knob.userData.noShadow = true;
      pivot.add(stalk, knob);
      g.add(pivot);
    };
    buildHaltere(this.haltereLeftPivot, -1);
    buildHaltere(this.haltereRightPivot, 1);
  }

  // ── LAYER 4: CAMBERED IRIDESCENT VEINED FOREWINGS (REAL MICROSCOPIC WING RGBA!) ──
  private buildIridescentWings(): void {
    const g = this.layers[4];

    const makeWingMesh = (side: number) => {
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
          const v = iv / vSegs; // v=1 leading costal edge, v=0 trailing posterior fringe!
          const x = u * wLen;
          // For side=+1 (Right wing): costal edge points outward (+Z) when unfolded, or outward-forward.
          // Specifically: when folded along +X, costal edge sits on the OUTER lateral side (+Z for right wing, -Z for left wing)!
          // So v=1 -> z = side * (+0.20), v=0 (trailing fringe) -> z = side * (-0.64) overlapping neatly over dorsal midline!
          const z = side * ((v - 0.74) * wWid);
          // Natural aerodynamic airfoil camber + slight downward droop toward tip
          const camber = 0.075 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
          const arch = -0.06 * u * u;
          const y = camber + arch;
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
          indices.push(a, b, d);
          indices.push(b, c, d);
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geom.setIndex(indices);
      geom.computeVertexNormals();
      const mesh = new THREE.Mesh(geom, this.materials.wingMembrane);
      mesh.userData.noShadow = true;
      mesh.renderOrder = 4;
      return mesh;
    };

    this.wingLeftPivot.position.set(0.14, 0.56, -0.22);
    this.wingLeftPivot.add(makeWingMesh(-1));
    this.wingRightPivot.position.set(0.14, 0.56, 0.22);
    this.wingRightPivot.add(makeWingMesh(1));
    g.add(this.wingLeftPivot, this.wingRightPivot);
  }

  // ── LAYER 5: 8 BANDED ABDOMINAL TERGITES + EXPANDABLE TRANSLUCENT BLOOD MEAL SAC ──
  private buildAbdomenAndBlood(): void {
    const g = this.layers[5];

    // Smooth dorsal-downward curve matching resting Aedes aegypti abdomen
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
      const segLen = p0.distanceTo(p1) * 1.18; // Telescoping overlap!
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);

      // Taper profile along abdomen (fullest around segments 2-4, pointed tapering tip at 7)
      const radiusAt = (t: number) => {
        const base = 0.245 * Math.sin(Math.pow(Math.max(0.06, Math.min(0.98, t)), 0.72) * Math.PI);
        return Math.max(0.045, base + (t < 0.2 ? 0.09 * (1 - t * 5) : 0));
      };
      const rA = radiusAt(t0);
      const rB = radiusAt(t1);

      const segGroup = new THREE.Group();
      segGroup.position.copy(pm);
      segGroup.rotation.z = angle;

      const shellGeom = makeDorsalSculptedShell(8, 20, (u, phi) => {
        const x = (u - 0.5) * segLen;
        const r = rA + (rB - rA) * u;
        // Slight lip flare at posterior margin so every chitinous ring catches specular edge light!
        const flare = 1.0 + 0.07 * u;
        const ry = r * 1.04 * flare;
        const rz = r * 0.96 * flare;
        return [x, ry * Math.cos(phi), rz * Math.sin(phi)];
      });
      const segMesh = new THREE.Mesh(shellGeom, this.materials.tergiteBanded);
      segGroup.add(segMesh);

      // Fine trailing hairs along terminal segment + paired tiny apical cerci
      if (s === segCount - 1) {
        for (const side of [-1, 1]) {
          const cercus = makeSegmentMesh(
            new THREE.Vector3(segLen * 0.42, 0.0, side * 0.025),
            new THREE.Vector3(segLen * 0.78, -0.01, side * 0.045),
            0.022,
            0.008,
            this.materials.chitinDark,
            6
          );
          segGroup.add(cercus);
        }
      }

      const bellyWeight = Math.sin(tm * Math.PI);
      this.tergites.push({
        group: segGroup,
        basePos: pm.clone(),
        baseRotZ: angle,
        bellyWeight,
      });
      g.add(segGroup);
    }

    // Expandable Translucent Pleural Blood Meal Sac (swells plump & deep garnet-crimson ventrally!)
    const sacGeom = new THREE.SphereGeometry(0.24, 24, 18);
    sacGeom.scale(3.15, 0.95, 0.92);
    this.bloodSacMesh = new THREE.Mesh(sacGeom, this.materials.bloodAbdomen);
    this.bloodSacMesh.position.set(1.36, -0.02, 0);
    this.bloodSacMesh.rotation.z = -0.25;
    this.bloodSacMesh.renderOrder = 2;

    // Delicate dark chitinous ventral sternite bands riding across the belly of the expanding blood sac!
    for (let i = 0; i < 5; i++) {
      const u = -0.45 + i * 0.22;
      const sx = u * 0.72;
      const env = Math.sqrt(Math.max(0.12, 1.0 - (sx / 0.75) ** 2));
      const sternite = new THREE.Mesh(
        new THREE.TorusGeometry(0.228 * env, 0.015, 6, 16, Math.PI * 0.62),
        this.materials.tergiteBanded
      );
      sternite.position.set(sx, -0.01, 0);
      sternite.rotation.y = Math.PI / 2;
      sternite.rotation.x = Math.PI * 0.69;
      sternite.userData.noShadow = true;
      this.bloodSacMesh.add(sternite);
    }
    g.add(this.bloodSacMesh);
  }

  // ── LAYER 6: 6 ULTRA-SLENDER WHITE-BANDED LEGS (CLASSIC AEDES AEGYPTI POSTURE!) ──
  private buildSixBandedLegs(): void {
    const g = this.layers[6];

    // Helper to build a sharply striped black-and-white multi-segment leg with fine bristles!
    const addBandedSpan = (
      parent: THREE.Group,
      a: THREE.Vector3,
      b: THREE.Vector3,
      rA: number,
      rB: number,
      bands: Array<[number, number, boolean]>, // [tStart, tEnd, isWhite]
      withBristles = false
    ) => {
      for (const [t0, t1, isWhite] of bands) {
        const p0 = new THREE.Vector3().lerpVectors(a, b, t0);
        const p1 = new THREE.Vector3().lerpVectors(a, b, t1);
        const rad0 = rA + (rB - rA) * t0;
        const rad1 = rA + (rB - rA) * t1;
        const seg = makeSegmentMesh(
          p0,
          p1,
          rad0,
          rad1,
          isWhite ? this.materials.chitinSilver : this.materials.chitinDark,
          7
        );
        parent.add(seg);
      }

      // Delicate oblique sensory tibial bristles
      if (withBristles) {
        const dir = new THREE.Vector3().subVectors(b, a).normalize();
        const sideAxis = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
        for (let k = 1; k <= 5; k++) {
          const t = k / 6;
          const p0 = new THREE.Vector3().lerpVectors(a, b, t);
          const p1 = p0
            .clone()
            .addScaledVector(dir, 0.06)
            .addScaledVector(sideAxis, (k % 2 === 0 ? 1 : -1) * 0.055);
          const hair = makeSegmentMesh(p0, p1, 0.0038, 0.001, this.materials.setaeMat, 4);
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
      // Pair 0: Forelegs reaching gracefully forward & resting on studio floor
      {
        pairIdx: 0,
        coxa: [-0.32, 0.06, 0.15],
        knee: [-0.94, 0.80, 0.56],
        ankle: [-1.38, -0.68, 0.88],
        tarsusMid: [-1.78, -1.03, 1.08],
        foot: [-2.26, FLOOR_Y, 1.18],
      },
      // Pair 1: Midlegs splaying wide for steady stance on studio floor
      {
        pairIdx: 1,
        coxa: [-0.02, 0.03, 0.18],
        knee: [-0.20, 0.84, 0.88],
        ankle: [-0.32, -0.78, 1.34],
        tarsusMid: [-0.52, -1.06, 1.56],
        foot: [-0.82, FLOOR_Y, 1.72],
      },
      // Pair 2: Hindlegs sweeping far backward & curling gracefully UPWARD into air (iconic Aedes pose!)
      {
        pairIdx: 2,
        coxa: [0.28, 0.04, 0.17],
        knee: [0.80, 0.78, 0.62],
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

        const pCoxaTop = new THREE.Vector3(0, 0.10, -side * 0.05);
        const pTroch = new THREE.Vector3(0, -0.05, side * 0.03);
        const pKnee = toLocal(sp.knee);
        const pAnkle = toLocal(sp.ankle);
        const pTMid = toLocal(sp.tarsusMid);
        const pFoot = toLocal(sp.foot);

        // Organic tapered thoracic coxa tucked seamlessly into ventral pleura + smooth trochanter ball socket
        pivot.add(makeSegmentMesh(pCoxaTop, pTroch, 0.078, 0.046, this.materials.chitinDark, 10));
        const trochBall = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), this.materials.chitinDark);
        trochBall.position.copy(pTroch);
        const coxaSpot = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), this.materials.chitinSilver);
        coxaSpot.position.set(0, 0.015, side * 0.042);
        pivot.add(trochBall, coxaSpot);

        // Femur: dark with gleaming pale base stripe & bright snow-white knee spot!
        addBandedSpan(
          pivot,
          pTroch,
          pKnee,
          0.042,
          0.032,
          [
            [0.0, 0.14, true],
            [0.14, 0.90, false],
            [0.90, 1.0, true],
          ],
          true
        );

        // Round knee joint articulation ball
        const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), this.materials.chitinSilver);
        kneeJoint.position.copy(pKnee);
        pivot.add(kneeJoint);

        // Tibia: jet-black scaled shaft with crisp white basal & apical knee/ankle ticks + bristles!
        addBandedSpan(
          pivot,
          pKnee,
          pAnkle,
          0.030,
          0.022,
          [
            [0.0, 0.07, true],
            [0.07, 0.92, false],
            [0.92, 1.0, true],
          ],
          true
        );

        // Proximal Tarsus (Tarsomeres 1–2: bold alternating white & black rings!)
        addBandedSpan(pivot, pAnkle, pTMid, 0.021, 0.015, [
          [0.0, 0.24, true],
          [0.24, 0.56, false],
          [0.56, 0.78, true],
          [0.78, 1.0, false],
        ]);

        // Distal Tarsus (Tarsomeres 3–5: crisp Aedes aegypti white bands, hind tarsomere 5 pure snow-white!)
        addBandedSpan(
          pivot,
          pTMid,
          pFoot,
          0.015,
          0.0085,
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

        // Tiny twin curved tarsal claws at foot tip
        const tipDir = new THREE.Vector3().subVectors(pFoot, pTMid).normalize();
        for (const cSide of [-1, 1]) {
          const clawTip = pFoot
            .clone()
            .addScaledVector(tipDir, 0.045)
            .add(new THREE.Vector3(0, -0.02, cSide * 0.022));
          const claw = makeSegmentMesh(pFoot, clawTip, 0.005, 0.0012, this.materials.chitinDark, 4);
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

  // ── LAYER 7: INTERNAL ENTOMOLOGY ORGAN CORE (SALIVARY GLANDS, HEART, MIDGUT, NERVE CORD) ──
  private buildInternalOrgans(): void {
    const g = this.layers[7];

    // 1. Paired 3-lobed Salivary Glands inside anterior thorax + duct to hypopharynx
    for (const side of [-1, 1]) {
      for (let l = 0; l < 3; l++) {
        const lobe = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.032, 0.14, 5, 8),
          this.materials.organSalivary
        );
        lobe.rotation.z = Math.PI / 2 + (l - 1) * 0.25;
        lobe.position.set(-0.28, 0.22 + (l - 1) * 0.045, side * 0.10);
        lobe.userData.noShadow = true;
        g.add(lobe);
      }
      const duct = makeSegmentMesh(
        new THREE.Vector3(-0.36, 0.22, side * 0.09),
        new THREE.Vector3(-0.88, 0.02, side * 0.015),
        0.010,
        0.007,
        this.materials.organSalivary,
        6
      );
      duct.userData.noShadow = true;
      g.add(duct);
    }

    // 2. Dorsal Tubular Heart & Aorta running along dorsal midline
    const heartCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, 0.20, 0),
      new THREE.Vector3(-0.08, 0.58, 0),
      new THREE.Vector3(0.56, 0.34, 0),
      new THREE.Vector3(1.36, 0.14, 0),
      new THREE.Vector3(2.04, -0.06, 0),
    ]);
    const heartMesh = new THREE.Mesh(
      new THREE.TubeGeometry(heartCurve, 26, 0.026, 8, false),
      this.materials.organHeart
    );
    heartMesh.userData.noShadow = true;
    g.add(heartMesh);

    // 3. Expandable Midgut Blood-Digestion Stomach (scales dynamically with blood meal!)
    const midgutGeom = new THREE.SphereGeometry(0.16, 18, 14);
    midgutGeom.scale(2.8, 0.92, 0.88);
    this.midgutOrganMesh = new THREE.Mesh(midgutGeom, this.materials.organMidgut);
    this.midgutOrganMesh.position.set(1.28, 0.02, 0);
    this.midgutOrganMesh.rotation.z = -0.24;
    this.midgutOrganMesh.userData.noShadow = true;
    g.add(this.midgutOrganMesh);

    // Esophagus connecting pharynx to midgut
    const esoph = makeSegmentMesh(
      new THREE.Vector3(-0.76, 0.06, 0),
      new THREE.Vector3(0.86, 0.14, 0),
      0.018,
      0.026,
      this.materials.organHeart,
      7
    );
    esoph.userData.noShadow = true;
    g.add(esoph);

    // 4. Ventral Nerve Cord + Segmented Ganglia nodes
    const nerveCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.74, 0.05, 0),
      new THREE.Vector3(-0.10, 0.06, 0),
      new THREE.Vector3(0.54, 0.12, 0),
      new THREE.Vector3(1.32, -0.14, 0),
      new THREE.Vector3(1.96, -0.26, 0),
    ]);
    const nerve = new THREE.Mesh(
      new THREE.TubeGeometry(nerveCurve, 22, 0.012, 6, false),
      this.materials.organNerve
    );
    nerve.userData.noShadow = true;
    g.add(nerve);
    for (let i = 0; i < 6; i++) {
      const p = nerveCurve.getPoint(0.12 + i * 0.16);
      const gang = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), this.materials.organNerve);
      gang.position.copy(p);
      gang.userData.noShadow = true;
      g.add(gang);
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

    // Smooth flight transition (0 = perched resting on floor, 1 = airborne in flight!)
    const flight = Math.min(1, wingSpeed * 2.2);
    const visualWingHz = wingSpeed <= 0.005 ? 0 : 2.5 + wingSpeed * 11.5; // Readable high-speed slow-mo stroke
    this.wingPhase = (this.wingPhase + dt * visualWingHz * Math.PI * 2) % (Math.PI * 200);

    // Hover lift when airborne or exploded
    const hoverBob = flight * (0.42 + Math.sin(this.wingPhase * 0.5) * 0.045);
    this.bodyHoverGroup.position.y = hoverBob + explodeAmt * 0.22;

    // 1. RADIAL ENTOMOLOGICAL DISSECTION / EXPLODE
    const e = explodeAmt;
    this.layers[0].position.set(-e * 0.80, e * 0.22, 0);    // Head forward
    this.layers[1].position.set(-e * 1.18, e * 0.50, 0);    // Antennae & palps forward-up
    this.layers[2].position.set(-e * 0.92, -e * 0.14, 0);   // Proboscis forward-down (clears dock!)
    this.layers[3].position.set(0, e * 0.36, 0);            // Thorax lifts off core
    this.layers[4].position.set(e * 0.15, e * 0.84, 0);     // Iridescent wings lift high
    this.layers[5].position.set(e * 1.04, 0.0, 0);          // Banded abdomen slides back
    this.layers[6].position.set(0, -e * 0.34, 0);           // 6 legs drop gently below
    this.layers[7].position.set(0, 0.04 * e, 0);            // Internal organ core stays centered!

    // 2. PROBOSCIS 6-STYLET FASCICLE RETRACTION & FAN-OUT
    const open = Math.max(proboscisOpen, Math.min(1, e * 1.25));
    // Real mosquito labium elbows backward/downward cleanly when feeding or dissected!
    this.labiumBasePivot.rotation.z = open * 0.52;
    this.labiumDistalPivot.rotation.z = -open * 0.94;
    for (const st of this.stylets) {
      st.mesh.visible = open > 0.02;
      st.mesh.position.set(0, st.spreadY * open, st.spreadZ * open);
      st.mesh.rotation.y = st.spreadZ * open * 1.4;
      st.mesh.rotation.z = -st.spreadY * open * 0.95;
    }

    // 3. IRIDESCENT WINGS (RESTING FOLDED VS LIVE FIGURE-8 FLIGHT STROKE!) & HALTERES
    const flap = flight > 0.01 ? Math.sin(this.wingPhase) * 0.62 * flight : 0;
    const pitch = flight > 0.01 ? Math.cos(this.wingPhase) * 0.26 * flight : 0;
    const spreadY = 0.08 + flight * 1.16 + e * 0.52;
    const restPitchZ = -0.14 * (1 - flight) + e * 0.10;

    // Left wing (side = -1): spreads to -Z (positive rotY turns +X -> -Z!)
    this.wingLeftPivot.rotation.set(-0.08 * (1 - flight) + flap, spreadY, restPitchZ + pitch);
    // Right wing (side = +1): spreads to +Z (negative rotY turns +X -> +Z!)
    this.wingRightPivot.rotation.set(0.08 * (1 - flight) - flap, -spreadY, restPitchZ + pitch);

    // Gyroscopic halteres buzz cleanly out-of-phase with forewings!
    const haltOsc = flight > 0.01 ? -Math.sin(this.wingPhase) * 0.55 * flight : 0;
    this.haltereLeftPivot.rotation.x = haltOsc;
    this.haltereRightPivot.rotation.x = -haltOsc;

    // Gentle living sensory twitch on antennae
    const antBreath = Math.sin(performance.now() * 0.0022) * 0.035;
    if (this.antennaPivots.length === 2) {
      this.antennaPivots[0].rotation.z = antBreath;
      this.antennaPivots[1].rotation.z = -antBreath * 0.8;
    }

    // 4. BLOOD MEAL ABDOMINAL ENGORGEMENT (TERGITES SPREAD + RUBY SAC SWELLS PLUMP!)
    const b = Math.max(0, Math.min(1, bloodLevel));
    this.bloodSacMesh.scale.set(
      0.86 + b * 0.28,
      0.56 + b * 1.48,
      0.66 + b * 1.18
    );
    this.bloodSacMesh.position.set(1.36 + b * 0.05, -0.02 - b * 0.14, 0);

    this.midgutOrganMesh.scale.set(
      0.85 + b * 0.35,
      0.68 + b * 1.25,
      0.72 + b * 1.10
    );

    for (const t of this.tergites) {
      const lift = t.bellyWeight * b * 0.12;
      const spreadX = (t.basePos.x - 1.35) * b * 0.08;
      t.group.position.set(t.basePos.x + spreadX, t.basePos.y + lift, 0);
      t.group.scale.set(1.0, 1.0 + t.bellyWeight * b * 0.22, 1.0 + t.bellyWeight * b * 0.42);
    }

    // 5. SIX BANDED LEGS (STANDING ON FLOOR VS AERODYNAMIC FLIGHT TUCK VS RADIAL EXPLODE!)
    for (const lp of this.legPivots) {
      // Sweep fore & mid legs cleanly rearward-outward during flight so they trail gracefully in the air!
      const tuckX = lp.side * flight * (lp.pairIdx === 0 ? -0.18 : lp.pairIdx === 1 ? -0.22 : -0.14);
      const tuckZ = flight * (lp.pairIdx === 0 ? 0.56 : lp.pairIdx === 1 ? 0.44 : -0.16);
      lp.group.rotation.set(tuckX, 0, tuckZ);
      lp.group.position.set(
        lp.basePos.x + (lp.pairIdx - 1) * e * 0.22,
        lp.basePos.y,
        lp.basePos.z + lp.side * e * 0.30
      );
    }
  }
}
