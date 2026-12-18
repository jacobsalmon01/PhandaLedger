import { ShieldPlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AbilityScores, StatKey } from '../../types/character';
import { abilityMod, applyModifiers, auraOfProtectionBonus, canHaveExpertise, profBonus, skillProfMult } from '../../types/character';
import { NumericInput } from '../../components/NumericInput';
import { Hint, Section, Stat } from '../kit';
import { inlineNumber, signed, type SheetProps } from './shared';

type Ability = keyof AbilityScores;

const ABILITIES: [Ability, string][] = [
  ['str', 'Strength'], ['dex', 'Dexterity'], ['con', 'Constitution'],
  ['int', 'Intelligence'], ['wis', 'Wisdom'], ['cha', 'Charisma'],
];

const SKILLS: { key: string; label: string; ability: Ability }[] = [
  { key: 'acrobatics', label: 'Acrobatics', ability: 'dex' },
  { key: 'animalHandling', label: 'Animal Handling', ability: 'wis' },
  { key: 'arcana', label: 'Arcana', ability: 'int' },
  { key: 'athletics', label: 'Athletics', ability: 'str' },
  { key: 'deception', label: 'Deception', ability: 'cha' },
  { key: 'history', label: 'History', ability: 'int' },
  { key: 'insight', label: 'Insight', ability: 'wis' },
  { key: 'intimidation', label: 'Intimidation', ability: 'cha' },
  { key: 'investigation', label: 'Investigation', ability: 'int' },
  { key: 'medicine', label: 'Medicine', ability: 'wis' },
  { key: 'nature', label: 'Nature', ability: 'int' },
  { key: 'perception', label: 'Perception', ability: 'wis' },
  { key: 'performance', label: 'Performance', ability: 'cha' },
  { key: 'persuasion', label: 'Persuasion', ability: 'cha' },
  { key: 'religion', label: 'Religion', ability: 'int' },
  { key: 'sleightOfHand', label: 'Sleight of Hand', ability: 'dex' },
  { key: 'stealth', label: 'Stealth', ability: 'dex' },
  { key: 'survival', label: 'Survival', ability: 'wis' },
];

/** Proficiency mark: empty ring, filled dot (proficient), dot with a ring (expertise). */
function ProfMark({ level }: { level: number }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-2.5 flex-none rounded-full border',
        level === 0 && 'border-muted-foreground/60',
        level >= 1 && 'border-primary bg-primary',
        level === 2 && 'outline-1 outline-offset-2 outline-primary outline-solid',
      )}
    />
  );
}

function CheckRow({ kind, level, name, sub, bonus, title, onClick }: {
  kind: 'save' | 'skill'; level: number; name: string; sub?: string; bonus: number; title: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn('flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent', level === 0 && 'text-muted-foreground')}
      onClick={onClick}
      title={title}
      aria-pressed={level > 0}
      data-dm={kind}
      data-prof={level}
    >
      <ProfMark level={level} />
      <span className={cn('min-w-0 flex-1 truncate', level > 0 && 'text-foreground')} data-dm="check-name">{name}</span>
      {sub && <span className="text-[10px] tracking-wide text-muted-foreground uppercase">{sub}</span>}
      <span className={cn('w-8 text-right font-semibold tabular-nums', level > 0 ? 'text-foreground' : 'text-muted-foreground')} data-dm="check-bonus">{signed(bonus)}</span>
    </button>
  );
}

/**
 * The Stats tab: six ability cards (score, modifier, saving throw), all 18
 * skills with proficiency / expertise, and the passive scores. Bonuses include
 * equipped items and Aura of Protection.
 */
