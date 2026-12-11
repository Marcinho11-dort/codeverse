/**
 * Deterministic, analysis-backed explanations. Used by the 3D guide and by the
 * assistant's no-AI mode. Every sentence is derived from graph facts; nothing is invented.
 */
import type { RepoGraph } from './types';
import type { GraphIndex } from './graphIndex';
import { computeInsights, computeStats, type Insight } from './insights';
import { LANG_LABEL } from './lang';

export function describeRepo(g: RepoGraph): string {
  const s = computeStats(g);
  const langs = Object.entries(s.byLang).filter(([l]) => l !== 'other').sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([l, n]) => `${LANG_LABEL[l as keyof typeof LANG_LABEL]}: ${n}`).join(', ');
  return `В ${g.repo.owner}/${g.repo.name} ${plural(s.files, FILE)} (${langs}). Я разобрал ${plural(s.parsed, SOURCE_FILE)} (${plural(s.loc, LINE)}), нашёл ${plural(s.functions, FUNCTION)} и ${plural(s.classes, CLASS)}, а также ${plural(s.edges, LINK)} импорта внутри проекта и ${plural(s.externals, PACKAGE)}.`;
}

export function describeFile(g: RepoGraph, idx: GraphIndex, path: string): string {
  const f = g.files[path];
  if (!f) return 'Этот файл не входит в анализ.';
  if (f.status === 'unsupported') return `${path} — файл типа ${LANG_LABEL[f.lang]}. CODEVERSE пока не разбирает этот язык, поэтому я могу показать только расположение и размер.`;
  if (f.status === 'skipped-limit' || f.status === 'skipped-size') return `${path} не разобран из-за ограничений анализа, поэтому я не могу описать его содержимое.`;
  if (f.status === 'fetch-failed') return `${path} не удалось скачать, поэтому анализа для него нет.`;
  const out = idx.out.get(path) ?? [];
  const inn = idx.in.get(path) ?? [];
  const fns = f.symbols.filter((s) => s.kind === 'function').map((s) => s.name);
  const classes = f.symbols.filter((s) => s.kind === 'class').map((s) => s.name);
  const parts = [`${f.name} — файл ${LANG_LABEL[f.lang]} на ${plural(f.loc, LINE_LOC)} в ${f.dir ? `${f.dir}/` : 'корне репозитория'}.`];
  if (classes.length) parts.push(`В нём ${plural(classes.length, CLASS_DEF)}: ${list(classes)}.`);
  if (fns.length) parts.push(`Объявлено ${plural(fns.length, FUNCTION)}${fns.length <= 6 ? `: ${list(fns)}` : `, в том числе ${list(fns.slice(0, 5))}`}.`);
  if (f.exports.length) parts.push(`Экспортирует ${list(f.exports.slice(0, 6))}${f.exports.length > 6 ? ` и ещё ${f.exports.length - 6}` : ''}.`);
  parts.push(inn.length ? `От него ${inn.length === 1 ? 'зависит' : 'зависят'} ${plural(inn.length, FILE)}${inn.length <= 3 ? `: ${list(inn.map((e) => short(e.from)))}` : ''}.` : 'Ни один другой проанализированный файл его не импортирует.');
  if (out.length) parts.push(`Импортирует ${plural(out.length, INTERNAL_FILE)}.`);
  return parts.join(' ');
}

type Forms = [string, string, string];
const FILE: Forms = ['файл', 'файла', 'файлов'];
const SOURCE_FILE: Forms = ['исходный файл', 'исходных файла', 'исходных файлов'];
const INTERNAL_FILE: Forms = ['внутренний файл', 'внутренних файла', 'внутренних файлов'];
const LINE: Forms = ['строка', 'строки', 'строк'];
const LINE_LOC: Forms = ['строку', 'строки', 'строк'];
const FUNCTION: Forms = ['функцию', 'функции', 'функций'];
const CLASS: Forms = ['класс', 'класса', 'классов'];
const CLASS_DEF: Forms = ['определён класс', 'определено класса', 'определено классов'];
const LINK: Forms = ['связь', 'связи', 'связей'];
const PACKAGE: Forms = ['внешний пакет', 'внешних пакета', 'внешних пакетов'];
const CYCLE: Forms = ['цикл импортов', 'цикла импортов', 'циклов импортов'];

/** Russian plural form for n: 1 файл, 2 файла, 5 файлов. */
export function ruForm(n: number, forms: Forms): string {
  const a = Math.abs(n) % 100; const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}
const short = (p: string) => p.split('/').slice(-2).join('/');
const plural = (n: number, forms: Forms) => `${n.toLocaleString('ru-RU')} ${ruForm(n, forms)}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} и ${xs[xs.length - 1]}`);

