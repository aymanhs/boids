# Murmuration

A client-side 3D flocking experiment. Each bird is a plain JavaScript object with an `id`, `position`, `velocity`, speed limits, and ground/takeoff state; the CPU updates the flock and Three.js renders lightweight, instanced bird silhouettes. Flying birds face their direction of travel and gently move their wings on the GPU; grounded birds tuck their wings in. Speeds are in world units per second; the limits apply to the magnitude of the 3D velocity.

## Run

From this directory, serve the files with any static HTTP server. For example:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000>. Drag to orbit, scroll to zoom, and use the panel to adjust the flock. The camera follows the flock's center by default; click a bird or eagle for a close third-person view that turns with it. You can still orbit and zoom while following; use **Follow flock** to switch back. If a followed bird is caught or the flock is reset, the camera returns to the flock; clearing threats does the same for a followed eagle. Pause freezes the simulation but leaves the camera movable; reset returns the flock to its seeded initial positions.

Click **Flock controls** to collapse the panel, and click each section heading to expand or collapse it. In **Population**, enter a number from 1 to 2,000 and select **Apply** to add or remove birds immediately, even while paused. Existing birds retain their state, and food and threats remain in place. New birds use the selected start mode and seeded initial positions; removing a followed bird returns the camera to the flock. The displayed count can drop below the applied count when predators catch birds. Reset restores the applied population, and applying a count updates the URL.

Choose **Start on ground** to reset the flock onto the terrain, then **Start takeoff** to launch three birds. Grounded birds take off after noticing a nearby flying bird, with a short staggered reaction. Click **Start takeoff** again to launch more if some are out of range. The takeoff button is disabled while paused. **Start in flight** restores the original starting mode, and reset uses the selected mode. Add `start=ground` to the URL to begin on the ground.

Choose **Place food**, then hold and drag on the landscape to scatter food; click the button again to stop. Yellow food sits on the ground within the flock's flight area. Nearby flying birds approach and land to eat it; a food item disappears when eaten, and the bird takes off again after a short pause. Grounded birds can eat nearby food too. Choose **Place threat** and click the landscape to add a predator. Use **Threat height above ground** to set its starting altitude or adjust it afterward using **Adjust threat**. Heights range from 5 to 200 world units above the local terrain. Threats are fast, brown, falcon-like predators that pursue the nearest bird, frighten the flock, and can trigger grounded birds to take off. They catch and remove birds, with a short interval between catches; reset restores the flock. A predator changes altitude while hunting, and uses its selected height as its cruising altitude when no birds remain. Food and threats cast shadows; uneaten food and threats remain until **Clear** is pressed and are preserved when resetting the flock. Neither is saved in the URL or across page reloads.

The simulation runs at a fixed 30 steps per second; bird positions and headings are interpolated between steps for smoother rendering without changing the simulation. The performance panel updates roughly once per second. It shows frames per second, average CPU time per boid simulation step (including copying state for interpolation), and average CPU time spent in the Three.js `render` call per frame. The render time measures CPU submission, not GPU execution; it excludes updating bird instance transforms and camera controls. Boid timing shows “Paused” while the simulation is paused.

Options can be supplied in the URL, for example:

```text
http://localhost:8000/?count=500&seed=42&separation=1.5&alignment=1&cohesion=0.9&speed=17
```

`count` is clamped to 1–2,000, `seed` to 0–4,294,967,295, flocking weights to 0–3, and `speed` to 5–30. The default flock has 1,000 birds. Changing a slider updates its URL parameter, so the current settings can be shared. The seed reproduces the initial flock, not its current state.

Each bird receives seeded, stable multipliers between 0.85 and 1.15 for preferred speed, separation, alignment, and cohesion. The controls set the flock-wide baseline; each bird's traits scale it, subject to its speed limits. The same seed reproduces the traits as well as the initial positions.

The simulation and its defaults live in `simulation.js`; the rendering and UI live in `app.js`. Food is rendered with a shared instanced mesh, and fully enclosed neighbor-grid cells are aggregated to reduce work without changing the flocking radii. Three.js 0.180.0 is included locally in `vendor/` under the MIT license.

## Changing bird behavior

Edit `BIRD_DEFAULTS` in `simulation.js` to set speed limits for newly created birds, or change them on an individual bird. Use a positive minimum and a maximum at least as large as the minimum. Y is the vertical axis: `maxVerticalSpeed` limits climbing and diving to 7 world units per second by default, while `maxVerticalRatio` limits vertical speed to 40% of total speed so birds continue moving forward. The flight-speed slider sets a preferred speed, but each flying bird stays within its own limits. Grounded birds remain stationary; a stationary flying bird starts moving along the positive X axis. Birds steer away from the terrain and have a collision clearance.

The ground is generated in camera-following tiles, with fog concealing the distant edge. Angled sunlight casts bird shadows onto the terrain. Birds are kept within a fixed 300-unit radius of their starting area, and camera zoom-out is limited.

The flocking rules are in `applyFlockingRules`, the terrain and boundary rules are in `applyWorldRules`, food and threat steering is in `applyTargetsAndThreats`, and speed handling is in `nextVelocity`. `createTarget` and `createThreat` define each marker's influence radius and strength. Predators also have editable speed, `maxAcceleration` (the maximum 3D velocity change per second), vertical limits, catch radius, and catch interval. `moveThreats` handles pursuit, `eatFood` handles landing and consumption, and `catchBirds` removes caught birds. Neighbor lookup is separate in `findNeighbors`. Rules are evaluated for all birds before any bird positions are updated.

## Test

```sh
node --test
```
