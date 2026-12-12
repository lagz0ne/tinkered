# tinkered/ui: two proofs

Date: 2026-12-09.
Both ran outside this repo, as scratch work.
Research: [RESEARCH.md](RESEARCH.md).

## Proof 1: one stylesheet for a bundled view

### Question

Can one prebuilt stylesheet style a bundled
view in an app with no Tailwind, and in an app
with its own shadcn theme?

### Setup

- Tailwind 4.3.5, Base UI 1.9.0, React 19.3.1.
- Chromium 153, through Playwright 1.63.0.
- One view: a card, an input, two buttons,
  and a popup in a portal.
- Two hosts. The plain host has its own
  `button`, `input` and `h1` rules.
  The shadcn host has a blue theme, a radius
  of `1rem` and a spacing of `0.3rem`.
- 24 pages. Each links the stylesheets in one
  order. Each check reads a computed style.

### The 16 checks

- The ui button: primary colour, padding,
  radius, border, and the page's font.
- The ui input has no padding from the host.
- The ui card and popup show the theme.
  The popup is fixed.
- With the `dark` class: card and popup.
- A ui button inside a nested theme.
- A class from the app changes a ui button.
- The host stays as it was: three checks.

### Results

Each line: page, checks passed, stylesheets
in load order.

A plain host:

- `p1` — 15/16 — plain, then ui unlayered
- `p2` — 16/16 — ui unlayered, then plain
- `p3` — 9/16 — plain, then ui in Tailwind layers
- `p4` — 8/16 — plain, then ui with preflight
- `p5` — 13/16 — plain, then ui with a :where reset
- `p6` — 16/16 — ui that follows the host's spacing, then plain

A shadcn host:

- `s1` — 15/16 — host, then ui unlayered
- `s2` — 15/16 — ui unlayered, then host
- `s3` — 15/16 — host, then ui in utilities layer
- `s4` — 16/16 — ui in utilities layer, then host
- `s5` — 16/16 — host, then ui in components layer
- `s6` — 11/16 — ui in components layer, then host
- `s7` — 16/16 — ui in components layer with order line, then host
- `s8` — 16/16 — host, then ui in components layer with order line
- `s9` — 16/16 — host, then ui that follows the host's spacing
- `o3` — 16/16 — host built by Tailwind 4.1.0, then ui in components layer
- `o4` — 16/16 — ui in components layer, then host built by Tailwind 4.1.0
- `v1` — 16/16 — Vite build, ui imported into components layer

How tokens are read:

- `t1` — 7/16 — host, then ui that declares defaults, unlayered
- `t2` — 8/16 — host tokens in a layer, then ui that declares defaults
- `t3` — 16/16 — host tokens in a layer, then ui with fallbacks
- `t4` — 15/16 — host tokens in a layer, then ui with fallbacks, unlayered

Other:

- `b1` — 16/16 — host Tailwind scans the ui source
- `n1` — 1/1 — popup of a view inside a nested theme

### The four rules

1. **Prefix every class. Ship no global reset.
   Reset only our own parts.**
   Preflight changed the host's `h2` (`p4`).
   A `:where` reset let the host's button and
   input rules in (`p5`).
   A reset on `[data-tk]` passed.
2. **Read the app's tokens with a fallback.
   Never declare shadcn's names.**
   A file that declared `--primary` turned the
   host's own buttons black (`t1`, `t2`).
3. **Ship the file with no layers.
   The app picks the layer.**
   In layers, a plain host's element rules
   beat ours (`p3`).
   With no layer in a Tailwind app, the app's
   class cannot change our button (`s1`, `s2`).
4. **The same fallback follows more of the
   theme.**
   A variant that reads the host's spacing
   passed in both hosts (`s9`, `p6`).

### The stylesheet

The Tailwind input, cut to one token:

```css
@layer theme, base, components, utilities;
@import "tailwindcss/theme.css"
  layer(theme) prefix(tk);
@import "tailwindcss/utilities.css"
  layer(utilities) prefix(tk) source(none);
@source "../src";

@theme {
  --color-*: initial;
}
@theme inline {
  --color-primary:
    var(--primary, var(--tkd-primary));
  --radius-md:
    calc(var(--radius, 0.625rem) - 2px);
}
@layer base {
  :root {
    --tkd-primary: oklch(0.205 0 0);
  }
  .dark {
    --tkd-primary: oklch(0.922 0 0);
  }
  [data-tk] {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    border: 0 solid;
    font: inherit;
    color: inherit;
    background: none;
  }
}
```

A build step then takes each rule out of its
layer. It must keep the layer order: theme,
base, utilities. Tailwind writes `base` last
here, and a reset after the utilities undoes
them.

### How an app imports it

```css
/* an app with Tailwind and shadcn */
@import "tailwindcss";
@import "@tinkered/ui/style.css"
  layer(components);
```

```ts
// an app with no Tailwind: ours first
import "@tinkered/ui/style.css";
import "./app.css";
```

### Sizes

