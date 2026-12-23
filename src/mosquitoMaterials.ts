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
  const tex = loader.load(url);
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
  const maxAniso = maxAnisoOverride ?? renderer.capabilities.getMaxAnisotropy();

  const darkDiff = loadTex(loader, './assets/textures/chitin_dark_diff.jpg', true, 2, 2, maxAniso);
  const darkNor = loadTex(loader, './assets/textures/chitin_dark_nor.jpg', false, 2, 2, maxAniso);
  const darkRough = loadTex(loader, './assets/textures/chitin_dark_rough.jpg', false, 2, 2, maxAniso);

  const silverDiff = loadTex(loader, './assets/textures/chitin_silver_diff.jpg', true, 2, 2, maxAniso);
  const stripeNor = loadTex(loader, './assets/textures/chitin_stripe_nor.jpg', false, 2, 2, maxAniso);

  const thoraxDiff = loadTex(loader, './assets/textures/thorax_lyre_diff.jpg', true, 1, 1, maxAniso, true);
  const tergiteDiff = loadTex(loader, './assets/textures/abdomen_tergite_diff.jpg', true, 1, 1, maxAniso, true);

  const eyeDiff = loadTex(loader, './assets/textures/eye_ommatidia_diff.jpg', true, 3, 3, maxAniso);
  const eyeNor = loadTex(loader, './assets/textures/eye_ommatidia_nor.jpg', false, 3, 3, maxAniso);
  const eyeRough = loadTex(loader, './assets/textures/eye_ommatidia_rough.jpg', false, 3, 3, maxAniso);

  const wingRGBA = loadTex(loader, './assets/textures/wing_rgba.png', true, 1, 1, maxAniso, true);
  const wingNor = loadTex(loader, './assets/textures/wing_nor.jpg', false, 1, 1, maxAniso, true);

  // DoubleSide on sculpted open/hollow exoskeleton plates guarantees looking inside from ANY angle
  // never causes parts to turn invisible! Balanced matte-velvet scale roughness avoids plastic glare.
  const thoraxLyre = new THREE.MeshStandardMaterial({
    map: thoraxDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: darkRough,
    color: new THREE.Color(0xffffff),
    roughness: 0.56,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });

  const chitinDark = new THREE.MeshStandardMaterial({
    map: darkDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: darkRough,
    color: new THREE.Color(0xf4ece4),
    roughness: 0.50,
    metalness: 0.12,
  });

  const chitinDarkOpen = chitinDark.clone();
  chitinDarkOpen.side = THREE.DoubleSide;

  const chitinSilver = new THREE.MeshStandardMaterial({
    map: silverDiff,
    normalMap: stripeNor,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: new THREE.Color(0xf7f9fc),
    roughness: 0.38,
    metalness: 0.16,
  });

  const tergiteBanded = new THREE.MeshStandardMaterial({
    map: tergiteDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: darkRough,
    color: new THREE.Color(0xffffff),
    roughness: 0.52,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });

  // Warm brown-amber flexible chitin membrane for articular knee/coxa joints & spiracle rims
  const jointMembrane = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x5c4638),
    roughness: 0.48,
    metalness: 0.08,
  });

  const compoundEye = new THREE.MeshStandardMaterial({
    map: eyeDiff,
    normalMap: eyeNor,
    normalScale: new THREE.Vector2(2.4, 2.4),
    roughnessMap: eyeRough,
    color: new THREE.Color(0x7c6872),
    metalness: 0.28,
    roughness: 0.20,
  });

  const wingMembrane = new THREE.MeshPhysicalMaterial({
    map: wingRGBA,
    normalMap: wingNor,
    normalScale: new THREE.Vector2(0.75, 0.75),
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

  // Opaque deep glossy garnet-crimson with subtle normal grain (zero depth-sort disappearance glitches!)
  const bloodAbdomen = new THREE.MeshPhysicalMaterial({
    normalMap: darkNor,
    normalScale: new THREE.Vector2(0.28, 0.28),
    color: new THREE.Color(0x3a2420),
    emissive: new THREE.Color(0x0a0102),
    emissiveIntensity: 0.16,
    roughness: 0.22,
    metalness: 0.04,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    side: THREE.DoubleSide,
  });

  const styletAmber = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd29444),
    roughness: 0.24,
    metalness: 0.30,
  });

  const labrumCanal = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd6893c),
    roughness: 0.20,
    metalness: 0.24,
  });

  const halterePale = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xe2d6be),
    roughness: 0.50,
    metalness: 0.06,
  });

  const setaeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x3b312a),
    roughness: 0.58,
    metalness: 0.08,
  });

  // Museum-grade anatomical organ dissection palette
  const organBrain = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xebd8ae),
    roughness: 0.36,
    metalness: 0.04,
  });

  const organMuscle = new THREE.MeshStandardMaterial({
    normalMap: stripeNor,
    normalScale: new THREE.Vector2(1.1, 1.1),
    color: new THREE.Color(0xc7896a),
    roughness: 0.48,
    metalness: 0.05,
  });

  const organSalivary = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xe2e8dc),
    roughness: 0.26,
    metalness: 0.08,
  });

  const organCrop = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd9a85b),
    roughness: 0.28,
    metalness: 0.06,
  });

  const organHeart = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc8524e),
    roughness: 0.30,
    metalness: 0.06,
  });

  const organMidgut = new THREE.MeshStandardMaterial({
    normalMap: darkNor,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: new THREE.Color(0x7c2026),
    emissive: new THREE.Color(0x1c0306),
    emissiveIntensity: 0.30,
    roughness: 0.24,
    metalness: 0.05,
  });

  const organMalpighian = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd4a442),
    roughness: 0.38,
    metalness: 0.08,
  });

  const organTrachea = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd2dce6),
    roughness: 0.34,
    metalness: 0.22,
  });

  const organNerve = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xeadb88),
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

  const emptyPleura = new THREE.Color(0x3c2724);
  const fullRuby = new THREE.Color(0x6c0812);
  const emptyEmissive = new THREE.Color(0x060102);
  const fullEmissive = new THREE.Color(0x2c0207);
  const amberCol = new THREE.Color(0xd6893c);
  const bloodLabrumCol = new THREE.Color(0x9e121e);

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
