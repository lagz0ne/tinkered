# Three performance fixes

## Review

- **core-react/three**. Owner is core-react-review.
  All three cases failed on `de4abcd9`.
  Stop repeated scans on a held reader.
  Free old React snapshots and covered request links.
  Keep the API and size limits.
  Verify the three cases, package checks, charts and built size.
  [Local proof](PROGRESS.md).
  Wait for CI and mutation on main.
