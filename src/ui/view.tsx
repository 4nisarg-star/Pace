/**
 * Display mode, separate from the demo state so "Reset demo" keeps it.
 *  - operate: only what an analyst or director needs to make the decision.
 *  - logic:   everything the engine knows (scores, bands, rates, history, maths).
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type ViewMode = 'operate' | 'logic';

const KEY = 'litops-pace:view';
const Ctx = createContext<{ mode: ViewMode; setMode: (m: ViewMode) => void }>({ mode: 'operate', setMode: () => {} });

function initial(): ViewMode {
  try {
    return localStorage.getItem(KEY) === 'logic' ? 'logic' : 'operate';
  } catch {
    return 'operate';
  }
}

export function ViewProvider({ children }: { children: ReactNode }) {
  const [mode, set] = useState<ViewMode>(initial);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* private mode: keep it in memory */
    }
    document.documentElement.dataset.view = mode;
  }, [mode]);
  const setMode = useCallback((m: ViewMode) => set(m), []);
  return <Ctx.Provider value={{ mode, setMode }}>{children}</Ctx.Provider>;
}

export const useView = () => useContext(Ctx);
export const useLogic = () => useContext(Ctx).mode === 'logic';
