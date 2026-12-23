// The shared sea as plain data: one room, its waves on the server, and what each tab shows. The
// link is a list: a press waits in `out` until the server takes it. `../sea-model.test.ts` runs
// it beside real tabs, and `./sea.tla.ts` checks the rules here in every order.

export type Press = { readonly id: string; readonly x: number };
export type Wave = Press & { readonly at: number };
/** A wave as a tab shows it: when it began, and when the tab started to draw it. */
export type Shown = Press & { readonly start: number; readonly landed: number };

export type Tab = {
  readonly shown: readonly Shown[];
  /** Waves this tab pressed, and waves it has dealt with: each lands once. */
  readonly known: readonly string[];
  /** Presses on their way to the server. */
  readonly out: readonly Press[];
};

export type Sea = {
  readonly now: number;
  readonly room: readonly Wave[];
  readonly tabs: Readonly<Record<string, Tab>>;
};

/** How long a wave lives on a tab and on the server, and how many a room holds. */
export type Limits = { readonly life: number; readonly keep: number; readonly most: number };

const tabOf = (sea: Sea, me: string): Tab => sea.tabs[me] ?? { shown: [], known: [], out: [] };

const withTab = (sea: Sea, me: string, tab: Tab): Sea => ({
  ...sea,
  tabs: { ...sea.tabs, [me]: tab },
});

/** The wave starts here at once; the server hears of it later. */
export const press = (sea: Sea, me: string, wave: Press): Sea => {
  const tab = tabOf(sea, me);
  return withTab(sea, me, {
    shown: [...tab.shown, { ...wave, start: sea.now, landed: sea.now }],
    known: [...tab.known, wave.id],
    out: [...tab.out, wave],
  });
};

/** The server takes this tab's next press: old waves go, and a full room drops its oldest. */
export const take = (sea: Sea, me: string, { keep, most }: Limits): Sea => {
  const tab = tabOf(sea, me);
  const [wave, ...out] = tab.out;
  if (!wave) return sea;

  const fresh = sea.room.filter((w) => sea.now - w.at <= keep);
  const room = [...(fresh.length >= most ? fresh.slice(1) : fresh), { ...wave, at: sea.now }];
  return withTab({ ...sea, room }, me, { ...tab, out });
};

/** The tab reads the room as it is now: each wave it does not know lands at its real age. */
export const look = (sea: Sea, me: string, { life }: Limits): Sea => {
  const tab = tabOf(sea, me);
  const next = sea.room.filter((w) => !tab.known.includes(w.id));
  const alive = next.filter((w) => sea.now - w.at < life);
  return withTab(sea, me, {
    ...tab,
    shown: [...tab.shown, ...alive.map(({ id, x, at }) => ({ id, x, start: at, landed: sea.now }))],
    known: [...tab.known, ...next.map((w) => w.id)],
  });
};

export const wait = (sea: Sea, ms: number): Sea => ({ ...sea, now: sea.now + ms });
