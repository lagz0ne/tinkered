import { createScope, operation, tag } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { worklist } from "@/index";

type Server = {
  screen: Ui.Screen;
  read?: Promise<Ui.Screen>;
  fields: (values: Ui.Values) => Promise<Ui.Field[]>;
  answer: () => Promise<Ui.Outcome>;
  reads: number;
  sent: Ui.Command[];
};

const server = tag<Server>({ label: "test.server" });

const read = operation({
  label: "test.read",
  input: z.null(),
  depends: { server },
  run: ({ server }) => {
    server.reads += 1;
    return server.read ?? Promise.resolve(structuredClone(server.screen));
  },
});

const preview = operation({
  label: "test.preview",
  input: previewInput,
  depends: { server },
  run: ({ server }, { input }) => server.fields(input.values),
});

const submit = operation({
  label: "test.submit",
  input: command,
  depends: { server },
  run: ({ server }, { input }) => {
    server.sent.push(input);
    return server.answer();
  },
});

const root = { id: "", action: "create" };
const r1 = { id: "r1", action: "close" };
const title: Ui.Field = { key: "title", label: "Title", type: "text", required: true };
const count: Ui.Field = { key: "count", label: "Count", type: "number", required: false };
const reason: Ui.Field = { key: "reason", label: "Reason", type: "text", required: true };
const close: Ui.Action = { key: "close", label: "Close", fields: [reason] };

const screen: Ui.Screen = {
  title: "Desk",
  caption: "Things to do",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [title, count],
  rows: [{ id: "r1", version: 1, title: "One", detail: "First", status: "open", actions: [close] }],
};

/** A worklist on a fake server that answers `done`, with its first read made. */
async function open(change: Partial<Server> = {}) {
  const fake: Server = {
    screen,
    fields: async () => [title, count],
    answer: async () => ({ kind: "done", message: "Saved" }),
    reads: 0,
    sent: [],
    ...change,
  };

  const team = worklist({ read, preview, submit });
  const scope = await createScope({ capsules: [team], tags: [server(fake)] }).ready;
  await scope.run(team.refresh);

  const form = (target: { id: string; action: string }) =>
    scope.resolve(team.forms.of(target)).get();
  return { fake, team, scope, form };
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

test("refresh shows the server's screen, and a failed read keeps it", async () => {
  const { fake, team, scope } = await open();

  fake.read = Promise.reject(new Error("offline"));
  const out = await scope.run(team.refresh);

  expect(out).toEqual({ kind: "failed" });
  expect(scope.resolve(team.screen).get()?.rows[0]?.title).toBe("One");
  expect(scope.resolve(team.readFailed).get()).toBe(true);
  await scope.close();
});

test("a late read reply does not overwrite a newer list", async () => {
  const { fake, team, scope } = await open();
  const slow = hold<Ui.Screen>();

  fake.read = slow.promise;
  const first = scope.run(team.refresh);
  fake.read = Promise.resolve({ ...screen, rows: [] });
  const second = await scope.run(team.refresh);
  slow.open({ ...screen, title: "Old" });

  expect([await first, second]).toEqual([{ kind: "late" }, { kind: "fresh" }]);
  expect(scope.resolve(team.screen).get()?.rows).toEqual([]);
  await scope.close();
});

test("create sends strings with action create, and done clears the draft and refreshes", async () => {
  const { fake, team, scope, form } = await open();

  const typing = scope.run(team.edit, {
    input: { target: root, key: "title", value: "Desk lamp" },
  });
  const shown = form(root)?.values.title;
  await typing;
  await scope.run(team.edit, { input: { target: root, key: "count", value: "2" } });
  const out = await scope.run(team.send, { input: root });

  expect(shown).toBe("Desk lamp");
  expect(out).toEqual({ kind: "done" });
  expect(fake.sent[0]).toMatchObject({
    action: "create",
    id: "",
    version: 0,
    values: { title: "Desk lamp", count: "2" },
  });
  expect(form(root)).toMatchObject({ values: {}, state: "done", message: "Saved" });
  expect(fake.reads).toBe(2);
  await scope.close();
});

test("a second press while a send is pending answers alreadyPending and sends once", async () => {
  const slow = hold<Ui.Outcome>();
  const { fake, team, scope } = await open({ answer: () => slow.promise });

  const first = scope.run(team.send, { input: root });
  const second = await scope.run(team.send, { input: root });
  slow.open({ kind: "done", message: "Saved" });

  expect(second).toEqual({ kind: "alreadyPending" });
  expect(await first).toEqual({ kind: "done" });
  expect(fake.sent).toHaveLength(1);
  await scope.close();
});

test("an unknown outcome blocks edits until a retry sends the same request id", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => Promise.reject(new Error("link")),
  });
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });

  const lost = await scope.run(team.send, { input: root });
  const blocked = await scope.run(team.edit, {
    input: { target: root, key: "title", value: "X" },
  });
  fake.answer = async () => ({ kind: "done", message: "Saved" });
  const retried = await scope.run(team.retry, { input: root });

  expect([lost, blocked, retried]).toEqual([
    { kind: "unknown" },
    { kind: "blocked" },
    { kind: "done" },
  ]);
  expect(fake.sent.map((one) => one.requestId)).toEqual([
    fake.sent[0]?.requestId,
    fake.sent[0]?.requestId,
  ]);
  expect(fake.sent[1]?.values).toEqual({ title: "Lamp" });
  expect(form(root)?.state).toBe("done");
  await scope.close();
});

