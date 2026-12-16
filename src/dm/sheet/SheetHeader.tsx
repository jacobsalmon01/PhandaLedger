import { useRef, useState } from 'react';
import { Crop, ImagePlus, Minus, Star, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PortraitCrop } from '../../types/character';
import { abilityMod, applyModifiers, calcEffectiveAC, profBonus, skillProfMult } from '../../types/character';
import { getConditionDef, getExhaustionLevel, type ConditionEntry } from '../../types/conditions';
import { NumericInput } from '../../components/NumericInput';
import { Chip, Stat } from '../kit';
import { tickCondition } from '../util';
import { ConditionPicker } from './ConditionPicker';
import { PortraitCropDialog } from './PortraitCropDialog';
import { inlineNumber, signed, type SheetProps } from './shared';

const NO_CROP: PortraitCrop = { scale: 1, offsetX: 0, offsetY: 0 };

function Portrait({ ch, updateSelected }: SheetProps) {
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Downscale to 256 px on the long side: portraits live in localStorage
        const max = 256;
        let w = img.width, h = img.height;
        if (w > h) { h = (h / w) * max; w = max; } else { w = (w / h) * max; h = max; }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        updateSelected((c) => ({ ...c, portrait: dataUrl, portraitCrop: NO_CROP }));
        setCropSrc(dataUrl);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  }

  const overlayBtn = 'grid size-6 place-items-center rounded-md bg-background/85 text-foreground hover:bg-accent';
  return (
    <div className="group relative size-24 flex-none">
      <button
        type="button"
        className="relative size-full overflow-hidden rounded-lg border border-border bg-secondary text-muted-foreground hover:border-primary/60 hover:text-foreground"
        onClick={() => fileRef.current?.click()}
        title={ch.portrait ? 'Replace portrait' : 'Upload portrait'}
        aria-label={ch.portrait ? 'Replace portrait' : 'Upload portrait'}
        data-dm="portrait"
      >
        {ch.portrait ? (
          <img
            src={ch.portrait}
            alt=""
            className="absolute inset-0 size-full max-w-none object-cover"
            style={{ transform: `translate(${ch.portraitCrop.offsetX * 100}%, ${ch.portraitCrop.offsetY * 100}%) scale(${ch.portraitCrop.scale})` }}
            data-dm="portrait-img"
          />
        ) : (
          <span className="grid size-full place-items-center" data-dm="portrait-empty"><ImagePlus className="size-5" /></span>
        )}
      </button>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={upload} />
      {ch.portrait && (
        <span className="absolute right-1 bottom-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button type="button" className={overlayBtn} title="Adjust crop & zoom" aria-label="Adjust crop & zoom" onClick={() => setCropSrc(ch.portrait)}>
            <Crop className="size-3.5" />
          </button>
          <button type="button" className={cn(overlayBtn, 'hover:text-destructive')} title="Remove portrait" aria-label="Remove portrait"
            onClick={() => updateSelected((c) => ({ ...c, portrait: '', portraitCrop: NO_CROP }))}>
            <Trash2 className="size-3.5" />
          </button>
        </span>
      )}
      {cropSrc && (
        <PortraitCropDialog
          src={cropSrc}
          initialCrop={ch.portraitCrop}
          onSave={(crop) => { updateSelected((c) => ({ ...c, portraitCrop: crop })); setCropSrc(null); }}
          onCancel={() => setCropSrc(null)}
        />
      )}
    </div>
  );
}

const TIER_TONE = { danger: 'danger', caution: 'default', arcane: 'primary' } as const;

function Conditions({ ch, updateSelected }: SheetProps) {
  const [picking, setPicking] = useState(false);
  const set = (next: ConditionEntry[]) => updateSelected((c) => ({ ...c, conditions: next }));
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-dm="sheet-conditions">
      {ch.conditions.map((entry) => {
        const def = getConditionDef(entry);
        if (!def) return null;
        const label = entry.name.startsWith('Exhaustion ') ? `Exhaustion ${getExhaustionLevel(ch.conditions)}` : def.name;
        return (
          <Chip key={entry.name} tone={TIER_TONE[def.tier]} className="pr-1" data-dm="sheet-cond" data-name={label}>
            <button type="button" className="hover:line-through" title={`${label}: ${def.desc}\nClick to remove`} onClick={() => set(ch.conditions.filter((x) => x.name !== entry.name))} data-dm="cond-label">
              {label}
            </button>
            {entry.rounds !== undefined && (
              <>
                <span className="text-muted-foreground tabular-nums" title="Rounds left"><span data-dm="cond-left">{entry.rounds}</span> rnd</span>
                <button type="button" className="grid size-4 place-items-center rounded-full hover:bg-accent" title="Tick down one round" aria-label={`Tick ${label} down one round`}
                  onClick={() => set(tickCondition(ch.conditions, entry.name))} data-dm="cond-tick">
                  <Minus className="size-3" />
                </button>
              </>
            )}
          </Chip>
        );
      })}
      <button
        type="button"
        className="inline-flex h-5 items-center rounded-full border border-dashed border-border px-2 text-xs text-muted-foreground hover:border-primary/60 hover:text-foreground"
        title="Add or remove conditions"
        onClick={() => setPicking(true)}
        data-dm="sheet-cond-add"
      >
        + Condition
      </button>
      {picking && <ConditionPicker conditions={ch.conditions} onChange={set} onClose={() => setPicking(false)} name={ch.name || undefined} />}
    </div>
  );
}

