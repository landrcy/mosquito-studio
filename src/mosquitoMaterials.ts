import * as THREE from 'three';

export interface MosquitoMaterials {
  thoraxLyre: THREE.MeshStandardMaterial;
  chitinDark: THREE.MeshStandardMaterial;
  chitinDarkOpen: THREE.MeshStandardMaterial;
  chitinSilver: THREE.MeshStandardMaterial;
  tergiteBanded: THREE.MeshStandardMaterial;
  jointMembrane: THREE.MeshStandardMaterial;
  compoundEye: THREE.MeshStandardMaterial;
  wingMembrane: THREE.MeshPhysicalMaterial;
  bloodAbdomen: THREE.MeshPhysicalMaterial;
  styletAmber: THREE.MeshStandardMaterial;
  labrumCanal: THREE.MeshStandardMaterial;
  halterePale: THREE.MeshStandardMaterial;
  setaeMat: THREE.MeshStandardMaterial;
  organBrain: THREE.MeshStandardMaterial;
  organMuscle: THREE.MeshStandardMaterial;
  organSalivary: THREE.MeshStandardMaterial;
  organCrop: THREE.MeshStandardMaterial;
  organHeart: THREE.MeshStandardMaterial;
  organMidgut: THREE.MeshStandardMaterial;
  organMalpighian: THREE.MeshStandardMaterial;
  organTrachea: THREE.MeshStandardMaterial;
  organNerve: THREE.MeshStandardMaterial;
  blueprint: THREE.ShaderMaterial;
  updateBloodAppearance: (bloodLevel: number) => void;
  setFocusLayer: (layerId: number, meshesByLayer: Map<number, THREE.Mesh[]>) => void;
}

