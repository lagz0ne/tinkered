import { expect, test } from "vitest";
import { z } from "zod";

import { keyedData, batch, createScope, isError } from "@/index";

/** `setMany` writes many members of a keyed cell as one write (ADR 0211). */

const Task = z.object({ project: z.string(), id: z.string(), title: z.string().min(1) });

const tasks = keyedData({
  label: "many.tasks",
  mode: "keyed",
  parse: Task,
  key: (t) => ({ project: t.project, id: t.id }),
});

const task = (project: string, id: string, title = id) => ({ project, id, title });

/** A controller with one task in each of two projects. */
const seeded = () => {
  const items = createScope().controller(tasks);
  items.set(task("p1", "a"));
  items.set(task("p2", "b"));
  return items;
};

test("setMany tells the cell once, each part it changed once, and no other part", () => {
  const items = seeded();
  const heard: string[] = [];
  const tell = (name: string) => (next: readonly { id: string }[]) =>
    heard.push(`${name}: ${next.map((t) => t.id).join()}`);
  items.watch(tell("all"));
  for (const project of ["p1", "p2", "p3"]) items.where({ project }).watch(tell(project));
  items.of({ project: "p1", id: "c" }).watch((next) => heard.push(`of: ${next?.title}`));

  items.setMany([task("p1", "c"), task("p3", "d"), task("p1", "e")]);

  expect(heard).toEqual(["all: a,b,c,d,e", "p1: a,c,e", "p3: d", "of: c"]);
});

test("setMany of one member tells its readers in the order set does", () => {
  const items = seeded();
  const heard: string[] = [];
  items.where({ project: "p1" }).watch(() => heard.push("where"));
  items.of({ project: "p1", id: "a" }).watch(() => heard.push("of"));

  items.set(task("p1", "a", "one"));
  items.setMany([task("p1", "a", "two")]);

  expect(heard).toEqual(["of", "where", "of", "where"]);
});

test("setMany runs the member's parse on each member", () => {
  const items = seeded();
  const wide = { ...task("p1", "c"), extra: true };

  items.setMany([wide]);

  expect(items.of({ project: "p1", id: "c" }).get()).toEqual(task("p1", "c"));
});

test("setMany keys another keyed cell's members with its own key", () => {
  const items = seeded();
  const titles = createScope().controller(
    keyedData({ label: "many.titles", mode: "keyed", key: (t: z.infer<typeof Task>) => t.title }),
  );

  titles.setMany(items.get());

  expect(titles.of("a").get()).toEqual(task("p1", "a"));
});

test("setMany gives the members and the order that the same sets in a row give", () => {
  const page = [task("p1", "c"), task("p2", "b", "new"), task("p1", "d"), task("p1", "c", "last")];
  const one = seeded();
  for (const row of page) one.set(row);
  const many = seeded();

  many.setMany(page);

  expect(many.get()).toEqual(one.get());
});

/** Tasks that are equal when their titles are, so an equal member can be another object. */
const byTitle = keyedData({
  label: "many.by-title",
  mode: "keyed",
  key: (t: z.infer<typeof Task>) => t.id,
  eq: (a, b) => a.title === b.title,
});

test("setMany keeps the old member where eq finds the new one equal", () => {
  const items = createScope().controller(byTitle);
  const held = task("p1", "a");
  items.set(held);

  items.setMany([task("p2", "a"), task("p2", "b")]);

  expect(items.of("a").get()).toBe(held);
  expect(items.get().length).toBe(2);
});

test("setMany with no changed member writes nothing and tells no one", () => {
  const items = createScope().controller(byTitle);
  items.set(task("p1", "a"));
  const before = items.get();
  let told = 0;
  items.watch(() => told++);

  items.setMany([]);
  items.setMany([task("p2", "a")]);

  expect(items.get()).toBe(before);
  expect(told).toBe(0);
});

test("setMany with a member that does not parse throws as set does and writes no member", () => {
  const items = seeded();
  const before = items.get();

  let thrown: unknown;
  try {
    items.setMany([task("p1", "c"), task("p1", "d", "")]);
  } catch (error) {
    thrown = error;
  }

  if (!isError(thrown, "DataValidationFailed")) throw thrown;
  expect(items.get()).toBe(before);
});

test("setMany with a member whose key is not a key throws InvalidKey and writes no member", () => {
  const items = createScope().controller(
    keyedData({
      label: "many.numbers",
      mode: "keyed",
      key: (row: { n: number }) => ({ n: row.n }),
    }),
  );

  let thrown: unknown;
  try {
    items.setMany([{ n: 1 }, { n: Number.NaN }]);
  } catch (error) {
    thrown = error;
  }

  if (!isError(thrown, "InvalidKey")) throw thrown;
  expect(thrown.payload).toEqual({ label: "many.numbers", field: "n" });
  expect(items.get()).toEqual([]);
});

test("setMany inside batch is read at once and told with the batch", () => {
  const items = seeded();
  const told: number[] = [];
  items.watch((next) => told.push(next.length));
  let inside = 0;

  batch(() => {
    items.setMany([task("p1", "c"), task("p1", "d")]);
    inside = items.get().length;
    items.delete({ project: "p2", id: "b" });
  });

  expect(inside).toBe(4);
  expect(told).toEqual([3]);
});
