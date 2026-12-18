import { NEVER, type CohortData, type StageDef } from '../src/engine/types';

export const STAGES: StageDef[] = [
  { id: 'a', name: 'Stage A', medianBd: 2, owner: 'client' },
  { id: 'b', name: 'Stage B', medianBd: 10, owner: 'vendor' },
  { id: 'c', name: 'Stage C', medianBd: 3, owner: 'internal' },
];

export interface ClientPlan {
  arrival: number;
  /** Completion day per stage; omit trailing stages (or use null) for not-yet-done. */
  done: Array<number | null>;
}

export function makeCohort(clients: ClientPlan[], opts: Partial<CohortData> = {}): CohortData {
  const stages = opts.stages ?? STAGES;
  const n = clients.length;
  const arrival = new Int32Array(n);
  const done = stages.map(() => new Int32Array(n).fill(NEVER));
  clients.forEach((c, i) => {
    arrival[i] = c.arrival;
    c.done.forEach((d, s) => {
      if (d !== null && d !== undefined) done[s][i] = d;
    });
  });
  return {
    id: 'test',
    campaignId: 'camp',
    campaignName: 'Test campaign',
    name: 'Test cohort',
    segment: 'Test',
    vendor: 'Vendor',
    openBd: 0,
    deadlineBd: 200,
    originalDeadlineBd: 200,
    stages,
    arrival,
    done,
    ...opts,
  };
}

/**
 * A cohort whose stage-B completions arrive at a steady `ratePerDay` up to day
 * `today`, with `waiting` clients still sitting in stage B (having entered it
 * recently, so none are stale).
 */
export function steadyCohort(ratePerDay: number, days: number, today: number, waiting: number, opts: Partial<CohortData> = {}): CohortData {
  const clients: ClientPlan[] = [];
  for (let d = today - days + 1; d <= today; d++) {
    for (let k = 0; k < ratePerDay; k++) clients.push({ arrival: d - 12, done: [d - 10, d, d + 3] });
  }
  // Spread stage-A completions over the last five days so the fixture has no artificial spike.
  for (let k = 0; k < waiting; k++) clients.push({ arrival: today - 6, done: [today - 2 - (k % 5)] });
  return makeCohort(clients, opts);
}
