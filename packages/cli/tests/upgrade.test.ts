import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vite-plus/test";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
};

/** A capsule on 0.36: its hooks read `event.op`, `event.cell` and `event.is`. */
const tapBefore = [
  `import { capsule, data, operation } from "@tinkered/core";`,
  ``,
  `const seen = data<string[]>({ label: "tap.seen", initial: [] });`,
  ``,
  `const kept = { role: "state", explain: "Each run the tap saw" } as const;`,
  ``,
  `export const send = operation({`,
  `  label: "mail.send",`,
  `  run: (_, { input }: { input: string }) => input,`,
  `});`,
  ``,
  `export const tap = capsule({`,
  `  label: "tap",`,
  `  exports: { seen },`,
  `  hooks: {`,
  `    run(event) {`,
  `      const label = "label" in event.op ? event.op.label : "inline";`,
  `      if (event.is(send)) event.load(seen, kept).update((list) => [...list, label]);`,
  `      return event.next();`,
  `    },`,
  `    write(event) {`,
  `      if (event.cell === seen) return;`,
  `      event.next();`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const audit = capsule({`,
  `  label: "audit",`,
  `  hooks: {`,
  `    write({ cell, next }) {`,
  `      if (cell !== seen) next();`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `/** A plain object with an \`op\`, a \`cell\` and an \`is\`: no event. */`,
  `export const plain = { op: send, cell: seen, is: (unit: unknown) => unit === send };`,
  ``,
  `export const plainFacts = [plain.op.label, plain.cell.label, plain.is(send)];`,
].join("\n");

/** `tapBefore` on 0.37.0: `event.target` and `isEventFor`; `plain` and the destructure stay. */
const tapAfter = tapBefore
  .replace("import { capsule, data, operation }", "import { capsule, data, isEventFor, operation }")
  .replace('"label" in event.op ? event.op.label', '"label" in event.target ? event.target.label')
  .replace("if (event.is(send))", "if (isEventFor(event, send))")
  .replace("if (event.cell === seen)", "if (event.target === seen)");

/** A helper with no value import from Core: the codemod adds one line. */
const askBefore = [
  `import type { Capsule, Operation } from "@tinkered/core";`,
  ``,
  `export const isFor = (event: Capsule.Events["run"], op: Operation.Handle<unknown, string>) =>`,
  `  event.is(op);`,
].join("\n");

const askAfter = [
  `import type { Capsule, Operation } from "@tinkered/core";`,
  `import { isEventFor } from "@tinkered/core";`,
  ``,
  `export const isFor = (event: Capsule.Events["run"], op: Operation.Handle<unknown, string>) =>`,
  `  isEventFor(event, op);`,
].join("\n");

/** Helpers that may get no event: each place is left to the writer, by its line. */
const maybe = [
  `import { operation, type Capsule } from "@tinkered/core";`,
  ``,
  `export const send = operation({ label: "mail.send", run: () => "sent" });`,
  ``,
  `export const sent = (event: Capsule.Events["run"] | undefined) => event?.is(send) && event?.op;`,
  ``,
  `export const written = (event: Capsule.Events["write"] | null) => event?.cell;`,
  ``,
].join("\n");

/** A git hook sets `GIT_DIR`, which would point `git` at the hook's repo, not the app's: drop it. */
const gitFree = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);

/** A fresh app with these files over the configs; with `committed`, its own repo with one commit. */
function appOf(files: Record<string, string>, committed = false) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-upgrade-app-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  for (const [path, text] of Object.entries({ ...configs, ...files })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  if (!committed) return folder;

  const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, env: gitFree });
  writeFileSync(join(folder, ".gitignore"), "node_modules\n");
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "app");
  return folder;
}

/** A run of the 0.37.0 CLI: no notice, no registry, the test's own `PATH`. */
const self = { version: "0.37.0", env: { PATH: process.env.PATH }, registry: "data:,", now: 0 };

const read = (folder: string, path: string) => readFileSync(join(folder, path), "utf8");

test(
  "upgrade --from 0.36.12 moves event.op, event.cell and event.is to event.target and isEventFor",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/tap.ts": tapBefore, "src/ask.ts": askBefore });

    const { code, out } = main(["upgrade", folder, "--from", "0.36.12"], "/", self);

    expect({ tap: read(folder, "src/tap.ts"), ask: read(folder, "src/ask.ts") }).toEqual({
      tap: tapAfter,
      ask: askAfter,
    });
    expect(out).toBe(
      "src/tap.ts:31 event-target: rewrite by hand\n" +
        "codemod 0.37.0 event-target: 2 files, 1 place to rewrite by hand\n" +
        "Next: run `tinker check --write`, then read the diff.\n",
    );
    expect(code).toBe(0);
  },
);

test("a second upgrade --from 0.36.12 changes nothing", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/tap.ts": tapBefore, "src/ask.ts": askBefore });
  main(["upgrade", folder, "--from", "0.36.12"], "/", self);

  const { code, out } = main(["upgrade", folder, "--from", "0.36.12"], "/", self);

  expect({ tap: read(folder, "src/tap.ts"), ask: read(folder, "src/ask.ts") }).toEqual({
    tap: tapAfter,
    ask: askAfter,
  });
  expect(out.split("\n")[1]).toBe(
    "codemod 0.37.0 event-target: 0 files, 1 place to rewrite by hand",
  );
  expect(code).toBe(0);
});

test(
  "upgrade refuses a tree with changes under the root, but not in package.json (exit 2)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/tap.ts": tapBefore }, true);
    writeFileSync(join(folder, "src/tap.ts"), `${tapBefore}\n`);
    writeFileSync(join(folder, "src/new.ts"), "export {};\n");
    writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "app", version: "1.0.0" }));

    const { code, err } = main(["upgrade", folder, "--from", "0.36.12"], "/", self);

    expect(err).toBe(
      "tinker upgrade: commit or drop the changes first, so the diff is only the upgrade: " +
        "src/tap.ts, src/new.ts\n",
    );
    expect(read(folder, "src/tap.ts")).toBe(`${tapBefore}\n`);
    expect(code).toBe(2);
  },
);

test(
  "an event that may be undefined or null is left to the writer, by its place",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/maybe.ts": maybe });

    const { code, out } = main(["upgrade", folder, "--from", "0.36.12"], "/", self);

    expect(read(folder, "src/maybe.ts")).toBe(maybe);
    expect(out).toBe(
      "src/maybe.ts:5 event-target: rewrite by hand\n" +
        "src/maybe.ts:5 event-target: rewrite by hand\n" +
        "src/maybe.ts:7 event-target: rewrite by hand\n" +
        "codemod 0.37.0 event-target: 0 files, 3 places to rewrite by hand\n" +
        "Next: run `tinker check --write`, then read the diff.\n",
    );
    expect(code).toBe(0);
  },
);

test("upgrade --from on a root with no tsconfig.json is exit 2", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/tap.ts": tapBefore });
  rmSync(join(folder, "tsconfig.json"));

  const { code, err } = main(["upgrade", folder, "--from", "0.36.12"], "/", self);

  expect(err).toBe(
    `tinker upgrade: no tsconfig.json at ${folder}: a codemod reads the app's files through it\n`,
  );
  expect(read(folder, "src/tap.ts")).toBe(tapBefore);
  expect(code).toBe(2);
});

test("upgrade --from 0.37.0 runs no codemod", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/tap.ts": tapBefore });

  const { code, out } = main(["upgrade", folder, "--from", "0.37.0"], "/", self);

  expect(out).toBe(
    "no codemod is past 0.37.0\nNext: run `tinker check --write`, then read the diff.\n",
  );
  expect(read(folder, "src/tap.ts")).toBe(tapBefore);
  expect(code).toBe(0);
});

test("upgrade runs no codemod newer than the CLI itself", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/tap.ts": tapBefore });

  const { out } = main(["upgrade", folder, "--from", "0.36.0"], "/", {
    ...self,
    version: "0.36.12",
  });

  expect(out.split("\n")[0]).toBe("no codemod is past 0.36.0");
});

test("upgrade --from with no version is exit 2", () => {
  const { code, err } = main(["upgrade", "/", "--from", "latest"], "/", self);

  expect(err).toBe("tinker upgrade: --from latest is no version, as 0.36.12\n");
  expect(code).toBe(2);
});
