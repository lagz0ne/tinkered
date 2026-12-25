import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { version } from "typescript-api";
import { afterAll, beforeAll, expect, test } from "vitest";

import { writeCache } from "@/cache";
import { main } from "@/index";

/** This package's folder: an app links each package of its `node_modules`. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** Two packages: a type of `@words/inner`, which has its types in a third, is in what `outer` says. */
const packages = {
  "node_modules/@types/words__inner/package.json": JSON.stringify({ name: "@types/words__inner" }),
  "node_modules/@types/words__inner/index.d.ts": `
    export interface Word { size: 1 }
    export interface Note { status: string }
  `,
  "node_modules/outer/package.json": JSON.stringify({
    name: "outer",
    types: "index.d.ts",
    dependencies: { "@types/words__inner": "*" },
  }),
  "node_modules/outer/index.d.ts": `
    import type { Word } from "@words/inner";
    export declare const word: () => Word;
    export declare const sign: () => { kind: "plus" } | undefined;
  `,
};

/** An operation that gives what a function of another file gives. */
const gives = (label: string, name: string, from: string) => `
  import { operation } from "@tinkered/core";
  import { ${name} } from "${from}";
  export const ${label} = operation({ label: "${label}", run: () => ${name}() });
`;

const app = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: {
      target: "esnext",
      module: "esnext",
      moduleResolution: "bundler",
      skipLibCheck: true,
      paths: { "@/*": ["./src/*"] },
    },
    include: ["src"],
  }),
  "src/schema.ts": `
    import { integer, pgTable, text } from "drizzle-orm/pg-core";
    export const pr = pgTable("pr", { id: integer("id"), status: text("status").notNull() });
  `,
  "src/store.ts": `
    import { resource } from "@tinkered/core";
    import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
    declare const opened: PgAsyncDatabase<PgQueryResultHKT>;
    export const db = resource({ label: "db", factory: () => opened });
    export type Db = typeof opened;
  `,
  "src/words.ts": `
    import { z } from "zod";
    export const word = z.string();
  `,
  "src/contract.ts": `
    import { z } from "zod";
    import { word } from "./words";
    export const row = z.object({ status: word });
  `,
  "src/helpers.ts": `
    import { pr } from "./schema";
    import type { Db } from "./store";
    export const mark = async (db: Db): Promise<void> => {
      await db.update(pr).set({ status: "marked" });
    };
  `,
  "src/hits.ts": `
    export const hits = new Map<string, number>();
    export const patch = { status: "patched" };
  `,
  "src/tags.ts": `
    import { tag } from "@tinkered/core";
    export const user = tag<string>({ label: "user", default: "none" });
  `,
  "src/first.ts": `
    import { operation } from "@tinkered/core";
    import { eq } from "drizzle-orm";
    import { z } from "zod";
    import { row } from "./contract";
    import { mark } from "./helpers";
    import { hits } from "./hits";
    import { pr } from "./schema";
    import { db } from "./store";
    import { user } from "./tags";
    export const first = operation({
      label: "first",
      input: z.object({ from: z.string() }),
      depends: { db, user },
      run: async ({ db }) => {
        const found = await db.select().from(pr).where(eq(pr.id, 1));
        const was = row.parse(found[0]);
        if (was.status !== "opened") return undefined;
        await db.update(pr).set({ status: "closed" }).where(eq(pr.id, 1));
        await mark(db);
        return hits.get("a");
      },
    });
  `,
  "src/second.ts": `
    import { operation } from "@tinkered/core";
    import { first } from "./first";
    import { patch } from "./hits";
    import { pr } from "./schema";
    import { db } from "./store";
    export const second = operation({
      label: "second",
      depends: { db, first: first.controller },
      run: async ({ db, first }) => {
        await db.update(pr).set({ status: "opened" });
        await db.update(pr).set(patch);
        await first.run({ input: { from: "second" } });
      },
    });
  `,
  "src/last.ts": `
    import { operation } from "@tinkered/core";
    import { first } from "./first";
    export const last = operation({
      label: "last",
      depends: { first: first.controller },
      run: async ({ first }) => {
        await first.run({ input: { from: "last" } });
      },
    });
  `,
  "src/third.ts": `export const third = (): void => {};\n`,
  "src/names.ts": `export { hits as counts } from "./hits";\n`,
  "src/globals.d.ts": `interface Level { size: 1 }\n`,
  "src/level.ts": `
    import { operation } from "@tinkered/core";
    declare const level: () => Level;
    export const levels = operation({ label: "levels", run: () => level() });
  `,
  "src/more.ts": `
    import "@words/inner";
    declare module "@words/inner" {
      interface Word { length: 1 }
      interface Note { size: number }
    }
  `,
  "src/word.ts": `
    import { operation } from "@tinkered/core";
    import { sign, word } from "outer";
    export const said = operation({ label: "said", run: () => word() });
    export const signed = operation({ label: "signed", run: () => sign() });
  `,
  "src/rows/index.ts": `
    export interface Row { size: 1 }
    export declare const row: () => Row;
  `,
  "src/kinds.ts": `export interface Kind { size: 1 }\n`,
  "src/make.ts": `
    import { row } from "@/rows";
    import { base } from "./base";
    export const make = () => row();
    export const lay = () => base();
  `,
  "src/maker.ts": `
    import { inside } from "./inside";
    import { lay, make } from "./make";
    export const maker = () => { inside(); return make(); };
    export const layer = () => { inside(); return lay(); };
  `,
  "src/most.ts": `
    import type { layer, maker } from "./maker";
    export declare const most: () => ReturnType<typeof maker>;
    export declare const least: () => ReturnType<typeof layer>;
  `,
  "src/made.ts": gives("made", "most", "./most"),
  "src/spelling.ts": `
    import type { Word } from "@words/inner";
    export interface Spelling extends Word {}
  `,
  "src/spell.ts": `
    import type { Spelling } from "./spelling";
    export declare const spell: () => Spelling;
  `,
  "src/spelled.ts": gives("spelled", "spell", "./spell"),
  "src/kindly.ts": `
    import type { Kind } from "./kinds";
    export declare const kindly: () => Kind;
  `,
  "src/kindled.ts": gives("kindled", "kindly", "./kindly"),
  "src/inside.ts": `export const inside = () => 1;\n`,
  "src/base.ts": `
    export interface Base { size: 1 }
    export declare const base: () => Base;
  `,
  "src/plain.ts": `
    import type { Base } from "./base";
    import { inside } from "./inside";
    export interface Plain extends Base {}
    export const plain = (): void => void inside();
  `,
  "src/pass.ts": `
    import type { Plain } from "./plain";
    export declare const pass: () => Plain;
  `,
  "src/passed.ts": gives("passed", "pass", "./pass"),
  "src/box.ts": `
    export const box = { one: { status: "boxed", id: 1 }, two: { status: "b", size: 1 } };
  `,
  "src/mine.ts": `export type Mine = { status: string; size: number };\n`,
  "src/other.ts": `
    interface Hidden { status: string; size: number }
    export type Other = Hidden;
  `,
  "src/change.ts": `
    import { box } from "./box";
    import type { Mine } from "./mine";
    import type { Other } from "./other";
    const each = (mine: Mine) => { mine.status = String(Date.now()); };
    const also = (other: Other) => { other.status = String(Date.now()); };
    export const change = (): void => {
      each(box.two);
      also(box.two);
    };
  `,
  "src/note.ts": `
    import type { Note } from "@words/inner";
    import { box } from "./box";
    const each = (note: Note) => { note.status = String(Date.now()); };
    export const note = (): void => each(box.two);
  `,
  "src/boxer.ts": `
    import { operation } from "@tinkered/core";
    import { box } from "./box";
    import { pr } from "./schema";
    import { db } from "./store";
    export const boxer = operation({
      label: "boxer",
      depends: { db },
      run: async ({ db }) => {
        await db.update(pr).set(box.one);
      },
    });
  `,
  "src/odd.ts": `
    export const Odd = class { private size = 1; };
    export declare const odd: () => { size: 1 };
  `,
  "src/oddly.ts": gives("oddly", "odd", "./odd"),
  "lib/one.ts": `export const one = 1;\n`,
};

