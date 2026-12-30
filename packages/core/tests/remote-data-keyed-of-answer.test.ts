import { memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vitest";

import { keyedData, withCapsules, createScope, data, remoteData, withRemoteDataServer } from "@/main";

// A set on the server makes each reader of its part ask for one member (ADR 0137). The answer
// for that one member finds its slot by key: it does not walk every member of the part.

type Row = { book: string; id: string; amount: number };

/** Counts each walk of a member's key: the key text reads the key's own fields. */
let walks = 0;

const counted = (key: { book: string; id: string }) =>
  new Proxy(key, {
    ownKeys: (target) => (walks++, Reflect.ownKeys(target)),
  });

const rows = keyedData({
  label: "rows",
  mode: "keyed",
  parse: (raw: unknown) => raw as Row,
  key: (r: Row) => counted({ book: r.book, id: r.id }),
});

const board = remoteData({ rows });

const row = (i: number, amount = i): Row => ({ book: "b1", id: `r${i}`, amount });

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const until = async (ok: () => boolean) => {
  for (let tries = 0; !ok(); tries++) {
    if (tries > 300) throw new Error("timed out");
    await new Promise((done) => setTimeout(done, 10));
  }
};

test("one member's answer does not walk the keys of the other members of its part", async () => {
  const server = await createScope({
    capsules: withCapsules([board({ serve: withRemoteDataServer() }), memory.server({ services: [board] })]),
  }).ready;
  closers.push(() => server.close());
  const items = server.controller(rows);
  for (let i = 0; i < 200; i++) items.set(row(i));

  const client = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;
  closers.push(() => client.close());
  const part = client.resolve(board.rows.where({ book: "b1" }));
  closers.push(part.watch(() => undefined));
  await until(() => part.get().length === 200);

  walks = 0;
  items.set(row(7, 700));
  await until(() => part.get().find((r) => r.id === "r7")?.amount === 700);

  expect(part.get()).toHaveLength(200);
  expect(walks).toBeLessThan(20);
});
