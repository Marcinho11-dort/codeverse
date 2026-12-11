import { useEffect, useMemo, useRef } from 'react';
import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import python from 'highlight.js/lib/languages/python';
import json from 'highlight.js/lib/languages/json';
import css from 'highlight.js/lib/languages/css';
import markdown from 'highlight.js/lib/languages/markdown';
import type { Lang } from '../core/types';

hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('python', python);
hljs.registerLanguage('json', json);
hljs.registerLanguage('css', css);
hljs.registerLanguage('markdown', markdown);

const HL: Partial<Record<Lang, string>> = { typescript: 'typescript', javascript: 'javascript', python: 'python', json: 'json', style: 'css', markdown: 'markdown' };
const MAX_LINES = 3000;

/** Syntax-highlighted source with line numbers. highlight.js escapes the input, so the HTML is safe. */
export default function CodeView({ code, lang, highlightLine }: { code: string; lang: Lang; highlightLine?: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const { lines, truncated } = useMemo(() => {
    const all = code.split('\n');
    const clipped = all.slice(0, MAX_LINES).join('\n');
    const language = HL[lang];
    const html = language
      ? hljs.highlight(clipped, { language, ignoreIllegals: true }).value
      : clipped.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return { lines: splitHtmlLines(html), truncated: all.length > MAX_LINES };
  }, [code, lang]);

  useEffect(() => {
    if (!highlightLine || !ref.current) return;
    const el = ref.current.querySelector(`[data-line="${highlightLine}"]`);
    el?.scrollIntoView({ block: 'center' });
  }, [highlightLine, lines]);

  return (
    <div className="code" ref={ref}>
      <pre>
        {lines.map((l, i) => (
          <div key={i} data-line={i + 1} className={highlightLine === i + 1 ? 'hl' : undefined}>
            <span className="ln">{i + 1}</span>
            <code dangerouslySetInnerHTML={{ __html: l || ' ' }} />
          </div>
        ))}
      </pre>
      {truncated && <div className="code-note">Показаны первые {MAX_LINES} строк.</div>}
    </div>
  );
}

/** Splits highlighted HTML into lines, re-opening spans that cross line boundaries. */
function splitHtmlLines(html: string): string[] {
  const out: string[] = [];
  const open: string[] = [];
  let cur = '';
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+|<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[1]) { open.push(m[1]); cur += m[1]; }
    else if (m[2]) { open.pop(); cur += m[2]; }
    else if (m[3]) { cur += '</span>'.repeat(open.length); out.push(cur); cur = open.join(''); }
    else cur += m[4];
  }
  out.push(cur);
  return out;
}
