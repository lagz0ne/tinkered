import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const guard = `if (row.status !== "a") return; await to("b");`;
const both = `if (errors.length) { await to("c"); return; } await to("b");`;
const late = `if (state.late) { await to("c"); return; } await to("b");`;
const open = `const open = (each: { status: string }) => { each.status = "a"; };`;
const stay = `const stay = (each: { status: string }) => each.status;`;

/** The code changes the status of `row`, and then checks it. */
const changes = (go: string, beside = open): Form => ({
  beside,
  go: `${go} ${guard}`,
  lines: ["any>b by"],
});

const rows: Record<string, Form> = {
  inList: changes(`for (const step of [open, stay]) step(row);`, open + stay),
  inListAtOnce: changes(`[open][0]?.(row);`),
  inTable: changes(
    `steps[input.mode ?? "x"]?.(row);`,
    `const steps: Record<string, (each: { status: string }) => void> = { x: (each) => { each.status = "a"; } };`,
  ),
  byName: changes(`tools["open"](row);`, `${open} const tools = { open };`),
  byOtherName: changes(
    `const { open: start } = tools; start(row);`,
    `const tools = { open(each: { status: string }) { each.status = "a"; } };`,
  ),
  oneOfTwo: changes(`(input.paid ? open : stay)(row);`, open + stay),
  oneOfTwoNamed: changes(`const step = input.paid ? open : stay; step(row);`, open + stay),
  later: changes(`let step = stay; if (input.paid) step = open; step(row);`, open + stay),
  wrapped: changes(
    `once(open)(row);`,
    `${open} const once = <Of,>(run: (of: Of) => void) => { let done = false; return (of: Of) => { if (!done) run(of); done = true; }; };`,
  ),
  wrappedNamed: changes(
    `openOnce(row);`,
    `${open} const once = <Of,>(run: (of: Of) => void) => (of: Of) => run(of); const openOnce = once(open);`,
  ),
  curried: changes(
    `openAs("a")(row);`,
    `const openAs = (word: string) => (each: { status: string }) => { each.status = word; };`,
  ),
  inHelper: changes(
    `const withRow = (run: (each: { status: string }) => void) => { run(row); }; withRow((each) => { each.status = "a"; });`,
  ),
  answered: changes(
    `const same = (input.paid ? stay : keep)(row); same.status = "a";`,
    `const keep = (each: { status: string }) => each; const stay = (each: { status: string }) => each;`,
  ),
  byDefault: changes(`const openRow = (each = row) => { each.status = "a"; }; openRow();`),
  atOnce: changes(`((each: { status: string }) => { each.status = "a"; })(row);`),
  ofModule: {
    other: `export default (each: { status: string }) => { each.status = "a"; };`,
    go: `other.default(row); ${guard}`,
    lines: ["any>b by"],
  },
  byType: changes(
    `const tools: { step(each: { status: string }): void } = { step: open }; tools.step(row);`,
  ),
  asObject: changes(
    `openAny(row);`,
    `const openAny = (each: object) => { Object.assign(each, { status: "a" }); };`,
  ),
  asRecord: changes(
    `openAt(row, "status");`,
    `const openAt = <Key extends string>(each: Record<Key, string>, key: Key) => { each[key] = "a"; };`,
  ),
  inMap: changes(
    `const byId = new Map<number, typeof row>(); byId.set(row.id, row); const same = byId.get(input.id); if (same) same.status = "a";`,
  ),
  byGetter: changes(`const box = { get mine() { return row; } }; box.mine.status = "a";`),
};

const step = "{ step(each: { status: string }): void }";

/** A list of a package runs the function, by a name that is not the one it is declared with. */
const inList: Record<string, Form> = {
  sameName: changes(
    `const tools: { open(each: { status: string }): void } = { open }; [row].forEach(tools.open);`,
  ),
  otherName: changes(`const tools: ${step} = { step: open }; [row].forEach(tools.step);`),
  thirdName: changes(
    `const tools: ${step} = { step: open }; const start = tools.step; [row].forEach(start);`,
  ),
  twoNames: changes(
    `const first = open; const tools: ${step} = { step: first }; [row].forEach(tools.step);`,
  ),
  ofModule: {
    other: `const openIt = (each: { status: string }) => { each.status = "a"; }; export { openIt as openList };`,
    go: `[row].forEach(other.openList); ${guard}`,
    lines: ["any>b by"],
  },
};

