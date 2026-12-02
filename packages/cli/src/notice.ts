import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

import { compared, isVersion } from "./version";

export declare namespace Notice {
  /** What `latest.json` holds: npm's latest version, and when it was read (ms since the epoch). */
  type Cache = { version: string; checkedAt: number };
  /**
   * A fetch of npm's latest version, on its own thread, so it runs while the command does.
   * `done` settles when the thread ends. `drop` lets the process end without it: a fetch not
   * done by then writes nothing (ADR 0192 decision 2).
   */
  type Fetch = { done: Promise<void>; drop(): void };
  /** What the notice knows at the start of a run: the cached version, and a fetch it started. */
  type Start = { latest?: string; fetch?: Fetch };
}

/** Where npm answers the latest version of the CLI. */
export const latestUrl = "https://registry.npmjs.org/@tinkered/cli/latest";

/** A cache older than this starts a fetch, as update-notifier does. */
const day = 86_400_000;

/** The fetch gives up after this: it never makes a run wait. */
const fetchMs = 5_000;

/**
 * The fetch's own thread, a module the worker loads from a `data:` URL, so the CLI ships it in
 * its code. It writes the cache only from an answer with a string `version`; a failed fetch
 * writes nothing.
 */
const fetchScript = `
import { workerData } from "node:worker_threads";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

try {
  const response = await fetch(workerData.url, { signal: AbortSignal.timeout(workerData.ms) });
  const body = response.ok ? await response.json() : undefined;
  if (typeof body?.version === "string") {
    mkdirSync(dirname(workerData.file), { recursive: true });
    writeFileSync(workerData.file, JSON.stringify({ version: body.version, checkedAt: workerData.now }));
  }
} catch {}
`;

/**
 * The cache's folder: `$XDG_CACHE_HOME/tinker`, else `~/.cache/tinker`. None when the notice is
 * off: `CI` or `NO_UPDATE_NOTIFIER` is set, or no folder is named.
 */
function cacheFolder(env: Readonly<Record<string, string | undefined>>) {
  if (env.CI !== undefined || env.NO_UPDATE_NOTIFIER !== undefined) return undefined;
  const base = env.XDG_CACHE_HOME || (env.HOME ? join(env.HOME, ".cache") : undefined);
  return base ? join(base, "tinker") : undefined;
}

/** A file's JSON, or none when it is missing or is no JSON. */
function jsonAt(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

/** The cache, read at the door: none when the file is missing, or is not a `Notice.Cache`. */
function readCache(file: string): Notice.Cache | undefined {
  const value = jsonAt(file);
  if (typeof value !== "object" || value === null) return undefined;

  const { version, checkedAt } = value as Partial<Record<keyof Notice.Cache, unknown>>;
  const valid = typeof version === "string" && isVersion(version) && typeof checkedAt === "number";
  return valid ? { version, checkedAt } : undefined;
}

/** Start the fetch on its own thread. */
function startFetch(url: string, file: string, now: number): Notice.Fetch {
  const script = new URL(`data:text/javascript,${encodeURIComponent(fetchScript)}`);
  const worker = new Worker(script, { workerData: { url, file, now, ms: fetchMs } });
  const done = new Promise<void>((resolve) => {
    worker.once("exit", () => resolve());
  });
  return { done, drop: () => worker.unref() };
}

/**
 * The notice at the start of a run (ADR 0192 decision 2): the cached latest version, and a
 * fetch when the cache is older than a day, or missing, or bad. Nothing when it is off.
 */
export function startNotice(
  env: Readonly<Record<string, string | undefined>>,
  url: string,
  now: number,
): Notice.Start {
  const folder = cacheFolder(env);
  if (!folder) return {};

  const file = join(folder, "latest.json");
  const cache = readCache(file);
  const fetch = !cache || now - cache.checkedAt > day ? startFetch(url, file, now) : undefined;
  return { ...(cache ? { latest: cache.version } : {}), ...(fetch ? { fetch } : {}) };
}

/** The GitHub release of a version: its notes. */
const notesOf = (version: string) => `https://github.com/lagz0ne/tinkered/releases/tag/v${version}`;

/**
 * The output with the notice, when `latest` is newer than `own`: two lines above its last
 * block, so the last line still says how the command ended. A block ends at a blank line.
 */
export function withNotice(out: string, latest: string | undefined, own: string) {
  if (!out || !latest || compared(latest, own) <= 0) return out;

  const notice = [
    `tinker ${latest} is out; this is ${own}.`,
    `Run: tinker upgrade (notes: ${notesOf(latest)})`,
  ].join("\n");
  const at = out.trimEnd().lastIndexOf("\n\n");
  return at === -1 ? `${notice}\n\n${out}` : `${out.slice(0, at)}\n\n${notice}${out.slice(at)}`;
}
