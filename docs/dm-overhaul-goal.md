# DM overhaul: playbook for the /goal run

Read this, `CLAUDE.md` (especially the Styling rule) and `docs/dm-parity.md` before writing code.
Work on branch `dm-overhaul`. It already has the parity checklist and the Tailwind/shadcn setup.

## Goal

Rebuild PhandaLedger's DM interface (localhost, or `?dm=TOKEN`) as a new layout matching the
approved mockup: https://claude.ai/artifact/5RJCiC3aKtV8buWKwf3Bn5

- **Top bar:** scene, round and whose turn, Next turn (N), players connected, projector,
  Clean/Classic switch, `?` shortcut overlay.
- **Left:** party strip (HP bar, AC, concentration); a character's full sheet opens on demand.
- **Centre:** the map, with labelled tool modes and keys (Select V, Measure M, Fog F, Walls W,
  Light L), a line under the map naming the current mode, zoom in the map's corner.
- **Right:** the combat board, always visible (groups of enemies share a turn), and below it an
  inspector for the current selection (token, group, template or light).

Desktop only: no phone-sized DM layout.

## Stack

- React/Vite/TS as today. New DM code lives in `src/dm/`.
- Tailwind v4 + shadcn/ui (new-york) in `src/components/ui/`, Radix underneath, lucide-react icons.
- cmdk for a command palette (Ctrl+K): every DM action by name.
- Theme tokens in `src/dm/dm.css`: Clean (default) and Classic.
- The DM shell sets class `dm-root` and `data-dm-theme` on `<body>` while mounted, so Radix
  portals get the theme.
- Add shadcn components with `npx shadcn@latest add <name>`. If the registry can't be reached,
  write the component from shadcn's published source into `src/components/ui/` by hand.
- Never use Tailwind classes outside `src/dm/` and `src/components/ui/`.
- Keep the old layout behind a "Legacy layout" setting until every parity item passes, then
  delete it.

## Order

1. Move BattleMap's selection, tool mode and menu state into a store other panels can read.
   No behaviour change: all tests and smoke scripts pass and `visual:compare` is identical
   before you move on. Commit.
2. Shell, themes and the layout switch.
3. Combat board panel.
4. Inspector.
5. Map toolbar, modes and menus.
6. Character sheet: reuse the section components, restyle them.
7. Rests, dice, DM tools, command palette.
8. Remove the legacy layout; update CLAUDE.md; write `docs/dm-overhaul.md`.

## At the start of the run

```bash
npm install
npx playwright install chromium     # once per machine
npm run build
npm run visual:capture -- before    # the reference for "player view unchanged"
```

`SCENE_LIBRARY` must point at Grudd Haug's 3D scene file. On Jacob's PC:
`C:\Users\jacob\Documents\Codex\Dungeon Foundry\dungeons\grudd-haug\grudd-haug.3d.scene-library.json`
(PowerShell: `$env:SCENE_LIBRARY="…"`; Git Bash: `export SCENE_LIBRARY="…"`).

## Work loop (repeat until done)

1. Take the next unticked items in `docs/dm-parity.md` and build them.
2. Run, after `npm run build`:
   - `npm run test`, `npx tsc -b`, `npm run lint` (no new errors), `npm run build`
   - `node scripts/eye-view-smoke.mjs`, `node scripts/eye-view-creatures-smoke.mjs`,
     `node scripts/token-groups-smoke.mjs` (each must print OK; update their selectors for the
     new layout where needed, keeping every assertion)
   - `npm run visual:capture -- after` then `npm run visual:compare`: every player and projector
     screenshot must say `same`. Legacy DM screenshots may differ only once the legacy layout is
     being removed.
3. Add a Playwright check (`scripts/dm-*.mjs`) for what you built. Screenshot it in both themes
   into `tmp/screenshots/dm-*` and look at the pictures: contrast, overlap, cut-off text.
4. Tick the item in `docs/dm-parity.md`, naming the check that proves it.
5. Commit with a clear message and push.
6. In your turn's output, show the commands you ran and their results, so the goal check can
   see them.

## Done when (all true, shown in the last turn's output)

- `grep -c "^- \[ \]" docs/dm-parity.md` prints 0.
- All tests, type check, lint, build and the three smoke scripts pass.
- `npm run visual:compare` shows every player and projector screenshot `same`.
- The legacy layout is removed, CLAUDE.md is updated, and `docs/dm-overhaul.md` summarises what
  changed and any known issues.
- Everything is committed and pushed to `dm-overhaul`.

## Stop and report instead of guessing if

- keeping a feature would need changes to data formats, the server, or the player view;
- the same check fails three times for the same reason;
- the mockup and existing behaviour disagree in a way that changes how the DM plays.

## Never

- Remove a parity item, or weaken or skip a test to make it pass.
- Touch the player or projector views, `server/index.js`, or saved-data formats.
- Commit to `main` or force-push.
