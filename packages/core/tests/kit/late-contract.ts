import { bytes, data, remoteData, resource, rpc } from "@/main";
import type { RpcBody } from "@/main";

import { late } from "./late";

/** A contract of keys and types (#120): each schema is a stand-in that `late-schemas` fills. */
export type Echo = { n: number };

export type Row = { book: string; id: string; amount: number };

export const echoIn = late<Echo>("notes.echo.in");
export const echoOut = late<Echo>("notes.echo.out");
export const attachIn = late<{ name: string; file: RpcBody }>("notes.attach.in");
export const attachOut = late<{ name: string; text: string }>("notes.attach.out");
export const row = late<Row>("notes.row");

/**
 * `rpc()` reads the bytes limits from `input.shape` at define, so the stand-in carries the mark.
 * Its type stays `typeof attachIn`: the mark's own type cannot be named in an export (TS4023).
 */
const attachInput: typeof attachIn = Object.assign(attachIn, {
  shape: { file: bytes(late<RpcBody>("notes.attach.file"), { max: 64, types: ["text/plain"] }) },
});

export const notesApi = rpc({
  "notes.echo": { input: echoIn, output: echoOut },
  "notes.attach": { input: attachInput, output: attachOut },
});

export const rows = data({
  label: "notes.rows",
  mode: "keyed",
  parse: row,
  key: (r) => ({ book: r.book, id: r.id }),
});

export const notesBoard = remoteData({ rows });

/** The one load of the real schemas: a lazy module (ADR 0107), so the graph and trace show it. */
export const notesSchemas = resource({
  label: "notes.schemas",
  factory: () => import("./late-schemas"),
});
