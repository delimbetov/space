import * as THREE from 'three';
import WebGPU from 'three/examples/jsm/capabilities/WebGPU.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as THREE_WEBGPU from 'three/webgpu';
import { color, cos, modelWorldMatrix, positionLocal, positionWorld, sin, uniform, vec3, normalLocal } from 'three/tsl';

import { PLANETS, SUN_RADIUS, type PlanetConfig } from './planets';

type PlanetNode = {
  config: PlanetConfig;
  mesh: THREE.Mesh;
  ringPivot?: THREE.Object3D;
};

type PlanetSystem = {
  planets: PlanetNode[];
  simulationTimeNode: ReturnType<typeof uniform>;
};

type WebGpuRenderer = InstanceType<typeof THREE_WEBGPU.WebGPURenderer>;

type SimulationState = {
  isPaused: boolean;
  speed: number;
};

type AppOptions = {
  testMode?: boolean;
};

type FrameDiagnostics = {
  width: number;
  height: number;
  brightPixelRatio: number;
  averageLuma: number;
  maxChannelValue: number;
};

type FrameCapture = {
  width: number;
  height: number;
  pixels: number[];
};

type SpaceDiagnostics = {
  captureFrameDiagnostics?: (size?: number) => Promise<FrameDiagnostics | null>;
  captureFrameImageData?: (size?: number) => Promise<FrameCapture | null>;
  capturePresentedViewImageData?: (width?: number, height?: number) => Promise<FrameCapture | null>;
  captureFrameDiagnosticsAtTime?: (simulationTime: number, size?: number) => Promise<FrameDiagnostics | null>;
  captureFrameImageDataAtTime?: (simulationTime: number, size?: number) => Promise<FrameCapture | null>;
  captureBackgroundImageData?: () => Promise<FrameCapture | null>;
  setCameraViewPreset?: (preset: 'default' | 'topdown' | 'rear-quarter' | 'side') => Promise<void>;
  latestFrameDiagnostics?: FrameDiagnostics | null;
};

const STAR_COUNT = 2200;
const BASE_SPEED = 0.28;
const MAX_PIXEL_RATIO = 1.5;
const ORBIT_SEGMENTS = 96;
const SUN_SEGMENTS = 32;
const PLANET_SEGMENTS = 24;
const SATURN_RING_SEGMENTS = 64;
const ASTEROID_COUNT = 640;
const SECONDARY_STAR_COUNT = 520;

export async function initializeSolarSystemApp(
  container: HTMLElement,
  options: AppOptions = {}
): Promise<void> {
  container.innerHTML = '';

  const testMode = options.testMode ?? false;

  if (!testMode && !WebGPU.isAvailable()) {
    renderUnsupportedState(container, WebGPU.getErrorMessage());
    return;
  }

  const appShell = document.createElement('main');
  appShell.className = 'app-shell';

  const sceneHost = document.createElement('div');
  sceneHost.className = 'scene-host';

  const overlay = document.createElement('aside');
  overlay.className = 'hud';

  appShell.append(sceneHost, overlay);
  container.append(appShell);

  const renderer = testMode ? await createTestRenderer(sceneHost) : await createWebGpuRenderer(sceneHost);

  const scene = new THREE.Scene();
  scene.background = createSpaceBackgroundTexture();
  scene.backgroundRotation = new THREE.Euler(-0.08, -1.35, 0);
  scene.fog = new THREE.Fog(0x040814, 150, 260);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 3200);
  camera.position.set(0, 28, 78);
  camera.lookAt(0, 8, 0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 18;
  controls.maxDistance = 180;
  controls.target.set(0, 8, 0);
  let needsRender = true;
  controls.addEventListener('change', () => {
    needsRender = true;
  });

  addLights(scene);
  addStarfield(scene);
  addOrbitRings(scene);
  const { sun, planetSystem } = addSolarBodies(scene);
  addAsteroidBelt(scene, planetSystem.simulationTimeNode);
  const state = createHud(overlay, testMode);
  const diagnostics = createSpaceDiagnostics(renderer, scene, camera, controls, testMode, (time) => {
    updateSun(sun, time);
    updatePlanets(planetSystem, time);
  });

  const clock = new THREE.Clock();
  let simulationTime = 0;

  const onResize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  };

  window.addEventListener('resize', onResize);

  updateSun(sun, simulationTime);
  updatePlanets(planetSystem, simulationTime);
  controls.update();
  await renderer.renderAsync(scene, camera);
  needsRender = false;
  await diagnostics.captureFrameDiagnostics?.();

  renderer.setAnimationLoop(() => {
    const delta = clock.getDelta();

    if (!state.isPaused) {
      simulationTime += delta * state.speed * BASE_SPEED;
    }

    updateSun(sun, simulationTime);
    updatePlanets(planetSystem, simulationTime);
    const controlsChanged = controls.update();

    if (state.isPaused && !needsRender && !controlsChanged) {
      return;
    }

    renderer.render(scene, camera);
    needsRender = false;
  });
}

