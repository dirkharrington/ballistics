import { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE, ATMOSPHERE } from 'virtual:physics-tables';
import type {
  Bullet, TrajectoryParams, TrajectoryPoint, TrajectoryResult,
  DragTable, DragPoint, EffectiveDragModel, SolveBCParams, TruingMVParams, TruingBCParams,
} from './types.ts';
export type * from './types.ts';

import { TrajectoryInputError } from './errors.ts';
export { TrajectoryInputError } from './errors.ts';
import { DRAG_TABLE_LIMITS } from './drag-table-limits.ts';

// ── Physics constants (imperial unit system used by the RK4 engine) ───────────
const G_FPS2      = 32.174;
const DT_S        = 0.0005;
const MIN_VEL_FPS = 100;
const MPH_TO_FPS  = 1.46667;
const G_PER_LB    = 453.592;

/**
 * Converts a reference drag coefficient to retardation (ADR 011):
 *   a [ft/s²] = rhoRatio · CD_TO_RETARD · Cd(M) · v² / BC[lb/in²]
 * CD_TO_RETARD = ρ₀·π/(8·144), ρ₀ = 0.0764742 lb/ft³ (ICAO sea level). @internal
 */
export const CD_TO_RETARD = 2.08551e-4;
/** Upper λ·Δt bound for RK4 integration stability; throw when exceeded (ADR 011 §3.9). @internal */
export const STABILITY_LIMIT = 0.5;

// ── Coriolis deflection ───────────────────────────────────────────────────────
const EARTH_OMEGA_RADS = 7.2921e-5;

// ── Spin drift (Miller stability + Litz drift) ────────────────────────────────
const MM_PER_INCH  = 25.4;
// Keep 0.0648 (Miller textbook constant) rather than 0.06479891 so tests/fixtures/spa1-golden.json remains bit-identical.
const MILLER_G_PER_GRAIN = 0.0648;
const MILLER_K     = 30;
const LENGTH_CAL   = 4.5;   // fixed bullet length in calibers (SH-1 judgement call; modern match bullets are 4.0–5.0)

// ── Conversion constants ──────────────────────────────────────────────────────
const FPS_PER_MPS = 3.28084;

/** Speed of sound (fps) at ambient temperature — same formula as app/mach.js speedOfSound(). */
export function soundSpeedFps(tempC: number): number {
  return 331.3 * Math.sqrt(1 + tempC / 273.15) * FPS_PER_MPS;
}
const FT_PER_M    = 3.28084;
const M_PER_YARD  = 0.9144;
const CM_PER_INCH = 2.54;
const J_PER_FTLB  = 1.35582;
const MPH_PER_KPH = 0.621371;

/** Zero-angle bracket limits (rad). @internal */
export const ZERO_ANGLE_MIN = -0.05;
/** Zero-angle bracket upper limit (rad, 28.6°). @internal */
export const ZERO_ANGLE_MAX = 0.5;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function validate(bullet: Bullet, params: TrajectoryParams): void {
  if (!isFiniteNumber(bullet.bulletWeightGrams) || !(bullet.bulletWeightGrams > 0))
    throw new TrajectoryInputError('bullet.bulletWeightGrams', 'a finite number greater than 0');
  if (!isFiniteNumber(bullet.muzzleVelocityMps) || !(bullet.muzzleVelocityMps > 0))
    throw new TrajectoryInputError('bullet.muzzleVelocityMps', 'a finite number greater than 0');
  if (!isFiniteNumber(bullet.ballisticCoefficient) || !(bullet.ballisticCoefficient > 0))
    throw new TrajectoryInputError('bullet.ballisticCoefficient', 'a finite number greater than 0');
  if (!isFiniteNumber(params.zeroRangeMeters) || !(params.zeroRangeMeters > 0) || !(params.zeroRangeMeters <= 3000))
    throw new TrajectoryInputError('zeroRangeMeters', 'a finite number greater than 0 and at most 3000');
  if (!isFiniteNumber(params.maxRangeMeters) || !(params.maxRangeMeters > 0) || !(params.maxRangeMeters <= 5000))
    throw new TrajectoryInputError('maxRangeMeters', 'a finite number greater than 0 and at most 5000');
  if (!isFiniteNumber(params.stepMeters) || !(params.stepMeters > 0) || !(params.stepMeters <= 500))
    throw new TrajectoryInputError('stepMeters', 'a finite number greater than 0 and at most 500');
  if (!isFiniteNumber(params.windSpeedKph) || !(params.windSpeedKph >= 0))
    throw new TrajectoryInputError('windSpeedKph', 'a finite number of at least 0');
  if (!isFiniteNumber(params.altitudeMeters) || !(params.altitudeMeters >= 0))
    throw new TrajectoryInputError('altitudeMeters', 'a finite number of at least 0');
  if (!isFiniteNumber(params.temperatureC) || !(params.temperatureC >= -50) || !(params.temperatureC <= 60))
    throw new TrajectoryInputError('temperatureC', 'a finite number between -50 and 60');
  if (params.windDirectionDeg != null) {
    if (!isFiniteNumber(params.windDirectionDeg) || !(params.windDirectionDeg >= 0) || !(params.windDirectionDeg <= 360))
      throw new TrajectoryInputError('windDirectionDeg', 'a finite number between 0 and 360');
  }
  if (params.sightHeightMm != null) {
    if (!isFiniteNumber(params.sightHeightMm) || !(params.sightHeightMm <= 150))
      throw new TrajectoryInputError('sightHeightMm', 'a finite number of at most 150');
  }
  if (params.shootingAngleDegrees != null) {
    if (!isFiniteNumber(params.shootingAngleDegrees) || !(params.shootingAngleDegrees >= -45) || !(params.shootingAngleDegrees <= 45))
      throw new TrajectoryInputError('shootingAngleDegrees', 'a finite number between -45 and 45');
  }
  if (params.twistRateInchesPerTurn != null) {
    if (!isFiniteNumber(params.twistRateInchesPerTurn) || !(params.twistRateInchesPerTurn >= 1) || !(params.twistRateInchesPerTurn <= 100))
      throw new TrajectoryInputError('twistRateInchesPerTurn', 'a finite number between 1 and 100');
    if (!isFiniteNumber(bullet.bulletDiameterMm) || !(bullet.bulletDiameterMm >= 1) || !(bullet.bulletDiameterMm <= 30))
      throw new TrajectoryInputError('bullet.bulletDiameterMm', 'a finite number between 1 and 30');
  }
  if (params.latitudeDeg != null) {
    if (!isFiniteNumber(params.latitudeDeg) || !(params.latitudeDeg >= -90) || !(params.latitudeDeg <= 90))
      throw new TrajectoryInputError('latitudeDeg', 'a finite number between -90 and 90');
  }
  if (params.azimuthDeg != null) {
    if (!isFiniteNumber(params.azimuthDeg) || !(params.azimuthDeg >= 0) || !(params.azimuthDeg <= 360))
      throw new TrajectoryInputError('azimuthDeg', 'a finite number between 0 and 360');
  }
  if (params.pressureHpa != null) {
    if (!isFiniteNumber(params.pressureHpa) || !(params.pressureHpa >= 500) || !(params.pressureHpa <= 1100))
      throw new TrajectoryInputError('pressureHpa', 'a finite number between 500 and 1100');
  }
  if (params.humidityPercent != null) {
    if (!isFiniteNumber(params.humidityPercent) || !(params.humidityPercent >= 0) || !(params.humidityPercent <= 100))
      throw new TrajectoryInputError('humidityPercent', 'a finite number between 0 and 100');
  }
  if (params.includeEotvos != null) {
    if (typeof params.includeEotvos !== 'boolean')
      throw new TrajectoryInputError('includeEotvos', 'a boolean');
  }
  const table = params.customDragTable;
  if (table != null) {
    // Rule 1: must be an array
    if (!Array.isArray(table))
      throw new TrajectoryInputError('customDragTable', 'an array of { mach, cd } points');
    // Empty array means "absent" — no further validation needed
    if (table.length > 0) {
      // Rule 2: length 3–100
      if (!(table.length >= DRAG_TABLE_LIMITS.minPoints) || !(table.length <= DRAG_TABLE_LIMITS.maxPoints))
        throw new TrajectoryInputError('customDragTable', `between ${DRAG_TABLE_LIMITS.minPoints} and ${DRAG_TABLE_LIMITS.maxPoints} points`);
      // Rule 3: mach values [0, 5]
      for (const p of table) {
        if (!(isFiniteNumber(p?.mach) && p.mach >= DRAG_TABLE_LIMITS.machMin && p.mach <= DRAG_TABLE_LIMITS.machMax))
          throw new TrajectoryInputError('customDragTable', `mach values between ${DRAG_TABLE_LIMITS.machMin} and ${DRAG_TABLE_LIMITS.machMax}`);
      }
      // Rule 4: cd values [0.001, 2]
      for (const p of table) {
        if (!(isFiniteNumber(p?.cd) && p.cd >= DRAG_TABLE_LIMITS.cdMin && p.cd <= DRAG_TABLE_LIMITS.cdMax))
          throw new TrajectoryInputError('customDragTable', `cd values between ${DRAG_TABLE_LIMITS.cdMin} and ${DRAG_TABLE_LIMITS.cdMax}`);
      }
      // Rule 5: strictly increasing fps values (guards against ULP-collapse divide-by-zero)
      const soundFps = soundSpeedFps(params.temperatureC);
      for (let i = 1; i < table.length; i++) {
        if (!(table[i]!.mach * soundFps > table[i - 1]!.mach * soundFps))
          throw new TrajectoryInputError('customDragTable', 'strictly increasing mach values');
      }
      // Rule 6: at least one mach <= 0.5
      if (!table.some(p => p.mach <= DRAG_TABLE_LIMITS.lowMachThreshold))
        throw new TrajectoryInputError('customDragTable', `at least one point with mach <= ${DRAG_TABLE_LIMITS.lowMachThreshold}`);
      // Rule 7: at least one mach >= 2.0
      if (!table.some(p => p.mach >= DRAG_TABLE_LIMITS.highMachThreshold))
        throw new TrajectoryInputError('customDragTable', 'at least one point with mach >= 2.0');
      // V3: custom table requires valid bulletDiameterMm
      if (!isFiniteNumber(bullet.bulletDiameterMm) || !(bullet.bulletDiameterMm >= 1) || !(bullet.bulletDiameterMm <= 30))
        throw new TrajectoryInputError('bullet.bulletDiameterMm', 'a finite number between 1 and 30');
    }
  }
  // V1: G7 BC when present must be finite and > 0
  if (bullet.ballisticCoefficientG7 != null) {
    if (!isFiniteNumber(bullet.ballisticCoefficientG7) || !(bullet.ballisticCoefficientG7 > 0))
      throw new TrajectoryInputError('bullet.ballisticCoefficientG7', 'a finite number greater than 0');
  }
  // V2: G5 BC when present must be finite and > 0
  if (bullet.ballisticCoefficientG5 != null) {
    if (!isFiniteNumber(bullet.ballisticCoefficientG5) || !(bullet.ballisticCoefficientG5 > 0))
      throw new TrajectoryInputError('bullet.ballisticCoefficientG5', 'a finite number greater than 0');
  }
}

