import {
  capsule,
  data,
  isError,
  keyedData,
  keyedResource,
  operation,
  tag,
  type Operation,
} from "@tinkered/core";
import { z } from "zod/mini";

import { values, type Ui } from "./contract";
import { intake, locked } from "./form";

/**
 * The worklist's own words for one form on the page: a list's create draft, or one action of
 * one row. `state` follows the submit chart (docs/states/ui-submit): idle, pending, then one
 * answer.
 */
export declare namespace Worklist {
  type State = "idle" | "pending" | "done" | "needs" | "refused" | "stale" | "unknown";
  /**
   * Names one form. A create names its parent list (`""` for the root) and the reserved action
   * `create`; a row action names the row's stable id and its action key.
   */
  type Target = { id: string; action: string };
  type Form = {
    id: string;
    action: string;
    /** The action's label when the form opened, shown when the row no longer offers it. */
    label: string;
    version: number;
    values: Ui.Values;
    /**
     * Create: the fields of the last preview that matched the draft. A row action: its fields
     * when the form opened, drawn when the row no longer offers the action.
     */
    fields?: Ui.Field[];
    /** The scope's edit count at the last edit, so a preview for an older draft is dropped. */
    seq: number;
    state: State;
    /**
     * The exact request out, kept while pending or unknown: a retry sends it again (ADR 0210,
     * decision 3). An app reads it to show a pending change early.
     */
    command?: Ui.Command;
    message: string;
    /** The control a `needs` answer names. */
    field: string;
    /** Grows on each `needs` answer, so the view focuses the named control once. */
    focus: number;
  };
}

const target = z.object({ id: z.string(), action: z.string() });

const readSlot = tag<Operation.Handle<Promise<Ui.Screen>, null>>({ label: "worklist.read" });

const previewSlot = tag<Operation.Handle<Promise<Ui.Field[]>, { id: string; values: Ui.Values }>>({
  label: "worklist.preview",
});

const submitSlot = tag<Operation.Handle<Promise<Ui.Outcome>, Ui.Command>>({
  label: "worklist.submit",
});

const screen = data<Ui.Screen | null>({ label: "worklist.screen", initial: null });
const readFailed = data({ label: "worklist.readFailed", initial: false });
/** Counts reads, so a reply to an older read never overwrites a newer list. */
const reads = data({ label: "worklist.reads", initial: 0 });
/** The number of the newest read that settled: an answer waits for it to reach `reads`. */
const landed = data({ label: "worklist.landed", initial: 0 });

const forms = keyedData<Worklist.Form, Worklist.Target>({
  label: "worklist.forms",
  key: (form) => ({ id: form.id, action: form.action }),
});

/**
 * Counts edits across every form, so a stamp never repeats: a preview out when a draft is
 * discarded cannot land on the draft made after it.
 */
const edits = data({ label: "worklist.edits", initial: 0 });

const selected = data<Worklist.Target>({
  label: "worklist.selected",
  initial: { id: "", action: "" },
});

const query = data({ label: "worklist.query", initial: "" });

/**
 * A read fault keeps the last screen and every draft: the page stays usable while offline.
 * Only the newest read lands; an older reply answers `late`. Nothing is written after the
 * scope closes.
 */
const refresh = operation({
  label: "worklist.refresh",
  depends: {
    read: readSlot,
    screen: screen.controller,
    readFailed: readFailed.controller,
    reads: reads.controller,
    landed: landed.controller,
  },
  run: async ({ read, screen, readFailed, reads, landed }, { signal }) => {
    const mine = reads.get() + 1;
    reads.set(mine);

    let next: Ui.Screen;
    try {
      next = await read.run({ input: null });
    } catch {
      if (signal.aborted) return { kind: "closed" as const };
      if (reads.get() !== mine) return { kind: "late" as const };
      readFailed.set(true);
      landed.set(mine);
      return { kind: "failed" as const };
    }

    if (signal.aborted) return { kind: "closed" as const };
    if (reads.get() !== mine) return { kind: "late" as const };
    screen.set(next);
    readFailed.set(false);
    landed.set(mine);
    return { kind: "fresh" as const };
  },
});

/**
 * Waits until the newest read started so far has settled, fresh or failed. It starts no read:
 * an answer that refreshed waits here when its own read came back `late`.
 */
