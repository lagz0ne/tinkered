import { createScope, operation, tag } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { worklist } from "@/index";

type Server = {
  screen: Ui.Screen;
  read?: Promise<Ui.Screen>;
  fields: (input: { id: string; values: Ui.Values }) => Promise<Ui.Field[]>;
  answer: (sent: Ui.Command) => Promise<Ui.Outcome>;
  reads: number;
  sent: Ui.Command[];
  previews: { id: string; values: Ui.Values }[];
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
  run: ({ server }, { input }) => {
    server.previews.push(input);
    return server.fields(input);
  },
});

const submit = operation({
  label: "test.submit",
  input: command,
  depends: { server },
  run: ({ server }, { input }) => {
    server.sent.push(input);
    return server.answer(input);
  },
});

const title: Ui.Field = { key: "title", label: "Title", type: "text", required: true };
const count: Ui.Field = { key: "count", label: "Count", type: "number", required: false };
const reason: Ui.Field = { key: "reason", label: "Reason", type: "text", required: true };
const close: Ui.Action = { key: "close", label: "Close", fields: [reason] };
const note: Ui.Action = { key: "note", label: "Note", fields: [reason] };

const row = (id: string, actions: Ui.Action[]): Ui.Row => ({
  id,
  version: 1,
  title: id,
  detail: "",
  status: "open",
  actions,
});

const screen: Ui.Screen = {
  title: "Desk",
  caption: "Things to do",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [title, count],
  rows: [
    row("r1", [close, note]),
    row("r2", [close]),
    row("a/b", [{ ...note, key: "c" }]),
    row("a", [{ ...note, key: "b/c" }]),
  ],
};

const root = { id: "", action: "create" };

/** A worklist on a fake server that answers `done`, with its first read made. */
async function open(change: Partial<Server> = {}) {
  const fake: Server = {
    screen,
    fields: async () => [title, count],
    answer: async () => ({ kind: "done", message: "Saved" }),
    reads: 0,
    sent: [],
    previews: [],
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

test("a send given the whole form sends that form's draft", async () => {
  const { fake, team, scope, form } = await open();
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Monitor" } });
  const whole = form(root);
  if (!whole) return expect.unreachable("no draft");

  const out = await scope.run(team.send, { input: whole });

  expect(out).toEqual({ kind: "done" });
  expect(fake.sent.map((one) => one.values)).toEqual([{ title: "Monitor" }]);
  await scope.close();
});

test("a target with extra fields still finds its form while a request is out", async () => {
  const slow = hold<Ui.Outcome>();
  const { fake, team, scope, form } = await open({ answer: () => slow.promise });
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });
  const first = scope.run(team.send, { input: root });
  const whole = form(root);
  if (!whole) return expect.unreachable("no draft");

  const outcomes = [
    await scope.run(team.send, { input: whole }),
    await scope.run(team.retry, { input: whole }),
    await scope.run(team.edit, { input: { target: whole, key: "title", value: "X" } }),
    scope.run(team.open, { input: { target: whole, values: {} } }),
    scope.run(team.discard, { input: whole }),
  ];
  slow.open({ kind: "done", message: "Saved" });
  await first;

  expect(outcomes).toEqual([
    { kind: "alreadyPending" },
    { kind: "alreadyPending" },
    { kind: "blocked" },
    { kind: "locked" },
    { kind: "locked" },
  ]);
  expect(fake.sent).toHaveLength(1);
  await scope.close();
});

test("a target with extra fields edits, previews and picks the one form it names", async () => {
  const { team, scope, form } = await open();
  await scope.run(team.edit, { input: { target: root, key: "title", value: "L" } });
  const whole = form(root);
  if (!whole) return expect.unreachable("no draft");

  await scope.run(team.edit, { input: { target: whole, key: "count", value: "2" } });
  scope.run(team.pick, { input: { ...whole, id: "r1", action: "close" } });

  expect(form(root)).toMatchObject({ values: { title: "L", count: "2" }, fields: [title, count] });
  expect(scope.resolve(team.selected).get()).toEqual({ id: "r1", action: "close" });
  expect(scope.resolve(team.forms).get()).toHaveLength(2);
  await scope.close();
});

