# DM overhaul: what changed

The DM screen (localhost, or `?dm=TOKEN` on another device) was rebuilt to match the approved
mockup (https://claude.ai/artifact/5RJCiC3aKtV8buWKwf3Bn5). The player view, the projector
view, `server/index.js` and every saved-data format are unchanged; the visual comparison of the
player and projector screenshots is identical before and after.

Every feature of the old screen is listed in `docs/dm-parity.md`, each ticked with the check
that proves it.

## Layout

```
┌ Top bar: brand · Scene ▾ · Round / Turn · Next turn (N) · End combat · players connected ·
│          Projector · Clean | Classic · Tools ▾ · ⌘K palette · ? shortcuts
├──────────────┬───────────────────────────────────────────┬──────────────────────────┐
│ Party strip  │ Map toolbar: Select V · Measure M · Fog F │ Combat board             │
│ (rows open   │   · Walls W · Light L · Add token ▾ ·     │ (always visible; groups  │
│  the sheet)  │   Spell area ▾ ·            Map ▾         │  share one turn)         │
│              │ [mode options row: fog / walls / light]   ├──────────────────────────┤
│ Rests        │                                           │ Inspector: token, group, │
│ Dice         │ Map (or the character sheet over it)      │ spell area or light      │
│              │ mode line ······················· zoom    │                          │
└──────────────┴───────────────────────────────────────────┴──────────────────────────┘
```

- **Top bar** (`src/dm/TopBar.tsx`): scene menu (load, save, rename, overwrite, delete, import,
  export), round and whose turn (a group shows as "Orc (3)"), Next turn, End combat, watcher
  count, projector adjust, the Clean / Classic theme switch, a Tools menu (new adventurer,
  import / export party, share link, print sheets, spell compendium), the command palette and
  the shortcut overlay.
- **Party strip** (`src/dm/PartyPanel.tsx`): one row per character (initials or portrait, class ·
  race, AC, HP bar coloured by health, dead / inspired / concentrating markers). A click opens
  the full sheet over the map; Esc or "Back to map" returns without losing zoom, pan or
  selection. Rests and the dice roller sit underneath.
- **Map** (`src/dm/MapPane.tsx`): the existing `BattleMap` with its toolbar replaced by labelled
  modes and keys, a line under the map naming the current mode and what it does, and zoom in the
  corner. Mode options (fog brush, wall drawing, lighting panel) get their own row. Upload, grid
  settings and Clear map live in the Map menu, away from everyday buttons.
- **Combat board** (`src/dm/CombatPanel.tsx`): turn order with inline initiative, HP ± (Shift
  for 5), conditions with timers, concentration, add party / reinforcements, clear dead, limit
  moves (battle mode). Consecutive enemies with the same initiative and base name ("Orc 1",
  "Orc 2") form a group that takes one turn (`src/dm/combatGroups.ts`, unit-tested). A row's ▶
  or a double-click makes it the active turn; a single click selects its token on the map.
- **Inspector** (`src/dm/Inspector.tsx`): whatever is selected. Tokens: HP with damage / heal,
  conditions, seen by players, height, darkvision override, 3D figure, facing and
  asleep / alert / never turns, add to combat board (with the "all matching tokens" batch),
  remove. Groups: count, add to the board (skipping party and already-added tokens), hide /
  reveal, remove with confirm. Spell areas and light sources: their settings.
- **Keyboard** (`src/dm/commands.ts`): V M F W L modes, N / Space / → next turn, ← previous,
  T add token, A spell area, H hide / reveal, D damage the selection, Delete / Backspace remove,
  Esc back / cancel, ? shortcuts, Ctrl+K palette. Shortcuts stay quiet while typing in a text
  field (not while a checkbox or button has focus).

## Code

- `src/dm/`: the new screen. `DmApp.tsx` is the shell (it puts `dm-root` and `data-dm-theme`
  on `<body>`), `dm.css` holds the Clean and Classic themes as CSS variables, and maps the old
  component variables onto them so the reused sheet, modals and map menus follow the theme.
- `src/components/ui/`: shadcn/ui components (button, dialog, dropdown-menu, popover, command,
  input) on Radix; icons from lucide-react; the palette is cmdk.
- `src/store/useMapUi.ts`: the map's UI state (selection, open menus, modes, zoom, scene name)
  moved out of `BattleMap` into a small store, so the top bar, toolbar, combat board and
  inspector can read and drive it. `BattleMap` registers commands (`mapCommands`) for zoom,
  fit, upload, fog, promote to combat and so on.
- Tailwind v4 only scans `src/dm` and `src/components/ui`; its reset applies only under
  `.dm-root`, and cascade layers keep `src/styles/legacy.css` (player, projector, reused
  components) as it was.

## Checks

Build first (`npm run build`), then each prints `<name>: OK`:

| Script | Covers |
| --- | --- |
| `scripts/dm-shell.mjs` | top bar, themes, party strip, sheet open / close, add / remove adventurer, shortcuts, share links, player view untouched |
| `scripts/dm-combat.mjs` | turn order and keys, initiative, HP, conditions, concentration, add party / reinforcements, clear dead, end combat, projector banner, groups, row ↔ token |
| `scripts/dm-inspector.mjs` | token, group, spell area and light inspectors |
| `scripts/dm-map.mjs` | upload, modes, add token / spell area, measure, fog, walls, lighting, light sources, scenes, battle-mode moves, zoom (buttons, wheel, pinch), projector adjust, grid, dragging, Delete, clear map |
| `scripts/dm-sheet.mjs` | the character sheet, every tab and modal |
| `scripts/dm-tools.mjs` | party import / export, share, print, rests, dice, palette |

`SCENE_LIBRARY` must point at the Grudd Haug scene library for the checks that load a scene.
`scripts/dm-check-all.sh` runs every gate (build, test, tsc, lint, the three smokes, visual
capture and compare). Each check writes screenshots in both themes to `tmp/screenshots/dm-*`.

## The legacy layout

The old DM layout (sidebar, slide-in combat board, map toolbar) stayed behind a "Legacy layout"
setting until every parity item passed, then was removed: `Sidebar`, `CombatBoard` and
`PlayerBanner` are gone, `BattleMap` lost its old DM toolbar, and the
`phandaLedger_dmLayout` preference is ignored (a browser that had chosen "legacy" gets the DM
screen). The DM shots in `scripts/visual-baseline.mjs` now show the DM screen, so they differ
from a baseline taken before the removal; the player and projector shots are identical.

## Consistency pass

After the layout was in place, every surface the DM opens was rebuilt on one kit
(`src/dm/kit.tsx`) under the rules in `docs/dm-design.md`: map menus and panels
(`src/dm/map/`), the character sheet and its dialogs (`src/dm/sheet/`), and the tools,
rests, dice and shell dialogs (`src/dm/tools/`). The checks enforce it: every screenshot
runs a guard that fails on a visible legacy class, monospace text, or Classic faces in Clean.

What a DM will notice:

- **Map**: Add token lists the party ("On map" once placed), enemies (one click to place)
  and a custom token (label, count with numbering, colour, size, hidden). Spell area picks a
  shape, size and colour. The scene panel renames in place and confirms overwrite and delete;
  loading and clearing ask in a dialog. Grid settings, upload and clear sit in the **Map**
  menu. Fog, walls and light options sit in a row under the toolbar; the light-source
  presets, outlines and flames open from **Lights** (entering Light mode no longer opens that
  panel by itself). The empty map offers Upload and Scenes. The move readout keeps its size
  at any zoom, with Move and Cancel buttons. Adjusting the projector shows a banner with Done.
- **Sheet**: a compact header (portrait, inline name, inspiration, conditions as chips, AC,
  initiative, speed, passive Perception, darkvision, hit dice, gold); an HP card with quick
  ±, amount and Damage / Heal; tabs with arrow-key movement. Stats: six ability cards with
  saves, eighteen skills in three columns with proficiency / expertise marks, passive scores.
  Combat: armour as a choice, an AC breakdown, weapons as rows with to-hit, damage and a
  formula line. Spells: casting stats, prepared count against the limit, spells grouped by
  level with slots spent or restored in each level's header, expandable details, a
  Compendium button. Character: identity, fighting styles, resources with a Short / Long /
  Manual recharge choice, and a Notes field (`character.notes` had no editor before).
  Inventory: all five coins editable, items with quantity, value, equipped and effects.
- **Dialogs**: death saves, concentration (the verdict now follows the total; a natural 1
  that still made the DC said "lost" before), portrait crop, conditions (with descriptions),
  compendium, short rest (a table that shows the HP each adventurer reaches), long rest,
  print, party import / export (shows what a file holds before loading), share (shows the
  link it copied) and incoming share.
- **Party column**: Rests shows short rests left and when the next long rest is due; Dice
  is a die grid with Normal / Adv / Dis, a large result with natural 20 / 1 marked, and the
  last eight rolls. Both panels remember whether they are open.

## Bugs found and fixed along the way

- Mouse-wheel zoom never worked when the map was uploaded after the screen opened (the listener
  was bound once, before the map existed).
- Double-click never finished a straight wall in Chromium (it reports `detail = 0` on
  `pointerdown`); clicks are now timed as well.
- Map shortcuts (Esc to cancel a move, Delete) went quiet whenever a checkbox had focus.
- A fresh combat entry had no conditions list, which hid the inspector's Conditions row.
- Dropping to 0 HP a second time never reopened the death-save modal (HP was changed in place,
  so the "was above 0" test read the new value).
- Casting any spell ended the active concentration spell, even one without concentration.
- Esc in a sheet modal (portrait crop, death save, concentration, compendium) closed the whole
  sheet.
- The spell compendium could not add spells on the DM screen; it now adds to the selected
  adventurer (add / add again / always prepared).

## Known issues

- The death-save modal's "Reset Saves" and "Character Slain" verdict screens are never seen: a
  third success stabilises at 1 HP and a third failure marks the character dead, which closes
  the modal straight away (as in the old layout).
- Long rest resets short rests, spell slots and resources but not hit points (as before).

- The DM screen is designed for a laptop or desktop (1280 px and wider); a phone-sized DM screen
  is out of scope.
- A single click on a combat row selects its token rather than making it the active turn (the
  mockup's "click a row"); use the row's ▶ or a double-click. Clicking to select keeps the map
  and the board in step, which the DM uses far more often.
- Pinch zoom is checked with synthetic touch events in Chromium, not on a real touch screen.
- `src/styles/legacy.css` still contains rules for the old DM sidebar, toolbar, sheet, menus and
  dialogs. They no longer match anything on the DM screen and are harmless; removing them is a separate clean-up that
  needs its own visual check of the player and projector views.
