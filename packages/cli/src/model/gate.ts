/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import { connect, createServer } from "node:net";
import type { AddressInfo, Socket } from "node:net";

/** One batch of messages up to a Sync, or one simple query: what Postgres answers as a whole. */
type Batch = { data: Buffer; runs: boolean; sql: string };

/** One connection of the app, with the call it works for. */
type Line = {
  pid: number;
  /** The call this connection works for, until its transaction ends. */
  owner: number | undefined;
  /** The batch that waits at the gate, and what lets it go. */
  held: { sql: string; go: () => void } | undefined;
  /** Its batch is at Postgres and has no answer yet. */
  flies: string | undefined;
  since: number;
};

export declare namespace Gate {
  type Step = { call: number; sql: string };
  /** How the calls end: what each said, the statements in the order they ran. */
  type Ran = {
    said: unknown[];
    steps: Step[];
    /** The first call was still running at the cut. When false, no later cut shows more. */
    cut: boolean;
    /** The calls did not end in time. */
    stuck: boolean;
  };
  /** Let `first` run `after` statements, then the other as far as it can go, then `first` again. */
  type Cut = { first: 0 | 1; after: number };
}

const cancelOrSsl = new Set([80877102, 80877103, 80877104]);

/** The text of a message field that ends in a zero byte. */
const zero = (message: Buffer, at: number) => message.toString("utf8", at, message.indexOf(0, at));

/** Whole messages at the front of a buffer: `lead` bytes come before each length. */
function* messages(buffer: Buffer): Generator<Buffer, Buffer> {
  let rest = buffer;
  while (rest.length >= 5) {
    const size = 1 + rest.readUInt32BE(1);
    if (rest.length < size) break;
    yield rest.subarray(0, size);
    rest = rest.subarray(size);
  }
  return rest;
}

/** Statements that open or tag a transaction: a cut before one shows nothing a later cut does not. */
export const opens = (sql: string) =>
  /^\s*(BEGIN|START|SAVEPOINT|RELEASE|SET|SELECT set_config)/i.test(sql);

/**
 * A gate on the Postgres wire: the app connects to `url`, and while a schedule runs, one statement
 * goes at a time, from the call the schedule names. It needs no change in the app and no hook in
 * its driver. `blocked` tells, on a connection of its own, which of some backends wait on a lock.
 */
