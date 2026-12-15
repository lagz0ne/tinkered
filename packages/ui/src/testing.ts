import { operation } from "@tinkered/core";
import { z } from "zod/mini";

import { inspect } from "./inspect";

/** After a needs answer, check the form on the named view. */
export const checkCorrection = operation({
  label: "worklist.checkCorrection",
  input: z.object({
    view: z.enum(["worklist", "intake", "inbox"]),
    form: z.enum(["create", "row"]),
  }),
  depends: { inspect },
  run: ({ inspect }, { input }) => {
    const page = inspect.run({ input: input.view });
    if (page.kind !== "ready") return { kind: page.kind };

    const form = input.form === "create" ? page.intake : page.rowForm;
    if (!form) return { kind: "hidden" as const };
    if (form.state !== "needs") return { kind: "noCorrection" as const };
    const fields = form.fields.filter((field) => field.invalid);
    const [only] = fields;
    if (!only || fields.length !== 1) return { kind: "missing" as const };
    return { kind: "fieldShown" as const, field: only.key };
  },
});
