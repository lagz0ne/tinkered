type Poll = { phase: string; busy: boolean; due: boolean; listeners: number };

export const title = "One timed read of a remote part";

export const state = (v: Poll) => ({
  Reader: v.phase,
  Ask: v.busy ? "in progress" : "idle",
  Timer: v.due ? "one tick waits" : "no tick waits",
  Listeners: String(v.listeners),
});

export const step = (action: string) => action;
