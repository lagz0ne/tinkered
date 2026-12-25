import type { AsyncLocalStorage } from "node:async_hooks";

import { capsule, tag, transport } from "@tinkered/core";
import { comparing } from "@tinkered/core/linked";
import type { Named } from "@tinkered/core/linked";

import { raise } from "./errors";
import { emptyOf, none } from "./mutant";
import type { Mutant } from "./mutant";
import { isRecord } from "./record";

export declare namespace Exits {
  /** Where a page keeps its exits: `localStorage`, or a thing with the same two methods. */
  type Store = Pick<Storage, "getItem" | "setItem">;
}

/**
 * The file the reached exits go to. `tinker check` names it in `TINKER_EXITS` for the tests it
 * runs; outside a check there is none, and the capsule writes nothing.
 */
const file = tag<string>({ label: "tinker.exits.file" });

/**
 * A page has no file: its exits go to this store, under the key `tinker.exits`, as a JSON object
 * of `label<tab>exit` to how many times it was reached. Devtools reads the same key.
 */
const store = tag<Exits.Store>({ label: "tinker.exits.store" });

/** The one key of a store. Each browser key of Tinker starts with `tinker.`. */
const key = "tinker.exits";

/** The exits a store has not got yet. The first one of a task asks for the write. */
const waiting = new WeakMap<Exits.Store, string[]>();

/** One write for every exit that waited: a run never waits for the store. */
function flush(to: Exits.Store) {
  const counts: Record<string, number> = JSON.parse(to.getItem(key) ?? "{}");
  for (const line of waiting.get(to) ?? []) counts[line] = (counts[line] ?? 0) + 1;

  waiting.delete(to);
  to.setItem(key, JSON.stringify(counts));
}

function keep(to: Exits.Store, line: string) {
  const lines = waiting.get(to);
  if (lines) return void lines.push(line);

  waiting.set(to, [line]);
  queueMicrotask(() => flush(to));
}

/** `node:fs` by name at the first write, so a page that passes no `file` never loads it. */
function append(to: string, line: string) {
  process.getBuiltinModule("node:fs").appendFileSync(to, `${line}\n`);
}

/**
 * Core marks a refusal with a symbol it does not export, so its description is the one sign a
 * capsule has. This look goes when Core says a run's exit itself.
 */
function isRefusal(value: object) {
  return Object.getOwnPropertySymbols(value).some(({ description }) => description === "refused");
}

/** A run's exit, in the words `tinker check` reads from the types: a `kind`, `refused`, `value`. */
function exitOf(value: unknown) {
  if (typeof value !== "object" || value === null) return "value";
  if (isRefusal(value)) return "refused";
  return "kind" in value && typeof value.kind === "string" ? value.kind : "value";
}

/** An env value; a page has no `process`, so it has none. */
function envOf(name: string) {
  return typeof process === "undefined" ? undefined : process.env[name];
}

/**
 * What `tinker pins` asks of this run (ADR 0173): `trace` is the file each fact goes to, and
 * `fault` the one mutant to put in. Both come from env values that only `tinker pins` sets.
 */
type Pins = { trace?: string; fault?: Mutant.Fault };

function pinsOf(): Pins | undefined {
  const trace = envOf("TINKER_TRACE");
  const mutant = envOf("TINKER_MUTANT");
  if (!trace && !mutant) return undefined;
  const fault: Mutant.Fault | undefined = mutant ? JSON.parse(mutant) : undefined;
  return { ...(trace ? { trace } : {}), ...(fault ? { fault } : {}) };
}

/**
 * What `tinker pins` asks of this process, read once at load: it sets both env values before
 * the test process starts. With neither, the capsule is the plain exits capsule.
 */
const pins = pinsOf();

/**
 * The file each run's exit and write set go to, when `tinker check` asks for them (ADR 0175).
 * It sets `TINKER_EFFECTS` for its tests stage, as it sets `TINKER_EXITS`; read once at load.
 */
