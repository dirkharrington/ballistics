/// <reference no-default-lib="true" />
/// <reference lib="webworker" />
import { simulate, solveBC, TrajectoryInputError } from './engine.ts';
import { packPoints, packEnergySamples } from './packed-points.ts';
import type { Bullet, EffectiveDragModel, TrajectoryParams, SolveBCParams } from './types.ts';

interface SimulateRequest {
  type?: 'simulate';
  id: number;
  bullet: Bullet;
  params: TrajectoryParams;
}

interface SolveBCRequest {
  type: 'solveBC';
  id: number;
  bcParams: SolveBCParams;
}

interface EnergyProfileRequest {
  type: 'energyProfile';
  id: number;
  bullet: Bullet;
  params: TrajectoryParams;
}

type WorkerRequest = SimulateRequest | SolveBCRequest | EnergyProfileRequest;

interface WorkerEnergyProfileResponse {
  id: number;
  samples: Float64Array;
}

interface WorkerSuccessResponse {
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

interface WorkerSolveBCResponse {
  id: number;
  bc: number | null;
}

interface WorkerErrorResponse {
  id: number;
  error: {
    name: 'TrajectoryInputError';
    field: string;
    message: string;
  };
}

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
  const { id, bullet, params } = evt.data;
  try {
    const result = simulate(bullet, params);
    if (evt.data.type === 'energyProfile') {
      const samples = packEnergySamples(result.points);
      self.postMessage({ id, samples } satisfies WorkerEnergyProfileResponse, [samples.buffer]);
      return;
    }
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
