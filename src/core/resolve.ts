/**
 * Import resolution: maps module specifiers to files inside the repository,
 * or classifies them as external packages. Pure functions; no I/O.
 */

const NODE_BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'crypto', 'dgram', 'dns', 'events', 'fs', 'http', 'http2',
  'https', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'querystring', 'readline', 'stream',
  'string_decoder', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm', 'worker_threads', 'zlib', 'async_hooks',
]);

const PY_STDLIB = new Set([
  'abc', 'argparse', 'ast', 'asyncio', 'base64', 'collections', 'concurrent', 'contextlib', 'copy', 'csv',
  'dataclasses', 'datetime', 'decimal', 'enum', 'functools', 'glob', 'hashlib', 'heapq', 'http', 'importlib',
  'inspect', 'io', 'itertools', 'json', 'logging', 'math', 'multiprocessing', 'operator', 'os', 'pathlib',
  'pickle', 'platform', 'queue', 'random', 're', 'shutil', 'signal', 'socket', 'sqlite3', 'string',
  'struct', 'subprocess', 'sys', 'tempfile', 'textwrap', 'threading', 'time', 'traceback', 'types',
  'typing', 'unittest', 'urllib', 'uuid', 'warnings', 'weakref', 'xml', 'zipfile', '__future__', 'typing_extensions',
]);

export function normalizePath(path: string): string {
  const out: string[] = [];
  for (const seg of path.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

const JS_EXTS = ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

export interface PathAlias { prefix: string; targets: string[] }

export interface ResolverContext {
  files: Set<string>;
  aliases: PathAlias[];
  pyModules: Map<string, string[]>;
}

export type Resolution =
  | { type: 'internal'; path: string }
  | { type: 'external'; name: string; builtin: boolean }
  | { type: 'unresolved' };

function tryJsCandidates(base: string, files: Set<string>): string | null {
  const b = normalizePath(base);
  if (files.has(b)) return b;
  // TS ESM convention: './x.js' refers to './x.ts'
  const jsExt = /\.(m|c)?jsx?$/.exec(b);
  if (jsExt) {
    const stem = b.slice(0, -jsExt[0].length);
    for (const e of ['.ts', '.tsx', '.mts', '.cts']) if (files.has(stem + e)) return stem + e;
  }
  for (const e of JS_EXTS) if (files.has(b + e)) return b + e;
  for (const e of JS_EXTS) if (files.has(`${b}/index${e}`)) return `${b}/index${e}`;
  return null;
}

export function packageName(spec: string): string {
  if (spec.startsWith('@')) return spec.split('/').slice(0, 2).join('/');
  return spec.split('/')[0];
}

export function resolveJs(fromPath: string, spec: string, ctx: ResolverContext): Resolution {
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const base = spec.startsWith('/') ? spec : `${dirname(fromPath)}/${spec}`;
    const hit = tryJsCandidates(base, ctx.files);
    return hit ? { type: 'internal', path: hit } : { type: 'unresolved' };
  }
  for (const alias of ctx.aliases) {
    if (spec === alias.prefix.replace(/\/$/, '') || spec.startsWith(alias.prefix)) {
      const rest = spec.slice(alias.prefix.length);
      for (const t of alias.targets) {
        const hit = tryJsCandidates(`${t}${rest}`, ctx.files);
        if (hit) return { type: 'internal', path: hit };
      }
    }
  }
  if (spec.startsWith('node:')) return { type: 'external', name: spec, builtin: true };
  const name = packageName(spec);
  if (NODE_BUILTINS.has(name)) return { type: 'external', name: `node:${name}`, builtin: true };
  return { type: 'external', name, builtin: false };
}

/** Builds an index from dotted module names (every path suffix) to Python files. */
export function buildPyModuleIndex(paths: Iterable<string>): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const p of paths) {
    if (!/\.pyi?$/.test(p)) continue;
    let segs = p.replace(/\.pyi?$/, '').split('/');
    if (segs[segs.length - 1] === '__init__') segs = segs.slice(0, -1);
    if (!segs.length) continue;
    for (let i = 0; i < segs.length; i++) {
      const key = segs.slice(i).join('.');
      const list = index.get(key) ?? [];
      list.push(p);
      index.set(key, list);
    }
  }
  return index;
}

