/**
 * Synthetic portfolio generator.
 *
 * Produces client-level milestone histories for ~60 cohorts across 8 campaigns,
 * shaped like data exported from Salesforce: one row per client, one completion
 * date per milestone. Everything is deterministic for a given seed, so the demo,
 * the screenshots and the tests all see the same portfolio.
 *
 * The simulation models the mechanics that make real pace data hard to read:
 *   - internal stages are capacity-limited queues (a team clears N files a day)
 *   - vendor and client stages have long, skewed (lognormal) durations
 *   - vendors lose requests, which then have to be re-sent
 *   - some clients go unresponsive and never finish
 *   - vendors slow down mid-campaign; teams lose staff
 *   - warehouse sync failures and bulk deliveries create data artifacts
 *
 * All names, vendors and figures are fictional.
 */
import { TODAY_BD } from '../engine/calendar';
import { clamp, randLognormal, rng, seedOf } from '../engine/stats';
import { NEVER, type CohortData, type StageDef } from '../engine/types';

/* ------------------------------------------------------------------------ */
/* Pipelines                                                                 */
/* ------------------------------------------------------------------------ */

export const MASS_TORT_PIPELINE: StageDef[] = [
  { id: 'intake', name: 'Intake form', medianBd: 2, owner: 'client' },
  { id: 'idv', name: 'Identity verification', medianBd: 3, owner: 'client' },
  { id: 'rec_req', name: 'Records requested', medianBd: 1, owner: 'internal' },
  { id: 'rec_recv', name: 'Medical records received', medianBd: 30, owner: 'vendor' },
  { id: 'review', name: 'Records review', medianBd: 5, owner: 'internal' },
  { id: 'scoring', name: 'Evidence scoring', medianBd: 2, owner: 'internal' },
  { id: 'signoff', name: 'Client sign-off', medianBd: 3, owner: 'client' },
];

export const BENEFITS_PIPELINE: StageDef[] = [
  { id: 'intake', name: 'Intake form', medianBd: 2, owner: 'client' },
  { id: 'idv', name: 'Identity verification', medianBd: 3, owner: 'client' },
  { id: 'agency_req', name: 'Agency file requested', medianBd: 1, owner: 'internal' },
  { id: 'agency_recv', name: 'Agency file received', medianBd: 20, owner: 'vendor' },
  { id: 'eligibility', name: 'Eligibility review', medianBd: 4, owner: 'internal' },
  { id: 'signoff', name: 'Client sign-off', medianBd: 3, owner: 'client' },
];

export const BREACH_PIPELINE: StageDef[] = [
  { id: 'intake', name: 'Intake form', medianBd: 2, owner: 'client' },
  { id: 'idv', name: 'Identity verification', medianBd: 3, owner: 'client' },
  { id: 'harm_docs', name: 'Harm documentation', medianBd: 8, owner: 'client' },
  { id: 'review', name: 'Damages review', medianBd: 3, owner: 'internal' },
  { id: 'signoff', name: 'Client sign-off', medianBd: 3, owner: 'client' },
];

/* ------------------------------------------------------------------------ */
/* Cohort specification                                                      */
/* ------------------------------------------------------------------------ */

export interface CohortSpec {
  id: string;
  name: string;
  segment: string;
  vendor: string;
  size: number;
  /** Business days before TODAY the cohort opened. */
  openAgo: number;
  /** Business days after TODAY the deadline falls. */
  deadlineIn: number;
  /** Deadline was extended by this many business days (urgency uses the original). */
  extendedBy?: number;
  /** Internal team capacity relative to what the timeline needs (1 = just enough). */
  capacity: number;
  /** Vendor speed multiplier on durations; >1 is slower. */
  vendorSlow: number;
  /** Business days before TODAY the vendor slowdown began (0 = never). */
  vendorSlowSinceAgo?: number;
  /** Probability a vendor request is lost and has to be re-sent. */
  lostRate: number;
  /** Probability a client goes unresponsive at a client stage. */
  ghostRate: number;
  /** Share of the timeline over which clients sign up. */
  intakeSpread: number;
  /** Data artifact to inject. */
  artifact?: 'stall' | 'spike';
}

interface CampaignSpec {
  id: string;
  name: string;
  pipeline: StageDef[];
  cohorts: CohortSpec[];
}

const STATES = ['CA', 'TX', 'FL', 'NY', 'IL', 'PA', 'OH', 'GA', 'NC', 'MI', 'WA', 'AZ', 'NJ', 'VA', 'MA', 'CO', 'TN', 'MO'];
const STATE_NAMES: Record<string, string> = {
  CA: 'California', TX: 'Texas', FL: 'Florida', NY: 'New York', IL: 'Illinois', PA: 'Pennsylvania',
  OH: 'Ohio', GA: 'Georgia', NC: 'North Carolina', MI: 'Michigan', WA: 'Washington', AZ: 'Arizona',
  NJ: 'New Jersey', VA: 'Virginia', MA: 'Massachusetts', CO: 'Colorado', TN: 'Tennessee', MO: 'Missouri',
};
const VENDORS = ['Harbor Records Co.', 'Meridian Retrieval', 'Northgate Health Info', 'Summit Chart Services', 'Lakeshore Records'];