function renderUnsupportedState(container: HTMLElement, messageNode: HTMLElement): void {
  const description = messageNode.textContent?.trim() || 'WebGPU is not available in this browser.';

  container.innerHTML = `
    <main class="unsupported-shell">
      <section class="unsupported-panel">
        <p class="eyebrow">WebGPU Required</p>
        <h1>This solar system demo needs WebGPU support.</h1>
        <p class="unsupported-copy">${description}</p>
        <p class="unsupported-copy">Try a current desktop browser with WebGPU enabled and reload the page.</p>
      </section>
    </main>
  `;
}

async function createWebGpuRenderer(sceneHost: HTMLElement): Promise<WebGpuRenderer> {
  const renderer = new THREE_WEBGPU.WebGPURenderer({ antialias: true, alpha: false, powerPreference: 'low-power' }) as WebGpuRenderer;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x02030a, 1);
  await renderer.init();
  sceneHost.append(renderer.domElement);

  return renderer;
}

async function createTestRenderer(sceneHost: HTMLElement): Promise<WebGpuRenderer> {
  const placeholder = document.createElement('div');
  placeholder.className = 'test-scene';
  placeholder.setAttribute('data-testid', 'test-scene');
  placeholder.innerHTML = `
    <div class="test-scene-copy">
      <p class="eyebrow">Logic Test Mode</p>
      <h2>Scene shell loaded without WebGPU.</h2>
      <p class="copy">Use this route for browser automation, UI assertions, and screenshots.</p>
    </div>
  `;
  sceneHost.append(placeholder);

  const noop = () => undefined;

  return {
    domElement: placeholder,
    setPixelRatio: noop,
    setSize: noop,
    setClearColor: noop,
    init: async () => undefined,
    renderAsync: async () => undefined,
    setAnimationLoop: (callback: FrameRequestCallback) => {
      const step = () => {
        callback(0);
        window.requestAnimationFrame(step);
      };

      window.requestAnimationFrame(step);
    },
    render: noop
  } as unknown as WebGpuRenderer;
}

function addLights(scene: THREE.Scene): void {
  const ambient = new THREE.AmbientLight(0x1a2232, 0.025);
  scene.add(ambient);

  const sunlight = new THREE.PointLight(0xfff0bd, 30, 520, 1.2);
  sunlight.position.set(0, 0, 0);
  scene.add(sunlight);

  const solarBounce = new THREE.PointLight(0xff9e45, 0.08, 64, 1.9);
  solarBounce.position.set(0, 0, 0);
  scene.add(solarBounce);
}

function addStarfield(scene: THREE.Scene): void {
  scene.add(createStarLayer(STAR_COUNT, 120, 250, 0xd7e4ff, 0.72));
  scene.add(createStarLayer(SECONDARY_STAR_COUNT, 68, 118, 0xc8dcff, 0.42));
}

