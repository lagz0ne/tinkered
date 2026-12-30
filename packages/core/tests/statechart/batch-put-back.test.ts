/** Bug 27 of docs/states/code-models: a keyed resource misses an input a watcher puts back. The
 * paths come from the `family` model and from random watchers. */
import { expect, test } from "vitest";

import { keyedResource, batch, createScope, data, resource, type Data } from "@/main";

const PAGE_VIEW = (page: Data.Cell<number>) =>
  keyedResource({
    label: "back.page.view",
    config: {},
    depends: { page },
    factory: ({ page }) => page,
  });

/** A list with a filter and a page. A new filter puts the page back to 0. */
const list = () => {
  const filter = data({ label: "back.filter", initial: "all" });
  const page = data({ label: "back.page", initial: 0 });
  const view = keyedResource({
    label: "back.view",
    config: {},
    depends: { filter, page },
    factory: ({ filter, page }) => `${filter}, page ${page}`,
  });

  const scope = createScope();
  const reader = scope.resolve(view);
  let shown = reader.get();
  reader.watch((next) => {
    shown = next;
  });
  scope.controller(filter).watch(() => scope.controller(page).set(0));
  return { scope, filter, page, reader, shown: () => shown };
};

test("bug 27: a batch writes two inputs and a watcher puts one back; the reader hears the last value", () => {
  const { scope, filter, page, reader, shown } = list();

  // 1. In a batch you set the filter and the page. 2. The filter's watcher sets the page to 0.
  batch(() => {
    scope.controller(filter).set("open");
    scope.controller(page).set(1);
  });

  expect(shown()).toBe("open, page 0");
  expect(reader.get()).toBe("open, page 0");
});

test("bug 27: the same two writes inside a watcher", () => {
  const { scope, filter, page, shown } = list();
  const go = data({ label: "back.go", initial: 0 });
  scope.controller(go).watch(() => {
    scope.controller(filter).set("open");
    scope.controller(page).set(1);
  });

  // 1. You write `go`. 2. Its watcher sets the filter and the page. 3. The page goes back to 0.
  scope.controller(go).set(1);

  expect(shown()).toBe("open, page 0");
});

test("bug 27: a session's reader joins while the root's telling runs, and the value goes back", () => {
  const { scope, page, reader } = list();
  const session = scope.createSession();
  const view = session.resolve(PAGE_VIEW(page));
  const heard: string[] = [];
  view.watch(() => {});

  // 1. You set the page to 2. 2. The root's watcher joins the session's reader, and sets 0.
  let once = true;
  reader.watch(() => {
    if (!once) return;
    once = false;
    view.watch((next, prev) => void heard.push(`${prev} to ${next}`));
    scope.controller(page).set(0);
  });
  scope.controller(page).set(2);

  expect(heard).toEqual(["2 to 0"]);
});

test("a watcher that joins while the telling runs does not hear the value from before its join", () => {
  const { scope, page, reader } = list();
  const heard: string[] = [];

  // 1. You set the page to 1. 2. A watcher sets it to 2, reads the resource, and adds another.
  let once = true;
  reader.watch(() => {
    if (!once) return;
    once = false;
    scope.controller(page).set(2);
    reader.get();
    reader.watch((next, prev) => void heard.push(`${prev} to ${next}`));
  });
  scope.controller(page).set(1);

  expect(heard).toEqual([]);
});

test("bug 27: a keyed resource reads another one ahead of its telling, and an input goes back and forth", () => {
  const size = data({ label: "back.size", initial: 0 });
  const page = data({ label: "back.page", initial: 0 });
  const view = keyedResource({
    label: "back.view",
    config: {},
    depends: { page, size },
    factory: ({ page, size }) => `page ${page} of ${size}`,
  });
  const title = keyedResource({
    label: "back.title",
    config: {},
    depends: { size, view: view() },
    factory: ({ view }) => view.get(),
  });
  const scope = createScope();
  const reader = scope.resolve(title);
  const heard: string[] = [];
  const pages = [1, 0, 1];
  reader.watch((next) => {
    heard.push(next);
    const to = pages.shift();
    if (to !== undefined) scope.controller(page).set(to);
  });

  // 1. In a batch you set the size and the page to 2. 2. The title's watcher sets the page to 1,
  // then to 0, then to 1. The title hears the size first, so it reads the view before the view tells.
  batch(() => {
    scope.controller(size).set(2);
    scope.controller(page).set(2);
  });

  expect(heard).toEqual(["page 2 of 2", "page 1 of 2", "page 0 of 2", "page 1 of 2"]);
});