test("row ids and actions that share a slash keep separate drafts", async () => {
  const { team, scope, form } = await open();

  scope.run(team.open, { input: { target: { id: "a/b", action: "c" }, values: {} } });
  scope.run(team.open, { input: { target: { id: "a", action: "b/c" }, values: {} } });
  await scope.run(team.edit, {
    input: { target: { id: "a/b", action: "c" }, key: "reason", value: "one" },
  });
  await scope.run(team.edit, {
    input: { target: { id: "a", action: "b/c" }, key: "reason", value: "two" },
  });

  expect(form({ id: "a/b", action: "c" })?.values).toEqual({ reason: "one" });
  expect(form({ id: "a", action: "b/c" })?.values).toEqual({ reason: "two" });
  expect(scope.resolve(team.forms).get()).toHaveLength(2);
  await scope.close();
});

test("each list has its own create draft, sent with the parent id and previewed by it", async () => {
  const { fake, team, scope, form } = await open();
  const nested = { id: "r1", action: "create" };

  const opened = scope.run(team.open, {
    input: { target: nested, values: { title: "Sub" } },
  });
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Top" } });
  await scope.run(team.edit, { input: { target: nested, key: "count", value: "2" } });
  const out = await scope.run(team.send, { input: nested });

  expect([opened, out]).toEqual([{ kind: "opened" }, { kind: "done" }]);
  expect(fake.previews.at(-1)).toEqual({ id: "r1", values: { title: "Sub", count: "2" } });
  expect(fake.sent[0]).toMatchObject({
    action: "create",
    id: "r1",
    version: 0,
    values: { title: "Sub", count: "2" },
  });
  expect(form(root)?.values).toEqual({ title: "Top" });
  expect(form(nested)).toMatchObject({ state: "done", values: {} });
  await scope.close();
});

test("a late preview of one create draft lands only on its own form", async () => {
  const slow = hold<Ui.Field[]>();
  const { fake, team, scope, form } = await open({ fields: () => slow.promise });
  const nested = { id: "r1", action: "create" };

  const first = scope.run(team.edit, { input: { target: root, key: "title", value: "L" } });
  fake.fields = async () => [title];
  await scope.run(team.edit, { input: { target: nested, key: "title", value: "S" } });
  slow.open([title, count, reason]);
  await first;

  expect(form(root)?.fields).toEqual([title, count, reason]);
  expect(form(nested)?.fields).toEqual([title]);
  await scope.close();
});

test("a row with a request out locks its other actions, and other rows stay free", async () => {
  const slow = hold<Ui.Outcome>();
  const { fake, team, scope } = await open({ answer: () => slow.promise });
  scope.run(team.pick, { input: { id: "r1", action: "close" } });
  scope.run(team.pick, { input: { id: "r1", action: "note" } });
  scope.run(team.pick, { input: { id: "r2", action: "close" } });

  const first = scope.run(team.send, { input: { id: "r1", action: "close" } });
  const again = await scope.run(team.send, { input: { id: "r1", action: "close" } });
  const other = await scope.run(team.send, { input: { id: "r1", action: "note" } });
  fake.answer = async () => ({ kind: "done", message: "Closed" });
  const free = await scope.run(team.send, { input: { id: "r2", action: "close" } });
  slow.open({ kind: "done", message: "Closed" });

  expect([again, other, free, await first]).toEqual([
    { kind: "alreadyPending" },
    { kind: "locked" },
    { kind: "done" },
    { kind: "done" },
  ]);
  expect(fake.sent.map((one) => [one.id, one.action])).toEqual([
    ["r1", "close"],
    ["r2", "close"],
  ]);
  await scope.close();
});

test("an unknown request is never sent again by send, only by retry with the same command", async () => {
  const { fake, team, scope, form } = await open({
    answer: () => Promise.reject(new Error("link")),
  });
  const target = { id: "r1", action: "close" };
  scope.run(team.pick, { input: { id: "r1", action: "note" } });
  scope.run(team.pick, { input: target });
  await scope.run(team.edit, { input: { target, key: "reason", value: "Fixed" } });
  await scope.run(team.send, { input: target });

  const send = await scope.run(team.send, { input: target });
  const sibling = await scope.run(team.send, { input: { id: "r1", action: "note" } });
  const reopen = scope.run(team.open, { input: { target, values: { reason: "New" } } });
  fake.answer = async () => ({ kind: "done", message: "Closed" });
  const retried = await scope.run(team.retry, { input: target });

  expect([send, sibling, reopen, retried]).toEqual([
    { kind: "locked" },
    { kind: "locked" },
    { kind: "locked" },
    { kind: "done" },
  ]);
  expect(fake.sent).toHaveLength(2);
  expect(fake.sent[1]).toEqual(fake.sent[0]);
  expect(form(target)).toMatchObject({ state: "done", values: {} });
  await scope.close();
});