function addOrbitRings(scene: THREE.Scene): void {
  const orbitMaterial = new THREE.LineBasicMaterial({
    color: 0x5579bd,
    transparent: true,
    opacity: 0.88
  });

  for (const planet of PLANETS) {
    const curve = new THREE.EllipseCurve(0, 0, planet.orbitRadius, planet.orbitRadius, 0, Math.PI * 2);
    const points = curve
      .getPoints(ORBIT_SEGMENTS)
      .map((point: THREE.Vector2) => new THREE.Vector3(point.x, 0, point.y));
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const ring = new THREE.Line(geometry, orbitMaterial);
    scene.add(ring);
  }
}

function addAsteroidBelt(scene: THREE.Scene, simulationTimeNode: ReturnType<typeof uniform>): void {
  const asteroidCount = ASTEROID_COUNT;
  const positions = new Float32Array(asteroidCount * 3);
  const colors = new Float32Array(asteroidCount * 3);

  for (let index = 0; index < asteroidCount; index += 1) {
    const radius = THREE.MathUtils.randFloat(21.5, 24.4);
    const angle = THREE.MathUtils.randFloat(0, Math.PI * 2);
    const yOffset = THREE.MathUtils.randFloat(-0.45, 0.45);

    positions[index * 3] = Math.cos(angle) * radius;
    positions[index * 3 + 1] = yOffset;
    positions[index * 3 + 2] = Math.sin(angle) * radius;

    const color = new THREE.Color(index % 5 === 0 ? '#7f8ba7' : '#4d5875');
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const PointsNodeMaterialCtor = (THREE_WEBGPU as unknown as {
    PointsNodeMaterial: new (params?: object) => THREE.PointsMaterial;
  }).PointsNodeMaterial;
  const driftAngleNode = simulationTimeNode.mul(0.035);
  const liftedPositionNode = vec3(
    positionLocal.x.mul(cos(driftAngleNode)).sub(positionLocal.z.mul(sin(driftAngleNode))),
    positionLocal.y.add(sin(simulationTimeNode.mul(0.55).add(positionLocal.x.mul(0.18)).add(positionLocal.z.mul(0.18))).mul(0.035)),
    positionLocal.x.mul(sin(driftAngleNode)).add(positionLocal.z.mul(cos(driftAngleNode)))
  );

  const material = new PointsNodeMaterialCtor({
    size: 0.14,
    vertexColors: true,
    transparent: true,
    opacity: 0.82
  }) as THREE.PointsMaterial & { positionNode: unknown };
  material.positionNode = liftedPositionNode;

  scene.add(new THREE.Points(geometry, material));
}

function addSolarBodies(scene: THREE.Scene): { sun: THREE.Mesh; planetSystem: PlanetSystem } {
  const sunGeometry = new THREE.SphereGeometry(SUN_RADIUS, SUN_SEGMENTS, SUN_SEGMENTS);
  const sunMaterial = new THREE.MeshStandardMaterial({
    color: 0xffd36e,
    emissive: 0xffa11b,
    emissiveIntensity: 1.9,
    roughness: 0.35,
    metalness: 0.05
  });

  const sun = new THREE.Mesh(sunGeometry, sunMaterial);
  scene.add(sun);

  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createGlowTexture('#ffbf47', 0.92),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending
    })
  );
  sunGlow.scale.set(SUN_RADIUS * 4.2, SUN_RADIUS * 4.2, 1);
  scene.add(sunGlow);

  const sunAura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createGlowTexture('#ff8a1c', 0.74),
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending
    })
  );
  sunAura.scale.set(SUN_RADIUS * 6.8, SUN_RADIUS * 6.8, 1);
  scene.add(sunAura);

  const simulationTimeNode = uniform(0).label('simulationTime');
  const sunPositionNode = uniform(new THREE.Vector3(0, 0, 0)).label('sunPosition');
  const MeshBasicNodeMaterialCtor = (THREE_WEBGPU as unknown as {
    MeshBasicNodeMaterial: new (params?: object) => THREE.MeshBasicMaterial;
  }).MeshBasicNodeMaterial;
  const planets = PLANETS.map((config) => {
    const geometry = new THREE.SphereGeometry(config.radius, PLANET_SEGMENTS, PLANET_SEGMENTS);
    const spinAngleNode = simulationTimeNode.mul(config.rotationSpeed);
    const orbitAngleNode = simulationTimeNode.mul(config.orbitSpeed).add(config.orbitPhase);
    const spinRotatedLocalPositionNode = vec3(
      positionLocal.x.mul(cos(spinAngleNode)).sub(positionLocal.z.mul(sin(spinAngleNode))),
      positionLocal.y,
      positionLocal.x.mul(sin(spinAngleNode)).add(positionLocal.z.mul(cos(spinAngleNode)))
    );
    const spinRotatedNormalNode = vec3(
      normalLocal.x.mul(cos(spinAngleNode)).sub(normalLocal.z.mul(sin(spinAngleNode))),
      normalLocal.y,
      normalLocal.x.mul(sin(spinAngleNode)).add(normalLocal.z.mul(cos(spinAngleNode)))
    );
    const wobbleAngleNode = sin(simulationTimeNode.mul(config.orbitSpeed * 1.2)).mul(0.03);
    const rotatedLocalPositionNode = vec3(
      spinRotatedLocalPositionNode.x.mul(cos(wobbleAngleNode)).sub(spinRotatedLocalPositionNode.y.mul(sin(wobbleAngleNode))),
      spinRotatedLocalPositionNode.x.mul(sin(wobbleAngleNode)).add(spinRotatedLocalPositionNode.y.mul(cos(wobbleAngleNode))),
      spinRotatedLocalPositionNode.z
    );
    const rotatedLocalNormalNode = vec3(
      spinRotatedNormalNode.x.mul(cos(wobbleAngleNode)).sub(spinRotatedNormalNode.y.mul(sin(wobbleAngleNode))),
      spinRotatedNormalNode.x.mul(sin(wobbleAngleNode)).add(spinRotatedNormalNode.y.mul(cos(wobbleAngleNode))),
      spinRotatedNormalNode.z
    );
    const orbitOffsetNode = vec3(
      cos(orbitAngleNode).mul(config.orbitRadius),
      0,
      sin(orbitAngleNode).mul(config.orbitRadius)
    );
    const worldNormalNode = rotatedLocalNormalNode.transformDirection(modelWorldMatrix).normalize();
    const lightDirectionNode = sunPositionNode.sub(positionWorld).normalize();
    const diffuseNode = worldNormalNode.dot(lightDirectionNode).max(0);
    const lightingNode = diffuseNode.mul(0.96).add(0.04);
    const baseColorNode = color(config.color).mul(lightingNode);
    const emissiveNode = config.emissive ? color(config.emissive).mul(0.22) : vec3(0, 0, 0);

    const material = new MeshBasicNodeMaterialCtor({
      color: config.color
    }) as THREE.MeshBasicMaterial & { positionNode: unknown; colorNode: unknown };
    material.positionNode = rotatedLocalPositionNode.add(orbitOffsetNode);
    material.colorNode = baseColorNode.add(emissiveNode);

    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    let ringPivot: THREE.Object3D | undefined;
    if (config.ring) {
      ringPivot = new THREE.Object3D();
      scene.add(ringPivot);

      const ringGeometry = new THREE.RingGeometry(config.ring.innerRadius, config.ring.outerRadius, SATURN_RING_SEGMENTS);
      const ringWorldNormalNode = normalLocal.transformDirection(modelWorldMatrix).normalize();
      const ringLightDirectionNode = sunPositionNode.sub(positionWorld).normalize();
      const ringDiffuseNode = ringWorldNormalNode.dot(ringLightDirectionNode).abs().mul(0.9).add(0.1);
      const ringMaterial = new MeshBasicNodeMaterialCtor({
        color: config.ring.color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85
      }) as THREE.MeshBasicMaterial & { colorNode: unknown };
      ringMaterial.colorNode = color(config.ring.color).mul(ringDiffuseNode);

      const ringMesh = new THREE.Mesh(ringGeometry, ringMaterial);
      ringMesh.position.x = config.orbitRadius;
      ringMesh.rotation.x = config.ring.tiltX ?? Math.PI / 2;
      ringMesh.rotation.z = config.ring.tiltZ ?? 0;
      ringPivot.add(ringMesh);
    }

    return { config, mesh, ringPivot };
  });

  return {
    sun,
    planetSystem: {
      planets,
      simulationTimeNode
    }
  };
}

