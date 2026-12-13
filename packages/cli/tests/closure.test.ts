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
      `count += 1;`,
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

test("a read counts only when the body uses the value: not alone as a statement (in parens or a cast too), under void, in a type, as a key, in a default, or its own name", () => {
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
      `const typed = () => { const v: typeof input = "a"; return v; };`,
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
    "src/wrapped.ts": inRun([
      `const parens = (a: number) => {`,
      `  (input);`,
      `  return a;`,
      `};`,
      `const bang = (a: number) => {`,
      `  input!;`,
      `  return a;`,
      `};`,
      `const cast = (a: number) => {`,
      `  input as never;`,
      `  return a;`,
      `};`,
      `const fits = (a: number) => {`,
      `  input satisfies string;`,
      `  return a;`,
      `};`,
      `const voided = (a: number) => {`,
      `  void (input);`,
      `  return a;`,
      `};`,
      `return [parens(1), bang(1), cast(1), fits(1), voided(1), items].length;`,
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
    "src/wrapped.ts:11 a plain function",
    "src/wrapped.ts:15 a plain function",
    "src/wrapped.ts:19 a plain function",
    "src/wrapped.ts:23 a plain function",
    "src/wrapped.ts:7 a plain function",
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

test("a loop's variable, a catch name, a var assigned again, a using and an await using are state", () => {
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
      `    seed *= 2;`,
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

test("a class method inside a run that reads only its own this and its parameters is a finding", () => {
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

  expect(hits).toEqual(["src/a.ts:13 a plain function", "src/a.ts:9 a plain function"]);
});

test("a name that reads no value is no read: a label, a break or continue label, a lowercase JSX tag, a declaration's own name, new.target", () => {
  const hits = plainIn({
    "src/field.tsx": [
      `import { useState } from "react";`,
      `export function Field() {`,
      `  const [input, setInput] = useState("");`,
      `  const field = () => <input />;`,
      `  const closed = () => <input></input>;`,
      `  const Tag = input ? "b" : "i";`,
      `  const shown = () => <Tag />;`,
      `  return <p onClick={() => setInput("a")}>{field()}{closed()}{shown()}</p>;`,
      `}`,
    ],
    "src/a.ts": inRun([
      `const target = items.get();`,
      `const labeled = (a: number) => {`,
      `  input: for (;;) break input;`,
      `  return a;`,
      `};`,
      `const looped = (a: number) => {`,
      `  input: for (;;) {`,
      `    continue input;`,
      `  }`,
      `};`,
      `const fielded = () => new (class { input = 1; })().input;`,
      `const accessed = () => new (class { get input() { return 1; } })().input;`,
      `const classed = () => { class input {} return 1; };`,
      `const named = () => [1].map(function input(n: number) { return n; }).length;`,
      `const enumed = () => { enum input { a } return 1; };`,
      `const membered = () => { enum Kind { input } return Kind.input; };`,
      `const made = function () { return new.target; };`,
      `const classNamed = () => { const C = class input {}; return [C].length; };`,
      `return [target, labeled(1), looped(1), fielded(), accessed(), classed(), named(), enumed(), membered(), made(), classNamed(), input].length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:12 a plain function",
    "src/a.ts:17 a plain function",
    "src/a.ts:18 a plain function",
    "src/a.ts:18 a plain function",
    "src/a.ts:19 a plain function",
    "src/a.ts:20 a plain function",
    "src/a.ts:21 a plain function",
    "src/a.ts:22 a plain function",
    "src/a.ts:23 a plain function",
    "src/a.ts:24 a plain function",
    "src/a.ts:8 a plain function",
    "src/field.tsx:4 a plain function",
    "src/field.tsx:5 a plain function",
  ]);
});

test("inside a callback, the nearest function that declares a name decides whether it is state", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const made = [1].map(() => {`,
      `  const n = input.length;`,
      `  const g = () => n;`,
      `  return g() + g();`,
      `});`,
      `const shadowed = [1].map(() => {`,
      `  const input = "x";`,
      `  const n = input;`,
      `  const g = () => n;`,
      `  return g() + g();`,
      `});`,
      `const direct = [1].map(() => {`,
      `  const input = "x";`,
      `  const g = () => input;`,
      `  return g() + g();`,
      `});`,
      `const reached = [1].map(() => {`,
      `  const g = () => input;`,
      `  return g() + g();`,
      `});`,
      `const K = 2;`,
      `const keyed = [1].map((K) => {`,
      `  const g = () => K;`,
      `  return g() + g();`,
      `});`,
      `return [made, shadowed, direct, reached, keyed, items].length;`,
    ]),
  });

  expect(hits).toEqual(["src/a.ts:15 a plain function", "src/a.ts:20 a plain function"]);
});

test("a name an inner callback declares hides the outer one only inside that callback", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const live = () => items.get().filter((items) => items.on);`,
      `const sizes = () => ["a"].map((input) => input.length);`,
      `return live().length + sizes().length + input.length;`,
    ]),
  });

  expect(hits).toEqual(["src/a.ts:8 a plain function"]);
});

test("a let or var that nothing assigns again is read as a const of its value (ESLint prefer-const)", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `let K = 2;`,
      `const twice = (n: number) => n * K;`,
      `let step = 1;`,
      `const bump = () => {`,
      `  step += 1;`,
      `};`,
      `const stepped = (n: number) => n + step;`,
      `let size = input.length;`,
      `const sized = () => size;`,
      `let M = 3;`,
      `const other = () => {`,
      `  let M = 0;`,
      `  M += 1;`,
      `  return M;`,
      `};`,
      `const scaled = (n: number) => n * M;`,
      `let L = 2;`,
      `const timesL = (n: number) => L * n;`,
      `const inL = (o: object) => L in o;`,
      `const minusL = () => -L;`,
      `let [u, v] = "ab";`,
      `u = "c";`,
      `const readV = () => v;`,
      `return [twice(1), bump(), stepped(1), sized(), other(), scaled(1), timesL(1), inL({}), minusL(), u, readV(), items].length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:17 a plain function",
    "src/a.ts:22 a plain function",
    "src/a.ts:24 a plain function",
    "src/a.ts:25 a plain function",
    "src/a.ts:26 a plain function",
    "src/a.ts:8 a plain function",
  ]);
});

test("each way to assign again makes a let state: =, a compound form, ++ and --, a destructuring target, a for in or for of variable", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `let a = 1;`,
      `a = 2;`,
      `let b = 1;`,
      `b ??= 2;`,
      `let c = 1;`,
      `c++;`,
      `let d = 1;`,
      `--d;`,
      `let e = 1;`,
      `[e] = [2];`,
      `let f = 1;`,
      `({ f } = { f: 2 });`,
      `let g = 1;`,
      `({ x: g } = { x: 2 });`,
      `let h = 1;`,
      `[h = 3] = [];`,
      `let i = 1;`,
      `[...i] = [];`,
      `let j = 1;`,
      `for (j of [2]);`,
      `let k = "a";`,
      `for (k in {});`,
      `let l = 1;`,
      `l ^= 2;`,
      `let m = 1;`,
      `({ ...m } = {});`,
      `let p = 1;`,
      `(p) = 2;`,
      `const ra = () => a;`,
      `const rb = () => b;`,
      `const rc = () => c;`,
      `const rd = () => d;`,
      `const re = () => e;`,
      `const rf = () => f;`,
      `const rg = () => g;`,
      `const rh = () => h;`,
      `const ri = () => i;`,
      `const rj = () => j;`,
      `const rk = () => k;`,
      `const rl = () => l;`,
      `const rm = () => m;`,
      `const rp = () => p;`,
      `return [ra(), rb(), rc(), rd(), re(), rf(), rg(), rh(), ri(), rj(), rk(), rl(), rm(), rp(), input, items].length;`,
    ]),
  });

  expect(hits).toEqual([]);
});

