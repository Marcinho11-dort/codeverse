import { useState } from 'react';
import { useStore } from '../store';
import { PROVIDER_DEFAULTS, type AIConfig, type ProviderId } from '../ai/providers';

export default function SettingsModal() {
  const open = useStore((s) => s.settingsOpen);
  const setOpen = useStore((s) => s.setSettingsOpen);
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const [token, setToken] = useState(settings.githubToken);
  const [ai, setAi] = useState<AIConfig>(settings.ai ?? { provider: 'anthropic', apiKey: '', model: PROVIDER_DEFAULTS.anthropic.model });
  const [remember, setRemember] = useState(settings.rememberSecrets);
  const [maxFiles, setMaxFiles] = useState(settings.maxFiles);
  if (!open) return null;

  const setProvider = (provider: ProviderId) => setAi({ provider, apiKey: ai.provider === provider ? ai.apiKey : '', model: PROVIDER_DEFAULTS[provider].model, baseUrl: PROVIDER_DEFAULTS[provider].baseUrl });
  const save = () => {
    const hasAi = ai.provider === 'anthropic' ? !!ai.apiKey.trim() : !!ai.baseUrl?.trim();
    update({ githubToken: token.trim(), ai: hasAi ? { ...ai, apiKey: ai.apiKey.trim() } : null, rememberSecrets: remember, maxFiles: Math.max(50, Math.min(3000, maxFiles || 700)) });
    setOpen(false);
  };
  const clearAll = () => { setToken(''); setAi({ provider: 'anthropic', apiKey: '', model: PROVIDER_DEFAULTS.anthropic.model }); update({ githubToken: '', ai: null }); };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header><h2 id="settings-title">Настройки</h2><button className="icon-btn" onClick={() => setOpen(false)} aria-label="Закрыть">×</button></header>
        <div className="modal-body">
          <fieldset>
            <legend>AI-ассистент</legend>
            <p className="hint">Ключ отправляется только выбранному провайдеру, напрямую из этого браузера. У CODEVERSE нет сервера, и ключи больше нигде не хранятся.</p>
            <div className="seg">
              {(Object.keys(PROVIDER_DEFAULTS) as ProviderId[]).map((p) => (
                <button key={p} className={ai.provider === p ? 'on' : ''} onClick={() => setProvider(p)}>{PROVIDER_DEFAULTS[p].label}</button>
              ))}
            </div>
            {ai.provider === 'openai-compatible' && (
              <label>Базовый URL<input value={ai.baseUrl ?? ''} onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1 или http://localhost:11434/v1" /></label>
            )}
            <label>API-ключ{ai.provider === 'openai-compatible' && <span className="hint"> (для локальных серверов необязателен)</span>}
              <input type="password" autoComplete="off" value={ai.apiKey} onChange={(e) => setAi({ ...ai, apiKey: e.target.value })} placeholder={ai.provider === 'anthropic' ? 'sk-ant-…' : 'sk-…'} />
            </label>
            <label>Модель<input value={ai.model} onChange={(e) => setAi({ ...ai, model: e.target.value })} /></label>
          </fieldset>
          <fieldset>
            <legend>GitHub</legend>
            <p className="hint">Необязательно. Без токена GitHub разрешает 60 запросов к API в час, с токеном только для чтения — 5000. Поиск и анализ репозитория тратят около 4 запросов (содержимое файлов берётся с raw.githubusercontent.com).</p>
            <label>Персональный токен доступа<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" /></label>
          </fieldset>
          <fieldset>
            <legend>Анализ</legend>
            <label>Максимум исходных файлов для разбора<input type="number" min={50} max={3000} value={maxFiles} onChange={(e) => setMaxFiles(Number(e.target.value))} /></label>
          </fieldset>
          <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Запомнить ключи на этом устройстве (иначе они удаляются при закрытии вкладки)</label>
        </div>
        <footer>
          <button className="btn ghost" onClick={clearAll}>Забыть ключи</button>
          <span className="spacer" />
          <button className="btn" onClick={() => setOpen(false)}>Отмена</button>
          <button className="btn primary" onClick={save}>Сохранить</button>
        </footer>
      </div>
    </div>
  );
}

export function ShortcutsModal() {
  const open = useStore((s) => s.shortcutsOpen);
  const setOpen = useStore((s) => s.setShortcutsOpen);
  if (!open) return null;
  const rows: [string, string][] = [
    ['/ или Ctrl K', 'Поиск'], ['Esc', 'Снять выбор / закрыть'], ['R', 'Сбросить камеру'], ['I', 'Аналитика'],
    ['A', 'Ассистент'], ['G', 'Объяснить текущий вид (гид)'], ['E', 'Переключить режим связей'], ['?', 'Эта справка'],
  ];
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal small" role="dialog" aria-modal="true" aria-label="Горячие клавиши">
        <header><h2>Горячие клавиши</h2><button className="icon-btn" onClick={() => setOpen(false)} aria-label="Закрыть">×</button></header>
        <div className="modal-body">
          <table className="shortcuts"><tbody>{rows.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody></table>
          <p className="hint">Мышь: перетаскивание — вращение · правой кнопкой — сдвиг · колесо — масштаб · клик по узлу — инспектор.</p>
        </div>
      </div>
    </div>
  );
}