function pickPy(candidates: string[] | undefined, dotted: string): string | null {
  if (!candidates?.length) return null;
  if (candidates.length === 1) return candidates[0];
  // Prefer the candidate whose path matches the full dotted name with the fewest extra leading dirs.
  const depthOf = (p: string) => p.split('/').length - dotted.split('.').length;
  const sorted = [...candidates].sort((a, b) => depthOf(a) - depthOf(b) || (a.endsWith('.py') ? -1 : 1));
  if (depthOf(sorted[0]) === depthOf(sorted[1])) {
    // Prefer a module over a package __init__ only if unique; otherwise ambiguous.
    const nonInit = sorted.filter((p) => depthOf(p) === depthOf(sorted[0]) && !p.endsWith('__init__.py'));
    return nonInit.length === 1 ? nonInit[0] : null;
  }
  return sorted[0];
}

/**
 * Resolves a Python import. For `from X import a, b`, submodules X.a / X.b are tried first,
 * returning possibly multiple internal targets.
 */
export function resolvePython(fromPath: string, spec: string, names: string[], ctx: ResolverContext): Resolution[] {
  const results: Resolution[] = [];
  if (spec.startsWith('.')) {
    const level = spec.length - spec.replace(/^\.+/, '').length;
    const rest = spec.slice(level);
    let baseDir = dirname(fromPath);
    for (let i = 1; i < level; i++) baseDir = dirname(baseDir);
    const modPath = normalizePath(`${baseDir}/${rest.replace(/\./g, '/')}`);
    const tryMod = (p: string): string | null => {
      for (const c of [`${p}.py`, `${p}.pyi`, `${p}/__init__.py`, `${p}/__init__.pyi`]) {
        const n = normalizePath(c);
        if (ctx.files.has(n)) return n;
      }
      return null;
    };
    let matchedSub = false;
    for (const name of names) {
      if (name === '*') continue;
      const sub = tryMod(modPath ? `${modPath}/${name}` : name);
      if (sub) { results.push({ type: 'internal', path: sub }); matchedSub = true; }
    }
    const base = rest || !matchedSub ? tryMod(modPath) : null;
    if (base) results.push({ type: 'internal', path: base });
    if (!results.length) results.push({ type: 'unresolved' });
    return dedupe(results);
  }

  let matchedSub = false;
  for (const name of names) {
    if (name === '*') continue;
    const hit = pickPy(ctx.pyModules.get(`${spec}.${name}`), `${spec}.${name}`);
    if (hit) { results.push({ type: 'internal', path: hit }); matchedSub = true; }
  }
  const hit = pickPy(ctx.pyModules.get(spec), spec);
  if (hit && (!matchedSub || !hit.endsWith('__init__.py'))) results.push({ type: 'internal', path: hit });
  if (!results.length) {
    const top = spec.split('.')[0];
    results.push({ type: 'external', name: top, builtin: PY_STDLIB.has(top) });
  }
  return dedupe(results);
}

function dedupe(rs: Resolution[]): Resolution[] {
  const seen = new Set<string>();
  return rs.filter((r) => {
    const k = r.type === 'internal' ? `i:${r.path}` : r.type === 'external' ? `e:${r.name}` : 'u';
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Strips // and /* *\/ comments and trailing commas so tsconfig.json can be JSON.parsed. */
export function parseJsonc(text: string): unknown {
  let out = '';
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (c === '\\') { out += text[++i] ?? ''; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && text[i + 1] === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** Reads `compilerOptions.paths` / `baseUrl` aliases from tsconfig/jsconfig files. */
export function aliasesFromTsconfig(configPath: string, text: string): PathAlias[] {
  try {
    const json = parseJsonc(text) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } };
    const co = json.compilerOptions ?? {};
    const root = normalizePath(`${dirname(configPath)}/${co.baseUrl ?? '.'}`);
    const aliases: PathAlias[] = [];
    for (const [key, targets] of Object.entries(co.paths ?? {})) {
      const prefix = key.replace(/\*$/, '');
      aliases.push({ prefix, targets: targets.map((t) => normalizePath(`${root}/${t.replace(/\*$/, '')}`) + (t.endsWith('/*') ? '/' : '')) });
    }
    if (co.baseUrl) aliases.push({ prefix: '', targets: [root ? `${root}/` : ''] });
    return aliases;
  } catch {
    return [];
  }
}
