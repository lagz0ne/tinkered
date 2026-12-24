import { expect, test } from "vitest";

import { saidOf, wanted } from "./forms/works";
import type { Work } from "./forms/works";

const changed: Record<string, Work> = {
  plusOne: { go: `return (hits.n += 1);`, beside: `const hits = { n: 0 };`, needs: `state` },
  minusMinus: { go: `hits.n--; return 1;`, beside: `const hits = { n: 0 };`, needs: `state` },
  before: { go: `return --hits.n;`, beside: `const hits = { n: 0 };`, needs: `state` },
  notMinus: { go: `return -hits.n;`, beside: `const hits = { n: 0 };`, needs: `` },
  deleted: {
    go: `delete hits.n; return 1;`,
    beside: `const hits: { n?: number } = { n: 0 };`,
    needs: `state`,
  },
  orNew: {
    go: `return (hits.n ??= 1);`,
    beside: `const hits: { n?: number } = {};`,
    needs: `state`,
  },
  byKey: {
    go: `hits[input.text] = 1; return 1;`,
    beside: `const hits: Record<string, number> = {};`,
    needs: `state`,
  },
  byKeyRead: {
    go: `return hits[input.text];`,
    beside: `const hits: Record<string, number> = { a: 1 };`,
    needs: ``,
  },
  compared: { go: `return hits.n === input.n;`, beside: `const hits = { n: 0 };`, needs: `` },
  rightSide: {
    go: `let own = 0; own = hits.n; return own;`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  set_add: {
    go: `seen.add('a'); return 1;`,
    beside: `const seen = new Set<string>();`,
    needs: `state`,
  },
  set_delete: {
    go: `seen.delete('a'); return 1;`,
    beside: `const seen = new Set<string>();`,
    needs: `state`,
  },
  set_clear: {
    go: `seen.clear(); return 1;`,
    beside: `const seen = new Set<string>();`,
    needs: `state`,
  },
  list_push: {
    go: `words.push('c'); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  list_pop: { go: `words.pop(); return 1;`, beside: `const words = ["b", "a"];`, needs: `state` },
  list_shift: {
    go: `words.shift(); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  list_unshift: {
    go: `words.unshift('c'); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  list_splice: {
    go: `words.splice(0, 1); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  list_sort: { go: `words.sort(); return 1;`, beside: `const words = ["b", "a"];`, needs: `state` },
  list_reverse: {
    go: `words.reverse(); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  list_fill: {
    go: `words.fill('a'); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  list_copyWithin: {
    go: `words.copyWithin(0, 1); return 1;`,
    beside: `const words = ["b", "a"];`,
    needs: `state`,
  },
  reads_at: { go: `return words.at(0);`, beside: `const words = ["b", "a"];`, needs: `` },
  reads_includes: {
    go: `return words.includes('a');`,
    beside: `const words = ["b", "a"];`,
    needs: ``,
  },
  reads_join: { go: `return words.join(' ');`, beside: `const words = ["b", "a"];`, needs: `` },
  reads_indexOf: {
    go: `return words.indexOf('a');`,
    beside: `const words = ["b", "a"];`,
    needs: ``,
  },
  reads_slice: { go: `return words.slice(0);`, beside: `const words = ["b", "a"];`, needs: `` },
  reads_toSorted: {
    go: `return words.toSorted();`,
    beside: `const words = ["b", "a"];`,
    needs: ``,
  },
  reads_concat: {
    go: `return words.concat(['c']);`,
    beside: `const words = ["b", "a"];`,
    needs: ``,
  },
  reads_filter: {
    go: `return words.filter((word) => word);`,
    beside: `const words = ["b", "a"];`,
    needs: ``,
  },
  reads_entries: { go: `return words.entries();`, beside: `const words = ["b", "a"];`, needs: `` },
  dateSet: { go: `at.setHours(1); return 1;`, beside: `const at = new Date(0);`, needs: `state` },
  dateGet: { go: `return at.getHours();`, beside: `const at = new Date(0);`, needs: `` },
  mapSet: {
    go: `sizes.set('a', 1); return 1;`,
    beside: `const sizes = new Map<string, number>();`,
    needs: `state`,
  },
  mapHas: { go: `return sizes.has('a');`, beside: `const sizes = new Map([["a", 1]]);`, needs: `` },
  paramsAppend: {
    go: `query.append('a', 'b'); return 1;`,
    beside: `const query = new URLSearchParams();`,
    needs: `state`,
  },
  ownSetter: {
    go: `return tools.setUp(1);`,
    beside: `const tools = { setUp: (n: number) => n };`,
    needs: ``,
  },
};

const stepping: Record<string, Work> = {
  stepExec: { go: `return next.exec(input.text);`, beside: `const next = /a/g;`, needs: `state` },
  stepSticky: { go: `return next.test(input.text);`, beside: `const next = /a/y;`, needs: `state` },
  stepLast: { go: `return next.lastIndex;`, beside: `const next = /a/g;`, needs: `state` },
  stepBoth: { go: `return next.test(input.text);`, beside: `const next = /a/dgi;`, needs: `state` },
  stepNone: { go: `return next.test(input.text);`, beside: `const next = /ag/i;`, needs: `` },
  stepSource: { go: `return next.source;`, beside: `const next = /a/g;`, needs: `` },
  stepReplace: {
    go: `return input.text.replace(next, '');`,
    beside: `const next = /a/g;`,
    needs: ``,
  },
};

const wrapped: Record<string, Work> = {
  asType: {
    go: `(hits as { n: number }).n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  notNull: { go: `hits!.n += 1; return 1;`, beside: `const hits = { n: 0 };`, needs: `state` },
  satisfied: {
    go: `(hits satisfies object).n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  inBrackets: {
    go: `((hits)).n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  chosen: {
    go: `(input.n ? hits : { n: 1 }).n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  chosenOther: {
    go: `(input.n ? { n: 1 } : hits).n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  asked: { go: `return hits ? 1 : 2;`, beside: `const hits = { n: 0 };`, needs: `` },
  orElse: {
    go: `(hits ?? { n: 1 }).n += 1; return 1;`,
    beside: `const hits: { n: number } | undefined = { n: 0 };`,
    needs: `state`,
  },
  orElseBar: {
    go: `(hits || { n: 1 }).n += 1; return 1;`,
    beside: `const hits: { n: number } | undefined = { n: 0 };`,
    needs: `state`,
  },
  andThen: {
    go: `(input.n && hits).n += 1; return 1;`,
    beside: `const hits: any = { n: 0 };`,
    needs: `state`,
  },
  comma: { go: `(0, hits).n += 1; return 1;`, beside: `const hits = { n: 0 };`, needs: `state` },
  sameName: {
    go: `const own = hits; own.n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  sameNameRead: {
    go: `const own = hits; return own.n;`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  awaited: {
    go: `const own = Promise.resolve(hits); return own.then((all) => { all.n += 1; });`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  inList: {
    go: `const [own] = [hits]; if (own) own.n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  inObject: {
    go: `const all = { hits }; all.hits.n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  inNamed: {
    go: `const all = { own: hits }; all.own.n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  inSpread: {
    go: `const all = { ...held }; all.hits.n += 1; return 1;`,
    beside: `const held = { hits: { n: 0 } };`,
    needs: `state`,
  },
  inObjectRead: {
    go: `const all = { hits }; return all.hits.n;`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  taken: {
    go: `const { hits } = held; hits.n += 1; return 1;`,
    beside: `const held = { hits: { n: 0 } };`,
    needs: `state`,
  },
  takenDeep: {
    go: `const { list: [first] } = held; if (first) first.n += 1; return 1;`,
    beside: `const held = { list: [{ n: 0 }] };`,
    needs: `state`,
  },
  takenRead: {
    go: `const { hits } = held; return hits.n;`,
    beside: `const held = { hits: { n: 0 } };`,
    needs: ``,
  },
};

const looped: Record<string, Work> = {
  looped: {
    go: `for (const row of rows) row.n += 1; return 1;`,
    beside: `const rows = [{ n: 0 }];`,
    needs: `state`,
  },
  loopedRead: {
    go: `let sum = 0; for (const row of rows) sum += row.n; return sum;`,
    beside: `const rows = [{ n: 0 }];`,
    needs: ``,
  },
  loopedTaken: {
    go: `for (const { hits } of rows) hits.n += 1; return 1;`,
    beside: `const rows = [{ hits: { n: 0 } }];`,
    needs: `state`,
  },
  loopedKeys: {
    go: `let sum = ''; for (const key in hits) sum += key; return sum;`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  loopedOuter: {
    go: `for (last of rows); return 1;`,
    beside: `const rows = [{ n: 0 }]; let last = rows[0];`,
    needs: `state`,
  },
};

const passed: Record<string, Work> = {
  passed: {
    go: `bump(hits); return 1;`,
    beside: `const hits = { n: 0 }; const bump = (at: { n: number }) => { at.n += 1; };`,
    needs: `state`,
  },
  passedRead: {
    go: `return look(hits);`,
    beside: `const hits = { n: 0 }; const look = (at: { n: number }) => at.n;`,
    needs: ``,
  },
  passedSecond: {
    go: `bump(1, hits); return 1;`,
    beside: `const hits = { n: 0 }; const bump = (_: number, at: { n: number }) => { at.n += 1; };`,
    needs: `state`,
  },
  passedOther: {
    go: `bump(hits, { n: 0 }); return 1;`,
    beside: `const hits = { n: 0 }; const bump = (from: { n: number }, at: { n: number }) => { at.n += from.n; };`,
    needs: ``,
  },
  passedRest: {
    go: `bump(1, hits); return 1;`,
    beside: `const hits = { n: 0 }; const bump = (_: number, ...all: { n: number }[]) => { for (const at of all) at.n += 1; };`,
    needs: `state`,
  },
  passedLate: {
    go: `bump(1, 2, hits); return 1;`,
    beside: `const hits = { n: 0 }; const bump = (_: number, ...all: any[]) => { for (const at of all) at.n += 1; };`,
    needs: `state`,
  },
  passedSpread: {
    go: `bump(...all); return 1;`,
    beside: `const all: [{ n: number }, { n: number }] = [{ n: 0 }, { n: 0 }]; const bump = (_: { n: number }, at: { n: number }) => { at.n += 1; };`,
    needs: `state`,
  },
  passedNew: {
    go: `new Box(hits); return 1;`,
    beside: `const hits = { n: 0 }; class Box { constructor(at: { n: number }) { at.n += 1; } }`,
    needs: `state`,
  },
  passedNewRead: {
    go: `return new Box(hits).n;`,
    beside: `const hits = { n: 0 }; class Box { n: number; constructor(at: { n: number }) { this.n = at.n; } }`,
    needs: ``,
  },
  passedNone: {
    go: `new Box(); return look(hits);`,
    beside: `const hits = { n: 0 }; class Box {} const look = (at: { n: number }) => at.n;`,
    needs: ``,
  },
  passedDeclared: {
    go: `bump(hits); return 1;`,
    beside: `const hits = { n: 0 }; function bump(at: { n: number }) { at.n += 1; }`,
    needs: `state`,
  },
  passedMethod: {
    go: `tools.bump(hits); return 1;`,
    beside: `const hits = { n: 0 }; const tools = { bump(at: { n: number }) { at.n += 1; } };`,
    needs: `state`,
  },
  passedMember: {
    go: `tools.bump(hits); return 1;`,
    beside: `const hits = { n: 0 }; const tools = { bump: (at: { n: number }) => { at.n += 1; } };`,
    needs: `state`,
  },
  patched: {
    go: `Object.assign(hits, { n: 1 }); return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  patchedFrom: {
    go: `return Object.assign({ n: 1 }, hits);`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  patchedReflect: {
    go: `Reflect.set(hits, 'n', 1); return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  patchedKey: {
    go: `Reflect.deleteProperty(hits, 'n'); return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  patchedProto: {
    go: `Object.setPrototypeOf(hits, null); return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  patchedDefine: {
    go: `Object.defineProperty(hits, 'n', { value: 1 }); return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  partsOf: {
    go: `for (const at of Object.values(held)) at.n += 1; return 1;`,
    beside: `const held = { hits: { n: 0 } };`,
    needs: `state`,
  },
  fromParts: {
    go: `Array.from(rows, (row) => { row.n += 1; }); return 1;`,
    beside: `const rows = [{ n: 0 }];`,
    needs: `state`,
  },
  eachRow: {
    go: `rows.map((row) => (row.n += 1)); return 1;`,
    beside: `const rows = [{ n: 0 }];`,
    needs: `state`,
  },
  eachRowNamed: {
    go: `rows.forEach(bump); return 1;`,
    beside: `const rows = [{ n: 0 }]; const bump = (row: { n: number }) => { row.n += 1; };`,
    needs: `state`,
  },
  eachRowRead: {
    go: `return rows.map(look);`,
    beside: `const rows = [{ n: 0 }]; const look = (row: { n: number }) => row.n;`,
    needs: ``,
  },
  foundRow: {
    go: `const row = rows.find(({ n }) => n); if (row) row.n += 1; return 1;`,
    beside: `const rows = [{ n: 0 }];`,
    needs: `state`,
  },
  answered: {
    go: `get().n += 1; return 1;`,
    beside: `const hits = { n: 0 }; const get = () => hits;`,
    needs: `state`,
  },
  answeredRead: {
    go: `return get().n;`,
    beside: `const hits = { n: 0 }; const get = () => hits;`,
    needs: ``,
  },
  answeredBlock: {
    go: `get().n += 1; return 1;`,
    beside: `const hits = { n: 0 }; function get() { return hits; }`,
    needs: `state`,
  },
  answeredMember: {
    go: `tools.get().n += 1; return 1;`,
    beside: `const hits = { n: 0 }; const tools = { get: () => hits };`,
    needs: `state`,
  },
  answeredHere: {
    go: `(() => hits)().n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  answeredCallback: {
    go: `const [own] = [1].map(() => hits); if (own) own.n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
};

const classes: Record<string, Work> = {
  fieldUp: {
    go: `return box.up();`,
    beside: `class Box { n = 0; up() { return (this.n += 1); } } const box = new Box();`,
    needs: `state`,
  },
  fieldRead: {
    go: `return box.up();`,
    beside: `class Box { n = 0; up() { return this.n + 1; } } const box = new Box();`,
    needs: ``,
  },
  fieldSetUp: {
    go: `return box.n;`,
    beside: `class Box { n: number; constructor() { this.n = 1; } } const box = new Box();`,
    needs: ``,
  },
  fieldSetUpList: {
    go: `box.all.push(1); return 1;`,
    beside: `class Box { all: number[]; constructor() { this.all = []; } } const box = new Box();`,
    needs: `state`,
  },
  fieldBase: {
    go: `return box.up();`,
    beside: `class Base { n = 0; up() { return (this.n += 1); } } class Box extends Base {} const box = new Box();`,
    needs: `state`,
  },
  fieldBaseTwo: {
    go: `return box.up();`,
    beside: `class Low { n = 0; up() { return (this.n += 1); } } class Base extends Low {} class Box extends Base {} const box = new Box();`,
    needs: `state`,
  },
  fieldOther: {
    go: `return box.m;`,
    beside: `class Other { n = 0; up() { return (this.n += 1); } } class Box { m = 0; } const box = new Box();`,
    needs: ``,
  },
  fieldImplements: {
    go: `return box.m;`,
    beside: `class Other { m = 0; up() { return (this.m += 1); } } class Box implements Pick<Other, 'm'> { m = 0; } const box = new Box();`,
    needs: ``,
  },
  fieldStatic: {
    go: `return Box.up();`,
    beside: `class Box { static n = 0; static up() { return (Box.n += 1); } }`,
    needs: `state`,
  },
  fieldStaticRead: {
    go: `return Box.n;`,
    beside: `class Box { static n = 0; m = 0; up() { this.m += 1; } }`,
    needs: ``,
  },
  fieldStaticBase: {
    go: `return Box.up();`,
    beside: `class Base { static n = 0; static up() { return (Base.n += 1); } } class Box extends Base {}`,
    needs: `state`,
  },
  fieldPrivate: {
    go: `return box.up();`,
    beside: `class Box { #n = 0; up() { return (this.#n += 1); } } const box = new Box();`,
    needs: `state`,
  },
  fieldGetter: {
    go: `return box.next;`,
    beside: `class Box { n = 0; get next() { return (this.n += 1); } } const box = new Box();`,
    needs: `state`,
  },
  fieldOwn: {
    go: `const box = new Box(); return box.up();`,
    beside: `class Box { n = 0; up() { return (this.n += 1); } }`,
    needs: ``,
  },
  classValue: {
    go: `return box.up();`,
    beside: `const Box = class { n = 0; up() { return (this.n += 1); } }; const box = new Box();`,
    needs: `state`,
  },
  fieldDeep: {
    go: `return box.up();`,
    beside: `class Box { all = { n: 0 }; up() { return (this.all.n += 1); } } const box = new Box();`,
    needs: `state`,
  },
  fieldNever: {
    go: `return box.n;`,
    beside: `class Box { n = 0; } const box = new Box();`,
    needs: ``,
  },
};

const kept: Record<string, Work> = {
  literalUp: {
    go: `return box.up();`,
    beside: `const box = { n: 0, up() { return (box.n += 1); } };`,
    needs: `state`,
  },
  literalThis: {
    go: `return box.up();`,
    beside: `const box = { n: 0, up() { return (this.n += 1); } };`,
    needs: `state`,
  },
  literalMade: {
    go: `return box.up();`,
    beside: `const make = () => { const own = { n: 0 }; return { up: () => (own.n += 1) }; }; const box = make();`,
    needs: `state`,
  },
  literalMadeShort: {
    go: `return box.own.n;`,
    beside: `const make = () => { const own = { n: 0 }; return { own, up: () => (own.n += 1) }; }; const box = make(); export const up = () => box.up();`,
    needs: `state`,
  },
  literalInside: {
    go: `return box.own.n;`,
    beside: `const hits = { n: 0 }; const box = { own: hits }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
  literalLet: {
    go: `return box.own;`,
    beside: `let hits = 0; const box = { own: hits }; export const up = () => { hits += 1; };`,
    needs: ``,
  },
  literalKeyName: {
    go: `return box.hits;`,
    beside: `const hits = { n: 0 }; const box = { hits: 1 }; export const up = () => { hits.n += 1; };`,
    needs: ``,
  },
  fnMember: {
    go: `return up();`,
    beside: `const up = () => (up.n += 1); up.n = 0;`,
    needs: `state`,
  },
  generator: {
    go: `return ids.next().value;`,
    beside: `function* made() { yield 1; } const ids = made();`,
    needs: `state`,
  },
  memo: {
    go: `return kept.get(input.text);`,
    beside: `const kept = new Map<string, number>(); export const keep = () => kept.set('a', 1);`,
    needs: `state`,
  },
  weak: {
    go: `return kept.has(input);`,
    beside: `const kept = new WeakSet<object>(); export const keep = () => kept.add({});`,
    needs: `state`,
  },
};

const others: Record<string, Work> = {
  otherLet: {
    go: `return other.count;`,
    beside: ``,
    other: `export let count = 0; export const up = () => { count += 1; };`,
    needs: `state`,
  },
  otherConst: {
    go: `return other.count;`,
    beside: ``,
    other: `export const count = 0;`,
    needs: ``,
  },
  otherUp: {
    go: `return other.hits.n;`,
    beside: ``,
    other: `const hits = { n: 0 }; export { hits }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
  otherAs: {
    go: `return other.seen.n;`,
    beside: ``,
    other: `const hits = { n: 0 }; export { hits as seen }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
  otherByName: {
    go: `return seen.n;`,
    beside: `import { hits as seen } from './otherByName.other';`,
    other: `export const hits = { n: 0 }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
  otherHere: {
    go: `return seen.n;`,
    beside: `import { hits as seen } from './otherHere.other'; export const up = () => { seen.n += 1; };`,
    other: `export const hits = { n: 0 };`,
    needs: `state`,
  },
  otherDefault: {
    go: `return hits.n;`,
    beside: `import hits from './otherDefault.other'; export const up = () => { hits.n += 1; };`,
    other: `const hits = { n: 0 }; export default hits;`,
    needs: `state`,
  },
};

const looks: Record<string, Work> = {
  thrown: {
    go: `if (input.n) throw hits; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  inTemplate: { go: "return `${hits.n}`;", beside: `const hits = { n: 0 };`, needs: `` },
  typeOf: { go: `return typeof hits;`, beside: `const hits = { n: 0 };`, needs: `` },
  voided: { go: `void hits; return 1;`, beside: `const hits = { n: 0 };`, needs: `` },
  inIf: { go: `if (hits) return 1; return 2;`, beside: `const hits = { n: 0 };`, needs: `` },
  inWhile: { go: `while (hits) return 1; return 2;`, beside: `const hits = { n: 0 };`, needs: `` },
  inSwitch: {
    go: `switch (hits) { default: return 1; }`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  inCase: {
    go: `switch (input.n) { case sizes.a: return 1; default: return 2; }`,
    beside: `const sizes = { a: 1 };`,
    needs: ``,
  },
  inKey: { go: `return { [sizes.a]: 1 };`, beside: `const sizes = { a: 'x' };`, needs: `` },
  inComputed: {
    go: `return Object.keys({ [String(sizes)]: 1 });`,
    beside: `const sizes = { a: 'x' };`,
    needs: ``,
  },
  toHost: { go: `return JSON.stringify(hits);`, beside: `const hits = { n: 0 };`, needs: `` },
  toHostBack: {
    go: `Object.freeze(hits).n += 1; return 1;`,
    beside: `const hits = { n: 0 };`,
    needs: `state`,
  },
  toZod: {
    go: `return z.object({ n: z.number() }).parse(hits);`,
    beside: `const hits = { n: 0 };`,
    needs: ``,
  },
  unitKept: {
    go: `return hits.label;`,
    beside: `const hits = tag<number>({ label: 'hits' });`,
    needs: ``,
  },
  textKept: { go: `return word.length;`, beside: `const word = 'a';`, needs: `` },
  textLet: {
    go: `return word.length;`,
    beside: `let word = 'a'; export const up = () => { word = 'b'; };`,
    needs: `state`,
  },
  textLetStill: { go: `return word;`, beside: `let word = 'a';`, needs: `state` },
  varOne: { go: `return word;`, beside: `var word = 'a';`, needs: `state` },
  union: {
    go: `return either;`,
    beside: `const either: string | number = input.shape ? 'a' : 1;`,
    needs: ``,
  },
  unionObject: {
    go: `if (typeof either === 'object') either.n += 1; return 1;`,
    beside: `const either: { n: number } | string = { n: 0 };`,
    needs: `state`,
  },
  branded: { go: `return id;`, beside: `const id = 'a' as string & { brand: 'id' };`, needs: `` },
  recursive: {
    go: `return walk(tree);`,
    beside: `type Tree = { n: number; next?: Tree }; const tree: Tree = { n: 0 }; const walk = (at: Tree): number => { at.n += 1; return at.next ? walk(at.next) : at.n; };`,
    needs: `state`,
  },
  recursiveRead: {
    go: `return walk(tree);`,
    beside: `type Tree = { n: number; next?: Tree }; const tree: Tree = { n: 0 }; const walk = (at: Tree): number => (at.next ? walk(at.next) : at.n);`,
    needs: ``,
  },
  twoWays: {
    go: `return look(a) + bump(a);`,
    beside: `const a = { n: 0 }; const look = (at: { n: number }) => at.n; const bump = (at: { n: number }): number => (at.n += 1);`,
    needs: `state`,
  },
};

test.each([
  ["a value outside a run is state when an operator or a method changes it", changed],
  ["a pattern that keeps its place is state when a call goes on from there", stepping],
  ["a value is the same one in other words around it, in a list and in an object", wrapped],
  ["a loop gives the parts of a value", looped],
  ["a function that is given a value may change it, by the parameter that gets it", passed],
  ["a field that a method changes is state, also of a class before it", classes],
  ["a function or a literal may keep what a call left in it", kept],
  ["a value of another module is state by any name of it", others],
  ["code that only looks at a value leaves it; code with no rule may change it", looks],
])("%s", { timeout: 60_000 }, (_, works) => {
  const said = saidOf(works);

  expect(said).toEqual(wanted(works));
});
