import { createScope, operation, tag } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { parts, worklist } from "@/index";
import { inspect } from "@/inspect";
import { checkCorrection } from "@/testing";

type Server = {
  screen: Ui.Screen;
  read?: Promise<Ui.Screen>;
  fields: () => Promise<Ui.Field[]>;
  answer: (sent: Ui.Command) => Promise<Ui.Outcome>;
  sent: Ui.Command[];
  previews: Ui.Values[];
};

const server = tag<Server>({ label: "forms.server" });

const read = operation({
  label: "forms.read",
  input: z.null(),
  depends: { server },
  run: ({ server }) => server.read ?? Promise.resolve(structuredClone(server.screen)),
});

const preview = operation({
  label: "forms.preview",
  input: previewInput,
  depends: { server },
  run: ({ server }, { input }) => {
    server.previews.push(input.values);
    return server.fields();
  },
});

const submit = operation({
  label: "forms.submit",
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
const text: Ui.Field = { key: "text", label: "Text", type: "text", required: true };
const close: Ui.Action = { key: "close", label: "Close", fields: [reason] };
const note: Ui.Action = { key: "note", label: "Note", fields: [text] };

const pump: Ui.Row = {
  id: "r1",
  version: 1,
  title: "Pump",
  detail: "seal worn",
  status: "open",
  actions: [close],
};

const desk: Ui.Row = {
  id: "r2",
  version: 1,
  title: "Desk",
  detail: "",
  status: "waiting",
  actions: [close, note],
};

const screen: Ui.Screen = {
  title: "Jobs",
  caption: "",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [title, count],
  rows: [pump, desk],
};

/** What a view reads: the shared parts of this scope's worklist. */
const shared = operation({
  label: "forms.shared",
  depends: { parts },
  run: ({ parts }) => parts.get(),
});

const root = { id: "", action: "create" };
const r1 = { id: "r1", action: "close" };
const r2 = { id: "r2", action: "close" };
const note2 = { id: "r2", action: "note" };
const done: Ui.Outcome = { kind: "done", message: "Saved" };
const needsTitle: Ui.Outcome = { kind: "needs", field: "title", message: "Name it" };

/** A worklist on a fake server that answers `done`, with its first read made. */
async function open(change: Partial<Server> = {}) {
  const fake: Server = {
    screen,
    fields: async () => [title, count],
    answer: async () => done,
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

test("with no list read yet, a create still answers and a row action opens nothing", async () => {
  const { fake, team, scope, form } = await open({
    read: Promise.reject(new Error("offline")),
    answer: async () => ({ kind: "needs", field: "reason", message: "Say why" }),
  });

  const asked = await scope.run(team.send, { input: root });
  fake.answer = async () => done;
  const saved = await scope.run(team.send, { input: root });
  const row = scope.run(team.open, { input: { target: r1, values: {} } });

  expect([asked, saved, row]).toEqual([{ kind: "needs" }, { kind: "done" }, { kind: "withdrawn" }]);
  expect(fake.previews).toEqual([{}]);
  expect(form(root)?.state).toBe("done");
  await scope.close();
});

test("before the first read the shared parts hold no rows and no create draft", async () => {
  const { scope } = await open({ read: Promise.reject(new Error("offline")) });

  const read = scope.run(shared);

  expect(read).toMatchObject({ rows: [], draft: undefined, picked: undefined });
  await scope.close();
});

test("a create draft starts blank, and its done answer drops the preview's fields", async () => {
  const { team, scope, form } = await open();

  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });
  const edited = form(root);
  await scope.run(team.send, { input: root });

  expect(edited).toEqual({
    id: "",
    action: "create",
    label: "",
    version: 0,
    values: { title: "Lamp" },
    fields: [title, count],
    seq: edited?.seq,
    state: "idle",
    message: "",
    field: "",
    focus: 0,
  });
  expect(form(root)?.state).toBe("done");
  expect(form(root)?.fields).toBeUndefined();
  await scope.close();
});

test("a failed preview keeps the fields of the last one", async () => {
  const { fake, team, scope, form } = await open();
  await scope.run(team.edit, { input: { target: root, key: "title", value: "L" } });

  fake.fields = () => Promise.reject(new Error("down"));
  await scope.run(team.edit, { input: { target: root, key: "title", value: "La" } });

  expect(form(root)).toMatchObject({ values: { title: "La" }, fields: [title, count] });
  await scope.close();
});

test("a row action's needs answer for a control it does not draw asks no preview", async () => {
  const { fake, team, scope, form } = await open({ answer: async () => needsTitle });
  scope.run(team.pick, { input: r1 });

  const out = await scope.run(team.send, { input: r1 });

  expect(out).toEqual({ kind: "needs" });
  expect(fake.previews).toEqual([]);
  expect(form(r1)).toMatchObject({ state: "needs", field: "title", fields: [reason] });
  await scope.close();
});

test("a done row action takes its own row's version and its own action's fields", async () => {
  const { fake, team, scope, form } = await open();
  scope.run(team.pick, { input: note2 });
  fake.screen = {
    ...screen,
    rows: [
      { ...pump, version: 3 },
      { ...desk, version: 7 },
    ],
  };

  await scope.run(team.send, { input: note2 });

  expect(form(note2)).toMatchObject({ state: "done", version: 7, fields: [text] });
  await scope.close();
});

test("a done row action whose action left the list keeps its version", async () => {
  const { fake, team, scope, form } = await open();
  scope.run(team.pick, { input: r1 });
  fake.screen = { ...screen, rows: [{ ...pump, version: 2, actions: [] }, desk] };

  const out = await scope.run(team.send, { input: r1 });

  expect(out).toEqual({ kind: "done" });
  expect(form(r1)).toMatchObject({ state: "done", version: 1 });
  await scope.close();
});

test("send and edit refuse a row action never opened", async () => {
  const { fake, team, scope } = await open();

  const out = await scope.run(team.send, { input: r1 });
  const typed = await scope.run(team.edit, { input: { target: r1, key: "reason", value: "X" } });

  expect([out, typed]).toEqual([{ kind: "unopened" }, { kind: "blocked" }]);
  expect(fake.sent).toEqual([]);
  await scope.close();
});

test("an action its own row does not offer opens nothing and sends nothing", async () => {
  const { fake, team, scope } = await open();
  const unoffered = scope.run(team.open, {
    input: { target: { ...r1, action: "note" }, values: {} },
  });
  scope.run(team.pick, { input: r1 });
  scope.run(team.pick, { input: note2 });
  const other: Ui.Row = { ...pump, id: "r3", actions: [note] };
  fake.screen = { ...screen, rows: [other, { ...desk, actions: [close] }] };
  await scope.run(team.refresh);

  const gone = await scope.run(team.send, { input: r1 });
  const dropped = await scope.run(team.send, { input: note2 });

  expect([unoffered, gone, dropped]).toEqual([
    { kind: "withdrawn" },
    { kind: "withdrawn" },
    { kind: "withdrawn" },
  ]);
  expect(fake.sent).toEqual([]);
  await scope.close();
});

test("open starts a done form afresh with its seed, and clears an unfinished form's answer", async () => {
  const { fake, team, scope, form } = await open({ answer: async () => needsTitle });
  await scope.run(team.send, { input: root });

  scope.run(team.open, { input: { target: root, values: { title: "Ignored" } } });
  const cleared = form(root);
  fake.answer = async () => done;
  await scope.run(team.send, { input: root });
  scope.run(team.open, { input: { target: root, values: { title: "Seed" } } });

  expect(cleared).toMatchObject({ state: "idle", message: "", field: "", values: {} });
  expect(form(root)).toMatchObject({ state: "idle", values: { title: "Seed" } });
  await scope.close();
});

test("a pick of a done row action opens it afresh", async () => {
  const { team, scope, form } = await open();
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });

  scope.run(team.pick, { input: r2 });
  scope.run(team.pick, { input: r1 });

  expect(form(r1)).toMatchObject({ state: "idle", values: {} });
  await scope.close();
});

