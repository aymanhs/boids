import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIRD_DEFAULTS, FLIGHT_RADIUS, GROUND_CLEARANCE, MAX_BOIDS, createBoids, createTarget, createThreat, readOptions, resizeBoids, startTakeoff, stepBoids, terrainHeight } from './simulation.js';

const neutralTraits = { speed: 1, separation: 1, alignment: 1, cohesion: 1 };

test('URL options use defaults and clamp invalid or out-of-range values', () => {
  assert.deepEqual(readOptions('?count=0&speed=100&alignment=bad&seed=2.8'), {
    count: 1, seed: 3, separation: 1.5, alignment: 1, cohesion: 0.9, speed: 30,
  });
  assert.equal(readOptions('?count=&cohesion=-3').count, 1000);
  assert.equal(readOptions('?cohesion=-3').cohesion, 0);
});

test('the same seed creates the same readable boid objects', () => {
  const flock = createBoids(2, 42);
  assert.deepEqual(flock, createBoids(2, 42));
  assert.notDeepEqual(flock, createBoids(2, 43));
  assert.deepEqual(Object.keys(flock[0]), ['id', 'position', 'velocity', 'minSpeed', 'maxSpeed', 'maxVerticalSpeed', 'maxVerticalRatio', 'traits', 'grounded', 'takeoffIn', 'eating']);
  assert.notDeepEqual(flock[0].traits, flock[1].traits);
  for (const bird of flock) {
    for (const value of Object.values(bird.traits)) assert.ok(value >= 0.85 && value <= 1.15);
  }
});

test('resizing preserves surviving birds and reuses IDs left by catches', () => {
  const birds = createBoids(5, 42);
  birds[0].position.x = 123;
  birds.splice(1, 1);
  const survivors = [...birds];
  const added = resizeBoids(birds, 6, 42);
  assert.deepEqual(birds.slice(0, 4), survivors);
  survivors.forEach((bird, index) => assert.strictEqual(birds[index], bird));
  assert.equal(birds[0].position.x, 123);
  assert.deepEqual(added.map((bird) => bird.id), [1, 5]);
  assert.deepEqual(added, [createBoids(6, 42)[1], createBoids(6, 42)[5]]);
  assert.equal(new Set(birds.map((bird) => bird.id)).size, birds.length);

  assert.deepEqual(resizeBoids(birds, 2, 42), []);
  assert.deepEqual(birds, survivors.slice(0, 2));
  assert.strictEqual(birds[0], survivors[0]);
});

test('added birds use the selected ground start mode and population bounds', () => {
  const birds = createBoids(1, 7);
  const added = resizeBoids(birds, 3, 7, true);
  assert.deepEqual(added, createBoids(3, 7, true).slice(1));
  assert.ok(added.every((bird) => bird.grounded));
  for (const invalid of [0, MAX_BOIDS + 1, 1.5, NaN]) {
    assert.throws(() => resizeBoids(birds, invalid, 7), RangeError);
  }
  assert.equal(birds.length, 3);
  resizeBoids(birds, MAX_BOIDS, 7);
  assert.equal(new Set(birds.map((bird) => bird.id)).size, MAX_BOIDS);
  assert.ok(birds.every((bird) => bird.id >= 0 && bird.id < MAX_BOIDS));
});

test('neighbors steer towards one another and movement is independent of array order', () => {
  const flock = [
    { id: 1, position: { x: 0, y: 60, z: 0 }, velocity: { x: 10, y: 0, z: 0 }, ...BIRD_DEFAULTS, traits: { ...neutralTraits } },
    { id: 2, position: { x: 0, y: 60, z: 10 }, velocity: { x: 10, y: 0, z: 0 }, ...BIRD_DEFAULTS, traits: { ...neutralTraits } },
  ];
  const reversed = structuredClone(flock).reverse();
  const settings = { speed: 10, cohesion: 2, alignment: 0, separation: 0 };
  stepBoids(flock, settings, 0.1);
  stepBoids(reversed, settings, 0.1);
  assert.ok(flock[0].velocity.z > 0);
  assert.ok(flock[1].velocity.z < 0);
  assert.deepEqual(flock, reversed.reverse());
});

