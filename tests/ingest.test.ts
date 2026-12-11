import { describe, expect, it } from 'vitest';
import { parseRepoUrl } from '../src/core/github';
import { analyzeRepository } from '../src/core/analyze';

describe('parseRepoUrl', () => {
  it.each([
    ['https://github.com/facebook/react', { owner: 'facebook', repo: 'react', branch: undefined }],
    ['github.com/pmndrs/zustand/tree/v4', { owner: 'pmndrs', repo: 'zustand', branch: 'v4' }],
    ['https://github.com/a/b.git', { owner: 'a', repo: 'b', branch: undefined }],
    ['git@github.com:a/b.git', { owner: 'a', repo: 'b', branch: undefined }],
    ['psf/requests', { owner: 'psf', repo: 'requests', branch: undefined }],
    ['psf/requests@main', { owner: 'psf', repo: 'requests', branch: 'main' }],
    ['https://github.com/a/b/blob/main/x.ts?x=1', { owner: 'a', repo: 'b', branch: undefined }],
  ])('parses %s', (url, expected) => expect(parseRepoUrl(url)).toEqual(expected));

  it.each(['', 'not a url', 'https://gitlab.com/a/b', 'https://github.com/onlyowner', 'a/b/c d'])('rejects %s', (url) => {
    expect(parseRepoUrl(url)).toBeNull();
  });
});

/** Minimal fake of the GitHub REST + raw endpoints, so the full pipeline runs offline. */
function fakeGitHub(files: Record<string, string>, opts: { rateLimited?: boolean; missing?: boolean; failRaw?: string[] } = {}): typeof fetch {
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '50', 'x-ratelimit-limit': '60', 'x-ratelimit-reset': '1700000000', ...headers } });
  return (async (url: string | URL) => {
    const u = String(url);
    if (opts.rateLimited) return json({ message: 'API rate limit exceeded' }, 403, { 'x-ratelimit-remaining': '0' });
    if (opts.missing) return json({ message: 'Not Found' }, 404);
    if (u.endsWith('/repos/o/r')) return json({ owner: { login: 'o' }, name: 'r', default_branch: 'main', stargazers_count: 3, html_url: 'https://github.com/o/r', size: 1, private: false, description: 'test' });
    if (u.includes('/git/trees/')) return json({ truncated: false, tree: Object.entries(files).map(([path, t]) => ({ path, type: 'blob', size: t.length })).concat([{ path: 'src', type: 'tree', size: 0 }]) });
    const m = /raw\.githubusercontent\.com\/o\/r\/main\/(.+)$/.exec(u);
    if (m) {
      const p = decodeURIComponent(m[1]);
      if (opts.failRaw?.includes(p)) return new Response('nope', { status: 500 });
      return files[p] !== undefined ? new Response(files[p]) : new Response('404', { status: 404 });
    }
    return json({ message: 'unexpected ' + u }, 500);
  }) as typeof fetch;
}

describe('analyzeRepository (integration, fake GitHub)', () => {
  const files = {
    'pyproject.toml': '[project.scripts]\ncli = "app.cli:main"\n',
    'app/__init__.py': '',
    'app/cli.py': 'from .core import run\nimport click\n\ndef main():\n    run()\n',
    'app/core.py': 'from app.util import helper\n\ndef run():\n    helper()\n',
    'app/util.py': 'def helper():\n    pass\n',
    'web/index.js': "const core = require('./core'); core();",
    'web/core.js': 'module.exports = () => 1;',
    'node_modules/x/index.js': 'ignored',
    'logo.png': 'binary',
    'main.go': 'package main',
  };

  it('ingests, parses and links a mixed-language repo', async () => {
    const phases: string[] = [];
    const { graph, sources } = await analyzeRepository({ owner: 'o', repo: 'r', fetchImpl: fakeGitHub(files), onProgress: (p) => phases.push(p.phase) });
    expect(graph.repo).toMatchObject({ owner: 'o', name: 'r', branch: 'main', origin: 'github' });
    expect(graph.order).not.toContain('node_modules/x/index.js');
    expect(graph.order).not.toContain('logo.png');
    expect(graph.files['main.go'].status).toBe('unsupported');
    const edges = graph.edges.map((e) => `${e.from}->${e.to}`).sort();
    expect(edges).toEqual(['app/cli.py->app/core.py', 'app/core.py->app/util.py', 'web/index.js->web/core.js']);
    expect(graph.externals.map((e) => e.name)).toContain('click');
    expect(graph.manifestEntries).toEqual(['app/cli.py']);
    expect(sources['app/core.py']).toContain('def run');
    expect(new Set(phases)).toEqual(new Set(['metadata', 'tree', 'fetch', 'parse', 'graph']));
  });

  it('enforces the file limit honestly', async () => {
    const { graph } = await analyzeRepository({ owner: 'o', repo: 'r', fetchImpl: fakeGitHub(files), maxFiles: 2 });
    expect(graph.truncated).toBe(true);
    expect(Object.values(graph.files).filter((f) => f.status === 'skipped-limit').length).toBeGreaterThan(0);
    expect(graph.notes.join(' ')).toMatch(/лимит анализа/);
  });

  it('marks failed downloads instead of crashing', async () => {
    const { graph } = await analyzeRepository({ owner: 'o', repo: 'r', fetchImpl: fakeGitHub(files, { failRaw: ['app/util.py'] }) });
    expect(graph.files['app/util.py'].status).toBe('fetch-failed');
    expect(graph.notes.join(' ')).toMatch(/Не удалось скачать/);
  });

  it('surfaces rate limits and missing repos as typed errors', async () => {
    await expect(analyzeRepository({ owner: 'o', repo: 'r', fetchImpl: fakeGitHub(files, { rateLimited: true }) })).rejects.toMatchObject({ kind: 'rate-limit' });
    await expect(analyzeRepository({ owner: 'o', repo: 'r', fetchImpl: fakeGitHub(files, { missing: true }) })).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('rejects repositories with nothing to analyze', async () => {
    await expect(analyzeRepository({ owner: 'o', repo: 'r', fetchImpl: fakeGitHub({ 'logo.png': 'x' }) })).rejects.toMatchObject({ kind: 'empty' });
  });
});
