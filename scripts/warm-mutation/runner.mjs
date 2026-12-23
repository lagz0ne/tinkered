// A Stryker test runner for a package on Tinker (ADR 0170 d17): one warm
// Bun process, a new Core per mutant, virtual time. Stryker still makes
// the mutants, the report and the score. See README.md.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { importsOf, resolver } from "./compile.mjs";
import { readPackage } from "./read.mjs";

const WORKER = fileURLToPath(new URL("worker.mjs", import.meta.url));
/** A test with no sign of life for this long hangs; a slow test gets more. */
const HANG_MS = 5000;
const HANG_FACTOR = 20;
const DRY_RUN_HANG_MS = 60_000;
/** How many of the last killers run first. */
const RECENT = 12;
/** A test that forces garbage collection or builds a deep graph takes longer than this. */
const SLOW_MS = 20;

/** The warm process. A job answers its result, or "hung". */
class Worker {
  constructor(root, options, limitOf) {
    this.limitOf = limitOf;
    this.child = spawn("bun", [WORKER, root, JSON.stringify(options)], {
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      env: { ...process.env, BUN_OPTIONS: "" },
    });

    this.child.on("message", (message) => this.receive(message));
    this.child.on("error", (error) => this.finish({ error: String(error) }));
    this.child.on("exit", (code, signal) => this.finish({ exit: signal ?? code }));

    this.ready = new Promise((resolve) => (this.finish = resolve));
  }

  receive(message) {
    if (message.beat === undefined) this.finish(message);
    else this.watch(message.beat);
  }

  watch(test) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), this.limitOf(test));
  }

  async run(job, value) {
    const started = await this.ready;
    if (!started.ready) throw new Error(`The Bun worker did not start: ${JSON.stringify(started)}`);

    const answer = new Promise((resolve) => (this.finish = resolve));
    this.watch();
    this.child.send({ job, value });

    const { result, error, exit } = await answer;
    clearTimeout(this.timer);
    if (error) throw new Error(error);
    return exit === undefined ? result : "hung";
  }

  stop() {
    clearTimeout(this.timer);
    this.child.kill("SIGKILL");
  }
}

const fileOf = (id) => id.slice(0, id.indexOf(" "));

/** Which tests a mutant gets, and in which order. */
class Plan {
  constructor({ tests, reach }, imports) {
    this.tests = new Map(tests.map((test) => [test.id, { ...test, kills: 0 }]));
    this.reach = reach;
    this.imports = imports;
    this.recent = [];
  }

  /** Static for Stryker: the mutant runs while Core or a test file loads. */
  coverage() {
    const loads = [this.reach.core, ...Object.values(this.reach.files)];
    const hits = {};
    for (const load of loads) {
      for (const [mutant, count] of Object.entries(load)) {
        hits[mutant] = (hits[mutant] ?? 0) + count;
      }
    }
    return { static: hits, perTest: this.reach.tests };
  }

  /** True when the mutant's code runs in the test, at the load of its file, or at the load of a
   * module that the file imports. */
  reaches({ id: mutant, module }, id) {
    const { core, tests, files } = this.reach;
    const file = fileOf(id);
    if (tests[id][mutant] !== undefined || files[file][mutant] !== undefined) return true;
    return core[mutant] !== undefined && this.imports(file).has(module);
  }

  /** The tests of a mutant, in the order `bun test` runs them. Stryker names them when no load runs
   * the mutant. If one does, Stryker asks for every test, since the modules keep what the load made;
   * a slow test that does not reach the mutant is left out. */
  testsOf(mutant, filter) {
    const ids = [...this.tests.keys()];
    if (!filter) {
      return ids.filter((id) => this.tests.get(id).ms < SLOW_MS || this.reaches(mutant, id));
    }
    const wanted = new Set(filter);
    return ids.filter((id) => wanted.has(id));
  }

