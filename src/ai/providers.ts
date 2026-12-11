/**
 * AI provider abstraction. Keys are supplied by the user at runtime and stay in their
 * browser (session storage by default, local storage only if they opt in). Nothing is
 * bundled, proxied or logged.
 */

export interface ChatMessage { role: 'user' | 'assistant'; content: string }

export type ProviderId = 'anthropic' | 'openai-compatible';

export interface AIConfig {
  provider: ProviderId;
  apiKey: string;
  model: string;
  /** For OpenAI-compatible endpoints (OpenAI, OpenRouter, Ollama, LM Studio…). */
  baseUrl?: string;
}

export interface AIProvider {
  stream(system: string, messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string>;
}

export const PROVIDER_DEFAULTS: Record<ProviderId, { model: string; baseUrl?: string; label: string }> = {
  anthropic: { model: 'claude-opus-5-5', label: 'Anthropic Claude' },
  'openai-compatible': { model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', label: 'OpenAI-compatible' },
};

async function* sseLines(res: Response, signal: AbortSignal): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
}

async function errorText(res: Response): Promise<string> {
  try {
    const j = await res.json();
    return j?.error?.message ?? j?.message ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

class AnthropicProvider implements AIProvider {
  constructor(private cfg: AIConfig) {}
  async *stream(system: string, messages: ChatMessage[], signal: AbortSignal) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: this.cfg.model, max_tokens: 2048, system, messages, stream: true }),
    });
    if (!res.ok) throw new Error(`Anthropic: ${await errorText(res)}`);
    for await (const data of sseLines(res, signal)) {
      try {
        const ev = JSON.parse(data);
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') yield ev.delta.text as string;
        if (ev.type === 'error') throw new Error(`Anthropic: ${ev.error?.message ?? 'stream error'}`);
      } catch (e) {
        if (e instanceof SyntaxError) continue;
        throw e;
      }
    }
  }
}

class OpenAICompatibleProvider implements AIProvider {
  constructor(private cfg: AIConfig) {}
  async *stream(system: string, messages: ChatMessage[], signal: AbortSignal) {
    const base = (this.cfg.baseUrl || PROVIDER_DEFAULTS['openai-compatible'].baseUrl!).replace(/\/$/, '');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.cfg.apiKey) headers.Authorization = `Bearer ${this.cfg.apiKey}`;
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST', signal, headers,
      body: JSON.stringify({ model: this.cfg.model, stream: true, messages: [{ role: 'system', content: system }, ...messages] }),
    });
    if (!res.ok) throw new Error(`Provider: ${await errorText(res)}`);
    for await (const data of sseLines(res, signal)) {
      if (data === '[DONE]') return;
      try {
        const ev = JSON.parse(data);
        const t = ev.choices?.[0]?.delta?.content;
        if (t) yield t as string;
      } catch { /* partial line */ }
    }
  }
}

export function createProvider(cfg: AIConfig): AIProvider {
  return cfg.provider === 'anthropic' ? new AnthropicProvider(cfg) : new OpenAICompatibleProvider(cfg);
}

export function isConfigured(cfg: AIConfig | null): cfg is AIConfig {
  if (!cfg || !cfg.model) return false;
  if (cfg.provider === 'anthropic') return !!cfg.apiKey;
  return !!cfg.baseUrl;
}
