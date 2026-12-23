import { expect as matchers } from "bun:test";
// One world: a new clock, a new Core, and the tests that ran in it. All of
// Core's state is in its scopes and its modules, so a new set of modules is
// a new Core. Runs on Bun: the matchers are the ones `bun test` uses.
import childProcess from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import vm from "node:vm";

import { Clock, timeGlobals, timersPromises } from "./clock.mjs";
import { argsOf, compile, resolver } from "./compile.mjs";

const realTimeout = setTimeout;
const realImmediate = setImmediate;
/** One turn of the real event loop: every settled promise has run its callbacks. */
const turn = () => new Promise((done) => realImmediate(done));
const pause = () => new Promise((done) => realTimeout(done, 5));

const TEST_LIMIT_MS = 5000;

/** A child process is work outside this world: virtual time stands still while one runs. */
let children = 0;

function execFile(...args) {
  const callback = args.pop();
  children++;
  return childProcess.execFile(...args, (...result) => {
    children--;
    callback(...result);
  });
}

execFile[promisify.custom] = (...args) =>
  new Promise((resolve, reject) => {
    execFile(...args, (error, stdout, stderr) =>
      error ? reject(error) : resolve({ stdout, stderr }),
    );
  });

/** One `gc` for the process: each new context would add to the heap that `gc` walks. */
let gc;

const runInNewContext = (code, ...args) =>
  code === "gc" ? (gc ??= vm.runInNewContext("gc")) : vm.runInNewContext(code, ...args);

const BUILTINS = {
  "node:child_process": { ...childProcess, execFile },
  "node:vm": { ...vm, runInNewContext },
};

/** Types only: `expectTypeOf(x).toEqualTypeOf<Y>()` does nothing at run time. */
const inert = new Proxy(() => {}, { get: () => inert, apply: () => inert });

/** `expect.poll` on the world's clock: `expect.poll(read).not.toBe(1)`. */
function pollOn(clock) {
  const attempt = async (read, path, args) => {
    let target = matchers(await read());
    for (const key of path.slice(0, -1)) target = target[key];
    await target[path.at(-1)](...args);
  };
  const until = async (read, path, args, { interval = 50, timeout = 1000 }) => {
    const end = clock.now + timeout;
    for (;;) {
      try {
        return await attempt(read, path, args);
      } catch (error) {
        if (clock.now >= end) throw error;
      }
      await new Promise((again) => clock.set(again, interval));
    }
  };
  return (read, options = {}) => {
    const chain = (path) =>
      new Proxy(() => {}, {
        get: (_, key) => (key === "then" ? undefined : chain([...path, key])),
        apply: (_, self, args) => until(read, path, args, options),
      });
    return chain([]);
  };
}

function expectOn(clock) {
  const expect = (value, message) => matchers(value, message);
  Object.assign(expect, matchers);
  expect.poll = pollOn(clock);
  expect.unreachable = (message) => {
    throw new Error(`expected not to be reached${message ? `: ${message}` : ""}`);
  };
  return expect;
}

/** `%s` and `$key` in an `each` title. */
function title(name, row, index) {
  const args = Array.isArray(row) ? row : [row];
  const text = (value) =>
    typeof value === "object" ? (JSON.stringify(value) ?? "") : String(value);

  let used = 0;
  const filled = name.replace(/%[sdifjoO#%]/g, (mark) => {
    if (mark === "%%") return "%";
    return mark === "%#" ? String(index) : text(args[used++]);
  });

  if (Array.isArray(row)) return filled;
  return filled.replace(/\$([\w.]+)/g, (_, path) =>
    String(path.split(".").reduce((value, key) => value?.[key], row)),
  );
}

const call = (run, row) => () => (Array.isArray(row) ? run(...row) : run(row));

export class World {
  /** @param host the modules, the active mutant and its counters (see worker.mjs) */
  constructor(host) {
    this.host = host;
    this.clock = new Clock();
    this.time = timeGlobals(this.clock);
    this.modules = new Map();
    this.files = new Map();
    this.titles = [];

    this.builtins = { ...BUILTINS, "node:timers/promises": timersPromises(this.clock) };
    this.builtins.vitest = this.vitest();
  }

  /** The part of Vitest's API that Core's tests use. Another name is undefined, so its test fails
   * in the dry run. */
  vitest() {
    const test = (name, run, options) => this.add(name, run, options);
    test.each = (rows) => (name, run, options) =>
      rows.forEach((row, index) => this.add(title(name, row, index), call(run, row), options));
    const describe = (name, body) => {
      this.titles.push(name);
      body();
      this.titles.pop();
    };
    return {
      test,
      it: test,
      describe,
      expect: expectOn(this.clock),
      expectTypeOf: () => inert,
      beforeEach: (run) => void this.file.before.push(run),
      afterEach: (run) => void this.file.after.push(run),
      afterAll: () => {},
    };
  }

