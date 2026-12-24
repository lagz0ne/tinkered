import { connect, createServer } from "node:net";
import type { AddressInfo, Socket } from "node:net";
import { setImmediate as turn, setTimeout as sleep } from "node:timers/promises";

import { type Batch, createBatches, kindOf, opens, readStart, splitMessages } from "./wire";

/**
 * The walk's one clock read. The gate waits for a real database on the wire, and the walk has no
 * scope, so no `ctx.clock` (ADR 0229).
 *
 * @ambientSource
 */
const systemNow = () => performance.now();

/** One connection of the app. */
type Line = {
  /** Its backend in Postgres; 0 until Postgres names it. */
  pid: number;
  /** The call it works for, until its transaction ends. */
  owner?: number;
  /** The statement that waits at the gate, and what lets it go. */
  held?: Held;
  /** Since when a statement of it is at Postgres with no answer. */
  flies?: number;
};

type Held = { sql: string; go: () => void };

/** The gate as its lines and its runs see it. `moves` counts all that went in or out. */
type Hall = {
  lines: Set<Line>;
  armed: boolean;
  moves: number;
  blocked: (pids: number[]) => Promise<number[]>;
};

export declare namespace Gate {
  type Step = { call: number; sql: string };
  /** Let `first` run `after` statements, then the other as far as it can go, then `first` again. */
  type Cut = { first: number; after: number };
  type Ran = {
    said: unknown[];
    /** The statements in the order they ran. */
    steps: Step[];
    /** The first call was still running at the cut. When false, no later cut shows more. */
    cut: boolean;
    /** The calls did not end in time. */
    stuck: boolean;
  };
  type Handle = {
    /** The address the app connects to in place of the database's own. */
    url: string;
    /** `limit` is the most ms that the calls may take together. */
    run: (works: (() => Promise<unknown>)[], cut: Cut, limit: number) => Promise<Ran>;
    close: () => void;
  };
}

/** Sends the batches of one connection on, one at a time while the gate is armed. */
function createLine(hall: Hall, write: (data: Buffer) => void) {
  const line: Line = { pid: 0 };
  const queue: Batch[] = [];

  const send = ({ data, runs }: Batch) => {
    hall.moves++;
    line.held = undefined;
    if (runs) line.flies = systemNow();
    write(data);
  };
  const pump = () => {
    while (!line.held && line.flies === undefined) {
      const next = queue.shift();
      if (!next) return;
      if (!hall.armed || !next.runs) {
        send(next);
        continue;
      }
      hall.moves++;
      line.held = { sql: next.sql, go: () => send(next) };
    }
  };

  return {
    line,
    push: (batch: Batch) => {
      queue.push(batch);
      pump();
    },
    /** Reads one message from Postgres: the backend's id, or that it is ready for the next batch. */
    hear: (message: Buffer) => {
      if (kindOf(message) === "K") line.pid = message.readUInt32BE(5);
      if (kindOf(message) !== "Z") return;

      hall.moves++;
      line.flies = undefined;
      /** `I`: no transaction is open, so the connection may serve another call next. */
      if (String.fromCharCode(message[5]) === "I") line.owner = undefined;
      pump();
    },
  };
}

/** Reads whole messages from the pieces a socket gives. */
function readMessages(read: (message: Buffer) => void) {
  let left = Buffer.alloc(0);
  return (data: Buffer) => {
    const { messages, rest } = splitMessages(Buffer.concat([left, data]));
    left = Buffer.from(rest);
    for (const message of messages) read(message);
  };
}

/** Joins one connection of the app to Postgres, through the gate. */
function join(hall: Hall, target: URL, app: Socket) {
  const postgres = connect({ host: target.hostname, port: Number(target.port || 5432) });
  const { line, push, hear } = createLine(hall, (data) => postgres.write(data));
  const batches = createBatches();
  const fromApp = readMessages((message) => {
    const batch = batches(message);
    if (batch) push(batch);
  });
  const fromPostgres = readMessages(hear);

  let early: Buffer | undefined = Buffer.alloc(0);
  app.on("data", (data: Buffer) => {
    if (!early) return fromApp(data);
    early = Buffer.concat([early, data]);
    for (let start = readStart(early); start; start = readStart(early)) {
      early = start.rest;
      if (start.asksTls) {
        /** No TLS at the gate: it must read the statements. */
        app.write("N");
        continue;
      }
      postgres.write(start.message);
      early = undefined;
      return fromApp(start.rest);
    }
  });
  postgres.on("data", (data: Buffer) => {
    app.write(data);
    fromPostgres(data);
  });

  const end = () => {
    hall.lines.delete(line);
    app.destroy();
    postgres.destroy();
  };
  for (const socket of [app, postgres]) socket.setNoDelay(true).on("error", end).on("close", end);
  hall.lines.add(line);
}

const flying = ({ lines }: Hall) =>
  [...lines].flatMap(({ pid, flies }) => (flies !== undefined && pid ? [{ pid, flies }] : []));

/** Whether each statement at Postgres waits on a lock there, and none has just been sent. */
async function allBlocked(hall: Hall) {
  const all = flying(hall);
  if (all.some(({ flies }) => systemNow() - flies < 4)) return false;
  const waits = new Set(await hall.blocked(all.map(({ pid }) => pid)));
  return all.every(({ pid }) => waits.has(pid));
}

/**
 * Waits until nothing moves: each statement is held here or waits on a lock in Postgres. A few
 * turns of the event loop with no move say that the app has no more to send for now.
 */