test('aggregated neighbor cells match direct flocking forces, including overlaps and radius boundaries', () => {
  const birds = createBoids(6, 42);
  const positions = [
    { x: 9, y: 99, z: 9 }, { x: 10, y: 99, z: 9 }, { x: 12, y: 99, z: 9 },
    { x: 26.9, y: 99, z: 9 }, { x: 27, y: 99, z: 9 }, { x: 9.001, y: 99, z: 9 },
  ];
  birds.forEach((bird, i) => {
    bird.position = positions[i];
    bird.velocity = { x: i * 0.25, y: 0, z: 10 };
    bird.traits = { ...neutralTraits };
  });
  const settings = { speed: 10, separation: 1, alignment: 0.6, cohesion: 0.3 };
  const p = birds[0].position, v = birds[0].velocity;
  const force = { x: 0, y: 0, z: 0 };
  let count = 0, separationX = 0, velocityX = 0, offsetX = 0;
  for (const other of birds.slice(1)) {
    const dx = other.position.x - p.x;
    const distance = Math.abs(dx);
    if (distance >= 18 || distance < 0.01) continue;
    count++;
    velocityX += other.velocity.x;
    offsetX += dx;
    if (distance < 7) separationX -= dx * (1 - distance / 7) / distance;
  }
  force.x = separationX * settings.separation
    + (velocityX / count - v.x) * settings.alignment * 0.45
    + offsetX / count * settings.cohesion * 0.12;
  const dt = 1 / 30;
  const rawX = v.x + force.x * dt;
  const rawSpeed = Math.hypot(rawX, v.z);
  const speed = rawSpeed + (settings.speed - rawSpeed) * (1 - Math.exp(-dt));
  const expectedX = rawX / rawSpeed * speed;
  stepBoids(birds, settings, dt);
  assert.ok(Math.abs(birds[0].velocity.x - expectedX) < 1e-10);
});

test('low-flying birds steer upward away from the ground', () => {
  const y = terrainHeight(0, 0) + 10;
  const boids = [{ id: 1, position: { x: 0, y, z: 0 }, velocity: { x: 10, y: 0, z: 0 }, ...BIRD_DEFAULTS, traits: { ...neutralTraits } }];
  stepBoids(boids, { speed: 10, separation: 1, alignment: 1, cohesion: 1 }, 0.1);
  assert.ok(boids[0].velocity.y > 0);
});

test('individual traits change preferred speed and flocking response', () => {
  const [bird] = createBoids(1, 42);
  bird.position = { x: 0, y: 70, z: 0 };
  bird.velocity = { x: 10, y: 0, z: 0 };
  const slower = structuredClone(bird);
  const faster = structuredClone(bird);
  slower.traits.speed = 0.85;
  faster.traits.speed = 1.15;
  const settings = { speed: 15, separation: 0, alignment: 0, cohesion: 0 };
  stepBoids([slower], settings, 0.1);
  stepBoids([faster], settings, 0.1);
  assert.ok(faster.velocity.x > slower.velocity.x);

  const neighbor = structuredClone(bird);
  neighbor.id = 2;
  neighbor.position.z = 10;
  const weak = structuredClone([bird, neighbor]);
  const strong = structuredClone([bird, neighbor]);
  weak[0].traits.cohesion = 0.85;
  strong[0].traits.cohesion = 1.15;
  settings.cohesion = 1;
  stepBoids(weak, settings, 0.1);
  stepBoids(strong, settings, 0.1);
  assert.ok(strong[0].velocity.z > weak[0].velocity.z);
});

test('targets attract and threats repel only within their influence radius', () => {
  const [bird] = createBoids(1, 42);
  bird.position = { x: 0, y: 70, z: 0 };
  bird.velocity = { x: 0, y: 0, z: 10 };
  bird.traits = { ...neutralTraits };
  const attracted = structuredClone(bird);
  const repelled = structuredClone(bird);
  const unaffected = structuredClone(bird);
  const target = createTarget({ x: 30, y: 70, z: 0 });
  const threat = createThreat({ x: 30, y: 70, z: 0 });
  threat.speed = 0;
  threat.velocity = { x: 0, y: 0, z: 0 };
  const farTarget = createTarget({ x: 1000, y: 70, z: 0 });
  const farThreat = createThreat({ x: 1000, y: 70, z: 0 });
  farThreat.speed = 0;
  farThreat.velocity = { x: 0, y: 0, z: 0 };
  const settings = { speed: 10, separation: 0, alignment: 0, cohesion: 0 };
  stepBoids([attracted], settings, 0.1, { targets: [target], threats: [] });
  stepBoids([repelled], settings, 0.1, { targets: [], threats: [threat] });
  stepBoids([unaffected], settings, 0.1, { targets: [farTarget], threats: [farThreat] });
  assert.ok(attracted.velocity.x > 0);
  assert.ok(repelled.velocity.x < 0);
  assert.equal(unaffected.velocity.x, 0);
});

