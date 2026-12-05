/** Reference drag model (input). Runtime is lenient: any unrecognised value selects G1. */
type DragModel = 'G1' | 'G5' | 'G7';

/** Drag model actually used for a result (output). 'custom' = customDragTable was applied. FEAT-3 */
export type EffectiveDragModel = DragModel | 'custom';

/** One row of a reference drag table from physics-tables.yaml: [velocity ft/s, drag-function value]. */
type DragTableRow = readonly [velocityFps: number, dragFunction: number];
export type DragTable = readonly DragTableRow[];

/** One point on a user-supplied Mach → Cd curve. Validated by simulate() (FEAT-3 §3.3). */
export interface DragPoint {
  readonly mach: number; // [0, 5], strictly increasing within a table
  readonly cd: number;   // [0.001, 2]
}

/** A projectile. Catalog entries (bullets.yaml → virtual:bullet-catalog) omit prose fields (caliber, description). */
export interface Bullet {
  readonly id: string;                   // kebab-case catalog id, or 'custom' / 'bc-solve'
  readonly name: string;
  readonly caliber?: string;             // optional; set to 'Custom' on custom / bc-solve bullets, omitted from catalog
  readonly bulletWeightGrams: number;    // engine input; > 0
  readonly muzzleVelocityMps: number;    // engine input; > 0
  readonly ballisticCoefficient: number; // engine input; > 0 (G1- or G7-referenced, matching dragModel)
  readonly ballisticCoefficientG7?: number | null; // optional G7 BC (lb/in²); used when dragModel is 'G7' (ADR 011 Q1)
  readonly ballisticCoefficientG5?: number | null; // optional G5 BC (lb/in²); used when dragModel is 'G5' (ADR 011 Q1)
  readonly bulletDiameterMm: number;     // engine input when twistRateInchesPerTurn is set; [1, 30]
  readonly muzzleEnergyJoules: number;   // not read by the engine
  readonly description?: string;         // optional; omitted from virtual:bullet-catalog and custom bullets
  readonly hexColor?: string;            // catalog only; '#RRGGBB'
}

/** Inputs for one trajectory. `null` and `undefined` both mean "absent" for optional fields (?? semantics). */
export interface TrajectoryParams {
  readonly zeroRangeMeters: number;      // (0, 3000]
  readonly maxRangeMeters: number;       // (0, 5000]
  readonly stepMeters: number;           // (0, 500]
  readonly windSpeedKph: number;         // >= 0, total wind speed
  readonly altitudeMeters: number;       // >= 0
  readonly temperatureC: number;         // [-50, 60]
  readonly windDirectionDeg?: number | null;       // [0, 360], where wind comes FROM relative to line of fire (0 = headwind, 90 = from right); default 90
  readonly sightHeightMm?: number | null;          // <= 150; default 38.1
  readonly shootingAngleDegrees?: number | null;   // [-45, 45]; line-of-sight angle, positive = uphill; default 0. The rifle is zeroed on level ground.
  readonly dragModel?: DragModel | null;           // default 'G1'
  readonly twistRateInchesPerTurn?: number | null; // [1, 100]; absent = spin drift disabled (FEAT-1)
  readonly latitudeDeg?: number | null;  // [-90, 90], north positive. Coriolis needs BOTH latitudeDeg and azimuthDeg (FEAT-2)
  readonly azimuthDeg?: number | null;   // [0, 360], clockwise from north. Enters the Coriolis terms through sin az and cos az. (FEAT-2 / ENH-2 / ENG-CORIOLIS)
  readonly pressureHpa?: number | null;     // [500, 1100], station barometric pressure in hPa (ENH-2)
  readonly humidityPercent?: number | null; // [0, 100], relative humidity % (ENH-2)
  readonly includeEotvos?: boolean | null;  // opt-in vertical Coriolis (Eötvös) effect (ENH-2)
  readonly customDragTable?: readonly DragPoint[] | null; // 3–100 points; non-empty overrides dragModel (FEAT-3). null/[] = use dragModel
  readonly bulletIds?: readonly string[];          // passthrough from UI request objects; IGNORED
}

/** One output sample. Every value is rounded as specified in §4.5. */
export interface TrajectoryPoint {
  rangeMeters: number;          // distance along the line of sight (slant range)
  dropCm: number;               // path relative to the line of sight, cm, perpendicular to it; negative = below; −sightHeight at range 0 (ELEV-1)
  velocityMps: number;
  energyJoules: number;
  windDriftCm: number;          // cm, positive = right. Wind from the right (0 < windDirectionDeg < 180) gives negative values.
  timeOfFlightSec: number;
  spinDriftCm: number;          // FEAT-1. Gyroscopic spin drift, cm, >= 0, positive = right (right-hand twist). 0 when twist rate is absent.
  coriolisDeflectionCm?: number; // cm, positive = right. First-order Coriolis (horizontal-rotation and vertical-velocity terms), with drag acting on the sideways motion. Key ABSENT unless both latitudeDeg and azimuthDeg are set.
  coriolisVerticalCm?: number;   // cm, positive = high, perpendicular to the line of sight. Opt-in Eötvös term, drag-coupled. Key ABSENT unless includeEotvos === true and both latitudeDeg and azimuthDeg are set.
}

