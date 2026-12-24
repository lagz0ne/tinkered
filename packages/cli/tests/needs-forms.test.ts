import { expect, test } from "vitest";

import { saidOf, wanted } from "./forms/works";
import type { Work } from "./forms/works";

const times: Record<string, Work> = {
  dateNow: { go: `return Date.now();`, needs: `Date.now` },
  dateNew: { go: `return new Date();`, needs: `Date.now` },
  dateNewBare: { go: `return new Date;`, needs: `Date.now` },
  dateNewAt: { go: `return new Date(input.n);`, needs: `` },
  dateCall: { go: `return Date();`, needs: `Date.now` },
  dateParse: { go: `return Date.parse(input.text);`, needs: `` },
  dateUtc: { go: `return Date.UTC(2026, 1);`, needs: `` },
  dateIs: { go: `return (input as object) instanceof Date;`, needs: `` },
  datePassed: { go: `return [1].map(Date);`, needs: `Date.now` },
  dateMember: { go: `return { Date: 1 }.Date;`, needs: `` },
  random: { go: `return Math.random();`, needs: `Math.random` },
  round: { go: `return Math.round(input.n);`, needs: `` },
  formatNone: { go: `return new Intl.DateTimeFormat('en').format();`, needs: `Date.now` },
  formatParts: { go: `return new Intl.DateTimeFormat('en').formatToParts();`, needs: `Date.now` },
  formatAt: { go: `return new Intl.DateTimeFormat('en').formatToParts(input.n);`, needs: `` },
  formatOther: { go: `return new Intl.DateTimeFormat('en').formatRange(1, 2);`, needs: `` },
};

const hosts: Record<string, Work> = {
  global: { go: `return globalThis;`, needs: `state` },
  globalMember: { go: `return (globalThis as { a?: number }).a;`, needs: `state` },
  waited: {
    go: `const one = async () => { await Promise.resolve(1); }; void one; return 1;`,
    needs: `await`,
  },
  ofPage: { go: `return location.href;`, needs: `page` },
  fetched: { go: `return fetch(input.text);`, needs: `page` },
  timer: { go: `return setTimeout(() => undefined, 1);`, needs: `page` },
  urls: { go: `return new URL(input.text).host;`, needs: `` },
  urlMade: { go: `return URL.canParse(input.text);`, needs: `` },
  encoded: { go: `return new TextEncoder().encode(btoa(input.text));`, needs: `` },
  cloned: { go: `return structuredClone(input);`, needs: `` },
  request: { go: `return new Request(input.text).headers.get('a');`, needs: `` },
  body: { go: `return new Response(input.text).text();`, needs: `` },
  element: { go: `return document.body.focus();`, needs: `page` },
  parsed: {
    go: `return parse(input.text);`,
    beside: `import { parse } from 'mail-parse';`,
    needs: `mail-parse`,
  },
  parsedAs: {
    go: `return read(input.text);`,
    beside: `import { parse as read } from 'mail-parse';`,
    needs: `mail-parse`,
  },
  parsedAll: {
    go: `return mail.parse(input.text);`,
    beside: `import * as mail from 'mail-parse';`,
    needs: `mail-parse`,
  },
  parsedIn: {
    go: `return tidy(input.text);`,
    beside: `import { parse } from 'mail-parse'; const tidy = (text: string) => parse(text.trim());`,
    needs: `mail-parse`,
  },
  parsedTwo: {
    go: `return tidy(input.text);`,
    beside: `import { parse } from 'mail-parse'; const inner = (text: string) => parse(text); function tidy(text: string) { return inner(text.trim()); }`,
    needs: `mail-parse`,
  },
  parsedOther: {
    go: `return other.tidy(input.text);`,
    other: `import { parse } from 'mail-parse'; export const tidy = (text: string) => parse(text);`,
    needs: `mail-parse`,
  },
  parsedShort: {
    go: `return { parse };`,
    beside: `import { parse } from 'mail-parse';`,
    needs: `mail-parse`,
  },
  parsedType: {
    go: `const own: typeof parse | undefined = undefined; return own;`,
    beside: `import { parse } from 'mail-parse';`,
    needs: ``,
  },
  parsedNot: {
    go: `return tidy(input.text);`,
    beside: `import { parse } from 'mail-parse'; const tidy = (text: string) => text.trim(); export const far = (text: string) => parse(text);`,
    needs: ``,
  },
  parsedLate: { go: `return import('mail-parse');`, needs: `mail-parse` },
  parsedLateOwn: { go: `return import('./units');`, needs: `` },
  parsedLateNode: { go: `return import('node:fs');`, needs: `node` },
  parsedLateAny: { go: `return import(input.text);`, needs: `given` },
};

