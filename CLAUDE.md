# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start Vite dev server with HMR
npm run build        # TypeScript check + production build (tsc -b && vite build)
npm run lint         # ESLint static analysis
npm run preview      # Preview production build locally
npm run serve        # Build + start Express/WS server for LAN play
npm run test         # Run Vitest unit tests
```

## Visual Screenshot Verification

Use the `/screenshot` command to capture and examine the app visually after front-end changes.

```bash
npm run screenshot   # Capture screenshots of the running app (requires npm run dev first)
```

Screenshots are saved to `tmp/screenshots/` (gitignored). The `/screenshot` command starts the dev server if needed, runs the capture, and visually examines every PNG — flagging layout issues, broken components, or unexpected blank areas. Use this after any UI change rather than relying solely on code review.

## Architecture

**PhandaLedger** is a D&D 5e character sheet manager — a React SPA with localStorage persistence. It has two modes: standalone client-only, or networked via `server/index.js` (Express + WebSocket) for live LAN sessions.

### State Management

`src/store/useStore.ts` implements a custom store using React's `useSyncExternalStore`. `AppState` holds `characters[]`, `selectedId`, and `initiative[]`. All mutations go through `updateCharacter()` or `setState()`, which persist to localStorage and notify subscribers. Schema migration logic runs on hydration.

### Data Model

`src/types/character.ts` defines the full D&D 5e character schema plus utility functions: `abilityMod()`, `profBonus()`, `calcAC()`, `calcEffectiveAC()`, `spellAttackBonus()`, `spellSaveDC()`, and `createCharacter()`. Key character fields beyond the basics:

- `spells[]` — PreparedSpell with concentration, duration, casting time, round counter
- `weapons[]` — damage dice, versatile/two-handed, finesse, proficiency, sneak attack
- `inventory[]` — InventoryItem with quantity, value (gp), equipped flag, stat modifiers (add/mul/set)
- `gold` — `{ cp, sp, ep, gp, pp }`
- `resources[]` — TrackedResource with max, used, recharge type (short/long/manual)
- `conditions[]` — ConditionEntry[] with optional round timers; Exhaustion tracks 1–6 levels
- `deathSaves` — `{ successes, failures }`; `dead: boolean`
- `fightingStyles[]` — affects effective AC (defense style) and attack modifiers
- `shortRestsUsed` — 0–2, resets on long rest
- `lastLongRestTimestamp` — epoch ms for 24h cooldown enforcement

### LAN Session Mode

`server/index.js` (Express + `ws`) enables live DM-to-player streaming:

- On startup, generates a one-time DM token (6 hex chars), prints both DM and player URLs, and renders a QR code in the terminal for easy player access.
- **Role detection** in `src/store/wsClient.ts`: `localhost`/`127.0.0.1` → admin (full edit); `?dm=<TOKEN>` param → admin on remote device; any other hostname → player (read-only).
- **Admin** broadcasts full `AppState` to server on every change; server caches and forwards to all players.
- **Player** receives state live; preserves own `selectedId` (players manage their own character selection independently).
- `WsStatus`: `'connecting'` | `'connected'` | `'disconnected'` | `'unavailable'`

### Component Layout

```
App
├── PlayerView                — player mode (src/components/player/)
├── BattleMap                 — projector mode (?projector=1)
└── DmApp (src/dm/)           — the DM screen (localhost or ?dm=TOKEN)
    ├── TopBar                — scene menu, round/turn, Next turn, watchers, projector,
    │                           Clean/Classic, Tools menu, palette (Ctrl+K), shortcuts (?)
    ├── PartyPanel            — party strip (opens the sheet), tools/RestsPanel, tools/DicePanel
    ├── MapPane               — map toolbar (modes V M F W L, add token, spell area, Map menu),
    │   │                       map/ModeOptions row, zoom; the character sheet opens over the map
    │   ├── BattleMap          — the map itself, shared with the player and projector views;
    │   │                       its DM menus and panels are in src/dm/map/
    │   └── sheet/CharacterSheet — SheetHeader, HitPoints, tabs: StatsTab, Combat (Defense,
    │                           Weapons), Spells (Spells, SpellSlots), CharacterTab, Inventory
    ├── CombatPanel           — combat board, always visible (groups share a turn: combatGroups.ts)
    └── Inspector             — the selected token, group, spell area or light
