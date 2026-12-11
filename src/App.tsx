import { useEffect } from 'react';
import { useStore } from './store';
import Landing from './components/Landing';
import Explorer from './components/Explorer';
import SettingsModal, { ShortcutsModal } from './components/SettingsModal';
import ErrorBoundary from './components/ErrorBoundary';
import { analyzeGitHub, loadDemo } from './runner';

/** Hash routes: #/r/owner/repo@branch (shareable analysis link) and #/demo. */
function routeFromHash() {
  const h = decodeURIComponent(window.location.hash);
  const st = useStore.getState();
  const m = /^#\/r\/([\w.-]+)\/([\w.-]+)(?:@(.+))?$/.exec(h);
  if (m) {
    const cur = st.repo?.graph.repo;
    if (cur && cur.owner === m[1] && cur.name === m[2]) { st.setView('explore'); return; }
    analyzeGitHub(m[1], m[2], m[3]).catch(() => st.setView('landing'));
    return;
  }
  if (h === '#/demo') { loadDemo(true).catch(() => st.setView('landing')); return; }
  if (!h || h === '#' || h === '#/') st.setView('landing');
}

export default function App() {
  const view = useStore((s) => s.view);
  const repo = useStore((s) => s.repo);
  useEffect(() => {
    routeFromHash();
    const on = () => routeFromHash();
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  return (
    <ErrorBoundary label="CODEVERSE">
      {view === 'explore' && repo ? <Explorer /> : <Landing />}
      <SettingsModal />
      <ShortcutsModal />
    </ErrorBoundary>
  );
}
