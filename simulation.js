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
export const FLIGHT_RADIUS = 300;
export const MAX_BOIDS = 2000;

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
    count: number('count', 1, MAX_BOIDS, true),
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
  const traitRandom = randomGenerator((seed ^ 0x9e3779b9) >>> 0);
  const variation = () => 0.85 + traitRandom() * 0.3;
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
      traits: {
        speed: variation(),
        separation: variation(),
        alignment: variation(),
        cohesion: variation(),
      },
      grounded: startOnGround,
      takeoffIn: null,
      eating: false,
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

export function resizeBoids(boids, count, seed, startOnGround = false) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BOIDS) {
    throw new RangeError(`Population must be an integer from 1 to ${MAX_BOIDS}.`);
  }
  if (count <= boids.length) {
    boids.splice(count);
    return [];
  }

  const usedIds = new Set(boids.map((boid) => boid.id));
  const ids = [];
  for (let id = 0; ids.length < count - boids.length; id++) {
    if (!usedIds.has(id)) ids.push(id);
  }
  const seeded = createBoids(ids[ids.length - 1] + 1, seed, startOnGround);
  const added = ids.map((id) => seeded[id]);
  boids.push(...added);
  return added;
}

const CELL = 18;
const NEIGHBOR_RADIUS_SQ = CELL * CELL;
const SEPARATION_RADIUS_SQ = 7 * 7;
const key = (x, y, z) => `${x},${y},${z}`;

export function createTarget(position) {
  return {
    position: { x: position.x, y: terrainHeight(position.x, position.z), z: position.z },
    radius: 150,
    strength: 3,
    eatRadius: 4,
  };
}

export function createThreat(position) {
  return {
    position: { ...position },
    velocity: { x: 0, y: 0, z: 36 },
    height: position.y - terrainHeight(position.x, position.z),
    speed: 36,
    maxVerticalSpeed: 14,
    maxVerticalRatio: 0.45,
    maxAcceleration: 30,
    catchRadius: 4,
    catchInterval: 2,
    catchCooldown: 0,
    radius: 65,
    strength: 24,
  };
}

function moveThreats(threats, boids, dt) {
  for (const threat of threats) {
    let nearest = null;
    let nearestDistanceSq = Infinity;
    for (const boid of boids) {
      const dx = boid.position.x - threat.position.x;
      const dy = boid.position.y - threat.position.y;
      const dz = boid.position.z - threat.position.z;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      if (distanceSq < nearestDistanceSq) {
        nearest = boid;
        nearestDistanceSq = distanceSq;
      }
    }

    const p = threat.position;
    const desired = nearest
      ? { x: nearest.position.x - p.x, y: nearest.position.y - p.y, z: nearest.position.z - p.z }
      : { x: threat.velocity.x, y: terrainHeight(p.x, p.z) + threat.height - p.y, z: threat.velocity.z };
    const desiredVelocity = avoidTerrainCollision(threat, limitFlightVelocity(threat, desired, threat.speed), dt);
    const dx = desiredVelocity.x - threat.velocity.x;
    const dy = desiredVelocity.y - threat.velocity.y;
    const dz = desiredVelocity.z - threat.velocity.z;
    const change = Math.hypot(dx, dy, dz);
    const scale = change ? Math.min(1, threat.maxAcceleration * dt / change) : 0;
    threat.velocity.x += dx * scale;
    threat.velocity.y += dy * scale;
    threat.velocity.z += dz * scale;
    p.x += threat.velocity.x * dt;
    p.y += threat.velocity.y * dt;
    p.z += threat.velocity.z * dt;
    p.y = Math.max(p.y, terrainHeight(p.x, p.z) + GROUND_CLEARANCE);
    threat.catchCooldown = Math.max(0, threat.catchCooldown - dt);
  }
}

