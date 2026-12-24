import * as compat from "preact/compat";
import { act } from "preact/test-utils";

/** What the tests import as `react` when they run on Preact (ADR 0225). Preact has no `Activity`
 * and no `Profiler`: they stand here only so that a file which names them loads. */
export * from "preact/compat";
export { act };
export { Fragment as Activity, Fragment as Profiler } from "preact/compat";
export default { ...compat, act };
