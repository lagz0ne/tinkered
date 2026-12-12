# 0200 A ui component is a capsule, a server half and a view

Date: 2026-12-09. Status: accepted (Duke,
2026-12-12 10:22 UTC).
Mission: [ui-v1](../missions/ui-v1.md).
Research and proofs:
[docs/roadmap/ui-v1](../roadmap/ui-v1/RESEARCH.md).
Builds on: ADR 0121, 0123, 0125, 0130, 0143.

## What the user said

Duke, 2026-12-09:

- ui is the next primitive library. It gives
  ready components that span backend and
  frontend, as capsule exports.
- "stateful headless components": compound
  parts, but a capsule controls the state.
- "Capsule should actually carry mostly only
  logics and server side wirings, can also
  have a view pluggable".
- "The goal is - fast to integrate - testable
  - agent first".
- "We don't care that much about options,
  though we don't want to lose configurable".
- "We can use something else or we can bundle
  shadcn, that's fine as well, as long as
  those can be swappable".

Duke, 2026-12-12:

- "We'll only care about what makes us
  easiest to maintain and grow."
- ui keeps "composable and customizable
  because we'll need to support multiple
  customers".
- "we control our own lib to solve things
  our way, one way only".

## Words

- **ui component**: a capsule, its server half
  and a view, in one package.
- **server half**: what only a server cmd
  installs for a ui component: the bodies of
  its ops, its store and its guard.
- **view**: the React part that draws a ui
  component. It reads cells and runs ops.
  Not a read view (ADR 0123).
- **bundled view**: a view that ships in the
  package.
- **install line**: one entry in a cmd's
  `capsules` that installs every capsule of
  a ui component for that side.
- **theme**: one CSS file that sets the
  variables a view reads. One customer has
  one theme.

## Precedent

- **Core's `remoteData()`.** One call returns
  two installs.
- **Convex Components.** A backend module with
  no auth inside. The app passes identity in.
- **Liveblocks, Novu.** Default components,
  their parts and one stylesheet in a package.
- **shadcn `@shadcn/react`.** Behavior in a
  package, under a thin styled file.
- **Refine.** One core, and a package for each
  UI kit.
- **Clerk.** Its bundled views used private
  access, so no one could write another.
- **daisyUI.** A theme is 28 CSS variables
  under one selector.
- **HeroUI v3.** It left its Tailwind plugin
  and its provider for CSS files and CSS
  variables.

Where ours is simpler:

- No copy step and no registry. A fix comes
  with the next version.
- No provider component. The scope holds the
  state.
- No theme object. A view reads the app's CSS
  variables.

## Evidence

Two scratch proofs:
[PROOFS.md](../roadmap/ui-v1/PROOFS.md).

- One prebuilt stylesheet passed 16 of 16
  checks in an app with no Tailwind, in an
  app with a shadcn theme, and in a Vite
  build.
- With no layer, the stylesheet passed each
  check but one, in both apps and in both
  load orders. The one: a class from the app
  changes a ui button.
- One install line per side passed the types
  and a two-sided test, on the template app,
  with no Core change.
- `tinker check: OK` came only when the
  component was a package.

## Decision

1. **Three parts.** A ui component is a
   capsule, a server half and a view.
   - The capsule holds the cells, the ops and
     the contract. It imports no React and no
     server code.
   - The server half holds what runs only on
     the server.
   - The view draws. It holds no state that
     the app's meaning depends on.

2. **One package, one entry for each part.**
   The package is `@tinkered/ui`.

   - `@tinkered/ui/notes`: the capsule.
   - `@tinkered/ui/notes/server`: the server
     half.
   - `@tinkered/ui/notes/view`: the bundled
     view.
   - `@tinkered/ui/style.css`: the stylesheet.
   - A page pays only for what it imports.
   - The page guard (ADR 0160) holds: a page
     never imports the server entry.

3. **One install line per side.** Each side's
   line returns a list of installs. `capsules`
   reads a nested list flat.

   ```ts
   // cmds/server.ts, in capsules
   notesServer({ guard: [signedIn] }),
   // cmds/browser.tsx, in capsules
   notes.browser({ via: ws.client }),
   ```

   The socket takes one more entry:
   `...notes.services`.

4. **The guard has no default.** A server line
   with no guard is a type error. The guard is
   the app's op. ui holds no auth.

5. **State is a cell when the app's meaning
   depends on it.** Ops change it. A trace and
   a test see it.
   - In a cell: what is edited, a draft, a
     submit status, sort, page, filters.
   - Inside Base UI: highlight, typeahead,
     hover, focus, position, exit animation.
   - To open and to close are ops. A reason is
     the input. A refusal is an exit.

