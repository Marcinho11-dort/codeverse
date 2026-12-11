import { Fragment, type ReactNode } from 'react';
import { useStore } from '../store';

/**
 * Minimal, safe Markdown subset for assistant replies (code blocks, inline code,
 * bold, bullet/numbered lists, headings). Builds React nodes — never raw HTML.
 * Inline code that names a repository file becomes a link that focuses it in 3D.
 */
export default function RichText({ text }: { text: string }) {
  const files = useStore((s) => s.repo?.graph.files);
  const select = useStore((s) => s.select);
  const blocks: ReactNode[] = [];
  const parts = text.split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  for (let i = 0; i < parts.length; i += 3) {
    const prose = parts[i];
    if (prose) blocks.push(...renderProse(prose, i));
    if (i + 2 < parts.length) blocks.push(<pre key={`c${i}`} className="md-code"><code>{parts[i + 2]}</code></pre>);
  }
  return <div className="md">{blocks}</div>;

  function inline(s: string, key: string): ReactNode[] {
    const out: ReactNode[] = [];
    const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
    let last = 0; let m: RegExpExecArray | null; let n = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      if (m[1] !== undefined) {
        const path = m[1].replace(/:\d+$/, '');
        out.push(files?.[path]
          ? <button key={`${key}-${n++}`} className="md-file" onClick={() => select(path, true)}>{m[1]}</button>
          : <code key={`${key}-${n++}`}>{m[1]}</code>);
      } else out.push(<strong key={`${key}-${n++}`}>{m[2]}</strong>);
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  }

  function renderProse(s: string, base: number): ReactNode[] {
    const out: ReactNode[] = [];
    const lines = s.split('\n');
    let list: { ordered: boolean; items: string[] } | null = null;
    const flush = (k: string) => {
      if (!list) return;
      const items = list.items.map((it, j) => <li key={j}>{inline(it, `${k}-${j}`)}</li>);
      out.push(list.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>);
      list = null;
    };
    lines.forEach((line, j) => {
      const k = `${base}-${j}`;
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (bullet || num) {
        const ordered = !!num;
        if (list && list.ordered !== ordered) flush(`l${k}`);
        if (!list) list = { ordered, items: [] };
        list.items.push((bullet ?? num)![1]);
        return;
      }
      flush(`l${k}`);
      const h = /^#{1,4}\s+(.*)$/.exec(line);
      if (h) out.push(<h4 key={k}>{inline(h[1], k)}</h4>);
      else if (line.trim()) out.push(<p key={k}>{inline(line, k)}</p>);
      else out.push(<Fragment key={k} />);
    });
    flush(`l${base}-end`);
    return out;
  }
}
