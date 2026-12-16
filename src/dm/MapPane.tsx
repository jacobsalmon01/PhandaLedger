import { Crosshair, Maximize, Minus, MonitorUp, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BattleMap } from '../components/BattleMap';
import { CharacterSheet } from '../components/CharacterSheet';
import { useStore } from '../store/useStore';
import { currentMode, mapCommands, useMapUi } from '../store/useMapUi';
import { MODES, pickMode } from './mapActions';
import { shell, useShell } from './shellState';
import { Kbd } from './Kbd';
import { AddTokenButton } from './map/AddTokenMenu';
import { SpellAreaButton } from './map/SpellAreaMenu';
import { ClearMapDialog, MapMenu } from './map/MapMenu';
import { ModeOptions } from './map/ModeOptions';
import { LoadSceneDialog } from './map/SceneMenu';

function MapToolbar() {
  const ui = useMapUi();
  const mode = currentMode(ui);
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
                'flex h-7 items-center gap-1.5 rounded-[calc(var(--radius)-2px)] px-2 text-sm font-medium disabled:opacity-50',
                mode === m.id ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
              )}
            >
              <m.icon className="size-3.5 max-[1599px]:hidden" /> {m.label} <Kbd>{m.key}</Kbd>
            </button>
          ))}
        </div>

        <AddTokenButton disabled={noMap} />
        <SpellAreaButton disabled={noMap} />

        <div className="flex-1" />

        <MapMenu noMap={noMap} />
      </div>
      <ModeOptions mode={noMap ? 'select' : mode} />
    </>
  );
}

function ModeLine() {
  const ui = useMapUi();
  const m = MODES.find((x) => x.id === currentMode(ui))!;
  if (!ui.mapLoaded) return null;
  return (
    <div className="pointer-events-none absolute right-48 bottom-3 left-3 z-[5] flex items-baseline gap-3 rounded-md bg-background/90 px-2.5 py-1.5 text-xs" data-dm="mode-line">
      <span className="flex-none font-semibold text-primary" data-dm="mode-name">{m.label} mode</span>
      <span className="min-w-0 text-muted-foreground">{m.hint}</span>
      {ui.projectorControlMode && <span className="flex-none font-semibold text-primary">Adjusting the projector view</span>}
    </div>
  );
}

/** While the DM frames the projector: the map moves the projector's view, not the DM's. */
function ProjectorBanner() {
  const { projectorControlMode, mapLoaded } = useMapUi();
  if (!projectorControlMode || !mapLoaded) return null;
  return (
    <div className="absolute top-3 left-1/2 z-[5] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-primary/50 bg-popover py-1 pr-1 pl-3 text-sm shadow-lg" role="status" data-dm="projector-indicator">
      <MonitorUp className="size-4 text-primary" />
      <span>Adjusting the projector view. Pan and zoom to frame what the table sees.</span>
      <Button size="sm" variant="outline" onClick={() => mapCommands.toggleProjectorControl()}>Done</Button>
    </div>
  );
}

function ZoomControls() {
  const { zoom, mapLoaded } = useMapUi();
  if (!mapLoaded) return null;
  return (
    <div className="absolute right-3 bottom-3 z-[5] flex items-center gap-1 rounded-md border border-border bg-card p-1 shadow-md" data-dm="zoom">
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
        <ProjectorBanner />
        <ModeLine />
        <ZoomControls />
      </div>
      {sheetOpen && <SheetOverlay />}
      <LoadSceneDialog />
      <ClearMapDialog />
    </main>
  );
}
