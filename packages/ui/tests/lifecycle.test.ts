import { setImmediate } from "node:timers/promises";

import { createScope, operation, tag } from "@tinkered/core";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { worklist } from "@/index";

type Server = {
  read?: Promise<Ui.Screen>;
  answer: () => Promise<Ui.Outcome>;
  reads: number;
};

const server = tag<Server>({ label: "life.server" });

const title: Ui.Field = { key: "title", label: "Title", type: "text", required: true };

const screen: Ui.Screen = {
  title: "Jobs",
  caption: "",
  formTitle: "New",
  submit: "Send",
  listTitle: "Open",
  fields: [title],
  rows: [],
};

const read = operation({
  label: "life.read",
  input: z.null(),
  depends: { server },
  run: ({ server }) => {
    server.reads += 1;
    return server.read ?? Promise.resolve(screen);
  },
});

const preview = operation({ label: "life.preview", input: previewInput, run: async () => [title] });

const submit = operation({
  label: "life.submit",
  input: command,
  depends: { server },
  run: ({ server }) => server.answer(),
});

/** Checks a create's values before anything leaves, as an rpc client checks its input. */
const gate = operation({
  label: "life.gate",
  input: z.object({ title: z.string() }),
  run: async (): Promise<Ui.Outcome> => ({ kind: "done", message: "Saved" }),
});

const checked = operation({
  label: "life.checked",
  input: command,
  depends: { gate },
  run: ({ gate }, { input }) => gate.run({ rawInput: input.values }),
});

const root = { id: "", action: "create" };
const done: Ui.Outcome = { kind: "done", message: "Saved" };