const settled = operation({
  label: "worklist.settled",
  depends: { reads, landed: landed.controller },
  run: ({ reads, landed }, { signal }) => {
    if (landed.get() >= reads || signal.aborted) return Promise.resolve();

    return new Promise<void>((resolve) => {
      const stop = landed.watch((next) => {
        if (next < reads) return;
        stop();
        resolve();
      });
      signal.addEventListener("abort", () => {
        stop();
        resolve();
      });
    });
  },
});

/** Takes the next edit stamp: every new draft and every edit gets one no form had before. */
const stamp = operation({
  label: "worklist.stamp",
  depends: { edits: edits.controller },
  run: ({ edits }) => {
    const seq = edits.get() + 1;
    edits.set(seq);
    return seq;
  },
});

/**
 * A target's key alone. A caller may pass a whole form as a target: Core skips the input parse
 * of a typed call, so its other fields would name no member.
 */
const key = operation({
  label: "worklist.key",
  run: (_, { input }: Operation.Ctx<Worklist.Target>) => ({ id: input.id, action: input.action }),
});

/** Whether a form has a request out or unknown: nothing may replace, edit or drop it then. */
const held = operation({
  label: "worklist.held",
  run: (_, { input }: Operation.Ctx<Worklist.Form | undefined>) =>
    input?.state === "pending" || input?.state === "unknown",
});

/** A new, empty form for a target, with a fresh stamp. */
const blank = operation({
  label: "worklist.blank",
  depends: { stamp },
  run: ({ stamp }, { input }: Operation.Ctx<Worklist.Target>): Worklist.Form => ({
    ...intake,
    id: input.id,
    action: input.action,
    seq: stamp.run(),
  }),
});

/** The form of a target. A create needs no open: it starts blank. A row action needs one. */
const current = operation({
  label: "worklist.current",
  depends: { forms: forms.controller, blank, key },
  run: ({ forms, blank, key }, { input }: Operation.Ctx<Worklist.Target>) => {
    const target = key.run({ input });
    return (
      forms.of(target).get() ??
      (target.action === "create" ? blank.run({ input: target }) : undefined)
    );
  },
});

/** Whether the screen offers a target now. A create is always offered. */
const offered = operation({
  label: "worklist.offered",
  depends: { screen },
  run: ({ screen }, { input }: Operation.Ctx<Worklist.Target>) =>
    input.action === "create" ||
    !!screen?.rows
      .find((one) => one.id === input.id)
      ?.actions.some((one) => one.key === input.action),
});

const search = operation({
  label: "worklist.search",
  input: z.string(),
  depends: { query: query.controller },
  run: ({ query }, { input }) => query.set(input),
});

/** Puts a row action's form at the row's version now, with the action's label and fields. */
const place = operation({
  label: "worklist.place",
  depends: { forms: forms.controller, screen },
  run: ({ forms, screen }, { input }: Operation.Ctx<Worklist.Form>) => {
    const row = screen?.rows.find((one) => one.id === input.id);
    const action = row?.actions.find((one) => one.key === input.action);
    if (!row || !action) return { kind: "withdrawn" as const };

    forms.set({ ...input, label: action.label, fields: action.fields, version: row.version });
    return { kind: "opened" as const };
  },
});

/**
 * Opens a form. A row action opens at the row's version now; a create opens its list's draft.
 * Opening a form again keeps its draft and moves it to that version: the one explicit rebase.
 * `values` seed only a new or done form. A pending or unknown form is never replaced: its
 * request is still out. A row action the screen no longer offers opens nothing.
 */
const open = operation({
  label: "worklist.open",
  input: z.object({ target, values }),
  depends: { forms: forms.controller, held, blank, place, key },
  run: ({ forms, held, blank, place, key }, { input }) => {
    const target = key.run({ input: input.target });
    const now = forms.of(target).get();
    if (held.run({ input: now })) return { kind: "locked" as const };

    const base =
      now && now.state !== "done" ? now : { ...blank.run({ input: target }), values: input.values };
    const form = { ...base, state: "idle" as const, message: "", field: "" };
    if (target.action !== "create") return place.run({ input: form });

    forms.set(form);
    return { kind: "opened" as const };
  },
});

/**
 * Selects a row and its action. A form never opened, or done, opens with no seed. A draft that
 * is not done stays as it is, with its version, values and answer: only `open` rebases it.
 */
