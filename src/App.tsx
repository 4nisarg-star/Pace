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

const NAV: Array<{ page: Route['page']; label: string; short: string; icon: IconName; route: Route }> = [
  { page: 'queue', label: 'Analyst queue', short: 'Queue', icon: 'queue', route: { page: 'queue' } },
  { page: 'director', label: 'Director', short: 'Director', icon: 'shield', route: { page: 'director' } },
  { page: 'briefs', label: 'Attorney briefs', short: 'Briefs', icon: 'brief', route: { page: 'briefs' } },
  { page: 'methodology', label: 'Methodology', short: 'Method', icon: 'book', route: { page: 'methodology' } },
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

  const replaying = state.asOfBd !== today;

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#/">
          <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="8" className="brand-bg" />
            <path d="M7 21a9 9 0 0 1 18 0" fill="none" className="brand-arc" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M16 21l5-6" stroke="#f18a59" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="16" cy="21" r="2" className="brand-hub" />
          </svg>
          <span>
            LitOps <b>Pace</b>
          </span>
        </a>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => {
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
            <Icon name={replaying ? 'rewind' : 'clock'} size={16} />
            <span className="asof-label">{replaying ? 'Replaying' : 'Scored nightly · as of'}</span>
            <b>{fmtBd(state.asOfBd, true)}</b>
          </div>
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
          {replaying && (
            <button className="btn btn-sm" type="button" onClick={() => store.setAsOf(today)}>
              Back to today
            </button>
          )}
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
