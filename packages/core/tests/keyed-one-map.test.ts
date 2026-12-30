import { expect, test } from "vitest";

import { keyedData, withCapsules, capsule, createScope, data, namespace } from "@/index";
import { preset } from "@/testing";

/** A keyed cell has one map of its members, and its newest value holds it (ADR 0227). */

type Row = { readonly id: string; readonly room: string; readonly n: number };

const row = (id: string, room = "a", n = 0): Row => ({ id, room, n });

const rows = keyedData({
  label: "one-map.rows",
  mode: "keyed",
  key: (r: Row) => ({ id: r.id, room: r.room }),
});

const names = (list: readonly Row[]) => list.map((r) => `${r.id}${r.n}`).join();

test("two scopes that start from one list keep their own members", () => {
  const first = createScope().controller(rows);
  first.setMany([row("x"), row("y"), row("z", "b")]);
  const start = first.get();
  const second = createScope({ presets: [preset(rows, start)] }).controller(rows);

  first.set(row("x", "a", 1));
  first.delete({ id: "y", room: "a" });

  expect(names(start)).toBe("x0,y0,z0");
  expect(names(second.where({ room: "a" }).get())).toBe("x0,y0");
  expect(second.of({ id: "y", room: "a" }).get()).toEqual(row("y"));
  expect(names(first.where({ room: "a" }).get())).toBe("x1");
});

test("a held where reader follows each add, change and delete in the order of the cell", () => {
  const items = createScope().controller(rows);
  items.setMany([row("x"), row("o", "b"), row("y"), row("z")]);
  const room = items.where({ room: "a" });
  const seen = [names(room.get())];
  const after = (write: () => void) => {
    write();
    seen.push(names(room.get()));
  };

  after(() => items.set(row("y", "a", 1)));
  after(() => items.delete({ id: "x", room: "a" }));
  after(() => items.set(row("x", "a", 2)));
  after(() => items.set(row("o", "b", 3)));
  after(() => items.setMany([row("z", "a", 4), row("w")]));

  expect(seen).toEqual(["x0,y0,z0", "x0,y1,z0", "y1,z0", "y1,z0,x2", "y1,z0,x2", "y1,z4,x2,w0"]);
});

test("a held where reader that missed some writes reads the last value", () => {
  const items = createScope().controller(rows);
  items.setMany([row("x"), row("y")]);
  const room = items.where({ room: "a" });
  room.get();

  items.set(row("x", "a", 1));
  items.set(row("y", "a", 2));

  expect(names(room.get())).toBe("x1,y2");
});

test("a held where reader keeps its list over a write outside its part", () => {
  const items = createScope().controller(rows);
  items.setMany([row("x"), row("o", "b")]);
  const room = items.where({ room: "a" });
  const before = room.get();

  items.set(row("o", "b", 1));

  expect(room.get()).toBe(before);
});

test("a key object that its caller changes after the delete does not change a held reader", () => {
  const items = createScope().controller(rows);
  items.setMany([row("x"), row("y"), row("x", "b")]);
  const a = items.where({ room: "a" });
  const b = items.where({ room: "b" });
  a.get();
  b.get();
  const key = { id: "x", room: "a" };

  items.delete(key);
  key.room = "b";

  expect(names(a.get())).toBe("y0");
  expect(names(b.get())).toBe("x0");
});

test("an old value gives the members of its own list, not new ones from parse", () => {
  const copied = keyedData({
    mode: "keyed",
    key: (r: Row) => r.id,
    parse: (raw) => ({ ...(raw as Row) }),
  });
  const first = createScope().controller(copied);
  first.setMany([row("x"), row("y")]);
  const start = first.get();
  const second = createScope({ presets: [preset(copied, start)] }).controller(copied);

  first.set(row("x", "a", 1));

  expect(second.of("x").get()).toBe(start[0]);
});

test("an eq that writes the cell leaves its list and its members the same", () => {
  let nested = true;
  const root = createScope();
  const busy = keyedData({
    mode: "keyed",
    key: (r: Row) => r.id,
    eq: () => {
      if (nested) {
        nested = false;
        root.controller(busy).set(row("z"));
      }
      return false;
    },
  });
  const items = root.controller(busy);
  items.setMany([row("x"), row("y")]);

  items.set(row("x", "a", 1));

  expect(names(items.get())).toBe("x1,y0");
  expect(items.of("z").get()).toBeUndefined();
});

test("a write reads the key of no other member", () => {
  let reads = 0;
  const counted = keyedData({
    mode: "keyed",
    key: (r: Row) => {
      reads++;
      return r.id;
    },
  });
  const root = createScope();
  const items = root.controller(counted);
  items.setMany(["a", "b", "c", "d"].map((id) => row(id)));

  reads = 0;
  items.set(row("b", "a", 1));
  root
    .createSession()
    .controller(counted)
    .set(row("c", "a", 2));
  items.of("d").get();
  items.set(row("d", "a", 3));
  items.setMany(items.get().slice(0, 1));
  items.of("a").get();

  expect(reads).toBe(4);
});

test("a write in a namespace reads the key of no member that lives on outside it", () => {
  let reads = 0;
  const counted = keyedData({
    mode: "keyed",
    key: (r: Row) => {
      reads++;
      return r.id;
    },
  });
  const root = createScope();
  const items = root.controller(counted);
  items.setMany(["a", "b", "c", "d"].map((id) => row(id)));
  const own = root.controller(counted, { ns: namespace() });

  reads = 0;
  own.set(row("b", "a", 1));
  items.of("b").get();
  own.set(row("b", "a", 2));
  items.of("b").get();

  expect(reads).toBe(2);
  expect([names(items.get()), names(own.get())]).toEqual(["a0,b0,c0,d0", "a0,b2,c0,d0"]);
});

test("an eq that throws in setMany leaves each member as it was", () => {
  const strict = keyedData({
    mode: "keyed",
    key: (r: Row) => r.id,
    eq: (_, next: Row) => {
      if (next.n < 0) throw new RangeError("below zero");
      return false;
    },
  });
  const items = createScope().controller(strict);
  items.setMany([row("x"), row("y")]);

  expect(() => items.setMany([row("x", "a", 1), row("y", "a", -1)])).toThrow(RangeError);

  expect(items.of("x").get()).toEqual(row("x"));
  items.set(row("z"));
  expect(names(items.get())).toBe("x0,y0,z0");
});

test("a write that a hook refuses leaves each member as it was", () => {
  let closed = false;
  const guard = capsule({
    label: "one-map.guard",
    govern: { rows },
    hooks: {
      write: (event) => {
        if (closed) throw new RangeError("closed");
        event.next();
      },
    },
  });
  const items = createScope({ capsules: withCapsules([guard()]) }).controller(rows);
  items.setMany([row("x"), row("y")]);
  closed = true;

  expect(() => items.delete({ id: "x", room: "a" })).toThrow(RangeError);

  expect(items.of({ id: "x", room: "a" }).get()).toEqual(row("x"));
  expect(names(items.where({ room: "a" }).get())).toBe("x0,y0");
});

test("a member that is NaN is replaced in its place", () => {
  const last = keyedData({ mode: "keyed", key: (n: number) => (n > 9 ? "big" : "small") });
  const items = createScope().controller(last);
  items.setMany([Number.NaN, 10]);

  items.set(5);

  expect(items.get()).toEqual([5, 10]);
});
