import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

import type { Check } from "./check";
import { configName, configOf } from "./config";
import { ports } from "./dev-ports";
import { raise } from "./errors";

/** The page's own program, beside this file: `.mjs` in the package, `.ts` in its source. */
const pageDev = fileURLToPath(new URL(`./dev-page${extname(import.meta.url)}`, import.meta.url));

const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * What both halves get. The browser asks the page's server, which sends the app's paths on, so
 * the page's address is the public one: a socket's origin check sees it.
 */
function envOf() {
  const { API_PORT = ports.server, DEV_PORT = ports.page, PUBLIC_ORIGIN } = process.env;
  return {
    ...process.env,
    PORT: API_PORT,
    API_PORT,
    DEV_PORT,
    PUBLIC_ORIGIN: PUBLIC_ORIGIN || `http://localhost:${DEV_PORT}`,
  };
}

/** When a half ends: its code, or 1 for a half a signal ended or that never started. */
const ended = (half: ChildProcess) =>
  new Promise<number>((done) => {
    half.once("exit", (code) => done(code ?? 1));
    half.once("error", (error) => {
      console.error(`tinker dev: ${error.message}`);
      done(1);
    });
  });

/** The `build` of `tinker.json`: `tinker dev` needs its server. */
function buildOf(root: string): NonNullable<Check.Config["build"]> {
  const { build } = configOf(root);
  if (build?.server[0]) return build;
  const reason = `\`tinker dev\` needs \`"build": { "server": ["cmds/host.ts"] }\``;
  return raise("BadConfig", { path: configName, reason });
}

/**
 * `tinker dev` (ADR 0220): the server on Bun with `--hot`, and the page on Vite when the app has
 * one. It gives back what starts the two and waits for the first to end; the other then ends too.
 *
 * @throws `BadConfig` when `tinker.json` names no server.
 */
export function devOf(root: string): () => Promise<number> {
  const { server, page } = buildOf(root);
  const calls = [["--hot", server[0]!], ...(page ? [[pageDev]] : [])];

  return async () => {
    const env = envOf();
    const halves = calls.map((args) => spawn("bun", args, { cwd: root, env, stdio: "inherit" }));
    for (const signal of signals) {
      process.on(signal, () => {
        for (const half of halves) half.kill(signal);
      });
    }

    const ends = halves.map(ended);
    const code = await Promise.race(ends);
    for (const half of halves) half.kill();
    await Promise.all(ends);
    return code;
  };
}
