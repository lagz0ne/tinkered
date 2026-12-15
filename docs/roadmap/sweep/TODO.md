# Repeat the performance review

## Done

- **core-react/sweep**. Owner is core-react-review.
  Check retention, repeated work and stalled progress in Core and React.
  Reproduce each high issue through the public API.
  Fix each confirmed high issue and repeat the checks.
  Stop after a full review finds no further high issue.
  Verify with growth probes, regression tests and the release checks.
  Read the [checks](PROGRESS.md).

The final review found no further high issue.
The public types and size caps stayed the same.
All 22 local release checks passed.

## Proof on a178f806

Bun kept the last reader across a wait in the first test.
Create the weak reference before that wait.
The test still checks for zero readers before the load ends.
It caught all eight readers on the old build in both cases.
The revised test passed 12 times on Bun.

- [CI](https://github.com/lagz0ne/tinkered/actions/runs/49488370697) passed all 3 jobs.
- [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49488370682) passed all 22 jobs.
- [Playground](https://github.com/lagz0ne/tinkered/actions/runs/49489214151) passed.
