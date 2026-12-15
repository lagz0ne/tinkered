# @tinkered/ui

Ready components for Tinker.
Each one is a capsule, a server half and a view (ADR 0200).

## The stylesheet

An app imports it once, with no layer:

```ts
import "@tinkered/ui/style.css";
```

- Each class has the prefix `tk`.
- The reset touches only `[data-tk]` parts.
- It reads the app's shadcn tokens.
- It never sets them.
- With no token, a part uses ui's default.
- A `.dark` element gets ui's dark defaults.

It does not shield a part from every host rule.
A scoped host rule, such as `.content button`, beats `.tk-button`.
So scope a host rule to the host's own controls.

## The tokens it reads

A theme is one CSS file that sets these:

- `--primary`, `--primary-foreground`
- `--card`, `--card-foreground`
- `--popover`, `--popover-foreground`
- `--border`, `--input`
- `--muted`, `--muted-foreground`: the worklist
- `--destructive`, `--ring`: the worklist
- `--radius`: the default is `0.625rem`
- `--spacing`: the default is `0.25rem`
- `--font-sans`: with none, the page's font
- `--shadow-sm`: on a card
- `--shadow-lg`: on a popup

## The worklist

A private trial of ADR 0210: a form and a live list.
It is not a public API yet.

- `@tinkered/ui`: the `worklist` capsule and `parts`.
  It needs no React.
- `@tinkered/ui/view`: the views `Worklist`,
  `Intake` and `Inbox`.
  They need `react`, `@tinkered/react`
  and `@base-ui/react`.
  All three are optional peers:
  a headless app needs none of them.
  A text or number field is a Base UI `Input`.
  A choice is a native `select`.
- `@tinkered/ui/contract`: the wire shapes.
- `@tinkered/ui/inspect`: a view's controls, as data.
- `@tinkered/ui/testing`: `checkCorrection`.

A view reads only these exports.
So a second view can use the same reads.

### What inspect reports

`inspect` reads one view's controls as data.
It never holds values, titles, messages or ids.

- `rowForm.rebase`: the view draws
  "Keep my draft on the new version".
  That is a stale form its row still offers.
- `offscreen[n].retry`: the status line
  draws Retry, for an unknown request.
- `offscreen[n].open`: the status line
  draws Open. That is a needs, refused or
  stale row action its row still offers.
- A pending line draws neither button.

The views use the one sheet.
Import it once: [the stylesheet](#the-stylesheet).
