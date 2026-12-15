import { isError, isStarting } from "@tinkered/core";
import type {
  Data,
  Namespace,
  Observe,
  Operation,
  Resource,
  RunResult,
  Scope,
} from "@tinkered/core";
import type { ReactNode } from "react";
import {
  createContext,
  createElement,
  use,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { raise } from "./errors";

export { isError } from "./errors";
export type { Errors } from "./errors";

/** No DOM means a server render: one pass, no commit, no effects, no subscription. Like React's
 * `useSyncExternalStore` server snapshot, a hook there reads once and keeps nothing. Hydration
 * does not compare hook lists, so the server may call fewer hooks than the client. Trap: any
 * renderer with no DOM that does commit takes this path too, and its views do not re-render on a
 * change: React Native, a Web Worker renderer, Ink, react-test-renderer. */
const IS_SERVER = typeof document === "undefined";

/** What a provider gives its subtree: the scope hooks resolve against, and the reset namespace
 * head a React session saved. One context, not two: each provider fiber above a component is one
 * more step in React's walk for every sibling that does not re-render. */
type Bound = {
  readonly scope: Scope.Handle;
  readonly ns: Namespace | undefined;
  /** One number for each Bound. A provider keys its subtree with it, so a new Bound mounts the
   * subtree again and a `useData` call may hold its Bound for the life of its component. */
  readonly key: number;
};

let serial = 0;

const ScopeContext = createContext<Bound | undefined>(undefined);

/** An independent scope clears an outer React session's reset key. */
const bind = (scope: Scope.Handle, ns?: Namespace): Bound => ({ scope, ns, key: ++serial });

/** Provide a Bound to a subtree. The key makes React mount the subtree again for a new Bound
 * (ADR 0144). The owning providers did that before the key: they render nothing between two
 * scopes. */
const provide = (bound: Bound, children: ReactNode): ReactNode =>
  createElement(ScopeContext.Provider, { key: bound.key, value: bound, children });

/** The stable no-selector fallback for {@link useData}: a module constant so the selector handed to
 * the store keeps a stable identity across renders (a fresh closure would defeat its memoization). */
const identity = <V>(value: V): V => value;

/** Props for {@link ScopeProvider}: either an app-owned `scope` (the app closes it), or a `create`
 * factory the provider owns and closes on unmount. Exactly one. */
export type ScopeProviderProps =
  | {
      readonly scope: Scope.Handle | Scope.Starting;
      readonly create?: never;
      readonly children: ReactNode;
    }
  | {
      readonly create: () => Scope.Handle | Scope.Starting;
      readonly scope?: never;
      readonly children: ReactNode;
    };

/** A starting root (ADR 0128): wait for its `ready` with React's `use`, so a `<Suspense>` above
 * shows its fallback, then provide the started handle. A failed start throws to the nearest
 * error boundary. */
function StartedScopeProvider(props: {
  readonly scope: Scope.Starting;
  readonly children: ReactNode;
}): ReactNode {
  const scope = use(props.scope.ready);
  const value = useMemo(() => bind(scope), [scope]);
  return provide(value, props.children);
}

/** A reducer shared by all views cannot capture a provider in React's update queue. */
function bump(n: number): number {
  return n + 1;
}

type CreateScope = () => Scope.Handle | Scope.Starting;
type Owned = Bound | { error: unknown } | undefined;

/** The provider owns the snapshot. React only queues a revision number. A queued
 * handle would stay alive after unmount until the next render. */
class Provider {
  private readonly notify: () => void;
  source: CreateScope | Scope.Options | undefined;
  parent: Bound | undefined;
  rendered: Owned;
  value: Owned;
  private scope: Scope.Handle | Scope.Starting | undefined;
  private starting: Promise<void> | undefined;
  private released = false;

  constructor(notify: () => void) {
    this.notify = notify;
  }

  open = (): (() => void) => {
    if (this.released) this.released = false;
    else this.start();
    return this.release;
  };

  private start(): void {
    const source = this.source;
    if (typeof source === "function") {
      const scope = source();
      this.scope = scope;
      if (isStarting(scope)) {
        const work: Promise<void> = scope.ready.then(
          (started) => this.settle(work, bind(started)),
          (error: unknown) => this.settle(work, { error }),
        );
        this.starting = work;
        return;
      }
      this.value = bind(scope);
    } else {
      const parent = this.parent!;
      const session = parent.scope.createSession(source);
      this.scope = session;

      const ns = source?.ns;
      let head: Namespace | undefined;
      if (ns === undefined) head = parent.ns;
      else if ("tags" in ns) head = ns;
      else [head] = ns;
      this.value = bind(session, head);
    }

    this.notify();
  }

  private settle(work: Promise<void>, value: Owned): void {
    if (this.starting !== work) return;
    this.starting = undefined;
    this.value = value;
    this.notify();
  }

  /** A StrictMode replay after a Suspense reveal takes the rendered handle
   * back before the microtask. An unused handle closes immediately (ADR 0031). */
  private release = (): void => {
    if (!this.value || this.rendered !== this.value) return this.close();
    this.released = true;
    queueMicrotask(() => {
      if (this.released) this.close();
    });
  };

  /** A hidden Activity keeps the provider. Drop its snapshot before closing
   * so that a later render waits for a fresh handle. Close owns its errors (ADR 0027). */
  private close(): void {
    const scope = this.scope!;
    this.released = false;
    this.scope = undefined;
    this.starting = undefined;
    this.value = this.rendered = undefined;

    this.notify();
    return void scope.close();
  }
}

function useOwned(
  children: ReactNode,
  source: CreateScope | Scope.Options | undefined,
  parent?: Bound,
): ReactNode {
  const [, notify] = useReducer(bump, 0);
  const [owner] = useState(() => new Provider(notify));
  owner.source = source;
  owner.parent = parent;

  useEffect(owner.open, [owner]);

  const owned = owner.value;
  owner.rendered = owned;

  if (owned === undefined) return null;
  if ("error" in owned) throw owned.error;
  return provide(owned, children);
}

function OwnedScopeProvider(props: {
  readonly create: CreateScope;
  readonly children: ReactNode;
}): ReactNode {
  return useOwned(props.children, props.create);
}

/** Put a `@tinkered/core` scope on React context for the subtree. Hooks resolve against the nearest
 * provider's scope. This independent scope clears an outer React session's reset key. */
export function ScopeProvider(props: ScopeProviderProps): ReactNode {
  const scope = props.scope;
  const started = scope === undefined || isStarting(scope) ? undefined : scope;
  const value = useMemo(() => (started === undefined ? undefined : bind(started)), [started]);

  if (scope === undefined) {
    return createElement(OwnedScopeProvider, { create: props.create, children: props.children });
  }
  if (isStarting(scope)) {
    return createElement(StartedScopeProvider, { scope, children: props.children });
  }
  return provide(value!, props.children);
}

/** Open a child session for a subtree: created on mount from the nearest scope, force-closed at
 * most one microtask after unmount — a React subtree's mount lifetime IS a session lifetime (ADR 0031). Hooks
 * under it resolve against the session (the nearest `Handle`), so a `data` write is shadowed and does
 * not reach the parent. Created in an effect (StrictMode-safe, like {@link ScopeProvider}'s `create`
 * mode): StrictMode's first mount closes its session, which no render used yet, and the next live
 * mount opens a fresh one; a replay after the children rendered keeps the session (see below). A
 * new nearest scope mounts this provider again (ADR 0144), so a session is never shown under
 * another parent.
 * The reset namespace head is saved with this session, including an inherited key.
 * `options` apply when the session is created — changing them for the same parent has no effect until
 * the provider remounts.
 *
 * A session its children never rendered with closes in the cleanup. A rendered one closes one
 * microtask later: StrictMode replays the effect each time a `<Suspense>` shows this provider again,
 * and that replay takes the same session back, so the children keep the data they loaded and do
 * not suspend in a loop. A real unmount has no replay, so the session still closes. */
export function SessionProvider(props: {
  readonly children: ReactNode;
  readonly options?: Scope.Options;
}): ReactNode {
  return useOwned(props.children, props.options, useBound("useScope"));
}

/** Read the nearest scope `Handle`. Raises `NoProvider` when used outside a {@link ScopeProvider}. */
export function useScope(): Scope.Handle {
  return useBound("useScope").scope;
}

/** The nearest provider's scope and saved namespace head, from one context read. */
function useBound(hook: string): Bound {
  const bound = useContext(ScopeContext);
  if (!bound) raise("NoProvider", { hook });
  return bound;
}

export declare namespace UseData {
  /** Options for {@link useData}: `writable` returns `[value, set]` (a `useState`-like pair) instead
   * of the bare value; `isEqual` compares selected slices (default `Object.is`). */
  export type Options<S> = {
    readonly isEqual?: (a: S, b: S) => boolean;
    readonly writable?: boolean;
  };
  /** The pair `useData(cell, { writable: true })` returns: the (selected) value and the cell's `set`. */
  export type Pair<T, S> = readonly [value: S, set: (value: T) => void];
}

/** Reactively read a `data` cell: returns its current value and re-renders when it changes. */
export function useData<T>(cell: Data.Cell<T>): T;

/** Reactively read a capsule's cell export (`talk.point`, ADR 0123). Read-only: no writable pair. */
export function useData<T>(view: Data.View<T>): T;

/** Reactively read one member or one part of a keyed cell, with the key given at each render:
 * `useData(tasks.where({ project }))` (ADR 0136). It re-renders only when that part changes; a
 * new key leaves the old part. Read-only: write through an op. */
export function useData<T>(read: Data.Read<T>): T;

/** Reactively read a keyed resource (ADR 0150): `useData(prView({ viewer, mode }))`, or the bare unit
 * when it needs no config. Every reader of the same config shares one entry; a new config leaves
 * the old one. */
export function useData<T>(read: Data.Built<T>): T;

/** Reactively read a slice of a capsule's cell export. */
export function useData<T, S>(
  view: Data.View<T>,
  selector: (value: T) => S,
  isEqual?: (a: S, b: S) => boolean,
): S;

/** Reactively read a slice of a `data` cell: returns `selector(value)` and re-renders only when the
 * slice changes (`isEqual`, default `Object.is`). Lets a component subscribe to part of a cell. */
export function useData<T, S>(
  cell: Data.Cell<T>,
  selector: (value: T) => S,
  isEqual?: (a: S, b: S) => boolean,
): S;

export function useData<T>(
  cell: Data.Cell<T>,
  options: UseData.Options<T> & { readonly writable: true },
): UseData.Pair<T, T>;

/** Read a slice and write the whole cell: `[selector(value), set]`. */
export function useData<T, S>(
  cell: Data.Cell<T>,
  selector: (value: T) => S,
  options: UseData.Options<S> & { readonly writable: true },
): UseData.Pair<T, S>;

export function useData<T, S>(
  cell: Source<T>,
  a?: ((value: T) => S) | UseData.Options<T>,
  b?: ((a: S, b: S) => boolean) | UseData.Options<S>,
): T | S | UseData.Pair<T, T | S> {
  return IS_SERVER ? readData(useScope(), cell, a, b) : useStoreData(cell, a, b);
}

function useStoreData<T, S>(
  cell: Source<T>,
  a: ((value: T) => S) | UseData.Options<T> | undefined,
  b: ((a: S, b: S) => boolean) | UseData.Options<S> | undefined,
): T | S | UseData.Pair<T, T | S> {
  const selector = typeof a === "function" ? a : undefined;
  const options = typeof a === "function" ? (typeof b === "function" ? undefined : b) : a;
  const isEqual = typeof b === "function" ? b : options?.isEqual;
  const writable = wantsPair(cell, options);

  const store = useDataStore(cell, selector, isEqual);
  const value = useSyncExternalStore(store.subscribe, store.read, store.read);

  return writable ? [value, store.set] : value;
}

/** A server read: no controller and no store. `set` is built here and finds its controller only
 * when called. */
function readData<T, S>(
  scope: Scope.Handle,
  cell: Source<T>,
  a: ((value: T) => S) | UseData.Options<T> | undefined,
  b: ((a: S, b: S) => boolean) | UseData.Options<S> | undefined,
): T | S | UseData.Pair<T, T | S> {
  if (isView(cell)) {
    const value = readableOf(scope, cell).get();
    return typeof a === "function" ? a(value) : value;
  }

  const raw = scope.resolve(cell);
  const value = typeof a === "function" ? a(raw) : raw;
  const options = typeof a === "function" ? b : a;
  if (typeof options !== "object" || options.writable !== true) return value;

  return [value, (next: T) => scope.controller(cell).set(next)];
}

function useDataStore<T, S>(
  cell: Source<T>,
  selector: ((value: T) => S) | undefined,
  isEqual: ((a: T, b: T) => boolean) | ((a: S, b: S) => boolean) | undefined,
): DataStore<T, T | S> {
  const { scope } = useHeld();
  const controller = readableOf(scope, cell);
  const source = selector || isEqual ? controller : undefined;

  /** Different views can share a controller. A raw render can suspend, so only a committed
   * switch away from that controller may discard its slice. */
  const store = useMemo(() => source && createDataStore<T, S>(scope, cell, source), [source]);

  if (!store) return rawStoreOf(scope, cell, controller);
  store.select = selector ?? (identity as (value: T) => S);
  store.equal = (isEqual ?? Object.is) as (a: S, b: S) => boolean;
  return store;
}

/** The Bound of one `useData` call. The context is read in the first render only: a later render
 * that read it would cost a context item for this component and a check for each sibling
 * (ADR 0144). It is safe because a provider keys its subtree with its Bound. `use` is the context
 * read that React allows inside a condition. */
function useHeld(): Bound {
  const own = useRef<Bound | undefined>(undefined);
  const held = own.current;
  if (held !== undefined) return held;

  const bound = use(ScopeContext);
  if (!bound) raise("NoProvider", { hook: "useScope" });
  return (own.current = bound);
}

/** What `useData` reads: a cell, or a read edge (a capsule's cell export, ADR 0123; a keyed read,
 * ADR 0136; a keyed resource read, ADR 0150). */
type Source<T> = Data.Cell<T> | Data.View<T> | Data.Read<T> | Data.Built<T>;

/** A read edge: it has a `kind`, and a cell has none. */
const isView = <T>(target: Source<T>): target is Data.View<T> | Data.Read<T> | Data.Built<T> =>
  (target as { kind?: unknown }).kind !== undefined;

/** A writable pair only for a cell: a capsule's cell export answers the bare value. */
function wantsPair<T>(
  cell: Source<T>,
  options: { readonly writable?: boolean } | undefined,
): boolean {
  return options?.writable === true && !isView(cell);
}

/** What a store reads through: a cell's controller, or a capsule export's reader (no `set`). */
type Readable<T> = Data.Reader<T> & { readonly set?: (value: T) => void };

/** A cell reads through its controller; a view, a keyed read, and a keyed resource read through the
 * reader the scope resolves them to. */
function readableOf<T>(scope: Scope.Handle, cell: Source<T>): Readable<T> {
  return isView(cell) ? scope.resolve(cell) : scope.controller(cell);
}

/** What `useSyncExternalStore` needs from a cell, plus the write half of the writable pair. */
type DataStore<T, S> = {
  subscribe: (notify: () => void) => () => void;
  read: () => S;
  set: (value: T) => void;
};

/** Raw and selected stores keep the same fields in the same order at the hook's read sites.
 * A selector's cached slice belongs to its component; raw stores are shared per controller. */
type SelectingStore<T, S> = DataStore<T, T | S> & {
  select: (value: T) => S;
  equal: (a: S, b: S) => boolean;
  /** Set once `subscribe` meets the closed scope. From then on `read` gives {@link last}: Core's
   * held controller reads the initial value after a close (ADR 0069), and that change would make
   * React render again and raise `Disposed` (ADR 0144 d3). */
  closed: boolean;
  /** The raw value of the last read while the scope was open. */
  last: T;
};

/** The raw store rides on its controller: a property read, not a hash lookup. */
const RAW = Symbol("raw store");

type RawHolder<T> = { [RAW]?: WeakRef<DataStore<T, T>> };

/** React holds the store through its callbacks, including between StrictMode subscriptions.
 * The controller shares it weakly because a first render that suspends may never subscribe
 * or run cleanup. Only a live reader needs the snapshot if the scope closes. */
function rawStoreOf<T>(
  scope: Scope.Handle,
  cell: Source<T>,
  controller: Readable<T>,
): DataStore<T, T> {
  const holder = controller as RawHolder<T>;
  const kept = holder[RAW]?.deref();
  if (kept !== undefined) return kept;

  const store = createDataStore<T, T>(scope, cell, controller, true);
  holder[RAW] = new WeakRef(store);
  return store;
}

function createDataStore<T, S>(
  scope: Scope.Handle,
  cell: Source<T>,
  controller: Readable<T>,
  raw = false,
): SelectingStore<T, S> {
  let memo:
    | { raw: T; slice: S; select: (value: T) => S; equal: (a: S, b: S) => boolean }
    | undefined = undefined;
  const store: SelectingStore<T, S> = {
    select: identity as (value: T) => S,
    equal: Object.is,
    closed: false,
    last: controller.get(),
    /** A scope can close between render and subscribe (ADR 0144 d3). Keep the last value
     * then. Check the scope after watch because a shared keyed reader may accept a watch
     * after close, and checking first would build twice under StrictMode. */
    subscribe: (notify: () => void) => {
      let stop: () => void = noop;
      try {
        stop = controller.watch(notify);
        readableOf(scope, cell);
        return stop;
      } catch (error) {
        stop();
        if (!isError(error, "Disposed")) throw error;
        store.closed = true;
        return noop;
      }
    },
    read: raw
      ? () => (store.closed ? store.last : (store.last = controller.get()))
      : () => {
          const value = store.closed ? store.last : (store.last = controller.get());
          const prev = memo;
          const { select, equal } = store;
          if (!prev) {
            const slice = store.select(value);
            memo = { raw: value, slice, select, equal };
            return slice;
          }
          const same = prev.select === select && prev.equal === equal;
          if (same && Object.is(prev.raw, value)) return prev.slice;

          const slice = store.select(value);
          const kept = same && store.equal(prev.slice, slice) ? prev.slice : slice;
          prev.raw = value;
          prev.slice = kept;
          prev.select = select;
          prev.equal = equal;
          return kept;
        },
    set: (value: T) => controller.set?.(value),
  };
  return store;
}

/** The nearest scope's read/write controller for a `data` cell (`get`/`set`/`update`/`watch`).
 * For writes: a component that only holds a controller subscribes to nothing, so a write-only view
 * never re-renders when the cell changes. Read reactively with {@link useData} instead. */
export function useController<T>(cell: Data.Cell<T>): Scope.DataController<T> {
  return useScope().controller(cell);
}

type Outcome<T> =
  | { readonly ok: true; readonly value: T; readonly error?: never }
  | { readonly ok: false; readonly error: unknown; readonly value?: never };

export declare namespace Query {
  /** `suspense: false` renders local query state. `ns` selects the same named bucket for reads
   * and refetch. Without it, the scope's ambient namespace supplies reads and a React session
   * supplies the reset key when known. */
  export type Options = { readonly suspense?: boolean; readonly ns?: Namespace };
  /** The build state of a resource read with `{ suspense: false }`: a synchronous build is `success`
   * at once; an async build is `pending` until it settles; a failed build stays `error` until
   * `refetch` clears the selected bucket. The next read can build a fresh generation or reuse
   * a fallback that remains in the namespace chain. */
  export type State<T> =
    | { readonly status: "pending"; readonly data: undefined; readonly error: undefined }
    | { readonly status: "success"; readonly data: T; readonly error: undefined }
    | { readonly status: "error"; readonly data: undefined; readonly error: unknown };
  export type Handle<T> = State<T> & {
    readonly isPending: boolean;
    readonly isSuccess: boolean;
    readonly isError: boolean;
    readonly refetch: () => void;
  };
}

const QUERY_OPTIONS: Query.Options = {};

type QueryGroup<T> = {
  owners: Set<ResourceOwner<T>>;
  settled: Query.State<Awaited<T>> | undefined;
  work: Promise<void> | undefined;
};

/** Query snapshots belong to one resource owner and stay unchanged until their visible state changes. */
class ResourceOwner<T> {
  private static groups: WeakMap<Promise<unknown>, QueryGroup<unknown>> | undefined;
  scope: Scope.Handle;
  handle: Resource.Handle<T>;
  ns: Namespace | undefined;
  private force: () => void;
  controller: Scope.ResourceController<T>;
  inherited: Namespace | undefined = undefined;
  pending: Promise<Awaited<T>> | undefined = undefined;
  private settledKey: Promise<Awaited<T>> | undefined = undefined;
  private settled: Query.State<Awaited<T>> | undefined = undefined;
  private cached: Query.Handle<Awaited<T>> | undefined = undefined;

  constructor(
    scope: Scope.Handle,
    handle: Resource.Handle<T>,
    ns: Namespace | undefined,
    force: () => void,
  ) {
    this.scope = scope;
    this.handle = handle;
    this.ns = ns;
    this.force = force;
    this.controller = scope.controller(handle, ns === undefined ? undefined : { ns });
  }

  private refetch = (): void => {
    const selected = this.ns ?? this.inherited;
    if (selected === undefined || this.handle.target === "scope") this.scope.release(this.handle);
    else this.scope.releaseNs(this.handle, selected);
    this.force();
  };

  effect = (): (() => void) | undefined => {
    const pending = this.pending;
    if (pending === undefined) return;

    const group = ResourceOwner.observe<T>(pending);
    if (group.settled !== undefined) {
      this.publish(pending, group.settled);
      return;
    }

    group.owners.add(this);
    return () => {
      group.owners.delete(this);
    };
  };

  /** The promise can outlive every view. Its callbacks must never capture the first owner. */
  private static observe<T>(pending: Promise<Awaited<T>>): QueryGroup<T> {
    ResourceOwner.groups ??= new WeakMap();
    const existing = ResourceOwner.groups.get(pending) as QueryGroup<T> | undefined;
    if (existing !== undefined) return existing;

    const group: QueryGroup<T> = { owners: new Set(), settled: undefined, work: undefined };
    ResourceOwner.groups.set(pending, group);
    function finish(result: Query.State<Awaited<T>>): void {
      group.work = undefined;
      group.settled = result;
      for (const owner of group.owners) owner.publish(pending, result);
      group.owners.clear();
    }

    group.work = pending.then(
      (data) => finish({ status: "success", data, error: undefined }),
      (error: unknown) => finish({ status: "error", data: undefined, error }),
    );
    return group;
  }

  private publish(key: Promise<Awaited<T>>, state: Query.State<Awaited<T>>): void {
    this.settledKey = key;
    this.settled = state;
    this.force();
  }

  query(
    failed: boolean,
    error: unknown,
    value: Scope.ResourceValue<T> | undefined,
    pending: Promise<Awaited<T>> | undefined,
  ): Query.Handle<Awaited<T>> {
    if (failed) return this.snapshot("error", undefined, error);
    if (pending === undefined) return this.snapshot("success", value as Awaited<T>, undefined);
    const done = this.settledKey === pending ? this.settled : undefined;
    if (done === undefined) return this.snapshot("pending", undefined, undefined);
    return this.snapshot(done.status, done.data, done.error);
  }

  private snapshot(
    status: Query.State<T>["status"],
    data: Awaited<T> | undefined,
    err: unknown,
  ): Query.Handle<Awaited<T>> {
    const cached = this.cached;
    if (
      cached !== undefined &&
      cached.status === status &&
      Object.is(cached.data, data) &&
      Object.is(cached.error, err)
    ) {
      return cached;
    }
    return (this.cached = {
      status,
      data,
      error: err,
      isPending: status === "pending",
      isSuccess: status === "success",
      isError: status === "error",
      refetch: this.refetch,
    } as Query.Handle<Awaited<T>>);
  }
}

/** Read a resource's built value from the nearest scope. A synchronously-built resource returns its
 * value directly (no promise). An async build suspends: the promise is handed to React's `use`, so a
 * `<Suspense>` fallback shows while pending and the value renders once it settles. Core builds once
 * per owner and returns the same promise on every resolve (including a rejected build, which stays
 * until release), so a Suspense retry reuses that promise rather than rebuilding (ADR 0032).
 * With `{ suspense: false }` nothing suspends or throws: the hook returns a react-query-like
 * `{ status, data, error, isPending, isSuccess, isError, refetch }` for a local loading state.
 * An explicit `ns` selects both reads and refetch; otherwise refetch uses the React session's
 * saved head when known. Clearing a head leaves fallback buckets intact, so the next read may
 * reuse a fallback. Shared scope resources retain their broad release (see {@link useRelease}). */
export function useResource<T>(
  handle: Resource.Handle<T>,
  options?: { suspense?: true; ns?: Namespace },
): Awaited<T>;

export function useResource<T>(
  handle: Resource.Handle<T>,
  options: { suspense: false; ns?: Namespace },
): Query.Handle<Awaited<T>>;

export function useResource<T>(
  handle: Resource.Handle<T>,
  options: Query.Options = QUERY_OPTIONS,
): Awaited<T> | Query.Handle<Awaited<T>> {
  const bound = useBound("useScope");
  const scope = bound.scope;
  if (IS_SERVER) return readServerResource(bound, handle, options);

  const ns = options.ns;
  const inherited = bound.ns;
  const [, force] = useReducer(bump, 0);
  const ref = useRef<ResourceOwner<T> | undefined>(undefined);

  if (options.suspense !== false) return useSuspendedResource(scope, handle, ns);

  let owner = ref.current;
  if (owner === undefined || owner.handle !== handle || owner.ns !== ns) {
    owner = ref.current = new ResourceOwner(scope, handle, ns, force);
  }

  owner.inherited = inherited;

  return useQueryResource(owner);
}

/** A server render never runs the effect that would observe a pending build, so the owner gets
 * no `force` and the hooks of the client path are skipped. */
function readServerResource<T>(
  bound: Bound,
  handle: Resource.Handle<T>,
  options: Query.Options,
): Awaited<T> | Query.Handle<Awaited<T>> {
  if (options.suspense !== false) return readSuspended(bound.scope, handle, options.ns);

  const owner = new ResourceOwner(bound.scope, handle, options.ns, noop);
  owner.inherited = bound.ns;
  return readQuery(owner);
}

/** A suspending read keeps no owner: it hands out no refetch and observes nothing. The hooks
 * above and the effect here keep the hook order of the query path. */
function useSuspendedResource<T>(
  scope: Scope.Handle,
  handle: Resource.Handle<T>,
  ns: Namespace | undefined,
): Awaited<T> {
  useEffect(noop, [scope, undefined]);

  return readSuspended(scope, handle, ns);
}

function readSuspended<T>(
  scope: Scope.Handle,
  handle: Resource.Handle<T>,
  ns: Namespace | undefined,
): Awaited<T> {
  const value = ns === undefined ? scope.resolve(handle) : scope.resolve(handle, { ns });
  return value instanceof Promise ? use(value as Promise<Awaited<T>>) : (value as Awaited<T>);
}

const noop = (): undefined => undefined;

function useQueryResource<T>(owner: ResourceOwner<T>): Query.Handle<Awaited<T>> {
  const query = readQuery(owner);
  useEffect(owner.effect, [owner, owner.pending]);

  return query;
}

function readQuery<T>(owner: ResourceOwner<T>): Query.Handle<Awaited<T>> {
  let value: Scope.ResourceValue<T> | undefined;
  let error: unknown;
  let failed = false;

  try {
    value = owner.controller.resolve();
  } catch (caught) {
    error = caught;
    failed = true;
  }

  const pending = value instanceof Promise ? (value as Promise<Awaited<T>>) : undefined;
  owner.pending = pending;

  return owner.query(failed, error, value, pending);
}

export declare namespace Run {
  /** The call a run was made with: the first argument of {@link useRun}'s `run`. */
  export type Variables<I> = Scope.CallArgs<I>[0];
  /** The settled state of the latest {@link useRun} run, shaped like a react-query mutation:
   * `status` plus `data`/`error`/`variables` and one boolean per status. */
  export type State<T, I> =
    | {
        readonly status: "idle";
        readonly data: undefined;
        readonly error: undefined;
        readonly variables: undefined;
      }
    | {
        readonly status: "pending";
        readonly data: undefined;
        readonly error: undefined;
        readonly variables: Variables<I>;
      }
    | {
        readonly status: "success";
        readonly data: T;
        readonly error: undefined;
        readonly variables: Variables<I>;
      }
    | {
        readonly status: "error";
        readonly data: undefined;
        readonly error: unknown;
        readonly variables: Variables<I>;
      };
  /** Hook-level callbacks, fired for every run when it settles (success, failure, then either way). */
  export type Options<T, I> = {
    readonly onSuccess?: (data: T, variables: Variables<I>) => void;
    readonly onError?: (error: unknown, variables: Variables<I>) => void;
    readonly onSettled?: (data: T | undefined, error: unknown, variables: Variables<I>) => void;
  };
  /** What {@link useRun} returns: the current {@link State}, one boolean per status, and the
   * imperative `run` (fire-and-forget: the outcome lands in state), `runAsync` (returns the
   * value, rejects with the failure — for callers that need the result in a handler) and `reset`. */
  export type Handle<T, I> = State<T, I> & {
    readonly isIdle: boolean;
    readonly isPending: boolean;
    readonly isSuccess: boolean;
    readonly isError: boolean;
    readonly run: (...call: Scope.CallArgs<I>) => void;
    readonly runAsync: (...call: Scope.CallArgs<I>) => Promise<T>;
    readonly reset: () => void;
  };
}

function settledState<T>(outcome: Outcome<T>): Query.State<T> {
  return outcome.ok
    ? { status: "success", data: outcome.value, error: undefined }
    : { status: "error", data: undefined, error: outcome.error };
}

function readRunOutcome<T>(result: RunResult<T>): Outcome<T> {
  return result.status === "success"
    ? { ok: true, value: result.value }
    : { ok: false, error: result.status === "failed" ? result.error : result.reason };
}

function notify<T, I>(
  on: Run.Options<T, I> | undefined,
  outcome: Outcome<T>,
  variables: Run.Variables<I>,
): void {
  if (!on) return;
  try {
    if (outcome.ok) on.onSuccess?.(outcome.value, variables);
    else on.onError?.(outcome.error, variables);
  } catch (error) {
    reportCallbackError(error);
  }
  try {
    on.onSettled?.(outcome.value, outcome.error, variables);
  } catch (error) {
    reportCallbackError(error);
  }
}

/** Callback failures belong to the host's error reporting, not the operation's outcome. */
function reportCallbackError(error: unknown): void {
  if (typeof reportError === "function") reportError(error);
  else {
    queueMicrotask(() => {
      throw error;
    });
  }
}

/** Each committed hook owns its view (ADR 0032 d2). Hidden or unmounted, it keeps the latest state
 * without a re-render, and every run still fires its callbacks; a show renders that state. A replaced
 * owner loses its `options`, so its old calls keep their result but fire no callbacks. */
class RunOwner<T, I> {
  private static idle = {
    status: "idle",
    data: undefined,
    error: undefined,
    variables: undefined,
  } as const;

  scope: Scope.Handle;
  op: Operation.Handle<T, I>;
  /** Made on the first run: a server render, or a view never clicked, needs none. */
  private controller: Scope.OperationController<T, I> | undefined = undefined;
  private force: () => void;
  private live = false;
  private runId = 0;
  options: Run.Options<Awaited<T>, I> | undefined = undefined;
  private state: Run.State<Awaited<T>, I> = RunOwner.idle;
  private cached: Run.Handle<Awaited<T>, I> | undefined = undefined;

  constructor(scope: Scope.Handle, op: Operation.Handle<T, I>, force: () => void) {
    this.scope = scope;
    this.op = op;
    this.force = force;
  }

  /** A state written while detached has no handle yet: render it. */
  attach = (): (() => void) => {
    this.live = true;
    if (this.cached === undefined) this.force();
    return () => {
      this.live = false;
    };
  };

  private run = (...call: Scope.CallArgs<I>): void => {
    const outcome = this.invoke(call);
    if (outcome instanceof Promise) outcome.catch(reportCallbackError);
  };

  private runAsync = async (...call: Scope.CallArgs<I>): Promise<Awaited<T>> => {
    const running = this.invoke(call);
    const outcome = running instanceof Promise ? await running : running;
    if (outcome.ok) return outcome.value;
    throw outcome.error;
  };

  private reset = (): void => {
    this.runId += 1;
    this.publish(RunOwner.idle);
  };

  /** Only a live view re-renders: no React state write while hidden or after unmount. */
  private publish(state: Run.State<Awaited<T>, I>): void {
    this.state = state;
    this.cached = undefined;
    if (this.live) this.force();
  }

  private finish(
    id: number,
    result: RunResult<Awaited<T>>,
    variables: Run.Variables<I>,
  ): Outcome<Awaited<T>> {
    const outcome = readRunOutcome(result);
    if (this.runId === id) this.publish({ ...settledState(outcome), variables });
    notify(this.options, outcome, variables);
    return outcome;
  }

  private invoke(call: Scope.CallArgs<I>): Outcome<Awaited<T>> | Promise<Outcome<Awaited<T>>> {
    this.controller ??= this.scope.controller(this.op);
    const id = (this.runId += 1);
    const [variables] = call;
    const result = this.controller.settle(...call);

    if (!(result instanceof Promise)) return this.finish(id, result, variables);

    if (this.runId === id) {
      this.publish({ status: "pending", data: undefined, error: undefined, variables });
    }

    return result.then((settled) => this.finish(id, settled, variables));
  }

  handle(): Run.Handle<Awaited<T>, I> {
    const state = this.state;
    return (this.cached ??= {
      status: state.status,
      data: state.data,
      error: state.error,
      variables: state.variables,
      isIdle: state.status === "idle",
      isPending: state.status === "pending",
      isSuccess: state.status === "success",
      isError: state.status === "error",
      run: this.run,
      runAsync: this.runAsync,
      reset: this.reset,
    } as Run.Handle<Awaited<T>, I>);
  }
}

/** Run an operation imperatively (a mutation): never suspends. Shaped like react-query's
 * `useMutation`: `run(input)` fires and forgets (the outcome lands in `status`/`data`/`error`
 * with `variables` = the call), `runAsync(input)` also returns the value or rejects, `reset()`
 * returns to idle. A rejection never reaches an error boundary (that is {@link useResource}'s job).
 * Only the latest run publishes state: a slower earlier run that settles after a newer one (or after
 * `reset`) is dropped, though its `options` callbacks still fire. A Suspense hide and show keeps the
 * latest state; a run that settles while hidden or after unmount still fires its callbacks once.
 * Changing the operation clears the view: a new owner starts idle, and the old owner's runs fire no
 * callbacks; they still write the old owner's state, which is never shown again. Changing the provider
 * mounts the subtree again (ADR 0144), so the view starts idle and the old run fires its callbacks as
 * after an unmount. Either way its caller still gets the result.
 * Handled failures are received through Core's `settle`, so a panic does not fail the owner. */
export function useRun<T, I>(
  op: Operation.Handle<T, I>,
  options?: Run.Options<Awaited<T>, I>,
): Run.Handle<Awaited<T>, I> {
  const scope = useScope();
  if (IS_SERVER) return new RunOwner(scope, op, noop).handle();

  const [, force] = useReducer(bump, 0);
  const ref = useRef<RunOwner<T, I> | undefined>(undefined);

  let owner = ref.current;
  if (owner === undefined || owner.op !== op) {
    if (owner !== undefined) owner.options = undefined;
    owner = ref.current = new RunOwner(scope, op, force);
  }

  owner.options = options;
  useLayoutEffect(owner.attach, [owner]);

  return owner.handle();
}

/** Reset a node in an explicit namespace, or the nearest React session's saved namespace head.
 * Clearing a head can expose a fallback; fallback keys remain intact. Scope-target resources and
 * calls with no known key retain Core's broad release. Opaque app-owned scope namespaces need an
 * explicit key, since a Core handle does not expose its ambient namespace. */
export function useRelease(
  ns?: Namespace,
): (node: Data.Cell<unknown> | Resource.Handle<unknown>) => void {
  const { scope, ns: inherited } = useBound("useScope");
  const selected = ns ?? inherited;
  return useCallback(
    (node) => {
      if (selected === undefined || ("target" in node && node.target === "scope")) {
        scope.release(node);
      } else {
        scope.releaseNs(node, selected);
      }
    },
    [scope, selected],
  );
}

/** Read the nearest scope's bounded span history (ADR 0030) for an inspector/devtools view — a
 * snapshot taken on each render (an empty snapshot when observation is off). Core exposes no span
 * subscription, so this is not push-reactive: a standalone inspector will not update on its own when
 * sibling components do work — the caller arranges its re-renders (co-render with the work, or a
 * manual refresh). */
export function useSpans(): readonly Observe.Span[] {
  return useScope().spans();
}
