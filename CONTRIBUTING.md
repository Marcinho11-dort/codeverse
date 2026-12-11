# Contributing

Thanks for helping. CODEVERSE values **honest analysis**: never display structure that was not
actually parsed, and label heuristics as heuristics.

## Setup

```bash
npm install
npm run dev
```

## Before opening a PR

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

Changes to UI flows should keep `npm run e2e` green (see TESTING.md).

## Guidelines

- Keep `src/core` pure and free of React or Three.js imports. It must run in a worker and in Node tests.
- Do not import `src/core/graph.ts` or `parsers/` from UI code. Use `graphIndex.ts`, so the TypeScript compiler stays in the worker bundle.
- New insights must set `confidence` and describe their `method`.
- Never add secrets to the repo or bundle. Configuration that needs keys belongs in Settings.
- Add tests for parser and resolver changes, ideally from real-world snippets that broke.

## Good first contributions

- A parser for Go, Rust, Java or C# (see "Adding a language" in ARCHITECTURE.md)
- Monorepo workspace resolution (`packages/*` names → paths)
- Resolver test cases from real repositories