test("an edit clears the answer's message, and a row edit answers edited", async () => {
  const { team, scope, form } = await open({
    answer: async () => ({ kind: "refused", message: "No" }),
  });
  await scope.run(team.send, { input: root });
  scope.run(team.pick, { input: r1 });

  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });
  const row = await scope.run(team.edit, { input: { target: r1, key: "reason", value: "Worn" } });

  expect(form(root)).toMatchObject({ state: "idle", message: "" });
  expect(row).toEqual({ kind: "edited" });
  await scope.close();
});

test("a request out and an unknown reply carry no earlier answer or marked control", async () => {
  const first = hold<Ui.Outcome>();
  const second = hold<Ui.Outcome>();
  const { fake, team, scope, form } = await open({ answer: async () => needsTitle });
  await scope.run(team.send, { input: root });

  fake.answer = () => first.promise;
  const out = scope.run(team.send, { input: root });
  const sending = form(root);
  first.fail(new Error("link"));
  await out;
  const unknown = form(root);
  fake.answer = () => second.promise;
  const again = scope.run(team.retry, { input: root });
  const retrying = form(root);
  second.open(done);
  await again;

  expect([sending, unknown, retrying].map((one) => [one?.state, one?.message, one?.field])).toEqual(
    [
      ["pending", "", ""],
      ["unknown", "", ""],
      ["pending", "", ""],
    ],
  );
  await scope.close();
});

test("a preview that lands while a request is out stays on the form after the answer", async () => {
  const look = hold<Ui.Field[]>();
  const reply = hold<Ui.Outcome>();
  const { team, scope, form } = await open({
    fields: () => look.promise,
    answer: () => reply.promise,
  });

  const typing = scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });
  const out = scope.run(team.send, { input: root });
  look.open([title]);
  await typing;
  reply.open({ kind: "refused", message: "No" });
  await out;

  expect(form(root)).toMatchObject({
    state: "refused",
    values: { title: "Lamp" },
    fields: [title],
  });
  await scope.close();
});

