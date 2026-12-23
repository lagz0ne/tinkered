// The Play page's tabs and history as plain data: a list of names, and one trail of places with a
// finger on it, as a browser's history is. The page keeps the trail as two stacks around a place
// (`src/play/ops.ts`). `../play-model.test.ts` runs both side by side, and `./play.tla.ts` checks
// the rules here in every order.

export type Place = { readonly file: string; readonly offset: number };

export type Desk = {
  readonly tabs: readonly string[];
  readonly trail: readonly Place[];
  /** Where in the trail the editor stands. */
  readonly at: number;
};

export type Call =
  | { readonly op: "add" }
  | { readonly op: "close"; readonly file: string }
  | { readonly op: "rename"; readonly from: string; readonly to: string }
  | { readonly op: "open"; readonly file: string; readonly offset: number }
  | { readonly op: "track"; readonly offset: number }
  | { readonly op: "back" }
  | { readonly op: "forward" };

/** What the visitor's action answers. */
export type Out = string | boolean | Place | null | undefined;

/** The library's files open read only: a tab cannot take their names. */
export const library: readonly string[] = ["@tinkered/core/index.ts"];

const go = (desk: Desk, file: string, offset: number): Desk => ({
  ...desk,
  trail: [...desk.trail.slice(0, desk.at + 1), { file, offset }],
  at: desk.at + 1,
});

const add = (desk: Desk): [Out, Desk] => {
  let n = 1;
  while (desk.tabs.includes(`Untitled${n}.tsx`)) n++;
  const name = `Untitled${n}.tsx`;
  return [name, go({ ...desk, tabs: [...desk.tabs, name] }, name, 0)];
};

const close = (desk: Desk, file: string): [Out, Desk] => {
  const spot = desk.tabs.indexOf(file);
  if (spot < 0 || desk.tabs.length === 1) return [false, desk];

  const tabs = desk.tabs.filter((name) => name !== file);
  const beside = tabs[spot] ?? tabs[spot - 1] ?? "";
  const stay = (place: Place, i: number) => i === desk.at || place.file !== file;
  const trail = desk.trail
    .map((place, i) => (i === desk.at && place.file === file ? { file: beside, offset: 0 } : place))
    .filter(stay);
  return [true, { tabs, trail, at: desk.trail.slice(0, desk.at).filter(stay).length }];
};

const rename = (desk: Desk, from: string, to: string): [Out, Desk] => {
  if (!desk.tabs.includes(from) || [...desk.tabs, ...library].includes(to)) return [false, desk];

  const tabs = desk.tabs.map((name) => (name === from ? to : name));
  const trail = desk.trail.map((place) => (place.file === from ? { ...place, file: to } : place));
  return [true, { ...desk, tabs, trail }];
};

const step = (desk: Desk, by: -1 | 1): [Out, Desk] => {
  const to = desk.trail[desk.at + by];
  return to ? [to, { ...desk, at: desk.at + by }] : [null, desk];
};

const open = (desk: Desk, file: string, offset: number): [Out, Desk] =>
  [...desk.tabs, ...library].includes(file) ? [true, go(desk, file, offset)] : [false, desk];

const track = (desk: Desk, offset: number): [Out, Desk] => {
  const trail = desk.trail.map((place, i) => (i === desk.at ? { ...place, offset } : place));
  return [undefined, { ...desk, trail }];
};

/** What the page must answer, and what it must then hold. */
export const answer = (desk: Desk, call: Call): [Out, Desk] => {
  switch (call.op) {
    case "add":
      return add(desk);
    case "close":
      return close(desk, call.file);
    case "rename":
      return rename(desk, call.from, call.to);
    case "open":
      return open(desk, call.file, call.offset);
    case "track":
      return track(desk, call.offset);
    case "back":
      return step(desk, -1);
    case "forward":
      return step(desk, 1);
  }
};
