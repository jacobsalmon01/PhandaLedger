import { useState } from 'react';
import { Check as CheckIcon, Dices, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DmDialog, Hint } from '../kit';
import { DieFace } from './DieFace';
import { useD20, type SheetProps } from './shared';

type Outcome = 'nat20' | 'nat1' | 'success' | 'failure';

const VERDICT: Record<Outcome, string> = {
  nat20: 'Natural 20 — back on their feet at 1 HP',
  nat1: 'Natural 1 — two failures',
  success: 'Success — holding on',
  failure: 'Failure — slipping away',
};

function Pips({ label, filled, kind }: { label: string; filled: number; kind: 'success' | 'failure' }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-20 text-sm text-muted-foreground">{label}</span>
      <span className="flex gap-1.5" role="img" aria-label={`${filled} of 3 ${label.toLowerCase()}`}>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            data-dm="death-pip"
            data-kind={kind}
            data-filled={i < filled}
            className={cn(
              'size-4 rounded-full border-2',
              i < filled
                ? kind === 'success' ? 'border-ok bg-ok' : 'border-danger bg-danger'
                : 'border-border bg-background',
            )}
          />
        ))}
      </span>
    </div>
  );
}

/** Death saving throws at 0 HP: roll, DM overrides, and the running tally. */
export function DeathSaveDialog({ ch, updateSelected, onDismiss }: SheetProps & { onDismiss: () => void }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const saves = ch.deathSaves ?? { successes: 0, failures: 0 };
  const isDead = saves.failures >= 3;
  const isStable = saves.successes >= 3;

  function addSuccess(count = 1) {
    updateSelected((c) => {
      const n = Math.min(3, (c.deathSaves?.successes ?? 0) + count);
      return {
        ...c,
        hp: n >= 3 ? { ...c.hp, current: 1 } : c.hp,
        deathSaves: n >= 3 ? { successes: 0, failures: 0 } : { successes: n, failures: c.deathSaves?.failures ?? 0 },
      };
    });
  }

  function addFailure(count = 1) {
    updateSelected((c) => {
      const n = Math.min(3, (c.deathSaves?.failures ?? 0) + count);
      return { ...c, deathSaves: { successes: c.deathSaves?.successes ?? 0, failures: n }, dead: n >= 3 ? true : (c.dead ?? false) };
    });
  }

  const die = useD20((roll) => {
    if (roll === 20) {
      setOutcome('nat20');
      updateSelected((c) => ({ ...c, hp: { ...c.hp, current: 1 }, deathSaves: { successes: 0, failures: 0 } }));
    } else if (roll === 1) { setOutcome('nat1'); addFailure(2); }
    else if (roll >= 10) { setOutcome('success'); addSuccess(1); }
    else { setOutcome('failure'); addFailure(1); }
  });
  const { phase } = die;
  // A third success or failure only shows its verdict once the DM is back on the choice
  const terminal = (isDead || isStable) && phase === 'choose';
  const name = ch.name || 'The character';

  const title = terminal ? (isDead ? 'Character Slain' : 'Stabilized') : 'Death Saving Throws';
  const description = terminal
    ? isDead ? `${name} has succumbed to their wounds.` : `${name} is unconscious but breathing steadily.`
    : `${name} is dying — roll to survive.`;

  const good = outcome === 'nat20' || outcome === 'success';

  let footer: React.ReactNode;
  if (phase === 'result') {
    footer = <Button onClick={() => { setOutcome(null); die.reset(); }} data-dm="death-continue">Continue</Button>;
  } else if (terminal && isDead) {
    footer = <Button onClick={onDismiss}>Close</Button>;
  } else if (terminal) {
    footer = (
      <>
        <Button variant="outline" onClick={() => { updateSelected((c) => ({ ...c, deathSaves: { successes: 0, failures: 0 } })); die.reset(); }}>Reset saves</Button>
        <Button onClick={onDismiss}>Dismiss</Button>
      </>
    );
  } else {
    const busy = phase !== 'choose';
    footer = (
      <>
        <Button variant="outline" disabled={busy} onClick={() => addFailure(1)} title="DM override: add a failure" data-dm="death-failure"><X /> Add failure</Button>
        <Button variant="outline" disabled={busy} onClick={() => addSuccess(1)} title="DM override: add a success" data-dm="death-success"><CheckIcon /> Add success</Button>
        <Button disabled={busy} onClick={die.roll} data-dm="death-roll"><Dices /> Roll d20</Button>
      </>
    );
  }

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onDismiss(); }}
      dismissable={phase === 'choose' && !terminal}
      title={title}
      description={description}
      footer={footer}
      className="w-[min(460px,calc(100vw-2rem))]"
      data-dm="death-save"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Pips label="Successes" filled={saves.successes} kind="success" />
            <Pips label="Failures" filled={saves.failures} kind="failure" />
          </div>
          {phase !== 'choose' && (
            <span data-dm={phase === 'result' ? 'death-result' : undefined}>
              <DieFace
                phase={phase}
                face={die.face}
                tone={phase === 'result' ? (good ? 'ok' : 'danger') : undefined}
                label="d20"
                data-dm={phase === 'result' ? 'death-result-num' : undefined}
              />
            </span>
          )}
        </div>
        {phase === 'result' && outcome && (
          <p className={cn('text-sm font-semibold', good ? 'text-ok' : 'text-danger')} data-dm="death-verdict">{VERDICT[outcome]}</p>
        )}
        {terminal && (
          <p className="text-sm">
            {isDead
              ? `The last breath has been drawn. ${name} is gone.`
              : 'No longer in danger of dying. A long rest will restore consciousness.'}
          </p>
        )}
        {!terminal && phase === 'choose' && <Hint>10 or more succeeds · a natural 20 revives at 1 HP · a natural 1 counts as two failures.</Hint>}
      </div>
    </DmDialog>
  );
}
