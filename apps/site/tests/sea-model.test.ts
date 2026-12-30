import { exits } from "@tinkered/cli/test";
import { createScope, withRemoteDataServer } from "@tinkered/core";
import type { Scope } from "@tinkered/core";
import { makeTestClock, makeTestRandom, memory } from "@tinkered/core/testing";
import * as fc from "fast-check";
import { expect, test } from "vite-plus/test";

import { ocean } from "@/play/starter/ocean";
import { sea } from "@/sea/contract";
import { seaOps } from "@/sea/ops.server";
import { tide } from "@/sea/tide";

import { look, press, take, wait } from "./models/sea";
import type { Limits, Sea } from "./models/sea";

// Model-based test (fast-check `commands`): random runs of presses, waits and late tabs in two
// rooms, on the real capsules over `memory`. After each one, the server's waves and what each tab
// shows must equal the model's (`./models/sea`). Here a message arrives at once; the ways it can
// be late are the search of `./models/sea.tla.ts`.

const limits: Limits = { life: 3600, keep: 4000, most: 64 };
const file = process.env.TINKER_EXITS;
const frames = { requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined };

/** Each tab's clock is off from the server's by its own number, as two machines are. */
const tabs = {
  ana: { room: "bay", clock: 1_000 },
  bo: { room: "bay", clock: 90_000 },
  cy: { room: "cove", clock: 50_000 },
} as const;

type Name = keyof typeof tabs;
const names: readonly Name[] = ["ana", "bo", "cy"];
const rooms = ["bay", "cove"] as const;

const zero = 50_000;

const openSea = async () => {
  const clock = makeTestClock({ now: zero });
  const server = await createScope({
    clock,
    capsules: [
      exits({ file }),
      sea.board({ serve: withRemoteDataServer() }),
      sea.api({ implement: seaOps }),
      memory.server({ services: [sea.board, sea.api] }),
    ],
  }).ready;
  const open = new Map<Name, { scope: Scope.Handle; clock: typeof clock }>();
  let past = 0;

  const join = async (me: Name) => {
    const own = makeTestClock({ now: tabs[me].clock + past });
    const scope = await createScope({
      clock: own,
      random: makeTestRandom({ seed: names.indexOf(me) + 1 }),
      capsules: [
        exits({ file }),
        memory.client({ peer: server }),
        sea.board({ read: memory.client }),
        sea.api({ remote: memory.client }),
        ocean({ cols: 9, rows: 9, frames }),
        tide({ room: tabs[me].room }),
      ],
    }).ready;
    open.set(me, { scope, clock: own });
  };

  const pass = (ms: number) => {
    past += ms;
    clock.advance(ms);
    for (const tab of open.values()) tab.clock.advance(ms);
  };

  /** The server's rooms and each tab's waves, with every time on the server's clock from zero. */
  const held = () => ({
    rooms: rooms.map((room) =>
      server
        .resolve(sea.board.waves.where({ room }))
        .get()
        .map(({ x, at }) => ({ x, at: at - zero })),
    ),
    shown: [...open].map(([me, { scope }]) =>
      scope
        .resolve(ocean.waves)
        .get()
        .map(({ x, start }) => ({ x, start: start - tabs[me].clock })),
    ),
  });

  const close = async () => {
    for (const { scope } of open.values()) await scope.close();
    await server.close();
  };

  return { join, pass, held, open, close };
};

type Real = Awaited<ReturnType<typeof openSea>>;
/** One model sea per room, and the tabs in the order they came. */
type Model = { seas: Record<string, Sea>; came: Name[]; pressed: number };

const seaOf = (model: Model, me: Name) => model.seas[tabs[me].room] ?? empty;
const empty: Sea = { now: 0, room: [], tabs: {} };

const expected = (model: Model) => ({
  rooms: rooms.map((room) => (model.seas[room] ?? empty).room.map(({ x, at }) => ({ x, at }))),
  shown: model.came.map((me) =>
    (seaOf(model, me).tabs[me]?.shown ?? []).map(({ x, start }) => ({ x, start })),
  ),
});

/** The link is quick, but not instant: waits until the two agree, then says how they differ. */
const same = async (model: Model, real: Real) => {
  const want = expected(model);
  const end = Date.now() + 1000;
  while (Date.now() < end && JSON.stringify(real.held()) !== JSON.stringify(want)) {
    await new Promise((r) => setTimeout(r, 1));
  }

  expect(real.held()).toEqual(want);
};

type Command = fc.AsyncCommand<Model, Real>;

const joins = (me: Name): Command => ({
  check: (model) => !model.came.includes(me),
  run: async (model, real) => {
    model.came.push(me);
    model.seas[tabs[me].room] = look(seaOf(model, me), me, limits);
    await real.join(me);
    await same(model, real);
  },
  toString: () => `${me} joins`,
});

/**
 * One press, or a quick run of them: a full room drops its oldest. A run is shorter than a room
 * is deep. In a longer one, the server can drop a wave before a slow tab has seen it, and that tab
 * then never shows it.
 */
const presses = (me: Name, count: number): Command => ({
  check: (model) => model.came.includes(me),
  run: async (model, real) => {
    const { room } = tabs[me];
    for (let i = 0; i < count; i++) {
      const wave = { id: `w${model.pressed}`, x: model.pressed % 60 };
      model.pressed += 1;
      let next = take(press(seaOf(model, me), me, wave), me, limits);
      for (const other of model.came) {
        if (tabs[other].room === room) next = look(next, other, limits);
      }

      // Any press clears the old waves of every room.
      for (const [name, sea] of Object.entries(model.seas)) {
        const kept = sea.room.filter((w) => sea.now - w.at <= limits.keep);
        model.seas[name] = { ...sea, room: kept };
      }
      model.seas[room] = next;
      const input = { x: wave.x, y: 0, hue: 7 };
      await Promise.resolve(real.open.get(me)?.scope.run(ocean.press, { input }));
    }
    await same(model, real);
  },
  toString: () => `${me} presses ${count}`,
});

const waits = (ms: number): Command => ({
  check: () => true,
  run: async (model, real) => {
    for (const room of rooms) model.seas[room] = wait(model.seas[room] ?? empty, ms);
    real.pass(ms);
    await same(model, real);
  },
  toString: () => `${ms} ms pass`,
});

const who = fc.constantFrom(...names);

const count = fc.oneof(
  { weight: 5, arbitrary: fc.constant(1) },
  { weight: 1, arbitrary: fc.integer({ min: 20, max: 40 }) },
);

const commands = [
  who.map(joins),
  fc.tuple(who, count).map(([me, n]) => presses(me, n)),
  fc.nat({ max: 5000 }).map(waits),
];

test("any run of presses, waits and late tabs: each tab shows each live wave once, at its real age", async () => {
  await fc.assert(
    fc.asyncProperty(fc.commands(commands, { maxCommands: 40, size: "max" }), async (cmds) => {
      const real = await openSea();
      const model: Model = { seas: {}, came: [], pressed: 0 };
      try {
        await fc.asyncModelRun(() => ({ model, real }), cmds);
      } finally {
        await real.close();
      }
    }),
    { numRuns: 50 },
  );
}, 30_000);
