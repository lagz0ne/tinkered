import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, expect, test } from "vite-plus/test";

import { check } from "@/index";

/**
 * ADR 0205: a named function inside a passing function passes `tinker/plain` when it holds
 * state of a function around it, and may be called by name. The guard of ADR 0149 reads a
 * closure the same way.
 */

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** Check a fresh app folder that holds only these files; answer `path:line what` per finding, sorted. */
function plainIn(files: Record<string, string[]>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-closure-"));
  folders.push(folder);
  for (const [path, lines] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), lines.join("\n"));
  }

  return check(folder)
    .findings.filter(({ rule }) => rule === "tinker/plain")
    .map(({ path, line, what }) => `${path}:${line} ${what}`)
    .sort();
}

/**
 * An operation whose `run` reads a dep, `items`, and the input. The body starts at line 7. Each
 * closure under test reads one name, so each kind of state is checked on its own.
 */
function inRun(body: string[]) {
  return [
    `import { data, operation } from "@tinkered/core";`,
    `const items = data<readonly { id: string; on: boolean }[]>({ label: "p.items", initial: [] });`,
    `export const op = operation({`,
    `  label: "p.op",`,
    `  depends: { items: items.controller },`,
    `  run: ({ items }, { input }: { input: string }) => {`,
    ...body.map((line) => `    ${line}`),
    `  },`,
    `});`,
  ];
}

const helper = (at: string, site: string) => `${at} a helper, called by name at ${site}`;

test("a closure that holds state passes, called only by name; outside a passing function it stays a finding (#134)", () => {
  const hits = plainIn({
    "src/issue.ts": inRun([
      `const live = () => items.get().filter((one) => one.id === input && one.on);`,
      `return live().length + live().length;`,
    ]),
    "src/rows.ts": inRun([
      `const rows = items.get();`,
      `const live = () => rows.filter((one) => one.on);`,
      `return live().length + input.length;`,
    ]),
    "src/chain.ts": inRun([
      `const inner = () => input.length;`,
      `const outer = () => inner() + 1;`,
      `return outer() + items.get().length;`,
    ]),
    "src/queue.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const queue = resource({`,
      `  label: "p.queue",`,
      `  factory: (_deps, ctx) => {`,
      `    let failed = false;`,
      `    let retryAt = 0;`,
      `    const waiting = () => failed && ctx.clock.currentTimeMillis() < retryAt;`,
      `    return { send: () => { failed = !waiting(); retryAt += 1; return waiting(); } };`,
      `  },`,
      `});`,
    ],
    "src/seen.ts": inRun([
      `const seen: string[] = [];`,
      `const note = (id: string) => seen.push(id);`,
      `return note(input) + note(input) + items.get().length;`,
    ]),
    "src/outer.ts": [
      `export function outer(seed: number) {`,
      `  const inner = () => seed + 1;`,
      `  return inner();`,
      `}`,
    ],
    "src/bump.ts": [`let count = 0;`, `export const bump = () => ++count;`],
  });

  expect(hits).toEqual([
    "src/bump.ts:2 a plain function",
    "src/outer.ts:1 a plain function",
    "src/outer.ts:2 a plain function",
  ]);
});

test("each kind of state makes a closure: a parameter, a local that is not a const, a made value, what is made from one, this", () => {
  const hits = plainIn({
    "src/params.ts": [
      `import { data, operation } from "@tinkered/core";`,
      `const items = data<readonly string[]>({ label: "p.items", initial: [] });`,
      `export const plainCtx = operation({`,
      `  label: "p.ctx",`,
      `  run: (_deps, ctx: { input: string }) => {`,
      `    const who = () => ctx.input;`,
      `    return who();`,
      `  },`,
      `});`,
      `export const shaped = operation({`,
      `  label: "p.shaped",`,
      `  depends: { items: items.controller },`,
      `  run: ({ items }, { input: [first] }: { input: [string] }) => {`,
      `    const head = () => first;`,
      `    const all = () => items.get();`,
      `    return head() + all().length;`,
      `  },`,
      `});`,
    ],
    "src/locals.ts": inRun([
      `let count = 0;`,
      `const list: string[] = [];`,
      `const box = { n: 0 };`,
      `const map = new Map<string, number>();`,
      `const text = String(1);`,
      `const size = list.length;`,
      "const tagged = String.raw`a`;",
      `function made() {`,
      `  return box.n;`,
      `}`,
      `const counted = () => count;`,
      `const listed = () => list;`,
      `const mapped = () => map.size;`,
      `const texted = () => text;`,
      `const sized = () => size;`,
      `const viaMade = () => made();`,
      `const taggedRead = () => tagged;`,
      `return [counted(), listed(), mapped(), texted(), sized(), viaMade(), taggedRead(), input, items].length;`,
    ]),
    "src/late.ts": [
      `import { operation } from "@tinkered/core";`,
      `export const late = operation({`,
      `  label: "p.late",`,
      `  run: async () => {`,
      `    const got = await 1;`,
      `    const read = () => got;`,
      `    return read();`,
      `  },`,
      `});`,
    ],
    "src/self.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const self = resource({`,
      `  label: "p.self",`,
      `  factory: function () {`,
      `    const me = () => this;`,
      `    return me();`,
      `  },`,
      `});`,
    ],
  });

  expect(hits).toEqual([]);
});