function findFileMention(g: RepoGraph, q: string): string | null {
  const lower = q.toLowerCase();
  let best: string | null = null;
  for (const p of g.order) {
    const name = g.files[p].name.toLowerCase();
    const stem = name.replace(/\.[^.]+$/, '');
    if (lower.includes(p.toLowerCase())) return p;
    const byName = new RegExp(`(^|[\\s/'"\`])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower);
    const byStem = stem.length > 3 && new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower);
    if (byName || byStem) {
      if (!best || p.length < best.length) best = p;
    }
  }
  return best;
}

export interface LocalAnswer { text: string; paths: string[] }

/**
 * Rule-based answers for the no-AI mode. Recognizes a handful of structural questions
 * and answers them from the graph; otherwise says plainly what it can do.
 */
export function answerLocally(g: RepoGraph, idx: GraphIndex, question: string, selected?: string | null, insights?: Insight[]): LocalAnswer {
  const q = question.toLowerCase();
  const ins = insights ?? computeInsights(g);
  const get = (id: string) => ins.find((i) => i.id === id)!;
  const mention = findFileMention(g, question) ?? (/(this|current|selected) (file|module)|(этот|текущий|выбранный) (файл|модуль)/.test(q) ? selected ?? null : null);

  if (/(depend|import|use)s? (on )?(this|it)|who (imports|uses)|which files (depend|import|use)|кто (импортирует|использует)|зависит от|какие файлы (зависят|импортируют|используют)/.test(q) && mention) {
    const inn = idx.in.get(mention) ?? [];
    return { text: inn.length ? `${mention} импортируют ${plural(inn.length, FILE)}: ${list(inn.map((e) => e.from))}.` : `Ни один проанализированный файл не импортирует ${mention}.`, paths: [mention, ...inn.map((e) => e.from)] };
  }
  if (/(start|begin|entry|main|execution|запуск|начина|точк[аиу] входа|вход|выполнени|главн)/.test(q)) {
    const v = get('entry-verified').items; const h = get('entry-heuristic').items;
    if (!v.length && !h.length) return { text: 'Я не нашёл ни объявленной, ни типичной точки входа. Возможно, проект — это библиотека, которую подключают другие.', paths: [] };
    const t = [v.length ? `Объявленные точки входа: ${list(v.map((i) => `${i.path} (${i.detail})`))}.` : '', h.length ? `Вероятные точки входа по соглашению об именах (эвристика): ${list(h.slice(0, 4).map((i) => i.path))}.` : ''].filter(Boolean).join(' ');
    return { text: t, paths: [...v, ...h].map((i) => i.path) };
  }
  if (/(circular|cycle|цикл|кругов)/.test(q)) {
    const c = get('cycles').items;
    return { text: c.length ? `Я нашёл ${plural(c.length, CYCLE)}. Самый большой: ${c[0].detail}.` : 'Среди разрешённых импортов циклических зависимостей во время выполнения нет.', paths: c.map((i) => i.path) };
  }
  if (/(most (connected|important|used)|hub|core|central|связан|важн|использу|центральн|ядр)/.test(q)) {
    const h = get('hubs').items.slice(0, 5);
    return { text: h.length ? `Больше всего зависимостей у файлов ${list(h.map((i) => `${i.path} (${i.value})`))}.` : 'Внутренних зависимостей не найдено.', paths: h.map((i) => i.path) };
  }
  if (/(largest|biggest|complex|крупн|больш|сложн)/.test(q)) {
    const h = get('largest').items.slice(0, 5);
    return { text: `Самые большие файлы по числу строк кода: ${list(h.map((i) => `${i.path} (${i.value})`))}.`, paths: h.map((i) => i.path) };
  }
  if (mention) return { text: describeFile(g, idx, mention), paths: [mention] };
  if (/(how does|overview|explain|what is|summar|architecture|work|как (устроен|работает)|обзор|объясни|что такое|архитектур|работа)/.test(q)) {
    const areas = new Map<string, number>();
    for (const p of g.order) { const top = p.includes('/') ? p.split('/')[0] : '(корень)'; areas.set(top, (areas.get(top) ?? 0) + 1); }
    const top = [...areas].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([a, n]) => `${a} (${n})`);
    return { text: `${describeRepo(g)} Основные области: ${list(top)}. Спросите о конкретном файле, точках входа, циклах или самых связанных файлах — или подключите AI-провайдер для свободных вопросов.`, paths: get('hubs').items.slice(0, 3).map((i) => i.path) };
  }
  return { text: 'Без AI-провайдера я отвечаю на структурные вопросы: точки входа, кто импортирует файл, циклические зависимости, самые связанные или самые большие файлы, описание файла по имени. Для свободных вопросов подключите провайдер в настройках.', paths: [] };
}
