import type { Edge, RepoGraph } from './types';

/** Adjacency lists for a graph. Kept separate from graph.ts so the UI bundle never pulls in the parsers. */
export interface GraphIndex {
  out: Map<string, Edge[]>;
  in: Map<string, Edge[]>;
}

export function indexGraph(g: RepoGraph): GraphIndex {
  const out = new Map<string, Edge[]>();
  const inn = new Map<string, Edge[]>();
  for (const p of g.order) { out.set(p, []); inn.set(p, []); }
  for (const e of g.edges) { out.get(e.from)?.push(e); inn.get(e.to)?.push(e); }
  return { out, in: inn };
}