/**
 * Hand-placed cohorts that demonstrate specific behaviours. The rest of the
 * portfolio is drawn at random around realistic parameters.
 */
const SHOWCASE: Record<string, Partial<CohortSpec>[]> = {
  mdr: [
    {
      name: 'West Coast', segment: 'Region · CA, OR, WA', vendor: 'Harbor Records Co.', size: 152,
      openAgo: 176, deadlineIn: 4, capacity: 1.3, vendorSlow: 3.2, vendorSlowSinceAgo: 75, lostRate: 0.3, ghostRate: 0.01, intakeSpread: 0.3,
    },
    {
      name: 'Florida', segment: 'State · FL', vendor: 'Summit Chart Services', size: 410,
      openAgo: 150, deadlineIn: 6, capacity: 1.5, vendorSlow: 1, lostRate: 0.02, ghostRate: 0.004, intakeSpread: 0.3,
    },
  ],
  auto: [
    {
      name: 'New York', segment: 'State · NY', vendor: 'Meridian Retrieval', size: 2300,
      openAgo: 160, deadlineIn: 20, capacity: 0.62, vendorSlow: 1.6, vendorSlowSinceAgo: 60, lostRate: 0.06, ghostRate: 0.01, intakeSpread: 0.45,
    },
    {
      name: 'Ohio', segment: 'State · OH', vendor: 'Northgate Health Info', size: 640,
      openAgo: 90, deadlineIn: 120, capacity: 1.1, vendorSlow: 1, lostRate: 0.03, ghostRate: 0.008, intakeSpread: 0.35, artifact: 'stall',
    },
  ],
  pl1: [
    {
      name: 'Seattle Market', segment: 'Metro · Seattle', vendor: 'Lakeshore Records', size: 520,
      openAgo: 120, deadlineIn: 32, capacity: 0.8, vendorSlow: 1.25, vendorSlowSinceAgo: 50, lostRate: 0.05, ghostRate: 0.01, intakeSpread: 0.4,
    },
    {
      name: 'Boston Area', segment: 'Metro · Boston', vendor: 'Meridian Retrieval', size: 12,
      openAgo: 60, deadlineIn: 140, capacity: 1.2, vendorSlow: 1, lostRate: 0.03, ghostRate: 0, intakeSpread: 0.3,
    },
  ],
  benefits: [
    {
      name: 'Wave 3 · Midwest', segment: 'Intake wave 3', vendor: 'Agency (direct)', size: 3900,
      openAgo: 70, deadlineIn: 150, capacity: 1.15, vendorSlow: 1, lostRate: 0.02, ghostRate: 0.006, intakeSpread: 0.4, artifact: 'spike',
    },
    {
      name: 'Wave 1 · Southeast', segment: 'Intake wave 1', vendor: 'Agency (direct)', size: 1800,
      openAgo: 200, deadlineIn: 45, extendedBy: 40, capacity: 0.95, vendorSlow: 1.1, vendorSlowSinceAgo: 80, lostRate: 0.03, ghostRate: 0.008, intakeSpread: 0.35,
    },
  ],
};

const CAMPAIGNS: Array<{ id: string; name: string; pipeline: StageDef[]; cohorts: number; segmentKind: 'state' | 'tier' | 'wave' | 'vendor' }> = [
  { id: 'mdr', name: 'Medical Device Recall', pipeline: MASS_TORT_PIPELINE, cohorts: 8, segmentKind: 'state' },
  { id: 'auto', name: 'Auto Defect · Airbag Inflators', pipeline: MASS_TORT_PIPELINE, cohorts: 9, segmentKind: 'state' },
  { id: 'pl1', name: 'Product Liability · Type 1', pipeline: MASS_TORT_PIPELINE, cohorts: 7, segmentKind: 'tier' },
  { id: 'benefits', name: 'Benefits Denial · Federal Disability', pipeline: BENEFITS_PIPELINE, cohorts: 9, segmentKind: 'wave' },
  { id: 'rx', name: 'Pharmaceutical · Heartburn Rx', pipeline: MASS_TORT_PIPELINE, cohorts: 8, segmentKind: 'state' },
  { id: 'hearing', name: 'Hearing Protection Defect', pipeline: MASS_TORT_PIPELINE, cohorts: 6, segmentKind: 'vendor' },
  { id: 'water', name: 'Contaminated Water Exposure', pipeline: MASS_TORT_PIPELINE, cohorts: 7, segmentKind: 'tier' },
  { id: 'breach', name: 'Consumer Data Breach', pipeline: BREACH_PIPELINE, cohorts: 6, segmentKind: 'wave' },
];