test("this counts only as the this of a function around: an arrow in a method passes; a method's or function's own this does not", () => {
  const hits = plainIn({
    "src/tally.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const tally = resource({`,
      `  label: "p.tally",`,
      `  factory: () => ({`,
      `    n: 0,`,
      `    count() {`,
      `      const add = () => this.n + 1;`,
      `      const odd = () => [1].map(function (n: number) { return this ?? n; }).length;`,
      `      return add() + add() + odd();`,
      `    },`,
      `  }),`,
      `});`,
    ],
    "src/a.ts": inRun([
      `const fmt = { unit: "kg", show(n: number) { return n + this.unit; } };`,
      `function f(this: unknown, n: number) { return [this, n][1]; }`,
      `return [fmt.show(1), f.call(null, 1), input, items].length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:7 a plain function in an object, `{ key: fn }`",
    "src/a.ts:8 a plain function",
    "src/tally.ts:8 a plain function",
  ]);
});

test("a type, an interface, a type parameter, a class or an enum that a body declares is not a read of the outer name", () => {
  const hits = plainIn({
    "src/a.ts": inRun([
      `const aliased = (n: number) => { type input = number; return n * 2; };`,
      `const declared = (n: number) => { interface input { a: number } return n * 2; };`,
      `const generic = (n: number) => [n].map(<input,>(x: input) => x)[0] * 2;`,
      `const classed = (n: number) => { class input {} return [new input(), n * 2][1]; };`,
      `const enumed = (n: number) => { enum input { a } return n * input.a; };`,
      `const outerClass = (n: number) => { class input { v = 2 } const g = () => new input().v; return g() + g() + n * items.length; };`,
      `const outerEnum = (n: number) => { enum input { a = 2 } const g = () => input.a; return g() + g() + n * items.length; };`,
      `const madeClass = (n: number) => { class input { v = items.get().length } const g = () => new input().v; return g() + g() + n; };`,
      `const madeEnum = (n: number) => { enum input { a = items.get().length } const g = () => input.a; return g() + g() + n; };`,
      `const selfNamed = (n: number) => { const C = class input { static v = 1; w = input.v; }; return new C().w * n; };`,
      `return [aliased(1), declared(1), generic(1), classed(1), enumed(1), outerClass(1), outerEnum(1), madeClass(1), madeEnum(1), selfNamed(1), input, items].length;`,
    ]),
  });

  expect(hits).toEqual([
    "src/a.ts:10 a plain function",
    "src/a.ts:11 a plain function",
    "src/a.ts:12 a plain function",
    "src/a.ts:13 a plain function",
    "src/a.ts:16 a plain function",
    "src/a.ts:7 a plain function",
    "src/a.ts:8 a plain function",
    "src/a.ts:9 a plain function",
  ]);
});

test("this, place by place: an arrow in a method, an arrow in it, a constructor, and a const made from this give it; an arrow run, a class field and an object method's own this do not", () => {
  const hits = plainIn({
    "src/counter.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const counter = resource({`,
      `  label: "p.counter",`,
      `  factory: () => ({`,
      `    n: 0,`,
      `    count() {`,
      `      const add = () => {`,
      `        const one = () => this.n;`,
      `        return one() + 1;`,
      `      };`,
      `      const self = this;`,
      `      const viaSelf = () => self.n;`,
      `      const get = () => this.n;`,
      `      const viaGet = () => get() + 1;`,
      `      return add() + viaSelf() + viaGet();`,
      `    },`,
      `  }),`,
      `});`,
    ],
    "src/box.ts": [
      `import { operation } from "@tinkered/core";`,
      `export const op = operation({`,
      `  label: "p.box",`,
      `  run(_deps, { input }: { input: string }) {`,
      `    class Box {`,
      `      n = input.length;`,
      `      read = () => this.n;`,
      `      constructor() {`,
      `        const twice = () => this.n * 2;`,
      `        this.n = twice();`,
      `      }`,
      `    }`,
      `    return new Box().read();`,
      `  },`,
      `});`,
    ],
    "src/tally.ts": [
      `import { resource } from "@tinkered/core";`,
      `export const tally = resource({`,
      `  label: "p.tally",`,
      `  factory: function () {`,
      `    const box = { n: 1, own() { return this.n; } };`,
      `    return box.own();`,
      `  },`,
      `});`,
    ],
    "src/a.ts": inRun([`const me = () => this;`, `return [me(), input, items].length;`]),
  });

  expect(hits).toEqual([
    "src/a.ts:7 a plain function",
    "src/box.ts:7 a plain function",
    "src/tally.ts:5 a plain function in an object, `{ key: fn }`",
  ]);
});
