import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative } from "node:path";

import { Killers } from "./killers.mjs";
import { strykerPlugins as ofVitest, strykerValidationSchema } from "./stryker.mjs";

const [vitest] = ofVitest;

/** The dry run runs in one worker. The others read its times here, in the sandbox. */
const timesFile = "first-kill.json";

/**
 * A browser test waits for its page until the test's limit, so a broken one costs the whole
 * limit. 3 s and 3 times its own time is enough for a page that works.
 */
const limitOf = (slowest) => Math.ceil(3000 + 3 * slowest);

/**
 * A Node test may wait with its whole thread, for a tool or for an engine, so no limit inside the
 * thread ends it. A file that takes this long will not end: 5 times its own time is a machine
 * under load, and 30 s is a tool that has to run for once.
 */
const hangOf = (ms) => 30_000 + 5 * ms;

/** A hung thread ends only with its process. This file tells the next process why it started. */
const hungFile = (mutant) => `first-kill-hung-${mutant}`;

/**
 * The cli's tests leave this file when a mutant asks the TypeScript engine something that it was
 * not asked with no mutant (`packages/cli/tests/engine-memo.ts`). That run is no verdict.
 */
const missedFile = `.engine-memo/missed-${process.pid}`;

const fileOf = (id) => id.slice(0, id.indexOf("#"));

/** The files of these tests, with each one's tests, whole time and slowest test. */
function filesOf(tests) {
  const files = {};

  for (const { id, timeSpentMs } of tests) {
    const file = (files[fileOf(id)] ??= { tests: [], ms: 0, slowest: 0, loads: [], covers: {} });
    file.tests.push(id);
    file.ms += timeSpentMs;
    file.slowest = Math.max(file.slowest, timeSpentMs);
  }

  return files;
}

/**
 * Which mutants the code of each file reaches: `loads` outside a test, `covers` in one, as places
 * in `tests`. Each file has its own modules, so a mutant that a file does not reach cannot fail it.
 */
function addCoverage(files, ran) {
  for (const { filepath, meta } of ran) {
    const file = files[relative(process.cwd(), filepath)];
    if (!file || !meta.mutantCoverage) continue;

    const { static: loads, perTest } = meta.mutantCoverage;
    file.loads = Object.keys(loads);
    for (const [id, mutants] of Object.entries(perTest)) {
      const place = file.tests.indexOf(
        `${relative(process.cwd(), fileOf(id))}${id.slice(fileOf(id).length)}`,
      );
      for (const mutant of Object.keys(mutants)) (file.covers[mutant] ??= []).push(place);
    }
  }
}

const isKill = ({ status }) => status === "killed" || status === "timeout";

/**
 * Stryker's Vitest runner, one test file at a time, the likely killer first (ADR 0170 d21).
 * Vitest runs its longest file first, and in a browser it runs every file after a failure too.
 * A mutant needs one failure: the other files only cost time.
 */
export class FirstKill {
  /** Per file: its runs and its kills so far, in this worker. */
  seen = new Map();

  /** Per test: whether it passes with no other test before it, and no mutant. */
  alone = new Map();

  constructor(inner, killers = new Killers()) {
    this.inner = inner;
    this.killers = killers;
  }

  capabilities() {
    return this.inner.capabilities();
  }

  init() {
    return this.inner.init();
  }

  dispose() {
    return this.inner.dispose();
  }

  async dryRun(options) {
    this.inner.ctx.provide("engineMemo", "keep");
    const result = await this.inner.dryRun(options);
    if (!result.tests) return result;

    const files = filesOf(result.tests);
    addCoverage(files, this.inner.ctx.state.getFiles());
    writeFileSync(timesFile, JSON.stringify(files));

    return result;
  }

  /** Kills per ms, most first: the order that ends soonest when one kill is enough. */
  gain(file) {
    const { runs, kills } = this.seen.get(file) ?? { runs: 0, kills: 0 };

    return (kills + 1) / (runs + 2) / (100 + this.files[file].ms);
  }

  /**
   * The tests that may see a mutant which code outside a test reaches. Stryker names none for it,
   * and would run every test. A file that reaches it at its load needs all of its tests, any other
   * file only the tests that reach it.
   */
  reaching(mutant) {
    return Object.values(this.files).flatMap(({ tests, loads, covers }) =>
      loads.includes(mutant) ? tests : (covers[mutant] ?? []).map((place) => tests[place]),
    );
  }

  /** The tests by file, in the order to run them. */
  groups(tests) {
    const groups = Map.groupBy(tests, fileOf);

    return [...groups].sort(([a], [b]) => this.gain(b) - this.gain(a));
  }

