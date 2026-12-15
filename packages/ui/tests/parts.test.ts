import { createScope, operation, type Scope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { Inbox, Intake, Worklist } from "@tinkered/ui/view";
import { createElement, type FunctionComponent } from "react";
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

const other: Ui.Row = { ...pump, id: "other-9", title: "Other", actions: [] };

const server: {
  rows: Ui.Row[];
  read: () => Promise<Ui.Row[]>;
  answer: () => Promise<Ui.Outcome>;
} = {
  rows: [],
  read: async () => server.rows,
  answer: async () => ({ kind: "done", message: "Saved" }),
};

const read = operation({
  label: "parts.read",
  input: z.null(),
  run: async () => ({
    title: "Purchases",
    caption: "",
    formTitle: "New request",
    submit: "Send request",
    listTitle: "Review",
    fields: [{ key: "title", label: "Item", type: "text" as const, required: true }],
    rows: await server.read(),
  }),
});

const preview = operation({
  label: "parts.preview",
  input: previewInput,
  run: async () => [{ key: "title", label: "Item", type: "text" as const, required: true }],
});

const submit = operation({
  label: "parts.submit",
  input: command,
  run: () => server.answer(),
});

/** One worklist on one real scope, with a draft in the intake and a note open on the pump row. */
async function open() {
  server.rows = [pump, other];
  server.read = async () => server.rows;
  server.answer = async () => ({ kind: "done", message: "Saved" });

  const team = worklist({ read, preview, submit });
  const scope = await createScope({ capsules: [team] }).ready;
  await scope.run(team.refresh);

  await scope.run(team.edit, {
    input: { target: { id: "", action: "create" }, key: "title", value: "Desk lamp" },
  });
  scope.run(team.pick, { input: { id: "pump-7", action: "note" } });
  await scope.run(team.edit, {
    input: { target: { id: "pump-7", action: "note" }, key: "text", value: "Seal worn" },
  });
  return { team, scope };
}

/** One screen, drawn from the scope. */
function page(scope: Scope.Handle, screen: FunctionComponent) {
  return renderToStaticMarkup(
    createElement(ScopeProvider, { scope, children: createElement(screen) }),
  );
}

/** How many times a piece of text is on the page. */
function count(html: string, text: string) {
  return html.split(text).length - 1;
}

test("the intake and the inbox draw on separate screens from one worklist, keeping draft and selection", async () => {
  const { scope } = await open();

  const first = page(scope, Intake);
  const inbox = page(scope, Inbox);
  const again = page(scope, Intake);
  const both = page(scope, Worklist);

  expect(count(first, 'value="Desk lamp"')).toBe(1);
  expect(count(first, "Seal worn")).toBe(0);
  expect(count(inbox, 'value="Seal worn"')).toBe(1);
  expect(count(inbox, 'aria-pressed="true"')).toBe(1);
  expect(count(inbox, "Desk lamp")).toBe(0);
  expect(again).toBe(first);
  expect(count(both, 'value="Desk lamp"')).toBe(1);
  expect(count(both, 'value="Seal worn"')).toBe(1);
  await scope.close();
});

test("the intake's named control and submit hook are the same on both screens", async () => {
  const { team, scope } = await open();

  await scope.run(team.edit, {
    input: { target: { id: "", action: "create" }, key: "title", value: "Chair" },
  });
  const alone = page(scope, Intake);
  const both = page(scope, Worklist);

  const control = 'name="title" value="Chair"';
  for (const html of [alone, both]) {
    expect(count(html, control)).toBe(1);
    expect(count(html, 'data-tk="intake-submit">Send request</button>')).toBe(1);
  }
  expect(count(both, 'data-tk="row-submit"')).toBe(1);
  expect(count(alone, 'data-tk="row-submit"')).toBe(0);
  await scope.close();
});

test("a needs answer and a lost row reply follow the person to each screen once", async () => {
  const { team, scope } = await open();
  server.answer = async () => ({ kind: "needs", field: "title", message: "Name the item" });
  await scope.run(team.send, { input: { id: "", action: "create" } });
  server.answer = () => Promise.reject(new Error("reply lost"));
  await scope.run(team.send, { input: { id: "pump-7", action: "note" } });

  const screens = [page(scope, Intake), page(scope, Inbox), page(scope, Worklist)];

  for (const html of screens) {
    expect(count(html, "Name the item")).toBe(1);
    expect(count(html, ">Retry</button>")).toBe(1);
  }
  expect(count(screens[0] ?? "", 'aria-invalid="true"')).toBe(1);
  expect(count(screens[1] ?? "", "New request: Name the item")).toBe(1);
  await scope.close();
});

test("a read failure and a row that left the screen stay private on each screen", async () => {
  const { team, scope } = await open();
  server.answer = () => Promise.reject(new Error("reply lost"));
  await scope.run(team.send, { input: { id: "pump-7", action: "note" } });
  server.rows = [other];
  await scope.run(team.refresh);
  server.read = () => Promise.reject(new Error("offline"));
  await scope.run(team.refresh);

  const screens = [page(scope, Intake), page(scope, Inbox), page(scope, Worklist)];

  for (const html of screens) {
    expect(count(html, "Could not refresh.")).toBe(1);
    expect(count(html, ">Retry</button>")).toBe(1);
    expect(count(html, "Seal worn")).toBe(0);
    expect(count(html, "Pump")).toBe(0);
  }
  await scope.close();
});
