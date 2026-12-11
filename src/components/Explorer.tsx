import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { LANG_COLORS, LANG_LABEL } from '../core/lang';
import type { Lang } from '../core/types';
import CodeWorld from './world/CodeWorld';
import SearchBox from './SearchBox';
import Inspector from './Inspector';
import InsightsPanel from './InsightsPanel';
import AssistantPanel from './AssistantPanel';
import ImportForm from './ImportForm';
import GuidePanel from '../guide/GuidePanel';
import { download, exportSvg } from '../core/exportSvg';
import { explainCurrentView } from '../guide/brain';
import { speak } from '../voice';
import ErrorBoundary from './ErrorBoundary';

const EDGE_LABEL = { all: 'все', selection: 'выбранные', none: 'нет' } as const;

export default function Explorer() {
  const repo = useStore((s) => s.repo)!;
  const panel = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const selected = useStore((s) => s.selected);
  const hiddenLangs = useStore((s) => s.hiddenLangs);
  const toggleLang = useStore((s) => s.toggleLang);
  const dirFilter = useStore((s) => s.dirFilter);
  const setDirFilter = useStore((s) => s.setDirFilter);
  const edgeMode = useStore((s) => s.edgeMode);
  const setEdgeMode = useStore((s) => s.setEdgeMode);
  const hideTypeOnly = useStore((s) => s.hideTypeOnly);
  const setHideTypeOnly = useStore((s) => s.setHideTypeOnly);
  const highlight = useStore((s) => s.highlight);
  const setHighlight = useStore((s) => s.setHighlight);
  const resetCamera = useStore((s) => s.resetCamera);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  const setView = useStore((s) => s.setView);
  const searchRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const analysis = useStore((s) => s.analysis);

  const langs = useMemo(() => Object.entries(repo.stats.byLang).sort((a, b) => b[1] - a[1]) as [Lang, number][], [repo]);
  const topDirs = useMemo(() => repo.layout.zones.filter((z) => z.depth === 1).sort((a, b) => b.fileCount - a.fileCount), [repo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
      const st = useStore.getState();
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); searchRef.current?.focus(); return; }
      if (e.key === 'Escape') {
        if (st.settingsOpen) st.setSettingsOpen(false);
        else if (st.shortcutsOpen) st.setShortcutsOpen(false);
        else if (st.selected) st.select(null);
        else if (st.highlight) st.setHighlight(null);
        else if (st.panel) st.setPanel(null);
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'r') st.resetCamera();
      else if (e.key === 'i') st.setPanel(st.panel === 'insights' ? null : 'insights');
      else if (e.key === 'a') st.setPanel(st.panel === 'assistant' ? null : 'assistant');
      else if (e.key === 'g') { const t2 = explainCurrentView(); st.setGuide({ message: t2, open: true }); speak(t2); }
      else if (e.key === 'e') st.setEdgeMode(st.edgeMode === 'all' ? 'selection' : st.edgeMode === 'selection' ? 'none' : 'all');
      else if (e.key === '?') st.setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (analysis.status === 'idle') setImportOpen(false); }, [analysis.status, repo]);

  const exportPng = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.toBlob((b) => b && download(`codeverse-${repo.graph.repo.name}.png`, b), 'image/png');
    setExportOpen(false);
  };
  const exportSvgFile = () => { download(`codeverse-${repo.graph.repo.name}.svg`, exportSvg(repo)); setExportOpen(false); };
  const exportJson = () => {
    const { graph } = repo;
    download(`codeverse-${graph.repo.name}.json`, new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' }));
    setExportOpen(false);
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); } catch { /* ignore */ }
    setExportOpen(false);
  };

  const { graph } = repo;
  return (
    <div className={`explorer ${selected ? 'has-inspector' : ''} ${panel ? 'has-side' : ''}`}>
      <ErrorBoundary label="3D-вид">
        <CodeWorld repo={repo} mode="explore" onCanvas={(c) => (canvasRef.current = c)} />
      </ErrorBoundary>

      <header className="topbar">
        <button className="brand" onClick={() => { setView('landing'); window.location.hash = ''; }} title="На главную">
          <span className="brand-mark" />CODEVERSE
        </button>
        <div className="repo-id">
          <span className="repo-name">{graph.repo.owner}/<b>{graph.repo.name}</b></span>
          <span className="repo-branch">{graph.repo.branch}</span>
          {graph.truncated && <span className="tag warn" title={graph.notes.join('\n')}>частично</span>}
          <button className="link small" onClick={() => setImportOpen((v) => !v)}>сменить</button>
        </div>
        <SearchBox ref={searchRef} />
        <nav className="top-actions">
          <button className={`tbtn ${panel === 'insights' ? 'on' : ''}`} onClick={() => setPanel(panel === 'insights' ? null : 'insights')} title="Аналитика (I)">Аналитика</button>
          <button className={`tbtn ${panel === 'assistant' ? 'on' : ''}`} onClick={() => setPanel(panel === 'assistant' ? null : 'assistant')} title="Ассистент (A)">Ассистент</button>
          <div className="menu-wrap">
            <button className="tbtn" onClick={() => setExportOpen((v) => !v)} aria-expanded={exportOpen}>Экспорт</button>
            {exportOpen && (
              <div className="menu" onMouseLeave={() => setExportOpen(false)}>
                <button onClick={exportPng}>Снимок (PNG)</button>
                <button onClick={exportSvgFile}>Карта архитектуры (SVG)</button>
                <button onClick={exportJson}>Данные анализа (JSON)</button>
                {graph.repo.origin === 'github' && <button onClick={copyLink}>Копировать ссылку</button>}
              </div>
            )}
          </div>
          <button className="tbtn icon" onClick={() => setShortcutsOpen(true)} title="Горячие клавиши (?)">?</button>
          <button className="tbtn icon" onClick={() => setSettingsOpen(true)} title="Настройки">⚙</button>
        </nav>
      </header>

      {importOpen && <div className="import-pop panel"><ImportForm compact /></div>}

      <div className="filterbar panel">
        <div className="filter-group">
          <span className="filter-title">Языки</span>
          {langs.map(([l, n]) => (
            <button key={l} className={`lang-toggle ${hiddenLangs.includes(l) ? 'off' : ''}`} onClick={() => toggleLang(l)} title={`Показать/скрыть: ${LANG_LABEL[l]}`}>
              <span className="lang-dot" style={{ background: LANG_COLORS[l] }} />{LANG_LABEL[l]}<span className="count">{n}</span>
            </button>
          ))}
        </div>
        <div className="filter-group">
          <span className="filter-title">Область</span>
          <select value={dirFilter ?? ''} onChange={(e) => setDirFilter(e.target.value || null)} aria-label="Фильтр по папке">
            <option value="">Весь репозиторий</option>
            {topDirs.map((z) => <option key={z.path} value={z.path}>{z.path}/ ({z.fileCount})</option>)}
          </select>
        </div>
        <div className="filter-group">
          <span className="filter-title">Связи</span>
          <div className="seg small">
            {(['all', 'selection', 'none'] as const).map((m) => <button key={m} className={edgeMode === m ? 'on' : ''} onClick={() => setEdgeMode(m)}>{EDGE_LABEL[m]}</button>)}
          </div>
          <label className="check small"><input type="checkbox" checked={hideTypeOnly} onChange={(e) => setHideTypeOnly(e.target.checked)} /> скрыть только типы</label>
        </div>
        <button className="tbtn" onClick={resetCamera} title="Сбросить камеру (R)">⟲ Сбросить вид</button>
      </div>

      {highlight && (
        <div className="highlight-banner panel">
          Подсвечено: <b>{highlight.label}</b> · файлов: {highlight.paths.length}
          <button className="link small" onClick={() => setHighlight(null)}>сбросить</button>
        </div>
      )}

      <div className="legend">
        <span><i className="sw sel" />выбран</span>
        <span><i className="sw out" />импортирует</span>
        <span><i className="sw in" />импортируется</span>
        <span><i className="ring" />точка входа</span>
        <span className="muted">импульсы идут от импортирующего к импортируемому</span>
      </div>

      {panel === 'insights' && <InsightsPanel />}
      {panel === 'assistant' && <AssistantPanel />}
      {selected && <Inspector />}
      <GuidePanel />
    </div>
  );
}
