import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createMosquitoMaterials } from './mosquitoMaterials';
import { MosquitoRig } from './mosquitoBuilder';
import './styles.css';

const LAYER_INFO: Record<number, { badge: string; copy: string }> = {
  0: {
    badge: 'LAYER 01 · HEAD CAPSULE & COMPOUND EYES',
    copy: 'Sculpted chitin cranium with erect silvery vertex scales, recessed antennal sockets, and twin close-set reniform compound eyes composed of hundreds of convex hexagonal ommatidia lenses.',
  },
  1: {
    badge: 'LAYER 02 · ANTENNAE & MAXILLARY PALPS',
    copy: '13-segment beaded female sensory antennae with curved chemoreceptor setae detecting CO₂ plumes and warmth, flanked by articulated maxillary palps tipped with snow-white scales.',
  },
  2: {
    badge: 'LAYER 03 · 6-STYLET PIERCING PROBOSCIS',
    copy: 'Scaly outer labium sheath bends back during feeding to expose 6 microscopic needles: the beveled labrum food canal, salivary hypopharynx, twin piercing mandibles, and serrated maxillae.',
  },
  3: {
    badge: 'LAYER 04 · MULTI-SCLERITE THORAX & HALTERES',
    copy: 'Arched mesonotum bearing the Aedes aegypti silvery-white dorsal lyre, antepronotum collar, pleural sclerite plates with breathing spiracles, trilobed scutellum, swept setae, and clubbed halteres.',
  },
  4: {
    badge: 'LAYER 05 · IRIDESCENT VEINED FOREWINGS',
    copy: 'Aerodynamically cambered transparent hyaline wings mapped from real microscope venation with 3D costal leading rib, dark scaled veins, posterior fringe, thin-film iridescence, and live figure-8 wingbeat.',
  },
  5: {
    badge: 'LAYER 06 · BANDED ABDOMEN & BLOOD MEAL',
    copy: '8 overlapping dorsal tergites & matching ventral sternites with spiracular pores expanding cleanly over a pleated garnet-crimson pleural membrane as blood meal swells from 0% to 100%.',
  },
  6: {
    badge: 'LAYER 07 · 6 CURVED WHITE-BANDED LEGS',
    copy: 'Organically bowed coxa-trochanter-femur-tibia-tarsus leg chains with hinged knee condyles, crisp snow-white Aedes bands, tibial spurs & bristles, curved twin tarsal claws, and raised hind legs.',
  },
  7: {
    badge: 'LAYER 08 · INTERNAL ENTOMOLOGY ORGAN CORE',
    copy: 'Brain & cibarial suction pump, striated indirect flight muscle bundles, acinar 3-lobed salivary glands, honey-amber nectar crops, tracheal-veined midgut, 5 coiled Malpighian tubules, dorsal heart, and double ventral nerve cord.',
  },
};

const DEFAULT_SPEC = {
  badge: 'AEDES AEGYPTI MACRO SPECIMEN',
  copy: 'Female Yellow Fever Mosquito featuring multi-sclerite chitin anatomy, silvery dorsal lyre, hexagonal compound ommatidia, iridescent veined wings, 6-stylet proboscis, and live blood meal engorgement.',
};

type LightingMode = 'dark' | 'light' | 'blueprint';

function computeResponsiveFov(baseFov: number): number {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  // Expand vertical FOV automatically on portrait mobile screens (like iPhone!) so the entire mosquito & Dissect view stay in frame
  return aspect < 1.0 ? Math.min(62, baseFov / Math.pow(aspect, 0.58)) : baseFov;
}