/** A worklist on a fake server, with its first read made. */
async function open(answer: () => Promise<Ui.Outcome> = async () => done) {
  const fake: Server = { answer, reads: 0 };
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

/** A fault shaped as Core's rpc makes it: who spoke and its kind, plus any other facts. */
const fault = (from: string, kind: string, more: { sent?: boolean } = {}) =>
  Object.assign(new Error(kind), {
    address: "team.submit",
    fault: kind,
    from,
    payload: null,
    ...more,
  });

test("a fault the server proves kept nothing frees the draft with its own message", async () => {
  const { fake, team, scope, form } = await open();
  const kinds = ["refused", "invalid", "missing"];
  const seen: unknown[] = [];

  for (const kind of kinds) {
    fake.answer = () => Promise.reject(fault("server", kind));
    const out = await scope.run(team.send, { input: root });
    seen.push([out.kind, form(root)?.state, form(root)?.message]);
  }

  expect(seen).toEqual([
    ["kept", "refused", "The server refused this. Your draft is kept."],
    ["kept", "refused", "The server could not accept these values."],
    ["kept", "refused", "The server does not offer this now."],
  ]);
  await scope.close();
});

test("only a local fault that says it never left frees the draft", async () => {
  const { fake, team, scope, form } = await open();
  const one = { id: "a", action: "create" };
  const two = { id: "b", action: "create" };
  const three = { id: "c", action: "create" };

  fake.answer = () => Promise.reject(fault("local", "link", { sent: false }));
  const unsent = await scope.run(team.send, { input: root });
  fake.answer = () => Promise.reject(fault("local", "link"));
  const silent = await scope.run(team.send, { input: one });
  fake.answer = () => Promise.reject(fault("server", "failed", { sent: false }));
  const server = await scope.run(team.send, { input: two });
  fake.answer = () => Promise.reject(fault("proxy", "refused"));
  const stranger = await scope.run(team.send, { input: three });

  expect([unsent, silent, server, stranger]).toEqual([
    { kind: "kept" },
    { kind: "unknown" },
    { kind: "unknown" },
    { kind: "unknown" },
  ]);
  expect(form(root)).toMatchObject({ state: "refused", message: "Not sent. Try again." });
  await scope.close();
});

test("a thrown value that is not an Error stays unknown, even shaped as a refusal", async () => {
  const { team, scope, form } = await open(() =>
    Promise.reject(Object.assign(Object.create(null), { fault: "refused", from: "server" })),
  );

  const out = await scope.run(team.send, { input: root });

  expect(out).toEqual({ kind: "unknown" });
  expect(form(root)?.state).toBe("unknown");
  await scope.close();
});

test("a submit whose own input check refuses the values keeps the draft", async () => {
  const team = worklist({ read, preview, submit: checked });
  const fake: Server = { answer: async () => done, reads: 0 };
  const scope = await createScope({ capsules: [team], tags: [server(fake)] }).ready;

  const out = await scope.run(team.send, { input: root });
  const form = scope.resolve(team.forms.of(root)).get();

  expect(out).toEqual({ kind: "kept" });
  expect(form).toMatchObject({
    state: "refused",
    message: "This form could not be sent. Check the values.",
  });
  await scope.close();
});

test("a done answer settles even when its refresh fails", async () => {
  const { fake, team, scope, form } = await open();

  fake.read = Promise.reject(new Error("offline"));
  const out = await scope.run(team.send, { input: root });

  expect(out).toEqual({ kind: "done" });
  expect(form(root)?.state).toBe("done");
  expect(scope.resolve(team.readFailed).get()).toBe(true);
  await scope.close();
});

test("a failed read older than the newest answers late and shows no failure", async () => {
  const { fake, team, scope } = await open();
  const slow = hold<Ui.Screen>();

  fake.read = slow.promise;
  const older = scope.run(team.refresh);
  fake.read = undefined;
  const newer = await scope.run(team.refresh);
  slow.fail(new Error("offline"));

  expect([await older, newer]).toEqual([{ kind: "late" }, { kind: "fresh" }]);
  expect(scope.resolve(team.readFailed).get()).toBe(false);
  await scope.close();
});

test("a read that settles after the scope closes answers closed", async () => {
  const one = await open();
  const two = await open();
  const ok = hold<Ui.Screen>();
  const bad = hold<Ui.Screen>();

  one.fake.read = ok.promise;
  two.fake.read = bad.promise;
  const runs = [one.scope.run(one.team.refresh), two.scope.run(two.team.refresh)];
  const closing = Promise.all([one.scope.close(), two.scope.close()]);
  ok.open({ ...screen, title: "Late" });
  bad.fail(new Error("offline"));
  await closing;

  expect(await Promise.all(runs)).toEqual([{ kind: "closed" }, { kind: "closed" }]);
});

test("a reply that comes after the scope closes answers closed", async () => {
  const one = await open();
  const two = await open();
  const answered = hold<Ui.Outcome>();
  const lost = hold<Ui.Outcome>();

  one.fake.answer = () => answered.promise;
  two.fake.answer = () => lost.promise;
  const runs = [
    one.scope.run(one.team.send, { input: root }),
    two.scope.run(two.team.send, { input: root }),
  ];
  const closing = Promise.all([one.scope.close(), two.scope.close()]);
  answered.open({ kind: "needs", field: "title", message: "Name it" });
  lost.fail(new Error("link"));
  await closing;

  expect(await Promise.all(runs)).toEqual([{ kind: "closed" }, { kind: "closed" }]);
});

test("an answer that waits for the newest read answers closed when the scope closes", async () => {
  const { fake, team, scope } = await open();
  const older = hold<Ui.Screen>();
  const newer = hold<Ui.Screen>();
  fake.read = older.promise;

  const out = scope.run(team.send, { input: root });
  for (let tick = 0; tick < 50 && fake.reads < 2; tick += 1) await Promise.resolve();
  expect(fake.reads).toBe(2);
  fake.read = newer.promise;
  const live = scope.run(team.refresh);
  older.open(screen);
  await setImmediate();
  const closing = scope.close();
  newer.open(screen);
  await closing;

  expect([await out, await live]).toEqual([{ kind: "closed" }, { kind: "closed" }]);
});
