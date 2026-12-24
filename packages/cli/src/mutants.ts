/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

import { configOf } from "./config";
import { weave } from "./logic";
import type { Logic } from "./logic";
import { sourceOf, withTypes } from "./typed";

export declare namespace Mutants {
  type Options = {
    /** How many test runs go at once. */
    lanes: number;
    /** A command before each run, such as a fresh database: `{n}` is the lane. */
    before?: string;
    /** Values of the env, one lane apart: `{n}` is the lane. */
    each: Record<string, string>;
    /** Of all mutants, how many: an even spread, the same each time. */
    sample?: number;
    /** Only the mutants whose path has this text. */
    only?: string;
    /** Stop a mutant's run at its first red test: quick, but the kill list is short. */
    bail: boolean;
    /** Runs with no mutant awake, spread between the others: how often a run is red by itself. */
    controls: number;
    /** Leave out the mutants no test reaches: the plan has them. */
    reached: boolean;
    /** Faults in the code, in its SQL, or in both. */
    kinds?: readonly Logic.Kind[];
    out: string;
  };
  type Result = Logic.Mutant & {
    end: "killed" | "lives" | "no test" | "timeout";
    files: string[];
    /** The tests that went red, as `file > name`. */
    by: string[];
    ms: number;
  };
}

type Ran = { status: number | null; output: string; ms: number; late: boolean };

function run(line: string, cwd: string, env: NodeJS.ProcessEnv, limit: number) {
  return new Promise<Ran>((done) => {
    const start = Date.now();
    const child = spawn(line, { cwd, env, shell: true, detached: true });
    let output = "";
    let late = false;
    child.stdout.on("data", (text) => (output += text));
    child.stderr.on("data", (text) => (output += text));
    const timer = setTimeout(() => {
      late = true;
      if (child.pid) process.kill(-child.pid, "SIGKILL");
    }, limit);
    child.on("close", (status) => {
      clearTimeout(timer);
      done({ status, output, ms: Date.now() - start, late });
    });
  });
}

type Told = {
  testResults?: {
    name: string;
    status: string;
    startTime: number;
    endTime: number;
    message?: string;
    assertionResults: { status: string; fullName: string }[];
  }[];
};

/** The tests that went red, by the runner's own report. A file that did not load is red whole. */
function redIn(report: string, box: string) {
  if (!existsSync(report)) return undefined;
  const { testResults = [] }: Told = JSON.parse(readFileSync(report, "utf8"));
  return testResults.flatMap(({ name, status, assertionResults }) => {
    const file = relative(box, name);
    const red = assertionResults.filter((each) => each.status === "failed");
    if (red.length) return red.map(({ fullName }) => `${file} > ${fullName}`);
    return status === "failed" ? [`${file} > (load)`] : [];
  });
}

/**
 * The files in the order that finds a red test soonest: those that reach the fewest mutants say the
 * most about each. With no `bail`, all go at once.
 */
function partsOf(files: string[], breadth: ReadonlyMap<string, number>, bail: boolean) {
  if (!bail || files.length < 4) return [files];
  const sorted = files.toSorted((a, b) => (breadth.get(a) ?? 0) - (breadth.get(b) ?? 0));
  return [sorted.slice(0, 3), sorted.slice(3, 12), sorted.slice(12)].filter((part) => part.length);
}

const filled = (text: string, lane: number) => text.replaceAll("{n}", String(lane));

/** A copy of the app in `box`, with each mutant asleep in its code. */
export function weaveInto(root: string, box: string, kinds?: readonly Logic.Kind[]) {
  const paths = globSync("src/**/*.ts", { cwd: root })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => !/\.gen\.|\.d\.ts$/.test(path))
    .sort();
  const files: Logic.Woven[] = [];
  withTypes(root, (app) => {
    let next = 0;
    for (const path of paths) {
      const file = weave(
        sourceOf(app, path, readFileSync(join(root, path), "utf8")),
        path,
        next,
        kinds,
      );
      next += file.mutants.length;
      files.push(file);
    }
  });

  cpSync(root, box, {
    recursive: true,
    filter: (from) => !/(?:^|\/)(?:node_modules|dist|\.git|\.vite)$/.test(from),
  });
  symlinkSync(join(root, "node_modules"), join(box, "node_modules"));
  for (const { path, text } of files) writeFileSync(join(box, path), text);
  return files;
}