export function StatsTab({ ch, updateSelected }: SheetProps) {
  const pb = profBonus(ch.level);
  const aura = auraOfProtectionBonus(ch);
  const expertiseAllowed = canHaveExpertise(ch.class);
  const effective = (k: Ability) => applyModifiers(ch.abilities[k], ch.inventory, `abilities.${k}` as StatKey);
  const mod = (k: Ability) => abilityMod(effective(k));
  const skillBonus = (key: string, ab: Ability) => mod(ab) + skillProfMult(ch, key) * pb;

  function toggleSave(key: Ability) {
    updateSelected((c) => ({
      ...c,
      saveProficiencies: c.saveProficiencies.includes(key) ? c.saveProficiencies.filter((p) => p !== key) : [...c.saveProficiencies, key],
    }));
  }

  // none → proficient → expertise (rogues and bards) → none
  function cycleSkill(key: string) {
    updateSelected((c) => {
      if (c.skillExpertise.includes(key)) {
        return { ...c, skillProficiencies: c.skillProficiencies.filter((k) => k !== key), skillExpertise: c.skillExpertise.filter((k) => k !== key) };
      }
      if (c.skillProficiencies.includes(key)) {
        return canHaveExpertise(c.class)
          ? { ...c, skillExpertise: [...c.skillExpertise, key] }
          : { ...c, skillProficiencies: c.skillProficiencies.filter((k) => k !== key) };
      }
      return { ...c, skillProficiencies: [...c.skillProficiencies, key] };
    });
  }

  function setScore(key: Ability, v: number) {
    const score = Math.max(1, Math.min(30, v));
    updateSelected((c) => {
      const abilities = { ...c.abilities, [key]: score };
      if (key === 'con') {
        // CON changes max HP by level × the change in modifier
        const delta = abilityMod(score) - abilityMod(c.abilities.con);
        if (delta !== 0) {
          const max = Math.max(1, c.hp.max + c.level * delta);
          const current = Math.max(0, Math.min(c.hp.current + c.level * delta, max));
          return { ...c, abilities, hp: { ...c.hp, max, current } };
        }
      }
      return { ...c, abilities };
    });
  }

  const passive = (key: string, ab: Ability) => 10 + skillBonus(key, ab);

  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Abilities and saving throws"
        action={<Hint>Proficiency +{pb}</Hint>}
      >
        {aura > 0 && (
          <div
            className="flex items-center gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 text-sm text-primary"
            title="Paladin Aura of Protection: adds the Charisma modifier to saving throws (you and allies within 10 ft)"
            data-dm="aura"
          >
            <ShieldPlus className="size-4 flex-none" />
            <span>Aura of Protection: <strong>+{aura}</strong> to all saving throws</span>
          </div>
        )}
        <div className="grid grid-cols-6 gap-2">
          {ABILITIES.map(([key, label]) => {
            const score = ch.abilities[key];
            const eff = effective(key);
            const m = abilityMod(eff);
            const prof = ch.saveProficiencies.includes(key);
            return (
              <div key={key} className="flex min-w-0 flex-col items-center gap-1 rounded-md border border-border bg-secondary px-1.5 pt-2 pb-1.5" data-dm="ability" data-ability={key}>
                <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
                <span className="text-2xl leading-none font-bold normal-nums" data-dm="ability-mod">{signed(m)}</span>
                <span className="flex items-center gap-1">
                  <NumericInput
                    className={cn(inlineNumber, 'h-6 w-10 text-sm', eff !== score && 'text-muted-foreground line-through')}
                    value={score}
                    fallback={10}
                    min={1}
                    max={30}
                    aria-label={`${label} score`}
                    onCommit={(v) => setScore(key, v)}
                    data-dm="ability-score"
                  />
                  {eff !== score && <span className="text-sm font-semibold text-primary tabular-nums" title="With equipped items" data-dm="ability-effective">{eff}</span>}
                </span>
                <span className="my-0.5 h-px w-full bg-border" />
                <CheckRow
                  kind="save"
                  level={prof ? 1 : 0}
                  name="Save"
                  bonus={m + (prof ? pb : 0) + aura}
                  title={`${label} saving throw${prof ? ` (proficient, +${pb})` : ' — click to add proficiency'}${aura ? ` · Aura of Protection +${aura}` : ''}`}
                  onClick={() => toggleSave(key)}
                />
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title="Skills"
        action={<Hint>Click: proficient{expertiseAllowed ? ' → expertise' : ''} → none</Hint>}
      >
        <div className="grid grid-flow-col grid-cols-3 grid-rows-6 gap-x-4 gap-y-0.5">
          {SKILLS.map(({ key, label, ability }) => {
            const mult = skillProfMult(ch, key);
            return (
              <CheckRow
                key={key}
                kind="skill"
                level={mult}
                name={label}
                sub={ability}
                bonus={skillBonus(key, ability)}
                title={mult === 2
                  ? `${label} (expertise, +${2 * pb}) — click to clear`
                  : mult === 1
                    ? `${label} (proficient, +${pb})${expertiseAllowed ? ' — click for expertise' : ' — click to clear'}`
                    : `${label} — click to add proficiency`}
                onClick={() => cycleSkill(key)}
              />
            );
          })}
        </div>
      </Section>

      <Section title="Passive scores">
        <div className="flex flex-wrap gap-2">
          <Stat label="Perception" value={<span data-dm="passive-perception">{passive('perception', 'wis')}</span>} className="min-w-24" />
          <Stat label="Investigation" value={passive('investigation', 'int')} className="min-w-24" />
          <Stat label="Insight" value={passive('insight', 'wis')} className="min-w-24" />
        </div>
      </Section>
    </div>
  );
}
