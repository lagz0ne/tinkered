import { capsule } from "@tinkered/core";

import { run, timer } from "./state";

/**
 * The benchmark's capsule.
 * - config `timer`: a monotonic ms clock; the page's cmd passes `performance`.
 * - `run`: where the run is, and its report when done (read only).
 */
export const bench = capsule({
  label: "bench",
  config: { timer: timer.required },
  exports: { run },
});
