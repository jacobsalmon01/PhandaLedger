import { useRef } from 'react';
import { ChevronDown, Command, Keyboard, MonitorUp, Wrench, Users, Swords, SkipForward } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useStore } from '../store/useStore';
import { nextTurn, useWatchers } from './turns';
import { useCombatUi, combatUi } from '../store/useCombatUi';
import { useMapUi, setMapUi, mapCommands } from '../store/useMapUi';
import { entryDisplayName } from '../components/combatShared';
import { turnUnits, unitOf } from './combatGroups';
import { setDmLayout, setDmTheme, useDmPrefs } from './prefs';
import { shell } from './shellState';
import { Kbd } from './Kbd';

export function TopBar() {
  const { characters, initiative, addCharacter } = useStore();
  const { activeId, round } = useCombatUi();
  const { sceneName, projectorControlMode, showSceneMenu } = useMapUi();
  const { theme } = useDmPrefs();
  const { count, status } = useWatchers();
  const sceneBtn = useRef<HTMLButtonElement>(null);

  const units = turnUnits(initiative);
  const active = unitOf(units, activeId);
  const turnName = active
    ? (active.group ? `${active.group.name} (${active.group.count})` : entryDisplayName(active.entries[0], characters))
    : null;

  function toggleSceneMenu() {
    const r = sceneBtn.current?.getBoundingClientRect();
    if (!showSceneMenu && r) setMapUi({ sceneMenuAnchor: { top: r.bottom + 6, left: Math.max(8, r.left) } });
    setMapUi({ showSceneMenu: !showSceneMenu, showAddMenu: false, showAoeMenu: false, showGridPanel: false });
  }

  return (
    <header className="flex flex-nowrap items-center gap-3 whitespace-nowrap border-b border-border bg-card px-4 py-2" data-dm="topbar">
      <h1 className="dm-head text-[15px] font-bold text-primary">PhandaLedger</h1>

      <button
        ref={sceneBtn}
        className="flex min-w-0 shrink items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1.5 text-sm hover:bg-accent"
        onClick={toggleSceneMenu}
        aria-expanded={showSceneMenu}
        data-dm="scene"
        title="Scenes: load, save, import, export"
      >
        <span className="text-muted-foreground">Scene</span>
        <strong className="max-w-[200px] min-w-0 truncate font-semibold">{sceneName ?? 'Unsaved map'}</strong>
        <ChevronDown className="size-3.5" />
      </button>

      <div className="ml-2 flex shrink-0 items-center gap-2.5 rounded-md bg-secondary px-3 py-1 text-sm" data-dm="turn">
        <Swords className="size-3.5 text-muted-foreground" />
        <span className="font-semibold" data-dm="round">Round {round}</span>
        <span className="text-muted-foreground">Turn:</span>
        <span className="max-w-[180px] truncate font-semibold text-primary" data-dm="turn-name">{turnName ?? 'not started'}</span>
      </div>
      <Button onClick={() => nextTurn(1)} disabled={initiative.length === 0} data-dm="next-turn">
        <SkipForward /> Next turn <Kbd className="border-primary-foreground/40 text-primary-foreground">N</Kbd>
      </Button>
      <Button variant="outline" onClick={() => combatUi.endCombat()} disabled={!activeId} title="End combat (keeps the roster)">
        End combat
      </Button>

      <div className="flex-1" />

      <span className="flex items-center gap-1.5 text-sm text-muted-foreground" data-dm="watchers" title={status === 'unavailable' ? 'No live session server' : 'Players watching the live view'}>
        <span className={cn('size-2 rounded-full', count > 0 ? 'bg-ok' : 'bg-muted-foreground/50')} />
        {count} player{count === 1 ? '' : 's'} connected
      </span>

      <Button
        variant={projectorControlMode ? 'default' : 'outline'}
        size="sm"
        aria-pressed={projectorControlMode}
        onClick={() => mapCommands.toggleProjectorControl()}
        title={projectorControlMode ? 'Stop adjusting the projector view' : 'Adjust the projector view'}
        data-dm="projector"
      >
        <MonitorUp /> Projector
      </Button>

      <div role="group" aria-label="Look" className="flex overflow-hidden rounded-md border border-border">
        {(['clean', 'classic'] as const).map((t) => (
          <button
            key={t}
            aria-pressed={theme === t}
            onClick={() => setDmTheme(t)}
            className={cn('px-2.5 py-1 text-sm capitalize', theme === t ? 'bg-primary text-primary-foreground' : 'hover:bg-accent')}
          >
            {t}
          </button>
        ))}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" data-dm="tools"><Wrench /> Tools <ChevronDown className="size-3" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Party</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => { addCharacter(); shell.openSheet(); }}><Users /> New adventurer</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => shell.open('party-data')}>Import / export party…</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => shell.open('share')}>Share via link…</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => shell.open('print')} disabled={characters.length === 0}>Print sheets…</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => shell.open('compendium')}>Spell compendium…</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDmLayout('legacy')}>Switch to legacy layout</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button variant="outline" size="sm" onClick={() => shell.open('palette')} title="Command palette (Ctrl+K)" data-dm="palette-btn">
        <Command /> <Kbd>Ctrl K</Kbd>
      </Button>
      <Button variant="outline" size="icon-sm" aria-label="Keyboard shortcuts" onClick={() => shell.open('shortcuts')} data-dm="shortcuts-btn">
        <Keyboard />
      </Button>
    </header>
  );
}