  add(name, run, options) {
    const id = `${this.file.path} ${[...this.titles, name].join(" > ")}`;
    const limit = typeof options === "number" ? options : (options?.timeout ?? TEST_LIMIT_MS);
    this.file.tests.push({ id, run, limit, file: this.file });
  }

  /** Runs a module once in this world. */
  load(path) {
    const known = this.modules.get(path);
    if (known) return known.exports;

    const { host } = this;
    const module = { exports: {} };
    this.modules.set(path, module);
    const require = (spec) => {
      const own = host.resolve(spec, path);
      if (own) return this.load(own);
      return this.builtins[spec] ?? host.require(spec);
    };

    const values = {
      exports: module.exports,
      require,
      module,
      __filename: path,
      __dirname: dirname(path),
      __metaUrl: pathToFileURL(path).href,
      __mutant: host.mutant,
      __cover: host.cover,
      __hit: host.hit,
      ...this.time,
    };

    this.awaiting = host.compiled(path)(...argsOf(values));
    return module.exports;
  }

  /** All of `src`, before any test file: what a module does at its load belongs to Core, not to
   * the first test file that imports it. */
  loadCore() {
    for (const path of this.host.sources) this.load(path);
  }

  /** The tests of one file, with `path` relative to the package. */
  async loadFile(path) {
    const known = this.files.get(path);
    if (known) return known.tests;

    this.file = { path, tests: [], before: [], after: [] };
    this.files.set(path, this.file);
    this.load(join(this.host.root, path));
    const { file } = this;
    if (this.awaiting) await this.settle(this.awaiting, TEST_LIMIT_MS);
    return file.tests;
  }

  /** Runs one test to its end. Answers its failure, or undefined. */
  async run(test) {
    const failures = [];
    const step = async (run, limit) => {
      const result = run();
      if (typeof result?.then === "function") await this.settle(result, limit);
    };

    this.host.stray = (error) => failures.push(error);
    try {
      for (const hook of test.file.before) await step(hook, TEST_LIMIT_MS);
      await step(test.run, test.limit);
    } catch (error) {
      failures.push(error);
    }
    try {
      for (const hook of test.file.after) await step(hook, TEST_LIMIT_MS);
    } catch (error) {
      failures.push(error);
    }

    if (failures.length === 0) await turn();
    this.host.stray = undefined;
    return failures.length === 0 ? undefined : (failures[0] ?? new Error("rejected"));
  }

  /** Waits for a promise: runs every job, then fires the next timer, until it settles. */
  async settle(promise, limit) {
    const end = this.clock.now + limit;
    let state;
    promise.then(
      () => (state = {}),
      (error) => (state = { error, failed: true }),
    );
    let idle = 0;
    for (;;) {
      await turn();
      if (state?.failed) throw state.error;
      if (state) return;
      const timer = this.clock.next();
      if (children > 0) await pause();
      else if (timer) this.advance(timer, end, limit);
      else if (++idle > 3) throw new Error("Stuck: no timer and no job is left");
    }
  }

  advance(timer, end, limit) {
    if (timer.at > end) throw new Error(`Test timed out in ${limit}ms`);
    this.clock.fire(timer);
  }
}

/** What each world of a process shares: the compiled modules and the active mutant. */
export class Host {
  constructor(root, modules, { alias, entry }) {
    this.root = root;
    this.modules = new Map(modules);
    this.functions = new Map();
    this.resolve = resolver(root, alias);
    this.require = createRequire(join(root, "package.json"));

    const sources = [...this.modules.keys()].filter((path) => path.startsWith(join(root, "src/")));
    this.sources = [join(root, entry), ...sources];
    this.testFiles = [...this.modules.keys()]
      .filter((path) => path.endsWith(".test.ts"))
      .map((path) => relative(root, path));

    this.mutant = -1;
    this.cover = undefined;
    this.stray = undefined;
  }

  /** Sets which text of the modules runs: the one that counts hits, or the one that does not. */
  use(change) {
    this.change = change;
    this.functions.clear();
  }

  compiled(path) {
    const known = this.functions.get(path);
    if (known) return known;
    const made = compile(this.change(this.modules.get(path)));
    this.functions.set(path, made);
    return made;
  }
}
