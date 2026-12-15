import { createScope, operation, tag } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { worklist } from "@/index";
import { inspect } from "@/inspect";

type Server = {
  screen: Ui.Screen;
  answer: (sent: Ui.Command) => Promise<Ui.Outcome>;
};

const server = tag<Server>({ label: "recovery.server" });

const read = operation({
  label: "recovery.read",
  input: z.null(),
  depends: { server },
  run: ({ server }) => Promise.resolve(structuredClone(server.screen)),
});

const preview = operation({
  label: "recovery.preview",
  input: previewInput,
  run: () => Promise.resolve([]),
});

const submit = operation({
  label: "recovery.submit",
  input: command,
  depends: { server },
  run: ({ server }, { input }) => server.answer(input),
});

const reason: Ui.Field = { key: "reason", label: "Reason", type: "text", required: true };
const close: Ui.Action = { key: "close", label: "Close", fields: [reason] };
const note: Ui.Action = { key: "note", label: "Note", fields: [] };

const pump: Ui.Row = {
  id: "r1",
  version: 1,
  title: "Pump",
  detail: "",
  status: "open",
  actions: [close],
};

const desk: Ui.Row = {
  id: "r2",
  version: 1,
  title: "Desk",
  detail: "",
  status: "open",
  actions: [close, note],
};

const screen: Ui.Screen = {
  title: "Jobs",
  caption: "",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [],
  rows: [pump, desk],
};

const root = { id: "", action: "create" };
const r1 = { id: "r1", action: "close" };
const r2 = { id: "r2", action: "close" };
const note2 = { id: "r2", action: "note" };
const stale: Ui.Outcome = { kind: "stale", message: "Changed" };
const refused: Ui.Outcome = { kind: "refused", message: "No" };
const needs: Ui.Outcome = { kind: "needs", field: "reason", message: "Say why" };

/** A worklist on a fake server, with its first read made. */
async function open(answer: Server["answer"]) {
  const fake: Server = { screen, answer };
  const team = worklist({ read, preview, submit });
  const scope = await createScope({ capsules: [team], tags: [server(fake)] }).ready;
  await scope.run(team.refresh);

  const page = (view: "worklist" | "intake" | "inbox") => scope.run(inspect, { input: view });
  return { fake, team, scope, page };
}

/** A promise the test settles by hand. */
function hold<T>() {
  const box: { open: (value: T) => void; fail: (error: unknown) => void } = {
    open: () => {},
    fail: () => {},
  };
  const promise = new Promise<T>((resolve, reject) => {
    box.open = resolve;
    box.fail = reject;
  });
  return { promise, open: box.open, fail: box.fail };
}

test("a stale form its row still offers reads a rebase, and Open on the intake", async () => {
  const { team, scope, page } = await open(async () => stale);
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });

  const both = page("worklist");
  const inbox = page("inbox");
  const intake = page("intake");

  expect(both).toMatchObject({ rowForm: { state: "stale", rebase: true }, offscreen: [] });
  expect(inbox).toMatchObject({ rowForm: { state: "stale", rebase: true }, offscreen: [] });
  expect(intake).toMatchObject({
    rowForm: null,
    offscreen: [{ state: "stale", retry: false, open: true }],
  });
  const json = JSON.stringify([both, inbox, intake]);
  for (const raw of ["r1", "r2", "Pump", "Desk", "Changed"]) expect(json).not.toContain(raw);
  await scope.close();
});

test("an idle or done row form reads no rebase", async () => {
  const { team, scope, page } = await open(async () => ({ kind: "done", message: "Saved" }));
  scope.run(team.pick, { input: r1 });
  const idle = page("worklist");
  await scope.run(team.send, { input: r1 });

  expect(idle).toMatchObject({ rowForm: { state: "idle", rebase: false } });
  expect(page("inbox")).toMatchObject({ rowForm: { state: "done", rebase: false } });
  await scope.close();
});

test("a needs or refused row form reads no rebase", async () => {
  const { fake, team, scope, page } = await open(async () => needs);
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });
  const wanted = page("worklist");
  fake.answer = async () => refused;
  await scope.run(team.send, { input: r1 });

  expect(wanted).toMatchObject({ rowForm: { state: "needs", rebase: false } });
  expect(page("inbox")).toMatchObject({ rowForm: { state: "refused", rebase: false } });
  await scope.close();
});

