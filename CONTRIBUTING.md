# Contributing to Cornpath

Thanks for helping farmers build better corn mazes! Bug reports, field reports ("I cut this and
here is what happened") and pull requests are all welcome.

## Getting started

You need Node.js 22.12 or newer (24 recommended, see `.nvmrc`).

```bash
npm ci
```

```bash
npm run dev
```

The web app opens on <http://localhost:5173> and uses the core library straight from source, so
changes to `packages/core/src` show up immediately.

## Before you open a pull request

```bash
npm run verify
```

This runs Prettier, ESLint, TypeScript, every unit test and a production build — the same checks
as CI. If you changed the web app, also run the end-to-end tests (install Chromium once with
`npx playwright install chromium` inside `packages/web`):

```bash
npm run test:e2e
```

Please:

- add or update tests: the core has property tests that design mazes on random fields, seeds and
  difficulties and require every check to pass — keep them green;
- keep `@cornpath/core` free of runtime dependencies and browser/Node specific code (Node-only
  helpers live in `src/node`);
- add a line under **Unreleased** in `CHANGELOG.md`;
- if you change what the maze looks like, regenerate the README images with
  `npm run docs:images -- --app` (after `npm run build`).

## Project structure

| Path            | What                                                   | License  |
| --------------- | ------------------------------------------------------ | -------- |
| `packages/core` | Engine, exporters and CLI                              | MIT      |
| `packages/web`  | Web app                                                | AGPL-3.0 |
| `docs/`         | Guides and README images                               | AGPL-3.0 |
| `scripts/`      | Build info, version bump, release notes, docs renderer | AGPL-3.0 |

By contributing you agree that your contribution is licensed under the license of the package you
change.

## Releasing

Maintainers: see [docs/releasing.md](docs/releasing.md).
