# Smaller React provider imports and the playground

## Done

- **react/split**. Owner is core-react-review.
  Both provider imports got smaller.
  The public types stayed the same.
  The new test caught the first factory staying alive.
  All 160 React tests passed.
  The release chart checked 3 rules in 4 states with 0 breaks.
  The queue showed no clear speed change in 61 pairs.

- **site/bench**. Owner is core-react-review.
  All 208 site tests passed with an empty cache.
  The [live page](https://playground.tini.works/bench)
  showed the installed versions.
  All eight result rows matched the local build.
  The live check used a test clock for behavior only.

## Proof for 699718ad

- Read the [local checks](PROGRESS.md).
- [CI](https://github.com/lagz0ne/tinkered/actions/runs/49475110405) passed all 3 jobs.
- [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49475110384) passed all 22 jobs.
- The [playground](https://github.com/lagz0ne/tinkered/actions/runs/49475747804) deployed.
