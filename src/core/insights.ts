import type { RepoGraph } from './types';
import { indexGraph } from './graphIndex';

export type Confidence = 'verified' | 'heuristic';

export interface Insight {
  id: string;
  title: string;
  confidence: Confidence;
  /** How the finding was derived, shown to the user. */
  method: string;
  items: { path: string; label: string; value?: number; detail?: string }[];
}

/** Tarjan's strongly connected components; returns components with more than one file. */
export function findCycles(nodes: string[], edges: { from: string; to: string }[]): string[][] {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n, []);
  // Only follow edges whose target is also a node (e.g. skip imports of .css files).
  for (const e of edges) if (adj.has(e.to)) adj.get(e.from)?.push(e.to);
  let idx = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];

  for (const start of nodes) {
    if (index.has(start)) continue;
    // Iterative DFS to survive deep graphs without stack overflow.
    const work: { v: string; i: number }[] = [{ v: start, i: 0 }];
    index.set(start, idx); low.set(start, idx); idx++;
    stack.push(start); onStack.add(start);
    while (work.length) {
      const frame = work[work.length - 1];
      const nbrs = adj.get(frame.v)!;
      if (frame.i < nbrs.length) {
        const w = nbrs[frame.i++];
        if (!index.has(w)) {
          index.set(w, idx); low.set(w, idx); idx++;
          stack.push(w); onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(frame.v, Math.min(low.get(frame.v)!, index.get(w)!));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1].v;
          low.set(parent, Math.min(low.get(parent)!, low.get(frame.v)!));
        }
        if (low.get(frame.v) === index.get(frame.v)) {
          const comp: string[] = [];
          let w: string;
          do { w = stack.pop()!; onStack.delete(w); comp.push(w); } while (w !== frame.v);
          if (comp.length > 1) result.push(comp.sort());
        }
      }
    }
  }
  return result.sort((a, b) => b.length - a.length);
}

export function topDir(path: string): string {
  const i = path.indexOf('/');
  if (i === -1) return '(root)';
  const first = path.slice(0, i);
  // Look one level deeper inside conventional source roots.
  if (['src', 'lib', 'packages', 'apps', 'app'].includes(first)) {
    const j = path.indexOf('/', i + 1);
    return j === -1 ? first : path.slice(0, j);
  }
  return first;
}

const ENTRY_NAME = /(^|\/)(main|index|app|server|cli|__main__|manage|wsgi|asgi)\.(t|j)sx?$|(^|\/)(main|app|server|cli|__main__|manage|wsgi|asgi)\.py$/;

