/** Messages the app sends up to a Sync, or one simple query: what Postgres answers as a whole. */
export type Batch = {
  data: Buffer;
  /** It runs a statement, so Postgres answers it with `ReadyForQuery`. */
  runs: boolean;
  sql: string;
};

const sslRequest = 80877103;
const gssRequest = 80877104;

/**
 * Statements that only open or tag a transaction: a cut before one shows nothing that a later cut
 * does not.
 */
export const opens = (sql: string) =>
  /^\s*(BEGIN|START|SAVEPOINT|RELEASE|SET|SELECT set_config)\b[^;]*;?\s*$/i.test(sql);

/** The text at `at` that ends in a zero byte. */
const textAt = (message: Buffer, at: number) =>
  message.toString("utf8", at, message.indexOf(0, at));

export const kindOf = (message: Buffer) => String.fromCharCode(message[0]);

/** The first message of a connection, which has no kind: it may ask for TLS first. */
export function readStart(buffer: Buffer) {
  const size = buffer.length < 8 ? Infinity : buffer.readUInt32BE(0);
  if (buffer.length < size) return undefined;
  const asksTls = [sslRequest, gssRequest].includes(buffer.readUInt32BE(4));
  return { asksTls, message: buffer.subarray(0, size), rest: buffer.subarray(size) };
}

/** The whole messages at the front of a buffer, and what is left of it. */
export function splitMessages(buffer: Buffer) {
  const messages: Buffer[] = [];
  let rest = buffer;
  while (rest.length >= 5 && rest.length > rest.readUInt32BE(1)) {
    const size = 1 + rest.readUInt32BE(1);
    messages.push(rest.subarray(0, size));
    rest = rest.subarray(size);
  }
  return { messages, rest };
}

/** The kinds that end a batch: Sync, Query, Terminate and Password; Flush sends what there is. */
const ends = new Set(["S", "Q", "X", "p", "H"]);

/** Puts the app's messages together to batches, each with the SQL it runs. */
export function createBatches() {
  const prepared = new Map<string, string>();
  const portals = new Map<string, string>();
  let parts: Buffer[] = [];
  let sqls: string[] = [];

  const readers: Record<string, (message: Buffer) => void> = {
    P: (message) => {
      const name = textAt(message, 5);
      prepared.set(name, textAt(message, 6 + Buffer.byteLength(name)));
    },
    B: (message) => {
      const portal = textAt(message, 5);
      const name = textAt(message, 6 + Buffer.byteLength(portal));
      portals.set(portal, prepared.get(name) ?? "");
    },
    E: (message) => void sqls.push(portals.get(textAt(message, 5)) ?? ""),
    Q: (message) => void sqls.push(textAt(message, 5)),
  };

  return (message: Buffer): Batch | undefined => {
    const kind = kindOf(message);
    readers[kind]?.(message);
    parts.push(message);
    if (!ends.has(kind)) return undefined;

    const data = Buffer.concat(parts);
    parts = [];
    if (kind === "H") return { data, runs: false, sql: "" };

    const [first = "", ...more] = sqls;
    const batch = { data, runs: sqls.length > 0, sql: more.length ? sqls.join(";\n") : first };
    sqls = [];
    return batch;
  };
}
