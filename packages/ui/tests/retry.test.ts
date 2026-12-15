import { createScope, operation, type Scope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { Worklist } from "@tinkered/ui/view";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { z } from "zod/mini";

import { command, previewInput, type Ui } from "@/contract";
import { worklist } from "@/index";

const note: Ui.Action = {
  key: "note",
  label: "Add note",
  fields: [{ key: "text", label: "Note", type: "text", required: true }],
};

const pump: Ui.Row = {
  id: "pump-7",
  version: 1,
  title: "Pump",
  detail: "",
  status: "open",
  actions: [note],
};

const note7 = { id: "pump-7", action: "note" };
const other: Ui.Row = { ...pump, id: "other-9", title: "Other", actions: [] };

const server: { rows: Ui.Row[]; sent: Ui.Command[]; answer: () => Promise<Ui.Outcome> } = {
  rows: [],
  sent: [],
  answer: () => Promise.reject(new Error("reply lost")),
};

const read = operation({
  label: "retry.read",
  input: z.null(),
  run: async () => ({
    title: "Jobs",
    caption: "",
    formTitle: "New",
    submit: "Send",
    listTitle: "Open",
    fields: [],
    rows: server.rows,
  }),
});

const preview = operation({
  label: "retry.preview",
  input: previewInput,
  run: async () => [],
});

const submit = operation({
  label: "retry.submit",
  input: command,
  run: (_, { input }) => {
    server.sent.push(input);
    return server.answer();
  },
});

/** Ivy writes a note on the pump row and loses the reply: the form waits as unknown. */
async function lose() {
  server.rows = [pump, other];
  server.sent = [];
  server.answer = () => Promise.reject(new Error("reply lost"));

  const team = worklist({ read, preview, submit });
  const scope = await createScope({ capsules: [team] }).ready;
  await scope.run(team.refresh);

  scope.run(team.pick, { input: { id: "pump-7", action: "note" } });
  await scope.run(team.edit, { input: { target: note7, key: "text", value: "Seal worn" } });
  const lost = await scope.run(team.send, { input: note7 });
  return { team, scope, lost };
}

/** The default view, drawn once from the scope. */
function page(scope: Scope.Handle) {
  return renderToStaticMarkup(
    createElement(ScopeProvider, { scope, children: createElement(Worklist) }),
  );
}

test("a lost row request retries once, with its id and values, after its action and selection go", async () => {
  const { team, scope, lost } = await lose();
  server.rows = [other];
  await scope.run(team.refresh);
  scope.run(team.pick, { input: { id: "other-9", action: "" } });

  server.answer = async () => ({ kind: "done", message: "Noted" });
  const retry = scope.run(team.retry, { input: note7 });
  const again = await scope.run(team.retry, { input: note7 });
  const done = await retry;

  expect([lost, again, done]).toEqual([
    { kind: "unknown" },
    { kind: "alreadyPending" },
    { kind: "done" },
  ]);
  expect(server.sent).toHaveLength(2);
  expect(server.sent[1]).toEqual(server.sent[0]);
  expect(server.sent[1]).toMatchObject({ id: "pump-7", version: 1, values: { text: "Seal worn" } });
  expect(scope.resolve(team.forms.of(note7)).get()?.state).toBe("done");
  await scope.close();
});

test("a retry from a collapsed row shows its refused answer once, with no draft", async () => {
  const { team, scope } = await lose();
  scope.run(team.pick, { input: { id: "", action: "" } });

  server.answer = async () => ({ kind: "refused", message: "Job already closed" });
  const out = await scope.run(team.retry, { input: note7 });
  const html = page(scope);

  expect(out).toEqual({ kind: "refused" });
  expect(html.split("Job already closed")).toHaveLength(2);
  expect(html).not.toContain("Seal worn");
  expect(html).toContain(">Open</button>");
  await scope.close();
});

test("a selected row that left the screen draws one Retry and no draft, title or id", async () => {
  const { team, scope } = await lose();
  server.rows = [other];
  await scope.run(team.refresh);

  const html = page(scope);

  expect(html.split(">Retry</button>")).toHaveLength(2);
  expect(html).not.toContain("Seal worn");
  expect(html).not.toContain("Pump");
  expect(html).not.toContain("pump-7");
  await scope.close();
});

test("a readable row hidden by the search keeps its open form", async () => {
  const { team, scope } = await lose();
  scope.run(team.search, { input: "no such job" });

  const html = page(scope);

  expect(html).toContain('value="Seal worn"');
  expect(html.split(">Retry</button>")).toHaveLength(2);
  await scope.close();
});
