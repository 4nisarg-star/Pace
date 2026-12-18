/** Print every cohort's score for today. Run: npx vite-node scripts/portfolio-report.ts */
import { buildPortfolio } from '../src/data/simulate';
import { scoreCohort } from '../src/engine/scoring';
import { TODAY_BD } from '../src/engine/calendar';

const t0 = performance.now();
const p = buildPortfolio();
const t1 = performance.now();
const scores = p.cohorts.map((c) => [c, scoreCohort(c, TODAY_BD)] as const);
const t2 = performance.now();
const counts: Record<string, number> = {};
for (const [c, s] of scores) {
  counts[s.status] = (counts[s.status] ?? 0) + 1;
  const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
  console.log(
    [c.campaignId.padEnd(8), c.name.slice(0, 22).padEnd(22), String(c.arrival.length).padStart(5), `B=${s.bdRemaining}`.padEnd(6),
     s.status.padEnd(10), `pace=${s.pace.toFixed(0)}`.padEnd(9), `adj=${s.adjusted.toFixed(0)}`.padEnd(8), `u=${s.urgency.toFixed(2)}`,
     `risk=${s.atRisk}/${s.open}`.padEnd(14), (b?.name ?? '-').padEnd(24), `L=${b?.lookbackBd}`, s.data.stall ? 'STALL' : '', s.data.spike ? 'SPIKE' : ''].join(' '));
}
const total = scores.length;
const flagged = scores.filter(([, s]) => ['yellow', 'orange', 'red'].includes(s.status)).length;
console.log(counts, `flagged ${flagged}/${total} = ${((flagged / total) * 100).toFixed(1)}%`);
console.log(`build ${(t1 - t0).toFixed(0)}ms, score ${(t2 - t1).toFixed(0)}ms, clients ${p.cohorts.reduce((a, c) => a + c.arrival.length, 0)}`);
