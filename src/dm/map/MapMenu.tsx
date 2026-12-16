/**
 * The toolbar's Map menu (upload, grid settings, clear map), the grid panel it
 * opens, and the clear-map confirmation.
 */
import { useRef } from 'react';
import { ChevronDown, Grid3x3, ImageUp, Trash2 } from 'lucide-react';
import { Popover, PopoverAnchor } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useBattleMapStore } from '../../store/useBattleMapStore';
import { mapCommands, setMapUi, useMapUi } from '../../store/useMapUi';
import { Check, DmDialog, Field, Stepper } from '../kit';
import { FieldGroup, MapPanel } from './MapPanel';

function GridPanel() {
  const { gridVisible, gridColor, gridCellSize, gridOffsetX, gridOffsetY, updateGridConfig } = useBattleMapStore();
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Check checked={gridVisible} onChange={(v) => updateGridConfig({ gridVisible: v })}>Show grid</Check>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Colour
          <input
            type="color"
            aria-label="Grid colour"
            value={gridColor}
            onChange={(e) => updateGridConfig({ gridColor: e.target.value })}
            className="h-7 w-9 cursor-pointer rounded-md border border-input bg-background p-0.5"
          />
        </label>
      </div>
      <Field label={<span className="flex justify-between"><span>Cell size</span><span className="text-foreground tabular-nums">{gridCellSize} px</span></span>}>
        <input
          type="range" min={10} max={200}
          aria-label="Cell size (px)"
          value={gridCellSize}
          onChange={(e) => updateGridConfig({ gridCellSize: Number(e.target.value) })}
          className="h-6 w-full accent-primary"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <FieldGroup label="Offset X (px)">
          <Stepper label="offset X" value={gridOffsetX} min={-500} max={500} onChange={(v) => updateGridConfig({ gridOffsetX: v })} className="h-8 justify-between rounded-md border border-input px-1" />
        </FieldGroup>
        <FieldGroup label="Offset Y (px)">
          <Stepper label="offset Y" value={gridOffsetY} min={-500} max={500} onChange={(v) => updateGridConfig({ gridOffsetY: v })} className="h-8 justify-between rounded-md border border-input px-1" />
        </FieldGroup>
      </div>
    </>
  );
}

/** Map ▾ — upload, grid settings, clear map (kept away from the everyday buttons). */
export function MapMenu({ noMap }: { noMap: boolean }) {
  const { showGridPanel } = useMapUi();
  const openingGrid = useRef(false);
  return (
    <Popover open={showGridPanel && !noMap} onOpenChange={(o) => setMapUi({ showGridPanel: o })}>
      <DropdownMenu>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" data-dm="map-menu">Map <ChevronDown className="size-3" /></Button>
          </DropdownMenuTrigger>
        </PopoverAnchor>
        <DropdownMenuContent
          align="end" className="w-52"
          // Opening the grid panel: leave focus with the panel rather than the trigger
          onCloseAutoFocus={(e) => { if (openingGrid.current) { e.preventDefault(); openingGrid.current = false; } }}
        >
          <DropdownMenuItem onSelect={() => mapCommands.uploadMap()}><ImageUp /> Upload map image…</DropdownMenuItem>
          <DropdownMenuItem
            disabled={noMap}
            onSelect={() => { openingGrid.current = true; setTimeout(() => setMapUi({ showGridPanel: true, showAddMenu: false, showAoeMenu: false }), 0); }}
          >
            <Grid3x3 /> Grid settings…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={noMap} variant="destructive" onSelect={() => setMapUi({ showClearConfirm: true })}><Trash2 /> Clear map…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MapPanel align="end" aria-label="Grid settings" data-dm="grid-panel" className="w-[280px]">
        <GridPanel />
      </MapPanel>
    </Popover>
  );
}

export function ClearMapDialog() {
  const { showClearConfirm } = useMapUi();
  return (
    <DmDialog
      open={showClearConfirm}
      onOpenChange={(o) => setMapUi({ showClearConfirm: o })}
      title="Clear the map?"
      description="This removes the map image and every token, spell area, light and wall, and the fog. It cannot be undone. Saved scenes are kept."
      className="w-[min(440px,calc(100vw-2rem))]"
      data-dm="clear-confirm"
      footer={(
        <>
          <Button variant="outline" onClick={() => setMapUi({ showClearConfirm: false })}>Cancel</Button>
          <Button variant="destructive" onClick={() => { setMapUi({ showClearConfirm: false }); mapCommands.clearMap(); }} data-dm="clear-map">
            <Trash2 /> Clear map
          </Button>
        </>
      )}
    />
  );
}