const helpers: Record<string, Work> = {
  parsedNew: {
    go: `return new Box().at;`,
    beside: `class Box { at = Date.now(); }`,
    needs: `Date.now`,
  },
  parsedNewIn: {
    go: `return new Box().at;`,
    beside: `class Box { at: number; constructor() { this.at = Date.now(); } }`,
    needs: `Date.now`,
  },
  parsedNewUp: {
    go: `return new Box().at;`,
    beside: `class Base { at = Date.now(); } class Box extends Base { constructor() { super(); } }`,
    needs: `Date.now`,
  },
  parsedGetter: {
    go: `return box.at;`,
    beside: `const box = { get at() { return Date.now(); } };`,
    needs: `Date.now`,
  },
  parsedGetterOther: {
    go: `return box.b;`,
    beside: `const box = { get at() { return Date.now(); }, b: 1 };`,
    needs: ``,
  },
  parsedMethod: {
    go: `return box.at();`,
    beside: `const box = { at() { return Date.now(); } };`,
    needs: `Date.now`,
  },
  parsedMethodRef: {
    go: `return box.at;`,
    beside: `const box = { at() { return Date.now(); } };`,
    needs: ``,
  },
  parsedMember: {
    go: `return box.at();`,
    beside: `const box = { at: () => Date.now() };`,
    needs: `Date.now`,
  },
  parsedTag: {
    go: "return word`a`;",
    beside: "const word = (text: TemplateStringsArray) => `${text[0]}${Date.now()}`;",
    needs: `Date.now`,
  },
  parsedTagPlain: {
    go: "return word`a`;",
    beside: `const word = (text: TemplateStringsArray) => text[0];`,
    needs: ``,
  },
  parsedTagGiven: {
    go: "return pick()`a`;",
    beside: `const pick = () => String.raw;`,
    needs: `given`,
  },
};

const given: Record<string, Work> = {
  given: {
    go: `return say(input.text);`,
    beside: `declare const say: (text: string) => string;`,
    needs: `given`,
  },
  givenMade: {
    go: `return say(input.text);`,
    beside: `const make = () => (text: string) => text; const say = make();`,
    needs: `given`,
  },
  givenPassed: {
    go: `return ['a'].map(say);`,
    beside: `declare const say: (text: string) => string;`,
    needs: `given`,
  },
  givenPassedPlain: {
    go: `return ['a'].map(say);`,
    beside: `const say = (text: string) => text;`,
    needs: ``,
  },
  givenPassedValue: { go: `return ['a'].concat(word);`, beside: `const word = 'b';`, needs: `` },
  givenPicked: {
    go: `return table[input.key]();`,
    beside: `const table = { a: () => 1, b: () => 2 };`,
    needs: `given`,
  },
  givenHere: { go: `return (() => 1)();`, needs: `` },
  givenHereNamed: { go: `return (function own() { return 1; })();`, needs: `` },
  givenTwice: { go: `return make()();`, beside: `const make = () => () => 1;`, needs: `given` },
  givenInput: { go: `const own = (text: string) => text; return own(input.text);`, needs: `` },
  givenMember: {
    go: `return tools.say(input.text);`,
    beside: `declare const tools: { say(text: string): string };`,
    needs: `given`,
  },
};

const own: Record<string, Work> = {
  own: { go: `const rows: number[] = []; rows.push(1); return rows;`, needs: `` },
  ownHelper: {
    go: `return pile(input.text);`,
    beside: `const pile = (text: string) => { const all: string[] = []; all.push(text); return all; };`,
    needs: ``,
  },
  key: {
    go: `return { count: 1 };`,
    beside: `let count = 0; export const up = () => { count += 1; };`,
    needs: ``,
  },
  keyMember: {
    go: `return input.n;`,
    beside: `let n = 0; export const up = () => { n += 1; };`,
    needs: ``,
  },
  valueMember: {
    go: `return { a: count };`,
    beside: `let count = 0; export const up = () => { count += 1; };`,
    needs: `state`,
  },
  typeOnly: {
    go: `const own: Kept = { n: 1 }; return own;`,
    beside: `const kept = { n: 0 }; type Kept = typeof kept; export const up = () => { kept.n += 1; };`,
    needs: ``,
  },
};