function createHud(container: HTMLElement, testMode: boolean): SimulationState {
  const state: SimulationState = {
    isPaused: false,
    speed: 1
  };

  const legendItems = PLANETS.map(
    (planet) => `
      <li class="legend-item">
        <span class="legend-swatch" style="background:${planet.color}"></span>
        <span>${planet.name}</span>
      </li>
    `
  ).join('');

  container.innerHTML = `
    <div class="panel panel-title">
      <p class="eyebrow">WebGPU Demo</p>
      <h1>Solar System</h1>
      <p class="copy">Stylized orbital model with all 8 planets, tuned for readability over physical scale.</p>
      ${testMode ? '<p class="status-pill" data-testid="test-mode-pill">Logic test mode</p>' : ''}
    </div>
    <div class="panel panel-controls">
      <div class="control-row">
        <button class="button" type="button" data-role="pause-toggle" data-testid="pause-toggle">Pause</button>
        <label class="speed-readout" for="speed-control" data-testid="speed-readout">1.0x</label>
      </div>
      <label class="slider-label" for="speed-control">Simulation speed</label>
      <input id="speed-control" class="slider" type="range" min="0.2" max="3" step="0.1" value="1" data-testid="speed-slider" />
      <p class="copy small">Drag to speed up or slow down orbital motion. Camera controls stay available while paused.</p>
    </div>
    <div class="panel panel-legend" data-testid="planet-legend">
      <p class="eyebrow">Planets</p>
      <ul class="legend-list">${legendItems}</ul>
    </div>
  `;

  const pauseButton = container.querySelector<HTMLButtonElement>('[data-role="pause-toggle"]');
  const speedControl = container.querySelector<HTMLInputElement>('#speed-control');
  const speedReadout = container.querySelector<HTMLLabelElement>('.speed-readout');

  if (!pauseButton || !speedControl || !speedReadout) {
    throw new Error('HUD controls failed to initialize.');
  }

  pauseButton.addEventListener('click', () => {
    state.isPaused = !state.isPaused;
    pauseButton.textContent = state.isPaused ? 'Resume' : 'Pause';
  });

  speedControl.addEventListener('input', () => {
    state.speed = Number(speedControl.value);
    speedReadout.textContent = `${state.speed.toFixed(1)}x`;
  });

  return state;
}

