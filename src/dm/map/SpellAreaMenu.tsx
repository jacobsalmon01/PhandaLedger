/** Spell area menu: shape, size, colour, place in the middle of the view. */
import { useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { mapCommands, setMapUi, useMapUiField } from '../../store/useMapUi';
import type { MapTemplate } from '../../types/battlemap';
import { Segmented, TextInput } from '../kit';
import { FieldGroup, MapPanel, ShapeIcon, Swatches } from './MapPanel';
import { AOE_COLORS, AOE_DEFAULTS, AOE_SHAPES, AOE_SIZES } from './constants';

function SpellAreaPanel() {
  const [type, setType] = useState<MapTemplate['type']>('circle');
  const [size, setSize] = useState(AOE_DEFAULTS.circle);
  const [sizeInput, setSizeInput] = useState(String(AOE_DEFAULTS.circle));
  const [color, setColor] = useState(AOE_COLORS[0].hex);

  function pickSize(ft: number) { setSize(ft); setSizeInput(String(ft)); }
  function commitSize() {
    const v = parseFloat(sizeInput);
    if (!isNaN(v) && v > 0) pickSize(v); else setSizeInput(String(size));
  }
  const presets = AOE_SIZES[type];

  return (
    <>
      <FieldGroup label="Shape">
        <Segmented
          aria-label="Shape"
          value={type}
          onChange={(t) => { setType(t); pickSize(AOE_DEFAULTS[t]); }}
          options={AOE_SHAPES.map((s) => ({ value: s.value, title: s.title, label: <><ShapeIcon type={s.value} />{s.label}</> }))}
        />
      </FieldGroup>
      <FieldGroup label={type === 'circle' ? 'Radius (ft)' : type === 'cube' ? 'Side (ft)' : 'Length (ft)'}>
        <div className="flex items-center gap-2">
          <Segmented
            size="sm"
            aria-label="Preset sizes"
            className="flex-1"
            value={presets.includes(size) ? String(size) : ''}
            onChange={(v) => pickSize(Number(v))}
            options={presets.map((ft) => ({ value: String(ft), label: ft }))}
          />
          <TextInput
            className="w-16"
            type="number" min={1} step={0.5}
            aria-label="Size (ft)"
            value={sizeInput}
            onChange={(e) => setSizeInput(e.target.value)}
            onBlur={commitSize}
            onKeyDown={(e) => { if (e.key === 'Enter') { commitSize(); e.currentTarget.blur(); } }}
          />
        </div>
      </FieldGroup>
      <FieldGroup label="Colour"><Swatches colors={AOE_COLORS} value={color} onChange={setColor} /></FieldGroup>
      <div className="-mx-3 -mb-3 flex justify-end border-t border-border px-3 py-2.5">
        <Button size="sm" onClick={() => mapCommands.addTemplate({ type, size, color })} data-dm="place-aoe">Place spell area</Button>
      </div>
    </>
  );
}

/** The toolbar's Spell area button and its menu (also opened with A). */
export function SpellAreaButton({ disabled }: { disabled?: boolean }) {
  const [open] = useMapUiField('showAoeMenu');
  return (
    <Popover open={open && !disabled} onOpenChange={(o) => setMapUi(o ? { showAoeMenu: true, showAddMenu: false } : { showAoeMenu: false })}>
      <PopoverTrigger asChild>
        <Button variant={open ? 'secondary' : 'outline'} size="sm" disabled={disabled} data-dm="add-aoe" title="Spell area (A)">
          <Sparkles className="max-[1599px]:hidden" /> Spell area <ChevronDown className="size-3" />
        </Button>
      </PopoverTrigger>
      <MapPanel aria-label="Spell area" data-dm="aoe-menu">
        <SpellAreaPanel />
      </MapPanel>
    </Popover>
  );
}