const short: Record<string, Work> = {
  shortLet: {
    go: `return { count };`,
    beside: `let count = 0; export const up = () => { count += 1; };`,
    needs: `state`,
  },
  shortImported: {
    go: `const all = { hits }; all.hits.n += 1; return 1;`,
    beside: `import { hits } from './shortImported.other';`,
    other: `export const hits = { n: 0 };`,
    needs: `state`,
  },
  shortImportedElse: {
    go: `const all = { hits }; return all.hits.n;`,
    beside: `import { hits } from './shortImportedElse.other';`,
    other: `export const hits = { n: 0 }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
  shortOutside: {
    go: `return all.hits.n;`,
    beside: `const hits = { n: 0 }; const all = { hits }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
  shortFetch: { go: `return { fetch };`, beside: ``, needs: `page` },
  shortImportedOut: {
    go: `return all.hits.n;`,
    beside: `import { hits } from './shortImportedOut.other'; const all = { hits };`,
    other: `export const hits = { n: 0 }; export const up = () => { hits.n += 1; };`,
    needs: `state`,
  },
};

/** A tag of one form, and code that may give it a value of its own. */
const tagged = (name: string, beside = "", depends = "who") => ({
  go: `return ownDeps;`,
  depends,
  beside: `
    import { capsule, createScope } from "@tinkered/core";
    export const who = tag<string>({ label: "${name}.who", default: "none" });
    ${beside}
  `,
});

const tags: Record<string, Work> = {
  tagPlain: { ...tagged("tagPlain"), needs: `` },
  tagSession: {
    ...tagged(
      "tagSession",
      `export const open = () => createScope().createSession({ tags: [who("a")] });`,
    ),
    needs: `tag:tagSession.who`,
  },
  tagFunction: {
    ...tagged(
      "tagFunction",
      `const open = function () { return createScope().createSession({ tags: [who("a")] }); }; void open;`,
    ),
    needs: `tag:tagFunction.who`,
  },
  tagMethod: {
    ...tagged(
      "tagMethod",
      `export const all = { open() { return createScope().createSession({ tags: [who("a")] }); } };`,
    ),
    needs: `tag:tagMethod.who`,
  },
  tagTop: {
    ...tagged("tagTop", `createScope().createSession({ tags: [who("a")] });`),
    needs: `tag:tagTop.who`,
  },
  tagScope: { ...tagged("tagScope", `createScope({ tags: [who("a")] });`), needs: `` },
  tagScopeIn: {
    ...tagged("tagScopeIn", `export const start = () => createScope({ tags: [who("a")] });`),
    needs: ``,
  },
  tagHookIn: {
    ...tagged(
      "tagHookIn",
      `export const start = () => createScope({ hooks: { run: ({ next }) => next({ tags: [who("a")] }) } });`,
    ),
    needs: `tag:tagHookIn.who`,
  },
  tagConfig: {
    ...tagged("tagConfig", `export const box = capsule({ label: "box", config: { who } });`),
    needs: ``,
  },
  tagDepends: {
    ...tagged(
      "tagDepends",
      `export const also = operation({ label: "tagDepends.also", depends: { who }, run: () => 1 });`,
    ),
    needs: ``,
  },
  tagExport: { ...tagged("tagExport", `export { who as whom };`), needs: `` },
  tagAlias: { ...tagged("tagAlias", `export const same = who;`), needs: `tag:tagAlias.who` },
  tagOther: {
    ...tagged("tagOther", "", `whose`),
    beside: `import { who as whose } from "./tagOther.other";`,
    other: `
      import { createScope, tag } from "@tinkered/core";
      export const who = tag<string>({ label: "tagOther.who", default: "none" });
      export const open = () => createScope().createSession({ tags: [who("a")] });
    `,
    needs: `tag:tagOther.who`,
  },
  tagMember: {
    ...tagged(
      "tagMember",
      `
        const one = { flag: tag<string>({ label: "tagMember.flag", default: "" }) };
        export const open = () => createScope().createSession({ tags: [one.flag("a")] });
      `,
      `flag: one.flag`,
    ),
    needs: `tag:?`,
  },
  tagHidden: {
    ...tagged("tagHidden", `const same = <T>(it: T) => it;`, `hidden: same(who)`),
    needs: `tag:?`,
  },
  tagHiddenOther: {
    ...tagged(
      "tagHiddenOther",
      `import { turn } from "./units"; const same = <T>(it: T) => it;`,
      `hidden: same(turn)`,
    ),
    needs: ``,
  },
  tagHiddenWork: {
    ...tagged(
      "tagHiddenWork",
      `
        const same = <T>(it: T) => it;
        const first = operation({ label: "tagHiddenWork.first", run: () => 1 });
      `,
      `hidden: same(first), edge: same(first.controller)`,
    ),
    needs: ``,
  },
};

test.each([
  ["a run that reads the clock or takes a chance says so", times],
  ["what the page, the host or a package does is a need; a plain value is none", hosts],
  ["the code of the app that a run reaches is read in place", helpers],
  ["a function that the code does not show is given", given],
  ["only a use of a value is a need: no key, no type, and nothing that the run makes", own],
  ["a name in a short member is a use of its value, through an import too", short],
  ["a tag is a need when the app may give it a value below the scope", tags],
])("%s", { timeout: 60_000 }, (_, works) => {
  const said = saidOf(works);

  expect(said).toEqual(wanted(works));
});
