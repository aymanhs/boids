import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { createBoids, readOptions, stepBoids, terrainHeight } from './simulation.js';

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
  let boids = createBoids(settings.count, settings.seed);
  let paused = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dce9df');
  scene.fog = new THREE.FogExp2('#dce9df', 0.00155);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
  camera.position.set(-90, 110, 220);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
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

  scene.add(new THREE.HemisphereLight('#f5f8ee', '#6b8465', 2.2));
  const sunlight = new THREE.DirectionalLight('#fff5d8', 2);
  sunlight.position.set(-100, 220, 100);
  scene.add(sunlight);

  const groundGeometry = new THREE.PlaneGeometry(1400, 1400, 180, 180);
  groundGeometry.rotateX(-Math.PI / 2);
  const positions = groundGeometry.attributes.position;
  const colors = [];
  const low = new THREE.Color('#718d70');
  const high = new THREE.Color('#a4b899');
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const height = terrainHeight(x, z);
    positions.setY(i, height);
    const tint = THREE.MathUtils.clamp((height + 40) / 80, 0, 1);
    color.copy(low).lerp(high, tint);
    colors.push(color.r, color.g, color.b);
  }
  groundGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  groundGeometry.computeVertexNormals();
  scene.add(new THREE.Mesh(groundGeometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));

  const birdGeometry = new THREE.SphereGeometry(0.9, 6, 4);
  const birds = new THREE.InstancedMesh(
    birdGeometry,
    new THREE.MeshStandardMaterial({ color: '#334d42', roughness: 1 }),
    settings.count,
  );
  birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birds.frustumCulled = false;
  scene.add(birds);

  const transform = new THREE.Object3D();
  const center = new THREE.Vector3();
  const shift = new THREE.Vector3();
  const updateBirds = () => {
    center.set(0, 0, 0);
    boids.forEach((boid, i) => {
      const { position: p } = boid;
      transform.position.set(p.x, p.y, p.z);
      transform.updateMatrix();
      birds.setMatrixAt(i, transform.matrix);
      center.add(transform.position);
    });
    birds.instanceMatrix.needsUpdate = true;
    center.multiplyScalar(1 / boids.length);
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
  });
  document.querySelector('#reset').addEventListener('click', () => {
    boids = createBoids(settings.count, settings.seed);
    accumulator = 0;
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
  const fixedStep = 1 / 30;
  function animate(now) {
    requestAnimationFrame(animate);
    const elapsed = Math.min((now - previous) / 1000, 0.1);
    previous = now;
    if (!paused) {
      accumulator += elapsed;
      while (accumulator >= fixedStep) {
        stepBoids(boids, settings, fixedStep);
        accumulator -= fixedStep;
      }
      updateBirds();
    }
    shift.copy(center).sub(controls.target).multiplyScalar(1 - Math.exp(-elapsed * 1.5));
    controls.target.add(shift);
    camera.position.add(shift);
    controls.update();
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}
