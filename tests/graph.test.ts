import { describe, expect, it } from 'vitest';
import { buildGraph, indexGraph } from '../src/core/graph';
import { computeInsights, findCycles } from '../src/core/insights';
import { aliasesFromTsconfig, buildPyModuleIndex, resolveJs, resolvePython } from '../src/core/resolve';
import { computeLayout } from '../src/core/layout';
import { buildSearchIndex, search } from '../src/core/search';
import { answerLocally } from '../src/core/explain';
import type { AnalysisInput, RepoMeta } from '../src/core/types';

const repo: RepoMeta = { owner: 'o', name: 'r', branch: 'main', origin: 'bundled' };

function input(files: Record<string, string>): AnalysisInput {
  return { repo, tree: Object.entries(files).map(([path, t]) => ({ path, size: t.length })), contents: files, statuses: {} };
}

describe('resolution', () => {
  const files = new Set(['src/a.ts', 'src/b/index.tsx', 'src/c.ts', 'lib/util.js', 'pkg/__init__.py', 'pkg/core.py', 'pkg/sub/x.py', 'src/pkg2/mod.py']);
  const ctx = { files, aliases: aliasesFromTsconfig('tsconfig.json', '{ // c\n "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["lib/*"] } }, }'), pyModules: buildPyModuleIndex(files) };

  it('resolves relative, index, .js→.ts, aliases and externals', () => {
    expect(resolveJs('src/a.ts', './b', ctx)).toEqual({ type: 'internal', path: 'src/b/index.tsx' });
    expect(resolveJs('src/a.ts', './c.js', ctx)).toEqual({ type: 'internal', path: 'src/c.ts' });
    expect(resolveJs('src/a.ts', '@lib/util', ctx)).toEqual({ type: 'internal', path: 'lib/util.js' });
    expect(resolveJs('src/a.ts', 'src/c', ctx)).toEqual({ type: 'internal', path: 'src/c.ts' });
    expect(resolveJs('src/a.ts', '@scope/pkg/deep', ctx)).toEqual({ type: 'external', name: '@scope/pkg', builtin: false });
    expect(resolveJs('src/a.ts', 'fs', ctx)).toEqual({ type: 'external', name: 'node:fs', builtin: true });
    expect(resolveJs('src/a.ts', './missing', ctx)).toEqual({ type: 'unresolved' });
  });

  it('resolves python absolute, relative and submodule imports', () => {
    expect(resolvePython('pkg/sub/x.py', '..core', ['Engine'], ctx)).toEqual([{ type: 'internal', path: 'pkg/core.py' }]);
    expect(resolvePython('main.py', 'pkg', ['core'], ctx)).toEqual([{ type: 'internal', path: 'pkg/core.py' }]);
    expect(resolvePython('main.py', 'pkg.sub.x', ['*'], ctx)).toEqual([{ type: 'internal', path: 'pkg/sub/x.py' }]);
    expect(resolvePython('main.py', 'pkg2.mod', [], ctx)).toEqual([{ type: 'internal', path: 'src/pkg2/mod.py' }]);
    expect(resolvePython('main.py', 'os', [], ctx)).toEqual([{ type: 'external', name: 'os', builtin: true }]);
    expect(resolvePython('main.py', 'requests.adapters', [], ctx)).toEqual([{ type: 'external', name: 'requests', builtin: false }]);
  });
});

describe('graph + insights', () => {
  const g = buildGraph(input({
    'package.json': JSON.stringify({ main: 'dist/index.js' }),
    'src/index.ts': `import { a } from './a'; import { b } from './b'; import React from 'react'; export const x = a + b;`,
    'src/a.ts': `import { b } from './b'; export const a = 1;`,
    'src/b.ts': `import { a } from './a'; import type { T } from './types'; export const b = 2;`,
    'src/types.ts': `export type T = string;`,
    'src/orphan.ts': `export const lonely = true;`,
    'README.md': '# hi',
  }));
  const idx = indexGraph(g);

  it('builds deduplicated edges and externals', () => {
    const edges = g.edges.map((e) => `${e.from}->${e.to}`).sort();
    expect(edges).toEqual(['src/a.ts->src/b.ts', 'src/b.ts->src/a.ts', 'src/b.ts->src/types.ts', 'src/index.ts->src/a.ts', 'src/index.ts->src/b.ts']);
    expect(g.externals.map((e) => e.name)).toEqual(['react']);
    expect(g.files['README.md'].status).toBe('unsupported');
    expect(idx.in.get('src/a.ts')!.length).toBe(2);
  });

  it('maps package.json dist entry back to the source file', () => {
    expect(g.manifestEntries).toEqual(['src/index.ts']);
  });

  it('computes insights from real data, labelled by confidence', () => {
    const ins = computeInsights(g);
    const get = (id: string) => ins.find((i) => i.id === id)!;
    expect(get('entry-verified').items.map((i) => i.path)).toEqual(['src/index.ts']);
    expect(get('cycles').items[0].detail).toBe('src/a.ts ↔ src/b.ts');
    expect(get('cycles').confidence).toBe('verified');
    expect(get('isolated').items.map((i) => i.path)).toEqual(['src/orphan.ts']);
    expect(get('isolated').confidence).toBe('heuristic');
    expect(get('hubs').items[0].value).toBe(2);
  });

  it('lays out every file and directory deterministically', () => {
    const l1 = computeLayout(g); const l2 = computeLayout(g);
    expect(l1.nodes.size).toBe(g.order.length);
    expect(l1.zones.map((z) => z.path).sort()).toEqual(['', 'src']);
    expect([...l1.nodes.values()]).toEqual([...l2.nodes.values()]);
    const src = l1.nodes.get('src/a.ts')!; const root = l1.nodes.get('README.md')!;
    expect(src.y).toBeGreaterThan(root.y - root.r);
  });

  it('searches files, symbols and dependencies', () => {
    const index = buildSearchIndex(g);
    expect(search(index, 'orphan')[0].path).toBe('src/orphan.ts');
    expect(search(index, 'lonely')[0]).toMatchObject({ kind: 'variable', path: 'src/orphan.ts' });
    expect(search(index, 'react')[0].kind).toBe('dependency');
  });

  it('answers structural questions without AI', () => {
    expect(answerLocally(g, idx, 'Where does execution begin?').paths).toContain('src/index.ts');
    expect(answerLocally(g, idx, 'Which files depend on a.ts?').text).toContain('src/index.ts');
    expect(answerLocally(g, idx, 'any circular deps?').text).toContain('src/a.ts ↔ src/b.ts');
  });
});

describe('findCycles', () => {
  it('ignores edges to files outside the node set (e.g. CSS imports)', () => {
    expect(findCycles(['a.ts', 'b.ts'], [{ from: 'a.ts', to: 'styles.css' }, { from: 'a.ts', to: 'b.ts' }, { from: 'b.ts', to: 'a.ts' }])).toEqual([['a.ts', 'b.ts']]);
  });

  it('handles deep chains without recursion limits', () => {
    const n = 20000;
    const nodes = Array.from({ length: n }, (_, i) => `f${i}`);
    const edges = nodes.slice(1).map((v, i) => ({ from: nodes[i], to: v }));
    edges.push({ from: nodes[n - 1], to: nodes[0] });
    expect(findCycles(nodes, edges)[0].length).toBe(n);
  });
});
