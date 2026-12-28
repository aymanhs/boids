import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIRD_DEFAULTS, GROUND_CLEARANCE, createBoids, readOptions, startTakeoff, stepBoids, terrainHeight } from './simulation.js';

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
  assert.deepEqual(Object.keys(flock[0]), ['id', 'position', 'velocity', 'minSpeed', 'maxSpeed', 'maxVerticalSpeed', 'maxVerticalRatio', 'grounded', 'takeoffIn']);
});

test('neighbors steer towards one another and movement is independent of array order', () => {
  const flock = [
    { id: 1, position: { x: 0, y: 60, z: 0 }, velocity: { x: 10, y: 0, z: 0 }, ...BIRD_DEFAULTS },
    { id: 2, position: { x: 0, y: 60, z: 10 }, velocity: { x: 10, y: 0, z: 0 }, ...BIRD_DEFAULTS },
  ];
  const reversed = structuredClone(flock).reverse();
  const settings = { speed: 10, cohesion: 2, alignment: 0, separation: 0 };
  stepBoids(flock, settings, 0.1);
  stepBoids(reversed, settings, 0.1);
  assert.ok(flock[0].velocity.z > 0);
  assert.ok(flock[1].velocity.z < 0);
  assert.deepEqual(flock, reversed.reverse());
});

test('low-flying birds steer upward away from the ground', () => {
  const y = terrainHeight(0, 0) + 10;
  const boids = [{ id: 1, position: { x: 0, y, z: 0 }, velocity: { x: 10, y: 0, z: 0 }, ...BIRD_DEFAULTS }];
  stepBoids(boids, { speed: 10, separation: 1, alignment: 1, cohesion: 1 }, 0.1);
  assert.ok(boids[0].velocity.y > 0);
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