const effects = envOf("TINKER_EFFECTS") || undefined;

/**
 * The file each test's call, its link to a server run and its read go to, when `tinker check`
 * asks for them (ADR 0176). It sets `TINKER_READS` as it sets `TINKER_EFFECTS`; read once at load.
 */
const reads = envOf("TINKER_READS") || undefined;

/** What `tinker check` asks of a run (ADR 0220): the answers a build keeps, and where to say one is wrong. */
export type Kept = Named & { readonly to: string };

/**
 * The answers `tinker build` would keep, when `tinker check` asks for their proof. It names the
 * file in `TINKER_KEPT`; read once at load.
 */
function keptOf(): Kept | undefined {
  const file = envOf("TINKER_KEPT");
  return file && JSON.parse(process.getBuiltinModule("node:fs").readFileSync(file, "utf8"));
}

const kept = keptOf();

/** Each run of a test in full, compared with the answer the build would keep. */
const proof =
  kept && comparing(kept, (label) => note(kept.to, `${label}\t${atTop(where?.getStore()) ?? ""}`));

/**
 * The way from a run up to the test's call it answers (ADR 0176 point 3): the call's id, or the
 * execution id a run above holds, and the labels of the runs between. The check judges a run
 * only when no op of the graph is between: else it is an inner run (point 6).
 */
type Link = { key: string; between: string[] };

/**
 * What a run is to the reads check. `at` is the test line of a test's call; `execution` the
 * call's execution id, when its input has one; `call` and `serve` its links, by the call's id
 * and by the execution id above.
 */
type Facts = {
  id: string;
  at: string | undefined;
  execution: string | undefined;
  call: Link | undefined;
  serve: Link | undefined;
};

/**
 * A run of an operation, as the store holds it: its label, the run it is inside, and, when the
 * check asks, the cells written inside it and what it is to the reads check.
 */
type Run = {
  label: string;
  cells: Set<string> | undefined;
  up: Run | undefined;
  facts: Facts | undefined;
};

/** Whether the capsule hooks writes: `tinker pins` or the effects ask for them. */
const writes = pins !== undefined || effects !== undefined;

/** Whether a run keeps where it is: `tinker pins`, the effects or the reads ask for it. */
const traced = writes || reads !== undefined || kept !== undefined;

/**
 * The innermost run. Made at the first traced run, by name, so a page build and a run with no
 * env value never load `node:async_hooks`.
 */
let where: AsyncLocalStorage<Run> | undefined;

function placeOf() {
  where ??= new (process.getBuiltinModule("node:async_hooks").AsyncLocalStorage)();
  return where;
}

/**
 * Set while the scope starts. A run then is a start hook's, never a test's call: a test's own
 * call waits for `ready`, so it runs after (ADR 0176 point 2).
 */
let start: AsyncLocalStorage<true> | undefined;

function startOf() {
  start ??= new (process.getBuiltinModule("node:async_hooks").AsyncLocalStorage)();
  return start;
}

/** The trace lines each file has: a fact goes once to a file. */
const noted = new Set<string>();

function note(trace: string | undefined, line: string) {
  if (!trace || noted.has(`${trace}\n${line}`)) return;
  noted.add(`${trace}\n${line}`);
  append(trace, line);
}

/**
 * Where a test runner says which file runs now, by its full path: a Vitest worker in its state,
 * where Vitest's own code reads it too, and `bun test` in `Bun.main`.
 */
const runners = [
  { name: "__vitest_worker__", key: "filepath" },
  { name: "Bun", key: "main" },
];

/** The test file that runs now: else the program itself, as `node --test` starts one a file. */
function fileNow() {
  for (const { name, key } of runners) {
    const runner: unknown = Object.getOwnPropertyDescriptor(globalThis, name)?.value;
    const path = isRecord(runner) ? runner[key] : undefined;
    if (typeof path === "string") return path;
  }
  return process.argv[1] ?? "";
}

