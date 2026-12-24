import { signal } from "@preact/signals-react";
import { useSignals } from "@preact/signals-react/runtime";
import { createScope, data, resource } from "@tinkered/core";
import type { Data } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import { useAtomValueRaw } from "jotai/react";
import { atom, createStore } from "jotai/vanilla";
import { observable as observable2 } from "legend2";
import { observer as observer2 } from "legend2/react";
import { observable as observable3 } from "legend3";
import { observer as observer3 } from "legend3/react";
import { createContext, createElement as h, useContext, useState } from "react";
import type { ComponentType, Dispatch, ReactNode, SetStateAction } from "react";
import { createStore as createZustandStore, useStore } from "zustand";

import { versions } from "./versions";

/** Components per tree. */
export const N = 50;

/** Each run starts with fresh stores. Only write while one tree is mounted. */
export type Lib = {
  name: string;
  version: string;
  /** A slice write renders one row, or all rows for the single Context baseline. */
  fine: boolean;
  /** The no-store control stays out of the takeaway. */
  control?: boolean;
  /** The control borrows a Context for the shared value. */
  fanoutNote?: string;
  App: () => ReactNode;
  update: (i: number, v: number) => void;
  updateShared: (v: number) => void;
  /** The values that reached the component, including on the first render. */
  read: (i: number) => { slice: number; shared: number };
  renders: () => number;
  reset: () => void;
  /** The harness closes owned resources after unmounting the last tree. */
  close?: () => Promise<void>;
};

const indexes = [...Array(N).keys()];

/** Keep both reads observable without allocating a result or touching the DOM per render. */
const setup = resource({
  label: "bench.setup",
  factory: () => () => {
    const rows = indexes.map(() => ({ slice: 0, shared: 0 }));
    let renders = 0;
    return {
      createRows: (Cell: ComponentType<{ i: number }>) =>
        indexes.map((i) => h(Cell, { key: i, i })),
      render: (i: number, slice: number, shared: number) => {
        const row = rows[i]!;
        row.slice = slice;
        row.shared = shared;
        renders++;
        return null;
      },
      read: (i: number) => ({ ...rows[i]! }),
      renders: () => renders,
      reset: () => void (renders = 0),
    };
  },
});

const cells: Data.Cell<number>[] = [];
for (const i of indexes) cells.push(data({ label: `c${i}`, initial: 0 }));
const sharedCell = data({ label: "shared", initial: 0 });

/** Each scope owns its values. Resolve the writers once before the first update. */
const tinker = resource({
  label: "bench.tinker",
  depends: { setup },
  factory:
    ({ setup }, { signal }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const scope = createScope({ signal });
      const controllers = cells.map((c) => scope.controller(c));
      const shared = scope.controller(sharedCell);

      const children = createRows(function Cell({ i }) {
        const [slice, common] = useData([cells[i]!, sharedCell]);
        return render(i, slice, common);
      });
      return {
        name: "@tinkered/react",
        version: versions.tinker,
        fine: true,
        App: () => h("div", null, h(ScopeProvider, { scope, children })),
        update: (i, v) => controllers[i]!.set(v),
        updateShared: (v) => shared.set(v),
        ...counter,
        close: async () => {
          await scope.close();
        },
      };
    },
});

/** Independent numbers avoid merging a record and waking unrelated selectors. */
const zustand = resource({
  label: "bench.zustand",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const slices = indexes.map(() => createZustandStore(() => 0));
      const shared = createZustandStore(() => 0);

      const children = createRows(function Cell({ i }) {
        return render(i, useStore(slices[i]!), useStore(shared));
      });
      return {
        name: "Zustand",
        version: versions.zustand,
        fine: true,
        App: () => h("div", null, children),
        update: (i, v) => slices[i]!.setState(v, true),
        updateShared: (v) => shared.setState(v, true),
        ...counter,
      };
    },
});

