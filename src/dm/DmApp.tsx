import { useCallback, useEffect, useMemo } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut,
} from '@/components/ui/command';
import { useStore } from '../store/useStore';
import { loadBattleMapExport } from '../store/useBattleMapStore';
import type { PartyExport } from '../utils/importExport';
import { ImportExportControls } from '../components/ImportExportControls';
import { ShareControls } from '../components/ShareControls';
import { SpellCompendium } from '../components/SpellCompendium';
import { PrintSheetsModal } from '../components/PrintSheetsModal';
import { useDmPrefs, isTyping } from './prefs';
import { shell, useShell } from './shellState';
import { baseCommands, keyCommand, type DmCommand } from './commands';
import { registerSelectCharacter, selectCharacterSheet } from './sheetNav';
import { TopBar } from './TopBar';
import { PartyPanel } from './PartyPanel';
import { MapPane } from './MapPane';
import { CombatPanel } from './CombatPanel';
import { Inspector } from './Inspector';
import { Kbd } from './Kbd';
import { spellFromEntry } from './util';
import type { SpellEntry } from '../data/spells';

/** Put the DM theme on <body> so Radix portals (menus, dialogs) get it too. */
function useBodyTheme(theme: string) {
  useEffect(() => {
    const b = document.body;
    b.classList.add('dm-root');
    b.dataset.dmTheme = theme;
    return () => { b.classList.remove('dm-root'); delete b.dataset.dmTheme; };
  }, [theme]);
}

function useCommands(): DmCommand[] {
  const { characters, addCharacter } = useStore();
  return useMemo(() => [
    ...baseCommands({ addCharacter }),
    ...characters.map((c) => ({
      id: `sheet-${c.id}`, label: `Open ${c.name || 'Unnamed'}'s sheet`, group: 'Party', run: () => selectCharacterSheet(c.id),
    })),
  ], [characters, addCharacter]);
}

function ShortcutsDialog({ commands }: { commands: DmCommand[] }) {
  const { dialog } = useShell();
  const withKeys = commands.filter((c) => c.keys);
  return (
    <Dialog open={dialog === 'shortcuts'} onOpenChange={(o) => !o && shell.close()}>
      <DialogContent className="sm:max-w-md" data-dm="shortcuts">
        <DialogHeader>
          <DialogTitle className="dm-head">Shortcuts</DialogTitle>
          <DialogDescription>Single keys work whenever you are not typing in a field.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1.5 text-sm">
          {withKeys.map((c) => (
            <li key={c.id} className="flex justify-between gap-3" data-dm="shortcut">
              <span className="text-muted-foreground">{c.label}</span><Kbd>{c.keys}</Kbd>
            </li>
          ))}
          <li className="flex justify-between gap-3" data-dm="shortcut"><span className="text-muted-foreground">Finish a wall line</span><Kbd>Enter</Kbd></li>
          <li className="flex justify-between gap-3" data-dm="shortcut"><span className="text-muted-foreground">Change HP by 5 on the combat board</span><Kbd>Shift+click ±</Kbd></li>
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function Palette({ commands }: { commands: DmCommand[] }) {
  const { dialog } = useShell();
  const groups = Array.from(new Set(commands.map((c) => c.group)));
  return (
    <CommandDialog open={dialog === 'palette'} onOpenChange={(o) => !o && shell.close()} title="Command palette" description="Every DM action by name">
      <CommandInput placeholder="Type an action…" data-dm="palette-input" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        {groups.map((g) => (
          <CommandGroup key={g} heading={g}>
            {commands.filter((c) => c.group === g && (c.when?.() ?? true)).map((c) => (
              <CommandItem key={c.id} value={`${c.label} ${c.group}`} onSelect={() => { shell.close(); setTimeout(c.run, 0); }}>
                {c.label}
                {c.keys && <CommandShortcut>{c.keys}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}

function PartyDataDialog() {
  const { dialog } = useShell();
  const { characters, selectedId, initiative, replaceParty } = useStore();
  const onImport = useCallback((exported: PartyExport) => {
    replaceParty(exported);
    if (exported.battleMap) loadBattleMapExport(exported.battleMap);
  }, [replaceParty]);
  return (
    <>
      <Dialog open={dialog === 'party-data'} onOpenChange={(o) => !o && shell.close()}>
        <DialogContent data-dm="party-data">
          <DialogHeader>
            <DialogTitle className="dm-head">Party data</DialogTitle>
            <DialogDescription>Save the party (and the battle map) to a JSON file, or load one.</DialogDescription>
          </DialogHeader>
          <div className="dm-legacy-host"><ImportExportControls characters={characters} selectedId={selectedId} initiative={initiative} onImport={onImport} /></div>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === 'share'} onOpenChange={(o) => !o && shell.close()}>
        <DialogContent data-dm="share">
          <DialogHeader>
            <DialogTitle className="dm-head">Share via link</DialogTitle>
            <DialogDescription>A link that carries the whole party or one adventurer (portraits left out).</DialogDescription>
          </DialogHeader>
          <div className="dm-legacy-host ie-controls"><ShareControls /></div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The compendium adds to the selected adventurer, if there is one. */
function Compendium() {
  const { selected, updateSelected } = useStore();
  const onAddSpell = useCallback((entry: SpellEntry, alwaysPrepared: boolean) => {
    updateSelected((c) => ({ ...c, spells: [...c.spells, spellFromEntry(entry, alwaysPrepared)] }));
  }, [updateSelected]);
  return (
    <div className="dm-legacy-host">
      <SpellCompendium
        onClose={() => shell.close()}
        {...(selected && {
          onAddSpell,
          characterName: selected.name || 'spell list',
          existingSpellNames: new Set(selected.spells.map((s) => s.name)),
          defaultClass: selected.class,
        })}
      />
    </div>
  );
}

export function DmApp() {
  const { theme } = useDmPrefs();
  const { characters, selectCharacter } = useStore();
  const { dialog, sheetOpen } = useShell();
  const commands = useCommands();
  useBodyTheme(theme);
  useEffect(() => registerSelectCharacter(selectCharacter), [selectCharacter]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (shell.get().dialog === 'palette') shell.close(); else shell.open('palette');
        return;
      }
      if (shell.get().dialog || isTyping(e.target)) return;
      // A modal (ours, a legacy one, or one of the sheet's) takes the keys; popovers and menus do not.
      // A Radix dialog that closed on this Esc has already called preventDefault (it unmounts before we run).
      if (e.defaultPrevented || document.querySelector('.lr-modal-overlay, [data-slot="dialog-content"], .sc-overlay')) return;
      if (e.key === 'Escape' && shell.get().sheetOpen) { shell.closeSheet(); return; }
      if (shell.get().sheetOpen) return;
      const run = keyCommand(e);
      if (run) { e.preventDefault(); run(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="dm-shell flex h-screen flex-col bg-background text-[13px] text-foreground" data-dm="shell" data-sheet-open={sheetOpen || undefined}>
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <PartyPanel />
        <MapPane />
        <aside className="flex w-[352px] flex-none flex-col border-l border-border bg-card" data-dm="right">
          <div className="flex max-h-[58%] min-h-[180px] flex-col"><CombatPanel /></div>
          <Inspector />
        </aside>
      </div>
      <ShortcutsDialog commands={commands} />
      <Palette commands={commands} />
      <PartyDataDialog />
      {dialog === 'compendium' && <Compendium />}
      {dialog === 'print' && <div className="dm-legacy-host"><PrintSheetsModal characters={characters} onClose={() => shell.close()} /></div>}
    </div>
  );
}