function catchBirds(threats, threatStarts, boids, birdStarts) {
  for (let i = 0; i < threats.length; i++) {
    const threat = threats[i];
    if (threat.catchCooldown > 0) continue;
    let caught = -1;
    let closest = threat.catchRadius * threat.catchRadius;
    for (let j = 0; j < boids.length; j++) {
      const start = birdStarts.get(boids[j]);
      const bird = boids[j].position;
      const dx = start.x - threatStarts[i].x;
      const dy = start.y - threatStarts[i].y;
      const dz = start.z - threatStarts[i].z;
      const vx = bird.x - start.x - (threat.position.x - threatStarts[i].x);
      const vy = bird.y - start.y - (threat.position.y - threatStarts[i].y);
      const vz = bird.z - start.z - (threat.position.z - threatStarts[i].z);
      const lengthSq = vx * vx + vy * vy + vz * vz;
      const t = lengthSq ? Math.max(0, Math.min(1, -(dx * vx + dy * vy + dz * vz) / lengthSq)) : 0;
      const distanceSq = (dx + vx * t) ** 2 + (dy + vy * t) ** 2 + (dz + vz * t) ** 2;
      if (distanceSq < closest) {
        closest = distanceSq;
        caught = j;
      }
    }
    if (caught !== -1) {
      boids.splice(caught, 1);
      threat.catchCooldown = threat.catchInterval;
    }
  }
}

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
        const minX = x * CELL, minY = y * CELL, minZ = z * CELL;
        const maxDx = Math.max(Math.abs(minX - p.x), Math.abs(minX + CELL - p.x));
        const maxDy = Math.max(Math.abs(minY - p.y), Math.abs(minY + CELL - p.y));
        const maxDz = Math.max(Math.abs(minZ - p.z), Math.abs(minZ + CELL - p.z));
        const fullyInside = maxDx * maxDx + maxDy * maxDy + maxDz * maxDz < NEIGHBOR_RADIUS_SQ;
        if (fullyInside) {
          // Whole cells share the same alignment/cohesion calculation; separation still needs individual distances.
          nearby.count += cell.members.length;
          nearby.velocity.x += cell.velocity.x; nearby.velocity.y += cell.velocity.y; nearby.velocity.z += cell.velocity.z;
          nearby.offset.x += cell.position.x - p.x * cell.members.length;
          nearby.offset.y += cell.position.y - p.y * cell.members.length;
          nearby.offset.z += cell.position.z - p.z * cell.members.length;
          const dx = Math.max(minX - p.x, 0, p.x - minX - CELL);
          const dy = Math.max(minY - p.y, 0, p.y - minY - CELL);
          const dz = Math.max(minZ - p.z, 0, p.z - minZ - CELL);
          if (dx * dx + dy * dy + dz * dz >= SEPARATION_RADIUS_SQ) continue;
        }
        for (const other of cell.members) {
          if (!fullyInside && other === boid) continue;
          const dx = other.position.x - p.x, dy = other.position.y - p.y, dz = other.position.z - p.z;
          const distanceSq = dx * dx + dy * dy + dz * dz;
          if (distanceSq < 0.0001 || other === boid) {
            if (fullyInside) {
              nearby.count--;
              nearby.velocity.x -= other.velocity.x; nearby.velocity.y -= other.velocity.y; nearby.velocity.z -= other.velocity.z;
              nearby.offset.x -= dx; nearby.offset.y -= dy; nearby.offset.z -= dz;
            }
            continue;
          }
          if (!fullyInside) {
            if (distanceSq >= NEIGHBOR_RADIUS_SQ) continue;
            nearby.count++;
            nearby.velocity.x += other.velocity.x; nearby.velocity.y += other.velocity.y; nearby.velocity.z += other.velocity.z;
            nearby.offset.x += dx; nearby.offset.y += dy; nearby.offset.z += dz;
          }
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
  const speed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, targetSpeed * boid.traits.speed));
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
    boid.eating = false;
    Object.assign(boid.velocity, takeoffVelocity(boid, targetSpeed));
  }
}

function applyFlockingRules(force, boid, nearby, settings) {
  for (const axis of ['x', 'y', 'z']) {
    // Separation: avoid crowding nearby birds.
    force[axis] += nearby.separation[axis] * settings.separation * boid.traits.separation;
    if (nearby.count) {
      // Alignment and cohesion: match heading and move towards neighbors.
      force[axis] += (nearby.velocity[axis] / nearby.count - boid.velocity[axis]) * settings.alignment * boid.traits.alignment * 0.45;
      force[axis] += nearby.offset[axis] / nearby.count * settings.cohesion * boid.traits.cohesion * 0.12;
    }
  }
}

