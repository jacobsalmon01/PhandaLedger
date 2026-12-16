import { useRef } from 'react';
import { ChevronDown, Crosshair, Grid3x3, ImageUp, Minus, PersonStanding, Plus, Sparkles, Trash2, Lightbulb, Maximize, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { BattleMap } from '../components/BattleMap';
import { CharacterSheet } from '../components/CharacterSheet';
import { useBattleMapStore } from '../store/useBattleMapStore';
import { useStore } from '../store/useStore';
import { currentMode, mapCommands, setMapUi, useMapUi } from '../store/useMapUi';
import { MODES, openMapMenu, pickMode } from './mapActions';
import { shell, useShell } from './shellState';
import { Kbd } from './Kbd';

function MapToolbar() {
  const ui = useMapUi();
  const { fogEnabled, setFogEnabled } = useBattleMapStore();
  const mode = currentMode(ui);
  const addRef = useRef<HTMLButtonElement>(null);
  const aoeRef = useRef<HTMLButtonElement>(null);
  const noMap = !ui.mapLoaded;

  return (
    <>
    <div role="toolbar" aria-label="Map tools" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2" data-dm="map-toolbar">
      <div role="group" aria-label="Mode" className="flex gap-0.5 rounded-md border border-border bg-background p-0.5">
        {MODES.map((m) => (
          <button
            key={m.id}
            aria-pressed={mode === m.id}
            data-dm-mode={m.id}
            disabled={noMap}
            onClick={() => pickMode(m.id)}
            title={`${m.label} (${m.key})`}
            className={cn(
              'flex items-center gap-1.5 rounded px-2 py-1 text-sm font-semibold disabled:opacity-50',
              mode === m.id ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
            )}
          >
            <m.icon className="size-3.5 max-[1599px]:hidden" /> {m.label} <Kbd>{m.key}</Kbd>
          </button>
        ))}
      </div>

      <Button ref={addRef} variant={ui.showAddMenu ? 'secondary' : 'outline'} size="sm" disabled={noMap} onClick={() => ui.showAddMenu ? setMapUi({ showAddMenu: false }) : openMapMenu('add', addRef.current)} data-dm="add-token" title="Add token (T)">
        <PersonStanding className="max-[1599px]:hidden" /> Add token <ChevronDown className="size-3" />
      </Button>
      <Button ref={aoeRef} variant={ui.showAoeMenu ? 'secondary' : 'outline'} size="sm" disabled={noMap} onClick={() => ui.showAoeMenu ? setMapUi({ showAoeMenu: false }) : openMapMenu('aoe', aoeRef.current)} data-dm="add-aoe" title="Spell area (A)">
        <Sparkles className="max-[1599px]:hidden" /> Spell area <ChevronDown className="size-3" />
      </Button>

      <div className="flex-1" />


      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" data-dm="map-menu">Map <ChevronDown className="size-3" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => mapCommands.uploadMap()}><ImageUp /> Upload map image…</DropdownMenuItem>
          <DropdownMenuItem disabled={noMap} onSelect={() => setTimeout(() => openMapMenu('grid', document.querySelector('[data-dm="map-menu"]')), 0)}><Grid3x3 /> Grid settings…</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={noMap} variant="destructive" onSelect={() => setMapUi({ showClearConfirm: true })}><Trash2 /> Clear map…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {mode !== 'select' && mode !== 'measure' && (
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-1.5" data-dm="mode-options">
        {mode === 'fog' && (
          <div className="flex items-center gap-2 rounded-md border border-border px-2 py-0.5 text-sm" data-dm="fog-options">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={fogEnabled} onChange={(e) => setFogEnabled(e.target.checked)} className="accent-primary" />
              Fog on
            </label>
            <label className="flex items-center gap-1.5 text-muted-foreground">
              Brush
              <input
                type="number" min={1} max={50} value={ui.fogBrushSize}
                aria-label="Fog brush size (cells)"
                onChange={(e) => { const v = parseInt(e.target.value, 10); if (v >= 1 && v <= 50) setMapUi({ fogBrushSize: v }); }}
                className="w-12 rounded border border-input bg-background px-1 py-0.5 text-foreground"
              />
            </label>
            <Button size="sm" variant="ghost" onClick={() => mapCommands.revealAllFog()}>Reveal all</Button>
            <Button size="sm" variant="ghost" onClick={() => mapCommands.coverAllFog()}>Cover all</Button>
          </div>
        )}
        {mode === 'walls' && (
          <div role="group" aria-label="Wall drawing" className="flex items-center gap-1 rounded-md border border-border p-0.5 text-sm" data-dm="wall-options">
            {(['draw', 'line'] as const).map((w) => (
              <button
                key={w}
                aria-pressed={ui.wallSubMode === w}
                onClick={() => setMapUi({ wallSubMode: w })}
                className={cn('rounded px-2 py-0.5', ui.wallSubMode === w ? 'bg-accent font-semibold' : 'hover:bg-accent')}
                title={w === 'draw' ? 'Freehand: drag to trace curved walls' : 'Straight lines: click corners, Enter or double-click to finish'}
              >
                {w === 'draw' ? 'Freehand' : 'Straight lines'}
              </button>
            ))}
          </div>
        )}
        {mode === 'light' && (
          <Button size="sm" variant={ui.showLightPanel ? 'secondary' : 'outline'} onClick={(e) => ui.showLightPanel ? setMapUi({ showLightPanel: false }) : openMapMenu('light', e.currentTarget)} data-dm="light-panel-btn">
            <Lightbulb /> Lighting panel
          </Button>
        )}
      </div>
    )}
    </>
  );
}

function ModeLine() {
  const ui = useMapUi();
  const m = MODES.find((x) => x.id === currentMode(ui))!;
  if (!ui.mapLoaded) return null;
  return (
    <div className="pointer-events-none absolute right-40 bottom-3 left-3 z-[5] flex flex-wrap items-center gap-4 rounded-md bg-background/90 px-2.5 py-1.5 text-xs" data-dm="mode-line">
      <span className="font-semibold text-primary" data-dm="mode-name">{m.label} mode</span>
      <span className="text-muted-foreground">{m.hint}</span>
      {ui.projectorControlMode && <span className="font-semibold text-sky-400">Adjusting the projector view</span>}
    </div>
  );
}

function ZoomControls() {
  const { zoom, mapLoaded } = useMapUi();
  if (!mapLoaded) return null;
  return (
    <div className="absolute right-3 bottom-3 z-[5] flex items-center gap-1 rounded-md border border-border bg-card p-1" data-dm="zoom">
      <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" onClick={() => mapCommands.zoomBy(0.8)}><Minus /></Button>
      <span className="w-11 text-center text-sm tabular-nums" data-dm="zoom-value">{Math.round(zoom * 100)}%</span>
      <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" onClick={() => mapCommands.zoomBy(1.25)}><Plus /></Button>
      <Button variant="ghost" size="sm" onClick={() => mapCommands.fitToView()} title="Fit the map to the view"><Maximize /> Fit</Button>
    </div>
  );
}

function SheetOverlay() {
  const { sheetTab } = useShell();
  const { selected } = useStore();
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-background" data-dm="sheet">
      <div className="flex items-center gap-2 border-b border-border bg-card px-3 py-1.5">
        <Button variant="ghost" size="sm" onClick={() => shell.closeSheet()} data-dm="back-to-map">
          <Crosshair /> Back to map <Kbd>Esc</Kbd>
        </Button>
        <span className="text-sm text-muted-foreground">{selected ? `${selected.name || 'Unnamed'}'s sheet` : ''}</span>
        <div className="flex-1" />
        <Button variant="ghost" size="icon-sm" aria-label="Close sheet" onClick={() => shell.closeSheet()}><X /></Button>
      </div>
      <div className="dm-legacy-host dm-sheet-host min-h-0 flex-1 overflow-hidden">
        <CharacterSheet tab={sheetTab} onTabChange={shell.setSheetTab} />
      </div>
    </div>
  );
}

export function MapPane() {
  const { sheetOpen } = useShell();
  return (
    <main className="relative flex min-w-0 flex-1 flex-col" data-dm="centre">
      <MapToolbar />
      <div className="dm-legacy-host dm-map-host relative min-h-0 flex-1 bg-map" data-dm="map">
        <BattleMap />
        <ModeLine />
        <ZoomControls />
      </div>
      {sheetOpen && <SheetOverlay />}
    </main>
  );
}
