import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import GuideAvatar from './GuideAvatar';
import { explainCurrentView, handleUtterance, startTour, stopTour } from './brain';
import { listen, speak, stopListening, stopSpeaking, voiceSupport } from '../voice';
import { stopAsking } from '../ai/ask';

const STATE_LABEL = { idle: 'Готов', listening: 'Слушаю…', thinking: 'Думаю…', speaking: 'Говорю' } as const;

export default function GuidePanel() {
  const guide = useStore((s) => s.guide);
  const setGuide = useStore((s) => s.setGuide);
  const repo = useStore((s) => s.repo);
  const speech = useStore((s) => s.settings.speech);
  const updateSettings = useStore((s) => s.updateSettings);
  const [input, setInput] = useState('');
  const [interim, setInterim] = useState('');
  const greeted = useRef<string | null>(null);

  useEffect(() => {
    const key = repo ? `${repo.graph.repo.owner}/${repo.graph.repo.name}` : null;
    if (!key || greeted.current === key) return;
    greeted.current = key;
    setGuide({ message: `Карта ${key} готова. Проанализировано файлов: ${repo!.stats.parsed}, связей между ними: ${repo!.stats.edges}. Спросите что угодно, скажите «экскурсия» или нажмите на узел.` });
  }, [repo, setGuide]);

  const onMic = async () => {
    if (guide.state === 'listening') { stopListening(); return; }
    setGuide({ state: 'listening', message: 'Слушаю… спросите об архитектуре или скажите «покажи» и имя файла.' });
    try {
      const text = await listen(setInterim);
      setInterim('');
      if (!text) { setGuide({ state: 'idle', message: 'Не расслышал. Попробуйте ещё раз или напишите ниже.' }); return; }
      setGuide({ state: 'idle' });
      await handleUtterance(text);
    } catch (err) {
      setInterim('');
      setGuide({ state: 'idle', message: (err as Error).message });
    }
  };

  const onStop = () => { stopSpeaking(); stopListening(); stopTour(); stopAsking(); setGuide({ state: 'idle' }); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q) return;
    setInput('');
    await handleUtterance(q);
  };

  if (!guide.open) {
    return (
      <button className="guide-fab" onClick={() => setGuide({ open: true })} aria-label="Открыть гида">
        <span className={`guide-dot ${guide.state}`} /> Гид
      </button>
    );
  }

  return (
    <aside className="guide" aria-label="Гид CODEVERSE">
      <div className="guide-head">
        <span className={`guide-dot ${guide.state}`} />
        <span className="guide-state">{STATE_LABEL[guide.state]}</span>
        <button className="icon-btn" onClick={() => setGuide({ open: false })} aria-label="Свернуть гида" title="Свернуть">–</button>
      </div>
      <GuideAvatar className="guide-avatar" />
      <div className="guide-bubble" aria-live="polite">
        {interim ? <em>“{interim}”</em> : guide.message || 'Привет, я ваш гид по CODEVERSE. Спросите, на что вы смотрите, или начните экскурсию.'}
      </div>
      <div className="guide-actions">
        <button className={`chip ${guide.state === 'listening' ? 'on' : ''}`} onClick={onMic} disabled={!voiceSupport.input} title={voiceSupport.input ? 'Голосовой ввод' : 'Голосовой ввод не поддерживается в этом браузере'}>
          {guide.state === 'listening' ? '■ Выключить микрофон' : '● Сказать'}
        </button>
        <button className="chip" onClick={() => { const t = explainCurrentView(); setGuide({ message: t }); speak(t); }}>Объяснить вид</button>
        <button className="chip" onClick={startTour} disabled={!repo}>Экскурсия</button>
        {(guide.state === 'speaking' || guide.state === 'thinking') && <button className="chip warn" onClick={onStop}>Стоп</button>}
        <button
          className={`chip ghost ${speech ? 'on' : ''}`}
          onClick={() => { if (speech) stopSpeaking(); updateSettings({ speech: !speech }); }}
          disabled={!voiceSupport.output}
          title={voiceSupport.output ? 'Включить/выключить озвучку ответов' : 'Озвучка не поддерживается'}
        >
          {speech ? 'Голос вкл.' : 'Голос выкл.'}
        </button>
      </div>
      <form className="guide-input" onSubmit={submit}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={repo ? 'Вопрос или команда: «покажи store.ts»' : 'Спросите гида…'} aria-label="Спросить гида" />
      </form>
    </aside>
  );
}
