import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { strykerPlugins as ofVitest, strykerValidationSchema } from "./stryker.mjs";

const [vitest] = ofVitest;

/** The dry run runs in one worker. The others read its times here, in the sandbox. */
const timesFile = "first-kill.json";

/**
 * A browser test waits for its page until the test's limit, so a broken one costs the whole
 * limit. 3 s and 3 times its own time is enough for a page that works.
 */
const limitOf = (slowest) => Math.ceil(3000 + 3 * slowest);

const fileOf = (id) => id.slice(0, id.indexOf("#"));

/** The files of these tests, with each one's tests, whole time and slowest test. */
function filesOf(tests) {
  const files = {};

  for (const { id, timeSpentMs } of tests) {
    const file = (files[fileOf(id)] ??= { tests: [], ms: 0, slowest: 0 });
    file.tests.push(id);
    file.ms += timeSpentMs;
    file.slowest = Math.max(file.slowest, timeSpentMs);
  }

  return files;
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

  constructor(inner) {
    this.inner = inner;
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
    const result = await this.inner.dryRun(options);
    if (result.tests) writeFileSync(timesFile, JSON.stringify(filesOf(result.tests)));

    return result;
  }

  /** Kills per ms, most first: the order that ends soonest when one kill is enough. */
  gain(file) {
    const { runs, kills } = this.seen.get(file) ?? { runs: 0, kills: 0 };

    return (kills + 1) / (runs + 2) / (100 + this.files[file].ms);
  }

  /** The tests by file, in the order to run them. A static mutant has no filter: any test may see it. */
  groups(filter = Object.values(this.files).flatMap((file) => file.tests)) {
    const groups = Map.groupBy(filter, fileOf);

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

  /** One file's tests. A Node test keeps its own limit: it waits for no page. */
  async runFile(file, options) {
    for (const { config } of this.inner.ctx.projects) {
      if (config.browser.enabled) config.testTimeout = limitOf(this.files[file].slowest);
    }

    const ran = await this.inner.mutantRun(options).catch((error) => ({ status: "error", error }));
    const result = ran.status === "survived" ? this.loaded(ran, options) : ran;

    const { runs, kills } = this.seen.get(file) ?? { runs: 0, kills: 0 };
    this.seen.set(file, { runs: runs + 1, kills: kills + Number(isKill(result)) });

    return result;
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

  async mutantRun(options) {
    this.files ??= existsSync(timesFile) ? JSON.parse(readFileSync(timesFile, "utf8")) : undefined;
    if (!this.files) return this.inner.mutantRun(options);

    const result = await this.runFiles(this.groups(options.testFilter), options);
    /** Stryker starts a new worker after a throw, as it does for its own runner. */
    if (result.error) throw result.error;

    return result;
  }
}

function firstKill(injector) {
  return new FirstKill(injector.injectFunction(vitest.factory));
}

firstKill.inject = ["$injector"];

export const strykerPlugins = [{ ...vitest, name: "first-kill", factory: firstKill }];
export { strykerValidationSchema };