  /**
   * A file that a mutant keeps from loading has no test to fail, and Stryker's runner reads that
   * as a pass. `vitest run` fails on it, so it is a kill by each test the file did not run.
   */
  loaded(ran, { testFilter }) {
    const broken = this.inner.ctx.state.getFiles().find(({ result }) => result?.state === "fail");
    if (!broken) return ran;

    const failureMessage = broken.result.errors?.[0]?.message ?? "the test file did not load";

    return { ...ran, status: "killed", killedBy: testFilter, failureMessage };
  }

  /** Ends this process when the file hangs. Stryker starts a new one for the same mutant. */
  watched(file, { activeMutant }) {
    if (this.inner.ctx.projects.some(({ config }) => config.browser.enabled)) return undefined;

    return setTimeout(() => {
      writeFileSync(hungFile(activeMutant.id), file);
      process.exit(1);
    }, hangOf(this.files[file].ms));
  }

  /** The run with the engine's kept answers, or with real engines when one was missing. */
  async runOnce(options) {
    this.inner.ctx.provide("engineMemo", "answer");
    const ran = await this.inner.mutantRun(options);
    if (!existsSync(missedFile)) return ran;

    rmSync(missedFile);
    this.inner.ctx.provide("engineMemo", "off");
    return this.inner.mutantRun(options);
  }

  /** One file's tests. A Node test keeps its own limit: it waits for no page. */
  async runTests(file, options) {
    for (const { config } of this.inner.ctx.projects) {
      if (config.browser.enabled) config.testTimeout = limitOf(this.files[file].slowest);
    }

    const watch = this.watched(file, options);
    const ran = await this.runOnce(options).catch((error) => ({ status: "error", error }));
    clearTimeout(watch);

    return ran.status === "survived" ? this.loaded(ran, options) : ran;
  }

  async runFile(file, options) {
    const result = await this.runTests(file, options);

    const { runs, kills } = this.seen.get(file) ?? { runs: 0, kills: 0 };
    this.seen.set(file, { runs: runs + 1, kills: kills + Number(isKill(result)) });

    return result;
  }

  /** Whether a test passes as the only one of its file, with no mutant. Asked once per test. */
  async passesAlone(test, options) {
    const activeMutant = { ...options.activeMutant, id: "none" };
    const result = await this.runTests(fileOf(test), {
      ...options,
      activeMutant,
      testFilter: [test],
    });
    this.alone.set(test, result.status === "survived");

    return this.alone.get(test);
  }

  /**
   * First, one at a time, the tests that killed the mutants next to this one. A kill counts only by
   * a test that needs no other test before it.
   */
  async runLikely(tests, options) {
    for (const test of this.killers.near(options, tests)) {
      if (this.alone.get(test) === false) continue;

      const result = await this.runTests(fileOf(test), { ...options, testFilter: [test] });
      if (isKill(result) && (this.alone.get(test) ?? (await this.passesAlone(test, options)))) {
        return result;
      }
    }
    return undefined;
  }

  /** A file that breaks is no verdict yet: a test of another file may still fail. */
  async runFiles(groups, options) {
    let nrOfTests = 0;
    let broken;

    for (const [file, testFilter] of groups) {
      const result = await this.runFile(file, { ...options, testFilter });
      nrOfTests += result.nrOfTests ?? 0;
      if (isKill(result)) return { ...result, nrOfTests };

      if (result.status === "error") broken ??= result;
    }

    return broken ?? { status: "survived", nrOfTests };
  }

  /** Stryker starts a new worker after a throw, as it does for its own runner. */
  async firstKillOf(tests, options) {
    const likely = await this.runLikely(tests, options);
    const result = likely ?? (await this.runFiles(this.groups(tests), options));
    if (result.error) throw result.error;

    return result;
  }

  async mutantRun(options) {
    this.files ??= existsSync(timesFile) ? JSON.parse(readFileSync(timesFile, "utf8")) : undefined;
    if (!this.files) return this.inner.mutantRun(options);

    const { id } = options.activeMutant;
    if (existsSync(hungFile(id))) {
      return { status: "timeout", reason: `${readFileSync(hungFile(id), "utf8")} did not end` };
    }

    const result = await this.firstKillOf(options.testFilter ?? this.reaching(id), options);
    if (result.status === "killed") this.killers.add(options, result.killedBy);

    return result;
  }
}

function firstKill(injector) {
  return new FirstKill(injector.injectFunction(vitest.factory));
}

firstKill.inject = ["$injector"];

export const strykerPlugins = [{ ...vitest, name: "first-kill", factory: firstKill }];
export { strykerValidationSchema };
