import { Check as CheckIcon, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CONDITIONS, getExhaustionLevel, type ConditionDef, type ConditionEntry } from '../../types/conditions';
import { DmDialog, TextInput } from '../kit';

interface Props {
  conditions: ConditionEntry[];
  onChange: (next: ConditionEntry[]) => void;
  onClose: () => void;
  /** Whose conditions, for the dialog's description. */
  name?: string;
}

const TIER_DOT: Record<ConditionDef['tier'], string> = { danger: 'bg-danger', caution: 'bg-warn', arcane: 'bg-primary' };

function Rounds({ value, onChange, label }: { value: number | undefined; onChange: (v: number | undefined) => void; label: string }) {
  return (
    <label className="flex flex-none items-center gap-1 text-xs text-muted-foreground" title="Rounds left (blank: no timer)">
      <TextInput
        type="number"
        min={1}
        placeholder="∞"
        aria-label={`${label} rounds`}
        className="h-7 w-12 px-1 text-center"
        value={value ?? ''}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10);
          onChange(isNaN(v) || v < 1 ? undefined : v);
        }}
        data-dm="cond-rounds"
      />
      rnd
    </label>
  );
}

function Row({ def, active, onToggle, extra, className }: { def: ConditionDef; active: boolean; onToggle: () => void; extra?: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn('flex min-h-12 items-center gap-2 rounded-md border px-2 py-1.5', active ? 'border-primary/50 bg-primary/10' : 'border-border bg-secondary', className)}
      data-dm="cond-row"
      data-name={def.name}
    >
      <button type="button" aria-pressed={active} onClick={onToggle} className="flex min-w-0 flex-1 items-start gap-2 text-left" title={def.desc} data-dm="cond-toggle">
        <span className={cn('mt-0.5 grid size-4 flex-none place-items-center rounded-sm border', active ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}>
          {active && <CheckIcon className="size-3" strokeWidth={3} />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <span className={cn('size-1.5 flex-none rounded-full', TIER_DOT[def.tier])} aria-hidden />
            {def.name}
          </span>
          <span className="line-clamp-1 text-xs text-muted-foreground">{def.desc}</span>
        </span>
      </button>
      {extra}
    </div>
  );
}

/**
 * Add or remove conditions, with an optional round timer each; exhaustion
 * has levels 1–6. Used by the sheet header, the inspector and the combat board.
 */
export function ConditionPicker({ conditions, onChange, onClose, name }: Props) {
  const exhaustion = getExhaustionLevel(conditions);
  const exhaustionDef = CONDITIONS.find((c) => c.isExhaustion)!;
  const exhaustionEntry = conditions.find((c) => c.name.startsWith('Exhaustion'));
  const regular = CONDITIONS.filter((c) => !c.isExhaustion);

  const toggle = (n: string) => onChange(conditions.some((c) => c.name === n) ? conditions.filter((c) => c.name !== n) : [...conditions, { name: n }]);
  const setRounds = (n: string, rounds: number | undefined) => onChange(conditions.map((c) => (c.name === n ? { ...c, rounds } : c)));
  const withoutExh = () => conditions.filter((c) => !c.name.startsWith('Exhaustion'));
  const toggleExhaustion = () => onChange(exhaustion > 0 ? withoutExh() : [...withoutExh(), { name: 'Exhaustion 1' }]);
  function adjustExhaustion(delta: number) {
    const next = Math.max(0, Math.min(6, exhaustion + delta));
    onChange(next === 0 ? withoutExh() : [...withoutExh(), { name: `Exhaustion ${next}`, rounds: exhaustionEntry?.rounds }]);
  }

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title="Conditions"
      description={name ? `Tick what applies to ${name}. A number of rounds makes it end by itself.` : 'Tick what applies. A number of rounds makes it end by itself.'}
      className="w-[min(680px,calc(100vw-2rem))]"
      data-dm="cond-picker"
      footer={<Button onClick={onClose} data-dm="cond-done">Done</Button>}
    >
      <div className="grid grid-cols-2 gap-1.5">
        {regular.map((def) => {
          const entry = conditions.find((c) => c.name === def.name);
          return (
            <Row
              key={def.name}
              def={def}
              active={!!entry}
              onToggle={() => toggle(def.name)}
              extra={entry && <Rounds label={def.name} value={entry.rounds} onChange={(v) => setRounds(def.name, v)} />}
            />
          );
        })}
        <Row
          def={exhaustionDef}
          className="col-span-2"
          active={exhaustion > 0}
          onToggle={toggleExhaustion}
          extra={exhaustion > 0 && (
            <>
              <span className="flex flex-none items-center gap-0.5" role="group" aria-label="Exhaustion level">
                <Button variant="ghost" size="icon-sm" className="size-6" aria-label="Lower exhaustion" title="Lower exhaustion" disabled={exhaustion <= 1} onClick={() => adjustExhaustion(-1)} data-dm="exh-down"><Minus /></Button>
                <span className="min-w-12 text-center text-xs font-semibold tabular-nums" data-dm="exh-level">Level {exhaustion}</span>
                <Button variant="ghost" size="icon-sm" className="size-6" aria-label="Raise exhaustion" title="Raise exhaustion" disabled={exhaustion >= 6} onClick={() => adjustExhaustion(1)} data-dm="exh-up"><Plus /></Button>
              </span>
              <Rounds label="Exhaustion" value={exhaustionEntry?.rounds} onChange={(rounds) => onChange(conditions.map((c) => (c.name.startsWith('Exhaustion') ? { ...c, rounds } : c)))} />
            </>
          )}
        />
      </div>
    </DmDialog>
  );
}
