# Contract: Three.js 3D Trajectory Visualization (`app/view3d-loader.js`, `app/view3d-math.js`, `app/view3d.js`)

**Version:** 1.0.0 · **Date:** 2026-12-04 · **Status:** Active (Sprint 28 baseline)
**Owner:** architect · **Stories:** `S28-1` through `S28-9`
**Dependencies:** `three` `0.187.0` (MIT, zero runtime dependencies)

---

## 1. Purpose & Non-Goals

Provide a lazy-loaded interactive 3D trajectory tab (`#tab-3d` / `#view3dPanel`) visualizing downrange distance, line-of-sight drop/elevation, and lateral deflection (wind + spin + Coriolis) with:
- Zero initial bundle size penalty (`assets/three-*.js` excluded from initial entry and first-visit SW precache manifest).
- Strict CSP compliance (`default-src 'self'; script-src 'self'; object-src 'none'`, zero `'unsafe-eval'`, zero external URLs — all labels and reticles generated via procedural `CanvasTexture`).
- 100/100/100/100 Jest coverage by separating pure coordinate/camera/interpolation math (`app/view3d-math.js`) from WebGL scene rendering (`app/view3d.js`) and mocking `three` + `OrbitControls`.

No changes are made to `app/physics/engine.ts`, worker protocols, or export schemas.

---

## 2. Coordinate Frame & Sign Conventions

Right-handed Y-up 3D world coordinates (`1 scene unit = 1 meter`), anchored at the optical origin `(0, 0, 0)`:
- **`+X` (lateral right):** positive wind drift, positive right-hand spin drift, positive Coriolis right deflection (`windDriftCm`, `spinDriftCm`, `coriolisDeflectionCm` in cm divided by `100`, multiplied by `scale`). Leftward drift produces negative `x`.
- **`+Y` (vertical up):** positive drop above the line of sight (`dropCm`, plus `coriolisVerticalCm` when `includeEotvos` is true, divided by `100`, multiplied by `scale`). At `range = 0`, muzzle sight-height offset leaves `dropCm = -sightHeightMm / 10`.
- **`-Z` (downrange):** muzzle starts at `z = 0`, extending toward `z = -maxRangeMeters`.

When `applyIncline: true` and `request.shootingAngleDegrees` (`phi`) is finite non-zero, coordinates tilt rigidly around the X axis by `phi`:
- `y_inclined = y * cos(phi) + rangeMeters * sin(phi)`
- `z_inclined = -(rangeMeters * cos(phi) - y * sin(phi))`

---

## 3. Meteorological Wind Vector Convention

Matches `app/physics/engine.ts` (`windDirectionDeg` = direction wind is coming **FROM** relative to line of fire `-Z`, clockwise from shooter heading):
- `0°` = headwind (blowing from `-Z` toward shooter `+Z`): `(dirX = 0, dirZ = +1)`
- `90°` = East crosswind from right (blowing toward `-X`): `(dirX = -1, dirZ = 0)`
- `180°` = tailwind (blowing downrange `-Z`): `(dirX = 0, dirZ = -1)`
- `270°` = West crosswind from left (blowing toward `+X`): `(dirX = +1, dirZ = 0)`

General formula: `dirX = -Math.sin(rad)`, `dirY = 0`, `dirZ = Math.cos(rad)`, where `rad = (windDirectionDeg * Math.PI) / 180`. Zero or non-positive wind speed returns `null`.

---

## 4. Scale Exaggeration

At typical rifle distances (e.g. `1,000 m`), drop (~10 m) and wind drift (~2 m) are 0.2–1% of downrange length. Vertical drop and lateral drift share an equal V/L scale factor to preserve aspect ratio between drop and drift:
- Allowed auto steps: `SCALE_STEPS = [1, 2, 5, 10, 25, 50]`.
- `computeAutoScale(points, opts)` selects the smallest step `s` in `SCALE_STEPS` where `(maxAbsOffsetMeters * s) / maxRangeMeters >= 0.15` (returning `1` when `maxRangeMeters <= 0` or `maxAbsOffsetMeters <= 0`, and `50` if no smaller step reaches `0.15`).
- Manual scale numbers are clamped to `[1, 50]`. Non-numeric/non-positive manual values fall back to `1`.

---

## 5. Bundling, SW Precache & Security Constraints

1. **Tree-shaken lazy entry (`app/view3d-loader.js`):** Re-exports only named primitives from `'three'` and `OrbitControls` from `'three/addons/controls/OrbitControls.js'`.
2. **Vite manual chunk (`vite.config.mjs`):** `build.rolldownOptions.output.codeSplitting.groups` isolates `/node_modules/three/` into chunk group `'three'` (`priority: 25`).
3. **SW precache exclusion (`vite.config.mjs`):** `serviceWorkerPlugin()` excludes `/^assets\/(vendor|three)-.*\.js$/` so initial boot never eagerly downloads `assets/three-*.js`. On first visit to `#tab-3d`, `app/sw.js` `cacheFirstNetworkFallback()` caches the fetched chunk on demand.
4. **HTML sinks:** Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `document.write` in `app/view3d-loader.js`, `app/view3d-math.js`, and `app/view3d.js`. HUD DOM updates use `textContent` exclusively.
5. **GPU disposal & fallback:** When WebGL is unavailable or context is lost, `#view3dFallback` displays cleanly with zero uncaught errors. Re-renders and `destroyView3D()` explicitly `.dispose()` every geometry, material, texture, observer, and listener.

---

## 6. Module Interfaces

### `app/view3d-math.js` (Wave 1 / `S28-2`)
- `SCALE_STEPS`: `readonly [1, 2, 5, 10, 25, 50]`
- `CAMERA_PRESETS`: `readonly ['isometric', 'shooter', 'side', 'top', 'target']`
- `classifyMachRegime(mach)` → `'supersonic' | 'transonic' | 'subsonic'`
- `computeAutoScale(points, opts?)` → `number`
- `projectTrajectory3D(result, opts?)` → `{ points, scale, speedOfSoundMps, maxRangeMeters, totalTimeOfFlightSec, bounds }`
- `interpolateFlightState(projectedPoints, rangeMeters)` → interpolated state with `{ moa, mrad }` or `null`
- `getCameraPreset(presetId, bounds)` → `{ position: [x,y,z], target: [x,y,z], up: [x,y,z], fov }`
- `extractMilestones(result, projectedPoints)` → milestone markers (`zero`, `peak`, `transonic`, `subsonic`)
- `computeWindVector3D(windSpeedKph, windDirectionDeg)` → `{ dirX, dirY, dirZ, speedKph, fromDeg } | null`