async function still(hall: Hall, until: number) {
  let seen = hall.moves;
  let since = systemNow();
  for (let turns = 1; systemNow() < until; turns++) {
    await turn();
    if (hall.moves !== seen) {
      seen = hall.moves;
      since = systemNow();
      turns = 0;
    }
    if (turns < 12 || systemNow() - since < 1.5) continue;
    if (!flying(hall).length) return true;
    if ((await allBlocked(hall)) && hall.moves === seen) return true;
  }
  return false;
}

/** One run of some calls. */
type Run = {
  hall: Hall;
  works: (() => Promise<unknown>)[];
  said: unknown[];
  steps: Gate.Step[];
  begun: Map<number, Promise<void>>;
  ended: Set<number>;
  until: number;
  /** How often a call with nothing to send is looked at before the other one goes on. */
  patience: number;
};

/** How a turn of one call ended: over, at its cut, with nothing to send, or out of time. */
type Turn = "ended" | "cut" | "waits" | "stuck";

function begin({ hall, works, said, begun, ended }: Run, call: number) {
  if (begun.has(call)) return;
  hall.moves++;
  const over = works[call]().then((value) => {
    hall.moves++;
    said[call] = value;
    ended.add(call);
  });
  begun.set(call, over);
}

/** Gives each new statement to the call whose turn it is, and lets a late one go at once. */
function sortHeld({ hall, ended }: Run, call: number) {
  for (const line of hall.lines) if (line.held) line.owner ??= call;

  /** A statement of a call that has ended: a push, or a cleanup. */
  const late = [...hall.lines].find(
    ({ held, owner }) => held && owner !== undefined && ended.has(owner),
  );
  late?.held?.go();
  return late !== undefined;
}

/** Waits until nothing moves and no late statement is held; false when the time is over. */
async function settled(run: Run, call: number) {
  while (await still(run.hall, run.until)) {
    if (!sortHeld(run, call)) return true;
  }
  return false;
}

/** The statement a call may run next; `waits` says it has none to send, and may have none for long. */
function nextOf({ hall }: Run, call: number) {
  const held = [...hall.lines].find((line) => line.held && line.owner === call)?.held;
  return { held, waits: !held && flying(hall).length > 0 };
}

/**
 * Lets one call run up to `most` statements: until it ends, waits, or is cut. With no statement in
 * Postgres it reads a file or a timer, so it may still come; after a while it waits for the other
 * call inside the app: a queue, or a promise.
 */
async function letRun(run: Run, call: number, most: number): Promise<Turn> {
  let idle = 0;
  let done = 0;

  begin(run, call);
  while (await settled(run, call)) {
    if (run.ended.has(call)) return "ended";

    const { held, waits } = nextOf(run, call);
    if (waits || idle > run.patience) return "waits";
    if (!held) {
      idle++;
      await sleep(2);
      continue;
    }

    if (!opens(held.sql) && done++ >= most) return "cut";
    idle = 0;
    run.steps.push({ call, sql: held.sql });
    held.go();
  }
  return "stuck";
}

/** Lets each call that is not over run on, the second one first, until all are over. */
async function finish(run: Run, first: number, last: Turn) {
  const { works, steps, ended } = run;
  const order = works.map((_, at) => (first + 1 + at) % works.length);
  while (ended.size < works.length && last !== "stuck") {
    const before = steps.length;
    for (const call of order) {
      if (last !== "stuck" && !ended.has(call)) last = await letRun(run, call, Infinity);
    }
    /** Neither may go: Postgres itself ends a deadlock, after its `deadlock_timeout`. */
    if (steps.length === before && ended.size < works.length) await sleep(20);
  }
  return last === "stuck";
}

async function runCalls(
  hall: Hall,
  works: Run["works"],
  { first, after }: Gate.Cut,
  limit: number,
): Promise<Gate.Ran> {
  const run: Run = {
    hall,
    works,
    said: [],
    steps: [],
    begun: new Map(),
    ended: new Set(),
    until: systemNow() + limit,
    patience: works.length > 1 ? 20 : Infinity,
  };
  hall.armed = true;
  try {
    const last = await letRun(run, first, after);
    const stuck = await finish(run, first, last);
    return { said: run.said, steps: run.steps, cut: last === "cut", stuck };
  } finally {
    hall.armed = false;
    for (const line of hall.lines) {
      line.owner = undefined;
      line.held?.go();
    }
    /** Calls that were stuck may end now; the next run must not meet what they still write. */
    await Promise.race([Promise.all(run.begun.values()), sleep(2000)]);
  }
}

/**
 * A gate on the Postgres wire. The app connects to `url`; while calls run, one statement goes at a
 * time, from the call whose turn it is. It needs no change in the app and no hook in its driver.
 * `blocked` tells, on a connection of its own, which backends wait on a lock.
 */
export async function openGate(database: string, blocked: Hall["blocked"]): Promise<Gate.Handle> {
  const hall: Hall = { lines: new Set(), armed: false, moves: 0, blocked };
  const target = new URL(database);
  const server = createServer((app) => join(hall, target, app));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  const url = new URL(database);
  url.host = `127.0.0.1:${port}`;
  return {
    url: url.href,
    run: (works, cut, limit) => runCalls(hall, works, cut, limit),
    close: () => {
      for (const { held } of hall.lines) held?.go();
      server.close();
    },
  };
}