test("a const of a constant is no state: a literal, literals joined by operators, another name for a top-level name", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const K = 2;`,
      `const limit = 60 * 1000;`,
      `const parse = parseInt;`,
      `const twice = (n: number) => n * K;`,
      `const over = (n: number) => n > limit;`,
      `const size = (text: string) => parse(text) + 1;`,
      `const kept = (n: number) => n * K;`,
      `const capped = (n: number) => n > limit;`,
      `const parsed = (text: string) => parse(text);`,
      `[1].map(kept).map(capped);`,
      `[input].map(parsed);`,
      `return [twice(1), over(1), size(input), kept(1), capped(1), parsed(input), items].length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:10 a plain function",
    "src/a.ts:11 a plain function",
    "src/a.ts:12 a plain function",
    helper("src/a.ts:13", "src/a.ts:18"),
    helper("src/a.ts:14", "src/a.ts:18"),
    helper("src/a.ts:15", "src/a.ts:18"),
  ]);
});

test("a read counts only when the body uses the value: not alone as a statement, under void, in a type, as a key, in a default, or its own name", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const stated = (a: number) => {`,
      `  input;`,
      `  return a;`,
      `};`,
      `const voided = (a: number) => {`,
      `  void input;`,
      `  return a;`,
      `};`,
      `const typed = (value: typeof input) => value;`,
      `const keyed = () => ({ input: 1 });`,
      `const defaulted = (a: number, b = input.length) => a + b;`,
      `const own = (input: string) => input.length;`,
      `const handedStated = (a: number) => {`,
      `  input;`,
      `  return a;`,
      `};`,
      `const handedVoided = (a: number) => {`,
      `  void input;`,
      `  return a;`,
      `};`,
      `const viaDefault = () => defaulted(1);`,
      `[1].map(handedStated).map(handedVoided);`,
      `return [stated(1), voided(1), typed("a"), keyed(), defaulted(1), own(input), handedStated(1), handedVoided(1), viaDefault(), items].length;`,
    ]),
    "src/self.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const self = resource({`,
      `  label: "p.self",`,
      `  factory: function () {`,
      `    const idle = () => {`,
      `      this;`,
      `      return 1;`,
      `    };`,
      `    return idle();`,
      `  },`,
      `});`,
    ],
  });

  expect(hits).toEqual([
    "src/a.ts:11 a plain function",
    "src/a.ts:15 a plain function",
    "src/a.ts:16 a plain function",
    "src/a.ts:17 a plain function",
    "src/a.ts:18 a plain function",
    helper("src/a.ts:19", "src/a.ts:29"),
    helper("src/a.ts:23", "src/a.ts:29"),
    "src/a.ts:27 a plain function",
    "src/a.ts:7 a plain function",
    "src/self.ts:5 a plain function",
  ]);
});

test("the guard of ADR 0149 reads a closure the same way: a kept or owned function that reads only a constant, or a name it throws away, is a helper", () => {
  const hits = plainIn({
    "src/page.tsx": [
      `import { useCallback } from "react";`,
      `export function Page({ step }: { step: number }) {`,
      `  const LIMIT = 10;`,
      `  const capped = useCallback((a: number) => Math.min(a, LIMIT), []);`,
      `  const quiet = useCallback((a: number) => {`,
      `    void step;`,
      `    return a;`,
      `  }, [step]);`,
      `  const stepped = useCallback((a: number) => a + step, [step]);`,
      `  return <p>{capped(1) + quiet(1) + stepped(1)}</p>;`,
      `}`,
    ],
    "src/talk.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const talk = resource({`,
      `  label: "talk",`,
      `  factory: () => {`,
      `    const SEP = ", ";`,
      `    let sent = 0;`,
      `    const owned = {`,
      `      join: (parts: string[]) => parts.join(SEP),`,
      `      count: () => ++sent,`,
      `      send: (parts: string[]) => owned.join(parts) + owned.count(),`,
      `    };`,
      `    return owned;`,
      `  },`,
      `});`,
    ],
  });

  expect(hits).toEqual([
    helper("src/page.tsx:4", "src/page.tsx:10"),
    helper("src/page.tsx:5", "src/page.tsx:10"),
    helper("src/talk.ts:8", "src/talk.ts:10"),
  ]);
});

