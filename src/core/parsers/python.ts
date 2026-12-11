import type { ImportRef, LanguageParser, ParseResult, SymbolInfo } from '../types';

/**
 * Replaces string literal contents and comments with spaces while keeping
 * newlines, so line numbers stay correct and keywords inside strings are ignored.
 * String literals are kept as empty quotes ("") so `__all__` lists can still be read
 * from the original source by position.
 */
export function maskPython(src: string): string {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '#') {
      while (i < n && src[i] !== '\n') { out.push(' '); i++; }
      continue;
    }
    if (c === '"' || c === "'") {
      const triple = src.startsWith(c.repeat(3), i);
      const q = triple ? c.repeat(3) : c;
      out.push(q); i += q.length;
      while (i < n) {
        if (src[i] === '\\') { out.push(' ', src[i + 1] === '\n' ? '\n' : ' '); i += 2; continue; }
        if (src.startsWith(q, i)) { out.push(q); i += q.length; break; }
        if (!triple && src[i] === '\n') break; // unterminated single-line string
        out.push(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join('');
}

interface LogicalLine { text: string; line: number; indent: number }

function logicalLines(masked: string): LogicalLine[] {
  const lines = masked.split('\n');
  const result: LogicalLine[] = [];
  let buf = '';
  let start = 0;
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!buf) start = i;
    buf += (buf ? ' ' : '') + raw;
    for (const ch of raw) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    }
    if (raw.trimEnd().endsWith('\\')) { buf = buf.trimEnd().slice(0, -1); continue; }
    if (depth > 0) continue;
    if (buf.trim()) {
      const first = lines[start];
      result.push({ text: buf.trim(), line: start + 1, indent: first.length - first.trimStart().length });
    }
    buf = '';
  }
  if (buf.trim()) result.push({ text: buf.trim(), line: start + 1, indent: 0 });
  return result;
}

const IDENT = /^[A-Za-z_][\w]*$/;

export function parsePython(path: string, source: string): ParseResult {
  void path;
  const masked = maskPython(source);
  const imports: ImportRef[] = [];
  const symbols: SymbolInfo[] = [];
  const errors: string[] = [];
  let hasMainGuard = false;
  let allList: string[] | null = null;

  // Stack of enclosing class/def scopes by indentation.
  const scopes: { indent: number; kind: 'class' | 'def'; name: string }[] = [];

  for (const ll of logicalLines(masked)) {
    while (scopes.length && scopes[scopes.length - 1].indent >= ll.indent) scopes.pop();
    let text = ll.text;
    // Strip leading decorators on the same logical line is not needed; decorators are their own lines.
    let m: RegExpExecArray | null;

    if ((m = /^import\s+(.+)$/.exec(text))) {
      for (const part of m[1].split(',')) {
        const mod = part.trim().split(/\s+as\s+/)[0].trim();
        if (mod && /^[\w.]+$/.test(mod)) imports.push({ source: mod, names: ['*'], kind: 'static', typeOnly: false, line: ll.line });
      }
      continue;
    }
    if ((m = /^from\s+([.\w]+)\s+import\s+(.+)$/.exec(text))) {
      const names = m[2].replace(/[()]/g, ' ').split(',')
        .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      imports.push({ source: m[1], names, kind: 'static', typeOnly: false, line: ll.line });
      continue;
    }
    if (/^if\s+__name__\s*==\s*["']\s*["']\s*:/.test(text)) {
      // masked string → verify against original source line
      const orig = source.split('\n')[ll.line - 1] ?? '';
      if (/__main__/.test(orig)) hasMainGuard = true;
      continue;
    }
    text = text.replace(/^async\s+/, '');
    if ((m = /^def\s+([A-Za-z_]\w*)\s*\(/.exec(text))) {
      const parent = scopes.length ? scopes[scopes.length - 1] : undefined;
      if (!parent) symbols.push({ name: m[1], kind: 'function', line: ll.line, exported: !m[1].startsWith('_') });
      else if (parent.kind === 'class') symbols.push({ name: m[1], kind: 'method', line: ll.line, exported: false, parent: parent.name });
      scopes.push({ indent: ll.indent, kind: 'def', name: m[1] });
      continue;
    }
    if ((m = /^class\s+([A-Za-z_]\w*)\s*[(:]/.exec(text))) {
      if (!scopes.length) symbols.push({ name: m[1], kind: 'class', line: ll.line, exported: !m[1].startsWith('_') });
      scopes.push({ indent: ll.indent, kind: 'class', name: m[1] });
      continue;
    }
    if (ll.indent === 0 && /^__all__\s*[+]?=/.test(text)) {
      // Read names from the original source span (strings were masked).
      const origLines = source.split('\n').slice(ll.line - 1, ll.line + 60).join('\n');
      const body = /__all__\s*\+?=\s*[[(]([\s\S]*?)[\])]/.exec(origLines);
      if (body) {
        const names = [...body[1].matchAll(/["']([A-Za-z_]\w*)["']/g)].map((x) => x[1]);
        allList = [...(allList ?? []), ...names];
      }
      continue;
    }
    if (ll.indent === 0 && !scopes.length && (m = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(text))) {
      if (IDENT.test(m[1]) && m[1] !== '__all__') symbols.push({ name: m[1], kind: 'variable', line: ll.line, exported: !m[1].startsWith('_') });
    }
  }

  // Unbalanced triple quotes produce a masked tail without newlines handling issues; flag it.
  const tripleCount = (masked.match(/"""|'''/g) ?? []).length;
  if (tripleCount % 2 === 1) errors.push('Возможно, незакрытая строка в тройных кавычках');

  let exports: string[];
  if (allList) {
    exports = allList;
    const set = new Set(allList);
    for (const s of symbols) s.exported = set.has(s.name);
  } else {
    exports = symbols.filter((s) => s.exported).map((s) => s.name);
  }

  const loc = source.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).length;
  return { imports, exports, symbols, loc, errors, hasMainGuard };
}

export const pythonParser: LanguageParser = {
  id: 'python-lexical',
  langs: ['python'],
  extensions: ['py', 'pyi'],
  parse: parsePython,
};
