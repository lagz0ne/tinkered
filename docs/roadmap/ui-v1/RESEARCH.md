# tinkered/ui: research

Date: 2026-12-09. Main at `065c63a5` (0.39.1).
Status: research. Nothing is decided.
Nothing is built.
Proofs: [PROOFS.md](PROOFS.md).

## What Duke said

All on 2026-12-09.

- ui is the next primitive library.
  It gives ready components that span backend
  and frontend, as capsule exports.
  Apps compose on top of them.
- The reason: Tinker then controls the whole
  lifecycle and the side effects.
  React's own composition stays fine.
- shadcn only, for now.
- The compound pattern, as headless libraries
  have it. But the components hold state.
  A capsule controls that state, and the scope
  uses it: "stateful headless components".
- A capsule holds mostly logic and server
  wiring. A view can be plugged in.
- ui may make fixed choices.
  The goals: fast to integrate, testable,
  agent first.
  Options matter less, but it must stay
  configurable.
- The view may be bundled, with shadcn or
  another kit, as long as it can be swapped.

## Words

- **ui component** — a capsule, its server
  half, and a view.
- **view** — the React part that draws a ui
  component. It reads cells and runs ops.
- **bundled view** — a view that ships inside
  the package.

## The shape

```mermaid
flowchart TB
  C["Capsule: cells, ops, contract"]
  S["Server cmd: one line"]
  B["Browser cmd: one line"]
  V["View: reads cells, runs ops"]
  U["Base UI: focus, ARIA"]
  C --> S
  C --> B
  B --> V
  V --> U
```

## What the repo already has

- **A component as an export** — ADR 0125.
  `<talk.Panel/>` renders from the handle.
- **Read outside, write through an op** —
  ADR 0123, read views.
- **No state and no effect in a page** —
  the rule `tinker/react-state`.
- **One contract for both sides** — ADR 0130.
- **A guard is an op** — in `onStart`, with
  `input.refuse`.
- **A session is a subtree** — ADR 0031.
- **A form tested with no DOM** —
  `examples/react/form.test.ts`.
- **One call that installs two capsules** —
  `remoteData()`, in
  `packages/core/src/remote-data.ts`.
- **Skills in the package** — ADR 0143.
  A check prints the next step.
- **A test reaches each exit** — ADR 0159.
- **A first consumer** — the card
  `devtools/pair` in [TODO.md](../../../TODO.md).

The template, `tinker-app`, already splits a
feature as Duke describes:

- `src/todo/index.ts` is the capsule.
  It imports no React.
- `src/todo/ops.server.ts` is the server half.
- `src/todo/todo-list.tsx` is the view.

The template has no Tailwind and no shadcn.

## Precedent

Each item: what it does, then what we take.

### State outside the tree

- **The Composable Architecture** — what a
  feature shows is optional feature state,
  such as an issue or nothing.
  Take: the capsule says what is edited.
  The view picks a dialog, a sheet or a page.
- **Base UI 1.9, `onOpenChange`** — each change
  has a reason (escape key, outside press)
  and a `cancel()`.
  Take: close is an op with a reason.
  A veto is an exit of that op.
- **Ark UI `RootProvider`** — a Root that takes
  state made elsewhere.
  Take: a view binds a part to a cell.
- **Zag.js** — behavior runs with no DOM.
  Each effect has a cleanup.
  Take: ops run with no DOM.
- **TanStack Table v9** — the app owns the
  state slices it cares about.
  Take: sort, page and filters are cells.
- **All of them** — highlight, typeahead, hover
  and focus stay inside the library.
  Take: move out only the state the app's
  meaning depends on.
- **React `useSyncExternalStore`** — a store
  update cannot be a transition.
  Take: state that changes on each key stays
  local.

### How it ships

- **shadcn `@shadcn/react`, June 2026** —
  behavior in a package, a thin styled file
  copied in.
  Take: logic is never copied.
- **shadcn, July 2026** — Base UI is the
  default base. Radix stays as an option.
  Take: one base, Base UI.
- **Liveblocks, Novu** — default components,
  primitives and a stylesheet in one package.
  Take: the bundled view.
- **Refine** — one core, a package per UI kit.
  Take: a view is a separate entry.
- **Clerk** — its bundled views had private
  access. Its separate headless product never
  left beta. Stateful hooks replaced it.
  Take: a bundled view uses only public
  exports.
- **Supabase blocks** — everything is copied,
  backend clients too. No upgrade path.
- **Stripe Elements** — changes stop at theme
  tokens.
  Take: keep a second way down, the units.

### Backend and frontend as one piece

- **Convex Components** — a backend module with
  no auth inside. The app passes identity in.
  Take: the guard is a required key.
- **Uploadthing** — the server router types the
  client component.
  Take: one contract. rpc does it today.
- **Refine, React Admin** — a narrow data seam
  outlives UI rewrites. Both say a permission
  check in the UI is not enforcement.
  Take: the guard sits in the op.
