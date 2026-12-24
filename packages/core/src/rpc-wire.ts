import type { Data, Operation } from "./index";
import * as z from "./rpc-shape";

// The SPI (ADR 0140, 0154): values only. Core keeps the meaning; each backend keeps its bytes.
//   rpc, remoteData  values, the cache
//   protocol         routes, meta, renew, faults (Core)
//   backend          codec, envelope, frames (ws, memory)
// `meta`: string pairs beside the body (as HTTP headers). Lowercase.

const meta = z.record(z.string().regex(/^[a-z0-9-]+$/), z.string());
/**
 * On a server, `left` aborts when the caller goes. It is data, not the run's signal: Core
 * disposes an aborted run's depends at once, so a stream could not clean up (F32). The server
 * run ends by itself once it sees `left`; then the transport closes the request session.
 */
const left = z.custom<AbortSignal>((v) => v instanceof AbortSignal).optional();

/**
 * Bytes beside the value: what a Blob gives, read once. A client sends a Blob (a File); the
 * server hands the implementation a body over the request's own stream, read only when it reads.
 * They go on their own POST, not in a socket frame: Bun hands a socket message whole, so a frame
 * would copy every byte into memory (Q7, as tRPC sends files on an HTTP link beside its wsLink).
 */
export type Body = {
  readonly type: string;
  stream(): ReadableStream<Uint8Array>;
  bytes(): Promise<Uint8Array<ArrayBuffer>>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
};

/** A Blob, or the server's body over a request stream. */
export const bodyShape = z.custom<Body>(
  (v) => typeof Object(v).stream === "function" && typeof Object(v).type === "string",
);

const body = bodyShape.optional();

/** A bytes field's limits: the most bytes, and the content types it takes (the first is the default). */
export type BytesLimit = { readonly max: number; readonly types: readonly string[] };

/**
 * How a backend's send or open ends with no reply (ADR 0141): every exit is a value. `missing` when
 * the other side said no one serves the address; `link` when the path failed, `sent: false` when
 * nothing left this side. A throw is a bug: the protocol logs it and gives `failed` on this side.
 */
export type Exit = { ok: false; kind: "missing" } | { ok: false; kind: "link"; sent: boolean };

// ---- protocol: values
/**
 * The envelope. A domain outcome (a todo that is gone) is a value: it rides in `value`, as the
 * contract's output shape says. A fault is the call's own, from a fixed set, as HTTP statuses:
 *   refused  a hook said no (it returned refuse(payload)), like 401/403
 *   failed   the server threw; the cause stays in the server log, like 500
 *   invalid  the input did not fit, like 400
 *   encode   the codec could not turn a value into text (a BigInt in JSON), like gRPC "marshal"
 *   decode   the codec could not read a text, like JSON-RPC -32700 Parse error
 *   missing  no one serves the address, like 404 or gRPC UNIMPLEMENTED: nothing ran
 *   link     the transport failed, like 502; `payload.sent` false says nothing left
 * An encode or decode fault says where: `payload.side` is "client" or "server". The cause and
 * stack go to that side's log, with the address, inside the run's trace.
 * A fault says who spoke (ADR 0141): the server, or this side (`link`, or `side: "client"`).
 * A push carries `meta.traceparent`: the span that sent it, for the receiver to link (OTel messaging).
 */
export type Fault = "refused" | "failed" | "invalid" | "encode" | "decode" | "missing" | "link";

export type Reply =
  | { ok: true; value: unknown; meta?: Record<string, string> }
  | { ok: false; kind: Fault; payload: unknown };

/** A transport's exit as a reply: `sent` goes in the payload. */
export const lost = (exit: Exit): Extract<Reply, { ok: false }> => ({
  ok: false,
  kind: exit.kind,
  payload: { sent: Object(exit).sent },
});

/**
 * `execution`: the call's id (ADR 0147), its own field (ADR 0154): each backend carries it its own
 * way. Only a call has one.
 */
export const callInput = z.object({
  address: z.string(),
  value: z.unknown(),
  meta,
  body,
  execution: z.string().optional(),
});

export const watchInput = callInput.extend({
  push: z.custom<(reply: Reply) => void>((v) => typeof v === "function"),
  left,
});

/** Client: a value out; the reply back, as a value (never thrown). */
export type Call = Operation.Handle<Promise<Reply>, z.infer<typeof callInput>>;
/** Client: a value out; replies pushed until the signal aborts or the link ends. */
export type Watch = Operation.Handle<Promise<void>, z.infer<typeof watchInput>>;

type Failed = Extract<Reply, { ok: false }>;

/** A backend's client: a value out, the reply back. An exit is a fault made with `lost`. */
export type Send = Operation.Handle<Promise<Reply>, z.infer<typeof callInput>>;
/** A backend's client: replies pushed until the signal aborts (`ok`), or the fault that ended it. */
export type Open = Operation.Handle<Promise<{ ok: true } | Failed>, z.infer<typeof watchInput>>;

/**
 * A definition the server protocol routes to: the addresses it has (its keys), and how it
 * answers. rpc and remoteData definitions are services as they are.
 */
export type Service = {
  readonly label: unknown;
  readonly addresses: readonly string[];
  /** The unit behind an address, for a clash's message: a board gives its cell's label. */
  readonly names?: (address: string) => string | undefined;
  readonly answer: Answer;
  readonly stream: Stream;
  /** The addresses that take bytes, with their limits: only these answer a POST. */
  readonly uploads?: Readonly<Record<string, BytesLimit>>;
  /** The addresses a transport may answer with one run of the app's operation (ADR 0218). */
  readonly plainRuns?: Data.Cell<Plain | null>;
  readonly contracts?: Readonly<
    Record<string, { input: Data.Schema<unknown>; output: Data.Schema<unknown> }>
  >;
};

/** The operation of each address that nothing else runs around, once its service started. */
export type Plain = ReadonlyMap<string, Operation.Handle<unknown, unknown>>;

/** Server, given by rpc and remoteData: a reply, or null when the address is not theirs. */
export type Answer = Operation.Handle<Promise<Reply | null>, z.infer<typeof callInput>>;
/** Server, given by rpc and remoteData: pushes replies; false when the address is not theirs. */
export type Stream = Operation.Handle<Promise<boolean>, z.infer<typeof watchInput>>;

/** Turns values to text and back. Both sides of a transport must use the same one; JSON unset. */
export type Codec = { serialize(value: unknown): string; deserialize(text: string): unknown };
