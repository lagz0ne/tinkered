/** Bugs 21, 22, 24 and 29 of docs/states/code-models: the order of ends at a close and at a
 * release. The paths come from the `ends` model and from random resource graphs. Each test
 * asserts the ADR rule. */
import { expect, test } from "vitest";

import { createScope, operation, resource, tag, type Resource } from "@/main";

const turns = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

/** A resource whose end waits one turn and logs its start and its end. */
const slow = (name: string, log: string[], depends: Record<string, Resource.Handle<string>> = {}) =>
  resource({
    label: `end.${name}`,
    depends,
    factory: (_deps, ctx) => {
      ctx.defer(async () => {
        log.push(`${name} starts`);
        await Promise.resolve();
        log.push(`${name} ends`);
      });
      return name;
    },
  });

test("bug 21: a release with a borrowed instance runs another instance's ends one at a time (ADR 0026 d1)", async () => {
  const log: string[] = [];
  const work = Promise.withResolvers<void>();
  const flushed = Promise.withResolvers<void>();
  const pool = resource({ label: "end.pool", factory: () => "pool" });
  const store = resource({
    label: "end.store",
    depends: { pool },
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("disconnect"));
      ctx.defer(async () => {
        log.push("flush starts");
        await flushed.promise;
        log.push("flush ends");
      });
      return "store";
    },
  });
  const mail = resource({
    label: "end.mail",
    depends: { pool },
    factory: (_deps, ctx) => {
      ctx.defer(() => {});
      return "mail";
    },
  });
  const send = operation({ label: "end.send", depends: { mail }, run: () => work.promise });
  const scope = createScope();

  // 1. The store builds. 2. A run borrows mail. 3. You release the pool under both.
  scope.resolve(store);
  const sent = scope.run(send);
  scope.release(pool);
  // 4. The run ends, so the release starts its ends.
  work.resolve();
  await sent;
  await turns();
  // 5. The store's flush ends.
  flushed.resolve();
  await turns();

  expect(log).toEqual(["flush starts", "flush ends", "disconnect"]);
});

test("bug 21: a borrowed instance ends in its turn, one at a time with the rest of its release", async () => {
  const log: string[] = [];
  const work = Promise.withResolvers<void>();
  const pool = resource({ label: "end.pool", factory: () => "pool" });
  const mail = slow("mail", log, { pool });
  const store = slow("store", log, { pool });
  const send = operation({ label: "end.send", depends: { mail }, run: () => work.promise });
  const scope = createScope();

  // 1. A run borrows mail. 2. The store builds. 3. You release the pool. 4. The run ends.
  const sent = scope.run(send);
  scope.resolve(store);
  scope.release(pool);
  work.resolve();
  await sent;
  await scope.close();

  expect(log).toEqual(["store starts", "store ends", "mail starts", "mail ends"]);
});

test("bug 29: a close after a release waits for every end of that release (README)", async () => {
  const log: string[] = [];
  const pool = resource({ label: "end.pool", factory: () => "pool" });
  const scope = createScope();

  // 1. Three resources build on the pool. 2. You release the pool. 3. You close.
  for (const name of ["users", "orders", "mail"]) scope.resolve(slow(name, log, { pool }));
  scope.release(pool);
  await scope.close();

  expect(log.at(-1)).toBe("users ends");
});

test("bug 22: two dependencies of one resource end one at a time at close (ADR 0026 d1)", async () => {
  const log: string[] = [];
  const db = slow("db", log);
  const cache = slow("cache", log);
  const repo = resource({
    label: "end.repo",
    depends: { db, cache },
    factory: ({ db, cache }) => `${db} and ${cache}`,
  });
  const scope = createScope();

  // 1. The repo builds on both. 2. You close.
  scope.resolve(repo);
  await scope.close();

  expect(log).toEqual(["cache starts", "cache ends", "db starts", "db ends"]);
});

test("bug 22: a close runs a later onClose before an earlier resource's end (ADR 0026 d1, 0063 d6)", async () => {
  const log: string[] = [];
  const db = resource({
    label: "end.db",
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("db"));
      return "db";
    },
  });
  const repo = resource({
    label: "end.repo",
    depends: { db },
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("repo"));
      return "repo";
    },
  });
  const scope = createScope();

  // 1. The db builds. 2. You add an onClose. 3. The repo builds on the db. 4. You close.
  scope.resolve(db);
  scope.onClose(() => void log.push("onClose"));
  scope.resolve(repo);
  await scope.close();

  expect(log).toEqual(["repo", "onClose", "db"]);
});

test("bug 24: a dependency read through a slot tag ends after its dependent (ADR 0063 d4)", async () => {
  const log: string[] = [];
  const work = Promise.withResolvers<void>();
  const flushed = Promise.withResolvers<void>();
  const db = resource({
    label: "end.slot.db",
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("db"));
      return "db";
    },
  });
  const slot = tag<Resource.Handle<string>>({ label: "end.slot" });
  const store = resource({
    label: "end.slot.store",
    depends: { db: slot.required },
    factory: ({ db }) => db,
  });
  const repo = resource({
    label: "end.slot.repo",
    depends: { store },
    factory: (_deps, ctx) => {
      ctx.defer(async () => {
        await flushed.promise;
        log.push("repo");
      });
      return "repo";
    },
  });
  const read = operation({ label: "end.slot.read", depends: { repo }, run: () => work.promise });
  const scope = createScope({ tags: [slot(db)] });

  // 1. A run borrows the repo. 2. You release the store, then the db. 3. The run ends.
  const done = scope.run(read);
  scope.release(store);
  scope.release(db);
  work.resolve();
  await done;
  await turns();
  // 4. The repo's end finishes.
  flushed.resolve();
  await turns();

  expect(log).toEqual(["repo", "db"]);
});

for (const kind of ["optional", "all"] as const) {
  test(`bug 24: a run holds a resource it reads through a slot's ${kind} edge (ADR 0026 d2)`, async () => {
    const log: string[] = [];
    const work = Promise.withResolvers<void>();
    const db = slow("db", log);
    const slot = tag<Resource.Handle<string>>({ label: "end.slot" });
    const read = operation({
      label: "end.slot.read",
      depends: { db: slot[kind] },
      run: async () => {
        await work.promise;
        log.push("run ends");
      },
    });
    const scope = createScope({ tags: [slot(db)] });

    // 1. A run reads the db. 2. You release the db. 3. The run ends.
    const done = scope.run(read);
    scope.release(db);
    await turns();
    work.resolve();
    await done;
    await scope.close();

    expect(log).toEqual(["run ends", "db starts", "db ends"]);
  });
}
