import type { AnalysisInput, Edge, ExternalDep, FileNode, RepoGraph, UnresolvedImport } from './types';
import { extOf, isParseable, langOf } from './lang';
import { parseFile } from './parsers';
import {
  aliasesFromTsconfig, buildPyModuleIndex, dirname, normalizePath, resolveJs, resolvePython,
  type PathAlias, type ResolverContext,
} from './resolve';

function collectStrings(v: unknown, out: string[]) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => collectStrings(x, out));
}

/** Entry files declared by manifests (package.json, pyproject.toml). These are facts, not guesses. */
export function manifestEntries(contents: Record<string, string>, files: Set<string>, pyIndex: Map<string, string[]>): string[] {
  const found = new Set<string>();
  for (const [path, text] of Object.entries(contents)) {
    const base = path.split('/').pop();
    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(text);
        const specs: string[] = [];
        for (const k of ['main', 'module', 'source', 'types', 'browser']) if (typeof pkg[k] === 'string') specs.push(pkg[k]);
        collectStrings(pkg.bin, specs);
        collectStrings(pkg.exports, specs);
        for (const s of specs) {
          const res = resolveJs(path, s.startsWith('.') ? s : `./${s}`, { files, aliases: [], pyModules: pyIndex });
          if (res.type === 'internal') found.add(res.path);
          else {
            // dist/index.js → try matching source file (src/index.ts)
            const guess = normalizePath(`${dirname(path)}/${s}`).replace(/^(dist|build|lib|out)\//, 'src/').replace(/\.(c|m)?js$/, '');
            const hit = resolveJs(path, `/${guess}`, { files, aliases: [], pyModules: pyIndex });
            if (hit.type === 'internal') found.add(hit.path);
          }
        }
      } catch { /* malformed package.json: ignore */ }
    }
    if (base === 'pyproject.toml' || base === 'setup.cfg') {
      for (const m of text.matchAll(/=\s*["']([\w.]+):[\w.]+["']/g)) {
        const cands = pyIndex.get(m[1]);
        if (cands?.length === 1) found.add(cands[0]);
      }
    }
  }
  return [...found].sort();
}

/** Turns fetched repository data into the typed dependency graph. Deterministic and pure. */
export function buildGraph(input: AnalysisInput, onParsed?: (done: number, total: number) => void): RepoGraph {
  const files: Record<string, FileNode> = {};
  const paths = input.tree.map((t) => t.path).sort();
  const pathSet = new Set(paths);
  const parseTargets = paths.filter((p) => input.contents[p] !== undefined && isParseable(langOf(p)));
  let parsed = 0;

  for (const t of input.tree) {
    const lang = langOf(t.path);
    const content = input.contents[t.path];
    const node: FileNode = {
      path: t.path,
      name: t.path.split('/').pop()!,
      dir: dirname(t.path),
      ext: extOf(t.path),
      lang,
      size: t.size,
      loc: content ? content.split('\n').filter((l) => l.trim()).length : 0,
      status: input.statuses[t.path] ?? (isParseable(lang) ? (content === undefined ? 'fetch-failed' : 'parsed') : 'unsupported'),
      imports: [], exports: [], symbols: [], errors: [], hasMainGuard: false,
    };
    if (content !== undefined && isParseable(lang)) {
      const r = parseFile(t.path, content);
      if (r) {
        node.imports = r.imports;
        node.exports = r.exports;
        node.symbols = r.symbols;
        node.errors = r.errors;
        node.loc = r.loc;
        node.hasMainGuard = !!r.hasMainGuard;
        node.status = r.errors.some((e) => e.startsWith('Parser crashed')) ? 'parse-error' : 'parsed';
      }
      parsed++;
      if (onParsed && (parsed % 25 === 0 || parsed === parseTargets.length)) onParsed(parsed, parseTargets.length);
    }
    files[t.path] = node;
  }

  const aliases: PathAlias[] = [];
  for (const [p, text] of Object.entries(input.contents)) {
    if (/(^|\/)(tsconfig|jsconfig)(\.[\w-]+)?\.json$/.test(p)) aliases.push(...aliasesFromTsconfig(p, text));
  }
  // Common convention fallback when no tsconfig paths are declared.
  if (!aliases.some((a) => a.prefix === '@/')) aliases.push({ prefix: '@/', targets: ['src/'] }, { prefix: '~/', targets: ['src/'] });

  const pyModules = buildPyModuleIndex(paths);
  const ctx: ResolverContext = { files: pathSet, aliases, pyModules };

  const edgeMap = new Map<string, Edge>();
  const externals = new Map<string, ExternalDep>();
  const unresolved: UnresolvedImport[] = [];

  const addEdge = (from: string, to: string, names: string[], typeOnly: boolean, kind: Edge['kind']) => {
    if (from === to) return;
    const key = `${from}\u0000${to}`;
    const e = edgeMap.get(key);
    if (e) {
      for (const n of names) if (!e.names.includes(n)) e.names.push(n);
      e.typeOnly = e.typeOnly && typeOnly;
    } else edgeMap.set(key, { from, to, names: [...names], typeOnly, kind });
  };
  const addExternal = (name: string, builtin: boolean, from: string) => {
    const x = externals.get(name) ?? { name, builtin, importers: [] };
    if (!x.importers.includes(from)) x.importers.push(from);
    externals.set(name, x);
  };

  for (const f of Object.values(files)) {
    for (const imp of f.imports) {
      const results = f.lang === 'python'
        ? resolvePython(f.path, imp.source, imp.names, ctx)
        : [resolveJs(f.path, imp.source, ctx)];
      for (const r of results) {
        if (r.type === 'internal') addEdge(f.path, r.path, imp.names, imp.typeOnly, imp.kind);
        else if (r.type === 'external') addExternal(r.name, r.builtin, f.path);
        else unresolved.push({ from: f.path, source: imp.source });
      }
    }
  }

  return {
    repo: input.repo,
    files,
    order: paths,
    edges: [...edgeMap.values()],
    externals: [...externals.values()].sort((a, b) => b.importers.length - a.importers.length),
    unresolved,
    manifestEntries: manifestEntries(input.contents, pathSet, pyModules),
    notes: input.notes ?? [],
    truncated: !!input.truncated,
    generatedAt: new Date().toISOString(),
  };
}

export { indexGraph, type GraphIndex } from "./graphIndex";