test("a request out locks only the other actions of its own row", async () => {
  const slow = hold<Ui.Outcome>();
  const { team, scope } = await open({
    answer: (sent) => (sent.id === "r1" ? slow.promise : Promise.resolve(done)),
  });
  scope.run(team.pick, { input: r1 });
  scope.run(team.pick, { input: note2 });
  scope.run(team.pick, { input: r2 });

  const first = scope.run(team.send, { input: r1 });
  const nested = scope.run(team.send, { input: { id: "r1", action: "create" } });
  const other = await scope.run(team.send, { input: note2 });
  const same = await scope.run(team.send, { input: r2 });
  slow.open(done);

  expect([await first, await nested, other, same]).toEqual(Array(4).fill({ kind: "done" }));
  await scope.close();
});

test("a create out on a row does not lock that row's actions", async () => {
  const slow = hold<Ui.Outcome>();
  const { team, scope } = await open({
    answer: (sent) => (sent.action === "create" ? slow.promise : Promise.resolve(done)),
  });

  const nested = scope.run(team.send, { input: { id: "r1", action: "create" } });
  scope.run(team.pick, { input: r1 });
  const out = await scope.run(team.send, { input: r1 });
  slow.open(done);

  expect([out, await nested]).toEqual([{ kind: "done" }, { kind: "done" }]);
  await scope.close();
});

test("a fresh page selects nothing: the intake is idle and the list is closed", async () => {
  const { team, scope } = await open();

  const page = scope.run(inspect, { input: "worklist" });

  expect(scope.resolve(team.selected).get()).toEqual({ id: "", action: "" });
  expect(page).toMatchObject({
    intake: { state: "idle" },
    rowForm: null,
    list: { count: 2, expanded: false, actions: [] },
  });
  await scope.close();
});

test("the list opens the selected row, and its form draws its own action's fields", async () => {
  const { team, scope } = await open();
  scope.run(team.pick, { input: r1 });
  await scope.run(team.edit, { input: { target: r1, key: "reason", value: "Worn" } });

  scope.run(team.pick, { input: note2 });
  const page = scope.run(inspect, { input: "inbox" });

  expect(page).toMatchObject({
    rowForm: { name: "Note", fields: [{ key: "text" }] },
    list: {
      expanded: true,
      actions: [
        { key: "close", label: "Close" },
        { key: "note", label: "Note" },
      ],
    },
  });
  await scope.close();
});

test("search finds rows by words across title, detail and status, in any case", async () => {
  const { team, scope } = await open();

  scope.run(team.search, { input: "  PUMP seal " });
  const page = scope.run(inspect, { input: "worklist" });

  expect(page).toMatchObject({ list: { count: 1 } });
  await scope.close();
});

test("a create answer on a row never shows as the intake form", async () => {
  const { team, scope } = await open({ answer: async () => needsTitle });

  await scope.run(team.send, { input: { id: "r1", action: "create" } });
  const page = scope.run(inspect, { input: "intake" });

  expect(page).toMatchObject({ intake: { state: "idle" } });
  await scope.close();
});

test("a done answer leaves no status line on the other views", async () => {
  const { team, scope } = await open();
  scope.run(team.pick, { input: r1 });
  await scope.run(team.send, { input: r1 });

  scope.run(team.pick, { input: note2 });
  const page = scope.run(inspect, { input: "worklist" });

  expect(page).toMatchObject({ offscreen: [] });
  await scope.close();
});

test("an edit after a needs answer clears the marked control", async () => {
  const { team, scope } = await open({ answer: async () => needsTitle });
  await scope.run(team.send, { input: root });

  await scope.run(team.edit, { input: { target: root, key: "title", value: "Lamp" } });
  const page = scope.run(inspect, { input: "intake" });

  expect(page.kind === "ready" && page.intake?.fields.map((one) => one.invalid)).toEqual([
    false,
    false,
  ]);
  await scope.close();
});

test("while a request is out its submit is disabled, and an unknown create reads Retry", async () => {
  const slow = hold<Ui.Outcome>();
  const { team, scope } = await open({ answer: () => slow.promise });

  const out = scope.run(team.send, { input: root });
  scope.run(team.pick, { input: r1 });
  const row = scope.run(team.send, { input: r1 });
  const pending = scope.run(inspect, { input: "worklist" });
  slow.fail(new Error("link"));
  await Promise.all([out, row]);
  const lost = scope.run(inspect, { input: "intake" });

  expect(pending).toMatchObject({
    intake: { state: "pending", submit: { label: "Send", disabled: true } },
    rowForm: { state: "pending", submit: { label: "Close", disabled: true } },
  });
  expect(lost).toMatchObject({
    intake: { state: "unknown", submit: { label: "Retry", disabled: false } },
  });
  await scope.close();
});

test("checkCorrection answers missing when the named control is drawn twice", async () => {
  const twice = { ...screen, fields: [title, { ...title, label: "Title again" }] };
  const { team, scope } = await open({ screen: twice, answer: async () => needsTitle });

  await scope.run(team.send, { input: root });
  const out = scope.run(checkCorrection, { input: { view: "intake", form: "create" } });

  expect(out).toEqual({ kind: "missing" });
  await scope.close();
});
