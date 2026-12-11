import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Read-only debugging/e2e handle (no secrets: settings keys are excluded).
import { useStore } from './store';
(window as unknown as { __codeverse: () => unknown }).__codeverse = () => {
  const s = useStore.getState();
  return { view: s.view, analysis: s.analysis, repo: s.repo?.graph.repo, demo: !!s.demo, selected: s.selected };
};
