# Three performance fixes

## Done

- **core-react/three**. Owner is core-react-review.
  Landed on main at `5f68446e`.
  Held readers skip repeated scans on a miss.
  Raw reads release old selected values.
  A full refresh replaces finished row links.
  [Checks and sizes](PROGRESS.md).
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49453867119) passed all three jobs.
  [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49453867100) passed all 22 jobs.