const pick = operation({
  label: "worklist.pick",
  input: target,
  depends: { selected: selected.controller, forms: forms.controller, open, key },
  run: ({ selected, forms, open, key }, { input }) => {
    const target = key.run({ input });
    selected.set(target);
    if (target.action === "") return;

    const now = forms.of(target).get();
    if (!now || now.state === "done") open.run({ input: { target, values: {} } });
  },
});

/** Asks the server for the create fields of this draft. A preview is advice: a fault is ignored. */
const check = operation({
  label: "worklist.check",
  input: z.object({ target, seq: z.number(), values }),
  depends: { preview: previewSlot, forms: forms.controller, key },
  run: async ({ preview, forms, key }, { input, signal }) => {
    const target = key.run({ input: input.target });
    let fields: Ui.Field[];
    try {
      fields = await preview.run({ input: { id: target.id, values: input.values } });
    } catch {
      if (signal.aborted) return { kind: "closed" as const };
      return { kind: "skipped" as const };
    }

    if (signal.aborted) return { kind: "closed" as const };
    const now = forms.of(target).get();
    if (!now || now.seq !== input.seq) return { kind: "late" as const };
    forms.set({ ...now, fields });
    return { kind: "previewed" as const };
  },
});

/**
 * Writes one value of a draft. The write lands before the first await, so a controlled input
 * keeps its caret. A create needs no open: the first edit starts its draft. A pending or
 * unknown form refuses edits: the draft must match the request.
 */
const edit = operation({
  label: "worklist.edit",
  input: z.object({ target, key: z.string(), value: z.string() }),
  depends: { forms: forms.controller, current, held, stamp, check, key },
  run: async ({ forms, current, held, stamp, check, key }, { input }) => {
    const target = key.run({ input: input.target });
    const now = current.run({ input: target });
    if (!now || held.run({ input: now })) return { kind: "blocked" as const };

    const seq = stamp.run();
    const draft = { ...now.values, [input.key]: input.value };
    forms.set({ ...now, values: draft, seq, state: "idle", message: "" });
    if (target.action !== "create") return { kind: "edited" as const };

    await check.run({ input: { target, seq, values: draft } });
    return { kind: "edited" as const };
  },
});

/** Drops a draft the person gave up. A form with a request out or unknown is kept. */
const discard = operation({
  label: "worklist.discard",
  input: target,
  depends: { forms: forms.controller, held, key },
  run: ({ forms, held, key }, { input }) => {
    const target = key.run({ input });
    const now = forms.of(target).get();
    if (held.run({ input: now })) return { kind: "locked" as const };

    if (now) forms.delete(target);
    return { kind: "discarded" as const };
  },
});

/** The messages of the server faults that prove nothing landed. */
const known: Record<string, string> = {
  refused: "The server refused this. Your draft is kept.",
  invalid: "The server could not accept these values.",
  missing: "The server does not offer this now.",
};

/** Reads a fault shaped as Core's rpc makes it: who spoke, its kind, and whether it left. */
const fault = operation({
  label: "worklist.fault",
  run: (_, { input }: Operation.Ctx<Error & { fault: unknown; from: unknown }>) => {
    const sent = "sent" in input ? input.sent : true;
    if (input.from === "local" && sent === false) {
      return { kind: "kept" as const, message: "Not sent. Try again." };
    }
    if (input.from !== "server") return { kind: "unknown" as const };

    const message = typeof input.fault === "string" ? known[input.fault] : undefined;
    if (message) return { kind: "kept" as const, message };
    return { kind: "unknown" as const };
  },
});

/**
 * Reads a failed submit. Only a fault that proves the server kept nothing frees the draft:
 * Core's refused, invalid or missing from the server, a local fault with `sent: false`, or
 * a bad input this side never sent. Any other throw may have landed: unknown. That holds
 * for a server's `failed`, which can come after a commit; an app that knows it rolled back
 * answers a `refused` outcome instead.
 */
const triage = operation({
  label: "worklist.triage",
  depends: { fault },
  run: ({ fault }, { input }: { input: unknown }) => {
    if (isError(input, "DataValidationFailed")) {
      return { kind: "kept" as const, message: "This form could not be sent. Check the values." };
    }
    if (!(input instanceof Error) || !("fault" in input) || !("from" in input)) {
      return { kind: "unknown" as const };
    }

    return fault.run({ input });
  },
});

/** One request out: the pending form, its exact command, and whether it is the first send. */
type Delivery = { form: Worklist.Form; command: Ui.Command; first: boolean };

