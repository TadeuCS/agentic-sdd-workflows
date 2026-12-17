import { useEffect, useState, useSyncExternalStore } from 'react';
import { RunDetailPage } from './pages/RunDetailPage.tsx';
import { RunsPage } from './pages/RunsPage.tsx';
import { WorkersPage } from './pages/WorkersPage.tsx';
import { parseRoute } from './route.ts';

type Theme = 'dark' | 'light';
const THEME_KEY = 'sdd-theme';

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
const snapshot = () => window.location.hash;

function initialTheme(): Theme {
  return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
}

export function App() {
  const route = parseRoute(useSyncExternalStore(subscribe, snapshot));
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const current = (name: 'runs' | 'workers') => (route.name === name || (name === 'runs' && route.name === 'run') ? 'page' : undefined);

  return (
    <>
      <a className="skip" href="#main">Pular para o conteúdo</a>
      <header className="topbar">
        <span className="brand mono">SDD<span aria-hidden="true">/</span>console</span>
        <nav aria-label="Principal">
          <a href="#/" aria-current={current('runs')}>Runs</a>
          <a href="#/workers" aria-current={current('workers')}>Workers</a>
        </nav>
        <button type="button" className="btn btn--ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {`Tema ${theme === 'dark' ? 'escuro' : 'claro'} (alternar)`}
        </button>
      </header>
      <main id="main" tabIndex={-1}>
        {route.name === 'runs' && <RunsPage />}
        {route.name === 'run' && <RunDetailPage id={route.id} />}
        {route.name === 'workers' && <WorkersPage />}
      </main>
    </>
  );
}
