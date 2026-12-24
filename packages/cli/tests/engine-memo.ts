import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { deserialize, serialize } from "node:v8";

import { inject } from "vitest";

import { filesOf, tempOf } from "./tool-memo";

/**
 * Keeps what the TypeScript engine said, and says it again (ADR 0170 d31). A test starts an engine
 * for its app, and half of the cli's test time is in it. No mutant is in the engine: with the same
 * files and the same requests so far, it gives the same answer.
 *
 * `scripts/first-kill` gives the mode: `keep` in the run with no mutant, `answer` in a mutant's run,
 * `off` in the run after one that asked something new. The ids in an answer are other ones in each
 * engine, so no engine can go on where the kept answers end: that run tells the runner, and it runs
 * again with real engines.
 */
export type EngineMemo = "keep" | "answer" | "off";

declare module "vitest" {
  /** An interface, as Vitest reads its keys by a merge. */
  interface ProvidedContext {
    engineMemo?: EngineMemo;
  }
}

/** A request with its answer, as text of one byte a letter, with a name for the app's folder. */
type Said = { method: string; asked: string; answer: string };

/** The engine's pipe, of the API that the cli uses: one request, then its answer. */
type Channel = {
  child: object;
  requestBytesSync(method: string, payload: string | Uint8Array): Buffer;
  close(): void;
};

/** An answer can hold any bytes, so the name is one that no syntax tree has in it by chance. */
const named = "\u0001the folder of the app\u0001";

/** The sign of a request that no kept run has: `scripts/first-kill` looks for it. */
export const missedFile = (store: string) => join(store, `missed-${process.pid}`);

/** The engine numbers its symbols from here up, in another order each time. */
const ids = /\d{12,}/g;

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");

/** What one engine of a test was asked so far, and the kept runs that began with the same. */
class Talk {
  private said: Said[] = [];

  constructor(
    private readonly folder: string,
    private readonly app: string,
    private kept: Said[][],
  ) {}

  private textOf(bytes: string | Uint8Array) {
    return Buffer.from(bytes).toString("latin1").replaceAll(this.app, named);
  }

  /** The kept answer, or undefined when no kept run has this request here. */
  answer(method: string, payload: string | Uint8Array) {
    const at = this.said.length;
    const asked = this.textOf(payload);
    this.kept = this.kept.filter((run) => run[at]?.method === method && run[at].asked === asked);

    const next = this.kept[0]?.[at];
    if (next) this.said.push(next);
    return next && Buffer.from(next.answer.replaceAll(named, this.app), "latin1");
  }

  hear(method: string, payload: string | Uint8Array, answer: Buffer) {
    this.said.push({ method, asked: this.textOf(payload), answer: this.textOf(answer) });
  }

  /** Runs that asked the same are one run: many tests start from the same app. */
  save() {
    const asked = this.said.map(({ method, asked }) => `${method} ${asked}`).join("\n");
    const file = join(this.folder, hashOf(asked.replaceAll(ids, "id")));
    if (existsSync(file)) return;

    mkdirSync(this.folder, { recursive: true });
    writeFileSync(file, serialize(this.said));
  }
}

/**
 * Another name of the same length keeps each place in the answer's bytes, so the length counts. The
 * engine reads no `.cache`: there `tinker` keeps its facts of the last run (ADR 0224).
 */
function folderOf(store: string, app: string, command: string[]) {
  const read = Object.entries(filesOf(app)).filter(([file]) => !file.includes("/.cache/"));
  const asked = JSON.stringify([app.length, command, read]);
  return join(store, hashOf(asked.replaceAll(app, named)));
}

const runsIn = (folder: string): Said[][] =>
  existsSync(folder)
    ? readdirSync(folder).map((name) => deserialize(readFileSync(join(folder, name))))
    : [];

/** A process that is not there: the API only takes its pipes, and ends it. */
function noEngine() {
  const pipe = { _handle: { fd: 0 }, pause() {}, unref() {}, destroy() {} };
  return { stdin: pipe, stdout: pipe, unref() {}, kill() {} };
}

/** The class that starts an engine and talks to it. The API's package does not export it. */
async function channelOf(): Promise<Channel> {
  const api = createRequire(import.meta.url).resolve("typescript-api/sync");
  const { SyncRpcChannel } = await import(pathToFileURL(join(api, "../../syncChannel.js")).href);
  return SyncRpcChannel.prototype;
}

/** From here on, each engine for an app in the temp folder keeps its answers, or gives kept ones. */
export async function engineMemo(store: string, mode: Exclude<EngineMemo, "off">) {
  mkdirSync(store, { recursive: true });
  const { spawn } = childProcess;
  const channel = await channelOf();
  const { requestBytesSync, close } = channel;
  const talks = new WeakMap<object, Talk>();

  const start = (...[bin, args, options]: Parameters<typeof spawn>) => {
    const app = args.includes("--api") ? tempOf(args[args.indexOf("--cwd") + 1] ?? "") : undefined;
    if (app === undefined) return spawn(bin, args, options);

    const folder = folderOf(store, app, [bin, ...args]);
    const kept = mode === "answer" ? runsIn(folder) : [];
    if (mode === "answer" && kept.length === 0) return spawn(bin, args, options);

    const child = mode === "answer" ? noEngine() : spawn(bin, args, options);
    talks.set(child, new Talk(folder, app, kept));
    return child;
  };

  Object.assign(childProcess, { spawn: start });
  Object.assign(channel, {
    requestBytesSync(this: Channel, method: string, payload: string | Uint8Array) {
      const talk = talks.get(this.child);
      if (mode === "answer" && talk) {
        const answer = talk.answer(method, payload);
        if (answer) return answer;

        writeFileSync(missedFile(store), method);
        throw new Error(`no kept run asked the engine for ${method} here`);
      }

      const answer = requestBytesSync.call(this, method, payload);
      talk?.hear(method, payload, answer);
      return answer;
    },
    close(this: Channel) {
      if (mode === "keep") talks.get(this.child)?.save();
      close.call(this);
    },
  });
}

const given = inject("engineMemo") ?? "off";
if (given !== "off") await engineMemo(join(process.cwd(), ".engine-memo"), given);
