export const DEFAULTS = Object.freeze({
  count: 1000,
  seed: 42,
  separation: 1.5,
  alignment: 1,
  cohesion: 0.9,
  speed: 17,
});

// Defaults for each new bird. Individual birds can have different limits.
export const BIRD_DEFAULTS = Object.freeze({
  minSpeed: 5,
  maxSpeed: 30,
  maxVerticalSpeed: 7,
  maxVerticalRatio: 0.4,
});

export const GROUND_CLEARANCE = 1.15;

export function readOptions(search = '') {
  const params = new URLSearchParams(search);
  const number = (name, min, max, integer = false) => {
    const raw = params.get(name);
    if (raw === null || raw.trim() === '') return DEFAULTS[name];
    const value = Number(raw);
    if (!Number.isFinite(value)) return DEFAULTS[name];
    const clamped = Math.max(min, Math.min(max, value));
    return integer ? Math.round(clamped) : clamped;
  };
  return {
    count: number('count', 1, 2000, true),
    seed: number('seed', 0, 4294967295, true),
    separation: number('separation', 0, 3),
    alignment: number('alignment', 0, 3),
    cohesion: number('cohesion', 0, 3),
    speed: number('speed', 5, 30),
  };
}

export function terrainHeight(x, z) {
  return 9 * Math.sin(x * 0.017 + z * 0.008)
    + 22 * Math.sin(x * 0.007 - z * 0.009)
    + 12 * Math.cos(z * 0.015 + 0.7)
    + 2.5 * Math.sin(x * 0.03) * Math.cos(z * 0.025);
}

function randomGenerator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createBoids(count, seed, startOnGround = false) {
  const random = randomGenerator(seed);
  return Array.from({ length: count }, (_, id) => {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * 50;
    const boid = {
      id,
      position: { x: Math.cos(angle) * radius, y: 48 + random() * 35, z: Math.sin(angle) * radius },
      velocity: { x: 10 + random() * 4, y: (random() - 0.5) * 2, z: 5 + random() * 4 },
      minSpeed: BIRD_DEFAULTS.minSpeed,
      maxSpeed: BIRD_DEFAULTS.maxSpeed,
      maxVerticalSpeed: BIRD_DEFAULTS.maxVerticalSpeed,
      maxVerticalRatio: BIRD_DEFAULTS.maxVerticalRatio,
      grounded: startOnGround,
      takeoffIn: null,
    };
    if (startOnGround) {
      boid.position.y = terrainHeight(boid.position.x, boid.position.z) + GROUND_CLEARANCE;
      boid.velocity = { x: 0, y: 0, z: 0 };
    } else {
      boid.velocity = nextVelocity(boid, { x: 0, y: 0, z: 0 }, DEFAULTS.speed, 0);
    }
    return boid;
  });
}

const CELL = 18;
const NEIGHBOR_RADIUS_SQ = CELL * CELL;
const SEPARATION_RADIUS_SQ = 7 * 7;
const key = (x, y, z) => `${x},${y},${z}`;

function findNeighbors(boid, grid) {
  const p = boid.position;
  const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL);
  const nearby = {
    count: 0,
    separation: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    offset: { x: 0, y: 0, z: 0 },
  };
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let z = cz - 1; z <= cz + 1; z++) {
        const cell = grid.get(key(x, y, z));
        if (!cell) continue;
        for (const other of cell) {
          if (other === boid) continue;
          const dx = other.position.x - p.x, dy = other.position.y - p.y, dz = other.position.z - p.z;
          const distanceSq = dx * dx + dy * dy + dz * dz;
          if (distanceSq >= NEIGHBOR_RADIUS_SQ || distanceSq < 0.0001) continue;
          nearby.count++;
          nearby.velocity.x += other.velocity.x; nearby.velocity.y += other.velocity.y; nearby.velocity.z += other.velocity.z;
          nearby.offset.x += dx; nearby.offset.y += dy; nearby.offset.z += dz;
          if (distanceSq < SEPARATION_RADIUS_SQ) {
            const strength = (1 - Math.sqrt(distanceSq) / 7) / Math.sqrt(distanceSq);
            nearby.separation.x -= dx * strength; nearby.separation.y -= dy * strength; nearby.separation.z -= dz * strength;
          }
        }
      }
    }
  }
  return nearby;
}

function takeoffVelocity(boid, targetSpeed) {
  const speed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, targetSpeed));
  return limitFlightVelocity(boid, { x: 10, y: 12, z: 5 }, speed);
}

function limitFlightVelocity(boid, velocity, speed) {
  const magnitude = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (magnitude < 0.0001) return { x: speed, y: 0, z: 0 };
  const verticalLimit = Math.min(boid.maxVerticalSpeed, speed * boid.maxVerticalRatio);
  const y = Math.max(-verticalLimit, Math.min(verticalLimit, velocity.y / magnitude * speed));
  const horizontalSpeed = Math.sqrt(Math.max(0, speed * speed - y * y));
  const horizontal = Math.hypot(velocity.x, velocity.z);
  if (horizontal < 0.0001) return { x: horizontalSpeed, y, z: 0 };
  return { x: velocity.x / horizontal * horizontalSpeed, y, z: velocity.z / horizontal * horizontalSpeed };
}

