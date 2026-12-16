import { useState } from 'react';
import { Check as CheckIcon, Info, Minus, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { FightingStyle, RechargeOn, TrackedResource } from '../../types/character';
import { profBonus, RESOURCE_PIP_LIMIT } from '../../types/character';
import { DND_CLASSES, getClassDef } from '../../types/classes';
import { uuid } from '../../utils/uuid';
import { NumericInput } from '../../components/NumericInput';
import { Field, Hint, Section, Segmented, SelectInput, TextArea, TextInput, controlClass } from '../kit';
import { inlineNumber, type SheetProps } from './shared';

const FIGHTING_STYLES: { key: FightingStyle; label: string; desc: string }[] = [
  { key: 'archery', label: 'Archery', desc: '+2 to attack rolls with ranged weapons' },
  { key: 'defense', label: 'Defense', desc: '+1 AC while wearing armor' },
  { key: 'dueling', label: 'Dueling', desc: '+2 damage with one melee weapon in one hand' },
  { key: 'great-weapon', label: 'Great Weapon', desc: 'Reroll 1s and 2s on damage dice of two-handed weapons' },
  { key: 'protection', label: 'Protection', desc: 'Reaction: impose disadvantage on an attack near you (shield)' },
  { key: 'two-weapon', label: 'Two-Weapon', desc: 'Add the ability modifier to the offhand attack\'s damage' },
];

const RECHARGE: { value: RechargeOn; label: string; title: string }[] = [
  { value: 'short', label: 'Short', title: 'Recharges on a short rest' },
  { value: 'long', label: 'Long', title: 'Recharges on a long rest' },
  { value: 'manual', label: 'Manual', title: 'Restore by hand' },
];

/** A Field the checks can find by its label (data-field). */
function NamedField({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <div className={className} data-field={label}><Field label={label}>{children}</Field></div>;
}

function Identity({ ch, updateSelected }: SheetProps) {
  const set = <K extends 'subclass' | 'race' | 'background'>(k: K, v: string) => updateSelected((c) => ({ ...c, [k]: v }));
  return (
    <Section title="Identity">
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_4.5rem_5.5rem_minmax(0,1.3fr)] gap-3">
        <NamedField label="Class">
          <SelectInput
            value={ch.class}
            onChange={(e) => {
              const name = e.target.value;
              const def = getClassDef(name);
              // The class sets the hit die, sneak attack and the casting ability
              updateSelected((c) => ({
                ...c,
                class: name,
                ...(def && {
                  hitDice: { ...c.hitDice, type: def.hitDice },
                  sneakAttack: def.sneakAttack,
                  ...(def.spellcastingAbility && { spellcastingAbility: def.spellcastingAbility }),
                }),
              }));
            }}
          >
            <option value="">Select a class</option>
            {DND_CLASSES.map((cls) => <option key={cls.name} value={cls.name}>{cls.name}</option>)}
          </SelectInput>
        </NamedField>
        <NamedField label="Subclass"><TextInput value={ch.subclass} placeholder="Champion" spellCheck={false} onChange={(e) => set('subclass', e.target.value)} /></NamedField>
        <NamedField label="Race"><TextInput value={ch.race} placeholder="Human" spellCheck={false} onChange={(e) => set('race', e.target.value)} /></NamedField>
        <NamedField label="Level">
          <NumericInput
            className={controlClass}
            value={ch.level}
            fallback={1}
            min={1}
            max={20}
            onCommit={(v) => updateSelected((c) => ({ ...c, level: Math.max(1, Math.min(20, v)) }))}
          />
        </NamedField>
        <NamedField label="Proficiency">
          <span className="flex h-8 items-center px-2 text-sm font-semibold tabular-nums" title="Proficiency bonus, from level" data-dm="prof-bonus">+{profBonus(ch.level)}</span>
        </NamedField>
        <NamedField label="Background"><TextInput value={ch.background} placeholder="Sage" spellCheck={false} onChange={(e) => set('background', e.target.value)} /></NamedField>
      </div>
    </Section>
  );
}

function FightingStyles({ ch, updateSelected }: SheetProps) {
  const toggle = (s: FightingStyle) => updateSelected((c) => ({
    ...c,
    fightingStyles: c.fightingStyles.includes(s) ? c.fightingStyles.filter((x) => x !== s) : [...c.fightingStyles, s],
  }));
  return (
    <Section title="Fighting style" action={<Hint>Defense changes AC; the others show on the Combat tab</Hint>} data-dm="fighting-styles">
      <div className="grid grid-cols-3 gap-2">
        {FIGHTING_STYLES.map(({ key, label, desc }) => {
          const active = (ch.fightingStyles ?? []).includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(key)}
              className={cn(
                'flex items-start gap-2 rounded-md border px-2.5 py-2 text-left',
                active ? 'border-primary/50 bg-primary/10' : 'border-border bg-secondary hover:bg-accent',
              )}
              data-dm="fighting-style"
            >
              <span className={cn('mt-0.5 grid size-4 flex-none place-items-center rounded-sm border', active ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}>
                {active && <CheckIcon className="size-3" strokeWidth={3} />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function ResourceRow({ res, update, remove }: { res: TrackedResource; update: (fn: (r: TrackedResource) => TrackedResource) => void; remove: () => void }) {
  const [showDesc, setShowDesc] = useState(false);
  const available = res.max - res.used;
  const spend = () => update((r) => ({ ...r, used: Math.min(r.used + 1, r.max) }));
  const restore = () => update((r) => ({ ...r, used: Math.max(r.used - 1, 0) }));
  const countTone = available === 0 ? 'text-danger' : available === res.max ? 'text-ok' : 'text-foreground';

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-secondary px-2.5 py-2" data-dm="resource" data-recharge={res.recharge}>
      <div className="flex items-center gap-3">
        <TextInput
          className="h-7 max-w-64 min-w-32 flex-1 font-medium"
          value={res.name}
          placeholder="Ability name"
          spellCheck={false}
          aria-label="Resource name"
          onChange={(e) => update((r) => ({ ...r, name: e.target.value }))}
          data-dm="res-name"
        />
        {res.max > RESOURCE_PIP_LIMIT ? (
          <span className="flex items-center gap-1" data-dm="res-num">
            <Button variant="ghost" size="icon-sm" title="Spend one" aria-label="Spend one" disabled={available <= 0} onClick={spend}><Minus /></Button>
            <NumericInput
              className={cn(inlineNumber, 'h-7 w-12 font-semibold', countTone)}
              value={available}
              fallback={0}
              aria-label="Uses left"
              onCommit={(v) => update((r) => ({ ...r, used: r.max - Math.max(0, Math.min(v, r.max)) }))}
              data-dm="res-num-avail"
            />
            <span className="text-sm text-muted-foreground tabular-nums">/ {res.max}</span>
            <Button variant="ghost" size="icon-sm" title="Restore one" aria-label="Restore one" disabled={available >= res.max} onClick={restore}><Plus /></Button>
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="flex flex-wrap gap-1" role="group" aria-label="Uses">
              {Array.from({ length: res.max }, (_, i) => {
                const filled = i < available;
                return (
                  <button
                    key={i}
                    type="button"
                    className={cn('size-4 rounded-full border-2', filled ? 'border-primary bg-primary hover:bg-primary/60' : 'border-border bg-background hover:border-primary/60')}
                    title={filled ? 'Spend one' : 'Restore one'}
                    aria-label={filled ? 'Spend one' : 'Restore one'}
                    onClick={filled ? spend : restore}
                    data-dm="res-pip"
                    data-state={filled ? 'available' : 'used'}
                  />
                );
              })}
            </span>
            <span className="text-sm tabular-nums"><span className={cn('font-semibold', countTone)} data-dm="res-avail">{available}</span><span className="text-muted-foreground"> / {res.max}</span></span>
          </span>
        )}
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground" title="Maximum uses">
          Max
          <NumericInput
            className={cn(controlClass, 'h-7 w-14 text-center')}
            value={res.max}
            fallback={1}
            onCommit={(v) => { const max = Math.max(1, Math.min(999, v)); update((r) => ({ ...r, max, used: Math.min(r.used, max) })); }}
            data-dm="res-max"
          />
        </label>
        <Segmented
          size="sm"
          aria-label="Recharges on"
          value={res.recharge}
          onChange={(recharge) => update((r) => ({ ...r, recharge }))}
          options={RECHARGE}
          data-dm="res-recharge"
        />
        <span className="flex gap-0.5">
          <Button variant={showDesc ? 'secondary' : 'ghost'} size="icon-sm" title={showDesc ? 'Hide description' : 'Description'} aria-label="Description" aria-expanded={showDesc}
            onClick={() => setShowDesc((v) => !v)} data-dm="res-desc-toggle">
            <Info className={cn(res.description && 'text-primary')} />
          </Button>
          <Button variant="ghost" size="icon-sm" className="hover:text-destructive" title="Remove" aria-label="Remove resource" onClick={remove} data-dm="res-remove"><Trash2 /></Button>
        </span>
      </div>
      {showDesc && (
        <TextArea
          value={res.description}
          placeholder="What it does: effect, range, rules…"
          rows={2}
          aria-label="Description"
          onChange={(e) => update((r) => ({ ...r, description: e.target.value }))}
          data-dm="res-desc"
        />
      )}
    </div>
  );
}

function Resources({ ch, updateSelected }: SheetProps) {
  const update = (id: string, fn: (r: TrackedResource) => TrackedResource) =>
    updateSelected((c) => ({ ...c, resources: c.resources.map((r) => (r.id === id ? fn({ ...r }) : r)) }));
  const add = () => updateSelected((c) => ({
    ...c,
    resources: [...c.resources, { id: uuid(), name: '', description: '', max: 1, used: 0, recharge: 'long' as RechargeOn }],
  }));
  return (
    <Section
      title="Resources"
      action={<Button variant="outline" size="sm" onClick={add} data-dm="res-add"><Plus /> Add resource</Button>}
    >
      {ch.resources.length === 0 && <Hint>Track Channel Divinity, Action Surge, Bardic Inspiration and the like. Rests refill them by their recharge.</Hint>}
      <div className="flex flex-col gap-1.5">
        {ch.resources.map((res) => (
          <ResourceRow
            key={res.id}
            res={res}
            update={(fn) => update(res.id, fn)}
            remove={() => updateSelected((c) => ({ ...c, resources: c.resources.filter((r) => r.id !== res.id) }))}
          />
        ))}
      </div>
    </Section>
  );
}

/** The Character tab: identity, fighting style (fighters), resources and notes. */
export function CharacterTab({ ch, updateSelected }: SheetProps) {
  const isFighter = ch.class.toLowerCase().includes('fighter');
  return (
    <div className="flex flex-col gap-5">
      <Identity ch={ch} updateSelected={updateSelected} />
      {isFighter && <FightingStyles ch={ch} updateSelected={updateSelected} />}
      <Resources ch={ch} updateSelected={updateSelected} />
      <Section title="Notes">
        <TextArea
          className="min-h-24"
          value={ch.notes ?? ''}
          placeholder="Anything worth remembering about this adventurer"
          aria-label="Notes"
          onChange={(e) => updateSelected((c) => ({ ...c, notes: e.target.value }))}
          data-dm="sheet-notes"
        />
      </Section>
    </div>
  );
}