- **Livewire** — a test sets a field, calls an
  action and asserts, with no browser.
  Take: the same test, which works today.

### Lifecycle

- **Compose state holders, Flutter
  controllers** — a plain holder outside the
  view. Who makes it disposes it.
  Take: the capsule is the holder.
- **overlay-kit, nice-modal** — a modal as an
  awaited call. With nice-modal a modal stays
  open after a route change.
  Take: confirm is an op that awaits.
  `ctx.signal` ends it.
- **Base UI exit handling** — a popup stays
  mounted until its exit animation ends.
  Take: no closing phase in the cell.

## The proposed shape

1. **The capsule** is logic and server wiring.
   It is on npm and imports no React.
2. **The view** is a separate entry of the
   same package. It is bundled.
3. **The stylesheet** is one prebuilt file.
   Proof 1 gives its four rules.
4. **The install** is one line per side.
   Proof 2 shows it works today.

```tsx
// cmds/server.ts
comments.server({
  guard: membersOnly,
  store: db.comments,
}),

// cmds/browser.tsx
comments.browser({ via: ws.client }),

// a page
<Comments thread={issue.id} />
```

This is a sketch. No `comments` exists.

### Where state lives

- **A cell, changed by ops** — what is edited,
  a draft, a submit status, sort, page,
  filters. A trace and a test see it.
- **Inside Base UI** — highlight, typeahead,
  hover, focus, position, exit animation.
- **Nowhere outside** — a menu in each of 200
  rows. Its item click runs an op.

### What makes a view swappable

- The capsule never imports a view.
- A bundled view uses only the capsule's
  public exports.
- A view does not import another view.
  An outer view takes inner pieces as
  compound parts.

### Three ways to change a component

ADR 0200, decision 9, replaced this list on
2026-12-12: one way for each kind of change.

1. Config keys and op slots, typed, with
   defaults.
2. Compound parts: swap one piece of a view.
3. Another view on the same cells and ops.

There is no theme prop and no variant list.
The look follows the app's shadcn variables.

## Components, and what each stands on

All are proposals.

- **Form** — a draft, issues and a submit
  status, over an rpc call's input schema.
  shadcn's `FieldError` takes Standard Schema
  issues.
- **Data table** — a keyed remote cell.
  Sort and page are the window (ADR 0139).
- **Confirm** — an op that awaits the answer,
  put in a slot. A test fills the slot.
- **Toaster** — one install: a keyed list, fed
  by a run hook, timed by `ctx.clock`.
- **Command palette** — one install that lists
  ops by a marker (ADR 0177).
- **Upload** — a client and server pair over
  rpc `bytes`.
- **Auth views** — a pair. The app's guard
  decides.
- **Devtools panel** — the card exists.

## What the proofs settled

- One stylesheet works in an app with no
  Tailwind and in an app with a shadcn theme.
- One install line per side works with no
  Core change.
- `tinker check` passes only when the
  component is a package.

## Open, with a pick for each

1. **A package cannot build its types.**
   Pick: Core exports 12 transport types by
   name. Until then ui ships source.
   Row in [core-feedback](../core-feedback.md).
2. **A missing install line is found only at
   run time.**
   Pick: a check rule. Row in core-feedback.
3. **Old shadcn tokens** (HSL parts) give no
   colour.
   Pick: support only the current format, and
   say so in the skill.
4. **The first real component.**
   Pick: a form and an edit dialog on the
   template's issue board. It has a contract,
   a guard and an overlay.
5. **Cost per keystroke.** The form example
   runs an op per keystroke.
   Pick: a `benchd` verdict before the Form
   design.
6. **Page size.** Base UI enters the page.
   Pick: measure against the start budget of
   ADR 0183 in the first component's card.

## Left out

These claims from the reading had no source
we could check. They are not used above.

- The names of Zag's events.
- The key shape of TanStack Table's external
  state option.
- ProTable's `request` signature.
- The react-stately hook signatures.

## Sources

- Base UI dialog:
  <https://base-ui.com/react/components/dialog>
- Ark UI component state:
  <https://ark-ui.com/docs/guides/component-state>
- Zag.js machines:
  <https://zagjs.com/guides/building-machines>
- TanStack Table state:
  <https://tanstack.com/table/latest/docs/framework/react/guide/table-state>
- shadcn, June 2026:
  <https://ui.shadcn.com/docs/changelog/2026-06-chat-components>
- shadcn, July 2026:
  <https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default>
- Clerk Core 3:
  <https://clerk.com/changelog/2026-03-03-core-3>
- Convex components:
  <https://docs.convex.dev/components/authoring>
- Liveblocks primitives:
  <https://liveblocks.io/docs/ready-made-features/comments/primitives>
- Livewire testing:
  <https://livewire.laravel.com/docs/testing>
- The Composable Architecture:
  <https://github.com/pointfreeco/swift-composable-architecture>
- overlay-kit:
  <https://github.com/toss/overlay-kit>
- React `useSyncExternalStore`:
  <https://react.dev/reference/react/useSyncExternalStore>
