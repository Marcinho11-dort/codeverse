# Roadmap

## Shipped (v0.1)
- GitHub ingestion with branches, limits and rate-limit handling
- TS/JS (compiler AST) and Python parsing, plus import resolution
- 3D world, inspector, insights, search, filters
- Repository-aware assistant (Anthropic and OpenAI-compatible) and analysis-only mode
- Voice 3D guide, tours, PNG/SVG/JSON export, share links, recents, shortcuts, offline demo

## Next
- **Repository comparison:** two graphs side by side, with diffs of hubs, cycles and coupling.
- **Monorepo workspaces:** resolve `packages/*` by package name.
- **More languages:** Go, Rust and Java (tree-sitter WASM is a likely backbone).
- **Call graph inside files:** function-level nodes when zoomed in.
- **Persisted analyses:** IndexedDB caching keyed by commit SHA.
- **Optional backend:** server-side analysis for very large repos and private repos via GitHub App OAuth.
- **Embeddings-based retrieval** for the assistant, as an opt-in alongside lexical retrieval.
- **Light theme.** The current design is dark-first by intent.