export async function readMutants(from: string, options: Mutants.Options) {
  const root = resolve(from);
  const { tests } = configOf(root);
  if (!tests) throw new Error("tinker.json has no tests command");
  const work = mkdtempSync(join(tmpdir(), "tinker-logic-"));
  const box = join(work, basename(root));
  const files = weaveInto(root, box, options.kinds);
  mkdirSync(options.out, { recursive: true });

  const envOf = (lane: number, more: Record<string, string>) => ({
    ...process.env,
    CI: "1",
    PATH: `${join(box, "node_modules/.bin")}:${process.env.PATH ?? ""}`,
    ...Object.fromEntries(
      Object.entries(options.each).map(([key, value]) => [key, filled(value, lane)]),
    ),
    ...more,
  });
  const ready = async (lane: number) => {
    if (!options.before) return;
    const done = await run(filled(options.before, lane), box, process.env, 60_000);
    if (done.status !== 0) throw new Error(`before: ${done.output}`);
  };

  const seenAt = join(work, "seen.tsv");
  writeFileSync(seenAt, "");
  await ready(0);
  const first = join(work, "first.json");
  const base = await run(
    `${tests} --reporter=json --outputFile=${first}`,
    box,
    envOf(0, { TINKER_LOGIC_SEEN: seenAt }),
    900_000,
  );
  const red = redIn(first, box);
  if (base.status !== 0) {
    writeFileSync(join(options.out, "base.txt"), base.output);
    throw new Error(`red with no mutant: ${red?.join("\n") ?? base.output.slice(-3000)}`);
  }
  const took = new Map(
    (JSON.parse(readFileSync(first, "utf8")) as Told).testResults?.map((each) => [
      relative(box, each.name),
      each.endTime - each.startTime,
    ]),
  );
  const reached = new Map<number, Set<string>>();
  for (const line of new Set(readFileSync(seenAt, "utf8").split("\n"))) {
    const [file = "", id] = line.split("\t");
    if (id === undefined) continue;
    const list = reached.get(Number(id)) ?? new Set();
    reached.set(Number(id), list.add(file === "?" ? file : relative(box, file)));
  }

  const breadth = new Map<string, number>();
  for (const list of reached.values()) {
    for (const file of list) breadth.set(file, (breadth.get(file) ?? 0) + 1);
  }

  const all = files
    .flatMap(({ mutants }) => mutants)
    .filter(({ path }) => path.includes(options.only ?? ""))
    .filter(({ id }) => !options.reached || reached.has(id));
  const step = options.sample ? Math.max(1, all.length / options.sample) : 1;
  const chosen = Array.from(
    { length: Math.ceil(all.length / step) },
    (_, at) => all[Math.floor(at * step)]!,
  );
  writeFileSync(
    join(options.out, "plan.json"),
    JSON.stringify({
      base: base.ms,
      all: all.length,
      reached: all.filter(({ id }) => reached.has(id)).length,
      chosen: chosen.length,
      mutants: all.map((m) => ({ ...m, files: [...(reached.get(m.id) ?? [])] })),
    }),
  );
  console.log(
    `${files.length} files, ${all.length} mutants, ${all.filter(({ id }) => reached.has(id)).length} reached, ${chosen.length} chosen; base ${base.ms} ms`,
  );

  const withTest = chosen.filter(({ id }) => reached.has(id));
  const results: Mutants.Result[] = [];
  /** Controls: a run with no mutant awake, over files a real one has. A red one is noise. */
  const controls = Array.from({ length: options.controls }, (_, at) => {
    const like = withTest[Math.floor(((at + 0.5) * withTest.length) / options.controls)]!;
    reached.set(-2 - at, reached.get(like.id)!);
    return { ...like, id: -2 - at, was: "control", now: "control" };
  });
  const queue = [...chosen];
  for (const [at, control] of controls.entries()) {
    queue.splice(Math.floor(((at + 0.5) * queue.length) / controls.length), 0, control);
  }
  const lane = async (at: number) => {
    for (let mutant = queue.shift(); mutant; mutant = queue.shift()) {
      const by = [...(reached.get(mutant.id) ?? [])].filter((file) => file !== "?").sort();
      if (!by.length) {
        results.push({ ...mutant, end: "no test", files: [], by: [], ms: 0 });
        continue;
      }
      const spent = Date.now();
      let red: string[] = [];
      let late = false;
      for (const some of partsOf(by, breadth, options.bail)) {
        await ready(at);
        const report = join(work, `report-${at}.json`);
        rmSync(report, { force: true });
        const line = `${tests} ${some.join(" ")} --maxWorkers=1 --reporter=json --outputFile=${report}${options.bail ? " --bail=1" : ""}`;
        const limit =
          20_000 + 4 * some.reduce((sum, file) => sum + 1000 + (took.get(file) ?? 0), 0);
        const done = await run(line, box, envOf(at, { TINKER_LOGIC: String(mutant.id) }), limit);
        late = done.late;
        if (done.status !== 0 && !late) red = redIn(report, box) ?? ["(run)"];
        if (done.status !== 0 && !red.length) red = ["(run)"];
        if (red.length && options.bail) break;
      }
      const end = late ? "timeout" : red.length ? "killed" : "lives";
      results.push({ ...mutant, end, files: by, by: red, ms: Date.now() - spent });
      if (results.length % 25 === 0) save();
    }
  };
  const save = () => writeFileSync(join(options.out, "results.json"), JSON.stringify(results));
  await Promise.all(Array.from({ length: options.lanes }, (_, at) => lane(at + 1)));
  save();
  rmSync(work, { recursive: true, force: true });
  return results;
}