function findFood(boid, targets) {
  let nearest = null;
  let distanceSq = Infinity;
  for (const target of targets) {
    const dx = target.position.x - boid.position.x;
    const dy = target.position.y - boid.position.y;
    const dz = target.position.z - boid.position.z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < target.radius * target.radius && d < distanceSq) {
      nearest = target;
      distanceSq = d;
    }
  }
  return nearest;
}

function applyTargetsAndThreats(force, boid, environment, target, targetSpeed) {
  if (target) {
    const dx = target.position.x - boid.position.x;
    const dy = target.position.y + GROUND_CLEARANCE - boid.position.y;
    const dz = target.position.z - boid.position.z;
    const desired = limitFlightVelocity(boid, { x: dx, y: dy, z: dz }, targetSpeed);
    force.x += (desired.x - boid.velocity.x) * target.strength;
    force.y += (desired.y - boid.velocity.y) * target.strength;
    force.z += (desired.z - boid.velocity.z) * target.strength;
    if (dx * boid.velocity.x + dz * boid.velocity.z < 0) {
      force.x -= boid.velocity.z * target.strength;
      force.z += boid.velocity.x * target.strength;
    }
  }
  for (const threat of environment.threats) {
    const dx = boid.position.x - threat.position.x;
    const dy = boid.position.y - threat.position.y;
    const dz = boid.position.z - threat.position.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < 0.0001) {
      const direction = boid.id * 2.399963;
      force.x += Math.cos(direction) * threat.strength;
      force.z += Math.sin(direction) * threat.strength;
    } else if (distance < threat.radius) {
      const push = threat.strength * (1 - distance / threat.radius) / distance;
      force.x += dx * push; force.y += dy * push; force.z += dz * push;
    }
  }
}

function threatNearby(boid, threats) {
  return threats.some((threat) =>
    Math.hypot(boid.position.x - threat.position.x, boid.position.y - threat.position.y, boid.position.z - threat.position.z) < threat.radius);
}

function applyWorldRules(force, boid, landing) {
  const p = boid.position;
  const horizontal = Math.hypot(p.x, p.z);
  if (horizontal > 210) {
    const pull = (horizontal - 210) * 0.06;
    force.x -= p.x / horizontal * pull;
    force.z -= p.z / horizontal * pull;
  }
  const clearance = p.y - terrainHeight(p.x, p.z);
  if (!landing && clearance < 28) force.y += (28 - clearance) * 0.8;
  if (p.y > 125) force.y -= (p.y - 125) * 0.2;
}

function eatFood(boids, targets) {
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i];
    let eater = null;
    let closest = target.eatRadius * target.eatRadius;
    for (const boid of boids) {
      if (boid.eating || (!boid.grounded && boid.velocity.y > 0)) continue;
      const dx = boid.position.x - target.position.x, dz = boid.position.z - target.position.z;
      const distance = dx * dx + dz * dz;
      if (distance >= closest) continue;
      const clearance = boid.position.y - terrainHeight(boid.position.x, boid.position.z);
      if (clearance <= GROUND_CLEARANCE + 0.5) {
        eater = boid;
        closest = distance;
      }
    }
    if (!eater) continue;
    eater.position.y = terrainHeight(eater.position.x, eater.position.z) + GROUND_CLEARANCE;
    Object.assign(eater.velocity, { x: 0, y: 0, z: 0 });
    eater.grounded = true;
    eater.takeoffIn = 3;
    eater.eating = true;
    targets.splice(i, 1);
  }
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
  const preferredSpeed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, targetSpeed * boid.traits.speed));
  const adjustedSpeed = speed + (preferredSpeed - speed) * (1 - Math.exp(-dt));
  const limitedSpeed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, adjustedSpeed));
  return limitFlightVelocity(boid, velocity, limitedSpeed);
}

