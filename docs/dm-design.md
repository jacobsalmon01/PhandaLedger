# DM screen design rules

Every surface of the DM screen — top bar, panels, map menus, inspector, dialogs,
the character sheet — follows these rules, so Clean and Classic each look like
one product. The approved mockup (see `docs/dm-overhaul-goal.md`) sets the
language; this file extends it to everything the mockup does not show.

## Tokens, not colours

Use the theme tokens from `src/dm/dm.css` through Tailwind: `bg-background`,
`bg-card` (panels), `bg-popover` (menus, floating panels), `bg-secondary`
(raised blocks inside a panel), `bg-accent` (hover), `border-border`,
`border-input` (controls), `text-foreground`, `text-muted-foreground`,
`text-primary` (accent, gold), `text-ok` / `text-warn` / `text-danger` (state).
Hex colours only for data the user chose (token colours, spell-area colours).

## Type

- Body: the theme UI face (Inter in Clean, Gentium in Classic), `text-sm`.
- Headings: `dm-head` (Inter in Clean, Cinzel caps in Classic). Section titles
  use `SectionTitle` (11 px, muted, uppercase). Dialog titles come from
  `DmDialog`. Names on the sheet and inspector: `dm-head text-lg/xl font-semibold`.
- Numbers: `tabular-nums` in the UI face. **No monospace** except `<kbd>`.
- No gold uppercase buttons, no letter-spaced labels outside `SectionTitle`.

## Controls (src/dm/kit.tsx, src/components/ui)

| Need | Use |
|---|---|
| Action | `Button` — `default` (the one primary action), `outline` (secondary), `ghost` (toolbar / row actions), `destructive` / `heal` (damage, heal), `danger` (remove, delete) |
| Text / number | `TextInput` (`controlClass`), `TextArea` |
| Pick one of a few | `Segmented` |
| Pick from many | `SelectInput` |
| Yes / no | `Check` |
| Small count | `Stepper` |
| Labelled control | `Field` (label above; `inline` for label left) |
| Tag, condition | `Chip` |
| Labelled number | `Stat` |
| Bar | `Meter` |
| Grouped content | `Card` |
| Floating menu or panel | `Panel` (or Radix `DropdownMenu` / `Popover` from `src/components/ui`) |
| Row in a list | `ListRow` |
| Dialog | `DmDialog` (title, description, body, footer; primary action last, on the right) |

Heights: controls and buttons are `h-8` (`h-7` / `size="sm"` in dense rows).
Spacing: panels `p-3 gap-3`, dialogs `px-5 py-4`, rows `gap-2`.
Corners: `rounded-md` (follows the theme radius; square-ish in Classic).
Icons: lucide, `size-4` (`size-3.5` in dense rows), never emoji or glyphs as icons.

## Behaviour

- Menus and panels open next to the control that opened them, close on Esc and
  on outside click, and keep keyboard focus inside while open.
- Dialogs close on Esc and outside click unless a choice is required.
- Every interactive element has an accessible name; icon-only buttons get
  `aria-label` and `title`.
- Keep `data-dm="…"` hooks on anything a check drives.

## What stays in legacy.css

Only what the players and projector also see: the map itself (`.bm-world`:
image, grid, fog, light, tokens, spell areas), the turn banner, the compass,
and the player's 3D eye view. Everything the DM alone sees is built here.

## The guard

`assertConsistent(page, where)` in `scripts/dm-lib.mjs` runs on every
`shotBoth` screenshot, in both themes. It fails on a visible legacy class,
monospace text outside `<kbd>`, or a Classic face in Clean.
