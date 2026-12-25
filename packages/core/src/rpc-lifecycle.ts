import { parse, resource } from "./index";
import type { Data, Operation, Tag } from "./index";
import { refusedBrand } from "./refused-symbol";
import * as z from "./rpc-shape";
import type { Fault } from "./rpc-wire";

// The lifecycle: what happens around one run of a key, on either side (`onStart`, `onSuccess`,
// `onError`, `onFinish`), and how many times a faulted call may run again (`retry`). Words from
// oRPC, and `retry` from TanStack Query: a hook is a plain operation, written where it is used,
// and given to one capsule as config. No shared declaration, no sides: the client capsule and
// the service capsule run the same hook lists, each its own. What crosses the wire (an error
// kind) is protocol, declared on the definition.
//
// `onStart` may refuse (`refuse(payload)`), add meta for the rest of the call, bind tags, or
// leave a context for the later hooks. `onError` may refuse, or answer a value: recovery. Only
// the work runs again on a named fault; the hooks run once per call.
//
// One hook, both capsules:
//   meta     string pairs beside the body. The client sends what reaches the work; a service
//            sees what came in. An `onStart` answer adds pairs for the rest.
//   tags     bound for the rest: the backend call on a client, the implementation on a service.
//   context  the `onStart` answers, for the later hooks: a start time, a request id.

export type Meta = Record<string, string>;
export type Tags = Tag.Binding<unknown>[];
export type Context = Readonly<Record<string, unknown>>;

/** How one call ended, as `onFinish` reads it. */
export type Outcome =
  | { kind: "output"; output: unknown }
  | { kind: "refused"; payload: unknown }
  | { kind: "error"; error: unknown };

/**
 * A hook that says no returns `refuse(payload)`: a value, not a throw. The call stops and
 * answers the `refused` fault with that payload (like HTTP 401/403).
 */
export type Refused = { readonly [refusedBrand]: true; readonly payload: unknown };

const refusable = z.custom<(payload: unknown) => Refused>((v) => typeof v === "function");

const outcomeOf = z.custom<Outcome>((v) =>
  ["output", "refused", "error"].includes(String(Object(v).kind)),
);

const hookFields = () => ({
  key: z.string(),
  input: z.unknown(),
  meta: z.record(z.string(), z.string()),
  context: z.record(z.string(), z.unknown()),
});

/** One input schema per hook kind: the same fields, and the one thing that hook may answer. */
export const hook = {
  start: z.object({ ...hookFields(), refuse: refusable }),
  success: z.object({ ...hookFields(), output: z.unknown() }),
  error: z.object({ ...hookFields(), error: z.unknown(), refuse: refusable }),
  finish: z.object({ ...hookFields(), outcome: outcomeOf }),
};

export type OnStart = Operation.Handle<unknown, z.infer<typeof hook.start>>;
export type OnSuccess = Operation.Handle<unknown, z.infer<typeof hook.success>>;
export type OnError = Operation.Handle<unknown, z.infer<typeof hook.error>>;
export type OnFinish = Operation.Handle<unknown, z.infer<typeof hook.finish>>;

/** What a capsule's config holds: the lists run in order; `retry` names fault kinds and counts. */
export type Hooks = {
  readonly retry?: Partial<Record<Fault, number>>;
  readonly onStart?: readonly OnStart[];
  readonly onSuccess?: readonly OnSuccess[];
  readonly onError?: readonly OnError[];
  readonly onFinish?: readonly OnFinish[];
};

/**
 * A key's entry in a service's `implement`: a plain operation inherits the capsule's hooks;
 * `{ run, ...hooks }` adds after them; `{ run, inherit: false, ...hooks }` drops them.
 */
export type Entry<Op> = Op | (Hooks & { readonly run: Op; readonly inherit?: boolean });

type Own = Hooks & { readonly run: unknown; readonly inherit?: boolean };

const why = { role: "handler", explain: "A lifecycle hook" } as const;
type Run = (op: any, call: any, m: typeof why) => Promise<unknown>;

/**
 * What `runHooks` needs beside the hooks: whether this call is a reply or a stream, the tags
 * bound so far, the call's signal (no run again after it aborts), the contract's output shape
 * (to check a value with), and which fault kind an error is (only a named kind runs again): one kind, or a
 * reader for the kinds a fault carries.
 */
