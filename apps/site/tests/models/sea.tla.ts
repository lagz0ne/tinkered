import { look, press, take, wait } from "./sea";
import type { Limits, Sea, Shown } from "./sea";

// Every order of presses, a slow link, late looks and time in one room, checked by tla-ts:
// `bun run check:orders`. `take` and `look` are steps of their own, so the search tries each way
// a message can be late. Each exported function with no input is a rule.
//
// The bounds: two tabs, two presses, three ticks. A wave lives one tick, and the server keeps it
// for two; a room holds one.

/** @symmetric The two tabs are alike. */
type Tab = "a" | "b";

const limits: Limits = { life: 1, keep: 2, most: 1 };
const empty = { shown: [], known: [], out: [] };

let sea: Sea = { now: 0, room: [], tabs: { a: empty, b: empty } };
let pressed = 0;

export const aPress = (me: Tab) => {
  if (pressed === 2) return;
  pressed += 1;
  sea = press(sea, me, { id: `w${pressed}`, x: 0 });
};

export const theServerTakesIt = (me: Tab) => {
  sea = take(sea, me, limits);
};

export const aTabLooks = (me: Tab) => {
  sea = look(sea, me, limits);
};

export const timePasses = (ticks: 1) => {
  if (sea.now < 3) sea = wait(sea, ticks);
};

const eachTab = (ok: (shown: readonly Shown[]) => boolean) =>
  Object.values(sea.tabs).every((tab) => ok(tab.shown));

export const noTabShowsAWaveTwice = () =>
  eachTab((shown) => new Set(shown.map((w) => w.id)).size === shown.length);

export const noTabStartsAWaveThatHasEnded = () =>
  eachTab((shown) => shown.every((w) => w.landed - w.start < limits.life));

export const theRoomStaysSmall = () => sea.room.length <= limits.most;

export const aWaveIsNeverAheadOfTheServer = () =>
  sea.room.every((wave) =>
    eachTab((shown) => shown.every((w) => w.id !== wave.id || w.start <= wave.at)),
  );
