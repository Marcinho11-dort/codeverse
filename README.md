# CODEVERSE

**Explore code. See the architecture.**

CODEVERSE turns a public GitHub repository into an interactive 3D architecture world. It parses the
source code in your browser, resolves every import, and lays the project out as terraced platforms
(directories), glowing nodes (files) and pulsing arcs (dependencies). You can fly through it, inspect
any file and ask questions about it.

![CODEVERSE exploring its own source](docs/screenshots/explorer.png)

## Why

Opening an unfamiliar codebase usually means clicking through folders and grepping imports until a
mental model appears. CODEVERSE builds that model for you, from real static analysis:

- **Where does execution start?** Entry points come from `package.json`, `pyproject.toml` and `__main__` guards.
- **What is load-bearing?** The files with the most dependents stand out, and their dependents light up when selected.
- **Where are the tangles?** Circular imports (Tarjan SCC), cross-area coupling and isolated modules.
- **How does this work?** A repository-aware assistant answers using the analysis plus retrieved source excerpts.

Every finding is labelled **Verified** (computed directly from parsed imports) or **Heuristic** (an
informed guess). CODEVERSE never invents structure for languages it cannot parse.

## Features

| | |
|---|---|
| **Real ingestion** | GitHub REST API for metadata, branches and the file tree. Sources come from `raw.githubusercontent.com`, downloaded 12 at a time. Rate limits are reported with their reset time. |
| **Language-aware parsing** | TypeScript/JavaScript through the **TypeScript compiler AST** (JSX, decorators, `import type`, re-exports, dynamic `import()`, `require`). **Python** through a dedicated lexer (multi-line and relative imports, classes, methods, `__all__`, main guards). |
| **Import resolution** | Relative paths, `index` files, `.js`→`.ts` ESM mapping, `tsconfig` `paths`/`baseUrl` aliases, Python packages, `src/` layouts, Node built-ins and the Python stdlib. |
| **3D world** | Circle-packed directory zones, instanced nodes sized by LOC, arcs whose pulses travel from importer to imported, entry-point rings, bloom. Supports orbit, pan, zoom, hover, click and smooth camera flights. |
| **Inspector** | Path, language, size, LOC, parse status, imports (with names), dependents, external packages, unresolved imports, exports, classes and methods, functions, and syntax-highlighted source with jump-to-line. |
| **Insights** | Entry points, most depended-upon files, fan-out, largest files, circular dependencies, isolated modules and cross-area coupling, each with its method shown. |
| **Search** | Files, directories, functions, classes, methods, types and packages. Selecting a result flies the camera to it. |
| **Assistant** | Anthropic Claude or any OpenAI-compatible endpoint (OpenAI, OpenRouter, Ollama, LM Studio) with streaming, conversation history and the context it sent. Without a key, a clearly labelled **analysis mode** answers structural questions from the graph. |
| **3D voice guide** | The companion robot (`3dcompanion.glb`) plays its own baked animation and reacts while listening, thinking and speaking. It explains the current view, gives guided tours and takes voice commands ("focus store.ts", "tour", "what am I looking at"). It uses the Web Speech API with graceful fallbacks. |
| **Extras** | PNG snapshot, SVG architecture map and JSON export; shareable links (`#/r/owner/repo@branch`); recent repositories; keyboard shortcuts; an offline demo (CODEVERSE analyzing its own bundled source). |

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

Paste `owner/repo` or any GitHub URL, or click **CODEVERSE itself · offline**.

```bash
npm run build      # typecheck + production build into dist/
npm run preview    # serve dist/
```

Requires Node 20+ and a WebGL-capable browser. Voice input works in Chromium-based browsers.

### Optional configuration

All configuration lives in the in-app **Settings** (⚙). CODEVERSE has **no backend**: keys are sent
only to the service they belong to, straight from your browser. They are kept in `sessionStorage`
by default, and in `localStorage` only if you tick "Remember".

- **GitHub token.** Raises the API limit from 60 to 5,000 requests/hour. A fine-grained token with public read-only access is enough.
- **AI provider.** An Anthropic API key, or an OpenAI-compatible base URL plus key and model.

See [.env.example](.env.example) for build-time options.

## Keyboard

`/` or `Ctrl K` search · `Esc` deselect · `R` reset camera · `I` insights · `A` assistant · `G` explain view · `E` edge mode · `?` help

## Tech stack

React 19, TypeScript, Vite, Three.js via React Three Fiber, drei and postprocessing, Zustand,
d3-hierarchy (layout), the TypeScript compiler API (parsing, in a Web Worker), highlight.js, Vitest
and Playwright.

## Architecture

```
GitHub API ─► analyze.ts ─► parsers/ ─► resolve.ts ─► graph.ts ─► RepoGraph
   (Web Worker: ingestion + parsing never block the UI)               │
                                     ┌──────────────┬─────────────────┼──────────────┐
                                insights.ts     layout.ts         search.ts     ai/context.ts
                                     └──────► Zustand store ◄────────┴──────────────┘
                                                    │
                          CodeWorld (R3F) · Inspector · Insights · Assistant · Guide
```

Parsing and analysis are pure and renderer-independent. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Testing

```bash
npm test           # 37 unit + integration tests (parsers, resolution, graph, insights, ingestion)
npm run lint
npm run e2e        # headless browser smoke test (needs `npm run preview` on :5317 — see TESTING.md)
```

## Contributing

Adding a language is the most valuable contribution: implement `LanguageParser` and register it.
See [CONTRIBUTING.md](CONTRIBUTING.md) and [ROADMAP.md](ROADMAP.md).

## License

[MIT](LICENSE)