test("a function inside a run that holds no state stays a plain function, as before", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const add = (a: number, b: number) => a + b;`,
      `const one = () => 1;`,
      `const two = () => one() + 1;`,
      `const pair = () => [1, 2];`,
      `const first = () => pair()[0];`,
      `return add(1, 2) + two() + first() + input.length + items.get().length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:10 a plain function",
    "src/a.ts:11 a plain function",
    "src/a.ts:7 a plain function",
    "src/a.ts:8 a plain function",
    "src/a.ts:9 a plain function",
  ]);
});

test("the check lets through what syntax cannot see: a read into a local nothing uses, a value times zero, a const list of constants (ADR 0205)", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const add = (a: number, b: number) => {`,
      `  const unused = input;`,
      `  return a + b;`,
      `};`,
      `const zero = (a: number) => a + 0 * input.length;`,
      `const table = [1, 2];`,
      `const pick = (n: number) => table[n] ?? 0;`,
      `return add(1, 2) + zero(1) + pick(input.length) + items.get().length;`,
    ]),
  });

  expect(hits).toEqual([]);
});

test("a loop's variable, a catch name, a var, a using and an await using are locals that are not a const: state", () => {
  const hits = plainIn({
    "src/a.ts": [
      `import { operation } from "@tinkered/core";`,
      `const stack = new DisposableStack();`,
      `export const edges = operation({`,
      `  label: "p.edges",`,
      `  run: async (_deps, { input }: { input: string }) => {`,
      `    const out: unknown[] = [];`,
      `    for (const id of ["a"]) {`,
      `      const shout = () => id + "!";`,
      `      out.push(shout());`,
      `    }`,
      `    for (let at = 0; at < 1; at += 1) {`,
      `      const next = () => at + 1;`,
      `      out.push(next());`,
      `    }`,
      `    try {`,
      `      out.push(JSON.parse(input));`,
      `    } catch (error) {`,
      `      const why = () => String(error);`,
      `      out.push(why());`,
      `    }`,
      `    var seed = 1;`,
      `    const grow = () => seed * 2;`,
      `    using held = stack;`,
      `    const holding = () => held.disposed;`,
      `    await using later = stack;`,
      `    const waiting = () => later.disposed;`,
      `    return [...out, grow(), holding(), waiting()].length;`,
      `  },`,
      `});`,
    ],
  });

  expect(hits).toEqual([]);
});

test("a function declared below its first use, and two that call each other, hold state when one of them reads state", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const twice = () => size() * 2;`,
      `function size() {`,
      `  return input.length;`,
      `}`,
      `const thrice = () => one() * 3;`,
      `function one() {`,
      `  return 1;`,
      `}`,
      `const even = (n: number): boolean => n === 0 || odd(n - 1);`,
      `const odd = (n: number): boolean => n !== 0 && even(n - 1);`,
      `const ping = (n: number): number => (n > input.length ? n : pong(n + 1));`,
      `const pong = (n: number): number => ping(n + 1);`,
      `return twice() + thrice() + Number(even(2)) + ping(0) + items.get().length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:11 a plain function",
    "src/a.ts:12 a plain function",
    "src/a.ts:15 a plain function",
    "src/a.ts:16 a plain function",
  ]);
});

test("a template that reads state is a read; a template, a ternary or a regex of literals is a constant", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      "const label = () => `${input}!`;",
      "const VERSION = `v${1}`;",
      `const versioned = () => VERSION;`,
      `const mode = 1 > 0 ? "a" : "b";`,
      `const moded = () => mode;`,
      `const word = /\\w+/g;`,
      `const words = (text: string) => text.match(word);`,
      `return [label(), versioned(), moded(), words(input), items].length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:11 a plain function",
    "src/a.ts:13 a plain function",
    "src/a.ts:9 a plain function",
  ]);
});

test("a class method inside a run holds state when it reads this; one that reads only its parameters is a finding", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `class Counter {`,
      `  n = input.length;`,
      `  bump() {`,
      `    this.n += 1;`,
      `    return this.n;`,
      `  }`,
      `  plain(a: number) {`,
      `    return a + 1;`,
      `  }`,
      `}`,
      `const counter = new Counter();`,
      `return counter.bump() + counter.plain(1) + items.get().length;`,
    ]),
  });

  expect(hits).toEqual(["src/a.ts:13 a plain function"]);
});
