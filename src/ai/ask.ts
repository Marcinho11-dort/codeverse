/** Shared question pipeline used by the assistant panel and the voice guide. */
import { create } from 'zustand';
import { useStore } from '../store';
import { answerLocally } from '../core/explain';
import { buildContext } from './context';
import { createProvider, isConfigured, type ChatMessage } from './providers';

export interface ChatEntry {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  mode?: 'ai' | 'analysis';
  sources?: { path: string; line?: number }[];
  error?: boolean;
  pending?: boolean;
}

interface ChatState {
  entries: ChatEntry[];
  busy: boolean;
  controller: AbortController | null;
  repoKey: string;
  clear(): void;
}

export const useChat = create<ChatState>((set) => ({
  entries: [], busy: false, controller: null, repoKey: '',
  clear: () => set({ entries: [] }),
}));

let nextId = 1;

function patch(id: number, p: Partial<ChatEntry>) {
  useChat.setState((s) => ({ entries: s.entries.map((e) => (e.id === id ? { ...e, ...p } : e)) }));
}

export function stopAsking() {
  useChat.getState().controller?.abort();
}

/** Asks a question about the loaded repository. Resolves with the final answer text. */
export async function ask(question: string): Promise<{ text: string; paths: string[] }> {
  const st = useStore.getState();
  const repo = st.repo;
  if (!repo) return { text: 'Сначала загрузите репозиторий.', paths: [] };
  const key = `${repo.graph.repo.owner}/${repo.graph.repo.name}@${repo.graph.repo.branch}`;
  if (useChat.getState().repoKey !== key) useChat.setState({ entries: [], repoKey: key });

  useChat.getState().controller?.abort();
  const userEntry: ChatEntry = { id: nextId++, role: 'user', text: question };
  const reply: ChatEntry = { id: nextId++, role: 'assistant', text: '', pending: true };
  useChat.setState((s) => ({ entries: [...s.entries, userEntry, reply], busy: true }));

  const cfg = st.settings.ai;
  if (!isConfigured(cfg)) {
    const a = answerLocally(repo.graph, repo.index, question, st.selected, repo.insights);
    patch(reply.id, { text: a.text, pending: false, mode: 'analysis', sources: a.paths.slice(0, 8).map((path) => ({ path })) });
    useChat.setState({ busy: false });
    return a;
  }

  const controller = new AbortController();
  useChat.setState({ controller });
  const ctx = buildContext(repo.graph, repo.sources, repo.index, question, st.selected);
  const history: ChatMessage[] = useChat.getState().entries
    .filter((e) => e.id !== reply.id && !e.error && !e.pending && e.text)
    .slice(-10)
    .map((e) => ({ role: e.role, content: e.text }));
  patch(reply.id, { mode: 'ai', sources: dedupeSources(ctx.sources.map((s) => ({ path: s.path, line: s.startLine }))) });

  let text = '';
  try {
    const provider = createProvider(cfg);
    for await (const chunk of provider.stream(ctx.system, history, controller.signal)) {
      text += chunk;
      patch(reply.id, { text });
    }
    if (!text) text = '(Провайдер вернул пустой ответ.)';
    patch(reply.id, { text, pending: false });
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      text = text ? `${text}\n\n*(остановлено)*` : '*(остановлено)*';
      patch(reply.id, { text, pending: false });
    } else {
      text = `Ошибка запроса: ${(err as Error).message}`;
      patch(reply.id, { text, pending: false, error: true });
    }
  } finally {
    useChat.setState({ busy: false, controller: null });
  }
  const mentioned = [...text.matchAll(/`([^`\s]+\.[\w]+)`/g)].map((m) => m[1]).filter((p) => repo.graph.files[p]);
  return { text, paths: mentioned };
}

function dedupeSources(xs: { path: string; line?: number }[]) {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(x.path) ? false : (seen.add(x.path), true))).slice(0, 10);
}
