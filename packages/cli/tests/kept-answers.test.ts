import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, expect, test, vi } from "vitest";

import type { Kept } from "@/test";

// The proof of a kept answer (ADR 0220), in the process of an app's tests: `tinker check` names
// the answers in a file, and each run whose answer changed on its own is a line in another.

const folder = mkdtempSync(join(tmpdir(), "tinker-kept-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** A shop with `answers` kept, and the lines its tests' runs left. The capsule reads its env once, at load. */
async function shopOf(name: string, answers: Omit<Kept, "to">) {
  const list = join(folder, `${name}.json`);
  const to = join(folder, `${name}.tsv`);
  writeFileSync(list, JSON.stringify({ ...answers, to } satisfies Kept));

  vi.resetModules();
  vi.stubEnv("TINKER_KEPT", list);
  vi.stubEnv("TINKER_READS", join(folder, `${name}-reads.tsv`));
  const { exits } = await import("@/test");
  vi.unstubAllEnvs();

  const { createScope, operation } = await import("@tinkered/core");
  let stock = 1;
  const count = operation({ label: "shop.count", run: () => stock });
  const total = operation({
    label: "shop.total",
    depends: { count },
    run: ({ count }) => count.run() * 2,
  });
  const buy = operation({ label: "shop.buy", run: () => void (stock += 1) });
  const app = createScope({ capsules: [exits()] });
  return {
    app,
    count,
    total,
    buy,
    /** A change no operation makes. */
    steal: () => (stock = 0),
    lines: () => (existsSync(to) ? readFileSync(to, "utf8").trimEnd().split("\n") : []),
  };
}

const answers = {
  keeps: { "shop.count": ["stock"], "shop.total": ["stock"] },
  writes: { "shop.buy": ["stock"] },
};

test("an answer that changes after a write the graph knows leaves no line", async () => {
  const { app, count, buy, lines } = await shopOf("known", answers);

  expect(await app.run(count)).toBe(1);
  await app.run(buy);
  expect(await app.run(count)).toBe(2);
  expect(lines()).toEqual([]);
});

test("an answer that changes on its own is a line, with the test's call it was under", async () => {
  const { app, total, steal, lines } = await shopOf("own", answers);

  expect(await app.run(total)).toBe(2);
  steal();
  expect(await app.run(total)).toBe(0);

  const here = expect.stringMatching(/^shop\.(?:count|total)\t.*kept-answers\.test\.ts:\d+$/);
  expect(lines()).toEqual([here, here]);
  expect(lines().map((line) => line.split("\t")[0])).toEqual(["shop.count", "shop.total"]);
});

test("an answer the build does not keep is not compared", async () => {
  const { app, count, steal, lines } = await shopOf("unkept", { ...answers, keeps: {} });

  expect(await app.run(count)).toBe(1);
  steal();
  expect(await app.run(count)).toBe(0);
  expect(lines()).toEqual([]);
});
