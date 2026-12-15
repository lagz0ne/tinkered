# m: ui-v1

Lead: `mission status tinkered/ui-v1`.
Asked by Duke, 2026-12-09: "Let's use mission
via mission cli and start working on this".
Agreed by Duke, 2026-12-12 10:22 UTC.
State: open. It ends at Done when.

## Goal

Ship reusable UI primitives in `@tinkered/ui`.
Apps compose them into features.
Duke accepted the two tasks on 2026-12-15.
Prove the same form and live list with requests
and equipment repair before settling the API.
The issue editor is an example in the app.
An app adds the component with one install
line per side, one stylesheet import and one
tag on a page.

Research and proofs:
[docs/roadmap/ui-v1](../roadmap/ui-v1/RESEARCH.md).

## Kept true

Duke's goals, 2026-12-09 and 2026-12-12.

- **K1. Fast to integrate.** One line per side.
  Each config key has a default.
  Only the guard has none.
- **K2. Testable.** Each component has a test
  with no DOM that reaches each exit.
- **K3. Agent first.** The skill in the package
  is enough for an agent to add a component.
  An agent can read each bundled view's controls
  without a browser. Compare that read with
  the controls the view draws.
- **K4. A view can be swapped.** A capsule
  never imports a view. A bundled view uses
  only public exports.
- **K5. ui makes the choices.** One base,
  Base UI. One token format, current shadcn.
  No theme prop and no variant list.
- **K6. One way.** The test for a choice is
  what is easiest to maintain and to grow.
  Each kind of change has one way: a theme,
  a config key, or compound parts.

## Done when

1. An accepted ADR says what a ui component
   is. Its words are in the glossary.
2. `packages/ui` passes the repo's gate:
   `vp check`, its tests, mutation at 85.
3. The package builds the stylesheet.
   A browser test holds 15 checks of Proof 1
   in a plain host and a shadcn host, with
   one import line and no layer.
   The 16th, a class from the app, is out
   (ADR 0200, decision 9).
   One build under two themes gives two
   looks.
4. Use a form and a live list to send a purchase
   request and show the decision to its author.
   Prove equipment repair with the same package.
   The second task has no approval step.
   Compare the shared code before and after.
   Check both apps and the package for plain functions.
   Run the same behavior tests and browser checks.
   Settle public names only after both tasks work.
5. A second view uses the same public reads and ops.
   Both views pass the same behavior checks.
   For each view, check the controls against
   the agent read (Duke, 2026-12-15).
6. The template app uses the component:
   one line per side, and `tinker check: OK`.
7. The skill ships in the package.
   An agent with only the skill adds the
   component to a new app, and
   `tinker check` passes.
8. npm shows `@tinkered/ui` at a version that
   holds items 1 to 7.
9. Each Core ask dated 2026-12-09 in
   [core-feedback](../roadmap/core-feedback.md)
   has Duke's answer.

## What the lead does with no ask

- Write code, tests and docs in `packages/ui`.
- Write an ADR as proposed.
- Make a choice inside what Duke said on
  2026-12-09, and write it down with its
  reason.
- Land a green card on main.
  The package stays `private` until item 8.

## What waits for Duke

- To accept an ADR.
- A change to Core, React, Bun or the CLI.
- A change to the template repo.
- The first publish to npm.
- A dependency that a page loads, other than
  Base UI.

## Out

- A second UI kit.
- A Tailwind 3 host, and old shadcn tokens.
- A class or a style from the app on a ui
  part.
- Other features beyond the two approved proofs.

## This box

- vibea has no `vp`, `pnpm` or `node_modules`
  for this repo. Each build, check and test
  runs through `offload`.
- A browser test runs with
  `offload --host vibea`.
- vibea has no `benchctl`. A timing claim
  waits for the bench box.
- The work is in the worktree
  `../tinkered-ui-v1`, on the branch `ui/v1`.
