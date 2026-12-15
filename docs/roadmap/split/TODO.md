# Smaller React provider imports

## Review

- **react/split**. Owner is core-react-review.
  Measure each provider alone and both together.
  Keep the public types and idle cleanup.
  Check the release chart, heap, package tests and 61 pairs.
  Read the [local checks](PROGRESS.md).

## Playground review

- **site/bench**. Owner is core-react-review.
  Check every candidate against its installed code.
  Keep one workload for all candidates.
  Show the exact versions on the page and in each result.
  Verify updates, render counts, the site build and the report.
