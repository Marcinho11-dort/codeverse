// End-to-end smoke test: drives the built app in headless Chromium.
// Usage: npm run build && npx vite preview --port 5317 & node e2e/smoke.mjs [baseUrl] [outDir]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5317';
const out = process.argv[3] ?? 'e2e/screenshots';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
const errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`); };

async function run(viewport, tag) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_INTERNET|net::/.test(m.text())) errors.push(`[${tag}] console: ${m.text()}`); });

  await page.goto(base);
  await page.waitForSelector('h1');
  check(`${tag}: landing renders headline`, (await page.textContent('h1')).includes('Исследуйте код'));
  await page.waitForSelector('.hero-caption', { timeout: 30000 });
  check(`${tag}: self-analysis demo computed for hero`, /файлов/.test(await page.textContent('.hero-caption')));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${tag}-landing.png` });

  // Invalid URL validation
  await page.fill('.import-row input', 'not a repo!!');
  check(`${tag}: invalid URL rejected`, await page.isVisible('.import-status .err'));
  await page.fill('.import-row input', '');

  // Enter offline demo
  await page.click('text=Сам CODEVERSE · офлайн');
  await page.waitForSelector('.explorer canvas', { timeout: 30000 });
  await page.waitForTimeout(2500);
  check(`${tag}: explorer opened`, page.url().endsWith('#/demo'));
  await page.screenshot({ path: `${out}/${tag}-explorer.png` });

  // Search → select → inspector
  await page.click('.search input');
  await page.keyboard.type('analyzeRepository');
  await page.waitForSelector('.search-results li');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.inspector', { timeout: 5000 });
  check(`${tag}: search selects function and opens inspector`, (await page.textContent('.inspector h2')).includes('analyze.ts'));
  await page.waitForTimeout(1600);
  check(`${tag}: goto-line shows source tab`, await page.isVisible('.code pre'));
  await page.screenshot({ path: `${out}/${tag}-inspector.png` });
  await page.click('.tabs button:has-text("Обзор")');
  const importedBy = await page.textContent('.inspector-body');
  check(`${tag}: inspector lists dependents`, importedBy.includes('analysis.worker.ts'), 'analyze.ts imported by worker');

  // Click a 3D node: clear selection, then click canvas centre area repeatedly until something is hovered
  await page.keyboard.press('Escape');
  check(`${tag}: Esc closes inspector`, !(await page.isVisible('.inspector')));

  // Insights
  await page.keyboard.press('i');
  await page.waitForSelector('.side .insight');
  const ins = await page.textContent('.side');
  check(`${tag}: insights panel shows verified + heuristic`, ins.includes('Проверено') && ins.includes('Эвристика'));
  await page.click('.insight-list button >> nth=0');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${tag}-insights.png` });

  // Assistant (analysis mode — no key)
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  await page.waitForSelector('.assistant');
  await page.click('text=С чего начинается выполнение?');
  await page.waitForSelector('.msg.assistant .md', { timeout: 5000 });
  const ans = await page.textContent('.msg.assistant');
  check(`${tag}: analysis-mode assistant answers from graph`, /точк[аи] входа/i.test(ans), ans.slice(0, 120));
  await page.screenshot({ path: `${out}/${tag}-assistant.png` });

  // Guide command
  await page.fill('.guide-input input', 'focus store.ts');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  check(`${tag}: guide command focuses file`, (await page.textContent('.guide-bubble')).includes('store'));

  // Filters
  await page.click('.lang-toggle >> nth=0');
  check(`${tag}: language filter toggles`, await page.isVisible('.lang-toggle.off'));
  await page.screenshot({ path: `${out}/${tag}-final.png` });
  await page.close();
}

try {
  await run({ width: 1440, height: 900 }, 'desktop');
} catch (e) {
  check('desktop run', false, e.message);
}
// Fresh browser for mobile: software WebGL is memory-hungry across many pages.
await browser.close();
const browser2 = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser2.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => errors.push(`[mobile] pageerror: ${e.message}`));
  await page.goto(base);
  await page.waitForSelector('h1');
  await page.waitForTimeout(2500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('mobile: no horizontal overflow on landing', !overflow);
  await page.screenshot({ path: `${out}/mobile-landing.png` });
  await page.goto(`${base}/#/demo`);
  await page.waitForSelector('.explorer canvas', { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/mobile-explorer.png` });
  check('mobile: explorer loads via share route', true);
  await page.close();
} catch (e) {
  check('mobile run', false, e.message);
}

await browser2.close();
check('no uncaught page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
