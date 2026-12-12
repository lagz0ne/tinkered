import { capsule, data, remoteData, rpc } from "@tinkered/core";
import { z } from "zod/mini";

const note = z.object({ id: z.string(), thread: z.string(), text: z.string() });
export type Note = z.infer<typeof note>;

const gone = z.object({ kind: z.literal("gone"), id: z.string() });

/** The notes, as the server holds them: one member per note. Only the server half writes it. */
export const list = data({
  label: "notes.list",
  mode: "keyed",
  parse: note,
  key: (n) => ({ thread: n.thread, id: n.id }),
});

export const board = remoteData({ list });

export const api = rpc({
  "notes.add": {
    input: z.object({ thread: z.string(), text: z.string().check(z.trim(), z.minLength(1)) }),
    output: z.object({ id: z.string() }),
  },
  "notes.remove": {
    input: z.object({ thread: z.string(), id: z.string() }),
    output: z.discriminatedUnion("kind", [z.object({ kind: z.literal("removed") }), gone]),
  },
});

type BoardConfig = NonNullable<Parameters<typeof board>[0]>;
type ApiConfig = NonNullable<Parameters<typeof api>[0]>;

/** The backend a tab reaches the server through: `ws.client`, or `memory.client` in a test. */
export type Via = NonNullable<BoardConfig["read"]> & NonNullable<ApiConfig["remote"]>;

/** The app's guards: each read and each call runs them first. */
export type Guards = NonNullable<ApiConfig["onStart"]>;

/** The tab's one line: reads the board and sends the calls through `via`. */
const browser = (options: { via: Via }) =>
  [board({ read: options.via }), api({ remote: options.via })] as const;

/** What a socket serves for this component. */
const services = [board, api] as const;

export const notes = capsule({ label: "notes", exports: { board, api, browser, services } });
