# Murmuration

A client-side 3D flocking experiment. Each bird is a plain JavaScript object with an `id`, `position`, `velocity`, `minSpeed`, `maxSpeed`, and ground/takeoff state; the CPU updates the flock and Three.js renders it as a simple dot. Speeds are in world units per second; the limits apply to the magnitude of the 3D velocity.

## Run

From this directory, serve the files with any static HTTP server. For example:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000>. Drag to orbit, scroll to zoom, and use the panel to adjust the flock. The camera follows the flock's center. Pause freezes the simulation but leaves the camera movable; reset returns the flock to its seeded initial positions.

Choose **Start on ground** to reset the flock onto the terrain, then **Start takeoff** to launch three birds. Grounded birds take off after noticing a nearby flying bird, with a short staggered reaction. Click **Start takeoff** again to launch more if some are out of range. The takeoff button is disabled while paused. **Start in flight** restores the original starting mode, and reset uses the selected mode. Add `start=ground` to the URL to begin on the ground.

The performance panel updates roughly once per second. It shows frames per second, average CPU time per boid simulation step, and average CPU time spent in the Three.js `render` call per frame. The render time measures CPU submission, not GPU execution; it excludes updating bird instance transforms and camera controls. Boid timing shows “Paused” while the simulation is paused.

Options can be supplied in the URL, for example:

```text
http://localhost:8000/?count=500&seed=42&separation=1.5&alignment=1&cohesion=0.9&speed=17
```

`count` is clamped to 1–2,000, `seed` to 0–4,294,967,295, flocking weights to 0–3, and `speed` to 5–30. The default flock has 1,000 birds. Changing a slider updates its URL parameter, so the current settings can be shared. The seed reproduces the initial flock, not its current state.

The simulation and its defaults live in `simulation.js`; the rendering and UI live in `app.js`. Three.js 0.180.0 is included locally in `vendor/` under the MIT license.

## Changing bird behavior

Edit `BIRD_DEFAULTS` in `simulation.js` to set speed limits for newly created birds, or change them on an individual bird. Use a positive minimum and a maximum at least as large as the minimum. Y is the vertical axis: `maxVerticalSpeed` limits climbing and diving to 7 world units per second by default, while `maxVerticalRatio` limits vertical speed to 40% of total speed so birds continue moving forward. The flight-speed slider sets a preferred speed, but each flying bird stays within its own limits. Grounded birds remain stationary; a stationary flying bird starts moving along the positive X axis. Birds steer away from the terrain and have a collision clearance.

The ground is generated in camera-following tiles, with fog concealing the distant edge. Angled sunlight casts bird shadows onto the terrain.

The flocking rules are in `applyFlockingRules`, the terrain and boundary rules are in `applyWorldRules`, and speed handling is in `nextVelocity`. Neighbor lookup is separate in `findNeighbors`. Rules are evaluated for all birds before any positions are updated.

## Test

```sh
node --test
```
