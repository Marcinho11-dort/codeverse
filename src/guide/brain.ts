/**
 * The guide's behaviour: interprets commands ("focus app.ts", "reset", "tour"),
 * explains the current view from analysis facts, and forwards open questions to the assistant.
 */
import { useStore } from '../store';
import { describeFile, describeRepo } from '../core/explain';
import { search } from '../core/search';
import { ask } from '../ai/ask';
import { speak } from '../voice';

function say(message: string) {
  useStore.getState().setGuide({ message, state: 'idle' });
  speak(message);
}

export function explainCurrentView(): string {
  const st = useStore.getState();
  const repo = st.repo;
  if (!repo) {
    return 'Добро пожаловать в CODEVERSE. Вставьте ссылку на публичный репозиторий GitHub, и я превращу его в мир архитектуры, по которому можно перемещаться: папки станут платформами, файлы — светящимися узлами, а импорты — дугами, по которым бегут импульсы от импортирующего файла к импортируемому. Или откройте встроенное демо — CODEVERSE, анализирующий собственный код.';
  }
  if (st.selected) return describeFile(repo.graph, repo.index, st.selected);
  if (st.highlight) return `Вы смотрите на ${st.highlight.label}: подсвечено файлов — ${st.highlight.paths.length}. Нажмите на любой, чтобы изучить его.`;
  if (st.dirFilter) {
    const z = repo.layout.zones.find((x) => x.path === st.dirFilter);
    return z ? `Вы внутри ${z.path}/: файлов — ${z.fileCount}, строк проанализированного кода — ${z.loc.toLocaleString('ru-RU')}.` : describeRepo(repo.graph);
  }
  return `${describeRepo(repo.graph)} Каждая платформа — это папка; яркие узлы — проанализированные исходные файлы, кольца отмечают точки входа. Нажмите на узел, чтобы увидеть, что он импортирует и что от него зависит.`;
}

interface TourStep { text: string; run(): void }

function buildTour(): TourStep[] {
  const st = useStore.getState();
  const repo = st.repo!;
  const get = (id: string) => repo.insights.find((i) => i.id === id)!;
  const steps: TourStep[] = [{ text: describeRepo(repo.graph), run: () => { st.select(null); st.setHighlight(null); st.resetCamera(); } }];
  const bigZone = repo.layout.zones.filter((z) => z.depth === 1).sort((a, b) => b.loc - a.loc)[0];
  if (bigZone) steps.push({ text: `Самая большая область — ${bigZone.path}/: файлов — ${bigZone.fileCount}, строк кода — ${bigZone.loc.toLocaleString('ru-RU')}.`, run: () => st.focusZone(bigZone.path) });
  const entry = get('entry-verified').items[0] ?? get('entry-heuristic').items[0];
  if (entry) steps.push({ text: `Выполнение, скорее всего, начинается с ${entry.path}${entry.detail ? ` (${entry.detail})` : ''}. Его импорты расходятся по всей системе.`, run: () => st.select(entry.path, true) });
  const hub = get('hubs').items[0];
  if (hub) steps.push({ text: `От ${hub.path} зависит больше всего файлов: его импортируют ${hub.value}. Изменения здесь расходятся широко. Янтарные дуги — зависимые от него файлы.`, run: () => st.select(hub.path, true) });
  const cycle = get('cycles').items[0];
  if (cycle) steps.push({ text: `Я нашёл цикл импортов, файлов в нём: ${cycle.value}. Из-за циклов модули сложнее менять независимо друг от друга.`, run: () => { st.select(null); st.focusPaths('цикл импортов', cycle.detail!.split(' ↔ ')); } });
  steps.push({ text: 'Экскурсия окончена. Ищите по клавише «/», открывайте аналитику клавишей I или спрашивайте меня о чём угодно через микрофон.', run: () => { st.setHighlight(null); } });
  return steps;
}

let tourTimer: number | null = null;

export function stopTour() {
  if (tourTimer !== null) { clearTimeout(tourTimer); tourTimer = null; }
}

export function startTour() {
  stopTour();
  if (!useStore.getState().repo) { say(explainCurrentView()); return; }
  const steps = buildTour();
  let i = 0;
  const next = () => {
    if (i >= steps.length) { tourTimer = null; return; }
    const s = steps[i++];
    s.run();
    say(s.text);
    // Advance after roughly the time it takes to read/speak the step.
    tourTimer = window.setTimeout(next, Math.max(4500, s.text.length * 62));
  };
  next();
}

/** Handles a typed or spoken utterance. */
export async function handleUtterance(raw: string): Promise<void> {
  const text = raw.trim();
  if (!text) return;
  const st = useStore.getState();
  const lower = text.toLowerCase();
  stopTour();

  if (/^(reset|overview|zoom out|show everything|сброс|сбрось|обзор|отдали|покажи всё|покажи все)/.test(lower)) { st.select(null); st.setHighlight(null); st.setDirFilter(null); say('Возвращаюсь к общему виду.'); return; }
  if (/(what am i (looking at|seeing)|explain (this|the) view|where am i|на что я смотрю|что я вижу|объясни (вид|это)|где я)/.test(lower)) { say(explainCurrentView()); return; }
  if (/(tour|guide me|show me around|экскурси|(^|\s)тур|проведи)/.test(lower)) { startTour(); return; }
  if (/^((show|open) insights|(покажи|открой) аналитику)/.test(lower)) { st.setPanel('insights'); say('Вот аналитика архитектуры. Пункты «Проверено» взяты прямо из анализа, «Эвристика» — обоснованные предположения.'); return; }
  const focusCmd = /^(?:focus|show|go to|find|open|select|покажи|перейди к|найди|открой|выбери|фокус на)\s+(?:on\s+|me\s+|мне\s+)?(.+)$/.exec(lower);
  if (focusCmd && st.repo) {
    const hit = search(st.repo.search, focusCmd[1].replace(/[.?!]$/, ''), 1)[0];
    if (hit) {
      st.select(hit.path, true);
      say(`Вот ${hit.label}. ${describeFile(st.repo.graph, st.repo.index, hit.path)}`);
      return;
    }
  }
  if (!st.repo) { say(explainCurrentView()); return; }

  st.setGuide({ state: 'thinking', message: 'Думаю…' });
  const answer = await ask(text);
  if (answer.paths.length === 1) st.select(answer.paths[0], true);
  else if (answer.paths.length > 1) st.focusPaths('файлы из моего ответа', answer.paths);
  say(answer.text);
}
