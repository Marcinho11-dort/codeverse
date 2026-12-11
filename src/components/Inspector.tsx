import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { LANG_COLORS, LANG_LABEL } from '../core/lang';
import { GitHubClient } from '../core/github';
import CodeView from './CodeView';

const STATUS_TEXT: Record<string, string> = {
  parsed: 'Разобран',
  'parse-error': 'Разобран с синтаксическими ошибками',
  unsupported: 'Язык не поддерживается',
  'skipped-size': 'Не разобран (слишком большой)',
  'skipped-limit': 'Не разобран (лимит анализа)',
  'fetch-failed': 'Ошибка загрузки',
};

function formatBytes(n: number) {
  return n < 1024 ? `${n} Б` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} КБ` : `${(n / 1048576).toFixed(1)} МБ`;
}

export default function Inspector() {
  const repo = useStore((s) => s.repo);
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const focusPaths = useStore((s) => s.focusPaths);
  const token = useStore((s) => s.settings.githubToken);
  const [tab, setTab] = useState<'overview' | 'code'>('overview');
  const [line, setLine] = useState<number | null>(null);
  const pendingLine = useRef<{ path: string; line: number } | null>(null);
  const [lazy, setLazy] = useState<{ path: string; text?: string; error?: string; loading?: boolean } | null>(null);

  useEffect(() => {
    const onGoto = (e: Event) => {
      const { path, line: l } = (e as CustomEvent).detail;
      pendingLine.current = { path, line: l };
      if (path === useStore.getState().selected) { setTab('code'); setLine(l); }
    };
    window.addEventListener('codeverse:goto-line', onGoto);
    return () => window.removeEventListener('codeverse:goto-line', onGoto);
  }, []);

  // On selection change, apply a pending jump-to-line for that file, otherwise reset.
  useEffect(() => {
    const p = pendingLine.current;
    if (p && p.path === selected) { setTab('code'); setLine(p.line); }
    else setLine(null);
    pendingLine.current = null;
  }, [selected]);

  const file = repo && selected ? repo.graph.files[selected] : null;
  const source = file ? repo!.sources[file.path] ?? (lazy?.path === file.path ? lazy.text : undefined) : undefined;

  useEffect(() => {
    if (!repo || !file || tab !== 'code' || repo.sources[file.path] !== undefined) return;
    if (repo.graph.repo.origin !== 'github' || file.size > 400_000) return;
    if (lazy?.path === file.path) return;
    const ctrl = new AbortController();
    setLazy({ path: file.path, loading: true });
    const { owner, name, branch } = repo.graph.repo;
    new GitHubClient({ token: token || undefined }).raw(owner, name, branch, file.path, ctrl.signal)
      .then((text) => setLazy({ path: file.path, text }))
      .catch((err) => { if (err.name !== 'AbortError') setLazy({ path: file.path, error: err.message }); });
    return () => ctrl.abort();
  }, [repo, file, tab, token, lazy?.path]);

  if (!repo || !file) return null;
  const out = repo.index.out.get(file.path) ?? [];
  const inn = repo.index.in.get(file.path) ?? [];
  const externals = repo.graph.externals.filter((x) => x.importers.includes(file.path));
  const unresolved = repo.graph.unresolved.filter((u) => u.from === file.path);
  const classes = file.symbols.filter((s) => s.kind === 'class');
  const fns = file.symbols.filter((s) => s.kind === 'function');
  const others = file.symbols.filter((s) => !['class', 'function', 'method'].includes(s.kind));
  const methodsOf = (c: string) => file.symbols.filter((s) => s.kind === 'method' && s.parent === c);
  const gotoLine = (l: number) => { setTab('code'); setLine(l); };
  const ghUrl = repo.graph.repo.origin === 'github' ? `${repo.graph.repo.htmlUrl}/blob/${repo.graph.repo.branch}/${file.path}` : null;

  return (
    <aside className="inspector panel" aria-label="Инспектор файла">
      <header className="inspector-head">
        <div className="crumbs">{file.dir ? file.dir.split('/').map((d, i) => <span key={i}>{d}/</span>) : <span>/</span>}</div>
        <h2><span className="lang-dot" style={{ background: LANG_COLORS[file.lang] }} />{file.name}</h2>
        <div className="meta-row">
          <span>{LANG_LABEL[file.lang]}</span>
          <span>{formatBytes(file.size)}</span>
          {file.loc > 0 && <span>{file.loc} строк</span>}
          <span className={`status status-${file.status}`}>{STATUS_TEXT[file.status]}</span>
        </div>
        <div className="inspector-tools">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'on' : ''} onClick={() => setTab('overview')}>Обзор</button>
            <button role="tab" aria-selected={tab === 'code'} className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>Код</button>
          </div>
          {ghUrl && <a className="link" href={ghUrl} target="_blank" rel="noreferrer">GitHub ↗</a>}
          <button className="icon-btn" onClick={() => select(null)} aria-label="Закрыть инспектор" title="Закрыть (Esc)">×</button>
        </div>
      </header>

      {tab === 'overview' ? (
        <div className="inspector-body">
          {file.errors.length > 0 && <div className="callout warn">{file.errors.map((e, i) => <div key={i}>{e}</div>)}</div>}
          {file.status === 'unsupported' && <div className="callout">CODEVERSE не разбирает файлы {LANG_LABEL[file.lang]}, поэтому импорты и символы не показаны. Здесь ничего не додумано.</div>}

          <Section title="Импортируется в" count={inn.length} accent="in" action={inn.length > 1 ? () => focusPaths(`зависимые от ${file.name}`, [file.path, ...inn.map((e) => e.from)]) : undefined}>
            {inn.map((e) => <FileLink key={e.from} path={e.from} note={e.names.filter((n) => n !== '*').slice(0, 3).join(', ')} typeOnly={e.typeOnly} />)}
          </Section>
          <Section title="Импортирует" count={out.length} accent="out" action={out.length > 1 ? () => focusPaths(`зависимости ${file.name}`, [file.path, ...out.map((e) => e.to)]) : undefined}>
            {out.map((e) => <FileLink key={e.to} path={e.to} note={e.names.filter((n) => n !== '*').slice(0, 3).join(', ')} typeOnly={e.typeOnly} />)}
          </Section>
          {externals.length > 0 && (
            <Section title="Внешние пакеты" count={externals.length}>
              <div className="pill-row">{externals.map((x) => <span key={x.name} className={`pill ${x.builtin ? 'muted' : ''}`}>{x.name}</span>)}</div>
            </Section>
          )}
          {unresolved.length > 0 && (
            <Section title="Неразрешённые импорты" count={unresolved.length}>
              <div className="pill-row">{unresolved.map((u, i) => <span key={i} className="pill muted" title="Не удалось сопоставить с файлом в репозитории">{u.source}</span>)}</div>
            </Section>
          )}
          {file.exports.length > 0 && (
            <Section title="Экспорты" count={file.exports.length}>
              <div className="pill-row">{file.exports.map((x) => <span key={x} className="pill code-pill">{x}</span>)}</div>
            </Section>
          )}
          {classes.length > 0 && (
            <Section title="Классы" count={classes.length}>
              {classes.map((c) => (
                <div key={c.name + c.line}>
                  <SymbolRow name={c.name} kind="class" line={c.line} exported={c.exported} onClick={gotoLine} />
                  {methodsOf(c.name).map((m) => <SymbolRow key={m.name + m.line} name={m.name} kind="method" line={m.line} indent onClick={gotoLine} />)}
                </div>
              ))}
            </Section>
          )}
          {fns.length > 0 && (
            <Section title="Функции" count={fns.length}>
              {fns.map((f) => <SymbolRow key={f.name + f.line} name={f.name} kind="function" line={f.line} exported={f.exported} onClick={gotoLine} />)}
            </Section>
          )}
          {others.length > 0 && (
            <Section title="Типы и значения" count={others.length}>
              {others.slice(0, 60).map((f) => <SymbolRow key={f.name + f.line} name={f.name} kind={f.kind} line={f.line} exported={f.exported} onClick={gotoLine} />)}
            </Section>
          )}
        </div>
      ) : (
        <div className="inspector-code">
          {source !== undefined ? <CodeView code={source} lang={file.lang} highlightLine={line} />
            : lazy?.path === file.path && lazy.loading ? <div className="empty">Загрузка кода…</div>
            : lazy?.path === file.path && lazy.error ? <div className="empty">{lazy.error}</div>
            : <div className="empty">Код этого файла недоступен{file.size > 400_000 ? ' (слишком большой для показа)' : ''}.</div>}
        </div>
      )}
    </aside>
  );
}

function Section({ title, count, children, accent, action }: { title: string; count: number; children: React.ReactNode; accent?: 'in' | 'out'; action?: () => void }) {
  return (
    <section className="section">
      <h3 className={accent ? `accent-${accent}` : undefined}>
        {title} <span className="count">{count}</span>
        {action && <button className="link small" onClick={action}>показать в мире</button>}
      </h3>
      {count === 0 ? <div className="none">Нет</div> : children}
    </section>
  );
}

function FileLink({ path, note, typeOnly }: { path: string; note?: string; typeOnly?: boolean }) {
  const select = useStore((s) => s.select);
  const hover = useStore((s) => s.hover);
  return (
    <button className="file-link" onClick={() => select(path, true)} onMouseEnter={() => hover(path)} onMouseLeave={() => hover(null)} title={path}>
      <span className="file-link-path">{path}</span>
      {typeOnly && <span className="tag">тип</span>}
      {note && <span className="file-link-note">{note}</span>}
    </button>
  );
}

function SymbolRow({ name, kind, line, exported, indent, onClick }: { name: string; kind: string; line: number; exported?: boolean; indent?: boolean; onClick(l: number): void }) {
  return (
    <button className={`symbol ${indent ? 'indent' : ''}`} onClick={() => onClick(line)}>
      <span className={`kind kind-${kind}`}>{kind[0].toUpperCase()}</span>
      <span className="symbol-name">{name}</span>
      {exported && <span className="tag">export</span>}
      <span className="symbol-line">:{line}</span>
    </button>
  );
}
