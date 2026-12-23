import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { main } from "@/index";

/**
 * One way to write a change of a status, and the lines it must give. The code runs in the
 * operation `<name>.go` of `form.ts.txt`, with a `row` of the table `<name>`, whose status is
 * `a`, `b` or `c`. `to("b")` is the update to `b`, `find()` a read of the row, `lockAll()` a lock of
 * the table, and `$T` the table. `part` is the code of a second operation, `<name>.part`, that
 * `go` can call, and `deep` of a third one that `part` can call. `beside` is code next to them,
 * and `other` code of another module, that they have as `other`. `column` is the code of the
 * status in the schema. A line with no name is for `<name>.go`.
 */
export type Form = {
  go: string;
  part?: string;
  deep?: string;
  beside?: string;
  other?: string;
  column?: string;
  lines: string[];
};

/** This package's folder: an app links its `node_modules`, with Core, zod and Drizzle. */
const at = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

const textOf = (file: string) => readFileSync(at(`tests/forms/${file}.ts.txt`), "utf8");

const compilerOptions = {
  target: "esnext",
  module: "esnext",
  moduleResolution: "bundler",
  skipLibCheck: true,
};

/** The files that each app of forms has. */
const own = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions,
    include: ["src"],
  }),
  "vite.config.ts": `import { defineConfig } from "vite-plus";\n\nexport default defineConfig({});\n`,
  "src/store.ts": textOf("store"),
};

const byDefault = `text("status").default("d").notNull()`;

const tableOf = ([name, { column = byDefault }]: [string, Partial<Form>]) =>
  `export const ${name} = pgTable("${name}", { id: integer("id").notNull(), status: ${column} });`;

/** The operations of a form. */
function codeOf([name, { beside = "", deep = "", part = "", go }]: [string, Form]) {
  const code: Record<string, string> = { beside, deep, part, go };
  return textOf("form")
    .replaceAll(/\$(beside|deep|part|go)/g, (_, key: string) => code[key] ?? "")
    .replaceAll("lockAll()", `tx.select().from($name).for("update")`)
    .replaceAll("find()", `read.run({ input })`)
    .replaceAll(/to\((".")\)/g, "tx.update($name).set({ status: $1 }).where(eq($name.id, 1))")
    .replaceAll(/\$name|\$T/g, name);
}

/**
 * The graph of an app with these forms. Each test reads its own app, so a tool that plants a bug
 * knows which tests run the code.
 */
function graphOf(forms: Record<string, Form>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-forms-"));
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  mkdirSync(join(folder, "src"));

  const files = {
    ...own,
    "src/schema.ts": [
      `import { integer, pgTable, text } from "drizzle-orm/pg-core";`,
      ...Object.entries({ users: {}, teams: {}, seats: {}, ...forms }).map(tableOf),
    ].join("\n"),
    "src/other.ts": Object.values(forms)
      .map(({ other = "" }) => other)
      .join("\n"),
    "src/ops.ts": [textOf("head"), ...Object.entries(forms).map(codeOf)].join("\n"),
  };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(folder, path), text);

  const { out } = main(["graph", folder], "/");
  rmSync(folder, { recursive: true });
  return out.split("\n");
}

/**
 * The state lines of each form, without those of its inserts of `a` and `c`, and its lock lines,
 * short as a form writes them. Forms can share a lock line: each has its own operations in it.
 */
export function linesOf(forms: Record<string, Form>) {
  const printed = graphOf(forms);
  return Object.keys(forms).map((name) => {
    const start = `state ${name.toLowerCase()}.status#`;
    const states = printed.filter((line) => line.startsWith(start) && !/#new>[ac] /.test(line));
    const locks = printed.flatMap((line) => {
      const [, order, by = ""] = /^(lock \S+ by)\{(.*)\}$/.exec(line) ?? [];
      const own = by.split(",").filter((label) => label.startsWith(`${name}.`));
      return own.length ? [`${order}{${own.join()}}`] : [];
    });
    const lines = [...states.map((line) => line.replace(start, "")), ...locks];
    return [name, ...lines.map((line) => line.replace(`{${name}.go}`, ""))];
  });
}

/** What `linesOf` must give. */
export const expected = (forms: Record<string, Form>) =>
  Object.entries(forms).map(([name, { lines }]) => [name, ...lines]);