/** A fact for `tinker pins`, with the test file that reached it: one test run has them all. */
const trace = (to: string | undefined, fact: string) => note(to, `${fileNow()}\t${fact}`);

/**
 * A call of `label` from the op around it is a fact, and a `fail` mutant of that call throws
 * here, before the run starts.
 */
function called({ trace: to, fault }: Pins, caller: string | undefined, label: string) {
  if (caller) trace(to, `call\t${caller}\t${label}`);
  if (fault?.kind === "fail" && fault.op === caller && fault.callee === label) {
    raise("Mutant", { op: caller, callee: label });
  }
}

/**
 * `label`'s run, inside the run around it. It keeps its own cells when the check asks. With no
 * ask and no pins there is none: the run is not traced.
 */
function runOf(label: string, op: object, given: Given | undefined): Run | undefined {
  if (!traced) return undefined;
  const up = placeOf().getStore();
  if (pins) called(pins, up?.label, label);

  const cells = effects ? new Set<string>() : undefined;
  const facts = reads && !isHook(op) ? factsOf(reads, up, given) : undefined;
  return { label, cells, up, facts };
}

/** The input schemas of a call's lifecycle hooks, as Core gives them: made at the first check. */
let hookInputs: Set<unknown> | undefined;

/**
 * Whether an op is a lifecycle hook of a call (`onStart`, `onSuccess`, …): it runs inside the
 * call, but its answer goes to the lifecycle, not to the caller (ADR 0176 point 2). It has no
 * facts, so it is no test's call and no run below one, and the runs below it link to no call.
 */
function isHook(op: object) {
  hookInputs ??= new Set<unknown>(Object.values(transport.hook));
  return "input" in op && hookInputs.has(op.input);
}

/** A test file, by its path from the app's root: `.test.` in its name, or under `tests/`. */
const testFile = /(?:^|\/)tests\/|\.test\./;

/** A frame of a stack that names a file: a path, or a `file://` URL, then its line and column. */
const frame = /^\s*at (async )?.*?(?:file:\/\/)?(\/[^\s():]+):(\d+):\d+\)?$/;

/**
 * The frames of the app's and its tests' own files on the stack now, as paths from the app's
 * root: no `node_modules`, no file outside the root, and not this capsule. An `at async` frame
 * waits on the run, and did not start it, so it counts only when no frame started the run: a
 * call made before the scope is ready runs from a promise, and Node shows its test only as
 * `at async` (vitest 5.1 keeps the test's own async function). A start hook's run never gets
 * here: {@link startOf} marks it.
 */
function ownFrames() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 64;
  const stack = new Error().stack ?? "";
  Error.stackTraceLimit = limit;

  const root = `${process.cwd()}/`;
  const self = new URL(import.meta.url).pathname;
  const own = stack.split("\n").flatMap((line) => {
    const [, waits, path = "", at = ""] = frame.exec(line) ?? [];
    const mine = path.startsWith(root) && !path.includes("/node_modules/") && path !== self;
    return mine ? [{ path: path.slice(root.length), line: at, waits: waits !== undefined }] : [];
  });
  const started = own.filter(({ waits }) => !waits);
  return started.length > 0 ? started : own;
}

/**
 * The test line that runs this code, when the first own frame is in a test file (ADR 0176
 * point 2). It is the last of the test frames in a row: the test's own line, past a helper the
 * test file has.
 */
function testLine() {
  const own = ownFrames();
  const end = own.findIndex(({ path }) => !testFile.test(path));
  const last = own[(end < 0 ? own.length : end) - 1];
  return last && `${last.path}:${last.line}`;
}

/** The input a run is called with: given, or raw, as the caller handed it. */
type Given = { input?: unknown; rawInput?: unknown };

/**
 * The execution id a run's input names (ADR 0147, 0154): a wire's call, on either side. It
 * reads the call's input as given, so a raw input that would not parse never throws here.
 */
function executionOf(given: Given | undefined) {
  const input = given?.input ?? given?.rawInput;
  const execution =
    typeof input === "object" && input !== null && "execution" in input
      ? input.execution
      : undefined;
  return typeof execution === "string" ? execution : undefined;
}

