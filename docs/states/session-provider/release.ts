export const title = "One session or created scope";

export const state = (v: { phase: string; gone: boolean; queued: boolean }): string => {
  if (v.queued) return "Closed handle waits in React";
  return v.phase === "released" && !v.gone ? "hidden, still open" : v.phase;
};

export const step = (action: string): string => action;