function updateSun(sun: THREE.Mesh, simulationTime: number): void {
  sun.rotation.y = simulationTime * 0.18;
  sun.rotation.z = Math.sin(simulationTime * 0.08) * 0.04;
}

function updatePlanets(planetSystem: PlanetSystem, simulationTime: number): void {
  planetSystem.simulationTimeNode.value = simulationTime;

  for (const planet of planetSystem.planets) {
    const orbitAngle = planet.config.orbitPhase + simulationTime * planet.config.orbitSpeed;
    planet.mesh.position.set(0, 0, 0);

    if (planet.ringPivot) {
      planet.ringPivot.rotation.y = -orbitAngle;
    }
  }
}

function createSpaceDiagnostics(
  renderer: WebGpuRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  testMode: boolean,
  applySimulationTime: (simulationTime: number) => void
): SpaceDiagnostics {
  const diagnostics: SpaceDiagnostics = {
    latestFrameDiagnostics: null
  };

  const globalWindow = window as typeof window & { __spaceDiagnostics?: SpaceDiagnostics };
  globalWindow.__spaceDiagnostics = diagnostics;

  if (testMode) {
    return diagnostics;
  }

  const applyCameraViewPreset = async (preset: 'default' | 'topdown' | 'rear-quarter' | 'side'): Promise<void> => {
    const target = new THREE.Vector3(0, 8, 0);

    switch (preset) {
      case 'default':
        camera.position.set(0, 28, 78);
        break;
      case 'topdown':
        camera.position.set(0, 120, 0.01);
        break;
      case 'rear-quarter':
        camera.position.set(-86, 36, -72);
        break;
      case 'side':
        camera.position.set(118, 18, 0);
        break;
    }

    controls.target.copy(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    controls.update();
    await renderer.renderAsync(scene, camera);
  };

  const linearChannelToSrgb = (value: number): number => {
    const normalized = THREE.MathUtils.clamp(value / 255, 0, 1);
    const srgb = normalized <= 0.0031308 ? normalized * 12.92 : 1.055 * Math.pow(normalized, 1 / 2.4) - 0.055;
    return Math.round(THREE.MathUtils.clamp(srgb, 0, 1) * 255);
  };

  const convertFrameToSrgb = (capture: FrameCapture): FrameCapture => {
    const converted = new Array<number>(capture.pixels.length);

    for (let index = 0; index < capture.pixels.length; index += 4) {
      converted[index] = linearChannelToSrgb(capture.pixels[index]);
      converted[index + 1] = linearChannelToSrgb(capture.pixels[index + 1]);
      converted[index + 2] = linearChannelToSrgb(capture.pixels[index + 2]);
      converted[index + 3] = 255;
    }

    return {
      width: capture.width,
      height: capture.height,
      pixels: converted
    };
  };

  const captureOffscreenPixels = async (
    width: number,
    height: number,
    targetCamera: THREE.Camera,
    simulationTime?: number
  ): Promise<FrameCapture> => {
    const renderTarget = new THREE.RenderTarget(width, height);

    try {
      if (simulationTime !== undefined) {
        applySimulationTime(simulationTime);
      }

      renderer.setRenderTarget(renderTarget);
      await renderer.renderAsync(scene, targetCamera);
      await renderer.renderAsync(scene, targetCamera);

      const pixelBuffer = (await renderer.readRenderTargetPixelsAsync(
        renderTarget,
        0,
        0,
        width,
        height
      )) as Uint8Array;

      return {
        width,
        height,
        pixels: Array.from(pixelBuffer)
      };
    } finally {
      renderer.setRenderTarget(null);
      renderTarget.dispose();
      void renderer.renderAsync(scene, camera);
    }
  };

  const captureFramePixels = async (size = 64, simulationTime?: number): Promise<FrameCapture> => {
    const captureCamera = new THREE.PerspectiveCamera(52, 1, 0.1, 3200);
    captureCamera.position.set(34, 44, 108);
    captureCamera.lookAt(2, 0, 0);

    return captureOffscreenPixels(size, size, captureCamera, simulationTime);
  };

  const summarizeFrameDiagnostics = (capture: FrameCapture): FrameDiagnostics => {
    const pixelBuffer = capture.pixels;

    let brightPixels = 0;
    let lumaTotal = 0;
    let maxChannelValue = 0;

    for (let index = 0; index < pixelBuffer.length; index += 4) {
      const red = pixelBuffer[index];
      const green = pixelBuffer[index + 1];
      const blue = pixelBuffer[index + 2];

      const maxChannel = Math.max(red, green, blue);
      const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

      maxChannelValue = Math.max(maxChannelValue, maxChannel);
      lumaTotal += luma;

      if (maxChannel > 14 || luma > 10) {
        brightPixels += 1;
      }
    }

    const totalPixels = capture.width * capture.height;
    return {
      width: capture.width,
      height: capture.height,
      brightPixelRatio: brightPixels / totalPixels,
      averageLuma: lumaTotal / totalPixels,
      maxChannelValue
    };
  };

  diagnostics.captureFrameDiagnostics = async (size = 64) => {
    const capture = await captureFramePixels(size);
    diagnostics.latestFrameDiagnostics = summarizeFrameDiagnostics(capture);
    return diagnostics.latestFrameDiagnostics;
  };

  diagnostics.captureFrameImageData = async (size = 64) => captureFramePixels(size);
  diagnostics.capturePresentedViewImageData = async (width = 1440, height = 960) => {
    const liveCamera = new THREE.PerspectiveCamera(camera.fov, width / height, camera.near, camera.far);
    const lookDirection = new THREE.Vector3();
    camera.getWorldDirection(lookDirection);
    const lookTarget = camera.position.clone().add(lookDirection);
    liveCamera.position.copy(camera.position);
    liveCamera.up.copy(camera.up);
    liveCamera.lookAt(lookTarget);
    liveCamera.updateProjectionMatrix();
    liveCamera.updateMatrixWorld(true);

    return convertFrameToSrgb(await captureOffscreenPixels(width, height, liveCamera));
  };
  diagnostics.setCameraViewPreset = applyCameraViewPreset;
  diagnostics.captureFrameDiagnosticsAtTime = async (simulationTime, size = 64) => {
    const capture = await captureFramePixels(size, simulationTime);
    diagnostics.latestFrameDiagnostics = summarizeFrameDiagnostics(capture);
    return diagnostics.latestFrameDiagnostics;
  };
  diagnostics.captureFrameImageDataAtTime = async (simulationTime, size = 64) =>
    captureFramePixels(size, simulationTime);
  diagnostics.captureBackgroundImageData = async () => {
    const background = scene.background;
    if (!(background instanceof THREE.CanvasTexture)) {
      return null;
    }

    const canvas = background.image as HTMLCanvasElement | OffscreenCanvas | undefined;
    if (!canvas || typeof (canvas as HTMLCanvasElement).getContext !== 'function') {
      return null;
    }

    const sourceCanvas = canvas as HTMLCanvasElement;
    const context = sourceCanvas.getContext('2d');
    if (!context) {
      return null;
    }

    const image = context.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    return {
      width: sourceCanvas.width,
      height: sourceCanvas.height,
      pixels: Array.from(image.data)
    };
  };

  return diagnostics;
}

function createSpaceBackgroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 2048;
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Unable to create background texture context.');
  }

  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#050815');
  gradient.addColorStop(0.42, '#060912');
  gradient.addColorStop(1, '#010205');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  for (let index = 0; index < 120; index += 1) {
    const x = THREE.MathUtils.randFloat(0, canvas.width);
    const y = THREE.MathUtils.randFloat(0, canvas.height);
    const radius = THREE.MathUtils.randFloat(0.2, 0.9);
    context.fillStyle = index % 9 === 0 ? 'rgba(255, 231, 190, 0.3)' : 'rgba(188, 214, 255, 0.22)';
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

function createGlowTexture(color: string, intensity = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Unable to create glow texture context.');
  }

  context.clearRect(0, 0, canvas.width, canvas.height);

  const gradient = context.createRadialGradient(256, 256, 0, 256, 256, 230);
  gradient.addColorStop(0, `rgba(255,255,255,${0.95 * intensity})`);
  gradient.addColorStop(0.14, `${color}${Math.round(255 * Math.min(intensity, 1))
    .toString(16)
    .padStart(2, '0')}`);
  gradient.addColorStop(0.42, `${color}${Math.round(120 * Math.min(intensity, 1))
    .toString(16)
    .padStart(2, '0')}`);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}


function createStarLayer(
  count: number,
  minRadius: number,
  maxRadius: number,
  color: number,
  size: number
): THREE.Points {
  const positions = new Float32Array(count * 3);

  for (let index = 0; index < count; index += 1) {
    const radius = THREE.MathUtils.randFloat(minRadius, maxRadius);
    const theta = THREE.MathUtils.randFloat(0, Math.PI * 2);
    const phi = Math.acos(THREE.MathUtils.randFloatSpread(2));

    positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[index * 3 + 1] = radius * Math.cos(phi);
    positions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color,
      size,
      sizeAttenuation: true
    })
  );
}
