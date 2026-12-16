/**
 * Rests: the panel in the party column (status and the two rest buttons for
 * the selected adventurer) and the dialogs a rest opens (who rests, hit dice,
 * when the long rest began). The dialogs follow shell state ('rest-short',
 * 'rest-long'), so the palette can start a rest too.
 */
import { useState } from 'react';
import { AlertTriangle, Moon, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStore } from '../../store/useStore';
import type { Character } from '../../types/character';
import { DmDialog, Field, Hint, TextInput } from '../kit';
import { shell, useShell } from '../shellState';
import { Avatar } from './Avatar';
import { SR_MAX, canShortRest, formatRestLabel, hoursUntilLongRest, nowHHMM, timestampFromTime, useMinuteClock } from './restRules';
import { ShortRestDialog } from './ShortRestDialog';

type Scope = 'character' | 'party';

/** Short-rest dots: filled for each one left. */
function Pips({ left }: { left: number }) {
  return (
    <span className="flex gap-1" aria-label={`${left} of ${SR_MAX} short rests left`} data-dm="sr-pips">
      {Array.from({ length: SR_MAX }).map((_, i) => (
        <span key={i} className={cn('size-2 rounded-full border border-primary', i < left ? 'bg-primary' : 'bg-transparent opacity-50')} />
      ))}
    </span>
  );
}

export function RestsPanel() {
  const { selected } = useStore();
  const now = useMinuteClock();
  if (!selected) return <Hint>Pick an adventurer in the party list to rest them, or the whole party.</Hint>;
  const left = SR_MAX - (selected.shortRestsUsed ?? 0);
  const wait = hoursUntilLongRest(selected, Math.max(now, selected.lastLongRestTimestamp ?? 0));
  const name = selected.name || 'Unnamed';
  return (
    <div className="flex flex-col gap-2" data-dm="rests">
      <Hint>For <span className="font-medium text-foreground">{name}</span>, or the whole party.</Hint>
      <div className="flex items-center gap-2 rounded-md border border-border bg-secondary px-2.5 py-2">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">Short rest</span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Pips left={left} /> {left > 0 ? `${left} of ${SR_MAX} left` : 'None left today'}
          </span>
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => shell.open('rest-short')}
          disabled={left <= 0}
          title={left <= 0 ? 'No short rests left: take a long rest' : `Take a short rest (${left} of ${SR_MAX} left)`}
          data-dm="rest-short"
        >
          Short rest
        </Button>
      </div>
      <div className="flex items-center gap-2 rounded-md border border-border bg-secondary px-2.5 py-2">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">Long rest</span>
          <span className="text-xs text-muted-foreground" data-dm="long-rest-status">
            {selected.lastLongRestAt ? `Last began ${selected.lastLongRestAt}` : 'None taken yet'}
            {wait > 0 && <span className="block text-warn">Ready again in {wait} h</span>}
          </span>
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => shell.open('rest-long')}
          title="Long rest: restores spell slots and resources, resets short rests"
          data-dm="rest-long"
        >
          Long rest
        </Button>
      </div>
    </div>
  );
}

// ── Dialogs ──

function ScopeDialog({ type, selected, partySize, eligible, onChoose, onCancel }: {
  type: 'short' | 'long'; selected: Character; partySize: number; eligible: number; onChoose: (s: Scope) => void; onCancel: () => void;
}) {
  const choice = 'flex w-full items-center gap-3 rounded-md border border-border bg-secondary px-3 py-2.5 text-left hover:border-primary hover:bg-accent';
  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onCancel(); }}
      title={type === 'short' ? 'Short rest' : 'Long rest'}
      description="Who is resting?"
      className="w-[min(420px,calc(100vw-2rem))]"
      data-dm="rest-scope"
      footer={<Button variant="outline" onClick={onCancel}>Cancel</Button>}
    >
      <div className="flex flex-col gap-2">
        <button type="button" className={choice} onClick={() => onChoose('character')} data-dm="rest-scope-choice" data-scope="character">
          <Avatar ch={selected} />
          <span className="flex flex-col leading-tight">
            <span className="font-medium">{selected.name || 'Unnamed'}</span>
            <span className="text-xs text-muted-foreground">The selected adventurer only</span>
          </span>
        </button>
        <button type="button" className={choice} onClick={() => onChoose('party')} data-dm="rest-scope-choice" data-scope="party">
          <span className="grid size-7 flex-none place-items-center rounded-full bg-accent"><Users className="size-4" /></span>
          <span className="flex flex-col leading-tight">
            <span className="font-medium">Entire party</span>
            <span className="text-xs text-muted-foreground">{eligible === partySize ? `All ${partySize} adventurers` : `${eligible} of ${partySize} can rest (two short rests a day, not while dead)`}</span>
          </span>
        </button>
      </div>
    </DmDialog>
  );
}