export type RunOptions = {
  readonly reply?: boolean;
  readonly tags?: Tags;
  readonly signal?: AbortSignal;
  readonly shape?: Data.Schema<unknown>;
  readonly kind?: Fault | ((error: unknown) => Fault | undefined);
};

/** One call, as its steps read it: its fixed parts, then what a hook may add for the later ones. */
type Call = {
  readonly run: Run;
  readonly hooks: Hooks;
  readonly key: string;
  readonly input: unknown;
  readonly reply: boolean;
  readonly signal?: AbortSignal;
  readonly shape?: RunOptions["shape"];
  readonly kind?: RunOptions["kind"];
  readonly last: (meta: Meta, tags: Tags) => Promise<unknown>;
  meta: Meta;
  tags: Tags;
  context: Context;
  output: unknown;
  /** Whether `output` fits the shape and no hook had it since: a hook may change it in place. */
  isChecked: boolean;
};

/**
 * The lifecycle's tools, shared by rpc and remoteData: `refuse` and `isRefused` for a "no",
 * `runOf` and `hooksOf` for an `implement` entry, `runHooks` to run one call's hooks and work.
 */
export const lifecycle = resource({
  label: "protocol.lifecycle",
  target: "scope",
  factory: () => {
    const refuse = (payload: unknown): Refused => ({ [refusedBrand]: true, payload });

    const isRefused = (value: unknown): value is Refused =>
      typeof value === "object" && value !== null && refusedBrand in value;

    // An operation handle has a `run` too, but its `run` is a function; an entry's `run` is a handle.
    const isOwn = (entry: unknown): entry is Own => typeof Object(entry).run === "object";
    const runOf = (entry: unknown): unknown => (isOwn(entry) ? entry.run : entry);

    /** One list: the capsule's, then the entry's. */
    const both = <T>(capsule: readonly T[] | undefined, entry: readonly T[] | undefined) => [
      ...(capsule ?? []),
      ...(entry ?? []),
    ];

    /** The hooks of one key: the capsule's, then the entry's; or, `inherit: false`, its own. */
    const hooksOf = (capsule: Hooks, entry: unknown): Hooks => {
      if (!isOwn(entry)) return capsule;
      const inherited: Hooks = entry.inherit === false ? { retry: {} } : capsule;
      return {
        onStart: both(inherited.onStart, entry.onStart),
        onSuccess: both(inherited.onSuccess, entry.onSuccess),
        onError: both(inherited.onError, entry.onError),
        onFinish: both(inherited.onFinish, entry.onFinish),
        retry: entry.retry ?? inherited.retry,
      };
    };

    /**
     * One hook's run: the whole call as its schema says it (`key`, `input`, `meta`, `context`),
     * what this kind adds (`refuse`, `output`, `error`, `outcome`), and the tags bound so far.
     * The schema's fields are the operation's input, so they go inside `input`.
     */
    const hookOf = (call: Call, one: OnStart | OnSuccess | OnError | OnFinish, extra: object) =>
      Promise.resolve(
        call.run(
          one,
          {
            input: {
              key: call.key,
              input: call.input,
              meta: call.meta,
              context: call.context,
              ...extra,
            },
            ...(call.tags.length ? { tags: call.tags } : {}),
          },
          why,
        ),
      );

    /** The meta, tags and context an `onStart` answer adds, for the hooks and work after it. */
    const moreOf = (call: Call, said: unknown) => {
      const more = said as { meta?: Meta; tags?: Tags; context?: Context };
      call.meta = { ...call.meta, ...more.meta };
      call.context = { ...call.context, ...more.context };
      call.tags = [...call.tags, ...(more.tags ?? [])];
    };

    /** The work's value, as the output shape says it: parsed for a reply, as it is for a stream. */
    const checkedOf = (call: Call, output: unknown) =>
      call.reply && call.shape ? parse(call.shape, output) : output;

    const retryKind = (call: Call, fault: unknown) => {
      if (!call.reply || call.signal?.aborted) return;
      return typeof call.kind === "function" ? call.kind(fault) : call.kind;
    };

    /** The work, and only the work, runs again: at most `retry[kind]` more runs after a fault. */
    const workOf = async (call: Call) => {
      const left: Partial<Record<Fault, number>> = { ...call.hooks.retry };

      for (;;) {
        let output: unknown;
        try {
          output = await call.last(call.meta, call.tags);
        } catch (fault) {
          const kind = retryKind(call, fault);
          if (!kind) throw fault;

          const runs = left[kind] ?? 0;
          if (runs < 1) throw fault;
          left[kind] = runs - 1;
          continue;
        }

        // The output shape checks the work's value here, before `onSuccess` reads it (a stream's
        // pushes carry their own shape). Outside the retry catch: a value that does not fit is
        // never sent again, but it is a throw of this step, so `onError` sees it.
        call.output = checkedOf(call, output);
        call.isChecked = true;

        return;
      }
    };

    /** `onSuccess`, a reply only: its answer is the new output; undefined keeps it. */
    const successOf = async (call: Call) => {
      for (const one of call.hooks.onSuccess ?? []) {
        call.isChecked = false;
        const said = await hookOf(call, one, { output: call.output });

        if (said !== undefined) call.output = said;
      }
    };

    /** `onError`: each gets the error so far; a value recovers, a throw is the next one's error. */
    const errorsOf = async (call: Call, first: unknown): Promise<Outcome> => {
      let error = first;

      for (const one of call.hooks.onError ?? []) {
        let said: unknown;
        try {
          said = await hookOf(call, one, { error, refuse });
        } catch (thrown) {
          error = thrown;
          continue;
        }

        if (said === undefined) continue;
        if (isRefused(said)) return { kind: "refused", payload: said.payload };
        // A stream has no one value to answer: recovery there is a bug, and says so.
        if (!call.reply) throw new TypeError("onError cannot recover a stream");

        return { kind: "output", output: said };
      }

      return { kind: "error", error };
    };

    /** `onStart`, where each hook may refuse (stop here) or add to the call; the work; `onSuccess`. */
    const onceOf = async (call: Call): Promise<Outcome> => {
      for (const one of call.hooks.onStart ?? []) {
        const said = await hookOf(call, one, { refuse });

        if (said === undefined) continue;
        if (isRefused(said)) return { kind: "refused", payload: said.payload };
        moreOf(call, said);
      }

      await workOf(call);
      if (call.reply) await successOf(call);

      return { kind: "output", output: call.output };
    };

    /** Check a hook's final output too. `onFinish` sees the outcome even if the check throws. */
    const settleOf = async (call: Call): Promise<Outcome> => {
      try {
        const settled = await onceOf(call).catch((error: unknown) => errorsOf(call, error));
        if (settled.kind !== "output" || call.isChecked) return settled;

        return { ...settled, output: checkedOf(call, settled.output) };
      } catch (error) {
        return { kind: "error", error };
      }
    };

    /** What the call answers: the output, the `Refused` value, or the throw that still stands. */
    const endOf = (settled: Outcome): unknown => {
      if (settled.kind === "refused") return refuse(settled.payload);
      if (settled.kind === "error") throw settled.error;

      return settled.output;
    };

    /**
     * Runs one call: `onStart`, the work (`last`) with retry, `onSuccess`, then `onError` for
     * what threw, then `onFinish` always. Answers the output, or the `Refused` value; or throws
     * what still stands. No hook calls another: a list runs in order, so no `next`.
     */
    const runHooks = async (
      run: Run,
      hooks: Hooks,
      key: string,
      input: unknown,
      meta: Meta,
      last: (meta: Meta, tags: Tags) => Promise<unknown>,
      options: RunOptions = {},
    ): Promise<unknown> => {
      const { reply = true, tags = [], signal, shape, kind } = options;
      const call: Call = {
        run,
        hooks,
        key,
        input,
        reply,
        signal,
        shape,
        kind,
        last,
        meta,
        tags,
        context: {},
        output: undefined,
        isChecked: false,
      };

      /** With no hook, a call is its work: it skips the steps around it, and their waits. */
      const { onStart, onSuccess, onError, onFinish } = hooks;
      if (![onStart, onSuccess, onError, onFinish].some((list) => list?.length)) {
        await workOf(call);
        return call.output;
      }

      const settled = await settleOf(call);
      const outcome = { ...settled };
      // Always, with the outcome: its answer is ignored and its throw is thrown, as `finally`.
      for (const one of onFinish ?? []) {
        await hookOf(call, one, { outcome });
      }

      return endOf(settled);
    };

    return { refuse, isRefused, runOf, hooksOf, runHooks };
  },
});
