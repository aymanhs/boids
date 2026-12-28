export const DEFAULTS = Object.freeze({
  count: 1000,
  seed: 42,
  separation: 1.5,
  alignment: 1,
  cohesion: 0.9,
  speed: 17,
});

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

export function createBoids(count, seed) {
  const random = randomGenerator(seed);
  return Array.from({ length: count }, (_, id) => {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * 50;
    return {
      id,
      position: { x: Math.cos(angle) * radius, y: 48 + random() * 35, z: Math.sin(angle) * radius },
      velocity: { x: 10 + random() * 4, y: (random() - 0.5) * 2, z: 5 + random() * 4 },
    };
  });
}

const CELL = 18;
const NEIGHBOR_RADIUS_SQ = CELL * CELL;
const SEPARATION_RADIUS_SQ = 7 * 7;
const key = (x, y, z) => `${x},${y},${z}`;

export function stepBoids(boids, settings, dt) {
  const grid = new Map();
  for (const boid of boids) {
    const p = boid.position;
    const cell = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL));
    if (!grid.has(cell)) grid.set(cell, []);
    grid.get(cell).push(boid);
  }

  // Calculate every velocity before moving any bird so the update is order-independent.
  const next = boids.map((boid) => {
    const p = boid.position;
    const v = boid.velocity;
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL);
    let sx = 0, sy = 0, sz = 0, ax = 0, ay = 0, az = 0, px = 0, py = 0, pz = 0, neighbors = 0;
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
            neighbors++;
            ax += other.velocity.x; ay += other.velocity.y; az += other.velocity.z;
            px += dx; py += dy; pz += dz;
            if (distanceSq < SEPARATION_RADIUS_SQ) {
              const strength = (1 - Math.sqrt(distanceSq) / 7) / Math.sqrt(distanceSq);
              sx -= dx * strength; sy -= dy * strength; sz -= dz * strength;
            }
          }
        }
      }
    }
    let fx = sx * settings.separation, fy = sy * settings.separation, fz = sz * settings.separation;
    if (neighbors) {
      fx += (ax / neighbors - v.x) * settings.alignment * 0.45 + px / neighbors * settings.cohesion * 0.12;
      fy += (ay / neighbors - v.y) * settings.alignment * 0.45 + py / neighbors * settings.cohesion * 0.12;
      fz += (az / neighbors - v.z) * settings.alignment * 0.45 + pz / neighbors * settings.cohesion * 0.12;
    }
    const horizontal = Math.hypot(p.x, p.z);
    if (horizontal > 210) {
      const pull = (horizontal - 210) * 0.06;
      fx -= p.x / horizontal * pull;
      fz -= p.z / horizontal * pull;
    }
    const clearance = p.y - terrainHeight(p.x, p.z);
    if (clearance < 28) fy += (28 - clearance) * 0.8;
    if (p.y > 125) fy -= (p.y - 125) * 0.2;
    const maxForce = 12;
    const force = Math.hypot(fx, fy, fz);
    if (force > maxForce) { fx *= maxForce / force; fy *= maxForce / force; fz *= maxForce / force; }
    let vx = v.x + fx * dt, vy = v.y + fy * dt, vz = v.z + fz * dt;
    const magnitude = Math.hypot(vx, vy, vz);
    if (magnitude < 0.0001) return { x: settings.speed, y: 0, z: 0 };
    const scale = settings.speed / magnitude;
    return { x: vx * scale, y: vy * scale, z: vz * scale };
  });
  boids.forEach((boid, i) => {
    Object.assign(boid.velocity, next[i]);
    boid.position.x += boid.velocity.x * dt;
    boid.position.y += boid.velocity.y * dt;
    boid.position.z += boid.velocity.z * dt;
  });
}
