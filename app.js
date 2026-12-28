import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { createBoids, readOptions, startTakeoff, stepBoids, terrainHeight } from './simulation.js';

const container = document.querySelector('#scene');
const error = document.querySelector('#error');

try {
  start();
} catch (cause) {
  error.textContent = `Unable to start the simulation: ${cause.message}`;
  error.hidden = false;
  throw cause;
}

function start() {
  const settings = readOptions(location.search);
  let startOnGround = new URLSearchParams(location.search).get('start') === 'ground';
  let boids = createBoids(settings.count, settings.seed, startOnGround);
  let paused = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b7d7e9');
  scene.fog = new THREE.FogExp2('#b7d7e9', 0.00155);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
  camera.position.set(-90, 110, 220);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 60, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 35;
  controls.maxDistance = 550;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  scene.add(new THREE.HemisphereLight('#f5f8ee', '#6b8465', 1.1));
  const sunlight = new THREE.DirectionalLight('#fff1d2', 2.5);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(2048, 2048);
  Object.assign(sunlight.shadow.camera, { left: -380, right: 380, top: 380, bottom: -380, near: 1, far: 1000 });
  sunlight.shadow.camera.updateProjectionMatrix();
  sunlight.shadow.normalBias = 0.08;
  scene.add(sunlight);
  scene.add(sunlight.target);

  const tileSize = 1400;
  const groundMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const low = new THREE.Color('#718d70');
  const high = new THREE.Color('#a4b899');
  const color = new THREE.Color();
  const groundTiles = [];
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) {
      const geometry = new THREE.PlaneGeometry(tileSize, tileSize, 140, 140);
      geometry.rotateX(-Math.PI / 2);
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3));
      const mesh = new THREE.Mesh(geometry, groundMaterial);
      mesh.receiveShadow = true;
      scene.add(mesh);
      groundTiles.push({ mesh, x, z });
    }
  }
  let groundTileX = null, groundTileZ = null;
  const updateGround = () => {
    const tileX = Math.round(camera.position.x / tileSize);
    const tileZ = Math.round(camera.position.z / tileSize);
    if (tileX === groundTileX && tileZ === groundTileZ) return;
    groundTileX = tileX;
    groundTileZ = tileZ;
    for (const tile of groundTiles) {
      const mesh = tile.mesh;
      mesh.position.set((tileX + tile.x) * tileSize, 0, (tileZ + tile.z) * tileSize);
      const positions = mesh.geometry.attributes.position;
      const colors = mesh.geometry.attributes.color;
      for (let i = 0; i < positions.count; i++) {
        const height = terrainHeight(positions.getX(i) + mesh.position.x, positions.getZ(i) + mesh.position.z);
        positions.setY(i, height);
        color.copy(low).lerp(high, THREE.MathUtils.clamp((height + 40) / 80, 0, 1));
        colors.setXYZ(i, color.r, color.g, color.b);
      }
      positions.needsUpdate = true;
      colors.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingSphere();
    }
  };
  updateGround();

  const birdGeometry = new THREE.SphereGeometry(0.9, 6, 4);
  const birds = new THREE.InstancedMesh(
    birdGeometry,
    new THREE.MeshStandardMaterial({ color: '#334d42', roughness: 1 }),
    settings.count,
  );
  birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birds.frustumCulled = false;
  birds.castShadow = true;
  scene.add(birds);

  const transform = new THREE.Object3D();
  const center = new THREE.Vector3();
  const shift = new THREE.Vector3();
  const sunlightOffset = new THREE.Vector3(-260, 180, 120);
  const groundCount = document.querySelector('#ground-count');
  const takeoffButton = document.querySelector('#takeoff');
  const startModeButton = document.querySelector('#start-mode');
  const updateBirds = () => {
    center.set(0, 0, 0);
    let grounded = 0;
    boids.forEach((boid, i) => {
      const { position: p } = boid;
      transform.position.set(p.x, p.y, p.z);
      transform.updateMatrix();
      birds.setMatrixAt(i, transform.matrix);
      center.add(transform.position);
      if (boid.grounded) grounded++;
    });
    birds.instanceMatrix.needsUpdate = true;
    center.multiplyScalar(1 / boids.length);
    groundCount.textContent = `${grounded.toLocaleString()} on ground`;
    takeoffButton.disabled = paused || grounded === 0;
  };

  document.querySelector('#population').innerHTML = `${settings.count.toLocaleString()} <span>birds</span>`;
  for (const name of ['separation', 'alignment', 'cohesion', 'speed']) {
    const input = document.querySelector(`#${name}`);
    const output = document.querySelector(`#${name}-value`);
    input.value = settings[name];
    const update = () => {
      settings[name] = Number(input.value);
      output.textContent = name === 'speed' ? `${settings[name]}` : settings[name].toFixed(2);
      const url = new URL(location.href);
      url.searchParams.set(name, settings[name]);
      history.replaceState(null, '', url);
    };
    input.addEventListener('input', update);
    output.textContent = name === 'speed' ? `${settings[name]}` : settings[name].toFixed(2);
  }

  const pauseButton = document.querySelector('#pause');
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    pauseButton.textContent = paused ? '▶  Resume simulation' : 'Ⅱ  Pause simulation';
    pauseButton.setAttribute('aria-pressed', String(paused));
    if (paused) simulationTime.textContent = 'Paused';
    updateBirds();
  });
  const resetFlock = () => {
    boids = createBoids(settings.count, settings.seed, startOnGround);
    accumulator = 0;
    updateBirds();
  };
  document.querySelector('#reset').addEventListener('click', resetFlock);
  startModeButton.addEventListener('click', () => {
    startOnGround = !startOnGround;
    startModeButton.textContent = startOnGround ? 'Start in flight' : 'Start on ground';
    const url = new URL(location.href);
    if (startOnGround) url.searchParams.set('start', 'ground');
    else url.searchParams.delete('start');
    history.replaceState(null, '', url);
    resetFlock();
  });
  startModeButton.textContent = startOnGround ? 'Start in flight' : 'Start on ground';
  takeoffButton.addEventListener('click', () => {
    startTakeoff(boids, settings.speed);
    updateBirds();
  });

  const resize = () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', resize);
  resize();
  updateBirds();
  let previous = performance.now();
  let accumulator = 0;
  const fps = document.querySelector('#fps');
  const simulationTime = document.querySelector('#simulation-time');
  const renderTime = document.querySelector('#render-time');
  let sampleStart = performance.now();
  let frames = 0;
  let steps = 0;
  let simulationMs = 0;
  let renderMs = 0;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      previous = performance.now();
      sampleStart = previous;
      frames = 0;
      steps = 0;
      simulationMs = 0;
      renderMs = 0;
    }
  });
  const fixedStep = 1 / 30;
  function animate(now) {
    requestAnimationFrame(animate);
    const elapsed = Math.min((now - previous) / 1000, 0.1);
    previous = now;
    if (!paused) {
      accumulator += elapsed;
      while (accumulator >= fixedStep) {
        const start = performance.now();
        stepBoids(boids, settings, fixedStep);
        simulationMs += performance.now() - start;
        steps++;
        accumulator -= fixedStep;
      }
      updateBirds();
    }
    shift.copy(center).sub(controls.target).multiplyScalar(1 - Math.exp(-elapsed * 1.5));
    controls.target.add(shift);
    camera.position.add(shift);
    controls.update();
    updateGround();
    sunlight.target.position.copy(center);
    sunlight.position.copy(center).add(sunlightOffset);
    const renderStart = performance.now();
    renderer.render(scene, camera);
    renderMs += performance.now() - renderStart;
    frames++;
    const sampleDuration = performance.now() - sampleStart;
    if (sampleDuration >= 1000) {
      fps.textContent = (frames * 1000 / sampleDuration).toFixed(0);
      simulationTime.textContent = paused ? 'Paused' : steps ? `${(simulationMs / steps).toFixed(1)} ms` : '—';
      renderTime.textContent = `${(renderMs / frames).toFixed(1)} ms`;
      sampleStart = performance.now();
      frames = 0;
      steps = 0;
      simulationMs = 0;
      renderMs = 0;
    }
  }
  requestAnimationFrame(animate);
}
