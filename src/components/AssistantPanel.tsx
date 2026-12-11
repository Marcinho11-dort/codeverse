import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { ask, stopAsking, useChat } from '../ai/ask';
import { isConfigured, PROVIDER_DEFAULTS } from '../ai/providers';
import RichText from './RichText';
import { speak } from '../voice';

const SUGGESTIONS = [
  'Как устроен этот проект?',
  'С чего начинается выполнение?',
  'Какие файлы самые связанные?',
  'Есть ли циклические зависимости?',
  'Где лучше реализовать новую функцию?',
  'Объясни архитектуру простыми словами.',
];

export default function AssistantPanel() {
  const repo = useStore((s) => s.repo);
  const selected = useStore((s) => s.selected);
  const ai = useStore((s) => s.settings.ai);
  const setPanel = useStore((s) => s.setPanel);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const select = useStore((s) => s.select);
  const { entries, busy } = useChat();
  const clear = useChat((s) => s.clear);
  const [q, setQ] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const configured = isConfigured(ai);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [entries]);

  const submit = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    setQ('');
    void ask(t);
  };

  return (
    <aside className="side panel assistant" aria-label="Ассистент по архитектуре">
      <header className="side-head">
        <h2>Ассистент</h2>
        <span className={`mode-badge ${configured ? 'ai' : 'analysis'}`} title={configured ? `${PROVIDER_DEFAULTS[ai!.provider].label} · ${ai!.model}` : 'AI-провайдер не настроен'}>
          {configured ? `AI · ${ai!.model}` : 'Режим анализа'}
        </span>
        {entries.length > 0 && <button className="link small" onClick={clear}>Очистить</button>}
        <button className="icon-btn" onClick={() => setPanel(null)} aria-label="Закрыть ассистента">×</button>
      </header>
      <div className="side-body chat">
        {!configured && (
          <div className="callout">
            AI-провайдер не настроен, поэтому ответы строятся по правилам статического анализа (без языковой модели).
            Он знает о точках входа, зависимых файлах, циклах и содержимом файлов. <button className="link" onClick={() => setSettingsOpen(true)}>Настройте AI</button>, чтобы задавать свободные вопросы.
          </div>
        )}
        {entries.length === 0 && (
          <div className="suggestions">
            <p>Вопросы о <b>{repo?.graph.repo.owner}/{repo?.graph.repo.name}</b>{selected ? <> · контекст: <code>{selected.split('/').pop()}</code></> : null}</p>
            {SUGGESTIONS.map((s) => <button key={s} className="suggestion" onClick={() => submit(s)}>{s}</button>)}
          </div>
        )}
        {entries.map((e) => (
          <div key={e.id} className={`msg ${e.role} ${e.error ? 'error' : ''}`}>
            {e.role === 'assistant' ? (
              <>
                <div className="msg-meta">{e.mode === 'analysis' ? 'Статический анализ' : 'AI'}{e.pending ? ' · думаю…' : ''}</div>
                {e.text ? <RichText text={e.text} /> : <div className="typing"><span /><span /><span /></div>}
                {e.sources && e.sources.length > 0 && !e.pending && (
                  <div className="sources">
                    <span>{e.mode === 'ai' ? 'Отправленный контекст:' : 'Связанные:'}</span>
                    {e.sources.map((s) => <button key={s.path} className="pill" onClick={() => select(s.path, true)}>{s.path.split('/').pop()}</button>)}
                  </div>
                )}
                {!e.pending && e.text && <button className="link small" onClick={() => speak(e.text)}>Прочитать вслух</button>}
              </>
            ) : <p>{e.text}</p>}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form className="chat-input" onSubmit={(ev) => { ev.preventDefault(); submit(q); }}>
        <textarea
          value={q} rows={2} placeholder={selected ? `Спросите о ${selected.split('/').pop()} или о репозитории…` : 'Спросите об этом репозитории…'}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(q); } }}
          aria-label="Вопрос"
        />
        {busy ? <button type="button" className="btn" onClick={stopAsking}>Стоп</button> : <button type="submit" className="btn primary" disabled={!q.trim()}>Спросить</button>}
      </form>
    </aside>
  );
}