/** Return value of simulate(). */
export interface TrajectoryResult {
  readonly bullet: Bullet;            // the SAME object reference passed in
  readonly request: TrajectoryParams; // the SAME object reference passed in
  readonly points: TrajectoryPoint[]; // rows at 0, step, 2·step, … (the first integration step at or past each; rangeMeters rounded to 0.1 m), up to and including the first row at or past maxRangeMeters; one row per integration step when stepMeters is shorter than a step; fewer if the trajectory ends early (ENG-TRAIL-ROW)
  readonly maxOrdinateCm: number;     // highest path above the line of sight within maxRange, cm (ELEV-1)
  readonly maxOrdinateRangeMeters: number;
  readonly supersonicLimitMeters: number;
  readonly densityAltitudeMeters: number;
  readonly dragModel: EffectiveDragModel;   // FEAT-3. 'custom' when customDragTable was applied, else params.dragModel if G5/G7, else 'G1'
}

/** Inputs for worker-side G1 BC back-calculation (PERF-17). */
export interface SolveBCParams {
  readonly weightG: number;
  readonly mvMps: number;
  readonly measuredDropCm: number;    // path relative to the line of sight at rangeM, negative = below; 100 m zero, 38.1 mm sight; rangeM must exceed 100
  readonly rangeM: number;              // (100, 5000]
  readonly altM: number;                // [0, 10000]
  readonly tempC: number;
}

/** Inputs for worker-side MV truing solver (S27-5). */
export interface TruingMVParams {
  readonly bullet: Bullet;
  readonly req: TrajectoryParams;
  readonly rangeM: number;
  readonly observedDropCm: number;
}

/** Inputs for worker-side BC truing solver (S27-5). */
export type TruingBCParams = TruingMVParams;

/** Worker message request for a single trajectory simulation. */
export interface WorkerSimulateRequest {
  type?: 'simulate';
  id: number;
  bullet: Bullet;
  params: TrajectoryParams;
}

/** Worker message request for G1 BC back-calculation. */
export interface WorkerSolveBCRequest {
  type: 'solveBC';
  id: number;
  bcParams: SolveBCParams;
}

/** Worker message request for fine energy profile sampling (S25-8). */
export interface WorkerEnergyProfileRequest {
  type: 'energyProfile';
  id: number;
  bullet: Bullet;
  params: TrajectoryParams;
}

/** Worker message request for MV truing. */
export interface WorkerSolveTruedMVRequest {
  type: 'solveTruedMV';
  id: number;
  truingParams: TruingMVParams;
}

/** Worker message request for BC truing. */
export interface WorkerSolveTruedBCRequest {
  type: 'solveTruedBC';
  id: number;
  truingParams: TruingBCParams;
}

/** Union of all Web Worker request messages. */
export type WorkerRequest =
  | WorkerSimulateRequest
  | WorkerSolveBCRequest
  | WorkerEnergyProfileRequest
  | WorkerSolveTruedMVRequest
  | WorkerSolveTruedBCRequest;

/** Worker response containing packed trajectory results. */
export interface WorkerSuccessResponse {
  id: number;
  maxOrdinateCm: number;
  maxOrdinateRangeMeters: number;
  supersonicLimitMeters: number;
  densityAltitudeMeters: number;
  dragModel: EffectiveDragModel;
  pointsBuffer: Float64Array;
  hasCoriolis: boolean;
  hasEotvos: boolean;
}

/** Worker response for G1 BC back-calculation and BC truing. */
export interface WorkerSolveBCResponse {
  id: number;
  bc: number | null;
}

/** Worker response for MV truing. */
export interface WorkerSolveTruedMVResponse {
  id: number;
  mvMps: number | null;
}

/** Worker response for fine energy profile sampling (S25-8). */
export interface WorkerEnergyProfileResponse {
  id: number;
  samples: Float64Array;
}

/** Worker response for validation errors thrown inside the worker. */
export interface WorkerErrorResponse {
  id: number;
  error: {
    name: 'TrajectoryInputError';
    field: string;
    message: string;
  };
}

/** Union of all Web Worker response messages. */
export type WorkerResponse =
  | WorkerSuccessResponse
  | WorkerSolveBCResponse
  | WorkerSolveTruedMVResponse
  | WorkerEnergyProfileResponse
  | WorkerErrorResponse;
