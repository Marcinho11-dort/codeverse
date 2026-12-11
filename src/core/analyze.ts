import type { AnalysisInput, AnalysisStatus, Progress, RepoGraph } from './types';

/** Offline analysis of an in-memory file set (used for the bundled demo and tests). */
export function analyzeLocal(repo: RepoGraph['repo'], files: Record<string, string>): AnalysisResult {
  const tree = Object.entries(files).filter(([p]) => !isIgnoredPath(p)).map(([path, text]) => ({ path, size: text.length }));
  return { graph: buildGraph({ repo, tree, contents: files, statuses: {} }), sources: files };
}
import { GitHubClient, GitHubError, pool } from './github';
import { isIgnoredPath, isParseable, langOf } from './lang';
import { buildGraph } from './graph';

export interface AnalyzeOptions {
  owner: string;
  repo: string;
  branch?: string;
  token?: string;
  /** Max source files to download and parse. */
  maxFiles?: number;
  /** Max size of a single file to parse, in bytes. */
  maxFileBytes?: number;
  /** Max nodes rendered (all non-ignored files). */
  maxNodes?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
}

export const DEFAULT_LIMITS = { maxFiles: 700, maxFileBytes: 250_000, maxNodes: 3000 };

const MANIFEST = /(^|\/)(package\.json|tsconfig(\.[\w-]+)?\.json|jsconfig\.json|pyproject\.toml|setup\.cfg)$/;

/** Prioritizes likely-important sources: shallow paths, src/lib dirs, non-test files. */
export function priority(path: string): number {
  let score = path.split('/').length * 10;
  if (/(^|\/)(src|lib|app|packages|core)\//.test(path)) score -= 15;
  if (/(^|\/)(tests?|__tests__|spec|examples?|docs?|fixtures?|benchmarks?)\//.test(path) || /\.(test|spec)\./.test(path)) score += 40;
  if (/\.d\.ts$/.test(path)) score += 20;
  return score;
}

/** Full pipeline: metadata → tree → download → parse → graph. Real network calls; no mock data. */
export async function analyzeRepository(opts: AnalyzeOptions): Promise<AnalysisResult> {
  const { maxFiles, maxFileBytes, maxNodes } = { ...DEFAULT_LIMITS, ...opts };
  const report = (p: Progress) => opts.onProgress?.(p);
  const gh = new GitHubClient({ token: opts.token, fetchImpl: opts.fetchImpl });

  report({ phase: 'metadata', done: 0, total: 1, message: `Читаю ${opts.owner}/${opts.repo}` });
  const info = await gh.repo(opts.owner, opts.repo, opts.signal);
  const branch = opts.branch || info.defaultBranch;

  report({ phase: 'tree', done: 0, total: 1, message: `Список файлов в ветке ${branch}` });
  const tree = await gh.tree(info.owner, info.name, branch, opts.signal);
  const notes: string[] = [];
  if (tree.truncated) notes.push('GitHub обрезал дерево файлов (очень большой репозиторий). Некоторых файлов нет.');

  let entries = tree.entries.filter((e) => !isIgnoredPath(e.path));
  if (!entries.length) throw new GitHubError('В этом репозитории нет файлов для анализа.', 200, 'empty');
  let truncated = tree.truncated;
  if (entries.length > maxNodes) {
    entries = [...entries].sort((a, b) => priority(a.path) - priority(b.path)).slice(0, maxNodes);
    notes.push(`Показано ${maxNodes} из ${tree.entries.length} файлов (лимит узлов).`);
    truncated = true;
  }

  const statuses: Record<string, AnalysisStatus> = {};
  const sources = entries.filter((e) => isParseable(langOf(e.path)));
  const tooBig = sources.filter((e) => e.size > maxFileBytes);
  tooBig.forEach((e) => (statuses[e.path] = 'skipped-size'));
  let toFetch = sources.filter((e) => e.size <= maxFileBytes).sort((a, b) => priority(a.path) - priority(b.path));
  if (toFetch.length > maxFiles) {
    toFetch.slice(maxFiles).forEach((e) => (statuses[e.path] = 'skipped-limit'));
    notes.push(`Разобрано ${maxFiles} из ${toFetch.length} исходных файлов (лимит анализа). Остальные файлы показаны, но не проанализированы.`);
    toFetch = toFetch.slice(0, maxFiles);
    truncated = true;
  }
  if (tooBig.length) notes.push(`${tooBig.length} source file(s) larger than ${Math.round(maxFileBytes / 1000)} KB were not parsed.`);
  const manifests = entries.filter((e) => MANIFEST.test(e.path) && e.size < 200_000 && !e.path.includes('/node_modules/'));

  const contents: Record<string, string> = {};
  const all = [...manifests, ...toFetch];
  let done = 0;
  let failed = 0;
  report({ phase: 'fetch', done, total: all.length, message: `Скачиваю файлов: ${all.length}` });
  await pool(all, 12, async (e) => {
    try {
      contents[e.path] = await gh.raw(info.owner, info.name, branch, e.path, opts.signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      failed++;
      statuses[e.path] = 'fetch-failed';
    }
    done++;
    if (done % 10 === 0 || done === all.length) report({ phase: 'fetch', done, total: all.length, message: `Скачано ${done}/${all.length}` });
  }, opts.signal);
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (failed) notes.push(`Не удалось скачать файлов: ${failed}.`);

  const input: AnalysisInput = {
    repo: { owner: info.owner, name: info.name, branch, description: info.description, stars: info.stars, htmlUrl: info.htmlUrl, origin: 'github' },
    tree: entries, contents, statuses, notes, truncated,
  };
  report({ phase: 'parse', done: 0, total: toFetch.length, message: 'Разбор исходных файлов' });
  const graph = buildGraph(input, (d, t) => report({ phase: 'parse', done: d, total: t, message: `Разобрано ${d}/${t}` }));
  report({ phase: 'graph', done: 1, total: 1, message: `Внутренних зависимостей найдено: ${graph.edges.length}` });
  return { graph, sources: contents };
}

export interface AnalysisResult { graph: RepoGraph; sources: Record<string, string> }
