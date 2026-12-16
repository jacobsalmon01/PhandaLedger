import { useState } from 'react';
import { Plus, Skull, Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useStore } from '../store/useStore';
import { calcEffectiveAC, type Character } from '../types/character';
import { DiceRoller } from '../components/DiceRoller';
import { RestsSection } from '../components/RestsSection';
import { shell, useShell } from './shellState';
import { hpTone } from './util';

function Initials({ ch }: { ch: Character }) {
  if (ch.portrait) {
    return (
      <span className="relative size-7 flex-none overflow-hidden rounded-full border border-border">
        <img
          src={ch.portrait}
          alt=""
          className="absolute inset-0 size-full max-w-none object-cover"
          style={{
            transform: `translate(${ch.portraitCrop.offsetX * 100}%, ${ch.portraitCrop.offsetY * 100}%) scale(${ch.portraitCrop.scale})`,
          }}
        />
      </span>
    );
  }
  return (
    <span className="grid size-7 flex-none place-items-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground">
      {(ch.name || '?').slice(0, 2).toUpperCase()}
    </span>
  );
}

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
          <Initials ch={ch} />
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

function Collapsible({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-t border-border">
      <button
        className="dm-head flex w-full items-center justify-between px-3 py-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {title}<span aria-hidden>{open ? '−' : '+'}</span>
      </button>
      {open && <div className="dm-legacy-host px-2 pb-3">{children}</div>}
    </section>
  );
}

export function PartyPanel() {
  const { characters, selectedId, selectCharacter, removeCharacter, addCharacter } = useStore();
  const { sheetOpen } = useShell();
  const [pendingRemove, setPendingRemove] = useState<Character | null>(null);

  return (
    <aside className="flex w-[260px] flex-none flex-col overflow-y-auto border-r border-border bg-card" data-dm="party">
      <div className="flex flex-col gap-2 p-3">
        <div className="flex items-center justify-between">
          <h2 className="dm-head text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Party</h2>
          <Button variant="ghost" size="sm" onClick={() => { addCharacter(); shell.openSheet(); }} data-dm="add-adventurer">
            <Plus /> Add
          </Button>
        </div>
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
        <Collapsible title="Rests">
          <RestsSection embedded />
        </Collapsible>
        <Collapsible title="Dice">
          <DiceRoller embedded />
        </Collapsible>
      </div>

      <Dialog open={!!pendingRemove} onOpenChange={(o) => { if (!o) setPendingRemove(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {pendingRemove?.name || 'this character'}?</DialogTitle>
            <DialogDescription>They leave the party for good. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingRemove(null)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => { if (pendingRemove) removeCharacter(pendingRemove.id); setPendingRemove(null); }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
