# Work on Tinker itself

This repo uses Vite+ (`vp`). The rules for
contributors are in [`CLAUDE.md`](../CLAUDE.md).

```bash
vp install
pnpm -r run build   # apps read the built dist
vp run -r test
vp run dev        # the site
```

`vp run ready` runs every gate, mutation too.

Start, the old base and its CLI, was sunset on
2026-11-01 ([ADR 0122](decisions/0122-start-sunset.md)).
Its code is in tag `start-archive`.
