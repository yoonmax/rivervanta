import { WorkerClient } from './rpc';
import type {
  LabRequest,
  LabResponse,
  RiverRequest,
  RiverResponse,
} from '../workers/equity.worker';

let client: WorkerClient | null = null;
function get(): WorkerClient {
  client ??= new WorkerClient(
    new Worker(new URL('../workers/equity.worker.ts', import.meta.url), {
      type: 'module',
      name: 'rivervanta-equity',
    }),
  );
  return client;
}

export function analyseLab(req: LabRequest): Promise<LabResponse> {
  return get().call<LabResponse>('analyse', req);
}

export function sensitivity(req: {
  hero: readonly number[];
  board: readonly number[];
  percents: readonly number[];
  seed: number;
  trials: number;
}) {
  return get().call<{ percent: number; equity: number; se: number; method: string }[]>(
    'sensitivity',
    req,
  );
}

export function solveRiverSpot(req: RiverRequest): Promise<RiverResponse> {
  return get().call<RiverResponse>('river', req);
}
