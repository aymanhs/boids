import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBoids, readOptions, stepBoids, terrainHeight } from './simulation.js';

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
  assert.deepEqual(Object.keys(flock[0]), ['id', 'position', 'velocity']);
});

test('neighbors steer towards one another and movement is independent of array order', () => {
  const flock = [
    { id: 1, position: { x: 0, y: 60, z: 0 }, velocity: { x: 10, y: 0, z: 0 } },
    { id: 2, position: { x: 0, y: 60, z: 10 }, velocity: { x: 10, y: 0, z: 0 } },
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
  const boids = [{ id: 1, position: { x: 0, y, z: 0 }, velocity: { x: 10, y: 0, z: 0 } }];
  stepBoids(boids, { speed: 10, separation: 1, alignment: 1, cohesion: 1 }, 0.1);
  assert.ok(boids[0].velocity.y > 0);
});
