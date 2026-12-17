import { seed } from '../mock/data.ts';
import type { Run, RunEvent, RunSummary, WorkersStatus } from '../src/api/types.ts';

const runs = seed(Date.parse('2026-12-17T12:00:00Z')).runs;

export const awaitingRun = (): Run => structuredClone(runs[0] as Run);
export const runningRun = (): Run => structuredClone(runs[1] as Run);
export const failedRun = (): Run => structuredClone(runs[2] as Run);
export const succeededRun = (): Run => structuredClone(runs[3] as Run);
export const summaryOf = ({ stages: _s, businessRules: _b, ...summary }: Run): RunSummary => summary;

export const makeEvent = (seq: number, message = `evento ${seq}`): RunEvent => ({
  seq, runId: (runs[0] as Run).id, stage: 'PLAN', level: 'INFO', message, at: '2026-12-17T12:00:00Z',
});

export const workersStatus = (current: number): WorkersStatus => ({
  queue: { name: 'sdd-run-requests', visibleMessages: 8, inFlightMessages: 2 },
  replicas: { current, desired: 3, min: 0, max: 10 },
  workers: Array.from({ length: current }, (_v, i) => ({ id: `worker-${i + 1}`, status: i === 0 ? 'BUSY' : 'IDLE', currentRunId: i === 0 ? (runs[1] as Run).id : null })),
});
