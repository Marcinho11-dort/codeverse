# Testing

## Automated

| Command | What it covers |
|---|---|
| `npm test` | 37 Vitest tests. **Parsers:** every TS/JS import form, symbols/exports, CommonJS, syntax errors, Python masking, multi-line and relative imports, methods, `__all__`, main guard. **Resolution:** relative/index/`.js`→`.ts`/tsconfig aliases/externals/builtins, Python absolute, relative, submodule and `src/` layouts. **Graph and insights:** edges, manifest entry mapping, cycles, isolation, layout determinism, search, no-AI answers, a 20,000-node cycle without stack overflow. **Ingestion integration** against a fake GitHub: a mixed-language repo, file limits, failed downloads, rate limits, 404s, empty repos. |
| `npm run typecheck` | `tsc --noEmit`, strict mode. |
| `npm run lint` | ESLint with typescript-eslint and react-hooks. |
| `npm run build` | Typecheck plus Vite production build. |
| `npm run e2e` | Playwright smoke test in headless Chromium (software WebGL). It covers the landing page, URL validation, the offline demo, search → inspector, jump-to-line, dependents, Esc, insights, the analysis-mode assistant, guide commands, language filters, mobile overflow, the share route, and a check for uncaught page errors. |

### Running e2e

```bash
npm run build
npx vite preview --port 5317 --strictPort   # in another terminal
npx playwright install chromium             # first time only
npm run e2e                                 # screenshots → e2e/screenshots/
```

## Results at release

- Unit and integration: **37/37 passed**
- Typecheck and lint: clean
- Production build: passes
- E2E: **15/15 checks passed** (desktop 1440×900 and mobile 390×844)
- Live repositories, tested manually through the browser:
  - `pmndrs/zustand`: 87 files, 52 parsed, 49 import links, about 15 s
  - `psf/requests`: 124 files, 37 parsed, 106 links, with `compat.py` correctly identified as the hub
  - Nonexistent repository: clean "not found" message

## Not covered automatically

- **Voice input and speech output:** these need a real microphone and speakers. Unsupported browsers disable the buttons with an explanation.
- **Live AI providers:** this needs user keys. The provider code paths and error handling were reviewed but not exercised against a live API in CI.
- **Very large repositories** (above 10k files) are limited by design (see ARCHITECTURE.md). Rendering performance on low-end GPUs was not measured.