/** The links a run below `up` has: by the test's call above, and by an execution id above. */
function linksOf(up: Run | undefined) {
  const facts = up?.facts;
  if (!up || !facts) return { call: undefined, serve: undefined };
  return {
    call: below(up, facts.at && facts.id, facts.call),
    serve: below(up, facts.execution, facts.serve),
  };
}

/** The link a run gives each run below it: from itself when it holds the key, else one step on. */
function below(run: Run, key: string | undefined, link: Link | undefined): Link | undefined {
  if (key) return { key, between: [] };
  return link && { key: link.key, between: [...link.between, run.label] };
}

/**
 * The run's own part of a run id. Test files may run side by side, in processes or in worker
 * threads, and all write to one file: a pid and a thread id tell them apart while they run.
 */
let session: string | undefined;

/**
 * The place of each run's start, and of each held call's end, in this process's order: a server
 * run links to the call that is open when it starts (ADR 0176 point 3).
 */
let runs = 0;

/** The test's calls that hold an execution id: each writes where its run ends. */
const held = new Set<string>();

/**
 * A run's facts. A run with no run above it that a test file starts is a test's call. A run
 * that holds an execution id under a test's call writes the link from the call to that id.
 */
function factsOf(to: string, up: Run | undefined, given: Given | undefined): Facts {
  session ??= `${process.pid}.${process.getBuiltinModule("node:worker_threads").threadId}`;
  const id = `${session}:${++runs}`;
  const at = up || startOf().getStore() ? undefined : testLine();
  const execution = executionOf(given);
  const { call, serve } = linksOf(up);

  const from = at ? { key: id, between: [] } : call;
  if (execution && from) hold(to, from, execution, at ?? atTop(up));
  return { id, at, execution, call, serve };
}

/**
 * A test's call that holds an execution id, by itself or by a run below it: it writes the link
 * to that id, and its test line, so the check can name the test of a server run (ADR 0197).
 */
function hold(to: string, from: Link, execution: string, at: string | undefined) {
  held.add(from.key);
  note(to, `id\t${from.key}\t${execution}\t${from.between.join(",")}\t${at ?? ""}`);
}

/** The test line of the test's call at the top of a run's chain: none when no test file started it. */
function atTop(run: Run | undefined) {
  let top = run;
  while (top?.up) top = top.up;
  return top?.facts?.at;
}

/**
 * The facts of the farthest run up a run's chain that holds an execution id: the server run a
 * socket's message started, above each call it makes on. A run inside it takes its test
 * (ADR 0197 decision 3), though a nearer run holds an id of its own.
 */
function holderOf(run: Run) {
  let holder: Facts | undefined;
  for (let at: Run | undefined = run; at; at = at.up) {
    if (at.facts?.execution) holder = at.facts;
  }
  return holder;
}

/** `next` inside the run's store: a sync throw ends the run as a rejection does. */
function within(run: Run, next: () => unknown) {
  try {
    return placeOf().run(run, next);
  } catch (error) {
    return thrown(run, error);
  }
}

/**
 * A run that throws reaches no exit. A held test's call still writes where it ends: else it
 * stays open, and a later server run with its execution id links to no call (ADR 0197).
 */
function thrown(run: Run | undefined, error: unknown): never {
  if (reads && run?.facts) ended(reads, run.facts);
  throw error;
}

/** Keys that `await` and the matchers look for: a get of one is no read (ADR 0176 point 4). */
const looks = new Set<string>()
  .add("then")
  .add("asymmetricMatch")
  .add("$$typeof")
  .add("nodeType")
  .add("constructor")
  .add("toJSON");

/** Whether an answer is judged (point 5): a plain object or an array, not a plain value. */
function isJudged(value: unknown): value is Record<PropertyKey, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === Object.prototype || proto === null;
}