const files = { ...packages, ...app };

/** An edit of one file, by what the graph must have after it, and the operations it `reads` again. */
type Edit = {
  file: keyof typeof files;
  from: string;
  to: string;
  line: string;
  reads: readonly string[];
};

const every = [
  "boxer",
  "first",
  "kindled",
  "last",
  "levels",
  "made",
  "oddly",
  "passed",
  "said",
  "second",
  "signed",
  "spelled",
];

/** An edit that no type shows: the file of the operation imports the edited one. */
const inHelper: Edit = {
  file: "src/helpers.ts",
  from: `db.update(pr).set({ status: "marked" })`,
  to: `db.insert(pr).values({ id: 3, status: "marked" })`,
  line: "state pr.status#new>? by{first}",
  reads: ["first"],
};

const edits: Record<string, Edit> = {
  "a word that an operation writes": {
    file: "src/first.ts",
    from: `status: "closed"`,
    to: `status: "sent"`,
    line: "state pr.status#opened>sent check{first}",
    reads: ["first", "last", "second"],
  },
  "a schema below the one of an operation that two others call, with the same type": {
    file: "src/words.ts",
    from: "z.string()",
    to: "z.string().toUpperCase()",
    line: "state pr.status#any>closed by{last,second}",
    reads: [],
  },
  "the body of a function that an operation calls": inHelper,
  "a change of an object that another file made": {
    file: "src/third.ts",
    from: "export const third = (): void => {};",
    to: `
      import { patch } from "./hits";
      export const third = (): void => { patch.status = String(Date.now()); };
    `,
    line: "state pr.status#any>? by{second}",
    reads: [],
  },
  "a call that leaves something in a map of a module": {
    file: "src/third.ts",
    from: "export const third = (): void => {};",
    to: `
      import { hits } from "./hits";
      export const third = (): void => { hits.set("a", 1); };
    `,
    line: "needs{await,drizzle-orm,state} tables{read:pr,",
    reads: [],
  },
  "a call that leaves something in a map with another name": {
    file: "src/third.ts",
    from: "export const third = (): void => {};",
    to: `
      import { counts } from "./names";
      export const third = (): void => { counts.set("a", 1); };
    `,
    line: "needs{await,drizzle-orm,state} tables{read:pr,",
    reads: [],
  },
  "a tag with a value of its own for one session": {
    file: "src/third.ts",
    from: "export const third = (): void => {};",
    to: `
      import { createScope } from "@tinkered/core";
      import { user } from "./tags";
      export const third = (): void => {
        createScope().createSession({ tags: [user("a")] });
      };
    `,
    line: "needs{await,drizzle-orm,tag:user}",
    reads: [],
  },
  "a type that all files see": {
    file: "src/globals.d.ts",
    from: "size: 1",
    to: `kind: "high"`,
    line: "levels exits{high}",
    reads: every,
  },
  "a type that a file adds to a package that another package uses": {
    file: "src/more.ts",
    from: "length: 1",
    to: `kind: "two"`,
    line: "said exits{two}",
    reads: ["said", "signed", "spelled"],
  },
  "a type two files away": {
    file: "src/base.ts",
    from: "size: 1",
    to: `kind: "other"`,
    line: "passed exits{other}",
    reads: ["made", "passed"],
  },
  "a type that only the file of a change sees": {
    file: "src/mine.ts",
    from: "; size: number",
    to: "",
    line: "state pr.status#any>? by{boxer}",
    reads: [],
  },
  "a type of a change that its file does not export": {
    file: "src/other.ts",
    from: "; size: number",
    to: "",
    line: "state pr.status#any>? by{boxer}",
    reads: [],
  },
  "a type of a change that a file adds to a package": {
    file: "src/more.ts",
    from: "interface Note { size: number }",
    to: "",
    line: "state pr.status#any>? by{boxer}",
    reads: ["said", "signed", "spelled"],
  },
  "a type that a file between names by another path": {
    file: "src/rows/index.ts",
    from: "size: 1",
    to: `kind: "line"`,
    line: "made exits{line}",
    reads: ["made"],
  },
  "a type of a file whose declarations cannot be printed": {
    file: "src/odd.ts",
    from: "{ size: 1 }",
    to: `{ kind: "even" }`,
    line: "oddly exits{even}",
    reads: ["oddly"],
  },
  "a type of a package": {
    file: "node_modules/outer/index.d.ts",
    from: `"plus"`,
    to: `"less"`,
    line: "signed exits{less,value}",
    reads: every,
  },
  "a compiler option": {
    file: "tsconfig.json",
    from: `"skipLibCheck":true`,
    to: `"skipLibCheck":true,"strict":false`,
    line: "signed exits{plus} ",
    reads: every,
  },
  "a line of code outside the app's folders": {
    file: "lib/one.ts",
    from: "one = 1;",
    to: "one = 1;\nexport const two = 2;",
    line: "outside lib files{1} lines{2}",
    reads: [],
  },
};

