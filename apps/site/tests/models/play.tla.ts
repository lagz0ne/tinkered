import { answer, library } from "./play";
import type { Call, Desk } from "./play";

// Every order of tab and history actions, checked by tla-ts: `bun run check:orders`.
// Each exported function with inputs is a step, tried with every input, in every order. Each
// exported function with no input is a rule: it must be true after every step.
//
// The bounds: three tabs at most, a trail of three places, no offsets.

type File = "main.tsx" | "state.ts" | "@tinkered/core/index.ts";

let desk: Desk = {
  tabs: ["main.tsx", "state.ts"],
  trail: [{ file: "main.tsx", offset: 0 }],
  at: 0,
};

const act = (call: Call) => {
  [, desk] = answer(desk, call);
};

const room = () => desk.trail.length < 3;

export const add = (_: "tab") => {
  if (room() && desk.tabs.length < 3) act({ op: "add" });
};

export const open = (file: File) => {
  if (room()) act({ op: "open", file, offset: 0 });
};

export const close = (file: File) => act({ op: "close", file });

export const rename = (from: File, to: File) => act({ op: "rename", from, to });

export const step = (op: "back" | "forward") => act({ op });

export const aTabIsAlwaysOpen = () => desk.tabs.length > 0;

export const noTwoTabsShareAName = () => new Set(desk.tabs).size === desk.tabs.length;

export const theEditorStandsOnTheTrail = () => desk.trail[desk.at] !== undefined;

export const everyPlaceOnTheTrailIsAFileThatExists = () =>
  desk.trail.every(({ file }) => [...desk.tabs, ...library].includes(file));

export const forwardUndoesBack = () => {
  const [went, before] = answer(desk, { op: "back" });
  if (went === null) return true;
  const [, again] = answer(before, { op: "forward" });
  return again.at === desk.at;
};
