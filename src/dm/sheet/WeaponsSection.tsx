import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Character, FightingStyle, Weapon } from '../../types/character';
import { abilityMod, attacksPerAction, profBonus } from '../../types/character';
import { uuid } from '../../utils/uuid';
import { Card, Check, Chip, Field, Hint, Section, Segmented, SelectInput, TextInput } from '../kit';
import { IconAction } from './rowControls';
import { signed } from './format';

interface Props {
  ch: Character;
  updateSelected: (updater: (ch: Character) => Character) => void;
}

type WeaponDraft = Omit<Weapon, 'id'>;

const STAT_OPTIONS: Array<{ key: keyof Character['abilities']; label: string }> = [
  { key: 'str', label: 'STR' }, { key: 'dex', label: 'DEX' }, { key: 'con', label: 'CON' },
  { key: 'int', label: 'INT' }, { key: 'wis', label: 'WIS' }, { key: 'cha', label: 'CHA' },
];

const DAMAGE_TYPES = [
  'Slashing', 'Piercing', 'Bludgeoning', 'Fire', 'Cold', 'Lightning', 'Thunder',
  'Acid', 'Poison', 'Necrotic', 'Radiant', 'Force', 'Psychic',
];

function blankWeapon(): WeaponDraft {
  return {
    name: '', attackBonus: 0, damageDice: '1d6', versatile: false, versatileDice: '', twoHanded: false,
    damageType: 'Slashing', stat: 'str', finesse: false, ranged: false, proficient: true,
  };
}

const sneakDice = (level: number) => `${Math.ceil(level / 2)}d6`;

function calcAttack(ch: Character, w: Weapon, styles: FightingStyle[]) {
  const strMod = abilityMod(ch.abilities.str);
  const dexMod = abilityMod(ch.abilities.dex);
  const statKey: keyof Character['abilities'] = w.finesse ? (strMod >= dexMod ? 'str' : 'dex') : w.stat;
  const statMod = abilityMod(ch.abilities[statKey]);
  const prof = w.proficient ? profBonus(ch.level) : 0;
  const archery = styles.includes('archery') && w.ranged ? 2 : 0;
  return { statLabel: statKey.toUpperCase(), statMod, prof, archery, total: statMod + prof + w.attackBonus + archery };
}

// ── Form ─────────────────────────────────────────────────────────────────────