test('a bird at the center of a threat still steers away', () => {
  const [bird] = createBoids(1, 42);
  bird.position = { x: 0, y: 70, z: 0 };
  bird.velocity = { x: 0, y: 0, z: 10 };
  const threat = createThreat({ ...bird.position });
  threat.speed = 0;
  threat.velocity = { x: 0, y: 0, z: 0 };
  threat.catchRadius = 0;
  stepBoids([bird], readOptions(), 0.1, { targets: [], threats: [threat] });
  assert.ok(bird.velocity.x > 0);
});

test('predators pursue birds and can prompt grounded birds to take off', () => {
  const [bird] = createBoids(1, 42, true);
  const threat = createThreat({ x: bird.position.x - 30, y: bird.position.y + 10, z: bird.position.z });
  threat.catchRadius = 0;
  const start = { ...threat.position };
  const environment = { targets: [], threats: [threat] };
  for (let i = 0; i < 40; i++) stepBoids([bird], readOptions(), 1 / 30, environment);
  assert.notDeepEqual(threat.position, start);
  assert.ok(threat.position.x > start.x);
  assert.equal(bird.grounded, false);
});

test('predators catch birds along their path, wait between catches, and cruise without prey', () => {
  const birds = createBoids(2, 42);
  for (const [i, bird] of birds.entries()) {
    bird.position = { x: 5 + i * 0.1, y: 100, z: 0 };
    bird.velocity = { x: 5, y: 0, z: 0 };
  }
  const threat = createThreat({ x: 0, y: 100, z: 0 });
  threat.speed = 100;
  threat.velocity = { x: 100, y: 0, z: 0 };
  threat.maxAcceleration = 0;
  threat.catchRadius = 1;
  const environment = { targets: [], threats: [threat] };
  stepBoids(birds, readOptions(), 0.1, environment);
  assert.equal(birds.length, 1);
  assert.equal(threat.catchCooldown, threat.catchInterval);
  threat.position = { ...birds[0].position };
  stepBoids(birds, readOptions(), 0.1, environment);
  assert.equal(birds.length, 1);
  threat.catchCooldown = 0;
  threat.position = { ...birds[0].position };
  stepBoids(birds, readOptions(), 0.1, environment);
  assert.equal(birds.length, 0);
  const previous = { ...threat.position };
  stepBoids(birds, readOptions(), 0.1, environment);
  assert.notDeepEqual(threat.position, previous);
  assert.ok(threat.position.y >= terrainHeight(threat.position.x, threat.position.z) + GROUND_CLEARANCE);
});

test('multiple predators cannot catch the same bird twice', () => {
  const birds = createBoids(1, 42);
  birds[0].position = { x: 0, y: 100, z: 0 };
  const threats = [createThreat(birds[0].position), createThreat(birds[0].position)];
  stepBoids(birds, readOptions(), 1 / 30, { targets: [], threats });
  assert.equal(birds.length, 0);
  assert.equal(threats.filter((threat) => threat.catchCooldown > 0).length, 1);
});

test('predator velocity changes stay within the acceleration limit, including near terrain', () => {
  const [bird] = createBoids(1, 42);
  bird.position = { x: -40, y: 80, z: 0 };
  const threat = createThreat({ x: 0, y: terrainHeight(0, 0) + GROUND_CLEARANCE, z: 0 });
  threat.velocity = { x: 0, y: -14, z: 33 };
  threat.catchRadius = 0;
  for (let i = 0; i < 180; i++) {
    const previous = { ...threat.velocity };
    const dt = 1 / 30;
    stepBoids([bird], readOptions(), dt, { targets: [], threats: [threat] });
    const change = Math.hypot(threat.velocity.x - previous.x, threat.velocity.y - previous.y, threat.velocity.z - previous.z);
    assert.ok(change <= threat.maxAcceleration * dt + 1e-9);
    assert.ok(threat.position.y >= terrainHeight(threat.position.x, threat.position.z) + GROUND_CLEARANCE);
  }
});

