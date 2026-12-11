import { useEffect } from 'react';
import { useStore } from '../store';
import { loadDemo } from '../runner';
import CodeWorld from './world/CodeWorld';
import ImportForm from './ImportForm';
import GuideAvatar from '../guide/GuideAvatar';
import ErrorBoundary from './ErrorBoundary';

export default function Landing() {
  const demo = useStore((s) => s.demo);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);

  useEffect(() => { if (!demo) loadDemo(false).catch((e) => console.warn('[CODEVERSE] demo unavailable:', e)); }, [demo]);

  const s = demo?.stats;
  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-world" aria-hidden>
          {demo && <ErrorBoundary label="Превью"><CodeWorld repo={demo} mode="hero" /></ErrorBoundary>}
          <div className="hero-fade" />
        </div>
        <nav className="landing-nav">
          <span className="brand"><span className="brand-mark" />CODEVERSE</span>
          <span className="spacer" />
          <a href="#how" className="link">Как это работает</a>
          <a href="#features" className="link">Возможности</a>
          <button className="link" onClick={() => setSettingsOpen(true)}>Настройки</button>
        </nav>
        <div className="hero-copy">
          <p className="eyebrow">Статический анализ · 3D-архитектура · AI, знающий ваш репозиторий</p>
          <h1>Исследуйте код.<br /><em>Увидьте архитектуру.</em></h1>
          <p className="lede">
            Вставьте ссылку на любой публичный репозиторий GitHub. CODEVERSE разберёт каждый файл на TypeScript, JavaScript и Python,
            разрешит импорты и построит мир, по которому можно летать: папки становятся террасами-платформами,
            файлы — узлами, зависимости — дугами.
          </p>
          <ImportForm />
        </div>
        {s && (
          <div className="hero-caption mono">
            <span>живое превью</span> CODEVERSE анализирует собственный код: файлов — {s.parsed} · строк — {s.loc.toLocaleString('ru-RU')} · импортов — {s.edges}
          </div>
        )}
      </section>

      <section id="how" className="how">
        <div className="how-step">
          <span className="step-n">01</span>
          <h3>Загрузка</h3>
          <p>Читает дерево репозитория через GitHub API и параллельно скачивает исходники. Для больших репозиториев честно сообщает об ограничениях, а не молчит.</p>
        </div>
        <div className="how-step">
          <span className="step-n">02</span>
          <h3>Разбор</h3>
          <p>TypeScript и JavaScript проходят через настоящий AST компилятора TypeScript, Python — через отдельный лексер. Неподдерживаемые языки помечаются, а не угадываются.</p>
        </div>
        <div className="how-step">
          <span className="step-n">03</span>
          <h3>Связывание</h3>
          <p>Относительные пути, index-файлы, алиасы tsconfig, пакеты и относительные импорты Python превращаются в типизированный граф зависимостей с циклами, узлами-хабами и точками входа.</p>
        </div>
        <div className="how-step">
          <span className="step-n">04</span>
          <h3>Исследование</h3>
          <p>Летайте по графу, ищите любой символ, смотрите импорты и зависимые файлы и спрашивайте ассистента, как всё устроено.</p>
        </div>
      </section>

      <section id="features" className="features">
        <div className="feature-copy">
          <h2>Карта, которой можно <em>задавать вопросы</em>.</h2>
          <ul className="feature-list">
            <li><b>Направленные дуги зависимостей.</b> Световые импульсы бегут от импортирующего файла к импортируемому — направление видно сразу.</li>
            <li><b>Инспектор.</b> Импорты, зависимые файлы, экспорты, классы, функции и подсвеченный код — в один клик из мира.</li>
            <li><b>Аналитика с источником.</b> Каждый вывод помечен как <span className="badge verified">Проверено</span> или <span className="badge heuristic">Эвристика</span>, и показан метод.</li>
            <li><b>Ассистент, знающий репозиторий.</b> Перед ответом находит нужный код и данные анализа. Используйте свой ключ Anthropic или OpenAI-совместимого API — или режим только анализа.</li>
            <li><b>Поиск по всему.</b> Файлы, функции, классы, методы и пакеты. Камера сама летит к результату.</li>
            <li><b>Экспорт и обмен.</b> Снимки PNG, карты SVG, данные графа в JSON и ссылки для отправки.</li>
          </ul>
        </div>
        <div className="feature-guide">
          <ErrorBoundary label="Гид"><GuideAvatar className="feature-avatar" /></ErrorBoundary>
          <div className="guide-card">
            <p className="eyebrow">Ваш гид</p>
            <p>Голосовой компаньон: объясняет, на что вы смотрите, проводит экскурсии по кодовой базе и принимает вопросы голосом. Он реагирует, когда слушает, думает и говорит.</p>
          </div>
        </div>
      </section>

      <section className="cta">
        <h2>Откройте репозиторий и осмотритесь.</h2>
        <button className="btn primary big" onClick={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => document.querySelector<HTMLInputElement>('.import-row input')?.focus(), 400); }}>Построить карту репозитория</button>
        <button className="btn big" onClick={() => loadDemo(true)}>Открыть демо</button>
      </section>

      <footer className="landing-foot mono">
        <span>CODEVERSE · лицензия MIT · работает полностью в браузере</span>
        <span>Без сервера. Ваши ключи остаются на вашем устройстве.</span>
      </footer>
    </div>
  );
}
