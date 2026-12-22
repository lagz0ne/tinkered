# Work on Tinker itself

This repo runs on pnpm, tsdown and Bun
([ADR 0217](decisions/0217-tools-without-vite-plus.md)).
The rules for contributors are in
[`CLAUDE.md`](../CLAUDE.md).

```bash
pnpm install        # also sets the git hooks
pnpm -r run build   # apps read the built dist
pnpm run check      # format, lint, types
pnpm -r run test
pnpm run dev        # the site
```

`pnpm run ready` runs every gate, mutation too.

Start, the old base and its CLI, was sunset on
2026-11-01 ([ADR 0122](decisions/0122-start-sunset.md)).
Its code is in tag `start-archive`.
