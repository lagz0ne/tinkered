import { expect, expectTypeOf, test } from "vitest";

// ADR 0177: a marker is a tag with `on`. It is a fact for the unit kinds it names.
import { withCapsules, capsule, createScope, data, operation, resource, tag, type Tag } from "@/index";

type Move = { table: string; to: string };

const move = tag<Move, "operation">({ label: "world.move", on: ["operation"] });

const state = tag({
  label: "world.state",
  on: ["data", "resource"],
  parse: (raw: unknown): string => String(raw),
});

const plain = tag<string>({ label: "plain" });

const claim = operation({
  label: "queue.claim",
  tags: [move({ table: "queue", to: "claimed" }), plain("a tag's fact still fits")],
  run: () => "claimed",
});

const requests = data({ label: "queue.requests", initial: 0, tags: [state("waiting")] });
const store = resource({ label: "queue.store", tags: [state("open")], factory: () => 1 });

const seen = data<unknown[]>({ label: "world.seen", initial: [] });
const note = { role: "state", explain: "Each move a run carried" } as const;

const world = capsule({
  label: "world",
  exports: { seen },
  govern: { move },
  hooks: {
    run(event) {
      const fact = event.target.tags?.find((each) => each.tag === move);
      if (fact) event.load(seen, note).update((list) => [...list, fact.value]);

      return event.next();
    },
  },
});

const queue = capsule({ label: "queue", exports: { claim, requests, store } });

test("a hook reads the marker of the operation that runs, by the marker itself", async () => {
  const w = world();
  const q = queue();
  const app = await createScope({ capsules: withCapsules([w, q]) }).ready;

  await app.run(q.claim);

  expect(app.resolve(w.seen).get()).toEqual([{ table: "queue", to: "claimed" }]);
});

test("a marker fits only the unit kinds it names, and nothing binds or reads it", () => {
  const made = move({ table: "queue", to: "claimed" });

  expectTypeOf(made).toExtend<Tag.Facts<"operation">>();
  expectTypeOf(made).not.toExtend<Tag.Facts<"data">>();
  expectTypeOf(state("open")).not.toExtend<Tag.Facts<"operation">>();
  expectTypeOf(made).not.toExtend<Tag.Bindings>();
  expectTypeOf(plain("x")).toExtend<Tag.Facts<"resource">>();
  expectTypeOf(move).not.toHaveProperty("required");
  expectTypeOf(state).parameter(0).toEqualTypeOf<string>();
});
