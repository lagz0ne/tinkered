import {
  cpSync,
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

import { afterAll, beforeAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links each package of its `node_modules`. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const app = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: {
      target: "esnext",
      module: "esnext",
      moduleResolution: "bundler",
      skipLibCheck: true,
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
};

/** An edit of one file, by what the graph must see of it in the files that it does not touch. */
const edits: Record<string, { file: keyof typeof app; from: string; to: string; line: string }> = {
  "a word that an operation writes": {
    file: "src/first.ts",
    from: `status: "closed"`,
    to: `status: "sent"`,
    line: "state pr.status#opened>sent check{first}",
  },
  "a schema below the one of an operation that two others call, with the same type": {
    file: "src/words.ts",
    from: "z.string()",
    to: "z.string().toUpperCase()",
    line: "state pr.status#any>closed by{last,second}",
  },
  "the body of a function that an operation calls": {
    file: "src/helpers.ts",
    from: `db.update(pr).set({ status: "marked" })`,
    to: `db.insert(pr).values({ id: 3, status: "marked" })`,
    line: "state pr.status#new>? by{first}",
  },
  "a change of an object that another file made": {
    file: "src/third.ts",
    from: "export const third = (): void => {};",
    to: `
      import { patch } from "./hits";
      export const third = (): void => { patch.status = String(Date.now()); };
    `,
    line: "state pr.status#any>? by{second}",
  },
  "a call that leaves something in a map of a module": {
    file: "src/third.ts",
    from: "export const third = (): void => {};",
    to: `
      import { hits } from "./hits";
      export const third = (): void => { hits.set("a", 1); };
    `,
    line: "needs{await,drizzle-orm,state}",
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

/** An app with a `node_modules` of its own: there the graph leaves its facts. */
function folderOf() {
  const folder = mkdtempSync(join(tmpdir(), "tinker-kept-"));
  folders.push(folder);

  for (const name of ["drizzle-orm", "zod", "@tinkered/core"]) {
    const link = join(folder, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(at(`node_modules/${name}`), link);
  }

  mkdirSync(join(folder, "src"));
  for (const [path, text] of Object.entries(app)) writeFileSync(join(folder, path), text);
  return folder;
}

const graphOf = (folder: string) => main(["graph", folder], "/").out;

const store = "node_modules/.cache/tinker";

test.each(Object.entries(edits))("after an edit, the graph has %s", (_, edit) => {
  const folder = folderOf();
  const other = folderOf();
  const before = graphOf(folder);

  writeFileSync(join(folder, edit.file), app[edit.file].replace(edit.from, edit.to));
  cpSync(join(folder, "src"), join(other, "src"), { recursive: true });
  const after = graphOf(folder);

  expect(before).not.toContain(edit.line);
  expect(after).toContain(edit.line);
  expect(after).toBe(graphOf(other));
});

test("a file of facts that is cut off counts as none", () => {
  const folder = folderOf();
  const before = graphOf(folder);
  const [name = ""] = readdirSync(join(folder, store));
  const file = join(folder, store, name);
  writeFileSync(file, readFileSync(file, "utf8").slice(0, 999));

  const after = graphOf(folder);

  expect(after).toBe(before);
});

test("a CI run leaves no facts", () => {
  const folder = folderOf();
  process.env.CI = "1";

  graphOf(folder);
  delete process.env.CI;

  expect(existsSync(join(folder, store))).toBe(false);
});
