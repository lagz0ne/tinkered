import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import type { Scope } from "@tinkered/core";
import * as fc from "fast-check";
import { expect, test } from "vite-plus/test";

import { play } from "@/play";
import { addFile, back, closeFile, forward, open, renameFile, reset, track } from "@/play/ops";
import { files, nav } from "@/play/state";

import { answer, library } from "./models/play";
import type { Call, Desk, Out } from "./models/play";

// Model-based test (fast-check `commands`): random runs of what a visitor does to the tabs. After
// each action the page's answer, its tabs and its history must equal the model's
// (`./models/play`). A run that fails is cut to its shortest form and printed with its seed.

type Model = { desk: Desk };

/** Makes this call for real. */
const act = (scope: Scope.Handle, call: Call): Out => {
  switch (call.op) {
    case "add":
      return scope.run(addFile);
    case "close":
      return scope.run(closeFile, { input: call.file });
    case "rename":
      return scope.run(renameFile, { input: { from: call.from, to: call.to } });
    case "open":
      return scope.run(open, { input: { file: call.file, offset: call.offset } });
    case "track": {
      const { file } = scope.controller(nav).get().place;
      scope.run(track, { input: { file, offset: call.offset } });
      return undefined;
    }
    case "back":
      return scope.run(back);
    case "forward":
      return scope.run(forward);
  }
};

/** The page's cells, in the model's shape. */
const held = (scope: Scope.Handle): Desk => {
  const { place, back, forward } = scope.controller(nav).get();
  return {
    tabs: scope
      .controller(files)
      .get()
      .map((f) => f.name),
    trail: [...back, place, ...[...forward].reverse()],
    at: back.length,
  };
};

const nth = fc.nat({ max: 12 });
const offset = fc.nat({ max: 99 });

/** A file that is there when the call's turn comes; at times one that is not. */
const pick = (desk: Desk, at: number) => [...desk.tabs, ...library, "nowhere.ts"][at] ?? "main.tsx";

type Plan = (desk: Desk) => Call;

/** One plan of each call: a call with no line here is a type error. */
const plans: Record<Call["op"], fc.Arbitrary<Plan>> = {
  add: fc.constant(() => ({ op: "add" })),
  close: nth.map((at) => (desk) => ({ op: "close", file: pick(desk, at) })),
  rename: fc
    .tuple(nth, fc.oneof(nth, fc.constantFrom("a.ts", "b.ts")))
    .map(([at, to]) => (desk) => ({
      op: "rename",
      from: pick(desk, at),
      to: typeof to === "string" ? to : pick(desk, to),
    })),
  open: fc.tuple(nth, offset).map(([at, offset]) => (desk) => ({
    op: "open",
    file: pick(desk, at),
    offset,
  })),
  track: offset.map((offset) => () => ({ op: "track", offset })),
  back: fc.constant(() => ({ op: "back" })),
  forward: fc.constant(() => ({ op: "forward" })),
};

const command = (plan: Plan): fc.Command<Model, Scope.Handle> => {
  let shown = "";
  return {
    check: () => true,
    run: (model, scope) => {
      const call = plan(model.desk);
      shown = JSON.stringify(call);
      const [out, desk] = answer(model.desk, call);
      model.desk = desk;

      expect(act(scope, call)).toEqual(out);
      expect(held(scope)).toEqual(desk);
    },
    toString: () => shown,
  };
};

const commands = Object.values(plans).map((plan) => plan.map(command));

test("any run of actions: the tabs and the history are what a list with a finger on it would be", async () => {
  await fc.assert(
    fc.asyncProperty(fc.commands(commands, { maxCommands: 60, size: "max" }), async (cmds) => {
      const store = { getItem: () => null, setItem: () => undefined };
      const scope = await createScope({
        capsules: [
          exits({ file: process.env.TINKER_EXITS }),
          play({ storage: store, debounce: 5, wasm: null, inbox: new EventTarget() }),
        ],
      }).ready;
      scope.run(reset);
      try {
        fc.modelRun(() => ({ model: { desk: held(scope) }, real: scope }), cmds);
      } finally {
        await scope.close();
      }
    }),
  );
}, 30_000);
