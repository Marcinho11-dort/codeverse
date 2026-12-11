# Architecture

CODEVERSE is a static single-page app. There is no server: ingestion, parsing, analysis, layout and
rendering all happen in the browser, and AI requests go directly from the browser to the provider
the user configured.

## Layers

| Layer | Location | Responsibility |
|---|---|---|
| Data model | `src/core/types.ts` | `RepoGraph`, `FileNode`, `Edge`, `ParseResult`, … Renderer-independent. |
| Ingestion | `src/core/github.ts`, `src/core/analyze.ts` | URL parsing, REST metadata, branch list, recursive tree, raw downloads with bounded concurrency, limits, typed errors (`not-found`, `rate-limit`, `empty`, `network`). |
| Parsing | `src/core/parsers/` | One `LanguageParser` per language, plus a registry. TS/JS uses `ts.createSourceFile` (syntax only). Python uses a string/comment-masking lexer with logical-line joining. |
| Resolution | `src/core/resolve.ts` | Specifier → file in the repo, external package, or unresolved. Pure functions over a `ResolverContext`. |
| Graph | `src/core/graph.ts`, `src/core/graphIndex.ts` | Builds deduplicated edges, externals and manifest entry points. `graphIndex` holds the adjacency lists and is kept separate so the UI bundle does not include the parsers. |
| Analysis | `src/core/insights.ts`, `src/core/explain.ts`, `src/core/search.ts` | Insights tagged with confidence, deterministic explanations (used by the guide and no-AI mode), and a ranked search index. |
| Layout | `src/core/layout.ts` | d3 circle packing of the directory tree. Zones rise by depth (terraces). Deterministic. |
| Worker | `src/worker/analysis.worker.ts`, `src/runner.ts` | The whole pipeline runs in a module Web Worker. Progress events stream to the store. A new analysis terminates the old worker (cancellation). |
| State | `src/store.ts` | Zustand: loaded repo (graph + index + insights + layout + search), selection, focus requests, filters, panels, settings, recents. |
| Rendering | `src/components/world/` | R3F scene: instanced nodes and zone discs, a custom edge shader with direction pulses, HTML labels in a persistent overlay layer, a camera rig with eased flights, and bloom. |
| AI | `src/ai/` | `providers.ts` (Anthropic and OpenAI-compatible streaming over SSE), `context.ts` (summary + lexical retrieval of 60-line chunks, ~28k char budget), `ask.ts` (shared chat pipeline). |
| Guide | `src/guide/` | `GuideAvatar` (the original companion GLB with its baked clips, plus a procedural state layer on a wrapper group), `brain.ts` (commands, explain-view, tour), `voice.ts` (Web Speech). |

## Key decisions

- **Real compiler for TS/JS.** Regex parsers break on JSX, generics and template strings. The TypeScript compiler weighs about 3.5 MB, so it is loaded only inside the worker chunk.
- **Honesty over coverage.** Unsupported languages are shown as dimmed nodes with status `unsupported`. Files beyond limits are marked `skipped-limit` or `skipped-size`, and `graph.notes` explains every truncation.
- **Type-only imports are kept but flagged.** They are excluded from cycle detection (they vanish at runtime), and the UI can hide them.
- **Limits:** 3,000 rendered nodes, 700 parsed files (configurable up to 3,000) and 250 KB per file. Edge rendering is capped at 6,000 arcs, with fewer segments beyond 2,500.
- **Layout is computed once per repo.** Filters hide instances (scale 0) instead of re-laying out, so the world never jumps under the user.
- **Bundled demo.** The app's own source is inlined at build time (`import.meta.glob(..., { eager: true })`), giving a real, offline, rate-limit-free demo.

## Adding a language

1. Create `src/core/parsers/<lang>.ts` exporting a `LanguageParser` (`id`, `langs`, `extensions`, `parse`).
2. Register it in `src/core/parsers/index.ts`, and map its extensions in `src/core/lang.ts` (`EXT_LANG`, `isParseable`, colours).
3. Add a resolver branch in `graph.ts`/`resolve.ts` if its imports are not path-based.
4. Add tests in `tests/parsers.test.ts`.

## Security

- No secrets are bundled. Keys are entered at runtime, stored in session storage (local storage only on opt-in), and sent only to their own service.
- Source code is rendered through highlight.js, which escapes its input. Assistant output is rendered as React nodes by a minimal Markdown subset, never as raw HTML.
- The `window.__codeverse()` debug probe exposes view/selection state only, never settings or keys.
