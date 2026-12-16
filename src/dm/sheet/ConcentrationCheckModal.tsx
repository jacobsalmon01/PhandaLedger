import { useState } from 'react';
import { Dices } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Character, PreparedSpell } from '../../types/character';
import { abilityMod, profBonus, auraOfProtectionBonus } from '../../types/character';
import { DmDialog, Stat } from '../kit';
import { DieFace } from './DieFace';
import { signed, useD20 } from './shared';

interface Props {
  ch: Character;
  spell: PreparedSpell;
  damage: number;
  onBreak: () => void;
  onKeep: () => void;
}

/**
 * Concentration check after damage: DC is half the damage (at least 10), the
 * save is CON (+ proficiency, + Aura of Protection). Roll it, or override:
 * Keep or Break. Closing the dialog keeps the spell.
 */
export function ConcentrationCheckModal({ ch, spell, damage, onBreak, onKeep }: Props) {
  const dc = Math.max(10, Math.floor(damage / 2));
  const isProficient = ch.saveProficiencies.includes('con');
  const bonus = abilityMod(ch.abilities.con) + (isProficient ? profBonus(ch.level) : 0) + auraOfProtectionBonus(ch);
  const [roll, setRoll] = useState<number | null>(null);
  const die = useD20(setRoll);
  const { phase } = die;
  const total = roll !== null ? roll + bonus : null;
  const passed = total !== null && total >= dc;

  // Saving throws have no automatic success or failure: the total decides
  const verdict = `${roll === 20 ? 'Natural 20 — ' : roll === 1 ? 'Natural 1 — ' : ''}${passed ? 'Concentration Maintained' : 'Concentration Lost'}`;

  const footer = phase === 'result'
    ? passed
      ? <Button onClick={onKeep} data-dm="conc-continue">Continue</Button>
      : <Button variant="destructive" onClick={onBreak} data-dm="conc-end">End spell</Button>
    : (
      <>
        <Button variant="danger" disabled={phase !== 'choose'} onClick={onBreak} title="End concentration without a roll" data-dm="conc-break">Break</Button>
        <Button variant="outline" disabled={phase !== 'choose'} onClick={onKeep} title="DM override: the spell holds" data-dm="conc-keep">Keep</Button>
        <Button disabled={phase !== 'choose'} onClick={die.roll} data-dm="conc-roll"><Dices /> Roll CON save</Button>
      </>
    );

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onKeep(); }}
      dismissable={phase === 'choose'}
      title="Concentration check"
      description={`${ch.name || 'The character'} took damage while concentrating. A Constitution saving throw keeps the spell going.`}
      footer={footer}
      className="w-[min(480px,calc(100vw-2rem))]"
      data-dm="conc-check"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-stretch gap-2">
          <div className="flex min-w-0 flex-1 flex-col justify-center rounded-md border border-border bg-secondary px-3 py-1.5">
            <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">Spell</span>
            <span className="truncate font-semibold" data-dm="conc-spell">{spell.name}</span>
          </div>
          <Stat label="Damage" value={<span data-dm="conc-damage">{damage}</span>} />
          <Stat label="DC" value={<span data-dm="conc-dc">{dc}</span>} title={`The higher of 10 or half the damage (${Math.floor(damage / 2)})`} />
        </div>

        {phase === 'choose' && (
          <p className="text-sm text-muted-foreground" data-dm="conc-summary">
            CON Save {signed(bonus)} vs DC {dc}{isProficient && ' · proficient'}
          </p>
        )}

        {phase !== 'choose' && (
          <div className="flex items-center gap-4" data-dm={phase === 'result' ? 'conc-result' : undefined}>
            <DieFace phase={phase} face={die.face} label="d20" data-dm={phase === 'result' ? 'conc-raw' : undefined}
              tone={phase === 'result' ? (passed ? 'ok' : 'danger') : undefined} />
            {phase === 'result' && total !== null ? (
              <div className="flex flex-col gap-1">
                <span className="text-lg tabular-nums">
                  {roll} <span className="text-muted-foreground">{signed(bonus)} =</span>{' '}
                  <span className={cn('text-2xl font-bold', passed ? 'text-ok' : 'text-danger')} data-dm="conc-total">{total}</span>
                  <span className="text-sm text-muted-foreground"> vs DC {dc}</span>
                </span>
                <span className={cn('text-sm font-semibold', passed ? 'text-ok' : 'text-danger')} data-dm="conc-verdict">{verdict}</span>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">CON save {signed(bonus)}…</span>
            )}
          </div>
        )}
      </div>
    </DmDialog>
  );
}
