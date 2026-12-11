import { hierarchy, pack } from 'd3-hierarchy';
import type { RepoGraph } from './types';

export interface ZoneLayout {
  path: string;
  name: string;
  depth: number;
  x: number; y: number; z: number;
  r: number;
  fileCount: number;
  loc: number;
}

export interface NodeLayout {
  path: string;
  x: number; y: number; z: number;
  r: number;
}

export interface WorldLayout {
  nodes: Map<string, NodeLayout>;
  zones: ZoneLayout[];
  radius: number;
}

interface TreeDatum {
  name: string;
  path: string;
  file?: string;
  children?: TreeDatum[];
}

const WORLD_SIZE = 120;
const TIER = 1.6; // vertical rise per directory depth

/**
 * Directory-aware 3D layout: circle-packs the directory tree on the XZ plane so every
 * directory becomes a zone (terraced platform) and every file a node inside its zone.
 * Deterministic for a given graph.
 */
export function computeLayout(g: RepoGraph, visible?: Set<string>): WorldLayout {
  const root: TreeDatum = { name: g.repo.name, path: '', children: [] };
  const dirs = new Map<string, TreeDatum>([['', root]]);
  const ensureDir = (path: string): TreeDatum => {
    const hit = dirs.get(path);
    if (hit) return hit;
    const i = path.lastIndexOf('/');
    const parent = ensureDir(i === -1 ? '' : path.slice(0, i));
    const d: TreeDatum = { name: path.slice(i + 1), path, children: [] };
    parent.children!.push(d);
    dirs.set(path, d);
    return d;
  };
  for (const p of g.order) {
    if (visible && !visible.has(p)) continue;
    const f = g.files[p];
    ensureDir(f.dir).children!.push({ name: f.name, path: p, file: p });
  }

  const h = hierarchy<TreeDatum>(root, (d) => d.children)
    .sum((d) => (d.file ? 1 + Math.sqrt(Math.max(g.files[d.file].loc, g.files[d.file].size / 40)) : 0))
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  const packed = pack<TreeDatum>().size([WORLD_SIZE, WORLD_SIZE]).padding((d) => (d.depth === 0 ? 4 : 1.6))(h);

  const nodes = new Map<string, NodeLayout>();
  const zones: ZoneLayout[] = [];
  const half = WORLD_SIZE / 2;
  for (const d of packed.descendants()) {
    const x = d.x - half;
    const z = d.y - half;
    if (d.data.file) {
      const zoneDepth = d.depth - 1;
      const r = Math.max(0.28, Math.min(d.r * 0.5, 1.5));
      nodes.set(d.data.file, { path: d.data.file, x, z, y: zoneDepth * TIER + r + 0.25, r });
    } else {
      let fileCount = 0; let loc = 0;
      for (const leaf of d.leaves()) if (leaf.data.file) { fileCount++; loc += g.files[leaf.data.file].loc; }
      zones.push({ path: d.data.path, name: d.data.name, depth: d.depth, x, z, y: d.depth * TIER, r: d.r, fileCount, loc });
    }
  }
  return { nodes, zones, radius: half };
}
