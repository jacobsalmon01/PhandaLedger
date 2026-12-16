import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PreparedSpell } from '../../types/character';
import { abilityMod, applyModifiers } from '../../types/character';
import { NumericInput } from '../../components/NumericInput';
import { Card, Meter, SectionTitle, controlClass } from '../kit';
import { hpTone } from '../util';
import { ConcentrationCheckModal } from './ConcentrationCheckModal';
import { DeathSaveDialog } from './DeathSaveDialog';
import { inlineNumber, signed, type SheetProps } from './shared';

const TEXT_TONE: Record<string, string> = { 'bg-ok': 'text-ok', 'bg-warn': 'text-warn', 'bg-danger': 'text-danger', 'bg-muted-foreground': 'text-muted-foreground' };

/**
 * Hit points: current / max / temp (editable), the bar, quick ±1/5/10, and an
 * amount with Damage / Heal (Enter damages, Shift+Enter heals). Temp HP soaks
 * damage first. Opens the concentration check on damage while concentrating,
 * and the death saves when HP drops to 0.
 */
export function HitPoints({ ch, updateSelected }: SheetProps) {
  const [amount, setAmount] = useState('');
  const [conc, setConc] = useState<{ spell: PreparedSpell; damage: number } | null>(null);
  const [deathSavesDismissed, setDeathSavesDismissed] = useState(false);
  const [flash, setFlash] = useState<'dmg' | 'heal' | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const conMod = abilityMod(applyModifiers(ch.abilities.con, ch.inventory, 'abilities.con'));
  const fromCON = ch.level * conMod;
  const baseHP = ch.hp.max - fromCON;
  const tone = hpTone(ch.hp.current, ch.hp.max);
  const activeConc = ch.spells.find((s) => s.concentration && s.active) ?? null;

  function applyHP(delta: number) {
    // What the HP will be, to decide whether the death saves open or close
    let expected = ch.hp.current;
    if (delta < 0) expected = Math.max(0, ch.hp.current - Math.max(0, -delta - ch.hp.temp));
    else expected = Math.min(ch.hp.current + delta, ch.hp.max);

    // Copy hp: mutating it in place also changed `ch` (the shared hp object), so the
    // check below never saw the HP it had before and death saves stayed dismissed.
    updateSelected((c) => {
      const hp = { ...c.hp };
      let deathSaves = c.deathSaves;
      if (delta < 0) {
        let dmg = -delta;
        const absorbed = Math.min(hp.temp, dmg);
        hp.temp -= absorbed;
        dmg -= absorbed;
        hp.current = Math.max(0, hp.current - dmg);
      } else {
        hp.current = Math.min(hp.current + delta, hp.max);
        if (hp.current > 0) deathSaves = { successes: 0, failures: 0 };
      }
      return { ...c, hp, deathSaves };
    });

    if (delta < 0 && ch.hp.current > 0 && expected === 0) setDeathSavesDismissed(false);
    if (delta > 0) setDeathSavesDismissed(true);
    if (delta < 0 && activeConc) setConc({ spell: activeConc, damage: -delta });

    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlash(delta < 0 ? 'dmg' : 'heal');
    flashTimer.current = setTimeout(() => setFlash(null), 350);
  }

  function applyAmount(sign: 1 | -1) {
    const v = parseInt(amount, 10);
    if (!v || v <= 0) return;
    applyHP(v * sign);
    setAmount('');
  }

  const label = 'text-[11px] text-muted-foreground';
  return (
    <Card className="flex flex-col gap-2.5 p-3" data-dm="sheet-hp">
      <SectionTitle>Hit points</SectionTitle>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex items-end gap-1.5">
          <label className="flex flex-col items-center">
            <NumericInput
              className={cn(inlineNumber, 'h-11 w-20 text-4xl font-bold transition-shadow', TEXT_TONE[tone],
                flash === 'dmg' && 'ring-2 ring-danger', flash === 'heal' && 'ring-2 ring-ok')}
              value={ch.hp.current}
              fallback={0}
              aria-label="Current HP"
              onCommit={(v) => updateSelected((c) => ({ ...c, hp: { ...c.hp, current: Math.max(0, v) } }))}
              data-dm="hp-current"
            />
            <span className={label}>current</span>
          </label>
          <span className="pb-6 text-2xl text-muted-foreground">/</span>
          <label className="flex flex-col items-center">
            <NumericInput
              className={cn(inlineNumber, 'h-11 w-16 text-2xl font-semibold')}
              value={ch.hp.max}
              fallback={1}
              min={1}
              aria-label="Maximum HP"
              onCommit={(v) => updateSelected((c) => ({ ...c, hp: { ...c.hp, max: Math.max(1, v) } }))}
              data-dm="hp-max"
            />
            <span className={label}>max</span>
          </label>
          <span className="pb-6 pl-2 text-xl text-muted-foreground">+</span>
          <label className="flex flex-col items-center">
            <NumericInput
              className={cn(inlineNumber, 'h-11 w-14 text-2xl font-semibold', ch.hp.temp > 0 ? 'text-primary' : 'text-muted-foreground')}
              value={ch.hp.temp}
              fallback={0}
              min={0}
              aria-label="Temporary HP"
              onCommit={(v) => updateSelected((c) => ({ ...c, hp: { ...c.hp, temp: Math.max(0, v) } }))}
              data-dm="hp-temp"
            />
            <span className={label}>temp</span>
          </label>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-3 pb-5">
          <div className="flex items-center gap-1" role="group" aria-label="Quick damage and healing">
            {[-10, -5, -1].map((n) => (
              <Button key={n} variant="outline" size="sm" className="w-10 px-0 text-destructive tabular-nums" title={`${-n} damage`} onClick={() => applyHP(n)} data-dm="hp-quick" data-amount={n}>−{-n}</Button>
            ))}
            <span className="mx-1 h-5 w-px bg-border" />
            {[1, 5, 10].map((n) => (
              <Button key={n} variant="outline" size="sm" className="w-10 px-0 text-ok tabular-nums" title={`Heal ${n}`} onClick={() => applyHP(n)} data-dm="hp-quick" data-amount={n}>+{n}</Button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              className={cn(controlClass, 'h-7 w-16 text-center')}
              type="number"
              min={1}
              placeholder="0"
              aria-label="Amount"
              title="Enter: damage · Shift+Enter: heal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applyAmount(e.shiftKey ? 1 : -1); }}
              data-dm="hp-amount"
            />
            <Button size="sm" variant="destructive" onClick={() => applyAmount(-1)} data-dm="hp-damage">Damage</Button>
            <Button size="sm" variant="heal" onClick={() => applyAmount(1)} data-dm="hp-heal">Heal</Button>
          </div>
        </div>
      </div>

      <Meter value={ch.hp.current} max={ch.hp.max} tone={tone} className="h-2" />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="tabular-nums" data-dm="hp-summary">
          {ch.hp.current} / {ch.hp.max} HP
          {ch.hp.temp > 0 && ` (+${ch.hp.temp} temp)`}
        </span>
        {conMod !== 0 && (
          <span className="tabular-nums" data-dm="hp-max-breakdown" title="Maximum HP = base + level × CON modifier">
            Base HP <span className="text-foreground" data-dm="hp-base">{baseHP}</span>
            {' · '}From CON ({signed(conMod)}×{ch.level}) <span className="text-foreground">{signed(fromCON)}</span>
          </span>
        )}
      </div>

      {conc && (
        <ConcentrationCheckModal
          ch={ch}
          spell={conc.spell}
          damage={conc.damage}
          onBreak={() => {
            updateSelected((c) => ({ ...c, spells: c.spells.map((s) => (s.id === conc.spell.id ? { ...s, active: false, roundsRemaining: 0 } : s)) }));
            setConc(null);
          }}
          onKeep={() => setConc(null)}
        />
      )}
      {ch.hp.current === 0 && !deathSavesDismissed && !ch.dead && !conc && (
        <DeathSaveDialog ch={ch} updateSelected={updateSelected} onDismiss={() => setDeathSavesDismissed(true)} />
      )}
    </Card>
  );
}