- The stylesheet: 1,081 B gzip, minified.
- The other route, where the host's Tailwind
  compiles our classes (`b1`), adds 519 B gzip
  of CSS and 8,954 B gzip of class merging.
  It has no path for an app with no Tailwind.

### Limits

- **Old shadcn tokens.** With HSL parts, such
  as `222 47% 11%`, a ui button has no
  background. Every page showed it.
- **A popup leaves a nested theme** (`n1`).
  It renders at the page root.
  Stock shadcn does the same.
- **Tailwind 4.0.0.** The scratch install
  could not build that host: no result.

### Not tested in the scratch proof

- A Tailwind 3 host.
- Enter and exit animations.
- Fonts and shadows as tokens.
- Shadow DOM.
- Any browser but Chromium.

### Read again, 2026-12-12

Duke, 2026-12-12: one way only.
So a class from the app on a ui part is out
(ADR 0200, decision 9).
The same results, with that check left out:

- `p1`, `p2` — 15/15 — a plain host, no
  layer, both load orders
- `s1`, `s2`, `t4` — 15/15 — a shadcn host,
  no layer, both load orders

So one import line with no layer serves both
hosts.
The scratch proof skipped the Vite build
with no layer.

### Package check, 2026-12-12

The browser test in
`packages/ui/tests/style.test.ts` now builds
both hosts through Vite and loads the package
with one import and no layer.

```ts
import "@tinkered/ui/style.css";
```

All 15 checks passed in both hosts
in both load orders.
One build took two themes.
The font and both shadows followed each theme.
See [UI progress](PROGRESS.md#stylesheet).

## Proof 2: one install line per side

### Question

A feature takes two install lines per cmd
today: its board and its api.
Can a ui component take one?

### Setup

- The template `tinker-app` at `b5854e4`.
- Core, React, Bun and CLI at 0.36.0.
- One component, `notes`: a keyed list, an api
  with add and remove, and a guard.
- The same source in three places.

### The component

```ts
// index.ts: the shared half, no React
type BoardConfig = NonNullable<
  Parameters<typeof board>[0]
>;
type ApiConfig = NonNullable<
  Parameters<typeof api>[0]
>;
type Via = NonNullable<BoardConfig["read"]> &
  NonNullable<ApiConfig["remote"]>;

const browser = (options: { via: Via }) =>
  [
    board({ read: options.via }),
    api({ remote: options.via }),
  ] as const;
const services = [board, api] as const;

export const notes = capsule({
  label: "notes",
  exports: { board, api, browser, services },
});
```

```ts
// index.server.ts: the server half
export const notesServer = (options: {
  guard: Guards;
}) =>
  [
    board({
      serve: true,
      onStart: options.guard,
    }),
    api({
      implement: ops,
      onStart: options.guard,
    }),
  ] as const;
```

### The app's lines

```ts
// cmds/server.ts
services: [
  greet.api,
  todo.board,
  todo.api,
  issues.board,
  issues.api,
  ...notes.services,
],
// in capsules:
notesServer({ guard: [demoSignIn] }),

// cmds/browser.tsx, in capsules:
notes.browser({ via: ws.client }),
```

The todo feature takes nine lines in the two
cmds. The component takes six.

### Why it works

`capsules` is `Many<Capsule.Installable>`: a
list of lists, read flat.
Core's `remoteData()` returns such a list:
"One call installs two capsules".

### Results

In all three places:

- The types pass.
- A two-sided test passes over `memory`: one
  tab adds, another sees and removes, and a
  tab with no sign-in gets `refused`.
- A server line with no guard is a type error.

By place:

- **`src/notes`** — `tinker check` fails:
  `tinker/plain a plain function`, twice.
  `tinker graph` gains two lines,
  `notes.add.do` and `notes.remove.do`.
- **`tinker/components/notes`** —
  `tinker check` fails the same way.
  The graph gains no line.
- **A package in `node_modules`** —
  `tinker check: OK`.
  The graph gains no line.

The control, the template as cloned, also
printed `tinker check: OK`.

### Gaps

1. **The helper is `tinker/plain` in app
   code.** So a ui component ships as a
   package.
2. **A package cannot build its types.**
   `tsc` with `declaration` gives 33 errors
   TS2883, on 0.36.0 and on 0.38.0.
   The types of `rpc()` and `remoteData()`
   name 12 types that Core exports only inside
   `transport`: `Answer`, `BytesLimit`, `Call`,
   `Entry`, `Fault`, `Hooks`, `OnError`,
   `OnFinish`, `OnStart`, `OnSuccess`, `Stream`,
   `Watch`.
   A package of TypeScript source works. That
   is what passed above.
3. **The server needs a second edit:** the
   entry in the socket's `services`.
4. **A missing line is found only at run
   time.** The first call says:
   - no `services` entry:
     `notes.add: missing`, a `missing` fault;
   - no line in the tab: `CapsuleMissing`;
   - no line on the server:
     `notes.add: failed`, a `failed` fault.

### Not tested

- A real socket. The test ran over `memory`.
- A view on a page.
- One component installed twice.
- The app on a newer Core. Only the type
  build ran on 0.38.0.
