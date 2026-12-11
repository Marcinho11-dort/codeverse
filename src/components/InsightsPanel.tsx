import { useStore } from '../store';
import { topDir, type Insight } from '../core/insights';

export default function InsightsPanel() {
  const repo = useStore((s) => s.repo);
  const select = useStore((s) => s.select);
  const focusPaths = useStore((s) => s.focusPaths);
  const setPanel = useStore((s) => s.setPanel);
  if (!repo) return null;
  const { stats, graph } = repo;

  const onItem = (ins: Insight, item: Insight['items'][number]) => {
    if (ins.id === 'cycles' && item.detail) focusPaths(item.label, item.detail.split(' ↔ '));
    else if (ins.id === 'coupling') {
      const [from, to] = item.label.split(' → ');
      const paths = new Set<string>();
      for (const e of graph.edges) {
        if (topDir(e.from) === from && topDir(e.to) === to) { paths.add(e.from); paths.add(e.to); }
      }
      focusPaths(item.label, [...paths]);
    } else select(item.path, true);
  };

  return (
    <aside className="side panel" aria-label="Аналитика архитектуры">
      <header className="side-head">
        <h2>Аналитика архитектуры</h2>
        <button className="icon-btn" onClick={() => setPanel(null)} aria-label="Закрыть аналитику">×</button>
      </header>
      <div className="side-body">
        <div className="stat-grid">
          <Stat label="файлов" value={stats.files} />
          <Stat label="разобрано" value={stats.parsed} />
          <Stat label="строк" value={stats.loc} />
          <Stat label="связей" value={stats.edges} />
          <Stat label="функций" value={stats.functions} />
          <Stat label="пакетов" value={stats.externals} />
        </div>
        {graph.notes.length > 0 && <div className="callout warn">{graph.notes.map((n, i) => <div key={i}>{n}</div>)}</div>}
        <p className="legend-note"><span className="badge verified">Проверено</span> — вычислено напрямую из разобранных импортов. <span className="badge heuristic">Эвристика</span> — обоснованное предположение; проверьте, прежде чем действовать.</p>
        {repo.insights.map((ins) => (
          <section key={ins.id} className="insight">
            <h3>
              {ins.title}
              <span className={`badge ${ins.confidence}`}>{ins.confidence === 'verified' ? 'Проверено' : 'Эвристика'}</span>
            </h3>
            <p className="method">{ins.method}</p>
            {ins.items.length === 0 ? <div className="none">Ничего не найдено</div> : (
              <ol className="insight-list">
                {ins.items.map((item, i) => (
                  <li key={i}>
                    <button onClick={() => onItem(ins, item)} title={item.detail ?? item.path}>
                      <span className="insight-label">{item.label}</span>
                      {item.value !== undefined && <span className="insight-value">{item.value}</span>}
                      {item.value !== undefined && ins.items[0].value ? (
                        <span className="bar" style={{ width: `${(item.value / (ins.items[0].value || 1)) * 100}%` }} />
                      ) : null}
                    </button>
                    {ins.id === 'cycles' && item.detail && <div className="cycle-detail">{item.detail}</div>}
                    {ins.id === 'entry-verified' && item.detail && <div className="cycle-detail">{item.detail}</div>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        ))}
        <section className="insight">
          <h3>Основные внешние пакеты <span className="badge verified">Проверено</span></h3>
          <div className="pill-row">
            {graph.externals.filter((x) => !x.builtin).slice(0, 24).map((x) => (
              <button key={x.name} className="pill" onClick={() => focusPaths(`файлы, импортирующие ${x.name}`, x.importers)}>{x.name} <b>{x.importers.length}</b></button>
            ))}
            {!graph.externals.some((x) => !x.builtin) && <div className="none">Нет</div>}
          </div>
        </section>
      </div>
    </aside>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="stat"><b>{value.toLocaleString('ru-RU')}</b><span>{label}</span></div>;
}