test('food is on the ground and a flying bird lands, eats, and resumes flight', () => {
  const food = createTarget({ x: 0, y: 500, z: 0 });
  assert.equal(food.position.y, terrainHeight(0, 0));
  const [bird] = createBoids(1, 42);
  bird.position = { x: 0, y: terrainHeight(0, 30) + 30, z: 30 };
  bird.velocity = { x: 0, y: 0, z: 12 };
  const environment = { targets: [food], threats: [] };
  for (let i = 0; i < 1200 && environment.targets.length; i++) {
    stepBoids([bird], readOptions(), 1 / 30, environment);
    assert.ok(bird.position.y >= terrainHeight(bird.position.x, bird.position.z) + GROUND_CLEARANCE - 1e-9);
  }
  assert.equal(environment.targets.length, 0);
  assert.equal(bird.grounded, true);
  assert.equal(bird.eating, true);
  assert.equal(bird.position.y, terrainHeight(bird.position.x, bird.position.z) + GROUND_CLEARANCE);
  for (let i = 0; i < 100; i++) stepBoids([bird], readOptions(), 1 / 30, environment);
  assert.equal(bird.grounded, false);
  assert.equal(bird.eating, false);
});

test('a grounded bird eats only one food item at a time', () => {
  const [bird] = createBoids(1, 42, true);
  const environment = {
    targets: [createTarget(bird.position), createTarget(bird.position)],
    threats: [],
  };
  stepBoids([bird], readOptions(), 1 / 30, environment);
  assert.equal(environment.targets.length, 1);
  for (let i = 0; i < 30; i++) stepBoids([bird], readOptions(), 1 / 30, environment);
  assert.equal(environment.targets.length, 1);
  assert.equal(bird.eating, true);
});

test('a nearby threat interrupts a bird eating on the ground', () => {
  const [bird] = createBoids(1, 42, true);
  const environment = { targets: [createTarget(bird.position)], threats: [] };
  stepBoids([bird], readOptions(), 1 / 30, environment);
  const threat = createThreat({ x: bird.position.x + 30, y: bird.position.y + 10, z: bird.position.z });
  threat.catchRadius = 0;
  environment.threats.push(threat);
  for (let i = 0; i < 10; i++) stepBoids([bird], readOptions(), 1 / 30, environment);
  assert.equal(bird.grounded, false);
  assert.equal(bird.eating, false);
});

test('birds stay inside the fixed flight area without losing their speed limits', () => {
  const [bird] = createBoids(1, 42);
  bird.position = { x: FLIGHT_RADIUS - 0.1, y: 100, z: 0 };
  bird.velocity = { x: 20, y: 0, z: 0 };
  for (let i = 0; i < 300; i++) {
    stepBoids([bird], readOptions(), 1 / 30);
    assert.ok(Math.hypot(bird.position.x, bird.position.z) <= FLIGHT_RADIUS + 1e-9);
    const speed = Math.hypot(bird.velocity.x, bird.velocity.y, bird.velocity.z);
    assert.ok(speed >= bird.minSpeed - 1e-9 && speed <= bird.maxSpeed + 1e-9);
  }
});

test('individual speed limits prevent hovering and cap excessive velocity', () => {
  const boids = createBoids(2, 42);
  boids[0].position = { x: 0, y: 60, z: 0 };
  boids[0].velocity = { x: 0, y: 0, z: 0 };
  boids[0].minSpeed = 8;
  boids[0].maxSpeed = 12;
  boids[1].position = { x: 0, y: 60, z: 50 };
  boids[1].velocity = { x: 100, y: 0, z: 0 };
  boids[1].minSpeed = 3;
  boids[1].maxSpeed = 9;
  stepBoids(boids, { speed: 20, separation: 0, alignment: 0, cohesion: 0 }, 0.1);
  assert.equal(Math.hypot(...Object.values(boids[0].velocity)), 8);
  assert.equal(Math.hypot(...Object.values(boids[1].velocity)), 9);
  assert.ok(boids[0].position.x > 0);
});

