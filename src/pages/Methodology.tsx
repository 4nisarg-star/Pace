import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CONFIG } from '../engine/config';
import { applyUrgency, tierFromAdjusted, urgencyFactor } from '../engine/scoring';
import {
  calibrationTable,
  expectedFlagRate,
  lookbackTable,
  milestoneTable,
  noiseFloorTable,
  solveThreshold,
  urgencyTable,
} from '../engine/stress';
import type { Tier, UrgencyCurve } from '../engine/types';
import { useStore } from '../state/store';
import { Histogram, LineChart } from '../ui/charts';
import { Section, Segmented } from '../ui/components';
import { fmtNum, fmtPct, fmtRate, fmtScore } from '../ui/format';
import { Icon } from '../ui/Icon';

const TOC = [
  { id: 'summary', label: 'Summary' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'changes', label: 'What changed' },
  { id: 'p1', label: '1 · Noise floor' },
  { id: 'p2', label: '2 · Lookback' },
  { id: 'p3', label: '3 · Urgency' },
  { id: 'p4', label: '4 · Calibration' },
  { id: 'p5', label: '5 · Milestones' },
  { id: 'edge', label: 'Edge cases' },
  { id: 'params', label: 'Parameters' },
];

function TierDot({ tier }: { tier: Tier }) {
  const label = tier === 'ok' ? 'none' : tier;
  return <span className={`tier-dot td-${tier}`}>{label}</span>;
}

export default function Methodology({ section }: { section?: string }) {
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [section]);

  return (
    <div className="page page-doc">
      <div className="page-head">
        <div>
          <p className="eyebrow">Logic</p>
          <h1>Methodology</h1>
          <p className="lede">
            How the pace score is computed, what changed from the original math handoff, and the stress tests behind each choice. Every table on this page is computed live by the same engine that scores the queue, and the
            figures are pinned by unit tests.
          </p>
        </div>
      </div>
      <nav className="toc" aria-label="On this page">
        {TOC.map((t) => (
          <a key={t.id} href={`#/methodology/${t.id}`}>
            {t.label}
          </a>
        ))}
      </nav>

      <Summary />
      <Pipeline />
      <Changes />
      <NoiseFloor />
      <Lookback />
      <Urgency />
      <Calibration />
      <Milestones />
      <EdgeCases />
      <Params />
    </div>
  );
}

/* ------------------------------------------------------------------------ */

function Summary() {
  return (
    <Section title="In plain English" id="summary">
      <div className="prose-box">
        <p>
          Every night the system asks one question of each cohort: <b>at the speed clients are actually moving, will this cohort be ready to file before its deadline?</b> It finds the cohort’s bottleneck, which is the
          slowest milestone where a meaningful share of clients is waiting, and compares how many clients cleared it recently with how many need to clear it each day. That “needed” number already leaves room for every
          step that comes after, so a cohort waiting on hospital records is judged against a much tighter window than one waiting on a signature.
        </p>
        <p>
          Recent speed is measured over enough business days to see about fifteen completions, so a quiet Friday or a holiday does not cause a false alarm. When a cohort is too small to measure, it is marked{' '}
          <b>Not scored</b> instead of being guessed at. A shortfall counts for less early in a campaign, when there is time to recover, and for up to two and a half times as much in the final weeks. Separately, the
          system counts clients who could not finish even if every remaining step went at its usual speed. Those clients are flagged no matter what the pace looks like.
        </p>
        <p>
          <b>Yellow</b> means keep an eye on it. <b>Orange</b> means investigate today. <b>Red</b> means act now; your director is notified. A gray <b>data</b> chip means the numbers themselves look wrong, such as a sync that
          stopped or an implausible one-day spike, so check the data before trusting the score.
        </p>
      </div>
    </Section>
  );
}