```

The map's UI state (selection, menus, modes, zoom, scene name) lives in `src/store/useMapUi.ts` so the DM screen can read and drive it; `BattleMap` registers `mapCommands` (zoom, fit, upload, fog, promote…) there. Keyboard shortcuts and palette actions are in `src/dm/commands.ts`. `docs/dm-overhaul.md` describes the DM screen; `docs/dm-parity.md` lists every DM feature with the Playwright check (`scripts/dm-*.mjs`) that proves it — run them after `npm run build` (`scripts/dm-check-all.sh` runs every gate).

Every DM surface is built from `src/dm/kit.tsx` (fields, checks, segmented choices, steppers, chips, stats, meters, panels, `DmDialog`) following `docs/dm-design.md`. Every `shotBoth` screenshot in the checks runs `assertConsistent` (scripts/dm-lib.mjs), which fails on legacy classes, monospace text or Classic faces in Clean anywhere the DM can see.

Dialogs (all `DmDialog`): sheet/DeathSaveDialog, sheet/ConcentrationCheckModal (auto-triggered on damage while concentrating), sheet/PortraitCropDialog, sheet/ConditionPicker, sheet/SpellCompendium, tools/ShortRestDialog, tools/PrintSheetsDialog, tools/PartyDataDialog, tools/ShareDialog, tools/IncomingShareDialog.

`NumericInput` is a small reusable wrapper that allows clearing a number field while the user is mid-edit.

### Printed Character Sheets (Typst → PDF, in the browser)

Tools menu → **Print sheets…** builds one duplex-ready PDF with a paper sheet per adventurer (front: stats, attacks, resources; back: spells, inventory, notes). The sheet is a **per-level snapshot**, not a per-session one: permanent values print (scores, max HP, slot counts, known spells, gold), and everything consumable (current HP, spent slots, used resources, conditions, death saves, inspiration, prepared-today) prints as empty boxes for pencil. No portrait. The DM's ledger stays the truth.

- `src/print/sheetData.ts` — pure `Character → SheetData` builder. All D&D math lives here (reuses `character.ts` helpers). Unit-tested in `sheetData.test.ts`.
- `src/print/sheet.typ` — the Typst template. Reads `/data.json` (`{ paper, characters: SheetData[] }`). Black ink only, Cinzel + Gentium Book Plus. Every character uses an even number of pages so duplex fronts stay fronts: when a sheet runs to an odd count (long spell list), a ruled "Notes (continued)" page is added — never a blank page. The front page measures its two columns (`context` + `measure`) and fills to the bottom with ruled lines when they fit, else falls back to a flowing layout. Introspection decisions are made *before* `1fr` fills, otherwise the layout oscillates ("did not converge"). Must stay compatible with **Typst 0.13** — that is what the WASM engine embeds. `sheet.test.ts` compiles it with the local `typst` CLI when one is on PATH (skipped otherwise) and asserts no convergence warnings.
- `src/print/typstPdf.ts` — lazy-loads `@myriaddreamin/typst.ts` + the WASM compiler (~11 MB gzipped, once per session), registers the bundled fonts in `src/print/fonts/` (`assets: false` — never fetch from the CDN), maps `data.json` into the shadow FS, returns PDF bytes.
- `src/dm/tools/PrintSheetsDialog.tsx` — picker, Letter/A4, preview `<iframe>`, download / open-in-tab.

The engine has no fallback fonts: any glyph outside Cinzel/Gentium prints as tofu, so the template uses text labels rather than symbol glyphs. Iterate on the design with `typst compile --root <dir> --font-path src/print/fonts --ignore-system-fonts` against a generated `data.json` — much faster than the browser loop.

### URL-Based Party Sharing

`src/utils/shareUrl.ts` encodes party data (portraits stripped) into a URL hash (`#share=<base64url>`). Encoding: JSON → deflate-raw compress → base64url. On app mount, `App.tsx` detects the hash and shows `IncomingShareModal` to add or replace the party.

### Key Constraints

- **No external state library** — use the custom `useSyncExternalStore` store in `src/store/useStore.ts`.
- **localStorage only** — portraits are stored as base64 data URLs; be mindful of storage limits when adding new data.
- **No new backend** — do not add server-side code beyond `server/index.js` without discussing it first.
- **Styling**: the player view and the projector (and the map content they share with the DM: image, grid, fog, light, tokens, spell areas) use the hand-written stylesheet in `src/styles/legacy.css` (1st Edition AD&D aesthetic: Cinzel/Gentium, gold/brown); do not add Tailwind classes there. Everything the DM alone sees (`src/dm/`) uses Tailwind v4 + shadcn/ui (`src/components/ui/`, Radix underneath) with Clean and Classic themes in `src/dm/dm.css`, which also maps the legacy CSS variables onto the theme so the shared map content follows it. Cascade layers keep them apart (`src/index.css`): Tailwind only scans `src/dm` and `src/components/ui`, and its reset applies only under `.dm-root`. After any CSS change, prove other screens are untouched: `npm run visual:capture -- before` / `after`, then `npm run visual:compare` (needs `SCENE_LIBRARY`).
- **Player mode is read-only** — mutations must be guarded with `isPlayerMode` checks; the `.player-mode` body class hides edit controls via CSS.
- **UUID generation** — use `src/utils/uuid.ts` (not `crypto.randomUUID()` directly); it has a fallback for plain HTTP (LAN IPs where secure context is unavailable).
