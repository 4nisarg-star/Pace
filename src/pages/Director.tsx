import { useState } from 'react';
import { fmtBd } from '../engine/calendar';
import { type Escalation, useStore } from '../state/store';
import { Empty, Segmented, StatusBadge } from '../ui/components';
import { fmtNum, fmtScore, relTime } from '../ui/format';
import { Icon } from '../ui/Icon';
import { href } from '../ui/router';
import { Thread } from './Thread';
import { useLogic } from '../ui/view';
import type { Status } from '../engine/types';

type View = 'director' | 'legal' | 'resolved';

export default function Director() {
  const store = useStore();
  const [view, setView] = useState<View>('director');
  const all = store.state.escalations;
  const list = all.filter((e) => e.status === view);
  const count = (v: View) => all.filter((e) => e.status === v).length;
  const logic = useLogic();
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Escalations</p>
          <h1>Director</h1>
          <p className="lede">
            {logic
              ? 'Cohorts an analyst could not resolve. Resolve them here, or send them to legal, which drafts a brief for the litigation team.'
              : 'Decide: resolve it here, or send it to legal.'}
          </p>
        </div>
      </div>
      <div className="toolbar">
        <Segmented<View>
          label="Escalation status"
          value={view}
          onChange={setView}
          options={[
            { value: 'director', label: 'Needs decision', count: count('director') },
            { value: 'legal', label: 'With legal', count: count('legal') },
            { value: 'resolved', label: 'Resolved', count: count('resolved') },
          ]}
        />
      </div>
      {list.length === 0 ? (
        <Empty title={view === 'director' ? 'No open escalations' : 'Nothing here yet'} icon="check">
          {view === 'director' ? 'Escalations from the analyst queue appear here.' : null}
        </Empty>
      ) : (
        <div className="esc-list">
          {list.map((e) => (
            <EscalationCard key={e.id} e={e} />
          ))}
        </div>
      )}
    </div>
  );
}

function EscalationCard({ e }: { e: Escalation }) {
  const store = useStore();
  const c = store.cohortById.get(e.cohortId)!;
  const live = store.scores.get(e.cohortId)!;
  const [decision, setDecision] = useState('');
  const logic = useLogic();
  const changed = Math.round(live.adjusted) !== Math.round(e.snapshot.adjusted) || live.tier !== e.snapshot.tier;
  return (
    <article className={`esc-card esc-${e.status}`}>
      <header className="esc-head">
        <div>
          <a className="esc-title" href={href({ page: 'cohort', id: c.id })}>
            {c.name} <Icon name="chevron" size={14} />
          </a>
          <div className="c-sub">
            {c.campaignName} · opened {relTime(e.openedAt)} · deadline {fmtBd(c.deadlineBd)}
          </div>
        </div>
        <StatusBadge status={live.status as Status} size="sm" />
      </header>
      <dl className={`esc-facts ${logic ? '' : 'esc-facts-3'}`}>
        {logic && (
          <div>
            <dt>Score at escalation</dt>
            <dd>
              {fmtScore(e.snapshot.adjusted)}
              {changed && <span className="muted"> → now {fmtScore(live.adjusted)}</span>}
            </dd>
          </div>
        )}
        <div>
          <dt>Business days left</dt>
          <dd>{live.bdRemaining}</dd>
        </div>
        <div>
          <dt>Open clients</dt>
          <dd>{fmtNum(live.open)}</dd>
        </div>
        <div>
          <dt>At risk</dt>
          <dd className={live.atRisk ? 'risk' : ''}>{fmtNum(live.atRisk)}</dd>
        </div>
      </dl>
      <Thread escalation={e} as="director" />
      {e.status === 'director' && (
        <div className="decision">
          <label htmlFor={`dec-${e.id}`} className="composer-label">
            Director decision
          </label>
          <textarea id={`dec-${e.id}`} rows={2} value={decision} onChange={(ev) => setDecision(ev.target.value)} placeholder="What was decided, and why" />
          <div className="decision-actions">
            <button className="btn" type="button" disabled={!decision.trim()} onClick={() => store.resolve(e.id, 'director', decision.trim())}>
              <Icon name="check" size={15} /> Resolve
            </button>
            <button className="btn btn-danger" type="button" disabled={!decision.trim()} onClick={() => store.escalateToLegal(e.id, decision.trim())}>
              <Icon name="scale" size={15} /> Escalate to legal
            </button>
          </div>
          {logic && (
            <p className="footnote">
              <Icon name="info" size={13} /> Escalating to legal drafts an attorney brief: a delay summary and a timeframe estimate, with no operational detail and no recommended next steps.
            </p>
          )}
        </div>
      )}
      {e.status === 'legal' && (
        <div className="decision-actions">
          <a className="btn" href={href({ page: 'briefs', id: e.id })}>
            <Icon name="brief" size={15} /> View brief
          </a>
        </div>
      )}
    </article>
  );
}