/**
 * Converts a Mach→C_d table to the engine's `[velocity fps, C_d]` `DragTable`.
 * Used for both the standard G1/G5/G7 tables and user custom tables.
 * Drag is `CD_TO_RETARD · rho · C_d · v² / BC` (ADR 011). @internal
 */
export function toDragTable(points: readonly DragPoint[], soundFps: number): DragTable {
  return points.map(p => [p.mach * soundFps, p.cd] as const);
}

/**
 * Flat typed-array drag table for zero-allocation O(1)-amortized RK4 lookups (PERF-15).
 * @internal
 */
interface CompiledDragTable {
  readonly v: Float64Array;
  readonly f: Float64Array;
  readonly dv: Float64Array;
  readonly df: Float64Array;
  readonly slope: Float64Array;
  readonly last: number;
}

/** @internal */
export function compileDragTable(table: DragTable): CompiledDragTable {
  const n     = table.length;
  const v     = new Float64Array(n);
  const f     = new Float64Array(n);
  const dv    = new Float64Array(n);
  const df    = new Float64Array(n);
  const slope = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    v[i] = table[i]![0];
    f[i] = table[i]![1];
    if (i > 0) {
      dv[i]    = v[i]! - v[i - 1]!;
      df[i]    = f[i]! - f[i - 1]!;
      slope[i] = df[i]! / dv[i]!;
    }
  }
  return { v, f, dv, df, slope, last: n - 1 };
}

const _compiledCache = new WeakMap<DragTable, CompiledDragTable>();

function getCompiledDragTable(table: DragTable): CompiledDragTable {
  let compiled = _compiledCache.get(table);
  if (!compiled) {
    compiled = compileDragTable(table);
    _compiledCache.set(table, compiled);
  }
  return compiled;
}

type ReferenceDragModel = Exclude<EffectiveDragModel, 'custom'>;   // 'G1' | 'G5' | 'G7'

const REFERENCE_CD: Readonly<Record<ReferenceDragModel, readonly DragPoint[]>> = {
  G1: G1_CD_TABLE, G5: G5_CD_TABLE, G7: G7_CD_TABLE,
};

/** Returns the maximum cd in a DragPoint array. Computed once at module load for V4. @internal */
function maxCd(points: readonly DragPoint[]): number {
  let m = 0;
  for (const p of points) if (p.cd > m) m = p.cd;
  return m;
}

const MAX_CD_REF: Readonly<Record<ReferenceDragModel, number>> = {
  G1: maxCd(REFERENCE_CD.G1),
  G5: maxCd(REFERENCE_CD.G5),
  G7: maxCd(REFERENCE_CD.G7),
};

const _refMemo = new Map<ReferenceDragModel, { readonly soundFps: number; readonly table: DragTable }>();

/**
 * fps-keyed DragTable [mach × soundFps, Cd] for a standard reference model (ADR 011).
 * One-entry memo per model: the same (model, soundFps) returns the SAME array object,
 * so the WeakMap compile cache hits across runs at one temperature. @internal
 */
export function referenceDragTable(model: ReferenceDragModel, soundFps: number): DragTable {
  const hit = _refMemo.get(model);
  if (hit !== undefined && hit.soundFps === soundFps) return hit.table;
  const table = toDragTable(REFERENCE_CD[model], soundFps);
  _refMemo.set(model, { soundFps, table });
  return table;
}

/**
 * Updates a local bracket index in O(1) amortized time for monotonic speed trajectories.
 * Returns smallest i in [1, ct.last] with ct.v[i] >= v (clamped to [1, ct.last]).
 * @internal
 */
export function findBracket(v: number, ct: CompiledDragTable, idx: number): number {
  const vArr = ct.v;
  if (v <= vArr[0]!) return 1;
  if (v >= vArr[ct.last]!) return ct.last;
  while (idx > 1 && v <= vArr[idx - 1]!) idx--;
  while (idx < ct.last && v > vArr[idx]!) idx++;
  return idx;
}

/** @internal */
export function airDensityRatio(altFt: number, tempF: number): number {
  const stdTemp    = ATMOSPHERE.stdTempF - ATMOSPHERE.lapseRatePer1000Ft * (altFt / 1000);
  const tempRatio  = (ATMOSPHERE.rankineOffset + stdTemp) / (ATMOSPHERE.rankineOffset + tempF);
  const pressRatio = Math.pow(1 - ATMOSPHERE.pressureCoeff * altFt, ATMOSPHERE.pressureExp);
  return pressRatio * tempRatio;
}

/**
 * Station air density ratio relative to ICAO sea-level standard dry air (ENH-2).
 * Falls back verbatim to `airDensityRatio` when both pressureHpa and humidityPercent are null/undefined.
 * @internal
 */
export function stationAirDensityRatio(
  altFt: number,
  tempF: number,
  pressureHpa?: number | null,
  humidityPercent?: number | null
): number {
  if (pressureHpa == null && humidityPercent == null) {
    return airDensityRatio(altFt, tempF);
  }
  const tempC = (tempF - 32) * 5 / 9;
  const tempK = tempC + 273.15;
  const pPa = pressureHpa != null
    ? pressureHpa * 100
    : 101325 * Math.pow(1 - ATMOSPHERE.pressureCoeff * altFt, ATMOSPHERE.pressureExp);
  const rh = (humidityPercent ?? 0) / 100;
  const esPa = 610.78 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const pv = Math.min(rh * esPa, pPa * 0.99);
  const pd = pPa - pv;
  const rhoActual = pd / (287.058 * tempK) + pv / (461.495 * tempK);
  const rhoSeaLevel = 101325 / (287.058 * 288.15);
  return rhoActual / rhoSeaLevel;
}

/** Miller twist-rule gyroscopic stability factor with a fixed length of LENGTH_CAL calibers. @internal */
export function stabilityFactor(diameterMm: number, weightGrams: number, twistIn: number): number {
  const dIn      = diameterMm / MM_PER_INCH;
  const massGr   = weightGrams / MILLER_G_PER_GRAIN;
  const twistCal = twistIn / dIn;
  return (MILLER_K * massGr) /
         (twistCal * twistCal * dIn * dIn * dIn * LENGTH_CAL * (1 + LENGTH_CAL * LENGTH_CAL));
}

/** Litz empirical spin drift, in INCHES, at time of flight tofSec. @internal */
export function spinDriftInches(sg: number, tofSec: number): number {
  return 1.25 * (sg + 1.2) * Math.pow(tofSec, 1.83);
}