test("a pick of a form with an unconfirmed request keeps its draft and request", async () => {
  const { team, scope, form } = await open({
    answer: () => Promise.reject(new Error("link")),
  });
  const target = { id: "r1", action: "close" };
  scope.run(team.pick, { input: target });
  await scope.run(team.edit, { input: { target, key: "reason", value: "Fixed" } });
  await scope.run(team.send, { input: target });
  const before = form(target);

  scope.run(team.pick, { input: target });

  expect(form(target)).toBe(before);
  await scope.close();
});

test("retry sends nothing for a form with no unknown request", async () => {
  const slow = hold<Ui.Outcome>();
  const { fake, team, scope } = await open({ answer: () => slow.promise });
  const target = { id: "r1", action: "close" };
  scope.run(team.pick, { input: target });

  const idle = await scope.run(team.retry, { input: target });
  const missing = await scope.run(team.retry, { input: { id: "r2", action: "close" } });
  const first = scope.run(team.send, { input: target });
  const pending = await scope.run(team.retry, { input: target });
  slow.open({ kind: "done", message: "Closed" });
  await first;
  const done = await scope.run(team.retry, { input: target });

  expect([idle, missing, pending, done]).toEqual([
    { kind: "nothing" },
    { kind: "nothing" },
    { kind: "alreadyPending" },
    { kind: "nothing" },
  ]);
  expect(fake.sent).toHaveLength(1);
  await scope.close();
});

test("a done answer keeps the form pending with its values until the refresh lands", async () => {
  const { fake, team, scope, form } = await open();
  const slow = hold<Ui.Screen>();
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });

  fake.read = slow.promise;
  const out = scope.run(team.send, { input: root });
  await Promise.resolve();
  await Promise.resolve();
  const during = form(root);
  slow.open({ ...screen, rows: [] });
  await out;

  expect(during).toMatchObject({ state: "pending", values: { title: "Lamp" } });
  expect(form(root)).toMatchObject({ state: "done", values: {} });
  await scope.close();
});

test("answers that arrive out of order land on their own rows", async () => {
  const slow = { r1: hold<Ui.Outcome>(), r2: hold<Ui.Outcome>() };
  const { team, scope, form } = await open({
    answer: (sent) => (sent.id === "r1" ? slow.r1.promise : slow.r2.promise),
  });
  const one = { id: "r1", action: "close" };
  const two = { id: "r2", action: "close" };
  scope.run(team.pick, { input: one });
  scope.run(team.pick, { input: two });

  const first = scope.run(team.send, { input: one });
  const second = scope.run(team.send, { input: two });
  slow.r2.open({ kind: "refused", message: "No" });
  await second;
  const between = form(one)?.state;
  slow.r1.open({ kind: "needs", field: "reason", message: "Why" });
  await first;

  expect(between).toBe("pending");
  expect(form(one)).toMatchObject({ state: "needs", message: "Why" });
  expect(form(two)).toMatchObject({ state: "refused", message: "No" });
  await scope.close();
});

test("a preview out during a discard never lands on the draft made after it", async () => {
  const slow = hold<Ui.Field[]>();
  const { fake, team, scope, form } = await open({ fields: () => slow.promise });

  const first = scope.run(team.edit, { input: { target: root, key: "title", value: "Old" } });
  const out = scope.run(team.discard, { input: root });
  fake.fields = async () => [title];
  await scope.run(team.edit, { input: { target: root, key: "title", value: "New" } });
  slow.open([reason]);
  await first;

  expect(out).toEqual({ kind: "discarded" });
  expect(form(root)).toMatchObject({ values: { title: "New" }, fields: [title] });
  await scope.close();
});

