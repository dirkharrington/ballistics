/// <reference no-default-lib="true" />
/// <reference lib="webworker" />
import { simulate, simulateEnergyProfile, solveBC, solveTruedMV, solveTruedBC, TrajectoryInputError } from './engine.ts';
import { packPoints } from './packed-points.ts';
import type {
  WorkerRequest, WorkerSuccessResponse, WorkerSolveBCResponse,
  WorkerSolveTruedMVResponse, WorkerEnergyProfileResponse, WorkerErrorResponse,
} from './types.ts';

self.addEventListener('message', (evt: MessageEvent<WorkerRequest>) => {
  // Module workers receive messages only from their owning page; origin is '' for Worker.postMessage()
  if (evt.origin !== '') return;
  if (typeof evt.data?.id !== 'number') return;
  if (evt.data.type === 'solveBC') {
    const { id, bcParams } = evt.data;
    const bc = solveBC(bcParams);
    self.postMessage({ id, bc } satisfies WorkerSolveBCResponse);
    return;
  }
  if (evt.data.type === 'solveTruedMV') {
    const { id, truingParams } = evt.data;
    try {
      const mvMps = solveTruedMV(truingParams);
      self.postMessage({ id, mvMps } satisfies WorkerSolveTruedMVResponse);
    } catch (err) {
      if (err instanceof TrajectoryInputError) {
        self.postMessage({
          id,
          error: { name: 'TrajectoryInputError', field: err.field, message: err.message },
        } satisfies WorkerErrorResponse);
      } else {
        throw err;
      }
    }
    return;
  }
  if (evt.data.type === 'solveTruedBC') {
    const { id, truingParams } = evt.data;
    try {
      const bc = solveTruedBC(truingParams);
      self.postMessage({ id, bc } satisfies WorkerSolveBCResponse);
    } catch (err) {
      if (err instanceof TrajectoryInputError) {
        self.postMessage({
          id,
          error: { name: 'TrajectoryInputError', field: err.field, message: err.message },
        } satisfies WorkerErrorResponse);
      } else {
        throw err;
      }
    }
    return;
  }
  const { id, bullet, params } = evt.data;
  try {
    if (evt.data.type === 'energyProfile') {
      const samples = simulateEnergyProfile(bullet, params);
      self.postMessage({ id, samples } satisfies WorkerEnergyProfileResponse, [samples.buffer]);
      return;
    }
    const result = simulate(bullet, params);
    const { buffer, hasCoriolis, hasEotvos } = packPoints(result.points);
    const response: WorkerSuccessResponse = {
      id,
      maxOrdinateCm: result.maxOrdinateCm,
      maxOrdinateRangeMeters: result.maxOrdinateRangeMeters,
      supersonicLimitMeters: result.supersonicLimitMeters,
      densityAltitudeMeters: result.densityAltitudeMeters,
      dragModel: result.dragModel,
      pointsBuffer: buffer,
      hasCoriolis,
      hasEotvos,
    };
    self.postMessage(response, [buffer.buffer]);
  } catch (err) {
    if (err instanceof TrajectoryInputError) {
      self.postMessage({
        id,
        error: { name: 'TrajectoryInputError', field: err.field, message: err.message },
      } satisfies WorkerErrorResponse);
    } else {
      throw err;
    }
  }
});
