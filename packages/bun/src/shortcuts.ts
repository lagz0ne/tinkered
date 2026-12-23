import { capsule, data, transport } from "@tinkered/core";
import type { Operation } from "@tinkered/core";

import type { Linked } from "./direct";

const { kept } = transport;

// Shortcuts from tinker.linked.ts (ADR 0218): an operation that only reads keeps its answer for an
// input until a table it reads is written. The file says who reads and who writes; this capsule
// holds the answers, as Rails' query cache does: forget on a write.
//
//   read   same input, no write to its tables since: the kept answer, and the body does not run
//   write  its tables are busy while it runs, and new when it ends, also when it throws
//
// Nothing is kept, and nothing kept is given, while a table is busy: a transaction may still
// roll back. Answers are kept per scope. The database has one writer: this process.

/** Answers one operation keeps; the oldest goes first. */
const most = 32;

/** A table the graph cannot name: a write to it counts for each table, a read for any write. */
const anyTable = "*";

/** Counts every write, for a read that names no table. */
const every = "";

/** A kept answer. While its run goes on, `value` is a promise that says if it may be shared. */
type Answer = {
  readonly at: number;
  readonly kind: "value" | "promised" | "running";
  readonly value: unknown;
};

/** What a run in progress ends as, for the others that wait on it: its value, or none to share. */
type Shared = { readonly value: unknown } | null;

/**
 * One operation's answers, and whether to keep them: `worth` falls with each miss and rises with
 * each hit. At 0 the operation runs with no key made and nothing frozen; each 64th run tries again.
 */
class Answers {
  readonly by = new Map<string, Answer>();
  private worth = 32;
  private skipped = 0;

  get isOff() {
    if (this.worth > 0) return false;
    this.skipped = (this.skipped + 1) % 64;
    if (this.skipped === 0) this.worth = 8;
    return true;
  }

  hit() {
    this.worth = Math.min(64, this.worth + 4);
  }

  miss() {
    this.worth -= 1;
  }

  keep(key: string, answer: Answer) {
    this.by.delete(key);
    this.by.set(key, answer);
    if (this.by.size > most) this.by.delete(this.by.keys().next().value!);
  }
}

const plain = new Set<unknown>([Object.prototype, Array.prototype, null]);

const isBytes = (value: unknown): value is Uint8Array | ArrayBuffer =>
  value instanceof ArrayBuffer || value instanceof Uint8Array;

const isPlain = (value: object) => plain.has(Object.getPrototypeOf(value));

/** The types JSON writes as they are; a number may be NaN, which it writes as `null`. */
const written = new Set(["string", "boolean", "undefined"]);

/** A value that JSON writes as itself, so two that differ give two texts. */
const isWritten = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value);
  if (value === null || written.has(typeof value)) return true;
  return typeof value === "object" && (isPlain(value) || value instanceof Date);
};

/** One scope's tables: how often each was written, and how many writers run now. */
class Tables {
  private readonly writes = new Map<string, number>();
  private readonly busy = new Map<string, number>();
  private readonly answers = new Map<unknown, Answers>();
  /** Bytes are a key by identity: a number stands for them, for as long as they live. */
  private readonly bytes = new WeakMap<object, number>();
  private seen = 0;

  /** A number that grows with each write to one of `names`; none while one of them is busy. */
  stampOf(names: readonly string[]) {
    let stamp = 0;
    for (const name of names) {
      if (this.busy.get(name)) return undefined;
      stamp += this.writes.get(name) ?? 0;
    }
    return stamp;
  }

  begin(names: readonly string[]) {
    for (const name of names) this.busy.set(name, (this.busy.get(name) ?? 0) + 1);
  }

  end(names: readonly string[]) {
    for (const name of names) {
      this.busy.set(name, this.busy.get(name)! - 1);
      this.writes.set(name, (this.writes.get(name) ?? 0) + 1);
    }
  }

  answersOf(op: unknown) {
    let own = this.answers.get(op);
    if (!own) this.answers.set(op, (own = new Answers()));
    return own;
  }

  /**
   * The input as a key: each bytes value by identity, and the rest as text. None for an input
   * that text cannot tell apart from another one: a Map, a class of its own, a function.
   */
  keyOf({ call }: Run) {
    const input = call?.input ?? call?.rawInput;
    if (input === undefined) return "";

    const idOf = (value: object) => this.idOf(value);
    let isExact = true;
    // Not the value given: a Buffer's own `toJSON` has made text of it by then.
    const text = JSON.stringify(input, function (this: Record<string, unknown>, name, given) {
      const value = this[name];
      if (isBytes(value)) return { bytes: idOf(value) };
      isExact &&= isWritten(value);

      return isExact ? (given as unknown) : null;
    });
    return isExact ? text : undefined;
  }

  private idOf(bytes: object) {
    let id = this.bytes.get(bytes);
    if (id === undefined) this.bytes.set(bytes, (id = ++this.seen));
    return id;
  }
}

type Run = {
  readonly target: unknown;
  readonly ns: unknown;
  readonly call: { readonly input?: unknown; readonly rawInput?: unknown } | undefined;
  readonly next: () => unknown;
};

