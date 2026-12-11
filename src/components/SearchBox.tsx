import { forwardRef, useMemo, useState } from 'react';
import { useStore } from '../store';
import { search, type SearchHit } from '../core/search';

const KIND_ICON: Record<string, string> = {
  file: 'F', directory: 'D', function: 'ƒ', method: 'm', class: 'C', interface: 'I', type: 'T', enum: 'E', variable: 'v', dependency: '⬡',
};

const SearchBox = forwardRef<HTMLInputElement>(function SearchBox(_, ref) {
  const repo = useStore((s) => s.repo);
  const select = useStore((s) => s.select);
  const focusZone = useStore((s) => s.focusZone);
  const focusPaths = useStore((s) => s.focusPaths);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const hits = useMemo(() => (repo ? search(repo.search, q, 30) : []), [repo, q]);

  const choose = (h: SearchHit) => {
    if (!repo) return;
    if (h.kind === 'directory') focusZone(h.label.replace(/\/$/, ''));
    else if (h.kind === 'dependency') {
      const ext = repo.graph.externals.find((x) => x.name === h.label);
      if (ext) focusPaths(`файлы, импортирующие ${ext.name}`, ext.importers);
    } else {
      select(h.path, true);
      // Deferred so the inspector has mounted for a first selection.
      if (h.line) setTimeout(() => window.dispatchEvent(new CustomEvent('codeverse:goto-line', { detail: { path: h.path, line: h.line } })), 60);
    }
    setOpen(false);
    setQ('');
    (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <div className="search">
      <span className="search-icon" aria-hidden>⌕</span>
      <input
        ref={ref}
        value={q}
        placeholder="Поиск файлов, функций, классов, пакетов…"
        aria-label="Поиск по репозиторию"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          else if (e.key === 'Enter' && hits[active]) choose(hits[active]);
          else if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur(); }
        }}
      />
      <kbd className="search-kbd">/</kbd>
      {open && q && (
        <ul className="search-results" role="listbox">
          {hits.length === 0 && <li className="search-empty">Ничего не найдено по запросу «{q}»</li>}
          {hits.map((h, i) => (
            <li key={`${h.kind}-${h.label}-${h.detail}`} role="option" aria-selected={i === active}
              className={i === active ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); choose(h); }} onMouseEnter={() => setActive(i)}>
              <span className={`kind kind-${h.kind}`}>{KIND_ICON[h.kind] ?? '·'}</span>
              <span className="search-label">{h.label}</span>
              <span className="search-detail">{h.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

export default SearchBox;