async function init() {
  const canvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
  const loaderOverlay = document.getElementById('loader-overlay') as HTMLDivElement;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  const gl = renderer.getContext();
  const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuRenderer = dbgInfo ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
  const isSoftwareGL = /SwiftShader|llvmpipe|Software|Basic Render/i.test(gpuRenderer);

  renderer.setPixelRatio(isSoftwareGL ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    computeResponsiveFov(34),
    window.innerWidth / window.innerHeight,
    0.04,
    60
  );
  camera.position.set(-4.95, 2.55, 6.25);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 1.5;
  controls.maxDistance = 15.0;
  controls.enablePan = false;
  controls.target.set(window.innerWidth > 900 ? 0.62 : 0.10, -0.06, 0);

  // Instant synchronous studio softbox reflections (guarantees rich scale detail on Frame 0 & mobile GPUs!)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = roomEnv.texture;
  scene.environmentIntensity = 1.25;

  new RGBELoader().load(
    './assets/photo_studio_01_1k.hdr',
    (hdr) => {
      const env = pmrem.fromEquirectangular(hdr);
      scene.environment = env.texture;
      scene.environmentIntensity = 1.28;
      hdr.dispose();
      roomEnv.dispose();
    },
    undefined,
    () => {
      // Keep RoomEnvironment if HDR load is unavailable
    }
  );

  // 360-degree balanced softbox lighting (zero pitch-black legs, eyes, or undersides from any angle!)
  const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.25);
  keyLight.position.set(-4.5, 6.8, 5.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(isSoftwareGL ? 512 : 1024, isSoftwareGL ? 512 : 1024);
  keyLight.shadow.camera.near = 0.8;
  keyLight.shadow.camera.far = 18.0;
  const d = 4.2;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.018;
  keyLight.shadow.radius = isSoftwareGL ? 2.0 : 4.0;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xd8eeff, 1.55);
  rimLight.position.set(5.4, 4.2, -5.0);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xffebd6, 1.15);
  fillLight.position.set(-2.5, -2.5, -4.5);
  scene.add(fillLight);

  const hemiLight = new THREE.HemisphereLight(0xf8faff, 0x454e5d, 0.88);
  scene.add(hemiLight);

  // Studio floor contact shadow plane + Blueprint reticle
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.ShadowMaterial({ opacity: 0.28 })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -1.105;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  const reticleRing = new THREE.Mesh(
    new THREE.RingGeometry(2.35, 2.42, 96),
    new THREE.MeshBasicMaterial({ color: 0x8fd9ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  reticleRing.rotation.x = -Math.PI / 2;
  reticleRing.position.y = -1.095;
  reticleRing.visible = false;
  scene.add(reticleRing);

  const materials = createMosquitoMaterials(renderer, isSoftwareGL ? 1 : undefined);
  const rig = new MosquitoRig(materials);
  scene.add(rig.root);

  if (loaderOverlay) loaderOverlay.classList.add('hidden');

  const state = {
    explode: 0,
    targetExplode: 0,
    blood: 0.18,
    targetBlood: 0.18,
    wingSpeed: 0,
    targetWingSpeed: 0,
    proboscisOpen: 0,
    targetProboscisOpen: 0,
    autoSpin: true,
    mode: 'dark' as LightingMode,
    activePreset: 'resting',
    camLerp: false,
    camGoalPos: new THREE.Vector3(-4.95, 2.55, 6.25),
    camGoalTarget: new THREE.Vector3(window.innerWidth > 900 ? 0.62 : 0.10, -0.06, 0),
  };

  const layerVis = [true, true, true, true, true, true, true, true];
  let focusedLayer = -1;

  // DOM References
  const slExplode = document.getElementById('sl-explode') as HTMLInputElement;
  const slBlood = document.getElementById('sl-blood') as HTMLInputElement;
  const slWing = document.getElementById('sl-wing') as HTMLInputElement;
  const valExplode = document.getElementById('val-explode')!;
  const valBlood = document.getElementById('val-blood')!;
  const valWing = document.getElementById('val-wing')!;
  const stateReadout = document.getElementById('state-readout')!;

  const btnDark = document.getElementById('btn-dark')!;
  const btnLight = document.getElementById('btn-light')!;
  const btnBlueprint = document.getElementById('btn-blueprint')!;
  const btnSpin = document.getElementById('btn-spin')!;
  const btnInspectorToggle = document.getElementById('btn-inspector-toggle')!;
  const btnReset = document.getElementById('btn-reset')!;
  const inspector = document.getElementById('inspector')!;
  const btnClearFocus = document.getElementById('btn-clear-focus') as HTMLButtonElement;
  const detailBadge = document.getElementById('detail-badge')!;
  const detailCopy = document.getElementById('detail-copy')!;

  const presetButtons: Record<string, HTMLElement> = {
    resting: document.getElementById('btn-resting')!,
    flight: document.getElementById('btn-flight')!,
    bloodfed: document.getElementById('btn-bloodfed')!,
    proboscis: document.getElementById('btn-proboscis')!,
    explode: document.getElementById('btn-explode')!,
  };

  if (window.innerWidth <= 740) {
    inspector.classList.add('collapsed');
    btnInspectorToggle.classList.remove('active');
  }

  function getOffsetX() {
    return !inspector.classList.contains('collapsed') && window.innerWidth > 900 ? 0.35 : 0.0;
  }

  function animateCamera(pos: [number, number, number], target: [number, number, number]) {
    state.camGoalPos.set(pos[0] + getOffsetX(), pos[1], pos[2]);
    state.camGoalTarget.set(target[0] + getOffsetX(), target[1], target[2]);
    state.camLerp = true;
  }

  controls.addEventListener('start', () => {
    state.camLerp = false;
    state.autoSpin = false;
    btnSpin.classList.remove('active');
  });

  function updateReadouts() {
    valExplode.textContent = Math.round(state.targetExplode * 100) + '%';
    valBlood.textContent = Math.round(state.targetBlood * 100) + '%';
    valWing.textContent =
      state.targetWingSpeed <= 0.01 ? 'Folded' : `${Math.round(280 + state.targetWingSpeed * 420)} Hz`;

    if (state.targetExplode > 0.35) {
      stateReadout.textContent = 'Entomological Dissection · 8 Organ Systems · 6-Stylet Fascicle · Internal Core';
    } else if (state.targetProboscisOpen > 0.5) {
      stateReadout.textContent = 'Proboscis Macro · Retracted Labium Sheath · 6 Piercing Stylets Exposed';
    } else if (state.targetWingSpeed > 0.1) {
      stateReadout.textContent = 'In Flight · Iridescent Figure-8 Wingbeat · Gyroscopic Halteres Active';
    } else if (state.targetBlood > 0.65) {
      stateReadout.textContent = 'Blood-Fed Specimen · Engorged Translucent Ruby Abdomen · Expanded Tergites';
    } else {
      stateReadout.textContent = 'Standing Macro Specimen · Silvery-White Dorsal Lyre · Folded Iridescent Wings';
    }

    for (const [k, el] of Object.entries(presetButtons)) {
      el.classList.toggle('active', state.activePreset === k);
    }
  }

  function syncLayerUI() {
    document.querySelectorAll<HTMLElement>('.layer-item').forEach((item) => {
      const id = Number(item.dataset.part);
      const on = layerVis[id];
      item.classList.toggle('hidden-layer', !on);
      const vb = item.querySelector('.vis-btn');
      if (vb) {
        vb.textContent = on ? 'On' : 'Off';
        vb.classList.toggle('off', !on);
      }
    });
  }

  function updateFocusUI() {
    document.querySelectorAll<HTMLElement>('.layer-item').forEach((item) => {
      const id = Number(item.dataset.part);
      item.classList.toggle('focused', id === focusedLayer);
    });
    btnClearFocus.hidden = focusedLayer < 0;
    const info = focusedLayer >= 0 ? LAYER_INFO[focusedLayer] : DEFAULT_SPEC;
    detailBadge.textContent = info.badge;
    detailCopy.textContent = info.copy;
  }

  function applyPreset(
    name: string,
    cfg: {
      explode: number;
      blood: number;
      wingSpeed: number;
      proboscisOpen: number;
      camPos: [number, number, number];
      camTarget: [number, number, number];
      autoSpin: boolean;
    }
  ) {
    state.activePreset = name;
    state.targetExplode = cfg.explode;
    state.targetBlood = cfg.blood;
    state.targetWingSpeed = cfg.wingSpeed;
    state.targetProboscisOpen = cfg.proboscisOpen;
    state.autoSpin = cfg.autoSpin;
    slExplode.value = String(Math.round(cfg.explode * 100));
    slBlood.value = String(Math.round(cfg.blood * 100));
    slWing.value = String(Math.round(cfg.wingSpeed * 100));
    btnSpin.classList.toggle('active', state.autoSpin);

    for (let i = 0; i < 8; i++) layerVis[i] = true;
    rig.setLayerVisibility(layerVis);
    syncLayerUI();
    animateCamera(cfg.camPos, cfg.camTarget);
    updateReadouts();
  }

  presetButtons.resting.addEventListener('click', () =>
    applyPreset('resting', {
      explode: 0,
      blood: 0.18,
      wingSpeed: 0,
      proboscisOpen: 0,
      camPos: [-4.95, 2.55, 6.25],
      camTarget: [0.35, -0.06, 0],
      autoSpin: true,
    })
  );

  presetButtons.flight.addEventListener('click', () =>
    applyPreset('flight', {
      explode: 0,
      blood: 0.22,
      wingSpeed: 0.72,
      proboscisOpen: 0,
      camPos: [-5.10, 3.35, 7.15],
      camTarget: [0.42, 0.20, 0],
      autoSpin: false,
    })
  );

  presetButtons.bloodfed.addEventListener('click', () =>
    applyPreset('bloodfed', {
      explode: 0,
      blood: 1.0,
      wingSpeed: 0,
      proboscisOpen: 0.25,
      camPos: [-4.25, 2.05, 6.55],
      camTarget: [0.55, -0.08, 0],
      autoSpin: false,
    })
  );

  presetButtons.proboscis.addEventListener('click', () =>
    applyPreset('proboscis', {
      explode: 0,
      blood: 0.65,
      wingSpeed: 0,
      proboscisOpen: 1.0,
      camPos: [-4.05, 0.85, 3.65],
      camTarget: [-1.42, -0.34, 0],
      autoSpin: false,
    })
  );

  presetButtons.explode.addEventListener('click', () =>
    applyPreset('explode', {
      explode: 0.95,
      blood: 0.80,
      wingSpeed: 0,
      proboscisOpen: 1.0,
      camPos: [-6.45, 3.10, 8.25],
      camTarget: [0.38, 0.04, 0],
      autoSpin: false,
    })
  );

  slExplode.addEventListener('input', () => {
    state.activePreset = '';
    state.targetExplode = Number(slExplode.value) / 100;
    updateReadouts();
  });

  slBlood.addEventListener('input', () => {
    state.activePreset = '';
    state.targetBlood = Number(slBlood.value) / 100;
    updateReadouts();
  });

  slWing.addEventListener('input', () => {
    state.activePreset = '';
    state.targetWingSpeed = Number(slWing.value) / 100;
    updateReadouts();
  });

  function setMode(mode: LightingMode) {
    state.mode = mode;
    document.body.classList.remove('studio-dark', 'studio-light', 'blueprint-mode');
    document.body.classList.add(
      mode === 'dark' ? 'studio-dark' : mode === 'light' ? 'studio-light' : 'blueprint-mode'
    );
    btnDark.classList.toggle('active', mode === 'dark');
    btnLight.classList.toggle('active', mode === 'light');
    btnBlueprint.classList.toggle('active', mode === 'blueprint');
    rig.setBlueprint(mode === 'blueprint');
    reticleRing.visible = mode === 'blueprint';
    (shadowPlane.material as THREE.ShadowMaterial).opacity =
      mode === 'light' ? 0.18 : mode === 'dark' ? 0.30 : 0.0;
    scene.environmentIntensity = mode === 'light' ? 1.28 : 1.18;
  }

  btnDark.addEventListener('click', () => setMode('dark'));
  btnLight.addEventListener('click', () => setMode('light'));
  btnBlueprint.addEventListener('click', () => setMode('blueprint'));

  btnSpin.addEventListener('click', () => {
    state.autoSpin = !state.autoSpin;
    btnSpin.classList.toggle('active', state.autoSpin);
  });

  btnInspectorToggle.addEventListener('click', () => {
    const collapsed = inspector.classList.toggle('collapsed');
    btnInspectorToggle.classList.toggle('active', !collapsed);
  });

  btnReset.addEventListener('click', () => {
    focusedLayer = -1;
    rig.setFocusLayer(-1);
    updateFocusUI();
    applyPreset('resting', {
      explode: 0,
      blood: 0.18,
      wingSpeed: 0,
      proboscisOpen: 0,
      camPos: [-4.95, 2.55, 6.25],
      camTarget: [0.35, -0.06, 0],
      autoSpin: true,
    });
  });

  document.querySelectorAll<HTMLElement>('.layer-item').forEach((item) => {
    const id = Number(item.dataset.part);
    item.querySelector('.layer-main')!.addEventListener('click', () => {
      focusedLayer = focusedLayer === id ? -1 : id;
      if (focusedLayer >= 0 && !layerVis[focusedLayer]) {
        layerVis[focusedLayer] = true;
        rig.setLayerVisibility(layerVis);
        syncLayerUI();
      }
      if (focusedLayer === 2) {
        state.targetProboscisOpen = 1.0;
      }
      rig.setFocusLayer(focusedLayer);
      updateFocusUI();
    });
    item.querySelector('.vis-btn')!.addEventListener('click', (e) => {
      e.stopPropagation();
      layerVis[id] = !layerVis[id];
      if (!layerVis[id] && focusedLayer === id) {
        focusedLayer = -1;
        rig.setFocusLayer(-1);
        updateFocusUI();
      }
      rig.setLayerVisibility(layerVis);
      syncLayerUI();
    });
  });

  btnClearFocus.addEventListener('click', () => {
    focusedLayer = -1;
    for (let i = 0; i < 8; i++) layerVis[i] = true;
    rig.setLayerVisibility(layerVis);
    rig.setFocusLayer(-1);
    syncLayerUI();
    updateFocusUI();
  });

  canvas.addEventListener('dblclick', () => btnReset.click());
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      btnSpin.click();
    }
  });

  window.addEventListener('resize', () => {
    camera.fov = computeResponsiveFov(34);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  syncLayerUI();
  updateFocusUI();
  updateReadouts();

  const clock = new THREE.Clock();
  function animate() {
    const dt = Math.min(clock.getDelta(), isSoftwareGL ? 0.14 : 0.05);
    const k = 1 - Math.exp(-dt * 8.0);

    state.explode += (state.targetExplode - state.explode) * k;
    state.blood += (state.targetBlood - state.blood) * k;
    state.wingSpeed += (state.targetWingSpeed - state.wingSpeed) * k;
    state.proboscisOpen += (state.targetProboscisOpen - state.proboscisOpen) * k;

    rig.updatePose(dt, state.blood, state.wingSpeed, state.explode, state.proboscisOpen);

    if (state.camLerp) {
      const kCam = 1 - Math.exp(-dt * 7.5);
      camera.position.lerp(state.camGoalPos, kCam);
      controls.target.lerp(state.camGoalTarget, kCam);
      if (
        camera.position.distanceTo(state.camGoalPos) < 0.03 &&
        controls.target.distanceTo(state.camGoalTarget) < 0.03
      ) {
        camera.position.copy(state.camGoalPos);
        controls.target.copy(state.camGoalTarget);
        state.camLerp = false;
      }
    } else if (state.autoSpin) {
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.22);
      camera.position.copy(controls.target).add(offset);
    }

    controls.update();
    renderer.render(scene, camera);

    if (isSoftwareGL) {
      window.setTimeout(() => requestAnimationFrame(animate), 100);
    } else {
      requestAnimationFrame(animate);
    }
  }
  requestAnimationFrame(animate);
}

init().catch((err) => console.error('Mosquito Studio failed:', err));
