# Release closed React views

## Done

- **react/idle**. Owner is core-react-review.
  Both idle cases failed on 7c8e3356.
  Both passed with no further render on 4505e592.
  Activity, Strict Mode and Suspense passed.
  The model, size and repo checks passed.
  The [61 pairs](../../../research/learnings/idle.md) showed no clear speed change.
  Read the [local checks](PROGRESS.md).
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49466563726) passed all three jobs.
  [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49466564738) passed all 22 jobs.
