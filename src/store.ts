import { create } from 'zustand';
import type { Lang, Progress, RepoGraph } from './core/types';
import { indexGraph, type GraphIndex } from './core/graphIndex';
import { computeInsights, computeStats, type Insight, type RepoStats } from './core/insights';
import { computeLayout, type WorldLayout } from './core/layout';
import { buildSearchIndex, type SearchEntry } from './core/search';
import type { AIConfig } from './ai/providers';

export interface RecentRepo { owner: string; repo: string; branch?: string; at: number }

export interface LoadedRepo {
  graph: RepoGraph;
  sources: Record<string, string>;
  index: GraphIndex;
  insights: Insight[];
  stats: RepoStats;
  layout: WorldLayout;
  search: SearchEntry[];
}

export type GuideState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface FocusRequest { kind: 'node' | 'zone' | 'reset' | 'paths'; target?: string; paths?: string[]; nonce: number }

export interface Settings {
  githubToken: string;
  ai: AIConfig | null;
  rememberSecrets: boolean;
  speech: boolean;
  maxFiles: number;
}

interface State {
  view: 'landing' | 'explore';
  repo: LoadedRepo | null;
  demo: LoadedRepo | null;
  analysis: { status: 'idle' | 'running' | 'error'; progress?: Progress; error?: string; errorKind?: string; label?: string };
  selected: string | null;
  hovered: string | null;
  highlight: { label: string; paths: string[] } | null;
  focus: FocusRequest | null;
  hiddenLangs: Lang[];
  dirFilter: string | null;
  edgeMode: 'all' | 'selection' | 'none';
  hideTypeOnly: boolean;
  panel: 'insights' | 'assistant' | null;
  settingsOpen: boolean;
  shortcutsOpen: boolean;
  settings: Settings;
  recent: RecentRepo[];
  guide: { state: GuideState; message: string; open: boolean };

  setView(v: State['view']): void;
  setRepo(r: LoadedRepo | null): void;
  setDemo(r: LoadedRepo): void;
  select(path: string | null, focus?: boolean): void;
  hover(path: string | null): void;
  focusZone(dir: string): void;
  focusPaths(label: string, paths: string[]): void;
  resetCamera(): void;
  setHighlight(h: State['highlight']): void;
  toggleLang(l: Lang): void;
  setDirFilter(d: string | null): void;
  setEdgeMode(m: State['edgeMode']): void;
  setHideTypeOnly(v: boolean): void;
  setPanel(p: State['panel']): void;
  setSettingsOpen(v: boolean): void;
  setShortcutsOpen(v: boolean): void;
  updateSettings(s: Partial<Settings>): void;
  addRecent(r: Omit<RecentRepo, 'at'>): void;
  setGuide(g: Partial<State['guide']>): void;
  setAnalysis(a: State['analysis']): void;
}

const SETTINGS_KEY = 'codeverse.settings';
const SECRETS_KEY = 'codeverse.secrets';
const RECENT_KEY = 'codeverse.recent';

function loadSettings(): Settings {
  const base: Settings = { githubToken: '', ai: null, rememberSecrets: false, speech: true, maxFiles: 700 };
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    const secretsRaw = localStorage.getItem(SECRETS_KEY) ?? sessionStorage.getItem(SECRETS_KEY);
    const secrets = secretsRaw ? JSON.parse(secretsRaw) : {};
    const ai = s.ai ? { ...s.ai, apiKey: secrets.aiKey ?? '' } : null;
    return { ...base, ...s, ai, githubToken: secrets.githubToken ?? '' };
  } catch {
    return base;
  }
}

/** Non-secret settings go to localStorage; secrets go to sessionStorage unless the user opts in. */
function persistSettings(s: Settings) {
  try {
    const { githubToken, ai, ...rest } = s;
    const publicAi = ai ? { ...ai, apiKey: undefined } : null;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...rest, ai: publicAi }));
    const secrets = JSON.stringify({ githubToken, aiKey: ai?.apiKey ?? '' });
    localStorage.removeItem(SECRETS_KEY);
    sessionStorage.removeItem(SECRETS_KEY);
    (s.rememberSecrets ? localStorage : sessionStorage).setItem(SECRETS_KEY, secrets);
  } catch { /* storage unavailable */ }
}

function loadRecent(): RecentRepo[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; }
}

let nonce = 0;

export const useStore = create<State>((set, get) => ({
  view: 'landing',
  repo: null,
  demo: null,
  analysis: { status: 'idle' },
  selected: null,
  hovered: null,
  highlight: null,
  focus: null,
  hiddenLangs: [],
  dirFilter: null,
  edgeMode: 'all',
  hideTypeOnly: false,
  panel: null,
  settingsOpen: false,
  shortcutsOpen: false,
  settings: loadSettings(),
  recent: loadRecent(),
  guide: { state: 'idle', message: '', open: true },

  setView: (view) => set({ view }),
  setRepo: (repo) => set({ repo, selected: null, hovered: null, highlight: null, dirFilter: null, hiddenLangs: [], focus: { kind: 'reset', nonce: ++nonce } }),
  setDemo: (demo) => set({ demo }),
  select: (selected, focus = true) => set(selected && focus ? { selected, focus: { kind: 'node', target: selected, nonce: ++nonce } } : { selected }),
  hover: (hovered) => { if (get().hovered !== hovered) set({ hovered }); },
  focusZone: (dir) => set({ focus: { kind: 'zone', target: dir, nonce: ++nonce } }),
  focusPaths: (label, paths) => set({ highlight: { label, paths }, focus: { kind: 'paths', paths, nonce: ++nonce } }),
  resetCamera: () => set({ focus: { kind: 'reset', nonce: ++nonce } }),
  setHighlight: (highlight) => set({ highlight }),
  toggleLang: (l) => set((s) => ({ hiddenLangs: s.hiddenLangs.includes(l) ? s.hiddenLangs.filter((x) => x !== l) : [...s.hiddenLangs, l] })),
  setDirFilter: (dirFilter) => set({ dirFilter, focus: dirFilter !== null ? { kind: 'zone', target: dirFilter, nonce: ++nonce } : { kind: 'reset', nonce: ++nonce } }),
  setEdgeMode: (edgeMode) => set({ edgeMode }),
  setHideTypeOnly: (hideTypeOnly) => set({ hideTypeOnly }),
  setPanel: (panel) => set({ panel }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  updateSettings: (patch) => { const settings = { ...get().settings, ...patch }; persistSettings(settings); set({ settings }); },
  addRecent: (r) => {
    const recent = [{ ...r, at: Date.now() }, ...get().recent.filter((x) => !(x.owner === r.owner && x.repo === r.repo))].slice(0, 8);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* ignore */ }
    set({ recent });
  },
  setGuide: (g) => set((s) => ({ guide: { ...s.guide, ...g } })),
  setAnalysis: (analysis) => set({ analysis }),
}));

export function prepareRepo(graph: RepoGraph, sources: Record<string, string>): LoadedRepo {
  return {
    graph, sources,
    index: indexGraph(graph),
    insights: computeInsights(graph),
    stats: computeStats(graph),
    layout: computeLayout(graph),
    search: buildSearchIndex(graph),
  };
}
