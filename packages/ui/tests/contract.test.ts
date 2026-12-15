import { createScope, isError, operation } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { action, command, field, item, outcome, previewInput, screen, type Ui } from "@/contract";
import { worklist } from "@/index";
import { inspect } from "@/inspect";
import { checkCorrection } from "@/testing";

const sent: Ui.Command[] = [];

const title: Ui.Field = { key: "title", label: "Title", type: "text", required: true };
const reason: Ui.Field = { key: "reason", label: "Reason", type: "text", required: true };
const close: Ui.Action = { key: "close", label: "Close", fields: [reason] };

const desk: Ui.Screen = {
  title: "Desk",
  caption: "",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [title],
  rows: [{ id: "r1", version: 1, title: "Pump", detail: "", status: "open", actions: [close] }],
};

const read = operation({ label: "contract.read", input: z.null(), run: async () => desk });

const preview = operation({
  label: "contract.preview",
  input: previewInput,
  run: async () => [title],
});

const submit = operation({
  label: "contract.submit",
  input: command,
  run: async (_, { input }): Promise<Ui.Outcome> => {
    sent.push(input);
    return { kind: "done", message: "Saved" };
  },
});

/** A worklist with its first read made. */
async function open() {
  const team = worklist({ read, preview, submit });
  const scope = await createScope({ capsules: [team] }).ready;
  await scope.run(team.refresh);
  return { team, scope };
}

test("the contract refuses a value missing its parts", () => {
  const schemas = [field, action, item, screen, command, previewInput, outcome];

  const parsed = schemas.map((one) => one.safeParse({}).success);

  expect(parsed).toEqual(Array(7).fill(false));
});

test("the contract accepts each field type and each outcome kind", () => {
  const types = ["text", "number", "select"] as const;
  const outcomes: Ui.Outcome[] = [
    { kind: "done", message: "Saved" },
    { kind: "needs", field: "title", message: "Name it" },
    { kind: "refused", message: "No" },
    { kind: "stale", message: "Changed" },
  ];

  const fields = types.map((type) => field.parse({ ...title, type }).type);
  const kinds = outcomes.map((one) => outcome.parse(one));

  expect(fields).toEqual(types);
  expect(kinds).toEqual(outcomes);
});

test("a row action key must name an action: never empty and never create", () => {
  const keys = ["close", "", "create"];

  const parsed = keys.map((key) => action.safeParse({ ...close, key }).success);

  expect(parsed).toEqual([true, false, false]);
});

test("an agent's raw inspect and correction calls are parsed and read each named view", async () => {
  const { scope } = await open();
  const views = ["worklist", "intake", "inbox"];

  const pages = views.map((view) => scope.run(inspect, { rawInput: view }).kind);
  const checks = [
    scope.run(checkCorrection, { rawInput: { view: "worklist", form: "row" } }),
    scope.run(checkCorrection, { rawInput: { view: "intake", form: "create" } }),
    scope.run(checkCorrection, { rawInput: { view: "inbox", form: "row" } }),
  ];
  let refused: unknown;
  try {
    scope.run(inspect, { rawInput: "other" });
  } catch (error) {
    refused = error;
  }

  expect(pages).toEqual(["ready", "ready", "ready"]);
  expect(checks).toEqual([{ kind: "hidden" }, { kind: "noCorrection" }, { kind: "hidden" }]);
  if (!isError(refused, "DataValidationFailed")) throw refused;
  await scope.close();
});

test("an agent's raw open, edit, pick and send act as typed calls do", async () => {
  const { team, scope } = await open();
  const target = { id: "r1", action: "close", extra: "kept out" };
  sent.length = 0;

  scope.run(team.open, { rawInput: { target, values: { reason: "Seed" } } });
  scope.run(team.pick, { rawInput: target });
  await scope.run(team.edit, { rawInput: { target, key: "note", value: "Worn" } });
  const out = await scope.run(team.send, { rawInput: target });

  expect(scope.resolve(team.selected).get()).toEqual({ id: "r1", action: "close" });
  expect(out).toEqual({ kind: "done" });
  expect(sent.map((one) => [one.id, one.action, one.values])).toEqual([
    ["r1", "close", { reason: "Seed", note: "Worn" }],
  ]);
  await scope.close();
});
