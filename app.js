import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { FLIGHT_RADIUS, MAX_BOIDS, createBoids, createTarget, createThreat, readOptions, resizeBoids, startTakeoff, stepBoids, terrainHeight } from './simulation.js';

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
  const environment = { targets: [], threats: [] };
  let startOnGround = new URLSearchParams(location.search).get('start') === 'ground';
  let boids = createBoids(settings.count, settings.seed, startOnGround);
  let paused = false;
  let followed = null;
  let followYaw = 0;
  let followTransition = false;
  let followTransitionTime = 0;
  const followPosition = new THREE.Vector3();
  const followStatus = document.querySelector('#follow-status');
  const followFlockButton = document.querySelector('#follow-flock');
  const setFollow = (selection) => {
    followed = selection;
    controls.minDistance = selection ? (selection.type === 'bird' ? 6 : 12) : 35;
    if (selection) {
      const { x, z } = selection.entity.velocity;
      followYaw = Math.hypot(x, z) > 0.0001
        ? Math.atan2(x, z)
        : selection.type === 'bird' ? selection.entity.id * 2.399963 : 0;
    }
    followTransition = Boolean(selection);
    followTransitionTime = 0;
    followStatus.textContent = selection ? `Following ${selection.label}` : 'Following flock';
    followFlockButton.disabled = !selection;
  };
  followFlockButton.addEventListener('click', () => setFollow(null));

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
  controls.maxDistance = 350;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();
  controls.addEventListener('start', () => { followTransition = false; });

  scene.add(new THREE.HemisphereLight('#f5f8ee', '#6b8465', 0.65));
  const sunlight = new THREE.DirectionalLight('#fff1d2', 3);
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

  const targetGeometry = new THREE.SphereGeometry(2.5, 10, 8);
  // A larger, swept-wing silhouette distinguishes the predator from the flock.
  const threatGeometry = new THREE.BufferGeometry();
  threatGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0.3, 3.2,  -0.55, 0, -2.2,  0, 0.8, 0,
    0, 0.3, 3.2,  0, 0.8, 0,  0.55, 0, -2.2,
    -0.55, 0, -2.2,  -1.5, 0, -3.4,  1.5, 0, -3.4,
    -0.3, 0.1, 1,  -6.5, 0.4, -1.5,  -3.7, 0.15, -2,
    -0.3, 0.1, 1,  -3.7, 0.15, -2,  -0.55, 0, -2.2,
    0.3, 0.1, 1,  3.7, 0.15, -2,  6.5, 0.4, -1.5,
    0.3, 0.1, 1,  0.55, 0, -2.2,  3.7, 0.15, -2,
  ], 3));
  threatGeometry.computeVertexNormals();
  const targetMaterial = new THREE.MeshBasicMaterial({ color: '#f2c450' });
  const threatMaterial = new THREE.MeshStandardMaterial({ color: '#704332', roughness: 1, side: THREE.DoubleSide });
  let foodCapacity = 16;
  const createFoodMesh = () => {
    const mesh = new THREE.InstancedMesh(targetGeometry, targetMaterial, foodCapacity);
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  };
  let foodMesh = createFoodMesh();
  const foodTransform = new THREE.Object3D();
  foodTransform.scale.y = 0.35;
  const updateFoodMesh = () => {
    if (environment.targets.length > foodCapacity) {
      while (environment.targets.length > foodCapacity) foodCapacity *= 2;
      scene.remove(foodMesh);
      foodMesh.dispose();
      foodMesh = createFoodMesh();
    }
    environment.targets.forEach((target, i) => {
      const { x, y, z } = target.position;
      foodTransform.position.set(x, y + 0.875, z);
      foodTransform.updateMatrix();
      foodMesh.setMatrixAt(i, foodTransform.matrix);
    });
    foodMesh.count = environment.targets.length;
    foodMesh.instanceMatrix.needsUpdate = true;
  };
  const threatMeshes = new Map();
  const previousThreatPositions = new Map();
  const markerEntries = new Map();
  const placeTargetButton = document.querySelector('#place-target');
  const placeThreatButton = document.querySelector('#place-threat');
  const clearMarkersButton = document.querySelector('#clear-markers');
  const markerCount = document.querySelector('#marker-count');
  const placeStatus = document.querySelector('#place-status');
  const markerSelect = document.querySelector('#marker-select');
  const markerHeight = document.querySelector('#marker-height');
  const markerHeightValue = document.querySelector('#marker-height-value');
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const groundMeshes = groundTiles.map((tile) => tile.mesh);
  let placeMode = null;
  let pointerStart = null;
  let foodPointer = null;
  let lastFoodDrop = 0;

  const setPlaceMode = (mode) => {
    if (foodPointer && renderer.domElement.hasPointerCapture(foodPointer.id)) {
      renderer.domElement.releasePointerCapture(foodPointer.id);
    }
    placeMode = mode;
    pointerStart = null;
    foodPointer = null;
    controls.enabled = mode !== 'target';
    placeTargetButton.setAttribute('aria-pressed', String(mode === 'target'));
    placeThreatButton.setAttribute('aria-pressed', String(mode === 'threat'));
    renderer.domElement.classList.toggle('placing', mode !== null);
    placeStatus.textContent = mode === 'target'
      ? 'Hold and move on the ground to scatter food. Click Place food again to stop.'
      : mode === 'threat' ? 'Click the ground to place a threat.' : 'Choose food or a threat, then click the ground.';
  };
  const togglePlaceMode = (mode) => {
    const nextMode = placeMode === mode ? null : mode;
    if (nextMode) markerSelect.value = '';
    setPlaceMode(nextMode);
  };
  placeTargetButton.addEventListener('click', () => togglePlaceMode('target'));
  placeThreatButton.addEventListener('click', () => togglePlaceMode('threat'));
  markerSelect.addEventListener('change', () => {
    setPlaceMode(null);
    const selected = markerEntries.get(markerSelect.value);
    if (!selected) return;
    const { entity } = selected;
    const height = entity.position.y - terrainHeight(entity.position.x, entity.position.z);
    markerHeight.value = Math.round(height);
    markerHeightValue.textContent = markerHeight.value;
  });
  markerHeight.addEventListener('input', () => {
    markerHeightValue.textContent = markerHeight.value;
    const selected = markerEntries.get(markerSelect.value);
    if (!selected) return;
    const { entity, mesh } = selected;
    const height = Number(markerHeight.value);
    entity.position.y = terrainHeight(entity.position.x, entity.position.z) + height;
    entity.height = height;
    previousThreatPositions.get(entity).y = entity.position.y;
    mesh.position.y = entity.position.y;
  });
  const updateMarkerCount = () => {
    const targets = environment.targets.length;
    const threats = environment.threats.length;
    markerCount.textContent = `${targets} food · ${threats} ${threats === 1 ? 'threat' : 'threats'}`;
    clearMarkersButton.disabled = targets + threats === 0;
  };
  clearMarkersButton.addEventListener('click', () => {
    if (followed?.type === 'threat') setFollow(null);
    for (const mesh of threatMeshes.values()) scene.remove(mesh);
    threatMeshes.clear();
    previousThreatPositions.clear();
    markerEntries.clear();
    markerSelect.replaceChildren(new Option('New threat', ''));
    markerSelect.disabled = true;
    environment.targets.length = 0;
    environment.threats.length = 0;
    updateFoodMesh();
    setPlaceMode(null);
    updateMarkerCount();
  });
  const placeAt = (clientX, clientY, mode) => {
    const bounds = renderer.domElement.getBoundingClientRect();
    if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) return;
    pointer.set((clientX - bounds.left) / bounds.width * 2 - 1, 1 - (clientY - bounds.top) / bounds.height * 2);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(groundMeshes)[0];
    if (!hit) {
      placeStatus.textContent = 'No ground there. Try clicking the landscape.';
      return;
    }
    const angle = Math.random() * Math.PI * 2;
    const radius = mode === 'target' ? Math.sqrt(Math.random()) * 8 : 0;
    const x = hit.point.x + Math.cos(angle) * radius;
    const z = hit.point.z + Math.sin(angle) * radius;
    if (mode === 'target' && Math.hypot(x, z) > FLIGHT_RADIUS - 5) {
      placeStatus.textContent = 'Food must be within the flock’s flight area.';
      return;
    }
    const position = { x, y: terrainHeight(x, z) + (mode === 'threat' ? Number(markerHeight.value) : 0), z };
    let entity, mesh, number;
    if (mode === 'target') {
      entity = createTarget(position);
      environment.targets.push(entity);
      updateFoodMesh();
      placeStatus.textContent = 'Hold and move on the ground to scatter food. Click Place food again to stop.';
    } else {
      entity = createThreat(position);
      mesh = new THREE.Mesh(threatGeometry, threatMaterial);
      environment.threats.push(entity);
      threatMeshes.set(entity, mesh);
      previousThreatPositions.set(entity, { ...position });
      number = environment.threats.length;
      mesh.position.set(position.x, position.y, position.z);
      mesh.castShadow = true;
      scene.add(mesh);
      const id = `threat-${number}`;
      markerEntries.set(id, { entity, mesh });
      markerSelect.add(new Option(`Threat ${number}`, id));
      markerSelect.disabled = false;
      markerSelect.value = id;
      setPlaceMode(null);
    }
    updateMarkerCount();
  };
  renderer.domElement.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (placeMode === 'target') {
      foodPointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
      renderer.domElement.setPointerCapture(event.pointerId);
      placeAt(foodPointer.x, foodPointer.y, 'target');
      lastFoodDrop = performance.now();
    } else {
      pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
    }
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (foodPointer && event.pointerId === foodPointer.id) {
      foodPointer.x = event.clientX;
      foodPointer.y = event.clientY;
    }
  });
  renderer.domElement.addEventListener('pointercancel', () => { pointerStart = null; foodPointer = null; });
  renderer.domElement.addEventListener('lostpointercapture', () => { foodPointer = null; });
  renderer.domElement.addEventListener('pointerup', (event) => {
    if (foodPointer && event.pointerId === foodPointer.id) {
      foodPointer = null;
      return;
    }
    if (!pointerStart || pointerStart.id !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
    pointerStart = null;
    if (moved > 5) return;
    if (placeMode === 'threat') placeAt(event.clientX, event.clientY, 'threat');
    else if (!placeMode) selectFollowAt(event.clientX, event.clientY);
  });

  // Low-poly bird pointing along +Z.
  const birdGeometry = new THREE.BufferGeometry();
  birdGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 1.2,  -0.25, 0, -0.55,  0, 0.3, 0,
    0, 0, 1.2,  0, 0.3, 0,  0.25, 0, -0.55,
    0, 0.3, 0,  -0.25, 0, -0.55,  0, 0, -1.1,
    0, 0.3, 0,  0, 0, -1.1,  0.25, 0, -0.55,
    -0.15, 0.05, 0.35,  -2, 0.3, -0.4,  -1.25, 0.2, -0.6,
    -0.15, 0.05, 0.35,  -1.25, 0.2, -0.6,  -0.25, 0, -0.55,
    0.15, 0.05, 0.35,  1.25, 0.2, -0.6,  2, 0.3, -0.4,
    0.15, 0.05, 0.35,  0.25, 0, -0.55,  1.25, 0.2, -0.6,
    -0.25, 0, -0.55,  -0.55, 0, -1.05,  0.55, 0, -1.05,
  ], 3));
  birdGeometry.computeVertexNormals();
  const positions = birdGeometry.attributes.position;
  const wingWeights = new Float32Array(positions.count);
  for (let i = 12; i < 24; i++) {
    wingWeights[i] = Math.max(0, (Math.abs(positions.getX(i)) - 0.25) / 1.75);
  }
  birdGeometry.setAttribute('wingWeight', new THREE.BufferAttribute(wingWeights, 1));
  const phases = new Float32Array(MAX_BOIDS);
  for (let i = 0; i < phases.length; i++) phases[i] = i * 2.399963;
  birdGeometry.setAttribute('wingPhase', new THREE.InstancedBufferAttribute(phases, 1));
  const flying = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BOIDS), 1);
  flying.setUsage(THREE.DynamicDrawUsage);
  birdGeometry.setAttribute('wingFlying', flying);

  const wingTime = { value: 0 };
  const animateWings = (shader) => {
    shader.uniforms.wingTime = wingTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float wingWeight;
        attribute float wingPhase;
        attribute float wingFlying;
        uniform float wingTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float tuckedX = sign(transformed.x) * (0.25 + (abs(transformed.x) - 0.25) * 0.18);
        transformed.x = mix(transformed.x, tuckedX, (1.0 - wingFlying) * step(0.001, wingWeight));
        transformed.y += wingWeight * wingFlying * (0.275 + 0.325 * sin(wingTime * 6.0 + wingPhase));`);
  };
  const birdMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide });
  birdMaterial.onBeforeCompile = animateWings;
  const birds = new THREE.InstancedMesh(
    birdGeometry,
    birdMaterial,
    MAX_BOIDS,
  );
  birds.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  birds.customDepthMaterial.onBeforeCompile = animateWings;
  birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birds.frustumCulled = false;
  birds.castShadow = true;
  scene.add(birds);

  const pickPosition = new THREE.Vector3();
  const selectFollowAt = (clientX, clientY) => {
    const bounds = renderer.domElement.getBoundingClientRect();
    camera.updateMatrixWorld();
    pointer.set((clientX - bounds.left) / bounds.width * 2 - 1, 1 - (clientY - bounds.top) / bounds.height * 2);
    raycaster.setFromCamera(pointer, camera);
    if (birds.count) birds.computeBoundingSphere();
    const hit = raycaster.intersectObjects([...threatMeshes.values(), ...(birds.count ? [birds] : [])])[0];
    if (hit?.object === birds && hit.instanceId !== undefined) {
      const boid = boids[hit.instanceId];
      const offset = hit.instanceId * 16;
      const matrices = birds.instanceMatrix.array;
      followPosition.set(matrices[offset + 12], matrices[offset + 13], matrices[offset + 14]);
      setFollow({ type: 'bird', entity: boid, label: `bird ${boid.id + 1}` });
      return;
    }
    if (hit) {
      for (const [id, entry] of markerEntries) {
        if (entry.mesh !== hit.object) continue;
        followPosition.copy(entry.mesh.position);
        setFollow({ type: 'threat', entity: entry.entity, label: `eagle ${id.slice('threat-'.length)}` });
        return;
      }
    }

    let closest = 16 * 16;
    let closestDepth = Infinity;
    let selection = null;
    const consider = (x, y, z, candidate) => {
      pickPosition.set(x, y, z).project(camera);
      if (pickPosition.z < -1 || pickPosition.z > 1) return;
      const dx = bounds.left + (pickPosition.x + 1) * bounds.width / 2 - clientX;
      const dy = bounds.top + (1 - pickPosition.y) * bounds.height / 2 - clientY;
      const distance = dx * dx + dy * dy;
      if (distance < closest || (distance === closest && pickPosition.z < closestDepth)) {
        closest = distance;
        closestDepth = pickPosition.z;
        selection = candidate;
        followPosition.set(x, y, z);
      }
    };
    const matrices = birds.instanceMatrix.array;
    boids.forEach((boid, i) => {
      const offset = i * 16;
      consider(matrices[offset + 12], matrices[offset + 13], matrices[offset + 14],
        { type: 'bird', entity: boid, label: `bird ${boid.id + 1}` });
    });
    for (const [id, entry] of markerEntries) {
      const { entity, mesh } = entry;
      consider(mesh.position.x, mesh.position.y, mesh.position.z,
        { type: 'threat', entity, label: `eagle ${id.slice('threat-'.length)}` });
    }
    if (selection) setFollow(selection);
  };

  const transform = new THREE.Object3D();
  const center = new THREE.Vector3();
  const shift = new THREE.Vector3();
  const cameraOffset = new THREE.Vector3();
  const chaseOffset = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const sunlightOffset = new THREE.Vector3(-260, 180, 120);
  const sunlightDistance = sunlightOffset.length();
  let shadowExtent = 380;
  const updateSunlight = () => {
    let requiredExtent = 380;
    for (const target of environment.targets) {
      const position = target.position;
      const distance = Math.hypot(position.x - center.x, position.z - center.z);
      requiredExtent = Math.max(requiredExtent, Math.ceil((distance + 150) / 100) * 100);
    }
    for (const threat of environment.threats) {
      const position = threat.position;
      const height = Math.max(0, position.y - terrainHeight(position.x, position.z));
      const distance = Math.hypot(position.x - center.x, position.z - center.z);
      requiredExtent = Math.max(requiredExtent, Math.ceil((distance + 2 * height + 150) / 100) * 100);
    }
    if (requiredExtent !== shadowExtent) {
      shadowExtent = requiredExtent;
      const shadowCamera = sunlight.shadow.camera;
      shadowCamera.left = shadowCamera.bottom = -shadowExtent;
      shadowCamera.right = shadowCamera.top = shadowExtent;
      const distance = shadowExtent === 380 ? sunlightDistance : shadowExtent * 2 + 200;
      shadowCamera.far = shadowExtent === 380 ? 1000 : distance * 2 + 400;
      shadowCamera.updateProjectionMatrix();
    }
    const distance = shadowExtent === 380 ? sunlightDistance : shadowExtent * 2 + 200;
    sunlight.target.position.copy(center);
    sunlight.position.copy(center).addScaledVector(sunlightOffset, distance / sunlightDistance);
  };
  const groundCount = document.querySelector('#ground-count');
  const population = document.querySelector('#population');
  const takeoffButton = document.querySelector('#takeoff');
  const startModeButton = document.querySelector('#start-mode');
  const previousPositions = new Float64Array(MAX_BOIDS * 3);
  const previousVelocities = new Float64Array(MAX_BOIDS * 3);
  let displayAlpha = 1;
  let displayedPopulation = -1;
  const rememberBird = (boid) => {
    const offset = boid.id * 3;
    previousPositions[offset] = boid.position.x;
    previousPositions[offset + 1] = boid.position.y;
    previousPositions[offset + 2] = boid.position.z;
    previousVelocities[offset] = boid.velocity.x;
    previousVelocities[offset + 1] = boid.velocity.y;
    previousVelocities[offset + 2] = boid.velocity.z;
  };
  const rememberBirds = () => boids.forEach(rememberBird);
  rememberBirds();
  const updateBirds = () => {
    if (followed?.type === 'bird' && !boids.includes(followed.entity)) setFollow(null);
    if (boids.length) center.set(0, 0, 0);
    let grounded = 0;
    let flightStateChanged = false;
    boids.forEach((boid, i) => {
      const { position: p, velocity: v } = boid;
      const offset = boid.id * 3;
      transform.position.set(
        previousPositions[offset] + (p.x - previousPositions[offset]) * displayAlpha,
        previousPositions[offset + 1] + (p.y - previousPositions[offset + 1]) * displayAlpha,
        previousPositions[offset + 2] + (p.z - previousPositions[offset + 2]) * displayAlpha,
      );
      let vx = previousVelocities[offset] + (v.x - previousVelocities[offset]) * displayAlpha;
      let vy = previousVelocities[offset + 1] + (v.y - previousVelocities[offset + 1]) * displayAlpha;
      let vz = previousVelocities[offset + 2] + (v.z - previousVelocities[offset + 2]) * displayAlpha;
      if (Math.hypot(vx, vy, vz) < 0.0001) {
        vx = v.x; vy = v.y; vz = v.z;
      }
      const yaw = boid.grounded ? boid.id * 2.399963 : Math.atan2(vx, vz);
      const pitch = boid.grounded ? 0 : -Math.atan2(vy, Math.hypot(vx, vz));
      transform.rotation.set(pitch, yaw, 0, 'YXZ');
      transform.updateMatrix();
      birds.setMatrixAt(i, transform.matrix);
      center.add(transform.position);
      if (followed?.type === 'bird' && followed.entity === boid) followPosition.copy(transform.position);
      const isFlying = boid.grounded ? 0 : 1;
      if (flying.getX(i) !== isFlying) {
        flying.setX(i, isFlying);
        flightStateChanged = true;
      }
      if (boid.grounded) grounded++;
    });
    birds.instanceMatrix.needsUpdate = true;
    birds.count = boids.length;
    if (flightStateChanged) flying.needsUpdate = true;
    if (boids.length) center.multiplyScalar(1 / boids.length);
    if (displayedPopulation !== boids.length) {
      population.innerHTML = `${boids.length.toLocaleString()} <span>birds</span>`;
      displayedPopulation = boids.length;
    }
    groundCount.textContent = `${grounded.toLocaleString()} on ground`;
    takeoffButton.disabled = paused || grounded === 0;
  };

  const populationInput = document.querySelector('#population-input');
  populationInput.value = settings.count;
  document.querySelector('#population-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const count = Number(populationInput.value);
    const added = resizeBoids(boids, count, settings.seed, startOnGround);
    added.forEach(rememberBird);
    settings.count = count;
    const url = new URL(location.href);
    url.searchParams.set('count', count);
    history.replaceState(null, '', url);
    updateBirds();
  });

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
    if (followed?.type === 'bird') setFollow(null);
    boids = createBoids(settings.count, settings.seed, startOnGround);
    accumulator = 0;
    wingTime.value = 0;
    rememberBirds();
    displayAlpha = 1;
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
    const elapsed = Math.max(0, Math.min((now - previous) / 1000, 0.1));
    previous = now;
    if (foodPointer && now - lastFoodDrop >= 250) {
      placeAt(foodPointer.x, foodPointer.y, 'target');
      lastFoodDrop = now;
    }
    if (!paused) {
      wingTime.value += elapsed;
      accumulator += elapsed;
      while (accumulator >= fixedStep) {
        const start = performance.now();
        rememberBirds();
        for (const threat of environment.threats) Object.assign(previousThreatPositions.get(threat), threat.position);
        stepBoids(boids, settings, fixedStep, environment);
        if (foodMesh.count !== environment.targets.length) {
          updateFoodMesh();
          updateMarkerCount();
        }
        simulationMs += performance.now() - start;
        steps++;
        accumulator -= fixedStep;
      }
      displayAlpha = accumulator / fixedStep;
      updateBirds();
      for (const [threat, mesh] of threatMeshes) {
        const previousPosition = previousThreatPositions.get(threat);
        mesh.position.set(
          previousPosition.x + (threat.position.x - previousPosition.x) * displayAlpha,
          previousPosition.y + (threat.position.y - previousPosition.y) * displayAlpha,
          previousPosition.z + (threat.position.z - previousPosition.z) * displayAlpha,
        );
        const { x, y, z } = threat.velocity;
        mesh.rotation.set(-Math.atan2(y, Math.hypot(x, z)), Math.atan2(x, z), 0, 'YXZ');
      }
    }
    if (followed?.type === 'threat') followPosition.copy(threatMeshes.get(followed.entity).position);
    shift.copy(followed ? followPosition : center).sub(controls.target);
    if (!followed || followTransition) {
      shift.multiplyScalar(1 - Math.exp(-elapsed * (followed ? 8 : 1.5)));
    }
    controls.target.add(shift);
    camera.position.add(shift);
    if (followed) {
      const { x, z } = followed.entity.velocity;
      if (Math.hypot(x, z) > 0.0001) {
        const heading = Math.atan2(x, z);
        const difference = Math.atan2(Math.sin(heading - followYaw), Math.cos(heading - followYaw));
        const turn = difference * (1 - Math.exp(-elapsed * 5));
        followYaw += turn;
        cameraOffset.copy(camera.position).sub(controls.target).applyAxisAngle(up, turn);
      } else {
        cameraOffset.copy(camera.position).sub(controls.target);
      }
      if (followTransition) {
        const distance = followed.type === 'bird' ? 22 : 50;
        chaseOffset.set(0, distance * 0.35, -distance * Math.sqrt(1 - 0.35 ** 2)).applyAxisAngle(up, followYaw);
        cameraOffset.lerp(chaseOffset, 1 - Math.exp(-elapsed * 3));
        followTransitionTime += elapsed;
        if (cameraOffset.distanceToSquared(chaseOffset) < 0.01 || followTransitionTime >= 2.5) followTransition = false;
      }
      camera.position.copy(controls.target).add(cameraOffset);
      camera.position.y = Math.max(camera.position.y, terrainHeight(camera.position.x, camera.position.z) + 2);
    }
    controls.update();
    updateGround();
    updateSunlight();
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
