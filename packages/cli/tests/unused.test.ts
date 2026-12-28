import {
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

const folders: string[] = [];
const { CI } = process.env;

/** With `CI` set, no run keeps facts for the next one. */
beforeAll(() => {
  delete process.env.CI;
});

afterAll(() => {
  process.env.CI = CI;
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: {
      target: "esnext",
      module: "esnext",
      moduleResolution: "bundler",
      jsx: "preserve",
      skipLibCheck: true,
      types: ["node"],
      paths: { "@/*": ["./src/*"] },
    },
    include: ["src", "cmds", "lib", "tests"],
  }),
  "vite.config.ts": `
    import { defineConfig } from "vite-plus";
    import { gates } from "${at("src/config.ts")}";
    export default defineConfig({
      lint: {
        ignorePatterns: ["node_modules/**"],
        options: { typeAware: true },
        overrides: [{ files: ["src/**"], rules: gates }],
      },
    });
  `,
  "tinker.json": JSON.stringify({ entries: ["cmds/*.ts"] }),
};

type Files = Readonly<Record<string, string>>;

function write(folder: string, files: Files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

function appOf(files: Files) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-unused-"));
  folders.push(folder);
  write(folder, { ...configs, ...files });

  mkdirSync(join(folder, "node_modules"));
  for (const name of readdirSync(at("node_modules"))) {
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }
  return folder;
}

type Finding = { path: string; line: number; rule: string; what: string };
type Report = { kind: string; findings?: Finding[]; warnings?: Finding[] };

/** The warnings of an app whose check is OK, or what is red in it. */
const warningsIn = (folder: string) => {
  const { out } = main(["check", folder, "--write", "--json"], "/");
  const { kind, findings = [], warnings = [] }: Report = JSON.parse(out);
  if (kind !== "ok") return findings.map(({ path, line, what }) => `red: ${path}:${line} ${what}`);
  const unused = warnings.filter(({ rule }) => rule === "tinker/unused");
  return unused.map(({ path, what }) => `${path} ${what}`);
};

/**
 * The warnings of each case, from one check of one app: a case has its own `src/`, `lib/` and
 * `cmds/`, and its own labels.
 */
