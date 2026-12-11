/// <reference lib="webworker" />
import { analyzeLocal, analyzeRepository, type AnalyzeOptions } from '../core/analyze';
import type { RepoMeta } from '../core/types';

export type WorkerRequest =
  | { type: 'github'; options: Omit<AnalyzeOptions, 'signal' | 'onProgress' | 'fetchImpl'> }
  | { type: 'local'; repo: RepoMeta; files: Record<string, string> };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    const result = req.type === 'local'
      ? analyzeLocal(req.repo, req.files)
      : await analyzeRepository({ ...req.options, onProgress: (p) => ctx.postMessage({ type: 'progress', progress: p }) });
    ctx.postMessage({ type: 'done', result });
  } catch (err) {
    const e = err as Error & { kind?: string; status?: number };
    ctx.postMessage({ type: 'error', message: e.message || String(err), kind: e.kind ?? 'other' });
  }
};