const refuse = () => {
  throw new TypeError("A kept answer is read-only: copy it first (tinker.linked.ts)");
};

/** A set or a map with no way to change it: freezing alone leaves its contents open. */
const locked = { value: refuse };
const locks = { add: locked, set: locked, delete: locked, clear: locked };

/** The answers made read-only here, to their leaves. One an app froze may be open inside. */
const readOnly = new WeakSet<object>();

/** Whether a value is a kept answer: it stays as it is, so its text may be kept too. */
export const isReadOnly = (value: unknown): value is object =>
  typeof value === "object" && value !== null && readOnly.has(value);

/** The parts of a value that can be read-only: of a group, a list, an object; none for others. */
const partsOf = (value: object): unknown[] | undefined => {
  if (value instanceof Map || value instanceof Set) {
    if (Object.isFrozen(value)) return undefined;
    Object.defineProperties(value, locks);
    return [...value].flat();
  }

  return isPlain(value) ? Object.values(value) : undefined;
};

/**
 * Makes an answer read-only to its leaves, so a reader that changes it throws in place of
 * changing what the next reader gets. False when it holds something else (a Response, a Date).
 */
const isFrozen = (value: unknown): boolean => {
  if (typeof value !== "object" || value === null) return typeof value !== "function";
  if (isBytes(value) || readOnly.has(value)) return true;

  // Before its parts: a part may hold the value itself.
  readOnly.add(value);
  const isDeep = partsOf(value)?.every(isFrozen) === true;
  if (isDeep) Object.freeze(value);
  else readOnly.delete(value);
  return isDeep;
};

/** A kept answer, as its operation gives it: a value, or a promise. */
const answerOf = ({ kind, value }: Answer, event: Run): unknown => {
  if (kind === "value") return value;
  if (kind === "promised") return Promise.resolve(value);
  // The other caller's run may fail by its own end, or give a Response: then this one runs too.
  return (value as Promise<Shared>).then((shared) => (shared ? shared.value : event.next()));
};

/** A reader's run: its kept answer, or its own, kept when nothing wrote while it ran. */
const read = (tables: Tables, names: readonly string[], event: Run): unknown => {
  const answers = tables.answersOf(event.target);
  const at = tables.stampOf(names);
  if (at === undefined || answers.isOff) return event.next();

  const key = tables.keyOf(event);
  if (key === undefined) return event.next();
  const had = answers.by.get(key);
  if (had?.at === at) return (answers.hit(), answerOf(had, event));

  answers.miss();
  const answer = event.next();
  const canKeep = (value: unknown) => tables.stampOf(names) === at && isFrozen(value);
  if (!(answer instanceof Promise)) {
    if (canKeep(answer)) answers.keep(key, { at, kind: "value", value: answer });
    return answer;
  }

  const shared = answer.then(
    (value: unknown): Shared => (canKeep(value) ? { value } : null),
    () => null,
  );
  const running: Answer = { at, kind: "running", value: shared };
  answers.keep(key, running);
  void shared.then((end) => {
    if (answers.by.get(key) !== running) return;
    if (end) answers.keep(key, { at, kind: "promised", value: end.value });
    else answers.by.delete(key);
  });
  return answer;
};

/** A writer's run: its tables are busy until it settles, then new. */
const write = (tables: Tables, names: readonly string[], event: Run): unknown => {
  const end = () => tables.end(names);
  tables.begin(names);
  let value: unknown;
  try {
    value = event.next();
    if (value instanceof Promise) return value.finally(end);
  } finally {
    if (!(value instanceof Promise)) end();
  }

  return value;
};

/** What ends a read's answers: a write to its tables or to one with no name; or any write. */
const watched = (names: readonly string[]) => {
  if (names.includes(anyTable)) return [every];
  return names.length ? [...names, anyTable] : names;
};

/**
 * The capsule of the app's `tinker.linked.ts`: install it once, in the scope that owns the
 * database. An operation the file does not list runs as before, with no hook.
 */
export const shortcuts = ({ reads = [], writes = [] }: Linked) => {
  const readsOf = new Map<unknown, readonly string[]>(
    reads.map(([op, ...names]) => [op, watched(names)]),
  );
  const writesOf = new Map<unknown, readonly string[]>(
    writes.map(([op, ...names]) => [op, [...names, every]]),
  );
  const held = data<Tables | null>({ label: "shortcuts.tables", initial: null });
  const listed = [...readsOf.keys(), ...writesOf.keys()] as Operation.Handle<unknown, unknown>[];

  return capsule({
    label: "shortcuts",
    govern: Object.fromEntries(listed.map((op) => [op.label, op])),
    hooks: {
      start({ load, next }) {
        load(held, kept).set(new Tables());
        return next();
      },
      run(event): unknown {
        const tables = event.load(held, kept).get();
        // A namespace has its own store: its rows are not these.
        if (!tables || event.ns) return event.next();
        const names = readsOf.get(event.target);
        return names
          ? read(tables, names, event)
          : write(tables, writesOf.get(event.target)!, event);
      },
    },
  });
};
