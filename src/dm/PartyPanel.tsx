import { useState } from 'react';
import { ChevronRight, Plus, Skull, Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStore } from '../store/useStore';
import { calcEffectiveAC, type Character } from '../types/character';
import { DmDialog, SectionTitle } from './kit';
import { shell, useShell } from './shellState';
import { Avatar } from './tools/Avatar';
import { DicePanel } from './tools/DicePanel';
import { restSummary } from './tools/restRules';
import { RestsPanel } from './tools/RestsPanel';
import { useRollLog } from './tools/rollLog';
import { hpTone } from './util';

function PartyRow({ ch, selected, onOpen, onRemove }: { ch: Character; selected: boolean; onOpen: () => void; onRemove: () => void }) {
  const pct = ch.hp.max > 0 ? Math.max(0, Math.min(100, (ch.hp.current / ch.hp.max) * 100)) : 0;
  const conc = ch.spells.find((s) => s.concentration && s.active);
  return (
    <div
      className={cn(
        'group relative rounded-md border bg-secondary transition-colors hover:bg-accent',
        selected ? 'border-primary' : 'border-border',
        ch.dead && 'opacity-70',
      )}
      data-dm="party-row"
      data-name={ch.name}
    >
      <button className="flex w-full flex-col gap-1.5 px-2.5 py-2 text-left" onClick={onOpen} title={`Open ${ch.name || 'this adventurer'}'s sheet`}>
        <span className="flex w-full items-center gap-2">
          <Avatar ch={ch} />
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="flex items-center gap-1 truncate font-semibold">
              {ch.dead && <Skull className="size-3.5 text-danger" aria-label="Dead" data-dm="dead" />}
              {!ch.dead && ch.inspiration && <Star className="size-3.5 fill-primary text-primary" aria-label="Inspired" data-dm="inspired" />}
              <span className="truncate">{ch.name || 'Unnamed'}</span>
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {[ch.class, ch.race].filter(Boolean).join(' · ') || 'No class set'}
            </span>
          </span>
          <span className="text-xs text-muted-foreground" data-dm="ac">AC {calcEffectiveAC(ch)}</span>
        </span>
        <span className="flex w-full items-center gap-2">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
            <span className={cn('block h-full', ch.dead ? 'bg-muted-foreground' : hpTone(ch.hp.current, ch.hp.max))} style={{ width: `${pct}%` }} data-dm="hp-bar" />
          </span>
          <span className="text-xs tabular-nums" data-dm="hp">
            {ch.dead ? 'Dead' : `${ch.hp.current}/${ch.hp.max}`}
            {ch.hp.temp > 0 && <span className="text-sky-400"> +{ch.hp.temp}</span>}
          </span>
        </span>
        {conc && <span className="text-[11px] text-primary" data-dm="conc">Concentrating ({conc.name})</span>}
      </button>
      <button
        className="absolute top-1 right-1 hidden rounded p-0.5 text-muted-foreground group-focus-within:block group-hover:block hover:bg-destructive/20 hover:text-destructive"
        aria-label={`Remove ${ch.name || 'character'}`}
        onClick={onRemove}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

const PANELS_KEY = 'phandaLedger_dmPartyPanels';
function readPanels(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(PANELS_KEY) ?? '{}') ?? {}; } catch { return {}; }
}

/** A folding block under the party list (Rests, Dice); open or shut is remembered per browser. */
function Collapsible({ id, title, summary, children }: { id: string; title: string; summary?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => readPanels()[id] ?? false);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(PANELS_KEY, JSON.stringify({ ...readPanels(), [id]: next })); } catch { /* session only */ }
  };
  return (
    <section className="border-t border-border">
      <SectionTitle>
        <button
          type="button"
          className="flex w-full items-center gap-1.5 px-3 py-2.5 uppercase hover:text-foreground"
          aria-expanded={open}
          onClick={toggle}
          data-dm={`panel-${id}`}
        >
          <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          {title}
          {summary && <span className="ml-auto font-dmui text-xs font-normal tracking-normal normal-case tabular-nums">{summary}</span>}
        </button>
      </SectionTitle>
      {/* Kept mounted while shut, so a roll or a half-done choice is still there when it opens */}
      <div className="px-3 pb-3" hidden={!open}>{children}</div>
    </section>
  );
}

export function PartyPanel() {
  const { characters, selected, selectedId, selectCharacter, removeCharacter, addCharacter } = useStore();
  const { sheetOpen } = useShell();
  const [pendingRemove, setPendingRemove] = useState<Character | null>(null);
  const lastRoll = useRollLog()[0];

  return (
    <aside className="flex w-[260px] flex-none flex-col overflow-y-auto border-r border-border bg-card" data-dm="party">
      <div className="flex flex-col gap-2 p-3">
        <SectionTitle
          action={
            <Button variant="ghost" size="sm" onClick={() => { addCharacter(); shell.openSheet(); }} data-dm="add-adventurer">
              <Plus /> Add
            </Button>
          }
        >
          Party
        </SectionTitle>
        {characters.length === 0 && <p className="text-sm text-muted-foreground">No adventurers yet.</p>}
        {characters.map((ch) => (
          <PartyRow
            key={ch.id}
            ch={ch}
            selected={sheetOpen && ch.id === selectedId}
            onOpen={() => {
              if (sheetOpen && ch.id === selectedId) { shell.closeSheet(); return; }
              selectCharacter(ch.id);
              shell.openSheet();
            }}
            onRemove={() => setPendingRemove(ch)}
          />
        ))}
      </div>

      <div className="mt-auto">
        <Collapsible id="rests" title="Rests" summary={restSummary(selected)}>
          <RestsPanel />
        </Collapsible>
        <Collapsible id="dice" title="Dice" summary={lastRoll && <>Last <span className="font-semibold text-foreground">{lastRoll.value}</span></>}>
          <DicePanel />
        </Collapsible>
      </div>

      <DmDialog
        open={!!pendingRemove}
        onOpenChange={(o) => { if (!o) setPendingRemove(null); }}
        title={`Remove ${pendingRemove?.name || 'this character'}?`}
        description="They leave the party for good. This cannot be undone."
        className="w-[min(420px,calc(100vw-2rem))]"
        data-dm="remove-adventurer"
        footer={
          <>
            <Button variant="outline" onClick={() => setPendingRemove(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { if (pendingRemove) removeCharacter(pendingRemove.id); setPendingRemove(null); }}>
              Remove
            </Button>
          </>
        }
      />
    </aside>
  );
}