function LongRestDialog({ scope, selected, onConfirm, onCancel }: {
  scope: Scope; selected: Character; onConfirm: (label: string, ts: number) => void; onCancel: () => void;
}) {
  const [time, setTime] = useState(nowHHMM);
  const ts = timestampFromTime(time);
  const name = selected.name || 'Character';
  const wait = scope === 'character' && !isNaN(ts) ? hoursUntilLongRest(selected, ts) : 0;
  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onCancel(); }}
      title="Long rest"
      description={scope === 'party' ? 'When did the party bed down?' : `When did ${name} bed down?`}
      className="w-[min(440px,calc(100vw-2rem))]"
      data-dm="long-rest"
      footer={
        <>
          <Button variant="outline" onClick={onCancel} data-dm="rest-cancel">Cancel</Button>
          <Button onClick={() => onConfirm(formatRestLabel(time), ts)} disabled={isNaN(ts)} data-dm="rest-confirm">
            <Moon /> {wait > 0 ? 'Rest anyway' : scope === 'party' ? 'Rest the party' : 'Take long rest'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Rest began at" className="w-40">
          <TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} data-dm="rest-time" />
        </Field>
        {wait > 0 && (
          <p className="flex gap-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn" role="alert" data-dm="rest-warning">
            <AlertTriangle className="mt-0.5 size-4 flex-none" />
            <span>Only {wait} h until full rest is available. {name} has not recovered yet.</span>
          </p>
        )}
        <Hint>
          Restores spell slots and resources and resets short rests
          {scope === 'party' ? ' for everyone' : ''}. Hit points are not changed.
        </Hint>
      </div>
    </DmDialog>
  );
}

/** The rest flow for the open 'rest-short' / 'rest-long' dialog: who, then hit dice or time. */
function RestFlow({ type }: { type: 'short' | 'long' }) {
  const { selected, characters, shortRestWithHP, shortRestAllWithHP, longRest, longRestAll } = useStore();
  const partySize = characters.length;
  // With one adventurer there is nobody else to ask about
  const [scope, setScope] = useState<Scope | null>(partySize <= 1 ? 'character' : null);
  // Who rests is fixed when the hit-dice table opens (HP changes must not reshuffle it)
  const [resting, setResting] = useState<Character[] | null>(
    partySize <= 1 && type === 'short' && selected ? [selected] : null,
  );
  const close = () => shell.close();
  if (!selected) return null;

  const choose = (s: Scope) => {
    setScope(s);
    if (type === 'short') setResting(s === 'character' ? [selected] : characters.filter(canShortRest));
  };

  if (!scope) return <ScopeDialog type={type} selected={selected} partySize={partySize} eligible={type === 'short' ? characters.filter(canShortRest).length : partySize} onChoose={choose} onCancel={close} />;

  if (type === 'short') {
    return (
      <ShortRestDialog
        characters={resting ?? []}
        onCancel={close}
        onConfirm={(gains) => {
          if (scope === 'party') shortRestAllWithHP(gains);
          else shortRestWithHP(gains[selected.id] ?? 0);
          close();
        }}
      />
    );
  }
  return (
    <LongRestDialog
      scope={scope}
      selected={selected}
      onCancel={close}
      onConfirm={(label, ts) => {
        if (scope === 'character') longRest(label, ts); else longRestAll(label, ts);
        close();
      }}
    />
  );
}

export function RestDialogs() {
  const { dialog } = useShell();
  if (dialog === 'rest-short') return <RestFlow key="short" type="short" />;
  if (dialog === 'rest-long') return <RestFlow key="long" type="long" />;
  return null;
}