/**
 * The answer a test's call gives the test: a `Proxy` that writes one `read` line at the first
 * get of a field from a test file, then only passes each get on (point 8).
 */
function watched(to: string, id: string, value: Record<PropertyKey, unknown>) {
  let read = false;
  return new Proxy(value, {
    get(target, key) {
      if (!read && typeof key === "string" && !looks.has(key) && testLine()) {
        read = true;
        note(to, `read\t${id}`);
      }
      return target[key];
    },
  });
}

/**
 * A run's exit, as the reads check reads it: a test's call with its test line, and a run below
 * one by each of its links. Only a judged answer has a line, and only a test's call is watched.
 */
function answered(to: string, { label, facts }: Run, exit: string, value: unknown) {
  if (!facts) return value;
  ended(to, facts);
  if (!isJudged(value)) return value;

  const { id, at, call, serve } = facts;
  if (at) {
    note(to, `call\t${id}\t${label}\t${exit}\t${at}`);
    return watched(to, id, value);
  }

  if (call) note(to, `under\t${call.key}\t${label}\t${exit}\t${call.between.join(",")}\t${id}`);
  if (serve) note(to, `serve\t${serve.key}\t${label}\t${exit}\t${serve.between.join(",")}\t${id}`);
  return value;
}

/** A test's call that holds an execution id writes the place of its end: a run is open till then. */
function ended(to: string, { id, at }: Facts) {
  if (at && held.has(id)) note(to, `end\t${id}\t${++runs}`);
}

/**
 * A run's exit and its cells, sorted: one line, once a file. When the check asks for the reads
 * too, the test the line goes with goes to the reads file (ADR 0197).
 */
function effect(to: string, run: Run, exit: string) {
  const line = `${run.label}\t${exit}\t${[...(run.cells ?? [])].sort().join(",")}`;
  note(to, line);
  if (reads) tie(reads, run, line);
}

/**
 * The test a run's write set goes with (ADR 0197): the test line of the test's call at the top
 * of its chain. Else the execution id that the farthest run of its chain holds, and that run's
 * id: the check links it to a call by the reads check's open-call rule (ADR 0176 point 3). A lifecycle
 * hook is inside its call's chain, so it names the call's test. With neither there is no line:
 * the set has no test's call. It walks the chain the run store keeps, and reads no stack.
 */
function tie(to: string, run: Run, line: string) {
  const at = atTop(run);
  const holder = at ? undefined : holderOf(run);
  if (at) note(to, `tested\t${line}\t${at}`);
  else if (holder) note(to, `served\t${line}\t${holder.execution}\t${holder.id}`);
}

/** Whether a `drop` mutant loses this write: the one cell of the one op it names. */
function dropped(op: string | undefined, cell: string) {
  const fault = pins?.fault;
  return fault?.kind === "drop" && fault.op === op && fault.cell === cell;
}

/** A write counts for the run that makes it and for each run it is inside. */
function count(run: Run | undefined, cell: string) {
  for (let at = run; at?.cells; at = at.up) at.cells.add(cell);
}

/** The config of the capsule as a run hook reads it: the file, the store, both optional. */
type Where = {
  to: { present: boolean; value?: string };
  page: { present: boolean; value?: Exits.Store };
};

/**
 * What a run's answer leaves behind: its exit in the file or the store, and its write set when
 * the check asks. A `tinker pins` fault may change the answer.
 */
function reached({ to, page }: Where, label: string, run: Run | undefined, value: unknown) {
  const exit = exitOf(value);
  if (to.value !== undefined) append(to.value, `${label}\t${exit}`);
  if (page.value !== undefined) keep(page.value, `${label}\t${exit}`);
  if (effects && run) effect(effects, run, exit);

  const out = pins ? answer(pins, label, exit, value) : value;
  return reads && run ? answered(reads, run, exit, out) : out;
}

/** Whether a value is a JSON leaf: a string, a finite number, a boolean or null. */
function isPlainLeaf(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value);
  return value === null || typeof value === "string" || typeof value === "boolean";
}

