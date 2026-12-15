import { operation, type Operation } from "@tinkered/core";

import type { Worklist } from "./index";

/** The root create form before its first edit. A new form spreads it with its own target. */
export const intake: Worklist.Form = {
  id: "",
  action: "create",
  label: "",
  version: 0,
  values: {},
  seq: 0,
  state: "idle",
  message: "",
  field: "",
  focus: 0,
};

/**
 * Whether another action of the target's row has a request out or unknown. A create is never
 * locked and never locks: it changes its list, not the parent row.
 */
export const locked = operation({
  label: "worklist.locked",
  run: (
    _,
    { input }: Operation.Ctx<{ forms: readonly Worklist.Form[]; target: Worklist.Target }>,
  ) =>
    input.target.action !== "create" &&
    input.forms.some(
      (one) =>
        one.id === input.target.id &&
        one.action !== "create" &&
        one.action !== input.target.action &&
        (one.state === "pending" || one.state === "unknown"),
    ),
});