const EMPTY_ENVIRONMENT = { targets: [], threats: [] };

export function stepBoids(boids, settings, dt, environment = EMPTY_ENVIRONMENT) {
  const threatStarts = environment.threats.map((threat) => ({ ...threat.position }));
  const birdStarts = environment.threats.length
    ? new Map(boids.map((boid) => [boid, { ...boid.position }]))
    : null;
  moveThreats(environment.threats, boids, dt);
  const grid = new Map();
  for (const boid of boids) {
    if (boid.grounded) continue;
    const p = boid.position;
    const cell = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL));
    if (!grid.has(cell)) grid.set(cell, {
      members: [], position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
    });
    const bucket = grid.get(cell);
    bucket.members.push(boid);
    bucket.position.x += p.x; bucket.position.y += p.y; bucket.position.z += p.z;
    bucket.velocity.x += boid.velocity.x; bucket.velocity.y += boid.velocity.y; bucket.velocity.z += boid.velocity.z;
  }

  // Calculate every velocity before moving any bird so the update is order-independent.
  const next = boids.map((boid) => {
    if (boid.grounded) {
      let delay = boid.takeoffIn;
      if (boid.eating && threatNearby(boid, environment.threats)) delay = Math.min(delay, 0.2);
      if (delay === null && (threatNearby(boid, environment.threats) || findNeighbors(boid, grid).count > 0)) {
        delay = 0.25 + (boid.id % 7) * 0.1;
      }
      if (delay === null) return { grounded: true, delay: null };
      delay -= dt;
      if (delay > 0) return { grounded: true, delay };
      return { grounded: false, velocity: avoidTerrainCollision(boid, takeoffVelocity(boid, settings.speed), dt) };
    }
    const force = { x: 0, y: 0, z: 0 };
    const food = findFood(boid, environment.targets);
    const preferredSpeed = Math.max(boid.minSpeed, Math.min(boid.maxSpeed, settings.speed * boid.traits.speed));
    const foodSpeed = food ? Math.min(preferredSpeed, boid.minSpeed + 0.18 * Math.hypot(
      food.position.x - boid.position.x, food.position.z - boid.position.z,
    )) : preferredSpeed;
    applyFlockingRules(force, boid, findNeighbors(boid, grid), settings);
    applyWorldRules(force, boid, Boolean(food));
    applyTargetsAndThreats(force, boid, environment, food, foodSpeed);
    const velocity = nextVelocity(boid, force, foodSpeed / boid.traits.speed, dt);
    const landing = food && velocity.y < 0 && Math.hypot(
      boid.position.x + velocity.x * dt - food.position.x,
      boid.position.z + velocity.z * dt - food.position.z,
    ) < food.eatRadius + 12;
    return { grounded: false, velocity: landing ? velocity : avoidTerrainCollision(boid, velocity, dt) };
  });
  boids.forEach((boid, i) => {
    boid.grounded = next[i].grounded;
    if (boid.grounded) {
      boid.takeoffIn = next[i].delay;
      return;
    }
    boid.takeoffIn = null;
    boid.eating = false;
    Object.assign(boid.velocity, next[i].velocity);
    boid.position.x += boid.velocity.x * dt;
    boid.position.y += boid.velocity.y * dt;
    boid.position.z += boid.velocity.z * dt;
    const distance = Math.hypot(boid.position.x, boid.position.z);
    if (distance > FLIGHT_RADIUS) {
      const nx = boid.position.x / distance, nz = boid.position.z / distance;
      boid.position.x = nx * FLIGHT_RADIUS;
      boid.position.z = nz * FLIGHT_RADIUS;
      const outward = boid.velocity.x * nx + boid.velocity.z * nz;
      if (outward > 0) {
        boid.velocity.x -= 2 * outward * nx;
        boid.velocity.z -= 2 * outward * nz;
      }
    }
    boid.position.y = Math.max(boid.position.y, terrainHeight(boid.position.x, boid.position.z) + GROUND_CLEARANCE);
  });
  eatFood(boids, environment.targets);
  if (birdStarts) catchBirds(environment.threats, threatStarts, boids, birdStarts);
}
