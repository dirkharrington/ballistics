'use strict';

// Independent reference integrator for the engine (contracts/elevation-line-of-sight.md §3.3a).
// Earth axes (X horizontal, Y up, gravity straight down), classic RK4 for velocity and position at
// half the engine's time step, then rotated into the line-of-sight frame for the readout. It must
// not use integrateTrajectoryFps, evalHeightAtZero or evalDropCmAtRange.
// It shares the drag tables, density, drag constant and the level zero angle with the engine.

const {
  findZeroAngleFps,
  referenceDragTable,
  toDragTable,
  resolveDrag,
  stationAirDensityRatio,
  soundSpeedFps,
  CD_TO_RETARD,
} = require('../../app/physics/engine.ts');

const FT_PER_M = 3.28084;
const CM_PER_FT = 30.48;
const GRAVITY_FPS2 = 32.174;
const EARTH_OMEGA_RADS = 7.2921e-5;
const MAX_FLIGHT_SEC = 30;   // bounds the loop if a shot never reaches the last range

/**
 * Reference values at each slant range in `rangesM` (ascending).
 *
 * `variant` builds deliberately wrong references for the discrimination test:
 *   alongGravity: factor on the along-path gravity component (1 = correct, 0 = dropped,
 *                 -1 = sign flipped)
 *   position:     'rk4' (correct) or 'first-order' (X += vX_new * dt, the old engine)
 *   dt:           time step in seconds
 *   windModel:    'ode' (correct 3-D crosswind drag) or 'lag-along-los' (old bug)
 *   coriolis:     null or { latDeg, azDeg, omegaAlongTrack = 1 } (full -2Ω × v)
 *   zero:         'own' (independent bisection + linear interpolation) or 'engine'
 *
 * Path, wind, and lateral slopes are dimensionless (cm per cm of range); the speed slope is (m/s) per m.
 * Entries for ranges the shot never reaches are absent from the returned array.
 */