function Pipeline() {
  const cfg = DEFAULT_CONFIG;
  return (
    <Section title="The scoring pipeline" id="pipeline">
      <ol className="steps">
        <li>
          <b>Reconstruct</b> each client’s position on the milestone path as of the scoring day, using only events already synced. Clients idle far beyond a stage’s norm (more than {cfg.staleMultiple}× its median and at least{' '}
          {cfg.staleMinBd} business days) are <i>stale</i>: an outreach problem, reported separately and left out of the pace ratio.
        </li>
        <li>
          <b>Effective window</b> per stage = business days to deadline − Σ historical medians of every later stage. If it is ≤ 0 while clients remain, the stage is past its point of no return.
        </li>
        <li>
          <b>Required rate</b> = clients not yet through the stage ÷ effective window.
        </li>
        <li>
          <b>Actual rate</b> = completions in the lookback ÷ lookback, where lookback = clamp(⌈{cfg.targetEvents} ÷ required⌉, {cfg.minLookbackBd}, {cfg.maxLookbackBd}) business days, limited to the cohort’s history and
          the last synced day.
        </li>
        <li>
          <b>Pace</b> = actual ÷ required, with an 80% Poisson band. The cohort’s pace is that of its <b>bottleneck</b>: the slowest stage holding at least {fmtPct(cfg.activeWipShare)} of open clients.
        </li>
        <li>
          <b>Urgency</b>: adjusted = 100 − (100 − pace) × u, with u = 0.5 + 2 × elapsed². Ahead-of-pace scores are left unchanged.
        </li>
        <li>
          <b>Critical path</b>: a client is at risk if (max(median − days in stage, ¼ median) + downstream medians) &gt; business days left.
        </li>
        <li>
          <b>Tier</b> = worse of: score tier (yellow &lt; {cfg.thresholds.yellow}, orange &lt; {cfg.thresholds.orange}, red &lt; {cfg.thresholds.red}, applied only when the band’s top is under 100%) and at-risk tier (≥{' '}
          {fmtPct(cfg.atRisk.yellow)}, {fmtPct(cfg.atRisk.orange)}, {fmtPct(cfg.atRisk.red)} of the cohort). Data checks (sync stall, one-day spike) are shown alongside and never change the tier.
        </li>
      </ol>
    </Section>
  );
}

