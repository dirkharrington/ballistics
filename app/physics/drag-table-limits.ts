/** Shared custom Mach → Cd drag-table validation limits. */
export const DRAG_TABLE_LIMITS = Object.freeze({
  minPoints: 3,
  maxPoints: 100,
  machMin: 0,
  machMax: 5,
  cdMin: 0.001,
  cdMax: 2,
  lowMachThreshold: 0.5,
  highMachThreshold: 2.0,
} as const);
