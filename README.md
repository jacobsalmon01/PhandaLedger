# PhandaLedger

A D&D 5e character sheet manager and table companion for a DM and their players. It runs in the browser, saves to localStorage, and can stream live to players over your local network. The look is deliberately 1st Edition AD&D: Cinzel and Gentium type, a gold and brown palette, no CSS framework.

## What it does

- **Character sheets.** Five tabs (Stats, Combat, Spells, Character, Inventory) covering ability scores, saves, skills, HP, death saves, AC, spell slots, spells with concentration tracking, weapons, inventory with stat modifiers, gold, and custom tracked resources.
- **Table tools.** Initiative tracker for PCs and NPCs, dice roller (d4 to d100, advantage, skill checks), short and long rests with hit dice and HP distribution, and a spell compendium.
- **Battle map.** Tokens, fog of war, darkvision, area-of-effect shapes, and distance measurement. Players can also open a 3D "see from my token" view.
- **Live LAN sessions.** The DM runs a small server, and players join from their phones or laptops and see the party update live. Players are read-only.
- **Printable sheets.** DM Tools, then Print Sheets, builds a duplex-ready PDF with one paper sheet per character. It is compiled in the browser with Typst (WASM), so nothing is uploaded. Consumables print as empty boxes to fill in with pencil.
- **Sharing and backup.** Export and import the party as JSON, or share it as a single URL.

## Getting started

Requires Node.js.

```bash
npm install
npm run dev        # dev server with hot reload
```

### Running a live session

```bash
npm run build:serve
```

The server prints a DM URL and a player URL, plus a QR code for players to scan. Opening the app on the host machine, or with the DM link (`?dm=<token>`), gives full edit access. Anyone else who connects gets the read-only player view. The DM token is generated fresh on each start.

### Other commands

```bash
npm run build      # type-check and production build
npm run test       # unit tests (Vitest)
npm run lint       # ESLint
```

## How it's built

React, TypeScript and Vite. State is a small custom store on `useSyncExternalStore`, persisted to localStorage. The only backend is `server/index.js` (Express and WebSocket), used just for LAN sessions. See [CLAUDE.md](CLAUDE.md) for a deeper tour of the architecture.

## License

[MIT](LICENSE)
