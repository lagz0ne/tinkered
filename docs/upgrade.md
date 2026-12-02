# Upgrade

```bash
bun update --latest '@tinkered/*'
```

Then run `bunx tinker check`.
The skills move with the code. What changed is
in the [changelog](../CHANGELOG.md).

## To 0.37.0

Do these in order, then run `tinker check`.

1. **Give each hook a `govern` record.** A
   capsule with a `run` or `write` hook names
   the units it sees, or sets
   `governance: true` (ADR 0187). Else start
   raises `GovernsNothing`.
2. **Write the graph once.** `tinker.graph` is
   format 4, with erosion facts and capsule
   lines (ADR 0186, 0187). Run
   `tinker check --write`, read the diff, and
   commit it.

New, no step needed: two installs of one
capsule, each in its own `{ ns }` (ADR 0191).
