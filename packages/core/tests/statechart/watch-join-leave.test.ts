/** Bugs 25 and 26 of docs/states/code-models: watchers that join or leave near a telling. The
 * paths come from the `joins` and `family` models. Each test asserts the README rule. */
import { expect, test } from "vitest";

import { keyedData, batch, createScope, data, namespace } from "@/main";

test("bug 25: a watcher that joins after a write in a batch measures against the value at its join", () => {
  const cell = data({ label: "join.cell", initial: 0 });
  const count = createScope().controller(cell);
  const heard: string[] = [];
  count.watch(() => {});

  // 1. In a batch you write 1. 2. A second watcher joins: the value is 1. 3. You write 2.
  batch(() => {
    count.set(1);
    count.watch((next, prev) => void heard.push(`${prev} to ${next}`));
    count.set(2);
  });

  expect(heard).toEqual(["1 to 2"]);
});

test("bug 25: a watcher that joins in a batch hears when the value goes back", () => {
  const cell = data({ label: "join.back", initial: 0 });
  const count = createScope().controller(cell);
  const heard: string[] = [];
  count.watch(() => {});

  // 1. In a batch you write 1. 2. A second watcher joins: the value is 1. 3. You write 0.
  batch(() => {
    count.set(1);
    count.watch((next, prev) => void heard.push(`${prev} to ${next}`));
    count.set(0);
  });

  expect(heard).toEqual(["1 to 0"]);
});

test("bug 25: a watcher of a keyed part measures against the value at its join", () => {
  const rows = keyedData({
    label: "join.rows",
    mode: "keyed",
    key: (row: { id: string; n: number }) => ({ id: row.id }),
  });
  const lines = createScope().controller(rows);
  const heard: string[] = [];
  lines.set({ id: "a", n: 0 });
  lines.of({ id: "a" }).watch(() => {});

  // 1. In a batch you set n to 1. 2. A second watcher of the part joins. 3. You set n to 2.
  batch(() => {
    lines.set({ id: "a", n: 1 });
    lines.of({ id: "a" }).watch((next, prev) => void heard.push(`${prev?.n} to ${next?.n}`));
    lines.set({ id: "a", n: 2 });
  });

  expect(heard).toEqual(["1 to 2"]);
});

test("a watcher of a keyed part that joined in a batch hears nothing after its stop", () => {
  const rows = keyedData({
    label: "join.stop",
    mode: "keyed",
    key: (row: { id: string; n: number }) => ({ id: row.id }),
  });
  const lines = createScope().controller(rows);
  const heard: number[] = [];
  lines.set({ id: "a", n: 0 });
  lines.of({ id: "a" }).watch(() => {});

  // 1. In a batch you set n to 1. 2. A second watcher of the part joins. 3. It stops.
  batch(() => {
    lines.set({ id: "a", n: 1 });
    const stop = lines.of({ id: "a" }).watch((next) => void heard.push(next?.n ?? -1));
    lines.set({ id: "a", n: 2 });
    stop();
  });

  expect(heard).toEqual([]);
});

test("bug 26: a namespaced watcher that an earlier one stops hears nothing more", () => {
  const cell = data({ label: "leave.cell", initial: 0 });
  const count = createScope().controller(cell, { ns: namespace() });
  const heard: number[] = [];
  const stops: (() => void)[] = [];

  // 1. Two watchers join. 2. You write: the first one stops the second.
  count.watch(() => stops.forEach((stop) => stop()));
  stops.push(count.watch((next) => void heard.push(next)));
  count.set(1);

  expect(heard).toEqual([]);
});