function warningsOfEach(cases: Readonly<Record<string, Files>>) {
  const placed = Object.values(cases).flatMap((files, at) =>
    Object.entries(files).map(([path, text]) => [
      path.replace("/", `/c${at}/`),
      text
        .replaceAll("@/", `@/c${at}/`)
        .replaceAll(/"\.\.\/(src|lib)\//g, `"../../$1/c${at}/`)
        .replaceAll('label: "', `label: "c${at}.`),
    ]),
  );
  const config = { "tinker.json": `{ "entries": ["cmds/**/*.ts"] }` };
  const all = warningsIn(appOf({ ...config, ...Object.fromEntries(placed) }));

  return Object.fromEntries(
    Object.keys(cases).map((name, at) => [
      name,
      all
        .filter((line) => line.includes(`/c${at}/`))
        .map((line) => line.replaceAll(`/c${at}/`, "/").replaceAll(`c${at}.`, "")),
    ]),
  );
}

/** One answer for each case of a table. */
const each = <Of, To>(cases: Readonly<Record<string, Of>>, to: (of: Of) => To) =>
  Object.fromEntries(Object.entries(cases).map(([name, of]) => [name, to(of)]));

/** A run reads the types of a whole app: over the usual 5 seconds on a busy machine. */
const slow = { timeout: 60_000 };

/** The issue's app: the command opens a door, and only a test counts them. */
const doors = {
  "src/doors.ts": `
    import { data, operation } from "@tinkered/core";

    const doors = data<string[]>({ label: "doors.list", initial: [] });
    const seen = data<number>({ label: "doors.seen", initial: 0 });

    export const open = operation({
      label: "door.open",
      depends: { doors: doors.controller, seen: seen.controller },
      run: ({ doors, seen }) => {
        doors.set(["front"]);
        seen.set(1);
        return { kind: "opened" as const };
      },
    });

    export const count = operation({
      label: "door.count",
      depends: { doors: doors.controller },
      run: ({ doors }) => ({ kind: "counted" as const, count: doors.get().length }),
    });
  `,
  "cmds/main.ts": `
    import { createScope } from "@tinkered/core";
    import { open } from "@/doors";

    export const opened = createScope().run(open);
  `,
  "tests/doors.test.ts": `
    import { createScope } from "@tinkered/core";
    import { count, open } from "@/doors";

    export const counted = [createScope().run(open), createScope().run(count)];
  `,
};

test(
  "an operation that only a test runs and a cell that nothing reads are warnings (#168)",
  slow,
  () => {
    const folder = appOf(doors);

    const { out, code } = main(["check", folder, "--write"], "/");

    expect(out.split("\n").slice(1)).toEqual([
      "warnings: 3 (they do not fail the check)",
      "src/doors.ts:17 tinker/unused door.count: only tests/doors.test.ts uses it",
      "src/doors.ts:5 tinker/unused doors.seen: written, and nothing reads it",
      "src/doors.ts:4 tinker/unused doors.list: written, and only unused code reads it",
      "  fix: delete it, or name the file that starts it in `entries`",
      "tinker check: OK",
      "",
    ]);
    expect(code).toBe(0);
  },
);

test("with no `entries`, the check says nothing about unused code", slow, () => {
  const folder = appOf({ ...doors, "tinker.json": "{}" });

  expect(warningsIn(folder)).toEqual([]);
});

test("an entry that names no file of the app stops the run", slow, () => {
  const folder = appOf({ ...doors, "tinker.json": `{ "entries": ["cmds/*.ts", "cmd/*.ts"] }` });

  const { code, err } = main(["check", folder], "/");

  expect(err).toBe("tinker.json: `entries` names no file of tsconfig.json: cmd/*.ts\n");
  expect(code).toBe(2);
});

test("`entries` is a list of globs", slow, () => {
  const folder = appOf({ ...doors, "tinker.json": `{ "entries": "cmds/*.ts" }` });

  const { err } = main(["check", folder], "/");

  expect(err).toContain("`entries` lists the files that start the app, as globs");
});

/** A file with operations that do nothing but be there. */
const opsOf = (...names: string[]) =>
  [
    `import { operation } from "@tinkered/core";`,
    ...names.map(
      (name) => `export const ${name} = operation({ label: "${name}", run: () => "${name}" });`,
    ),
  ].join("\n");

/**
 * Each way to name an operation, from a command: an operation that it does not name is unused. The
 * plain functions are in `lib/`, where the check has no rule for them.
 */
const ways: Record<string, Files> = {
  "a function of another file": {
    "lib/page.ts": `
      import { a } from "../src/ops";
      export function page() { return a; }
    `,
    "cmds/main.ts": `
      import { page } from "../lib/page";
      export const used = [page];
    `,
  },
  "a namespace in a namespace": {
    "lib/ops.ts": `export * as ops from "../src/ops";`,
    "cmds/main.ts": `
      import * as door from "../lib/ops";
      export const used = [door.ops.a];
    `,
  },
  "functions and files that go round": {
    "lib/ping.ts": `
      import { pong } from "./pong";
      export const ping = (): unknown => pong;
    `,
    "lib/pong.ts": `
      import { ping } from "./ping";
      import { a } from "../src/ops";
      export const pong = (): unknown => [ping, a];
    `,
    "cmds/main.ts": `
      import { ping } from "../lib/ping";
      export const used = [ping];
    `,
  },
  "a call in a file that is only loaded": {
    "lib/plugin.ts": `
      import { a } from "../src/ops";
      export const other = 1;
      export const all = [String(a)];
    `,
    "cmds/main.ts": `
      import { other } from "../lib/plugin";
      export const used = [other];
    `,
  },
  "a tagged text in a file that is only loaded": {
    "lib/plugin.ts": `
      import { a } from "../src/ops";
      export const other = 1;
      export const all = String.raw\`${"${a}"}\`;
    `,
    "cmds/main.ts": `
      import { other } from "../lib/plugin";
      export const used = [other];
    `,
  },
  "an operation in the exports of another file's object": {
    "src/api.ts": `
      import { a } from "./ops";
      export const api = { ops: { a } };
    `,
    "cmds/main.ts": `
      import { api } from "@/api";
      export const used = [api.ops];
    `,
  },
  "a name through a door, with another name": {
    "lib/index.ts": `export { a as first } from "../src/ops";`,
    "cmds/main.ts": `
      import { first as run } from "../lib/index";
      export const used = [run];
    `,
  },
  "a member of a namespace": {
    "cmds/main.ts": `
      import * as ops from "@/ops";
      export const used = [ops.a];
    `,
  },
  "an import in a function": {
    "lib/page.ts": `
      import { a } from "../src/ops";
      export const page = () => a;
    `,
    "lib/go.ts": `export const go = () => import("./page");`,
    "cmds/main.ts": `
      import { go } from "../lib/go";
      export const used = [go];
    `,
  },
  "a worker's file": {
    "src/worker.ts": `
      import { a } from "./ops";
      console.log(a);
    `,
    "cmds/main.ts": `export const used = new URL("../src/worker.ts", import.meta.url);`,
  },
  "a worker's file, by the name that its build has": {
    "src/worker.ts": `
      import { a } from "./ops";
      console.log(a);
    `,
    "cmds/main.ts": `export const used = new URL("../src/worker.js", import.meta.url);`,
  },
  "a file that is only loaded": {
    "src/plugin.ts": `
      import { a } from "./ops";
      const all: unknown[] = [];
      all.push(a);
    `,
    "cmds/main.ts": `import "@/plugin";`,
  },
  "a call that a loaded file makes": {
    "src/plugin.ts": `
      import { a } from "./ops";
      export const byName = new Map([["a", a]]);
      export const other = 1;
    `,
    "cmds/main.ts": `
      import { other } from "@/plugin";
      export const used = [other];
    `,
  },
  "a default export": {
    "src/home.ts": `
      import { a } from "./ops";
      export default { a };
    `,
    "cmds/main.ts": `
      import home from "@/home";
      export const used = [home];
    `,
  },
  "a default export with a name": {
    "lib/home.ts": `
      import { a } from "../src/ops";
      export default function Home() { return a; }
    `,
    "cmds/main.ts": `
      import Page from "../lib/home";
      export const used = [Page];
    `,
  },
  "a class": {
    "lib/home.ts": `
      import { a } from "../src/ops";
      export class Home { run() { return a; } }
    `,
    "cmds/main.ts": `
      import { Home } from "../lib/home";
      export const used = [Home];
    `,
  },
  "an element": {
    "lib/home.tsx": `
      import { a } from "../src/ops";
      declare global { namespace JSX { interface Element {} } }
      const Row = (): JSX.Element => { console.log(a); return {}; };
      export const Home = () => <Row />;
    `,
    "cmds/main.ts": `
      import { Home } from "../lib/home";
      export const used = [Home];
    `,
  },
  "a const with names of its own": {
    "src/home.ts": `
      import { a } from "./ops";
      export const { first, second: [third] } = { first: a, second: [a] };
    `,
    "cmds/main.ts": `
      import { third } from "@/home";
      export const used = [third];
    `,
  },
};

test("each way to name an operation from a command uses it", slow, () => {
  const found = warningsOfEach(
    each(ways, (files) => ({ "src/ops.ts": opsOf("a", "b"), ...files })),
  );

  expect(found).toEqual(each(ways, () => ["src/ops.ts b: nothing uses it"]));
});

/** Uses of the whole file of an operation, or of code that the check does not look into. */
const wholes: Record<string, Files> = {
  "a namespace": {
    "cmds/main.ts": `
      import * as ops from "@/ops";
      export const used = Object.keys(ops);
    `,
  },
  "a namespace of a namespace": {
    "lib/ops.ts": `export * as ops from "../src/ops";`,
    "cmds/main.ts": `
      import { ops } from "../lib/ops";
      export const used = [ops];
    `,
  },
  "a file that is loaded later": {
    "lib/go.ts": `export const go = () => import("../src/ops");`,
    "cmds/main.ts": `
      import { go } from "../lib/go";
      export const used = [go];
    `,
  },
};

test("a use of a whole file uses each operation in it", slow, () => {
  const found = warningsOfEach(each(wholes, (files) => ({ "src/ops.ts": opsOf("a"), ...files })));

  expect(found).toEqual(each(wholes, () => []));
});

/** Code that names an operation, and does not use it; then who the warning says does. */
const noUses: Record<string, [who: string, files: Files]> = {
  "a default that nothing imports": [
    "only unused code uses it",
    {
      "src/plugin.ts": `
        import { a } from "./ops";
        export default { a };
        export const other = 1;
      `,
      "cmds/main.ts": `
        import { other } from "@/plugin";
        export const used = [other];
      `,
    },
  ],
  "a class that nothing makes": [
    "only lib/tools.ts uses it",
    {
      "lib/tools.ts": `
        import { a } from "../src/ops";
        export class Tool { run() { return a; } }
        export const other = 1;
      `,
      "cmds/main.ts": `
        import { other } from "../lib/tools";
        export const used = [other];
      `,
    },
  ],
  "a text with the name of its file": [
    "nothing uses it",
    {
      "cmds/main.ts": `
        import type { a } from "@/ops";
        export type Used = typeof a;
        export const used = [String("@/ops")];
      `,
    },
  ],
  "another member with its name": [
    "nothing uses it",
    {
      "src/ops.ts": `${opsOf("a")}\nexport const sizes = { a: 1 };`,
      "cmds/main.ts": `
        import { sizes } from "@/ops";
        export const used = [sizes.a];
      `,
    },
  ],
  "its type": [
    "nothing uses it",
    {
      "cmds/main.ts": `
        import type { a } from "@/ops";
        export type Used = typeof a;
      `,
    },
  ],
  "an export of a door that a command imports": [
    "nothing uses it",
    {
      "lib/index.ts": `export { a } from "../src/ops";\nexport const other = 1;`,
      "cmds/main.ts": `
        import { other } from "../lib/index";
        export const used = [other];
      `,
    },
  ],
  "a file that only a type is taken from": [
    "only unused code uses it",
    {
      "src/plugin.ts": `
        import { a } from "./ops";
        console.log(a);
        export type Other = 1;
      `,
      "cmds/main.ts": `
        import type { Other } from "@/plugin";
        export const used: Other = 1;
      `,
    },
  ],
  "a function that nothing calls": [
    "only lib/tools.ts uses it",
    {
      "lib/tools.ts": `
        import { a } from "../src/ops";
        export function tool() { return a; }
        export const other = 1;
      `,
      "cmds/main.ts": `
        import { other } from "../lib/tools";
        export const used = [other];
      `,
    },
  ],
  "a name inside a function that is the same": [
    "nothing uses it",
    {
      "src/ops.ts": `
        ${opsOf("a")}
        export const other = operation({ label: "other", run: () => { const a = 1; return a; } });
      `,
      "cmds/main.ts": `
        import { other } from "@/ops";
        export const used = [other];
      `,
    },
  ],
};

test("code that names an operation and does not run is no use of it", slow, () => {
  const found = warningsOfEach(
    each(noUses, ([, files]) => ({ "src/ops.ts": opsOf("a"), ...files })),
  );

  expect(found).toEqual(each(noUses, ([who]) => [`src/ops.ts a: ${who}`]));
});

/** A capsule with three exports, and what a command does with it. */
const mail = {
  "src/mail.ts": `
    import { capsule, operation, resource, tag } from "@tinkered/core";
    const send = operation({ label: "mail.send", run: () => 1 });
    const list = operation({ label: "mail.list", run: () => 1 });
    const box = resource({ label: "mail.box", factory: () => 1 });
    const user = tag<string>({ label: "mail.user" });
    export const mail = capsule({
      label: "mail",
      exports: { send, all: list, box, user, old: operation({ label: "mail.old", run: () => 1 }) },
    });
  `,
};

const unusedIn = (...names: string[]) =>
  names.map((name) => `src/mail.ts ${name}: nothing uses it`);

const capsules: Record<string, [command: string, unused: string[]]> = {
  "a capsule that is only installed uses none of its exports": [
    `export const used = createScope({ capsules: [mail] });`,
    unusedIn("mail.send", "mail.list", "mail.box", "mail.user", "mail.old"),
  ],
  "an install in a choice is no use too": [
    `export const used = createScope({ capsules: [...(process.env.ON ? [mail] : [])] });`,
    unusedIn("mail.send", "mail.list", "mail.box", "mail.user", "mail.old"),
  ],
  "a member uses one export": [
    `export const used = [mail.send, mail["all"]];`,
    unusedIn("mail.box", "mail.user", "mail.old"),
  ],
  "a member of a capsule in brackets or with a mark uses one export": [
    `export const used = [(mail).send, mail!.all];`,
    unusedIn("mail.box", "mail.user", "mail.old"),
  ],
  "names taken out of a capsule use those exports": [
    `const { send, old: last } = mail;\nexport const used = [send, last];`,
    unusedIn("mail.list", "mail.box", "mail.user"),
  ],
  "an install behind a condition is no use too": [
    `export const used = createScope({ capsules: (process.env.ON && [mail]) || [] });`,
    unusedIn("mail.send", "mail.list", "mail.box", "mail.user", "mail.old"),
  ],
  "a capsule given to a call in the list uses each export": [
    `export const used = createScope({ capsules: [Object.freeze(mail)] });`,
    [],
  ],
  "a capsule given to other code uses each export": [`export const used = Object.keys(mail);`, []],
  "the rest of a capsule uses each export": [
    `const { send, ...others } = mail;\nexport const used = [send, others];`,
    [],
  ],
};

test("an export of a capsule is used when code takes it from there", slow, () => {
  const found = warningsOfEach(
    each(capsules, ([command]) => ({
      ...mail,
      "cmds/main.ts": `
        import { createScope } from "@tinkered/core";
        import { mail } from "@/mail";
        export const scope = createScope;
        ${command}
      `,
    })),
  );

  expect(found).toEqual(each(capsules, ([, unused]) => unused));
});

test("a capsule with its config filled gives the exports of the one it is made of", slow, () => {
  const folder = appOf({
    "src/store.ts": `
      import { capsule, operation } from "@tinkered/core";
      const read = operation({ label: "store.read", run: () => 1 });
      export const stores = capsule({ label: "store", exports: { read } });
    `,
    "cmds/main.ts": `
      import { stores } from "@/store";
      const store = stores({});
      export const used = [store.read];
    `,
  });

  expect(warningsIn(folder)).toEqual([]);
});

test("an unused capsule is a warning, and what only unused code uses comes last", slow, () => {
  const folder = appOf({
    "src/a.ts": `
      import { capsule, operation } from "@tinkered/core";
      const inner = operation({ label: "a.inner", run: () => 1 });
      const outer = operation({
        label: "a.outer",
        depends: { inner },
        run: ({ inner }) => inner.run(),
      });
      export const a = capsule({ label: "a", exports: { outer } });
    `,
    "cmds/main.ts": `export const used = 1;`,
    "tests/a.test.ts": `import { a } from "@/a";\nexport const run = [a.outer];`,
    "tests/b.test.ts": `import { a } from "@/a";\nexport const run = [a.outer];`,
    "tests/c.test.ts": `import { a } from "@/a";\nexport const run = [a.outer];`,
    "tests/d.test.ts": `import { a } from "@/a";\nexport const run = [a.outer];`,
  });
  const four = "tests/a.test.ts, tests/b.test.ts, tests/c.test.ts, 1 more use it";

  expect(warningsIn(folder)).toEqual([
    `src/a.ts a.outer: only ${four}`,
    `src/a.ts a: only ${four}`,
    "src/a.ts a.inner: only unused code uses it",
  ]);
});

/** What reads a cell that an operation of the command writes. */
const readers: Record<string, [code: string, isRead: boolean]> = {
  "an operation that gives it to code the check cannot read": [
    `declare const keep: (all: unknown) => void;
    export const extra = operation({
      label: "extra",
      depends: { seen: seen.controller },
      run: ({ seen }) => {
        seen.set(2);
        keep(seen);
      },
    });`,
    true,
  ],
  "an operation that reads it": [
    `export const extra = operation({
      label: "extra",
      depends: { seen: seen.controller },
      run: ({ seen }) => seen.get(),
    });`,
    true,
  ],
  "an operation that has its value": [
    `export const extra = operation({ label: "extra", depends: { seen }, run: ({ seen }) => seen });`,
    true,
  ],
  "a value of the file": [`export const extra = [seen];`, true],
  "an operation that writes it too": [
    `export const extra = operation({
      label: "extra",
      depends: { seen: seen.controller },
      run: ({ seen }) => seen.set(2),
    });`,
    false,
  ],
  "a capsule that only exports it": [
    `const own = capsule({ label: "own", exports: { seen } });
    export const extra = createScope({ capsules: [own] });`,
    false,
  ],
  "a capsule that exports it and has a hook": [
    `const own = capsule({
      label: "own",
      exports: { seen },
      hooks: { write: () => undefined },
    });
    export const extra = createScope({ capsules: [own] });`,
    true,
  ],
};

const cells = (code: string) => ({
  "src/cells.ts": `
    import { capsule, createScope, data, operation } from "@tinkered/core";
    export const made = [capsule, createScope];
    export const seen = data<number>({ label: "seen", initial: 0 });
    export const open = operation({
      label: "open",
      depends: { seen: seen.controller },
      run: ({ seen }) => seen.set(1),
    });
    ${code}
  `,
  "cmds/main.ts": `
    import { extra, open } from "@/cells";
    export const used = [open, extra];
  `,
});

test("a cell that is written and that no live code reads is a warning", slow, () => {
  const unread = "src/cells.ts seen: written, and nothing reads it";

  const found = warningsOfEach(each(readers, ([code]) => cells(code)));

  expect(found).toEqual(each(readers, ([, isRead]) => (isRead ? [] : [unread])));
});

test("a cell that only a test or unused code reads names them", slow, () => {
  const folder = appOf({
    ...cells(`
      export const extra = 1;
      export const old = operation({ label: "old", depends: { seen }, run: ({ seen }) => seen });
    `),
    "tests/seen.test.ts": `import { seen } from "@/cells";\nexport const run = [seen];`,
  });

  expect(warningsIn(folder)).toEqual([
    "src/cells.ts old: nothing uses it",
    "src/cells.ts seen: written, and only unused code, tests/seen.test.ts read it",
  ]);
});

test("a cell of a command that nothing names is no warning: the command is an entry", slow, () => {
  const folder = appOf({
    "cmds/main.ts": `
      import { data } from "@tinkered/core";
      export const spare = data<number>({ label: "spare", initial: 0 });
    `,
  });

  expect(warningsIn(folder)).toEqual([]);
});

test("a default that only a test imports names the test, in the order of the files", slow, () => {
  const only = (label: string) => `
    import { operation } from "@tinkered/core";
    export default operation({ label: "${label}", run: () => 1 });
  `;
  const folder = appOf({
    "src/z.ts": only("z"),
    "src/b.ts": only("b"),
    "cmds/main.ts": `export const used = 1;`,
    "tests/z.test.ts": `import one from "@/z";\nexport const run = [one];`,
    "tests/b.test.ts": `import one from "@/b";\nimport two from "@/z";\nexport const run = [one, two];`,
  });

  expect(warningsIn(folder)).toEqual([
    "src/b.ts b: only tests/b.test.ts uses it",
    "src/z.ts z: only tests/b.test.ts, tests/z.test.ts use it",
  ]);
});

test("the next run sees what an edit of the command uses", slow, () => {
  const folder = appOf(doors);
  const before = warningsIn(folder);

  write(folder, {
    "cmds/main.ts": `
      import { count, open } from "@/doors";
      export const used = [open, count];
    `,
  });

  expect(before).toEqual([
    "src/doors.ts door.count: only tests/doors.test.ts uses it",
    "src/doors.ts doors.seen: written, and nothing reads it",
    "src/doors.ts doors.list: written, and only unused code reads it",
  ]);
  expect(warningsIn(folder)).toEqual(["src/doors.ts doors.seen: written, and nothing reads it"]);
});

test("the next run sees that a test does not name a unit any more", slow, () => {
  const folder = appOf(doors);
  warningsIn(folder);

  write(folder, { "tests/doors.test.ts": "export {};" });

  expect(warningsIn(folder)[0]).toBe("src/doors.ts door.count: nothing uses it");
  expect(readFileSync(join(folder, "tinker.graph"), "utf8")).not.toContain("unused");
});

test("the next run sees that the command only loads a file", slow, () => {
  const folder = appOf(doors);
  warningsIn(folder);

  write(folder, { "cmds/main.ts": `import "@/doors";` });

  expect(warningsIn(folder)[0]).toBe("src/doors.ts door.open: only tests/doors.test.ts uses it");
});

test("a run with no kept facts, as in CI, gives the same warning", slow, () => {
  const folder = appOf({
    "src/a.ts": opsOf("a"),
    "cmds/main.ts": `export const used = 1;`,
    "tests/a.test.ts": `import { a } from "@/a";\nexport const run = [a];`,
  });

  process.env.CI = "1";
  const found = warningsIn(folder);
  delete process.env.CI;

  expect(found).toEqual(["src/a.ts a: only tests/a.test.ts uses it"]);
});
