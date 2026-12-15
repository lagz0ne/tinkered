import { z } from "zod/mini";

export const field = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["text", "number", "select"]),
  required: z.boolean(),
  options: z.optional(z.array(z.string())),
});

/** A row action's key: never empty, and never `create`, which names a list's create form. */
export const action = z.object({
  key: z.string().check(
    z.minLength(1),
    z.refine((key) => key !== "create"),
  ),
  label: z.string(),
  fields: z.array(field),
});

export const item = z.object({
  id: z.string(),
  version: z.number(),
  title: z.string(),
  detail: z.string(),
  status: z.string(),
  actions: z.array(action),
});

export const screen = z.object({
  title: z.string(),
  caption: z.string(),
  formTitle: z.string(),
  submit: z.string(),
  listTitle: z.string(),
  fields: z.array(field),
  rows: z.array(item),
});

export const outcome = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("done"), message: z.string() }),
  z.object({ kind: z.literal("needs"), field: z.string(), message: z.string() }),
  z.object({ kind: z.literal("refused"), message: z.string() }),
  z.object({ kind: z.literal("stale"), message: z.string() }),
]);

export const values = z.record(z.string(), z.string());

export const command = z.object({
  requestId: z.string(),
  action: z.string(),
  id: z.string(),
  version: z.number(),
  values,
});

/** What a preview asks: the parent list's id (`""` for the root) and the create draft. */
export const previewInput = z.object({ id: z.string(), values });

export declare namespace Ui {
  type Field = z.infer<typeof field>;
  type Action = z.infer<typeof action>;
  type Row = z.infer<typeof item>;
  type Screen = z.infer<typeof screen>;
  type Outcome = z.infer<typeof outcome>;
  type Command = z.infer<typeof command>;
  type Values = z.infer<typeof values>;
}