function losReference(bullet, params, rangesM, {
  alongGravity = 1, position = 'rk4', dt = 0.00025, windModel = 'ode', coriolis = null, zero = 'own',
} = {}) {
  const sound = soundSpeedFps(params.temperatureC);
  const rho = stationAirDensityRatio(
    params.altitudeMeters * FT_PER_M, params.temperatureC * 9 / 5 + 32,
    params.pressureHpa, params.humidityPercent);
  const { model, divisor } = resolveDrag(bullet, params);
  const table = model === 'custom'
    ? toDragTable(params.customDragTable, sound)
    : referenceDragTable(model, sound);
  const sightFt = (params.sightHeightMm ?? 38.1) / 25.4 / 12;
  const mvFps = bullet.muzzleVelocityMps * FT_PER_M;
  const phi = (params.shootingAngleDegrees ?? 0) * Math.PI / 180;
  const kDrag = CD_TO_RETARD * rho / divisor;
  const windDirRad = (params.windDirectionDeg ?? 90) * Math.PI / 180;
  const crosswindFps = -params.windSpeedKph * 0.621371 * Math.sin(windDirRad) * 1.46667;

  const dragCoefficient = speed => {
    if (speed <= table[0][0]) return table[0][1];
    const hi = table.findIndex(row => row[0] >= speed);
    if (hi < 0) return table[table.length - 1][1];
    const [v0, c0] = table[hi - 1];
    const [v1, c1] = table[hi];
    return c0 + (speed - v0) / (v1 - v0) * (c1 - c0);
  };

  function solveOwnZeroAngle() {
    const zeroFt = params.zeroRangeMeters * FT_PER_M;
    const maxSteps = Math.floor(MAX_FLIGHT_SEC / dt);
    const evalZero = ang => {
      let X = 0, Y = 0, vx = mvFps * Math.cos(ang), vy = mvFps * Math.sin(ang);
      let prevX = 0, prevY = 0;
      const deriv = ([xVx, xVy]) => {
        const speed = Math.hypot(xVx, xVy);
        const k = kDrag * dragCoefficient(speed) * speed;
        return [-k * xVx, -k * xVy - GRAVITY_FPS2];
      };
      for (let s = 0; X < zeroFt && s < maxSteps; s++) {
        if (vx < 50) return Number.NEGATIVE_INFINITY;
        prevX = X;
        prevY = Y;
        const [ax1, ay1] = deriv([vx, vy]);
        const vx2 = vx + 0.5 * dt * ax1, vy2 = vy + 0.5 * dt * ay1;
        const [ax2, ay2] = deriv([vx2, vy2]);
        const vx3 = vx + 0.5 * dt * ax2, vy3 = vy + 0.5 * dt * ay2;
        const [ax3, ay3] = deriv([vx3, vy3]);
        const vx4 = vx + dt * ax3, vy4 = vy + dt * ay3;
        const [ax4, ay4] = deriv([vx4, vy4]);
        X += (dt / 6) * (vx + 2 * vx2 + 2 * vx3 + vx4);
        Y += (dt / 6) * (vy + 2 * vy2 + 2 * vy3 + vy4);
        vx += (dt / 6) * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
        vy += (dt / 6) * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
      }
      if (!(X >= zeroFt)) return Number.NEGATIVE_INFINITY;
      return prevY + (zeroFt - prevX) / (X - prevX) * (Y - prevY) - sightFt;
    };

    let lo = -0.05, hi = 0.5;
    const fLo = evalZero(lo);
    const fHi = evalZero(hi);
    if (!(fLo < 0 && fHi >= 0)) {
      throw new Error(`Reference zero bracket failed: fLo=${fLo}, fHi=${fHi}`);
    }
    while (hi - lo > 1e-12) {
      const mid = 0.5 * (lo + hi);
      if (evalZero(mid) < 0) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  const zeroAngle = zero === 'engine'
    ? findZeroAngleFps(mvFps, divisor, rho, params.zeroRangeMeters * FT_PER_M, sightFt, table)
    : solveOwnZeroAngle();
  const muzzleAlongFps = mvFps * Math.cos(zeroAngle);

  // Gravity in earth axes. The along-path part is scaled by `alongGravity` for wrong variants.
  const along = GRAVITY_FPS2 * Math.sin(phi);
  const across = GRAVITY_FPS2 * Math.cos(phi);
  const gx = -(alongGravity * along) * Math.cos(phi) + across * Math.sin(phi);
  const gy = -(alongGravity * along) * Math.sin(phi) - across * Math.cos(phi);
  const odeWindFps = windModel === 'ode' ? crosswindFps : 0;

  let omX = 0, omY = 0, omZ = 0;
  if (coriolis) {
    const latRad = coriolis.latDeg * Math.PI / 180;
    const azRad = coriolis.azDeg * Math.PI / 180;
    const alongFactor = coriolis.omegaAlongTrack ?? 1;
    omX = alongFactor * EARTH_OMEGA_RADS * Math.cos(latRad) * Math.cos(azRad);
    omY = EARTH_OMEGA_RADS * Math.sin(latRad);
    omZ = -EARTH_OMEGA_RADS * Math.cos(latRad) * Math.sin(azRad);
  }

  // state = [X, Y, Z, vx, vy, vz]
  const derivative = ([, , , vx, vy, vz]) => {
    const speed = Math.hypot(vx, vy);
    const k = kDrag * dragCoefficient(speed) * speed;
    const aCorX = -2 * (omY * vz - omZ * vy);
    const aCorY = -2 * (omZ * vx - omX * vz);
    const aCorZ = -2 * (omX * vy - omY * vx);
    return [
      vx,
      vy,
      vz,
      -k * vx + gx + aCorX,
      -k * vy + gy + aCorY,
      -k * (vz - odeWindFps) + aCorZ,
    ];
  };
  const advance = (state, slope, h) => state.map((v, i) => v + h * slope[i]);

  const sample = ([X, Y, Z, vx, vy], t) => {
    const s = X * Math.cos(phi) + Y * Math.sin(phi);
    return {
      s,
      pathCm: (-X * Math.sin(phi) + Y * Math.cos(phi) - sightFt) * CM_PER_FT,
      speedMps: Math.hypot(vx, vy) / FT_PER_M,
      alongMps: (vx * Math.cos(phi) + vy * Math.sin(phi)) / FT_PER_M,
      tofSec: t,
      windCm: windModel === 'lag-along-los'
        ? crosswindFps * (t - s / muzzleAlongFps) * CM_PER_FT
        : Z * CM_PER_FT,
      lateralCm: Z * CM_PER_FT,
    };
  };

  let state = [0, 0, 0, mvFps * Math.cos(phi + zeroAngle), mvFps * Math.sin(phi + zeroAngle), 0];
  let prev = sample(state, 0);
  const out = [];
  for (let step = 1; step <= MAX_FLIGHT_SEC / dt && out.length < rangesM.length; step++) {
    const k1 = derivative(state);
    const k2 = derivative(advance(state, k1, dt / 2));
    const k3 = derivative(advance(state, k2, dt / 2));
    const k4 = derivative(advance(state, k3, dt));
    const stepped = state.map((v, i) => v + dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
    if (position === 'first-order') {
      stepped[0] = state[0] + stepped[3] * dt;
      stepped[1] = state[1] + stepped[4] * dt;
      stepped[2] = state[2] + stepped[5] * dt;
    }
    state = stepped;
    const next = sample(state, step * dt);
    while (out.length < rangesM.length && rangesM[out.length] * FT_PER_M <= next.s) {
      const frac = (rangesM[out.length] * FT_PER_M - prev.s) / (next.s - prev.s);
      const at = key => prev[key] + frac * (next[key] - prev[key]);
      const ds = next.s - prev.s;
      out.push({
        pathCm: at('pathCm'),
        speedMps: at('speedMps'),
        alongMps: at('alongMps'),
        tofSec: at('tofSec'),
        windCm: at('windCm'),
        lateralCm: at('lateralCm'),
        pathSlope: (next.pathCm - prev.pathCm) / (ds * CM_PER_FT),
        speedSlope: (next.speedMps - prev.speedMps) / (ds / FT_PER_M),
        windSlope: (next.windCm - prev.windCm) / (ds * CM_PER_FT),
        lateralSlope: (next.lateralCm - prev.lateralCm) / (ds * CM_PER_FT),
      });
    }
    prev = next;
  }
  return out;
}

/** Rounding-derived tolerances of §3.3a: output rounding plus 0.05 m of `rangeMeters` rounding. */
const TOLERANCES = {
  dropCm: { ref: 'pathCm', allowed: r => 0.06 + 5 * Math.abs(r.pathSlope) + 1e-5 * Math.abs(r.pathCm) },
  velocityMps: { ref: 'speedMps', allowed: r => 0.06 + 0.05 * Math.abs(r.speedSlope) },
  timeOfFlightSec: { ref: 'tofSec', allowed: r => 0.00006 + 0.05 / r.speedMps },
  windDriftCm: { ref: 'windCm', allowed: r => 0.06 + 5 * Math.abs(r.windSlope) },
  coriolisDeflectionCm: { ref: 'lateralCm', allowed: r => 0.06 + 5 * Math.abs(r.lateralSlope) },
};

const MAIN_FIELDS = ['dropCm', 'velocityMps', 'timeOfFlightSec', 'windDriftCm'];

/** Every (point, field) where `points` differs from `reference` by more than the tolerance. */
function referenceMisses(points, reference, fields = MAIN_FIELDS) {
  const misses = [];
  points.forEach((point, i) => {
    for (const field of fields) {
      const { ref, allowed } = TOLERANCES[field];
      const r = reference[i];
      // `!(<=)` also reports a range the reference never reached
      if (!(r !== undefined && Math.abs(point[field] - r[ref]) <= allowed(r))) {
        misses.push({
          range: point.rangeMeters, field, engine: point[field],
          reference: r?.[ref], allowed: r && allowed(r),
        });
      }
    }
  });
  return misses;
}

module.exports = { losReference, referenceMisses, TOLERANCES };
