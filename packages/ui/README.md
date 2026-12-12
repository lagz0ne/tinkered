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
- `--radius`: the default is `0.625rem`
- `--spacing`: the default is `0.25rem`
- `--font-sans`: with none, the page's font
- `--shadow-sm`: on a card
- `--shadow-lg`: on a popup
