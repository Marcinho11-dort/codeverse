/** GitHub ingestion: URL parsing, REST metadata, tree listing and raw content download. */

export interface RepoRef { owner: string; repo: string; branch?: string }

const NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * Accepts: https://github.com/o/r, github.com/o/r/tree/branch, git@github.com:o/r.git, o/r, o/r@branch.
 * Returns null for anything that is not a recognizable GitHub repository reference.
 */
export function parseRepoUrl(input: string): RepoRef | null {
  let s = input.trim();
  if (!s) return null;
  s = s.replace(/^git\+/, '').replace(/^git@github\.com:/i, 'github.com/');
  s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  let branch: string | undefined;
  if (/^github\.com\//i.test(s)) {
    s = s.slice('github.com/'.length);
    const parts = s.split(/[?#]/)[0].split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const [owner, repoRaw, kind, ...rest] = parts;
    const repo = repoRaw.replace(/\.git$/, '');
    if (kind === 'tree' && rest.length) branch = decodeURIComponent(rest.join('/'));
    if (!NAME.test(owner) || !NAME.test(repo)) return null;
    return { owner, repo, branch };
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(s)) return null; // some other host
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:@(.+))?$/.exec(s);
  if (!m) return null;
  return { owner: m[1], repo: m[2], branch: m[3] };
}

export class GitHubError extends Error {
  constructor(message: string, public status: number, public kind: 'not-found' | 'rate-limit' | 'network' | 'empty' | 'other', public resetAt?: number) {
    super(message);
  }
}

export interface GitHubClientOptions {
  token?: string;
  fetchImpl?: typeof fetch;
}

export interface RepoInfo {
  owner: string;
  name: string;
  defaultBranch: string;
  description?: string;
  stars: number;
  htmlUrl: string;
  size: number;
  isPrivate: boolean;
}

export interface RateLimit { remaining: number; limit: number; resetAt: number }

export class GitHubClient {
  private fetchImpl: typeof fetch;
  lastRateLimit: RateLimit | null = null;

  constructor(private opts: GitHubClientOptions = {}) {
    this.fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  }

  private async api<T>(path: string, signal?: AbortSignal): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (this.opts.token) headers.Authorization = `Bearer ${this.opts.token}`;
    let res: Response;
    try {
      res = await this.fetchImpl(`https://api.github.com${path}`, { headers, signal });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      throw new GitHubError('Сетевая ошибка при обращении к GitHub. Проверьте подключение.', 0, 'network');
    }
    const remaining = Number(res.headers.get('x-ratelimit-remaining'));
    const limit = Number(res.headers.get('x-ratelimit-limit'));
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    if (!Number.isNaN(remaining) && res.headers.has('x-ratelimit-remaining')) this.lastRateLimit = { remaining, limit, resetAt: reset };
    if (res.ok) return res.json() as Promise<T>;
    if ((res.status === 403 || res.status === 429) && (remaining === 0 || res.status === 429)) {
      const when = reset ? new Date(reset).toLocaleTimeString() : 'later';
      throw new GitHubError(`Достигнут лимит запросов к GitHub API. Он сбросится в ${when}. Добавьте персональный токен в настройках, чтобы повысить лимит.`, res.status, 'rate-limit', reset);
    }
    if (res.status === 404) throw new GitHubError('Репозиторий или ветка не найдены. Без токена поддерживаются только публичные репозитории.', 404, 'not-found');
    if (res.status === 409) throw new GitHubError('Этот репозиторий пуст.', 409, 'empty');
    if (res.status === 401) throw new GitHubError('GitHub отклонил токен. Проверьте его в настройках.', 401, 'other');
    let msg = `GitHub ответил кодом ${res.status}.`;
    try { const body = await res.json(); if (body?.message) msg = `GitHub: ${body.message}`; } catch { /* ignore */ }
    throw new GitHubError(msg, res.status, 'other');
  }

  async repo(owner: string, repo: string, signal?: AbortSignal): Promise<RepoInfo> {
    const r = await this.api<any>(`/repos/${owner}/${repo}`, signal);
    return {
      owner: r.owner.login, name: r.name, defaultBranch: r.default_branch, description: r.description ?? undefined,
      stars: r.stargazers_count, htmlUrl: r.html_url, size: r.size, isPrivate: r.private,
    };
  }

  async branches(owner: string, repo: string, signal?: AbortSignal): Promise<string[]> {
    const list = await this.api<{ name: string }[]>(`/repos/${owner}/${repo}/branches?per_page=100`, signal);
    return list.map((b) => b.name);
  }

  async tree(owner: string, repo: string, branch: string, signal?: AbortSignal): Promise<{ entries: { path: string; size: number }[]; truncated: boolean }> {
    const t = await this.api<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
      `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, signal);
    return { entries: t.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, size: e.size ?? 0 })), truncated: t.truncated };
  }

  /** Raw file download via raw.githubusercontent.com (not counted against the REST API limit). */
  async raw(owner: string, repo: string, branch: string, path: string, signal?: AbortSignal): Promise<string> {
    const url = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch).replace(/%2F/g, '/')}/${path.split('/').map(encodeURIComponent).join('/')}`;
    const res = await this.fetchImpl(url, { signal });
    if (!res.ok) throw new GitHubError(`Не удалось скачать ${path} (${res.status})`, res.status, 'other');
    return res.text();
  }
}

/** Runs async tasks with bounded concurrency. */
export async function pool<T>(items: T[], concurrency: number, fn: (item: T, i: number) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      if (signal?.aborted) return;
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}
