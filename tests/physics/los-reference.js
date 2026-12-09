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
const _ownZeroAngleCache = new Map();

/** Precompile ascending [speedFps, cd] rows into parallel Float64Arrays for fast bracket lookup. */
function compileRefDragTable(table) {
  const n = table.length;
  const last = n - 1;
  const v = new Float64Array(n);
  const c = new Float64Array(n);
  const dv = new Float64Array(n);
  const dc = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    v[i] = table[i][0];
    c[i] = table[i][1];
    if (i > 0) {
      dv[i] = v[i] - v[i - 1];
      dc[i] = c[i] - c[i - 1];
    }
  }
  return { v, c, dv, dc, last, vMin: v[0], vMax: v[last], cMin: c[0], cMax: c[last] };
}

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
  const ct = compileRefDragTable(table);
  const vArr = ct.v;
  const cArr = ct.c;
  const dvArr = ct.dv;
  const dcArr = ct.dc;
  const tblLast = ct.last;
  const vMin = ct.vMin;
  const vMax = ct.vMax;
  const cMin = ct.cMin;
  const cMax = ct.cMax;

  const sightFt = (params.sightHeightMm ?? 38.1) / 25.4 / 12;
  const mvFps = bullet.muzzleVelocityMps * FT_PER_M;
  const phi = (params.shootingAngleDegrees ?? 0) * Math.PI / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const kDrag = CD_TO_RETARD * rho / divisor;
  const windDirRad = (params.windDirectionDeg ?? 90) * Math.PI / 180;
  const crosswindFps = -params.windSpeedKph * 0.621371 * Math.sin(windDirRad) * 1.46667;

  let startIdx = tblLast;
  while (startIdx > 1 && mvFps <= vArr[startIdx - 1]) startIdx--;

  function solveOwnZeroAngle() {
    const zeroFt = params.zeroRangeMeters * FT_PER_M;
    const maxSteps = Math.floor(MAX_FLIGHT_SEC / dt);
    const halfDt = 0.5 * dt;
    const sixthDt = dt / 6;

    const evalZero = ang => {
      let X = 0, Y = 0, vx = mvFps * Math.cos(ang), vy = mvFps * Math.sin(ang);
      let prevX = 0, prevY = 0;
      let idx = startIdx;
      for (let s = 0; X < zeroFt && s < maxSteps; s++) {
        if (vx < 50) return Number.NEGATIVE_INFINITY;
        prevX = X;
        prevY = Y;

        const v1 = Math.sqrt(vx * vx + vy * vy);
        let d1;
        if (v1 <= vMin) { idx = 1; d1 = cMin; }
        else if (v1 >= vMax) { idx = tblLast; d1 = cMax; }
        else {
          while (idx > 1 && v1 <= vArr[idx - 1]) idx--;
          while (idx < tblLast && v1 > vArr[idx]) idx++;
          d1 = cArr[idx - 1] + (v1 - vArr[idx - 1]) / dvArr[idx] * dcArr[idx];
        }
        const k1 = kDrag * d1 * v1;
        const ax1 = -k1 * vx, ay1 = -k1 * vy - GRAVITY_FPS2;

        const vx2 = vx + halfDt * ax1, vy2 = vy + halfDt * ay1;
        const v2 = Math.sqrt(vx2 * vx2 + vy2 * vy2);
        let i2 = idx, d2;
        if (v2 <= vMin) d2 = cMin;
        else if (v2 >= vMax) d2 = cMax;
        else {
          while (i2 > 1 && v2 <= vArr[i2 - 1]) i2--;
          while (i2 < tblLast && v2 > vArr[i2]) i2++;
          d2 = cArr[i2 - 1] + (v2 - vArr[i2 - 1]) / dvArr[i2] * dcArr[i2];
        }
        const k2 = kDrag * d2 * v2;
        const ax2 = -k2 * vx2, ay2 = -k2 * vy2 - GRAVITY_FPS2;

        const vx3 = vx + halfDt * ax2, vy3 = vy + halfDt * ay2;
        const v3 = Math.sqrt(vx3 * vx3 + vy3 * vy3);
        let i3 = idx, d3;
        if (v3 <= vMin) d3 = cMin;
        else if (v3 >= vMax) d3 = cMax;
        else {
          while (i3 > 1 && v3 <= vArr[i3 - 1]) i3--;
          while (i3 < tblLast && v3 > vArr[i3]) i3++;
          d3 = cArr[i3 - 1] + (v3 - vArr[i3 - 1]) / dvArr[i3] * dcArr[i3];
        }
        const k3 = kDrag * d3 * v3;
        const ax3 = -k3 * vx3, ay3 = -k3 * vy3 - GRAVITY_FPS2;

        const vx4 = vx + dt * ax3, vy4 = vy + dt * ay3;
        const v4 = Math.sqrt(vx4 * vx4 + vy4 * vy4);
        let i4 = idx, d4;
        if (v4 <= vMin) d4 = cMin;
        else if (v4 >= vMax) d4 = cMax;
        else {
          while (i4 > 1 && v4 <= vArr[i4 - 1]) i4--;
          while (i4 < tblLast && v4 > vArr[i4]) i4++;
          d4 = cArr[i4 - 1] + (v4 - vArr[i4 - 1]) / dvArr[i4] * dcArr[i4];
        }
        const k4 = kDrag * d4 * v4;
        const ax4 = -k4 * vx4, ay4 = -k4 * vy4 - GRAVITY_FPS2;

        X += sixthDt * (vx + 2 * vx2 + 2 * vx3 + vx4);
        Y += sixthDt * (vy + 2 * vy2 + 2 * vy3 + vy4);
        vx += sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
        vy += sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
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

  let zeroAngle;
  if (zero === 'engine') {
    zeroAngle = findZeroAngleFps(mvFps, divisor, rho, params.zeroRangeMeters * FT_PER_M, sightFt, table);
  } else if (model !== 'custom') {
    const cacheKey = `${mvFps}|${divisor}|${rho}|${params.zeroRangeMeters}|${sightFt}|${model}|${sound}|${dt}`;
    zeroAngle = _ownZeroAngleCache.get(cacheKey);
    if (zeroAngle === undefined) {
      zeroAngle = solveOwnZeroAngle();
      _ownZeroAngleCache.set(cacheKey, zeroAngle);
    }
  } else {
    zeroAngle = solveOwnZeroAngle();
  }
  const muzzleAlongFps = mvFps * Math.cos(zeroAngle);

  // Gravity in earth axes. The along-path part is scaled by `alongGravity` for wrong variants.
  const along = GRAVITY_FPS2 * sinPhi;
  const across = GRAVITY_FPS2 * cosPhi;
  const gx = -(alongGravity * along) * cosPhi + across * sinPhi;
  const gy = -(alongGravity * along) * sinPhi - across * cosPhi;
  const odeWindFps = windModel === 'ode' ? crosswindFps : 0;
  const lagWindModel = windModel === 'lag-along-los';
  const firstOrderPos = position === 'first-order';

  let omX = 0, omY = 0, omZ = 0;
  if (coriolis) {
    const latRad = coriolis.latDeg * Math.PI / 180;
    const azRad = coriolis.azDeg * Math.PI / 180;
    const alongFactor = coriolis.omegaAlongTrack ?? 1;
    omX = alongFactor * EARTH_OMEGA_RADS * Math.cos(latRad) * Math.cos(azRad);
    omY = EARTH_OMEGA_RADS * Math.sin(latRad);
    omZ = -EARTH_OMEGA_RADS * Math.cos(latRad) * Math.sin(azRad);
  }

  let X = 0, Y = 0, Z = 0;
  let vx = mvFps * Math.cos(phi + zeroAngle);
  let vy = mvFps * Math.sin(phi + zeroAngle);
  let vz = 0;

  let prevX = 0, prevY = 0, prevZ = 0, prevVx = vx, prevVy = vy, prevS = 0, prevT = 0;
  const out = [];
  const totalSteps = MAX_FLIGHT_SEC / dt;
  const nRanges = rangesM.length;
  const halfDt = 0.5 * dt;
  const sixthDt = dt / 6;
  let idx = startIdx;

  const evalDrag = (speed, startI) => {
    if (speed <= vMin) return cMin;
    if (speed >= vMax) return cMax;
    let i = startI;
    while (i > 1 && speed <= vArr[i - 1]) i--;
    while (i < tblLast && speed > vArr[i]) i++;
    return cArr[i - 1] + (speed - vArr[i - 1]) / dvArr[i] * dcArr[i];
  };

  for (let step = 1; step <= totalSteps && out.length < nRanges; step++) {
    const sp1 = Math.sqrt(vx * vx + vy * vy);
    if (sp1 <= vMin) idx = 1;
    else if (sp1 >= vMax) idx = tblLast;
    else {
      while (idx > 1 && sp1 <= vArr[idx - 1]) idx--;
      while (idx < tblLast && sp1 > vArr[idx]) idx++;
    }
    const d1 = sp1 <= vMin ? cMin : sp1 >= vMax ? cMax : cArr[idx - 1] + (sp1 - vArr[idx - 1]) / dvArr[idx] * dcArr[idx];
    const k1 = kDrag * d1 * sp1;
    const ax1 = -k1 * vx + gx - 2 * (omY * vz - omZ * vy);
    const ay1 = -k1 * vy + gy - 2 * (omZ * vx - omX * vz);
    const az1 = -k1 * (vz - odeWindFps) - 2 * (omX * vy - omY * vx);

    const x2vx = vx + halfDt * ax1, x2vy = vy + halfDt * ay1, x2vz = vz + halfDt * az1;
    const sp2 = Math.sqrt(x2vx * x2vx + x2vy * x2vy);
    const k2 = kDrag * evalDrag(sp2, idx) * sp2;
    const ax2 = -k2 * x2vx + gx - 2 * (omY * x2vz - omZ * x2vy);
    const ay2 = -k2 * x2vy + gy - 2 * (omZ * x2vx - omX * x2vz);
    const az2 = -k2 * (x2vz - odeWindFps) - 2 * (omX * x2vy - omY * x2vx);

    const x3vx = vx + halfDt * ax2, x3vy = vy + halfDt * ay2, x3vz = vz + halfDt * az2;
    const sp3 = Math.sqrt(x3vx * x3vx + x3vy * x3vy);
    const k3 = kDrag * evalDrag(sp3, idx) * sp3;
    const ax3 = -k3 * x3vx + gx - 2 * (omY * x3vz - omZ * x3vy);
    const ay3 = -k3 * x3vy + gy - 2 * (omZ * x3vx - omX * x3vz);
    const az3 = -k3 * (x3vz - odeWindFps) - 2 * (omX * x3vy - omY * x3vx);

    const x4vx = vx + dt * ax3, x4vy = vy + dt * ay3, x4vz = vz + dt * az3;
    const sp4 = Math.sqrt(x4vx * x4vx + x4vy * x4vy);
    const k4 = kDrag * evalDrag(sp4, idx) * sp4;
    const ax4 = -k4 * x4vx + gx - 2 * (omY * x4vz - omZ * x4vy);
    const ay4 = -k4 * x4vy + gy - 2 * (omZ * x4vx - omX * x4vz);
    const az4 = -k4 * (x4vz - odeWindFps) - 2 * (omX * x4vy - omY * x4vx);

    const nextVx = vx + sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
    const nextVy = vy + sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
    const nextVz = vz + sixthDt * (az1 + 2 * az2 + 2 * az3 + az4);

    if (firstOrderPos) {
      X += nextVx * dt;
      Y += nextVy * dt;
      Z += nextVz * dt;
    } else {
      X += sixthDt * (vx + 2 * x2vx + 2 * x3vx + x4vx);
      Y += sixthDt * (vy + 2 * x2vy + 2 * x3vy + x4vy);
      Z += sixthDt * (vz + 2 * x2vz + 2 * x3vz + x4vz);
    }
    vx = nextVx;
    vy = nextVy;
    vz = nextVz;

    const s = X * cosPhi + Y * sinPhi;
    const t = step * dt;

    if (out.length < nRanges && rangesM[out.length] * FT_PER_M <= s) {
      const prevPathCm = (-prevX * sinPhi + prevY * cosPhi - sightFt) * CM_PER_FT;
      const nextPathCm = (-X * sinPhi + Y * cosPhi - sightFt) * CM_PER_FT;
      const prevSpeedMps = Math.sqrt(prevVx * prevVx + prevVy * prevVy) / FT_PER_M;
      const nextSpeedMps = Math.sqrt(vx * vx + vy * vy) / FT_PER_M;
      const prevAlongMps = (prevVx * cosPhi + prevVy * sinPhi) / FT_PER_M;
      const nextAlongMps = (vx * cosPhi + vy * sinPhi) / FT_PER_M;
      const prevLateralCm = prevZ * CM_PER_FT;
      const nextLateralCm = Z * CM_PER_FT;
      const prevWindCm = lagWindModel ? crosswindFps * (prevT - prevS / muzzleAlongFps) * CM_PER_FT : prevLateralCm;
      const nextWindCm = lagWindModel ? crosswindFps * (t - s / muzzleAlongFps) * CM_PER_FT : nextLateralCm;
      const ds = s - prevS;
      const pathSlope = (nextPathCm - prevPathCm) / (ds * CM_PER_FT);
      const speedSlope = (nextSpeedMps - prevSpeedMps) / (ds / FT_PER_M);
      const windSlope = (nextWindCm - prevWindCm) / (ds * CM_PER_FT);
      const lateralSlope = (nextLateralCm - prevLateralCm) / (ds * CM_PER_FT);

      while (out.length < nRanges && rangesM[out.length] * FT_PER_M <= s) {
        const frac = (rangesM[out.length] * FT_PER_M - prevS) / ds;
        out.push({
          pathCm: prevPathCm + frac * (nextPathCm - prevPathCm),
          speedMps: prevSpeedMps + frac * (nextSpeedMps - prevSpeedMps),
          alongMps: prevAlongMps + frac * (nextAlongMps - prevAlongMps),
          tofSec: prevT + frac * (t - prevT),
          windCm: prevWindCm + frac * (nextWindCm - prevWindCm),
          lateralCm: prevLateralCm + frac * (nextLateralCm - prevLateralCm),
          pathSlope,
          speedSlope,
          windSlope,
          lateralSlope,
        });
      }
    }

    prevX = X;
    prevY = Y;
    prevZ = Z;
    prevVx = vx;
    prevVy = vy;
    prevS = s;
    prevT = t;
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
