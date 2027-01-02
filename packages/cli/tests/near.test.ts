import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, expect, test } from "vitest";

import { main } from "@/index";

import { appOf, casesOf, kept, kinds, linesOf, pair, removeApps, wide } from "./near-apps";

const { CI, NODE_OPTIONS = "" } = process.env;

/** A run on CI keeps no answers: these tests read the ones that a run at a desk keeps. */
beforeAll(() => {
  delete process.env.CI;
});

afterAll(() => {
  if (CI !== undefined) process.env.CI = CI;
  removeApps();
});

const code = (name: string, head: string) =>
  `export const ${name} = (n: number) => ["${head}", String(n).padStart(6, "0"), n > 9 ? "long" : "short"].join("-");`;

const end = (name: string, key: string) =>
  `export const ${name} = (link: { from: string; to: string; at: number }, id: string) => (link.${key} === id ? [id, "hit"] : [id, "miss", "at all"]);`;

const taken = (name: string, test: string) =>
  `export const ${name} = ({ from, to }: { from: string; to: string }) => [from, to].filter((id) => ${test}).map((id) => id + "!");`;

const either = (name: string, test: string) =>
  `export const ${name} = (link: string | { to: string }, id: string) => [typeof link === "string" ? link : link.to].filter((to) => ${test});`;

/** Two functions in one holder: the second has one more step, so it is no look-alike of the first. */
const both = (name: string, test: string, by: number) => {
  const first = kept("", test, by).slice(16, -1);
  return `export const ${name} = { a: ${first}, b: ${first}.reverse() };`;
};

const holder = (name: string, test: string, by: number, last: string) =>
  `export const ${name} = (limit: number) => { const inner = (list: number[]) => list.filter((n) => ${test}).map((n) => n * ${by} + ${by}); return ${last}; };`;

const given = (name: string, operator: string, last: string) =>
  `export const ${name} = (link: { a: 1; b: () => void }, limit: number) => { const inner = (list: number[]) => list.filter((n) => n ${operator} link.a + limit).map((n) => n * 41 + 41); return ${last}; };`;

const lines = [
  ["another operator", pair(2), "under upTo differ{list=[-1] limit=-1}"],
  ["another text", [code("bk", "BK"), code("bl", "BL")], "bk bl differ{n=-1}"],
  [
    "another number",
    [kept("four", "n > 4", 31, "list: number[]"), kept("five", "n > 5", 31, "list: number[]")],
    "four five differ{list=[5]}",
  ],
  [
    "another number, which the first function has",
    [kept("five", "n > 5", 37, "list: number[]"), kept("four", "n > 4", 37, "list: number[]")],
    "five four differ{list=[5]}",
  ],
  [
    "two functions with a name of their own",
    pair(19).map((line) =>
      line.replace(/const (.*) = (.*?) => (.*);/, "function $1$2 { return $3; }"),
    ),
    "under upTo differ{list=[-1] limit=-1}",
  ],
  [
    "two function values",
    pair(23).map((line) => line.replace(/= (.*?) => (.*);/, "= function $1 { return $2; };")),
    "under upTo differ{list=[-1] limit=-1}",
  ],
  [
    "two functions that loop over a list",
    ["<", "<="].map(
      (operator, at) =>
        `export const sum${at} = (list: number[]) => { let sum = 0; for (const n of list) sum += n ${operator} 2 ? n : 31; return sum; };`,
    ),
    "sum0 sum1 differ{list=[2]}",
  ],
  [
    "two functions that throw for an input",
    pair(29, undefined, "n < Array(limit).length"),
    "under upTo differ{list=[0] limit=0}",
  ],
  [
    "another field: each gets the fields of both",
    [end("fromIs", "from"), end("toIs", "to")],
    'fromIs toIs differ{link={from:"a",to:"b"} id="a"}',
  ],
  [
    "a parameter that takes fields: its place is its name",
    [taken("same", "id === from"), taken("other", "id !== from")],
    'same other differ{$1={from:"a",to:"a"}}',
  ],
  [
    "an input of two kinds: one kind at a time",
    [either("is", "to === id"), either("isNot", "to !== id")],
    'is isNot differ{link="a" id="a"}',
  ],
  [
    "a value that the function around gives: an input after its own",
    [
      holder("first", "n < limit", 5, "inner([1, 2, 3]).length + 1"),
      holder("second", "n <= limit", 5, 'inner([4, 5]).join("+")'),
    ],
    "first second differ{list=[-1] limit=-1}",
  ],
  [
    "two values that the function around gives: of an object, the fields that are read",
    [
      given("first", "<", "inner([1, 2, 3]).length + 1"),
      given("second", "<=", 'inner([4, 5]).join("+")'),
    ],
    "first second differ{list=[0] link={a:1} limit=-1}",
  ],
  [
    "a pair inside a pair: the outer one alone",
    [
      holder("first", "n < limit", 7, "inner([1, 2, 3])"),
      holder("second", "n <= limit", 7, "inner([1, 2, 3])"),
    ],
    "first second differ{limit=1}",
  ],
  [
    "two pairs of the same two with the same input: one line",
    [both("one", "n < limit", 11), both("two", "n <= limit", 11)],
    "one two differ{list=[-1] limit=-1}",
  ],
  [
    "an input three levels deep",
    pair(13, wide("a: { b: { c: boolean } }"), "n < limit + Number(wide.a.b.c)"),
    "under upTo differ{list=[-1] limit=-1 wide={a:{b:{c:false}}}}",
  ],
  [
    "an input of eight fields",
    pair(
      17,
      wide("a: 1; b: 1; c: 1; d: 1; e: 1; f: 1; g: 1; h: 1"),
      "n < limit + Object.keys(wide).length - 8",
    ),
    "under upTo differ{list=[-1] limit=-1 wide={c:1,a:1,b:1,e:1,d:1,f:1,g:1,h:1}}",
  ],
  [
    "eight runs of kinds",
    [kinds("few", 3, "<"), kinds("fewOr", 3, "<=")],
    'few fewOr differ{a="a" b="a" c={to:"a"}}',
  ],
] as const;