test("a stale row action keeps its draft and version until the person opens it again", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => ({ kind: "stale", message: "Changed" }),
  });
  scope.run(team.pick, { input: r1 });
  await scope.run(team.edit, { input: { target: r1, key: "reason", value: "Fixed" } });
  fake.screen = { ...screen, rows: screen.rows.map((row) => ({ ...row, version: 2 })) };

  const out = await scope.run(team.send, { input: r1 });
  const after = form(r1);
  scope.run(team.open, { input: { target: r1, values: {} } });

  expect(out).toEqual({ kind: "stale" });
  expect(fake.sent[0]).toMatchObject({ action: "close", id: "r1", version: 1 });
  expect(after).toMatchObject({ state: "stale", version: 1, values: { reason: "Fixed" } });
  expect(fake.reads).toBe(2);
  expect(form(r1)).toMatchObject({
    state: "idle",
    version: 2,
    values: { reason: "Fixed" },
  });
  await scope.close();
});

test("a refused send keeps the draft and refreshes", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => ({ kind: "refused", message: "No" }),
  });
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });

  const out = await scope.run(team.send, { input: root });

  expect(out).toEqual({ kind: "refused" });
  expect(form(root)).toMatchObject({
    state: "refused",
    message: "No",
    values: { title: "Lamp" },
  });
  expect(fake.reads).toBe(2);
  await scope.close();
});

test("needs for a field the form does not draw asks the preview again and marks the field", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => ({ kind: "needs", field: "reason", message: "Say why" }),
  });
  fake.fields = async () => [title, reason];

  const out = await scope.run(team.send, { input: root });

  expect(out).toEqual({ kind: "needs" });
  expect(form(root)).toMatchObject({
    state: "needs",
    field: "reason",
    message: "Say why",
    focus: 1,
    fields: [title, reason],
  });
  await scope.close();
});

test("a preview for an older draft is ignored", async () => {
  const slow = hold<Ui.Field[]>();
  const { fake, team, scope, form } = await open({ fields: () => slow.promise });

  const first = scope.run(team.edit, { input: { target: root, key: "title", value: "L" } });
  fake.fields = async () => [title];
  await scope.run(team.edit, { input: { target: root, key: "title", value: "La" } });
  slow.open([title, count, reason]);
  await first;

  expect(form(root)?.fields).toEqual([title]);
  await scope.close();
});

test("a draft survives a live refresh", async () => {
  const { fake, team, scope, form } = await open();
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });

  fake.screen = { ...screen, rows: [] };
  await scope.run(team.refresh);

  expect(form(root)?.values).toEqual({ title: "Lamp" });
  expect(scope.resolve(team.screen).get()?.rows).toEqual([]);
  await scope.close();
});

/** A fault shaped as Core's rpc makes it: who spoke, its kind, and whether it left. */
const fault = (from: "server" | "local", kind: string, sent?: boolean) =>
  Object.assign(new Error(kind), {
    address: "team.submit",
    fault: kind,
    from,
    sent,
    payload: null,
  });

