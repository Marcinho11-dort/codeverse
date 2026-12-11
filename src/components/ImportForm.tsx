import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { GitHubClient, parseRepoUrl, type RepoInfo } from '../core/github';
import { analyzeGitHub, cancelAnalysis, loadDemo } from '../runner';

const EXAMPLES = ['pmndrs/zustand', 'psf/requests', 'expressjs/express', 'pallets/flask', 'sindresorhus/ky'];

const PHASES = ['metadata', 'tree', 'fetch', 'parse', 'graph'] as const;
const PHASE_LABEL: Record<string, string> = { metadata: 'Репозиторий', tree: 'Дерево файлов', fetch: 'Загрузка', parse: 'Разбор', graph: 'Связи' };

export default function ImportForm({ compact }: { compact?: boolean }) {
  const analysis = useStore((s) => s.analysis);
  const recent = useStore((s) => s.recent);
  const token = useStore((s) => s.settings.githubToken);
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState<{ ref: string; data?: RepoInfo; branches?: string[]; error?: string; loading?: boolean } | null>(null);
  const [branch, setBranch] = useState('');
  const ref = parseRepoUrl(url);
  const invalid = url.trim().length > 0 && !ref;
  const running = analysis.status === 'running' && !analysis.label?.includes('bundled');

  // Debounced repository lookup for metadata + branch list.
  useEffect(() => {
    if (!ref) { setInfo(null); return; }
    const key = `${ref.owner}/${ref.repo}`;
    if (info?.ref === key) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setInfo({ ref: key, loading: true });
      const gh = new GitHubClient({ token: token || undefined });
      try {
        const data = await gh.repo(ref.owner, ref.repo, ctrl.signal);
        let branches: string[] = [data.defaultBranch];
        try { branches = await gh.branches(ref.owner, ref.repo, ctrl.signal); } catch { /* keep default only */ }
        if (!branches.includes(data.defaultBranch)) branches.unshift(data.defaultBranch);
        setInfo({ ref: key, data, branches });
        setBranch(ref.branch ?? data.defaultBranch);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setInfo({ ref: key, error: (err as Error).message });
      }
    }, 450);
    return () => { clearTimeout(t); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref?.owner, ref?.repo, token]);

  const go = (owner: string, repo: string, br?: string) => { analyzeGitHub(owner, repo, br).catch(() => { /* error shown from store */ }); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ref || running) return;
    go(ref.owner, ref.repo, branch || ref.branch);
  };

  const p = analysis.progress;
  const phaseIdx = p ? PHASES.indexOf(p.phase as (typeof PHASES)[number]) : -1;

  return (
    <div className={`import ${compact ? 'compact' : ''}`}>
      <form onSubmit={submit} className={`import-row ${invalid ? 'invalid' : ''}`}>
        <span className="import-prefix">github.com/</span>
        <input
          value={url} onChange={(e) => setUrl(e.target.value)} placeholder="владелец/репозиторий или полный URL GitHub"
          aria-label="URL репозитория GitHub" aria-invalid={invalid} spellCheck={false} disabled={running}
        />
        {info?.branches && info.branches.length > 1 && (
          <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Ветка" disabled={running}>
            {info.branches.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        )}
        {running
          ? <button type="button" className="btn" onClick={cancelAnalysis}>Отмена</button>
          : <button type="submit" className="btn primary" disabled={!ref}>Построить карту →</button>}
      </form>

      <div className="import-status" aria-live="polite">
        {invalid && <span className="err">Это не похоже на репозиторий GitHub. Попробуйте «владелец/репозиторий».</span>}
        {!running && info?.loading && <span className="muted">Ищу {info.ref}…</span>}
        {!running && info?.data && (
          <span className="repo-card">
            <b>{info.data.owner}/{info.data.name}</b>
            <span>★ {info.data.stars.toLocaleString('ru-RU')}</span>
            {info.data.description && <span className="muted ellipsis">{info.data.description}</span>}
          </span>
        )}
        {!running && info?.error && <span className="err">{info.error}</span>}
        {analysis.status === 'error' && !analysis.label?.includes('bundled') && <span className="err">{analysis.error}</span>}
      </div>

      {running && p && (
        <div className="progress" role="status">
          <div className="phases">
            {PHASES.map((ph, i) => <span key={ph} className={i < phaseIdx ? 'done' : i === phaseIdx ? 'active' : ''}>{PHASE_LABEL[ph]}</span>)}
          </div>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} /></div>
          <div className="muted mono">{analysis.label} · {p.message}</div>
        </div>
      )}

      {!compact && !running && (
        <div className="examples">
          <span className="muted">Попробуйте</span>
          {EXAMPLES.map((ex) => <button key={ex} className="chip" onClick={() => { setUrl(ex); const [o, r] = ex.split('/'); go(o, r); }}>{ex}</button>)}
          <button className="chip accent" onClick={() => loadDemo(true)}>Сам CODEVERSE · офлайн</button>
        </div>
      )}
      {!compact && !running && recent.length > 0 && (
        <div className="examples">
          <span className="muted">Недавние</span>
          {recent.map((r) => <button key={`${r.owner}/${r.repo}`} className="chip ghost" onClick={() => go(r.owner, r.repo, r.branch)}>{r.owner}/{r.repo}</button>)}
        </div>
      )}
    </div>
  );
}
