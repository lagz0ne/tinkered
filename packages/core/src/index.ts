import { isError, makeError, raise } from "./errors";
import { causesOf, closeOrigin, failureKind, originOf, raiseFrom, stampOrigin } from "./errors";
import type { Origin, RunResult } from "./errors";
import { keyText, matches, readTexts } from "./key-text";
import type { presetSym } from "./preset-symbol";
import { refusedBrand } from "./refused-symbol";
import { streamKeys } from "./stream-keys";
import { nextTraceWord, seededTraceRandom } from "./trace-random";

export { originOf };
export type { Origin, RunResult };

const cell: unique symbol = Symbol("data");
const operationSym: unique symbol = Symbol("operation");
const tagSym: unique symbol = Symbol("tag");
const edge: unique symbol = Symbol("edge");
const resourceSym: unique symbol = Symbol("resource");
const capsuleSym: unique symbol = Symbol("capsule");
const namespaceSym: unique symbol = Symbol("namespace");

/** The type-only key an unfilled config marks itself with (ADR 0120). Declared, never written: it
 * exists so the compiler can name the keys a call still has to fill. */
declare const unfilled: unique symbol;

/** The type-only key a read view carries its value type under. */
declare const viewOf: unique symbol;

/** The type-only key a keyed cell carries its key type under. */
declare const keyOf: unique symbol;

/** A declared dependency edge: a mode (`controller`, `required`, `optional`, `all`) onto a target. */
export type Edge<K extends string, Target> = {
  readonly [edge]: true;
  readonly kind: K;
  readonly target: Target;
};

/** A list as authored (the `clsx` / ESLint flat-config shape): one item, nothing
 * (`null`/`undefined`/`false` — so `cond && item` reads as one), or a list of those to any depth.
 * Every list a config takes — `tags`, `presets`, `capsules`, a driver's rows — is one,
 * read once and flat where it lands (see {@link readMany}), so optional and grouped items need no
 * spread: `tags: [request(raw), audit && trace(true), shared]`. Only `false`, never `0`/`""`: a
 * `count && x` slip stays a type error. */
export type Many<T> = T | null | undefined | false | readonly Many<T>[];

export declare namespace Data {
  /** Validates raw input into a trusted value once, at the process edge: a function that returns
   * the value or throws, or any {@link Schema} (zod, valibot, arktype) passed as-is. */
  export type Parse<T> = ((raw: unknown) => T) | Schema<T>;

  /** The Standard Schema contract (`~standard`, version 1) every schema library speaks. Only the
   * sync result is admitted: an edge parses before it runs, so a promise result is refused. */
  export type Schema<T> = {
    readonly "~standard": {
      readonly version: 1;
      readonly vendor: string;
      readonly validate: (value: unknown) => SchemaResult<T> | Promise<SchemaResult<T>>;
    };
  };

  /** What a schema's `validate` answers: the value, or the issues that refused it. */
  export type SchemaResult<T> =
    | { readonly value: T; readonly issues?: undefined }
    | { readonly issues: readonly SchemaIssue[] };

  /** One reason a schema refused a value. */
  export type SchemaIssue = {
    readonly message: string;
    readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
  };

  /** A reactive value cell — the only reactive unit. */
  export type Cell<T> = {
    /** Fixed facts declared on the unit (entry, effect, raises...). */
    readonly tags: readonly Tag.Binding<unknown>[];
    readonly [cell]: true;
    readonly label: string;
    /** `"single"` holds one value; `"keyed"` holds members under keys (ADR 0135). */
    readonly mode: "single" | "keyed";
    readonly initial: T;
    readonly parse: Parse<T> | undefined;
    eq(a: T, b: T): boolean;
    /** Depend on this cell in write mode: delivered as a controller. */
    readonly controller: Edge<"controller", Cell<T>>;
    /** The write edge placed by this usage, in the words of resource targets (ADR 0064).
     * `atScope`: the root, outside any namespace. `atNamespace`: the root, in the caller's
     * namespace. The caller's own layer is plain `controller`. The cell declares no owner. */
    readonly atScope: { readonly controller: Edge<"controller", Cell<T>> };
    readonly atNamespace: { readonly controller: Edge<"controller", Cell<T>> };
  };

  /** A key (ADR 0135, 0138, 0202): a string, or a flat object whose fields hold a string, a
   * finite number, a boolean or `null`. Core sorts an object's fields before it writes the key
   * as text, so the order of the fields names no new member. Each value is its own: `1` and
   * `"1"`, `true` and `"true"`, `null` and `"null"` are two keys each. */
  export type Key = string | { readonly [field: string]: string | number | boolean | null };

  /** What `where` names: some fields of an object key, each with an equal value (ADR 0136). A
   * string key has no fields, so it has no part. A field given as `undefined` raises
   * `InvalidKey`: leave the field out instead (ADR 0202). */
  export type Part<K extends Key> = K extends string ? never : { readonly [F in keyof K]?: K[F] };

  /** A cell that holds members (ADR 0135). Each member is under the key that `key` reads from it
   * (ADR 0138). The cell's value is all members, in the order they came. `parse` and `eq` read the
   * whole list; `keyed` holds the ones for one member (#112). */
  export type Keyed<V, K extends Key> = Cell<readonly V[]> & {
    readonly keyed: Member<V, K>;
    readonly mode: "keyed";
    readonly controller: Edge<"controller", Keyed<V, K>>;
    readonly atScope: { readonly controller: Edge<"controller", Keyed<V, K>> };
    readonly atNamespace: { readonly controller: Edge<"controller", Keyed<V, K>> };
    /** One member, with the key given where the read is (ADR 0136). Makes no unit. */
    of(key: K): Read<V | undefined>;
    /** The members of a part, with the part given where the read is (ADR 0136). A window, such
     * as `{ order, limit }`, goes to the store's `load` as is (ADR 0139 2). Makes no unit. */
    where(part: Part<K>, window?: Exclude<Key, string>): Read<readonly V[]>;
    /** Type-only: the key type. */
    readonly [keyOf]?: K;
  };

  /** A keyed read with its key given at the read (ADR 0136): it names the cell and the part,
   * and makes no unit. A scope's keyed controller reads it: `controller(cell)[read](part)`. */
  export type Read<T> = {
    readonly [edge]: true;
    readonly kind: "read";
    readonly cell: Keyed<unknown, Key>;
    readonly read: "of" | "where";
    readonly part: Key;
    /** A `where` read's window: the store sorts and cuts by it, Core does not (ADR 0139 2). */
    readonly window?: Exclude<Key, string>;
    /** Type-only: the value type. */
    readonly [viewOf]?: T;
  };

  /** What a read edge hands a unit: the value and its changes, never a write. */
  export type Reader<T> = {
    get(): T;
    watch(listener: (next: T, prev: T) => void): () => void;
  };

  /** A keyed cell as a capsule exports it: its read view, and `of` and `where` (ADR 0136). */
  export type KeyedView<V, K extends Key> = View<readonly V[]> & {
    of(key: K): Read<V | undefined>;
    where(part: Part<K>, window?: Exclude<Key, string>): Read<readonly V[]>;
  };

  /** A cell as a capsule exports it (`talk.point`): a read edge with no `controller` and no
   * path to the cell, so nothing reached through the capsule can write. The raw cell keeps full
   * power. */
  export type View<T> = {
    readonly [edge]: true;
    readonly kind: "reader";
    readonly label: string;
    /** Type-only: the cell's value type. */
    readonly [viewOf]?: T;
  };

  /** A keyed resource read (ADR 0150): the unit and the config values of one call. It makes no unit:
   * a scope keeps one entry per unit and per values as text. */
  export type Built<T> = {
    readonly [edge]: true;
    readonly kind: "built";
    readonly unit: object;
    readonly values: { readonly [key: string]: unknown };
    /** Type-only: the value type. */
    readonly [viewOf]?: T;
  };
}

/** Type-only: the unit kinds a marker's fact is for (ADR 0177). */
declare const onSym: unique symbol;
/** Type-only: brands what `isEventFor` narrows to, so its false branch narrows nothing. */
declare const forBrand: unique symbol;

export declare namespace Tag {
  /** The unit kinds that carry tags as facts (ADR 0129). */
  export type On = "operation" | "resource" | "data";

  /** One fact of a marker for unit kinds `K` (ADR 0177). It fits the `tags` of those units and
   * no {@link Bindings}: a scope, a session, a call, a namespace or a capsule never binds it. */
  export type Mark<T, K extends On> = Binding<T> & {
    readonly [onSym]?: { readonly [P in K]: true };
  };

  /** A tag made with `on` (ADR 0177): call it for a fact on a unit of kind `K`. It has no
   * `required`, `optional`, `all` or `controller`, so nothing reads it as a dep or a config key.
   * A hook finds its fact by identity: `event.target.tags?.find((each) => each.tag === marker)`. */
  export type Marker<T, K extends On> = Omit<
    Handle<T>,
    "required" | "optional" | "all" | "controller" | "hasDefault" | "def" | "secret" | "eq"
  > & { (value: T): Mark<T, K> };

  /** What a unit of kind `K` takes in `tags`: a tag's fact, or a marker's fact made for `K`. */
  export type Facts<K extends On> = Many<
    Binding<unknown> & { readonly [onSym]?: { readonly [P in K]: true } }
  >;

  export type Presence<T> =
    | { readonly present: true; readonly value: T }
    | { readonly present: false };

  /** One value bound to a tag, seeded on a scope. `Handle<any>` is the callable-variance escape hatch. */
  export type Binding<T> = { readonly tag: Handle<any>; readonly value: T };

  /** Bindings as authored: a scope's `tags`, a session's `tags`, a call's `tags` — a {@link Many}
   * of bindings, read once and flat where it lands. */
  export type Bindings = Many<Binding<unknown> & { readonly [onSym]?: never }>;

  /** Ambient metadata read through the scope chain. Callable to bind a value. */
  export type Handle<T> = {
    readonly [tagSym]: true;
    readonly label: string;
    readonly hasDefault: boolean;
    readonly def: T | undefined;
    readonly parse: Data.Parse<T> | undefined;
    /** A secret's value never shows: a capsule record shows `"[hidden]"` (ADR 0121). */
    readonly secret: boolean;
    eq(a: T, b: T): boolean;
    readonly required: Edge<"required", Handle<T>>;
    readonly optional: Edge<"optional", Handle<T>>;
    readonly all: Edge<"all", Handle<T>>;
    /** The controller of the cell or operation the slot holds (ADR 0151, point 2). A resource
     * has none, as a bare resource has none. */
    readonly controller: T extends Data.Cell<unknown> | Operation.Handle<unknown, unknown>
      ? Edge<"controller", T>
      : never;
    (value: T): Binding<T>;
  };

  /** A tag minted with a `default`: the type carries that fact, so a capsule's config
   * types a bare key as optional (ADR 0120). */
  export type Defaulted<T> = Handle<T> & { readonly hasDefault: true };
}

/** A parallel storage bucket inside a layer (ADR 0059): minted by `namespace()`, carried on
 * an invocation (`ns`) or a scope/session (`createSession({ ns })`). A branded value, not a name —
 * two namespaces differ by identity, never by a string. Its `tags` are the namespace's own
 * bindings, read when a call resolves in it. */
export type Namespace = {
  readonly [namespaceSym]: true;
  readonly tags: readonly Tag.Binding<unknown>[];
  /** False suppresses spans and logs for work in this bucket (ADR 0119). */
  readonly observe?: false;
};

/** A namespace as authored on an invocation or scope option: one key, or a read-through
 * fallback chain tried in order (ADR 0059 decision 3). Absent means today's single namespace. */
export type Ns = Namespace | readonly Namespace[];

export declare namespace Observe {
  /** What opened a span: resolving an operation or a resource, or a manual `ctx.obs.child`. */
  export type Kind = "operation" | "resource" | "manual";
  /** A point-in-time note attached to a span. */
  export type Event = {
    readonly name: string;
    readonly time: number;
    readonly attributes: Record<string, unknown>;
  };
  /** A driver-validated remote parent (ADR 0076). Ids are nonzero lowercase hex:
   * 32 digits for the trace, 16 for its parent. The scope copies the seed; child sessions
   * inherit it. Sampling defaults to true and does not switch local observation off. */
  export type Trace = {
    readonly traceId: string;
    readonly parentSpanId: string;
    readonly sampled?: boolean;
  };
  /** One unit of tracked work; nests by explicit `parentId` into a tree. Behavior-neutral. */
  export type Span = {
    readonly id: number;
    readonly parentId: number | undefined;
    /** W3C ids, set before the body runs; numeric ids still order the local tree. */
    readonly traceId: string;
    readonly spanId: string;
    readonly parentSpanId: string | undefined;
    readonly sampled: boolean;
    readonly name: string;
    readonly kind: Kind;
    readonly start: number;
    end: number | undefined;
    status: "ok" | "failed" | undefined;
    /** The cause for a failed operation, when the run supplied one. */
    error?: unknown;
    readonly attributes: Record<string, unknown>;
    readonly events: Event[];
  };
  /** Where a log line sits on pino's numeric scale — higher is more severe, so a sink filters
   * with a single `>=`. The four named rungs are `LEVELS` (`debug` 20, `info` 30, `warn` 40,
   * `error` 50); a value is a number, so an intermediate rung is legal without a new name. */
  export type Level = number;
  export type Log = {
    readonly time: number;
    readonly level: Level;
    readonly message: string;
    readonly attributes: Record<string, unknown>;
    readonly span: Span | undefined;
  };
  /** The ambient `log` capability on a ctx. The bare call logs at `info`; the four methods pick a
   * rung. Every method takes the same `(message, attributes?)`, so a swapped backend reads the
   * level off `Log.level` and colors or drops on it — `ctx.log("db query", { sql })` is unchanged. */
  export type Logger = {
    (message: string, attributes?: Record<string, unknown>): void;
    debug(message: string, attributes?: Record<string, unknown>): void;
    info(message: string, attributes?: Record<string, unknown>): void;
    warn(message: string, attributes?: Record<string, unknown>): void;
    error(message: string, attributes?: Record<string, unknown>): void;
  };
  /** Seeded on a scope; every switch is independent. Off (absent, or no `export`/`history`)
   * costs one boolean and allocates no spans. `clock` is injected for deterministic tests.
   * `level` is the drop threshold: a line below it never reaches `log` (default: keep all). */
  export type Config = {
    readonly clock?: () => number;
    readonly export?: (span: Span) => void;
    readonly history?: number;
    readonly log?: (entry: Log) => void;
    readonly level?: Level;
  };
  export type Ctx = {
    readonly span: Span | undefined;
    event(name: string, attributes?: Record<string, unknown>): void;
    child<T>(name: string, fn: (span: Span | undefined) => T): T;
  };
}

/** The four named rungs of `Observe.Level`, on pino's scale. Producer methods (`ctx.log.warn`)
 * and a sink share this one source: `if (entry.level >= LEVELS.warn) ...`. */
export const LEVELS = { debug: 20, info: 30, warn: 40, error: 50 } as const;

export declare namespace Clock {
  /** The ambient time source carried on every ctx (`ctx.clock`). Default is the system clock;
   * set once via `createScope({ clock })` and inherited by child sessions. Cancelling a wait is
   * explicit through `ctx.signal` (ADR 0034). */
  export type Handle = {
    /** Wall-clock time as whole milliseconds since the Unix epoch. */
    currentTimeMillis(): number;
    /** Wall-clock time as nanoseconds since the Unix epoch. */
    currentTimeNanos(): bigint;
    /** Resolve after `ms` milliseconds. If `signal` aborts first, reject with its reason — pass
     * `ctx.signal` to make the wait cancellable (a forced scope close aborts it). */
    sleep(ms: number, signal?: AbortSignal): Promise<void>;
  };
}

export declare namespace Random {
  /** The ambient randomness source carried on every ctx (`ctx.random`). Default is the system
   * source; set once via `createScope({ random })` and inherited by child sessions. Both reads are
   * synchronous — no signal, no wait (ADR 0062). */
  export type Handle = {
    /** A float in `[0, 1)`, like `Math.random`. */
    next(): number;
    /** A v4-shaped unique id, like `crypto.randomUUID`. */
    uuid(): string;
  };
}

export declare namespace Operation {
  /** The receiver an operation body reads its own invocation through. `signal` aborts when the owning
   * scope/session closes (hand it to `fetch`/an SDK); `defer` runs one hook when the run settles. */
  export type Ctx<I> = {
    readonly label: string;
    readonly rawInput: unknown;
    readonly input: I;
    readonly raise: <K extends string, P extends object>(kind: K, payload: P) => never;
    readonly signal: AbortSignal;
    readonly defer: (fn: (end: Scope.End) => void | PromiseLike<void>) => void;
    readonly obs: Observe.Ctx;
    readonly log: Observe.Logger;
    readonly clock: Clock.Handle;
    readonly random: Random.Handle;
  };

  /** An operation: typed input, declared deps, runs on every call. Not reactive, not memoized. */
  export type Handle<T, I> = {
    /** Fixed facts declared on the unit (entry, effect, raises...). */
    readonly tags: readonly Tag.Binding<unknown>[];
    readonly [operationSym]: true;
    readonly label: string;
    readonly input: Data.Parse<I> | undefined;
    readonly depends: Scope.Depends;
    run(deps: Record<string, unknown>, ctx: Ctx<I>): T;
    /** Depend on this operation: delivered as a callable controller. */
    readonly controller: Edge<"controller", Handle<T, I>>;
  };
}

export declare namespace Resource {
  /** The receiver a resource factory builds through: `defer` registers one end-hook (commit/roll
   * back/release when the owner settles or the resource is released); `signal` cancels work on
   * forced close, while `closing` ends resource-owned waits before graceful drain. */
  export type Ctx = {
    readonly label: string;
    /** The namespace chain used for this build's dependencies; absent for the default bucket. */
    readonly ns: readonly Namespace[] | undefined;
    readonly raise: <K extends string, P extends object>(kind: K, payload: P) => never;
    readonly defer: (fn: (end: Scope.End) => void | PromiseLike<void>) => void;
    readonly signal: AbortSignal;
    /** Aborts when this layer or an ancestor begins closing, before graceful work drains.
     * Created on first read; unlike `signal`, it also fires on a graceful close (ADR 0104). */
    readonly closing: AbortSignal;
    readonly obs: Observe.Ctx;
    readonly log: Observe.Logger;
    readonly clock: Clock.Handle;
    readonly random: Random.Handle;
  };

  /** A reusable built instance. `target` picks the owner and bucket: `scope` = root default,
   * `namespace` = root per namespace, `session` = requesting layer per namespace. */
  export type Handle<T> = {
    /** Fixed facts declared on the unit (entry, effect, raises...). */
    readonly tags: readonly Tag.Binding<unknown>[];
    readonly [resourceSym]: true;
    readonly label: string;
    readonly target: "scope" | "namespace" | "session";
    readonly depends: Scope.Depends;
    factory(deps: Record<string, unknown>, ctx: Ctx): T;
  };

  /** What a keyed resource's factory builds through (ADR 0157): its config values, and `defer`,
   * which registers an end. An end runs before the next build, when the last reader leaves, and
   * when the scope closes (Solid's `onCleanup`). */
  export type KeyedCtx<C extends Scope.Config> = {
    readonly config: Capsule.ConfigOf<C>;
    readonly defer: (end: () => void) => void;
  };

  /** What `resource()` returns for a `config` (ADR 0157): a call with config values is a read.
   * With no required key, the unit is its own read, as a capsule with no required key installs
   * uncalled. */
  export type Keyed<C extends Scope.Config, T> = ((...values: Capsule.Args<C>) => Data.Built<T>) &
    ([Scope.Unfilled<C>] extends [never] ? Data.Built<T> : unknown);
}

/** One member of a keyed cell (#112): the key it is under, its schema, and when two are equal.
 * Read it as `cell.keyed`, for a fixture or a schema tool. No name of its own: the API keeps one
 * name, `keyed`. */
type Member<V, K extends Data.Key> = {
  readonly key: (member: V) => K;
  readonly parse: Data.Parse<V> | undefined;
  readonly eq: (a: V, b: V) => boolean;
};

/** Whether a config key must be filled: a required edge, or a tag with no default. */
type EntryNeeds<E> =
  E extends Edge<"required", Tag.Handle<any>>
    ? true
    : E extends Edge<"optional" | "all", Tag.Handle<any>>
      ? false
      : E extends Tag.Defaulted<any>
        ? false
        : E extends Tag.Handle<any>
          ? true
          : false;

/** The value a config entry takes: a list edge takes a list, every other entry the tag's own
 * value. */
type EntryValue<E> =
  E extends Edge<"all", Tag.Handle<infer T>>
    ? readonly T[]
    : E extends Edge<"required" | "optional", Tag.Handle<infer T>>
      ? T
      : E extends Tag.Handle<infer T>
        ? T
        : never;

/** One object type, so a hover names the config itself: the keys that must be filled as required
 * properties, the rest as optional ones. */
type Flat<T> = { [K in keyof T]: T[K] };

export declare namespace Scope {
  /** What a resource delivers: an async factory is normalized to a plain `Promise<value>`,
   * so the extra shape of a returned thenable never leaks into the caller's type. Once the build
   * settles, that same promise carries React's thenable fields, `status: "fulfilled"` and `value`
   * or `status: "rejected"` and `reason`, so React's `use()` reads it with no suspend (ADR 0201). */
  export type ResourceValue<T> = T extends PromiseLike<unknown> ? Promise<Awaited<T>> : T;

  /** A build-once handle onto one resource instance. */
  export type ResourceController<T> = {
    resolve(): ResourceValue<T>;
    get(): ResourceValue<T>;
  };

  /** A read/write handle onto one cell. `get` is the read. The watcher hands the value
   * before the write beside the next one, so a listener that reacts to "changed to a
   * different value" never keeps its own copy. A one-argument listener still type-checks. */
  export type DataController<T> = {
    get(): T;
    set(value: T): void;
    update(fn: (previous: T) => T): void;
    watch(listener: (next: T, prev: T) => void): () => void;
  };

  /** A keyed cell's handle (ADR 0135, 0138). `set` takes a member and reads its key from it: it
   * adds the member or replaces the one with that key (ADR 0158: the one way to change a member).
   * `setMany` writes a list of members as one write, with one copy of the cell; the last of a
   * repeated key wins (ADR 0211). `delete` takes a key. `get` and `watch` read all members. A reader from `of` or `where` reads
   * one member or one part, and its watcher wakes only for a change there. A key or a part with
   * a number that is not finite or an `undefined` field raises `InvalidKey` with the field;
   * a key that is no string and no object raises it with `field: ""` (ADR 0138, 0202). */
  export type KeyedController<V, K extends Data.Key> = {
    get(): readonly V[];
    watch(listener: (next: readonly V[], prev: readonly V[]) => void): () => void;
    set(member: V): void;
    setMany(members: readonly V[]): void;
    delete(key: K): void;
    of(key: K): Data.Reader<V | undefined>;
    where(part: Data.Part<K>, window?: Exclude<Data.Key, string>): Data.Reader<readonly V[]>;
  };

  /** How a subflow call is supplied (ADR 0022, 0038): a pre-typed `input` (parse skipped), or a
   * raw `rawInput` (run through the operation's parse), plus per-call ambient tag bindings and
   * per-call namespace (ADR 0059). A call carrying `tags` or `signal` opens a child session for that run
   * (ADR 0038; a value when it ended in place, a promise when it must wait, ADR 0072). A defined
   * `input` wins; an `undefined` `input` counts as absent, so `rawInput` is parsed instead. */
  export type Invocation<I> = {
    readonly input?: I;
    readonly rawInput?: unknown;
    readonly tags?: Tag.Bindings;
    /** Own this call in a child session (ADR 0090). Abort stops its work through `ctx.signal`
     * and waits for cleanup. The exact reason is preserved; a different late error still fails.
     * Session resources and data writes belong to the child, as with a tagged call. */
    readonly signal?: AbortSignal;
    /** The storage bucket for this call (ADR 0059): one namespace or a read-through chain.
     * Absent resolves in the layer's ambient namespace (or the default bucket). */
    readonly ns?: Ns;
  };

  /** An invocation that carries an input — exactly one of `input` or `rawInput`, never both and
   * never an `undefined` input smuggled in beside a `rawInput`. */
  export type ProvideInput<I> =
    | {
        readonly input: I;
        readonly rawInput?: never;
        readonly tags?: Tag.Bindings;
        readonly signal?: AbortSignal;
        readonly ns?: Ns;
      }
    | {
        readonly input?: never;
        readonly rawInput: unknown;
        readonly tags?: Tag.Bindings;
        readonly signal?: AbortSignal;
        readonly ns?: Ns;
      };

  /** The `run` argument list for input `I`: a genuinely void input is callable with no
   * argument; anything else (including a `never`-typed parse) must supply `input` or `rawInput`.
   * `never` is excluded from the void case first — `[never] extends [void]` is otherwise true. */
  export type CallArgs<I> = [I] extends [never]
    ? [call: ProvideInput<I>]
    : [I] extends [void]
      ? [call?: Invocation<I>]
      : [call: ProvideInput<I>];

  /** A callable handle onto one operation — always a function, never a value (ADR 0022). A
   * void-input operation is called `run()`; an input-carrying one must supply `input` or
   * `rawInput`. A call carrying `tags` or `signal` opens a child session for the run (ADR 0038, 0090): it returns
   * the run's value when that session ended in place, a promise when it must wait (ADR 0072),
   * so it types as `T | Promise<Awaited<T>>`, like an untagged run whose body may be async. The
   * owned overload comes first so a call carrying `tags` or `signal` gets that type even though a plain
   * shape would also match. */
  /** `run` and `settle` are properties, not methods: either may be handed on as a callback,
   * `startViewTransition(flip.run)`, and needs no `this` (#80). */
  export type OperationController<T, I> = {
    readonly run: {
      (...call: OwnedCall<I>): T | Promise<Awaited<T>>;
      (...call: CallArgs<I>): T;
    };
    readonly settle: {
      (...call: OwnedCall<I>): RunResult<Awaited<T>> | Promise<RunResult<Awaited<T>>>;
      (...call: CallArgs<I>): Settled<T>;
    };
  };

  /** Async runs settle asynchronously; a sync run returns its Result directly. A `T` not known
   * to be either (`unknown`, `any`) may be both. Every branch is written in `Awaited<T>`, so on
   * a generic `T` the type is assignable to `RunResult<Awaited<T>> | Promise<RunResult<Awaited<T>>>`
   * with no cast. */
  export type Settled<T> = [T] extends [never]
    ? RunResult<never>
    : unknown extends T
      ? RunResult<Awaited<T>> | Promise<RunResult<Awaited<T>>>
      : T extends PromiseLike<unknown>
        ? Promise<RunResult<Awaited<T>>>
        : RunResult<Awaited<T>>;

  /** The tag bindings a call may carry. Present on a call, they open a child session bound
   * with them for that run (ADR 0038): the run's own tag reads, its subflows, and session-target
   * resources built for the flow see them through the layer chain. Scope-target resources are
   * unchanged. A call carrying `tags` returns the run's value when its session ended in place,
   * and a promise when the session must wait (ADR 0072). The authored shape is `Tag.Bindings`
   * minus a bare nothing: `tags: undefined` (or `false`) is an untagged call, not a tagged one. */
  export type Bindings = Exclude<Tag.Bindings, null | undefined | false>;

  /** A call that carries `tags` (ADR 0038): a child session for the run. It returns the run's
   * value when the session ended in place, a promise when it must wait (ADR 0072). For a void
   * input the call object
   * holds only `tags`; otherwise it holds the run's `input` (or `rawInput`) plus `tags`. */
  export type TaggedCall<I> = [I] extends [void]
    ? [call: { readonly tags: Bindings; readonly ns?: Ns; readonly signal?: AbortSignal }]
    : [call: ProvideInput<I> & { readonly tags: Bindings }];

  /** Tags or a signal give a call its own session, whose cleanup may be asynchronous. */
  export type OwnedCall<I> =
    | TaggedCall<I>
    | [
        call: ([I] extends [void] ? Invocation<I> : ProvideInput<I>) & {
          readonly signal: AbortSignal;
        },
      ];

  /** An inline operation: a config with the same deps + body shape as `operation()`, but no
   * identity — no label requirement, no parse, no preset (ADR 0037). The body's parameter is
   * passed in the call object, not closed over, so it lands on `ctx.input`/`ctx.rawInput`
   * and is visible to observation. */
  export type Inline<D extends Depends, R, I> = {
    readonly label?: string;
    /** An inline op has no identity, so it holds no unit tags (ADR 0129). */
    readonly tags?: undefined;
    readonly depends?: D;
    readonly run: (deps: SlotValues<D>, ctx: Operation.Ctx<I>) => R & AsyncBody<D>;
  };

  /** The call object an inline run takes (ADR 0037, 0038): the same invocation shape as a
   * declared run, minus `rawInput` (there is no parse). `I` is inferred from `call.input`;
   * with nothing to pass, omit the call and `I` is void. A call carrying `tags` or `signal` opens a
   * child session for the run (a value when it ended in place, a promise when it must wait). */
  export type InlineCall<I> = [I] extends [void]
    ? [call?: { readonly tags?: Bindings; readonly ns?: Ns; readonly signal?: AbortSignal }]
    : [
        call: {
          readonly input: I;
          readonly tags?: Bindings;
          readonly ns?: Ns;
          readonly signal?: AbortSignal;
        },
      ];

  /** An inline run carrying `tags` (ADR 0038): a value when its session ended in place, a promise
   * when it must wait (ADR 0072). */
  export type TaggedInlineCall<I> = [I] extends [void]
    ? [call: { readonly tags: Bindings; readonly ns?: Ns; readonly signal?: AbortSignal }]
    : [
        call: {
          readonly input: I;
          readonly tags: Bindings;
          readonly ns?: Ns;
          readonly signal?: AbortSignal;
        },
      ];

  /** An inline call with its own session, selected by tags or a signal. */
  export type OwnedInlineCall<I> =
    | TaggedInlineCall<I>
    | [
        call: { readonly signal: AbortSignal; readonly tags?: Bindings; readonly ns?: Ns } & ([
          I,
        ] extends [void]
          ? { readonly input?: I }
          : { readonly input: I }),
      ];

  /** The per-call namespace argument of `resolve`/`controller` (ADR 0059):
   * `scope.resolve(cell, { ns })`, `scope.controller(cell, { ns })`. */
  export type NsArg = { readonly ns: Ns };

  export type Dependency =
    | Data.Built<unknown>
    | Data.Cell<unknown>
    | Operation.Handle<unknown, unknown>
    | Resource.Handle<unknown>
    | Tag.Handle<any>
    | Capsule.Binding
    | Edge<"controller", Data.Cell<unknown> | Operation.Handle<unknown, unknown>>
    | Data.View<unknown>
    | Data.Read<unknown>
    | Edge<"required" | "optional" | "all", Tag.Handle<any>>;
  export type Depends = Readonly<Record<string, Dependency>>;

  /** Maps one declared dependency to the value delivered in `deps` — exact, no casts in userland.
   * A bare operation is a subflow (a callable controller); a bare resource is its built instance;
   * a bare capsule is its settled start value (ADR 0051: what `scope.resolve(capsule)` returns). */
  export type SlotValue<D, Raw extends boolean = false> =
    D extends Data.View<infer T>
      ? Data.Reader<T>
      : D extends Data.Built<infer T>
        ? Data.Reader<T>
        : D extends Data.Read<infer T>
          ? Data.Reader<T>
          : D extends Edge<"controller", infer N>
            ? N extends Data.Keyed<infer V, infer K>
              ? KeyedController<V, K>
              : N extends Data.Cell<infer T>
                ? DataController<T>
                : N extends Operation.Handle<infer T, infer I>
                  ? OperationController<T, I>
                  : never
            : D extends Edge<"all", Tag.Handle<infer T>>
              ? Held<T, Raw>[]
              : D extends Edge<"optional", Tag.Handle<infer T>>
                ? Tag.Presence<Held<T, Raw>>
                : D extends Edge<"required", Tag.Handle<infer T>>
                  ? Held<T, Raw>
                  : D extends Tag.Handle<infer T>
                    ? Held<T, Raw>
                    : D extends Data.Cell<infer T>
                      ? T
                      : D extends Operation.Handle<infer T, infer I>
                        ? OperationController<T, I>
                        : D extends Resource.Handle<infer T>
                          ? Awaited<T>
                          : D extends Capsule.Binding<infer T>
                            ? T
                            : never;

  export type SlotValues<D extends Depends> = { [K in keyof D]: SlotValue<D[K]> };

  /** A tag's value as a slot holds it (ADR 0151): a unit in it arrives as `depends` delivers that
   * unit (a keyed resource's read as its reader, #91); any other value as is. `Raw` keeps the handle, as a start hook's config reads it. */
  export type Held<T, Raw extends boolean = false> = Raw extends true
    ? T
    : T extends
          | Data.View<unknown>
          | Data.Read<unknown>
          | Data.Built<unknown>
          | Data.Cell<unknown>
          | Operation.Handle<unknown, unknown>
          | Resource.Handle<unknown>
      ? SlotValue<T>
      : T;

  /** True when a declared dependency is an async resource (its factory returns a promise, or it is
   * itself contagious). Async is a build detail the type system carries through the graph (ADR
   * 0044): a body over an async resource is an async body. */
  export type AsyncDeps<D extends Depends> = true extends {
    [K in keyof D]: D[K] extends Resource.Handle<infer T>
      ? T extends PromiseLike<unknown>
        ? true
        : false
      : false;
  }[keyof D]
    ? true
    : false;
  /** The return-type constraint a body over `D` must satisfy: a promise when `D` holds an async
   * resource (the call is awaited, so the type says so), anything otherwise. */
  export type AsyncBody<D extends Depends> =
    AsyncDeps<D> extends true ? PromiseLike<unknown> : unknown;

  /** A test-only substitution of a node's realization, seen by downstream consumers (ADR 0015). */
  export type Preset = {
    readonly [presetSym]: true;
    readonly node: unknown;
    readonly replacement: unknown;
  };

  /** One config entry: a tag, or a tag edge that says how the key is filled (ADR 0120). */
  export type ConfigEntry =
    | Tag.Handle<any>
    | Edge<"required" | "optional" | "all", Tag.Handle<any>>;

  /** A capsule's config as authored: a key per tag the library reads (ADR 0120). */
  export type Config = Readonly<Record<string, ConfigEntry>>;

  /** The values a capsule's config takes (ADR 0120): a required key must be named, though it may
   * be written as `undefined` (an unset env value) and fail at start; a key with a default or an
   * optional edge may be left out. */
  export type ConfigValues<C extends Config> = Flat<
    {
      [K in keyof C as EntryNeeds<C[K]> extends true ? K : never]: EntryValue<C[K]> | undefined;
    } & {
      [K in keyof C as EntryNeeds<C[K]> extends true ? never : K]?: EntryValue<C[K]>;
    }
  >;

  /** The required keys a config still needs filled, or `never` when it needs none. */
  export type Unfilled<C extends Config> = {
    [K in keyof C]: EntryNeeds<C[K]> extends true ? K : never;
  }[keyof C];

  export type Options = {
    tags?: Tag.Bindings;
    /** The ambient namespace (ADR 0059): every read and write inside resolves through it; a
     * child session inherits it; a per-call `ns` overrides it for one run. Absent = default. */
    ns?: Ns;
    observe?: Observe.Config;
    /** Join a remote trace; null starts fresh. Absent inherits the parent seed.
     * Copied at scope/session creation; ignored with observation off. */
    trace?: Observe.Trace | null;
    presets?: Many<Preset>;
    /** The ambient clock for this scope; child sessions inherit it. Default is the system clock. */
    clock?: Clock.Handle;
    /** The ambient randomness for this scope; child sessions inherit it. Default is the system source. */
    random?: Random.Handle;
    /** The libraries this root installs (ADR 0121): each capsule is called to fill its config
     * first. Their hooks are middleware on the root only (ADR 0050); sessions inherit them. */
    capsules?: Many<Capsule.Installable>;
  };

  export type RootOptions = Options & {
    /** Scope-clock milliseconds, default 10 000; 0 or Infinity disables the timer (ADR 0119). */
    readonly startTimeout?: number;
    /** Ask the root to close gracefully once `ready` resolves, even if already aborted.
     * A failed start closes forcibly instead. This never aborts `ctx.signal` (ADR 0085). */
    readonly signal?: AbortSignal;
  };

  /**
   * A root given `capsules`, as `createScope` returns it (ADR 0128, typestate): start may still
   * run, so every call is a promise, before and after start. `ready` gives the started handle,
   * whose sync calls stay sync. A session made from it is a `Starting` too.
   */
  export type Starting<H extends Handle = Handle> = Omit<
    Handle,
    "run" | "settle" | "controller" | "createSession" | "ready" | "settled"
  > & {
    controller<V, K extends Data.Key>(target: Data.Keyed<V, K>, ns?: NsArg): KeyedController<V, K>;
    controller<T>(target: Data.Cell<T>, ns?: NsArg): DataController<T>;
    controller<T>(target: Resource.Handle<T>, ns?: NsArg): ResourceController<T>;
    controller<T, I>(target: Operation.Handle<T, I>, ns?: NsArg): StartingController<T, I>;
    run<T, I>(op: Operation.Handle<T, I>, ...call: OwnedCall<I> | CallArgs<I>): Promise<Awaited<T>>;
    run<const D extends Depends = Record<string, never>, R = unknown, I = void>(
      inline: Inline<D, R, I>,
      ...call: OwnedInlineCall<I> | InlineCall<I>
    ): Promise<Awaited<R>>;
    settle<T, I>(
      op: Operation.Handle<T, I>,
      ...call: OwnedCall<I> | CallArgs<I>
    ): Promise<RunResult<Awaited<T>>>;
    settle<const D extends Depends = Record<string, never>, R = unknown, I = void>(
      inline: Inline<D, R, I>,
      ...call: OwnedInlineCall<I> | InlineCall<I>
    ): Promise<RunResult<Awaited<R>>>;
    createSession(options?: Options): Starting;
    /** Settles when every start settled, with the started handle (ADR 0128). */
    readonly ready: Promise<H>;
    /** `ready`'s outcome as a value: the same handle or the same cause (ADR 0165). */
    readonly settled: Promise<StartOutcome<H>>;
  };

  /**
   * How a start ended, as `settled` gives it: the twin of `ready`, which throws (ADR 0165 d1).
   * The first cause that ends the start wins: a stop signal or a `close()` is `cancelled`, a
   * start hook's throw or a start timeout is `failed`. A later error is dropped (ADR 0165 d2).
   */
  export type StartOutcome<H = void> =
    | { readonly status: "success"; readonly handle: H }
    | { readonly status: "cancelled"; readonly reason: unknown }
    | { readonly status: "failed"; readonly error: unknown };

  /** An operation's controller on a {@link Starting} root: each call is a promise. */
  export type StartingController<T, I> = {
    readonly run: (...call: OwnedCall<I> | CallArgs<I>) => Promise<Awaited<T>>;
    readonly settle: (...call: OwnedCall<I> | CallArgs<I>) => Promise<RunResult<Awaited<T>>>;
  };

  export type RootHandle = Handle & {
    /** Core's own close Result, after the close hooks finish. Pending while open; settles once
     * and never rejects. Only roots made with a stop signal have it (ADR 0085).
     * A hook that skips `next()` leaves it pending; a hook's throw is not part of the Result. */
    readonly closed: Promise<Result>;
  };

  /** How a scope settled: cleanly, by an inside-out failure, or as a cancellation. */
  export type Outcome =
    | { readonly status: "success" }
    | { readonly status: "failed"; readonly error?: unknown }
    | { readonly status: "cancelled" };

  /** Why a lifetime ended, delivered to `ctx.defer`. A layer settles with an {@link Outcome}; an
   * individually released resource ends `released` while its layer lives on. */
  export type End = Outcome | { readonly status: "released" };

  /** How to shut a scope down (ADR 0028) — a mode, NOT a wished outcome. Forced (the default) aborts
   * `ctx.signal` to stop in-flight work now; graceful lets active calls finish their writes
   * and call cleanup before state is sealed. Both modes refuse new outside calls at once. The outcome is a
   * consequence of the mode and what actually happened, read from the {@link Result}.
   * `withData` (ADR 0069) moves the scope's own data store into the `Result` as `data` instead of
   * freeing it. Like `graceful`, it is read from the first close call; a later call joins it. */
  export type CloseOptions = { readonly graceful?: boolean; readonly withData?: boolean };

  /** A closed scope's own data, handed over by `close({ withData: true })` (ADR 0069). `get` reads a
   * data cell the way a controller on that scope did, but only in the scope's own store: present
   * when the scope itself wrote the cell, absent for an inherited value. `ns` picks a namespaced
   * bucket (a family member) exactly as `controller(cell, { ns })` does; without it, the scope's
   * own `ns` applies. */
  export type FinalData = {
    get<T>(cell: Data.Cell<T>, ns?: NsArg): Tag.Presence<T>;
  };

  /** What `close()` resolves to — the ACTUAL settled state, never a thrown error (ADR 0027/0028).
   * `teardownErrors` (cleanup throws in execution order, plus close-hook throws) may accompany any status. `data`
   * is present on every status only when the close asked `withData` (ADR 0069). */
  export type Result =
    | {
        readonly status: "success";
        readonly teardownErrors?: readonly unknown[];
        readonly data?: FinalData;
      }
    | {
        readonly status: "cancelled";
        readonly reason: unknown;
        readonly teardownErrors?: readonly unknown[];
        readonly data?: FinalData;
      }
    | {
        readonly status: "failed";
        readonly error: unknown;
        readonly origin?: Origin;
        readonly teardownErrors?: readonly unknown[];
        readonly data?: FinalData;
      };

  /** Pass a handle by reference; do not copy it with spread or destructure its verbs (ADR 0108).
   * `release` alone may be passed as a callback. */
  export type Handle = {
    /** Give back control: a handle that delays and steers — data `get/set/update/watch`,
     * resource `resolve/get`, operation `run(call)`. */
    controller<V, K extends Data.Key>(target: Data.Keyed<V, K>, ns?: NsArg): KeyedController<V, K>;
    controller<T>(target: Data.Cell<T>, ns?: NsArg): DataController<T>;
    controller<T>(target: Resource.Handle<T>, ns?: NsArg): ResourceController<T>;
    controller<T, I>(target: Operation.Handle<T, I>, ns?: NsArg): OperationController<T, I>;
    /** Read the snapshot, in the form a `depends` slot delivers: a data cell reads its current
     * value (no subscription); a resource reads its built instance (builds once if needed — the
     * same build `depends` performs, so the one `resolve` that may do work); a tag reads the
     * nearest binding, else its default, else throws `MissingTag`. An operation has no snapshot:
     * it is not accepted (no overload), run it with `run` instead. */
    resolve<T>(cell: Data.Cell<T>, ns?: NsArg): T;
    /** A capsule's cell export reads as its reader, as a `depends` slot delivers it (ADR 0123). */
    resolve<T>(view: Data.View<T>, ns?: NsArg): Data.Reader<T>;
    /** A keyed read (ADR 0136) reads as its reader: one member or one part of the cell. */
    resolve<T>(read: Data.Read<T>): Data.Reader<T>;
    /** A keyed resource read (ADR 0150) reads as its reader: the entry for its config values. A read
     * whose kind is not known here reads the same way. */
    resolve<T>(read: Data.View<T> | Data.Read<T> | Data.Built<T>): Data.Reader<T>;
    resolve<T>(res: Resource.Handle<T>, ns?: NsArg): ResourceValue<T>;
    resolve<T>(tag: Tag.Handle<T>, ns?: NsArg): T;
    /** A tag edge reads its bindings as bound (ADR 0020/0036): `.all` → every binding, nearest
     * layer first, each layer in registration order (ADR 0193), `.optional` → a presence, `.required` → the value or `MissingTag`. A unit in
     * it stays a handle; only `depends` delivers it (ADR 0151). The way a driver reads a whole
     * routing table off the scope (core/t29). */
    resolve<T>(edge: Edge<"all", Tag.Handle<T>>, ns?: NsArg): T[];
    resolve<T>(edge: Edge<"optional", Tag.Handle<T>>, ns?: NsArg): Tag.Presence<T>;
    resolve<T>(edge: Edge<"required", Tag.Handle<T>>, ns?: NsArg): T;
    /** Read what a capsule's `start` returned (ADR 0050): available once that capsule's start
     * settled (`NotResolved` before, or when the capsule is not installed on this scope). */
    resolve<T>(capsule: Capsule.Binding<T>): T;
    /** Run an operation now — the everyday call; `controller(op).run(call)` is the long form.
     * Same `CallArgs`/`Invocation` rules as before (ADR 0022). A call carrying `tags` or `signal` opens a
     * child session for the run (ADR 0038): the run's value when that session ended in place, a
     * promise when it must wait (ADR 0072). Also runs an inline operation config (ADR 0037) —
     * same call object, minus `rawInput` — through the same controller path, with one span named
     * `label ?? "inline"` and nothing cached in the layer. The owned overloads come first so a
     * call carrying `tags` or `signal` gets the `T | Promise` type even though a plain shape would also
     * match. */
    run<T, I>(op: Operation.Handle<T, I>, ...call: OwnedCall<I>): T | Promise<Awaited<T>>;
    run<T, I>(op: Operation.Handle<T, I>, ...call: CallArgs<I>): T;
    run<const D extends Depends = Record<string, never>, R = unknown, I = void>(
      inline: Inline<D, R, I>,
      ...call: OwnedInlineCall<I>
    ): R | Promise<Awaited<R>>;
    run<const D extends Depends = Record<string, never>, R = unknown, I = void>(
      inline: Inline<D, R, I>,
      ...call: InlineCall<I>
    ): R;
    /** Run without throwing: return a value, failure with its origin, or cancellation. */
    settle<T, I>(
      op: Operation.Handle<T, I>,
      ...call: OwnedCall<I>
    ): RunResult<Awaited<T>> | Promise<RunResult<Awaited<T>>>;
    settle<T, I>(op: Operation.Handle<T, I>, ...call: CallArgs<I>): Settled<T>;
    settle<const D extends Depends = Record<string, never>, R = unknown, I = void>(
      inline: Inline<D, R, I>,
      ...call: OwnedInlineCall<I>
    ): RunResult<Awaited<R>> | Promise<RunResult<Awaited<R>>>;
    settle<const D extends Depends = Record<string, never>, R = unknown, I = void>(
      inline: Inline<D, R, I>,
      ...call: InlineCall<I>
    ): Settled<R>;
    /** Open a child session: it inherits this scope's data and tags, and shadows on write. */
    createSession(options?: Options): Handle;
    /** Run `fn` in a fresh child session: normal return = success, a thrown error = failed(cause),
     * an external forced close while it runs = cancelled. The session auto-closes when `fn` settles;
     * the primary cause is thrown, hook errors aggregated (ADR 0017). */
    session<R>(fn: (scope: Handle) => R | PromiseLike<R>): Promise<R>;
    session<R>(options: Options, fn: (scope: Handle) => R | PromiseLike<R>): Promise<R>;
    /** Reset a node: a data cell reverts to its inherited/initial value and notifies
     * watchers; a resource runs its cleanup, drops its instance, and a re-resolve rebuilds
     * a fresh generation (a late build from the released generation never publishes). */
    release(this: void, target: Data.Cell<unknown> | Resource.Handle<unknown>): void;
    /** Unlink only the named bucket of a resource or cell at this layer. */
    releaseNs(target: Data.Cell<unknown> | Resource.Handle<unknown>, ns: Namespace): void;
    /** Register a userland teardown hook, run (LIFO) when this scope closes. */
    onClose(fn: () => void | PromiseLike<void>): void;
    /** The retained span history (bounded by `observe.history`; empty when observation is off). */
    spans(): readonly Observe.Span[];
    /** This session's id, as its spans carry it in `session.id`: given at open while a tap is
     * on. The root and a session opened with no tap have none. */
    readonly id: number | undefined;
    /** Resolve once all in-flight operation work owned by this scope has settled. Named `idle`
     * since ADR 0165 d3: `settled` is the start's outcome, the twin of `ready`. */
    idle(): Promise<void>;
    /** Shut this scope down: close children, join owned calls and their cleanup, seal state,
     * then tear down resources. `opts.graceful` keeps state usable for active calls and their cleanup while
     * refusing new outside calls; the default (forced) seals writes and aborts work now
     * ({@link CloseOptions}, ADR 0028). Always resolves to a {@link Result} describing the actual
     * settled state + any teardown errors — never throws (0027). */
    close(opts?: CloseOptions): Promise<Result>;
    /** Closes the scope at the end of an `await using` block. */
    [Symbol.asyncDispose](): Promise<void>;
    /** Wait for every capsule's start. A failed start closes through the handle's close hooks
     * and rejects with the start error only after cleanup ends (ADR 0085). A close already under
     * way is joined. A scope with no capsules is ready at once. */
    readonly ready: Promise<void>;
    /** `ready`'s outcome as a value; it never rejects (ADR 0165). */
    readonly settled: Promise<StartOutcome>;
    /** What this scope knows about each installed capsule, in `capsules` order (ADR 0121). Live:
     * a read shows the state now. Empty on a scope with no capsules. */
    readonly capsules: readonly Capsule.Record[];
  };
}

/** A library's door (ADR 0121): its config, its hooks, and the units it exports. */
export declare namespace Capsule {
  /** What a capsule holds a unit for: it runs once to make ready, runs on in the background,
   * runs per call or request, or is a value the library holds. */
  export type Role = "setup" | "worker" | "handler" | "state";

  /** What a capsule says about one unit it loads. Devtools show it; nothing else reads it. */
  export type Meta = { readonly role: Role; readonly explain: string };

  /** What a capsule exports, by the name a caller reads it under: `mail.enqueue`. A tag export is
   * one the capsule binds per call or request (`http.request`); a scope does not check that its
   * capsule is installed, so an unbound one fails as any tag does (`MissingTag`). A foreign value
   * rides along as is. */
  export type Exports = {
    readonly [name: string]:
      | Operation.Handle<any, any>
      | Resource.Handle<any>
      | Data.Cell<any>
      | Tag.Handle<any>
      | Foreign;
  };

  /** A value a capsule exports that is not a unit, such as a React component (ADR 0125). It is
   * copied as is: never marked, never checked, never read through a scope. An edge is refused, so
   * `draft.controller` cannot leave a capsule as a writable export (ADR 0123). */
  export type Foreign = object & { readonly [edge]?: never };

  /** The names an export may not take: the handle's own fields. */
  export type Reserved = "label" | "config" | "hooks" | "exports" | "tags";

  /** A hook's `run` and `settle` options: those of `scope.run`, where an input-carrying operation
   * must name `input` or `rawInput`. */
  export type RunOptions<I> = [I] extends [void] ? Scope.Invocation<I> : Scope.ProvideInput<I>;

  /** The config a hook reads: each key's value once bound, a tag's default filled, in the form a
   * `depends` slot of that entry delivers. */
  export type ConfigOf<C extends Scope.Config> = {
    readonly [K in keyof C]: Scope.SlotValue<C[K], true>;
  };

  /** A `load`'s call options: the namespace to read the unit in, as a run's `ns` (A22). A
   * namespace made with `observe: false` builds the unit with no spans or logs. Never meta. */
  export type LoadOptions = { readonly ns?: Ns };

  /** Read a resource's value, or a cell's controller, the way the hook's own context reaches it. */
  export type Load = {
    <V>(unit: Resource.Handle<V>, meta: Meta, options?: LoadOptions): Promise<Awaited<V>>;
    /** A keyed cell loads as its keyed controller, as `depends: { rows: rows.controller }` (#100). */
    <V, K extends Data.Key>(
      unit: Data.Keyed<V, K>,
      meta: Meta,
      options?: LoadOptions,
    ): Scope.KeyedController<V, K>;
    <V>(unit: Data.Cell<V>, meta: Meta, options?: LoadOptions): Scope.DataController<V>;
    /** A capsule's cell export loads as its reader (ADR 0123). */
    <V>(unit: Data.View<V>, meta: Meta, options?: LoadOptions): Data.Reader<V>;
  };

  /** Run an operation the way `scope.run` does, from the hook's own context. */
  export type Run = <O, I>(
    op: Operation.Handle<O, I>,
    options: RunOptions<I>,
    meta: Meta,
  ) => Promise<Awaited<O>>;

  /** Settle an operation the way `scope.settle` does, from the hook's own context. */
  export type Settle = <O, I>(
    op: Operation.Handle<O, I>,
    options: RunOptions<I>,
    meta: Meta,
  ) => Promise<RunResult<Awaited<O>>>;

  /** Open a child session of the hook's owner, as `createSession` does, with the hook's namespace
   * and trace unless `options` names its own. Every `session` hook runs on it. The caller closes
   * it; the owner's close closes it too; the hook's `signal` does not (ADR 0121 §14). */
  export type Session = (options: Scope.Options, meta: Meta) => Scope.Handle;

  /** What every hook event holds: the hook's own owner, namespace, trace, signal, and lifetime.
   * `load`, `run`, `settle`, and `session` reach units through it; a request's controller never
   * serves another request. */
  export type Ctx<C extends Scope.Config = Scope.Config> = Resource.Ctx & {
    readonly config: ConfigOf<C>;
    readonly load: Load;
    readonly run: Run;
    readonly settle: Settle;
    readonly session: Session;
  };

  /** What a run event holds once `isEventFor` said yes (ADR 0142, 0187): the op's own input
   * and result. */
  export type Matched<T, I> = {
    readonly target: Operation.Handle<T, I>;
    readonly call: Scope.Invocation<I> | undefined;
    readonly input: I;
    readonly next: () => T;
  };

  /** Each hook keeps one object as its input. `kind` narrows the payload and `next` result. */
  export type Details = {
    start: {
      readonly kind: "start";
      readonly next: () => Promise<void>;
      /** Adds a sink for records made after this call (ADR 0119). */
      readonly tap: (config: Observe.Config) => void;
    };
    resolve: {
      readonly kind: "resolve";
      readonly target: Data.Cell<unknown> | Resource.Handle<unknown> | Tag.Handle<unknown>;
      readonly next: () => unknown;
    };
    run: {
      readonly kind: "run";
      /** The op this run is for: every run and write event names its unit `target`, and
       * `isEventFor` matches it by identity (ADR 0187). */
      readonly target:
        | Operation.Handle<unknown, unknown>
        | Scope.Inline<Scope.Depends, unknown, unknown>;
      readonly call: Scope.Invocation<unknown> | undefined;
      /** The input the body gets: the caller's `input`, or its `rawInput` through the op's
       * parser. Parsed at each read, before `next()` parses it for the body; a bad raw input
       * raises `DataValidationFailed` here, as `next()` would (ADR 0142). */
      readonly input: unknown;
      readonly next: () => unknown;
    };
    write: {
      readonly kind: "write";
      /** The cell written (ADR 0187). */
      readonly target: Data.Cell<unknown>;
      readonly value: unknown;
      readonly next: () => void;
    };
    close: {
      readonly kind: "close";
      readonly options: Scope.CloseOptions;
      readonly next: () => Promise<Scope.Result>;
    };
    session: {
      readonly kind: "session";
      readonly handle: Scope.Handle;
      readonly next: () => Promise<Scope.Result>;
    };
  };

  export type Events<C extends Scope.Config = Scope.Config> = {
    [K in keyof Details]: Ctx<C> & Details[K];
  };

  /** What `isEventFor(event, unit)` narrows to (ADR 0187): the members whose `target` is the
   * unit, less a cast `any` member when a typed one is there; on an untyped event, the unit's own
   * types first, so `next()` resolves to the unit's overload. The brand matches no member, so the
   * false branch narrows nothing: a unit with the same shape stays possible there. */
  export type For<E, X> = ([Extract<E, { readonly target: X }>] extends [never]
    ? Own<X> & E
    : [Typed<Extract<E, { readonly target: X }>>] extends [never]
      ? Extract<E, { readonly target: X }>
      : Typed<Extract<E, { readonly target: X }>>) & { readonly [forBrand]: X };

  /** A unit's own event fields: an op's input and result, a cell's value. */
  export type Own<X> =
    X extends Operation.Handle<infer T, infer I>
      ? Matched<T, I>
      : X extends Data.Cell<infer V> | Data.View<infer V>
        ? { readonly target: Data.Cell<V>; readonly value: V }
        : unknown;

  /** The members whose input is not `any`: a cast export (rpc, remoteData) makes an `any`
   * member, which must not widen a typed one. */
  export type Typed<M> = M extends { readonly input: infer In }
    ? 0 extends 1 & In
      ? never
      : M
    : M;

  /** What `govern` holds: an op, a cell (or a capsule's view of one), or a marker (ADR 0177).
   * A plain tag is refused: at run time it looks like a marker, but no unit carries it as a fact. */
  export type Governable =
    | Operation.Handle<any, any>
    | Data.Cell<any>
    | Data.View<any>
    | (Tag.Marker<any, any> & { readonly required?: never });

  /** A capsule's `govern` record, keyed as `exports`. Keys are for people (its record and the
   * graph); a hook matches a unit by identity, never by its key (ADR 0187). */
  export type Govern = { readonly [key: string]: Governable };

  /** A governing capsule's run event: one member per governed op, whose `target` is that op. A
   * marker for ops adds the wide run event, since any op may carry it. */
  export type RunOf<C extends Scope.Config, U> =
    U extends Operation.Handle<infer T, infer I>
      ? Omit<Events<C>["run"], "target" | "call" | "input" | "next"> &
          Matched<T, I> & {
            readonly target: U;
          }
      : U extends Tag.Marker<any, infer On>
        ? "operation" extends On
          ? Events<C>["run"]
          : never
        : never;

  /** A governing capsule's write event: one member per governed cell. A marker for cells adds
   * the wide write event. */
  export type WriteOf<C extends Scope.Config, U> = U extends Data.Cell<infer V> | Data.View<infer V>
    ? Omit<Events<C>["write"], "target" | "value"> & {
        readonly target: Data.Cell<V>;
        readonly value: V;
      }
    : U extends Tag.Marker<any, infer On>
      ? "data" extends On
        ? Events<C>["write"]
        : never
      : never;

  /** The six hooks (ADR 0050, 0051). `start` runs once, in `capsules` order, and its value is the
   * capsule's start value. `close` runs once at the root's close, in reverse order; skipping
   * `next` cannot skip cleanup, returns cannot replace Core's Result, and throws become teardown
   * errors (ADR 0085). `resolve`, `run`, `write`, and `session` are onion middleware: install
   * order, first is outermost. `session` wraps a session's whole life: `next()` resolves with
   * its close `Result` and never rejects (ADR 0027); it is an observation point, not a gate. */
  export type Hooks<T = unknown, C extends Scope.Config = Scope.Config, U = never> = {
    start?(event: Events<C>["start"]): T | PromiseLike<T>;
    resolve?(event: Events<C>["resolve"]): unknown;
    run?(event: [RunOf<C, U>] extends [never] ? Events<C>["run"] : RunOf<C, U>): unknown;
    write?(event: [WriteOf<C, U>] extends [never] ? Events<C>["write"] : WriteOf<C, U>): void;
    close?(event: Events<C>["close"]): Promise<Scope.Result>;
    session?(event: Events<C>["session"]): Promise<Scope.Result>;
  };

  /** A binding's own fields: the label and the hooks. Named, so a declaration of a value built
   * on a binding can name it. */
  export type Base<T = unknown> = {
    readonly [capsuleSym]: true;
    readonly label: string;
    readonly hooks: Hooks<T>;
  };

  /** What a capsule call returns and a scope installs: the label, the hooks, and the exports. */
  export type Binding<T = unknown, E = unknown> = Base<T> & Shown<E>;

  /** The exports as others read them: a cell shows as its read view (`Data.View`). */
  export type Shown<E> = {
    readonly [K in keyof E]: E[K] extends Data.Keyed<infer V, infer Q>
      ? Data.KeyedView<V, Q>
      : E[K] extends Data.Cell<infer V>
        ? Data.View<V>
        : E[K];
  };

  /** A capsule's call arguments: optional only when no key is required. */
  export type Args<C extends Scope.Config> = [Scope.Unfilled<C>] extends [never]
    ? [values?: Scope.ConfigValues<C>]
    : [values: Scope.ConfigValues<C>];

  /** What `capsule()` returns: a binding itself, and a function that fills the config. While a
   * required key is unfilled it carries a marker no `capsules` list accepts, which is what turns a
   * missing key into the compiler naming it. */
  export type Handle<C extends Scope.Config, E, T> = Binding<T, E> & {
    readonly config: C;
    (...values: [...Args<C>, place?: Place]): Binding<T, E>;
  } & ([Scope.Unfilled<C>] extends [never] ? unknown : { readonly [unfilled]: Scope.Unfilled<C> });

  /** Where an install keeps its config, cells and runs (ADR 0191): one namespace. A capsule
   * installed twice names one for each install but the default. */
  export type Place = { readonly ns?: Namespace };

  /** What `capsules` installs: a binding; an unfilled required key is refused by its marker. */
  export type Installable = Binding & { readonly [unfilled]?: never };

  /** One unit a capsule loaded, with the meta of its first load. A unit shows its label. */
  export type Loaded = { readonly unit: string; readonly role: Role; readonly explain: string };

  /** The one line for the sessions a capsule's hooks opened, unit `<label>:session`, with the
   * meta of its first `session` call. `opened` counts the sessions that opened, not the calls. */
  export type Opened = Loaded & { readonly opened: number };

  /** What a scope knows about one installed capsule. `tags` shows the capsule's fixed tags by
   * label. A `secret` tag's value shows `"[hidden]"`; a unit shows its label. No run status:
   * runs and failures are spans. */
  export type Record = {
    readonly label: string;
    readonly config: { readonly [key: string]: unknown };
    readonly tags: { readonly [label: string]: unknown };
    readonly exports: readonly string[];
    readonly loaded: readonly (Loaded | Opened)[];
    /** The keys of `govern`: what its run and write hooks see besides its exports; `["*"]`
     * for `governance: true` (ADR 0187). */
    readonly governs: readonly string[];
  };
}

const isData = (n: unknown): n is Data.Cell<unknown> =>
  (n as { [cell]?: true } | null | undefined)?.[cell] === true;

const isOperation = (n: unknown): n is Operation.Handle<unknown, unknown> =>
  (n as { [operationSym]?: true } | null | undefined)?.[operationSym] === true;

const isResource = (n: unknown): n is Resource.Handle<unknown> =>
  (n as { [resourceSym]?: true } | null | undefined)?.[resourceSym] === true;

const isTag = (n: unknown): n is Tag.Handle<unknown> =>
  (n as { [tagSym]?: true } | null | undefined)?.[tagSym] === true;

const isReader = (n: unknown): n is Data.View<unknown> =>
  isEdge(n) && (n as { kind: string }).kind === "reader";

const isEdge = (n: unknown): n is Edge<string, unknown> =>
  (n as { [edge]?: true } | null | undefined)?.[edge] === true;

const isCapsule = (n: unknown): n is Capsule.Binding =>
  (n as { [capsuleSym]?: true } | null | undefined)?.[capsuleSym] === true;

const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  !!v &&
  (typeof v === "object" || typeof v === "function") &&
  typeof (v as { then?: unknown }).then === "function";

const edgeTo = <K extends string, N>(kind: K, target: N): Edge<K, N> => ({
  [edge]: true,
  kind,
  target,
});

/** Declare a capsule (ADR 0121): a library's door. Its `config` names the tags the library
 * reads, and the command fills them by calling the capsule; its `exports` are the units (and
 * foreign values) others use, copied onto the handle and every binding; its `hooks` run on the root that installs it.
 * An export under a reserved name raises `ReservedExport`; an empty label raises `EmptyLabel`;
 * a run or write hook that can see no unit raises `GovernsNothing` (ADR 0187). */
export function capsule<
  const C extends Scope.Config = {},
  const E extends Capsule.Exports = {},
  T = void,
  const G extends Capsule.Govern = {},
  const V extends boolean = false,
>(
  def: {
    readonly label: string;
    readonly config?: C;
    /** Fixed tag bindings the capsule carries, bound on the root at install, before the
     * command's own `tags` (ADR 0121). The same shape as `createScope({ tags })`. */
    readonly tags?: Tag.Bindings;
    readonly exports?: E;
    /** The units this capsule's run and write hooks see besides its exports, as a Kubernetes
     * admission webhook lists its `rules` (ADR 0187). A config slot's op is not governed. */
    readonly govern?: G;
    /** `true` makes the run and write hooks see every op and every write (devtools, a test
     * harness), as `*` in an admission rule. Their events stay wide until `isEventFor`. */
    readonly governance?: V;
    readonly hooks?: Capsule.Hooks<T, C, [V] extends [false] ? E[keyof E] | G[keyof G] : never>;
  } & ReservedCheck<E>,
): Capsule.Handle<C, E, T> {
  return Capsules.handle(def) as Capsule.Handle<C, E, T>;
}

/** Refuses, in the type, an export under a name the handle keeps for itself. */
type ReservedCheck<E> = [Extract<keyof E, Capsule.Reserved>] extends [never]
  ? unknown
  : { readonly exports: { readonly [K in Extract<keyof E, Capsule.Reserved>]: never } };

/** Run a parser on a raw value: a function's return, or a schema's validated value. A schema's
 * issues raise `SchemaRejected { issues }`; a schema that answers with a promise raises
 * `SchemaAsync { vendor }`, since every edge parses before it runs. */
export function parse<T>(parser: Data.Parse<T>, raw: unknown): T {
  if (typeof parser === "function") return parser(raw);

  const standard = parser["~standard"];
  const result = standard.validate(raw);
  if (result instanceof Promise) raise("SchemaAsync", { vendor: standard.vendor });
  if (result.issues) raise("SchemaRejected", { issues: result.issues });

  return result.value;
}

/** Admit a raw value through a parser once; parse failures become a registry error. */
function admit<T>(label: string, parser: Data.Parse<T> | undefined, raw: unknown): T {
  if (!parser) return raw as T;
  try {
    return parse(parser, raw);
  } catch (cause) {
    raise("DataValidationFailed", { label, cause });
  }
}

/** The shared, frozen empty list every no-item read returns — one per process, immutable so no
 * caller can reach past the `readonly` type and leak an item into every other empty read. */
const NO_ITEMS: readonly never[] = Object.freeze([]);

/** The "nothing" cases of an authored list — skipped wherever a {@link Many} is read. */
function isNothing(input: Many<unknown>): input is null | undefined | false {
  return input === undefined || input === null || input === false;
}

/** The default item discriminator for {@link readMany}: an item is whatever is not a list.
 * Named because `Array.isArray` alone does not narrow a `readonly` list. */
function isNotList<T>(value: T | readonly Many<T>[]): value is T {
  return !Array.isArray(value);
}

function pushMany<T>(
  out: T[],
  input: Many<T>,
  isItem: (value: T | readonly Many<T>[]) => value is T,
): void {
  if (isNothing(input)) return;
  if (isItem(input)) {
    out.push(input);
    return;
  }
  for (const item of input) pushMany(out, item, isItem);
}

/** Read a {@link Many} into a flat list, in authored order — nothing skipped, lists opened to
 * any depth. `isItem` tells an item from a list when the items are themselves arrays (a sync
 * row is a tuple); by default an item is whatever is not an array. The seam every config list
 * is read at, in core and in a driver alike. */
export function readMany<T>(
  input: Many<T>,
  isItem: (value: T | readonly Many<T>[]) => value is T = isNotList,
): readonly T[] {
  if (isNothing(input)) return NO_ITEMS;
  const out: T[] = [];
  pushMany(out, input, isItem);
  return out.length === 0 ? NO_ITEMS : out;
}

/** Declare a keyed cell (ADR 0135, 0138): it starts empty and holds members, each under the key
 * `key` reads from it. `parse` and `eq` are for one member. */
export function data<V, K extends Data.Key>(config: {
  label?: string;
  mode: "keyed";
  key: (member: V) => K;
  parse?: Data.Parse<V>;
  eq?: (a: V, b: V) => boolean;
  tags?: Tag.Facts<"data">;
  initial?: never;
}): Data.Keyed<V, K>;

/** Declare a reactive value cell. `parse` validates the initial value once. */
export function data<T>(config: {
  label?: string;
  mode?: "single";
  initial: T;
  parse?: Data.Parse<T>;
  eq?: (a: T, b: T) => boolean;
  tags?: Tag.Facts<"data">;
}): Data.Cell<T>;

export function data(config: {
  label?: string;
  mode?: "single" | "keyed";
  key?: (member: unknown) => Data.Key;
  initial?: unknown;
  parse?: Data.Parse<unknown>;
  eq?: (a: unknown, b: unknown) => boolean;
  tags?: Tag.Facts<"data">;
}): Data.Cell<unknown> {
  const label = config.label ?? "anon";
  if (config.key === undefined) {
    const initial = admit(label, config.parse, config.initial);
    return createCell(label, config.tags, initial, config.parse, config.eq ?? Object.is, undefined);
  }

  const keyed = new KeyedSpec(label, config.key, config.parse, config.eq);
  return createCell(label, config.tags, keyed.empty, keyed.admitAll, Object.is, keyed);
}

/** The root of a layer: where an `atScope` or `atNamespace` edge places its reads and writes. */
function rootOf(layer: Layer): Layer {
  let at = layer;
  while (at.up !== undefined) at = at.up;
  return at;
}

/**
 * Declare an ambient tag. Call it to bind a value; read it via `.required`/`.optional`/`.all`.
 * With `on` it is a marker (ADR 0177): a fact for those unit kinds only, for a tool or a hook to
 * read. `on` is a type-level control and a fact for static tools: the run does not read it.
 */
export function tag<T, const K extends Tag.On = never>(config: {
  label: string;
  on: readonly K[];
  parse?: Data.Parse<T>;
}): Tag.Marker<T, K>;

export function tag<T>(config: {
  label: string;
  default: T;
  parse?: Data.Parse<T>;
  eq?: (a: T, b: T) => boolean;
  secret?: true;
}): Tag.Defaulted<T>;

export function tag<T>(config: {
  label: string;
  parse?: Data.Parse<T>;
  eq?: (a: T, b: T) => boolean;
  secret?: true;
}): Tag.Handle<T>;

export function tag<T>(config: {
  label: string;
  default?: T;
  parse?: Data.Parse<T>;
  eq?: (a: T, b: T) => boolean;
  secret?: true;
}): Tag.Handle<T> {
  const parser = config.parse;
  const label = config.label;
  const bind = (value: T): Tag.Binding<T> => ({
    tag: handle,
    value: admit(label, parser, value),
  });
  const handle = Object.assign(bind, {
    [tagSym]: true as const,
    label,
    hasDefault: "default" in config,
    def: config.default,
    parse: parser,
    secret: config.secret === true,
    eq: config.eq ?? Object.is,
  }) as Tag.Handle<T>;
  return Object.assign(handle, {
    required: edgeTo("required", handle),
    optional: edgeTo("optional", handle),
    all: edgeTo("all", handle),
    controller: edgeTo("controller", handle),
  });
}

/** Mint a namespace: a branded parallel storage bucket (ADR 0059), exactly as `data`/`tag` mint
 * configured handles. It carries no string — two namespaces differ by identity. `opts.tags` are
 * the namespace's own bindings, read when a call resolves in it. */
export function namespace(options?: {
  readonly tags?: Tag.Bindings;
  readonly observe?: false;
}): Namespace {
  return {
    [namespaceSym]: true as const,
    tags: readMany(options?.tags),
    observe: options?.observe,
  };
}

const isNamespace = (n: unknown): n is Namespace =>
  (n as { [namespaceSym]?: true } | null | undefined)?.[namespaceSym] === true;

/** An internal, defined no-namespace chain. Unlike `undefined`, it survives default parameters
 * on the resolution path, so a scope-target resource cannot regain its owner's ambient namespace. */
const NO_NAMESPACE: readonly Namespace[] = Object.freeze([]);

/** Normalize an authored `ns` to a fallback chain (one key wraps into a one-element chain) and
 * reject anything that is not a namespace — a string or a foreign object is a loud error, not a
 * silent second key space (ADR 0059: callers pass the value around; they never name one). */
function nsChainOf(ns: Ns): readonly Namespace[] {
  const chain = Array.isArray(ns) ? ns : [ns];
  if (chain.length === 0) {
    raise("InvalidDependency", { label: "ns", reason: "empty namespace chain" });
  }
  for (const key of chain) {
    if (!isNamespace(key)) raise("InvalidDependency", { label: "ns", reason: "not a namespace" });
  }
  return chain as readonly Namespace[];
}

/** Declare an operation: a function with typed input that runs on every call. */
export function operation<
  const D extends Scope.Depends = Record<string, never>,
  R = unknown,
  I = void,
>(config: {
  label: string;
  input?: Data.Parse<I>;
  depends?: D;
  /** Fixed facts about this unit (entry, effect, raises...): read by tools and hooks, stamped on its span. */
  tags?: Tag.Facts<"operation">;
  run: (deps: Scope.SlotValues<D>, ctx: Operation.Ctx<I>) => R & Scope.AsyncBody<D>;
}): Operation.Handle<R, I> {
  const base = {
    [operationSym]: true,
    label: config.label,
    tags: readMany(config.tags),
    input: config.input,
    depends: config.depends ?? {},
    run: config.run as Operation.Handle<R, I>["run"],
    capsule: undefined,
    passed: undefined,
  } as Operation.Handle<R, I> &
    Exported & {
      controller: Operation.Handle<R, I>["controller"];
      borrows: number;
    };

  const controller = edgeTo("controller", base);
  const borrows = seesResource(base.depends);
  base.controller = controller;
  base.borrows = borrows;

  return base;
}

type BorrowFlag = { readonly borrows?: number };

/** Declare a keyed resource (ADR 0157): with a `config`, a resource is keyed by its config
 * values, as a keyed cell's part is. Call it with the values to read it. It builds again when a
 * source in its `depends` changes: a cell, a keyed read, or another keyed resource. Its `depends`
 * may follow a config value. */
export function resource<
  const C extends Scope.Config,
  const D extends Scope.Depends = {},
  T = unknown,
>(config: {
  label: string;
  config: C;
  depends?: D | ((config: Capsule.ConfigOf<C>) => D);
  factory: (deps: Scope.SlotValues<D>, ctx: Resource.KeyedCtx<C>) => T;
}): Resource.Keyed<C, T>;

/** Declare a reusable resource: built once per owner, cleaned up when its owner closes. */
export function resource<
  const D extends Scope.Depends = Record<string, never>,
  T = unknown,
>(config: {
  label: string;
  target?: "scope" | "namespace" | "session";
  depends?: D;
  tags?: Tag.Facts<"resource">;
  factory: (deps: Scope.SlotValues<D>, ctx: Resource.Ctx) => T & Scope.AsyncBody<D>;
}): Resource.Handle<T>;

export function resource(config: {
  label: string;
  config?: Scope.Config;
  target?: "scope" | "namespace" | "session";
  depends?: unknown;
  tags?: Tag.Facts<"resource">;
  factory: (deps: never, ctx: never) => unknown;
}): unknown {
  if (config.config !== undefined) {
    const unit: object = Object.assign(
      (values = NO_VALUES) => ({
        [edge]: true,
        kind: "built",
        [builtRtSym]: builtReader,
        unit,
        values,
      }),
      { [edge]: true, kind: "built", [builtRtSym]: builtReader, values: NO_VALUES, def: config },
    );
    return Object.assign(unit, { unit });
  }
  const depends = (config.depends ?? {}) as Scope.Depends;
  /** A slot can hold any unit, so also a resource that can hook (ADR 0151). */
  const slots = seesResource(depends) === 2;
  const mayHook =
    config.factory.length >= 2 ||
    slots ||
    Object.values(depends).some((dep) => isResource(dep) && (dep as HookFlag).mayHook !== false);
  return {
    [resourceSym]: true,
    [resRtSym]: RESOURCE_RT,
    mayHook: mayHook,
    label: config.label,
    tags: readMany(config.tags),
    target: config.target ?? "scope",
    depends,
    factory: config.factory as Resource.Handle<unknown>["factory"],
    capsule: undefined,
    passed: undefined,
    slots,
  } as Resource.Handle<unknown> & Exported;
}

/** A resource whose `depends` name a slot (ADR 0151): its build swaps each slot for the unit it holds. */
type SlotFlag = { readonly slots?: boolean };

type HookFlag = { readonly mayHook?: boolean };

type Entry = { value: unknown };
/** A releasable node: a data cell or a resource. Release cascades from a node to its dependents. */
type Node = Data.Cell<unknown> | Resource.Handle<unknown>;
/** One default-bucket subscription: a wrapper so the same listener subscribed twice keeps two
 * identities. The single per-layer compare lives on the node record (`prev`). */
type Listener = { fn: (next: unknown, prev: unknown) => void };

/** One namespaced subscription. Its complete chain and comparison value belong to this watcher:
 * chains with the same head can resolve differently through their later fallbacks. */
type NsWatcher = Listener & {
  ns: readonly Namespace[];
  prev: unknown;
};

type NsWatchers = {
  all: Set<NsWatcher>;
  keys: Map<Namespace, Set<NsWatcher>>;
};

/** The exact data entry a named resource read. */
type NsDataDependency = { source: NodeState; entry: Entry };

type ResourceState = NodeState | NsResourceState;

type ResourceInstance = {
  layer: Layer;
  target: Resource.Handle<unknown>;
  /** The same entries as the layer's list, so a fix to one is a fix to both. */
  hooks: DeferEntry[];
  needs: Set<ResourceInstance> | undefined;
  /** Runs that borrow this instance now (ADR 0026 Q2). */
  borrows: number;
  /** Made only when a release must wait for the borrows to end. */
  idle: Quiet | undefined;
  users: number;
  busy: boolean;
  end: Scope.End | undefined;
  /** The first hooks, from failed builds, already end `failed` ({@link keepFailedEnds}). */
  failedHooks: number;
  /** The hooks that still have to end: -1 until the first one starts, 0 once one drain has all. */
  left: number;
  /** Made only when the instance ends while something holds it. */
  finish: Quiet | undefined;
  /** A close or a release still has to reach its hooks. It ends in that turn, or, when something
   * holds it then, with its last holder. */
  waits: boolean;
};

/** A hook tagged with its exact instance (undefined for onClose), kept in registration order. */
type DeferEntry = {
  fn: (end: Scope.End) => void | PromiseLike<void>;
  owned: ResourceInstance | undefined;
};

/** All per-node state for one layer, colocated in a single record so a scope allocates ONE Map
 * (`Layer.nodes`) instead of a dozen parallel ones — one `Map.get(node)` fetches everything.
 * A CLASS (not `{}` grown field-by-field) so every record shares one V8 hidden class: compact
 * allocation and monomorphic field access on the hot paths. */
class NodeState {
  /** This layer's own data-cell shadow (copy-on-write). */
  cell: Entry | undefined;
  /** Memoized nearest cell up the chain, always valid once computed (a missing cell resolves to an
   * entry holding the cell's initial value); undefined means not computed yet. */
  eff: Entry | undefined;
  /** Built resource instance — the delivered VALUE, for sync and async builds alike (ADR 0044). */
  built: Entry | undefined;
  /** The settled build promise of an async resource: the imperative verbs (`resolve`/`get`) hand
   * it back with a stable identity; a dependency slot gets the value instead. */
  ready: Promise<unknown> | undefined;
  /** A rejected async build, sticky until release: a slot throws its error, `resolve` returns
   * the same rejected promise. */
  failed: { error: unknown; ready: Promise<unknown> } | undefined = undefined;
  build: Promise<unknown> | undefined;
  /** Resource generation (bumped on invalidation to supersede a late build). */
  gen = 0;
  /** Build currently in progress (circular-resource guard). */
  busy = false;
  /** The live build; its `pending` are the op promises a release waits on. */
  owned: ResourceInstance | undefined;
  /** Resources that depend on this node (for cascade release/close): the one dependent itself,
   * and a Set only once a second one arrives (most nodes have one). */
  users: Set<Resource.Handle<unknown>> | Resource.Handle<unknown> | undefined;
  /** Memoized controller: the public `controller` path always passes an undefined observation
   * span, so a controller for (layer, node) is stable — reuse it instead of reallocating closures. */
  controller: unknown;
  /** Watchers of this cell registered at this layer (a write visits only the changed cell's). */
  watch: Set<Watcher> | undefined;
  /** Value the watchers at this layer were last called with; refreshed at registration so a new
   * watcher never inherits a stale comparison. */
  prev: unknown;
  /** Named resource buckets at this layer. Scope-target resources never use this map. */
  named: Map<Namespace, NsResourceState> | undefined;
  /** Named cell buckets at this layer, keyed by namespace (ADR 0059): one `(layer, ns, unit)`
   * bucket per write. Absent until the first namespaced write at this layer. */
  cells: Map<Namespace, Entry> | undefined;
  /** Named resource states keyed by the exact data entry they read. */
  readers: Map<Entry, Set<NsResourceState>> | undefined;
  /** Namespaced watchers at this layer. Each owns its full chain and last observed value because
   * two chains with the same write head can resolve through different fallback buckets. `keys`
   * selects only chains containing a changed named bucket; `all` serves default and child flushes. */
  nsWatch: NsWatchers | undefined;
}

/** Keep the first-write branch here: splitting it made V8 partly inline repeated warm reads. */
function nodeState(layer: Layer, key: object): NodeState {
  let state = layer.nodes.get(key);
  if (state === undefined) {
    materialize(layer);
    state = new NodeState();
    if (layer.nodes === NO_NODES) layer.nodes = new Map();
    layer.nodes.set(key, state);
  }
  return state;
}

/** Depth of factory/op execution in progress across all scopes. Non-zero means a user body is running
 * its synchronous prefix — work it starts may not be tracked in `pending` yet — so a close called now
 * must take the full (deferred) path, never the idle fast path. */
let buildDepth = 0;

/** Materialize this layer's AbortController on first `ctx.signal` read (kept in sync with the cheap
 * `aborted` flag). Most scopes never hand out a signal, so most never allocate one. */
function signalOf(layer: Layer): AbortSignal {
  materialize(layer);
  let ac = layer.abort;
  if (!ac) {
    ac = new AbortController();
    /** A session that ended in place is aborted with no reason minted yet: mint it here. */
    if (layer.aborted) ac.abort((layer.reason ??= new CancelReason()));
    layer.abort = ac;
  }
  return ac.signal;
}

/** The capsule chains a root chose (ADR 0050, 0051): each is the filtered list of capsules
 * that declare that hook, or undefined when none does. One record per root, shared by every layer
 * under it, so a session reads its route from its parent instead of walking to the root. */
type ExtRoutes = {
  [K in keyof Capsule.Hooks]: Capsule.Binding[] | undefined;
} & {
  /** Each capsule's record on this root, so a hook reads its name and config with no walk to the
   * root. */
  recs: Map<object, ExtRec> | undefined;
  /** Per op or cell: the run or write hooks that govern it (ADR 0187), found on its first run or
   * write on this root and kept; `null` when none does. */
  governed: Map<object, Capsule.Binding[] | null> | undefined;
  /** Set when an install named a namespace, so hooks are routed by it (ADR 0191): the bindings
   * of each such namespace on this root. */
  placed?: Map<Namespace, readonly Tag.Binding<unknown>[]>;
  /** The lines of `scope.capsules`, in `capsules` order. */
  lines?: readonly Capsule.Record[];
  /** Capsule runtime vtable, present only when capsules are installed. */
  capRt?: CapsuleRuntime;
};

const capsuleRtSym = Symbol("capRt");
const resRtSym = Symbol("resRt");
const builtRtSym = Symbol("builtRt");
type ResourceRuntime = {
  ctrl: typeof resourceController;
  resolve: typeof resolveResource;
  slot: typeof resourceSlot;
  rel: typeof collectReleasedInstances;
};
const RESOURCE_RT: ResourceRuntime = {
  ctrl: resourceController,
  resolve: resolveResource,
  slot: resourceSlot,
  rel: collectReleasedInstances,
};
const NO_LINES: readonly Capsule.Record[] = /* @__PURE__ */ Object.freeze([]);
const viewCells = new WeakMap<object, Data.Cell<unknown>>();
const viewReaders = new WeakMap<object, Data.Reader<unknown>>();
function viewCellOf(view: object): Data.Cell<unknown> {
  return viewCells.get(view)!;
}
function viewReader<T>(control: Scope.DataController<T>): Data.Reader<T> {
  let reader = viewReaders.get(control) as Data.Reader<T> | undefined;
  if (reader === undefined) {
    reader = { get: () => control.get(), watch: (listener) => control.watch(listener) };
    viewReaders.set(control, reader as Data.Reader<unknown>);
  }
  return reader;
}
function depUnitOf(dep: Scope.Dependency | undefined, label: string, key: string): object {
  if (dep === undefined) {
    raise("InvalidDependency", {
      label,
      reason: `depends.${key} names no unit (a capsule export has no controller)`,
    });
  }
  if (isReader(dep) || !isEdge(dep)) return dep;
  return ((dep as { readonly target?: object }).target ?? dep) as object;
}
function needCapsule(routes: ExtRoutes, unit: object): void {
  const owner = (unit as Exported).capsule;
  if (owner === undefined || routes.recs?.has(owner)) return;
  raise("CapsuleMissing", { unit: (unit as { label: string }).label, capsule: owner.label });
}
function checkUnitFirst<U extends object & { readonly depends?: Scope.Depends }>(
  layer: Layer,
  unit: U,
): U {
  const routes = layer.exts;
  needCapsule(routes, unit);
  const depends = unit.depends;
  if (depends !== undefined) {
    for (const key of Object.keys(depends)) {
      needCapsule(
        routes,
        depUnitOf(depends[key], (unit as unknown as { label: string }).label, key),
      );
    }
  }
  (unit as Exported).passed = routes;
  return unit;
}
function checkUnit<U extends object & { readonly depends?: Scope.Depends }>(
  layer: Layer,
  unit: U,
): U {
  return (unit as Exported).passed === layer.exts ? unit : checkUnitFirst(layer, unit);
}
const inlinePassed = new WeakMap<Scope.Depends, ExtRoutes>();
let lastInlineDeps: Scope.Depends | undefined;
let lastInlineRoutes: ExtRoutes | undefined;
function checkInline(layer: Layer, depends: Scope.Depends | undefined): ExtRoutes {
  const routes = layer.exts;
  if (depends === undefined) return routes;
  if (depends === lastInlineDeps && routes === lastInlineRoutes) return routes;
  if (inlinePassed.get(depends) !== routes) {
    for (const key of Object.keys(depends)) {
      needCapsule(routes, depUnitOf(depends[key], "inline", key));
    }
    inlinePassed.set(depends, routes);
  }
  lastInlineDeps = depends;
  lastInlineRoutes = routes;
  return routes;
}

type CapsuleRuntime = {
  install(
    options: Scope.RootOptions | undefined,
    exts: readonly Capsule.Binding[],
    signal: AbortSignal | undefined,
    startTimeout: number,
    capsules: Scope.RootOptions["capsules"],
    makeRoot: (opts: Scope.RootOptions | undefined) => { layer: Layer; plain: ScopeHandle },
  ): Scope.Handle | Scope.Starting;
  hooksFor(
    routes: ExtRoutes,
    kind: "run" | "write",
    seen: object,
  ): readonly Capsule.Binding[] | null;
  runHookCall: typeof runHookCall;
  runWriteHooks: typeof runWriteHooks;
  runSessionWrapped: typeof runSessionWrapped;
  wrapSession: typeof wrapSession;
  markSpan(span: SpanImpl, unit: object | undefined, up: SpanImpl | undefined): void;
  noteRun(run: RunState, span: SpanImpl): void;
};

/** A layer's node store, child set, owned-work set, defer list, and teardown errors start as these
 * shared empty ones, so an idle layer allocates none (performance rule 4). Never written: the first
 * write gives the layer its own ({@link nodeState}, {@link makeLayer}, {@link addWork},
 * {@link addDefer}, {@link addError}); every reader reads them as usual. */
const NO_NODES = new Map<object, NodeState>();
/** Children and pending work share an empty set; each write gate gives its owner a new set. */
const NO_CHILDREN = new Set<never>();
/** Cleanup and error lists share an empty array; each write gate gives its owner a new array. */
const NO_DEFERS: DeferEntry[] = [];

/** One layer of the scope chain. A lazy frame is always a child, so promotion has a parent. */
type Layer = {
  /** Set once a watcher registers on this layer or below; a write skips subtrees without it. */
  watched: boolean;
  children: Set<Layer>;
  /** Single node-keyed store: cells, effective-cache, resources, builds, generations, build-flag,
   * borrows, dependents, and cached controllers all live in one {@link NodeState} per node. */
  nodes: Map<object, NodeState>;
  /** Named states linked to an ancestor's bucket, detached when this layer closes. */
  links?: Set<NsResourceState>;
  /** Lazily allocated: empty unless the scope was seeded with presets/tags. */
  presets: Map<unknown, unknown> | undefined;
  tags: LayerTags | undefined;
  /** Owned work in flight, as a count: Go's `sync.WaitGroup`. {@link addWork} and {@link endWork}
   * are its only writers. */
  pending: number;
  /** Made by the first waiter ({@link joinPending}); woken when `pending` gets back to zero. */
  quiet: Quiet | undefined;
  hooks: DeferEntry[];
  /** Live dependency holds owned by resource instances on this layer. */
  holds: number;
  /** Cancel state, decoupled from the signal so a forced close needn't dispatch abort events when no
   * factory ever asked for `ctx.signal`. `abort` (the real AbortController) is materialized lazily by
   * {@link signalOf} on first `ctx.signal` read, and kept in sync with `aborted`/`reason`. */
  aborted: boolean;
  reason: unknown;
  abort: AbortController | undefined;
  cancelled: boolean;
  swept: boolean;
  bodyEnd: Promise<Scope.Outcome> | undefined;
  /** The body end, once its reaction ran: a close that finds it skips the async drain. */
  bodyDone: Scope.Outcome | undefined;
  failed: { cause: unknown } | undefined;
  /** Panics stuck to this layer before any recorded `failed`, in failure order; a `settle` that
   * receives one takes it back (ADR 0067). Absent until the first panic. A subflow under a run hook
   * sticks its panic twice (the hook's promise and the run's own); `recover` drops every copy. */
  panics?: unknown[];
  childError: { cause: unknown } | undefined;
  /** A tagged subflow reports its failed child session through its returned promise. In the
   * literal, so every layer shares one shape: a later add would give sessions a second map. */
  caller: RunState | undefined;
  /** Where a write lands: the caller's layer for a session that only a call's signal opened
   * (ADR 0182), so the session owns the work but not the data. Undefined = this layer. */
  cells: Layer | undefined;
  /** Drops the listener on the signal of the call that opened this session (ADR 0090). */
  leave: (() => void) | undefined;
  errors: unknown[];
  closed: boolean;
  /** Created only by the first closing read. A close aborts those of its whole subtree. */
  closeAbort?: AbortController;
  closing: Promise<Scope.Result> | undefined;
  /** The last node a handle's `controller` read on this layer, and its controller: a repeat read
   * skips the node lookup while the layer is open. Every close path clears this memo so it
   * retains no built value after close (ADR 0069). */
  lastTarget: object | undefined;
  lastController: unknown;
  obs: Obs;
  trace: Observe.Trace | undefined;
  /** The innermost session's id (`session.id`), given at open while a tap is on. A tagged frame
   * shares its parent's; the root has none. */
  sessionId: number | undefined;
  clock: Clock.Handle;
  random: Random.Handle;
  ctx: Resource.Ctx | undefined;
  /** The ambient namespace chain of this layer (ADR 0059): set from the scope/session options,
   * inherited by child sessions, overridden per call through a view layer. Undefined = default. */
  ns: readonly Namespace[] | undefined;
  /** The root's capsule routes, inherited by every layer under it ({@link ExtRoutes}). */
  exts: ExtRoutes;
} & ({ lazy?: false; up: Layer | undefined } | { lazy: true; up: Layer });

/** One installed capsule on its root: its start value, its config as hooks read it, its line of
 * `scope.capsules`, and the units that line already names. */
type ExtRec = {
  settled: boolean;
  value: unknown;
  config: Readonly<Record<string, unknown>>;
  line: {
    label: string;
    config: Readonly<Record<string, unknown>>;
    tags: Readonly<Record<string, unknown>>;
    exports: readonly string[];
    loaded: (Capsule.Loaded | OpenedLine)[];
    governs: readonly string[];
  };
  seen: Set<object>;
  opens: OpenedLine | undefined;
};

/** A record's session line; only {@link HookCtx.session} counts it up. */
type OpenedLine = Capsule.Loaded & { opened: number };

/** A session under the root's `session` hooks (ADR 0051, 0069), off the Layer record: registered
 * when the session is made, so `closeLayer` finds it with the one lookup it already made for the
 * `next()` settler. `settle` is a wrapped bare session's `next()` resolver: `closeLayer` settles it
 * when the layer's close resolves, so a session felled by its parent's cascade settles its hooks
 * like an explicit close; it is cleared at settle. `state` holds the data for the hooks: 0 (open)
 * until the close finishes, 1 (held) while its data waits for the hooks to return (data cell and tag
 * reads still work), 2 (done) once they returned. `moved` says the held store went into a `Result`
 * (`withData`). A never-closed layer's entry dies with the layer. */
type SessionHooks = {
  settle: ((ended: Scope.Result) => void) | undefined;
  state: 0 | 1 | 2;
  moved: boolean;
};

const SESSION_HOOKS = new WeakMap<Layer, SessionHooks>();

/** Settle a wrapped bare session's `next()` with its close `Result`: attach once (the settler is
 * cleared), so repeat closes cost one lookup. `closeLayer` never rejects (ADR 0027) and a stored
 * resolver cannot throw, so the tap needs no rejection guard. */
function tapSessionHooks(
  hooks: SessionHooks | undefined,
  closing: Promise<Scope.Result>,
): Promise<Scope.Result> {
  if (!hooks?.settle) return closing;
  const settle = hooks.settle;

  hooks.settle = undefined;
  ignoreRejection(closing.then(settle));

  return closing;
}

/** Late use of a sealed scope fails loudly. */
function scopeClosed(): never {
  raise("Disposed", { reason: "scope is closed" });
}

function ensureOpen(layer: Layer): void {
  if (layer.closed && !hookCanRead(layer)) scopeClosed();
}

/** A session's handle dies when its body ends (ADR 0071 d1). A graceful close keeps `closed` false
 * while it drains owned work (ADR 0028), and that work's own controllers still pass
 * {@link ensureOpen}; so only the handle reads the body end. */
function ensureLive(layer: Layer): void {
  if ((layer.closed || layer.bodyDone) && !hookCanRead(layer)) {
    scopeClosed();
  }
}

/** A root refuses outside calls before its close hooks run. Running work keeps its helpers
 * until the drain ends, as with Go http.Server.Shutdown (ADR 0028, 0104). */
function ensureAccepting(layer: Layer): void {
  if (
    (layer.closed || layer.closing || (layer.swept && layer.up === undefined)) &&
    !hookCanRead(layer)
  ) {
    scopeClosed();
  }
}

/** Only call entry uses the body's or caller's live ownership. Release still uses
 * ensureAccepting without this access, so it cannot tear down helpers during a drain. */
function ensureRunning(layer: Layer, caller?: RunState): void {
  const live = caller === RECOVERED ? OperationControl.settling === layer : caller?.live;
  if (!layer.closed && (live || (layer.bodyEnd !== undefined && layer.bodyDone === undefined))) {
    return;
  }
  ensureAccepting(layer);
}

/** The nearest cell up the chain. The lookup is memoized where it pays: on a record this layer
 * already has, or on this layer when the cell sits two or more layers up (a deep chain stays
 * O(1) after its first read). A layer with no record whose nearest cell is at its parent reads
 * through: one map miss instead of a 17-field record it would drop at close (a tagged call's
 * child, a short session). A cell nobody wrote resolves to one entry holding the initial value,
 * memoized on the top layer, so every layer under it reads the same entry. An ancestor's memo is
 * as good as its cell: a new shadow clears the memo on its layer and below (invalidateEff). */
function effectiveEntry(
  layer: Layer,
  target: Data.Cell<unknown>,
  chain: readonly Namespace[] | undefined = layer.ns,
): Entry {
  if (chain !== undefined) return effectiveEntryNs(layer, target, chain);
  const self = layer.nodes.get(target);
  if (self !== undefined) {
    const cached = self.eff;
    if (cached !== undefined) return cached;
    if (self.cell) return (self.eff = self.cell);
  }
  return walkEntry(layer, self, target);
}

/** A namespaced cell read through the one selector; never touches the default `eff` cache. With no
 * chain it walks only the cells, which is how a closed layer reads (see {@link dataController}). */
function effectiveEntryNs(
  layer: Layer,
  target: Data.Cell<unknown>,
  chain: readonly Namespace[] | undefined,
): Entry {
  return (
    selectBucket(
      layer,
      chain ?? [],
      (cur, key) => cur.nodes.get(target)?.cells?.get(key),
      (cur) => cur.nodes.get(target)?.cell,
    ) ?? { value: target.initial }
  );
}

function readCell(
  layer: Layer,
  target: Data.Cell<unknown>,
  chain: readonly Namespace[] | undefined = layer.ns,
): unknown {
  return effectiveEntry(layer, target, chain).value;
}

/** Creating a nearer shadow changes the effective cell for this layer and its descendants. */
function invalidateEff(layer: Layer, target: Data.Cell<unknown>): void {
  const s = layer.nodes.get(target);
  if (s) s.eff = undefined;
  for (const child of layer.children) invalidateEff(child, target);
}

function ownCell(
  layer: Layer,
  target: Data.Cell<unknown>,
  chain: readonly Namespace[] | undefined,
): Entry {
  const s = nodeState(layer, target);
  if (!s.cell) {
    s.cell = { value: readCell(layer, target, chain) };
    invalidateEff(layer, target);
  }
  return s.cell;
}

/** Fire the changed cell's watchers on this layer, then on descendants that inherit it (a child that
 * shadows the cell, and everything under it, still sees its own value). One equality check against
 * the layer's last notified value, then every watcher runs in registration order. */
function flushCell(layer: Layer, target: Data.Cell<unknown>, rec = layer.nodes.get(target)): void {
  /** Watchers can close a child and add another one during this round. */
  const children = layer.children.size ? [...layer.children] : NO_CHILDREN;
  flushOne(layer, target, rec);

  for (const child of children) {
    if (!child.watched || !layer.children.has(child)) continue;
    const own = child.nodes.get(target);
    if (!own?.cell) flushCell(child, target, own);
  }
}

/** Compare once against this layer's last notified value, then run every watcher in order,
 * handing each the value before the write beside the next one. The previous value travels
 * positionally — no pair allocated per notification — and costs a one-argument listener
 * nothing: an extra argument passed is an extra argument ignored. */
function flushOne(layer: Layer, target: Data.Cell<unknown>, rec: NodeState | undefined): void {
  if (!rec) return;
  const ws = rec.watch;
  if (ws?.size) {
    const next = readCell(layer, target);
    const prev = rec.prev;
    if (!(target as Data.Cell<unknown> & TellEqField).tellEq(prev, next) && ws.size) {
      rec.prev = next;
      try {
        notify(ws, next, prev);
      } catch (error) {
        watcherThrew(error);
      }
    }
  }

  if (rec.nsWatch) notifyNs(pendingNsWatchers(layer, target, rec.nsWatch.all));
}

function writeCell(
  layer: Layer,
  target: Data.Cell<unknown>,
  next: unknown,
  chain: readonly Namespace[] | undefined = layer.ns,
): void {
  ensureOpen(layer);
  /** A forced close aborts the layers under it at once, and closes each one later. */
  if (layer.aborted) scopeClosed();
  const at = landing(layer);
  const value = admit(target.label, target.parse, next);
  const current = readCell(at, target, chain);
  if (target.eq(current, value)) return;

  const key = chain?.[0];
  if (computing !== undefined) inRead(computing, target);

  if (key) ownNsCell(at, target, key, current).value = value;
  else ownCell(at, target, chain).value = value;
  tellWrite(at, target, key);
}

type PendingWatch = { watcher: NsWatcher; next: unknown; prev: unknown };

function notifyNs(pending: PendingWatch[] | undefined): void {
  if (!pending) return;
  try {
    for (const p of pending) p.watcher.fn(p.next, p.prev);
  } catch (error) {
    watcherThrew(error);
  }
}

/** Snapshot the changed watchers BEFORE any callback fires: read and record each watcher's new value
 * so a callback that writes this cell cannot change what a later watcher in this round observes. */
function pendingNsWatchers(
  layer: Layer,
  target: Data.Cell<unknown>,
  watch: Set<NsWatcher>,
  pending?: PendingWatch[],
): PendingWatch[] | undefined {
  for (const watcher of watch) {
    const next = readCell(layer, target, watcher.ns);
    const prev = watcher.prev;
    if ((target as Data.Cell<unknown> & TellEqField).tellEq(prev, next)) continue;
    watcher.prev = next;
    (pending ??= []).push({ watcher, next, prev });
  }
  return pending;
}

/** A layer's own tags: one flat list in authored order (a tagged call brings one or two, and a
 * scan beats a map). Writers go through {@link seedTags}. */
type LayerTags = readonly Tag.Binding<unknown>[];

/** The binding of `target` nearest the top of a layer's own tags. */
function topTag(
  cur: Layer,
  target: Tag.Handle<unknown>,
): { present: true; value: unknown } | undefined {
  const tags = cur.tags;
  return tags === undefined ? undefined : findBinding(tags, target);
}

function tagFind(
  layer: Layer,
  target: Tag.Handle<unknown>,
  chain: readonly Namespace[] | undefined = layer.ns,
): Tag.Presence<unknown> {
  const hit = selectBucket(
    layer,
    chain ?? NO_NAMESPACE,
    (cur, key) =>
      !cur.up ? findBinding(cur.exts.placed?.get(key) ?? key.tags, target) : undefined,
    (cur) => topTag(cur, target),
  );
  return hit ?? (target.hasDefault ? { present: true, value: target.def } : { present: false });
}

/** The binding of `target` nearest the end of `bindings`: a layer's own tags or a namespace's. */
function findBinding(
  bindings: readonly Tag.Binding<unknown>[],
  target: Tag.Handle<unknown>,
): { present: true; value: unknown } | undefined {
  for (let i = bindings.length - 1; i >= 0; i--) {
    const binding = bindings[i];
    if (binding.tag === target) return { present: true, value: binding.value };
  }
  return undefined;
}

function tagAll(
  layer: Layer,
  target: Tag.Handle<unknown>,
  chain: readonly Namespace[] | undefined = layer.ns,
): unknown[] {
  const out: unknown[] = [];
  for (let cur: Layer | undefined = layer; cur; cur = cur.up) {
    if (chain && !cur.up) appendNsTags(out, cur, chain, target);
    appendLayerTags(out, cur, target);
  }
  return out;
}

function tagRequired(
  layer: Layer,
  target: Tag.Handle<unknown>,
  chain: readonly Namespace[] | undefined = layer.ns,
): unknown {
  const found = tagFind(layer, target, chain);
  if (!found.present) raise("MissingTag", { label: target.label });
  return found.value;
}

function presetFor(layer: Layer, node: unknown): unknown {
  for (let cur: Layer | undefined = layer; cur; cur = cur.up) {
    const p = cur.presets;
    if (p?.has(node)) return p.get(node);
  }
  return undefined;
}

function addWatcher(
  layer: Layer,
  target: Data.Cell<unknown>,
  record: NodeState,
  fn: (next: unknown, prev: unknown) => void,
): () => void {
  ensureOpen(layer);
  let rec: NodeState | undefined = record;
  if (!rec.watch?.size) rec.prev = readCell(layer, target);
  else {
    const late = watchLate(layer, target, rec, fn);
    if (late) return late;
  }

  markWatched(layer);
  let w: Watcher | undefined = { fn, id: ++lastWatcher };
  (rec.watch ??= new Set()).add(w);
  return () => {
    if (rec && w && rec.watch?.delete(w) && rec.watch.size === 0) rec.prev = undefined;
    rec = w = undefined;
  };
}

/** Mark the layer and its ancestors watched. The walk stops at the first marked layer, since its
 * ancestors are marked already. The flag never clears: a layer whose watchers left keeps the
 * walk. */
function markWatched(layer: Layer): void {
  for (let cur: Layer | undefined = layer; cur && !cur.watched; cur = cur.up) cur.watched = true;
}

function writeWithHooks<T>(
  layer: Layer,
  target: Data.Cell<T>,
  value: T,
  chain: readonly Namespace[] | undefined = layer.ns,
): void {
  if (layer.exts.write === undefined) return writeCell(layer, target, value, chain);
  layer.exts.capRt!.runWriteHooks(layer, target, value, chain);
}

/** One controller body keeps lazy reads and explicit namespace chains on the same write and
 * watch path. Only a default-chain controller on a full layer retains the effective-cell memo.
 * The memo and lazy cuts change lookup and allocation cost only, not the value read. */
function dataController<T>(
  layer: Layer,
  target: Data.Cell<T>,
  chain: readonly Namespace[] | undefined = layer.ns,
): Scope.DataController<T> {
  const rec = chain === undefined && !layer.lazy ? nodeState(layer, target) : undefined;
  const get = (): T => {
    // A closed layer has left its parent's child list, so no write clears its memo:
    // read the cells (ADR 0069).
    if (layer.closed) return effectiveEntryNs(layer, target, chain).value as T;
    const entry = rec?.eff;
    if (entry === undefined) return readCell(layer, target, chain) as T;
    return entry.value as T;
  };
  const control = {
    get,
    set: (value: T) => writeWithHooks(layer, target, value, chain),
    update: (fn: (previous: T) => T) => {
      ensureOpen(layer);
      writeWithHooks(layer, target, fn(get()), chain);
    },
    watch: (listener: (next: T, prev: T) => void) =>
      chain === undefined
        ? addWatcher(layer, target, rec ?? nodeState(layer, target), listener as Watcher["fn"])
        : addWatcherNs(layer, target, chain, listener as Watcher["fn"]),
  };
  const keyed = (target as Partial<KeyedField>).keyed;
  return keyed === undefined
    ? control
    : (keyed.control(control, layer, target, chain?.[0]) as Scope.DataController<T>);
}

/** The first watcher of a cell sets the shared `prev` to the value at its join. A later one can
 * join in a batch or in a watcher, before the others heard of a write: it keeps a `prev` of its
 * own, as a namespaced watcher does. Apart from `addWatcher`, so V8 still inlines that one. */
function watchLate(
  layer: Layer,
  target: Data.Cell<unknown>,
  rec: NodeState,
  fn: (next: unknown, prev: unknown) => void,
): (() => void) | undefined {
  if (!Object.is(rec.prev, readCell(layer, target))) {
    return addWatcherNs(layer, target, NO_NAMESPACE, fn);
  }
}

function addWatcherNs(
  layer: Layer,
  target: Data.Cell<unknown>,
  chain: readonly Namespace[],
  fn: (next: unknown, prev: unknown) => void,
): () => void {
  ensureOpen(layer);
  const rec = nodeState(layer, target);
  const watcher: NsWatcher = { fn, ns: chain, prev: readCell(layer, target, chain) };
  const nsWatch = (rec.nsWatch ??= { all: new Set(), keys: new Map() });
  markWatched(layer);
  nsWatch.all.add(watcher);

  const keys = nsWatch.keys;
  for (const key of chain) {
    let watch = keys.get(key);
    if (!watch) {
      watch = new Set();
      keys.set(key, watch);
    }
    watch.add(watcher);
  }

  return () => {
    /** An earlier watcher can stop this one while its telling already waits in the list. */
    watcher.fn = noop;
    nsWatch.all.delete(watcher);
    for (const key of chain) {
      const watch = keys.get(key);
      watch?.delete(watcher);
      if (watch?.size === 0) keys.delete(key);
    }
  };
}

function resolveControllerEdge(
  layer: Layer,
  target: unknown,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
): unknown {
  if (isData(target)) {
    if (chain !== layer.ns || layer.lazy) return dataController(layer, target, chain);
    const rec = nodeState(layer, target);
    return (rec.controller ??= dataController(layer, target, chain));
  }
  if (isOperation(target)) return operationController(layer, target, up, chain, caller);
  raise("InvalidDependency", { label: "edge", reason: "unknown controller target" });
}

/** A read edge's value: the cell's get and watch, never a write (a capsule's read view). */
function readerOf<T>(
  layer: Layer,
  target: Data.Cell<T>,
  chain: readonly Namespace[] | undefined,
): Data.Reader<T> {
  return viewReader(
    resolveControllerEdge(layer, target, undefined, chain) as Scope.DataController<T>,
  );
}

function resolveEdge(
  layer: Layer,
  dep: Edge<string, unknown>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
): unknown {
  if (dep.kind === "controller") return resolvePlaced(layer, dep, up, chain, caller);
  if (dep.kind === "reader") {
    return readerOf(layer, viewCellOf(checkUnit(layer, dep)), chain);
  }
  if (dep.kind === "built") {
    return (dep as unknown as { [builtRtSym]: typeof builtReader })[builtRtSym](
      layer,
      chain,
      dep as unknown as Data.Built<unknown>,
      (slot) =>
        isData(slot)
          ? resolveControllerEdge(layer, slot, up, chain)
          : resolveDep(layer, slot, up, chain),
    );
  }
  if (dep.kind === "read") {
    const read = dep as unknown as Data.Read<unknown>;
    const control = resolveControllerEdge(layer, read.cell, up, chain);
    return KeyedControl.readerOf(control as Scope.KeyedController<unknown, Data.Key>, read);
  }

  return tagSlot(layer, dep, up, chain, caller);
}

/** A bare tag reads as its `.required` edge: the same tag read and slot (ADR 0151). */
function resolveDep(
  layer: Layer,
  dep: Scope.Dependency,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
): unknown {
  const unit = isTag(dep) ? dep.required : dep;
  if (isEdge(unit)) return resolveEdge(layer, unit, up, chain, caller);
  if (isData(unit)) return readCell(layer, unit, chain);
  if (isOperation(unit)) return operationController(layer, unit, up, chain, caller);
  if (isResource(unit))
    return (unit as unknown as { [resRtSym]: ResourceRuntime })[resRtSym].slot(
      layer,
      unit,
      up,
      chain,
    );
  if (isCapsule(unit)) return resolveCapsule(layer, unit);

  raise("InvalidDependency", { label: "unknown", reason: "unknown dependency" });
}

const noop = (() => {
  const fn = (() => undefined) as (() => undefined) & Observe.Logger;
  for (const key in LEVELS) fn[key as keyof typeof LEVELS] = fn;
  return fn;
})();

/** Attach a rejection handler to a fire-and-forget close so an internally started close (from a
 * teardown hook) is never an unhandled rejection; the promise keeps its rejection for a later
 * external awaiter. */
function ignoreRejection(ready: Promise<unknown>): void {
  return void ready.catch(noop);
}

type Obs = {
  taps: Observe.Config[];
  on: boolean;
  clock: () => number;
  export: ((span: SpanImpl) => void) | undefined;
  limit: number;
  history: SpanImpl[];
  log: ((entry: Observe.Log) => void) | undefined;
  level: number;
  id: number;
  /** The last session id given out on this root. */
  lastSessionId: number;
  /** The logger for runs with no span and no capsule label: built once, shared. */
  plain?: Observe.Logger;
};

const OFF_OBS: Observe.Ctx = {
  span: undefined,
  event: () => undefined,
  child: (_name, fn) => fn(undefined),
};

/** The one sanctioned real-random read (ADR 0062). `scripts/check-ambient.mjs` skips the reads
 * inside a declaration tagged `@ambientSource`, and only there.
 *
 * @ambientSource */
const systemRandom = {
  source: {
    next: () => Math.random(),
    // Browsers give `randomUUID` to secure pages only; plain http still has `getRandomValues`.
    uuid: () => {
      if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
      return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (+c / 4)))).toString(16),
      );
    },
  },
  seed: () => {
    const [a, b, c, d] = crypto.getRandomValues(new Int32Array(4));
    return { a: a!, b: b!, c: c!, d: d! || 1 };
  },
};

/** Keep the off check small enough to inline; id creation runs only behind it. */
function openSpan(
  obs: Obs,
  layer: Layer,
  up: SpanImpl | undefined,
  name: string,
  kind: Observe.Kind,
  chain?: readonly Namespace[],
  unit?: object,
): SpanImpl | undefined {
  if (!obs.on) return undefined;
  if (chain?.[0]?.observe === false) return undefined;
  const span = new SpanImpl(obs, layer, up, name, kind);
  if (layer.exts.capRt !== undefined) layer.exts.capRt.markSpan(span, unit, up);
  const facts = (unit as { tags?: readonly Tag.Binding<unknown>[] } | undefined)?.tags;
  if (facts !== undefined) {
    for (const { tag: key, value } of facts) {
      if (!key.secret) span.attributes[key.label] = value;
    }
  }
  return span;
}

/** Bits are drawn at open. Text is made only on read; children share the trace cache.
 * Parent bits are copied so a saved child does not retain its parent's events and attributes. */
class SpanImpl implements Observe.Span {
  declare readonly id: number;
  declare readonly parentId: number | undefined;
  declare readonly name: string;
  declare readonly kind: Observe.Kind;
  declare readonly start: number;
  declare readonly sampled: boolean;
  end: number | undefined;
  status: "ok" | "failed" | undefined;
  declare error?: unknown;
  private static system: ReturnType<typeof systemRandom.seed> | undefined;
  declare private trace:
    | { a: number; b: number; c: number; d: number; text: string | undefined }
    | undefined;
  declare private a: number;
  declare private b: number;
  declare private high: number;
  declare private low: number;
  declare private hi: number;
  declare private lo: number;
  declare private text: string | undefined;
  declare private parentHex: string | undefined;
  declare private attrs: Record<string, unknown> | undefined;
  /** The session's id; `attributes` writes it as `session.id` when first read. */
  declare private sessionId: number | undefined;
  declare private marks: Observe.Event[] | undefined;

  constructor(obs: Obs, layer: Layer, up: SpanImpl | undefined, name: string, kind: Observe.Kind) {
    const random = SpanImpl.randomFor(layer.random);
    this.trace = SpanImpl.traceFor(layer, up);
    if (this.trace === undefined) {
      this.a = nextTraceWord(random);
      this.b = nextTraceWord(random);
    } else {
      this.a = 0;
      this.b = 0;
    }

    this.high = nextTraceWord(random);
    this.low = nextTraceWord(random) || 1;

    if (up === undefined) {
      this.hi = 0;
      this.lo = 0;
      this.parentHex = layer.trace?.parentSpanId;
      this.parentId = undefined;
      this.sampled = layer.trace?.sampled !== false;
    } else {
      this.hi = up.high;
      this.lo = up.low;
      this.parentHex = undefined;
      this.parentId = up.id;
      this.sampled = up.sampled;
    }

    this.id = obs.id++;
    this.name = name;
    this.kind = kind;
    this.start = obs.clock();
    this.sessionId = layer.sessionId;
  }

  get traceId(): string {
    const trace = this.bits();
    return (trace.text ??= hexOf(trace.a, trace.b) + hexOf(trace.c, trace.d));
  }

  get spanId(): string {
    return (this.text ??= hexOf(this.high, this.low));
  }

  get parentSpanId(): string | undefined {
    return (this.parentHex ??= this.parentId === undefined ? undefined : hexOf(this.hi, this.lo));
  }

  get attributes(): Record<string, unknown> {
    const id = this.sessionId;
    return (this.attrs ??= id === undefined ? {} : { "session.id": id });
  }

  get events(): Observe.Event[] {
    return (this.marks ??= []);
  }

  toJSON(): Observe.Span {
    return {
      id: this.id,
      parentId: this.parentId,
      traceId: this.traceId,
      spanId: this.spanId,
      parentSpanId: this.parentSpanId,
      sampled: this.sampled,
      name: this.name,
      kind: this.kind,
      start: this.start,
      end: this.end,
      status: this.status,
      ...(this.error === undefined ? {} : { error: this.error }),
      attributes: this.attributes,
      events: this.events,
    };
  }

  private static randomFor(random: Random.Handle): ReturnType<typeof systemRandom.seed> {
    return (
      (random === systemRandom.source ? undefined : seededTraceRandom.get(random)) ??
      (SpanImpl.system ??= systemRandom.seed())
    );
  }

  private static traceFor(layer: Layer, up: SpanImpl | undefined): SpanImpl["trace"] {
    if (up !== undefined) return up.bits();
    if (layer.trace !== undefined) return { a: 0, b: 0, c: 0, d: 0, text: layer.trace.traceId };
    return undefined;
  }

  /** A root's last two trace words also name its span. Unread childless roots need no record. */
  private bits(): NonNullable<SpanImpl["trace"]> {
    return (this.trace ??= {
      a: this.a,
      b: this.b,
      c: this.high,
      d: this.low,
      text: undefined,
    });
  }
}

function isolate(run: () => unknown): void {
  try {
    const result = run();
    if (isThenable(result)) ignoreRejection(Promise.resolve(result));
  } catch (error) {
    void error;
  }
}

/** Name how a run's value answered: `"refused"` for an rpc `Refused`, else a string `kind`. */
function markExit(span: SpanImpl, value: object | null): void {
  if (value === null) return;

  /** A span never changes the run: a `kind` getter or a Proxy trap that throws names no exit. */
  let exit: unknown;
  try {
    exit = refusedBrand in value ? "refused" : (value as { kind?: unknown }).kind;
  } catch (error) {
    void error;
    return;
  }

  if (typeof exit === "string") span.attributes["tinker.exit"] = exit;
}

/** `out` is the error when failed, else the run's value. Only the open test stays here: with
 * observing off no span is open, so {@link endSpan} stays cold and out of {@link runOnce}'s
 * inline budget (F1), which then fits {@link finishRun}. */
function closeSpan(
  obs: Obs,
  span: SpanImpl | undefined,
  status: "ok" | "failed",
  out?: unknown,
): void {
  if (!span || span.end !== undefined) return;
  endSpan(obs, span, status, out);
}

function logStep(obs: Obs, span: SpanImpl, status: "ok" | "failed", end: number): void {
  const log = obs.log;
  if (span.kind !== "operation" || !log) return;
  const level = status === "ok" ? LEVELS.debug : LEVELS.error;
  if (level < obs.level) return;
  isolate(() =>
    log({
      time: end,
      level,
      message: span.name,
      attributes: { ms: end - span.start, outcome: status },
      span,
    }),
  );
}

function settleSpan(obs: Obs, span: SpanImpl, result: unknown): void {
  if (!(result instanceof Promise)) {
    closeSpan(obs, span, "ok");
    return;
  }
  ignoreRejection(
    result.then(
      () => closeSpan(obs, span, "ok"),
      () => closeSpan(obs, span, "failed"),
    ),
  );
}

function obsCtx(layer: Layer, span: SpanImpl | undefined): Observe.Ctx {
  if (!span) return OFF_OBS;
  const obs = layer.obs;
  return {
    span,
    event: (name, attributes) => {
      span.events.push({ name, time: obs.clock(), attributes: attributes ?? {} });
    },
    child: (name, fn) => {
      const child = openSpan(obs, layer, span, name, "manual");
      let result: unknown;
      try {
        result = fn(child);
      } catch (error) {
        closeSpan(obs, child, "failed");
        throw error;
      }
      if (child) settleSpan(obs, child, result);
      return result as ReturnType<typeof fn>;
    },
  };
}

function logFor(
  obs: Obs,
  span: SpanImpl | undefined,
  chain?: readonly Namespace[],
  capsuleLabel?: string,
): Observe.Logger {
  if (!obs.log || chain?.[0]?.observe === false) return noop;
  if (span || capsuleLabel !== undefined) return makeLogger(obs, span, capsuleLabel);

  return (obs.plain ??= makeLogger(obs));
}

function makeLogger(obs: Obs, span?: SpanImpl, capsuleLabel?: string): Observe.Logger {
  const at = (level: number) => (message: string, attributes?: Record<string, unknown>) => {
    if (level < obs.level) return;
    isolate(() =>
      obs.log!({
        time: obs.clock(),
        level,
        message,
        attributes:
          capsuleLabel === undefined
            ? (attributes ?? {})
            : { ...attributes, capsule: capsuleLabel },
        span,
      }),
    );
  };

  return Object.assign(at(LEVELS.info), {
    debug: at(LEVELS.debug),
    info: at(LEVELS.info),
    warn: at(LEVELS.warn),
    error: at(LEVELS.error),
  });
}

function recordUsed(
  obs: Obs,
  caller: SpanImpl | undefined,
  target: Resource.Handle<unknown>,
): void {
  if (caller) {
    caller.events.push({ name: "used", time: obs.clock(), attributes: { resource: target.label } });
  }
}

/** The caller a `settle` twin controller runs for: a failure it receives never fails the layer. */
const RECOVERED: unique symbol = Symbol();
/** Who receives a subflow's failure: the calling run's ctx, or `settle`. */
type RunState = OperationCtx<unknown> | typeof RECOVERED;

/** Callers may destructure the own `run` field. The settle closure is made on the first `settle`
 * read and kept. */
class OperationControl<T, I> {
  /** The layer of a live run whose `settle` call is entering (#81). A settle hands its failure
   * to the caller as a value, but its call is still that run's work: it passes
   * {@link ensureRunning} in a graceful close, as its `run` does. Bound to that one layer, so a
   * call into another scope is still refused. */
  static settling: Layer | undefined;
  /** `declare`: assigned once in the constructor, so the build emits no field that is written twice. */
  declare readonly run: (call?: Scope.Invocation<I>) => unknown;
  declare private layer: Layer;
  declare private target: Operation.Handle<T, I>;
  declare private parent: SpanImpl | undefined;
  declare private chain: readonly Namespace[] | undefined;
  declare private settler: ((call?: Scope.Invocation<I>) => unknown) | undefined;
  declare private owner: RunState | undefined;
  constructor(
    layer: Layer,
    target: Operation.Handle<T, I>,
    parent: SpanImpl | undefined,
    chain: readonly Namespace[] | undefined,
    owner: RunState | undefined,
  ) {
    this.run = (call) => startRun(layer, target, parent, chain, owner, target, call);
    this.layer = layer;
    this.target = target;
    this.parent = parent;
    this.chain = chain;
    this.owner = owner;

    this.settler = undefined;
  }
  get settle(): (call?: Scope.Invocation<I>) => unknown {
    return (this.settler ??= (call) => {
      const { layer, target, parent, chain, owner } = this;
      const signal = call?.signal;
      OperationControl.settling = owner !== RECOVERED && owner?.live ? layer : undefined;
      try {
        const out = startRun(layer, target, parent, chain, RECOVERED, target, call);
        return settledValue(layer, out, signal);
      } catch (error) {
        return failedRun(layer, error, signal);
      } finally {
        OperationControl.settling = undefined;
      }
    });
  }
}

/** Where a failed run's error goes: a `settle` receives it as a value; any other run sticks it.
 * A call stopped by its `own` signal ends cancelled, not failed, when it rejects with that
 * signal's reason, as a .NET task that ends by its own token is Canceled (ADR 0133). The caller's
 * layer is not aborted, so {@link isCancel} cannot see this one. */
function runFailure(
  layer: Layer,
  caller: RunState | undefined,
  own: AbortSignal | undefined,
): (status: "ok" | "failed", error: unknown) => void {
  if (caller === RECOVERED) return noop;
  return (status, error) => {
    if (status === "ok" || (own?.aborted && error === own.reason)) return;
    stick(layer, error);
  };
}

/** A panic sticks to the layer its run ran in, the moment the run fails (ADR 0067): a later
 * `try/catch` cannot undo it; only a `settle` that receives it can. A managed error is a value and
 * a cancel reason is a cancellation, so neither sticks. A layer already failing keeps its first
 * failure (ADR 0028), so a panic after that needs no record. */
function stick(layer: Layer, error: unknown): void {
  if (layer.failed !== undefined || isCancel(layer, error) || failureKind(error) === "error") {
    return;
  }
  materialize(layer);
  (layer.panics ??= []).push(error);
}

/** A layer's first real failure: a stuck panic, when there is one, came before any `failed`.
 * Indexed, not destructured: array destructuring runs the iterator protocol, which made this
 * hot check too big for V8 to inline into close. */
function failureOf(layer: Layer): { cause: unknown } | undefined {
  const panics = layer.panics;
  return panics === undefined ? layer.failed : { cause: panics[0] };
}

/** Track owned async work so `idle()`/`close` join it. `onEnd` decides where a rejection
 * goes: the owner's primary failure (operations, current-generation builds) or the secondary
 * bucket (release/abandoned cleanups) which never changes the outcome (ADR 0017). */
function track(
  layer: Layer,
  result: unknown,
  onEnd: (status: "ok" | "failed", out: unknown) => void,
): void {
  if (!isThenable(result)) return;
  addWork(layer);
  void Promise.resolve(result).then(
    (value) => {
      endWork(layer);
      onEnd("ok", value);
    },
    (error: unknown) => {
      endWork(layer);
      onEnd("failed", error);
    },
  );
}

function addWork(layer: Layer): void {
  materialize(layer);
  layer.pending++;
}

/** The waiter runs one tick later, so work that this same job adds is joined too. */
function endWork(layer: Layer): void {
  if (--layer.pending === 0 && layer.quiet !== undefined) {
    layer.quiet.wake();
    layer.quiet = undefined;
  }
}

/** Resource builds already own node state; scope and capsule handles already have full layers. */
function addDefer(layer: Layer, entry: DeferEntry): void {
  if (layer.hooks === NO_DEFERS) layer.hooks = [];
  layer.hooks.push(entry);
}

/** A live part or build owns its hook until the layer seals. */
function removeDefer({ hooks }: Layer, entry: DeferEntry): void {
  hooks.splice(hooks.indexOf(entry), 1);
}

/** Every abort reason we mint carries this brand, so a rejection can be recognized as one of OUR
 * cancellations regardless of WHICH layer's abort produced it — a cancelled child rejects with its
 * own reason, and its awaiting parent must still read that as a clean cancel, not a failure (r11). */
const cancelBrand: unique symbol = Symbol("cancel");

/** A forced close's cancel reason. It reads like the web's `AbortError` — `name`, `message`, and
 * `String(reason)` → `"AbortError: …"` — so text built from it says why the work stopped. The brand
 * lets `isCancelReason` tell it from a foreign `AbortError`. It is an own field, not a prototype
 * getter: the getter-only instance made `close()` measurably slower (lifecycle +3%). Not an `Error`:
 * every forced close (each session close) mints one, and a stack capture there costs. */
class CancelReason {
  readonly [cancelBrand] = true;

  get name(): string {
    return "AbortError";
  }

  get message(): string {
    return "The scope closed before this work finished.";
  }

  toString(): string {
    return "AbortError: The scope closed before this work finished.";
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return this.toString();
  }
}

/** One reason for every close signal (`ctx.closing`): a no-reason `abort()` mints a
 * `DOMException` with a stack capture per close. Keep its web abort code for callers that
 * pass the closing signal to I/O and report that code. */
const CLOSING_REASON = Object.assign(new CancelReason(), { code: 20 });

function isCancelReason(error: unknown): boolean {
  return typeof error === "object" && error !== null && cancelBrand in error;
}

/** A rejection caused by this cancellation (ADR 0026, 0090): the owner must be aborted and the
 * error must be its exact reason, or a Core cancel reason from an awaited descendant. A different
 * real error still fails, even if it arrives after abort. */
function isCancel(layer: Layer, error: unknown): boolean {
  return layer.aborted && (error === layer.reason || isCancelReason(error));
}

function endFor(layer: Layer, status: "ok" | "failed", error: unknown): Scope.Outcome {
  if (status === "failed") {
    return isCancel(layer, error) ? { status: "cancelled" } : { status: "failed", error };
  }
  return layer.aborted ? { status: "cancelled" } : SUCCESS;
}

/** Layers whose teardown callbacks (cleanups/hooks) are executing right now, innermost last. Each
 * push and pop wrap one synchronous call in try/finally, so they nest strictly. */
const tearing: Layer[] = [];

/** True if closing `target` would join a layer that is mid-teardown — `target` is that layer or an
 * ancestor of it — so a re-entrant close from within a (descendant) teardown must not wait on itself.
 * A close of an unrelated scope from a cleanup is not re-entrant and gets its real closing promise. */
function closeWouldReenter(target: Layer): boolean {
  return tearing.length !== 0 && reentersTeardown(target);
}

/** Run `defer` fns in reverse (LIFO) from index `from`, passing `end`, awaiting each before the next
 * so teardown order holds. Stays synchronous while the fns are; the first async one hands the rest to
 * a tracked continuation joined by close. Failures collect as secondary errors, surfaced via
 * `TeardownFailed`, never settling the owner's outcome (ADR 0017, 0026). Returns `undefined` when the
 * whole drain finished synchronously, else a promise that resolves when the async tail completes — so
 * a release chain can wait for a dependent owner's FULL cleanup before tearing down its base (lt2). */
function runDefers(
  layer: Layer,
  fns: ((end: Scope.End) => void | PromiseLike<void>)[],
  end: Scope.End,
  from: number = fns.length - 1,
): Promise<void> | undefined {
  for (let i = from; i >= 0; i--) {
    let pending: void | PromiseLike<void>;
    tearing.push(layer);
    try {
      pending = fns[i](end);
    } catch (error) {
      addError(layer, error);
      continue;
    } finally {
      tearing.pop();
    }
    if (!isThenable(pending)) continue;

    const rest = i - 1;
    addWork(layer);
    return Promise.resolve(pending).then(
      () => {
        endWork(layer);
        return runDefers(layer, fns, end, rest);
      },
      (error: unknown) => {
        endWork(layer);
        addError(layer, error);
        return runDefers(layer, fns, end, rest);
      },
    );
  }
  return undefined;
}

/** An operation's parsed raw input (no parser means void input). A throwing parse is the edge
 * rejecting the value: `DataValidationFailed { label, cause }`, the same registry error a data or tag
 * parse raises — so a driver maps it (400) without knowing the parser. */
function parseInput<I>(
  target: Pick<Operation.Handle<unknown, I>, "label" | "input">,
  rawInput: unknown,
): I {
  if (!target.input) return undefined as I;
  return admit(target.label, target.input, rawInput);
}

/** Call the body now when every declared dep delivered, else after the parked builds settle
 * (ADR 0044) — the call is then a promise, which the body's type already promised. */
function runBody<T, I>(
  override: Operation.Handle<T, I>["run"] | undefined,
  target: Operation.Handle<T, I>,
  deps: Record<string, unknown>,
  ctx: Operation.Ctx<I>,
  pending: PendingSlot[] | undefined,
): T {
  if (pending === undefined) return override ? override(deps, ctx) : target.run(deps, ctx);
  return runParked(override, target, deps, ctx, pending);
}

/** The parked tail of {@link runBody}, out of line so its closure stays out of the hot inline budget. */
function runParked<T, I>(
  override: Operation.Handle<T, I>["run"] | undefined,
  target: Operation.Handle<T, I>,
  deps: Record<string, unknown>,
  ctx: Operation.Ctx<I>,
  pending: PendingSlot[],
  hook?: HookRun,
): T {
  return settleDeps(deps, pending).then(() =>
    hook === undefined
      ? runBody(override, target, deps, ctx, undefined)
      : withHookAccess(hook, () => runBody(override, target, deps, ctx, undefined)),
  ) as T;
}

class OperationCtx<I> implements Operation.Ctx<I> {
  live = true;
  declare private layer: Layer;
  /** The run's `defer` fns, read when it finishes ({@link finishRun}, {@link finishHookRun}). */
  hooks: ((end: Scope.End) => void | PromiseLike<void>)[] | undefined;
  declare readonly label: string;
  declare readonly rawInput: unknown;
  declare readonly input: I;
  private tools: Observe.Ctx | undefined;
  declare private logs: Observe.Logger | readonly Namespace[] | undefined;
  declare readonly span: SpanImpl | undefined;
  declare readonly clock: Clock.Handle;
  declare readonly random: Random.Handle;
  constructor(
    owner: Layer,
    target: Pick<Operation.Handle<unknown, I>, "label" | "input">,
    call: Scope.Invocation<I> | undefined,
    span: SpanImpl | undefined,
    chain?: readonly Namespace[],
  ) {
    this.logs = chain;
    this.layer = owner;
    this.label = target.label;

    /** The invocation's input pair, verbatim from the controller body: a defined `input` is used
     * as-is (raw = same), else `rawInput` — possibly undefined — is parsed. Computed here (once
     * per run either way) so the hot closure stays branch-budget-clean. */
    const given = call?.input;
    const rawInput = given !== undefined ? given : call?.rawInput;
    this.rawInput = rawInput;
    this.input =
      given !== undefined ? given : target.input ? parseInput(target, rawInput) : (undefined as I);

    this.span = span;
    this.clock = owner.clock;
    this.random = owner.random;
  }
  private deferFn: ((fn: (end: Scope.End) => void | PromiseLike<void>) => void) | undefined;
  /** These callbacks belong to this run. An async tail or teardown error grows the layer at
   * its own gate; a close during cleanup grows it through the active tagged stack. Built on the
   * first read and kept, so a run that never defers pays no closure. */
  get defer(): (fn: (end: Scope.End) => void | PromiseLike<void>) => void {
    return (this.deferFn ??= (fn) => {
      (this.hooks ??= []).push(fn);
    });
  }
  get obs(): Observe.Ctx {
    return (this.tools ??= obsCtx(this.layer, this.span));
  }
  get log(): Observe.Logger {
    if (typeof this.logs !== "function") {
      this.logs = logFor(this.layer.obs, this.span, this.logs);
    }
    return this.logs;
  }
  get raise(): Operation.Ctx<I>["raise"] {
    return (kind, payload) => raiseFrom(this, kind, payload);
  }
  /** A hook and its body register into one ordered defer list, even when the hook needed a
   * context before the body's input was parsed. Plain runs never call this. */
  static share(from: OperationCtx<unknown>, to: OperationCtx<unknown>): void {
    to.hooks = from.hooks ??= [];
  }
  get signal(): AbortSignal {
    return signalOf(this.layer);
  }
}

/** Tags or a signal give the call a child session (ADR 0038, 0090). Empty bindings alone
 * (`undefined`, `null`, `false`, or `[]`) leave the call on its existing owner. */
function hasCallSession<I>(
  call: Scope.Invocation<I> | undefined,
): call is Scope.Invocation<I> & ({ tags: Scope.Bindings } | { signal: AbortSignal }) {
  if (call?.signal !== undefined) return true;
  const tags = call?.tags;
  if (isNothing(tags)) return false;
  return isNotList(tags) || tags.length !== 0;
}

/** Run `target` in a child session bound with the call's tags or signal (ADR 0038, 0090) — sugar over
 * `session({ tags }, (s) => s.run(target, { input }))`. The value comes back as the body gave it
 * when the session ended in place, and through a promise when the session must wait (ADR 0072).
 * `parent` carries through so a subflow's span still nests under its caller. The capsule check
 * comes first, before the session (ADR 0121); it sits here, not in {@link runOnce}, for the F1
 * inline budget. */
function runTagged<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  caller: RunState | undefined,
  call: Scope.Invocation<I>,
  inheritedChain: readonly Namespace[] | undefined,
): Awaited<T> | Promise<Awaited<T>> {
  checkUnit(layer, target);
  const tags = call.tags;
  const chain = call.ns === undefined ? inheritedChain : nsChainOf(call.ns);
  const inner = stripNs(call);
  const nested = caller !== undefined;

  let tagged: Awaited<T> | Promise<Awaited<T>>;
  if (call.signal !== undefined || layer.exts.session !== undefined) {
    /** Hooks need a body the onion can call; cancellation needs an attached child owner. */
    tagged = runSessionWith(
      layer,
      { tags, ns: chain },
      runTaggedBody.bind(undefined, target, up, inner, chain, nested),
      caller,
      call.signal,
    ) as Awaited<T> | Promise<Awaited<T>>;
  } else {
    tagged = runTaggedFrame(
      layer,
      target,
      up,
      caller,
      tags as Scope.Bindings,
      chain,
      inner,
      nested,
    ) as Awaited<T> | Promise<Awaited<T>>;
  }

  if (caller) track(layer, tagged, runFailure(layer, caller, call.signal));
  return tagged;
}

/** A frame grows in place, so controllers, contexts, and failure owners keep their identity. */
function materialize(layer: Layer): void {
  if (layer.lazy && !layer.closed) expandFrame(layer, layer.up);
}

/** A tagged session before it owns anything. The prototype supplies only immutable defaults;
 * its services and bindings are retained from this call, never borrowed from a sibling. */
class TaggedFrame {
  declare up: Layer;
  declare tags: LayerTags | undefined;
  declare ns: readonly Namespace[] | undefined;
  declare caller: RunState | undefined;
  declare cells: Layer | undefined;
  declare leave: undefined;
  declare obs: Obs;
  declare trace: Observe.Trace | undefined;
  declare clock: Clock.Handle;
  declare random: Random.Handle;
  declare exts: ExtRoutes;
  declare stack: TaggedFrame | undefined;
  declare lazy: boolean;
  declare watched: boolean;
  declare children: Set<Layer>;
  declare nodes: Map<object, NodeState>;
  declare presets: Map<unknown, unknown> | undefined;
  declare pending: number;
  declare quiet: Quiet | undefined;
  declare hooks: DeferEntry[];
  declare holds: number;
  declare aborted: boolean;
  declare reason: unknown;
  declare abort: AbortController | undefined;
  declare cancelled: boolean;
  declare swept: boolean;
  declare bodyEnd: Promise<Scope.Outcome> | undefined;
  declare bodyDone: Scope.Outcome | undefined;
  declare failed: { cause: unknown } | undefined;
  declare childError: { cause: unknown } | undefined;
  declare errors: unknown[];
  declare closed: boolean;
  declare closing: Promise<Scope.Result> | undefined;
  declare lastTarget: object | undefined;
  declare lastController: unknown;
  declare ctx: Resource.Ctx | undefined;
  constructor(
    up: Layer,
    tags: Scope.Bindings,
    ns: readonly Namespace[] | undefined,
    caller: RunState | undefined,
    previous: TaggedFrame | undefined,
  ) {
    this.up = up;
    this.tags = seedTags(tags);
    this.ns = ns;
    this.caller = caller;

    this.obs = up.obs;
    this.trace = up.trace;
    this.clock = up.clock;
    this.random = up.random;
    this.exts = up.exts;

    this.stack = previous;
    this.lazy = true;
  }
  /** A frame is in its parent's session. Read only when a span opens, so a tagged call with no
   * tap does no work for it. */
  get sessionId(): number | undefined {
    return this.up.sessionId;
  }
}

/** The untouched-frame shortcut saves allocation; the full idle path gives the same outcome. */
function endTaggedFrame(child: TaggedFrame | undefined, raw: unknown): unknown {
  if (child === undefined) return raw;
  if (child.lazy && !(raw instanceof Promise) && buildDepth === 0) {
    child.closed = true;
    child.aborted = true;
    child.closing = ENDED_CLEAN;
    child.tags = undefined;
    return raw;
  }
  materialize(child);
  return endSession(child, raw);
}

/** Only the synchronous prefix can be absent from the parent tree. Pending work promotes
 * before yielding; an explicit close promotes every active prefix before taking its snapshot. */
let activeTagged: TaggedFrame | undefined;

/** No session handle escapes this path. The first owned state attaches the frame to its parent;
 * otherwise ending only seals the context and drops the tag bindings (ADR 0071/0072). */
function runTaggedFrame<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  caller: RunState | undefined,
  tags: Scope.Bindings,
  chain: readonly Namespace[] | undefined,
  call: Scope.Invocation<I> | undefined,
  nested: boolean,
): unknown {
  let child: TaggedFrame | undefined;
  let raw: unknown;
  const previous = activeTagged;
  try {
    ensureRunning(layer, caller);
    initTaggedFrame();
    child = new TaggedFrame(layer, tags, chain, caller, previous);
    activeTagged = child;
    /** Growing a clean child here changes only cost; swept children need the parent's end state. */
    if (layer.swept) materialize(child);
    raw = adoptBody(runUntagged(child, target, up, call, chain, undefined, nested));
  } catch (error) {
    raw = Promise.reject(error);
  } finally {
    /** Restore the live prefix so future closes do not walk every past tagged call. */
    activeTagged = previous;
    /** An escaped context must not retain the earlier frames through this link. */
    if (child) child.stack = undefined;
  }
  return endTaggedFrame(child, raw);
}

/** Run `target` in the call's namespace (ADR 0059). The real layer remains the owner of
 * lifecycle state and registries; the chain travels beside it through resolution. The capsule
 * check comes first, before the open check (ADR 0121); it sits here, not in {@link runOnce}, for
 * the F1 inline budget. */
function runNsCall<I>(
  layer: Layer,
  target: Operation.Handle<unknown, I>,
  up: SpanImpl | undefined,
  caller: RunState | undefined,
  call: Scope.Invocation<I> & { readonly ns: Ns },
): unknown {
  checkUnit(layer, target);
  ensureRunning(layer, caller);
  return runUntagged(layer, target, up, stripNs(call), nsChainOf(call.ns), caller);
}

/** The stripped call a namespaced or tagged run replays (ADR 0038): the same `input`/`rawInput`
 * selection the untagged path makes, minus `ns` and `tags` (already honored by the view layer or
 * the child session). */
function stripNs<I>(call: Scope.Invocation<I>): Scope.Invocation<I> | undefined {
  if (call.input !== undefined) return { input: call.input };
  if (call.rawInput !== undefined) return { rawInput: call.rawInput };
  return undefined;
}

/** Release a run's borrows: the resource instances its deps held for the run's whole lifetime
 * (ADR 0026 Q2). An index loop, not `for…of`: the iterator's bytecode would push this out of
 * {@link runOnce}'s shared inline budget (F1). */
function releaseBorrows(held: HeldBorrows | undefined): void {
  if (!held) return;
  for (let i = 0, list = held.list; i < list.length; i++) {
    const owned = list[i];
    if (--owned.borrows === 0 && owned.idle) {
      owned.idle.wake();
      owned.idle = undefined;
    }
    finishTracked(owned);
  }
}

/** End a run: drain its `defer`s in reverse order (ADR 0026), then release its borrows — after
 * the drain on the success and the throwing path alike, and after an async drain's tail. Plain
 * functions, so a sync run allocates nothing for its own end. */
function finishRun(
  layer: Layer,
  ctx: OperationCtx<unknown> | undefined,
  held: HeldBorrows | undefined,
  status: "ok" | "failed",
  error?: unknown,
): void {
  const fns = ctx?.hooks;
  if (fns === undefined || fns.length === 0) {
    if (ctx) ctx.live = false;
    releaseBorrows(held);
    return;
  }
  void thenDone(runDefers(layer, fns, endFor(layer, status, error)), (): void => {
    if (ctx) ctx.live = false;
    releaseBorrows(held);
  });
}

/** How a controller replays a tagged or namespaced call: not at all, as a root run, or inside a
 * caller's run (a tagged subflow runs on its child session without its caller). */
type Replay = false | "root" | "nested";

/** Stamp the run's failure, ending its flight only when it leaves Core: a `settle`, or a run
 * with no caller. A nested replay stays inside its caller's flight. All failure paths use the
 * same check; keeping the stamping call here also keeps the successful run within its budget. */
function stampRunOrigin(
  error: unknown,
  label: string,
  span: SpanImpl | undefined,
  ctx: OperationCtx<unknown> | undefined,
  caller: RunState | undefined,
  replay: Replay,
): void {
  stampOrigin(
    error,
    label,
    span,
    ctx,
    caller === RECOVERED || (caller === undefined && replay !== "nested"),
  );
}

function finishAsyncRun<T>(
  layer: Layer,
  result: T,
  caller: RunState | undefined,
  replay: Replay,
  obs: Obs,
  span: SpanImpl | undefined,
  label: string,
  ctx: OperationCtx<unknown> | undefined,
  held: HeldBorrows | undefined,
): unknown {
  const ready = Promise.resolve(result);
  track(layer, ready, (status, out) => {
    if (status === "failed") {
      if (caller !== RECOVERED) stick(layer, out);
      stampRunOrigin(out, label, span, ctx, caller, replay);
    }
    if (span) closeSpan(obs, span, status, out);
    finishRun(layer, ctx, held, status, out);
  });
  return ready;
}

/** Start one run: through the run hooks that govern it, else straight into {@link runOnce}. Hooks
 * are found by `seen`: the operation, or an inline's own config. */
function startRun<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller: RunState | undefined,
  seen: Operation.Handle<T, I> | Scope.Inline<Scope.Depends, T, I>,
  call: Scope.Invocation<I> | undefined,
): unknown {
  const runs =
    layer.exts.run === undefined ? null : layer.exts.capRt!.hooksFor(layer.exts, "run", seen);
  return runs === null
    ? runOnce(layer, target, up, chain, caller, false, call)
    : layer.exts.capRt!.runHookCall(layer, target, up, chain, caller, seen, runs, call);
}

/** The single entry every run takes — declared, subflow, and inline alike. A call carrying
 * `tags` or `signal` opens a child session for the run (ADR 0038, 0090; a value or a promise, ADR 0072); a call
 * carrying `ns` runs on a view of the layer (ADR 0059); anything else runs the body below. A plain
 * function: a controller's `run` is a one-line closure over it, and a replay on a fresh child layer
 * calls it directly, with no closure or context of its own. The public overloads type the fork
 * (rule 9). The existing resource borrow tells the body which deps loop it needs. */
function runOnce<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller: RunState | undefined,
  replay: Replay,
  call: Scope.Invocation<I> | undefined,
): unknown {
  if (call !== undefined) {
    if (hasCallSession(call)) return runTagged(layer, target, up, caller, call, chain);
    if (call.ns !== undefined) {
      return runNsCall(
        layer,
        target,
        up,
        caller,
        call as Scope.Invocation<I> & { readonly ns: Ns },
      );
    }
  }

  const span = openRun(layer, target, up, chain, caller);
  const obs = layer.obs;
  const override = presetFor(layer, target) as Operation.Handle<T, I>["run"] | undefined;

  /** Hold a borrow across the op's WHOLE lifetime — body settle (or a throw) AND its own `defer`
   * drain — so a release waits for the op's cleanup (which may still touch the resource) before
   * tearing it down (ADR 0026 Q2). Taken before deps resolve (a dep's factory may release another
   * dep during resolution), released after the defer drain on BOTH the success and throwing paths.
   * A fully synchronous op runs and removes the borrow within `run()`, so a later release
   * sees no borrower and stays sync. */
  const held = takeBorrows(target);

  let ctx: OperationCtx<I> | undefined;
  let result: T;
  buildDepth++;
  try {
    ctx = new OperationCtx<I>(layer, target, call, span, chain);
    result = runBody(
      override,
      target,
      held
        ? readOpDeps(layer, target, span, held, chain, ctx, override)
        : buildPlainDeps(layer, target.depends, span, chain, ctx, override),
      ctx,
      parked,
    );
  } catch (error) {
    stampRunOrigin(error, target.label, span, ctx, caller, replay);
    if (caller !== RECOVERED) stick(layer, error);
    closeSpan(obs, span, "failed", error);
    finishRun(layer, ctx, held, "failed", error);
    throw error;
  } finally {
    buildDepth--;
  }

  if (!isThenable(result)) {
    closeSpan(obs, span, "ok", result);
    finishRun(layer, ctx, held, "ok");
    return result;
  }

  return finishAsyncRun(layer, result, caller, replay, obs, span, target.label, ctx, held);
}

function operationController<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
): Scope.OperationController<T, I> {
  return new OperationControl(layer, target, up, chain, caller) as Scope.OperationController<T, I>;
}

/** Run `target` on the tagged call's session layer with the tag-stripped call (ADR 0038), through
 * {@link runOnce} directly: no controller and no closure. Its caller already applied run hooks
 * (ADR 0050); no public controller escapes. */
function runUntagged<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  call: Scope.Invocation<I> | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
  nested = false,
): T {
  return runOnce(layer, target, up, chain, caller, nested ? "nested" : "root", call) as T;
}

function ownerOf(layer: Layer, target: Resource.Handle<unknown>): Layer {
  return target.target === "session" ? layer : rootOf(layer);
}

type SelectedResource = (
  owner: Layer,
  target: Resource.Handle<unknown>,
  state: ResourceState,
) => void;

/** What a selected resource instance is taken by, as data where it can be (no closure per call):
 * a run's borrow list, the building instance that holds its dependencies, or a callback for the
 * rarer paths (named links, a lazy borrow list, a build with no instance yet). */
type Selection = SelectedResource | HeldBorrows | ResourceInstance;

function select(
  selection: Selection,
  owner: Layer,
  target: Resource.Handle<unknown>,
  state: ResourceState,
): void {
  if (typeof selection === "function") selection(owner, target, state);
  else if ("list" in selection) addBorrow(instanceOf(owner, target, state), selection);
  else if (needsHold(owner, target, state)) {
    holdDependency(selection, instanceOf(owner, target, state));
  }
}

type PendingSlot = { key: string; build: Promise<unknown> };
/** The slots the last {@link buildDeps} parked, handed to its caller through this module slot —
 * read at once, before any other build can run (single-threaded, no await between). No per-call
 * allocation, no symbol lookup on the sync fast path; undefined when every declared dep delivered
 * synchronously. */
let parked: PendingSlot[] | undefined;

/** Build the `deps` object a factory/run reads. Every declared dependency is resolved EAGERLY here,
 * before the body runs (ADR 0026 for data, ADR 0044 for resources): a data snapshot, tag, subflow,
 * or controller is fixed at resolve time; a resource is built now — its value lands in the slot
 * when the build is sync or already settled, and a still-building async resource parks its build
 * under {@link PENDING} for the caller to await before the body. A resource build passes its
 * `dependent`, `state`, and build `gen` so each dependency edge is recorded; operations form none. */
function resolveSelectedDep(
  layer: Layer,
  dep: Scope.Dependency,
  span: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  selected: Selection | undefined,
  caller?: RunState,
): unknown {
  if (selected) {
    if (isResource(dep))
      return (dep as unknown as { [resRtSym]: ResourceRuntime })[resRtSym].slot(
        layer,
        dep,
        span,
        chain,
        selected,
      );
    if (isTagEdge(dep) && dep.kind !== "controller") {
      return tagSlot(layer, dep, span, chain, caller, selected);
    }
  }
  return resolveDep(layer, dep, span, chain, caller);
}

/** Edges register before the factory runs (eager deps, ADR 0044); a build superseded while its
 * deps were still resolving records none, so a stale build never evicts its live replacement. */
function registerEdge(
  owner: Layer,
  dep: Scope.Dependency,
  dependent: Resource.Handle<unknown> | undefined,
  chain: readonly Namespace[] | undefined,
  state: ResourceState | undefined,
  gen: number | undefined,
): void {
  if (dependent === undefined || state === undefined || state.gen !== gen) return;
  const node = depNode(dep);
  if (node) addDependent(owner, node, dependent, chain, state);
}

function buildDeps(
  layer: Layer,
  depends: Scope.Depends,
  span: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  selected: Selection | undefined,
  caller?: RunState,
  dependent?: Resource.Handle<unknown>,
  state?: ResourceState,
  gen?: number,
  slots?: boolean,
): Record<string, unknown> {
  const deps: Record<string, unknown> = {};
  let pending: PendingSlot[] | undefined;
  for (const key in depends) {
    let dep = depends[key];
    // Behind a flag set at declare time: a body that names no slot never runs this (bench opres).
    if (slots) {
      dep = heldDep(layer, dep, chain);
      if (dep === PLAIN) {
        deps[key] = plainValue;
        continue;
      }
      heldEdges(layer, dep, dependent, chain, state, gen);
    }

    registerEdge(layer, dep, dependent, chain, state, gen);
    const value = resolveSelectedDep(layer, dep, span, chain, selected, caller);
    if (parks(value, dep)) {
      (pending ??= []).push({ key, build: Promise.resolve(value) });
    }
    deps[key] = value;
  }
  parked = pending;
  return deps;
}

/** The `deps` object of a body whose `depends` name no resource: the plain eager loop, nothing
 * parked. A preset (`override`) replaces the whole node (ADR 0109), so it builds no dep. */
function buildPlainDeps(
  layer: Layer,
  depends: Scope.Depends,
  span: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
  override?: unknown,
): Record<string, unknown> {
  const deps: Record<string, unknown> = {};
  if (override === undefined) {
    for (const key in depends) deps[key] = resolveDep(layer, depends[key], span, chain, caller);
  }
  parked = undefined;
  return deps;
}

/** An operation's deps: the parking loop when its `depends` name a resource (the declaration-time
 * flag, already read by {@link takeBorrows}), else the plain loop. Either way {@link parked} is set for the
 * caller to hand to {@link runBody}. A preset (`override`) builds no dep (ADR 0109). */
function readOpDeps(
  layer: Layer,
  target: Operation.Handle<unknown, unknown>,
  span: SpanImpl | undefined,
  held: HeldBorrows | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  caller?: RunState,
  override?: unknown,
): Record<string, unknown> {
  if (override !== undefined || held === undefined) {
    return buildPlainDeps(layer, override === undefined ? target.depends : {}, span, chain, caller);
  }
  const slots = (target as BorrowFlag).borrows === 2;
  return buildDeps(
    layer,
    target.depends,
    span,
    chain,
    held,
    caller,
    undefined,
    undefined,
    0,
    slots,
  );
}

/** Await every parked build, then deliver the values into their slots. A rejected build rejects
 * here with its own error, so the call fails before the body runs (ADR 0044) — the same outcome a
 * throwing sync factory has today. */
function settleDeps(deps: Record<string, unknown>, pending: PendingSlot[]): Promise<void> {
  return Promise.all(pending.map((slot) => slot.build)).then((values) => {
    for (let i = 0; i < pending.length; i++) deps[pending[i].key] = values[i];
  });
}

function resolveResourceDeps(
  owner: Layer,
  target: Resource.Handle<unknown>,
  span: SpanImpl | undefined,
  gen: number,
  chain: readonly Namespace[] | undefined,
  state: ResourceState,
  selected: Selection | undefined,
): Record<string, unknown> {
  const slots = (target as SlotFlag).slots;
  return buildDeps(
    owner,
    target.depends,
    span,
    chain,
    selected,
    undefined,
    target,
    state,
    gen,
    slots,
  );
}

/** The ctx of a factory that declares one (`factory.length >= 2`); any other factory gets
 * {@link emptyCtxFor}. `defer` reads the build's `settled`, so a late `defer` throws `Disposed`. */
class ResourceCtx implements Resource.Ctx {
  declare private layer: Layer;
  declare private owned: ResourceInstance;
  declare private settled: () => boolean;
  declare readonly label: string;
  private tools: Observe.Ctx | undefined;
  private logs: Observe.Logger | undefined;
  declare readonly span: SpanImpl | undefined;
  declare readonly clock: Clock.Handle;
  declare readonly random: Random.Handle;
  readonly ns: readonly Namespace[] | undefined;
  constructor(
    owned: ResourceInstance,
    span: SpanImpl | undefined,
    settled: () => boolean,
    chain: readonly Namespace[] | undefined,
  ) {
    this.ns = chain?.length ? chain : undefined;
    this.layer = owned.layer;
    this.owned = owned;
    this.settled = settled;

    this.label = owned.target.label;
    this.span = span;
    this.clock = owned.layer.clock;
    this.random = owned.layer.random;
  }
  readonly defer = (fn: (end: Scope.End) => void | PromiseLike<void>): void => {
    if (this.settled()) raise("Disposed", { reason: "resource factory already finished" });
    const entry = { fn, owned: this.owned };
    this.owned.hooks.push(entry);
    addDefer(this.layer, entry);
  };
  get obs(): Observe.Ctx {
    return (this.tools ??= obsCtx(this.layer, this.span));
  }
  get log(): Observe.Logger {
    return (this.logs ??= logFor(this.layer.obs, this.span, this.ns));
  }
  get raise(): Resource.Ctx["raise"] {
    return (kind, payload) => raiseFrom(this, kind, payload);
  }
  get closing(): AbortSignal {
    return closingOf(this.layer);
  }
  get signal(): AbortSignal {
    return signalOf(this.layer);
  }
}

/** The empty ctx has no label, so its `raise` leaves the stamp to the run the error reaches. */
const raiseUnstamped: Resource.Ctx["raise"] = (kind, payload) =>
  raiseFrom(undefined, kind, payload);

class EmptyCtx implements Resource.Ctx {
  readonly ns: readonly Namespace[] | undefined;
  readonly label = "";
  readonly obs = OFF_OBS;
  readonly log = noop;
  readonly clock: Clock.Handle;
  readonly random: Random.Handle;
  private layer: Layer;
  constructor(owner: Layer, chain?: readonly Namespace[]) {
    this.ns = chain;
    this.layer = owner;
    this.clock = owner.clock;
    this.random = owner.random;
  }
  readonly defer = (): void => {
    raise("Disposed", { reason: "resource factory declared no ctx" });
  };
  readonly raise = raiseUnstamped;
  get closing(): AbortSignal {
    return closingOf(this.layer);
  }
  get signal(): AbortSignal {
    return signalOf(this.layer);
  }
}

function emptyCtxFor(owner: Layer, chain: readonly Namespace[] | undefined): Resource.Ctx {
  return chain?.length ? new EmptyCtx(owner, chain) : (owner.ctx ??= new EmptyCtx(owner));
}

/** Read what a capsule's `start` returned: the root's routes hold one record per installed
 * capsule, and every layer shares them (ADR 0050). Unsettled or not installed is `NotResolved`. */
function resolveCapsule(layer: Layer, ext: Capsule.Binding): unknown {
  const rec = layer.exts.recs?.get(ext);
  if (!rec?.settled) raise("NotResolved", { label: ext.label });
  return rec.value;
}

function instanceOf(
  owner: Layer,
  target: Resource.Handle<unknown>,
  state: ResourceState,
): ResourceInstance {
  let owned = state.owned;
  if (owned === undefined) {
    owned = {
      layer: owner,
      target,
      hooks: [],
      needs: undefined,
      borrows: 0,
      idle: undefined,
      users: 0,
      busy: state.busy,
      end: undefined,
      failedHooks: 0,
      left: -1,
      finish: undefined,
      waits: false,
    };
    state.owned = owned;
  }
  return owned;
}

function hasPresetLayers(layer: Layer): boolean {
  for (let cur: Layer | undefined = layer; cur; cur = cur.up) if (cur.presets) return true;
  return false;
}

function hasRetainedInstance(state: ResourceState): boolean {
  return !!(state.owned?.hooks.length || state.owned?.needs?.size);
}

/** A busy dependency is still in its own sync build, so reading it raises `CircularResource`. A
 * hold on it would close a cycle that no finish breaks, and `close()` would never resolve (ADR
 * 0027). */
function needsHold(owner: Layer, target: Resource.Handle<unknown>, state: ResourceState): boolean {
  if (state.busy) return false;
  if (hasRetainedInstance(state)) return true;
  if (state.built || state.failed) return false;
  return (target as HookFlag).mayHook !== false || hasPresetLayers(owner);
}

function holdDependency(dependent: ResourceInstance, dependency: ResourceInstance): void {
  if (dependent === dependency || dependent.needs?.has(dependency)) return;
  (dependent.needs ??= new Set()).add(dependency);
  dependent.layer.holds++;
  dependency.users++;
}

function unlinkInstance(owned: ResourceInstance, end: Scope.End): void {
  if (owned.end) return;
  owned.end = end;
  if (isHeld(owned)) {
    owned.finish = createQuiet();
    addWork(owned.layer);
  }
}

const readyToFinish: ResourceInstance[] = [];
let drainingReady = false;

function finishTracked(owned: ResourceInstance): void {
  const finished = finishInstance(owned);
  if (finished) ignoreRejection(finished);
}

function drainReady(): void {
  if (drainingReady) return;
  drainingReady = true;
  try {
    while (readyToFinish.length) finishTracked(readyToFinish.pop() as ResourceInstance);
  } finally {
    drainingReady = false;
  }
}

function completeInstance(owned: ResourceInstance): void {
  if (owned.needs) {
    for (const dependency of owned.needs) {
      dependency.users--;
      owned.layer.holds--;
      readyToFinish.push(dependency);
    }
  }
  owned.needs = undefined;
  if (owned.finish) {
    endWork(owned.layer);
    owned.finish.wake();
  }
  drainReady();
}

/** The holds an instance has when a build starts: those of its earlier builds. */
function holdCount(owned: ResourceInstance | undefined): number {
  return owned?.needs?.size ?? 0;
}

function finishHook(owned: ResourceInstance, fn: DeferEntry["fn"]): Promise<void> | undefined {
  if (owned.left === 0) return owned.finish?.done;
  if (owned.left < 0) owned.left = owned.hooks.length;

  return thenDone(runDefers(owned.layer, [fn], owned.end as Scope.End), (): void => {
    if (--owned.left === 0) completeInstance(owned);
  });
}

/** Release extracts defers first; close owns its drain snapshot, so finish need not filter again. */
function finishInstance(owned: ResourceInstance): Promise<void> | undefined {
  if (!owned.end || owned.left >= 0 || owned.waits || isHeld(owned)) {
    return owned.finish?.done;
  }
  owned.left = 0;

  return thenDone(
    runDefers(
      owned.layer,
      owned.hooks.map((hook) => hook.fn),
      owned.end,
    ),
    () => completeInstance(owned),
  );
}

function startBuildInstance(
  owner: Layer,
  target: Resource.Handle<unknown>,
  state: ResourceState,
  usesCtx: boolean,
): ResourceInstance | undefined {
  const owned = usesCtx ? instanceOf(owner, target, state) : state.owned;
  if (owned) owned.busy = true;
  return owned;
}

/** A failed build gives its own hooks the end `failed` (ADR 0026 Q4). A later good build reuses
 * the instance, and its hooks take the release's or the close's end (ADR 0063 d3, d6). The entries
 * are the layer's too, so one wrap serves both lists. Hooks of an earlier failed build are not
 * wrapped again. Only a failure allocates here: one array, and one closure per hook of that
 * build. */
function keepFailedEnds(owned: ResourceInstance, failed: Scope.End): void {
  for (const entry of owned.hooks.slice(owned.failedHooks)) {
    const fn = entry.fn;
    entry.fn = () => fn(failed);
  }
  owned.failedHooks = owned.hooks.length;
}

function holdSelectedDependency(
  dependent: ResourceInstance | undefined,
  owner: Layer,
  target: Resource.Handle<unknown>,
  state: ResourceState,
  depOwner: Layer,
  depTarget: Resource.Handle<unknown>,
  depState: ResourceState,
): ResourceInstance | undefined {
  if (!needsHold(depOwner, depTarget, depState)) return dependent;
  const current = dependent ?? instanceOf(owner, target, state);
  holdDependency(current, instanceOf(depOwner, depTarget, depState));
  return current;
}

function settleResourceInstance(
  owned: ResourceInstance | undefined,
  status: "ok" | "failed",
  error?: unknown,
): void {
  if (!owned) return;
  if (status === "failed" && !owned.end) keepFailedEnds(owned, { status, error });
  owned.busy = false;
  finishTracked(owned);
}

function publishSyncResource(
  owner: Layer,
  rec: ResourceState,
  gen: number,
  result: unknown,
  owned: ResourceInstance | undefined,
  obs: Obs,
  span: SpanImpl | undefined,
): void {
  if (rec.gen === gen && !owner.closed) rec.built = { value: result };
  settleResourceInstance(owned, "ok");
  closeSpan(obs, span, "ok");
}

/** A failed instance keeps its edges, as a sticky async failure does: it still holds the
 * dependencies its factory got (ADR 0063 d4), so their release must cascade to it (d3), or that
 * release and the close that joins it never end (ADR 0027). A build that failed before its
 * factory ran gave its holds back ({@link giveBackHolds}). */
function failResourceBuild(
  owner: Layer,
  target: Resource.Handle<unknown>,
  rec: ResourceState,
  gen: number,
  owned: ResourceInstance | undefined,
  error: unknown,
  obs: Obs,
  span: SpanImpl | undefined,
): never {
  if (rec.gen === gen && !owned) detachResourceDependencies(owner, target, rec);
  settleResourceInstance(owned, "failed", error);
  closeSpan(obs, span, "failed");
  throw error;
}

function buildHooklessResource<T>(
  owner: Layer,
  caller: Layer,
  target: Resource.Handle<T>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  rec: ResourceState,
  resolveDeps: typeof resolveResourceDeps,
): unknown {
  const gen = rec.gen;
  const obs = owner.obs;
  const span = openSpan(obs, caller, up, target.label, "resource", chain, target);

  rec.busy = true;
  buildDepth++;
  try {
    const deps = resolveDeps(owner, target, span, gen, chain, rec, undefined);
    const pending = parked;
    const ctx = emptyCtxFor(owner, chain);
    const fn = target.factory;
    const result =
      pending === undefined ? fn(deps, ctx) : settleDeps(deps, pending).then(() => fn(deps, ctx));

    if (!isThenable(result)) {
      if (rec.gen === gen && !owner.closed) rec.built = { value: result };
      closeSpan(obs, span, "ok");
      return result;
    }

    return finishAsyncBuild(owner, rec, gen, result, noop, obs, span);
  } catch (error) {
    return failResourceBuild(owner, target, rec, gen, undefined, error, obs, span);
  } finally {
    buildDepth--;
    rec.busy = false;
  }
}

function buildResource<T>(
  owner: Layer,
  caller: Layer,
  target: Resource.Handle<T>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  rec: ResourceState,
): unknown {
  if (target.target === "scope") chain = NO_NAMESPACE;

  const resolveDeps =
    rec instanceof NsResourceState ? resolveNamedResourceDeps : resolveResourceDeps;
  if (rec.busy) raise("CircularResource", { label: target.label });
  checkUnit(owner, target);

  if (
    (target as HookFlag).mayHook === false &&
    rec.owned === undefined &&
    !hasPresetLayers(owner)
  ) {
    return buildHooklessResource(owner, caller, target, up, chain, rec, resolveDeps);
  }
  return buildTrackedResource(owner, caller, target, up, chain, rec, resolveDeps);
}

function buildTrackedResource<T>(
  owner: Layer,
  caller: Layer,
  target: Resource.Handle<T>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  rec: ResourceState,
  resolveDeps: typeof resolveResourceDeps,
): unknown {
  let owned: ResourceInstance | undefined;
  let kept: number | undefined;
  const gen = rec.gen;
  const obs = owner.obs;
  const span = openSpan(obs, caller, up, target.label, "resource", chain, target);

  rec.busy = true;
  let settled = false;
  buildDepth++;
  try {
    const override = presetFor(owner, target) as Resource.Handle<T>["factory"] | undefined;
    const fn = override ?? target.factory;
    owned = startBuildInstance(owner, target, rec, fn.length >= 2);
    kept = holdCount(owned);

    /** A factory with no `ctx` gets its instance at its first hold. A release during this build
     * came before that and found no instance to unlink, so the late instance is unlinked here:
     * no later release could reach it, and `close()` would never resolve (ADR 0027). */
    const hold: Selection =
      owned ??
      ((depOwner, depTarget, depState) => {
        owned = holdSelectedDependency(owned, owner, target, rec, depOwner, depTarget, depState);
        if (owned && rec.gen !== gen && rec.owned === owned) {
          rec.owned = undefined;
          unlinkInstance(owned, RELEASED);
        }
      });
    const deps =
      override === undefined
        ? resolveDeps(owner, target, span, gen, chain, rec, hold)
        : buildPlainDeps(owner, {}, span, chain);
    kept = undefined;

    const pending = parked;
    const ctx =
      fn.length >= 2
        ? new ResourceCtx(owned as ResourceInstance, span, () => settled, chain)
        : emptyCtxFor(owner, chain);
    const result =
      pending === undefined ? fn(deps, ctx) : settleDeps(deps, pending).then(() => fn(deps, ctx));

    if (!isThenable(result)) {
      settled = true;
      publishSyncResource(owner, rec, gen, result, owned, obs, span);
      return result;
    }

    return finishAsyncBuild(
      owner,
      rec,
      gen,
      result,
      (status, error) => {
        settled = true;
        settleResourceInstance(owned, status, error);
      },
      obs,
      span,
    );
  } catch (error) {
    settled = true;
    giveBackHolds(owned, kept);
    return failResourceBuild(owner, target, rec, gen, owned, error, obs, span);
  } finally {
    buildDepth--;
    rec.busy = false;
  }
}

/** A build's promise with React's thenable fields (ADR 0201). Core writes them once the build
 * settles and reads them nowhere; React's `use()` reads them to skip the suspend. */
type BuildPromise = Promise<unknown> & {
  status?: "fulfilled" | "rejected";
  value?: unknown;
  reason?: unknown;
};

/** Wire up an async build: publish on success only if still current, and on rejection drop the
 * in-flight entry and (unless superseded by a replacement) cache the rejected build. Each build
 * marks its own promise when it settles, even a replaced build or one whose scope closed: the
 * fields tell the truth about that promise (ADR 0201). A failed build is
 * sticky — a re-resolve returns the same rejection (not a fresh rebuild) until the resource is
 * released/closed, so `resolve()` stays promise-stable across a consumer's retry (e.g. React Suspense),
 * which would otherwise loop rebuilding. Its dependency edges are KEPT (not detached) while it stays
 * cached, so releasing/closing a dependency still cascades to the cached failure; release and close
 * clear `owner.resources` and detach the edges, so the sticky failure honors the normal lifetime. */
function finishAsyncBuild(
  owner: Layer,
  rec: ResourceState,
  gen: number,
  result: PromiseLike<unknown>,
  markSettled: (status: "ok" | "failed", error?: unknown) => void,
  obs: Obs,
  span: SpanImpl | undefined,
): Promise<unknown> {
  const build: BuildPromise = Promise.resolve(result).then(
    (value) => {
      markSettled("ok");
      if (rec.build === build) rec.build = undefined;
      if (rec.gen === gen && !owner.closed) {
        rec.built = { value };
        rec.ready = build;
      }
      closeSpan(obs, span, "ok");

      build.status = "fulfilled";
      build.value = value;
      return value;
    },
    (error: unknown) => {
      markSettled("failed", error);
      if (rec.build === build) rec.build = undefined;
      if (rec.gen === gen) rec.failed = { error, ready: build };
      closeSpan(obs, span, "failed");

      build.status = "rejected";
      build.reason = error;
      throw error;
    },
  );
  if (rec.gen === gen) rec.build = build;
  track(owner, build, (status, error) => {
    if (status === "failed" && rec.gen === gen && !isCancel(owner, error)) {
      owner.failed ??= { cause: error };
    }
  });
  return build;
}

function resourceController<T>(
  layer: Layer,
  target: Resource.Handle<T>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
): Scope.ResourceController<T> {
  const owner = ownerOf(layer, target);
  /** An ns-blind controller holds the owner's node record directly. A named controller selects
   * on each read because an earlier key in a fallback chain may be built after controller creation. */
  const rec = nodeState(owner, target);
  const named = hasResourceNs(target, chain);
  return {
    resolve: () => {
      if (!named && rec.built) {
        ensureOpen(layer);
        ensureOpen(owner);
        recordUsed(layer.obs, up, target);
        return (rec.ready ?? rec.built.value) as Scope.ResourceValue<T>;
      }
      const value = resourceSlot(layer, target, up, chain);
      const state = named ? selectNsResource(owner, target, chain) : rec;
      return (state?.ready ?? value) as Scope.ResourceValue<T>;
    },
    get: () => {
      ensureOpen(layer);
      ensureOpen(owner);

      const state = named ? selectNsResource(owner, target, chain) : rec;
      if (state?.failed) return state.failed.ready as Scope.ResourceValue<T>;
      if (!state?.built) raise("NotResolved", { label: target.label });

      return (state.ready ?? state.built.value) as Scope.ResourceValue<T>;
    },
  };
}

function selectNsResource(
  owner: Layer,
  target: Resource.Handle<unknown>,
  chain: readonly Namespace[],
): NsResourceState | undefined {
  return selectBucket(owner, chain, (layer, key) => {
    const state = layer.nodes.get(target)?.named?.get(key);
    return state && occupiedNsResource(state) ? state : undefined;
  });
}

function hasResourceNs(
  target: Resource.Handle<unknown>,
  chain: readonly Namespace[] | undefined,
): chain is readonly [Namespace, ...Namespace[]] {
  return target.target !== "scope" && chain !== undefined && chain.length > 0;
}

/** `scope.resolve(resource)`: a kept controller answers; otherwise read the slot straight, so a
 * one-off read keeps no controller. Same value and checks as the controller's `resolve`. */
function resolveResource(layer: Layer, target: Resource.Handle<unknown>): unknown {
  const kept = layer.nodes.get(target)?.controller as Scope.ResourceController<unknown> | undefined;
  if (kept !== undefined) return kept.resolve();

  const chain = layer.ns;
  const value = resourceSlot(layer, target, undefined, chain);
  return resourceState(layer, target, chain)?.ready ?? value;
}

function resourceState(
  layer: Layer,
  target: Resource.Handle<unknown>,
  chain: readonly Namespace[] | undefined,
): ResourceState | undefined {
  const owner = ownerOf(layer, target);
  return hasResourceNs(target, chain)
    ? selectNsResource(owner, target, chain)
    : owner.nodes.get(target);
}

/** A resource in a `depends` slot (ADR 0044): the built VALUE for sync and async builds alike; a
 * still-building async resource returns its build promise, and a sticky async failure its rejected
 * one — {@link buildDeps} parks either for the caller to await before the body, so the call rejects
 * with the build's error and the body never runs. One record lookup, no controller allocation —
 * the dependency hot path. */
function resourceSlot(
  layer: Layer,
  target: Resource.Handle<unknown>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined = layer.ns,
  selected?: Selection,
): unknown {
  const owner = ownerOf(layer, target);
  const rec = nodeState(owner, target);
  ensureOpen(layer);
  ensureOpen(owner);
  recordUsed(layer.obs, up, target);

  const state = hasResourceNs(target, chain)
    ? (selectNsResource(owner, target, chain) ?? ownNsResource(owner, target, chain, rec))
    : rec;
  if (selected) select(selected, owner, target, state);
  if (state.built) return state.built.value;
  if (state.failed) return state.failed.ready;
  if (state.build) return state.build;

  return buildResource(owner, layer, target, up, chain, state);
}

function addDependent(
  owner: Layer,
  node: Node,
  dependent: Resource.Handle<unknown>,
  chain: readonly Namespace[] | undefined,
  state: ResourceState,
): void {
  if (addNsDataDependent(owner, node, chain, state)) return;
  const s = nodeState(owner, node);
  const users = s.users;
  if (users === undefined || users === dependent) s.users = dependent;
  else if (users instanceof Set) users.add(dependent);
  else s.users = new Set([users, dependent]);
}

function addNsDataDependent(
  owner: Layer,
  node: Node,
  chain: readonly Namespace[] | undefined,
  dependent: ResourceState,
): boolean {
  if (!isData(node) || !(dependent instanceof NsResourceState) || chain === undefined) return false;
  return (
    selectBucket(
      owner,
      chain,
      (layer, key) => {
        const source = layer.nodes.get(node);
        const entry = source?.cells?.get(key);
        if (!source || !entry) return undefined;
        linkNsDataDependent({ source, entry }, dependent);
        return true;
      },
      (layer) => (layer.nodes.get(node)?.cell ? false : undefined),
    ) ?? false
  );
}

function detachNsDependencies(state: NsResourceState): void {
  state.layer.links?.delete(state);
  for (const link of state.reads ?? []) link.source.readers?.get(link.entry)?.delete(state);
  state.reads = undefined;
  detachNsResourceLinks(state);
}

function detachNsLinked(layer: Layer, linked: Set<NsResourceState>): void {
  for (const state of linked) detachNsDependencies(state);
  layer.links = undefined;
}

function detachResourceDependencies(
  owner: Layer,
  dependent: Resource.Handle<unknown>,
  state: ResourceState,
): void {
  if (state instanceof NsResourceState) {
    detachNsDependencies(state);
    return;
  }
  detachDependent(owner, dependent);
}

function detachDependent(owner: Layer, dependent: Resource.Handle<unknown>): void {
  for (const s of owner.nodes.values()) {
    const users = s.users;
    if (users === dependent) s.users = undefined;
    else if (users instanceof Set && users.delete(dependent) && users.size === 0) {
      s.users = undefined;
    }
  }
}

/** The releasable node a dependency reads through, if any — a bare data cell or its controller
 * edge, or a bare resource. Tags and operations (subflows) create no release edge. */
function depNode(dep: Scope.Dependency): Node | undefined {
  if (isData(dep)) return dep;
  if (isResource(dep)) return dep;
  if (isReader(dep)) return viewCellOf(dep);
  if (isEdge(dep) && dep.kind === "controller" && isData(dep.target)) return dep.target;
  return undefined;
}

type HeldBorrows = { list: ResourceInstance[] };

function addBorrow(owned: ResourceInstance, held: HeldBorrows): void {
  if (held.list.includes(owned)) return;
  held.list.push(owned);
  owned.borrows++;
}

function takeBorrows(target: Operation.Handle<unknown, unknown>): HeldBorrows | undefined {
  if (!(target as BorrowFlag).borrows) return undefined;
  return createBorrows();
}

/** Seed a layer's tag list from the authored bindings: nothing (or only nothing, however
 * nested) leaves the list unallocated; otherwise every binding lands in authored order. */
function seedTags(input: Tag.Bindings): LayerTags | undefined {
  if (isNothing(input)) return undefined;
  if (isNotList(input)) return [input];
  const bindings = readBindings(input);
  if (bindings.length === 0) return undefined;
  return bindings;
}

/** The authored list as one flat list this layer retains; the caller keeps its own list. The
 * same reads as {@link readMany}: the list's own iterator, once, each item in order, nested lists
 * opened where they sit, and no method of the caller's object. The one difference is the list
 * built: the first binding becomes a one-item literal, so a tagged call's one binding never pays
 * the empty-list growth (17 slots on the first push into an empty list). */
function readBindings(
  list: readonly Many<Tag.Binding<unknown>>[],
): readonly Tag.Binding<unknown>[] {
  let out: Tag.Binding<unknown>[] | undefined;
  for (const item of list) {
    if (isNothing(item)) continue;
    if (out === undefined && isNotList(item)) out = [item];
    else pushMany((out ??= []), item, isNotList);
  }
  return out ?? NO_ITEMS;
}

type Seeded = { nodes: Map<object, NodeState>; presets: Map<unknown, unknown> | undefined };
/** A layer seeded with no preset: the shared empty store ({@link NO_NODES}), no preset map. */
const NO_PRESETS: Seeded = { nodes: NO_NODES, presets: undefined };

function seedPresets(seeds: Many<Scope.Preset>): Seeded {
  const list = readMany(seeds);
  if (list.length === 0) return NO_PRESETS;
  const nodes = new Map<object, NodeState>();
  return { nodes, presets: applyPresets(nodes, list) };
}

/** The ambient namespace chain of a new layer: the options' `ns` (validated), else the parent's
 * — a child session inherits the parent's ambient namespace (ADR 0059 decision 5). */
function nsFor(
  up: Layer | undefined,
  options: Scope.Options | undefined,
): readonly Namespace[] | undefined {
  if (options?.ns === NO_NAMESPACE) return NO_NAMESPACE;
  if (options?.ns !== undefined) return nsChainOf(options.ns);
  return up?.ns;
}

/** Handles create these children from full layers; tagged frames use their own constructor.
 * Inherit the services, bindings, and any close already under way above the child. */
function makeLayer(up: Layer, options?: Scope.Options): Layer {
  const layer = layerRecord(up, options, up.obs, up.clock, up.random, up.exts);
  if (up.children === NO_CHILDREN) up.children = new Set();
  up.children.add(layer);

  /** Born into a subtree already being collected by an active ancestor close: inherit `swept` so this
   * late child's real failure + teardown errors still push up to the collecting ancestor when it
   * finishes; inherit the abort if the ancestor close is FORCED (creation under a CLOSED scope is
   * blocked by `ensureOpen`, so a swept-but-open parent means an ancestor is mid-close). */
  if (up.swept) layer.swept = true;

  if (up.aborted) {
    layer.aborted = true;
    layer.reason = up.reason;
  }

  if (layer.obs.on) layer.sessionId = ++layer.obs.lastSessionId;
  return layer;
}

/** The one literal every layer starts from, so every layer shares one shape. The tag and preset
 * seeds are called only when the options carry them: a helper that never runs here stays out of
 * V8's inlining budget for the session start. */
function layerRecord(
  up: Layer | undefined,
  options: Scope.Options | undefined,
  obs: Obs,
  clock: Clock.Handle,
  random: Random.Handle,
  exts: ExtRoutes,
): Layer {
  const tags = options?.tags === undefined ? undefined : seedTags(options.tags);
  const seeded = options?.presets === undefined ? NO_PRESETS : seedPresets(options.presets);
  return {
    up,
    children: NO_CHILDREN,
    watched: false,
    nodes: seeded.nodes,
    presets: seeded.presets,
    tags,
    pending: 0,
    quiet: undefined,
    hooks: NO_DEFERS,
    holds: 0,
    aborted: false,
    reason: undefined,
    abort: undefined,
    cancelled: false,
    swept: false,
    bodyEnd: undefined,
    bodyDone: undefined,
    failed: undefined,
    childError: undefined,
    caller: undefined,
    cells: undefined,
    leave: undefined,
    errors: NO_DEFERS,
    closed: false,
    closing: undefined,
    lastTarget: undefined,
    lastController: undefined,
    obs,
    trace: obs.on ? traceFor(up, options?.trace) : undefined,
    sessionId: undefined,
    clock,
    random,
    ctx: undefined,
    ns: nsFor(up, options),
    exts,
  };
}

/** Copy the driver's seed once; descendants share the owned copy. */
function traceFor(
  up: Layer | undefined,
  trace: Observe.Trace | null | undefined,
): Observe.Trace | undefined {
  if (trace === null) return undefined;
  return trace === undefined ? up?.trace : { ...trace };
}

/** Mark a layer's whole subtree `swept`, iteratively (no recursion — deep trees are safe). Run
 * SYNCHRONOUSLY at close-call time so a descendant that finishes and detaches before this close's async
 * body runs is still marked — then `finishLayer` pushes its real failure + teardown errors up to its
 * parent, and a collecting ancestor sees them at any depth. Root close hooks also mark their
 * root, so sessions born before structural close inherit the collection. An independent session's
 * own close does not mark itself, so its failure does not propagate. */
function markSwept(root: Layer): void {
  visitTree(root, (layer) => {
    if (layer !== root) layer.swept = true;
  });
}

/** Visit a layer, then its whole subtree, without recursion. */
function visitTree(root: Layer, visit: (layer: Layer) => void): void {
  const stack = [root];
  while (stack.length) {
    const layer = stack.pop() as Layer;
    visit(layer);
    for (const child of layer.children) stack.push(child);
  }
}

/** Abort a layer and its whole subtree (forced teardown), sharing the root's reason so `isCancel`
 * recognizes the cancel across the subtree and awaited work unblocks. Run inside the async close body
 * (not at call time) so it does not race ahead of the body's own settlement — a body that already
 * resolved is classified `success`, not flipped to `cancelled` by a later forced close. */
function markAborted(layer: Layer, reason: unknown): void {
  if (layer.aborted) return;
  layer.aborted = true;
  if (layer.closing) layer.closed = true;
  layer.reason = reason;
  /** Only fire the real signal if one was ever handed to a factory (else there are no listeners). */
  layer.abort?.abort(reason);
}

function abortSubtree(root: Layer, reason = root.reason ?? new CancelReason()): void {
  visitTree(root, (layer) => markAborted(layer, reason));
}

const SUCCESS: Scope.Outcome = { status: "success" };
/** A scope with no capsules is ready at once: one shared, already-resolved promise. */
const READY: Promise<void> = Promise.resolve();

/** The reality-only settlement reducer (ADR 0028): a real failure wins — the body threw, an owned-work
 * op rejected, or a descendant really failed (bubbled into `layer.failed`/`childError`) — then
 * an interrupted body settles `cancelled`, else `success`. No wished outcome participates. Records the
 * winning real failure in `layer.failed` so it propagates to a collecting ancestor. A body that
 * rejects (whether it threw or surfaced a descendant failure it awaited) is a real body failure; we do
 * NOT distinguish an "own" throw from a "propagated" one (unknowable by value — rounds 7–9). */
function settleOutcome(layer: Layer, body: Scope.Outcome | undefined): Scope.Outcome {
  if (body?.status === "failed") {
    /** A body failure is the PRIMARY cause and outranks a caught/recorded owned-work failure, so it
     * OVERRIDES `layer.failed` (which `asPrimary` may already have set from the op) — otherwise a
     * collecting ancestor would push up the owned-work error while this layer reports the body error. */
    layer.failed = { cause: body.error };
    return body;
  }
  const owned = failureOf(layer) ?? layer.childError;
  if (owned) {
    layer.failed = owned;
    return { status: "failed", error: owned.cause };
  }
  if (layer.cancelled) return { status: "cancelled" };
  return SUCCESS;
}

/** Whether a scope has nothing to tear down, so `close` can settle synchronously (see {@link fastClose}):
 * no children, no in-flight owned work, no deferred cleanups, no teardown error already collected (an
 * operation's cleanup that threw at its own end must still reach `teardownErrors`), no running body, no
 * recorded failure, and no build in progress (whose not-yet-tracked work a synchronous close would miss). */
function canFastClose(layer: Layer): boolean {
  return layer.bodyEnd === undefined && isIdle(layer);
}

/** The idle test {@link canFastClose} and {@link canEndIdle} share: no build in progress, no
 * child, no owned work or hold, no defer, no teardown error, no recorded failure, and no
 * re-entrant teardown. */
function isIdle(layer: Layer): boolean {
  return (
    buildDepth === 0 &&
    layer.children.size === 0 &&
    layer.pending + layer.holds === 0 &&
    layer.hooks.length + layer.errors.length === 0 &&
    failureOf(layer) === undefined &&
    layer.childError === undefined &&
    !closeWouldReenter(layer)
  );
}

/** O(1) close for an idle scope: mark closed, settle by mode (forced rolls back to `cancelled`, which
 * with nothing to roll back is just the status), detach from the parent, and free the store (ADR
 * 0069) — skipping the async teardown protocol and the abort event dispatch. A close that asked
 * `withData`, or a session under `session` hooks, hands the store on through {@link keepData}; any
 * other close with a store frees it there, so a held controller falls back to the slow read. */
function fastClose(
  layer: Layer,
  force: boolean,
  hooks: SessionHooks | undefined,
  withData: boolean,
): Promise<Scope.Result> {
  layer.closed = true;
  const forced = force || layer.aborted;
  let settled: Scope.Outcome = SUCCESS;

  if (forced) {
    markAborted(layer, layer.reason ?? new CancelReason());
    layer.cancelled = true;
    settled = { status: "cancelled" };
  }

  detachLayer(layer);
  const ended = buildResult(settled, layer, undefined);
  layer.lastTarget = undefined;
  layer.lastController = undefined;

  if (hooks || withData) layer.closing = Promise.resolve(keepData(layer, ended, hooks, withData));
  else {
    /** Inline, not through {@link freeData}: a call on this path costs the lifecycle row. The store
     * drops without a walk; a held controller reads a closed layer through the slow read. */
    layer.nodes = NO_NODES;
    layer.presets = undefined;
    layer.tags = undefined;
    layer.closing = Promise.resolve(ended);
  }

  layer.closeAbort?.abort(CLOSING_REASON);
  return layer.closing;
}

/** Whether a session whose body just ended clean can end in place — {@link canFastClose}'s idle
 * test for a session's own close, where the finished body no longer blocks it: no close already
 * in flight, no ancestor's close in flight (it marked this layer swept at call time and its
 * abort is queued; the body's end must be read against that abort, ADR 0026 Q5 — an aborted
 * live layer is always swept too), no signal handed out (a forced close would dispatch abort on
 * it), {@link isIdle} (no build in progress, no child, no in-flight owned work, no defer, no
 * teardown error, no recorded failure, no re-entrant teardown), and {@link ownsNothing}. "No build
 * in progress" (`buildDepth`) means a tagged subflow called while another run's body has not yet
 * returned — before that body's first `await` — always comes back as a promise; the same call
 * after an `await` can come back as a value (ADR 0072's wait list). */
function canEndIdle(layer: Layer): boolean {
  return (
    layer.closing === undefined &&
    !layer.swept &&
    (layer.leave === undefined || !layer.aborted) &&
    layer.abort === undefined &&
    isIdle(layer) &&
    ownsNothing(layer)
  );
}

/** The rest of a session's idle test, after {@link isIdle}: no record on the layer that is
 * {@link busyRecord}: a built resource instance (its release protocol must run) or a watcher (a
 * write between the body's return and the close must still reach it). */
function ownsNothing(layer: Layer): boolean {
  /** A layer still on the shared empty store holds no record, so it holds no instance and no
   * watcher (Opus, fp2/opus-e50df39). */
  if (layer.nodes === NO_NODES) return true;
  for (const state of layer.nodes.values()) if (busyRecord(state)) return false;
  return true;
}

/** The marker a session that ended in place keeps in `closing`: the shape {@link buildResult}
 * gives a clean close, behind one shared resolved promise. Never handed out — {@link closeLayer}
 * answers a late `close()` on such a session with a fresh `Result`. */
const ENDED_CLEAN: Promise<Scope.Result> = Promise.resolve({
  status: "success",
  teardownErrors: undefined,
});

/** A second/later close (any mode) returns the in-flight close's Result — the mode of the FIRST call
 * wins (no graceful→forced escalation in v1; force-close from the start if a hang is a concern). This
 * also means a session's automatic self-close does not override an in-progress explicit graceful
 * close (ADR 0028). */
function closeLayer(layer: Layer, force: boolean, withData: boolean): Promise<Scope.Result> {
  materializeActiveFrames();
  /** Only a session under a root with `session` hooks has an entry, and its route says so: a
   * no-hook close never reads the table. */
  const hooks = layer.exts.session && SESSION_HOOKS.get(layer);
  if (!layer.closing) {
    if (canFastClose(layer)) {
      return tapSessionHooks(hooks, fastClose(layer, force, hooks, withData));
    }
    /** Graceful drain retains state; call entry checks `closing` instead. */
    layer.closed = force || layer.aborted;
    layer.closing = startClose(layer, force, hooks, withData);
    beginClosing(layer);
  }
  /** A `close()` re-entered from within this layer's (or an ancestor's) own teardown is a request-only
   * acknowledgement: return an already-resolved best-effort `Result` so it never waits on itself (no
   * hang, no throw — ADR 0026 Q3, 0027/0028). The real settled `Result` is `layer.closing`.
   * A session that ended in place holds the shared marker; a late `close()` on its handle gets a
   * clean `Result` of its own the same way (it recorded no failure and was not cancelled). */
  if (layer.closing === ENDED_CLEAN || closeWouldReenter(layer)) return ackClose(layer);
  return tapSessionHooks(hooks, layer.closing);
}

/** The request-only ack a re-entrant close gets: an already-resolved best-effort `Result`, so a
 * close from within a teardown never waits on itself (ADR 0026 Q3). */
function ackClose(layer: Layer): Promise<Scope.Result> {
  return Promise.resolve(buildResult(bestEffort(layer), layer, undefined));
}

/** Never throws, whatever `settled` holds: a `close()` always resolves to a `Result` (ADR 0027). */
function buildResult(
  settled: Scope.Outcome,
  layer: Layer,
  teardownErrors: readonly unknown[] | undefined,
): Scope.Result {
  if (settled.status === "failed") return failedResult(settled.error, teardownErrors);
  if (settled.status === "cancelled") {
    return { status: "cancelled", reason: layer.reason, teardownErrors };
  }
  return { status: "success", teardownErrors };
}

/** Mark body cancellation and decide whether teardown rolls the subtree back (resources see
 * `cancelled`) rather than committing gracefully: the close is forced, an ancestor already aborted
 * it, or it is FAILING — a real failure
 * (body throw, or an already-recorded owned-work / descendant failure) rolls the subtree back even
 * under a graceful close (transaction-abort). */
function prepareTeardown(layer: Layer, forced: boolean, body: Scope.Outcome | undefined): boolean {
  const rollback =
    forced || body?.status === "failed" || (failureOf(layer) ?? layer.childError) !== undefined;
  /** A session settles cancelled iff its body was interrupted; a bodyless scope iff teardown rolls
   * back. A body that succeeded is never cancelled by its forced self-close. */
  if (body ? body.status === "cancelled" : rollback) layer.cancelled = true;
  return rollback;
}

function collectLayerInstances(layer: Layer): ResourceInstance[] {
  const built: ResourceInstance[] = [];
  for (const state of layer.nodes.values()) {
    if (state.owned) built.push(state.owned);
    if (state.named) {
      for (const bucket of state.named.values()) {
        if (bucket.owned) built.push(bucket.owned);
      }
    }
  }
  return built;
}

/** Run a layer's close (ADR 0028): sweep the subtree, classify the body, close children, join owned
 * work, settle by reality, drain defers, then re-settle (a late child failure can land during the
 * drain) and detach. Never throws — resolves to the `Result`. A layer already aborted by an ancestor's
 * FORCED close is itself being force-torn-down whatever its own close mode, so it rolls back. The sweep
 * is SYNCHRONOUS (at close-call time) so a child that finishes and detaches before this close's async
 * body runs is still marked `swept` and its failure/errors still collected. */
function startClose(
  layer: Layer,
  force: boolean,
  hooks: SessionHooks | undefined,
  withData: boolean,
): Promise<Scope.Result> {
  const forced = force || layer.aborted;
  markSwept(layer);

  /** Sync first: with no body still running (none, or its end already read), no child, and no
   * owned work, nothing below waits unless a defer returns a promise, so the whole teardown runs
   * in this one job, in the same phase order, and the close settles on the next tick (perf probe;
   * the async `run` keeps every other case). */
  const first = (): Scope.Result | Promise<Scope.Result> => {
    if (forced) abortSubtree(layer);
    const known = layer.bodyDone;
    if (
      (layer.bodyEnd !== undefined && known === undefined) ||
      layer.children.size !== 0 ||
      layer.pending !== 0
    ) {
      return run();
    }

    prepareTeardown(layer, forced, known);
    const wait = closeInstances(layer, known);
    return wait ? wait.then(tail) : tail();
  };

  /** Re-settle once more: a late real failure (pushed up from a child whose cleanup was parked on a
   * gate) can land WHILE the defers drain; `settleOutcome` never downgrades a recorded failure, so
   * the result stays monotonic and a collecting ancestor still sees it. `bodyDone` is the end
   * that `bodyEnd` resolved with. */
  const tail = (): Scope.Result | Promise<Scope.Result> => {
    const finalSettled = settleOutcome(layer, layer.bodyDone);
    const keeps = hooks !== undefined || withData;
    const teardownErrors = finishLayer(layer, keeps);
    const ended = buildResult(finalSettled, layer, teardownErrors);
    return keeps ? keepData(layer, ended, hooks, withData) : ended;
  };

  const run = async (): Promise<Scope.Result> => {
    /** Read the end recorded when the body settled, before its own close abort (Q5).
     * A bodyless layer gets its outcome from the close request. */
    const body = await layer.bodyEnd;
    const rollback = prepareTeardown(layer, forced, body);

    /** An empty child list still yields here, keeping the close phase order. */
    await (layer.children.size === 0 ? READY : closeEach(layer, rollback));
    if (layer.pending) await joinPending(layer);

    await closeInstances(layer, body);
    return tail();
  };

  return READY.then(first);
}

/** Close unlinks every instance with the close's end (ADR 0063 d6), then drains. No yield when no
 * step waits; a promise only when one does. Both the sync and the async close use it. */
function closeInstances(layer: Layer, body: Scope.Outcome | undefined): Promise<void> | undefined {
  layer.closed = true;
  const settled = settleOutcome(layer, body);
  const built = collectLayerInstances(layer);
  if (!built.length) return drainDefersSync(layer, layer.hooks, settled);

  for (const owned of built) unlinkInstance(owned, settled);
  const wait = drainInstances(layer, built, [...layer.hooks], settled);
  if (wait) return wait.then(() => joinPending(layer));
  return layer.pending ? joinPending(layer) : undefined;
}

/** The one drain of a close and of a release (ADR 0063): each instance ends in its turn, last
 * hook first, one at a time. One with no hooks has no turn: it lets go of its dependencies first,
 * so the drain finds each of them free. */
function drainInstances(
  layer: Layer,
  built: Iterable<ResourceInstance>,
  entries: DeferEntry[],
  end: Scope.End,
): Promise<void> | undefined {
  for (const owned of built) owned.waits = owned.hooks.length > 0;
  for (const owned of built) finishTracked(owned);
  return drainDefersSync(layer, entries, end);
}

/** Two ticks after the last work ends, so work that a chain of two `then`s on it starts is joined
 * too: that is how long `Promise.all` over the work itself takes. */
async function joinPending(layer: Layer): Promise<void> {
  while (layer.pending) await Promise.all([(layer.quiet ??= createQuiet()).done]);
}

/** Drain a layer's `defer`s in reverse registration order (LIFO, ADR 0026), awaiting each before the
 * next, passing the settled `end`; teardown failures collect in `layer.errors` in execution order
 * (→ `TeardownFailed`). The teardown guard spans the synchronous call so a callback that synchronously
 * re-enters `close()` is acked (Q3 no-hang).
 * Runs in this job until an entry returns a promise; the rest waits on it. */
function drainDefersSync(
  layer: Layer,
  entries: DeferEntry[],
  end: Scope.End,
): Promise<void> | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const pending = drainEntrySync(layer, entries[i], end);
    if (pending) return drainRest(layer, entries, i, pending, end);
  }
  return undefined;
}

async function drainRest(
  layer: Layer,
  entries: DeferEntry[],
  i: number,
  pending: Promise<void>,
  end: Scope.End,
): Promise<void> {
  await pending;
  for (let j = i - 1; j >= 0; j--) await drainEntrySync(layer, entries[j], end);
}

/** One drain step: `undefined` when it finished in this job. */
function drainEntrySync(
  layer: Layer,
  entry: DeferEntry,
  end: Scope.End,
): Promise<void> | undefined {
  if (entry.owned) {
    const owned = entry.owned as ResourceInstance;
    owned.waits = false;
    return isHeld(owned) ? undefined : finishHook(owned, entry.fn);
  }

  let pending: void | PromiseLike<void>;
  tearing.push(layer);
  try {
    pending = entry.fn(end);
  } catch (cause) {
    addError(layer, cause);
    return undefined;
  } finally {
    tearing.pop();
  }

  if (!isThenable(pending)) return undefined;
  return Promise.resolve(pending).then(undefined, (cause: unknown) => addError(layer, cause));
}

/** Detach the layer and clear all its state after teardown; returns the collected teardown errors
 * (in execution order) for `TeardownFailed`, or undefined if there were none. A layer swept by an
 * ancestor's close pushes its teardown errors + failure up to its parent as it detaches, so a
 * collecting ancestor gathers descendant results at any depth even when a descendant finished and
 * detached before the intervening scopes began their own close (F1 / grandchild). A layer that
 * `keeps` its data (ADR 0069) leaves its store, presets, and tags to {@link keepData}. */
function finishLayer(layer: Layer, keeps: boolean): unknown[] | undefined {
  const teardownErrors = layer.errors.length ? [...layer.errors] : undefined;
  const up = detachLayer(layer);
  if (up && layer.swept) propagateSweptOutcome(layer, up);

  /** Back to the shared empties: every add checks for them first ({@link addDefer}). */
  layer.children = NO_CHILDREN;
  layer.hooks = layer.errors = NO_DEFERS;
  layer.lastTarget = undefined;
  layer.lastController = undefined;

  if (keeps) return teardownErrors;

  if (layer.nodes.size !== 0) {
    for (const s of layer.nodes.values()) s.eff = undefined;
    layer.nodes.clear();
  }

  clearBindings(layer);
  return teardownErrors;
}

/** Run `body` in a child session of `parent`, then close it (ADR 0038): the body receives the
 * child layer directly (no handle→layer registry). The public `session()` passes
 * `(child, handle) => fn(handle ?? new ScopeHandle(child))`; a tagged call under `session` hooks passes
 * its own runner (without hooks it runs the same life itself, see {@link runTagged}). When the
 * root installed `session` hooks (ADR 0051), the whole life runs inside their onion: `next()`
 * resolves with the close `Result`. No hooks means no wrapper — the life below, inline, after one
 * field read of the parent's route; it ends in {@link endSession}. */
function runSessionWith<R>(
  up: Layer,
  options: Scope.Options | undefined,
  body: (child: Layer, handle?: Scope.Handle) => R | PromiseLike<R>,
  caller?: RunState,
  signal?: AbortSignal,
): R | Promise<R> {
  let child: Layer;
  /** What an async function would reject with, rejected: a closed parent, a bad `ns`, a preset
   * that fails its parse. The body's own throw is not here; {@link runBodyWith} keeps it. */
  try {
    signal?.throwIfAborted();
    let session = up.exts.session;
    ensureRunning(up, caller);
    child = makeLayer(up, options);
    child.caller = caller;

    if (signal) {
      /** A child that only a signal opened is a cancel scope, not a session (ADR 0182): its
       * writes land where its caller's do, and no `session` hook runs for it. */
      if (!hasCallSession({ tags: options?.tags })) {
        child.cells = up;
        session = undefined;
      }
      /** Seal writes and begin closing now (ADR 0104: a wait that ends from `ctx.closing` lets
       * the call end), then let the session join its body and cleanup before it detaches. */
      const abort = (): void => {
        child.closed = true;
        beginClosing(child);
        abortSubtree(child, signal.reason);
      };
      signal.addEventListener("abort", abort);
      child.leave = () => signal.removeEventListener("abort", abort);
      if (signal.aborted) abort();
    }

    if (session !== undefined) {
      return up.exts.capRt!.runSessionWrapped(child, body, session);
    }
  } catch (error) {
    return Promise.reject(error) as Promise<R>;
  }
  return endSession(child, runBodyWith(child, body));
}

/** End a session whose body has started. A session's handle closes when its body ends, like a
 * database transaction callback (ADR 0071): a body that returned a plain value has settled, so
 * its end is read now, as the reaction in {@link settleSessionWith} would read it one tick later,
 * and when the session has nothing left to tear down it ends in place — no body promise, no
 * reaction, no async frame, and (ADR 0072) the value comes back as the body gave it. After that,
 * `onClose`, `resolve` and `run` on a handle the body leaked raise `Disposed`, and
 * `close({ withData: true })` on it gets no data (a `close` inside the body still keeps it).
 * Anything that must wait waits in {@link settleSessionWith}. `raw` is a native promise or a
 * plain value here; {@link adoptBody} adopted every other thenable. */
function endSession<R>(child: Layer, raw: R | Promise<R>): R | Promise<R> {
  if (!(raw instanceof Promise) && canEndIdle(child)) {
    endInPlace(child);
    /** ADR 0072: a session that ended in place has nothing to wait for, so the value comes back
     * as the body gave it. `session()` still wraps it; a tagged call hands it on. */
    return raw;
  }
  return settleSessionWith(child, Promise.resolve(raw));
}

/** End a session in place: the end state main's forced self-close reaches for a session with
 * nothing to tear down — closed, aborted (a later first read of `ctx.signal` gives an aborted
 * signal, ADR 0028; the reason is minted on that read), detached, its data freed (ADR 0069) —
 * with no close protocol behind it. */
function endInPlace(layer: Layer): void {
  layer.closed = true;
  layer.aborted = true;
  layer.closing = ENDED_CLEAN;
  layer.closeAbort?.abort(CLOSING_REASON);
  finishLayer(layer, false);
}

/** Watch a session's body. One reaction classifies its end the moment it settles, and keeps the
 * end on the layer and the value in the answer, for a reader that awaited `bodyEnd`. */
function watchBody<R>(child: Layer, started: Promise<R>): { value: R | undefined } {
  const body: { value: R | undefined } = { value: undefined };
  child.bodyEnd = started.then(
    (value) => {
      body.value = value;
      return (child.bodyDone = endFor(child, "ok", undefined));
    },
    (cause: unknown) => (child.bodyDone = endFor(child, "failed", cause)),
  );
  return body;
}

/** The waiting half of a session's life: the body is a promise, or the session has something to
 * tear down. One reaction keeps the body's value and classifies its end the moment it settled
 * (an abort after that does not flip it, Q5). A body that ended clean on a session with nothing
 * left to tear down ends in place; anything else force-closes through the protocol. */
async function settleSessionWith<R>(child: Layer, started: Promise<R>): Promise<R> {
  const body = watchBody(child, started);
  await child.bodyEnd;

  if (child.bodyDone === SUCCESS && canEndIdle(child)) {
    endInPlace(child);
    return body.value as R;
  }

  /** `close()` never throws (ADR 0027/0028); it resolves to the actual settled `Result`. A session is
   * promise-style, so map that Result back to resolve/reject: a real failure or cancellation rejects
   * (with the cause / abort reason), a clean run resolves the body value; teardown errors aggregate
   * into `TeardownFailed` either way. The self-close is FORCED — the body is done, so any still-running
   * owned work is aborted rather than awaited; the body's own outcome decides success/cancelled. */
  settleSessionEnded(await closeLayer(child, true, false));

  return body.value as R;
}

/** Map a session's close `Result` back to promise semantics: a real failure or cancellation rejects
 * (with the cause / abort reason), a clean run resolves the body value; teardown errors aggregate
 * into `TeardownFailed` either way (ADR 0017). */
function settleSessionEnded(ended: Scope.Result): void {
  const failed = ended.status !== "success";
  const cause =
    ended.status === "failed"
      ? ended.error
      : ended.status === "cancelled"
        ? ended.reason
        : undefined;
  const causes = ended.teardownErrors;
  if (causes) raise("TeardownFailed", { causes: failed ? [cause, ...causes] : [...causes] });
  if (failed) throw cause;
}

function runSession<R>(
  up: Layer,
  options: Scope.Options | undefined,
  fn: (scope: Scope.Handle) => R | PromiseLike<R>,
): Promise<R> {
  return Promise.resolve(
    runSessionWith(up, options, (child, handle) => fn(handle ?? new ScopeHandle(child))),
  );
}

/** Start a session body, normalizing to a promise. `fn` is called synchronously
 * (no extra adoption microtask) so an already-settled value/promise settles `bodyEnd` before a
 * later abort, letting the body's OWN end reflect whether the BODY was interrupted (an aborted
 * body → cancelled) rather than a subsequent self-close abort. A sync throw becomes a rejection.
 * The public session body builds its own handle; a tagged replay needs none. */
function runBodyWith<R>(
  child: Layer,
  fn: (child: Layer, handle?: Scope.Handle) => R | PromiseLike<R>,
  handle?: Scope.Handle,
): R | Promise<R> {
  try {
    if (child.closed && child.aborted) throw child.reason;
    return adoptBody(fn(child, handle));
  } catch (error) {
    return Promise.reject(error) as Promise<R>;
  }
}

/** A body's value as the session will hold it: a native promise as is, any other thenable
 * adopted into one from ONE read of its `then` (made inside the caller's try, the way
 * `Promise.resolve` reads it once: a throwing getter rejects the body, a getter is not read a
 * second time, ADR 0029 §6), a plain value as it is. */
function adoptBody<R>(raw: R | PromiseLike<R>): R | Promise<R> {
  if (raw instanceof Promise && raw.constructor === Promise) return raw;
  const then =
    (typeof raw === "object" && raw !== null) || typeof raw === "function"
      ? (raw as { then?: unknown }).then
      : undefined;
  if (typeof then !== "function") return raw as R;
  return adoptThenable<R>(raw, then as ThenFn<R>);
}

/** A namespaced resolve keeps the real layer and passes the storage chain explicitly. */
function resolveNs(
  layer: Layer,
  target: unknown,
  chain: readonly Namespace[] | undefined,
): unknown {
  if (isData(target)) return readCell(layer, chain ? target : checkUnit(layer, target), chain);
  if (isResource(target)) {
    const rt = (target as unknown as { [resRtSym]: ResourceRuntime })[resRtSym];
    return chain ? rt.ctrl(layer, target, undefined, chain).resolve() : rt.resolve(layer, target);
  }
  if (isEdge(target)) return edgeValue(layer, target, chain ?? layer.ns);
  if (isCapsule(target)) return resolveCapsule(layer, target);
  return tagRequired(layer, target as Tag.Handle<unknown>, chain);
}

/** A namespaced controller is fresh so its explicit chain cannot leak through the layer cache. */
function controllerNs(
  layer: Layer,
  target: Data.Cell<unknown> | Resource.Handle<unknown> | Operation.Handle<unknown, unknown>,
  chain: readonly Namespace[] | undefined,
): unknown {
  if (isData(target)) return dataController(layer, target, chain);
  if (isResource(target))
    return (target as unknown as { [resRtSym]: ResourceRuntime })[resRtSym].ctrl(
      layer,
      target,
      undefined,
      chain,
    );
  return operationController(layer, target, undefined, chain);
}

/** Run an inline config (ADR 0037): a throwaway `Operation.Handle` through the operation
 * controller path — one handle + one controller per call, nothing cached in the layer
 * (no `nodeState`/`controllerOf` residue). `input` lands on `ctx.input`/`ctx.rawInput`
 * unchanged (no parse); `tags` open the run's child session exactly as for a declared
 * operation (ADR 0038). Discrimination is the brand only. A module function, so a handle builds
 * no closure for it. */
function runInline<R, I>(
  layer: Layer,
  inline: Scope.Inline<Scope.Depends, R, I>,
  call: Scope.Invocation<I> | undefined,
  receiver?: RunState,
): R | Promise<Awaited<R>> {
  /** A throwaway target straight into {@link startRun}: no handle edge, no controller, nothing
   * cached in the layer (no `nodeState`/`controllerOf` residue). The body's `input` is replayed
   * as the invocation's `input`, landing on `ctx.input`/`ctx.rawInput` unchanged (no parse — ADR
   * 0037); `tags` open the run's child session exactly as for a declared operation (ADR 0038).
   * Discrimination is the brand only. An inline is never exported, but an exported unit in its
   * `depends` needs its capsule (ADR 0121): {@link Capsules.inline} checks them once per root and
   * `depends` object. The target is born passed, so it has no shape change and no walk per call. */
  const depends = inline.depends ?? {};
  const target = {
    [operationSym]: true,
    label: inline.label ?? "inline",
    input: undefined,
    depends,
    run: inline.run,
    borrows: seesResource(depends),
    capsule: undefined,
    passed: checkInline(layer, inline.depends),
  } as unknown as Operation.Handle<R, I>;

  return startRun(layer, target, undefined, layer.ns, receiver, inline, call) as
    | R
    | Promise<Awaited<R>>;
}

class ScopeHandle implements Scope.Handle {
  declare protected layer: Layer;
  /** A root given capsules or a signal gets its own `ready` and `settled`, a `close` that runs
   * the close hooks, and, when set, `closed` and a `resolve` through the `resolve` hooks (ADR
   * 0051, 0085): see {@link extendHandle}. */
  declare ready: Promise<void>;
  declare settled: Promise<Scope.StartOutcome>;
  declare closed?: Promise<Scope.Result>;
  declare private releaser:
    | ((target: Data.Cell<unknown> | Resource.Handle<unknown>, ns?: unknown) => void)
    | undefined;
  constructor(layer: Layer) {
    this.layer = layer;
    this.ready = READY;
    this.settled = SETTLED;
    this.releaser = undefined;
  }
  private controllerOf(
    target: Data.Cell<unknown> | Resource.Handle<unknown> | Operation.Handle<unknown, unknown>,
  ): unknown {
    const layer = this.layer;
    const s = nodeState(layer, target);
    if (s.controller) return s.controller;

    checkUnit(layer, target);
    const ctl = controllerNs(layer, target, layer.ns);
    s.controller = ctl;
    return ctl;
  }
  controller<V, K extends Data.Key>(
    target: Data.Keyed<V, K>,
    ns?: Scope.NsArg,
  ): Scope.KeyedController<V, K>;
  controller<T>(target: Data.Cell<T>, ns?: Scope.NsArg): Scope.DataController<T>;
  controller<T>(target: Resource.Handle<T>, ns?: Scope.NsArg): Scope.ResourceController<T>;
  controller<T, I>(
    target: Operation.Handle<T, I>,
    ns?: Scope.NsArg,
  ): Scope.OperationController<T, I>;
  controller(
    target: Data.Cell<unknown> | Resource.Handle<unknown> | Operation.Handle<unknown, unknown>,
    ns?: Scope.NsArg,
  ): unknown {
    const layer = this.layer;
    ensureLive(layer);
    if (ns?.ns !== undefined) return controllerNs(layer, target, nsChainOf(ns.ns));
    if (target === layer.lastTarget && layer.closing === undefined) return layer.lastController;

    const ctl = this.controllerOf(target);
    layer.lastTarget = target;
    layer.lastController = ctl;

    return ctl;
  }
  resolve<T>(cell: Data.Cell<T>, ns?: Scope.NsArg): T;
  resolve<T>(view: Data.View<T>, ns?: Scope.NsArg): Data.Reader<T>;
  resolve<T>(res: Resource.Handle<T>, ns?: Scope.NsArg): Scope.ResourceValue<T>;
  resolve<T>(tag: Tag.Handle<T>, ns?: Scope.NsArg): T;
  /** A tag edge reads its bindings as bound (ADR 0020/0036, 0151): a unit in it stays a handle. */
  resolve<T>(edge: Edge<"all", Tag.Handle<T>>, ns?: Scope.NsArg): T[];
  resolve<T>(edge: Edge<"optional", Tag.Handle<T>>, ns?: Scope.NsArg): Tag.Presence<T>;
  resolve<T>(edge: Edge<"required", Tag.Handle<T>>, ns?: Scope.NsArg): T;
  /** Read what a capsule's `start` returned (ADR 0050): available once that capsule's start
   * settled (`NotResolved` before, or when the capsule is not installed on this scope). */
  resolve<T>(ext: Capsule.Binding<T>): T;
  /** A keyed read (ADR 0136) reads as its reader: one member or one part of the cell. */
  resolve<T>(read: Data.Read<T>): Data.Reader<T>;
  /** A keyed resource read (ADR 0150) reads as its reader: the entry for its config values. A read
   * whose kind is not known here reads the same way. */
  resolve<T>(read: Data.View<T> | Data.Read<T> | Data.Built<T>): Data.Reader<T>;
  resolve(
    target:
      | Data.Cell<unknown>
      | Resource.Handle<unknown>
      | Tag.Handle<unknown>
      | Edge<string, Tag.Handle<unknown>>
      | Data.View<unknown>
      | Data.Read<unknown>
      | Data.Built<unknown>
      | Capsule.Binding,
    ns?: Scope.NsArg,
  ): unknown {
    const layer = this.layer;
    if (layer.closed) return resolveHeld(layer, target, ns);
    ensureLive(layer);
    return resolveNs(layer, target, ns?.ns === undefined ? undefined : nsChainOf(ns.ns));
  }
  run<T, I>(op: Operation.Handle<T, I>, ...call: Scope.OwnedCall<I>): T | Promise<Awaited<T>>;
  run<T, I>(op: Operation.Handle<T, I>, ...call: Scope.CallArgs<I>): T;
  run<const D extends Scope.Depends = Record<string, never>, R = unknown, I = void>(
    inline: Scope.Inline<D, R, I>,
    ...call: Scope.OwnedInlineCall<I>
  ): R | Promise<Awaited<R>>;
  run<const D extends Scope.Depends = Record<string, never>, R = unknown, I = void>(
    inline: Scope.Inline<D, R, I>,
    ...call: Scope.InlineCall<I>
  ): R;
  run(op: unknown, call?: Scope.Invocation<unknown>): unknown {
    return this.start(op, undefined, call);
  }
  /** No controller and no record: a run on a session leaves nothing on its layer. */
  private start(
    op: unknown,
    caller: RunState | undefined,
    call: Scope.Invocation<unknown> | undefined,
  ): unknown {
    const layer = this.layer;
    ensureRunning(layer);
    return isOperation(op)
      ? startRun(layer, op, undefined, layer.ns, caller, op, call)
      : runInline(layer, op as Scope.Inline<Scope.Depends, unknown, unknown>, call, caller);
  }
  /** `settle` runs with the caller RECOVERED. */
  settle<T, I>(
    op: Operation.Handle<T, I>,
    ...call: Scope.OwnedCall<I>
  ): RunResult<Awaited<T>> | Promise<RunResult<Awaited<T>>>;
  settle<T, I>(op: Operation.Handle<T, I>, ...call: Scope.CallArgs<I>): Scope.Settled<T>;
  settle<const D extends Scope.Depends = Record<string, never>, R = unknown, I = void>(
    inline: Scope.Inline<D, R, I>,
    ...call: Scope.OwnedInlineCall<I>
  ): RunResult<Awaited<R>> | Promise<RunResult<Awaited<R>>>;
  settle<const D extends Scope.Depends = Record<string, never>, R = unknown, I = void>(
    inline: Scope.Inline<D, R, I>,
    ...call: Scope.InlineCall<I>
  ): Scope.Settled<R>;
  settle(op: unknown, call?: Scope.Invocation<unknown>): unknown {
    const layer = this.layer;
    const signal = call?.signal;
    try {
      return settledValue(layer, this.start(op, RECOVERED, call), signal);
    } catch (error) {
      return failedRun(layer, error, signal);
    }
  }
  createSession(options?: Scope.Options): Scope.Handle {
    return openSession(this.layer, options);
  }
  session<R>(fn: (scope: Scope.Handle) => R | PromiseLike<R>): Promise<R>;
  session<R>(options: Scope.Options, fn: (scope: Scope.Handle) => R | PromiseLike<R>): Promise<R>;
  session<R>(
    a: Scope.Options | ((scope: Scope.Handle) => R | PromiseLike<R>),
    b?: (scope: Scope.Handle) => R | PromiseLike<R>,
  ): Promise<R> {
    if (typeof a === "function") return runSession(this.layer, undefined, a);
    if (!b) {
      raise("InvalidDependency", { label: "session", reason: "session(options, fn) needs fn" });
    }
    return runSession(this.layer, a, b);
  }
  /** Safe to pass as `cells.forEach(scope.release)`; made on first read and then retained.
   * A non-namespace second argument, such as a forEach index, is a plain release. */
  get release(): (target: Data.Cell<unknown> | Resource.Handle<unknown>, ns?: unknown) => void {
    const layer = this.layer;
    return (this.releaser ??= (target, ns) =>
      releaseNode(layer, target, isNamespace(ns) ? ns : undefined));
  }
  get releaseNs(): (target: Data.Cell<unknown> | Resource.Handle<unknown>, ns?: unknown) => void {
    return this.release;
  }
  spans(): readonly Observe.Span[] {
    return this.layer.obs.history.slice();
  }
  get id(): number | undefined {
    return this.layer.sessionId;
  }
  get capsules(): readonly Capsule.Record[] {
    return this.layer.exts.lines ?? NO_LINES;
  }
  onClose(fn: () => void | PromiseLike<void>): void {
    ensureLive(this.layer);
    addDefer(this.layer, { fn: () => fn(), owned: undefined });
  }
  idle(): Promise<void> {
    return joinPending(this.layer);
  }
  /** `await using scope = createScope(...)` closes it at the block's end (TC39 dispose). */
  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }
  close(opts?: Scope.CloseOptions): Promise<Scope.Result> {
    return closeLayer(this.layer, !opts?.graceful, opts?.withData === true);
  }
}

/** Create a scope: the root of a layer chain that reads, controls, and runs cells, resources, tags, and operations. */
export function createScope(
  options: Scope.RootOptions & {
    readonly capsules: NonNullable<Scope.RootOptions["capsules"]>;
    readonly signal: AbortSignal;
  },
): Scope.Starting<Scope.RootHandle> & Pick<Scope.RootHandle, "closed">;

export function createScope(
  options: Scope.RootOptions & { readonly capsules: NonNullable<Scope.RootOptions["capsules"]> },
): Scope.Starting;

export function createScope(
  options: Scope.RootOptions & { readonly capsules?: undefined; readonly signal: AbortSignal },
): Scope.RootHandle;

export function createScope(
  options?: Scope.RootOptions & { readonly capsules?: undefined },
): Scope.Handle;

/** `capsules` may or may not be set (a variable, `dev ? [c] : undefined`): either type. */
export function createScope(
  options: Scope.RootOptions & { readonly signal: AbortSignal },
): Scope.RootHandle | (Scope.Starting<Scope.RootHandle> & Pick<Scope.RootHandle, "closed">);

export function createScope(options?: Scope.RootOptions): Scope.Handle | Scope.Starting;

function attachRootSignal(layer: Layer, plain: ScopeHandle, signal: AbortSignal): Scope.Handle {
  const closed = createQuiet<Scope.Result>();
  plain.closed = closed.done;
  const lifetime: RootLifetime = {};
  plain.close = (options = {}) => {
    lifetime.detach?.();
    if (!lifetime.closing) {
      lifetime.closing = closed.done;
      layer.swept = true;
      markSwept(layer);
      beginClosing(layer);
      ignoreRejection(
        closeLayer(layer, !options.graceful, options.withData === true)
          .then(() => layer.closing!)
          .then((ended) => {
            closed.wake(
              layer.errors.length
                ? { ...ended, teardownErrors: [...(ended.teardownErrors ?? []), ...layer.errors] }
                : ended,
            );
            layer.errors.length = 0;
          }),
      );
    }
    return closeWouldReenter(layer) ? ackClose(layer) : lifetime.closing;
  };
  listenForStop(plain, signal, lifetime);
  return plain;
}

export function createScope(options?: Scope.RootOptions): Scope.Handle | Scope.Starting {
  const { startTimeout = 10_000, capsules, signal } = options ?? {};
  if (!(startTimeout >= 0)) raise("BadStartTimeout", { timeout: startTimeout });

  const exts = readMany(capsules);
  if (exts.length === 0) {
    const layer = makeRootLayer(options);
    const plain = new ScopeHandle(layer);
    const root = signal === undefined ? plain : attachRootSignal(layer, plain, signal);
    return startingHandle(root, capsules);
  }
  const rt = (exts[0] as unknown as { [capsuleRtSym]: CapsuleRuntime })[capsuleRtSym];
  return rt.install(options, exts, signal, startTimeout, capsules, (opts) => {
    const layer = makeRootLayer(opts);
    return { layer, plain: new ScopeHandle(layer) };
  });
}

/** A node to release and the layer that owns it. Release and invalidation sit at the END of this
 * file on purpose: every top-level name takes a module slot in the bundle, and a slot above 255
 * needs a wider bytecode on each use. Cold code goes last so the hot paths keep the cheap slots:
 * add new hot-path names above this block. `pnpm validate` checks it (`scripts/check-slots.mjs`). */
type Affected = { node: Node; layer: Layer };

/** `settleRun` once the run returned: a value is `success`; a promise settles to one. */
function settledValue(
  layer: Layer,
  result: unknown,
  signal?: AbortSignal,
): RunResult<unknown> | Promise<RunResult<unknown>> {
  if (!isThenable(result)) return { status: "success", value: result };
  return Promise.resolve(result).then(
    (value): RunResult<unknown> => ({ status: "success", value }),
    (error: unknown) => failedRun(layer, error, signal),
  );
}

/** `settle`'s Result for what `run` threw or rejected with: a cancel reason on an aborted layer is
 * `cancelled`; anything else is `failed`. */
function failedRun(layer: Layer, error: unknown, signal?: AbortSignal): RunResult<never> {
  if (isCancel(layer, error) || (signal?.aborted && error === signal.reason)) {
    return { status: "cancelled", reason: error };
  }

  recover(layer, error);
  closeOrigin(error);

  const origin = originOf(error);
  const result: RunResult<never> = { status: "failed", error, kind: failureKind(error) };
  if (origin) result.origin = origin;

  return result;
}

/** Both close paths detach before publishing their outcome to a collecting parent. */
function detachLayer(layer: Layer): Layer | undefined {
  const entries = builtKept.get(layer);
  if (entries) {
    for (const entry of entries.values()) entry.unpark();
    entries.clear();
  }

  if (layer.links) detachNsLinked(layer, layer.links);
  layer.leave?.();
  const up = layer.up;
  up?.children.delete(layer);
  return up;
}

function beginClosing(root: Layer): void {
  visitTree(root, (layer) => layer.closeAbort?.abort(CLOSING_REASON));
}

/** Hand a closed layer's data on (ADR 0069). `withData` moves the store itself into the `Result`
 * as `data`: no copy, no filter. A session under `session` hooks keeps its store, presets, and tags
 * until the hooks return ({@link freeAfterHooks}); any other layer frees them now. */
function keepData(
  layer: Layer,
  ended: Scope.Result,
  hooks: SessionHooks | undefined,
  withData: boolean,
): Scope.Result {
  const kept = withData ? { ...ended, data: finalData(layer.nodes, layer.ns) } : ended;
  if (hooks?.state === 0) {
    hooks.state = 1;
    hooks.moved = withData;
  } else freeData(layer, withData);
  return kept;
}

/** A close can enter through a captured handle while a body is still synchronous. Register
 * these frames before the existing sweep and abort code sees the tree. */
function materializeActiveFrames(): void {
  for (let frame = activeTagged; frame; frame = frame.stack) materialize(frame);
}

/** A best-effort outcome for a re-entrant close ack before the layer has settled: whatever real state
 * is already known (a recorded failure, then an interrupted body), else success. */
function bestEffort(layer: Layer): Scope.Outcome {
  const failed = failureOf(layer);
  if (failed) return { status: "failed", error: failed.cause };
  return layer.cancelled ? { status: "cancelled" } : SUCCESS;
}

/** Free retained bindings; the empty-preset guard avoids an extra field on a grown frame. */
function clearBindings(layer: Layer): void {
  if (layer.presets !== undefined) layer.presets = undefined;
  layer.tags = undefined;
}

function propagateSweptOutcome(layer: Layer, up: Layer): void {
  for (const cause of layer.errors) addError(up, cause);
  /** A descendant's settled failure goes to a SEPARATE slot ranked BELOW the parent's OWN failure
   * (body/owned-work): a real owned-work failure must still beat a failure a child merely inherited
   * from the close request (a wished `failed` echoed back down and up). First descendant wins. */
  if (layer.failed && layer.caller === undefined) up.childError ??= layer.failed;
}

/** The slow half of {@link effectiveEntry}: walk the parents for a cell or a memo, then memoize
 * where it pays (see there). `self` is this layer's record, when it has one. */
function walkEntry(layer: Layer, self: NodeState | undefined, target: Data.Cell<unknown>): Entry {
  let hops = 0;
  let top = layer;
  for (let cur = layer.up; cur; cur = cur.up) {
    hops++;
    top = cur;

    const rec = cur.nodes.get(target);
    if (rec === undefined) continue;

    const found = rec.cell ?? rec.eff;
    if (found === undefined) continue;
    return memoEntry(layer, self, target, found, hops);
  }
  return freshEntry(layer, self, target, top, hops);
}

/** Memoize an entry where it pays (see {@link effectiveEntry}): on this layer's record when it
 * has one, on a fresh record when the entry sits two or more hops up, else nowhere.
 * The hop and lazy cuts change cache cost only; untouched frames keep reading through. */
function memoEntry(
  layer: Layer,
  self: NodeState | undefined,
  target: Data.Cell<unknown>,
  entry: Entry,
  hops: number,
): Entry {
  if (self !== undefined) self.eff = entry;
  else if (hops >= 2 && !layer.lazy) nodeState(layer, target).eff = entry;
  return entry;
}

/** No layer up the chain holds the cell: one entry with its initial value, memoized on the top
 * layer for everything under it, and on this layer when that pays. */
function freshEntry(
  layer: Layer,
  self: NodeState | undefined,
  target: Data.Cell<unknown>,
  top: Layer,
  hops: number,
): Entry {
  const fresh: Entry = { value: target.initial };
  nodeState(top, target).eff = fresh;
  return top === layer ? fresh : memoEntry(layer, self, target, fresh, hops);
}

function hookCanRead(layer: Layer): boolean {
  for (let owner = activeHookOwner; owner; owner = owner.up) {
    if (owner === layer) return !layer.aborted;
  }
  return false;
}

let activeHookOwner: Layer | undefined;

function createBorrows(): HeldBorrows {
  return { list: [] };
}

/** Call `done` after a defer drain: now when it stayed synchronous, else after its tail. */
function thenDone(tail: Promise<void> | undefined, done: () => void): Promise<void> | undefined {
  if (!tail) {
    done();
    return undefined;
  }
  const after = tail.then(done, done);
  ignoreRejection(after);
  return after;
}

/** Promotion retains identity and binds ancestors first, before a watcher, build, or pending
 * body becomes visible. A new child inherits any close already in flight (ADR 0028). */
function expandFrame(frame: Layer, up: Layer): void {
  materialize(up);
  frame.lazy = false;

  if (up.children === NO_CHILDREN) up.children = new Set();
  up.children.add(frame);

  if (up.swept) frame.swept = true;
  if (up.aborted) {
    frame.aborted = true;
    frame.reason = up.reason;
  }
}

/** A read on a closed scope (ADR 0069): while a session's data waits for its `session` hooks, a
 * data cell or a tag reads as it did before the close. A data cell reads the cells above it, never
 * a memo (see {@link dataController}). Anything else throws `Disposed`. */
function resolveHeld(layer: Layer, target: unknown, ns: Scope.NsArg | undefined): unknown {
  if (SESSION_HOOKS.get(layer)?.state !== 1 || isResource(target) || isCapsule(target)) {
    scopeClosed();
  }
  const chain = ns?.ns === undefined ? layer.ns : nsChainOf(ns.ns);
  return isData(target)
    ? effectiveEntryNs(layer, target, chain).value
    : resolveNs(layer, target, chain);
}

/** Extend the root's handle with the capsules' plumbing (ADR 0050, 0121): store one record per
 * installed capsule (the config reads use the handle as it is), set `close` to the close chain
 * (reverse order), then kick the start chain with the extended root. Cold path only: plain
 * scopes never enter. */
function extendHandle(
  layer: Layer,
  extended: ScopeHandle,
  exts: readonly Capsule.Binding[],
  signal: AbortSignal | undefined,
  startTimeout: number,
): Scope.Handle {
  if (layer.obs === DEFAULT_OBS) {
    layer.obs = makeObs(undefined, layer.clock);
  }

  const routes = layer.exts;
  const recs = (routes.recs = Capsules.records(extended, exts));
  routes.lines = exts.map((ext) => recs.get(ext)!.line);
  const { close: closing = [], resolve: resolvers } = routes;
  const closers = closing.toReversed();

  const { done: settled, wake: report } = createQuiet<Scope.StartOutcome>();
  /** `ready` is the twin of `settled` (ADR 0165): it rejects with what `settled` names. */
  const ready = settled.then((outcome) => {
    if (outcome.status === "failed") throw outcome.error;
    if (outcome.status === "cancelled") throw outcome.reason;
  });
  ignoreRejection(ready);

  const lifetime: RootLifetime = {};
  extended.ready = ready;
  extended.settled = settled;

  /** The root's one close promise: every `close()` answers it, and a root given a `signal`
   * shows it as `closed`. */
  const closed = createQuiet<Scope.Result>();
  if (signal) extended.closed = closed.done;

  extended.close = watchRootClose(layer, closed, closers, lifetime);
  if (resolvers) extended.resolve = resolveThrough(layer, resolvers);
  if (signal) listenForStop(extended, signal, lifetime);

  runStartChain(layer, extended, lifetime, report, startTimeout, signal);
  return extended;
}

/** Hooked calls select their owner before starting the hook chain. An owned call therefore
 * passes the same child through session hooks, run hooks, and the body, once each. An rpc stream
 * key's call is not owned: its reader outlives the call, so the stream keeps the call's signal
 * and tags (ADR 0169). A stream key runs only under rpc's run hook, so only this path checks. */
function runHookCall<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  inherited: readonly Namespace[] | undefined,
  caller: RunState | undefined,
  hookTarget: Operation.Handle<T, I> | Scope.Inline<Scope.Depends, T, I>,
  runs: readonly Capsule.Binding[],
  call: Scope.Invocation<I> | undefined,
): unknown {
  ensureRunning(layer, caller);
  checkUnit(layer, target);
  const chain = call?.ns === undefined ? inherited : nsChainOf(call.ns);
  const hooks = Capsules.inNs(layer, runs, chain);
  if (!hasCallSession(call) || streamKeys.has(target)) {
    return runHookChain(layer, target, up, chain, caller, hookTarget, hooks, call);
  }

  const result = runSessionWith(
    layer,
    { tags: call.tags, ns: chain },
    (child) => runHookChain(child, target, up, chain, undefined, hookTarget, hooks, call),
    caller,
    call.signal,
  );
  if (caller) track(layer, result, runFailure(layer, caller, call.signal));
  return result;
}

/** `run` that never throws: what `run` returns or resolves to is `success`, even under a forced
 * close (a program that catches SIGINT and exits 0 exits 0); what it throws goes to `failedRun`. */
function settleRun(
  layer: Layer,
  run: () => unknown,
  signal?: AbortSignal,
): RunResult<unknown> | Promise<RunResult<unknown>> {
  try {
    return settledValue(layer, run(), signal);
  } catch (error) {
    return failedRun(layer, error, signal);
  }
}

/** Enter a hook's access window, as {@link withHookAccess} does, without a thunk. */
function enterHookAccess(run: HookRun): typeof activeHookOwner {
  if (!run.live) raise("Disposed", { reason: "run is finished" });
  if (run.layer.aborted) throw run.layer.reason;

  const previous = activeHookOwner;
  activeHookOwner = run.layer;
  buildDepth++;
  return previous;
}

function invalidateResource(owner: Layer, target: Resource.Handle<unknown>, s: NodeState): void {
  if (s.owned) {
    unlinkInstance(s.owned, RELEASED);
    s.owned = undefined;
  }

  s.gen += 1;
  clearBuild(s);

  if (s.named) {
    for (const state of s.named.values()) {
      if (state.owned) unlinkInstance(state.owned, RELEASED);
      state.gen += 1;
      clearBuild(state);
      detachNsDependencies(state);
    }
    s.named = undefined;
  }

  detachDependent(owner, target);
  s.users = undefined;
}

/** Release and retained close data drop the same build references. */
function clearBuild(state: ResourceState): void {
  state.built = state.ready = state.failed = state.build = undefined;
}

/** Drop a cell's shadow (revert to inherited/initial) and edges without notifying watchers. */
function invalidateData(owner: Layer, target: Data.Cell<unknown>): void {
  const s = owner.nodes.get(target);
  if (s?.cell) {
    s.cell = undefined;
    invalidateEff(owner, target);
  }
  if (s) {
    s.cells = undefined;
    s.users = undefined;
    s.readers = undefined;
  }
}

function isSessionResource(node: Node): boolean {
  return isResource(node) && node.target === "session";
}

/** Root-owned nodes search the owner's whole subtree. A session resource searches only its owner. */
function queueDependents({ node, layer }: Affected, pending: Affected[]): void {
  const deep = !isSessionResource(node);
  const stack: Layer[] = [layer];
  while (stack.length) {
    const owner = stack.pop()!;
    const users = owner.nodes.get(node)?.users;
    if (users instanceof Set) {
      for (const target of users) pending.push({ node: target, layer: owner });
    } else if (users) pending.push({ node: users, layer: owner });
    if (deep) for (const child of owner.children) stack.push(child);
  }
}

/** Walk dependents from a node (iterative; keyed on node+owner so diamonds collapse while the same
 * handle in two sessions stays distinct) → every affected (node, owner), in release order. */
function collectAffected(target: Node, targetOwner: Layer): Affected[] {
  const seen = new Map<Node, Set<Layer>>();
  const order: Affected[] = [];
  const stack: Affected[] = [{ node: target, layer: targetOwner }];
  while (stack.length) {
    const item = stack.pop() as Affected;
    let owners = seen.get(item.node);
    if (!owners) {
      owners = new Set();
      seen.set(item.node, owners);
    }

    if (owners.has(item.layer)) continue;
    owners.add(item.layer);
    order.push(item);
    queueDependents(item, stack);
  }
  return order;
}

/** The instances a release unlinked on one layer. */
type Released = Set<ResourceInstance>;

/** Release a node and cascade to its dependents across owners. Two phases so a throwing/closing/
 * rebuilding callback can never strand a dependent or sweep up a fresh value: first collect every
 * affected instance and drop all their caches; then notify watchers and drain the hooks of those
 * instances (a rebuild's fresh hook belongs to another instance, so the drain leaves it — r10).
 * Owners drain DESCENDANTS-FIRST (ledger invariant 6: children before parents), each chained
 * after the prior via `prev`, so a dependency — always at a same-or-ancestor owner — tears down after
 * its dependents (and after that owner's full, incl. async, drain); within an owner it is reverse-
 * registration order. Each owner's drain waits for in-flight OPERATIONS borrowing its resources
 * (ADR 0026 Q2). */
function releaseNode(layer: Layer, target: Node, ns?: Namespace): void {
  ensureAccepting(layer);
  const targetOwner = isResource(target) ? ownerOf(layer, target) : layer;
  ensureAccepting(targetOwner);
  if (ns !== undefined) {
    if (isData(target)) releaseNamedData(targetOwner, target, ns);
    else if (target.target !== "scope") releaseNamedResource(targetOwner, target, ns);
    return;
  }

  const affected = new Map<Layer, Released>();
  const order = collectAffected(target, targetOwner);

  const rec = targetOwner.nodes.get(target);
  if (rec?.cells) {
    const seeds: NsResourceState[] = [];
    for (const entry of rec.cells.values()) seeds.push(...namedDataSeeds(rec, entry));
    collectNamedRelease(seeds, affected);
  }

  const dataReleased = invalidateAffected(order, affected);
  drainRelease(affected, () => {
    if (dataReleased && isData(target)) tell(target.label, () => flushCell(layer, target));
  });
}

function releaseNamedData(owner: Layer, target: Data.Cell<unknown>, ns: Namespace): void {
  const rec = owner.nodes.get(target);
  if (!rec?.cells) return;
  const entry = rec.cells.get(ns);
  if (!entry) return;

  const affected = collectNamedRelease(namedDataSeeds(rec, entry), new Map());
  rec.cells.delete(ns);
  rec.readers?.delete(entry);

  drainRelease(affected, () =>
    tell(target.label, () => flushInheritedNsWatchers(owner, target, ns)),
  );
}

function namedDataSeeds(rec: NodeState, entry: Entry): NsResourceState[] {
  return [...(rec.readers?.get(entry) ?? [])];
}

function releaseNamedResource(owner: Layer, target: Resource.Handle<unknown>, ns: Namespace): void {
  const state = owner.nodes.get(target)?.named?.get(ns);
  if (!state) return;
  const affected = collectNamedRelease([state], new Map());
  drainRelease(affected);
}

function drainRelease(affected: Map<Layer, Released>, notify?: () => void): void {
  try {
    notify?.();
  } finally {
    drainReleased(affected);
  }
}

function collectNamedRelease(
  pending: NsResourceState[],
  affected: Map<Layer, Released>,
): Map<Layer, Released> {
  while (pending.length) {
    const state = pending.pop()!;
    if (!isLiveNamedRelease(state)) continue;
    for (const dependent of state.users ?? []) pending.push(dependent);

    const released: Released = affected.get(state.layer) ?? new Set();
    if (state.owned) released.add(state.owned);
    affected.set(state.layer, released);

    unlinkNamedState(state);
  }
  return affected;
}

function isLiveNamedRelease(state: NsResourceState): boolean {
  return (
    !state.layer.closed &&
    !state.layer.closing &&
    state.layer.nodes.get(state.target)?.named?.get(state.key) === state
  );
}

const RELEASED: Scope.End = { status: "released" };

function unlinkNamedState(state: NsResourceState): void {
  const owned = state.owned;
  state.layer.nodes.get(state.target)?.named?.delete(state.key);
  detachNsDependencies(state);

  state.gen++;
  clearBuild(state);

  if (owned) unlinkInstance(owned, RELEASED);
}

function isHeld(owned: ResourceInstance): boolean {
  return owned.users > 0 || owned.busy || owned.borrows > 0;
}

/** A build that failed while it resolved its dependencies ran no factory, so nothing of it must
 * end before them (ADR 0063 d4): it gives back the holds it took, those after the first `kept`.
 * Left in place, such a hold could close a loop with a hold of a later build, and `close()`
 * would never resolve (ADR 0027). `kept` is undefined once the factory has its dependencies. A
 * release does not wait for its borrowers (ADR 0063, as built), so a dependency has no turn left. */
function giveBackHolds(owned: ResourceInstance | undefined, kept: number | undefined): void {
  if (kept === undefined || !owned?.needs) return;

  let at = 0;
  for (const dependency of owned.needs) {
    if (at++ < kept) continue;

    owned.needs.delete(dependency);
    dependency.users--;
    owned.layer.holds--;
    dependency.waits = false;
    readyToFinish.push(dependency);
  }
  drainReady();
}

/** The promise a release waits on: settles when the last borrow of `owned` ends. */
function idleOf(owned: ResourceInstance): Promise<void> {
  return (owned.idle ??= createQuiet()).done;
}

/** One promise that several waiters share, with the call that ends their wait. */
type Quiet<T = void> = { done: Promise<T>; wake: (value: T) => void };

function createQuiet<T = void>(): Quiet<T> {
  let wake: (value: T) => void = noop;
  const done = new Promise<T>((resolve) => (wake = resolve));
  return { done, wake };
}

/** Drain what a release unlinked on one layer, once the borrowers of those instances and the
 * drain of the layer before it settle. It takes their hooks off the layer only then: a factory
 * that still ran at the release can have registered one more. The layer tracks the drain, so a
 * close waits for all of it. */
function drainReleasedOwner(
  layer: Layer,
  built: Released,
  previous: Promise<void> | undefined,
): Promise<void> | undefined {
  const drain = (): Promise<void> | undefined => {
    const mine = (hook: DeferEntry): boolean => built.has(hook.owned as ResourceInstance);
    const hooks = layer.hooks.filter(mine);
    layer.hooks = layer.hooks.filter((hook) => !mine(hook));
    return drainInstances(layer, built, hooks, RELEASED);
  };
  const waits = [...built].filter((owned) => owned.borrows > 0).map(idleOf);
  /** None ends before the drain starts, also when its own borrower is done first. */
  for (const owned of built) owned.waits = true;
  const done =
    previous || waits.length ? Promise.allSettled([previous, ...waits]).then(drain) : drain();

  track(layer, done, noop);
  return done;
}

function drainReleased(affected: Map<Layer, Released>): void {
  let prev: Promise<void> | undefined;
  for (const [layer, entry] of byDepthDesc(affected)) prev = drainReleasedOwner(layer, entry, prev);
}

/** Affected owners deepest-first (descendants before ancestors): a released dependency lives at a
 * same-or-ancestor owner of its dependents, so this order tears dependents down before dependencies. */
function byDepthDesc(affected: Map<Layer, Released>): [Layer, Released][] {
  return [...affected].sort(([ownerA], [ownerB]) => layerDepth(ownerB) - layerDepth(ownerA));
}

function layerDepth(layer: Layer): number {
  let depth = 0;
  for (let cur = layer.up; cur; cur = cur.up) depth++;
  return depth;
}

/** Drop a resource's caches at its owner and collect the instances they held, BEFORE any cleanup
 * or watcher runs. */
function collectReleasedInstances(
  owner: Layer,
  target: Resource.Handle<unknown>,
  affected: Map<Layer, Released>,
): void {
  const state = nodeState(owner, target);
  const released: Released = affected.get(owner) ?? new Set();
  if (state.owned) released.add(state.owned);

  if (state.named) {
    for (const bucket of state.named.values()) {
      if (bucket.owned) released.add(bucket.owned);
    }
  }

  affected.set(owner, released);
  invalidateResource(owner, target, state);
}

function invalidateAffected(order: Affected[], affected: Map<Layer, Released>): boolean {
  let dataReleased = false;
  for (const { node, layer: owner } of order) {
    if (owner.closed || owner.closing) continue;
    if (isResource(node))
      (node as unknown as { [resRtSym]: ResourceRuntime })[resRtSym].rel(owner, node, affected);
    else {
      invalidateData(owner, node);
      dataReleased = true;
    }
  }
  return dataReleased;
}

/** Free a closed layer's data: its store, presets, and tags. The store is detached, not cleared;
 * a store `moved` into a `Result` keeps only what `data.get` reads ({@link keepCellsOnly}). An
 * unmoved store drops to the shared empty store, so a free allocates nothing. */
function freeData(layer: Layer, moved: boolean): void {
  if (moved) for (const s of layer.nodes.values()) keepCellsOnly(s);
  layer.nodes = moved ? new Map() : NO_NODES;
  layer.lastTarget = undefined;
  layer.lastController = undefined;
  clearBindings(layer);
}

/** A session's hooks returned (ADR 0069): free the data they could still read, or, when the close
 * has not finished yet, leave it to {@link keepData}. */
function freeAfterHooks(layer: Layer, hooks: SessionHooks): void {
  if (hooks.state === 1) freeData(layer, hooks.moved);
  hooks.state = 2;
}

/** Strip a node moved into a `Result` down to its `cell` and `cells`, all `data.get` reads.
 * Everything else would pin the closed layer after close: the torn-down resource `owned` (its
 * `layer` and defer closures), `named` and `readers` (owner layers), the
 * memoized `controller` closure over the layer, `watch` and `nsWatch` (user closures),
 * `users`, the build state (`built`, `ready`, `failed`, `build`), and the cached `eff`
 * and `prev` values (possibly a parent's). A default close's `nodes.clear()` drops it all. */
function keepCellsOnly(s: NodeState): void {
  clearBuild(s);
  s.eff =
    s.owned =
    s.users =
    s.controller =
    s.watch =
    s.prev =
    s.named =
    s.readers =
    s.nsWatch =
      undefined;
}

/** The store a `withData` close moved into its `Result` (ADR 0069), read through {@link ownEntry}. */
function finalData(
  nodes: Map<object, NodeState>,
  own: readonly Namespace[] | undefined,
): Scope.FinalData {
  return {
    get: <T>(cell: Data.Cell<T>, ns?: Scope.NsArg): Tag.Presence<T> => {
      const entry = ownEntry(nodes.get(cell), ns?.ns === undefined ? own : nsChainOf(ns.ns));
      return entry === undefined ? { present: false } : { present: true, value: entry.value as T };
    },
  };
}

/** The entry a controller picks at one layer, as {@link selectBucket} does: the ns chain's buckets
 * in order, then the default bucket. */
function ownEntry(
  rec: NodeState | undefined,
  chain: readonly Namespace[] | undefined,
): Entry | undefined {
  if (rec === undefined) return undefined;
  for (const key of chain ?? NO_ITEMS) {
    const bucket = rec.cells?.get(key);
    if (bucket !== undefined) return bucket;
  }
  return rec.cell;
}

export { isError };
export type { Errors } from "./errors";

/** A record that keeps a session's close on the full path: a built resource instance, default or
 * named, or a watcher, default or named. */
function busyRecord(state: NodeState): boolean {
  return (
    state.owned !== undefined ||
    state.named !== undefined ||
    state.watch !== undefined ||
    state.nsWatch !== undefined
  );
}

type ThenFn<R> = (
  this: unknown,
  resolve: (value: R | PromiseLike<R>) => void,
  reject: (reason?: unknown) => void,
) => unknown;

/** Adopt a thenable that is not a native promise into one, from the one `then` already read:
 * called in a microtask with the new promise's resolving functions, as the resolve-thenable job
 * behind `Promise.resolve` would call it. `queueMicrotask` puts the call on the same job queue
 * that job would use, in the same order, with no promise of its own to make. */
function adoptThenable<R>(raw: unknown, then: ThenFn<R>): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    queueMicrotask(() => {
      try {
        then.call(raw, resolve, reject);
      } catch (error) {
        reject(error);
      }
    });
  });
}

/** Every value bound to `target` in a layer's own tags, top first. */
function appendLayerTags(out: unknown[], cur: Layer, target: Tag.Handle<unknown>): void {
  if (cur.tags !== undefined) appendBindings(out, cur.tags, target);
}

/** Every value bound to `target` in `bindings`, in the order they were bound (#114): a layer
 * keeps its registration order; only the layers go nearest first. A single read still takes the
 * last binding, so a later one overrides. */
function appendBindings(
  out: unknown[],
  tags: readonly Tag.Binding<unknown>[],
  target: Tag.Handle<unknown>,
): void {
  for (const binding of tags) if (binding.tag === target) out.push(binding.value);
}

/** Wrap a session's whole life in the capsules' `session` onion (ADR 0051): registration order,
 * first is outermost. `run` is the session's own life — run the body, force-close, keep the body's
 * value beside the close `Result` — so `next()` resolves with whatever `closeLayer` produced (never
 * rejects, ADR 0027). Code before `await next()` runs right after the child layer exists, before any
 * work in it; code after runs after the close settled. Each level reports the hook's own return as
 * its `ended` (the onion may transform it, like `close`); the body's `result` threads through from
 * the innermost `run`. A hook that skips `next()` observes only: the session's own life still runs
 * (`ensure`), only the skipping hook's `result` is the body's, not a substitute. A throwing hook
 * rejects the session with its error — hooks must not throw; when both the hook and the life fail,
 * the hook's error wins. The life runs at most once per session no matter how many hooks call
 * `next()` (`ensure` memo). */
function sessionThrough(
  session: readonly Capsule.Binding[],
  handle: Scope.Handle,
  owner: Layer,
  run: () => Promise<{ result: unknown; ended: Scope.Result }>,
): Promise<{ result: unknown; ended: Scope.Result }> {
  let life: Promise<{ result: unknown; ended: Scope.Result }> | undefined;
  const ensure = (): Promise<{ result: unknown; ended: Scope.Result }> => (life ??= run());
  const at = (index: number): Promise<{ result: unknown; ended: Scope.Result }> => {
    if (index >= session.length) return ensure();
    const ext = session[index];

    /** The inner life this hook observes: memoized so calling `next()` twice still runs the
     * session once, and so a hook that skips `next()` leaves `inner` unset for `ensure` below. */
    let inner: Promise<{ result: unknown; ended: Scope.Result }> | undefined;
    const next = (): Promise<Scope.Result> => (inner ??= at(index + 1)).then(({ ended }) => ended);

    let outcome: Promise<Scope.Result>;
    try {
      outcome = ext.hooks!.session!(
        hookEvent({ kind: "session", handle, next }, owner, ext, owner.ns),
      );
    } catch (error) {
      const done = inner ?? ensure();
      ignoreRejection(done);
      return done.then(() => {
        throw error;
      });
    }

    return outcome.then(
      (ended) => (inner ?? ensure()).then(({ result }) => ({ result, ended })),
      (hookError: unknown) => {
        ignoreRejection(inner ?? ensure());
        throw hookError;
      },
    );
  };
  return at(0);
}

/** `settle` received `error`: each stuck panic on its cause chain is recovered (Go's `recover`). */
function recover(layer: Layer, error: unknown): void {
  const panics = layer.panics;
  if (panics === undefined) return;
  const chain = causesOf(error);
  const left = panics.filter((panic) => !chain.includes(panic));
  layer.panics = left.length === 0 ? undefined : left;
}

/** A layer's own closing signal, as Go's context keeps one per child: the parent's close walks its
 * children ({@link beginClosing}), so no signal follows another. A first read under a close that
 * already began is aborted at once. Unread layers keep no signal state. */
function closingOf(layer: Layer): AbortSignal {
  materialize(layer);
  if (layer.closeAbort) return layer.closeAbort.signal;

  const stop = (layer.closeAbort = new AbortController());
  for (let owner: Layer | undefined = layer; owner; owner = owner.up) {
    if (owner.closed || owner.closing || owner.swept) stop.abort(CLOSING_REASON);
  }
  return stop.signal;
}

/** Run the capsules' `start` onion (ADR 0050): registration order, first is outermost. Each
 * start's returned value (awaited) is stored per capsule; the records flip `settled` only when
 * that capsule's start settled. A rejected start records the layer failure (so a later close
 * settles `failed`), closes through the current handle, and rejects `ready` with the same error
 * only after that close ends. The first cause wins: after a stop signal or a close, the error
 * is dropped (ADR 0165 d2). Close claims startup at once; one microtask lets the close handler
 * retain cleanup before startup joins it. */
function runStartChain(
  layer: Layer,
  scope: Scope.Handle,
  lifetime: RootLifetime,
  report: (outcome: Scope.StartOutcome) => void,
  timeout: number,
  signal: AbortSignal | undefined,
): void {
  const starters = layer.exts.start;
  if (!starters) return report(STARTED);

  const pending = new Set<Capsule.Binding>();
  /** A first tap stays direct; only another tap creates the fan-out. */
  const tap = (config: Observe.Config): void => {
    if (!lifetime.stopStart) raise("LateTap", {});

    const obs = layer.obs;
    const taps = obs.taps;
    const next = makeObs(config, layer.clock);
    if (!taps.length) {
      Object.assign(obs, next);
      return;
    }

    taps.push(config);
    obs.level = Math.min(obs.level, next.level);
    obs.limit = Math.max(obs.limit, next.limit);

    obs.on ||= next.on;
    obs.export = (span) => {
      for (const tap of taps) {
        const sink = tap.export;
        if (sink) isolate(() => sink(span));
      }
    };
    if (obs.log || next.log) {
      obs.log = (line) => {
        for (const tap of taps) {
          const sink = tap.log;
          if (sink && line.level >= (tap.level ?? 0)) isolate(() => sink(line));
        }
      };
    }
  };
  /** After a stop or a timeout, no hook starts and `next()` rejects: no after-work runs. */
  const stopped = (): void => {
    if (signal?.aborted || stop.signal.aborted) throw CLOSING_REASON;
  };
  const at = async (index: number): Promise<void> => {
    if (index >= starters.length) return;
    stopped();
    const ext = starters[index];
    let inner: Promise<void> | undefined;
    const next = (): Promise<void> => {
      if (inner) return inner;
      inner = at(index + 1).then(stopped);
      ignoreRejection(inner);
      return inner;
    };

    pending.add(ext);
    try {
      const rec = Capsules.recordOf(layer, ext);
      const own = Capsules.span(layer, rec, "start");
      try {
        rec.value = await ext.hooks.start!(
          hookEvent({ kind: "start", next, tap }, layer, ext, Capsules.chainOf(layer, ext), own),
        );
      } catch (error) {
        closeSpan(layer.obs, own, "failed", error);
        throw error;
      }
      closeSpan(layer.obs, own, "ok");
      rec.settled = true;
    } finally {
      pending.delete(ext);
    }
    if (inner === undefined) await next();
  };
  const stop = new AbortController();
  const claim = (): boolean => {
    if (!lifetime.stopStart) return false;
    lifetime.stopStart = undefined;
    stop.abort(CLOSING_REASON);
    return true;
  };
  /** The first cause that ends the start wins (ADR 0165 d2). A stop signal that came first, and
   * that no close claimed, is that cause. A later error, timeout, or close is dropped: it neither
   * fails `closed` nor joins its `teardownErrors`. */
  const end = async (error: unknown, closing = false): Promise<void> => {
    if (!claim()) return;
    return signal?.aborted ? finish(signal.reason, true) : finish(error, closing);
  };
  /** Close the claimed start, then report its cause: `ready` rejects with it. */
  const finish = async (cause: unknown, cancelled: boolean): Promise<void> => {
    if (cancelled) await Promise.resolve();
    else layer.failed ??= { cause };

    try {
      await (lifetime.closing ?? layer.closing ?? scope.close());
    } finally {
      report(
        cancelled ? { status: "cancelled", reason: cause } : { status: "failed", error: cause },
      );
    }
  };
  /** A close claims the start. It is forced when a stop signal came first (ADR 0134 d2). */
  lifetime.stopStart = () => {
    ignoreRejection(end(CLOSING_REASON, true));
    return signal?.aborted === true;
  };
  if (timeout > 0 && timeout !== Infinity) {
    try {
      ignoreRejection(
        layer.clock.sleep(Math.min(timeout, 2 ** 31 - 1), stop.signal).then(() => {
          let label = "";
          for (const ext of pending) label = ext.label;
          return end(makeError("StartTimeout", { label }));
        }, noop),
      );
    } catch (error) {
      void error;
    }
  }
  ignoreRejection(
    at(0).then(
      () => {
        /** A stop signal cut the start short: `end` reports its reason, unless a close claimed it. */
        if (signal?.aborted) return end(undefined);
        if (claim()) report(STARTED);
      },
      (error: unknown) => end(error),
    ),
  );
}

/** Run access uses the run's trace and borrow set. Other hooks own their cleanup at their
 * session; root start and close use the root. Reads bypass the root-only resolve onion. `load`,
 * `run`, and `settle` reach units from this context only (ADR 0121). */
class HookCtx implements Capsule.Ctx {
  declare readonly ns: readonly Namespace[] | undefined;
  declare protected layer: Layer;
  declare private ext: Capsule.Binding;
  declare private rec: ExtRec | undefined;
  declare private flight: HookRun | undefined;
  declare private loader: Capsule.Load | undefined;
  declare private runner: Capsule.Run | undefined;
  declare private settles: Capsule.Settle | undefined;
  declare private opener: Capsule.Session | undefined;
  declare private clean: Resource.Ctx["defer"] | undefined;
  declare private raiser: Resource.Ctx["raise"] | undefined;
  declare private logs: Observe.Logger | undefined;
  /** A start or close hook's own span (ADR 0187): it parents the hook's runs and logs while open. */
  declare private own: SpanImpl | undefined;
  constructor(owner: Layer, ext: Capsule.Binding, chain = owner.ns, run?: HookRun, own?: SpanImpl) {
    this.layer = owner;
    this.ext = ext;
    this.ns = chain;
    this.flight = run;
    this.own = own;
  }

  /** The capsule's name on this root: its label, or `label[n]` when taken again (ADR 0187). */
  get label(): string {
    return this.record.line.label;
  }
  get clock(): Clock.Handle {
    return this.layer.clock;
  }
  get random(): Random.Handle {
    return this.layer.random;
  }
  get config(): Capsule.ConfigOf<Scope.Config> {
    return this.record.config as Capsule.ConfigOf<Scope.Config>;
  }
  /** This capsule's record on the root: found once per event. */
  private get record(): ExtRec {
    return (this.rec ??= Capsules.recordOf(this.layer, this.ext));
  }
  /** Hook tools can precede input parsing. Only `next()` admits the input; both contexts share
   * the same span and ordered cleanup list once a body starts. */
  private get ctx(): OperationCtx<unknown> | undefined {
    const run = this.flight;
    if (run === undefined) return undefined;
    return (run.ctx ??= new OperationCtx(
      run.layer,
      { label: run.label, input: undefined },
      run.call,
      run.span,
      this.ns,
    ));
  }
  private use<T>(fn: () => T): T {
    return this.flight === undefined ? fn() : withHookAccess(this.flight, fn);
  }
  get load(): Capsule.Load {
    return (this.loader ??= ((
      unit: Resource.Handle<unknown> | Data.Cell<unknown> | Data.View<unknown>,
      meta: Capsule.Meta,
      options?: Capsule.LoadOptions,
    ): unknown => {
      Capsules.note(this.record, unit, meta);
      const chain = options?.ns === undefined ? this.ns : nsChainOf(options.ns);
      if (isData(unit)) return this.use(() => this.cellControl(unit, chain));
      if (isReader(unit)) {
        return this.use(() => Capsules.reader(this.cellControl(Capsules.cellOf(unit), chain)));
      }
      try {
        return Promise.resolve(this.use(() => this.readResource(unit, chain)));
      } catch (error) {
        return Promise.reject(error);
      }
    }) as Capsule.Load);
  }
  /** A resource's value as this hook reaches it: built on first read, held for a run's life. */
  protected readResource(
    target: Resource.Handle<unknown>,
    chain: readonly Namespace[] | undefined,
  ): unknown {
    const run = this.flight;
    if (run === undefined) {
      if (this.layer.closed) return resolveHeld(this.layer, target, undefined);
      return resourceController(this.layer, target, undefined, chain).resolve();
    }

    const selected: SelectedResource = (owner, target, state) =>
      addBorrow(instanceOf(owner, target, state), (run.held ??= createBorrows()));
    const value = resourceSlot(this.layer, target, run.span, chain, selected);
    return resourceState(this.layer, target, chain)?.ready ?? value;
  }
  /** Not named `cell`: a write event's own `cell` field would hide it. */
  private cellControl(
    target: Data.Cell<unknown>,
    chain: readonly Namespace[] | undefined,
  ): Scope.DataController<unknown> {
    ensureOpen(this.layer);
    Capsules.check(this.layer, target);
    const controller = dataController(this.layer, target, chain);
    if (this.flight === undefined) return controller;
    return {
      get: () => this.use(() => controller.get()),
      set: (value) => this.use(() => controller.set(value)),
      update: (fn) => this.use(() => controller.update(fn)),
      watch: (listener) => this.use(() => controller.watch(listener)),
    };
  }
  /** Run straight through the run path, as a controller's `run` would, without making one. */
  protected invoke(
    op: Operation.Handle<unknown, unknown>,
    call: Scope.Invocation<unknown> | undefined,
    caller: RunState | undefined,
    from?: SpanImpl,
  ): unknown {
    const flight = this.flight;
    if (flight === undefined) return this.dispatch(op, call, caller, from);
    return withHookAccess(flight, () => this.dispatch(op, call, caller));
  }
  /** The run path a controller's `run` takes, for this hook's owner and namespace. `from` is the
   * start or close span of a worker run: the run goes on after the hook, so it is the root of a
   * new trace that links `from` (ADR 0196). */
  private dispatch(
    op: Operation.Handle<unknown, unknown>,
    call: Scope.Invocation<unknown> | undefined,
    caller: RunState | undefined,
    from?: SpanImpl,
  ): unknown {
    const layer = this.layer;
    const own = from === undefined && this.own?.end === undefined ? this.own : undefined;
    const span = this.flight?.span ?? own;

    capCurrent = this.ext.label;
    capLinked = from;
    try {
      const runs = layer.exts.run === undefined ? null : Capsules.hooksFor(layer.exts, "run", op);
      if (runs === null) return runOnce(layer, op, span, this.ns, caller, false, call);
      return runHookCall(layer, op, span, this.ns, caller, op, runs, call);
    } finally {
      capCurrent = capLinked = undefined;
    }
  }
  get run(): Capsule.Run {
    return (this.runner ??= ((
      op: Operation.Handle<unknown, unknown>,
      call: Scope.Invocation<unknown>,
      meta: Capsule.Meta,
    ): Promise<unknown> => {
      Capsules.note(this.record, op, meta);
      try {
        const from = meta.role === "worker" ? this.own : undefined;
        return Promise.resolve(this.invoke(op, call, this.ctx, from));
      } catch (error) {
        return Promise.reject(error);
      }
    }) as Capsule.Run);
  }
  get settle(): Capsule.Settle {
    return (this.settles ??= ((
      op: Operation.Handle<unknown, unknown>,
      call: Scope.Invocation<unknown>,
      meta: Capsule.Meta,
    ): Promise<unknown> => {
      Capsules.note(this.record, op, meta);
      return Promise.resolve(
        settleRun(this.layer, () => this.invoke(op, call, RECOVERED), call.signal),
      );
    }) as Capsule.Settle);
  }
  get session(): Capsule.Session {
    return (this.opener ??= (options, meta) => {
      const line = Capsules.opens(this.record, meta);
      const handle = this.use(() => openSession(this.layer, this.reach(options)));
      line.opened++;
      return handle;
    });
  }
  /** A session's options with this hook's namespace and trace filled in where the caller named
   * none; a run hook's trace parents the session's spans on the run's span. */
  private reach(options: Scope.Options): Scope.Options {
    const span = this.flight?.span;
    const trace =
      options.trace !== undefined || span === undefined
        ? options.trace
        : { traceId: span.traceId, parentSpanId: span.spanId, sampled: span.sampled };
    return { ...options, ns: options.ns ?? this.ns, trace };
  }
  get defer(): Resource.Ctx["defer"] {
    return (
      this.ctx?.defer ?? (this.clean ??= (fn) => addDefer(this.layer, { fn, owned: undefined }))
    );
  }
  get obs(): Observe.Ctx {
    return this.ctx?.obs ?? obsCtx(this.layer, this.own);
  }
  /** A hook's lines carry its capsule's label; a run hook's also sit on its run's span. */
  get log(): Observe.Logger {
    return this.layer.obs.log
      ? (this.logs ??= logFor(this.layer.obs, this.flight?.span ?? this.own, this.ns, this.label))
      : noop;
  }
  get raise(): Resource.Ctx["raise"] {
    return (this.raiser ??= (kind, payload) => raiseFrom(this.ctx ?? this, kind, payload));
  }
  get closing(): AbortSignal {
    return closingOf(this.layer);
  }
  get signal(): AbortSignal {
    return signalOf(this.layer);
  }
}

/** The close hook's event (ADR 0121, X3): `load` reads only units already built on the root,
 * and raises `Disposed` once the hook called `next()`, which releases them. */
class CloseEvent extends HookCtx {
  declare readonly kind: "close";
  declare readonly options: Scope.CloseOptions;
  declare readonly next: () => Promise<Scope.Result>;
  declare private released: boolean;
  constructor(
    owner: Layer,
    ext: Capsule.Binding,
    options: Scope.CloseOptions,
    next: () => Promise<Scope.Result>,
    own: SpanImpl | undefined,
  ) {
    super(owner, ext, Capsules.chainOf(owner, ext), undefined, own);
    this.kind = "close";
    this.options = options;
    this.released = false;
    this.next = () => {
      this.released = true;
      return next();
    };
  }

  /**
   * A graceful close hook's run, before `next()`, is the owner's own last work (#78): as a Go
   * `Shutdown` hook or a Spring `@PreDestroy` uses its parts before they stop. It enters as a
   * hook does, so the closing root takes it; outside calls stay refused. A forced close stops
   * work now (ADR 0028), and after `next()` the root is released: both raise `Disposed`.
   */
  protected override invoke(
    op: Operation.Handle<unknown, unknown>,
    call: Scope.Invocation<unknown> | undefined,
    caller: RunState | undefined,
    from?: SpanImpl,
  ): unknown {
    if (this.released || !this.options.graceful) scopeClosed();

    const previous = activeHookOwner;
    activeHookOwner = this.layer;
    try {
      return super.invoke(op, call, caller, from);
    } finally {
      activeHookOwner = previous;
    }
  }

  protected override readResource(
    target: Resource.Handle<unknown>,
    chain: readonly Namespace[] | undefined,
  ): unknown {
    if (this.released) raise("Disposed", { reason: "unit is released" });

    const built = resourceState(this.layer, target, chain);
    if (built?.built === undefined) raise("Disposed", { reason: "unit is not built" });
    return built.ready ?? built.built.value;
  }
}

type Verb = (...args: unknown[]) => unknown;

/** What every face of one root shares: whether its start ended, its `ready`, and the root's
 * `settled`. */
type Gate = {
  open: boolean;
  readonly ready: Promise<Scope.Handle>;
  readonly settled: Promise<Scope.StartOutcome>;
};

/** A start that succeeds, and a scope with no capsules: settled at once (ADR 0165). Declared in
 * this end block so the hot helpers above keep one-byte V8 slots (`scripts/check-slots.mjs`). */
const STARTED: Scope.StartOutcome = { status: "success", handle: undefined };
const SETTLED: Promise<Scope.StartOutcome> = Promise.resolve(STARTED);

/** A face's `settled`: the root's outcome, with the handle the face's `ready` gives (ADR 0165). */
function settledAs(gate: Gate, handle: Scope.Handle): Promise<Scope.StartOutcome<Scope.Handle>> {
  return gate.settled.then((outcome) =>
    outcome.status === "success" ? { status: "success", handle } : outcome,
  );
}

/** Call `target[verb]` at once after start, else once start ends. Always a promise. */
function later(gate: Gate, target: object, verb: string, args: unknown[]): Promise<unknown> {
  const own = target as Record<string, Verb>;
  if (!gate.open) {
    const call = (): unknown => own[verb](...args);
    return gate.ready.then(call, call);
  }

  try {
    return Promise.resolve(own[verb](...args));
  } catch (error) {
    return Promise.reject(error);
  }
}

/** Whether `scope` is a root given `capsules`, still in its starting type (ADR 0128). A binding
 * such as React's provider reads it to wait for `ready` before it hands out a sync handle. */
const startingSym = Symbol("starting");
export function isStarting(scope: Scope.Handle | Scope.Starting): scope is Scope.Starting {
  return typeof scope === "object" && scope !== null && startingSym in scope;
}

/**
 * The typestate face over `target`: a root given `capsules`, or a session made on a face
 * (ADR 0128). Each call is a promise. Before start ends it waits for every start, then calls the
 * started handle: after a failed start or a close, that call meets the closed scope (`Disposed`;
 * `settle` resolves to its result). After start it calls at once. `ready` resolves to the started
 * handle, whose sync calls stay sync. The rest forwards to `target`, `close` included, so a
 * replaced `close` lands where a failed start calls it (ADR 0085). A class, so every face
 * shares one V8 shape.
 */
class StartingFace {
  readonly [startingSym] = true;
  declare readonly ready: Promise<Scope.Handle>;
  declare readonly settled: Promise<Scope.StartOutcome<Scope.Handle>>;
  declare protected target: Scope.Handle;
  declare private gate: Gate;
  declare private closer: Scope.Handle["close"] | undefined;
  constructor(target: Scope.Handle, ready: Promise<Scope.Handle>, gate: Gate) {
    this.target = target;
    this.ready = ready;
    this.settled = settledAs(gate, target);
    this.gate = gate;
    this.closer = undefined;
  }
  run(...args: unknown[]): Promise<unknown> {
    return later(this.gate, this.target, "run", args);
  }
  settle(...args: unknown[]): Promise<unknown> {
    return later(this.gate, this.target, "settle", args);
  }
  session(...args: unknown[]): Promise<unknown> {
    return later(this.gate, this.target, "session", args);
  }
  createSession(options?: Scope.Options): StartingFace {
    const made = this.target.createSession(options);
    const started = this.gate.ready.then(() => made);
    ignoreRejection(started);
    return new StartingFace(made, started, this.gate);
  }
  controller(...args: unknown[]): unknown {
    const control = (this.target.controller as Verb)(...args) as Record<"run" | "settle", Verb>;
    if (!isOperation(args[0])) return control;

    const gate = this.gate;
    return {
      run: (...call: unknown[]) => later(gate, control, "run", call),
      settle: (...call: unknown[]) => later(gate, control, "settle", call),
    };
  }
  resolve(...args: unknown[]): unknown {
    return (this.target.resolve as Verb)(...args);
  }
  onClose(fn: () => void | PromiseLike<void>): void {
    this.target.onClose(fn);
  }
  spans(): readonly Observe.Span[] {
    return this.target.spans();
  }
  idle(): Promise<void> {
    return this.target.idle();
  }
  get release(): Scope.Handle["release"] {
    return this.target.release;
  }
  get releaseNs(): Scope.Handle["releaseNs"] {
    return this.release;
  }
  get capsules(): readonly Capsule.Record[] {
    return this.target.capsules;
  }
  get id(): number | undefined {
    return this.target.id;
  }
  /** A root's `close` is its own closure; a session's is a method, so bind it to the session. */
  get close(): Scope.Handle["close"] {
    const target = this.target;
    if (!Object.hasOwn(target, "close")) return (this.closer ??= target.close.bind(target));

    return target.close;
  }
  set close(close: Scope.Handle["close"]) {
    this.target.close = close;
  }
  [Symbol.asyncDispose](): Promise<void> {
    return this.target[Symbol.asyncDispose]();
  }
}

/** The face of a root given a `signal`: only it has `closed`. */
class SignalFace extends StartingFace {
  get closed(): Promise<Scope.Result> {
    return (this.target as Scope.RootHandle).closed;
  }
}

/** A root given `capsules` gets its starting face (ADR 0128); a root given none returns as is. */
function startingHandle(
  root: Scope.Handle,
  capsules: Scope.RootOptions["capsules"],
): Scope.Handle | Scope.Starting {
  if (capsules === undefined) return root;

  const ready = root.ready.then(() => {
    gate.open = true;
    return root;
  });
  const gate: Gate = { open: false, ready, settled: root.settled };
  ignoreRejection(ready);
  const Face = "closed" in root ? SignalFace : StartingFace;
  return new Face(root, gate.ready, gate) as unknown as Scope.Starting;
}

/** A child session of `up`. Under `session` hooks it runs their chain (ADR 0051): the layer's
 * route says so, so a session made under a session stays wrapped. Else it is a bare child. */
function openSession(up: Layer, options: Scope.Options | undefined): Scope.Handle {
  const session = up.exts.session;
  if (session !== undefined) return up.exts.capRt!.wrapSession(up, options, session);

  ensureAccepting(up);
  return new ScopeHandle(makeLayer(up, options));
}

/** A bare session wrapped in the `session` chain: the onion starts NOW (before-code runs right after
 * the child layer exists, before any work in it); `next()` settles with the structural close's
 * `Result` however the session closes — through this handle's `close`, or felled by its parent's
 * close cascade (`closeLayer` settles the registered resolver via the side table). `close()` joins
 * the teardown first, then reports the chain's outcome (hook returns win, hook throws propagate,
 * unlike root close hooks, whose returns cannot replace Core's outcome). */
function wrapSession(
  up: Layer,
  options: Scope.Options | undefined,
  session: readonly Capsule.Binding[],
): Scope.Handle {
  ensureAccepting(up);
  const child = makeLayer(up, options);
  const next = createQuiet<Scope.Result>();
  const hooks: SessionHooks = { settle: next.wake, state: 0, moved: false };
  SESSION_HOOKS.set(child, hooks);

  const base = new ScopeHandle(child);
  const outcome = sessionThrough(session, base, child, () =>
    next.done.then((ended) => ({ result: undefined, ended })),
  ).finally(() => freeAfterHooks(child, hooks));
  ignoreRejection(outcome);

  /** The handle the caller gets: its `close` joins the teardown, then the chain's outcome. */
  const handle = new ScopeHandle(child);
  handle.close = (opts) =>
    closeLayer(child, !opts?.graceful, opts?.withData === true).then(() =>
      outcome.then(({ ended }) => ended),
    );
  return handle;
}

/** Once per root, so these names sit below the hot block (perf/session-slots). */
const NO_EXTS: ExtRoutes = {
  capRt: undefined,
  run: undefined,
  write: undefined,
  session: undefined,
  start: undefined,
  close: undefined,
  resolve: undefined,
  recs: undefined,
  governed: undefined,
};

/** The one sanctioned real-clock read (ADR 0034). `scripts/check-ambient.mjs` skips the reads
 * inside a declaration tagged `@ambientSource`, and only there.
 *
 * @ambientSource */
const systemClock: Clock.Handle = {
  currentTimeMillis: () => Date.now(),
  currentTimeNanos: () =>
    nanosFromMillis(performance.timeOrigin) + nanosFromMillis(performance.now()),
  sleep: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const onAbort = (): void => {
        clearTimeout(id);
        reject(signal!.reason);
      };
      const id = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    }),
};

/** Span and log times read `observe.clock` if set, else the scope's ambient clock, so a test clock
 * freezes them too (ADR 0034). */
function makeObs(config: Observe.Config | undefined, clock: Clock.Handle): Obs {
  const c = config ?? {};
  const limit = c.history ?? 0;
  return {
    taps: config ? [config] : [],
    on: !!c.export || limit > 0,
    clock: c.clock ?? (() => clock.currentTimeMillis()),
    export: c.export,
    limit,
    history: [],
    log: c.log,
    level: c.level ?? 0,
    id: 1,
    lastSessionId: 0,
  };
}

/** Observation off: no span opens and no log line is written, so nothing reads its clock. */
const DEFAULT_OBS: Obs = makeObs(undefined, systemClock);

function makeRootLayer(options: Scope.Options | undefined): Layer {
  const clock = options?.clock ?? systemClock;
  const obs = options?.observe ? makeObs(options.observe, clock) : DEFAULT_OBS;
  return layerRecord(
    undefined,
    options,
    obs,
    clock,
    options?.random ?? systemRandom.source,
    NO_EXTS,
  );
}

/** A root's routes, before a capsule has a record: {@link extendHandle} adds the records and
 * the lines, since a record's config reads need `placed`. */
function readExtRoutes(exts: readonly Capsule.Binding[], placed: ExtRoutes["placed"]): ExtRoutes {
  const routes: ExtRoutes = { ...NO_EXTS, placed };
  for (const key of capHookNames) {
    for (const ext of exts) {
      if (ext.hooks?.[key]) (routes[key] ??= []).push(ext);
    }
  }
  return routes;
}

/** Only the capsule path owns this state. The first close includes the hooks' after-work;
 * a start failure joins it, and a stop request never starts another close (ADR 0085). */
type RootLifetime = {
  /** Claims a start under way; true when a stop signal came first, so the close is forced. */
  stopStart?: () => boolean;
  closing?: Promise<Scope.Result>;
  detach?: () => void;
};

/** Retain the first close before callbacks. Hooks keep onion order but cannot skip cleanup
 * or replace Core's Result; their throws become teardown errors (ADR 0085). The first close runs
 * the hooks once and its mode wins, even when a defer calls it (ADR 0104, 0029 d1); a re-entrant
 * call gets {@link ackClose}, while the hooks' `next()` gets Core's real close. */
function watchRootClose(
  layer: Layer,
  closed: Quiet<Scope.Result>,
  closers: readonly Capsule.Binding[],
  lifetime: RootLifetime,
): Scope.Handle["close"] {
  return (options = {}) => {
    if (lifetime.stopStart?.()) options = { ...options, graceful: false };
    lifetime.detach?.();
    if (!lifetime.closing) {
      lifetime.closing = closed.done;

      layer.swept = true;
      markSwept(layer);
      beginClosing(layer);

      const at = (index: number): Promise<Scope.Result> => {
        if (index >= closers.length) {
          return closeLayer(layer, !options.graceful, options.withData === true).then(
            () => layer.closing!,
          );
        }
        const closer = closers[index];
        let pending: Promise<Scope.Result> | undefined;
        const next = (): Promise<Scope.Result> => (pending ??= at(index + 1));
        return (async () => {
          try {
            const own = Capsules.span(layer, Capsules.recordOf(layer, closer), "close");
            try {
              await closer.hooks.close!(new CloseEvent(layer, closer, options, next, own));
            } catch (error) {
              closeSpan(layer.obs, own, "failed", error);
              throw error;
            }
            closeSpan(layer.obs, own, "ok");
          } catch (error) {
            addError(layer, error);
          }
          return next();
        })();
      };

      ignoreRejection(
        at(0).then((ended) => {
          closed.wake(
            layer.errors.length
              ? { ...ended, teardownErrors: [...(ended.teardownErrors ?? []), ...layer.errors] }
              : ended,
          );
          layer.errors.length = 0;
        }),
      );
    }

    return closeWouldReenter(layer) ? ackClose(layer) : lifetime.closing;
  };
}

function listenForStop(scope: Scope.Handle, signal: AbortSignal, lifetime: RootLifetime): void {
  const stop = (): void => {
    ignoreRejection(
      scope.ready.then(() => {
        if (lifetime.closing === undefined) return scope.close({ graceful: true });
      }),
    );
  };
  lifetime.detach = () => {
    signal.removeEventListener("abort", stop);
    lifetime.detach = undefined;
  };
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
}

/** The `resolve` onion (ADR 0050, core/t33): registration order, first is outermost. An
 * `Capsule` target bypasses the chain — `resolve(ext)` reads the capsule registry, not a
 * snapshot the chain wraps. Root handle only in v1: sessions keep the plain dispatch. */
function resolveThrough(
  layer: Layer,
  resolvers: readonly Capsule.Binding[],
): Scope.Handle["resolve"] {
  type OnionTarget = Data.Cell<unknown> | Resource.Handle<unknown> | Tag.Handle<unknown>;
  const at = (
    target: OnionTarget,
    index: number,
    chain: readonly Namespace[] | undefined,
  ): unknown => {
    if (index >= resolvers.length) return resolveNs(layer, target, chain);
    const next = (): unknown => at(target, index + 1, chain);
    const ext = resolvers[index];
    return ext.hooks!.resolve!(hookEvent({ kind: "resolve", target, next }, layer, ext, chain));
  };
  const chained = (target: OnionTarget, ns?: Scope.NsArg): unknown => {
    ensureOpen(layer);
    if (isCapsule(target)) return resolveCapsule(layer, target);
    const chain = ns?.ns === undefined ? layer.ns : nsChainOf(ns.ns);
    return at(target, 0, chain);
  };
  return chained as Scope.Handle["resolve"];
}

/** Bound only for the session path, so ordinary tagged frames retain no body callback context. */
function runTaggedBody<T, I>(
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  call: Scope.Invocation<I> | undefined,
  chain: readonly Namespace[] | undefined,
  nested: boolean,
  child: Layer,
): T {
  return runUntagged(child, target, up, call, chain, undefined, nested);
}

/** A session under a root that installed `session` hooks: the whole life inside their onion. Cold
 * path only — the hooks' handles are built eagerly here, never on the unwrapped path above. The
 * body receives the same handle the hooks do, so a session created under a session stays wrapped. */
async function runSessionWrapped<R>(
  child: Layer,
  body: (child: Layer, handle?: Scope.Handle) => R | PromiseLike<R>,
  session: readonly Capsule.Binding[],
): Promise<R> {
  const hooks: SessionHooks = { settle: undefined, state: 0, moved: false };
  SESSION_HOOKS.set(child, hooks);
  const handle = new ScopeHandle(child);
  let wrapped: { result: unknown; ended: Scope.Result };
  try {
    wrapped = await sessionThrough(session, handle, child, async () => {
      const ran = watchBody(child, Promise.resolve(runBodyWith(child, body, handle)));
      await child.bodyEnd;

      /** The body is done, so force-close any owned work. Its own outcome decides cancellation;
       * the close Result decides resolve/reject in {@link settleSessionEnded} (ADR 0027/0028). */
      const ended = await closeLayer(child, true, false);
      return { result: ran.value, ended };
    });
  } finally {
    freeAfterHooks(child, hooks);
  }

  settleSessionEnded(wrapped.ended);
  return wrapped.result as R;
}

/** Keep the preset loop out of the empty path so V8 can inline scope setup. */
function applyPresets(
  nodes: Map<object, NodeState>,
  seeds: readonly Scope.Preset[],
): Map<unknown, unknown> | undefined {
  let presets: Map<unknown, unknown> | undefined;
  for (const p of seeds) {
    const node = p.node;
    if (isData(node)) {
      const s = new NodeState();
      s.cell = { value: admit(node.label, node.parse, p.replacement) };
      nodes.set(node, s);
    } else (presets ??= new Map()).set(node, p.replacement);
  }
  return presets;
}

/** The walk behind {@link closeWouldReenter}, its own function so its loop stays out of the
 * close dispatch's inlined size when no teardown is active. */
function reentersTeardown(target: Layer): boolean {
  for (const live of tearing) {
    for (let cur: Layer | undefined = live; cur; cur = cur.up) {
      if (cur === target) return true;
    }
  }
  return false;
}

/** Collect a teardown error on a layer, giving it its own list on the first one. */
function addError(layer: Layer, cause: unknown): void {
  materialize(layer);
  if (layer.errors === NO_DEFERS) layer.errors = [];
  layer.errors.push(cause);
}

/** Drive every currently-attached child to close (children first, awaited sequentially). The mode is
 * re-checked per child: once an EARLIER child's failure has been collected (pushed into this layer's
 * `childError` while we awaited it), the remaining children close FORCED so their resources roll
 * back too. Collection is NOT done here: each child's real failure + teardown errors flow up through
 * `finishLayer` (swept push), so a child that already finished and detached still reaches its ancestor.
 * Its caller reuses READY with no child, keeping the close phase order. */
async function closeEach(layer: Layer, force: boolean): Promise<void> {
  for (const child of Array.from(layer.children)) {
    await closeLayer(child, force || (failureOf(layer) ?? layer.childError) !== undefined, false);
  }
}

/** Empty defaults stay inherited after promotion. Collection gates give each owner its own
 * storage before adding entries; scalar writes create own fields. Copying all defaults at once
 * added a property array and an ObjectAssign call to every grown frame. */
const FRAME_STATE = {
  watched: false,
  children: NO_CHILDREN,
  nodes: NO_NODES,
  presets: undefined,
  pending: 0,
  quiet: undefined,
  hooks: NO_DEFERS,
  holds: 0,
  aborted: false,
  reason: undefined,
  abort: undefined,
  cancelled: false,
  swept: false,
  bodyEnd: undefined,
  bodyDone: undefined,
  failed: undefined,
  childError: undefined,
  cells: undefined,
  leave: undefined,
  errors: NO_DEFERS,
  closed: false,
  closing: undefined,
  lastTarget: undefined,
  lastController: undefined,
  ctx: undefined,
};

let taggedFrameInit = false;
function initTaggedFrame(): void {
  if (!taggedFrameInit) {
    taggedFrameInit = true;
    Object.assign(TaggedFrame.prototype, FRAME_STATE);
  }
}

/** A failed close `Result`, with the error's origin when it has one. Its own function, so the
 * success path of {@link buildResult} stays as small as before. */
function failedResult(
  error: unknown,
  teardownErrors: readonly unknown[] | undefined,
): Scope.Result {
  const origin = originOf(error);
  return origin
    ? { status: "failed", error, origin, teardownErrors }
    : { status: "failed", error, teardownErrors };
}

/** Access belongs to this active run only. Graceful close seals public handles at once but
 * still lets an existing hook continue its body; forced close refuses a late continuation. */
type HookRun = {
  layer: Layer;
  ctx?: OperationCtx<unknown>;
  span: SpanImpl | undefined;
  label: string;
  call: Scope.Invocation<unknown> | undefined;
  held: HeldBorrows | undefined;
  live: boolean;
  caller: RunState | undefined;
  /** Bodies that still run: each holds the run open. */
  holds: number;
  /** The end of a run whose hooks were done first; its last body makes this call. */
  ending?: () => void;
  failed?: { error: unknown };
  /** The run hooks that govern this op, outer first (ADR 0187). */
  runs: readonly Capsule.Binding[];
  /** The deepest step entered: a hook's index, or `runs.length` once the body ran. */
  reached: number;
};

function withHookAccess<T>(run: HookRun, fn: () => T): T {
  const previous = enterHookAccess(run);
  try {
    return fn();
  } finally {
    exitHookAccess(previous);
  }
}

function runHookChain<T, I>(
  layer: Layer,
  target: Operation.Handle<T, I>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller: RunState | undefined,
  hookTarget: Operation.Handle<T, I> | Scope.Inline<Scope.Depends, T, I>,
  runs: readonly Capsule.Binding[],
  call: Scope.Invocation<I> | undefined,
): unknown {
  const run = openHookRun(layer, target, up, chain, call, caller, runs);
  let result: unknown;
  try {
    result = invokeRunHooks(run, target, hookTarget, chain);
  } catch (error) {
    failHookRun(run, error);
    finishHookRun(run, "failed", error);
    throw error;
  }

  if (!isThenable(result)) {
    finishHookRun(run, "ok", result);
    return result;
  }

  return trackHookRun(run, result, true);
}

/** Checks the capsule (ADR 0121), then opens the span, then sets the hook record's fields
 * together so reading tools or starting work keeps its shape. The check and the span sit here so
 * {@link runHookChain} stays in its bytecode budget (F1). */
function openHookRun(
  layer: Layer,
  target: Operation.Handle<unknown, unknown>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  call: Scope.Invocation<unknown> | undefined,
  caller: RunState | undefined,
  runs: readonly Capsule.Binding[],
): HookRun {
  checkUnit(layer, target);
  const label = target.label;
  return {
    layer: layer,
    span: openSpan(layer.obs, layer, up, label, "operation", chain, target),
    label,
    call,
    held: undefined,
    live: true,
    caller,
    ctx: undefined,
    holds: 0,
    ending: undefined,
    failed: undefined,
    runs,
    reached: 0,
  };
}

function invokeRunHooks<T, I>(
  run: HookRun,
  target: Operation.Handle<T, I>,
  hookTarget: Operation.Handle<T, I> | Scope.Inline<Scope.Depends, T, I>,
  chain: readonly Namespace[] | undefined,
): unknown {
  return stepRunHook(run, target, hookTarget, run.call, chain, run.runs, 0);
}

function exitHookAccess(previous: typeof activeHookOwner): void {
  buildDepth--;
  activeHookOwner = previous;
}

function stepRunHook<T, I>(
  run: HookRun,
  target: Operation.Handle<T, I>,
  hookTarget: Operation.Handle<T, I> | Scope.Inline<Scope.Depends, T, I>,
  call: Scope.Invocation<unknown> | undefined,
  chain: readonly Namespace[] | undefined,
  runs: readonly Capsule.Binding[],
  index: number,
): unknown {
  const previous = enterHookAccess(run);
  try {
    if (index === runs.length) return runHookBody(run, target, chain);
    const ext = runs[index];
    const op = hookTarget as
      | Operation.Handle<unknown, unknown>
      | Scope.Inline<Scope.Depends, unknown, unknown>;
    const next = (): unknown => {
      if (index >= run.reached) run.reached = index + 1;
      return stepRunHook(run, target, hookTarget, call, chain, runs, index + 1);
    };
    return ext.hooks!.run!(new RunEvent(run, ext, chain, op, call, next));
  } finally {
    exitHookAccess(previous);
  }
}

function runHookBody<T, I>(
  run: HookRun,
  target: Operation.Handle<T, I>,
  chain: readonly Namespace[] | undefined,
): unknown {
  try {
    const ctx = new OperationCtx(
      run.layer,
      target,
      run.call as Scope.Invocation<I> | undefined,
      run.span,
      chain,
    );
    if (run.ctx) OperationCtx.share(run.ctx, ctx);
    run.ctx = ctx;
    run.held ??= takeBorrows(target);

    const override = presetFor(run.layer, target) as Operation.Handle<T, I>["run"] | undefined;
    const deps = readOpDeps(run.layer, target, ctx.span, run.held, chain, ctx, override);

    let result: unknown;
    if (parked === undefined) {
      const previous = enterHookAccess(run);
      try {
        result = runBody(override, target, deps, ctx, undefined);
      } finally {
        exitHookAccess(previous);
      }
    } else {
      result = runParked(override, target, deps, ctx, parked, run);
    }

    return isThenable(result) ? trackHookRun(run, result) : result;
  } catch (error) {
    failHookRun(run, error);
    throw error;
  }
}

function failHookRun(run: HookRun, error: unknown): void {
  if (run.failed !== undefined && run.failed.error === error) return;
  run.failed = { error };
  stampRunOrigin(error, run.label, run.span, run.ctx, run.caller, false);
  if (run.caller !== RECOVERED) stick(run.layer, error);
}

/** A hook may start `next()` then return a substitute. That body still owns its cleanup and
 * resource holds, so the run finishes with its last body. The layer tracks each body, so a close
 * does not drop the unreturned work. */
function finishHookRun(run: HookRun, status: "ok" | "failed", out?: unknown): void {
  if (run.holds !== 0) {
    run.ending = () => finishHookRun(run, status, out);
    return;
  }
  run.ending = undefined;

  if (run.failed !== undefined) {
    status = "failed";
    out = run.failed.error;
  }
  if (run.span && run.layer.exts.capRt !== undefined) run.layer.exts.capRt.noteRun(run, run.span);
  closeSpan(run.layer.obs, run.span, status, out);

  const fns = run.ctx?.hooks;
  const tail =
    fns === undefined ? undefined : runDefers(run.layer, fns, endFor(run.layer, status, out));
  if (tail === undefined) finishHookDone(run);
  else void thenDone(tail, () => finishHookDone(run));
}

/** Only asynchronous hook work needs completion callbacks and a retained body promise. */
function trackHookRun(
  run: HookRun,
  result: PromiseLike<unknown>,
  finish = false,
): Promise<unknown> {
  const ready = Promise.resolve(result);
  if (!finish) run.holds++;
  track(run.layer, ready, (status, out) => {
    if (status === "failed") failHookRun(run, out);
    if (finish) finishHookRun(run, status, out);
    else if (--run.holds === 0) run.ending?.();
  });
  return ready;
}

function finishHookDone(run: HookRun): void {
  run.live = false;
  if (run.ctx) run.ctx.live = false;
  releaseBorrows(run.held);
}

/** A start, write, resolve, or session event: the hook context, with the event's own fields
 * written in one order, so each kind keeps one shape. */
function hookEvent<const D extends Capsule.Details[keyof Capsule.Details]>(
  detail: D,
  owner: Layer,
  ext: Capsule.Binding,
  chain: readonly Namespace[] | undefined,
  own?: SpanImpl,
): Capsule.Ctx & D {
  return Object.assign(new HookCtx(owner, ext, chain, undefined, own), detail);
}

/** A run event has its own class with direct field writes: reading only the call and `next`
 * makes no access functions. Every other event but close comes from {@link hookEvent}. */
class RunEvent extends HookCtx {
  declare readonly kind: "run";
  declare readonly target: Capsule.Details["run"]["target"];
  declare readonly call: Scope.Invocation<unknown> | undefined;
  declare readonly next: () => unknown;
  constructor(
    run: HookRun,
    ext: Capsule.Binding,
    chain: readonly Namespace[] | undefined,
    op: Capsule.Details["run"]["target"],
    call: Scope.Invocation<unknown> | undefined,
    next: () => unknown,
  ) {
    super(run.layer, ext, chain, run);

    this.kind = "run";
    this.target = op;
    this.call = call;
    this.next = next;
  }
  /** On the prototype: an event that never asks pays nothing, and its shape stays the same. */
  get input(): unknown {
    const { target: op, call } = this;
    const given = call?.input;
    return given !== undefined || !("input" in op) ? given : parseInput(op, call?.rawInput);
  }
}

/** THE bucket selector (ADR 0059): layers near→far; at each layer the ns chain in order, then
 * that layer's default bucket. ONE walk serves cells AND tags so the two cannot disagree on the
 * order (the spike's bug). CHAIN ORDER, decided: layers-first, namespaces-second within each
 * layer — the layer chain is the shadowing axis (a child's own write must beat anything it
 * inherits from a parent, exactly as an ns-absent write shadows), so a NEAR layer's default
 * write beats a FAR layer's named bucket; the ns chain only orders buckets within one layer.
 * The discriminator is locked by a test that fails under namespaces-first. */
function selectBucket<B>(
  layer: Layer,
  chain: readonly Namespace[],
  bucket: (layer: Layer, key: Namespace) => B | undefined,
  fallback?: (layer: Layer) => B | undefined,
): B | undefined {
  for (let cur: Layer | undefined = layer; cur; cur = cur.up) {
    for (const key of chain) {
      const hit = bucket(cur, key);
      if (hit !== undefined) return hit;
    }
    if (!fallback) break;
    const own = fallback(cur);
    if (own !== undefined) return own;
  }
  return undefined;
}

function ownNsCell(layer: Layer, target: Data.Cell<unknown>, key: Namespace, seed: unknown): Entry {
  const rec = nodeState(layer, target);
  let bucket = rec.cells?.get(key);
  if (bucket === undefined) {
    bucket = { value: seed };
    (rec.cells ??= new Map()).set(key, bucket);
  }
  return bucket;
}

/** A named change reaches only watchers indexed under its key. Snapshot every affected layer
 * before firing: an earlier callback must not steal a descendant's inherited change. A default
 * cell shadow or an entry for this key blocks the change for its entire subtree; other named
 * shadows are checked per watcher chain. */
function flushInheritedNsWatchers(layer: Layer, target: Data.Cell<unknown>, key: Namespace): void {
  let pending: PendingWatch[] | undefined;
  function collect(cur: Layer): void {
    const watch = cur.nodes.get(target)?.nsWatch?.keys.get(key);
    if (watch) pending = pendingNsWatchers(cur, target, watch, pending);
    for (const child of cur.children) {
      if (!shadowsNamedChange(child, target, key)) collect(child);
    }
  }
  collect(layer);
  notifyNs(pending);
}

function shadowsNamedChange(layer: Layer, target: Data.Cell<unknown>, key: Namespace): boolean {
  const rec = layer.nodes.get(target);
  return !!rec?.cell || !!rec?.cells?.has(key);
}

function appendNsTags(
  out: unknown[],
  root: Layer,
  chain: readonly Namespace[],
  target: Tag.Handle<unknown>,
): void {
  for (const key of chain) appendBindings(out, root.exts.placed?.get(key) ?? key.tags, target);
}

function occupiedNsResource(state: NsResourceState): boolean {
  return Boolean(state.built || state.build || state.failed || state.busy);
}

function ownNsResource(
  owner: Layer,
  target: Resource.Handle<unknown>,
  [key]: readonly [Namespace, ...Namespace[]],
  rec: NodeState,
): NsResourceState {
  let state = rec.named?.get(key);
  if (state === undefined) {
    state = new NsResourceState(owner, target, key);
    (rec.named ??= new Map()).set(key, state);
  }
  return state;
}

function linkNsResourceDependent(selected: NsResourceState, dependent: NsResourceState): void {
  (selected.users ??= new Set()).add(dependent);
  (dependent.needs ??= new Set()).add(selected);
  (dependent.layer.links ??= new Set()).add(dependent);
}

function linkNsDataDependent(selected: NsDataDependency, dependent: NsResourceState): void {
  const users = selected.source.readers?.get(selected.entry) ?? new Set<NsResourceState>();
  if (users.has(dependent)) return;

  users.add(dependent);
  (selected.source.readers ??= new Map()).set(selected.entry, users);

  (dependent.reads ??= new Set()).add(selected);
  (dependent.layer.links ??= new Set()).add(dependent);
}

function detachNsResourceLinks(state: NsResourceState): void {
  for (const dependency of state.needs ?? []) dependency.users?.delete(state);
  for (const dependent of state.users ?? []) dependent.needs?.delete(state);
  state.needs = undefined;
  state.users = undefined;
}

/** Only named builds need to link the exact resource bucket selected by a dependency. */
function resolveNamedResourceDeps(
  owner: Layer,
  target: Resource.Handle<unknown>,
  span: SpanImpl | undefined,
  gen: number,
  chain: readonly Namespace[] | undefined,
  state: ResourceState,
  selected: Selection | undefined,
): Record<string, unknown> {
  return resolveResourceDeps(
    owner,
    target,
    span,
    gen,
    chain,
    state,
    (depOwner, depTarget, depState) => {
      if (
        state.gen === gen &&
        state instanceof NsResourceState &&
        depState instanceof NsResourceState
      ) {
        linkNsResourceDependent(depState, state);
      }
      if (selected) select(selected, depOwner, depTarget, depState);
    },
  );
}

/** One named resource bucket. Default resource state stays directly on {@link NodeState}. */
class NsResourceState {
  readonly layer: Layer;
  readonly target: Resource.Handle<unknown>;
  readonly key: Namespace;
  built: Entry | undefined;
  ready: Promise<unknown> | undefined;
  failed: { error: unknown; ready: Promise<unknown> } | undefined = undefined;
  build: Promise<unknown> | undefined;
  gen = 0;
  busy = false;
  reads: Set<NsDataDependency> | undefined;
  users: Set<NsResourceState> | undefined;
  needs: Set<NsResourceState> | undefined;
  owned: ResourceInstance | undefined;
  constructor(owner: Layer, target: Resource.Handle<unknown>, key: Namespace) {
    this.layer = owner;
    this.target = target;
    this.key = key;
  }
}

/** True when an operation's deps name a resource, directly or behind an edge. */
function seesResource(depends: Scope.Depends): number {
  let sees = 0;
  for (const key in depends) {
    const dep = depends[key];
    if (isTag(dep) || isTagEdge(dep)) return 2;
    if (isResource(dep)) sees = 1;
  }
  return sees;
}

function nanosFromMillis(ms: number): bigint {
  const whole = Math.trunc(ms);
  return BigInt(whole) * 1_000_000n + BigInt(Math.round((ms - whole) * 1_000_000));
}

/** Whether a run or write event is for `unit` (ADR 0187), by identity, never by a name: the op,
 * the cell (or a capsule's view of it), or a marker the event's unit carries. A true answer
 * narrows the event to that unit's types, as Redux Toolkit's `isAnyOf` narrows an action; a
 * false one narrows nothing. Call it on the event itself: a destructured event cannot narrow. */
export function isEventFor<E extends { readonly target: unknown }, X extends Capsule.Governable>(
  event: E,
  unit: X,
): event is Capsule.For<E, X> {
  const target = event.target;
  if (target === (viewCells.get(unit) ?? unit)) return true;
  if (!isTag(unit) || !(isOperation(target) || isData(target))) return false;

  for (const fact of target.tags) {
    if (fact.tag === unit) return true;
  }
  return false;
}

/** Only writes with capsule hooks need the onion's closures. */
function runWriteHooks<T>(
  layer: Layer,
  target: Data.Cell<T>,
  value: T,
  chain: readonly Namespace[] | undefined,
): void {
  ensureOpen(layer);
  const governing = Capsules.hooksFor(layer.exts, "write", target);
  if (governing === null) return writeCell(layer, target, value, chain);

  const writes = Capsules.inNs(layer, governing, chain);
  const at = (index: number): void => {
    if (index === writes.length) return writeCell(layer, target, value, chain);
    const ext = writes[index];
    const next = (): void => at(index + 1);
    ext.hooks!.write!(hookEvent({ kind: "write", target, value, next }, layer, ext, chain));
  };
  at(0);
}

/** What a capsule's handle and each of its bindings carry beside their public fields (ADR 0121):
 * the config it declares, the values a call filled (`{}` until then), the handle it came from,
 * and its exports. Kept off the objects, so an export may take any name not reserved. */
type Wired = {
  readonly config: Scope.Config | undefined;
  /** The namespace its install named (ADR 0191); none for the default install. */
  readonly ns?: Namespace;
  readonly tags: readonly Tag.Binding<unknown>[];
  readonly values: Readonly<Record<string, unknown>>;
  readonly of: object;
  readonly exports: Capsule.Exports;
  /** Its `govern` keys, for its record; `["*"]` for `governance: true`. */
  readonly governs: readonly string[];
  /** What its run and write hooks see (ADR 0187); `undefined` sees all (`governance: true`). */
  readonly governed: Governed | undefined;
};

/** What a capsule governs, by identity: its units (a view counts as its cell), and the markers
 * whose facts make an op or cell governed. A foreign export sits in it too, and matches nothing. */
type Governed = ReadonlySet<unknown>;

/** The empty fill of a capsule nobody called yet, and the exports of one that exports none. */
const NO_VALUES: Readonly<Record<string, never>> = Object.freeze({});

/** A unit as a capsule marks it: the handle of the capsule that exports it, and the root routes
 * it last passed its capsule check on. */
type Exported = { capsule?: Capsule.Binding; passed?: ExtRoutes };

/** A capsule's wiring (ADR 0121): its handle and bindings, the record each root keeps, and the
 * check that an exported unit's capsule is installed. One class, so Core's module keeps few
 * names. */
const capWired = /* @__PURE__ */ new WeakMap<object, Wired>();
const capNoHooks: Capsule.Hooks = {};
const capHookNames = ["run", "write", "session", "start", "close", "resolve"] as const;
const capInlineKey = {};
const capReserved: readonly string[] = ["label", "config", "hooks", "exports", "tags"];
let capCurrent: string | undefined;
let capLinked: SpanImpl | undefined;
class Capsules {
  /** The bindings of each install that named a namespace: its config, then the namespace's own
   * tags. The root's routes keep them. Each such install's exported cells start in its
   * namespace, so they never read the default install's values (ADR 0191). */
  static place(
    root: Layer,
    bound: ReadonlyMap<Namespace | undefined, readonly Tag.Binding<unknown>[] | undefined>,
    exts: readonly Capsule.Binding[],
  ): ExtRoutes["placed"] {
    let byNs: ExtRoutes["placed"];
    for (const ext of exts) {
      const { ns, exports } = capWired.get(ext)!;
      if (!ns) continue;

      (byNs ??= new Map()).set(ns, [...(bound.get(ns) ?? []), ...ns.tags]);
      for (const each of Object.values(exports)) {
        const unit = isReader(each) ? viewCells.get(each) : each;
        if (isData(unit)) ownNsCell(root, unit, ns, unit.initial);
      }
    }
    return byNs;
  }

  /** Where a start or close hook works: its install's namespace, else the root's. */
  static chainOf(root: Layer, ext: Capsule.Binding): readonly Namespace[] | undefined {
    const ns = capWired.get(ext)!.ns;
    return ns ? [ns] : root.ns;
  }

  /** A namespace's bindings on a root: with an install's config when one named it. */
  static tagsIn(root: Layer, key: Namespace): readonly Tag.Binding<unknown>[] {
    return root.exts.placed?.get(key) ?? key.tags;
  }

  /** Build a capsule's handle (ADR 0121): a binding itself, and a function that fills the config
   * and answers the binding a scope installs. Each export is copied onto both, the same object
   * (ADR 0057). Each op, resource, and cell is marked with the handle, so a scope can tell when its
   * capsule is missing; a foreign value is not (ADR 0125). */
  static handle(def: {
    readonly label: string;
    readonly config?: Scope.Config;
    readonly tags?: Tag.Bindings;
    readonly exports?: Capsule.Exports;
    readonly govern?: Capsule.Govern;
    readonly governance?: boolean;
    readonly hooks?: Capsule.Hooks<unknown, never, never>;
  }): Capsule.Binding {
    const { label, config } = def;
    if (label === "") raise("EmptyLabel", {});
    const tags = readMany(def.tags);
    const exports = def.exports ?? NO_VALUES;
    const hooks = (def.hooks ?? capNoHooks) as Capsule.Hooks;
    const { governs, governed } = Capsules.governing(def, hooks, exports);
    for (const key of Object.keys(exports)) {
      if (capReserved.includes(key)) raise("ReservedExport", { label, key });
    }

    let shown: Capsule.Exports = NO_VALUES;
    const fill = (
      values?: Readonly<Record<string, unknown>>,
      place?: Capsule.Place,
    ): Capsule.Binding => {
      const binding = {
        [capsuleSym]: true as const,
        [capsuleRtSym]: CAPSULE_RT,
        label,
        hooks,
        ...shown,
      };
      capWired.set(binding, {
        config,
        ns: place?.ns,
        tags,
        values: values ?? NO_VALUES,
        of: fill,
        exports,
        governs,
        governed,
      });
      return binding;
    };
    const handle = Object.assign(fill, {
      [capsuleSym]: true as const,
      [capsuleRtSym]: CAPSULE_RT,
      label,
      hooks,
      config: config ?? NO_VALUES,
    });
    shown = Capsules.export(handle, exports);
    capWired.set(handle, {
      config,
      tags,
      values: NO_VALUES,
      of: fill,
      exports,
      governs,
      governed,
    });
    return handle;
  }

  /** A capsule's `governs` line and what its hooks see: all for `governance: true` (only the
   * literal), else its exports and its `govern` record (ADR 0187). */
  static governing(
    def: {
      readonly label: string;
      readonly govern?: Capsule.Govern;
      readonly governance?: boolean;
    },
    hooks: Capsule.Hooks,
    exports: Capsule.Exports,
  ): Pick<Wired, "governs" | "governed"> {
    const govern = def.govern ?? NO_VALUES;
    if (def.governance === true) return { governs: ["*"], governed: undefined };

    const governed = new Set<unknown>();
    for (const each of [...Object.values(exports), ...Object.values(govern)]) {
      governed.add(isReader(each) ? (viewCells.get(each) ?? each) : each);
    }

    Capsules.assertGoverns(def.label, hooks, governed);
    return { governs: Object.keys(govern), governed };
  }

  /** A run hook that can see no op, or a write hook no cell, would never run: `GovernsNothing`.
   * A marker may reach either. */
  static assertGoverns(label: string, hooks: Capsule.Hooks, governed: Governed): void {
    const sees = (kind: (unit: unknown) => boolean): boolean =>
      [...governed].some((unit) => isTag(unit) || kind(unit));
    if ((hooks.run && !sees(isOperation)) || (hooks.write && !sees(isData))) {
      raise("GovernsNothing", { label });
    }
  }

  /** The run or write hooks on a root that govern `unit` (ADR 0187), in install order, or `null`
   * when none does. Found on the unit's first run or write on the root, then kept, so a run pays
   * one lookup and an ungoverned op takes the plain path. The caller checks that the root routes
   * `kind` at all. */
  static hooksFor(
    routes: ExtRoutes,
    kind: "run" | "write",
    unit: object,
  ): Capsule.Binding[] | null {
    const key = isOperation(unit) || isData(unit) ? unit : capInlineKey;
    const known = (routes.governed ??= new Map()).get(key);
    if (known !== undefined) return known;

    let mine: Capsule.Binding[] | null = null;
    for (const ext of routes[kind]!) {
      if (Capsules.sees(ext, key)) (mine ??= []).push(ext);
    }
    routes.governed.set(key, mine);
    return mine;
  }

  /** The hooks a call reaches by its namespace (ADR 0191): of each capsule, the install in the
   * first namespace of the chain that has one, else the default install. */
  static inNs(
    layer: Layer,
    hooks: readonly Capsule.Binding[],
    chain = layer.ns,
  ): readonly Capsule.Binding[] {
    if (!layer.exts.placed) return hooks;
    const at = (ext: Capsule.Binding): Wired => capWired.get(ext)!;
    return hooks.filter((ext) => {
      const { of, ns } = at(ext);
      return ns === chain?.find((key) => hooks.some((h) => at(h).of === of && at(h).ns === key));
    });
  }

  /** Whether the capsule's run or write hook sees `unit`: it governs all, or the unit itself, or a
   * marker the unit carries. */
  static sees(ext: Capsule.Binding, unit: object): boolean {
    const governed = capWired.get(ext)!.governed;
    if (governed === undefined || governed.has(unit)) return true;
    if (!isOperation(unit) && !isData(unit)) return false;

    for (const fact of unit.tags) {
      if (governed.has(fact.tag)) return true;
    }
    return false;
  }

  /** A span for a capsule's start or close hook, named `<name>.start` with the attribute
   * `capsule`, as OTel names an instrumentation scope's spans (ADR 0187). */
  static span(layer: Layer, rec: ExtRec, step: "start" | "close"): SpanImpl | undefined {
    const name = rec.line.label;
    const span = openSpan(layer.obs, layer, undefined, `${name}.${step}`, "manual");
    if (span) span.attributes.capsule = name;
    return span;
  }

  /** At a hooked run's end, its op span names the capsules whose run hook saw it, outer first;
   * when the body never ran, the innermost of them replaced it (ADR 0187). Read at the end, so a
   * hook that calls `next` after it returns still counts. */
  static noteRun(run: HookRun, span: SpanImpl): void {
    if (span.end !== undefined) return;

    const { layer, runs, reached } = run;
    let capsule = "";
    let seen = "";
    for (let index = 0; index <= reached && index < runs.length; index++) {
      capsule = Capsules.recordOf(layer, runs[index]).line.label;
      seen = index === 0 ? capsule : `${seen},${capsule}`;
    }
    span.attributes.capsules = seen;
    if (reached === runs.length) return;

    span.events.push({ name: "replaced", time: layer.obs.clock(), attributes: { capsule } });
  }

  /** Copy each export onto the handle, and mark each unit but a tag with it: a tag export is
   * bound per call, so it has no capsule check. A foreign value is copied unmarked: it is not
   * ours to change, and it may be frozen (ADR 0125). */
  static export(handle: Capsule.Binding, exports: Capsule.Exports): Capsule.Exports {
    const shown: Record<string, unknown> = {};
    for (const key of Object.keys(exports)) {
      const unit = exports[key];
      if (isOperation(unit) || isResource(unit) || isData(unit)) {
        (unit as Exported).capsule ??= handle;
      }
      const value = isData(unit) ? Capsules.view(handle, unit) : unit;
      shown[key] = value;
      Object.defineProperty(handle, key, { value, enumerable: true });
    }
    return shown as Capsule.Exports;
  }

  /** A cell's read view: a read edge others depend on, marked with its capsule. */
  static view(handle: Capsule.Binding, unit: Data.Cell<unknown>): Data.View<unknown> {
    const view = { [edge]: true as const, kind: "reader" as const, label: unit.label };
    if (unit.mode === "keyed") {
      const keyed = unit as Data.Keyed<unknown, Data.Key>;
      Object.assign(view, { of: keyed.of, where: keyed.where });
    }
    (view as Exported).capsule = handle;
    viewCells.set(view, unit);
    return view;
  }

  static cellOf(view: object): Data.Cell<unknown> {
    return viewCells.get(view)!;
  }

  static reader<T>(control: Scope.DataController<T>): Data.Reader<T> {
    let reader = viewReaders.get(control) as Data.Reader<T> | undefined;
    if (reader === undefined) {
      reader = { get: () => control.get(), watch: (listener) => control.watch(listener) };
      viewReaders.set(control, reader as Data.Reader<unknown>);
    }

    return reader;
  }

  /** What one `depends` entry is checked under: a view is its own unit. An empty entry, such as
   * `talk.point.controller` (a view has none), fails here, before any work. */
  static unitOf(dep: Scope.Dependency | undefined, label: string, key: string): object {
    if (dep === undefined) {
      raise("InvalidDependency", {
        label,
        reason: `depends.${key} names no unit (a capsule export has no controller)`,
      });
    }

    if (isReader(dep) || !isEdge(dep)) return dep;
    return ((dep as { readonly target?: object }).target ?? dep) as object;
  }

  /** One start-value record per installed capsule, and one under the handle a binding was filled
   * from, so `scope.resolve(mail)` reads what `mail({...})` returned (ADR 0121). Each record also
   * holds the capsule's line of `scope.capsules`, made now, before any start. A label taken
   * again gets an index, `pool[2]`, as Docker Compose names `web-2`: the first keeps its label,
   * and the index skips a label another capsule has (ADR 0187). The index is a place, not an
   * identity: code finds a capsule by its binding. */
  static records(scope: Scope.Handle, exts: readonly Capsule.Binding[]): Map<object, ExtRec> {
    const records = new Map<object, ExtRec>();
    const plain = new Set(exts.map((ext) => ext.label));
    const used = new Set<string>();
    for (const ext of exts) {
      const { config = NO_VALUES, tags, of, exports, governs, ns } = capWired.get(ext)!;
      let name = ext.label;
      for (let n = 2; used.has(name) || (n > 2 && plain.has(name)); n++) {
        name = `${ext.label}[${n}]`;
      }
      used.add(name);
      const [values, shown] = Capsules.configIn(scope, config, ns);

      const line = {
        label: name,
        config: shown,
        tags: Capsules.shownTags(tags),
        exports: Object.keys(exports),
        loaded: [],
        governs,
      };
      const rec: ExtRec = {
        settled: false,
        value: undefined,
        config: values,
        line,
        seen: new Set(),
        opens: undefined,
      };
      records.set(ext, rec);
      if (!ns || !records.has(of)) records.set(of, rec);
    }
    return records;
  }

  /** An install's config values, read in its namespace, and the same values as its record shows
   * them (ADR 0191). */
  static configIn(
    scope: Scope.Handle,
    config: Scope.Config,
    ns: Namespace | undefined,
  ): [Record<string, unknown>, Record<string, unknown>] {
    const values: Record<string, unknown> = {};
    const shown: Record<string, unknown> = {};
    for (const key of Object.keys(config)) {
      const entry = config[key];
      values[key] = scope.resolve(entry as Tag.Handle<unknown>, ns && { ns });
      shown[key] = Capsules.shown(entry, values[key]);
    }
    return [values, shown];
  }

  /** A capsule's fixed tags as the record shows them, by tag label, as config values are. */
  static shownTags(tags: readonly Tag.Binding<unknown>[]): Readonly<Record<string, unknown>> {
    const shown: Record<string, unknown> = {};
    for (const { tag, value } of tags) shown[tag.label] = Capsules.shown(tag, value);
    return shown;
  }

  /** A config value as the record shows it: a secret tag's whole value hidden, a unit by its
   * label, a list item by item. */
  static shown(entry: Scope.ConfigEntry, value: unknown): unknown {
    const tag = "kind" in entry ? entry.target : entry;
    if (tag.secret) return "[hidden]";
    if (Array.isArray(value)) return value.map(Capsules.shownValue);
    return Capsules.shownValue(value);
  }

  static shownValue(value: unknown): unknown {
    return isOperation(value) || isResource(value) || isData(value) ? value.label : value;
  }

  /** The record of `ext` on the root over `layer`: every layer shares its root's routes. */
  static recordOf(layer: Layer, ext: Capsule.Binding): ExtRec {
    return layer.exts.recs!.get(ext)!;
  }

  /** Add a unit's line to its capsule's record on first load; a later load keeps the first meta. */
  static note(rec: ExtRec, unit: object, meta: Capsule.Meta): void {
    if (rec.seen.has(unit)) return;

    rec.seen.add(unit);
    rec.line.loaded.push({
      unit: (unit as { label: string }).label,
      role: meta.role,
      explain: meta.explain,
    });
  }

  /** The capsule's session line, added on the first `session` call even if that call fails. */
  static opens(rec: ExtRec, meta: Capsule.Meta): OpenedLine {
    if (rec.opens) return rec.opens;

    const line = {
      unit: `${rec.line.label}:session`,
      role: meta.role,
      explain: meta.explain,
      opened: 0,
    };
    rec.line.loaded.push(line);
    return (rec.opens = line);
  }

  /** What `scope.capsules` reads on any layer: its root's lines, which the routes hold. */
  static linesOf(layer: Layer): readonly Capsule.Record[] {
    return layer.exts.lines ?? NO_LINES;
  }

  /** Check `unit` and its direct dependencies on first touch in a root (ADR 0121): an exported
   * unit whose capsule the root does not install raises `CapsuleMissing` before any work. A pass
   * is kept on the unit, so later runs under the same root skip the check. */
  static check<U extends object & { readonly depends?: Scope.Depends }>(layer: Layer, unit: U): U {
    return (unit as Exported).passed === layer.exts ? unit : Capsules.first(layer, unit);
  }

  /** The check on a unit's first touch under a root: {@link check} stays small enough to inline
   * on the run path, and only a first touch pays for this walk. */
  static first<U extends object & { readonly depends?: Scope.Depends }>(layer: Layer, unit: U): U {
    const routes = layer.exts;
    Capsules.need(routes, unit);

    const depends = unit.depends;
    if (depends !== undefined) {
      for (const key of Object.keys(depends)) {
        const dep = depends[key];
        Capsules.need(
          routes,
          Capsules.unitOf(dep, (unit as unknown as { label: string }).label, key),
        );
      }
    }
    (unit as Exported).passed = routes;
    return unit;
  }

  static need(routes: ExtRoutes, unit: object): void {
    const owner = (unit as Exported).capsule;
    if (owner === undefined || routes.recs?.has(owner)) return;
    raise("CapsuleMissing", { unit: (unit as { label: string }).label, capsule: owner.label });
  }

  /** Check an inline's `depends` on its first run under a root; answer the routes it passed. */
  static inline(layer: Layer, depends: Scope.Depends | undefined): ExtRoutes {
    const routes = layer.exts;
    if (depends === undefined) return routes;
    if (depends === lastInlineDeps && routes === lastInlineRoutes) return routes;

    return Capsules.inlineFirst(routes, depends);
  }

  /** A worker run's root takes one `link` event, to the span in {@link capLinked}, as a
   * transport writes it (ADR 0076, 0196); `+sampled` is the flag's last digit. */
  static link(span: SpanImpl): void {
    const from = capLinked;
    if (from === undefined) return;

    capLinked = undefined;
    span.events.push({
      name: "link",
      time: span.start,
      attributes: { traceparent: `00-${from.traceId}-${from.spanId}-0${+from.sampled}` },
    });
  }

  static inlineFirst(routes: ExtRoutes, depends: Scope.Depends): ExtRoutes {
    if (inlinePassed.get(depends) !== routes) {
      for (const key of Object.keys(depends)) {
        const dep = depends[key];
        Capsules.need(routes, Capsules.unitOf(dep, "inline", key));
      }
      inlinePassed.set(depends, routes);
    }

    lastInlineDeps = depends;
    lastInlineRoutes = routes;
    return routes;
  }

  /** Mark a span with its unit's capsule. A unit no capsule exports takes its parent span's, or,
   * with no parent, the capsule whose hook runs it (#79). */
  static mark(span: SpanImpl, unit: object | undefined, above: unknown): SpanImpl {
    const owner = (Object(unit) as Exported).capsule?.label ?? above;
    if (owner !== undefined) span.attributes.capsule = owner;

    Capsules.link(span);

    const facts = (unit as { tags?: readonly Tag.Binding<unknown>[] } | undefined)?.tags;
    if (facts === undefined) return span;

    for (const { tag: key, value } of facts) {
      if (!key.secret) span.attributes[key.label] = value;
    }

    return span;
  }
}

/** True when a config key must be filled: a required edge, or a tag with no default (ADR 0120). */
function needsConfig(entry: Scope.ConfigEntry): boolean {
  return "kind" in entry ? entry.kind === "required" : !entry.hasDefault;
}

/** Bind every capsule's fixed tags and filled values, before the root layer is made (ADR 0120,
 * 0121), by the namespace its install named: `undefined` is the root (ADR 0191). A filled key
 * binds its tag, a list key binds one tag per item, and a missing required key or a second
 * install in one namespace raises. The root has no entry when no capsule declares config or
 * tags, so such a scope reads its options exactly as before. */
const CAPSULE_RT: CapsuleRuntime = {
  install(options, exts, signal, startTimeout, capsules, makeRoot) {
    const bound = bindConfig(exts);
    const wired = bound.get(undefined);
    const { layer, plain } = makeRoot(
      wired === undefined ? options : { ...options, tags: [wired, options?.tags] },
    );
    const routes = readExtRoutes(exts, Capsules.place(layer, bound, exts));
    routes.capRt = CAPSULE_RT;
    layer.exts = routes;
    return startingHandle(extendHandle(layer, plain, exts, signal, startTimeout), capsules);
  },
  hooksFor: (routes, kind, seen) => Capsules.hooksFor(routes, kind, seen),
  runHookCall,
  runWriteHooks,
  runSessionWrapped,
  wrapSession,
  markSpan(span, unit, up) {
    const owner =
      (Object(unit) as Exported).capsule?.label ?? (up ? up.attributes.capsule : capCurrent);
    if (owner !== undefined) span.attributes.capsule = owner;
    Capsules.link(span);
  },
  noteRun: (run, span) => Capsules.noteRun(run, span),
};

function bindConfig(
  exts: readonly Capsule.Binding[],
): Map<Namespace | undefined, Tag.Binding<unknown>[] | undefined> {
  const bound = new Map<Namespace | undefined, Tag.Binding<unknown>[] | undefined>();
  const bases = new Map<object, Set<Namespace | undefined>>();
  for (const ext of exts) {
    const { config, tags, of, values, ns } = capWired.get(ext)!;
    const places = bases.get(of) ?? new Set();
    if (places.has(ns)) raise("DuplicateCapsule", { label: ext.label });
    bases.set(of, places.add(ns));

    let out = bound.get(ns);
    if (tags.length > 0) (out ??= []).push(...tags);
    for (const key of Object.keys(config ?? NO_VALUES)) {
      out = bindKey(out, ext, key, config![key], values[key]);
    }
    bound.set(ns, out);
  }
  return bound;
}

/** One config key as a binding: a list key binds one tag per item, every other key one tag. An
 * `undefined` value is a missing key, so a required one raises (ADR 0120). */
function bindKey(
  out: Tag.Binding<unknown>[] | undefined,
  ext: Capsule.Binding,
  key: string,
  entry: Scope.ConfigEntry,
  value: unknown,
): Tag.Binding<unknown>[] | undefined {
  if (value === undefined) {
    if (!needsConfig(entry)) return out;
    raise("MissingConfig", { label: ext.label, key });
  }

  const tag = "kind" in entry ? entry.target : entry;
  if (isListEntry(entry)) return bindList(out, tag, value);
  (out ??= []).push(tag(value));
  return out;
}

/** True for a `tag.all` entry: the key takes a list of values, one binding each. */
function isListEntry(entry: Scope.ConfigEntry): boolean {
  return "kind" in entry && entry.kind === "all";
}

/** A list key's items as bindings, one per item, in the call's own order. */
function bindList(
  out: Tag.Binding<unknown>[] | undefined,
  tag: Tag.Handle<unknown>,
  value: unknown,
): Tag.Binding<unknown>[] | undefined {
  const items = value as readonly unknown[];
  for (const item of items) (out ??= []).push(tag(item));
  return out;
}

/** Where a cell keeps its keyed rules: `undefined` on a single cell. Off the public type, so only
 * Core reads it. */
type KeyedField = { readonly keyed: KeyedSpec | undefined };

/** The eq a round's telling compares with: the cell's eq, through {@link guardedEq}. Off the
 * public type: `eq` stays the user's own, for the write's compare and for users. */
type TellEqField = { readonly tellEq: (a: unknown, b: unknown) => boolean };

/** A `where` read's window, such as `{ order, limit }` (ADR 0139 2). */
type KeyWindow = Exclude<Data.Key, string>;

/** One member under its key, kept so a read by part needs no call of `key`. */
type KeyedSlot = { readonly key: Data.Key; readonly member: unknown };

/** What a write of one key did: the slot before it, `old`, and the slot after it, `now`. A new
 * member has no `old`, a deleted one has no `now`. */
type KeyedEdit = {
  readonly old: KeyedSlot | undefined;
  readonly now: KeyedSlot | undefined;
};

/** A list of members after an edit of one of them. A new member goes to the end, as in the map.
 * One member is at one key, so it is in the list once. `indexOf` does not find `NaN`, and it takes
 * `-0` for `0`; only a cell of plain numbers can hold these. */
function edited(list: readonly unknown[], { old, now }: KeyedEdit): unknown[] {
  const next = list.slice();
  let at = old ? next.indexOf(old.member) : next.length;
  if (at < 0) at = next.findIndex(Number.isNaN);

  if (now) next[at] = now.member;
  else next.splice(at, 1);
  return next;
}

/** What Core knows of one value of a keyed cell. `base` and `keys` say that one write made this
 * value from the value with id `base`, at these keys; a watcher then visits only the parts of a
 * single key. `edit` is what `set` or `delete` did, so a `where` reader does the same to its last
 * answer. `base` is an id, not the value: of its past a value holds one member at most.
 * `where` keeps each part's answer: a value never changes, so neither does its answer, and
 * each reader of one value gets the same list. */
type KeyedIndex = {
  readonly id: number;
  readonly base: number;
  readonly keys: readonly Data.Key[];
  readonly edit: KeyedEdit | undefined;
  /** Undefined once a later value took the map over ({@link KeyedControl.take}). Read it with
   * {@link KeyedSpec.slotsOf}. */
  slots: Map<string, KeyedSlot> | undefined;
  where: Map<string, readonly unknown[]> | undefined;
};

/** One part in use under a keyed controller: how it reads a value, its watchers, and the answer
 * they last saw. */
type KeyedRead = {
  readonly born: number;
  readonly part: Data.Key | undefined;
  readonly window: KeyWindow | undefined;
  readonly at: (value: readonly unknown[]) => unknown;
  readonly reader: Data.Reader<unknown>;
  readonly watchers: Set<Watcher>;
  prev: unknown;
  /** What the root's listener gave back for this part: the call that leaves it. */
  leave: (() => void) | undefined;
};

/** Told when a part gets its first reader on a root, or on a session under it; it gives back
 * the call that leaves the part. remoteData asks the server for the part here (ADR 0137). */
type KeyedListener = (read: "of" | "where", part: Data.Key, window?: KeyWindow) => () => void;

/** A keyed cell's rules (ADR 0135, 0138): how a member is admitted, how a key is written as
 * text, and the index each value of the cell carries. The value of the cell stays a plain list
 * of members, so every single-cell path (layers, namespaces, presets, hooks) carries it as is. */
class KeyedSpec {
  static readonly indexes = new WeakMap<object, KeyedIndex>();
  static last = 0;
  declare readonly label: string;
  declare readonly key: (member: unknown) => Data.Key;
  declare readonly parse: Data.Parse<unknown> | undefined;
  declare readonly eq: (a: unknown, b: unknown) => boolean;
  declare readonly empty: readonly unknown[];
  constructor(
    label: string,
    key: (member: unknown) => Data.Key,
    parser: Data.Parse<unknown> | undefined,
    eq: ((a: unknown, b: unknown) => boolean) | undefined,
  ) {
    this.label = label;
    this.key = key;
    this.parse = parser;
    this.eq = eq ?? Object.is;
    this.empty = this.store(new Map());
  }

  /** The cell's own `parse`: a list that is not a value of this cell is read member by member.
   * `admit` wraps a throw here as `DataValidationFailed`. */
  readonly admitAll = (raw: unknown): readonly unknown[] => {
    if (KeyedSpec.indexes.has(raw as object)) return raw as readonly unknown[];

    return this.store(this.slotsFrom(raw as readonly unknown[], this.parse));
  };

  private slotsFrom(
    items: readonly unknown[],
    parser?: Data.Parse<unknown>,
  ): Map<string, KeyedSlot> {
    const slots = new Map<string, KeyedSlot>();
    for (const item of items) {
      const member = parser === undefined ? item : parse(parser, item);
      const key = this.key(member);
      slots.set(this.text(key), { key, member });
    }
    return slots;
  }

  /** The members of a value by key text, in list order. A value whose map a later value took
   * makes it again from its list, so a session, a namespace or a held list reads what it held. */
  slotsOf(value: readonly unknown[]): Map<string, KeyedSlot> {
    return (this.indexOf(value).slots ??= this.slotsFrom(value));
  }

  read(cell: object, read: "of" | "where", part: Data.Key, window?: KeyWindow): Data.Read<unknown> {
    const c = cell as Data.Keyed<unknown, Data.Key>;
    return { [edge]: true, kind: "read", cell: c, read, part, window };
  }

  /** Each window's member keys as text, in the order the store gave, by its root and read text
   * (ADR 0139 2). */
  readonly windows = new WeakMap<object, Map<string, string[]>>();

  /** Each root's listener, by its root layer: a cell is shared by every scope that uses it. */
  readonly listeners = new WeakMap<object, KeyedListener>();

  control(
    inner: Scope.DataController<unknown>,
    layer: Layer,
    target: object,
    ns: Namespace | undefined,
  ): unknown {
    return new KeyedControl(this, inner, layer, target, ns);
  }

  text(key: Data.Key): string {
    return keyText(this.label, key);
  }

  indexOf(value: readonly unknown[]): KeyedIndex {
    return KeyedSpec.indexes.get(value) as KeyedIndex;
  }

  /** A new value from its slots. Its list is one pass over the members, unless the caller made it
   * with the `edit`. */
  store(
    slots: Map<string, KeyedSlot>,
    base = 0,
    keys: readonly Data.Key[] = [],
    edit?: KeyedEdit,
    value = Array.from(slots.values(), (slot) => slot.member),
  ): unknown[] {
    KeyedSpec.indexes.set(value, {
      id: ++KeyedSpec.last,
      base,
      keys,
      edit,
      slots,
      where: undefined,
    });
    return value;
  }
}

/** The layer a write lands on. A call's signal only stops its work (ADR 0182): its writes land
 * where its caller's do. */
function landing(layer: Layer): Layer {
  while (layer.cells) layer = layer.cells;
  return layer;
}

/** A keyed cell's controller: the writes by key, and readers by key or part. It writes through
 * the cell's plain controller, so a write follows every rule of a single cell. Parts in use are
 * counted per controller: the first watcher of a part joins it, the last one leaves it, and the
 * plain watch below ends with the last part (ADR 0136). */
class KeyedControl implements Scope.KeyedController<unknown, Data.Key> {
  /** The reader a keyed read names, from the keyed controller of its cell. */
  static readerOf(
    control: Scope.KeyedController<unknown, Data.Key>,
    read: Data.Read<unknown>,
  ): Data.Reader<unknown> {
    return read.read === "of"
      ? control.of(read.part)
      : control.where(read.part as never, read.window);
  }

  declare private spec: KeyedSpec;
  declare private inner: Scope.DataController<unknown>;
  private parts: Map<string, KeyedRead> | undefined;
  private stop: (() => void) | undefined;
  /** The id of the value the parts last saw. */
  declare private seen: number;
  declare private root: object;
  /** The controller's own layer, for the open check in {@link KeyedControl.join}. The plain
   * controller's closure holds it already, so this pins nothing more after close. */
  declare private layer: Layer;
  declare private target: object;
  /** The namespace a write goes to; undefined for the plain cell. */
  declare private ns: Namespace | undefined;
  constructor(
    spec: KeyedSpec,
    inner: Scope.DataController<unknown>,
    layer: Layer,
    target: object,
    ns: Namespace | undefined,
  ) {
    this.target = target;
    this.ns = ns;
    this.spec = spec;
    this.inner = inner;
    this.root = rootOf(layer);
    this.layer = layer;

    this.seen = 0;
  }

  get(): readonly unknown[] {
    return this.inner.get() as readonly unknown[];
  }

  watch(listener: (next: readonly unknown[], prev: readonly unknown[]) => void): () => void {
    return this.inner.watch(listener as Watcher["fn"]);
  }

  set(member: unknown): void {
    const next = admit(this.spec.label, this.spec.parse, member);
    const key = this.spec.key(next);
    this.put(key, { key, member: next });
  }

  /** The members are read before the cell, as in `set`: a `parse` may write the cell. Nothing is
   * written until each one has its slot, so a member that throws writes none (ADR 0211). */
  setMany(members: readonly unknown[]): void {
    const given = members.map((raw) => {
      const member = admit(this.spec.label, this.spec.parse, raw);
      return { key: this.spec.key(member), member };
    });

    const index = this.spec.indexOf(this.get());
    const slots = this.take();
    const keys: Data.Key[] = [];
    for (const slot of given) {
      const text = this.spec.text(slot.key);
      const old = slots.get(text);
      if (old && this.spec.eq(old.member, slot.member)) continue;

      slots.set(text, slot);
      keys.push(slot.key);
    }

    if (keys.length) this.inner.set(this.spec.store(slots, index.id, keys));
    else index.slots = slots;
  }

  delete(key: Data.Key): void {
    this.put(key);
  }

  of(key: Data.Key): Data.Reader<unknown> {
    const at = this.spec.text(key);
    const text = `o${at}`;
    return (
      this.joined(text) ??
      this.reader("of", key, undefined, text, (value) => this.spec.slotsOf(value).get(at)?.member)
    );
  }

  where(part: Data.Part<Data.Key>, window?: KeyWindow): Data.Reader<readonly unknown[]> {
    const key = part as Data.Key;
    const text = window ? this.windowText(key, window) : `w${this.spec.text(key)}`;
    const joined = this.joined(text);
    if (joined) return joined as Data.Reader<readonly unknown[]>;

    const find = (slots: Map<string, KeyedSlot>) => {
      /** A window follows store order. A filter follows cell order. */
      const found: unknown[] = [];
      if (window) {
        for (const at of this.spec.windows.get(this.root)?.get(text) ?? []) {
          const slot = slots.get(at);
          if (slot) found.push(slot.member);
        }
      } else {
        for (const slot of slots.values()) {
          if (matches(slot.key, key)) found.push(slot.member);
        }
      }
      return found;
    };

    /** This reader's last answer, and the id of the value it is for. The value one edit past it
     * has the same answer, or the answer with that edit: no scan of the other members. A window
     * has no id here: its rows also change with the server's answer. */
    let last: readonly unknown[] = NO_ITEMS;
    let lastId: number | undefined;
    const answer = (value: readonly unknown[], { base, edit, keys }: KeyedIndex) => {
      if (edit && base === lastId) {
        return matches(keys[0]!, key) ? edited(last, edit) : last;
      }
      return find(this.spec.slotsOf(value));
    };

    return this.reader("where", key, window, text, (value) => {
      const index = this.spec.indexOf(value);
      if (lastId !== index.id) {
        last = index.where?.get(text) ?? answer(value, index);
        if (last.length) (index.where ??= new Map()).set(text, last);
        else last = NO_ITEMS;
        lastId = window ? undefined : index.id;
      }
      return last;
    }) as Data.Reader<readonly unknown[]>;
  }

  /** remoteData's: be told of each part that gets its first reader on this controller's root. */
  listen(listener: KeyedListener): void {
    this.spec.listeners.set(this.root, listener);
  }

  /** remoteData's: one write that makes a part hold `members`, as the server answered (ADR
   * 0137). A member of the part that is not in the answer goes, unless `keep` says another part
   * in use still holds its key. A member that is still there keeps its place, and its identity
   * when `eq` finds it equal. Each member runs the cell's `parse`. */
  answer(
    read: "of" | "where",
    part: Data.Key,
    members: readonly unknown[] | undefined,
    keep: (key: Data.Key) => boolean,
    window?: KeyWindow,
  ): void {
    const given = this.spec.slotsOf(
      admit(this.spec.label, this.spec.admitAll, members ?? NO_ITEMS),
    );
    const slots = this.take();
    /** On a leave or a slide, other windows hold only their listed rows. A full server
     * answer can still delete a row from the store (ADR 0139 d2). */
    const held = this.heldKeys(part, window, members, given);
    const drop = (at: string, slot?: KeyedSlot) => {
      if (slot && !given.has(at) && !held?.has(at) && !keep(slot.key)) slots.delete(at);
    };
    if (read === "of") {
      const at = this.spec.text(part);
      drop(at, slots.get(at));
    } else {
      for (const [at, slot] of slots) if (matches(slot.key, part)) drop(at, slot);
    }

    for (const [at, slot] of given) {
      const old = slots.get(at);
      if (old === undefined || !this.spec.eq(old.member, slot.member)) slots.set(at, slot);
    }
    this.inner.set(this.spec.store(slots));
  }

  /** remoteData's: the keys that one write changed, when the value is one write past this
   * controller's value; else undefined. */
  step(value: readonly unknown[]): readonly Data.Key[] | undefined {
    const index = this.spec.indexOf(value);
    if (index.base !== this.spec.indexOf(this.get()).id) return undefined;
    return index.keys;
  }

  /** remoteData's: write a value made under another layer as this controller's own (a request
   * session's write goes to the root, ADR 0138). Gives `step` of the value. */
  adopt(value: readonly unknown[]): readonly Data.Key[] | undefined {
    const changed = this.step(value);
    this.inner.set(value);
    return changed;
  }

  /** Set or delete one member. An unchanged slot keeps the old list. The new value names Core's
   * own key: a caller can change the key it gave to `delete` before a reader looks. */
  private put(key: Data.Key, slot?: KeyedSlot): void {
    const text = this.spec.text(key);
    const value = this.get();
    const old = this.spec.slotsOf(value).get(text);
    if (slot ? old && this.spec.eq(old.member, slot.member) : !old) return;

    const slots = this.take(value);
    if (slot) slots.set(text, slot);
    else slots.delete(text);
    const edit = { old, now: slot };
    this.inner.set(
      this.spec.store(
        slots,
        this.spec.indexOf(value).id,
        [(slot ?? old!).key],
        edit,
        edited(value, edit),
      ),
    );
  }

  /** The map a new value starts from. The value in the entry this write replaces (found as in
   * {@link writeCell}) is about to be the past, so the new one takes its map and no copy is made.
   * A value from above, or from another namespace, lives on: its map is copied. The caller gives
   * the value it read: an `eq` that writes the cell can put a newer one in place. */
  private take(value = this.get()): Map<string, KeyedSlot> {
    const slots = this.spec.slotsOf(value);
    const rec = landing(this.layer).nodes.get(this.target);
    const entry = this.ns ? rec?.cells?.get(this.ns) : rec?.cell;
    if (entry?.value !== value) return new Map(slots);

    this.spec.indexOf(value).slots = undefined;
    return slots;
  }

  private heldKeys(
    part: Data.Key,
    window: KeyWindow | undefined,
    members: readonly unknown[] | undefined,
    given: Map<string, KeyedSlot>,
  ): Set<string> | undefined {
    const { windows } = this.spec;
    let lists = windows.get(this.root);
    if (window) {
      if (!lists) windows.set(this.root, (lists = new Map()));
      const at = this.windowText(part, window);
      if (given.size) lists.set(at, [...given.keys()]);
      else lists.delete(at);
    } else if (members) return;

    if (lists && lists.size > (given.size ? 1 : 0)) return heldRows(lists);
  }

  /** A window's read as text: the part's, then the window's. */
  private windowText(part: Data.Key, window: KeyWindow): string {
    return `w${this.spec.text(part)}\u0000${this.spec.text(window)}`;
  }

  /** A part in use hands back the reader that joined it, so a reader is as stable as its part:
   * a hook that reads the same part at each render gets the same reader. */
  private joined(text: string): Data.Reader<unknown> | undefined {
    return this.parts?.get(text)?.reader;
  }

  private reader(
    read: "of" | "where",
    part: Data.Key,
    window: KeyWindow | undefined,
    text: string,
    at: (value: readonly unknown[]) => unknown,
  ): Data.Reader<unknown> {
    const reader: Data.Reader<unknown> = {
      get: () => at(this.get()),
      watch: (fn) => this.join(read, part, window, text, at, fn, reader),
    };
    return reader;
  }

  /** A part's first watcher calls the root's listener last, once it is in: a write the listener
   * makes, such as a part's first state (ADR 0164), reaches that watcher as a change. A closed
   * scope refuses the watch first, with `Disposed`, so a refused watch leaves no part and asks
   * no listener, even when another part still holds the plain watch. */
  private join(
    read: "of" | "where",
    part: Data.Key,
    window: KeyWindow | undefined,
    text: string,
    at: (value: readonly unknown[]) => unknown,
    fn: (next: unknown, prev: unknown) => void,
    reader: Data.Reader<unknown>,
  ): () => void {
    ensureOpen(this.layer);

    const parts = (this.parts ??= new Map());
    let entry = parts.get(text);
    const first = !entry;
    if (!entry) {
      const prev = at(this.get());
      entry = {
        born: lastWatcher,
        part: read === "where" ? part : undefined,
        window,
        at,
        reader,
        watchers: new Set(),
        prev,
        leave: undefined,
      };
      parts.set(text, entry);
    }

    const late = this.joinLate(entry, fn);
    const watcher = { fn: late ? noop : fn, id: ++lastWatcher };
    entry.watchers.add(watcher);
    if (!this.stop) {
      this.seen = this.spec.indexOf(this.get()).id;
      this.stop = this.watch(() => this.wake());
    }

    if (first) entry.leave = this.hold(this.spec.listeners.get(this.root)?.(read, part, window));

    const joined = entry;
    return () => {
      late?.();
      if (!joined.watchers.delete(watcher) || joined.watchers.size !== 0) return;
      parts.delete(text);
      joined.leave?.();

      if (parts.size !== 0) return;
      this.stop?.();
      this.stop = undefined;
    };
  }

  /** A watcher that joins in a batch or in a watcher can read a value its part has not told yet.
   * The part has one `prev`, so this watcher watches the cell with its own. */
  private joinLate(
    { part, at, prev, watchers }: KeyedRead,
    fn: (next: unknown, prev: unknown) => void,
  ): (() => void) | undefined {
    if (!watchers.size) return;

    let known = at(this.get());
    if (sameRead(part, prev, known)) return;

    return this.watch(() => {
      const from = known;
      known = at(this.get());
      if (!sameRead(part, from, known)) fn(known, from);
    });
  }

  /** The root already stops its streams on close. A session owes one leave per active part.
   * A stop removes its hook while open. Once sealed, close owns the hook and drains it once. */
  private hold(leave: KeyedRead["leave"]): KeyedRead["leave"] {
    const { layer } = this;
    if (!leave || !layer.up) return leave;
    /** The first status notification can close the session before the listener returns. */
    if (layer.closed) {
      leave();
      return;
    }

    const hook = { fn: leave, owned: undefined };
    addDefer(layer, hook);
    return () => {
      if (layer.closed) return;
      removeDefer(layer, hook);
      leave();
    };
  }

  /** A write of one key visits matching parts of that key and reads no other member. It reads the value
   * now, not the value it was called with: a watcher that writes during a write calls this again
   * first, and the late call then finds nothing new. When the value is more than one write past
   * the last one seen, or that write changed many keys, every part is visited. A value read from a list has `base` 0, which no
   * value has as its id. */
  private wake(): void {
    if (this.layer.closed) return;
    const parts = this.parts as Map<string, KeyedRead>;
    const value = this.get();
    const index = this.spec.indexOf(value);
    const step = index.base === this.seen && index.keys.length === 1;
    const last = lastWatcher;

    this.seen = index.id;
    if (step) {
      for (const text of readTexts(this.spec.label, index.keys[0]!, parts)) {
        this.visit(parts.get(text), value, last);
      }
      return;
    }
    for (const entry of parts.values()) this.visit(entry, value, last);
  }

  private visit(entry: KeyedRead | undefined, value: readonly unknown[], last: number): void {
    if (!entry || entry.born >= last) return;

    const next = entry.at(value);
    const prev = entry.prev;
    if (sameRead(entry.part, prev, next)) return;

    entry.prev = next;
    notify(entry.watchers, next, prev, last);
  }
}

/** Whether a part's read did not change: the same member, or for `where` (`part` is set) the same
 * members in the same order. */
function sameRead(part: Data.Key | undefined, prev: unknown, next: unknown): boolean {
  if (prev === next || !part) return prev === next;

  const x = prev as readonly unknown[],
    y = next as readonly unknown[];
  return x.length === y.length && x.every((m, i) => m === y[i]);
}

/** One cell, single or keyed, in one object shape. Declared here, after the release block, so
 * its name takes no hot slot (scripts/check-slots.mjs). */
function createCell(
  label: string,
  tags: Tag.Facts<"data">,
  initial: unknown,
  parser: Data.Parse<unknown> | undefined,
  eq: (a: unknown, b: unknown) => boolean,
  keyed: KeyedSpec | undefined,
): Data.Cell<unknown> {
  const base = {
    [cell]: true,
    label,
    mode: keyed === undefined ? "single" : "keyed",
    tags: readMany(tags),
    initial,
    parse: parser,
    eq,
    tellEq: guardedEq(eq),
    keyed,
    of: undefined,
    where: undefined,
    capsule: undefined,
    passed: undefined,
  } as Data.Cell<unknown> & Exported & KeyedField & TellEqField & { of: unknown; where: unknown };
  if (keyed !== undefined) {
    base.of = (key: Data.Key) => keyed.read(base, "of", key);
    base.where = (part: Data.Key, window?: KeyWindow) => keyed.read(base, "where", part, window);
  }

  const placed = (placement: "scope" | "namespace") => ({
    controller: Object.assign(edgeTo("controller", base), { placement }),
  });
  return Object.assign(base, {
    controller: edgeTo("controller", base),
    atScope: placed("scope"),
    atNamespace: placed("namespace"),
  });
}

/** The eq for a round's telling, made once when the cell is declared (ADR 0152). The telling
 * compares outside the watchers' `try`, so a throw there would leave the round flag on; here it
 * goes to {@link watcherThrew} instead. Only the telling uses it: the write's own compare runs
 * before its round, and a watcher may catch a throw there without ending its round. `Object.is`
 * cannot throw and stays bare: a cell with no eq of its own pays nothing on a write. */
function guardedEq(eq: (a: unknown, b: unknown) => boolean): (a: unknown, b: unknown) => boolean {
  if (eq === Object.is) return eq;

  return (a, b) => {
    try {
      return eq(a, b);
    } catch (error) {
      watcherThrew(error);
    }
  };
}

/** A controller edge, at its placement: none, the root's own bucket, or the root by namespace. */
function resolvePlaced(
  layer: Layer,
  dep: Edge<string, unknown>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller?: RunState,
): unknown {
  const placement = (dep as { placement?: "scope" | "namespace" }).placement;
  const target = isTag(dep.target) ? tagRequired(layer, dep.target, chain) : dep.target;
  if (placement === undefined) return resolveControllerEdge(layer, target, up, chain, caller);
  // scope: the root's own bucket, as a scope-target resource; namespace: the root, keyed by
  // the caller's namespace chain, as a namespace-target resource.
  return resolveControllerEdge(
    rootOf(layer),
    target,
    up,
    placement === "scope" ? NO_NAMESPACE : chain,
  );
}

/** Two words as the 16 hex digits of a span or trace id, by a table and one `fromCharCode`: a flat
 * string, with no `toString(16)` (V8 leaves its fast path for it) and no `padStart`. It sits
 * here, after the hot names, so it takes no context slot below 256 (`scripts/check-slots.mjs`). */
function hexOf(h: number, l: number): string {
  const d = HEX_CODES;
  return String.fromCharCode(
    d[(h >>> 28) & 15]!,
    d[(h >>> 24) & 15]!,
    d[(h >>> 20) & 15]!,
    d[(h >>> 16) & 15]!,
    d[(h >>> 12) & 15]!,
    d[(h >>> 8) & 15]!,
    d[(h >>> 4) & 15]!,
    d[h & 15]!,
    d[(l >>> 28) & 15]!,
    d[(l >>> 24) & 15]!,
    d[(l >>> 20) & 15]!,
    d[(l >>> 16) & 15]!,
    d[(l >>> 12) & 15]!,
    d[(l >>> 8) & 15]!,
    d[(l >>> 4) & 15]!,
    d[l & 15]!,
  );
}

/** The char codes of the 16 hex digits: "0" is 48, "a" is 97. No `TextEncoder`: Lynx starts Core in
 * an engine that has none. */
const HEX_CODES = Uint8Array.from({ length: 16 }, (_, i) => (i < 10 ? 48 : 87) + i);

/** A keyed resource as `resource()` keeps it on its unit. */
type BuiltDef = {
  readonly label: string;
  readonly config?: Scope.Config;
  readonly depends?: Scope.Depends | ((config: object) => Scope.Depends);
  readonly factory: (deps: object, ctx: Resource.KeyedCtx<Scope.Config>) => unknown;
};

/** Resolves one source on the reader's layer: a cell to its controller, any other unit as
 * `depends` delivers it. The layer's own `resolveEdge` makes it. */
type BuiltSlot = (dep: Scope.Dependency) => unknown;

function heldRows(lists: Map<string, string[]>): Set<string> {
  const held = new Set<string>();
  for (const keys of lists.values()) {
    for (const key of keys) held.add(key);
  }
  return held;
}

/** One source of an entry. `read` gives its input at each `get`: a cell's value, a reader's
 * value, a resource's built value (fixed until it builds again, ADR 0150 decision 7), any other
 * unit as it was when the entry built. A reader fills its slot with itself (`gives`); every other
 * source with its input. A cell or a reader is watched. */
type BuiltSource = {
  readonly key: string;
  readonly read: () => unknown;
  readonly watch?: (fn: () => void) => () => void;
  readonly gives?: Data.Reader<unknown> | undefined;
  /** This entry's watcher on a keyed resource it reads, while it watches. */
  heard?: BuiltWatcher;
};

/** A Set iterator visits new registrations too. Stop at the first one made during
 * this telling. A stop still takes effect immediately, without copying the set. */
type Watcher = Listener & { id: number };

let lastWatcher = 0;

function notify(watchers: Set<Watcher>, next: unknown, prev: unknown, last = lastWatcher): void {
  for (const watcher of watchers) {
    if (watcher.id > last) break;
    watcher.fn(next, prev);
  }
}

/** Each layer's entries, by unit number and config text. An entry is kept from its first read,
 * so readers that render together share it; its last watcher leaving drops it. An entry no one
 * ever watches lives as long as its layer. */
const builtKept = new WeakMap<object, Map<string, BuiltEntry>>();

/** A number per unit, given once: a unit is declared once (ADR 0057), so it is stable. */
const builtIds = new WeakMap<object, number>();
let builtLast = 0;

function idOf(unit: object): number {
  const known = builtIds.get(unit);
  if (known !== undefined) return known;

  builtIds.set(unit, ++builtLast);
  return builtLast;
}

/** The entry for a keyed resource read on a layer, kept or new. */
function builtReader(
  layer: Layer,
  chain: readonly Namespace[] | undefined,
  read: Data.Built<unknown>,
  slot: BuiltSlot,
): Data.Reader<unknown> {
  const def = (read.unit as { readonly def: BuiltDef }).def;
  const config: Record<string, unknown> = {};
  const key: Record<string, unknown> = {};
  for (const [field, entry] of Object.entries(def.config ?? NO_VALUES)) {
    config[field] = valueOf(def.label, field, entry, read.values[field]);
    key[field] = partOf(def.label, field, config[field]);
  }

  const text = `${idOf(read.unit)}${keyText(def.label, key as Data.Key)}`;
  const own = builtKept.get(layer) ?? new Map<string, BuiltEntry>();
  builtKept.set(layer, own);
  return own.get(text) ?? new BuiltEntry(own, text, def, config, slot, layer, chain);
}

/** A config key's value: the one given, else its tag's default. A required key with neither
 * raises, as a capsule's does (ADR 0120). Only `undefined` is not given: `null` is a value of
 * the key (ADR 0202). */
function valueOf(label: string, field: string, entry: Scope.ConfigEntry, given: unknown): unknown {
  const value = given === undefined ? ("kind" in entry ? entry.target : entry).def : given;
  if (value === undefined && needsConfig(entry)) raise("MissingConfig", { label, key: field });
  return value;
}

/** Whether a config value is a unit a keyed resource slot takes whole: a cell, a resource, a capsule
 * export, an operation. */
const isSlotUnit = (value: unknown): value is object =>
  isData(value) || isResource(value) || isReader(value) || isOperation(value);

/** Whether a config value is a key field's value as is (ADR 0202). A number that is not finite
 * passes here: the key's text raises it, with the field. */
const isKeyValue = (value: unknown): value is string | number | boolean | null =>
  value === null ||
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean";

/** A config value as key (ADR 0150, decisions 4, 8, 9; ADR 0202): a string, a number, a boolean
 * or `null` as is; a slot (a cell, a capsule export, a resource, an operation) as its unit's
 * number; a keyed read as its cell's number and its part. Anything else raises `InvalidKey`. An
 * operation is a caller: the factory may call it, and a cell write in it raises `WriteInRead`
 * (ADR 0152). */
function partOf(label: string, field: string, value: unknown): unknown {
  if (isKeyValue(value)) return value;
  if (isSlotUnit(value)) return [idOf(value)];
  if (!isEdge(value) || value.kind !== "read") return raise("InvalidKey", { label, field });

  const read = value as unknown as Data.Read<unknown>;
  return [
    idOf(read.cell),
    read.read,
    keyText(label, read.part),
    read.window && keyText(label, read.window),
  ];
}

type Parked = { readers: Set<BuiltEntry>; done: Promise<void> };

/** A keyed resource's watcher, with the value and the fault it last heard of. */
type BuiltWatcher = Watcher & {
  told: unknown;
  toldFault: { readonly error: unknown } | undefined;
};

/** One entry of a keyed resource (ADR 0150): one per unit and per config as text, on one layer. It
 * computes again only when an input is not the same as the last time. A compute is a build, so
 * it makes a resource span with the keyed resource's label (ADR 0157). The first watcher watches
 * its sources; the last one leaves, and it goes, as a keyed part does (ADR 0136). It reads its
 * slots and owns none of them. */
const builtPending = /* @__PURE__ */ new WeakMap<Promise<unknown>, Parked>();
let builtDepth = 0;
let builtPass = 0;
class BuiltEntry implements Data.Reader<unknown> {
  private seen = 0;
  declare private own: Map<string, BuiltEntry>;
  declare private text: string;
  declare private def: BuiltDef;
  declare private sources: BuiltSource[];
  /** Where a compute's span opens: the layer of the first reader, and its namespace chain. */
  declare private layer: Layer;
  declare private chain: readonly Namespace[] | undefined;
  private watchers = new Set<BuiltWatcher>();
  /** Its place in the list of looks. An array or a map would allocate in each batch. */
  private listed = false;
  private lookNext: BuiltEntry | undefined = undefined;
  /** While listed: the depth of the round that asked for the look, or -1 when none is due. */
  private lookDepth = -1;
  /** The ends the last compute registered, and the one context every compute gets. */
  private ends: (() => void)[] = [];
  declare private ctx: Resource.KeyedCtx<Scope.Config>;
  /** The last stop removes this hook unless close is already draining the layer. */
  declare private hook: DeferEntry | undefined;
  private stops: (() => void)[] = [];
  /** Null while ends run: a read must not rebuild from a source that just stopped (ADR 0157 d5). */
  declare private inputs: unknown[] | null | undefined;
  declare private value: unknown;
  declare private fault: { readonly error: unknown } | undefined;
  /** A pending build of a source: `get` throws it, so React suspends (ADR 0032, 0044). */
  declare private wait: Parked | undefined;
  declare private result: Promise<void> | undefined;
  declare private finish: ((error?: { error: unknown }) => void) | undefined;
  /** A failed build of a source: the entry's fault for as long as it lives. */
  private failed = false;
  constructor(
    own: Map<string, BuiltEntry>,
    text: string,
    def: BuiltDef,
    config: object,
    slot: BuiltSlot,
    layer: Layer,
    chain: readonly Namespace[] | undefined,
  ) {
    this.layer = layer;
    this.chain = chain;
    this.own = own;
    this.text = text;
    own.set(text, this);
    this.def = def;
    this.ctx = {
      config: config as Capsule.ConfigOf<Scope.Config>,
      defer: (end) => {
        if (!this.hook) {
          this.hook = { fn: () => this.end("close"), owned: undefined };
          addDefer(layer, this.hook);
        }

        this.ends.push(end);
      },
    };

    const depends = typeof def.depends === "function" ? def.depends(config) : def.depends;
    this.sources = Object.entries(depends ?? NO_VALUES).map(([key, dep]) =>
      BuiltEntry.source(key, dep as Scope.Dependency, slot),
    );
  }

  private static source(key: string, dep: Scope.Dependency, slot: BuiltSlot): BuiltSource {
    if (isResource(dep)) return { key, read: () => slot(dep) };

    const value = slot(dep);
    const kind = (dep as { readonly kind?: string }).kind;
    if (
      isData(dep) ||
      (isEdge(dep) && (kind === "reader" || kind === "read" || kind === "built"))
    ) {
      const reader = value as Data.Reader<unknown>;
      const gives = isData(dep) ? undefined : reader;
      return { key, read: () => reader.get(), watch: (fn) => reader.watch(fn), gives };
    }
    return { key, read: () => value };
  }

  /** A read or a watch on a closed scope is refused before it builds: that build's end could never
   * run (ADR 0157 d5). A read of a dropped entry goes to its key's live entry, as a
   * watch does: the dropped one would build again with no change (ADR 0157 d4). */
  get(): unknown {
    ensureOpen(this.layer);
    const live = this.own.get(this.text);
    if (live && live !== this) return live.get();

    if (!live && this.inputs !== null) this.own.set(this.text, this);
    this.pull();
    if (this.wait) throw (this.result ??= this.untilReady(this.wait));
    if (this.fault) throw this.fault.error;
    return this.value;
  }

  private pull(): void {
    /** Read each shared dependency once per outer get. A new top-level read must
     * still see writes inside batch, before watchers hear them (ADR 0207). */
    if (builtDepth++ === 0) builtPass++;
    try {
      if (this.seen !== builtPass) {
        this.fresh(this.def.label);
        this.seen = builtPass;
      }
    } finally {
      builtDepth--;
    }
  }

  /** A watch of a dropped entry goes to its key's live entry, or puts it back when the key has none.
   * So watchers share one entry per key (ADR 0150 d5), and that entry's end runs before its next
   * build (ADR 0157 d5). An entry with a watcher is always its key's entry, so its last leave
   * drops it from the map unchecked. A watch on a closed scope raises `Disposed`, also when the
   * entry has other watchers; so a live watch pays one open check (ADR 0157 As built). */
  watch(fn: (next: unknown, prev: unknown) => void): () => void {
    ensureOpen(this.layer);
    return (this.own.get(this.text) ?? this).join(fn);
  }

  /** A watch by an entry that has this one as its source `by`. */
  private follow(by: BuiltSource, wake: () => void): () => void {
    ensureOpen(this.layer);
    return (this.own.get(this.text) ?? this).join(wake, by);
  }

  /** Add a watcher to this entry, which is its key's entry or takes the key's empty place. The
   * first watcher watches the sources. A later one can join in a batch, before the entry heard of
   * its writes: it starts from the value now, and a look tells the others. */
  private join(fn: (next: unknown, prev: unknown) => void, by?: BuiltSource): () => void {
    const first = !this.watchers.size;
    if (first) this.own.set(this.text, this);
    this.fresh(this.def.label);
    if (first) {
      const wake = () => this.wake();
      for (const source of this.sources) {
        const { gives, watch } = source;
        if (gives instanceof BuiltEntry) this.stops.push(gives.follow(source, wake));
        else if (watch) this.stops.push(watch(wake));
      }
    } else if (inRound) this.lookLater();

    const watcher = { fn, id: ++lastWatcher, told: this.value, toldFault: this.fault };
    if (by) by.heard = watcher;
    this.watchers.add(watcher);
    return () => {
      if (this.watchers.delete(watcher)) this.discard();
    };
  }

  /** Unwatched reads share one retry. A watch can throw, so only its own
   * caller sees that failure. */
  private untilReady(wait: Parked): Promise<void> {
    if (!this.watchers.size) return wait.done;
    return new Promise((resolve, reject) => {
      this.finish = (fault) => (fault ? reject(fault.error) : resolve(wait.done));
    });
  }

  unpark(): void {
    this.wait?.readers.delete(this);
    this.finish?.();
    this.wait = this.result = this.finish = undefined;
  }

  /** React can lose a render before it subscribes. Its store tracks the entries
   * that render reached, including the one whose read suspended. */
  preview(visit: (reader: BuiltEntry, read: boolean) => boolean): void {
    if (!visit(this, !!this.seen)) return;
    for (const { gives } of this.sources) if (gives instanceof BuiltEntry) gives.preview(visit);
  }

  /** The last watcher left, or React dropped its store before subscribing. */
  discard(abandoned = false): void {
    if (this.watchers.size || this.own.get(this.text) !== this) return;
    this.own.delete(this.text);
    this.unpark();
    if (this.hook && !this.layer.closed) {
      removeDefer(this.layer, this.hook);
      this.hook = undefined;
    }
    this.end("last stop", abandoned);
  }

  private end(reason: "last stop" | "rebuild" | "close", collect = reason === "close"): void {
    const leaving = reason === "last stop";
    if (!leaving && !this.ends.length) return;

    const after = leaving && this.ends.length ? undefined : this.inputs;
    const steps = leaving ? this.stops.splice(0) : [];
    while (this.ends.length) steps.push(this.ends.pop()!);

    this.inputs = null;
    try {
      this.runEnds(steps, collect);
    } finally {
      this.inputs = after;
    }
  }

  /** Close collects every error in order (ADR 0027). Stop and rebuild see the first throw. */
  private runEnds(steps: (() => void)[], closing: boolean): void {
    let first: { error: unknown } | undefined;
    for (const end of steps) {
      try {
        end();
      } catch (error) {
        if (closing) addError(this.layer, error);
        else first ??= { error };
      }
    }

    if (first) throw first.error;
  }

  /** One continuation per pending source. A stop removes only the reader, so a
   * held promise still settles and a later read can join again. */
  private park(build: Promise<unknown>): void {
    this.wait = builtPending.get(build) ?? BuiltEntry.group(build);
    this.wait.readers.add(this);
  }

  private static group(build: Promise<unknown>): Parked {
    const readers = new Set<BuiltEntry>();
    const finish = (fault?: { error: unknown }) => {
      builtPending.delete(build);
      for (const reader of readers) reader.resume(fault);
    };

    const done = build.then(
      () => finish(),
      (error: unknown) => finish({ error }),
    );
    const group = { readers, done };
    builtPending.set(build, group);
    return group;
  }

  private resume(fault?: { error: unknown }): void {
    const finish = this.finish;
    this.wait = this.result = this.finish = undefined;
    if (fault) {
      this.failed = true;
      this.fault = fault;
    }

    try {
      if (!this.layer.closed) tell(this.def.label, () => this.wake());
      finish?.();
    } catch (error) {
      if (finish) finish({ error });
      else addError(this.layer, error);
    }
  }

  /** Compute again when an input changed: a failed compute is the entry's fault until the next.
   * An input that still builds parks the entry instead. */
  private fresh(label: string | undefined): void {
    if (this.inputs === null || this.wait || this.failed) return;
    const inputs = this.sources.map((source) => source.read());
    const pending = inputs.find((input) => input instanceof Promise);
    if (pending) return this.park(pending as Promise<unknown>);

    const last = this.inputs;
    if (last?.every((input, at) => Object.is(input, inputs[at]))) return;

    const deps: Record<string, unknown> = {};
    this.sources.forEach((source, at) => {
      deps[source.key] = source.gives ?? inputs[at];
    });
    this.inputs = inputs;
    const outer = computing;
    computing = label;
    const obs = this.layer.obs;
    const span = openSpan(obs, this.layer, undefined, this.def.label, "resource", this.chain);
    try {
      this.end("rebuild");
      this.value = this.def.factory(deps, this.ctx);
      this.fault = undefined;
      computing = outer;
      closeSpan(obs, span, "ok");
    } catch (error) {
      computing = outer;
      this.fault = { error };
      closeSpan(obs, span, "failed", error);
    }
  }

  /** A source changed or a build settled: compute now, and tell each watcher when the value or
   * the fault is not what it last heard. Another reader may have computed first, so it compares
   * with what each watcher heard, not with what this entry held.
   *
   * While rounds wait, an input can be ahead of its own telling. When a watcher then puts that
   * input back, its telling finds no change and wakes no one. So this entry looks once more when
   * no round waits. A wake with no round waiting sees the last values, so it cancels that look. */
  private wake(): void {
    if (waiting.length > roundAt) this.lookLater();
    else this.lookDepth = -1;
    this.fresh(computing);
    if (this.wait) return;

    this.sayRead();
    const { value, fault } = this;
    const last = lastWatcher;
    for (const watcher of this.watchers) {
      if (watcher.id > last) break;
      const prev = watcher.told;
      if (fault === watcher.toldFault && Object.is(prev, value)) continue;

      watcher.told = value;
      watcher.toldFault = fault;
      watcher.fn(value, prev);
    }
  }

  /** This entry can read a keyed resource before that one tells its value. That one must then
   * measure its next telling against what this entry read, or a value put back would wake no one. */
  private sayRead(): void {
    let at = 0;
    for (const { heard } of this.sources) {
      if (heard) heard.told = this.inputs?.[at];
      at++;
    }
  }

  private lookLater(): void {
    this.lookDepth = roundDepth;
    if (this.listed) return;

    this.listed = true;
    this.lookNext = looks;
    looks = this;
  }

  /** Leave the list of looks, as its first entry. */
  unlist(): void {
    looks = this.lookNext;
    this.lookNext = undefined;
    this.listed = false;
  }

  /** Wait as a round that wakes this entry, if its look is still due and it has a watcher. */
  look(): boolean {
    if (this.lookDepth < 0 || !this.watchers.size) return false;

    waiting.push({ label: this.def.label, depth: this.lookDepth, run: () => this.wake() });
    return true;
  }
}

/** The label of the keyed resource whose factory runs now (ADR 0152): a cell write raises while it is
 * set. */
let computing: string | undefined;

/** One round: the watchers of one write, told together. `depth` counts the writes that led to
 * it, so a watcher that writes 200 cells makes 200 rounds of one depth. */
type Round = { readonly label: string; readonly depth: number; readonly run: () => void };

/** The rounds that wait while a round runs, and the depth of the one that runs (ADR 0152). One
 * array serves every round: a write with no write inside it makes no round object. */
const waiting: Round[] = [];
let inRound = false;
let roundDepth = 0;
/** The first round that still waits. */
let roundAt = 0;
/** The keyed resources that look again when no other round waits, the last one first. A look is no
 * write: it keeps the depth of the round that asked for it. */
let looks: BuiltEntry | undefined;

/** The deepest chain of writes one write may set off: Vue's limit for one job. */
const ROUND_LIMIT = 100;

/** A write made while a round runs keeps its value at once; its own round waits until the
 * rounds before it are over, so each watcher hears the writes in the order they were made
 * (Svelte's subscriber queue). */
function waitRound(label: string, run: () => void): void {
  waiting.push({ label, depth: roundDepth + 1, run });
}

/** Tell the watchers of a cell write (ADR 0152): its round runs now, or waits when a round
 * runs. A write with no write inside it touches no queue. */
function tellWrite(layer: Layer, target: Data.Cell<unknown>, key: Namespace | undefined): void {
  if (inRound) return waitFlush(layer, target, key);

  inRound = true;
  if (key === undefined) flushCell(layer, target);
  else flushInheritedNsWatchers(layer, target, key);
  if (waiting.length === 0) inRound = false;
  else drainRounds(undefined);
}

/** A watcher threw, or a cell's own eq in a telling did (through {@link guardedEq}) (ADR 0152).
 * The catch sits at the watcher loop and in that eq, not around the write: a try inlined into
 * every write cost about 5 ns (box bench, 4M writes). In the first round the rounds that wait
 * still run and the round flag goes off, then the error goes on to the write; inside a waiting
 * round, {@link drainRounds} catches it. */
function watcherThrew(error: unknown): never {
  if (inRound && roundDepth === 0) drainRounds({ error });
  throw error;
}

/** A cell write while a reader builds a keyed resource (ADR 0152). Out of the write, so the write stays small
 * when V8 inlines it. */
function inRead(resource: string, target: Data.Cell<unknown>): never {
  return raise("WriteInRead", { resource, cell: target.label });
}

/** A hot write's round, queued. The closure is made here, not in the write: a closure in the
 * write would make V8 build its context on every write, round or not. */
function waitFlush(layer: Layer, target: Data.Cell<unknown>, key: Namespace | undefined): void {
  waitRound(target.label, () =>
    key === undefined ? flushCell(layer, target) : flushInheritedNsWatchers(layer, target, key),
  );
}

/** Tell the watchers of a write (ADR 0152) on a cold path. The hot writes open the round
 * inline, so V8 keeps their flush inlined. */
function tell(label: string, run: () => void): void {
  if (inRound) return waitRound(label, run);
  openRound(run);
}

/** Run `run` as the first round: each write it makes waits, then the rounds that wait run. A
 * throw from `run` is held, so those rounds still run before it goes on. */
function openRound(run: () => void): void {
  inRound = true;
  let failed: { readonly error: unknown } | undefined;
  try {
    run();
  } catch (error) {
    failed = { error };
  }
  drainRounds(failed);
}

/**
 * Run `work` now, and tell the readers of its writes once, when it ends (ADR 0207). A read
 * inside `work` sees each write made before it. A watcher hears each cell once, with the value
 * from before the batch and the last one; a cell that ends where it began tells no one. A batch
 * inside a batch, or inside a watcher, is part of the outer one. When `work` throws, its writes
 * stay, their readers are told, then the error goes on. Only the writes made before `work`
 * returns wait: a write after an `await` in it is told at once. Give it a sync function: the
 * promise of an async one goes nowhere, so its rejection reaches no one.
 *
 * @example
 * ```ts
 * batch(() => {
 *   for (const gone of shown) lines.delete(gone);
 *   for (const row of page) lines.set(row);
 * });
 * ```
 */
export function batch(work: () => void): void {
  if (inRound) work();
  else openRound(work);
}

/** No round waits: the next look that is due, if any, becomes one. */
function nextLook(): boolean {
  while (looks) {
    const entry = looks;
    entry.unlist();
    if (entry.look()) return true;
  }
  return false;
}

/** Run the rounds that waited, then close. A chain deeper than the limit raises `UpdateDepth`.
 * A watcher that throws ends its own round only: the rounds that wait still run, then the first
 * error goes to the first write. */
function drainRounds(first: { readonly error: unknown } | undefined): void {
  let failed = first;
  try {
    for (let at = 0; at < waiting.length || nextLook(); at++) {
      const next = waiting[at] as Round;
      if (next.depth > ROUND_LIMIT) tooDeep(waiting, at);

      roundDepth = next.depth;
      roundAt = at + 1;
      try {
        next.run();
      } catch (error) {
        failed ??= { error };
      }
    }
  } finally {
    inRound = false;
    roundDepth = 0;
    waiting.length = 0;
    roundAt = 0;
    while (looks) looks.unlist();
  }
  if (failed !== undefined) throw failed.error;
}

/** The chain of writes is deeper than the limit: name the last cells written, oldest first. */
function tooDeep(queue: readonly Round[], at: number): never {
  const cells = queue.slice(Math.max(0, at - 7), at + 1).map((each) => each.label);
  return raise("UpdateDepth", { depth: (queue[at] as Round).depth, cells });
}

/** End an open span: its end, status, and error or exit, then history, export and log. A value
 * that answers with a string `kind`, or an rpc `Refused`, names its exit in `tinker.exit`; a plain
 * value names none. In this end block so the hot helpers above keep one-byte V8 slots. */
function endSpan(obs: Obs, span: SpanImpl, status: "ok" | "failed", out: unknown): void {
  const end = obs.clock();
  span.end = end;
  span.status = status;
  if (status === "failed") span.error = out;
  else if (typeof out === "object") markExit(span, out);

  if (obs.limit > 0) {
    obs.history.push(span);
    if (obs.history.length > obs.limit) obs.history.shift();
  }

  const sink = obs.export;
  if (sink) isolate(() => sink(span));
  logStep(obs, span, status, end);
}

/** A plain run's first steps, kept out of {@link runOnce} so its bytecode stays in the inline
 * budget (F1): the capsule check before any work (ADR 0121), then the open check, then the span.
 * The `on` test before {@link openSpan} keeps that call cold when observing is off, so its
 * 78 bytes leave runOnce's shared TurboFan budget. In this end block so the hot helpers above
 * keep one-byte V8 slots. */
function openRun(
  layer: Layer,
  target: Operation.Handle<unknown, unknown>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller: RunState | undefined,
): SpanImpl | undefined {
  checkUnit(layer, target);
  ensureRunning(layer, caller);
  return layer.obs.on
    ? openSpan(layer.obs, layer, up, target.label, "operation", chain, target)
    : undefined;
}

/** A tag's value as `depends` takes it (ADR 0151): a unit in a slot arrives as that unit
 * would, any other value as is. A resource in it is held as one named in `depends` is. */
function slotOf(
  layer: Layer,
  value: unknown,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller: RunState | undefined,
  selected: Selection | undefined,
): unknown {
  return isUnit(value)
    ? resolveSelectedDep(layer, value as Scope.Dependency, up, chain, selected, caller)
    : value;
}

/** A tag edge in `depends`: each unit in it arrives as `depends` delivers that unit (ADR 0151). */
function tagSlot(
  layer: Layer,
  dep: Edge<string, unknown>,
  up: SpanImpl | undefined,
  chain: readonly Namespace[] | undefined,
  caller: RunState | undefined,
  selected?: Selection,
): unknown {
  const raw = tagEdge(layer, dep, chain);
  if (dep.kind === "all") {
    const items = (raw as unknown[]).map((value) =>
      slotOf(layer, value, up, chain, caller, selected),
    );
    return items.some(isThenable) ? Promise.all(items) : items;
  }
  if (dep.kind !== "optional") return slotOf(layer, raw, up, chain, caller, selected);

  const found = raw as Tag.Presence<unknown>;
  if (!found.present) return found;

  const value = slotOf(layer, found.value, up, chain, caller, selected);
  return isThenable(value)
    ? (value as PromiseLike<unknown>).then((built) => ({ present: true, value: built }))
    : { present: true, value };
}

/** An edge as `scope.resolve` reads it: a tag edge as bound, any other as `depends` does. */
function edgeValue(
  layer: Layer,
  target: Edge<string, unknown>,
  chain: readonly Namespace[] | undefined,
): unknown {
  return isTag(target.target) && target.kind !== "controller"
    ? tagEdge(layer, target, chain)
    : resolveEdge(layer, target, undefined, chain);
}

/** A tag edge's value as bound: a unit in it stays a handle, as `scope.resolve` and a start
 * hook's config read it (ADR 0151, point 4). */
function tagEdge(
  layer: Layer,
  dep: Edge<string, unknown>,
  chain: readonly Namespace[] | undefined,
): unknown {
  const target = dep.target as Tag.Handle<unknown>;
  if (dep.kind === "all") return tagAll(layer, target, chain);
  if (dep.kind === "optional") return tagFind(layer, target, chain);
  return tagRequired(layer, target, chain);
}

/** The value a {@link heldDep} read for a tag that holds no unit, handed to its loop. */
let plainValue: unknown;
const PLAIN = Symbol() as unknown as Scope.Dependency;

/** A slot is an alias in `depends` (ADR 0151): a bare or required tag that holds a unit stands
 * for that unit, so the unit builds, parks, borrows and keeps its edges as if named there. A tag
 * that holds a plain value gives {@link PLAIN}, its value in {@link plainValue}: one tag walk. */
function heldDep(
  layer: Layer,
  dep: Scope.Dependency,
  chain: readonly Namespace[] | undefined,
): Scope.Dependency {
  const tag = isTag(dep) ? dep : isTagEdge(dep) && dep.kind === "required" ? dep.target : undefined;
  if (tag === undefined) return dep;

  const value = tagRequired(layer, tag as Tag.Handle<unknown>, chain);
  if (isUnit(value)) return value as Scope.Dependency;

  plainValue = value;
  return PLAIN;
}

/** A list or optional slot's units become the building resource's dependencies, as named ones do. */
function heldEdges(
  layer: Layer,
  dep: Scope.Dependency,
  dependent: Resource.Handle<unknown> | undefined,
  chain: readonly Namespace[] | undefined,
  state: ResourceState | undefined,
  gen: number | undefined,
): void {
  if (!isTagEdge(dep)) return;

  for (const unit of heldUnits(layer, dep, chain)) {
    registerEdge(layer, unit as Scope.Dependency, dependent, chain, state, gen);
  }
}

/** A still-building resource, direct or in a slot, parks for the body to await (ADR 0044). */
function parks(value: unknown, dep: Scope.Dependency): boolean {
  return isThenable(value) && (isResource(dep) || isTagEdge(dep));
}

/** A tag edge: `.required`, `.optional` or `.all` of a tag. */
function isTagEdge(dep: unknown): dep is Edge<string, unknown> {
  return isEdge(dep) && isTag(dep.target);
}

/** A unit a slot may hold: a cell, a resource, an operation, a read or another edge. */
function isUnit(value: unknown): boolean {
  return isData(value) || isResource(value) || isOperation(value) || isEdge(value);
}

/** The units a list or optional slot holds, for their dependency edges. */
function heldUnits(
  layer: Layer,
  dep: Edge<string, unknown>,
  chain: readonly Namespace[] | undefined,
): readonly unknown[] {
  const raw = tagEdge(layer, dep, chain);
  if (dep.kind === "all") return raw as unknown[];

  const found = raw as Tag.Presence<unknown>;
  return dep.kind === "optional" && found.present ? [found.value] : [];
}