6. **A view can be swapped.**
   - The capsule never imports a view.
   - A bundled view uses only the capsule's
     public exports.
   - A view never imports another view. An
     outer view takes inner pieces as compound
     parts.

   So the view is not a foreign export of the
   capsule, as ADR 0125 allows. That would put
   React in the capsule's entry, and tie one
   view to it.

7. **ui makes the choices.** The test for
   each: which is easiest to maintain and to
   grow.
   - One base: Base UI.
   - One token format: the CSS variables of
     current shadcn. Old tokens in HSL parts
     are not supported.
   - No theme prop and no variant list.

8. **One prebuilt stylesheet.** Its four rules:
   - Each class has the prefix `tk`. No global
     reset. A reset only on `[data-tk]`.
   - It reads the app's tokens with a
     fallback. It never declares shadcn's
     names.
   - The file has no layers, and the app adds
     none. So the app's Tailwind classes do
     not change a ui part.
   - Spacing follows the app by that fallback.

   ```ts
   // each app, with Tailwind or with none
   import "@tinkered/ui/style.css";
   ```

9. **One way for each kind of change.**
   - The look: a theme. ui keeps one written
     list of the variables it reads.
   - What it does: a config key or a slot key
     on the install line, typed, with a
     default.
   - What is on the page: compound parts. The
     app leaves a part out, or draws its own
     in that place.

   A view and its parts take no class and no
   style from the app. The page places a view
   by the element around it.

   When the three are not enough, ui changes:
   it gains a variable, a key or a part.

   Another view (decision 6) is how a second
   UI kit would come. It is not a way to
   change this one.

10. **A ui component is a package.** It is
    never copied into `src/` or
    `tinker/components/`. There the install
    helper is a `tinker/plain` finding, and a
    copy gets no fix.

## Code

From Proof 2. The component there is `notes`.

```ts
// the capsule's entry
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
// the server entry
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

```tsx
// a page
<Notes />
```

## Issue editor chart

The [card](../roadmap/ui-v1/PROGRESS.md#issue-editor)
sets the first component's design.
This chart shows how it uses decisions 4 and 5.
The [model](../states/issue-editor/README.md)
also checks the steps that stay in one box.
These include a second submit during a save.
The editor refuses it and keeps the draft.

```mermaid
---
title: "The issue title editor (ADR 0200 d4, d5)"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: closed
    lg1: editing
    lg2: fault
    lg3: pending
  }
  class lg0 tan
  class lg1 teal
  class lg2 pink
  class lg3 yellow
  s0: Closed
  state "Editing" as s1 {
    s2: Draft
    s3: Draft, shows failed
    s4: Draft, shows refused
    s5: Draft, shows gone
    s6: Draft, shows stale
  }
  state "Saving" as s7 {
    s8: Call sent
    s9: Fault on its way
    s10: Guard passed
    s11: Saved, answer on its way
    [*] --> s8
  }
  [*] --> s0
  s0 --> s2: open an issue's title
  s8 --> s9: a throw or the link fails or the guard refuses
  s8 --> s10: the guard passes
  s9 --> s3: failed comes back
  s10 --> s9: a throw or the link fails or the server finds it gone or the server finds it stale
  s10 --> s11: the server saves
  s9 --> s4: refused comes back
  s11 --> s0: saved: close and clear
  s11 --> s9: a throw or the link fails
  s9 --> s5: gone comes back
  s9 --> s6: stale comes back
  s1 --> s0: cancel, Escape or outside press
  s1 --> s7: submit a valid title
  class s0 tan
  class s2 teal
  class s3 pink
  class s4 pink
  class s5 pink
  class s6 pink
  class s8 yellow
  class s9 yellow
  class s10 yellow
  class s11 yellow
```

## Not decided here

- The first component's cells and ops.
  Its card holds that design.
- Whether a draft changes with each key or on
  blur. A measured cost decides it.
- The list of variables in a theme. The
  stylesheet card sets it and tests it.
- The three Core asks of 2026-12-09 in
  [core-feedback](../roadmap/core-feedback.md).
  Core now exports the 12 types by name.
  The install checks are still open.

## Consequences

- An app that wants another UI kit writes its
  own view. ui ships one.
- Two customers differ by a theme, by config
  and by the parts a page uses.
- A look that a theme cannot give is a change
  to ui. No app overrides a part.
- A class on a part can come later with no
  break. To take one away would break apps.
- The Vite build ran only with a layer line.
  The stylesheet card runs it with none.
- A missing install line is found at run time,
  until a check reads the cmds.
- `tinker.graph` shows no line for a ui
  component's ops. They are in a package.
