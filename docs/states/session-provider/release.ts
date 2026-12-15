export const title = "One session or created scope";

export const state = (v: { phase: string; queued: boolean }): string =>
  v.queued ? "Closed handle waits in React" : v.phase;

export const step = (action: string): string => action;