function WeaponForm({ form, patch, onSave, onCancel, isNew }: {
  form: WeaponDraft;
  patch: <K extends keyof WeaponDraft>(key: K, value: WeaponDraft[K]) => void;
  onSave: () => void;
  onCancel: () => void;
  isNew?: boolean;
}) {
  return (
    <Card className="flex flex-col gap-3 bg-secondary p-3" data-dm={isNew ? 'weapon-form-new' : 'weapon-form'}>
      <div className="grid grid-cols-[minmax(10rem,2fr)_5rem_5rem_minmax(7rem,1fr)_5.5rem_5.5rem] items-end gap-2">
        <Field label="Name">
          <TextInput name="name" value={form.name} placeholder="Longsword…" autoFocus
            onChange={(e) => patch('name', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave()} />
        </Field>
        <Field label="Dice">
          <TextInput name="damageDice" value={form.damageDice} placeholder="1d8" onChange={(e) => patch('damageDice', e.target.value)} />
        </Field>
        <Field label="Two hands">
          <TextInput name="versatileDice" value={form.versatileDice} placeholder="1d10" disabled={!form.versatile}
            title={form.versatile ? 'Damage when held in two hands' : 'For versatile weapons'} onChange={(e) => patch('versatileDice', e.target.value)} />
        </Field>
        <Field label="Damage type">
          <TextInput name="damageType" list="dm-weapon-damage-types" value={form.damageType} placeholder="Slashing" onChange={(e) => patch('damageType', e.target.value)} />
          <datalist id="dm-weapon-damage-types">{DAMAGE_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Ability">
          <SelectInput name="stat" value={form.stat} onChange={(e) => patch('stat', e.target.value as keyof Character['abilities'])}>
            {STAT_OPTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </SelectInput>
        </Field>
        <Field label="Magic bonus">
          <TextInput name="attackBonus" type="number" value={form.attackBonus} onChange={(e) => patch('attackBonus', parseInt(e.target.value, 10) || 0)} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Check checked={form.proficient} onChange={(v) => patch('proficient', v)}>Proficient</Check>
        <Check checked={form.finesse} onChange={(v) => patch('finesse', v)} title="Uses STR or DEX, whichever is higher">Finesse</Check>
        <Check checked={form.versatile} onChange={(v) => patch('versatile', v)} title="One or two hands">Versatile</Check>
        <Check checked={form.twoHanded && !form.versatile} disabled={form.versatile} onChange={(v) => patch('twoHanded', v)}>Two-handed</Check>
        <Check checked={form.ranged} onChange={(v) => patch('ranged', v)}>Ranged</Check>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
          <Button type="button" size="sm" onClick={onSave} disabled={!form.name.trim()} data-dm="weapon-save">Save</Button>
        </div>
      </div>
    </Card>
  );
}

// ── Section ──────────────────────────────────────────────────────────────────

/** Combat tab: weapons with to-hit and damage worked out, and the fighting styles that change them. */
export function WeaponsSection({ ch, updateSelected }: Props) {
  const [grips, setGrips] = useState<Record<string, 'one' | 'two'>>({});
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<WeaponDraft>(blankWeapon());

  const isFighter = ch.class.toLowerCase().includes('fighter');
  const styles: FightingStyle[] = isFighter ? (ch.fightingStyles ?? []) : [];
  const attacks = attacksPerAction(ch);

  const patch = <K extends keyof WeaponDraft>(key: K, value: WeaponDraft[K]) => setForm((p) => ({ ...p, [key]: value }));
  const openAdd = () => { setForm(blankWeapon()); setEditId('new'); };
  const openEdit = (w: Weapon) => { setForm({ ...w }); setEditId(w.id); };
  const cancel = () => setEditId(null);
  // A versatile weapon is never also "two-handed" (the form hides that box for it)
  const clean = (f: WeaponDraft): WeaponDraft => (f.versatile ? { ...f, twoHanded: false } : f);

  function saveNew() {
    if (!form.name.trim()) return;
    updateSelected((c) => ({ ...c, weapons: [...c.weapons, { ...clean(form), id: uuid() }] }));
    setEditId(null);
  }
  function saveEdit(id: string) {
    if (!form.name.trim()) return;
    updateSelected((c) => ({ ...c, weapons: c.weapons.map((w) => (w.id === id ? { ...clean(form), id } : w)) }));
    setEditId(null);
  }
  function remove(id: string) {
    if (editId === id) setEditId(null);
    updateSelected((c) => ({ ...c, weapons: c.weapons.filter((w) => w.id !== id) }));
  }

  const meleeCount = ch.weapons.filter((wp) => !wp.ranged).length;

  return (
    <Section
      title="Attacks"
      className="mb-6 font-dmui text-sm text-foreground"
      data-dm="sheet-weapons"
      action={
        <div className="flex items-center gap-3">
          <Check
            checked={ch.sneakAttack}
            onChange={(v) => updateSelected((c) => ({ ...c, sneakAttack: v }))}
            title="Sneak Attack: extra dice with finesse and ranged weapons"
            data-dm="sneak-toggle"
          >
            Sneak attack
          </Check>
          {editId !== 'new' && (
            <Button type="button" variant="outline" size="sm" onClick={openAdd} data-dm="add-weapon"><Plus /> Add weapon</Button>
          )}
        </div>
      }
    >
      {attacks > 1 && (
        <div data-dm="extra-attack" title="Extra Attack: attack this many times whenever you take the Attack action">
          <Chip tone="primary">Extra Attack: {attacks} attacks per Attack action</Chip>
        </div>
      )}

      {editId === 'new' && <WeaponForm form={form} patch={patch} onSave={saveNew} onCancel={cancel} isNew />}

      {ch.weapons.length === 0 && editId !== 'new' ? (
        <Hint>No weapons yet.</Hint>
      ) : ch.weapons.length > 0 && (
        <div className="flex flex-col rounded-md border border-border">
          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_7rem_minmax(0,auto)_4rem] items-center gap-3 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span>Weapon</span><span className="text-right">To hit</span><span>Damage</span><span /><span />
          </div>
          {ch.weapons.map((w) => {
            const { statLabel, statMod, prof, archery, total } = calcAttack(ch, w, styles);
            const grip = grips[w.id] ?? 'one';
            const twoHands = grip === 'two' && w.versatile;
            const dice = twoHands && w.versatileDice ? w.versatileDice : w.damageDice;
            const dueling = styles.includes('dueling') && !w.ranged && meleeCount === 1 ? 2 : 0;
            const gwf = styles.includes('great-weapon') && !w.ranged && (w.twoHanded || twoHands);
            const offhand = styles.includes('two-weapon') && !w.ranged ? statMod : null;
            const sneak = ch.sneakAttack && (w.finesse || w.ranged);
            const editing = editId === w.id;

            const atkFormula = [
              'd20', `${statLabel} ${signed(statMod)}`,
              prof > 0 ? `prof ${signed(prof)}` : null,
              w.attackBonus !== 0 ? `magic ${signed(w.attackBonus)}` : null,
              archery > 0 ? 'archery +2' : null,
            ].filter(Boolean).join(' · ');
            const dmgFormula = [
              dice, `${statLabel} ${signed(statMod)}`,
              w.attackBonus !== 0 ? `magic ${signed(w.attackBonus)}` : null,
              dueling > 0 ? 'dueling +2' : null,
              twoHands ? 'two-handed' : null,
              sneak ? `+ ${sneakDice(ch.level)} sneak` : null,
            ].filter(Boolean).join(' · ');

            return (
              <div key={w.id} className="border-b border-border last:border-b-0" data-dm="weapon" data-name={w.name}>
                <div className={cn('grid grid-cols-[minmax(0,1fr)_4.5rem_7rem_minmax(0,auto)_4rem] items-center gap-3 px-3 py-2', editing && 'bg-accent/40')}>
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="truncate font-medium">{w.name || 'Unnamed'}</span>
                      {w.finesse && <Chip data-dm="tag">Finesse</Chip>}
                      {w.versatile && <Chip data-dm="tag">Versatile</Chip>}
                      {w.twoHanded && <Chip data-dm="tag">Two-handed</Chip>}
                      {w.ranged && <Chip data-dm="tag">Ranged</Chip>}
                      {gwf && <Chip data-dm="tag" tone="primary" title="Great Weapon Fighting: reroll 1s and 2s on damage dice">GWF</Chip>}
                      {!w.proficient && <Chip data-dm="tag" tone="danger">Not proficient</Chip>}
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums" data-dm="formula">
                      {atkFormula} <span className="px-1">/</span> {dmgFormula}
                    </span>
                  </div>
                  <span className="text-right text-lg font-semibold tabular-nums" data-dm="to-hit">{signed(total)}</span>
                  <div className="flex flex-col leading-tight">
                    <span className="text-base font-semibold tabular-nums" data-dm="damage">{dice}{signed(statMod + w.attackBonus + dueling)}</span>
                    <span className="text-xs text-muted-foreground" data-dm="damage-type">{w.damageType}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {offhand !== null && (
                      <Chip data-dm="offhand" title="Two-Weapon Fighting: add this to your off-hand attack's damage">
                        Off-hand <span className="font-semibold tabular-nums" data-dm="offhand-value">{signed(offhand)}</span>
                      </Chip>
                    )}
                    {sneak && (
                      <Chip tone="primary" data-dm="sneak" title="Sneak Attack damage, once per turn">
                        Sneak <span className="font-semibold tabular-nums" data-dm="sneak-dice">{sneakDice(ch.level)}</span>
                      </Chip>
                    )}
                    {w.versatile && (
                      <Segmented
                        size="sm"
                        value={grip}
                        onChange={(g) => setGrips((p) => ({ ...p, [w.id]: g }))}
                        options={[{ value: 'one', label: '1H', title: 'One hand' }, { value: 'two', label: '2H', title: 'Two hands' }]}
                        aria-label="Grip"
                        data-dm="grip"
                      />
                    )}
                  </div>
                  <div className="flex justify-end">
                    <IconAction label={editing ? 'Cancel' : 'Edit'} onClick={() => (editing ? cancel() : openEdit(w))}>
                      {editing ? <X /> : <Pencil />}
                    </IconAction>
                    <IconAction label="Remove" className="hover:text-destructive" onClick={() => remove(w.id)}><Trash2 /></IconAction>
                  </div>
                </div>
                {editing && (
                  <div className="px-3 pb-3">
                    <WeaponForm form={form} patch={patch} onSave={() => saveEdit(w.id)} onCancel={cancel} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}
