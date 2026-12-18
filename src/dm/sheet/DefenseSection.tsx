import type { ArmorType, Character, FightingStyle } from '../../types/character';
import { abilityMod, calcAC, calcEffectiveAC } from '../../types/character';
import { Check, Chip, Field, Hint, Section, Segmented, Stat } from '../kit';
import { NumField } from './rowControls';
import { signed } from './format';

interface Props {
  ch: Character;
  updateSelected: (updater: (ch: Character) => Character) => void;
}

const ARMOUR: Array<{ value: ArmorType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' },
];

const STYLE_LABELS: Record<FightingStyle, string> = {
  archery: 'Archery',
  defense: 'Defense',
  dueling: 'Dueling',
  'great-weapon': 'Great Weapon Fighting',
  protection: 'Protection',
  'two-weapon': 'Two-Weapon Fighting',
};

/** Combat tab: armour, shield, the AC breakdown and the fighting styles that change it. */
export function DefenseSection({ ch, updateSelected }: Props) {
  const dex = abilityMod(ch.abilities.dex);
  const items = ch.inventory
    .filter((i) => i.equipped)
    .flatMap((i) => i.modifiers.filter((m) => m.stat === 'ac').map((m) => ({ m, item: i })));
  const defenseStyle = !!ch.fightingStyles?.includes('defense') && ch.armorType !== 'none';
  const total = calcEffectiveAC(ch);

  // Each part of the AC, in the order calcEffectiveAC applies them
  const parts: Array<{ text: string; title?: string; tone?: 'default' | 'primary' }> = [];
  if (ch.armorType === 'none') parts.push({ text: 'Unarmoured 10' }, { text: `DEX ${signed(dex)}` });
  else parts.push({ text: `${ARMOUR.find((a) => a.value === ch.armorType)!.label} armour ${ch.armorBaseAC}` });
  if (ch.armorType === 'light') parts.push({ text: `DEX ${signed(dex)}` });
  if (ch.armorType === 'medium') parts.push({ text: `DEX ${signed(Math.min(dex, 2))}`, title: 'Medium armour: DEX counts up to +2' });
  if (ch.shield) parts.push({ text: `Shield ${signed(ch.shieldBonus)}` });
  for (const { m, item } of items) {
    const v = m.op === 'add' ? signed(m.value) : m.op === 'mul' ? `×${m.value}` : `= ${m.value}`;
    parts.push({ text: `${item.name} ${v}`, title: `Equipped item (${calcAC(ch)} before items)`, tone: 'primary' });
  }
  if (defenseStyle) parts.push({ text: 'Defense style +1', tone: 'primary' });

  const styles = ch.fightingStyles ?? [];

  return (
    <Section title="Armour class" className="mb-6 font-dmui text-sm text-foreground" data-dm="sheet-combat">
      <div className="flex flex-wrap items-start gap-4">
        <Stat label="AC" value={<span data-dm="ac-total">{total}</span>} sub="effective" className="min-w-20 py-2 [&>span:nth-child(2)]:text-3xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-end gap-4">
            {/* Not a Field: a <label> around the buttons would rename the first one */}
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Armour</span>
              <Segmented
                value={ch.armorType}
                onChange={(t) => updateSelected((c) => ({ ...c, armorType: t }))}
                options={ARMOUR}
                aria-label="Armour type"
                data-dm="armour-type"
              />
            </div>
            {ch.armorType !== 'none' && (
              <Field label="Base AC">
                <NumField
                  data-dm="base-ac"
                  aria-label="Armour base AC"
                  value={ch.armorBaseAC}
                  fallback={10}
                  min={1}
                  max={30}
                  onCommit={(v) => updateSelected((c) => ({ ...c, armorBaseAC: Math.max(1, Math.min(30, v)) }))}
                />
              </Field>
            )}
            <div className="flex h-8 items-center gap-2">
              <Check checked={ch.shield} onChange={(v) => updateSelected((c) => ({ ...c, shield: v }))} data-dm="shield">Shield</Check>
              {ch.shield && (
                <NumField
                  data-dm="shield-bonus"
                  aria-label="Shield bonus"
                  className="w-14"
                  value={ch.shieldBonus}
                  fallback={2}
                  min={1}
                  max={10}
                  onCommit={(v) => updateSelected((c) => ({ ...c, shieldBonus: Math.max(1, Math.min(10, v)) }))}
                />
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" data-dm="ac-breakdown" aria-label="AC breakdown">
            {parts.map((p, i) => (
              <Chip key={i} tone={p.tone} title={p.title}>{p.text}</Chip>
            ))}
            <span className="text-xs text-muted-foreground">= {total}</span>
          </div>
          {styles.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" data-dm="fighting-styles">
              <span className="text-xs text-muted-foreground">Fighting styles</span>
              {styles.map((s) => <Chip key={s} data-dm="style">{STYLE_LABELS[s] ?? s}</Chip>)}
              <Hint className="ml-1">Change them on the Character tab.</Hint>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
