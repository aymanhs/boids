# Murmuration

A client-side 3D flocking experiment. Each bird is a plain JavaScript object with an `id`, `position`, and `velocity`; the CPU updates the flock and Three.js renders it as a simple dot.

## Run

From this directory, serve the files with any static HTTP server. For example:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000>. Drag to orbit, scroll to zoom, and use the panel to adjust the flock. The camera follows the flock's center. Pause freezes the simulation but leaves the camera movable; reset returns the flock to its seeded initial positions.

Options can be supplied in the URL, for example:

```text
http://localhost:8000/?count=500&seed=42&separation=1.5&alignment=1&cohesion=0.9&speed=17
```

`count` is clamped to 1–2,000, `seed` to 0–4,294,967,295, flocking weights to 0–3, and `speed` to 5–30. The default flock has 1,000 birds. Changing a slider updates its URL parameter, so the current settings can be shared. The seed reproduces the initial flock, not its current state.

The simulation and its defaults live in `simulation.js`; the rendering and UI live in `app.js`. Three.js 0.180.0 is included locally in `vendor/` under the MIT license.

## Test

```sh
node --test
```
