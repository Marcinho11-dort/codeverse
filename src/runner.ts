/** Runs analyses in a Web Worker so the UI never blocks, and wires results into the store. */
import type { RepoMeta } from './core/types';
import type { AnalysisResult } from './core/analyze';
import type { WorkerRequest } from './worker/analysis.worker';
import { prepareRepo, useStore, type LoadedRepo } from './store';

let current: Worker | null = null;

function run(req: WorkerRequest, label: string): Promise<LoadedRepo> {
  current?.terminate();
  const worker = new Worker(new URL('./worker/analysis.worker.ts', import.meta.url), { type: 'module' });
  current = worker;
  const { setAnalysis } = useStore.getState();
  setAnalysis({ status: 'running', label, progress: { phase: 'metadata', done: 0, total: 1, message: 'Запуск движка анализа' } });
  return new Promise((resolve, reject) => {
    worker.onmessage = (ev) => {
      const msg = ev.data;
      if (msg.type === 'progress') setAnalysis({ status: 'running', label, progress: msg.progress });
      else if (msg.type === 'done') {
        const { graph, sources } = msg.result as AnalysisResult;
        worker.terminate();
        if (current === worker) current = null;
        resolve(prepareRepo(graph, sources));
      } else if (msg.type === 'error') {
        console.error('[CODEVERSE] analysis failed:', msg.message);
        worker.terminate();
        if (current === worker) current = null;
        setAnalysis({ status: 'error', label, error: msg.message, errorKind: msg.kind });
        reject(new Error(msg.message));
      }
    };
    worker.onerror = (e) => {
      console.error('[CODEVERSE] analysis worker error', e.message, e.filename, e.lineno);
      worker.terminate();
      setAnalysis({ status: 'error', label, error: `Сбой движка анализа: ${e.message}`, errorKind: 'other' });
      reject(new Error(e.message));
    };
    worker.postMessage(req);
  });
}

export function cancelAnalysis() {
  current?.terminate();
  current = null;
  useStore.getState().setAnalysis({ status: 'idle' });
}

export async function analyzeGitHub(owner: string, repo: string, branch?: string): Promise<void> {
  const s = useStore.getState();
  const loaded = await run({ type: 'github', options: { owner, repo, branch, token: s.settings.githubToken || undefined, maxFiles: s.settings.maxFiles } }, `${owner}/${repo}`);
  const st = useStore.getState();
  st.setRepo(loaded);
  st.setAnalysis({ status: 'idle' });
  st.addRecent({ owner: loaded.graph.repo.owner, repo: loaded.graph.repo.name, branch: loaded.graph.repo.branch });
  st.setView('explore');
  window.location.hash = `#/r/${loaded.graph.repo.owner}/${loaded.graph.repo.name}@${encodeURIComponent(loaded.graph.repo.branch)}`;
}

/** CODEVERSE's own source code, bundled at build time: a real, offline demo repository. */
async function loadOwnSource(): Promise<Record<string, string>> {
  // Eager: the raw strings are inlined at build time (lazy raw chunks proved unreliable with the bundler).
  const mods = import.meta.glob<string>(['/src/**/*.{ts,tsx,css}', '/tests/**/*.ts', '/package.json', '/tsconfig.json'], { query: '?raw', import: 'default', eager: true });
  const files: Record<string, string> = {};
  for (const [p, text] of Object.entries(mods)) files[p.replace(/^\//, '')] = text;
  return files;
}

const DEMO_META: RepoMeta = { owner: 'codeverse', name: 'codeverse', branch: 'bundled', description: 'Это приложение, анализирующее само себя.', origin: 'bundled' };

export async function loadDemo(enter: boolean): Promise<LoadedRepo> {
  const st = useStore.getState();
  let demo = st.demo;
  if (!demo) {
    const files = await loadOwnSource();
    demo = await run({ type: 'local', repo: DEMO_META, files }, 'CODEVERSE (встроенное демо)');
    useStore.getState().setDemo(demo);
  }
  useStore.getState().setAnalysis({ status: 'idle' });
  if (enter) {
    useStore.getState().setRepo(demo);
    useStore.getState().setView('explore');
    window.location.hash = '#/demo';
  }
  return demo;
}