/** Per-point add-ons computed alongside the RK4 samples. @internal */
interface PointExtras {
  /** Gyroscopic stability factor. null/undefined = spin drift disabled (spinDriftCm = 0). */
  readonly stabilityFactor?: number | null;
  /** 2·Ω·sin(lat), 1/s. null/undefined = Coriolis disabled (key omitted). */
  readonly coriolisK?: number | null;
  /** 2·Ω·cos(lat)·cos(az), 1/s: the sideways term from vertical velocity. Used only when coriolisK is set; null/undefined = 0. */
  readonly coriolisWK?: number | null;
  /** 2·Ω·cos(lat)·sin(az), 1/s. null/undefined = Eötvös disabled (key omitted). */
  readonly eotvosK?: number | null;
}

/** Sectional density in lb/in² (form factor 1). Used as the drag divisor for custom Cd curves (ADR 011, Q2). @internal */
export function sectionalDensityLbIn2(weightGrams: number, diameterMm: number): number {
  const dIn = diameterMm / MM_PER_INCH;
  return (weightGrams / G_PER_LB) / (dIn * dIn);
}

/**
 * Resolves the effective drag model and the divisor in `kDrag = CD_TO_RETARD·rho/divisor` (ADR 011).
 * Order: custom table → sectional density; G7 + numeric G7 BC → G7; G5 + numeric G5 BC → G5; otherwise G1 + G1 BC.
 * @internal
 */
export function resolveDrag(bullet: Bullet, params: TrajectoryParams): { model: EffectiveDragModel; divisor: number } {
  const custom = params.customDragTable;
  if (custom != null && custom.length > 0)
    return { model: 'custom', divisor: sectionalDensityLbIn2(bullet.bulletWeightGrams, bullet.bulletDiameterMm) };
  if (params.dragModel === 'G7' && bullet.ballisticCoefficientG7 != null)
    return { model: 'G7', divisor: bullet.ballisticCoefficientG7 };
  if (params.dragModel === 'G5' && bullet.ballisticCoefficientG5 != null)
    return { model: 'G5', divisor: bullet.ballisticCoefficientG5 };
  return { model: 'G1', divisor: bullet.ballisticCoefficient };
}

function evalHeightAtZero(
  angle: number, mvFps: number, kDrag: number, zeroFt: number,
  ct: CompiledDragTable, startIdx: number
): number {
  const vArr     = ct.v;
  const fArr     = ct.f;
  const slopeArr = ct.slope;
  const last     = ct.last;
  const vMin     = vArr[0]!;
  const vMax     = vArr[last]!;
  const fMin     = fArr[0]!;
  const fMax     = fArr[last]!;

  const halfDt  = 0.5 * DT_S;
  const sixthDt = DT_S / 6;
  let vx = mvFps * Math.cos(angle), vy = mvFps * Math.sin(angle);
  let x = 0, y = 0;
  let prevX = 0, prevY = 0;
  let idx = startIdx;

  while (x < zeroFt) {
    const v1 = Math.sqrt(vx * vx + vy * vy);
    // horizontal-speed stop: guarantees termination under terminal-velocity fall (ADR 011)
    if (vx < 50) break;
    prevX = x;
    prevY = y;
    let drag1: number;
    if (v1 <= vMin) { idx = 1; drag1 = fMin; }
    else if (v1 >= vMax) { idx = last; drag1 = fMax; }
    else {
      while (idx > 1 && v1 <= vArr[idx - 1]!) idx--;
      while (idx < last && v1 > vArr[idx]!) idx++;
      drag1 = fArr[idx - 1]! + (v1 - vArr[idx - 1]!) * slopeArr[idx]!;
    }
    const k1  = drag1 * kDrag * v1;
    const ax1 = -vx * k1;
    const ay1 = -vy * k1 - G_FPS2;

    const vx2 = vx + halfDt * ax1, vy2 = vy + halfDt * ay1;
    const v2  = Math.sqrt(vx2 * vx2 + vy2 * vy2);
    let i2 = idx, drag2: number;
    if (v2 <= vMin) { drag2 = fMin; }
    else if (v2 >= vMax) { drag2 = fMax; }
    else {
      while (i2 > 1 && v2 <= vArr[i2 - 1]!) i2--;
      while (i2 < last && v2 > vArr[i2]!) i2++;
      drag2 = fArr[i2 - 1]! + (v2 - vArr[i2 - 1]!) * slopeArr[i2]!;
    }
    const k2  = drag2 * kDrag * v2;
    const ax2 = -vx2 * k2;
    const ay2 = -vy2 * k2 - G_FPS2;

    const vx3 = vx + halfDt * ax2, vy3 = vy + halfDt * ay2;
    const v3  = Math.sqrt(vx3 * vx3 + vy3 * vy3);
    let i3 = idx, drag3: number;
    if (v3 <= vMin) { drag3 = fMin; }
    else if (v3 >= vMax) { drag3 = fMax; }
    else {
      while (i3 > 1 && v3 <= vArr[i3 - 1]!) i3--;
      while (i3 < last && v3 > vArr[i3]!) i3++;
      drag3 = fArr[i3 - 1]! + (v3 - vArr[i3 - 1]!) * slopeArr[i3]!;
    }
    const k3  = drag3 * kDrag * v3;
    const ax3 = -vx3 * k3;
    const ay3 = -vy3 * k3 - G_FPS2;

    const vx4 = vx + DT_S * ax3, vy4 = vy + DT_S * ay3;
    const v4  = Math.sqrt(vx4 * vx4 + vy4 * vy4);
    let i4 = idx, drag4: number;
    if (v4 <= vMin) { drag4 = fMin; }
    else if (v4 >= vMax) { drag4 = fMax; }
    else {
      while (i4 > 1 && v4 <= vArr[i4 - 1]!) i4--;
      while (i4 < last && v4 > vArr[i4]!) i4++;
      drag4 = fArr[i4 - 1]! + (v4 - vArr[i4 - 1]!) * slopeArr[i4]!;
    }
    const k4  = drag4 * kDrag * v4;
    const ax4 = -vx4 * k4;
    const ay4 = -vy4 * k4 - G_FPS2;

    const dx = sixthDt * (vx + 2 * vx2 + 2 * vx3 + vx4);   // uses the PRE-update vx, vy
    const dy = sixthDt * (vy + 2 * vy2 + 2 * vy3 + vy4);
    vx += sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
    vy += sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
    x  += dx;
    y  += dy;
  }
  if (!(x >= zeroFt)) return Number.NEGATIVE_INFINITY;
  return prevY + (zeroFt - prevX) / (x - prevX) * (y - prevY);
}

