/**
 * The row under the map toolbar with the current mode's options: fog brush,
 * wall drawing, light painting, and the lights panel (map default, radius
 * outlines, placing a torch or lantern).
 */
import { useState } from 'react';
import { ChevronDown, Flame } from 'lucide-react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { useBattleMapStore } from '../../store/useBattleMapStore';
import { mapCommands, setMapUi, useMapUi, type LightBrush, type MapMode } from '../../store/useMapUi';
import type { AmbientLightLevel } from '../../types/battlemap';
import { Check, Field, ListRow, Section, Segmented, SelectInput, TextInput } from '../kit';
import { MapPanel } from './MapPanel';
import { LIGHT_PRESETS } from './constants';

/** Number box for a brush size in cells (1–50). */
function BrushSize({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground" title="Brush size in squares">
      Brush
      <TextInput
        className="h-7 w-14"
        type="number" min={1} max={50}
        aria-label={label}
        value={value}
        onChange={(e) => { const v = parseInt(e.target.value, 10); if (v >= 1 && v <= 50) onChange(v); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </label>
  );
}

const Divider = () => <span className="h-5 w-px bg-border" aria-hidden />;

function FogOptions() {
  const { fogEnabled, setFogEnabled } = useBattleMapStore();
  const { fogBrushSize } = useMapUi();
  return (
    <div className="flex flex-wrap items-center gap-3" data-dm="fog-options">
      <Check checked={fogEnabled} onChange={setFogEnabled} title="Players see only what you reveal">Fog on</Check>
      <Divider />
      <BrushSize value={fogBrushSize} onChange={(v) => setMapUi({ fogBrushSize: v })} label="Fog brush size (cells)" />
      <Divider />
      <span className="flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => mapCommands.revealAllFog()}>Reveal all</Button>
        <Button size="sm" variant="ghost" onClick={() => mapCommands.coverAllFog()}>Cover all</Button>
      </span>
    </div>
  );
}

function WallOptions() {
  const { wallSubMode } = useMapUi();
  return (
    <div className="flex items-center gap-3" data-dm="wall-options">
      <Segmented
        size="sm"
        aria-label="Wall drawing"
        value={wallSubMode}
        onChange={(v) => setMapUi({ wallSubMode: v })}
        options={[
          { value: 'draw', label: 'Freehand', title: 'Freehand: drag to trace curved walls' },
          { value: 'line', label: 'Straight lines', title: 'Straight lines: click corners, Enter or double-click to finish' },
        ]}
      />
    </div>
  );
}

type Brush = LightBrush | 'mask';
const BRUSHES: Array<{ value: Brush; label: string; title: string }> = [
  { value: 'bright', label: 'Bright', title: 'Paint full light' },
  { value: 'dim', label: 'Dim', title: 'Paint half light' },
  { value: 'dark', label: 'Dark', title: 'Paint darkness' },
  { value: 'erase', label: 'Erase', title: 'Back to the map default' },
  { value: 'mask', label: 'Wall mask', title: 'Paint walls that block light sources. Shift+click to remove.' },
];

function LightsPanel() {
  const { tokens, ambientLightDefault, setAmbientLightDefault, lightBordersDm, lightBordersPlayer, lightFlicker, setLightBorders } = useBattleMapStore();
  const [label, setLabel] = useState('Torch');
  const [bright, setBright] = useState(20);
  const [dim, setDim] = useState(20);
  const [attachTo, setAttachTo] = useState('');
  return (
    <>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
        <Section title="Map default">
          <Segmented<AmbientLightLevel>
            aria-label="Map default light"
            value={ambientLightDefault}
            onChange={setAmbientLightDefault}
            options={[{ value: 'bright', label: 'Bright' }, { value: 'dim', label: 'Dim' }, { value: 'dark', label: 'Dark' }]}
          />
        </Section>
        <Section title="Radius outlines" className="border-t border-border pt-3">
          <Check checked={lightBordersDm} onChange={(v) => setLightBorders({ lightBordersDm: v })} title="Dashed bright / dim circles on your view">DM view</Check>
          <Check checked={lightBordersPlayer} onChange={(v) => setLightBorders({ lightBordersPlayer: v })} title="Dashed bright / dim circles on player devices and the projector">Players &amp; projector</Check>
          <Check checked={lightFlicker} onChange={(v) => setLightBorders({ lightFlicker: v })} title="Animate the torch markers' flames (the light itself stays still)">Animated flames</Check>
        </Section>
        <Section title="Place a light" className="border-t border-border pt-3" data-dm="light-place">
          <div className="grid grid-cols-2 gap-1">
            {LIGHT_PRESETS.map((p) => (
              <ListRow
                key={p.label}
                active={label === p.label && bright === p.bright && dim === p.dim}
                onClick={() => { setLabel(p.label); setBright(p.bright); setDim(p.dim); }}
                data-dm="light-preset"
              >
                <Flame className="size-3.5 flex-none text-primary" />
                <span className="flex-1">{p.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{p.bright}/{p.dim}</span>
              </ListRow>
            ))}
          </div>
          <Field label="Label"><TextInput value={label} maxLength={12} placeholder="Label…" aria-label="Light label" onChange={(e) => setLabel(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Bright (ft)"><TextInput type="number" min={0} max={120} step={5} value={bright} aria-label="Bright radius (ft)" onChange={(e) => setBright(parseInt(e.target.value, 10) || 0)} /></Field>
            <Field label="Dim beyond (ft)"><TextInput type="number" min={0} max={120} step={5} value={dim} aria-label="Dim radius (ft)" onChange={(e) => setDim(parseInt(e.target.value, 10) || 0)} /></Field>
          </div>
          {tokens.length > 0 && (
            <Field label="Carried by">
              <SelectInput value={attachTo} aria-label="Attach to token" onChange={(e) => setAttachTo(e.target.value)}>
                <option value="">Nobody (stays put)</option>
                {tokens.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </SelectInput>
            </Field>
          )}
        </Section>
      </div>
      <div className="flex flex-none justify-end border-t border-border px-3 py-2.5">
        <Button size="sm" onClick={() => mapCommands.addLightSource({ label: label || 'Light', brightRadius: bright, dimRadius: dim, attachedTokenId: attachTo || undefined })} data-dm="place-light">
          <Flame /> Place light
        </Button>
      </div>
    </>
  );
}

function LightOptions() {
  const { lightingEnabled, setLightingEnabled } = useBattleMapStore();
  const { lightBrushType, lightMaskMode, lightBrushSize, showLightPanel } = useMapUi();
  const brush: Brush = lightMaskMode ? 'mask' : lightBrushType;
  return (
    <div className="flex flex-wrap items-center gap-3" data-dm="light-options">
      <Check checked={lightingEnabled} onChange={setLightingEnabled} title="Light and darkness on every view">Lighting on</Check>
      <Divider />
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        Paint
        <Segmented<Brush>
          size="sm"
          aria-label="Light brush"
          value={brush}
          onChange={(v) => setMapUi(v === 'mask' ? { lightMaskMode: true } : { lightBrushType: v, lightMaskMode: false })}
          options={BRUSHES}
        />
      </span>
      <BrushSize value={lightBrushSize} onChange={(v) => setMapUi({ lightBrushSize: v })} label="Light brush size (cells)" />
      <Divider />
      <Popover open={showLightPanel} onOpenChange={(o) => setMapUi({ showLightPanel: o })}>
        <PopoverTrigger asChild>
          <Button size="sm" variant={showLightPanel ? 'secondary' : 'outline'} data-dm="light-panel-btn" title="Map default light, radius outlines, place a torch or lantern">
            <Flame /> Lights <ChevronDown className="size-3" />
          </Button>
        </PopoverTrigger>
        <MapPanel aria-label="Lights" data-dm="light-panel" className="w-[300px] gap-0 overflow-hidden p-0">
          <LightsPanel />
        </MapPanel>
      </Popover>
    </div>
  );
}

/** Options for the current map mode (none for Select and Measure). */
export function ModeOptions({ mode }: { mode: MapMode }) {
  if (mode === 'select' || mode === 'measure') return null;
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-1.5 text-sm" data-dm="mode-options">
      {mode === 'fog' && <FogOptions />}
      {mode === 'walls' && <WallOptions />}
      {mode === 'light' && <LightOptions />}
    </div>
  );
}