/** The form a request belongs to, as it is now. */
const latest = operation({
  label: "worklist.latest",
  depends: { forms: forms.controller },
  run: ({ forms }, { input }: Operation.Ctx<Delivery>) =>
    forms.of({ id: input.command.id, action: input.command.action }).get() ?? input.form,
});

/**
 * A submit that threw. On a first send, a fault that proves nothing landed answers `kept`;
 * any other throw answers `unknown` and keeps the command for an explicit retry. On a retry,
 * every throw answers `unknown`: a fault of the retry says nothing of the first, lost reply.
 */
const failed = operation({
  label: "worklist.failed",
  depends: { forms: forms.controller, latest, triage },
  run: ({ forms, latest, triage }, { input }: Operation.Ctx<Delivery & { error: unknown }>) => {
    const read = triage.run({ input: input.error });
    const after = latest.run({ input });
    if (!input.first || read.kind === "unknown") {
      forms.set({ ...after, state: "unknown", message: "" });
      return { kind: "unknown" as const };
    }

    forms.set({ ...after, command: undefined, state: "refused", message: read.message });
    return { kind: "kept" as const };
  },
});

/** A `needs` answer. A `needs` for a create field the form does not draw asks the preview again. */
const needs = operation({
  label: "worklist.needs",
  depends: { forms: forms.controller, screen: screen.controller, latest, check },
  run: async (
    { forms, screen, latest, check },
    { input }: Operation.Ctx<Delivery & { outcome: { field: string; message: string } }>,
  ) => {
    const sent = latest.run({ input });
    const { field, message } = input.outcome;
    forms.set({
      ...sent,
      command: undefined,
      state: "needs",
      message,
      field,
      focus: sent.focus + 1,
    });

    const drawn = (sent.fields ?? screen.get()?.fields ?? []).some((one) => one.key === field);
    if (input.command.action === "create" && !drawn) {
      const target = { id: sent.id, action: sent.action };
      await check.run({ input: { target, seq: sent.seq, values: sent.values } });
    }
    return { kind: "needs" as const };
  },
});

/**
 * A done answer. The form holds no draft now, so a row form moves to the row's version in the
 * newest list, when the row still offers the action: the next send is not of an old version.
 */
const finish = operation({
  label: "worklist.finish",
  depends: { forms: forms.controller, screen: screen.controller, stamp },
  run: ({ forms, screen, stamp }, { input }: Operation.Ctx<Worklist.Form>) => {
    const done = { ...input, values: {}, seq: stamp.run(), state: "done" as const };
    const row = screen.get()?.rows.find((one) => one.id === input.id);
    const action = row?.actions.find((one) => one.key === input.action);

    if (input.action === "create") forms.set({ ...done, fields: undefined });
    else if (row && action) forms.set({ ...done, fields: action.fields, version: row.version });
    else forms.set(done);
    return { kind: "done" as const };
  },
});

/**
 * A done, refused or stale answer. It refreshes the screen first, and waits for the newest read
 * to settle, so the form stays pending until the newest list lands with the answer.
 */
const settle = operation({
  label: "worklist.settle",
  depends: { forms: forms.controller, refresh, settled, latest, finish },
  run: async (
    { forms, refresh, settled, latest, finish },
    {
      input,
      signal,
    }: Operation.Ctx<
      Delivery & { outcome: { kind: "done" | "refused" | "stale"; message: string } }
    >,
  ) => {
    await refresh.run();
    await settled.run();
    if (signal.aborted) return { kind: "closed" as const };

    const kind = input.outcome.kind;
    const sent = { ...latest.run({ input }), command: undefined, message: input.outcome.message };
    if (kind === "done") return finish.run({ input: sent });

    forms.set({ ...sent, state: kind });
    return { kind };
  },
});

/**
 * Waits for the answer to one request that `send` or `retry` marked pending. Only a business
 * outcome ends an unknown request. No answer but done moves the form's version.
 */
const deliver = operation({
  label: "worklist.deliver",
  depends: { submit: submitSlot, failed, needs, settle },
  run: async ({ submit, failed, needs, settle }, { input, signal }: Operation.Ctx<Delivery>) => {
    let outcome: Ui.Outcome;
    try {
      outcome = await submit.run({ input: input.command });
    } catch (error) {
      if (signal.aborted) return { kind: "closed" as const };
      return failed.run({ input: { ...input, error } });
    }

    if (signal.aborted) return { kind: "closed" as const };
    if (outcome.kind === "needs") return await needs.run({ input: { ...input, outcome } });
    return await settle.run({ input: { ...input, outcome } });
  },
});