test("a stale form whose row no longer offers its action reads no rebase and no Open", async () => {
  const { fake, team, scope, page } = await open(async () => stale);
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });
  fake.screen = { ...screen, rows: [{ ...pump, version: 2, actions: [] }, desk] };
  await scope.run(team.refresh);

  expect(page("worklist")).toMatchObject({ rowForm: { state: "stale", rebase: false } });
  expect(page("intake")).toMatchObject({
    offscreen: [{ state: "stale", retry: false, open: false }],
  });
  await scope.close();
});

test("a stale form whose row left the screen reads one status line with no Open", async () => {
  const { fake, team, scope, page } = await open(async () => stale);
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });
  fake.screen = { ...screen, rows: [desk] };
  await scope.run(team.refresh);

  expect(page("worklist")).toMatchObject({
    rowForm: null,
    offscreen: [{ state: "stale", retry: false, open: false }],
  });
  await scope.close();
});

test("a stale answer with no message reads a rebase only while its row is locked", async () => {
  const slow = hold<Ui.Outcome>();
  const { team, scope, page } = await open((sent) =>
    sent.action === "note" ? slow.promise : Promise.resolve({ kind: "stale", message: "" }),
  );
  scope.run(team.pick, { input: r2 });
  await scope.run(team.send, { input: r2 });
  const quiet = page("inbox");
  scope.run(team.pick, { input: note2 });
  const out = scope.run(team.send, { input: note2 });
  scope.run(team.pick, { input: r2 });
  const waiting = page("inbox");
  slow.open({ kind: "done", message: "Saved" });
  await out;

  expect(quiet).toMatchObject({ rowForm: { state: "stale", rebase: false } });
  expect(waiting).toMatchObject({
    rowForm: { state: "stale", rebase: true },
    offscreen: [{ state: "pending", retry: false, open: false }],
  });
  await scope.close();
});

test("answers on another row read Open, and the selected idle form no rebase", async () => {
  const { fake, team, scope, page } = await open(async () => needs);
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });
  fake.answer = async () => stale;
  scope.run(team.pick, { input: note2 });
  await scope.run(team.send, { input: note2 });
  fake.answer = async () => refused;
  await scope.run(team.send, { input: { id: "r1", action: "create" } });
  scope.run(team.pick, { input: r2 });

  const lines = (view: "worklist" | "inbox") => {
    const read = page(view);
    return read.kind === "ready" ? read.offscreen.map((one) => [one.state, one.open]) : [];
  };

  expect(page("worklist")).toMatchObject({ rowForm: { state: "idle", rebase: false } });
  expect(lines("worklist")).toEqual([
    ["needs", true],
    ["stale", true],
    ["refused", false],
  ]);
  expect(lines("inbox")).toEqual(lines("worklist"));
  await scope.close();
});

test("a create's status line never reads Open", async () => {
  const { team, scope, page } = await open(async () => refused);
  await scope.run(team.send, { input: root });

  expect(page("inbox")).toMatchObject({
    offscreen: [{ state: "refused", retry: false, open: false }],
  });
  expect(page("worklist")).toMatchObject({ offscreen: [] });
  await scope.close();
});

test("a pending or unknown form reads neither a rebase nor Open", async () => {
  const slow = hold<Ui.Outcome>();
  const { team, scope, page } = await open(() => slow.promise);
  scope.run(team.pick, { input: r1 });
  const out = scope.run(team.send, { input: r1 });
  const selected = page("inbox");
  const intake = page("intake");
  slow.fail(new Error("link"));
  await out;

  expect(selected).toMatchObject({ rowForm: { state: "pending", rebase: false } });
  expect(intake).toMatchObject({ offscreen: [{ state: "pending", retry: false, open: false }] });
  expect(page("inbox")).toMatchObject({ rowForm: { state: "unknown", rebase: false } });
  expect(page("intake")).toMatchObject({
    offscreen: [{ state: "unknown", retry: true, open: false }],
  });
  await scope.close();
});
