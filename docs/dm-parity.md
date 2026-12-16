# DM overhaul: feature parity checklist

The new DM layout is done when every item below works in it and its check passes.
This list is the definition of done: add items when you find more, never remove one.
Out of scope: the player view, the projector view, `server/index.js`, saved-data formats,
and a phone-sized DM screen.

Check kinds:
- **[pw]** an automated Playwright step in `scripts/dm-*.mjs`
- **[unit]** a Vitest test
- **[shot]** a screenshot in both themes, looked at (saved under `tmp/screenshots/dm-*`)

Mark an item done as `- [x]`, with the check that proves it after the arrow.

## Shell and navigation
- [x] Layout switch: new layout (default) / legacy layout, remembered per browser [pw] → scripts/dm-shell.mjs (passed until step 8; the legacy layout was then removed as planned, so the check now proves the DM screen is the only layout and an old "legacy" choice is ignored)
- [x] Theme switch in the top bar: Clean / Classic, remembered per browser [pw] [shot] → scripts/dm-shell.mjs, tmp/screenshots/dm-shell-*-{clean,classic}.png
- [x] Top bar shows the loaded scene name, round, whose turn it is [pw] → scripts/dm-shell.mjs
- [x] Watcher count (players connected) shown to the DM [pw] → scripts/dm-shell.mjs
- [x] Party strip: every character with name, class · race, HP (coloured by health), AC; dead and inspired markers [pw] [shot] → scripts/dm-shell.mjs, dm-shell-party-*.png
- [x] Select a character from the party strip opens their full sheet [pw] → scripts/dm-shell.mjs
- [x] Remove a character, with confirmation [pw] → scripts/dm-shell.mjs
- [x] Add a new adventurer [pw] → scripts/dm-shell.mjs
- [x] Switch between map and character sheet without losing map zoom/pan or selection [pw] → scripts/dm-shell.mjs
- [x] Keyboard shortcut overlay (?) lists every shortcut [pw] [shot] → scripts/dm-shell.mjs, dm-shell-shortcuts-*.png
- [x] Incoming share link (#share=) offers Add / Replace / Dismiss [pw] → scripts/dm-shell.mjs
- [x] Player banner / connection state unaffected for players (player view untouched) [pw] → scripts/dm-shell.mjs (player connection state, no DM chrome) + visual:compare

## Character sheet (all of it, restyled, same behaviour)
- [x] Header: portrait upload, crop/zoom modal, remove portrait [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Header: name edit; level · race · class — subclass line [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Header: conditions add/remove, round timers tick, exhaustion levels 1–6 [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Header: inspiration grant/spend [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Header: gold, AC, passive perception, speed, darkvision (editable), hit dice badges [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Hit points: current / max / base / temp, quick −1 −5 −10 +1 +5 +10, amount + Heal / Dmg, Enter applies [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Death saving throw modal at 0 HP: roll, add success/failure, DM override, reset, dismiss [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Concentration check modal on damage while concentrating: roll CON save, keep, end spell, override [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Dead overlay with Resurrect [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Stats: ability scores, modifiers, saves with proficiency, Paladin Aura of Protection, 18 skills, proficiency/expertise [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Combat: armour type, base AC, shield toggle, effective AC with fighting style [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Weapons: add/edit/remove, dice, type, ability, magic bonus, proficient/finesse/versatile/two-handed/ranged, sneak attack, extra attack, GWF, two-weapon offhand [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Spells: list, add/edit/remove, search, prepared/learned/available, prepare all / unprepare all, always prepared, from item, ritual, concentration, round counter and End, cantrip scaling, casting ability, attack bonus, save DC [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Spell slots: 9 levels, spend/restore [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Spell Compendium: search, class/school filters, keyboard navigation, add / add again [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Character tab: identity (class, subclass, race, level, proficiency, background, fighting style) [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Resources: add/remove, spend/restore, max, recharge short/long/manual, description [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Inventory: add/remove items, quantity, value, description, effects (add/mul/set), equipped, send to another character, gold, total value [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png
- [x] Sheet tabs keep their last tab per session (as today) [pw] → scripts/dm-sheet.mjs, tmp/screenshots/dm-sheet-*-{clean,classic}.png

## Combat board (always visible in the right panel)
- [x] Turn order sorted by initiative; active turn highlighted; round counter [pw] → scripts/dm-combat.mjs
- [x] Next turn / previous turn buttons; keys Space / → / ← (not while typing) and N [pw] → scripts/dm-combat.mjs
- [x] Click a row to make it the active turn [pw] → scripts/dm-combat.mjs (the row's ▶ button or a double-click; a single click selects its token)
- [x] Edit initiative inline [pw] → scripts/dm-combat.mjs
- [x] PC rows read live character HP; NPC rows have their own HP [pw] → scripts/dm-combat.mjs
- [x] HP −1 / +1 (Shift: −5 / +5) for PCs and NPCs [pw] → scripts/dm-combat.mjs
- [x] Conditions per row: add/remove via picker, tick round timers [pw] → scripts/dm-combat.mjs
- [x] Concentration indicator on rows [pw] → scripts/dm-combat.mjs
- [x] Remove a combatant [pw] → scripts/dm-combat.mjs
- [x] Add party: all PCs, or one PC [pw] → scripts/dm-combat.mjs
- [x] Reinforcements: add enemies by name, init, count, max HP (auto-numbered) [pw] → scripts/dm-combat.mjs
- [x] Clear dead NPCs [pw] → scripts/dm-combat.mjs
- [x] End combat (keeps the roster) [pw] → scripts/dm-combat.mjs
- [x] Turn banner broadcast to projector/players unchanged (Enemy Turn hides NPC names) [pw] → scripts/dm-combat.mjs (projector page)
- [x] Combat groups: tokens added together show as one group with a shared turn [pw] [shot] → scripts/dm-combat.mjs + src/dm/combatGroups.test.ts, dm-combat-*.png
- [x] Selecting a combat row selects its token on the map, and the reverse [pw] → scripts/dm-combat.mjs

## Inspector (right panel, for the current selection)
- [x] Token: name, HP with amount + Damage / Heal (linked character or combat entry) [pw] → scripts/dm-inspector.mjs
- [x] Token: conditions add/remove [pw] → scripts/dm-inspector.mjs
- [x] Token: hidden from players toggle [pw] → scripts/dm-inspector.mjs
- [x] Token: darkvision override (blank = inherit from character) [pw] → scripts/dm-inspector.mjs
- [x] Token: height above the floor (ft), badge on the map [pw] → scripts/dm-inspector.mjs
- [x] Token: 3D figure kind, facing (compass), asleep / alert / never turns [pw] → scripts/dm-inspector.mjs
- [x] Token: add to combat board, with "all matching tokens" batch option [pw] → scripts/dm-inspector.mjs
- [x] Token: remove from map (separated from the rest) [pw] → scripts/dm-inspector.mjs
- [x] Group: count, add group to combat board (shared name/init/HP; skips party and already-added), reveal/hide all, remove all with confirm, clear [pw] → scripts/dm-inspector.mjs
- [x] Template: shape, size, colour, rotate, remove [pw] → scripts/dm-inspector.mjs
- [x] Light source: label, bright/dim radius, attach to token, remove [pw] → scripts/dm-inspector.mjs

## Map: tools and modes
- [x] Mode switcher with labels and keys: Select V, Measure M, Fog F, Walls W, Light L; current mode named under the map [pw] [shot] → scripts/dm-map.mjs, tmp/screenshots/dm-map-*-{clean,classic}.png
- [x] Upload map image [pw] → scripts/dm-map.mjs
- [x] Add token menu: party (linked), enemies from the roster (spawn size, hidden), custom (label, colour, size, count, hidden) [pw] → scripts/dm-map.mjs
- [x] Spell area (AoE) menu: shape, size, colour, place [pw] → scripts/dm-map.mjs
- [x] Measure: drag to measure in 5 ft squares [pw] → scripts/dm-map.mjs
- [x] Fog: enable, brush size, drag to reveal, Shift to cover, reveal all, cover all [pw] → scripts/dm-map.mjs
- [x] Walls: freehand and straight-line drawing, Enter / double-click to finish, Shift+click to erase [pw] → scripts/dm-map.mjs
- [x] Lighting: enable, map default (bright/dim/dark), paint brush (bright/dim/dark/erase), wall mask, brush size [pw] → scripts/dm-map.mjs
- [x] Lighting: radius outlines for DM / players, animated flames [pw] → scripts/dm-map.mjs
- [x] Light sources: place (torch, lantern, candle, daylight…), drag, attach to token, delete [pw] → scripts/dm-map.mjs
- [x] Scenes: list (tokens, foes, 3D, date), load with confirm, save as, overwrite, rename, delete [pw] → scripts/dm-map.mjs
- [x] Scenes: export library, import library (with 3D) [pw] → scripts/dm-map.mjs
- [x] Movement: free / limited to speed (battle mode), ghost move with confirm / cancel (Esc) [pw] → scripts/dm-map.mjs
- [x] Zoom in/out/fit buttons, mouse wheel zoom (also when the map loads after mount), pinch [pw] → scripts/dm-map.mjs
- [x] Projector view adjust [pw] → scripts/dm-map.mjs
- [x] Grid settings: show grid, cell size, offset X/Y, colour [pw] → scripts/dm-map.mjs
- [x] Clear map with confirmation (not next to everyday buttons) [pw] → scripts/dm-map.mjs
- [x] Party import/export (JSON, incl. battle map) [pw] → scripts/dm-tools.mjs
- [x] Share via link: whole party / one character, copy [pw] → scripts/dm-tools.mjs
- [x] Print sheets modal: choose adventurers, Letter/A4, preview, download, open in tab [pw] → scripts/dm-tools.mjs

## Map: direct manipulation
- [x] Drag a token to move it (snaps; half-size tokens snap to half cells) [pw] → scripts/dm-map.mjs
- [x] Group select: Shift+click, Shift+drag box, group drag, Esc clears (scripts/token-groups-smoke.mjs) [pw] → scripts/token-groups-smoke.mjs (new layout), scripts/dm-map.mjs
- [x] Drag/rotate templates; drag light sources [pw] → scripts/dm-map.mjs
- [x] Delete / Backspace removes the selected token, template or light [pw] → scripts/dm-map.mjs
- [x] Tokens show HP bar (party), condition pips, height badge, dead state, light level; hidden ones dashed [shot] → scripts/dm-map.mjs, tmp/screenshots/dm-map-tokens-{clean,classic}.png

## Rests and dice
- [x] Short rest: who rests (selected / party), hit dice spending modal with CON, full HP [pw] → scripts/dm-tools.mjs
- [x] Long rest: 24 h cooldown, "rest began at", resets short rests used [pw] → scripts/dm-tools.mjs
- [x] Dice roller: free roll d4–d100, advantage / disadvantage, nat 20 / nat 1 [pw] → scripts/dm-tools.mjs
- [x] Dice roller: skill check for a character with advantage / disadvantage [pw] → scripts/dm-tools.mjs

## Must keep passing
- [x] `npm run test`, `npx tsc -b`, `npm run lint` (no new errors), `npm run build` [unit] → scripts/dm-check-all.sh: build, test, tsc, lint PASS (lint 0 errors)
- [x] scripts/eye-view-smoke.mjs, scripts/eye-view-creatures-smoke.mjs, scripts/token-groups-smoke.mjs (updated for the new layout where needed, same assertions) [pw] → all three print OK on the new layout (scripts/dm-check-all.sh)
- [x] Player view screenshots identical before/after (phone and desktop) [shot] → npm run visual:compare: player-phone-*, player-desktop-* same 0.000%
- [x] Projector view unchanged [shot] → npm run visual:compare: projector.png same 0.000%