function avoidTerrainCollision(boid, velocity, dt) {
  const p = boid.position;
  const nextHeight = terrainHeight(p.x + velocity.x * dt, p.z + velocity.z * dt);
  if (p.y + velocity.y * dt >= nextHeight + GROUND_CLEARANCE) return velocity;

  // Turn downhill while climbing if the planned step would enter the ground.
  const gradientX = terrainHeight(p.x + 0.1, p.z) - terrainHeight(p.x - 0.1, p.z);
  const gradientZ = terrainHeight(p.x, p.z + 0.1) - terrainHeight(p.x, p.z - 0.1);
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  return limitFlightVelocity(boid, { x: -gradientX, y: 1, z: -gradientZ }, speed);
}

export function startTakeoff(boids, targetSpeed, count = 3) {
  const grounded = boids.filter((boid) => boid.grounded);
  if (!grounded.length) return;
  const center = grounded.reduce((sum, boid) => {
    sum.x += boid.position.x;
    sum.z += boid.position.z;
    return sum;
  }, { x: 0, z: 0 });
  center.x /= grounded.length;
  center.z /= grounded.length;
  grounded.sort((a, b) =>
    Math.hypot(a.position.x - center.x, a.position.z - center.z) -
    Math.hypot(b.position.x - center.x, b.position.z - center.z));
  for (const boid of grounded.slice(0, count)) {
    boid.grounded = false;
    boid.takeoffIn = null;
    Object.assign(boid.velocity, takeoffVelocity(boid, targetSpeed));
  }
}

function applyFlockingRules(force, boid, nearby, settings) {
  for (const axis of ['x', 'y', 'z']) {
    // Separation: avoid crowding nearby birds.
    force[axis] += nearby.separation[axis] * settings.separation;
    if (nearby.count) {
      // Alignment and cohesion: match heading and move towards neighbors.
      force[axis] += (nearby.velocity[axis] / nearby.count - boid.velocity[axis]) * settings.alignment * 0.45;
      force[axis] += nearby.offset[axis] / nearby.count * settings.cohesion * 0.12;
    }
  }
}

function applyWorldRules(force, boid) {
  const p = boid.position;
  const horizontal = Math.hypot(p.x, p.z);
  if (horizontal > 210) {
    const pull = (horizontal - 210) * 0.06;
    force.x -= p.x / horizontal * pull;
    force.z -= p.z / horizontal * pull;
  }
  const clearance = p.y - terrainHeight(p.x, p.z);
  if (clearance < 28) force.y += (28 - clearance) * 0.8;
  if (p.y > 125) force.y -= (p.y - 125) * 0.2;
}

function nextVelocity(boid, force, targetSpeed, dt) {
  const maxForce = 12;
  const forceSize = Math.hypot(force.x, force.y, force.z);
  const forceScale = forceSize > maxForce ? maxForce / forceSize : 1;
  const velocity = {
    x: boid.velocity.x + force.x * forceScale * dt,
    y: boid.velocity.y + force.y * forceScale * dt,
    z: boid.velocity.z + force.z * forceScale * dt,
  };
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (speed < 0.0001) return { x: boid.minSpeed, y: 0, z: 0 };

  // The UI sets a preferred speed; each bird's limits always take precedence.
  const preferredSpeed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, targetSpeed));
  const adjustedSpeed = speed + (preferredSpeed - speed) * (1 - Math.exp(-dt));
  const limitedSpeed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, adjustedSpeed));
  return limitFlightVelocity(boid, velocity, limitedSpeed);
}

export function stepBoids(boids, settings, dt) {
  const grid = new Map();
  for (const boid of boids) {
    if (boid.grounded) continue;
    const p = boid.position;
    const cell = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL));
    if (!grid.has(cell)) grid.set(cell, []);
    grid.get(cell).push(boid);
  }

  // Calculate every velocity before moving any bird so the update is order-independent.
  const next = boids.map((boid) => {
    if (boid.grounded) {
      let delay = boid.takeoffIn;
      if (delay === null && findNeighbors(boid, grid).count > 0) {
        delay = 0.25 + (boid.id % 7) * 0.1;
      }
      if (delay === null) return { grounded: true, delay: null };
      delay -= dt;
      if (delay > 0) return { grounded: true, delay };
      return { grounded: false, velocity: avoidTerrainCollision(boid, takeoffVelocity(boid, settings.speed), dt) };
    }
    const force = { x: 0, y: 0, z: 0 };
    applyFlockingRules(force, boid, findNeighbors(boid, grid), settings);
    applyWorldRules(force, boid);
    return { grounded: false, velocity: avoidTerrainCollision(boid, nextVelocity(boid, force, settings.speed, dt), dt) };
  });
  boids.forEach((boid, i) => {
    boid.grounded = next[i].grounded;
    if (boid.grounded) {
      boid.takeoffIn = next[i].delay;
      return;
    }
    boid.takeoffIn = null;
    Object.assign(boid.velocity, next[i].velocity);
    boid.position.x += boid.velocity.x * dt;
    boid.position.y += boid.velocity.y * dt;
    boid.position.z += boid.velocity.z * dt;
    boid.position.y = Math.max(boid.position.y, terrainHeight(boid.position.x, boid.position.z) + GROUND_CLEARANCE);
  });
}