const TIERS = ['Tier 1 · Severe', 'Tier 2 · Moderate', 'Tier 3 · Mild', 'Tier 1 · Revision surgery', 'Tier 2 · Ongoing care', 'Tier 3 · Monitoring', 'Tier 4 · Economic only'];

function randomSpec(rand: () => number, campaignId: string, kind: string, i: number, usedNames: Set<string>): CohortSpec {
  let name = '';
  let segment = '';
  const vendor = VENDORS[Math.floor(rand() * VENDORS.length)];
  for (let tries = 0; tries < 50; tries++) {
    if (kind === 'state') {
      const st = STATES[Math.floor(rand() * STATES.length)];
      name = STATE_NAMES[st];
      segment = `State · ${st}`;
    } else if (kind === 'tier') {
      name = TIERS[i % TIERS.length];
      segment = 'Injury tier';
    } else if (kind === 'wave') {
      name = `Wave ${i + 1}`;
      segment = `Intake wave ${i + 1}`;
    } else {
      name = `${vendor.split(' ')[0]} · Batch ${i + 1}`;
      segment = `Vendor · ${vendor}`;
    }
    if (!usedNames.has(name)) break;
  }
  usedNames.add(name);

  // Archetypes: most cohorts are fine or a little behind; a few are in trouble.
  const r = rand();
  const archetype = r < 0.64 ? 'healthy' : r < 0.88 ? 'tight' : r < 0.96 ? 'vendor' : 'crisis';
  const size = Math.round(clamp(Math.exp(Math.log(420) + 1.0 * (rand() * 2 - 1) * 1.6), 25, 4200));
  // Timelines run 110–320 business days (≈ 5–15 months), comfortably longer
  // than the ~46 business-day milestone path.
  const total = Math.round(110 + rand() * 210);
  const openAgo = Math.round(clamp(rand() * total, 25, total - 15));
  const deadlineIn = total - openAgo;
  const capacity =
    archetype === 'healthy' ? 1.1 + rand() * 0.5 : archetype === 'tight' ? 0.82 + rand() * 0.25 : archetype === 'vendor' ? 1.0 + rand() * 0.3 : 0.55 + rand() * 0.2;
  const vendorSlow = archetype === 'vendor' ? 1.6 + rand() * 1.4 : archetype === 'crisis' ? 1.3 + rand() * 0.6 : 0.9 + rand() * 0.25;
  return {
    id: `${campaignId}-${i}`,
    name,
    segment,
    vendor,
    size,
    openAgo,
    deadlineIn,
    capacity,
    vendorSlow,
    vendorSlowSinceAgo: archetype === 'vendor' || archetype === 'crisis' ? Math.round(10 + rand() * 50) : 0,
    lostRate: archetype === 'vendor' ? 0.08 + rand() * 0.1 : 0.01 + rand() * 0.025,
    ghostRate: 0.001 + rand() * 0.005,
    intakeSpread: 0.35 + rand() * 0.3,
  };
}

/* ------------------------------------------------------------------------ */
/* Client-level simulation                                                   */
/* ------------------------------------------------------------------------ */