export async function openGate(target: string, blocked: (pids: number[]) => Promise<number[]>) {
  const to = new URL(target);
  const lines = new Set<Line>();
  let armed = false;
  let active = 0;
  let touched = 0;
  let heard: ((sql: string) => void) | undefined;

  const accept = (client: Socket) => {
    client.setNoDelay(true);
    const up = connect({ host: to.hostname, port: Number(to.port || 5432) });
    up.setNoDelay(true);
    const line: Line = { pid: 0, owner: undefined, held: undefined, flies: undefined, since: 0 };
    const queue: Batch[] = [];
    const named = new Map<string, string>();
    let fromApp: Buffer = Buffer.alloc(0);
    let fromPg: Buffer = Buffer.alloc(0);
    let started = false;
    let parts: Buffer[] = [];
    let runs = false;
    let sql = "";

    const send = (batch: Batch) => {
      touched++;
      line.held = undefined;
      if (batch.runs) {
        line.flies = batch.sql;
        if (!opens(batch.sql)) heard?.(batch.sql);
        line.since = performance.now();
      }
      up.write(batch.data);
    };
    const pump = () => {
      while (!line.held && line.flies === undefined) {
        const next = queue.shift();
        if (!next) return;
        if (armed && next.runs) {
          touched++;
          line.held = { sql: next.sql, go: () => send(next) };
          return;
        }
        send(next);
      }
    };

    const read = (message: Buffer) => {
      const kind = String.fromCharCode(message[0]!);
      parts.push(Buffer.from(message));
      if (kind === "P") {
        const name = zero(message, 5);
        sql = zero(message, 6 + Buffer.byteLength(name));
        named.set(name, sql);
      }
      if (kind === "B") {
        const portal = zero(message, 5);
        sql = named.get(zero(message, 6 + Buffer.byteLength(portal))) ?? sql;
      }
      if (kind === "Q") sql = zero(message, 5);
      runs ||= kind === "Q" || kind === "E";
      if (kind !== "S" && kind !== "Q" && kind !== "X" && kind !== "p") return;

      queue.push({ data: Buffer.concat(parts), runs, sql });
      parts = [];
      runs = false;
      pump();
    };

    client.on("data", (data) => {
      fromApp = Buffer.concat([fromApp, data as Buffer]);
      if (!started) {
        if (fromApp.length < 8 || fromApp.length < fromApp.readUInt32BE(0)) return;
        const size = fromApp.readUInt32BE(0);
        const code = fromApp.readUInt32BE(4);
        const first = Buffer.from(fromApp.subarray(0, size));
        fromApp = fromApp.subarray(size);
        // No TLS at the gate: it must read the statements.
        if (cancelOrSsl.has(code) && code !== 80877102) return void client.write("N");
        started = true;
        up.write(first);
      }
      const each = messages(fromApp);
      let next = each.next();
      for (; !next.done; next = each.next()) read(next.value);
      fromApp = next.value;
    });
    up.on("data", (data) => {
      client.write(data as Buffer);
      fromPg = Buffer.concat([fromPg, data as Buffer]);
      const each = messages(fromPg);
      let next = each.next();
      for (; !next.done; next = each.next()) {
        const kind = String.fromCharCode(next.value[0]!);
        if (kind === "K") line.pid = next.value.readUInt32BE(5);
        if (kind !== "Z") continue;
        touched++;
        line.flies = undefined;
        // `I`: no transaction is open, so the connection may serve another call next.
        if (String.fromCharCode(next.value[5]!) === "I") line.owner = undefined;
      }
      fromPg = next.value;
      pump();
    });
    const end = () => {
      lines.delete(line);
      client.destroy();
      up.destroy();
    };
    for (const socket of [client, up]) socket.on("error", end).on("close", end);
    lines.add(line);
  };

  const server = createServer(accept);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = new URL(target);
  url.hostname = "127.0.0.1";
  url.port = String((server.address() as AddressInfo).port);

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

  /** Waits until nothing moves: each statement is held here or waits on a lock in Postgres. */
  const still = async (until: number) => {
    let seen = touched;
    let since = performance.now();
    let turns = 0;
    for (;;) {
      if (performance.now() > until) return false;
      await turn();
      turns++;
      if (touched !== seen) {
        seen = touched;
        since = performance.now();
        turns = 0;
        continue;
      }
      const flying = [...lines].filter((line) => line.flies !== undefined && line.pid);
      if (!flying.length) {
        if (turns >= 12 && performance.now() - since >= 1.5) return true;
        continue;
      }
      if (flying.some((line) => performance.now() - line.since < 4)) continue;
      const waits = await blocked(flying.map(({ pid }) => pid));
      if (touched === seen && flying.every(({ pid }) => waits.includes(pid)) && turns >= 12) {
        return true;
      }
    }
  };

  /** Runs two calls under one cut. */
  const run = async (
    works: (() => Promise<unknown>)[],
    { first, after }: Gate.Cut,
  ): Promise<Gate.Ran> => {
    const said: unknown[] = [];
    const ended = new Set<number>();
    const begun = new Set<number>();
    const steps: Gate.Step[] = [];
    const until = performance.now() + 10_000;
    const heldOf = (call: number) => [...lines].find((line) => line.held && line.owner === call);

    /** Lets one call run up to `most` statements: until it ends, waits on a lock, or is cut. */
    const go = async (call: number, most: number) => {
      active = call;
      if (!begun.has(call)) {
        begun.add(call);
        touched++;
        void works[call]!().then((value) => {
          said[call] = value;
          ended.add(call);
          touched++;
        });
      }
      let idle = 0;
      for (let done = 0; ;) {
        if (!(await still(until))) return "stuck";
        for (const line of lines) if (line.held) line.owner ??= active;
        // A statement of a call that has ended (a push, a cleanup) goes at once.
        const late = [...lines].find((line) => line.held && ended.has(line.owner!));
        if (late) {
          late.held!.go();
          continue;
        }
        if (ended.has(call)) return "ended";
        const line = heldOf(call);
        if (!line) {
          // With no statement in Postgres, it reads a file or waits on a timer, so it may still
          // come. After a while it waits for the other call inside the app: a queue, a promise.
          const atPg = [...lines].some((line) => line.flies !== undefined);
          if (atPg || (works.length > 1 && idle++ > 20)) return "waits";
          await sleep(2);
          continue;
        }
        idle = 0;
        const { sql, go } = line.held!;
        if (!opens(sql) && done++ >= most) return "cut";
        steps.push({ call, sql });
        go();
      }
    };

    armed = true;
    try {
      let last = await go(first, after);
      const cut = last === "cut";
      while (ended.size < works.length && last !== "stuck") {
        const before = steps.length;
        for (const call of [1 - first, first]) {
          // One call alone may still wait in a slow Postgres: there is no other to let go.
          if (!works[call]) continue;
          if (last !== "stuck" && !ended.has(call)) last = await go(call, Infinity);
        }
        // Neither may go: Postgres itself ends a deadlock, after its `deadlock_timeout`.
        if (steps.length === before && ended.size < works.length) await sleep(20);
      }
      return { said, steps, cut, stuck: last === "stuck" };
    } finally {
      armed = false;
      for (const line of lines) {
        line.owner = undefined;
        line.held?.go();
      }
    }
  };

  return {
    /** The address the app connects to in place of the database's own. */
    url: url.href,
    run,
    /** Hears each statement the app sends, but those that open a transaction. */
    hear: (told: ((sql: string) => void) | undefined) => void (heard = told),
    close: () => {
      for (const line of lines) line.held?.go();
      server.close();
    },
  };
}
