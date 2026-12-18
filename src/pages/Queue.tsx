import { useMemo, useState } from 'react';
import { fmtBd } from '../engine/calendar';
import type { CohortData, CohortScore, Status } from '../engine/types';
import { openEscalationFor, useStore } from '../state/store';
import { DataBadges, Empty, Segmented, Sparkline, StatusBadge } from '../ui/components';
import { STATUS_META, fmtNum, fmtScore, fmtSlack } from '../ui/format';
import { useHistory } from '../ui/history';
import { Icon } from '../ui/Icon';
import { href } from '../ui/router';
import { useLogic } from '../ui/view';

type Filter = 'flagged' | 'red' | 'orange' | 'yellow' | 'gray' | 'data' | 'all';
type Sort = 'priority' | 'deadline' | 'score' | 'campaign';

export default function Queue() {
  const store = useStore();
  const { portfolio, scores, config } = store;
  const [filter, setFilter] = useState<Filter>('flagged');
  const [sort, setSort] = useState<Sort>('priority');
  const [campaign, setCampaign] = useState('');
  const [q, setQ] = useState('');
  const logic = useLogic();

  const rows = useMemo(() => portfolio.cohorts.map((c) => ({ c, s: scores.get(c.id)! })), [portfolio, scores]);

  const counts = useMemo(() => {
    const n = { red: 0, orange: 0, yellow: 0, gray: 0, ok: 0, data: 0, done: 0, atRisk: 0, open: 0 };
    for (const { s } of rows) {
      if (s.status === 'red') n.red++;
      else if (s.status === 'orange') n.orange++;
      else if (s.status === 'yellow') n.yellow++;
      else if (s.status === 'low-signal') n.gray++;
      else if (s.status === 'complete') n.done++;
      else n.ok++;
      if (s.data.stall || s.data.spike) n.data++;
      n.atRisk += s.atRisk;
      n.open += s.open;
    }
    return n;
  }, [rows]);
  const flagged = counts.red + counts.orange + counts.yellow;
  const active = rows.length - counts.done;

  const effFilter: Filter = !logic && filter === 'gray' ? 'flagged' : filter;
  const effSort: Sort = logic ? sort : 'priority';
  const effCampaign = logic ? campaign : '';

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rows.filter(({ c, s }) => {
      if (effCampaign && c.campaignId !== effCampaign) return false;
      if (needle && !`${c.name} ${c.campaignName} ${c.segment} ${c.vendor}`.toLowerCase().includes(needle)) return false;
      switch (effFilter) {
        case 'flagged':
          return s.status === 'red' || s.status === 'orange' || s.status === 'yellow';
        case 'red':
        case 'orange':
        case 'yellow':
          return s.status === effFilter;
        case 'gray':
          return s.status === 'low-signal';
        case 'data':
          return s.data.stall || s.data.spike;
        default:
          return true;
      }
    });
    const cmpScore = (a: CohortScore, b: CohortScore) => (Number.isFinite(a.adjusted) ? a.adjusted : 1e9) - (Number.isFinite(b.adjusted) ? b.adjusted : 1e9);
    list.sort((a, b) => {
      switch (effSort) {
        case 'deadline':
          return a.s.bdRemaining - b.s.bdRemaining;
        case 'score':
          return cmpScore(a.s, b.s);
        case 'campaign':
          return a.c.campaignName.localeCompare(b.c.campaignName) || a.c.name.localeCompare(b.c.name);
        default:
          return STATUS_META[a.s.status].rank - STATUS_META[b.s.status].rank || b.s.atRiskShare - a.s.atRiskShare || cmpScore(a.s, b.s);
      }
    });
    return list;
  }, [rows, effFilter, effSort, effCampaign, q]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Analyst</p>
          <h1>Queue</h1>
          {logic ? (
            <p className="lede">
              {active} active cohorts across {portfolio.campaigns.length} campaigns, {fmtNum(counts.open)} open clients. Flagged cohorts first, most severe at the top.
            </p>
          ) : (
            <p className="lede">{flagged} cohorts need attention, most urgent first.</p>
          )}
        </div>
      </div>

      <div className={`kpis ${logic ? '' : 'kpis-3'}`}>
        <button className={`kpi kpi-red ${filter === 'red' ? 'on' : ''}`} onClick={() => setFilter(filter === 'red' ? 'flagged' : 'red')} type="button">
          <span className="kpi-label">
            <Icon name="octagon" size={14} /> Critical
          </span>
          <span className="kpi-value">{counts.red}</span>
          {logic && <span className="kpi-sub">act now · director notified</span>}
        </button>
        <button className={`kpi kpi-orange ${filter === 'orange' ? 'on' : ''}`} onClick={() => setFilter(filter === 'orange' ? 'flagged' : 'orange')} type="button">
          <span className="kpi-label">
            <Icon name="alert" size={14} /> Behind
          </span>
          <span className="kpi-value">{counts.orange}</span>
          {logic && <span className="kpi-sub">investigate today</span>}
        </button>
        <button className={`kpi kpi-yellow ${filter === 'yellow' ? 'on' : ''}`} onClick={() => setFilter(filter === 'yellow' ? 'flagged' : 'yellow')} type="button">
          <span className="kpi-label">
            <Icon name="flag" size={14} /> Watch
          </span>
          <span className="kpi-value">{counts.yellow}</span>
          {logic && <span className="kpi-sub">awareness</span>}
        </button>
        {logic && (
        <div className="kpi kpi-plain">
          <span className="kpi-label">
            <Icon name="gauge" size={14} /> Flag rate
          </span>
          <span className="kpi-value">{Math.round((flagged / Math.max(1, active)) * 100)}%</span>
          <span className="kpi-sub">target 15–25% · {fmtNum(counts.atRisk)} clients at risk</span>
        </div>
        )}
      </div>

      <div className="toolbar">
        <Segmented<Filter>
          label="Filter cohorts"
          value={effFilter}
          onChange={setFilter}
          options={[
            { value: 'flagged', label: 'Flagged', count: flagged },
            ...(logic ? [{ value: 'gray' as Filter, label: 'Not scored', count: counts.gray }] : []),
            { value: 'data', label: 'Data alerts', count: counts.data },
            { value: 'all', label: 'All', count: rows.length },
          ]}
        />
        <div className="toolbar-right">
          <label className="search">
            <Icon name="search" size={15} />
            <input type="search" placeholder="Search cohort, campaign, vendor" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search cohorts" />
          </label>
          {logic && (
          <select value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign">
            <option value="">All campaigns</option>
            {portfolio.campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          )}
          {logic && (
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="priority">Sort: priority</option>
            <option value="deadline">Sort: deadline</option>
            <option value="score">Sort: score</option>
            <option value="campaign">Sort: campaign</option>
          </select>
          )}
        </div>
      </div>

      <div className={`table ${logic ? 'table-logic' : 'table-operate'}`} role="table" aria-label="Cohorts">
        <div className="trow thead" role="row">
          <div role="columnheader">Cohort</div>
          <div role="columnheader">{logic ? 'Bottleneck' : 'Stuck at'}</div>
          <div role="columnheader">Deadline</div>
          {logic && (
            <div role="columnheader" className="num">
              Score
            </div>
          )}
          {logic && <div role="columnheader">30-day trend</div>}
          <div role="columnheader" className="num c-risk">
            At risk
          </div>
          <div role="columnheader">Status</div>
          <div aria-hidden />
        </div>
        {visible.length === 0 && (
          <Empty title="Nothing here" icon="check">
            No cohorts match these filters.
          </Empty>
        )}
        {visible.map(({ c, s }) => (
          <QueueRow key={c.id} c={c} s={s} yellow={config.thresholds.yellow} logic={logic} />
        ))}
      </div>
    </div>
  );
}

