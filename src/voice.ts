/** Thin wrappers over the browser Web Speech APIs, with feature detection. */
import { useStore } from './store';

type SR = {
  lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function recognitionCtor(): (new () => SR) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const voiceSupport = {
  get input() { return typeof window !== 'undefined' && !!recognitionCtor(); },
  get output() { return typeof window !== 'undefined' && 'speechSynthesis' in window; },
};

let active: SR | null = null;

export function listen(onInterim?: (t: string) => void): Promise<string> {
  const Ctor = recognitionCtor();
  if (!Ctor) return Promise.reject(new Error('Голосовой ввод не поддерживается в этом браузере. Попробуйте Chrome или Edge или введите вопрос текстом.'));
  stopSpeaking();
  active?.abort();
  const rec = new Ctor();
  active = rec;
  rec.lang = 'ru-RU';
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.continuous = false;
  return new Promise((resolve, reject) => {
    let finalText = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
      }
      onInterim?.(finalText + interim);
    };
    rec.onerror = (e) => {
      active = null;
      const msg = e.error === 'not-allowed' ? 'Доступ к микрофону запрещён.' : e.error === 'no-speech' ? 'Я ничего не услышал.' : `Ошибка голосового ввода: ${e.error}`;
      reject(new Error(msg));
    };
    rec.onend = () => { active = null; resolve(finalText.trim()); };
    rec.start();
  });
}

export function stopListening() { active?.stop(); }

function cleanForSpeech(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' (код пропущен) ').replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1800);
}

export function speak(text: string): void {
  const { settings, setGuide } = useStore.getState();
  if (!voiceSupport.output || !settings.speech) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(cleanForSpeech(text));
  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find((v) => /^ru/i.test(v.lang) && /(natural|neural|google|svetlana|dariya|milena)/i.test(v.name)) ?? voices.find((v) => /^ru/i.test(v.lang));
  if (preferred) u.voice = preferred;
  u.lang = 'ru-RU';
  u.rate = 1.03;
  u.pitch = 1.05;
  u.onstart = () => setGuide({ state: 'speaking' });
  u.onend = u.onerror = () => { if (useStore.getState().guide.state === 'speaking') setGuide({ state: 'idle' }); };
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (voiceSupport.output) window.speechSynthesis.cancel();
  const { guide, setGuide } = useStore.getState();
  if (guide.state === 'speaking') setGuide({ state: 'idle' });
}