function findZeroAngleCompiled(
  mvFps: number, kDrag: number, zeroFt: number,
  sightHtFt: number, ct: CompiledDragTable, startIdx: number,
  hintAngle?: number
): number {
  let lo = ZERO_ANGLE_MIN, hi = 0.05;
  let hit = false;
  let xPrev = 0, fPrev = 0, xCurr = 0, fCurr = 0;

  // Vacuum parabola warm start when no hintAngle is supplied; otherwise start directly at hintAngle
  const estT = zeroFt / mvFps;
  const warm = hintAngle !== undefined
    ? hintAngle
    : Math.atan2(sightHtFt + 0.5 * G_FPS2 * estT * estT, zeroFt);
  if (warm >= ZERO_ANGLE_MIN && warm <= ZERO_ANGLE_MAX) {
    const f0 = evalHeightAtZero(warm, mvFps, kDrag, zeroFt, ct, startIdx) - sightHtFt;
    if (Math.abs(f0) <= 1e-9) return warm;
    // Slight over-relaxation (1.25x Newton) accounts for sub-unity dh/dtheta under drag so [warm, x1] brackets immediately
    const x1 = Math.min(ZERO_ANGLE_MAX, Math.max(ZERO_ANGLE_MIN, warm - 1.25 * (f0 / zeroFt)));
    const f1 = evalHeightAtZero(x1, mvFps, kDrag, zeroFt, ct, startIdx) - sightHtFt;
    if (f0 < 0 && f1 >= 0) {
      lo = warm; hi = x1; hit = true;
      xPrev = warm; fPrev = f0; xCurr = x1; fCurr = f1;
    } else if (f1 < 0 && f0 >= 0) {
      lo = x1; hi = warm; hit = true;
      xPrev = warm; fPrev = f0; xCurr = x1; fCurr = f1;
    }
  }

  if (!hit) {
    let fLo = evalHeightAtZero(lo, mvFps, kDrag, zeroFt, ct, startIdx) - sightHtFt;
    if (fLo >= 0) return Number.NaN;
    let fHi = evalHeightAtZero(hi, mvFps, kDrag, zeroFt, ct, startIdx) - sightHtFt;
    while (fHi < 0 && hi < ZERO_ANGLE_MAX) {       // upward expansion 0.05 → 0.1 → 0.2 → 0.4 → 0.5
      lo = hi; fLo = fHi;
      hi = Math.min(hi * 2, ZERO_ANGLE_MAX);
      fHi = evalHeightAtZero(hi, mvFps, kDrag, zeroFt, ct, startIdx) - sightHtFt;
    }
    if (fHi < 0) return Number.NaN;
    xPrev = lo; fPrev = fLo; xCurr = hi; fCurr = fHi;
  }

  // True 2-point secant with bisection safeguard
  for (let i = 0; i < 64 && hi - lo > 1e-13; i++) {
    const margin = 1e-6 * (hi - lo);
    const secant = xCurr - fCurr * ((xCurr - xPrev) / (fCurr - fPrev));
    const mid = (secant > lo + margin && secant < hi - margin)
      ? secant
      : (lo + hi) / 2;
    const fMid = evalHeightAtZero(mid, mvFps, kDrag, zeroFt, ct, startIdx) - sightHtFt;
    if (Math.abs(fMid) <= 1e-9) { lo = hi = mid; break; }
    xPrev = xCurr; fPrev = fCurr;
    xCurr = mid;   fCurr = fMid;
    if (fMid < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** @internal */
export function findZeroAngleFps(
  mvFps: number, bc: number, rho: number, zeroFt: number,
  sightHtFt: number, dragTable: DragTable = referenceDragTable('G1', soundSpeedFps(15)),
  hintAngle?: number
): number {
  const ct       = getCompiledDragTable(dragTable);
  const kDrag    = CD_TO_RETARD * rho / bc;
  const startIdx = findBracket(mvFps, ct, ct.last);
  return findZeroAngleCompiled(mvFps, kDrag, zeroFt, sightHtFt, ct, startIdx, hintAngle);
}

/**
 * Integrates in the line-of-sight frame (ADR 012): x runs along the line of sight, y is
 * perpendicular to it, the muzzle is at (0, 0) and the line of sight is y = sightHtFt.
 * `angle` is the bore angle above the line of sight; `losAngleRad` is the line of sight's
 * angle above level (positive = uphill) and only rotates gravity. `dropCm` and `maxOrdIn`
 * are measured from the line of sight, so sightHtFt = 0 gives height above the muzzle.
 * @internal
 */
export function integrateTrajectoryFps(
  mvFps: number, angle: number, bc: number, rho: number,
  wLbs: number, windMph: number, maxRangeYd: number, stepYd: number,
  losAngleRad: number = 0, dragTable: DragTable = referenceDragTable('G1', soundSpeedFps(15)),
  extras: PointExtras = {},
  soundFps: number = soundSpeedFps(15),
  sightHtFt: number = 0
): { points: TrajectoryPoint[]; maxOrdIn: number; maxOrdRangeYd: number; supersonicLimYd: number } {
  const ct       = getCompiledDragTable(dragTable);
  const vArr     = ct.v;
  const fArr     = ct.f;
  const slopeArr = ct.slope;
  const last     = ct.last;
  const vMin     = vArr[0]!;
  const vMax     = vArr[last]!;
  const fMin     = fArr[0]!;
  const fMax     = fArr[last]!;

  const kDrag         = CD_TO_RETARD * rho / bc;
  const halfDt        = 0.5 * DT_S;
  const sixthDt       = DT_S / 6;
  const halfMassOverG = 0.5 * (wLbs / G_FPS2);
  // gravity resolved along and across the line of sight; level fire gives exactly (0, G_FPS2)
  const cosLos        = Math.cos(losAngleRad);
  const sinLos        = Math.sin(losAngleRad);
  const gAlong        = G_FPS2 * sinLos;
  const gPerp         = G_FPS2 * cosLos;
  const sg = extras.stabilityFactor ?? null;
  const ck  = extras.coriolisK ?? null;
  const cwk = extras.coriolisWK ?? 0;
  const ek  = extras.eotvosK ?? null;
  const corOn = ck != null;
  const eotOn = ek != null;
  // sideways forcing f = cA·vx + cB·vy (LOS-frame velocities), from 2Ω(sin λ·u_h − cos λ cos az·w)
  const cA = corOn ? ck * cosLos - cwk * sinLos : 0;
  const cB = corOn ? -ck * sinLos - cwk * cosLos : 0;
  let vx = mvFps * Math.cos(angle), vy = mvFps * Math.sin(angle);
  let x = 0, y = 0, t = 0;
  let cv = 0, cz = 0;   // sideways Coriolis velocity (ft/s) and position (ft), positive = right
  let ev = 0, ez = 0;   // Eötvös velocity and position perpendicular to the LOS (ft/s, ft), positive = high
  const points: TrajectoryPoint[] = [];
  let nextYd = 0;
  let maxPathFt = -sightHtFt, maxPathX = 0, supersonicLimYd = maxRangeYd;
  let supersonicLogged = false;
  const muzzleHorizFps = vx * cosLos - vy * sinLos;
  const windFps        = windMph * MPH_TO_FPS;
  let idx              = findBracket(mvFps, ct, last);
  const maxStopFt      = (maxRangeYd + stepYd) * 3;
  let done             = false;   // ENG-TRAIL-ROW: true once a row at or past maxRange has been emitted

  while (x <= maxStopFt || !done) {
    const rangeYd = x / 3;
    const vel     = Math.sqrt(vx * vx + vy * vy);

    if (!done && rangeYd >= nextYd - 0.01) {
      const energy    = halfMassOverG * vel * vel;
      const horizFt   = x * cosLos - y * sinLos;
      const vacuumTof = horizFt / muzzleHorizFps;
      const windDrift = windFps * (t - vacuumTof) * 12;
      const point: TrajectoryPoint = {
        rangeMeters:     Math.round(rangeYd * M_PER_YARD * 10) / 10,
        dropCm:          Math.round((y - sightHtFt) * 12 * CM_PER_INCH * 10) / 10 + 0,
        velocityMps:     Math.round(vel / FPS_PER_MPS * 10) / 10,
        energyJoules:    Math.round(energy * J_PER_FTLB * 10) / 10,
        windDriftCm:     Math.round(windDrift * CM_PER_INCH * 10) / 10 + 0,
        timeOfFlightSec: Math.round(t * 10000) / 10000,
        spinDriftCm:     sg == null ? 0 : Math.round(spinDriftInches(sg, t) * CM_PER_INCH * 10) / 10
      };
      if (ck != null) point.coriolisDeflectionCm = Math.round(cz * 12 * CM_PER_INCH * 10) / 10 + 0;
      if (ek != null) point.coriolisVerticalCm   = Math.round(ez * 12 * CM_PER_INCH * 10) / 10 + 0;
      points.push(point);
      if (rangeYd >= maxRangeYd - 0.01) done = true;
      nextYd += stepYd;
    }

    // peak path above the line of sight, checked at every integration step within maxRange
    if (rangeYd <= maxRangeYd && y - sightHtFt > maxPathFt) {
      maxPathFt = y - sightHtFt;
      maxPathX  = x;
    }

    if (!supersonicLogged && rangeYd <= maxRangeYd + stepYd && vel < soundFps) {
      supersonicLimYd = rangeYd;
      supersonicLogged = true;
    }

    let drag1: number;
    if (vel <= vMin) { idx = 1; drag1 = fMin; }
    else if (vel >= vMax) { idx = last; drag1 = fMax; }
    else {
      while (idx > 1 && vel <= vArr[idx - 1]!) idx--;
      while (idx < last && vel > vArr[idx]!) idx++;
      drag1 = fArr[idx - 1]! + (vel - vArr[idx - 1]!) * slopeArr[idx]!;
    }
    const k1  = drag1 * kDrag * vel;
    const ax1 = -vx * k1 - gAlong;
    const ay1 = -vy * k1 - gPerp;

    const vx2 = vx + halfDt * ax1, vy2 = vy + halfDt * ay1;
    const v2  = Math.sqrt(vx2 * vx2 + vy2 * vy2);
    let i2 = idx, drag2: number;
    if (v2 <= vMin) { drag2 = fMin; }
    else if (v2 >= vMax) { drag2 = fMax; }
    else {
      while (i2 > 1 && v2 <= vArr[i2 - 1]!) i2--;
      while (i2 < last && v2 > vArr[i2]!) i2++;
      drag2 = fArr[i2 - 1]! + (v2 - vArr[i2 - 1]!) * slopeArr[i2]!;
    }
    const k2  = drag2 * kDrag * v2;
    const ax2 = -vx2 * k2 - gAlong;
    const ay2 = -vy2 * k2 - gPerp;

    const vx3 = vx + halfDt * ax2, vy3 = vy + halfDt * ay2;
    const v3  = Math.sqrt(vx3 * vx3 + vy3 * vy3);
    let i3 = idx, drag3: number;
    if (v3 <= vMin) { drag3 = fMin; }
    else if (v3 >= vMax) { drag3 = fMax; }
    else {
      while (i3 > 1 && v3 <= vArr[i3 - 1]!) i3--;
      while (i3 < last && v3 > vArr[i3]!) i3++;
      drag3 = fArr[i3 - 1]! + (v3 - vArr[i3 - 1]!) * slopeArr[i3]!;
    }
    const k3  = drag3 * kDrag * v3;
    const ax3 = -vx3 * k3 - gAlong;
    const ay3 = -vy3 * k3 - gPerp;

    const vx4 = vx + DT_S * ax3, vy4 = vy + DT_S * ay3;
    const v4  = Math.sqrt(vx4 * vx4 + vy4 * vy4);
    let i4 = idx, drag4: number;
    if (v4 <= vMin) { drag4 = fMin; }
    else if (v4 >= vMax) { drag4 = fMax; }
    else {
      while (i4 > 1 && v4 <= vArr[i4 - 1]!) i4--;
      while (i4 < last && v4 > vArr[i4]!) i4++;
      drag4 = fArr[i4 - 1]! + (v4 - vArr[i4 - 1]!) * slopeArr[i4]!;
    }
    const k4  = drag4 * kDrag * v4;
    const ax4 = -vx4 * k4 - gAlong;
    const ay4 = -vy4 * k4 - gPerp;

    if (corOn) {
      const q1 = cA * vx  + cB * vy  - k1 * cv;
      const c2 = cv + halfDt * q1;
      const q2 = cA * vx2 + cB * vy2 - k2 * c2;
      const c3 = cv + halfDt * q2;
      const q3 = cA * vx3 + cB * vy3 - k3 * c3;
      const c4 = cv + DT_S * q3;
      const q4 = cA * vx4 + cB * vy4 - k4 * c4;
      cz += sixthDt * (cv + 2 * c2 + 2 * c3 + c4);
      cv += sixthDt * (q1 + 2 * q2 + 2 * q3 + q4);
    }
    if (eotOn) {
      const r1 = ek * vx  - k1 * ev;
      const e2 = ev + halfDt * r1;
      const r2 = ek * vx2 - k2 * e2;
      const e3 = ev + halfDt * r2;
      const r3 = ek * vx3 - k3 * e3;
      const e4 = ev + DT_S * r3;
      const r4 = ek * vx4 - k4 * e4;
      ez += sixthDt * (ev + 2 * e2 + 2 * e3 + e4);
      ev += sixthDt * (r1 + 2 * r2 + 2 * r3 + r4);
    }

    const dx = sixthDt * (vx + 2 * vx2 + 2 * vx3 + vx4);   // uses the PRE-update vx, vy
    const dy = sixthDt * (vy + 2 * vy2 + 2 * vy3 + vy4);
    vx += sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
    vy += sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
    x  += dx;
    y  += dy;
    t  += DT_S;
    // horizontal-speed stop: guarantees termination under terminal-velocity fall (ADR 011)
    if (vx < MIN_VEL_FPS) break;
  }

  return { points, maxOrdIn: maxPathFt * 12, maxOrdRangeYd: maxPathX / 3, supersonicLimYd };
}

function prepareSim(bullet: Bullet, params: TrajectoryParams) {
  validate(bullet, params);

  const soundFps = soundSpeedFps(params.temperatureC);
  const mvFps = bullet.muzzleVelocityMps * FPS_PER_MPS;
  const wLbs  = bullet.bulletWeightGrams / G_PER_LB;
  const rho   = stationAirDensityRatio(
    params.altitudeMeters * FT_PER_M,
    params.temperatureC * 9 / 5 + 32,
    params.pressureHpa,
    params.humidityPercent,
  );

  const { model: dragModel, divisor } = resolveDrag(bullet, params);
  const dragTable = dragModel === 'custom'
    ? toDragTable(params.customDragTable!, soundFps)
    : referenceDragTable(dragModel, soundFps);
  const ct = getCompiledDragTable(dragTable);

  // V4: RK4 stability guard (ADR 011 §3.9) — must run before zero finder
  const v4MaxCd = dragModel === 'custom'
    ? Math.max(...params.customDragTable!.map(r => r.cd))
    : MAX_CD_REF[dragModel as ReferenceDragModel];
  if (CD_TO_RETARD * rho * v4MaxCd * mvFps * DT_S / divisor > STABILITY_LIMIT) {
    const v4Field = dragModel === 'custom' ? 'bullet.bulletDiameterMm' : (
      dragModel === 'G7' ? 'bullet.ballisticCoefficientG7' :
      dragModel === 'G5' ? 'bullet.ballisticCoefficientG5' : 'bullet.ballisticCoefficient'
    );
    throw new TrajectoryInputError(v4Field,
      dragModel === 'custom'
        ? 'small enough relative to bullet weight for this muzzle velocity and drag table (integration stability)'
        : 'large enough for this muzzle velocity and drag model (integration stability)');
  }

  const sightHtFt = (params.sightHeightMm ?? 38.1) / 25.4 / 12;
  const losRad    = (params.shootingAngleDegrees ?? 0) * Math.PI / 180;
  // zeroed once, on level ground: the bore-to-sight angle does not depend on the shooting angle
  const zeroFt    = params.zeroRangeMeters * FT_PER_M;
  const startIdx  = findBracket(mvFps, ct, ct.last);
  const angle     = findZeroAngleCompiled(mvFps, CD_TO_RETARD * rho / divisor, zeroFt, sightHtFt, ct, startIdx);
  if (Number.isNaN(angle)) throw new TrajectoryInputError('zeroRangeMeters', 'within reach of this projectile (no launch angle between -0.05 and 0.5 rad zeroes it)');

  return { soundFps, mvFps, wLbs, rho, dragModel, divisor, dragTable, ct, sightHtFt, losRad, startIdx, angle };
}

export function simulate(bullet: Bullet, params: TrajectoryParams): TrajectoryResult {
  const { soundFps, mvFps, wLbs, rho, dragModel, divisor, dragTable, sightHtFt, losRad, angle } = prepareSim(bullet, params);

  const twist  = params.twistRateInchesPerTurn;
  const lat = params.latitudeDeg;
  const az  = params.azimuthDeg;
  const latRad = lat == null ? 0 : lat * Math.PI / 180;
  const azRad  = az  == null ? 0 : az  * Math.PI / 180;
  const coriolisOn = lat != null && az != null;
  const extras: PointExtras = {
    stabilityFactor: twist == null
      ? null
      : stabilityFactor(bullet.bulletDiameterMm, bullet.bulletWeightGrams, twist),
    coriolisK:  coriolisOn ? 2 * EARTH_OMEGA_RADS * Math.sin(latRad) : null,
    coriolisWK: coriolisOn ? 2 * EARTH_OMEGA_RADS * Math.cos(latRad) * Math.cos(azRad) : null,
    eotvosK:    params.includeEotvos === true && coriolisOn
      ? 2 * EARTH_OMEGA_RADS * Math.cos(latRad) * Math.sin(azRad)
      : null,
  };

  const totalWindMph  = params.windSpeedKph * MPH_PER_KPH;
  const windDirRad    = ((params.windDirectionDeg ?? 90) * Math.PI) / 180;
  // windDirectionDeg is where the wind comes FROM, relative to the line of fire (0 = headwind,
  // 90 = from the shooter's right). The integrator takes crosswind as positive toward the right,
  // and wind from the right blows the bullet left, hence the minus sign.
  const windMph       = -totalWindMph * Math.sin(windDirRad);
  const maxRangeYd = params.maxRangeMeters / M_PER_YARD;
  const stepYd     = params.stepMeters / M_PER_YARD;
  const { points, maxOrdIn, maxOrdRangeYd, supersonicLimYd } =
    integrateTrajectoryFps(mvFps, angle, divisor, rho, wLbs, windMph, maxRangeYd, stepYd, losRad, dragTable, extras, soundFps, sightHtFt);

  let densityAltitudeMeters: number;
  if (params.pressureHpa == null && params.humidityPercent == null) {
    const isa = 15 - 0.0065 * params.altitudeMeters;   // ISA temperature at altitude (°C/m lapse)
    densityAltitudeMeters = Math.round(params.altitudeMeters + 36.2 * (params.temperatureC - isa));
    // 36.2 = 118.8 ft/°C × 0.3048 m/ft
  } else {
    densityAltitudeMeters = Math.round((1 - Math.pow(rho, 1 / 4.255876)) / 2.25577e-5) + 0;
  }

  return {
    bullet,
    request:                params,
    points,
    maxOrdinateCm:          Math.round(maxOrdIn * CM_PER_INCH * 10) / 10 + 0,
    maxOrdinateRangeMeters: Math.round(maxOrdRangeYd * M_PER_YARD * 10) / 10,
    supersonicLimitMeters:  Math.round(supersonicLimYd * M_PER_YARD * 10) / 10,
    densityAltitudeMeters,
    dragModel
  };
}

function evalDropCmAtRangeCompiled(
  mvFps: number, bc: number, rho: number, zeroFt: number,
  sightHtFt: number, targetFt: number, ct: CompiledDragTable, startIdx: number,
  gAlong: number, gPerp: number, hintAngle?: number
): { dropCm: number; angle: number } | null {
  const kDrag     = CD_TO_RETARD * rho / bc;
  const angle     = findZeroAngleCompiled(mvFps, kDrag, zeroFt, sightHtFt, ct, startIdx, hintAngle);
  if (Number.isNaN(angle)) return null;
  const vArr      = ct.v;
  const fArr      = ct.f;
  const slopeArr  = ct.slope;
  const last      = ct.last;
  const vMin      = vArr[0]!;
  const vMax      = vArr[last]!;
  const fMin      = fArr[0]!;
  const fMax      = fArr[last]!;

  const halfDt    = 0.5 * DT_S;
  const sixthDt   = DT_S / 6;
  let vx = mvFps * Math.cos(angle), vy = mvFps * Math.sin(angle);
  let x = 0, y = 0;
  let prevX = 0, prevY = 0;
  let idx = startIdx;

  while (x < targetFt) {
    const vel = Math.sqrt(vx * vx + vy * vy);
    // horizontal-speed stop: guarantees termination under terminal-velocity fall (ADR 011)
    if (vx < MIN_VEL_FPS) return null;
    prevX = x;
    prevY = y;

    let drag1: number;
    if (vel <= vMin) { idx = 1; drag1 = fMin; }
    else if (vel >= vMax) { idx = last; drag1 = fMax; }
    else {
      while (idx > 1 && vel <= vArr[idx - 1]!) idx--;
      while (idx < last && vel > vArr[idx]!) idx++;
      drag1 = fArr[idx - 1]! + (vel - vArr[idx - 1]!) * slopeArr[idx]!;
    }
    const k1  = drag1 * kDrag * vel;
    const ax1 = -vx * k1 - gAlong;
    const ay1 = -vy * k1 - gPerp;

    const vx2 = vx + halfDt * ax1, vy2 = vy + halfDt * ay1;
    const v2  = Math.sqrt(vx2 * vx2 + vy2 * vy2);
    let i2 = idx, drag2: number;
    if (v2 <= vMin) { drag2 = fMin; }
    else if (v2 >= vMax) { drag2 = fMax; }
    else {
      while (i2 > 1 && v2 <= vArr[i2 - 1]!) i2--;
      while (i2 < last && v2 > vArr[i2]!) i2++;
      drag2 = fArr[i2 - 1]! + (v2 - vArr[i2 - 1]!) * slopeArr[i2]!;
    }
    const k2  = drag2 * kDrag * v2;
    const ax2 = -vx2 * k2 - gAlong;
    const ay2 = -vy2 * k2 - gPerp;

    const vx3 = vx + halfDt * ax2, vy3 = vy + halfDt * ay2;
    const v3  = Math.sqrt(vx3 * vx3 + vy3 * vy3);
    let i3 = idx, drag3: number;
    if (v3 <= vMin) { drag3 = fMin; }
    else if (v3 >= vMax) { drag3 = fMax; }
    else {
      while (i3 > 1 && v3 <= vArr[i3 - 1]!) i3--;
      while (i3 < last && v3 > vArr[i3]!) i3++;
      drag3 = fArr[i3 - 1]! + (v3 - vArr[i3 - 1]!) * slopeArr[i3]!;
    }
    const k3  = drag3 * kDrag * v3;
    const ax3 = -vx3 * k3 - gAlong;
    const ay3 = -vy3 * k3 - gPerp;

    const vx4 = vx + DT_S * ax3, vy4 = vy + DT_S * ay3;
    const v4  = Math.sqrt(vx4 * vx4 + vy4 * vy4);
    let i4 = idx, drag4: number;
    if (v4 <= vMin) { drag4 = fMin; }
    else if (v4 >= vMax) { drag4 = fMax; }
    else {
      while (i4 > 1 && v4 <= vArr[i4 - 1]!) i4--;
      while (i4 < last && v4 > vArr[i4]!) i4++;
      drag4 = fArr[i4 - 1]! + (v4 - vArr[i4 - 1]!) * slopeArr[i4]!;
    }
    const k4  = drag4 * kDrag * v4;
    const ax4 = -vx4 * k4 - gAlong;
    const ay4 = -vy4 * k4 - gPerp;

    const dx = sixthDt * (vx + 2 * vx2 + 2 * vx3 + vx4);   // uses the PRE-update vx, vy
    const dy = sixthDt * (vy + 2 * vy2 + 2 * vy3 + vy4);
    vx += sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
    vy += sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
    x  += dx;
    y  += dy;
  }

  const frac = (targetFt - prevX) / (x - prevX);
  const yAtTarget = prevY + frac * (y - prevY);
  return {
    dropCm: (yAtTarget - sightHtFt) * 12 * CM_PER_INCH,
    angle,
  };
}

/**
 * Zero-allocation `[rangeMeters, energyJoules]` stream for Effective Range (S25-8).
 * Avoids building full `TrajectoryPoint` objects or computing drop/wind/spin/Coriolis fields.
 */
export function simulateEnergyProfile(bullet: Bullet, params: TrajectoryParams): Float64Array<ArrayBuffer> {
  const { mvFps, wLbs, rho, divisor, ct, losRad, startIdx, angle } = prepareSim(bullet, params);

  const maxRangeYd = params.maxRangeMeters / M_PER_YARD;
  const stepYd     = params.stepMeters / M_PER_YARD;
  const estSamples = Math.ceil(maxRangeYd / stepYd) + 4;
  const buf = new Float64Array(estSamples * 2);
  let len = 0;

  const vArr     = ct.v, fArr = ct.f, slopeArr = ct.slope, last = ct.last;
  const vMin     = vArr[0]!, vMax = vArr[last]!, fMin = fArr[0]!, fMax = fArr[last]!;
  const kDrag    = CD_TO_RETARD * rho / divisor;
  const halfDt   = 0.5 * DT_S;
  const sixthDt  = DT_S / 6;
  const energyFactor = 0.5 * (wLbs / G_FPS2) * J_PER_FTLB;
  const gAlong   = G_FPS2 * Math.sin(losRad);
  const gPerp    = G_FPS2 * Math.cos(losRad);

  let vx = mvFps * Math.cos(angle), vy = mvFps * Math.sin(angle);
  let x = 0, y = 0;
  let nextYd = 0;
  let idx = startIdx;
  const maxStopFt = (maxRangeYd + stepYd) * 3;
  let done = false;

  while (x <= maxStopFt || !done) {
    const rangeYd = x / 3;
    const vel     = Math.sqrt(vx * vx + vy * vy);

    if (!done && rangeYd >= nextYd - 0.01) {
      buf[len++] = Math.round(rangeYd * M_PER_YARD * 10) / 10;
      buf[len++] = Math.round(energyFactor * vel * vel * 10) / 10;
      if (rangeYd >= maxRangeYd - 0.01) done = true;
      nextYd += stepYd;
    }

    let drag1: number;
    if (vel <= vMin) { idx = 1; drag1 = fMin; }
    else if (vel >= vMax) { idx = last; drag1 = fMax; }
    else {
      while (idx > 1 && vel <= vArr[idx - 1]!) idx--;
      while (idx < last && vel > vArr[idx]!) idx++;
      drag1 = fArr[idx - 1]! + (vel - vArr[idx - 1]!) * slopeArr[idx]!;
    }
    const k1  = drag1 * kDrag * vel;
    const ax1 = -vx * k1 - gAlong;
    const ay1 = -vy * k1 - gPerp;

    const vx2 = vx + halfDt * ax1, vy2 = vy + halfDt * ay1;
    const v2  = Math.sqrt(vx2 * vx2 + vy2 * vy2);
    let i2 = idx, drag2: number;
    if (v2 <= vMin) { drag2 = fMin; }
    else if (v2 >= vMax) { drag2 = fMax; }
    else {
      while (i2 > 1 && v2 <= vArr[i2 - 1]!) i2--;
      while (i2 < last && v2 > vArr[i2]!) i2++;
      drag2 = fArr[i2 - 1]! + (v2 - vArr[i2 - 1]!) * slopeArr[i2]!;
    }
    const k2  = drag2 * kDrag * v2;
    const ax2 = -vx2 * k2 - gAlong;
    const ay2 = -vy2 * k2 - gPerp;

    const vx3 = vx + halfDt * ax2, vy3 = vy + halfDt * ay2;
    const v3  = Math.sqrt(vx3 * vx3 + vy3 * vy3);
    let i3 = idx, drag3: number;
    if (v3 <= vMin) { drag3 = fMin; }
    else if (v3 >= vMax) { drag3 = fMax; }
    else {
      while (i3 > 1 && v3 <= vArr[i3 - 1]!) i3--;
      while (i3 < last && v3 > vArr[i3]!) i3++;
      drag3 = fArr[i3 - 1]! + (v3 - vArr[i3 - 1]!) * slopeArr[i3]!;
    }
    const k3  = drag3 * kDrag * v3;
    const ax3 = -vx3 * k3 - gAlong;
    const ay3 = -vy3 * k3 - gPerp;

    const vx4 = vx + DT_S * ax3, vy4 = vy + DT_S * ay3;
    const v4  = Math.sqrt(vx4 * vx4 + vy4 * vy4);
    let i4 = idx, drag4: number;
    if (v4 <= vMin) { drag4 = fMin; }
    else if (v4 >= vMax) { drag4 = fMax; }
    else {
      while (i4 > 1 && v4 <= vArr[i4 - 1]!) i4--;
      while (i4 < last && v4 > vArr[i4]!) i4++;
      drag4 = fArr[i4 - 1]! + (v4 - vArr[i4 - 1]!) * slopeArr[i4]!;
    }
    const k4  = drag4 * kDrag * v4;
    const ax4 = -vx4 * k4 - gAlong;
    const ay4 = -vy4 * k4 - gPerp;

    const dx = sixthDt * (vx + 2 * vx2 + 2 * vx3 + vx4);
    const dy = sixthDt * (vy + 2 * vy2 + 2 * vy3 + vy4);
    vx += sixthDt * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
    vy += sixthDt * (ay1 + 2 * ay2 + 2 * ay3 + ay4);
    x  += dx;
    y  += dy;
    if (vx < MIN_VEL_FPS) break;
  }

  return buf.slice(0, len);
}

/**
 * Lightweight single-scalar evaluation of the path relative to the line of sight at targetFt,
 * on level fire, for BC back-calculation (PERF-17).
 * Avoids allocating TrajectoryPoint objects or computing unused spin/Coriolis/energy fields.
 * @internal
 */
export function evalDropCmAtRange(
  mvFps: number, bc: number, rho: number, zeroFt: number,
  sightHtFt: number, targetFt: number, dragTable: DragTable, startIdx: number,
  hintAngle?: number
): { dropCm: number; angle: number } | null {
  return evalDropCmAtRangeCompiled(
    mvFps, bc, rho, zeroFt, sightHtFt, targetFt, getCompiledDragTable(dragTable), startIdx, 0, G_FPS2, hintAngle,
  );
}

/** Zero range assumed by the BC back-calculator (m). */
const SOLVE_BC_ZERO_M = 100;
/** Largest rangeM (m) the BC back-calculator accepts: the engine's maxRangeMeters limit. */
const SOLVE_BC_MAX_RANGE_M = 5000;
/** Largest altM (m) the BC back-calculator accepts: the app's altitude limit (url-state.js). */
const SOLVE_BC_MAX_ALT_M = 10000;
/**
 * Path error (cm) at which the BC back-calculator stops early. The line-of-sight path depends on
 * the zero angle, whose solver leaves about 1.5e-7 cm of noise at 500 m; this is about 1000 times
 * that floor and under 1e-6 in BC, far below the 4-dp rounding of the result.
 */
const SOLVE_BC_PATH_TOL_CM = 1e-4;

/**
 * Worker-side G1 BC back-calculator (PERF-17, PERF-30).
 * Finds the G1 BC in [0.001, 1.5] matching `measuredDropCm` (path relative to the line of sight,
 * negative = below) at `rangeM` to 4 decimal places via Illinois-damped safeguarded secant with
 * warm-bracket zero-angle reuse. `rangeM` must be beyond the zero, where the path is monotonic in BC.
 */
export function solveBC(params: SolveBCParams): number | null {
  const { weightG, mvMps, measuredDropCm, rangeM, altM, tempC } = params;
  if (
    !isFiniteNumber(weightG) || !(weightG > 0) ||
    !isFiniteNumber(mvMps) || !(mvMps > 0) ||
    !isFiniteNumber(measuredDropCm) ||
    !isFiniteNumber(rangeM) || !(rangeM > 0) || !(rangeM <= SOLVE_BC_MAX_RANGE_M) ||
    !isFiniteNumber(altM) || !(altM >= 0) || !(altM <= SOLVE_BC_MAX_ALT_M) ||
    !isFiniteNumber(tempC) || tempC < -50 || tempC > 60
  ) {
    return null;
  }
  if (!(rangeM > SOLVE_BC_ZERO_M)) return null;

  const mvFps     = mvMps * FPS_PER_MPS;
  const rho       = airDensityRatio(altM * FT_PER_M, tempC * 9 / 5 + 32);
  const sightHtFt = 38.1 / 25.4 / 12;
  const zeroFt    = SOLVE_BC_ZERO_M * FT_PER_M;
  const targetFt  = rangeM * FT_PER_M;
  const g1       = referenceDragTable('G1', soundSpeedFps(tempC));
  const g1Ct     = getCompiledDragTable(g1);
  const startIdx = findBracket(mvFps, g1Ct, g1Ct.last);

  // Feasible lower bound (ADR 011 §3.9 + §4.1 item 6): start from the stability floor, then
  // double lo until the projectile reaches targetFt (targetFt > zeroFt is already guaranteed above).
  const bcStable = CD_TO_RETARD * rho * MAX_CD_REF.G1 * mvFps * DT_S / STABILITY_LIMIT;
  let lo = Math.max(0.001, bcStable), hi = 1.5;
  if (lo >= hi) return null;

  // Evaluate hi = 1.5 first to anchor the upper endpoint & zero-angle hint
  const resHi = evalDropCmAtRangeCompiled(mvFps, hi, rho, zeroFt, sightHtFt, targetFt, g1Ct, startIdx, 0, G_FPS2);
  if (resHi === null) return null;
  let fHi = resHi.dropCm - measuredDropCm;
  let hintAngle = resHi.angle;
  if (fHi <= 0) return hi;

  // Probe near 0.35 first to skip ~7 low-BC calls for typical BC >= 0.35 while preserving exact lo doubling for low-BC queries
  let fLo = 0;
  let xPrev = hi, fPrev = fHi, xCurr = hi, fCurr = fHi;
  let hasBracketLo = false;
  const rProbe = evalDropCmAtRangeCompiled(mvFps, 0.35, rho, zeroFt, sightHtFt, targetFt, g1Ct, startIdx, 0, G_FPS2, hintAngle);
  if (rProbe === null) {
    lo = 0.35;
  } else {
    hintAngle = rProbe.angle;
    const fProbe = rProbe.dropCm - measuredDropCm;
    xCurr = 0.35; fCurr = fProbe;
    if (fProbe < 0) {
      lo = 0.35;
      fLo = fProbe;
      hasBracketLo = true;
    } else {
      hi = 0.35;
      fHi = fProbe;
    }
  }
  if (!hasBracketLo) {
    let resLo = evalDropCmAtRangeCompiled(mvFps, lo, rho, zeroFt, sightHtFt, targetFt, g1Ct, startIdx, 0, G_FPS2, hintAngle);
    while (resLo === null) {
      lo = Math.min(lo * 2, hi);
      resLo = evalDropCmAtRangeCompiled(mvFps, lo, rho, zeroFt, sightHtFt, targetFt, g1Ct, startIdx, 0, G_FPS2, hintAngle);
    }
    hintAngle = resLo.angle;
    fLo = resLo.dropCm - measuredDropCm;
    if (fLo >= 0) return Math.round(lo * 10000) / 10000;
    xPrev = hi; fPrev = fHi; xCurr = lo; fCurr = fLo;
  }

  let mid = (lo + hi) / 2;
  let prevSide = 0;
  for (let i = 0; i < 40 && hi - lo > 0.0002; i++) {
    const span = hi - lo;
    const margin = 1e-4 * span;
    const invPrev = 1 / xPrev, invCurr = 1 / xCurr;
    const secant = 1 / (invCurr - fCurr * ((invCurr - invPrev) / (fCurr - fPrev)));
    mid = (secant > lo + margin && secant < hi - margin)
      ? secant
      : (lo + hi) / 2;
    const resMid = evalDropCmAtRangeCompiled(mvFps, mid, rho, zeroFt, sightHtFt, targetFt, g1Ct, startIdx, 0, G_FPS2, hintAngle)!;
    hintAngle = resMid.angle;
    const fMid = resMid.dropCm - measuredDropCm;
    xPrev = xCurr; fPrev = fCurr; xCurr = mid; fCurr = fMid;
    if (Math.abs(fMid) <= SOLVE_BC_PATH_TOL_CM) break;
    if (fMid < 0) {
      lo = mid;
      fLo = fMid;
      if (prevSide === -1) fHi *= 0.5;
      prevSide = -1;
    } else {
      hi = mid;
      fHi = fMid;
      if (prevSide === 1) fLo *= 0.5;
      prevSide = 1;
    }
  }
  return Math.round(mid * 10000) / 10000;
}

/** Precomputed setup context for fast truing evaluations. */
interface TruingCtx {
  readonly rho: number;
  readonly divisor: number;
  readonly ct: CompiledDragTable;
  readonly v4MaxCd: number;
  readonly zeroFt: number;
  readonly targetFt: number;
  readonly sightHtFt: number;
  readonly gAlong: number;
  readonly gPerp: number;
}

function buildTruingCtx(bullet: Bullet, simReq: TrajectoryParams, rangeM: number): TruingCtx {
  const soundFps = soundSpeedFps(simReq.temperatureC);
  const rho = stationAirDensityRatio(
    simReq.altitudeMeters * FT_PER_M,
    simReq.temperatureC * 9 / 5 + 32,
    simReq.pressureHpa,
    simReq.humidityPercent,
  );
  const { model: dragModel, divisor } = resolveDrag(bullet, simReq);
  const dragTable = dragModel === 'custom'
    ? toDragTable(simReq.customDragTable!, soundFps)
    : referenceDragTable(dragModel, soundFps);
  const ct = getCompiledDragTable(dragTable);
  const v4MaxCd = dragModel === 'custom'
    ? Math.max(...simReq.customDragTable!.map(r => r.cd))
    : MAX_CD_REF[dragModel as ReferenceDragModel];
  const losRad = (simReq.shootingAngleDegrees ?? 0) * Math.PI / 180;
  return {
    rho,
    divisor,
    ct,
    v4MaxCd,
    zeroFt: simReq.zeroRangeMeters * FT_PER_M,
    targetFt: rangeM * FT_PER_M,
    sightHtFt: (simReq.sightHeightMm ?? 38.1) / 25.4 / 12,
    gAlong: G_FPS2 * Math.sin(losRad),
    gPerp:  G_FPS2 * Math.cos(losRad),
  };
}

/** Zero-allocation positive below-LoS drop (cm) at `targetFt`, or `Infinity` when unstable/unreachable. */
function evalTruingDrop(
  ctx: TruingCtx,
  mvMps: number,
  bc: number,
  hintAngle?: number,
): { dropCm: number; angle: number | undefined } {
  const mvFps = mvMps * FPS_PER_MPS;
  if (CD_TO_RETARD * ctx.rho * ctx.v4MaxCd * mvFps * DT_S / bc > STABILITY_LIMIT) {
    return { dropCm: Infinity, angle: hintAngle };
  }
  const startIdx = findBracket(mvFps, ctx.ct, ctx.ct.last);
  const res = evalDropCmAtRangeCompiled(
    mvFps, bc, ctx.rho, ctx.zeroFt, ctx.sightHtFt, ctx.targetFt, ctx.ct, startIdx, ctx.gAlong, ctx.gPerp, hintAngle,
  );
  if (res === null) return { dropCm: Infinity, angle: hintAngle };
  return { dropCm: -res.dropCm, angle: res.angle };
}

/**
 * Worker-side MV truing solver (S27-5).
 * Finds the muzzle velocity in [50, 9999] m/s whose drop at `rangeM` matches
 * `observedDropCm` (positive = below line of sight), or null when unbracketed.
 */
export function solveTruedMV(params: TruingMVParams): number | null {
  const { bullet, req, rangeM, observedDropCm } = params;
  if (
    !isFiniteNumber(rangeM) || !(rangeM > 0) || !(rangeM <= 5000) ||
    !isFiniteNumber(observedDropCm)
  ) {
    return null;
  }
  const steps = Math.ceil(rangeM / 500);
  const simReq: TrajectoryParams = { ...req, maxRangeMeters: rangeM, stepMeters: rangeM / steps };
  validate(bullet, simReq);

  const ctx = buildTruingCtx(bullet, simReq, rangeM);
  let lo = 50;
  let hi = 9999;
  const rHigh = evalTruingDrop(ctx, hi, ctx.divisor);
  let dHigh = rHigh.dropCm - observedDropCm;
  if (!(dHigh <= 0)) return null;
  let hintAngle = rHigh.angle;
  const rLow = evalTruingDrop(ctx, lo, ctx.divisor, hintAngle);
  let dLow = rLow.dropCm - observedDropCm;
  if (!(dLow >= 0)) return null;

  let xPrev = hi, dPrev = dHigh, xCurr = hi, dCurr = dHigh, hasTwo = false;
  let prevSide = 0;
  for (let i = 0; i < 22; i++) {
    const span = hi - lo;
    const margin = 1e-4 * span;
    let secant = Number.NaN;
    if (i === 0) {
      secant = Math.min(hi - 1, Math.max(lo + 1, bullet.muzzleVelocityMps));
    } else if (hasTwo && Number.isFinite(dPrev) && dCurr !== dPrev) {
      const uP = 1 / (xPrev * xPrev), uC = 1 / (xCurr * xCurr);
      const uNext = uC - dCurr * ((uC - uP) / (dCurr - dPrev));
      if (uNext > 0) secant = 1 / Math.sqrt(uNext);
    }
    const mid = (secant > lo + margin && secant < hi - margin)
      ? secant
      : (lo + hi) / 2;
    const rMid = evalTruingDrop(ctx, mid, ctx.divisor, hintAngle);
    hintAngle = rMid.angle;
    const dMid = rMid.dropCm - observedDropCm;
    if (Math.abs(dMid) <= 0.05) return mid;
    if (Number.isFinite(dMid)) {
      xPrev = xCurr; dPrev = dCurr; xCurr = mid; dCurr = dMid; hasTwo = xPrev !== xCurr;
    } else {
      hasTwo = false;
    }
    if (dMid > 0) {
      lo = mid;
      dLow = dMid;
      if (prevSide === 1) dHigh *= 0.5;
      prevSide = 1;
    } else {
      hi = mid;
      dHigh = dMid;
      if (prevSide === -1 && Number.isFinite(dLow)) dLow *= 0.5;
      prevSide = -1;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Worker-side BC truing solver (S27-5).
 * Finds the active drag-model BC in [0.05, 1.5] whose drop at `rangeM` matches
 * `observedDropCm` (positive = below line of sight), or null when unbracketed.
 */
export function solveTruedBC(params: TruingBCParams): number | null {
  const { bullet, req, rangeM, observedDropCm } = params;
  if (
    !isFiniteNumber(rangeM) || !(rangeM > 0) || !(rangeM <= 5000) ||
    !isFiniteNumber(observedDropCm)
  ) {
    return null;
  }
  const steps = Math.ceil(rangeM / 500);
  const simReq: TrajectoryParams = { ...req, maxRangeMeters: rangeM, stepMeters: rangeM / steps };
  const bcField = req.dragModel === 'G7'
    ? 'ballisticCoefficientG7'
    : req.dragModel === 'G5'
      ? 'ballisticCoefficientG5'
      : 'ballisticCoefficient';
  const probedBullet = { ...bullet, [bcField]: 0.5 };
  validate(probedBullet, simReq);

  const ctx = buildTruingCtx(probedBullet, simReq, rangeM);
  let lo = 0.05;
  let hi = 1.5;
  const rHi = evalTruingDrop(ctx, bullet.muzzleVelocityMps, hi);
  let fHi = rHi.dropCm - observedDropCm;
  if (!(fHi <= 0)) return null;
  let hintAngle = rHi.angle;
  const rLo = evalTruingDrop(ctx, bullet.muzzleVelocityMps, lo, hintAngle);
  let fLo = rLo.dropCm - observedDropCm;
  if (!(fLo >= 0)) return null;

  let xPrev = hi, fPrev = fHi, xCurr = hi, fCurr = fHi;
  let prevSide = 0;
  let mid = (lo + hi) / 2;
  for (let i = 0; i < 40 && hi - lo > 0.0001; i++) {
    const span = hi - lo;
    const margin = 1e-4 * span;
    let secant = Number.NaN;
    if (i === 0) {
      secant = 0.45;
    } else if (xPrev !== xCurr && fCurr !== fPrev) {
      const invPrev = 1 / xPrev, invCurr = 1 / xCurr;
      secant = 1 / (invCurr - fCurr * ((invCurr - invPrev) / (fCurr - fPrev)));
    }
    mid = (secant > lo + margin && secant < hi - margin)
      ? secant
      : (lo + hi) / 2;
    const rMid = evalTruingDrop(ctx, bullet.muzzleVelocityMps, mid, hintAngle);
    hintAngle = rMid.angle;
    const fMid = rMid.dropCm - observedDropCm;
    xPrev = xCurr; fPrev = fCurr; xCurr = mid; fCurr = fMid;
    if (fMid > 0) {
      lo = mid;
      fLo = fMid;
      if (prevSide === 1) fHi *= 0.5;
      prevSide = 1;
    } else {
      hi = mid;
      fHi = fMid;
      if (prevSide === -1 && Number.isFinite(fLo)) fLo *= 0.5;
      prevSide = -1;
    }
  }
  return mid;
}