/**
 * Sends one form. One call at a time per form: a press while pending answers
 * `alreadyPending`. A form
 * whose request is unknown answers `locked`: only `retry` sends it again. A row action
 * answers `locked` while another action of the same row has a request out or unknown. A row
 * action the screen no longer offers answers `withdrawn` and sends nothing. A create needs no
 * open, and its command names the parent list as `id`.
 */
const send = operation({
  label: "worklist.send",
  input: target,
  depends: { forms: forms.controller, current, locked, offered, deliver, key },
  run: async ({ forms, current, locked, offered, deliver, key }, { input, random }) => {
    const target = key.run({ input });
    const now = current.run({ input: target });
    if (!now) return { kind: "unopened" as const };
    if (now.state === "pending") return { kind: "alreadyPending" as const };

    const row = forms.where({ id: target.id }).get();
    if (now.state === "unknown" || locked.run({ input: { forms: row, target } })) {
      return { kind: "locked" as const };
    }
    if (!offered.run({ input: target })) return { kind: "withdrawn" as const };

    const { action, id, version, values } = now;
    const command = { requestId: random.uuid(), action, id, version, values };
    const form = { ...now, command, state: "pending" as const, message: "", field: "" };
    forms.set(form);
    return await deliver.run({ input: { form, command, first: true } });
  },
});

/**
 * Sends an unknown request again: the same command, even when its row or action is gone. A
 * form with no unknown request sends nothing: `alreadyPending` while pending, else `nothing`.
 */
const retry = operation({
  label: "worklist.retry",
  input: target,
  depends: { forms: forms.controller, deliver, key },
  run: async ({ forms, deliver, key }, { input }) => {
    const now = forms.of(key.run({ input })).get();
    if (now?.state === "pending") return { kind: "alreadyPending" as const };
    if (now?.state !== "unknown" || !now.command) return { kind: "nothing" as const };

    const form = { ...now, state: "pending" as const, message: "" };
    forms.set(form);
    return await deliver.run({ input: { form, command: now.command, first: false } });
  },
});

/**
 * A worklist: create drafts and one list of rows with search, selection and row actions.
 * The app fills three rpc ops. The server owns every rule; the worklist shows what it sends.
 */
export const worklist = capsule({
  label: "worklist",
  config: {
    read: readSlot.required,
    preview: previewSlot.required,
    submit: submitSlot.required,
  },
  exports: {
    screen,
    readFailed,
    forms,
    selected,
    query,
    refresh,
    search,
    pick,
    open,
    edit,
    discard,
    send,
    retry,
  },
});

/**
 * The list and forms shared by the views and the agent in this scope. A view reads it from
 * this entry, so a second view draws from the same public reads (K4).
 */
export const parts = keyedResource({
  label: "worklist.parts",
  config: {},
  depends: {
    screen: worklist.screen,
    query: worklist.query,
    selected: worklist.selected,
    forms: worklist.forms,
    locked,
  },
  factory: (read) => {
    const screen = read.screen.get();
    const selected = read.selected.get();
    const forms = read.forms.get();
    const word = read.query.get().trim().toLowerCase();
    const rows = (screen?.rows ?? []).filter((row) =>
      [row.title, row.detail, row.status].join(" ").toLowerCase().includes(word),
    );

    const row = rows.find((one) => one.id === selected.id);
    const selectedRow = screen?.rows.find((one) => one.id === selected.id);
    const picked = forms.find(
      (one) => one.id === selectedRow?.id && one.action === selected.action,
    );
    const held = !!picked && read.locked.run({ input: { forms, target: picked } });

    const draft = screen?.submit
      ? (forms.find((one) => one.id === intake.id && one.action === intake.action) ?? intake)
      : undefined;
    const pending = forms.filter((one) => one.state !== "idle" && one.state !== "done");
    const offscreen = {
      worklist: pending.filter((one) => one !== draft && one !== picked),
      intake: pending.filter((one) => one !== draft),
      inbox: pending.filter((one) => one !== picked),
    };
    return { word, rows, row, selectedRow, picked, locked: held, draft, offscreen };
  },
});
