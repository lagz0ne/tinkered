import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterAll, expect, test } from "vitest";

import { toolMemo } from "./tool-memo";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function folder(files: Record<string, string> = {}) {
  const path = mkdtempSync(join(tmpdir(), "tool-memo-"));
  folders.push(path);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(path, name), text);
  return path;
}

/** How `tinker` runs an app's test command: in a shell, and it asks for text. */
const asked = { shell: true, encoding: "utf8" } as const;

/** A memo, and an app's test command that leaves one line per real run outside the app. */
function setup() {
  const runs = join(folder(), "runs");
  const spawnSync = toolMemo(folder());
  const command = `echo run >> ${runs}; echo from $PWD; cat a.txt > copy.txt; rm -f old.txt; exit 3`;
  const count = () => readFileSync(runs, "utf8").trimEnd().split("\n").length;
  return { spawnSync, command, count };
}

test("an app with the same files gets the kept answer, with its own paths and files", () => {
  const { spawnSync, command, count } = setup();
  const [first, second] = [
    folder({ "a.txt": "é", "old.txt": "" }),
    folder({ "a.txt": "é", "old.txt": "" }),
  ];

  const real = spawnSync(command, { cwd: first, ...asked });
  const kept = spawnSync(command, { cwd: second, ...asked });

  expect(count()).toBe(1);
  expect(real).toMatchObject({ status: 3, stdout: `from ${first}\n` });
  expect(kept).toMatchObject({ status: 3, stdout: `from ${second}\n`, stderr: "" });
  expect(readFileSync(join(second, "copy.txt"), "utf8")).toBe("é");
  expect(existsSync(join(second, "old.txt"))).toBe(false);
});

test("another file, env or command runs the tool", () => {
  const { spawnSync, command, count } = setup();
  const app = (text: string) => folder({ "a.txt": text });
  spawnSync(command, { cwd: app("1"), ...asked });

  spawnSync(command, { cwd: app("2"), ...asked });
  spawnSync(command, { cwd: app("1"), ...asked, env: { ...process.env, TINKER_MUTANT: "x" } });
  spawnSync(`${command};`, { cwd: app("1"), ...asked });

  expect(count()).toBe(4);
});

test("the facts that tinker keeps of the last run are not part of the app", () => {
  const { spawnSync, command, count } = setup();
  const [first, second] = [folder({ "a.txt": "1" }), folder({ "a.txt": "1" })];
  const facts = join(second, "node_modules/.cache/tinker");
  mkdirSync(facts, { recursive: true });
  writeFileSync(join(facts, "graph.json"), "{}");

  for (const cwd of [first, second]) spawnSync(command, { cwd, ...asked });

  expect(count()).toBe(1);
  expect(readFileSync(join(facts, "graph.json"), "utf8")).toBe("{}");
});

test("the file that a test run writes for tinker is there again", () => {
  const { spawnSync } = setup();
  const run = () => {
    const path = join(folder(), "exits.tsv");
    const env = { ...process.env, TINKER_EXITS: path };
    spawnSync('echo found > "$TINKER_EXITS"', { cwd: folder(), ...asked, env });
    return readFileSync(path, "utf8");
  };

  expect(run()).toBe("found\n");
  expect(run()).toBe("found\n");
});

test("a tool it does not know always runs", () => {
  const { spawnSync } = setup();
  const app = folder();
  const read = () => spawnSync("sh", ["-c", "cat a.txt"], { cwd: app, encoding: "utf8" }).stdout;

  writeFileSync(join(app, "a.txt"), "1");
  expect(read()).toBe("1");
  writeFileSync(join(app, "a.txt"), "2");
  expect(read()).toBe("2");
});

test("a run that does not ask for text gets no kept text", () => {
  const { spawnSync, command, count } = setup();
  const app = folder({ "a.txt": "1" });
  spawnSync(command, { cwd: app, ...asked });

  expect(spawnSync(command, { cwd: app, shell: true }).stdout).toEqual(
    Buffer.from(`from ${app}\n`),
  );
  expect(count()).toBe(2);
});

test("a changed file of this package that an app names, or that one imports, runs the tool", () => {
  const { spawnSync, command, count } = setup();
  const own = mkdtempSync(join(process.cwd(), "tests", "tool-memo-"));
  folders.push(own);
  const write = (name: string, text: string) => writeFileSync(join(own, name), text);
  const run = () =>
    spawnSync(command, { cwd: folder({ "a.txt": `import "${join(own, "door")}";` }), ...asked });

  write("door.ts", `import { one } from "./deep";`);
  write("deep.ts", "1");
  run();
  run();
  expect(count()).toBe(1);

  write("deep.ts", "2");
  run();
  expect(count()).toBe(2);
});

test("Stryker's mutants in the copy of such a file do not run the tool, a change in the file does", () => {
  const { spawnSync, command, count } = setup();
  const own = mkdtempSync(join(process.cwd(), "tests", "tool-memo-"));
  const sandbox = join(process.cwd(), ".stryker-tmp", `sandbox-${basename(own)}`);
  const copy = join(sandbox, "tests", basename(own));
  folders.push(own, sandbox);
  mkdirSync(copy, { recursive: true });
  const run = () =>
    spawnSync(command, { cwd: folder({ "a.txt": `import "${join(copy, "door")}";` }), ...asked });

  writeFileSync(join(own, "door.ts"), "1");
  writeFileSync(join(copy, "door.ts"), "mutants of one lane");
  run();
  writeFileSync(join(copy, "door.ts"), "mutants of another lane");
  run();
  expect(count()).toBe(1);

  writeFileSync(join(own, "door.ts"), "2");
  run();
  expect(count()).toBe(2);
});

test("git lists the files of a repo each time, as its index is no text of the app", () => {
  const spawnSync = toolMemo(folder());
  const app = folder({ "a.txt": "1" });
  const git = (...args: string[]) =>
    spawnSync("git", args, { cwd: app, encoding: "utf8", env: { PATH: process.env.PATH } }).stdout;

  git("init");
  expect(git("ls-files", "--cached")).toBe("");
  git("add", "a.txt");
  expect(git("ls-files", "--cached")).toBe("a.txt\n");
});

test("a run while the memo is off is a real one, and leaves the kept answer as it is", () => {
  let isOn = true;
  const spawnSync = toolMemo(folder(), () => isOn);
  const cwd = folder({ "a.txt": "1" });
  const run = () => spawnSync("echo $$", { cwd, encoding: "utf8", shell: true }).stdout;

  const kept = run();
  isOn = false;
  expect(run()).not.toBe(kept);
  isOn = true;
  expect(run()).toBe(kept);
});
