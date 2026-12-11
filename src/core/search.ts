import type { RepoGraph, SymbolKind } from './types';

export type SearchKind = 'file' | 'directory' | SymbolKind | 'dependency';

export interface SearchHit {
  kind: SearchKind;
  label: string;
  /** File to focus when selected (for directories: first file inside). */
  path: string;
  detail: string;
  line?: number;
  score: number;
}

export interface SearchEntry { kind: SearchKind; label: string; path: string; detail: string; line?: number; key: string }

export function buildSearchIndex(g: RepoGraph): SearchEntry[] {
  const out: SearchEntry[] = [];
  const dirs = new Map<string, string>();
  for (const p of g.order) {
    const f = g.files[p];
    out.push({ kind: 'file', label: f.name, path: p, detail: f.dir || '/', key: p.toLowerCase() });
    let d = f.dir;
    while (d && !dirs.has(d)) { dirs.set(d, p); d = d.includes('/') ? d.slice(0, d.lastIndexOf('/')) : ''; }
    for (const s of f.symbols) {
      out.push({ kind: s.kind, label: s.parent ? `${s.parent}.${s.name}` : s.name, path: p, detail: `${p}:${s.line}`, line: s.line, key: s.name.toLowerCase() });
    }
  }
  for (const [d, first] of dirs) out.push({ kind: 'directory', label: `${d}/`, path: first, detail: 'папка', key: d.toLowerCase() });
  for (const x of g.externals) out.push({ kind: 'dependency', label: x.name, path: x.importers[0], detail: `${x.builtin ? 'встроенный' : 'пакет'} · используется в файлах: ${x.importers.length}`, key: x.name.toLowerCase() });
  return out;
}

/** Ranked substring / subsequence search. Exact > prefix > substring > fuzzy subsequence. */
export function search(index: SearchEntry[], query: string, limit = 40): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const e of index) {
    const label = e.label.toLowerCase();
    let score = 0;
    if (label === q || e.key === q) score = 100;
    else if (label.startsWith(q)) score = 80;
    else if (label.includes(q)) score = 60;
    else if (e.key.includes(q)) score = 45;
    else if (isSubsequence(q, label)) score = 20;
    if (!score) continue;
    if (e.kind === 'file' || e.kind === 'class') score += 4;
    score -= Math.min(10, label.length / 10);
    hits.push({ kind: e.kind, label: e.label, path: e.path, detail: e.detail, line: e.line, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

function isSubsequence(q: string, s: string): boolean {
  let i = 0;
  for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) i++;
  return i === q.length;
}
