# Release closed React views

## Review

- **react/idle**. Owner is core-react-review.
  Both idle cases failed on 7c8e3356.
  Keep the parent open and stop rendering after unmount.
  Keep Activity, Strict Mode and Suspense behavior.
  Verify both heap tests, the model, size, speed and repo checks.
  Read the [local checks](PROGRESS.md).
  Wait for CI and mutation on main.
