import { safeDate } from '../brief/brief';
import { fmtBd } from '../engine/calendar';
import { useStore } from '../state/store';
import { Empty } from '../ui/components';
import { fmtNum, relTime } from '../ui/format';
import { Icon } from '../ui/Icon';
import { href } from '../ui/router';
import { useLogic } from '../ui/view';

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function dateOrDash(bd: number): string {
  const d = safeDate(bd);
  return d ? DATE.format(d) : 'Not estimable';
}

export default function Briefs({ id }: { id?: string }) {
  const store = useStore();
  const withBriefs = store.state.escalations.filter((e) => e.brief);
  const current = id ? withBriefs.find((e) => e.id === id) : withBriefs[0];
  const logic = useLogic();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Litigation team</p>
          <h1>Attorney briefs</h1>
          {logic && <p className="lede">What the litigation team sees: a delay summary and a timeframe estimate, never raw operational data or recommended next steps.</p>}
        </div>
      </div>
      {withBriefs.length === 0 ? (
        <Empty title="No briefs yet" icon="brief">
          A brief is drafted when a director escalates a cohort to legal.
        </Empty>
      ) : (
        <div className="briefs">
          <nav className="brief-list" aria-label="Briefs">
            {withBriefs.map((e) => {
              const c = store.cohortById.get(e.cohortId)!;
              return (
                <a key={e.id} href={href({ page: 'briefs', id: e.id })} className={`brief-link ${current?.id === e.id ? 'on' : ''}`} aria-current={current?.id === e.id ? 'page' : undefined}>
                  <span className="bl-title">{c.name}</span>
                  <span className="c-sub">
                    {c.campaignName} · {relTime(e.brief!.generatedAt)}
                  </span>
                  {!e.acknowledged && <span className="dot-new" aria-label="Not yet acknowledged" />}
                </a>
              );
            })}
          </nav>
          {current && current.brief && (
            <article className="brief">
              <div className="stamp">Auto-drafted · internal use only</div>
              <h2 className="brief-title">{current.brief.title}</h2>
              <p className="brief-sub">{current.brief.subtitle}</p>

              <div className="brief-figs">
                <div>
                  <span className="bf-val">{fmtNum(current.brief.figures.open)}</span>
                  <span className="bf-label">clients not ready to file</span>
                </div>
                <div>
                  <span className="bf-val risk">{fmtNum(current.brief.figures.atRisk)}</span>
                  <span className="bf-label">cannot meet the deadline on usual timing</span>
                </div>
                <div>
                  <span className="bf-val">{current.brief.figures.bdRemaining}</span>
                  <span className="bf-label">business days to deadline</span>
                </div>
              </div>

              <h3>Situation</h3>
              <p>{current.brief.summary}</p>
              <h3>Where the delay is</h3>
              <p>{current.brief.cause}</p>
              <h3>Timeframe estimate</h3>
              <p>{current.brief.timeline}</p>

              <div className="timeline">
                <TimelineItem label="Filing deadline" value={fmtBd(current.brief.deadlineBd, true)} />
                <TimelineItem
                  label="At current pace"
                  value={dateOrDash(current.brief.currentFinishBd)}
                  tone={!Number.isFinite(current.brief.currentFinishBd) || current.brief.currentFinishBd > current.brief.deadlineBd ? 'bad' : 'good'}
                />
                <TimelineItem
                  label="At best sustained pace"
                  value={dateOrDash(current.brief.bestFinishBd)}
                  tone={!Number.isFinite(current.brief.bestFinishBd) || current.brief.bestFinishBd > current.brief.deadlineBd ? 'bad' : 'good'}
                />
              </div>

              <p className="footnote">
                <Icon name="info" size={13} /> Estimates use the cohort’s measured completion rate and the historical median for each remaining milestone. In production this structured payload is passed to an LLM to draft the prose; here a fixed template drafts it so every sentence traces to a number. Generated {new Date(current.brief.generatedAt).toLocaleString()}.
              </p>

              <div className="brief-actions">
                {current.acknowledged ? (
                  <span className="ack">
                    <Icon name="check" size={15} /> Acknowledged
                  </span>
                ) : (
                  <button className="btn btn-primary" type="button" onClick={() => store.acknowledge(current.id)}>
                    <Icon name="check" size={15} /> Acknowledge receipt
                  </button>
                )}
                <button className="btn btn-ghost" type="button" onClick={() => window.print()}>
                  <Icon name="doc" size={15} /> Print / save PDF
                </button>
              </div>
            </article>
          )}
        </div>
      )}
    </div>
  );
}

function TimelineItem({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`tl-item ${tone ? `tl-${tone}` : ''}`}>
      <span className="tl-label">{label}</span>
      <span className="tl-val">{value}</span>
    </div>
  );
}
