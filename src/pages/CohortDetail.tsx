import { useMemo, useState } from 'react';
import { fmtBd } from '../engine/calendar';
import { applyUrgency } from '../engine/scoring';
import type { CohortData, CohortScore, StageScore } from '../engine/types';
import { openEscalationFor, useStore } from '../state/store';
import { LineChart } from '../ui/charts';
import { DataBadges, Empty, PaceBand, ScoreMeter, Section, StatusBadge, Tile } from '../ui/components';
import { TIER_ACTION, fmtNum, fmtPct, fmtRate, fmtScore, fmtSlack } from '../ui/format';
import { useHistory } from '../ui/history';
import { Icon } from '../ui/Icon';
import { useLogic } from '../ui/view';
import { Thread } from './Thread';

const OWNER_LABEL = { internal: 'Team', vendor: 'Vendor', client: 'Client' } as const;

export default function CohortDetail({ id }: { id: string }) {
  const store = useStore();
  const c = store.cohortById.get(id);
  const s = store.scores.get(id);
  const overrides = store.state.overrides[id] ?? {};
  const logic = useLogic();
  const hist = useHistory(logic ? c : undefined, store.state.asOfBd, 60, 1, store.config, overrides, true);

  if (!c || !s) {
    return (
      <div className="page">
        <a className="back" href="#/">
          <Icon name="back" size={16} /> Queue
        </a>
        <Empty title="Cohort not found" icon="info" />
      </div>
    );
  }

  const esc = openEscalationFor(store, id);
  const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
  const slack = fmtSlack(s.projection.slackBd);
  const tone = s.status === 'low-signal' ? 'gray' : s.status === 'complete' ? 'ok' : s.status;

  return (
    <div className="page">
      <a className="back" href="#/">
        <Icon name="back" size={16} /> Queue
      </a>

      <div className="detail-head">
        <div>
          <div className="eyebrow">
            {c.campaignName} · {c.segment}
          </div>
          <h1>{c.name}</h1>
          <div className="head-badges">
            <StatusBadge status={s.status} />
            <DataBadges s={s} />
            {logic && Object.keys(overrides).length > 0 && (
              <span className="chip chip-override">
                <Icon name="edit" size={12} /> Manual override
              </span>
            )}
          </div>
        </div>
        <Actions c={c} s={s} />
      </div>

      {logic ? (
        <>
      <div className={`callout callout-${tone}`}>
        <div className="callout-title">
          {s.status === 'low-signal'
            ? 'Not enough volume to score reliably: work from the counts below.'
            : s.status === 'complete'
              ? 'Every enrolled client has completed the milestone path.'
              : TIER_ACTION[s.tier]}
        </div>
        {s.reasons.length > 0 ? (
          <ul className="reasons">
            {s.reasons.map((r, i) => (
              <li key={i} className={`reason reason-${r.tier}`}>
                <Icon name={r.tier === 'data' ? 'database' : r.tier === 'info' ? 'info' : r.tier === 'red' ? 'octagon' : 'alert'} size={15} />
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">The bottleneck is keeping pace and no client is past the point of no return.</p>
        )}
      </div>

      <div className="tiles">
        <Tile label="Adjusted score" icon="gauge" value={<>{fmtScore(s.adjusted)}</>} sub={`Flag below ${store.config.thresholds.yellow} · 100 = on pace`}>
          <ScoreMeter value={s.adjusted} thresholds={store.config.thresholds} />
        </Tile>
        <Tile
          label="Raw pace"
          icon="trend"
          value={Number.isFinite(s.pace) ? `${fmtScore(s.pace)}%` : '—'}
          sub={b && Number.isFinite(b.paceLow) ? `80% band ${fmtScore(b.paceLow)}–${fmtScore(b.paceHigh)}%` : 'No bottleneck to measure'}
        />
        <Tile
          label="Deadline"
          icon="clock"
          value={`${s.bdRemaining} bd`}
          sub={`${fmtBd(c.deadlineBd, true)} · ${fmtPct(s.elapsedFraction)} elapsed · urgency ×${s.urgency.toFixed(2)}`}
          tone={s.bdRemaining <= 10 ? 'bad' : undefined}
        />
        <Tile
          label="Clients"
          icon="users"
          value={
            <>
              {fmtNum(s.open)}
              <span className="tile-of"> / {fmtNum(s.enrolled)} open</span>
            </>
          }
          sub={`${fmtNum(s.atRisk)} at risk${s.stale ? ` · ${fmtNum(s.stale)} stale` : ''}`}
          tone={s.atRisk > 0 ? 'bad' : undefined}
        />
        <Tile
          label="Projected finish"
          icon="flag"
          value={Number.isFinite(s.projection.finishBd) ? fmtBd(Math.round(s.projection.finishBd)) : '—'}
          sub={slack.text}
          tone={slack.tone === 'bad' ? 'bad' : slack.tone === 'good' ? 'good' : undefined}
        />
      </div>

      <Section
        title="Score over the last 60 business days"
        aside={<span className="muted small">Replay with the slider at the top to see the score as the analyst saw it on any day.</span>}
      >
        {hist ? <TrendChart hist={hist} thresholds={store.config.thresholds} /> : <div className="chart-skel" />}
      </Section>

      <Section title="Milestone pipeline" aside={<span className="muted small">Bottleneck = slowest stage holding at least 10% of open clients</span>}>
        <PipelineTable c={c} s={s} />
      </Section>

      {b && (
        <Section title="Show the math" id="math">
          <MathSteps c={c} s={s} b={b} yellow={store.config.thresholds.yellow} />
        </Section>
      )}

        </>
      ) : (
        <OperateSummary c={c} s={s} tone={tone} />
      )}

      {(esc || logic) && (
        <Section title="Escalation thread" id="thread">
          {esc ? (
            <Thread escalation={esc} as="analyst" />
          ) : (
            <p className="muted">No open escalation. Use “Escalate to director” above if this needs a decision beyond the analyst’s authority.</p>
          )}
        </Section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ */

const OWNER_PHRASE = { internal: 'on our team', vendor: 'with the vendor', client: 'on the clients' } as const;

/** Operate view: the decision and the handful of facts it rests on. No ratios, bands or maths. */
function OperateSummary({ c, s, tone }: { c: CohortData; s: CohortScore; tone: string }) {
  const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
  const slack = fmtSlack(s.projection.slackBd);
  const lines: Array<{ icon: 'octagon' | 'alert' | 'users' | 'database' | 'clock'; text: string; cls: string }> = [];
  if (b && b.wip + b.stale > 0) {
    const who = b.owner === 'vendor' ? `with ${c.vendor}` : OWNER_PHRASE[b.owner];
    lines.push({
      icon: b.infeasible ? 'octagon' : 'clock',
      cls: b.infeasible ? 'red' : 'info',
      text: b.infeasible
        ? `${fmtNum(b.wip)} clients are still at ${b.name.toLowerCase()} (${who}), and the steps after it take longer than the time left.`
        : `${fmtNum(b.wip)} clients are waiting at ${b.name.toLowerCase()}, ${who}.`,
    });
  }
  if (s.atRisk > 0) lines.push({ icon: 'alert', cls: s.tier === 'red' ? 'red' : 'orange', text: `${fmtNum(s.atRisk)} clients cannot be ready by ${fmtBd(c.deadlineBd, true)} at normal speed.` });
  if (s.stale > 0) lines.push({ icon: 'users', cls: 'info', text: `${fmtNum(s.stale)} clients have gone quiet and need outreach.` });
  if (s.data.stall) lines.push({ icon: 'database', cls: 'data', text: `Nothing recorded for ${s.data.stallDays} business days. Check the data sync before acting.` });
  if (s.data.spike) lines.push({ icon: 'database', cls: 'data', text: `${fmtNum(s.data.spikeCount)} completions landed in one day. Confirm the delivery is real.` });

  const title =
    s.status === 'low-signal'
      ? 'Too few clients moving to score. Work from the counts.'
      : s.status === 'complete'
        ? 'Every client is through. Nothing to do.'
        : TIER_ACTION[s.tier];

  return (
    <>
      <div className={`callout callout-${tone}`}>
        <div className="callout-title">{title}</div>
        {lines.length > 0 ? (
          <ul className="reasons">
            {lines.map((l, i) => (
              <li key={i} className={`reason reason-${l.cls}`}>
                <Icon name={l.icon} size={15} />
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Keeping pace, and every client can still make the deadline.</p>
        )}
      </div>
      <div className="tiles tiles-3">
        <Tile label="Days left" value={`${s.bdRemaining}`} sub={`business days · ${fmtBd(c.deadlineBd, true)}`} tone={s.bdRemaining <= 10 ? 'bad' : undefined} />
        <Tile
          label="At risk"
          value={
            <>
              {fmtNum(s.atRisk)}
              <span className="tile-of"> / {fmtNum(s.open)} open</span>
            </>
          }
          sub={s.atRisk > 0 ? 'cannot make the deadline' : 'all can still make it'}
          tone={s.atRisk > 0 ? 'bad' : undefined}
        />
        <Tile
          label="Expected finish"
          value={Number.isFinite(s.projection.finishBd) ? fmtBd(Math.round(s.projection.finishBd)) : '—'}
          sub={slack.text}
          tone={slack.tone === 'bad' ? 'bad' : slack.tone === 'good' ? 'good' : undefined}
        />
      </div>
    </>
  );
}

function Actions({ c, s }: { c: CohortData; s: CohortScore }) {
  const store = useStore();
  const esc = openEscalationFor(store, c.id);
  const reviewed = !!store.state.reviewed[c.id];
  const [composing, setComposing] = useState(false);
  const draft = useMemo(() => {
    const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
    const parts = [
      b ? `${c.name} is bottlenecked at ${b.name.toLowerCase()} (${fmtRate(b.actualRate)}/day vs ${fmtRate(b.requiredRate)}/day needed).` : '',
      s.atRisk ? `${s.atRisk} clients cannot make the ${fmtBd(c.deadlineBd)} deadline on historical timing.` : '',
      'What I have checked: ',
    ];
    return parts.filter(Boolean).join(' ');
  }, [c, s]);
  const [text, setText] = useState(draft);

  if (esc) {
    return (
      <div className="actions">
        <a className="btn" href="#thread">
          <Icon name={esc.status === 'legal' ? 'scale' : 'shield'} size={15} /> {esc.status === 'legal' ? 'With legal' : 'With director'}
        </a>
      </div>
    );
  }
  return (
    <div className="actions">
      <button className={`btn ${reviewed ? 'btn-on' : ''}`} type="button" onClick={() => store.markReviewed(c.id, !reviewed)} aria-pressed={reviewed}>
        <Icon name="check" size={15} /> {reviewed ? 'Reviewed' : 'Mark reviewed'}
      </button>
      <button className="btn btn-danger" type="button" onClick={() => setComposing(true)} disabled={s.status === 'complete'}>
        <Icon name="shield" size={15} /> Escalate to director
      </button>
      {composing && (
        <div className="composer-pop" role="dialog" aria-label="Escalate to director">
          <label htmlFor="esc-note" className="composer-label">
            Note for the director
          </label>
          <textarea
            id="esc-note"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            autoFocus
            onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          />
          <div className="composer-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setComposing(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={text.trim().length < 10}
              onClick={() => {
                store.escalate(c.id, text.trim());
                setComposing(false);
              }}
            >
              <Icon name="send" size={14} /> Send to director
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ */

function TrendChart({ hist, thresholds }: { hist: ReturnType<typeof useHistory> & object; thresholds: { yellow: number; orange: number; red: number } }) {
  const x = hist.map((h) => h.bd);
  return (
    <LineChart
      ariaLabel="Adjusted score and raw pace over the last 60 business days"
      x={x}
      yMax={150}
      height={250}
      formatX={(v) => fmtBd(v)}
      formatY={(v) => `${Math.round(v)}`}
      bands={[
        { from: 0, to: thresholds.red, className: 'band-red' },
        { from: thresholds.red, to: thresholds.orange, className: 'band-orange' },
        { from: thresholds.orange, to: thresholds.yellow, className: 'band-yellow' },
      ]}
      refLines={[{ y: 100, label: 'on pace' }]}
      series={[
        { id: 'adj', label: 'Adjusted score', color: 'var(--series-1)', values: hist.map((h) => Math.min(150, h.adjusted)) },
        { id: 'raw', label: 'Raw pace %', color: 'var(--series-3)', values: hist.map((h) => Math.min(150, h.pace)), dashed: true, width: 1.75 },
      ]}
      tooltipExtra={(i) => (
        <div className="tt-foot">
          {hist[i].status === 'low-signal' ? 'Not scored' : hist[i].tier === 'ok' ? 'No flag' : `${hist[i].tier} flag`} · {fmtNum(hist[i].atRisk)} at risk
        </div>
      )}
    />
  );
}

/* ------------------------------------------------------------------------ */

function PipelineTable({ c, s }: { c: CohortData; s: CohortScore }) {
  const store = useStore();
  const ov = store.state.overrides[c.id] ?? {};
  const maxWip = Math.max(1, ...s.stages.map((st) => st.wip + st.stale));
  return (
    <div className="pipe-wrap">
      <table className="pipe">
        <thead>
          <tr>
            <th>Milestone</th>
            <th className="num" title="Historical median duration, business days. Editable: overrides apply to this cohort only.">
              Median
            </th>
            <th>Waiting now</th>
            <th className="num" title="Business days left to finish this stage and still clear every stage after it at historical speed">
              Window
            </th>
            <th className="num">Needed / day</th>
            <th className="num">Actual / day</th>
            <th>Pace (80% band)</th>
          </tr>
        </thead>
        <tbody>
          {s.stages.map((st) => (
            <tr key={st.id} className={`${st.index === s.bottleneck ? 'is-bottleneck' : ''} ${st.remaining === 0 ? 'is-done' : ''}`}>
              <td>
                <div className="pipe-name">
                  {st.index === s.bottleneck && <span className="bn-tag">Bottleneck</span>}
                  {st.name}
                </div>
                <div className="c-sub">{OWNER_LABEL[st.owner]}</div>
              </td>
              <td className="num">
                <OverrideInput stage={st} baseline={c.stages[st.index].medianBd} onChange={(v) => store.setOverride(c.id, st.id, v)} overridden={ov[st.id] !== undefined} />
              </td>
              <td>
                <div className="wip">
                  <div className="wip-bar">
                    <span className="wip-live" style={{ width: `${(st.wip / maxWip) * 100}%` }} />
                    <span className="wip-stale" style={{ width: `${(st.stale / maxWip) * 100}%` }} />
                  </div>
                  <span className="wip-num">
                    {fmtNum(st.wip)}
                    {st.stale > 0 && <span className="muted"> +{st.stale} stale</span>}
                  </span>
                </div>
              </td>
              <td className={`num ${st.infeasible ? 'neg' : ''}`}>{st.remaining === 0 ? '—' : `${st.effectiveWindowBd} bd`}</td>
              <td className="num">{st.remaining === 0 ? '—' : fmtRate(st.requiredRate)}</td>
              <td className="num">
                {fmtRate(st.actualRate)}
                <div className="c-sub">
                  {st.completionsInWindow} in {st.lookbackBd} bd
                </div>
              </td>
              <td>
                {st.remaining === 0 ? (
                  <span className="muted small">{st.stale > 0 ? 'Only stale clients left' : 'Complete'}</span>
                ) : st.infeasible ? (
                  <span className="neg small">Past point of no return</span>
                ) : (
                  <PaceBand pace={st.pace} low={st.paceLow} high={st.paceHigh} muted={!st.active} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="footnote">
        <Icon name="info" size={13} /> Overrides are stored separately from the learned baseline and apply to this cohort only. Gray pace bars are stages that hold too few clients to be the bottleneck.
      </p>
    </div>
  );
}

function OverrideInput({ stage, baseline, overridden, onChange }: { stage: StageScore; baseline: number; overridden: boolean; onChange: (v: number | null) => void }) {
  return (
    <span className={`ov ${overridden ? 'ov-on' : ''}`}>
      <input
        type="number"
        min={0}
        max={200}
        step={1}
        value={stage.medianBd}
        aria-label={`${stage.name} median business days`}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (!Number.isFinite(v) || v < 0) return;
          onChange(v === baseline ? null : v);
        }}
      />
      {overridden && (
        <button type="button" className="ov-reset" onClick={() => onChange(null)} title={`Reset to baseline (${baseline} bd)`} aria-label={`Reset ${stage.name} to baseline`}>
          <Icon name="x" size={12} />
        </button>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------------ */

const CURVE_TEXT = {
  quadratic: 'scaled by 0.5 + 2 × elapsed², which is ×0.5 at open, ×1.0 halfway and ×2.5 on deadline day',
  linear: 'scaled by 0.5 + 2 × elapsed, a straight ramp from ×0.5 at open to ×2.5 on deadline day',
  step: 'scaled by a step function: ×0.5 in the first half, ×1.0 to 80%, ×1.75 to 90%, then ×2.5',
} as const;

function MathSteps({ c, s, b, yellow }: { c: CohortData; s: CohortScore; b: StageScore; yellow: number }) {
  const { config } = useStore();
  const later = s.stages.slice(b.index + 1);
  const adj = applyUrgency(s.pace, s.urgency);
  return (
    <ol className="math">
      <li>
        <div className="m-title">Effective window</div>
        <div className="m-body">
          {s.bdRemaining} business days to the deadline, minus the historical time for every later stage
          {later.length ? ` (${later.map((x) => `${x.name.toLowerCase()} ${x.medianBd}`).join(' + ')} = ${b.downstreamBd})` : ' (none)'}.
        </div>
        <code>
          window = {s.bdRemaining} − {b.downstreamBd} = <b>{b.effectiveWindowBd} bd</b>
        </code>
      </li>
      {b.infeasible ? (
        <li>
          <div className="m-title">Past the point of no return</div>
          <div className="m-body">
            The window is not positive: even a client who cleared {b.name.toLowerCase()} today would need {b.downstreamBd} business days for the steps after it, and only {s.bdRemaining} remain. No completion rate can
            close that gap, so the pace for this stage is 0% by definition and the cohort is red. Recent throughput for reference: {b.completionsInWindow} completions in {b.lookbackBd} business days.
          </div>
          <code>
            pace = <b>0%</b> (infeasible)
          </code>
        </li>
      ) : (
        <>
      <li>
        <div className="m-title">Required rate</div>
        <div className="m-body">Clients who have not yet cleared {b.name.toLowerCase()}, spread across that window.</div>
        <code>
          required = {fmtNum(b.remaining)} ÷ {b.effectiveWindowBd} = <b>{fmtRate(b.requiredRate)} / day</b>
        </code>
      </li>
        <li>
        <div className="m-title">Lookback and actual rate</div>
        <div className="m-body">
          The window is long enough to expect about {config.targetEvents} completions at the required rate (5–20 business days, never before the cohort opened{c.syncedThroughBd ? ', and only through the last synced day' : ''}).
        </div>
        <code>
          actual = {b.completionsInWindow} completions ÷ {b.lookbackBd} bd = <b>{fmtRate(b.actualRate)} / day</b>
        </code>
      </li>
        <li>
        <div className="m-title">Raw pace and its uncertainty</div>
        <div className="m-body">Completions are counts, so the ratio has Poisson noise. The 80% band shows how far it could move by chance.</div>
        <code>
          pace = {fmtRate(b.actualRate)} ÷ {fmtRate(b.requiredRate)} = <b>{fmtScore(s.pace)}%</b> (80% band {fmtScore(b.paceLow)}–{fmtScore(b.paceHigh)}%)
        </code>
      </li>
        </>
      )}
      <li>
        <div className="m-title">Urgency</div>
        <div className="m-body">
          {fmtPct(s.elapsedFraction)} of the timeline has elapsed. The shortfall below 100 is {CURVE_TEXT[config.urgencyCurve]}.
        </div>
        <code>
          adjusted = 100 − (100 − {fmtScore(s.pace)}) × {s.urgency.toFixed(2)} = <b>{fmtScore(adj)}</b>
          {s.pace >= 100 ? ' (ahead of pace: unchanged)' : ''}
        </code>
      </li>
      <li>
        <div className="m-title">Critical path</div>
        <div className="m-body">
          Separately, each open client’s remaining path (time left in their current stage at its median, never less than a quarter of it, plus every later stage) is compared with the days left.
        </div>
        <code>
          at risk = <b>{fmtNum(s.atRisk)}</b> of {fmtNum(s.enrolled)} = {fmtPct(s.atRiskShare, 1)} (flags at {fmtPct(config.atRisk.yellow)} / {fmtPct(config.atRisk.orange)} / {fmtPct(config.atRisk.red)})
        </code>
      </li>
      <li>
        <div className="m-title">Decision</div>
        <div className="m-body">
          Tier = the worse of the score tier (below {yellow} yellow, {config.thresholds.orange} orange, {config.thresholds.red} red, and only if the band’s top is under 100%) and the at-risk tier.
        </div>
        <code>
          status = <b>{s.status}</b>
        </code>
      </li>
    </ol>
  );
}
