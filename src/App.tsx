import { useMemo } from 'react';
import { fmtBd } from './engine/calendar';
import CohortDetail from './pages/CohortDetail';
import Briefs from './pages/Briefs';
import Director from './pages/Director';
import Methodology from './pages/Methodology';
import Queue from './pages/Queue';
import { useStore } from './state/store';
import { Icon, type IconName } from './ui/Icon';
import { href, useRoute, type Route } from './ui/router';
import { useView, type ViewMode } from './ui/view';

const NAV: Array<{ page: Route['page']; label: string; short: string; icon: IconName; route: Route; logicOnly?: boolean }> = [
  { page: 'queue', label: 'Analyst queue', short: 'Queue', icon: 'queue', route: { page: 'queue' } },
  { page: 'director', label: 'Director', short: 'Director', icon: 'shield', route: { page: 'director' } },
  { page: 'briefs', label: 'Attorney briefs', short: 'Briefs', icon: 'brief', route: { page: 'briefs' } },
  { page: 'methodology', label: 'Methodology', short: 'Method', icon: 'book', route: { page: 'methodology' }, logicOnly: true },
];

const REPLAY_DAYS = 60;

export default function App() {
  const route = useRoute();
  const store = useStore();
  const { state, today } = store;
  const active = route.page === 'cohort' ? 'queue' : route.page;

  const counts = useMemo(() => {
    const director = state.escalations.filter((e) => e.status === 'director').length;
    const legal = state.escalations.filter((e) => e.status === 'legal' && !e.acknowledged).length;
    return { director, briefs: legal };
  }, [state.escalations]);

  const { mode, setMode } = useView();
  const logic = mode === 'logic';
  const replaying = state.asOfBd !== today;
  const nav = NAV.filter((n) => logic || !n.logicOnly || active === n.page);

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#/">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="brand-mark">
            <rect x="0.5" y="0.5" width="23" height="23" fill="none" />
            <path d="M5 16a7 7 0 0 1 14 0" fill="none" />
            <path d="M12 16l4-5" className="brand-needle" />
          </svg>
          <span className="brand-name">
            LitOps <b>Pace</b>
          </span>
        </a>
        <nav className="nav" aria-label="Main">
          {nav.map((n) => {
            const badge = n.page === 'director' ? counts.director : n.page === 'briefs' ? counts.briefs : 0;
            return (
              <a key={n.page} href={href(n.route)} className={`nav-item ${active === n.page ? 'active' : ''}`} aria-current={active === n.page ? 'page' : undefined}>
                <Icon name={n.icon} size={18} />
                <span className="nav-label">{n.label}</span>
                <span className="nav-short">{n.short}</span>
                {badge > 0 && <span className="nav-badge">{badge}</span>}
              </a>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <p>
            Academic project. All campaigns, cohorts, vendors and clients are <b>synthetic</b>.
          </p>
          <button className="btn btn-ghost btn-sm" onClick={store.resetDemo} type="button">
            <Icon name="reset" size={14} /> Reset demo
          </button>
        </div>
      </aside>

      <div className="main">
        <header className={`topbar ${replaying ? 'replaying' : ''}`}>
          <div className="asof">
            <span className={`live-dot ${replaying ? 'off' : ''}`} aria-hidden />
            <span className="asof-label">{replaying ? 'Replaying' : 'As of'}</span>
            <b>{fmtBd(state.asOfBd, true)}</b>
          </div>
          {logic && (
            <label className="replay">
              <span className="sr-only">Replay the portfolio as of an earlier business day</span>
              <input
                type="range"
                min={today - REPLAY_DAYS}
                max={today}
                step={1}
                value={state.asOfBd}
                onChange={(e) => store.setAsOf(Number(e.target.value))}
                aria-valuetext={fmtBd(state.asOfBd, true)}
              />
            </label>
          )}
          {replaying && (
            <button className="btn btn-sm" type="button" onClick={() => store.setAsOf(today)}>
              Back to today
            </button>
          )}
          <div className="view-toggle" role="radiogroup" aria-label="View">
            {(['operate', 'logic'] as ViewMode[]).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                className={mode === m ? 'on' : ''}
                onClick={() => setMode(m)}
                title={m === 'operate' ? 'Only what you need to act' : 'Every number behind the decision'}
              >
                {m === 'operate' ? 'Operate' : 'Logic'}
              </button>
            ))}
          </div>
        </header>

        <main className="content">
          {route.page === 'queue' && <Queue />}
          {route.page === 'cohort' && <CohortDetail id={route.id} />}
          {route.page === 'director' && <Director />}
          {route.page === 'briefs' && <Briefs id={route.id} />}
          {route.page === 'methodology' && <Methodology section={route.section} />}
        </main>
      </div>
    </div>
  );
}