test('preferred speed changes velocity gradually within a bird’s limits', () => {
  const [boid] = createBoids(1, 42);
  boid.position = { x: 0, y: 60, z: 0 };
  boid.velocity = { x: 10, y: 0, z: 0 };
  stepBoids([boid], { speed: 20, separation: 0, alignment: 0, cohesion: 0 }, 0.1);
  assert.ok(boid.velocity.x > 10 && boid.velocity.x < 20);
});

test('ground-start birds stay stationary on terrain until takeoff', () => {
  const birds = createBoids(20, 42, true);
  const original = structuredClone(birds);
  for (const bird of birds) {
    assert.equal(bird.position.y, terrainHeight(bird.position.x, bird.position.z) + GROUND_CLEARANCE);
    assert.deepEqual(bird.velocity, { x: 0, y: 0, z: 0 });
  }
  stepBoids(birds, readOptions(), 1 / 30);
  assert.deepEqual(birds, original);
});

test('takeoff spreads from nearby flying birds after a delay, not to distant birds', () => {
  const birds = createBoids(3, 42, true);
  for (const [i, bird] of birds.entries()) {
    bird.position = { x: i === 2 ? 100 : i * 5, y: 10, z: 0 };
  }
  startTakeoff(birds, 17, 1);
  assert.equal(birds.filter((bird) => !bird.grounded).length, 1);
  const nearby = birds.find((bird) => bird.grounded && bird.position.x < 10);
  const distant = birds[2];
  const reversed = structuredClone(birds).reverse();
  for (let i = 0; i < 30; i++) {
    stepBoids(birds, readOptions(), 1 / 30);
    stepBoids(reversed, readOptions(), 1 / 30);
  }
  assert.equal(nearby.grounded, false);
  assert.equal(distant.grounded, true);
  assert.deepEqual(birds, reversed.reverse());
});

test('a few birds can start a takeoff wave through the default flock', () => {
  const birds = createBoids(1000, 42, true);
  startTakeoff(birds, 17);
  assert.equal(birds.filter((bird) => !bird.grounded).length, 3);
  for (let i = 0; i < 90; i++) stepBoids(birds, readOptions(), 1 / 30);
  assert.ok(birds.every((bird) => !bird.grounded));
  assert.ok(birds.every((bird) => {
    const speed = Math.hypot(bird.velocity.x, bird.velocity.y, bird.velocity.z);
    return speed >= bird.minSpeed - 1e-10 && speed <= bird.maxSpeed + 1e-10;
  }));
});

test('climbing and diving are capped without losing minimum forward speed', () => {
  const birds = createBoids(2, 42);
  birds[0].position = { x: 0, y: 90, z: 0 };
  birds[1].position = { x: 0, y: 90, z: 30 };
  birds[0].velocity = { x: 0, y: 50, z: 0 };
  birds[1].velocity = { x: 0, y: -50, z: 0 };
  stepBoids(birds, readOptions(), 1 / 30);
  for (const bird of birds) {
    const speed = Math.hypot(bird.velocity.x, bird.velocity.y, bird.velocity.z);
    assert.ok(Math.abs(bird.velocity.y) <= bird.maxVerticalSpeed + 1e-10);
    assert.ok(Math.abs(bird.velocity.y) <= speed * bird.maxVerticalRatio + 1e-10);
    assert.ok(Math.hypot(bird.velocity.x, bird.velocity.z) > 0);
  }
});

test('ground takeoff stays above the terrain with capped vertical speed', () => {
  const birds = createBoids(1000, 42, true);
  startTakeoff(birds, 17);
  for (let i = 0; i < 150; i++) {
    const previousHeights = birds.map((bird) => bird.position.y);
    stepBoids(birds, readOptions(), 1 / 30);
    for (const [index, bird] of birds.entries()) {
      assert.ok(bird.position.y - terrainHeight(bird.position.x, bird.position.z) >= GROUND_CLEARANCE - 1e-9);
      if (!bird.grounded) {
        const speed = Math.hypot(bird.velocity.x, bird.velocity.y, bird.velocity.z);
        assert.ok(Math.abs(bird.velocity.y) <= bird.maxVerticalSpeed + 1e-10);
        assert.ok(Math.abs(bird.velocity.y) <= speed * bird.maxVerticalRatio + 1e-10);
        assert.ok(Math.abs(bird.position.y - previousHeights[index]) <= bird.maxVerticalSpeed / 30 + 1e-9);
      }
    }
  }
});
