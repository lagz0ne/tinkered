import { createScope, operation, tag } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { worklist } from "@/index";
import { inspect } from "@/inspect";
import { checkCorrection } from "@/testing";

type Server = {
  screen: Ui.Screen;
  read?: Promise<Ui.Screen>;
  answer: () => Promise<Ui.Outcome>;
};

const server = tag<Server>({ label: "test.server" });

const read = operation({
  label: "test.read",
  input: z.null(),
  depends: { server },
  run: ({ server }) => server.read ?? Promise.resolve(structuredClone(server.screen)),
});

const preview = operation({
  label: "test.preview",
  input: previewInput,
  run: () => Promise.reject(new Error("down")),
});

const submit = operation({
  label: "test.submit",
  input: command,
  depends: { server },
  run: ({ server }) => server.answer(),
});

const title: Ui.Field = { key: "title", label: "Title", type: "text", required: true };
const reason: Ui.Field = { key: "reason", label: "Reason", type: "text", required: false };
const close: Ui.Action = { key: "close", label: "Close", fields: [reason] };
const note: Ui.Action = { key: "note", label: "Note", fields: [reason] };

const screen: Ui.Screen = {
  title: "Desk",
  caption: "",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [title],
  rows: [
    { id: "r1", version: 1, title: "One", detail: "", status: "open", actions: [close, note] },
  ],
};

const root = { id: "", action: "create" };
const r1 = { id: "r1", action: "close" };

/** A worklist on a fake server, with no read made yet. */
async function open(answer: () => Promise<Ui.Outcome>) {
  const fake: Server = { screen, answer };
  const team = worklist({ read, preview, submit });
  const scope = await createScope({ capsules: [team], tags: [server(fake)] }).ready;
  return { fake, team, scope };
}

test("inspect reads loading before the first read and unavailable after it failed", async () => {
  const { fake, team, scope } = await open(async () => ({ kind: "done", message: "" }));

  const before = scope.run(inspect, { input: "worklist" });
  const correction = scope.run(checkCorrection, { input: { view: "intake", form: "create" } });
  fake.read = Promise.reject(new Error("offline"));
  await scope.run(team.refresh);
  const after = scope.run(inspect, { input: "inbox" });

  expect([before, correction, after]).toEqual([
    { kind: "loading" },
    { kind: "loading" },
    { kind: "unavailable" },
  ]);
  await scope.close();
});

test("each view reads only its own forms, and the others as status lines", async () => {
  const { team, scope } = await open(async () => ({
    kind: "needs",
    field: "title",
    message: "Name it",
  }));
  await scope.run(team.refresh);
  await scope.run(team.send, { input: root });
  scope.run(team.pick, { input: r1 });

  const intake = scope.run(inspect, { input: "intake" });
  const inbox = scope.run(inspect, { input: "inbox" });
  const both = scope.run(inspect, { input: "worklist" });

  expect(intake).toEqual({
    kind: "ready",
    refreshFailed: false,
    view: "intake",
    intake: {
      name: "New",
      state: "needs",
      fields: [{ key: "title", label: "Title", required: true, invalid: true }],
      submit: { label: "Send", disabled: false },
    },
    rowForm: null,
    list: null,
    offscreen: [],
  });
  expect(inbox).toMatchObject({
    intake: null,
    rowForm: {
      name: "Close",
      state: "idle",
      fields: [{ key: "reason", label: "Reason", required: false, invalid: false }],
      submit: { label: "Close", disabled: false },
    },
    list: {
      name: "Open",
      count: 1,
      expanded: true,
      actions: [
        { key: "close", label: "Close" },
        { key: "note", label: "Note" },
      ],
    },
    offscreen: [{ state: "needs", retry: false }],
  });
  expect(both).toMatchObject({ offscreen: [] });
  await scope.close();
});

test("a row form reads Retry when unknown, and waits while another action of its row is out", async () => {
  const { team, scope } = await open(() => Promise.reject(new Error("link")));
  await scope.run(team.refresh);
  scope.run(team.pick, { input: { id: "r1", action: "note" } });
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });

  const unknown = scope.run(inspect, { input: "inbox" });
  scope.run(team.pick, { input: { id: "r1", action: "note" } });
  const waiting = scope.run(inspect, { input: "inbox" });

  expect(unknown).toMatchObject({
    rowForm: { state: "unknown", submit: { label: "Retry", disabled: false } },
  });
  expect(waiting).toMatchObject({
    rowForm: { state: "idle", submit: { label: "Note", disabled: true } },
    offscreen: [{ state: "unknown", retry: true }],
  });
  await scope.close();
});

test("a row form whose action left the screen is disabled and keeps its own fields", async () => {
  const { fake, team, scope } = await open(async () => ({ kind: "done", message: "" }));
  await scope.run(team.refresh);
  scope.run(team.pick, { input: r1 });
  fake.screen = { ...screen, rows: screen.rows.map((one) => ({ ...one, actions: [] })) };
  await scope.run(team.refresh);

  const page = scope.run(inspect, { input: "worklist" });

  expect(page).toMatchObject({
    rowForm: {
      name: "Close",
      fields: [{ key: "reason" }],
      submit: { label: "Close", disabled: true },
    },
    list: { expanded: true, actions: [] },
  });
  await scope.close();
});

test("checkCorrection names the one control a needs answer marks, or why it cannot", async () => {
  const { fake, team, scope } = await open(async () => ({
    kind: "needs",
    field: "title",
    message: "Name it",
  }));
  await scope.run(team.refresh);
  await scope.run(team.send, { input: root });
  scope.run(team.pick, { input: r1 });
  const idle = scope.run(checkCorrection, { input: { view: "worklist", form: "row" } });
  fake.answer = async () => ({ kind: "needs", field: "other", message: "Say more" });
  await scope.run(team.send, { input: r1 });

  const outcomes = [
    scope.run(checkCorrection, { input: { view: "intake", form: "create" } }),
    scope.run(checkCorrection, { input: { view: "inbox", form: "create" } }),
    idle,
    scope.run(checkCorrection, { input: { view: "inbox", form: "row" } }),
  ];

  expect(outcomes).toEqual([
    { kind: "fieldShown", field: "title" },
    { kind: "hidden" },
    { kind: "noCorrection" },
    { kind: "missing" },
  ]);
  await scope.close();
});