/**
 * Whether a value is plain JSON data: leaves, arrays and plain objects, no symbol key, no
 * cycle. Its JSON is the value itself, so a swap to it gives the same answer back, and the
 * empty twin of its JSON is the empty twin of the answer. A bigint, a `Date`, a `Map` or a
 * class instance is not.
 */
function isPlainData(value: unknown, path: Set<object>): boolean {
  if (typeof value !== "object" || value === null) return isPlainLeaf(value);
  const proto = Object.getPrototypeOf(value);
  const plain = Array.isArray(value) || proto === Object.prototype || proto === null;
  if (!plain || path.has(value) || Object.getOwnPropertySymbols(value).length) return false;

  path.add(value);
  const each = Object.values(value).every((field) => isPlainData(field, path));
  path.delete(value);
  return each;
}

/**
 * The exit a run reached, and the first plain answer of each exit as its sample. An answer
 * that is not plain JSON data gets no sample: no swap to it, and no `empty` of it. So a trace
 * never turns a green test red.
 */
function trail(to: string, label: string, exit: string, value: unknown) {
  trace(to, `exit\t${label}\t${exit}`);
  const key = `${to}\nsample\t${label}\t${exit}`;
  if (noted.has(key) || !isPlainData(value, new Set())) return;

  noted.add(key);
  append(to, `${fileNow()}\tsample\t${label}\t${exit}\t${JSON.stringify(value)}`);
}

/** The answer a `swap` or an `empty` mutant gives where `label` reached its `from`. */
function answer({ trace: to, fault }: Pins, label: string, exit: string, value: unknown) {
  if (to) trail(to, label, exit, value);

  if (fault?.op !== label || !("from" in fault) || exit !== fault.from) return value;
  if (fault.kind === "swap") return structuredClone(fault.value);
  const twin = emptyOf(value);
  return twin === none ? value : twin;
}

/**
 * Put this first in a test scope's `capsules`. A server test passes
 * `{ file: process.env.TINKER_EXITS }`; a page passes `{ store: localStorage }`. It keeps the exit
 * of each operation run, and `tinker check` then names each declared exit that no test reached.
 * A run that throws reaches no exit.
 *
 * `tinker pins` sets `TINKER_TRACE` or `TINKER_MUTANT` (ADR 0173): the capsule then writes
 * each exit, write and call a run reaches, or puts in the one fault it names. `tinker check`
 * sets `TINKER_EFFECTS` (ADR 0175): the capsule then writes, at each run's exit, the cells
 * written inside that run. A run that throws writes no line; its writes count for the runs it
 * is inside. It reads them once, at load, and only then hooks writes. With `TINKER_KEPT`
 * (ADR 0220), it compares each answer `tinker build` would keep with a new run. With none, it
 * does only the above.
 */
export const exits = capsule({
  label: "tinker.exits",
  config: { file: file.optional, store: store.optional },
  governance: true,
  hooks: {
    run(event) {
      const { file: to, store: page } = event.config;
      const label = "label" in event.target ? event.target.label : undefined;
      if (!label || (!to.present && !page.present && !traced)) return event.next();

      const run = runOf(label, event.target, event.call);
      const say = (value: unknown) => reached({ to, page }, label, run, value);
      const next = () => (proof ? proof.run(event) : event.next());
      const out = run ? within(run, next) : next();
      return out instanceof Promise
        ? out.then(say, (error: unknown) => thrown(run, error))
        : say(out);
    },
    start:
      reads || proof
        ? ({ load, next }) => {
            proof?.start({ load });
            return reads ? startOf().run(true, next) : next();
          }
        : undefined,
    write: writes
      ? (event) => {
          const run = placeOf().getStore();
          const cell = event.target.label;
          if (pins?.trace) trace(pins.trace, `write\t${run?.label ?? "-"}\t${cell}`);
          if (dropped(run?.label, cell)) return;

          count(run, cell);
          event.next();
        }
      : undefined,
  },
});
