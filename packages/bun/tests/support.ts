import type { Clock, Scope } from "@tinkered/core";

/** The default client and server, as an app's cmds import them. */
export { ws as wsClient } from "@/client";
export { ws as wsServer } from "@/index";

type Door = {
  upgrade: (r: Request, s: Scope.Handle, b: never) => Response | null | undefined;
  websocket: never;
};

/**
 * Serves a scope's socket servers on one real Bun port, as an app's server cmd does. Each path is
 * one transport; the first server's handler takes every socket (one handler per Bun server), so
 * a test with two transports gives them the same handler shape. `other` answers the rest.
 */
export function listen(
  scope: Scope.Handle,
  transports: readonly unknown[],
  other?: (r: Request) => Promise<Response | undefined> | Response | undefined,
) {
  const doors = transports.map((t) => scope.resolve(t as never) as Door);
  const bun = Bun.serve({
    port: 0,
    idleTimeout: 0,
    websocket: doors[0]!.websocket,
    fetch: async (r, b) => {
      for (const door of doors) {
        const reply = door.upgrade(r, scope, b as never);
        if (reply === null) return undefined;
        if (reply) return reply;
      }
      return (await other?.(r)) ?? new Response(null, { status: 404 });
    },
  });

  return { bun, url: `ws://localhost:${bun.port}` };
}

const turn = () => new Promise((r) => setImmediate(r));

/** Waits, turn by turn, for what the network brings. */
export const until = async (seen: () => boolean) => {
  const last = performance.now() + 3000;
  while (!seen()) {
    if (performance.now() > last) throw new Error("it did not come");
    await turn();
  }
};

/** A clock that moves only in `pass`, from one sleep's end to the next. */
export function hands() {
  let now = 0;
  const open = new Set<{ at: number; end: () => void }>();
  const clock: Clock.Handle = {
    currentTimeMillis: () => now,
    currentTimeNanos: () => BigInt(now) * 1_000_000n,
    sleep: (ms, signal) =>
      new Promise((done, broke) => {
        const one = { at: now + ms, end: done };
        open.add(one);
        signal?.addEventListener("abort", () => (open.delete(one), broke(signal.reason)));
      }),
  };
  const pass = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const [next] = [...open].filter((o) => o.at <= end).sort((a, b) => a.at - b.at);
      if (!next) break;

      open.delete(next);
      now = next.at;
      next.end();
      await turn();
    }
    now = end;
  };

  /** Sets the clock back; a sleep still ends after its own time. */
  const back = (ms: number) => {
    now -= ms;
    for (const one of open) one.at -= ms;
  };

  return { clock, pass, back, open };
}
