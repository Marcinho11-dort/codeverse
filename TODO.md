# TODO — CODEVERSE

## Phases
- [x] 1. Inspect existing files: `3dcompanion.glb` (newest companion robot, 7 baked clips) chosen as the guide. Originals untouched; a copy is in `public/models/companion.glb`.
- [x] 2. Product architecture (ARCHITECTURE.md)
- [x] 3. Design system (`src/styles.css`)
- [x] 4. Repository ingestion (GitHub API, branches, limits, rate limits)
- [x] 5. Code analysis (TS compiler AST, Python lexer)
- [x] 6. Graph generation and import resolution
- [x] 7. 3D visualization
- [x] 8. File inspector with highlighted source
- [x] 9. Architecture insights (verified/heuristic)
- [x] 10. AI assistant (Anthropic and OpenAI-compatible, analysis mode)
- [x] 11. Voice and 3D guide
- [x] 12. Testing: 37 unit/integration tests, 15 e2e checks, live repos
- [x] 13. Optimize: parser isolated in the worker chunk (main bundle 5 MB → 1.5 MB), instancing, edge caps
- [x] 14. Documentation

## Open
- [ ] Repository comparison view (ROADMAP)
- [ ] Code-split three/drei out of the landing bundle
- [ ] Exercise AI providers against live keys in a manual QA pass
- [ ] IndexedDB caching of analyses by commit SHA

## Resume
`npm install && npm run dev`. All checks: `npm run typecheck && npm run lint && npm test && npm run build`.