  killed(id) {
    const test = this.tests.get(id);
    if (!test) return;
    test.kills++;
    this.recent = [...this.recent.filter((other) => other !== id), id].slice(-RECENT);
  }

  /** The last killers, then the tests that reach the mutant, then the most kills per ms. */
  likely(mutant, ids) {
    const rank = (id) => {
      const { kills, ms } = this.tests.get(id);
      const reaches = this.reaches(mutant, id) ? 1 : 0;
      return [this.recent.indexOf(id), reaches, (kills + 0.02) / (ms + 0.3)];
    };
    return ids
      .map((id) => ({ id, rank: rank(id) }))
      .sort(({ rank: a }, { rank: b }) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])
      .map(({ id }) => id);
  }
}

export class WarmRunner {
  constructor({ warm }, root = process.cwd()) {
    this.options = { alias: {}, entry: "src/main.ts", ...warm };
    this.root = root;
    /** What the dry run learned. The runners that did not do it read it here. */
    this.shared = join(this.root, "warm.json");
  }

  capabilities() {
    return { reloadEnvironment: true };
  }

  async dryRun() {
    this.modules = readPackage(this.root);
    this.loners = [];
    await this.start();

    const result = await this.worker.run("dryRun");
    if (result === "hung") return { status: "error", errorMessage: "The dry run hung" };

    this.learn(result);
    writeFileSync(`${this.shared}.new`, JSON.stringify({ modules: this.modules, ...result }));
    renameSync(`${this.shared}.new`, this.shared);
    return { status: "complete", tests: this.report(), mutantCoverage: this.plan.coverage() };
  }

  report() {
    return [...this.plan.tests.values()].map(({ id, ms, failure }) => {
      const fileName = join(this.root, fileOf(id));
      const test = { id, name: id, fileName, timeSpentMs: ms };
      if (failure === undefined) return { ...test, status: 0 };
      return { ...test, status: 1, failureMessage: failure };
    });
  }

  learn(result) {
    this.loners = result.loners;
    const modules = new Map(this.modules);
    const resolve = resolver(this.root, this.options.alias);
    const known = new Map();
    this.plan = new Plan(result, (file) => {
      if (!known.has(file)) known.set(file, importsOf(join(this.root, file), modules, resolve));
      return known.get(file);
    });
  }

  async start() {
    this.worker?.stop();
    this.worker = new Worker(this.root, this.options, (id) => this.limitOf(id));
    await this.worker.run("start", { modules: this.modules, alone: this.loners });
  }

  /** How long a test may give no sign of life. The dry run has no times yet. */
  limitOf(id) {
    if (!this.plan) return DRY_RUN_HANG_MS;
    return Math.max(HANG_MS, HANG_FACTOR * (this.plan.tests.get(id)?.ms ?? 0));
  }

  async mutantRun({ activeMutant, sandboxFileName, testFilter, hitLimit }) {
    if (!this.plan) {
      if (!existsSync(this.shared)) throw new Error("No dry run in this sandbox");
      const { modules, ...learned } = JSON.parse(readFileSync(this.shared, "utf8"));
      this.modules = modules;
      this.learn(learned);
    }
    if (!this.worker) await this.start();

    const target = { id: activeMutant.id, module: sandboxFileName };
    const ordered = this.plan.testsOf(target, testFilter);
    const likely = this.plan.likely(target, ordered);

    const mutant = Number(activeMutant.id);
    const result = await this.worker.run("mutant", { mutant, likely, ordered, limit: hitLimit });
    if (result === "hung") {
      this.worker = undefined;
      return { status: "timeout", reason: "A test hung" };
    }
    if (result.status === "killed") this.plan.killed(result.killedBy[0]);
    return result;
  }

  dispose() {
    this.worker?.stop();
  }
}

const factory = (options) => new WarmRunner(options);
factory.inject = ["options"];

export const strykerPlugins = [{ kind: "TestRunner", name: "warm", factory }];

export const strykerValidationSchema = {
  properties: { warm: { type: "object" } },
};
