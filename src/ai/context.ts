/**
 * Repository-aware context retrieval for the assistant: a compact architecture summary
 * plus the most relevant source snippets, scored by lexical overlap with the question.
 */
import type { RepoGraph } from '../core/types';
import type { GraphIndex } from '../core/graphIndex';
import { computeInsights } from '../core/insights';
import { describeRepo } from '../core/explain';

const STOP = new Set('the a an and or of to in on for is are does do how what where which who why this that with it be can should i we my me from by as at file files code project repo'.split(' '));

export function tokenize(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

export interface RetrievedSnippet { path: string; startLine: number; text: string; score: number }

export interface AssistantContext { system: string; sources: RetrievedSnippet[] }

const CHUNK_LINES = 60;

export function retrieve(g: RepoGraph, sources: Record<string, string>, idx: GraphIndex, question: string, selected: string | null, budgetChars = 28_000): RetrievedSnippet[] {
  const terms = tokenize(question);
  const termSet = new Set(terms);
  const scored: RetrievedSnippet[] = [];
  for (const [path, text] of Object.entries(sources)) {
    const f = g.files[path];
    if (!f || f.status !== 'parsed') continue;
    const pathTokens = tokenize(path);
    const symTokens = f.symbols.flatMap((s) => tokenize(s.name));
    let fileBoost = 0;
    for (const t of pathTokens) if (termSet.has(t)) fileBoost += 6;
    for (const t of symTokens) if (termSet.has(t)) fileBoost += 3;
    fileBoost += Math.min(4, (idx.in.get(path)?.length ?? 0) * 0.3);
    if (path === selected) fileBoost += 25;
    const lines = text.split('\n');
    for (let start = 0; start < lines.length; start += CHUNK_LINES) {
      const chunk = lines.slice(start, start + CHUNK_LINES).join('\n');
      let score = fileBoost * (start === 0 ? 1 : 0.6);
      if (terms.length) {
        const ct = tokenize(chunk);
        const freq = new Map<string, number>();
        for (const t of ct) if (termSet.has(t)) freq.set(t, (freq.get(t) ?? 0) + 1);
        for (const n of freq.values()) score += 2 + Math.log2(1 + n);
      }
      if (score > 0) scored.push({ path, startLine: start + 1, text: chunk, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const picked: RetrievedSnippet[] = [];
  let used = 0;
  for (const s of scored) {
    if (used + s.text.length > budgetChars) continue;
    picked.push(s);
    used += s.text.length;
    if (picked.length >= 14) break;
  }
  return picked;
}

export function buildContext(g: RepoGraph, sources: Record<string, string>, idx: GraphIndex, question: string, selected: string | null): AssistantContext {
  const ins = computeInsights(g);
  const section = (id: string, n = 8) => {
    const i = ins.find((x) => x.id === id)!;
    return i.items.length ? `${i.title} [${i.confidence}]:\n${i.items.slice(0, n).map((x) => `- ${x.label}${x.detail ? ` — ${x.detail}` : ''}`).join('\n')}` : `${i.title}: none found`;
  };
  const dirs = new Map<string, number>();
  for (const p of g.order) { const d = g.files[p].dir || '(root)'; dirs.set(d, (dirs.get(d) ?? 0) + 1); }
  const tree = [...dirs].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 80).map(([d, n]) => `${d}/ (${n})`).join('\n');
  const deps = g.externals.filter((e) => !e.builtin).slice(0, 25).map((e) => `${e.name} (${e.importers.length})`).join(', ');

  let selectedBlock = '';
  if (selected && g.files[selected]) {
    const f = g.files[selected];
    selectedBlock = `\nThe user currently has this file selected in the 3D view: ${selected}\nExports: ${f.exports.join(', ') || 'none'}\nImports internal: ${(idx.out.get(selected) ?? []).map((e) => e.to).join(', ') || 'none'}\nImported by: ${(idx.in.get(selected) ?? []).map((e) => e.from).join(', ') || 'none'}\n`;
  }

  const snippets = retrieve(g, sources, idx, question, selected);
  const snippetText = snippets.map((s) => `--- ${s.path} (from line ${s.startLine}) ---\n${s.text}`).join('\n\n');

  const system = `You are the CODEVERSE architecture assistant. You answer questions about the GitHub repository ${g.repo.owner}/${g.repo.name} (branch ${g.repo.branch}) using ONLY the static analysis and source excerpts below.
Rules:
- Ground every claim in the provided analysis or snippets. Cite file paths in backticks like \`src/app.ts\`.
- If the context is insufficient, say so and name which files the user should open. Never invent files, functions or behavior.
- Distinguish facts from the analysis versus your inferences ("likely", "appears to").
- Be concise and structured. Prefer short paragraphs and bullet lists.
- Always answer in Russian (keep code, file paths and identifiers as-is).

## Repository summary
${describeRepo(g)}
${g.notes.length ? `Analysis notes: ${g.notes.join(' ')}` : ''}

## Directory structure (dir/ (file count))
${tree}

## Architecture analysis
${section('entry-verified')}
${section('entry-heuristic')}
${section('hubs')}
${section('fanout', 5)}
${section('cycles', 5)}
${section('coupling', 6)}
External packages: ${deps || 'none'}
${selectedBlock}
## Relevant source excerpts (retrieved for this question)
${snippetText || '(no matching excerpts)'}`;

  return { system, sources: snippets };
}
