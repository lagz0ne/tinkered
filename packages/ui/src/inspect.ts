import { operation, type Operation } from "@tinkered/core";
import { z } from "zod/mini";

import type { Ui } from "./contract";
import { parts, worklist, type Worklist } from "./index";

/**
 * One form's controls: no values, only which one a `needs` answer names. With no `fields`, the
 * form's own record draws them.
 */
const controls = operation({
  label: "worklist.controls",
  run: (_, { input }: Operation.Ctx<{ form: Worklist.Form; fields?: Ui.Field[] }>) =>
    (input.fields ?? input.form.fields ?? []).map((field) => ({
      key: field.key,
      label: field.label,
      required: field.required,
      invalid: input.form.state === "needs" && input.form.field === field.key,
    })),
});

/**
 * Whether a row form draws "Keep my draft on the new version": a stale form its row still
 * offers, inside a status line with words in it.
 */
const rebase = operation({
  label: "worklist.rebase",
  run: (_, { input }: Operation.Ctx<{ form: Worklist.Form; offered: boolean; locked: boolean }>) =>
    input.form.state === "stale" && input.offered && (input.form.message !== "" || input.locked),
});

/** The picked row form. Its action may be gone: it draws from its own record, as the view does. */
const rowControls = operation({
  label: "worklist.rowControls",
  depends: { controls, rebase },
  run: (
    { controls, rebase },
    { input }: Operation.Ctx<{ picked: Worklist.Form; row?: Ui.Row; locked: boolean }>,
  ) => {
    const { picked, locked } = input;
    const action = input.row?.actions.find((one) => one.key === picked.action);
    const unknown = picked.state === "unknown";
    return {
      name: picked.label,
      state: picked.state,
      fields: controls.run({ input: { form: picked, fields: action?.fields } }),
      rebase: rebase.run({ input: { form: picked, offered: !!action, locked } }),
      submit: {
        label: unknown ? "Retry" : picked.label,
        disabled: picked.state === "pending" || (!unknown && (!action || locked)),
      },
    };
  },
});

/** The root create form. */
const intakeControls = operation({
  label: "worklist.intakeControls",
  depends: { controls },
  run: ({ controls }, { input }: Operation.Ctx<{ draft: Worklist.Form; screen: Ui.Screen }>) => {
    const { draft, screen } = input;
    return {
      name: screen.formTitle,
      state: draft.state,
      fields: controls.run({ input: { form: draft, fields: draft.fields ?? screen.fields } }),
      submit: {
        label: draft.state === "unknown" ? "Retry" : screen.submit,
        disabled: draft.state === "pending",
      },
    };
  },
});

/**
 * One status line of a form the view does not draw. `retry`: it draws Retry. `open`: it draws
 * Open, on a needs, refused or stale row action that the row on the screen still offers.
 */
const lineControls = operation({
  label: "worklist.lineControls",
  run: (_, { input }: Operation.Ctx<{ form: Worklist.Form; screen: Ui.Screen }>) => {
    const { form, screen } = input;
    const row = screen.rows.find((one) => one.id === form.id);
    const answered = form.state !== "pending" && form.state !== "unknown";
    return {
      state: form.state,
      retry: form.state === "unknown",
      open:
        answered &&
        form.action !== "create" &&
        !!row?.actions.some((one) => one.key === form.action),
    };
  },
});

/** The list: its name, its rows, and the open row's actions. */
const listControls = operation({
  label: "worklist.listControls",
  run: (_, { input }: Operation.Ctx<{ screen: Ui.Screen; rows: Ui.Row[]; row?: Ui.Row }>) => ({
    name: input.screen.listTitle,
    count: input.rows.length,
    expanded: !!input.row,
    actions: input.row?.actions.map((a) => ({ key: a.key, label: a.label })) ?? [],
  }),
});

/** Read the controls of one named view. No values, row titles, server messages or ids. */
export const inspect = operation({
  label: "worklist.inspect",
  input: z.enum(["worklist", "intake", "inbox"]),
  depends: {
    screen: worklist.screen,
    parts,
    failed: worklist.readFailed,
    rowControls,
    intakeControls,
    listControls,
    lineControls,
  },
  run: (
    { screen: seen, parts, failed: lost, rowControls, intakeControls, listControls, lineControls },
    { input },
  ) => {
    const screen = seen.get();
    const failed = lost.get();
    if (!screen) return { kind: failed ? ("unavailable" as const) : ("loading" as const) };

    const { draft, rows, row, selectedRow, picked, locked, offscreen } = parts.get();
    const rowForm =
      input !== "intake" && picked
        ? rowControls.run({ input: { picked, row: selectedRow, locked } })
        : null;
    const intake =
      input !== "inbox" && draft ? intakeControls.run({ input: { draft, screen } }) : null;

    return {
      kind: "ready" as const,
      refreshFailed: failed,
      intake,
      view: input,
      rowForm,
      offscreen: offscreen[input].map((form) => lineControls.run({ input: { form, screen } })),
      list: input === "intake" ? null : listControls.run({ input: { screen, rows, row } }),
    };
  },
});