export function simulateCohort(
  spec: CohortSpec,
  campaign: { id: string; name: string },
  pipeline: StageDef[],
  seed: number,
): CohortData {
  const rand = rng(seed);
  const openBd = TODAY_BD - spec.openAgo;
  const deadlineBd = TODAY_BD + spec.deadlineIn;
  const originalDeadlineBd = deadlineBd - (spec.extendedBy ?? 0);
  const window = originalDeadlineBd - openBd;
  const N = spec.size;
  const horizon = deadlineBd + 160;
  const slowSince = spec.vendorSlowSinceAgo ? TODAY_BD - spec.vendorSlowSinceAgo : Infinity;

  // Sign-ups skew early: most clients arrive in the first part of the intake period.
  const arrival = new Int32Array(N);
  // Intake closes at least ~70 business days before the deadline so a client
  // signed on the last day can still clear the milestone path.
  const intakeDays = Math.max(5, Math.min(spec.intakeSpread * window, window - 70));
  for (let c = 0; c < N; c++) arrival[c] = openBd + Math.floor(Math.pow(rand(), 1.4) * intakeDays);
  arrival.sort();

  // Internal capacity: what would clear the cohort in ~55% of the timeline, scaled.
  const capPerDay = Math.max(1, (N / (0.55 * window)) * spec.capacity);

  const done: Int32Array[] = [];
  let ready: Int32Array = arrival;
  for (const stage of pipeline) {
    const out = new Int32Array(N).fill(NEVER);
    if (stage.owner === 'internal') {
      // FIFO queue with fixed daily throughput. Fractional capacity accrues.
      const order = Array.from({ length: N }, (_, c) => c).filter((c) => ready[c] !== NEVER);
      order.sort((a, b) => ready[a] - ready[b]);
      let day = order.length ? ready[order[0]] : 0;
      let budget = 0;
      let i = 0;
      while (i < order.length && day < horizon) {
        budget += capPerDay;
        while (i < order.length && budget >= 1 && ready[order[i]] <= day) {
          const c = order[i];
          const service = Math.max(0, Math.round(randLognormal(rand, stage.medianBd, 0.3)) - 1);
          out[c] = Math.min(horizon, day + service);
          budget -= 1;
          i++;
        }
        // Unused capacity does not bank beyond one day.
        if (i < order.length && ready[order[i]] > day) budget = Math.min(budget, capPerDay);
        day++;
      }
    } else {
      const sigma = stage.owner === 'vendor' ? 0.4 : 0.55;
      for (let c = 0; c < N; c++) {
        const r0 = ready[c];
        if (r0 === NEVER) continue;
        if (stage.owner === 'client' && rand() < spec.ghostRate) continue; // unresponsive
        let mult = 1;
        if (stage.owner === 'vendor') mult = r0 >= slowSince || r0 + stage.medianBd >= slowSince ? spec.vendorSlow : Math.min(spec.vendorSlow, 1.05);
        let d = Math.max(1, Math.round(randLognormal(rand, stage.medianBd * mult, sigma)));
        if (stage.owner === 'vendor' && rand() < spec.lostRate) {
          // Lost request: noticed after ~20 business days and re-sent as an
          // expedited request, which comes back faster than a routine one.
          d += 20 + Math.round(randLognormal(rand, stage.medianBd * mult * 0.6, sigma));
        }
        const t = r0 + d;
        if (t < horizon) out[c] = t;
      }
    }
    done.push(out);
    ready = out;
  }

  const cohort: CohortData = {
    id: spec.id,
    campaignId: campaign.id,
    campaignName: campaign.name,
    name: spec.name,
    segment: spec.segment,
    vendor: spec.vendor,
    openBd,
    deadlineBd,
    originalDeadlineBd,
    stages: pipeline,
    arrival,
    done,
  };

  if (spec.artifact === 'stall') {
    // Warehouse sync broke 7 business days ago; nothing newer has landed.
    cohort.syncedThroughBd = TODAY_BD - 7;
  } else if (spec.artifact === 'spike') {
    // A bulk agency delivery two days ago: pull future completions forward.
    const s = pipeline.findIndex((p) => p.owner === 'vendor');
    const target = TODAY_BD - 2;
    let moved = 0;
    for (let c = 0; c < N && moved < 180; c++) {
      if (done[s][c] > TODAY_BD && done[s][c] !== NEVER && done[s - 1][c] < target - 3) {
        const shift = done[s][c] - target;
        done[s][c] = target;
        for (let k = s + 1; k < pipeline.length; k++) if (done[k][c] !== NEVER) done[k][c] -= shift;
        moved++;
      }
    }
  }
  return cohort;
}

/* ------------------------------------------------------------------------ */
/* Portfolio                                                                 */
/* ------------------------------------------------------------------------ */

export interface Portfolio {
  campaigns: Array<{ id: string; name: string; pipeline: StageDef[] }>;
  cohorts: CohortData[];
  specs: Record<string, CohortSpec>;
}

export function buildPortfolio(seed = 2031): Portfolio {
  const rand = rng(seed);
  const campaigns: CampaignSpec[] = CAMPAIGNS.map((c) => {
    const used = new Set<string>();
    const showcase = (SHOWCASE[c.id] ?? []).map((p, i) => {
      used.add(p.name!);
      return { ...(p as CohortSpec), id: `${c.id}-s${i}` };
    });
    const cohorts: CohortSpec[] = [...showcase];
    for (let i = 0; cohorts.length < c.cohorts; i++) cohorts.push(randomSpec(rand, c.id, c.segmentKind, i, used));
    return { id: c.id, name: c.name, pipeline: c.pipeline, cohorts };
  });

  const cohorts: CohortData[] = [];
  const specs: Record<string, CohortSpec> = {};
  for (const camp of campaigns) {
    for (const spec of camp.cohorts) {
      specs[spec.id] = spec;
      cohorts.push(simulateCohort(spec, camp, camp.pipeline, seedOf(`${seed}:${spec.id}`)));
    }
  }
  return {
    campaigns: campaigns.map(({ id, name, pipeline }) => ({ id, name, pipeline })),
    cohorts,
    specs,
  };
}