/** Numeric atoms need no promise handling. All readers use the same store options. */
const jotai = resource({
  label: "bench.jotai",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const slices = indexes.map(() => atom(0));
      const shared = atom(0);
      const store = createStore();
      const options = { store };

      const children = createRows(function Cell({ i }) {
        return render(i, useAtomValueRaw(slices[i]!, options), useAtomValueRaw(shared, options));
      });
      return {
        name: "Jotai",
        version: versions.jotai,
        fine: true,
        App: () => h("div", null, children),
        update: (i, v) => store.set(slices[i]!, v),
        updateShared: (v) => store.set(shared, v),
        ...counter,
      };
    },
});

/** Both Legend versions track both primitive reads in one observer. */
const legend2 = resource({
  label: "bench.legend2",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const slices = indexes.map(() => observable2(0));
      const shared = observable2(0);

      const Cell = observer2(({ i }: { i: number }) => render(i, slices[i]!.get(), shared.get()));
      const children = createRows(Cell);
      return {
        name: "Legend v2",
        version: versions.legend2,
        fine: true,
        App: () => h("div", null, children),
        update: (i, v) => slices[i]!.set(v),
        updateShared: (v) => shared.set(v),
        ...counter,
      };
    },
});

const legend3 = resource({
  label: "bench.legend3",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const slices = indexes.map(() => observable3(0));
      const shared = observable3(0);

      const Cell = observer3(({ i }: { i: number }) => render(i, slices[i]!.get(), shared.get()));
      const children = createRows(Cell);
      return {
        name: "Legend v3",
        version: versions.legend3,
        fine: true,
        App: () => h("div", null, children),
        update: (i, v) => slices[i]!.set(v),
        updateShared: (v) => shared.set(v),
        ...counter,
      };
    },
});

/** Use the managed component form that the Preact Signals Babel transform emits. */
const preact = resource({
  label: "bench.preact",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const slices = indexes.map(() => signal(0));
      const shared = signal(0);

      const children = createRows(function Cell({ i }) {
        const tracked = useSignals(1);
        try {
          return render(i, slices[i]!.value, shared.value);
        } finally {
          tracked.f();
        }
      });
      return {
        name: "Preact Signals",
        version: versions.preact,
        fine: true,
        App: () => h("div", null, children),
        update: (i, v) => void (slices[i]!.value = v),
        updateShared: (v) => void (shared.value = v),
        ...counter,
      };
    },
});

/** React state is the control itself. The live tree supplies the setters. */
const control = resource({
  label: "bench.control",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const setters: Array<(v: number) => void> = [];
      let setShared: (v: number) => void;
      const Shared = createContext(0);

      const children = createRows(function Cell({ i }) {
        const [value, set] = useState(0);
        setters[i] = set;
        return render(i, value, useContext(Shared));
      });
      const Provider = () => {
        const [value, set] = useState(0);
        setShared = set;
        return h(Shared.Provider, { value }, children);
      };

      return {
        name: "React useState (control)",
        version: versions.react,
        fine: true,
        control: true,
        fanoutNote: "Context",
        App: () => h("div", null, h(Provider)),
        update: (i, v) => setters[i]!(v),
        updateShared: (v) => setShared(v),
        ...counter,
      };
    },
});

/** A single Context wakes every reader. A shared write can reuse the slice array. */
const context = resource({
  label: "bench.context",
  depends: { setup },
  factory:
    ({ setup }) =>
    (): Lib => {
      const { render, createRows, ...counter } = setup();
      const initial = { slices: indexes.map(() => 0), shared: 0 };
      const Values = createContext(initial);
      let write: Dispatch<SetStateAction<typeof initial>>;

      const children = createRows(function Cell({ i }) {
        const { slices, shared } = useContext(Values);
        return render(i, slices[i]!, shared);
      });
      const Provider = () => {
        const [value, set] = useState(initial);
        write = set;
        return h(Values.Provider, { value }, children);
      };

      return {
        name: "React Context",
        version: versions.react,
        fine: false,
        App: () => h("div", null, h(Provider)),
        update: (i, v) => write(({ slices, shared }) => ({ slices: slices.with(i, v), shared })),
        updateShared: (shared) => write(({ slices }) => ({ slices, shared })),
        ...counter,
      };
    },
});

/** Only the factories live across runs. */
export const subjects = resource({
  label: "bench.subjects",
  depends: { tinker, zustand, jotai, legend2, legend3, preact, control, context },
  factory: (libs) => Object.values(libs),
});
