/**
 * Short rest: one row per resting adventurer with their hit die, HP and the
 * HP they get back. Roll a hit die (+ CON) per row or for everyone hurt, or
 * type the amount the player rolled at the table.
 */
import { useState } from 'react';
import { Dices } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { abilityMod, type Character } from '../../types/character';
import { rollDie } from '../../utils/rng';
import { Chip, DmDialog, TextInput } from '../kit';
import { hpTone } from '../util';
import { Avatar } from './Avatar';
import { signed } from './dice';

function dieSides(type: string): number {
  const n = parseInt(type.replace('d', ''), 10);
  return isNaN(n) || n < 1 ? 8 : n;
}

/** Hit die + CON modifier, never below 0 (the old ShortRestModal's maths). */
function rollHitDie(c: Character): number {
  return Math.max(0, rollDie(dieSides(c.hitDice.type)) + abilityMod(c.abilities.con));
}

/** Text colour matching the party strip's HP bar (hpTone). */
const textTone = (current: number, max: number) =>
  ({ 'bg-ok': 'text-ok', 'bg-warn': 'text-warn', 'bg-danger': 'text-danger' } as Record<string, string>)[hpTone(current, max)] ?? 'text-muted-foreground';

export function ShortRestDialog({ characters, onConfirm, onCancel }: {
  characters: Character[];
  onConfirm: (hpGains: Record<string, number>) => void;
  onCancel: () => void;
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<Record<string, boolean>>({});

  function rolled(next: Record<string, string>) {
    setAmounts((prev) => ({ ...prev, ...next }));
    setFlash(Object.fromEntries(Object.keys(next).map((id) => [id, true])));
    setTimeout(() => setFlash({}), 450);
  }

  const hurt = characters.filter((c) => c.hp.current < c.hp.max);
  const gain = (id: string) => { const v = parseInt(amounts[id] ?? '', 10); return isNaN(v) ? 0 : Math.max(0, v); };

  function confirm() {
    onConfirm(Object.fromEntries(characters.map((c) => [c.id, gain(c.id)])));
  }

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onCancel(); }}
      title="Short rest"
      description="Each adventurer may spend a hit die: roll it (+ CON) here, or type what the player rolled."
      className="w-[min(640px,calc(100vw-2rem))]"
      data-dm="short-rest"
      footer={
        <>
          {hurt.length > 0 && (
            <Button variant="outline" className="mr-auto" onClick={() => rolled(Object.fromEntries(hurt.map((c) => [c.id, String(rollHitDie(c))])))} data-dm="sr-roll-all">
              <Dices /> Roll for everyone hurt
            </Button>
          )}
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={confirm} data-dm="sr-confirm">Take short rest</Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center text-sm" role="table" aria-label="Adventurers resting">
        <div role="row" className="contents text-xs text-muted-foreground [&>*]:px-2 [&>*]:pb-1 [&>:first-child]:pl-0 [&>:last-child]:pr-0">
          <span role="columnheader">Adventurer</span>
          <span role="columnheader">Hit die</span>
          <span role="columnheader" className="text-right">HP</span>
          <span role="columnheader">Recovers</span>
        </div>
        {characters.map((c) => {
          const con = signed(abilityMod(c.abilities.con));
          const full = c.hp.current >= c.hp.max;
          const after = Math.min(c.hp.max, c.hp.current + gain(c.id));
          return (
            <div role="row" key={c.id} className="contents [&>*]:px-2 [&>:first-child]:pl-0 [&>:last-child]:pr-0" data-dm="sr-row">
              <span role="cell" className="flex min-w-0 items-center gap-2 border-t border-border py-2">
                <Avatar ch={c} />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate font-medium" data-dm="sr-name">{c.name || 'Unnamed'}</span>
                  <span className="truncate text-xs text-muted-foreground">{[c.class, `level ${c.level}`].filter(Boolean).join(' · ')}</span>
                </span>
              </span>
              <span role="cell" className="self-stretch border-t border-border py-2 leading-7 whitespace-nowrap text-muted-foreground tabular-nums">
                {c.hitDice.type} {con} CON
              </span>
              <span role="cell" className="self-stretch border-t border-border py-2 text-right leading-7 whitespace-nowrap tabular-nums">
                <span className={textTone(c.hp.current, c.hp.max)}>{c.hp.current}</span>
                <span className="text-muted-foreground"> / {c.hp.max}</span>
                {!full && after > c.hp.current && <span className="text-ok" data-dm="sr-after"> → {after}</span>}
              </span>
              <span role="cell" className="flex items-center gap-1 self-stretch border-t border-border py-2">
                {full ? (
                  <Chip tone="ok" data-dm="sr-full">Full HP</Chip>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => rolled({ [c.id]: String(rollHitDie(c)) })}
                      title={`Roll ${c.hitDice.type} + CON (${con})`}
                      aria-label={`Roll ${c.hitDice.type} + CON (${con}) for ${c.name || 'this adventurer'}`}
                      data-dm="sr-roll"
                    >
                      <Dices />
                    </Button>
                    <TextInput
                      type="number"
                      min={0}
                      placeholder="0"
                      className={cn('w-16 text-right transition-shadow', flash[c.id] && 'ring-2 ring-primary')}
                      value={amounts[c.id] ?? ''}
                      onChange={(e) => setAmounts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      aria-label={`HP ${c.name || 'this adventurer'} recovers`}
                      data-dm="sr-amount"
                    />
                  </>
                )}
              </span>
            </div>
          );
        })}
        {characters.length === 0 && <p className="col-span-4 border-t border-border py-3 text-muted-foreground">Nobody can take a short rest right now (two a day, and not while dead).</p>}
      </div>
    </DmDialog>
  );
}