function loadTex(
  loader: THREE.TextureLoader,
  url: string,
  srgb: boolean,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
  clamp = false
): THREE.Texture {
  const tex = loader.load(
    url,
    (loaded) => {
      loaded.needsUpdate = true;
    },
    undefined,
    () => {
      const sep = url.includes('?') ? '&' : '?';
      loader.load(`${url}${sep}t=${Date.now()}`, (retried) => {
        tex.image = retried.image;
        tex.needsUpdate = true;
      });
    }
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

export function createMosquitoMaterials(
  renderer: THREE.WebGLRenderer,
  maxAnisoOverride?: number
): MosquitoMaterials {
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const maxAniso = maxAnisoOverride ?? renderer.capabilities.getMaxAnisotropy();

  const darkDiff = loadTex(loader, './assets/textures/chitin_dark_diff.jpg?v=3', true, 2, 2, maxAniso);
  const darkNor = loadTex(loader, './assets/textures/chitin_dark_nor.jpg?v=3', false, 2, 2, maxAniso);
  const darkRough = loadTex(loader, './assets/textures/chitin_dark_rough.jpg?v=3', false, 2, 2, maxAniso);

  const silverDiff = loadTex(loader, './assets/textures/chitin_silver_diff.jpg?v=3', true, 2, 2, maxAniso);
  const silverNor = loadTex(loader, './assets/textures/chitin_silver_nor.jpg?v=3', false, 2, 2, maxAniso);

  // Exact 1:1 UV-aligned thorax & tergite normal/roughness maps (matches diffuse scale layout pixel-for-pixel!)
  const thoraxDiff = loadTex(loader, './assets/textures/thorax_lyre_diff.jpg?v=3', true, 1, 1, maxAniso, true);
  const thoraxNor = loadTex(loader, './assets/textures/thorax_lyre_nor.jpg?v=3', false, 1, 1, maxAniso, true);
  const thoraxRough = loadTex(loader, './assets/textures/thorax_lyre_rough.jpg?v=3', false, 1, 1, maxAniso, true);

  const tergiteDiff = loadTex(loader, './assets/textures/abdomen_tergite_diff.jpg?v=3', true, 1, 1, maxAniso, true);
  const tergiteNor = loadTex(loader, './assets/textures/abdomen_tergite_nor.jpg?v=3', false, 1, 1, maxAniso, true);
  const tergiteRough = loadTex(loader, './assets/textures/abdomen_tergite_rough.jpg?v=3', false, 1, 1, maxAniso, true);

  const eyeDiff = loadTex(loader, './assets/textures/eye_ommatidia_diff.jpg?v=3', true, 3, 3, maxAniso);
  const eyeNor = loadTex(loader, './assets/textures/eye_ommatidia_nor.jpg?v=3', false, 3, 3, maxAniso);
  const eyeRough = loadTex(loader, './assets/textures/eye_ommatidia_rough.jpg?v=3', false, 3, 3, maxAniso);

  const wingRGBA = loadTex(loader, './assets/textures/wing_rgba.png?v=3', true, 1, 1, maxAniso, true);
  const wingNor = loadTex(loader, './assets/textures/wing_nor.jpg?v=3', false, 1, 1, maxAniso, true);

  // Museum biological tissue PBR packs (blood pleura, striated flight muscles, cellular organs, helical tracheae)
  const bloodDiff = loadTex(loader, './assets/textures/blood_pleura_diff.jpg?v=3', true, 2, 2, maxAniso);
  const bloodNor = loadTex(loader, './assets/textures/blood_pleura_nor.jpg?v=3', false, 2, 2, maxAniso);

  const muscleDiff = loadTex(loader, './assets/textures/muscle_fibers_diff.jpg?v=3', true, 2, 2, maxAniso);
  const muscleNor = loadTex(loader, './assets/textures/muscle_fibers_nor.jpg?v=3', false, 2, 2, maxAniso);

  const organDiff = loadTex(loader, './assets/textures/organ_tissue_diff.jpg?v=3', true, 2, 2, maxAniso);
  const organNor = loadTex(loader, './assets/textures/organ_tissue_nor.jpg?v=3', false, 2, 2, maxAniso);

  const tracheaDiff = loadTex(loader, './assets/textures/trachea_spiral_diff.jpg?v=3', true, 4, 1, maxAniso);
  const tracheaNor = loadTex(loader, './assets/textures/trachea_spiral_nor.jpg?v=3', false, 4, 1, maxAniso);

  // DoubleSide on sculpted open/hollow exoskeleton plates guarantees looking inside from ANY angle
  // never causes parts to turn invisible! Balanced matte-velvet scale roughness avoids plastic glare.
  const thoraxLyre = new THREE.MeshStandardMaterial({
    map: thoraxDiff,
    normalMap: thoraxNor,
    normalScale: new THREE.Vector2(1.95, 1.95),
    roughnessMap: thoraxRough,
    color: new THREE.Color(0xffffff),
    roughness: 0.56,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });

  const chitinDark = new THREE.MeshStandardMaterial({
    map: darkDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.75, 1.75),
    roughnessMap: darkRough,
    color: new THREE.Color(0xf6efe8),
    roughness: 0.50,
    metalness: 0.12,
  });

  const chitinDarkOpen = chitinDark.clone();
  chitinDarkOpen.side = THREE.DoubleSide;

  const chitinSilver = new THREE.MeshStandardMaterial({
    map: silverDiff,
    normalMap: silverNor,
    normalScale: new THREE.Vector2(1.65, 1.65),
    color: new THREE.Color(0xf9fbff),
    roughness: 0.42,
    metalness: 0.16,
  });

  const tergiteBanded = new THREE.MeshStandardMaterial({
    map: tergiteDiff,
    normalMap: tergiteNor,
    normalScale: new THREE.Vector2(1.85, 1.85),
    roughnessMap: tergiteRough,
    color: new THREE.Color(0xffffff),
    roughness: 0.52,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });

  // Warm brown-amber flexible chitin membrane for articular knee/coxa joints & spiracle rims
  const jointMembrane = new THREE.MeshStandardMaterial({
    map: darkDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.0, 1.0),
    color: new THREE.Color(0x9a755d),
    roughness: 0.48,
    metalness: 0.08,
  });

  const compoundEye = new THREE.MeshStandardMaterial({
    map: eyeDiff,
    normalMap: eyeNor,
    normalScale: new THREE.Vector2(2.6, 2.6),
    roughnessMap: eyeRough,
    color: new THREE.Color(0x88727c),
    metalness: 0.28,
    roughness: 0.20,
  });

  const wingMembrane = new THREE.MeshPhysicalMaterial({
    map: wingRGBA,
    normalMap: wingNor,
    normalScale: new THREE.Vector2(0.85, 0.85),
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.16,
    metalness: 0.06,
    iridescence: 1.0,
    iridescenceIOR: 1.38,
    iridescenceThicknessRange: [180, 480],
    clearcoat: 0.45,
    clearcoatRoughness: 0.14,
  });

  // Opaque deep glossy pleated garnet-crimson blood pleura with dark capillary striations!
  const bloodAbdomen = new THREE.MeshPhysicalMaterial({
    map: bloodDiff,
    normalMap: bloodNor,
    normalScale: new THREE.Vector2(1.45, 1.45),
    color: new THREE.Color(0x9a5c54),
    emissive: new THREE.Color(0x140204),
    emissiveIntensity: 0.18,
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    side: THREE.DoubleSide,
  });

  const styletAmber = new THREE.MeshStandardMaterial({
    map: tracheaDiff,
    normalMap: tracheaNor,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: new THREE.Color(0xdca04c),
    roughness: 0.24,
    metalness: 0.30,
  });

  const labrumCanal = new THREE.MeshStandardMaterial({
    map: tracheaDiff,
    normalMap: tracheaNor,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: new THREE.Color(0xdc8f40),
    roughness: 0.20,
    metalness: 0.24,
  });

  const halterePale = new THREE.MeshStandardMaterial({
    map: organDiff,
    normalMap: organNor,
    normalScale: new THREE.Vector2(0.9, 0.9),
    color: new THREE.Color(0xebe0c8),
    roughness: 0.48,
    metalness: 0.06,
  });

  const setaeMat = new THREE.MeshStandardMaterial({
    map: darkDiff,
    color: new THREE.Color(0x52443a),
    roughness: 0.56,
    metalness: 0.08,
  });

  // Museum-grade anatomical organ dissection palette — EVERY organ richly textured with biological maps!
  const organBrain = new THREE.MeshStandardMaterial({
    map: organDiff,
    normalMap: organNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    color: new THREE.Color(0xf4e1b8),
    roughness: 0.36,
    metalness: 0.04,
  });

  const organMuscle = new THREE.MeshStandardMaterial({
    map: muscleDiff,
    normalMap: muscleNor,
    normalScale: new THREE.Vector2(1.85, 1.85),
    color: new THREE.Color(0xffffff),
    roughness: 0.46,
    metalness: 0.05,
  });

  const organSalivary = new THREE.MeshStandardMaterial({
    map: organDiff,
    normalMap: organNor,
    normalScale: new THREE.Vector2(1.5, 1.5),
    color: new THREE.Color(0xecf2e6),
    roughness: 0.26,
    metalness: 0.08,
  });

  const organCrop = new THREE.MeshStandardMaterial({
    map: organDiff,
    normalMap: organNor,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: new THREE.Color(0xe6b462),
    roughness: 0.28,
    metalness: 0.06,
  });

  const organHeart = new THREE.MeshStandardMaterial({
    map: muscleDiff,
    normalMap: muscleNor,
    normalScale: new THREE.Vector2(1.3, 1.3),
    color: new THREE.Color(0xd8625e),
    roughness: 0.30,
    metalness: 0.06,
  });

  const organMidgut = new THREE.MeshStandardMaterial({
    map: bloodDiff,
    normalMap: bloodNor,
    normalScale: new THREE.Vector2(1.4, 1.4),
    color: new THREE.Color(0xbd444c),
    emissive: new THREE.Color(0x1c0306),
    emissiveIntensity: 0.28,
    roughness: 0.24,
    metalness: 0.05,
  });

  const organMalpighian = new THREE.MeshStandardMaterial({
    map: organDiff,
    normalMap: organNor,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: new THREE.Color(0xe2b24a),
    roughness: 0.38,
    metalness: 0.08,
  });

  const organTrachea = new THREE.MeshStandardMaterial({
    map: tracheaDiff,
    normalMap: tracheaNor,
    normalScale: new THREE.Vector2(1.75, 1.75),
    color: new THREE.Color(0xe4edf6),
    roughness: 0.32,
    metalness: 0.22,
  });

  const organNerve = new THREE.MeshStandardMaterial({
    map: organDiff,
    normalMap: organNor,
    normalScale: new THREE.Vector2(1.1, 1.1),
    color: new THREE.Color(0xf2e496),
    roughness: 0.36,
    metalness: 0.06,
  });

  const blueprint = new THREE.ShaderMaterial({
    uniforms: {
      uColorBase: { value: new THREE.Color(0x093566) },
      uColorEdge: { value: new THREE.Color(0x9ce3ff) },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorBase;
      uniform vec3 uColorEdge;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
        vec3 V = normalize(vViewDir);
        float ndv = max(dot(N, V), 0.0);
        float rim = pow(max(1.0 - ndv, 0.0001), 2.0);
        float grid = smoothstep(0.95, 0.99, abs(sin(vWorldPos.y * 24.0))) * 0.14;
        vec3 col = mix(uColorBase, uColorEdge, clamp(0.16 + rim * 0.85 + grid, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.90);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
  });

  const dimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x3a414c),
    roughness: 0.80,
    metalness: 0.14,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const emptyPleura = new THREE.Color(0x88645e);
  const fullRuby = new THREE.Color(0xf2646c);
  const emptyEmissive = new THREE.Color(0x0c0204);
  const fullEmissive = new THREE.Color(0x38050a);
  const amberCol = new THREE.Color(0xe09542);
  const bloodLabrumCol = new THREE.Color(0xc4202e);

  function updateBloodAppearance(bloodLevel: number) {
    const b = Math.max(0, Math.min(1, bloodLevel));
    bloodAbdomen.color.copy(emptyPleura).lerp(fullRuby, b);
    bloodAbdomen.emissive.copy(emptyEmissive).lerp(fullEmissive, b);
    bloodAbdomen.emissiveIntensity = 0.14 + b * 0.34;
    bloodAbdomen.roughness = 0.38 - b * 0.22;
    bloodAbdomen.clearcoat = 0.35 + b * 0.65;

    organMidgut.color.copy(emptyPleura).lerp(fullRuby, 0.30 + b * 0.70);
    organMidgut.emissive.copy(emptyEmissive).lerp(fullEmissive, b);
    organMidgut.emissiveIntensity = 0.18 + b * 0.42;

    labrumCanal.color.copy(amberCol).lerp(bloodLabrumCol, b * 0.85);
  }

  function setFocusLayer(layerId: number, meshesByLayer: Map<number, THREE.Mesh[]>) {
    for (const [id, meshes] of meshesByLayer.entries()) {
      const active = layerId < 0 || id === layerId;
      for (const m of meshes) {
        if (!m.userData.baseMat) m.userData.baseMat = m.material;
        m.material = active ? m.userData.baseMat : dimMat;
      }
    }
  }

  return {
    thoraxLyre,
    chitinDark,
    chitinDarkOpen,
    chitinSilver,
    tergiteBanded,
    jointMembrane,
    compoundEye,
    wingMembrane,
    bloodAbdomen,
    styletAmber,
    labrumCanal,
    halterePale,
    setaeMat,
    organBrain,
    organMuscle,
    organSalivary,
    organCrop,
    organHeart,
    organMidgut,
    organMalpighian,
    organTrachea,
    organNerve,
    blueprint,
    updateBloodAppearance,
    setFocusLayer,
  };
}