export function computeInsights(g: RepoGraph): Insight[] {
  const idx = indexGraph(g);
  const code = g.order.filter((p) => g.files[p].status === 'parsed' || g.files[p].status === 'parse-error');
  const insights: Insight[] = [];

  // Entry points
  const entries = new Map<string, string>();
  for (const p of g.manifestEntries) entries.set(p, 'объявлен в манифесте');
  for (const p of code) if (g.files[p].hasMainGuard && !entries.has(p)) entries.set(p, 'содержит `if __name__ == "__main__"`');
  insights.push({
    id: 'entry-verified', title: 'Точки входа', confidence: 'verified',
    method: 'Файлы, указанные в package.json (main/module/bin/exports), скриптах pyproject или содержащие проверку Python __main__.',
    items: [...entries].map(([path, detail]) => ({ path, label: path, detail })),
  });
  const likely = code.filter((p) => !entries.has(p) && (ENTRY_NAME.test(p) && p.split('/').length <= 3) && (idx.out.get(p)!.length > 0))
    .filter((p) => idx.in.get(p)!.length === 0 || /(^|\/)(main|server|cli|__main__)\./.test(p));
  insights.push({
    id: 'entry-heuristic', title: 'Вероятные точки входа', confidence: 'heuristic',
    method: 'Типичное имя файла (main, index, app, server, cli…) рядом с корнем; импортирует другие файлы, но сам никем не импортируется.',
    items: likely.slice(0, 12).map((path) => ({ path, label: path })),
  });

  // Most depended-upon
  const byIn = code.map((p) => ({ p, n: idx.in.get(p)!.length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
  insights.push({
    id: 'hubs', title: 'Файлы с наибольшим числом зависимых', confidence: 'verified',
    method: 'Число разных файлов, импортирующих данный файл (разрешённые статические импорты).',
    items: byIn.map(({ p, n }) => ({ path: p, label: p, value: n, detail: `зависимых: ${n}` })),
  });

  // Fan-out
  const byOut = code.map((p) => ({ p, n: idx.out.get(p)!.length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 8);
  insights.push({
    id: 'fanout', title: 'Наибольшее число импортов', confidence: 'verified',
    method: 'Число разных внутренних файлов, которые импортирует файл. Большое значение часто говорит об оркестрации или сильной связанности.',
    items: byOut.map(({ p, n }) => ({ path: p, label: p, value: n, detail: `импортирует файлов: ${n}` })),
  });

  // Largest
  const largest = code.map((p) => g.files[p]).sort((a, b) => b.loc - a.loc).slice(0, 8);
  insights.push({
    id: 'largest', title: 'Самые большие файлы', confidence: 'verified',
    method: 'Непустые строки кода (комментарии Python не учитываются).',
    items: largest.map((f) => ({ path: f.path, label: f.path, value: f.loc, detail: `строк: ${f.loc}` })),
  });

  // Cycles
  const runtimeEdges = g.edges.filter((e) => !e.typeOnly);
  const cycles = findCycles(code, runtimeEdges);
  insights.push({
    id: 'cycles', title: 'Циклические зависимости', confidence: 'verified',
    method: 'Компоненты сильной связности (алгоритм Тарьяна) по разрешённым импортам времени выполнения; импорты только типов исключены.',
    items: cycles.slice(0, 10).map((c, i) => ({ path: c[0], label: `Цикл ${i + 1}: файлов — ${c.length}`, value: c.length, detail: c.join(' ↔ ') })),
  });

  // Isolated
  const isolated = code.filter((p) => idx.in.get(p)!.length === 0 && idx.out.get(p)!.length === 0 && !entries.has(p))
    .filter((p) => !/(^|\/)(test|tests|__tests__|spec|scripts?|examples?|docs?)\/|\.(test|spec)\.|\.d\.ts$|(^|\/)(setup|conftest|vite\.config|.*\.config)\.[tj]s|__init__\.py$/.test(p));
  insights.push({
    id: 'isolated', title: 'Возможно изолированные модули', confidence: 'heuristic',
    method: 'Нет разрешённых внутренних импортов ни в одну сторону. Они всё ещё могут загружаться динамически, через конфигурацию или инструментами.',
    items: isolated.slice(0, 15).map((path) => ({ path, label: path })),
  });

  // Directory coupling
  const pair = new Map<string, number>();
  for (const e of g.edges) {
    const a = topDir(e.from); const b = topDir(e.to);
    if (a === b) continue;
    const k = `${a} → ${b}`;
    pair.set(k, (pair.get(k) ?? 0) + 1);
  }
  const coupled = [...pair].sort((a, b) => b[1] - a[1]).slice(0, 8);
  insights.push({
    id: 'coupling', title: 'Зависимости между областями', confidence: 'verified',
    method: 'Число импортов между областями верхнего уровня. Считать ли большое значение «слишком сильной связанностью» — вопрос оценки.',
    items: coupled.map(([k, n]) => {
      const [from, to] = k.split(' → ');
      const sample = g.edges.find((e) => topDir(e.from) === from && topDir(e.to) === to)!;
      return { path: sample.from, label: k, value: n, detail: `импортов: ${n}` };
    }),
  });

  return insights;
}

export interface RepoStats {
  files: number;
  parsed: number;
  unsupported: number;
  skipped: number;
  loc: number;
  edges: number;
  externals: number;
  functions: number;
  classes: number;
  byLang: Record<string, number>;
}

export function computeStats(g: RepoGraph): RepoStats {
  const s: RepoStats = { files: g.order.length, parsed: 0, unsupported: 0, skipped: 0, loc: 0, edges: g.edges.length, externals: g.externals.filter((e) => !e.builtin).length, functions: 0, classes: 0, byLang: {} };
  for (const p of g.order) {
    const f = g.files[p];
    s.byLang[f.lang] = (s.byLang[f.lang] ?? 0) + 1;
    if (f.status === 'parsed' || f.status === 'parse-error') { s.parsed++; s.loc += f.loc; }
    else if (f.status === 'unsupported') s.unsupported++;
    else s.skipped++;
    for (const sym of f.symbols) {
      if (sym.kind === 'function' || sym.kind === 'method') s.functions++;
      if (sym.kind === 'class') s.classes++;
    }
  }
  return s;
}