function QueueRow({ c, s, yellow, logic }: { c: CohortData; s: CohortScore; yellow: number; logic: boolean }) {
  return logic ? <QueueRowLogic c={c} s={s} yellow={yellow} /> : <QueueRowBody c={c} s={s} hist={undefined} yellow={yellow} logic={false} />;
}

/** Only the logic view computes score history, so Operate stays fast. */
function QueueRowLogic({ c, s, yellow }: { c: CohortData; s: CohortScore; yellow: number }) {
  const store = useStore();
  const hist = useHistory(c, store.state.asOfBd, 30, 2, store.config, store.state.overrides[c.id]);
  return <QueueRowBody c={c} s={s} hist={hist} yellow={yellow} logic />;
}

function QueueRowBody({ c, s, hist, yellow, logic }: { c: CohortData; s: CohortScore; hist: ReturnType<typeof useHistory> | undefined; yellow: number; logic: boolean }) {
  const store = useStore();
  const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
  const esc = openEscalationFor(store, c.id);
  const reviewed = store.state.reviewed[c.id];
  const slack = fmtSlack(s.projection.slackBd);
  const status: Status = s.status;
  return (
    <a className={`trow row-${STATUS_META[status].cls}`} role="row" href={href({ page: 'cohort', id: c.id })}>
      <div role="cell" className="c-name">
        <span className="c-title">
          {c.name}
          {esc && (
            <span className="chip chip-esc" title={esc.status === 'legal' ? 'Escalated to legal' : 'With director'}>
              <Icon name={esc.status === 'legal' ? 'scale' : 'shield'} size={12} />
              {esc.status === 'legal' ? 'Legal' : 'Director'}
            </span>
          )}
          {reviewed && !esc && (
            <span className="chip chip-reviewed" title="Marked reviewed">
              <Icon name="check" size={12} /> Reviewed
            </span>
          )}
        </span>
        <span className="c-sub">
          {c.campaignName} · {fmtNum(s.enrolled)} clients
        </span>
      </div>
      <div role="cell" className="c-stage">
        <span>{b?.name ?? '—'}</span>
        <span className="c-sub">{b ? `${fmtNum(b.wip)} waiting` : s.stale ? `${s.stale} ${logic ? 'stale' : 'unresponsive'}` : ''}</span>
      </div>
      <div role="cell" className="c-deadline">
        <span className={s.bdRemaining <= 10 ? 'urgent' : ''}>{s.bdRemaining} bd</span>
        <span className="c-sub">{fmtBd(c.deadlineBd)}</span>
      </div>
      {logic && (
        <div role="cell" className="num c-score">
          <span className="score">{fmtScore(s.adjusted)}</span>
          <span className="c-sub">{Number.isFinite(s.pace) ? `raw ${fmtScore(s.pace)}` : 'no ratio'}</span>
        </div>
      )}
      {logic && (
        <div role="cell" className="c-trend">
          <Sparkline values={hist ? hist.map((h) => h.adjusted) : null} yellow={yellow} />
        </div>
      )}
      <div role="cell" className="num c-risk">
        <span className={s.atRisk > 0 ? 'risk' : 'muted'}>
          {fmtNum(s.atRisk)}
          <span className="m-only"> at risk ·</span>
        </span>
        <span className={`c-sub slack-${slack.tone}`}>{slack.text}</span>
      </div>
      <div role="cell" className="c-status">
        <StatusBadge status={status} size="sm" />
        <DataBadges s={s} compact />
      </div>
      <Icon name="chevron" size={16} className="row-chev" />
    </a>
  );
}