/** An editable number inside a Stat (speed, darkvision, gold). */
function StatInput({ value, fallback, onCommit, label }: { value: number; fallback: number; onCommit: (v: number) => void; label: string }) {
  return (
    <NumericInput
      className={cn(inlineNumber, 'h-6 w-14 text-lg leading-tight font-semibold')}
      value={value}
      fallback={fallback}
      min={0}
      aria-label={label}
      onCommit={(v) => onCommit(Math.max(0, v))}
    />
  );
}

/** Portrait, name, level · race · class line, conditions, inspiration and the numbers the DM asks for most. */
export function SheetHeader({ ch, updateSelected }: SheetProps) {
  const ac = calcEffectiveAC(ch);
  const percMod = abilityMod(applyModifiers(ch.abilities.wis, ch.inventory, 'abilities.wis')) + skillProfMult(ch, 'perception') * profBonus(ch.level);
  const pp = 10 + percMod;
  const init = applyModifiers(abilityMod(applyModifiers(ch.abilities.dex, ch.inventory, 'abilities.dex')) + ch.initiative, ch.inventory, 'initiative');
  const tagline = [
    ch.level > 0 ? `Level ${ch.level}` : null,
    ch.race || null,
    [ch.class, ch.subclass].filter(Boolean).join(' — ') || null,
  ].filter(Boolean).join(' · ');

  return (
    <header className="flex items-start gap-4" data-dm="sheet-header">
      <Portrait ch={ch} updateSelected={updateSelected} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <input
            type="text"
            className="dm-head h-9 min-w-0 flex-1 rounded-md border border-transparent! bg-transparent px-1.5 -ml-1.5 text-xl font-semibold text-foreground placeholder:text-muted-foreground hover:border-input! focus-visible:border-ring! focus-visible:outline-none"
            value={ch.name}
            placeholder="Adventurer name"
            spellCheck={false}
            autoComplete="off"
            aria-label="Name"
            onChange={(e) => updateSelected((c) => ({ ...c, name: e.target.value }))}
            data-dm="sheet-name"
          />
          <button
            type="button"
            aria-pressed={ch.inspiration}
            className={cn(
              'inline-flex h-7 flex-none items-center gap-1.5 rounded-md border px-2 text-xs font-medium',
              ch.inspiration ? 'border-primary/50 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
            title={ch.inspiration ? 'Inspired — click to remove Inspiration' : 'Grant Inspiration'}
            onClick={() => updateSelected((c) => ({ ...c, inspiration: !c.inspiration }))}
            data-dm="sheet-inspiration"
          >
            <Star className={cn('size-3.5', ch.inspiration && 'fill-primary')} />
            {ch.inspiration ? 'Inspired' : 'Inspiration'}
          </button>
        </div>
        {tagline && <p className="text-sm text-muted-foreground" data-dm="sheet-tagline">{tagline}</p>}
        <Conditions ch={ch} updateSelected={updateSelected} />
        <div className="mt-2 grid grid-cols-7 gap-1.5" data-dm="sheet-stats">
          <Stat label="AC" value={<span data-dm="sheet-ac">{ac}</span>} sub={`${ch.armorType === 'none' ? 'no armor' : ch.armorType}${ch.shield ? ' + shield' : ''}`} title={`AC ${ac} · ${ch.armorType} armor${ch.shield ? ' + shield' : ''}`} />
          <Stat label="Initiative" value={<span className="normal-nums" data-dm="sheet-init">{signed(init)}</span>} title={`Initiative ${signed(init)}`} />
          <Stat label="Speed" value={<StatInput label="Speed" value={ch.speed} fallback={30} onCommit={(v) => updateSelected((c) => ({ ...c, speed: v }))} />} sub="ft" title={`Movement Speed: ${ch.speed} ft`} data-dm="sheet-speed" />
          <Stat label="Passive" value={<span data-dm="sheet-pp">{pp}</span>} sub="Perception" title={`Passive Perception ${pp} (10 ${signed(percMod)})`} />
          <Stat label="Darkvision" value={<StatInput label="Darkvision" value={ch.darkvision || 0} fallback={0} onCommit={(v) => updateSelected((c) => ({ ...c, darkvision: v }))} />} sub="ft" title={`Darkvision: ${ch.darkvision || 0} ft`} data-dm="sheet-dv" />
          <Stat label="Hit dice" value={<span data-dm="sheet-hd">{ch.level}{ch.hitDice.type}</span>} sub={ch.class || 'no class'} title={`Hit Dice: ${ch.level}${ch.hitDice.type} (${ch.class || 'unknown class'})`} />
          <Stat label="Gold" value={<StatInput label="Gold" value={ch.gold.gp} fallback={0} onCommit={(v) => updateSelected((c) => ({ ...c, gold: { ...c.gold, gp: v } }))} />} sub="gp" title="Gold pieces held" data-dm="sheet-gold" />
        </div>
      </div>
    </header>
  );
}