const shown = casesOf(lines);

test.each(lines)("a near line for %s", (title, _, line) => {
  expect(shown(title)).toEqual([line]);
});

/** Each of these tests runs the graph up to three times: a second each, more under load. */
const slow = { timeout: 60_000 };

const one = () => appOf({ "code.ts": pair(2) });
const line = "near src/code.ts#under src/code.ts#upTo differ{list=[-1] limit=-1}";

test(
  "a pair in two files is in the order of their paths, from the first place of each form",
  slow,
  () => {
    const [, under = "", upTo = ""] = pair(2);
    const folder = appOf({
      "c.ts": [under.replace("under", "late")],
      "b.ts": [under],
      "a.ts": [upTo, upTo.replace("upTo", "again")],
    });

    const found = linesOf(folder);

    expect(found).toEqual(["near src/a.ts#upTo src/b.ts#under differ{list=[-1] limit=-1}"]);
  },
);

/** The files of answers that a run left. */
function answersOf(folder: string) {
  const store = join(folder, "node_modules/.cache/tinker");
  return readdirSync(store)
    .filter((name) => name.startsWith("near-"))
    .map((name) => join(store, name));
}

test("a run takes the answer of the last run for the same two functions", slow, () => {
  const folder = one();
  linesOf(folder);
  for (const file of answersOf(folder)) {
    writeFileSync(file, readFileSync(file, "utf8").replace("<<-1>>", "<<7>>"));
  }

  const found = linesOf(folder);

  expect(found).toEqual([line.replace("[-1]", "[7]")]);
});

test("a run asks again for two functions that changed, and keeps that answer too", slow, () => {
  const folder = one();
  linesOf(folder);
  const changed = [kept("under", "n < limit", 2), kept("upTo", "n > limit", 2)];
  writeFileSync(join(folder, "src/code.ts"), changed.join("\n"));
  linesOf(folder);
  for (const file of answersOf(folder)) {
    writeFileSync(file, readFileSync(file, "utf8").replace("<<0>>", "<<7>>"));
  }

  const found = linesOf(folder);

  expect(found).toEqual([line.replace("[-1]", "[7]")]);
});

test("a file of answers that is no JSON is read as none", slow, () => {
  const folder = one();
  linesOf(folder);
  for (const file of answersOf(folder)) writeFileSync(file, "{");

  const found = linesOf(folder);

  expect(found).toEqual([line]);
});

test("a CI run keeps no answers", slow, () => {
  const folder = one();
  process.env.CI = "1";

  const found = linesOf(folder);
  delete process.env.CI;

  expect(found).toEqual([line]);
  expect(readdirSync(join(folder, "node_modules"))).toEqual([]);
});

test("a tla-ts that cannot start fails the command, and says so", slow, () => {
  const folder = one();
  process.env.NODE_OPTIONS = `${NODE_OPTIONS} --require=${join(folder, "none.cjs")}`;

  const { code: exit, out, err } = main(["graph", folder], "/");
  process.env.NODE_OPTIONS = NODE_OPTIONS;

  expect(exit).toBe(2);
  expect(out).toBe("");
  expect(err).toMatch(/^tinker graph: tla failed:\n.*none\.cjs/s);
});

test("tinker graph --write puts the near line in tinker.graph, in format 8", slow, () => {
  const folder = one();

  main(["graph", folder, "--write"], "/");
  const [head, ...filed] = readFileSync(join(folder, "tinker.graph"), "utf8").split("\n");

  expect(head).toBe("# tinker.graph 8");
  expect(filed).toContain(line);
});
