import type { LoadedRepo } from '../store';
import { LANG_COLORS } from './lang';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Top-down architecture map as a standalone SVG (zones, files, import edges). */
export function exportSvg(repo: LoadedRepo): string {
  const { layout, graph } = repo;
  const R = layout.radius + 4;
  const size = R * 2;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-R} ${-R} ${size} ${size + 10}" width="1600" height="${Math.round(1600 * (size + 10) / size)}" font-family="IBM Plex Mono, monospace">`);
  parts.push(`<rect x="${-R}" y="${-R}" width="${size}" height="${size + 10}" fill="#07090b"/>`);
  for (const z of [...layout.zones].sort((a, b) => a.depth - b.depth)) {
    if (z.depth === 0) continue;
    const shade = Math.round(14 + Math.min(z.depth, 6) * 5);
    parts.push(`<circle cx="${z.x.toFixed(2)}" cy="${z.z.toFixed(2)}" r="${z.r.toFixed(2)}" fill="rgb(${shade},${shade + 4},${shade + 8})" stroke="#2c3a46" stroke-width="0.15"/>`);
  }
  parts.push('<g stroke="#4de1ff" stroke-opacity="0.25" stroke-width="0.12" fill="none">');
  for (const e of graph.edges) {
    const a = layout.nodes.get(e.from); const b = layout.nodes.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2; const mz = (a.z + b.z) / 2;
    const dx = b.x - a.x; const dz = b.z - a.z;
    parts.push(`<path d="M${a.x.toFixed(2)} ${a.z.toFixed(2)} Q${(mx - dz * 0.15).toFixed(2)} ${(mz + dx * 0.15).toFixed(2)} ${b.x.toFixed(2)} ${b.z.toFixed(2)}"/>`);
  }
  parts.push('</g>');
  for (const p of graph.order) {
    const n = layout.nodes.get(p)!; const f = graph.files[p];
    parts.push(`<circle cx="${n.x.toFixed(2)}" cy="${n.z.toFixed(2)}" r="${n.r.toFixed(2)}" fill="${LANG_COLORS[f.lang]}"><title>${esc(p)}</title></circle>`);
  }
  for (const z of layout.zones.filter((x) => x.depth > 0 && x.depth <= 2).sort((a, b) => b.r - a.r).slice(0, 30)) {
    parts.push(`<text x="${z.x.toFixed(2)}" y="${(z.z + z.r + 1.6).toFixed(2)}" fill="#9fb3c2" font-size="${Math.max(1, Math.min(2.4, z.r / 5)).toFixed(2)}" text-anchor="middle">${esc(z.name)}/</text>`);
  }
  parts.push(`<text x="${-R + 2}" y="${R + 6}" fill="#c6ff3d" font-size="3">CODEVERSE · ${esc(graph.repo.owner)}/${esc(graph.repo.name)}@${esc(graph.repo.branch)} · ${graph.order.length} files · ${graph.edges.length} imports</text>`);
  parts.push('</svg>');
  return parts.join('\n');
}

export function download(filename: string, data: string | Blob) {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'image/svg+xml' }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
