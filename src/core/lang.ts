import type { Lang } from './types';

const EXT_LANG: Record<string, Lang> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  py: 'python', pyi: 'python',
  json: 'json',
  md: 'markdown', mdx: 'markdown',
  css: 'style', scss: 'style', sass: 'style', less: 'style',
};

export function extOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  if (base.endsWith('.d.ts')) return 'ts';
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

export function langOf(path: string): Lang {
  return EXT_LANG[extOf(path)] ?? 'other';
}

/** Languages with a real parser in the analysis engine. */
export function isParseable(lang: Lang): boolean {
  return lang === 'typescript' || lang === 'javascript' || lang === 'python';
}

export const LANG_COLORS: Record<Lang, string> = {
  typescript: '#4de1ff',
  javascript: '#ffd84d',
  python: '#9b8cff',
  json: '#7d8a99',
  markdown: '#5b6675',
  style: '#ff6fb1',
  other: '#3e4752',
};

export const LANG_LABEL: Record<Lang, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  python: 'Python',
  json: 'JSON',
  markdown: 'Markdown',
  style: 'Стили',
  other: 'Другое',
};

const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', 'coverage', '__pycache__',
  '.venv', 'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache', 'vendor', 'bower_components',
  '.turbo', '.cache', '.parcel-cache', 'site-packages', '.idea', '.vscode', 'target',
]);

const IGNORED_FILES = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Pipfile\.lock|bun\.lockb)$|\.min\.(js|css)$|\.map$|\.(png|jpe?g|gif|webp|ico|svg|woff2?|ttf|eot|otf|mp[34]|wav|zip|gz|tar|pdf|glb|gltf|bin|exe|dll|so|dylib|wasm|pyc)$/i;

export function isIgnoredPath(path: string): boolean {
  const parts = path.split('/');
  for (let i = 0; i < parts.length - 1; i++) if (IGNORED_DIRS.has(parts[i])) return true;
  return IGNORED_FILES.test(path);
}
