import * as THREE from 'three';

export interface MosquitoMaterials {
  thoraxLyre: THREE.MeshStandardMaterial;
  chitinDark: THREE.MeshStandardMaterial;
  chitinSilver: THREE.MeshStandardMaterial;
  tergiteBanded: THREE.MeshStandardMaterial;
  compoundEye: THREE.MeshStandardMaterial;
  wingMembrane: THREE.MeshPhysicalMaterial;
  bloodAbdomen: THREE.MeshPhysicalMaterial;
  styletAmber: THREE.MeshStandardMaterial;
  labrumCanal: THREE.MeshStandardMaterial;
  halterePale: THREE.MeshStandardMaterial;
  setaeMat: THREE.MeshStandardMaterial;
  organSalivary: THREE.MeshStandardMaterial;
  organHeart: THREE.MeshStandardMaterial;
  organMidgut: THREE.MeshStandardMaterial;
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

  const thoraxLyre = new THREE.MeshStandardMaterial({
    map: thoraxDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: darkRough,
    color: new THREE.Color(0xffffff),
    roughness: 0.44,
    metalness: 0.14,
  });

  const chitinDark = new THREE.MeshStandardMaterial({
    map: darkDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: darkRough,
    color: new THREE.Color(0xe6dfd8),
    roughness: 0.38,
    metalness: 0.16,
  });

  const chitinSilver = new THREE.MeshStandardMaterial({
    map: silverDiff,
    normalMap: stripeNor,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: new THREE.Color(0xf8faff),
    roughness: 0.32,
    metalness: 0.20,
  });

  const tergiteBanded = new THREE.MeshStandardMaterial({
    map: tergiteDiff,
    normalMap: darkNor,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: darkRough,
    color: new THREE.Color(0xffffff),
    roughness: 0.40,
    metalness: 0.15,
  });

  const compoundEye = new THREE.MeshStandardMaterial({
    map: eyeDiff,
    normalMap: eyeNor,
    normalScale: new THREE.Vector2(2.3, 2.3),
    roughnessMap: eyeRough,
    color: new THREE.Color(0xffffff),
    metalness: 0.34,
    roughness: 0.22,
  });

  const wingMembrane = new THREE.MeshPhysicalMaterial({
    map: wingRGBA,
    normalMap: wingNor,
    normalScale: new THREE.Vector2(0.65, 0.65),
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.14,
    metalness: 0.06,
    iridescence: 1.0,
    iridescenceIOR: 1.38,
    iridescenceThicknessRange: [180, 480],
    clearcoat: 0.45,
    clearcoatRoughness: 0.14,
  });

  const bloodAbdomen = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x4b2422),
    emissive: new THREE.Color(0x120204),
    emissiveIntensity: 0.25,
    roughness: 0.18,
    metalness: 0.04,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
    transparent: true,
    opacity: 0.90,
  });

  const styletAmber = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc98a3c),
    roughness: 0.22,
    metalness: 0.36,
  });

  const labrumCanal = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd1863a),
    emissive: new THREE.Color(0x000000),
    roughness: 0.18,
    metalness: 0.28,
  });

  const halterePale = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xdccfb8),
    roughness: 0.48,
    metalness: 0.06,
  });

  const setaeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x1f1a17),
    roughness: 0.56,
    metalness: 0.08,
  });

  const organSalivary = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd8c89e),
    roughness: 0.32,
    metalness: 0.05,
  });

  const organHeart = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc94f48),
    roughness: 0.28,
    metalness: 0.06,
  });

  const organMidgut = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x7a2224),
    emissive: new THREE.Color(0x1a0305),
    emissiveIntensity: 0.35,
    roughness: 0.20,
    metalness: 0.04,
  });

  const organNerve = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xe6d68a),
    roughness: 0.38,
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
    color: new THREE.Color(0x282d35),
    roughness: 0.85,
    metalness: 0.15,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });

  const emptyPleura = new THREE.Color(0x2c1b1a);
  const fullRuby = new THREE.Color(0x66060e);
  const emptyEmissive = new THREE.Color(0x060102);
  const fullEmissive = new THREE.Color(0x280206);
  const amberCol = new THREE.Color(0xd1863a);
  const bloodLabrumCol = new THREE.Color(0x9a101b);

  function updateBloodAppearance(bloodLevel: number) {
    const b = Math.max(0, Math.min(1, bloodLevel));
    bloodAbdomen.color.copy(emptyPleura).lerp(fullRuby, b);
    bloodAbdomen.emissive.copy(emptyEmissive).lerp(fullEmissive, b);
    bloodAbdomen.emissiveIntensity = 0.14 + b * 0.34;
    bloodAbdomen.roughness = 0.34 - b * 0.22;
    bloodAbdomen.clearcoat = 0.45 + b * 0.55;

    organMidgut.color.copy(emptyPleura).lerp(fullRuby, 0.25 + b * 0.75);
    organMidgut.emissive.copy(emptyEmissive).lerp(fullEmissive, b);
    organMidgut.emissiveIntensity = 0.18 + b * 0.44;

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
    chitinSilver,
    tergiteBanded,
    compoundEye,
    wingMembrane,
    bloodAbdomen,
    styletAmber,
    labrumCanal,
    halterePale,
    setaeMat,
    organSalivary,
    organHeart,
    organMidgut,
    organNerve,
    blueprint,
    updateBloodAppearance,
    setFocusLayer,
  };
}