test("a withdrawn action keeps its form and refuses a blind send or reopen", async () => {
  const { fake, team, scope, form } = await open();
  scope.run(team.pick, { input: r1 });
  await scope.run(team.edit, { input: { target: r1, key: "reason", value: "Fixed" } });
  fake.screen = {
    ...screen,
    rows: screen.rows.map((row) => ({ ...row, version: 2, actions: [] })),
  };
  await scope.run(team.refresh);

  const out = await scope.run(team.send, { input: r1 });
  scope.run(team.pick, { input: r1 });

  expect(out).toEqual({ kind: "withdrawn" });
  expect(fake.sent).toHaveLength(0);
  expect(form(r1)).toMatchObject({
    version: 1,
    label: "Close",
    fields: [reason],
    values: { reason: "Fixed" },
  });
  await scope.close();
});

test("an unknown request whose row is gone still retries with the same id", async () => {
  const { fake, team, scope } = await open({
    answer: async () => Promise.reject(fault("local", "link", true)),
  });
  scope.run(team.pick, { input: r1 });
  const lost = await scope.run(team.send, { input: r1 });
  fake.screen = { ...screen, rows: [] };
  await scope.run(team.refresh);

  fake.answer = async () => ({ kind: "done", message: "Closed" });
  const retried = await scope.run(team.retry, { input: r1 });

  expect([lost, retried]).toEqual([{ kind: "unknown" }, { kind: "done" }]);
  expect(fake.sent[1]).toMatchObject({ requestId: fake.sent[0]?.requestId, id: "r1", version: 1 });
  await scope.close();
});

test("a fault that proves nothing landed keeps the draft editable with a message", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => Promise.reject(fault("server", "refused")),
  });
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });

  const refused = await scope.run(team.send, { input: root });
  fake.answer = async () => Promise.reject(fault("local", "link", false));
  const unsent = await scope.run(team.send, { input: root });
  const typed = await scope.run(team.edit, {
    input: { target: root, key: "title", value: "Lamp 2" },
  });

  expect([refused, unsent, typed]).toEqual([
    { kind: "kept" },
    { kind: "kept" },
    { kind: "edited" },
  ]);
  expect(fake.sent[0]?.requestId).not.toBe(fake.sent[1]?.requestId);
  expect(form(root)).toMatchObject({ state: "idle", values: { title: "Lamp 2" } });
  await scope.close();
});

test("a retry keeps the unknown request id on any throw until a business outcome", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => Promise.reject(fault("server", "failed")),
  });

  const lost = await scope.run(team.send, { input: root });
  fake.answer = async () => Promise.reject(fault("server", "refused"));
  const guarded = await scope.run(team.retry, { input: root });
  fake.answer = async () => Promise.reject(fault("local", "link", false));
  const unsent = await scope.run(team.retry, { input: root });
  const blocked = await scope.run(team.edit, {
    input: { target: root, key: "title", value: "X" },
  });
  fake.answer = async () => ({ kind: "done", message: "Saved" });
  const done = await scope.run(team.retry, { input: root });

  expect([lost, guarded, unsent, blocked, done]).toEqual([
    { kind: "unknown" },
    { kind: "unknown" },
    { kind: "unknown" },
    { kind: "blocked" },
    { kind: "done" },
  ]);
  expect(fake.sent.map((one) => one.requestId)).toEqual(Array(4).fill(fake.sent[0]?.requestId));
  expect(form(root)?.state).toBe("done");
  await scope.close();
});

test("needs for a drawn field asks no preview, and a failed preview keeps the answer", async () => {
  let asked = 0;
  const { fake, team, scope, form } = await open({
    answer: async () => ({ kind: "needs", field: "title", message: "Name it" }),
    fields: async () => {
      asked += 1;
      return Promise.reject(new Error("down"));
    },
  });

  const drawn = await scope.run(team.send, { input: root });
  fake.answer = async () => ({ kind: "needs", field: "reason", message: "Say why" });
  const hidden = await scope.run(team.send, { input: root });

  expect([drawn, hidden, asked]).toEqual([{ kind: "needs" }, { kind: "needs" }, 1]);
  expect(form(root)).toMatchObject({
    state: "needs",
    field: "reason",
    message: "Say why",
    focus: 2,
  });
  expect(form(root)?.fields).toBeUndefined();
  await scope.close();
});
