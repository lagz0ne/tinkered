import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const called: Record<string, Form> = {
  byMethod: {
    beside: `const tools = { spoil(one: { status: string }) { one.status = "a"; } };`,
    go: `tools.spoil(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byMember: {
    beside: `const tools = { spoil: (one: { status: string }) => { one.status = "a"; } };`,
    go: `tools.spoil(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byMaker: {
    beside: `class Box { constructor(one: { status: string }) { one.status = "a"; } }`,
    go: `new Box(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byHeir: {
    beside: `class Base { constructor(one: { status: string }) { one.status = "a"; } } class Heir extends Base {}`,
    go: `new Heir(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byField: {
    beside: `class Box { spoil = (one: { status: string }) => { one.status = "a"; }; }`,
    go: `new Box().spoil(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byPrivate: {
    beside: `class Box { #one: { status: string }; constructor(one: { status: string }) { this.#one = one; } spoil() { this.#one.status = "a"; } }`,
    go: `new Box(row).spoil(); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byThis: {
    go: `const box = { one: row, spoil() { this.one.status = "a"; } }; box.spoil(); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  renamed: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const start = spoil;`,
    go: `start(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  renamedMember: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const tools = { start: spoil };`,
    go: `tools.start(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  renamedShort: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const tools = { spoil };`,
    go: `tools.spoil(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  renamedTaken: {
    other: `export const spoil = (one: { status: string }) => { one.status = "a"; };`,
    beside: `const { spoil: start } = other;`,
    go: `start(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  exportedAs: {
    other: `const spoil = (one: { status: string }) => { one.status = "a"; }; export { spoil as start };`,
    beside: ``,
    go: `other.start(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  ofModule: {
    other: `export const spoil = (one: { status: string }) => { one.status = "a"; };`,
    beside: ``,
    go: `other.spoil(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  inBrackets: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `(spoil)(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  asType: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `(spoil as (one: { status: string }) => void)(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  maybeCalled: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `(input.paid ? spoil : undefined)?.(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  inListOfFunctions: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `[spoil][0]?.(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  atOnce: {
    go: `((one: { status: string }) => { one.status = "a"; })(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  passedOn: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const outer = (one: { status: string }) => spoil(one);`,
    go: `outer(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  passedOnInObject: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const outer = ({ one }: { one: { status: string } }) => spoil(one);`,
    go: `outer({ one: row }); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  again: {
    beside: `const spoil = (one: { status: string }, times: number) => { if (times) spoil(one, times - 1); else one.status = "a"; };`,
    go: `spoil(row, 2); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  hoisted: {
    go: `spoil(row); if (row.status !== "a") return; await to("b"); function spoil(one: { status: string }) { one.status = "a"; }`,
    lines: ["any>b by"],
  },
  restOnly: {
    beside: `const spoil = (_: { status: string }, ...all: { status: string }[]) => { for (const each of all) each.status = "a"; };`,
    go: `spoil({ status: "x" }, row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  called: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `spoil.call(undefined, row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  bound: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `spoil.bind(undefined, row)(); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  applied: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `spoil.apply(undefined, [row]); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  reflected: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `Reflect.apply(spoil, undefined, [row]); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  decorated: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const once = <T extends (...all: never[]) => unknown>(fn: T): T => fn;`,
    go: `once(spoil)(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  iterated: {
    beside: `function* each(one: { status: string }) { one.status = "a"; yield 1; }`,
    go: `for (const at of each(row)) at; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  awaited: {
    beside: `const late = async (one: { status: string }) => { one.status = "a"; };`,
    go: `await late(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  closed: {
    beside: `const make = (one: { status: string }) => () => { one.status = "a"; };`,
    go: `make(row)(); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  getter: {
    beside: `const make = (one: { status: string }) => ({ get done() { one.status = "a"; return true; } });`,
    go: `make(row).done; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  superCall: {
    beside: `class Base { constructor(one: { status: string }) { one.status = "a"; } } class Heir extends Base { constructor(one: { status: string }) { super(one); } }`,
    go: `new Heir(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  thenGiven: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; };`,
    go: `await Promise.resolve(row).then(spoil); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
};

const unsure: Record<string, Form> = {
  laterFunction: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; let start = (one: { status: string }) => { one.status; }; start = spoil;`,
    go: `start(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  letLaterInline: {
    beside: `let start = (one: { status: string }) => { one.status; }; start = (one) => { one.status = "a"; };`,
    go: `start(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  memberLater: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const tools = { run: (one: { status: string }) => { one.status; } }; tools.run = spoil;`,
    go: `tools.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  memberLaterInline: {
    beside: `const tools = { run: (one: { status: string }) => { one.status; } }; tools.run = (one) => { one.status = "a"; };`,
    go: `tools.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  memberByAssign: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const tools = { run: (one: { status: string }) => { one.status; } }; Object.assign(tools, { run: spoil });`,
    go: `tools.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  memberByKey: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const tools = { run: (one: { status: string }) => { one.status; } }; tools["run"] = spoil;`,
    go: `tools.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  memberOfCopy: {
    beside: `const spoil = (one: { status: string }) => { one.status = "a"; }; const tools = { run: (one: { status: string }) => { one.status; } }; const other = { ...tools, run: spoil };`,
    go: `other.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  methodOverridden: {
    beside: `class Base { run(one: { status: string }) { one.status; } } class Heir extends Base { override run(one: { status: string }) { one.status = "a"; } } const base: Base = new Heir();`,
    go: `base.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  fieldOverridden: {
    beside: `class Base { run = (one: { status: string }) => { one.status; }; } class Heir extends Base { override run = (one: { status: string }) => { one.status = "a"; }; } const base: Base = new Heir();`,
    go: `base.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sameShapeMade: {
    beside: `const calm = { run: (one: { status: string }) => { one.status; } }; const wild: typeof calm = { run: (one) => { one.status = "a"; } };`,
    go: `wild.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byInterface: {
    beside: `type Tool = { run(one: { status: string }): void }; const wild: Tool = { run: (one) => { one.status = "a"; } };`,
    go: `wild.run(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  classLet: {
    beside: `let Made = class { constructor(one: { status: string }) { one.status; } }; Made = class { constructor(one: { status: string }) { one.status = "a"; } };`,
    go: `new Made(row); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byTagged: {
    beside: `const spoil = (_: TemplateStringsArray, one: { status: string }) => { one.status = "a"; return 1; };`,
    go: 'spoil`${row}`; if (row.status !== "a") return; await to("b");',
    lines: ["any>b by"],
  },
  setter: {
    beside: `const box = { set last(one: { status: string }) { one.status = "a"; } };`,
    go: `box.last = row; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  setterClass: {
    beside: `class Box { set last(one: { status: string }) { one.status = "a"; } } const box = new Box();`,
    go: `box.last = row; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  setterBoth: {
    beside: `const box = { get last() { return { status: "c" }; }, set last(one: { status: string }) { one.status = "a"; } };`,
    go: `box.last = row; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  setterKept: {
    beside: `const box = { kept: { status: "c" }, set last(one: { status: string }) { this.kept = one; } };`,
    go: `box.last = row; box.kept.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
};

const harmless: Record<string, Form> = {
  byThisOther: {
    go: `const box = { one: { status: "x" }, spoil() { this.one.status = "a"; } }; box.spoil(); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  ofModuleKept: {
    other: `export const seen: string[] = []; export const keep = (one: { status: string }) => { seen.push(one.status); };`,
    beside: ``,
    go: `other.keep(row); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  atOnceOther: {
    go: `((one: { status: string }, two: { status: string }) => { two.status = one.status; })(row, { status: "x" }); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  answersCopy: {
    beside: `const copy = (one: { status: string }) => ({ ...one });`,
    go: `const mine = copy(row); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  answersNew: {
    beside: `const make = (word: string) => ({ status: word });`,
    go: `const mine = make(row.status); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  declaredKept: {
    go: `keep(row); if (row.status !== "a") return; await to("b"); function keep(one: { status: string }) { return one.status; }`,
    lines: ["a>b check"],
  },
};

const answered: Record<string, Form> = {
  answersSame: {
    beside: `const same = (one: { status: string }) => one;`,
    go: `const mine = same(row); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answersInBlock: {
    beside: `const same = (one: { status: string }) => { const own = () => { return 1; }; own(); return one; };`,
    go: `const mine = same(row); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answersHolder: {
    beside: `const hold = (one: { status: string }) => ({ one });`,
    go: `const mine = hold(row); mine.one.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerLet: {
    beside: `let pick = (one: { status: string }) => ({ ...one }); pick = (one) => one;`,
    go: `const two = pick(row); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerMember: {
    beside: `const tools = { pick: (one: { status: string }) => ({ ...one }) }; tools.pick = (one) => one;`,
    go: `const two = tools.pick(row); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerTyped: {
    beside: `const calm = { pick: (one: { status: string }) => ({ ...one }) }; const wild: typeof calm = { pick: (one) => one };`,
    go: `const two = wild.pick(row); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerMethod: {
    beside: `class Base { pick(one: { status: string }) { return { ...one }; } } class Heir extends Base { override pick(one: { status: string }) { return one; } } const base: Base = new Heir();`,
    go: `const two = base.pick(row); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerField: {
    beside: `class Base { pick = (one: { status: string }) => ({ ...one }); } class Heir extends Base { override pick = (one: { status: string }) => one; } const base: Base = new Heir();`,
    go: `const two = base.pick(row); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerNone: {
    beside: `let last = { status: "b" }; let pick = () => ({ status: "c" }); pick = () => last;`,
    go: `last = row; const two = pick(); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  answerMemberNone: {
    beside: `let last = { status: "b" }; const tools = { pick: () => ({ status: "c" }) }; tools.pick = () => last;`,
    go: `last = row; const two = tools.pick(); two.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  callbackSpoil: {
    beside: `const seen: (() => { status: string })[] = [];`,
    go: `seen.push(() => row); for (const each of seen) each().status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  callbackKept: {
    beside: `const seen: (() => { status: string })[] = [];`,
    go: `seen.push(() => row); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
};

const passed: Record<string, Form> = {
  eachOf: {
    go: `[row].forEach((one) => { one.status = "a"; }); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  eachMade: {
    go: `const all = [row].map((one) => ({ ...one, status: "a" })); all.pop(); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  clonedFirst: {
    go: `const mine = structuredClone(row); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  textAndBack: {
    go: `const mine: typeof row = JSON.parse(JSON.stringify(row)); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  listCut: {
    go: `const all = [row].filter(() => true); all.push({ id: 3, status: "x" }); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  listItem: {
    go: `const all = [row].filter(() => true); for (const each of all) each.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  listCalled: {
    go: `const [first] = [row].slice(0); if (first) first.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  ofCondition: {
    go: `const mine = input.paid ? row : { id: 2, status: "x" }; mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  ofFallback: {
    go: `const mine = input.patch ?? row; mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  ofWait: {
    go: `const mine = await Promise.resolve(row); mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  ofHolder: {
    go: `const mine = { one: row }; mine.one.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  holderRefilled: {
    go: `const mine = { one: row }; mine.one = { id: 2, status: "x" }; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  ofPattern: {
    go: `const { one } = { one: row }; one.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  ofMap: {
    go: `const all = new Map([[1, row]]); const mine = all.get(1); if (mine) mine.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  assigned: {
    go: `Object.assign(row, { status: "a" }); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  deleted: {
    go: `delete (row as { status?: string }).status; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byList: {
    go: `[row.status] = ["a"]; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byPattern: {
    go: `({ status: row.status } = { status: "a" }); if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  counted: { go: `row.id++; if (row.status !== "a") return; await to("b");`, lines: ["a>b check"] },
  added: {
    go: `row.id += 1; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  otherSameType: {
    go: `const bill = { id: 2, status: "x" }; bill.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  otherType: {
    go: `const bill = { status: 2 }; bill.status = 3; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  byKey: {
    go: `const key = "status"; row[key] = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byAnyKey: {
    go: `const at = row as Record<string, unknown>; at[input.mode ?? "x"] = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  byGetter: {
    beside: `const box = { held: [] as { status: string }[], get last() { return this.held[0]; } };`,
    go: `box.held.push(row); if (box.last) box.last.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  letHeld: {
    beside: `let held = { status: "b" };`,
    go: `held = row; held.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  outerList: {
    beside: `const seen: { status: string }[] = [];`,
    go: `seen.push(row); for (const each of seen) each.status = "a"; if (row.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  outerKept: {
    beside: `const seen: { status: string }[] = [];`,
    go: `seen.push(row); seen.length = 0; if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  frozen: {
    go: `Object.freeze(row); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  printed: {
    go: `console.log(row); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
};

test.each([
  ["a function of the app that is given a row may change it, however the code calls it", called],
  ["a call may run another function than the one its name is declared with", unsure],
  ["a function that changes nothing of a row leaves its check", harmless],
  ["a change of what a function gives back is a change of the row in it", answered],
  ["a change counts for the row it is of, and not for a copy or for another row", passed],
])("%s", { timeout: 60_000 }, (_, forms) => {
  const lines = linesOf(forms);

  expect(lines).toEqual(expected(forms));
});
