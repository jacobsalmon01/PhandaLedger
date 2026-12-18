import { useMemo, useState, type ReactNode } from 'react';
import {
  BookOpen, ChevronRight, Circle, CircleCheck, CircleDot, Minus, Package, PackageX, Pencil, Play, Plus, Sparkles, Trash2, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Character, PreparedSpell, SpellcastingAbility } from '../../types/character';
import { abilityMod, cantripScaledDice, formatSpellComponents, profBonus, spellAttackBonus, spellSaveDC } from '../../types/character';
import { uuid } from '../../utils/uuid';
import { SPELLS, spellListClass, type SpellEntry } from '../../data/spells';
import { Card, Check, Chip, Field, Hint, Meter, Section, Segmented, SelectInput, Stat, Stepper, TextInput } from '../kit';
import { shell } from '../shellState';
import { IconAction, Meta, SpellText } from './rowControls';
import { signed } from './format';

interface Props {
  ch: Character;
  updateSelected: (updater: (ch: Character) => Character) => void;
}

type SpellDraft = Omit<PreparedSpell, 'id'>;

const ORDINALS = ['Cantrip', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
const levelName = (l: number) => (l === 0 ? 'Cantrips' : `${ORDINALS[l]} level`);
const CASTING_TIMES = ['1 action', 'Bonus action', 'Reaction', '1 minute', '10 minutes', '1 hour'];
const DURATIONS = [
  'Instantaneous', '1 round', '1 minute', '10 minutes', '1 hour', '8 hours', '24 hours', 'Until dispelled',
  'Concentration, up to 1 round', 'Concentration, up to 1 minute', 'Concentration, up to 10 minutes', 'Concentration, up to 1 hour',
];
const ABILITIES: Array<{ value: SpellcastingAbility; label: string }> = [
  { value: 'int', label: 'INT' }, { value: 'wis', label: 'WIS' }, { value: 'cha', label: 'CHA' },
];

function blankSpell(): SpellDraft {
  return {
    name: '', level: 1, concentration: false, duration: '', durationRounds: 0, castingTime: '1 action',
    range: '', ritual: false, components: { v: false, s: false, m: false, materials: '' }, higherLevels: '',
    notes: '', description: '', prepared: true, alwaysPrepared: false, fromItem: false, itemChargesEmpty: false, active: false, roundsRemaining: 0,
  };
}

function hasSlot(ch: Character, level: number): boolean {
  if (level === 0) return true;
  const slot = ch.spellSlots[level - 1] ?? { max: 0, used: 0 };
  return slot.used < slot.max;
}

/** Toggle prepared; unpreparing also ends the spell. */
function togglePrepared(c: Character, id: string): Character {
  return {
    ...c,
    spells: c.spells.map((s) =>
      s.id === id ? { ...s, prepared: !s.prepared, active: s.prepared ? false : s.active, roundsRemaining: s.prepared ? 0 : s.roundsRemaining } : s,
    ),
  };
}

/** Prepared-spell limit, for the classes that prepare each day. */
function preparation(ch: Character) {
  const cls = ch.class.toLowerCase();
  const mod = (k: 'int' | 'wis' | 'cha') => abilityMod(ch.abilities[k]);
  let max: number, formula: string;
  if (cls.includes('wizard')) { max = Math.max(1, mod('int') + ch.level); formula = `INT ${signed(mod('int'))} + level ${ch.level}`; }
  else if (cls.includes('cleric')) { max = Math.max(1, mod('wis') + ch.level); formula = `WIS ${signed(mod('wis'))} + level ${ch.level}`; }
  else if (cls.includes('paladin')) { const half = Math.floor(ch.level / 2); max = Math.max(1, mod('cha') + half); formula = `CHA ${signed(mod('cha'))} + half level ${half}`; }
  else return null;
  const prepared = ch.spells.filter((s) => s.level > 0 && s.prepared && !s.alwaysPrepared && !s.fromItem).length;
  return { prepared, max, formula };
}

// ── Form ─────────────────────────────────────────────────────────────────────

function SpellForm({ form, patch, onSave, onCancel, isNew }: {
  form: SpellDraft;
  patch: <K extends keyof SpellDraft>(k: K, v: SpellDraft[K]) => void;
  onSave: () => void;
  onCancel: () => void;
  isNew?: boolean;
}) {
  const comp = form.components ?? { v: false, s: false, m: false, materials: '' };
  return (
    <Card className="flex flex-col gap-3 bg-secondary p-3" data-dm={isNew ? 'spell-form-new' : 'spell-form'}>
      <div className="grid grid-cols-[minmax(10rem,2fr)_6.5rem_minmax(7rem,1fr)_minmax(9rem,1.4fr)_4.5rem] items-end gap-2">
        <Field label="Name">
          <TextInput name="name" value={form.name} placeholder="Fireball…" autoFocus
            onChange={(e) => patch('name', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave()} />
        </Field>
        <Field label="Level">
          <SelectInput name="level" value={form.level} onChange={(e) => patch('level', parseInt(e.target.value, 10))}>
            {ORDINALS.map((label, i) => <option key={i} value={i}>{label}</option>)}
          </SelectInput>
        </Field>
        <Field label="Casting time">
          <TextInput name="castingTime" list="dm-spell-casting-times" value={form.castingTime} placeholder="1 action" onChange={(e) => patch('castingTime', e.target.value)} />
          <datalist id="dm-spell-casting-times">{CASTING_TIMES.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Duration">
          <TextInput name="duration" list="dm-spell-durations" value={form.duration} placeholder="1 minute" onChange={(e) => patch('duration', e.target.value)} />
          <datalist id="dm-spell-durations">{DURATIONS.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <Field label="Rounds">
          <TextInput name="durationRounds" type="number" min={0} value={form.durationRounds} placeholder="0" title="Round counter when cast (0 = none)"
            onChange={(e) => patch('durationRounds', Math.max(0, parseInt(e.target.value, 10) || 0))} />
        </Field>
      </div>
      <div className="grid grid-cols-[minmax(7rem,1fr)_auto_minmax(10rem,2fr)] items-end gap-2">
        <Field label="Range">
          <TextInput name="range" value={form.range ?? ''} placeholder="60 feet" onChange={(e) => patch('range', e.target.value)} />
        </Field>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Components</span>
          <div className="flex h-8 items-center gap-3">
            {(['v', 's', 'm'] as const).map((k) => (
              <Check key={k} checked={comp[k]} onChange={(v) => patch('components', { ...comp, [k]: v })}>{k.toUpperCase()}</Check>
            ))}
          </div>
        </div>
        <Field label="Material">
          <TextInput name="materials" value={comp.materials} placeholder="a pinch of sulfur and bat guano…" disabled={!comp.m}
            onChange={(e) => patch('components', { ...comp, materials: e.target.value })} />
        </Field>
      </div>
      <Field label="Notes">
        <TextInput name="notes" value={form.notes} placeholder="DC 15 WIS save · 8d6 fire · 20 ft radius…" onChange={(e) => patch('notes', e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Check checked={form.concentration} onChange={(v) => patch('concentration', v)}>Concentration</Check>
        <Check checked={!!form.ritual} onChange={(v) => patch('ritual', v)}>Ritual</Check>
        <Check checked={form.alwaysPrepared} onChange={(v) => patch('alwaysPrepared', v)} title="Granted by class or subclass; does not count against the preparation limit">Always prepared</Check>
        <Check checked={form.fromItem} onChange={(v) => patch('fromItem', v)} title="Cast from a magic item: uses no slot, does not count against the preparation limit">From item</Check>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
          <Button type="button" size="sm" onClick={onSave} disabled={!form.name.trim()} data-dm="spell-save">Save</Button>
        </div>
      </div>
    </Card>
  );
}

// ── Spell book: the class list, to learn and prepare from ──────────────────

type BookStatus = 'prepared' | 'learned' | 'available';
interface BookEntry { spell: SpellEntry; status: BookStatus; charSpellId?: string }

const STATUS: Record<BookStatus, { icon: ReactNode; title: string; label: string }> = {
  prepared: { icon: <CircleCheck />, title: 'Unprepare this spell', label: 'Prepared' },
  learned: { icon: <CircleDot />, title: 'Prepare this spell', label: 'Learned' },
  available: { icon: <Circle />, title: 'Add to spell list (learned, not prepared)', label: 'Available' },
};

function SpellBook({ ch, updateSelected }: Props) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<number>>(() => new Set());

  const cls = useMemo(() => spellListClass(ch.class, ch.subclass), [ch.class, ch.subclass]);
  const classSpells = useMemo(() => (cls ? SPELLS.filter((s) => s.classes.includes(cls)) : []), [cls]);
  const byName = useMemo(() => new Map(ch.spells.map((s) => [s.name.toLowerCase(), s])), [ch.spells]);

  const grouped = useMemo(() => {
    const q = search.toLowerCase();
    const groups = new Map<number, BookEntry[]>();
    for (const spell of classSpells) {
      if (q && !spell._nameLower.includes(q)) continue;
      const own = byName.get(spell._nameLower);
      const status: BookStatus = own ? (own.prepared || own.alwaysPrepared ? 'prepared' : 'learned') : 'available';
      const g = groups.get(spell.level) ?? [];
      g.push({ spell, status, charSpellId: own?.id });
      groups.set(spell.level, g);
    }
    const order: Record<BookStatus, number> = { prepared: 0, learned: 1, available: 2 };
    for (const entries of groups.values()) entries.sort((a, b) => order[a.status] - order[b.status] || a.spell.name.localeCompare(b.spell.name));
    return [...groups.entries()].sort(([a], [b]) => a - b);
  }, [classSpells, byName, search]);

  if (classSpells.length === 0) return null;
  const searching = search.length > 0;

  function learn(entry: SpellEntry) {
    const spell: PreparedSpell = {
      id: uuid(), name: entry.name, level: entry.level, concentration: entry.concentration, duration: entry.duration,
      durationRounds: 0, castingTime: entry.castingTime, range: entry.range, ritual: entry.ritual, components: { ...entry.components },
      higherLevels: entry.higherLevels, notes: '', description: entry.description, prepared: false, alwaysPrepared: false,
      fromItem: false, itemChargesEmpty: false, active: false, roundsRemaining: 0,
    };
    updateSelected((c) => ({ ...c, spells: [...c.spells, spell] }));
  }

  return (
    <Section
      title={<>Spell book <span className="normal-case tracking-normal">· {cls.charAt(0).toUpperCase() + cls.slice(1)} list</span></>}
      data-dm="spellbook"
      action={
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {(['prepared', 'learned', 'available'] as const).map((s) => (
            <span key={s} className="inline-flex items-center gap-1 [&_svg]:size-3.5">{STATUS[s].icon}{STATUS[s].label}</span>
          ))}
        </div>
      }
    >
      <TextInput type="search" placeholder="Search the class list…" value={search} onChange={(e) => setSearch(e.target.value)} data-dm="book-search" aria-label="Search the spell book" />
      <div className="flex flex-col rounded-md border border-border">
        {grouped.map(([level, entries]) => {
          const isOpen = searching || open.has(level);
          const prep = entries.filter((e) => e.status === 'prepared').length;
          const learned = entries.filter((e) => e.status === 'learned').length;
          return (
            <div key={level} className="border-b border-border last:border-b-0" data-dm="book-level">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent"
                aria-expanded={isOpen}
                onClick={() => setOpen((p) => { const n = new Set(p); if (n.has(level)) n.delete(level); else n.add(level); return n; })}
              >
                <ChevronRight className={cn('size-3.5 text-muted-foreground transition-transform', isOpen && 'rotate-90')} />
                <span className="font-medium">{levelName(level)}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{entries.length}</span>
                <span className="flex-1" />
                {prep > 0 && <Chip tone="primary" title="Prepared">{prep} prepared</Chip>}
                {learned > 0 && <Chip title="Learned, not prepared">{learned} learned</Chip>}
              </button>
              {isOpen && entries.map(({ spell, status, charSpellId }) => (
                <div key={spell.slug} className="border-t border-border/60 px-3 py-1" data-dm="book-row" data-name={spell.name} data-status={status}>
                  <div className="flex items-center gap-2">
                    <IconAction
                      label={STATUS[status].title}
                      data-dm="book-status"
                      className={cn('[&_svg]:size-4', status === 'available' ? 'text-muted-foreground' : 'text-primary hover:text-primary')}
                      onClick={() => (status === 'available' ? learn(spell) : charSpellId && updateSelected((c) => togglePrepared(c, charSpellId)))}
                    >
                      {STATUS[status].icon}
                    </IconAction>
                    <button type="button" className={cn('min-w-0 truncate text-left hover:underline', status === 'available' && 'text-muted-foreground')}
                      aria-expanded={expanded === spell.slug} onClick={() => setExpanded(expanded === spell.slug ? null : spell.slug)} data-dm="book-name">
                      {spell.name}
                    </button>
                    {spell.concentration && <Chip title="Concentration">Conc.</Chip>}
                    {spell.ritual && <Chip title="Can be cast as a ritual">Ritual</Chip>}
                    <span className="flex-1" />
                    <span className="max-w-[40%] truncate text-xs text-muted-foreground" title={spell.castingTime}>{spell.castingTime}</span>
                    {charSpellId
                      ? <IconAction label="Remove from spell list" className="hover:text-destructive" onClick={() => updateSelected((c) => ({ ...c, spells: c.spells.filter((s) => s.id !== charSpellId) }))}><X /></IconAction>
                      : <span className="w-7" />}
                  </div>
                  {expanded === spell.slug && spell.description && (
                    <div className="mb-2 ml-9 mt-1 rounded-md bg-secondary p-3"><SpellText html={spell.description} /></div>
                  )}
                </div>
              ))}
            </div>
          );
        })}
        {grouped.length === 0 && <Hint className="px-3 py-2">No spells match.</Hint>}
      </div>
    </Section>
  );
}

// ── Section ──────────────────────────────────────────────────────────────────

/** Spells tab: casting stats, the prepared list by level (with its slots), and the class spell book. */
export function SpellsSection({ ch, updateSelected }: Props) {
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<SpellDraft>(blankSpell());
  const [openId, setOpenId] = useState<string | null>(null);

  const patch = <K extends keyof SpellDraft>(k: K, v: SpellDraft[K]) => setForm((p) => ({ ...p, [k]: v }));
  const openAdd = () => { setForm(blankSpell()); setEditId('new'); };
  const openEdit = (s: PreparedSpell) => { setForm({ ...blankSpell(), ...s }); setEditId(s.id); };
  const cancel = () => setEditId(null);
  const mapSpells = (fn: (s: PreparedSpell) => PreparedSpell) => updateSelected((c) => ({ ...c, spells: c.spells.map(fn) }));

  function saveNew() {
    if (!form.name.trim()) return;
    updateSelected((c) => ({ ...c, spells: [...c.spells, { ...form, id: uuid() }] }));
    setEditId(null);
  }
  function saveEdit(id: string) {
    if (!form.name.trim()) return;
    mapSpells((s) => (s.id === id ? { ...form, id } : s));
    setEditId(null);
  }
  function remove(id: string) {
    if (editId === id) setEditId(null);
    updateSelected((c) => ({ ...c, spells: c.spells.filter((s) => s.id !== id) }));
  }
  const prepareAll = () => mapSpells((s) => ({ ...s, prepared: true }));
  const unprepareAll = () => mapSpells((s) => (s.alwaysPrepared || s.fromItem ? s : { ...s, prepared: false, active: false, roundsRemaining: 0 }));

  function cast(spell: PreparedSpell) {
    if (spell.itemChargesEmpty) return;
    if (!spell.prepared && !spell.fromItem && spell.level > 0) return;
    updateSelected((c) => {
      const slots = Array.from({ length: 9 }, (_, i) => ({ ...(c.spellSlots[i] ?? { max: 0, used: 0 }) }));
      // Only casting a concentration spell ends the one being concentrated on
      const spells = c.spells.map((s) => {
        if (s.id === spell.id) return { ...s, active: true, roundsRemaining: s.durationRounds };
        if (spell.concentration && s.concentration && s.active) return { ...s, active: false, roundsRemaining: 0 };
        return s;
      });
      // Levelled spells use a slot; item spells do not
      if (spell.level > 0 && !spell.fromItem) {
        const i = spell.level - 1;
        if (slots[i].used < slots[i].max) slots[i].used += 1;
      }
      return { ...c, spells, spellSlots: slots };
    });
  }
  const endSpell = (id: string) => mapSpells((s) => (s.id === id ? { ...s, active: false, roundsRemaining: 0 } : s));
  const tickRound = (id: string) => mapSpells((s) => (s.id === id ? { ...s, roundsRemaining: Math.max(0, s.roundsRemaining - 1) } : s));
  const toggleCharges = (id: string) => mapSpells((s) =>
    s.id === id ? { ...s, itemChargesEmpty: !s.itemChargesEmpty, active: !s.itemChargesEmpty ? false : s.active, roundsRemaining: !s.itemChargesEmpty ? 0 : s.roundsRemaining } : s);
  function setSlotsLeft(level: number, left: number) {
    updateSelected((c) => {
      const slots = Array.from({ length: 9 }, (_, i) => ({ ...(c.spellSlots[i] ?? { max: 0, used: 0 }) }));
      const s = slots[level - 1];
      s.used = Math.max(0, Math.min(s.max, s.max - left));
      return { ...c, spellSlots: slots };
    });
  }

  // Prepared list: cantrips, always-prepared, item and prepared spells, by level; active ones first
  const grouped = new Map<number, PreparedSpell[]>();
  for (const s of ch.spells) {
    if (!(s.level === 0 || s.alwaysPrepared || s.fromItem || s.prepared)) continue;
    grouped.set(s.level, [...(grouped.get(s.level) ?? []), s]);
  }
  for (const [lvl, arr] of grouped) grouped.set(lvl, arr.sort((a, b) => (a.active !== b.active ? (a.active ? -1 : 1) : a.name.localeCompare(b.name))));
  const levels = [...grouped.keys()].sort((a, b) => a - b);

  const ability = ch.spellcastingAbility ?? 'int';
  const mod = abilityMod(ch.abilities[ability]);
  const prep = preparation(ch);

  return (
    <div className="mb-6 flex flex-col gap-6 font-dmui text-sm text-foreground" data-dm="sheet-spells">
      <Section
        title="Spellcasting"
        action={editId !== 'new' && (
          <div className="flex items-center gap-1.5">
            {ch.spells.length > 0 && (
              <>
                <Button type="button" variant="ghost" size="sm" onClick={unprepareAll} title="Unprepare every spell except always-prepared and item spells" data-dm="unprepare-all">Unprepare all</Button>
                <Button type="button" variant="ghost" size="sm" onClick={prepareAll} title="Prepare every spell on the list" data-dm="prepare-all">Prepare all</Button>
              </>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => shell.open('compendium')} title="Find a spell in the compendium and add it" data-dm="open-compendium"><BookOpen /> Compendium</Button>
            <Button type="button" variant="outline" size="sm" onClick={openAdd} data-dm="add-custom-spell"><Plus /> Custom spell</Button>
          </div>
        )}
      >
        <div className="flex flex-wrap items-stretch gap-3">
          <div className="flex flex-col justify-center gap-1.5 rounded-md border border-border bg-secondary px-3 py-2">
            <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">Casting ability</span>
            <Segmented size="sm" value={ability} onChange={(v) => updateSelected((c) => ({ ...c, spellcastingAbility: v }))} options={ABILITIES} aria-label="Casting ability" data-dm="casting-ability" />
            <span className="text-xs text-muted-foreground tabular-nums">{ch.abilities[ability]} ({signed(mod)}) · prof {signed(profBonus(ch.level))}</span>
          </div>
          <Stat label="Spell attack" value={<span data-dm="spell-attack">{signed(spellAttackBonus(ch))}</span>} className="min-w-24 justify-center" />
          <Stat label="Save DC" value={<span data-dm="spell-dc">{spellSaveDC(ch)}</span>} className="min-w-24 justify-center" />
          {prep && (
            <Stat
              label="Prepared"
              data-dm="prepared"
              title={prep.prepared > prep.max ? 'More spells prepared than the limit' : 'Prepared today (not counting always-prepared and item spells)'}
              className={cn('min-w-24 justify-center', prep.prepared > prep.max && 'border-destructive/50')}
              value={
                <span className={cn(prep.prepared > prep.max ? 'text-destructive' : prep.prepared === prep.max && 'text-ok')}>
                  <span data-dm="prep-count">{prep.prepared}</span><span className="px-0.5 text-muted-foreground">/</span><span data-dm="prep-max">{prep.max}</span>
                </span>
              }
              sub={prep.formula}
            />
          )}
        </div>
      </Section>

      {editId === 'new' && <SpellForm form={form} patch={patch} onSave={saveNew} onCancel={cancel} isNew />}

      <Section title="Prepared spells" data-dm="spell-list">
        {levels.length === 0 && editId !== 'new' && <Hint>No spells prepared. Learn and prepare them from the spell book below, or add one from the compendium.</Hint>}
        {levels.map((level) => {
          const slot = level > 0 ? (ch.spellSlots[level - 1] ?? { max: 0, used: 0 }) : null;
          const left = slot ? slot.max - slot.used : 0;
          return (
            <div key={level} className="flex flex-col rounded-md border border-border" data-dm="spell-level" data-level={level}>
              <div className="flex items-center gap-3 border-b border-border bg-secondary px-3 py-1.5">
                <span className="dm-head font-semibold" data-dm="level-label">{levelName(level)}</span>
                <span className="flex-1" />
                {slot && slot.max > 0 && (
                  <div className="flex items-center gap-2" data-dm="level-slots" title="Spell slots left at this level">
                    <Meter value={left} max={slot.max} className="w-24" tone={left === 0 ? 'bg-muted-foreground' : 'bg-primary'} />
                    <Stepper value={left} min={0} max={slot.max} label={`${ORDINALS[level]}-level slots left`} onChange={(v) => setSlotsLeft(level, v)} className={cn(left === 0 && '[&>span]:text-destructive')} />
                    <span className="text-xs text-muted-foreground tabular-nums">of {slot.max} slots left</span>
                  </div>
                )}
                {slot && slot.max === 0 && <span className="text-xs text-muted-foreground">No slots</span>}
              </div>
              {grouped.get(level)!.map((spell) => {
                if (editId === spell.id) {
                  return <div key={spell.id} className="border-b border-border p-2 last:border-b-0" data-dm="spell" data-name={spell.name}><SpellForm form={form} patch={patch} onSave={() => saveEdit(spell.id)} onCancel={cancel} /></div>;
                }
                const isPrepared = spell.level === 0 || spell.alwaysPrepared || spell.fromItem || spell.prepared;
                const canCast = isPrepared && !spell.itemChargesEmpty && (spell.fromItem || hasSlot(ch, level));
                const expired = spell.active && spell.durationRounds > 0 && spell.roundsRemaining === 0;
                const concentrating = spell.active && spell.concentration;
                const components = formatSpellComponents(spell.components);
                const materials = spell.components?.m ? spell.components.materials : '';
                const hasDetail = !!(spell.description || spell.higherLevels || spell.range || components);
                const cantripDice = spell.level === 0 ? cantripScaledDice(spell.description, ch.level) : '';
                const open = hasDetail && openId === spell.id;
                const castTitle = spell.itemChargesEmpty ? 'Item out of charges'
                  : !isPrepared ? 'Not prepared'
                  : spell.active ? 'Recast (expends another slot)'
                  : canCast ? (spell.fromItem ? `Cast from item${level === 0 ? '' : ' (no slot used)'}` : level === 0 ? 'Cast cantrip' : `Cast — uses 1 ${ORDINALS[level]} slot`)
                  : 'No slots remaining';
                const meta = [spell.castingTime, spell.range, spell.duration].filter(Boolean) as string[];

                return (
                  <div
                    key={spell.id}
                    data-dm="spell"
                    data-name={spell.name}
                    data-active={spell.active || undefined}
                    className={cn(
                      'border-b border-l-2 border-b-border border-l-transparent px-2 py-1.5 last:border-b-0',
                      spell.active && 'border-l-primary bg-primary/5',
                      spell.itemChargesEmpty && 'opacity-60',
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant={spell.active ? 'default' : 'outline'}
                        size="icon-sm"
                        className="size-7 [&_svg]:size-3.5"
                        title={castTitle}
                        aria-label={`${castTitle}: ${spell.name}`}
                        disabled={!spell.active && !canCast}
                        onClick={() => cast(spell)}
                        data-dm="cast"
                      >
                        {spell.active ? <Sparkles /> : <Play />}
                      </Button>
                      {spell.level > 0 && !spell.alwaysPrepared && !spell.fromItem && (
                        <IconAction label={isPrepared ? 'Prepared — click to unprepare' : 'Unprepared — click to prepare'} className="text-primary hover:text-primary" data-dm="prepared-toggle"
                          onClick={() => updateSelected((c) => togglePrepared(c, spell.id))}>
                          {isPrepared ? <CircleCheck /> : <Circle />}
                        </IconAction>
                      )}
                      {spell.fromItem && (
                        <IconAction label={spell.itemChargesEmpty ? 'Item out of charges — click to restore' : 'From item — click to mark out of charges'}
                          className={spell.itemChargesEmpty ? 'text-destructive hover:text-destructive' : 'text-primary hover:text-primary'} data-dm="item-charges"
                          onClick={() => toggleCharges(spell.id)}>
                          {spell.itemChargesEmpty ? <PackageX /> : <Package />}
                        </IconAction>
                      )}
                      {hasDetail ? (
                        <button type="button" className="flex min-w-0 items-center gap-1 text-left font-medium hover:underline" aria-expanded={open}
                          title={open ? 'Hide details' : 'Show details'} onClick={() => setOpenId(open ? null : spell.id)} data-dm="spell-name">
                          <span className="truncate">{spell.name || 'Unnamed'}</span>
                          <ChevronRight className={cn('size-3.5 flex-none text-muted-foreground transition-transform', open && 'rotate-90')} />
                        </button>
                      ) : <span className="truncate font-medium" data-dm="spell-name">{spell.name || 'Unnamed'}</span>}
                      {cantripDice && <Chip tone="primary" title={`Cantrip damage at level ${ch.level}`} data-dm="cantrip-dice">{cantripDice}</Chip>}
                      {spell.alwaysPrepared && !spell.fromItem && <Chip tone="primary" title="Always prepared: granted by class or subclass" data-dm="always">Always prepared</Chip>}
                      {spell.fromItem && <Chip tone={spell.itemChargesEmpty ? 'danger' : 'default'} data-dm="from-item">{spell.itemChargesEmpty ? 'No charges' : 'From item'}</Chip>}
                      {spell.ritual && <Chip title="Can be cast as a ritual" data-dm="ritual">Ritual</Chip>}
                      {spell.concentration && <Chip tone={concentrating ? 'primary' : 'default'} data-dm="conc">{concentrating ? 'Concentrating' : 'Concentration'}</Chip>}
                      <span className="flex-1" />
                      {spell.active && spell.durationRounds > 0 && (
                        <span className={cn('inline-flex items-center gap-1 text-xs tabular-nums', expired ? 'text-warn' : 'text-muted-foreground')} data-dm="rounds">
                          <span className="text-sm font-semibold text-foreground" data-dm="rounds-left">{spell.roundsRemaining}</span>
                          {expired ? 'rounds — expired' : spell.roundsRemaining === 1 ? 'round left' : 'rounds left'}
                          <IconAction label="Tick down one round" disabled={expired} onClick={() => tickRound(spell.id)} data-dm="tick"><Minus /></IconAction>
                        </span>
                      )}
                      {spell.active && <Button type="button" variant="outline" size="sm" title="End spell" onClick={() => endSpell(spell.id)} data-dm="end">End</Button>}
                      <IconAction label="Edit" onClick={() => openEdit(spell)}><Pencil /></IconAction>
                      <IconAction label="Remove" className="hover:text-destructive" onClick={() => remove(spell.id)}><Trash2 /></IconAction>
                    </div>
                    {(meta.length > 0 || components || spell.notes) && (
                      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 pl-[2.375rem] text-xs text-muted-foreground">
                        {[...meta, components].filter(Boolean).map((p, i) => <span key={i} title={p === components && materials ? materials : undefined}>{i > 0 && <span className="pr-1.5" aria-hidden>·</span>}{p}</span>)}
                        {spell.notes && <><span aria-hidden>—</span><span className="text-foreground/80" data-dm="spell-notes">{spell.notes}</span></>}
                      </div>
                    )}
                    {open && (
                      <div className="mt-2 mb-1 ml-[2.375rem] flex flex-col gap-2 rounded-md bg-secondary p-3" data-dm="spell-detail">
                        {(spell.range || components) && (
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            {spell.range && <Meta label="Range">{spell.range}</Meta>}
                            {components && <Meta label="Components">{components}{materials && <span className="text-muted-foreground"> — {materials}</span>}</Meta>}
                          </div>
                        )}
                        {spell.description && <SpellText html={spell.description} />}
                        {spell.higherLevels && (
                          <div className="text-sm"><span className="font-semibold">At higher levels. </span><SpellText html={spell.higherLevels} className="inline [&_p]:inline" /></div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </Section>

      <SpellBook ch={ch} updateSelected={updateSelected} />
    </div>
  );
}