const sent: Record<string, Form> = {
  withOthers: changes(`Array.from([row], (each) => { each.status = "a"; });`),
  afterSpread: changes(
    `openThird(...([1, 2] as const), row);`,
    `const openThird = (_a: number, _b: number, each: { status: string }) => { each.status = "a"; };`,
  ),
  inPart: changes(
    `const list: { mine: { status: string } }[] = []; list.push({ mine: row }); for (const each of list) each.mine.status = "a";`,
  ),
};

const box = (code: string) =>
  `type Row = { id: number; status: string }; class Box { mine: Row = { id: 1, status: "" }; ${code} open() { this.mine.status = "a"; } }`;

const fields: Record<string, Form> = {
  ofObject: changes(`const own = new Box(); own.mine = row; own.open();`, box("")),
  ofObjectMade: changes(
    `Box.of(row).open();`,
    box(`static of(each: Row) { const own = new Box(); own.mine = each; return own; }`),
  ),
  hidden: changes(
    `new Hidden(row).open();`,
    `class Hidden { #mine: { status: string }; constructor(each: { status: string }) { this.#mine = each; } open() { this.#mine.status = "a"; } }`,
  ),
  ofBase: changes(
    `new Kid(row).open();`,
    `class Base { constructor(protected mine: { status: string }) {} } class Kid extends Base { open() { this.mine.status = "a"; } }`,
  ),
  bySuper: changes(
    `new Child(row).open();`,
    `class Parent { mine: { status: string }; constructor(each: { status: string }) { this.mine = each; } } class Child extends Parent { constructor(each: { status: string }) { super(each); } open() { this.mine.status = "a"; } }`,
  ),
};

const tests: Record<string, Form> = {
  errorsInList: {
    beside: `const rules = [(each: { id: number }, errors: string[]) => { if (each.id > 3) errors.push("late"); }];`,
    go: `const errors: string[] = []; for (const rule of rules) rule(row, errors); ${both}`,
    lines: ["any>b by", "any>c by"],
  },
  errorsCurried: {
    beside: `const longer = (max: number) => (each: { id: number }, errors: string[]) => { if (each.id > max) errors.push("long"); };`,
    go: `const errors: string[] = []; longer(3)(row, errors); ${both}`,
    lines: ["any>b by", "any>c by"],
  },
  errorsInTable: {
    beside: `const rules = { late(each: { id: number }, errors: string[]) { if (each.id > 3) errors.push("late"); } };`,
    go: `const errors: string[] = []; for (const rule of Object.values(rules)) rule(row, errors); ${both}`,
    lines: ["any>b by", "any>c by"],
  },
  flagInHelper: {
    go: `const inOne = async (run: (state: { late: boolean }) => void) => { const state = { late: false }; run(state); ${late} }; await inOne((state) => { state.late = true; });`,
    lines: ["any>b by", "any>c by"],
  },
  flagInMap: {
    go: `const state = { late: false }; const byName = new Map<string, { late: boolean }>(); byName.set("x", state); for (const each of byName.values()) each.late = true; ${late}`,
    lines: ["any>b by", "any>c by"],
  },
  lockAfter: {
    beside: `const fixes = [(each: { late: boolean }) => { each.late = true; }];`,
    go: `const state = { late: false }; for (const fix of fixes) fix(state); await tx.delete(table.teams); if (state.late) await tx.delete(table.users);`,
    lines: ["lock teams>users by"],
  },
};

const kept: Record<string, Form> = {
  toldApart: {
    beside: `const mark = (each: { status: string; seen?: boolean }) => { each.seen = true; };`,
    go: `for (const step of [mark]) step(row); ${guard}`,
    lines: ["a>b check"],
  },
  otherRow: {
    beside: `const shut = (each: { total: number }) => { each.total = 1; };`,
    go: `const sums = { total: 0 }; for (const step of [shut]) step(sums); ${guard}`,
    lines: ["a>b check"],
  },
  ofPackage: {
    go: `const found = [row].find((each) => each.id === 1); if (found?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  inPackage: {
    beside: `const count = (sums: Record<string, number>, each: { status: string }) => { sums[each.status] = 1; return sums; };`,
    go: `const sums = [row].reduce(count, {}); if (sums.x) return; ${guard}`,
    lines: ["a>b check"],
  },
};

test.each([
  ["a check says nothing after a call that may change the row", rows],
  ["a check says nothing after a list runs a function by a name of its own", inList],
  ["a check says nothing after a function that gets the row beside or inside a value", sent],
  ["a check says nothing when a class changes the row it holds", fields],
  ["a test holds for both sides after a call that may change its value", tests],
  ["a call that changes something else leaves the check", kept],
])("%s", { timeout: 60_000 }, (_, forms) => {
  expect(linesOf(forms)).toEqual(expected(forms));
});
