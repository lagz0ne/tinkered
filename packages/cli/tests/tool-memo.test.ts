import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

<<<<<<< HEAD
=======
/** How `tinker` runs an app's test command: in a shell, and it asks for text. */
const asked = { shell: true, encoding: "utf8" } as const;

>>>>>>> claude/project-thread-o93pl9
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

<<<<<<< HEAD
  const real = spawnSync(command, { cwd: first, shell: true });
  const kept = spawnSync(command, { cwd: second, shell: true });
=======
  const real = spawnSync(command, { cwd: first, ...asked });
  const kept = spawnSync(command, { cwd: second, ...asked });
>>>>>>> claude/project-thread-o93pl9

  expect(count()).toBe(1);
  expect(real).toMatchObject({ status: 3, stdout: `from ${first}\n` });
  expect(kept).toMatchObject({ status: 3, stdout: `from ${second}\n`, stderr: "" });
  expect(readFileSync(join(second, "copy.txt"), "utf8")).toBe("é");
  expect(existsSync(join(second, "old.txt"))).toBe(false);
});

test("another file, env or command runs the tool", () => {
  const { spawnSync, command, count } = setup();
  const app = (text: string) => folder({ "a.txt": text });
<<<<<<< HEAD
  spawnSync(command, { cwd: app("1"), shell: true });

  spawnSync(command, { cwd: app("2"), shell: true });
  spawnSync(command, { cwd: app("1"), shell: true, env: { ...process.env, TINKER_MUTANT: "x" } });
  spawnSync(`${command};`, { cwd: app("1"), shell: true });
=======
  spawnSync(command, { cwd: app("1"), ...asked });

  spawnSync(command, { cwd: app("2"), ...asked });
  spawnSync(command, { cwd: app("1"), ...asked, env: { ...process.env, TINKER_MUTANT: "x" } });
  spawnSync(`${command};`, { cwd: app("1"), ...asked });
>>>>>>> claude/project-thread-o93pl9

  expect(count()).toBe(4);
});

test("the file that a test run writes for tinker is there again", () => {
  const { spawnSync } = setup();
  const run = () => {
    const path = join(folder(), "exits.tsv");
    const env = { ...process.env, TINKER_EXITS: path };
<<<<<<< HEAD
    spawnSync('echo found > "$TINKER_EXITS"', { cwd: folder(), shell: true, env });
=======
    spawnSync('echo found > "$TINKER_EXITS"', { cwd: folder(), ...asked, env });
>>>>>>> claude/project-thread-o93pl9
    return readFileSync(path, "utf8");
  };

  expect(run()).toBe("found\n");
  expect(run()).toBe("found\n");
});

test("a tool it does not know always runs", () => {
  const { spawnSync } = setup();
  const app = folder();
<<<<<<< HEAD
  const read = () => spawnSync("sh", ["-c", "cat a.txt"], { cwd: app }).stdout;
=======
  const read = () => spawnSync("sh", ["-c", "cat a.txt"], { cwd: app, encoding: "utf8" }).stdout;
>>>>>>> claude/project-thread-o93pl9

  writeFileSync(join(app, "a.txt"), "1");
  expect(read()).toBe("1");
  writeFileSync(join(app, "a.txt"), "2");
  expect(read()).toBe("2");
});
<<<<<<< HEAD
=======

test("a run that does not ask for text gets no kept text", () => {
  const { spawnSync, command, count } = setup();
  const app = folder({ "a.txt": "1" });
  spawnSync(command, { cwd: app, ...asked });

  expect(spawnSync(command, { cwd: app, shell: true }).stdout).toEqual(
    Buffer.from(`from ${app}\n`),
  );
  expect(count()).toBe(2);
});
>>>>>>> claude/project-thread-o93pl9