function Changes() {
  const rows: Array<[string, string, string]> = [
    [
      'Urgency multiplied the score',
      '75% × 2.0 = 150% on deadline day, so a cohort that is behind looked ahead of pace and fell into the “anomaly” band',
      'Urgency multiplies the shortfall: 100 − (100 − pace) × u. Behind cohorts only get worse as the deadline nears',
    ],
    ['Calibration figures', 'Thresholds were claimed to flag 42% and 19% of cohorts under N(90, 15)', 'They flag 75% and 37%. Refined thresholds flag 19.6% (target 15–25%), computed exactly rather than by random draw'],
    ['Lookback formula', 'max(14, min(7, ⌊d/2⌋)) is always 14; min(7, ⌊d/2⌋) falls to 1 day with 3 days left', 'Sized to expect ~15 completions, 5–20 business days. The window is about the past and does not need to shrink near the deadline'],
    ['Mixed units', 'Business-day lookback against a calendar-day deadline understates pace by about 29%', 'Everything is in business days (weekends and US federal holidays excluded)'],
    ['Small-cohort rule', 'Fixed size cut-offs (20 / 50 clients) and a “one zero day” test that does not depend on cohort size', 'A statistical rule: score only when ≥ 4 completions are expected, and flag only when the 80% band clears 100%'],
    [
      'Milestone weight',
      'required × (milestone duration ÷ mean duration) looks only at the current step, so a cohort still at intake with 60 days left reads 330% pace',
      'Effective window subtracts the time every later step needs. The same cohort is correctly past its point of no return',
    ],
    ['Anomaly flag > 150%', 'High scores are often legitimate (a nearly finished cohort)', 'Data checks look for the real failure modes: a sync that stopped and an implausible one-day spike'],
    ['Multi-milestone cohorts', 'Score the “current milestone”', 'Score every stage; the bottleneck is the slowest stage holding a material share of clients'],
  ];
  return (
    <Section title="What changed from the handoff, and why" id="changes">
      <div className="table-scroll">
        <table className="doc-table">
          <thead>
            <tr>
              <th>Issue</th>
              <th>Original</th>
              <th>Refined</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([a, b, c]) => (
              <tr key={a}>
                <td>
                  <b>{a}</b>
                </td>
                <td className="was">{b}</td>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------ */

function NoiseFloor() {
  const rows = useMemo(() => noiseFloorTable(), []);
  return (
    <Section title="Problem 1 · Small-cohort noise floor" id="p1">
      <p className="prose">
        Completions are counts, so a ratio built on <i>k</i> expected events carries about ±1/√<i>k</i> relative noise. The handoff’s “one zero day” test does not capture this: replacing one typical day with zero moves the
        score by pace ÷ lookback, whatever the cohort size. The useful question is: <b>how often does a cohort that is exactly on pace get flagged anyway?</b> Below, 80% of each cohort remains and the true pace is
        100% (false alarm) or 50% (detection). Probabilities are exact Poisson sums, not simulations.
      </p>
      <div className="table-scroll">
        <table className="doc-table num-table">
          <thead>
            <tr>
              <th>Clients</th>
              <th>Deadline</th>
              <th>Needed / day</th>
              <th>Original: expected in 7 d</th>
              <th>Original: false alarm</th>
              <th>Refined: lookback</th>
              <th>Refined: expected</th>
              <th>Refined: false alarm</th>
              <th>Refined: detects 50% pace</th>
              <th>Zero-day swing</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.size}-${r.deadlineBd}`} className={r.lowSignal ? 'row-muted' : ''}>
                <td>{r.size}</td>
                <td>{r.deadlineBd} bd</td>
                <td>{fmtRate(r.requiredRate)}</td>
                <td>{r.originalExpected.toFixed(1)}</td>
                <td className={r.originalFalseAlarm > 0.25 ? 'neg' : ''}>{fmtPct(r.originalFalseAlarm)}</td>
                <td>{r.refinedLookback} bd</td>
                <td>{r.refinedExpected.toFixed(1)}</td>
                <td>{r.lowSignal ? <span className="muted">not scored</span> : fmtPct(r.refinedFalseAlarm)}</td>
                <td>{r.lowSignal ? <span className="muted">counts only</span> : fmtPct(r.refinedDetection)}</td>
                <td>{r.zeroDaySwing.toFixed(1)} pts</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="finding">
        <Icon name="sigma" size={16} />
        <div>
          <b>Finding.</b> The original 7-day ratio flags on-pace small cohorts 28–86% of the time. The refined rule (a longer window for slow cohorts, and a flag only when the 80% band clears 100%) holds false alarms
          to ≤ 10% everywhere and catches 70–100% of half-pace cohorts once about ten completions are expected. Below four expected completions no ratio is trustworthy, so the cohort is shown as <b>Not scored</b> with raw counts.
          It is still covered by the critical-path check, which works at any size.
        </div>
      </div>
    </Section>
  );
}

function Lookback() {
  const rows = useMemo(() => lookbackTable(), []);
  return (
    <Section title="Problem 2 · Lookback window" id="p2">
      <p className="prose">
        The proposed <code>min(7, ⌊days/2⌋)</code> shrinks the window as the deadline nears, to 1 day with 3 days left. The worry behind it (“the window is as long as the time remaining, so there is no early warning”)
        mixes up the past and the future: the lookback measures recent speed, and the effective window already measures the time left. Shrinking the lookback only adds noise. Cohorts with 40 and 2,000 clients
        remaining, true pace 100%:
      </p>
      <div className="table-scroll">
        <table className="doc-table num-table">
          <thead>
            <tr>
              <th>Days left</th>
              <th>Original lookback</th>
              <th>Refined (40 left)</th>
              <th>Refined (2,000 left)</th>
              <th>False alarm, 40 left: original → refined</th>
              <th>False alarm, 2,000 left: original → refined</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.daysLeft}>
                <td>{r.daysLeft}</td>
                <td className={r.originalLookback <= 2 ? 'neg' : ''}>{r.originalLookback} d</td>
                <td>{r.refinedSmall} bd</td>
                <td>{r.refinedLarge} bd</td>
                <td>
                  {fmtPct(r.originalFalseAlarmSmall)} → <b>{fmtPct(r.refinedFalseAlarmSmall)}</b>
                </td>
                <td>
                  {fmtPct(r.originalFalseAlarmLarge, 1)} → <b>{fmtPct(r.refinedFalseAlarmLarge, 1)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="finding">
        <Icon name="sigma" size={16} />
        <div>
          <b>Finding.</b> Size the window by evidence, not by the calendar: long enough to expect {DEFAULT_CONFIG.targetEvents} completions, never under {DEFAULT_CONFIG.minLookbackBd} business days (one bad day moves the
          score by at most a fifth of its value) and never over {DEFAULT_CONFIG.maxLookbackBd} (so the score still reacts within a month). In the last {DEFAULT_CONFIG.finalStretchBd} business days the cohort is tagged
          <b> Final stretch</b>, and the detail view leads with client counts: how many remain and how many are past the point of no return.
        </div>
      </div>
    </Section>
  );
}

function Urgency() {
  const store = useStore();
  const [raw, setRaw] = useState(75);
  const rows = useMemo(() => urgencyTable(raw), [raw]);
  const days = useMemo(() => Array.from({ length: 181 }, (_, i) => i), []);
  const cfg = DEFAULT_CONFIG;
  const curves: Array<{ id: UrgencyCurve; label: string; color: string }> = [
    { id: 'linear', label: 'Linear', color: 'var(--series-1)' },
    { id: 'quadratic', label: 'Quadratic', color: 'var(--series-2)' },
    { id: 'step', label: 'Step', color: 'var(--series-3)' },
  ];
  return (
    <Section title="Problem 3 · Urgency curve" id="p3">
      <p className="prose">
        All curves scale the shortfall from ×0.5 at open to ×2.5 on deadline day. The handoff’s original formula is drawn for contrast: because it multiplies the score, a cohort that is behind climbs toward 150%. Drag
        the raw pace to see how each curve escalates across a 180-day timeline.
      </p>
      <div className="slider-row">
        <label htmlFor="raw-pace">Raw pace</label>
        <input id="raw-pace" type="range" min={20} max={110} value={raw} onChange={(e) => setRaw(Number(e.target.value))} />
        <output htmlFor="raw-pace">{raw}%</output>
      </div>
      <LineChart
        ariaLabel={`Adjusted score over a 180-day timeline at ${raw}% raw pace, for four urgency formulas`}
        x={days}
        yMax={160}
        height={260}
        xLabel="Day of a 180-day timeline"
        formatX={(v) => `Day ${v}`}
        bands={[
          { from: 0, to: cfg.thresholds.red, className: 'band-red' },
          { from: cfg.thresholds.red, to: cfg.thresholds.orange, className: 'band-orange' },
          { from: cfg.thresholds.orange, to: cfg.thresholds.yellow, className: 'band-yellow' },
        ]}
        refLines={[{ y: 100, label: 'on pace' }]}
        series={[
          { id: 'orig', label: 'Original (score × u)', color: 'var(--ink-3)', dashed: true, width: 1.5, values: days.map((d) => raw * (1 + d / 180)) },
          ...curves.map((c) => ({ id: c.id, label: c.label, color: c.color, width: c.id === 'quadratic' ? 2.5 : 2, values: days.map((d) => applyUrgency(raw, urgencyFactor(d / 180, c.id))) })),
        ]}
      />
      <div className="table-scroll">
        <table className="doc-table num-table">
          <thead>
            <tr>
              <th>Day</th>
              <th>Elapsed</th>
              <th>Original</th>
              <th>Linear</th>
              <th>Quadratic</th>
              <th>Step</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <td>{r.day}</td>
                <td>{fmtPct(r.elapsed)}</td>
                <td>
                  {fmtScore(r.original)} <TierDot tier={r.tiers.original} />
                </td>
                <td>
                  {fmtScore(r.linear)} <TierDot tier={r.tiers.linear} />
                </td>
                <td>
                  <b>{fmtScore(r.quadratic)}</b> <TierDot tier={r.tiers.quadratic} />
                </td>
                <td>
                  {fmtScore(r.step)} <TierDot tier={r.tiers.step} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="finding">
        <Icon name="sigma" size={16} />
        <div>
          <b>Chosen: quadratic.</b> It is lenient while there is time to recover (×0.63 at 25% elapsed), exactly neutral at the halfway point, then steepens: ×1.78 at 80% and ×2.12 at 90%. Linear escalates too early (a 75%
          cohort turns yellow by day 60). Step jumps a whole tier overnight at each boundary, which reads as noise to the analyst. A 75% cohort on the final day sits at the orange/red edge. A cohort that will
          genuinely miss is caught as red by the critical-path check, which needs no curve.
        </div>
      </div>
      <div className="slider-row">
        <span className="muted small">Curve used for scoring:</span>
        <Segmented<UrgencyCurve>
          label="Urgency curve used for scoring"
          value={store.state.curve}
          onChange={store.setCurve}
          options={curves.map((c) => ({ value: c.id, label: c.label }))}
        />
      </div>
    </Section>
  );
}

function Calibration() {
  const store = useStore();
  const [mean, setMean] = useState(90);
  const [sd, setSd] = useState(15);
  const rows = useMemo(() => calibrationTable(mean, sd), [mean, sd]);
  const base = useMemo(() => calibrationTable(), []);
  const th = store.config.thresholds;
  const solved = useMemo(() => solveThreshold(0.2, mean, sd, store.state.curve), [mean, sd, store.state.curve]);
  const live = {
    flagged: expectedFlagRate(th.yellow, mean, sd, store.state.curve),
    orange: expectedFlagRate(th.orange, mean, sd, store.state.curve),
    red: expectedFlagRate(th.red, mean, sd, store.state.curve),
  };

  const scores = [...store.scores.values()].filter((s) => s.status !== 'complete');
  const flagged = scores.filter((s) => s.status === 'yellow' || s.status === 'orange' || s.status === 'red').length;
  const bins = useMemo(() => {
    const out: Array<{ from: number; to: number; count: number; className: string; label: string }> = [];
    for (let lo = 0; lo <= 150; lo += 10) {
      const hi = lo + 10;
      const count = scores.filter((s) => Number.isFinite(s.adjusted) && (lo === 150 ? s.adjusted >= lo : s.adjusted >= lo && s.adjusted < hi)).length;
      const t = tierFromAdjusted(lo + 0.01, store.config);
      out.push({ from: lo, to: hi, count, className: `bar-${t}`, label: t === 'ok' ? 'No score flag' : `${t} zone` });
    }
    return out;
  }, [scores, store.config]);

  return (
    <Section title="Problem 4 · Flag-rate calibration" id="p4">
      <p className="prose">
        Under the handoff’s assumption that raw pace ~ N(90, 15), the share of cohorts below a threshold is a normal CDF, so there is no need to simulate: it can be computed exactly. With urgency applied, a cohort
        flags when pace &lt; 100 − (100 − T) ÷ u(elapsed); integrating over cohorts spread evenly through their timelines gives the expected flag rate.
      </p>
      <div className="table-scroll">
        <table className="doc-table num-table">
          <thead>
            <tr>
              <th>Thresholds</th>
              <th>Yellow / orange / red</th>
              <th>Claimed</th>
              <th>Actually flagged</th>
              <th>Orange + red</th>
              <th>Red</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className={r.label.startsWith('Refined (adj') ? 'row-hl' : ''}>
                <td>{r.label}</td>
                <td>
                  &lt;{r.yellow} / &lt;{r.orange} / &lt;{r.red}
                </td>
                <td>{r.claimed !== undefined ? fmtPct(r.claimed) : '—'}</td>
                <td className={r.flagged > 0.25 ? 'neg' : r.flagged >= 0.15 ? 'pos' : ''}>
                  <b>{fmtPct(r.flagged, 1)}</b>
                </td>
                <td>{fmtPct(r.orangeOrRed, 1)}</td>
                <td>{fmtPct(r.redOnly, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="calib">
        <div className="calib-controls">
          <div className="slider-row">
            <label htmlFor="mean">Mean pace</label>
            <input id="mean" type="range" min={70} max={110} value={mean} onChange={(e) => setMean(Number(e.target.value))} />
            <output htmlFor="mean">{mean}%</output>
          </div>
          <div className="slider-row">
            <label htmlFor="sd">Std. deviation</label>
            <input id="sd" type="range" min={5} max={30} value={sd} onChange={(e) => setSd(Number(e.target.value))} />
            <output htmlFor="sd">{sd}</output>
          </div>
          <div className="calib-out">
            <div>
              <span className="co-val">{fmtPct(live.flagged, 1)}</span>
              <span className="co-label">flagged with current thresholds</span>
            </div>
            <div>
              <span className="co-val">{fmtPct(live.orange, 1)}</span>
              <span className="co-label">orange or red</span>
            </div>
            <div>
              <span className="co-val">{solved.toFixed(1)}</span>
              <span className="co-label">yellow cut-off for exactly 20%</span>
            </div>
          </div>
        </div>
        <div className="calib-chart">
          <div className="small muted">
            Today’s synthetic portfolio: adjusted scores of {scores.filter((s) => Number.isFinite(s.adjusted)).length} scored cohorts · {flagged} of {scores.length} active cohorts flagged ({fmtPct(flagged / Math.max(1, scores.length))}
            , including at-risk flags)
          </div>
          <Histogram
            ariaLabel="Histogram of adjusted scores across today’s synthetic portfolio"
            bins={bins}
            refLines={[
              { x: th.red, label: 'red' },
              { x: th.orange, label: 'orange' },
              { x: th.yellow, label: 'yellow' },
              { x: 100, label: 'on pace' },
            ]}
            xLabel="Adjusted score (simulated portfolio)"
          />
        </div>
      </div>
      <div className="finding">
        <Icon name="sigma" size={16} />
        <div>
          <b>Chosen: yellow &lt; {th.yellow}, orange &lt; {th.orange}, red &lt; {th.red}.</b> At N(90, 15) on the adjusted score this flags {fmtPct(base[3].flagged, 1)} of cohorts. About {fmtPct(base[3].orangeOrRed)} are orange or red, matching the share that needs
          same-day investigation, and about {fmtPct(base[3].redOnly)} are red, matching the share that warrants automatic director notice. The at-risk check adds flags on top. Real portfolios are not normal: many cohorts run well ahead, and the trouble sits in a long left tail (see the histogram), so the cut-offs are set by the tail, not the mean. Today’s
          synthetic portfolio flags {fmtPct(flagged / Math.max(1, scores.length))}, and averaged over twelve independently generated portfolios the rate stays inside 15–25% (a unit test pins this). The cut-offs are round numbers
          on purpose: an analyst can remember them.
        </div>
      </div>
    </Section>
  );
}

function Milestones() {
  const rows = useMemo(() => milestoneTable(), []);
  return (
    <Section title="Problem 5 · Milestone effort weighting" id="p5">
      <p className="prose">
        Handoff scenario: 1,000 clients remaining, 60 business days left, 15 clients a day clearing the current milestone. The original weight scales the required rate by the current milestone’s own duration ÷ the
        mean duration. That ignores what still has to happen <i>after</i> the milestone, so a cohort at the start of the path scores well ahead. The refined window subtracts the downstream path instead.
      </p>
      <div className="table-scroll">
        <table className="doc-table num-table">
          <thead>
            <tr>
              <th>Current milestone</th>
              <th>Median</th>
              <th>Original weight</th>
              <th>Original pace</th>
              <th>Steps after it</th>
              <th>Effective window</th>
              <th>Needed / day</th>
              <th>Refined pace</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{r.durationBd} bd</td>
                <td>×{r.originalWeight.toFixed(2)}</td>
                <td className="was">{fmtScore(r.originalPace)}%</td>
                <td>{r.downstreamBd} bd</td>
                <td className={r.infeasible ? 'neg' : ''}>{r.effectiveWindow} bd</td>
                <td>{fmtRate(r.refinedRequired)}</td>
                <td>{r.infeasible ? <span className="neg">past point of no return</span> : <b>{fmtScore(r.refinedPace)}%</b>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="finding">
        <Icon name="sigma" size={16} />
        <div>
          <b>Finding.</b> With these durations the full path takes 66 business days, more than the 60 left, so a cohort still at intake cannot finish however fast it moves. The original formula called it 330% (“well
          ahead”). The refined pace rises as the cohort moves down the path, because less of the path remains: exactly the head start that slow milestones need. Medians come from the historical baseline; an analyst can
          override them per cohort (for example, a new vendor) without touching the baseline.
        </div>
      </div>
    </Section>
  );
}

function EdgeCases() {
  const items: Array<[string, string]> = [
    ['Deadline extended mid-campaign', 'Urgency is measured against the original timeline, so an extension reads as less time elapsed, not as a reset. The required rate uses the new deadline.'],
    ['Clients spread across milestones', 'Every stage is scored. The bottleneck is the slowest stage holding at least 10% of open clients. Stages starved by upstream delays are shown but not blamed.'],
    ['Unresponsive clients', 'Clients idle more than 4× a stage’s median (and at least 15 bd) are stale. They are kept out of the pace ratio, listed for outreach, and still counted by the critical-path check.'],
    ['Zero completions in a large cohort', 'If nothing has been recorded for 5+ business days while live work is open, the cohort gets a “Sync stalled” data chip, because a stopped pipeline and a stopped team look identical in the ratio.'],
    ['Bulk vendor delivery', 'A single day far above the recent norm (≥ 15, > 3× the 20-day mean and > 6σ Poisson) gets a “Volume spike” chip: confirm it is real before the jump in pace is trusted.'],
    ['Very small cohorts', 'Below 4 expected completions the ratio is not shown unless its 80% band clears the decision. The critical-path check still runs, so a tiny cohort with clients who cannot make it is flagged.'],
    ['Late intake', 'Clients who signed after the scoring day are not enrolled yet, so replaying an earlier day shows exactly what the analyst would have seen.'],
    ['Projection beyond the calendar', 'Finish dates more than a few years out are shown as not estimable rather than as a false date.'],
  ];
  return (
    <Section title="Edge cases found in testing" id="edge">
      <dl className="edge">
        {items.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Params() {
  const c = DEFAULT_CONFIG;
  const { portfolio } = useStore();
  const clients = portfolio.cohorts.reduce((a, x) => a + x.arrival.length, 0);
  const rows: Array<[string, string, string]> = [
    ['Lookback', `${c.minLookbackBd}–${c.maxLookbackBd} bd, target ${c.targetEvents} events`, 'Floor bounds the one-day swing to ≤ 1/5 of the score; target keeps Poisson noise near ±25%'],
    ['Low-signal floor', `${c.minEvents} expected events`, 'Below this the 80% band runs from about half to nearly double the estimate'],
    ['Confidence band', `80% (z = ${c.ciZ})`, 'Wilson–Hilferty approximation to the exact Poisson interval'],
    ['Bottleneck share', fmtPct(c.activeWipShare), 'A stage must hold a material share of open clients to be blamed'],
    ['Stale client', `> ${c.staleMultiple}× median and ≥ ${c.staleMinBd} bd`, 'Separates outreach problems from throughput problems'],
    ['Overdue floor', `${c.overdueFloor} × median`, 'An overdue client is not assumed to be about to finish'],
    ['Urgency', '0.5 + 2 × elapsed²', 'Neutral at the halfway point; ×2.5 on deadline day'],
    ['Score tiers', `${c.thresholds.yellow} / ${c.thresholds.orange} / ${c.thresholds.red}`, 'Calibrated to ~20% / 5% / 2% under N(90, 15)'],
    ['At-risk tiers', `${fmtPct(c.atRisk.yellow)} / ${fmtPct(c.atRisk.orange)} / ${fmtPct(c.atRisk.red)} of cohort`, 'Share of all enrolled clients, so two stragglers in a cohort of 250 do not read like two in a cohort of four'],
    ['Final stretch', `≤ ${c.finalStretchBd} bd`, 'Lead with counts, not ratios'],
    ['Sync stall', `${c.stallBd} bd with no completions`, 'One business week of silence with live work open'],
    ['Spike', `≥ 15 and > ${c.spikeZ}σ`, 'Rare enough by chance (p < 10⁻⁹) that it is almost always a data event'],
  ];
  return (
    <Section title="Parameters" id="params">
      <div className="table-scroll">
        <table className="doc-table">
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Value</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([a, b, d]) => (
              <tr key={a}>
                <td>{a}</td>
                <td>
                  <code>{b}</code>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">
        <Icon name="info" size={13} /> Synthetic portfolio: {portfolio.cohorts.length} cohorts, {fmtNum(clients)} clients, {portfolio.campaigns.length} campaigns, generated deterministically from a fixed seed. Internal stages are capacity-limited queues; vendor and
        client stages are lognormal, with lost requests, unresponsive clients, mid-campaign vendor slowdowns and injected data artifacts.
      </p>
    </Section>
  );
}