test("a preview asked by a needs answer never lands on a draft opened after a discard", async () => {
  const slow = hold<Ui.Field[]>();
  const { team, scope, form } = await open({
    fields: () => slow.promise,
    answer: async () => ({ kind: "needs", field: "reason", message: "Say why" }),
  });
  scope.run(team.open, { input: { target: root, values: { title: "Seeded" } } });

  const asked = scope.run(team.send, { input: root });
  for (let tick = 0; tick < 50 && form(root)?.state !== "needs"; tick += 1) await Promise.resolve();
  const out = scope.run(team.discard, { input: root });
  scope.run(team.open, { input: { target: root, values: {} } });
  slow.open([reason]);
  await asked;

  expect(out).toEqual({ kind: "discarded" });
  expect(form(root)).toMatchObject({ state: "idle", values: {} });
  expect(form(root)?.fields).toBeUndefined();
  await scope.close();
});

test("discard refuses a form with a request out or unknown", async () => {
  const { team, scope, form } = await open({
    answer: () => Promise.reject(new Error("link")),
  });
  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });
  await scope.run(team.send, { input: root });

  const out = scope.run(team.discard, { input: root });

  expect(out).toEqual({ kind: "locked" });
  expect(form(root)).toMatchObject({ state: "unknown", values: { title: "Lamp" } });
  await scope.close();
});

test("a pick of an unfinished draft keeps its version, values and answer; open rebases it", async () => {
  const { fake, team, scope, form } = await open({
    answer: async () => ({ kind: "stale", message: "Changed" }),
  });
  const target = { id: "r1", action: "close" };
  scope.run(team.pick, { input: target });
  await scope.run(team.edit, { input: { target, key: "reason", value: "Fixed" } });
  fake.screen = { ...screen, rows: screen.rows.map((one) => ({ ...one, version: 2 })) };
  await scope.run(team.send, { input: target });
  const stale = form(target);

  scope.run(team.pick, { input: { id: "r2", action: "" } });
  scope.run(team.pick, { input: target });
  const picked = form(target);
  scope.run(team.open, { input: { target, values: {} } });

  expect(picked).toBe(stale);
  expect(picked).toMatchObject({ state: "stale", version: 1, values: { reason: "Fixed" } });
  expect(form(target)).toMatchObject({ state: "idle", version: 2, values: { reason: "Fixed" } });
  await scope.close();
});

test("an answer stays pending until the newest read settles, when its own read is late", async () => {
  const { fake, team, scope, form } = await open();
  const older = hold<Ui.Screen>();
  const newer = hold<Ui.Screen>();
  fake.read = older.promise;

  const out = scope.run(team.send, { input: root });
  for (let tick = 0; tick < 50 && fake.reads < 2; tick += 1) await Promise.resolve();
  fake.read = newer.promise;
  const live = scope.run(team.refresh);
  older.open({ ...screen, title: "Old" });
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
  const during = form(root)?.state;
  newer.open({ ...screen, title: "New" });
  await Promise.all([out, live]);

  expect(during).toBe("pending");
  expect(form(root)?.state).toBe("done");
  expect(scope.resolve(team.screen).get()?.title).toBe("New");
  await scope.close();
});

test("a done row action moves to the row's version in the new list, so the next send is not old", async () => {
  const { fake, team, scope, form } = await open();
  const target = { id: "r1", action: "close" };
  scope.run(team.pick, { input: target });
  fake.screen = { ...screen, rows: screen.rows.map((one) => ({ ...one, version: 2 })) };

  await scope.run(team.send, { input: target });
  await scope.run(team.send, { input: target });

  expect(form(target)).toMatchObject({ state: "done", version: 2 });
  expect(fake.sent.map((one) => one.version)).toEqual([1, 2]);
  await scope.close();
});

test("open seeds a new row draft at the row's version and keeps an existing draft", async () => {
  const { team, scope, form } = await open();
  const target = { id: "r1", action: "close" };

  scope.run(team.open, { input: { target, values: { reason: "Seed" } } });
  await scope.run(team.edit, { input: { target, key: "reason", value: "Mine" } });
  const again = scope.run(team.open, { input: { target, values: { reason: "Other" } } });
  const gone = scope.run(team.open, {
    input: { target: { id: "r9", action: "close" }, values: {} },
  });

  expect([again, gone]).toEqual([{ kind: "opened" }, { kind: "withdrawn" }]);
  expect(form(target)).toMatchObject({ version: 1, label: "Close", values: { reason: "Mine" } });
  await scope.close();
});
