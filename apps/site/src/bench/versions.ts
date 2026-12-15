import type { benchVersions } from "@repo/apps/site/scripts/bench-versions";

/** Vite puts only the installed versions into the browser bundle. */
declare const __BENCH_VERSIONS__: typeof benchVersions;
export const versions = __BENCH_VERSIONS__;
