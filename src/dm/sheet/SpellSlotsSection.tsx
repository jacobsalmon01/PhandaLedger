import type { Character, SpellSlot } from '../../types/character';
import { cn } from '@/lib/utils';
import { Hint, Meter, Section, Stepper } from '../kit';

interface Props {
  ch: Character;
  updateSelected: (updater: (ch: Character) => Character) => void;
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/** All nine slot levels: click a slot to spend or restore it, set how many each level has. */
export function SpellSlotsSection({ ch, updateSelected }: Props) {
  const slots: SpellSlot[] = Array.from({ length: 9 }, (_, i) => ch.spellSlots[i] ?? { max: 0, used: 0 });

  function update(level: number, fn: (s: SpellSlot) => SpellSlot) {
    updateSelected((c) => {
      const next: SpellSlot[] = Array.from({ length: 9 }, (_, i) => c.spellSlots[i] ?? { max: 0, used: 0 });
      next[level] = fn({ ...next[level] });
      return { ...c, spellSlots: next };
    });
  }

  // Configured levels plus the next one, so another level can be added
  const highest = slots.reduce((m, s, i) => (s.max > 0 ? i : m), -1);
  const visible = Math.min(9, Math.max(1, highest + 2));

  return (
    <Section title="Spell slots" className="mb-6 font-dmui text-sm text-foreground" data-dm="sheet-slots">
      <div className="flex flex-col rounded-md border border-border">
        {slots.slice(0, visible).map((slot, i) => {
          const left = slot.max - slot.used;
          return (
            <div key={i} className="grid grid-cols-[3rem_minmax(0,1fr)_6rem_auto] items-center gap-3 border-b border-border px-3 py-1.5 last:border-b-0" data-dm="slot-row">
              <span className={cn('font-medium tabular-nums', slot.max === 0 && 'text-muted-foreground')} data-dm="slot-label">{ORDINALS[i]}</span>
              <div className="flex flex-wrap items-center gap-1">
                {slot.max === 0 && <Hint>No slots</Hint>}
                {Array.from({ length: slot.max }, (_, p) => {
                  const available = p < left;
                  return (
                    <button
                      key={p}
                      type="button"
                      data-dm="slot-pip"
                      data-state={available ? 'available' : 'used'}
                      aria-label={available ? `Spend a ${ORDINALS[i]}-level slot` : `Restore a ${ORDINALS[i]}-level slot`}
                      title={available ? 'Spend slot' : 'Restore slot'}
                      onClick={() => update(i, (s) => (available ? { ...s, used: Math.min(s.used + 1, s.max) } : { ...s, used: Math.max(s.used - 1, 0) }))}
                      className={cn(
                        'size-4 rounded-sm border transition-colors',
                        available ? 'border-primary bg-primary hover:bg-primary/70' : 'border-input bg-transparent hover:bg-accent',
                      )}
                    />
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <Meter value={left} max={slot.max} className="flex-1" />
                <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{slot.max > 0 ? `${left}/${slot.max}` : '—'}</span>
              </div>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                Max
                <Stepper
                  value={slot.max}
                  min={0}
                  max={9}
                  label={`${ORDINALS[i]}-level slot maximum`}
                  onChange={(v) => update(i, (s) => ({ ...s, max: v, used: Math.min(s.used, v) }))}
                />
              </span>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