const folders: string[] = [];
const { CI } = process.env;

beforeAll(() => {
  delete process.env.CI;
});

afterAll(() => {
  process.env.CI = CI;
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function write(folder: string, texts: Record<string, string>) {
  for (const [path, text] of Object.entries(texts)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

/** An app with a `node_modules` of its own: there the graph leaves its facts. */
function folderOf(edited: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "Tinker-kept-"));
  folders.push(folder);
  write(folder, { ...files, ...edited });

  mkdirSync(join(folder, "node_modules/@tinkered"));
  for (const name of ["drizzle-orm", "zod", "@tinkered/core"]) {
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }
  return folder;
}

const graphOf = (folder: string) => main(["graph", folder], "/").out;

/** The file of facts that a run left. */
function factsOf(folder: string) {
  const store = join(folder, "node_modules/.cache/tinker");
  return existsSync(store) ? readdirSync(store).map((name) => join(store, name)) : [];
}

/** What the last run read of each operation: a mark here shows in each line that comes from it. */
const operations = /(?<="needs":\[)/g;

/** Each word that the last run found a status to become. */
const states = /(?<="to":\["[^"]+)(?="\],"written")/g;

/** Puts a mark in some facts of the last run. */
function mark(folder: string, facts: RegExp, text: string) {
  for (const file of factsOf(folder)) {
    writeFileSync(file, readFileSync(file, "utf8").replaceAll(facts, text));
  }
}

const unmarked = (graph: string) => graph.replaceAll(/,?~kept/g, "");

/** The operations with a line that does not come from the last run. */
const readIn = (graph: string) =>
  every.filter((name) => !new RegExp(`^${name} .*~kept`, "m").test(graph));

test.each(Object.entries(edits))("after an edit, the graph has %s", (_, edit) => {
  const folder = folderOf();
  const edited = { [edit.file]: files[edit.file].replace(edit.from, edit.to) };
  const before = graphOf(folder);
  mark(folder, operations, '"~kept",');

  write(folder, edited);
  const after = graphOf(folder);

  expect(before).not.toContain(edit.line);
  expect(unmarked(after)).toContain(edit.line);
  expect(unmarked(after)).toBe(graphOf(folderOf(edited)));
  expect(readIn(after)).toEqual(edit.reads);
});

test("with no edit, each line comes from the last run", () => {
  const folder = folderOf();
  const before = graphOf(folder);
  mark(folder, operations, '"~kept",');
  mark(folder, states, "~kept");

  const after = graphOf(folder);

  expect(unmarked(after)).toBe(before);
  expect(after.split("\n").filter((line) => !line.includes("~kept"))).toEqual([
    "outside lib files{1} lines{1}",
    "",
  ]);
});

test.each(["./kinds", "@/kinds"])("a type that a file adds to %s may be in each file", (kinds) => {
  const adds = (part: string) => ({
    "src/adds.ts": `
      import "${kinds}";
      declare module "${kinds}" { interface Kind { ${part} } }
    `,
  });
  const folder = folderOf(adds("length: 1"));
  graphOf(folder);
  mark(folder, operations, '"~kept",');

  write(folder, adds(`kind: "added"`));
  const after = graphOf(folder);

  expect(after).toContain("kindled exits{added}");
  expect(readIn(after)).toEqual(every);
});

test("a type that a file uses only inside its functions is not in the files that import it", () => {
  const folder = folderOf();
  graphOf(folder);
  mark(folder, operations, '"~kept",');

  write(folder, { "src/inside.ts": `export const inside = () => "one";\n` });

  expect(readIn(graphOf(folder))).toEqual([]);
});

test("a new file that an import now names is read", () => {
  const folder = folderOf();
  graphOf(folder);

  write(folder, {
    "src/rows.ts": `
      export type Row = { kind: "new" };
      export declare const row: () => Row;
    `,
  });

  expect(graphOf(folder)).toContain("made exits{new}");
});

/** The types engine as it is on a disk that ignores case: a Mac's, or one of Windows. */
const ignoresCase = {
  "tinker.json": JSON.stringify({ types: "tsrs" }),
  "node_modules/tsrs/package.json": JSON.stringify({
    name: "tsrs",
    version,
    type: "module",
    exports: { "./sync": "./sync.js" },
  }),
  "node_modules/tsrs/sync.js": `
    import { API as Own } from ${JSON.stringify(import.meta.resolve("typescript-api/sync"))};
    export class API extends Own {
      constructor(options) {
        super({ ...options, useCaseSensitiveFileNames: false });
      }
    }
  `,
};

test("on a disk that ignores case, a fact hangs on the code of other files too", () => {
  const { file, from, to, line } = inHelper;
  const folder = folderOf(ignoresCase);
  graphOf(folder);

  write(folder, { [file]: files[file].replace(from, to) });

  expect(graphOf(folder)).toContain(line);
});

test("a file of facts that is cut off counts as none", () => {
  const folder = folderOf();
  const before = graphOf(folder);
  for (const file of factsOf(folder)) {
    writeFileSync(file, readFileSync(file, "utf8").slice(0, 999));
  }

  const after = graphOf(folder);

  expect(after).toBe(before);
});

test("an app in a workspace leaves its facts in the workspace", () => {
  const folder = folderOf();
  write(folder, { "apps/one/src/a.ts": "export const a = 1;\n", "apps/one/tsconfig.json": "{}" });

  graphOf(join(folder, "apps/one"));

  expect(factsOf(folder)).toHaveLength(1);
});

test.each([
  [
    "with no node_modules",
    (folder: string) => rmSync(join(folder, "node_modules"), { recursive: true }),
  ],
  [
    "whose node_modules takes no new folder",
    (folder: string) => write(folder, { "node_modules/.cache": "a file" }),
  ],
])("an app %s leaves no facts", (_, change) => {
  const folder = folderOf();
  change(folder);

  const graph = graphOf(folder);

  expect(graph).toContain("first exits{value}");
  expect(factsOf(folder)).toEqual([]);
});

test("a CI run leaves no facts", () => {
  const folder = folderOf();
  process.env.CI = "1";

  graphOf(folder);
  delete process.env.CI;

  expect(factsOf(folder)).toEqual([]);
});

test("an app whose tsconfig runs code of its own leaves no facts", () => {
  const folder = folderOf({ "tinker.json": JSON.stringify({ runExternalCode: true }) });

  graphOf(folder);

  expect(factsOf(folder)).toEqual([]);
});

test("a text that is too long for a cache file is not there, and any other error stands", () => {
  const path = join(mkdtempSync(join(tmpdir(), "tinker-cache-")), "a", "facts.json");
  const raising = (error: Error) => () => {
    throw error;
  };

  expect(writeCache(path, raising(new RangeError("Invalid string length")))).toBe(false);
  expect(existsSync(path)).toBe(false);
  expect(() => writeCache(path, raising(new TypeError("no text")))).toThrow("no text");
  expect(writeCache(path, () => "facts")).toBe(true);
  expect(readFileSync(path, "utf8")).toBe("facts");
});
