import { useEffect, useState } from 'react';

export type Route =
  | { page: 'queue' }
  | { page: 'cohort'; id: string }
  | { page: 'director' }
  | { page: 'briefs'; id?: string }
  | { page: 'methodology'; section?: string };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'cohort':
      return parts[1] ? { page: 'cohort', id: parts[1] } : { page: 'queue' };
    case 'director':
      return { page: 'director' };
    case 'briefs':
      return { page: 'briefs', id: parts[1] };
    case 'methodology':
      return { page: 'methodology', section: parts[1] };
    default:
      return { page: 'queue' };
  }
}

export function href(r: Route): string {
  switch (r.page) {
    case 'queue':
      return '#/';
    case 'cohort':
      return `#/cohort/${encodeURIComponent(r.id)}`;
    case 'director':
      return '#/director';
    case 'briefs':
      return r.id ? `#/briefs/${encodeURIComponent(r.id)}` : '#/briefs';
    case 'methodology':
      return r.section ? `#/methodology/${r.section}` : '#/methodology';
  }
}

export function navigate(r: Route) {
  window.location.hash = href(r);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
