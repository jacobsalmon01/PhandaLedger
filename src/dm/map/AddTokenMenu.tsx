/** Add token menu: party members (linked), enemies from the combat board, custom tokens. */
import { useState } from 'react';
import { Check as CheckIcon, ChevronDown, PersonStanding } from 'lucide-react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStore } from '../../store/useStore';
import { useBattleMapStore } from '../../store/useBattleMapStore';
import { mapCommands, setMapUi, useMapUiField } from '../../store/useMapUi';
import type { InitiativeEntry } from '../../types/initiative';
import { Check, Field, Hint, Segmented, SectionTitle, Stepper, TextInput, ListRow } from '../kit';
import { FieldGroup, MapPanel, Swatches } from './MapPanel';
import { NPC_TOKEN_COLOR, PC_TOKEN_COLORS, TOKEN_COLORS, TOKEN_SIZES } from './constants';

const sizeOptions = TOKEN_SIZES.map((s) => ({ value: String(s.size), label: s.label, title: s.title ?? s.label }));

function Dot({ color, children }: { color: string; children: React.ReactNode }) {
  return <span className="grid size-6 flex-none place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: color }}>{children}</span>;
}

function EnemyRow({ entry, placed, hidden }: { entry: InitiativeEntry; placed: boolean; hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState('1');
  const [spawnHidden, setSpawnHidden] = useState(hidden);
  return (
    <div className={cn('rounded-md', open && 'bg-secondary')} data-dm="add-enemy" data-name={entry.name}>
      <div className="flex items-center gap-1">
        <ListRow
          disabled={placed}
          onClick={() => mapCommands.addNpcToken(entry, { hidden, size: 1 })}
          title={placed ? 'Already on the map' : `Place ${entry.name}${hidden ? ' (hidden from players)' : ''}`}
          className="min-w-0 flex-1"
        >
          <Dot color={NPC_TOKEN_COLOR}>{(entry.name || '?')[0].toUpperCase()}</Dot>
          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
          {(entry.maxHp ?? 0) > 0 && <span className="text-xs text-muted-foreground tabular-nums">{entry.hp ?? 0}/{entry.maxHp} HP</span>}
          {placed && <span className="flex items-center gap-1 text-xs text-muted-foreground"><CheckIcon className="size-3.5" /> On map</span>}
        </ListRow>
        {!placed && (
          <Button
            variant="ghost" size="icon-sm"
            aria-expanded={open}
            aria-label={`Spawn options for ${entry.name}`}
            title="Spawn options — size and visibility"
            onClick={() => { if (!open) { setSize('1'); setSpawnHidden(hidden); } setOpen(!open); }}
          >
            <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
          </Button>
        )}
      </div>
      {open && !placed && (
        <div className="flex flex-col gap-2 px-2 pt-1 pb-2">
          <Segmented size="sm" aria-label="Size" value={size} onChange={setSize} options={sizeOptions} />
          <div className="flex items-center justify-between gap-2">
            <Check checked={spawnHidden} onChange={setSpawnHidden}>Hidden from players</Check>
            <Button size="sm" onClick={() => { mapCommands.addNpcToken(entry, { hidden: spawnHidden, size: Number(size) }); setOpen(false); }}>Place</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddTokenPanel() {
  const { characters, initiative } = useStore();
  const { tokens } = useBattleMapStore();
  const [label, setLabel] = useState('');
  const [color, setColor] = useState(TOKEN_COLORS[1].hex);
  const [size, setSize] = useState('1');
  const [count, setCount] = useState(1);
  const [hidden, setHidden] = useState(false);
  const npcEntries = initiative.filter((e) => e.type === 'npc');
  const placedChars = new Set(tokens.filter((t) => t.characterId).map((t) => t.characterId));
  const placedEntries = new Set(tokens.filter((t) => t.initiativeEntryId).map((t) => t.initiativeEntryId));
  const prefix = (label || '?').toUpperCase().slice(0, 2);

  function place() {
    mapCommands.addCustomTokens({ label: label || '?', color, size: Number(size), count, hidden });
    setLabel('');
  }

  return (
    <>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
      {characters.length > 0 && (
        <section className="flex flex-col gap-1" data-dm="add-party">
          <SectionTitle>Party</SectionTitle>
          {characters.map((ch, i) => {
            const placed = placedChars.has(ch.id);
            return (
              <ListRow key={ch.id} disabled={placed} onClick={() => mapCommands.addPartyToken(ch)} data-name={ch.name}>
                <Dot color={PC_TOKEN_COLORS[i % PC_TOKEN_COLORS.length].hex}>{(ch.name || '?')[0].toUpperCase()}</Dot>
                <span className="min-w-0 flex-1 truncate">{ch.name || 'Unnamed'}</span>
                {placed && <span className="flex items-center gap-1 text-xs text-muted-foreground"><CheckIcon className="size-3.5" /> On map</span>}
              </ListRow>
            );
          })}
        </section>
      )}

      {npcEntries.length > 0 && (
        <section className="flex flex-col gap-1 border-t border-border pt-3" data-dm="add-enemies">
          <SectionTitle>Enemies on the combat board</SectionTitle>
          {npcEntries.map((e) => <EnemyRow key={e.id} entry={e} placed={placedEntries.has(e.id)} hidden={hidden} />)}
        </section>
      )}

      <section className={cn('flex flex-col gap-2.5', (characters.length > 0 || npcEntries.length > 0) && 'border-t border-border pt-3')} data-dm="add-custom">
        <SectionTitle>Custom token</SectionTitle>
        <div className="grid grid-cols-[1fr_auto] items-end gap-3">
          <Field label={count > 1 ? 'Prefix' : 'Label'}>
            <TextInput
              placeholder={count > 1 ? 'Prefix (e.g. O)' : 'Label…'}
              value={label}
              maxLength={count > 1 ? 2 : 4}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') place(); }}
            />
          </Field>
          <FieldGroup label="Count">
            <span className="flex h-8 items-center"><Stepper label="count" value={count} min={1} max={20} onChange={setCount} /></span>
          </FieldGroup>
        </div>
        {count > 1 && <Hint className="-mt-1">Numbered {prefix}1 … {prefix}{count}</Hint>}
        <FieldGroup label="Colour"><Swatches colors={TOKEN_COLORS} value={color} onChange={setColor} /></FieldGroup>
        <FieldGroup label="Size"><Segmented size="sm" aria-label="Size" value={size} onChange={setSize} options={sizeOptions} /></FieldGroup>
      </section>
      </div>

      <div className="flex flex-none items-center justify-between gap-2 border-t border-border px-3 py-2.5">
        <Check checked={hidden} onChange={setHidden} title="Custom tokens and enemies placed with one click start hidden">Hidden from players</Check>
        <Button size="sm" onClick={place} data-dm="place-custom">{count > 1 ? `Place ${count} tokens` : 'Place token'}</Button>
      </div>
    </>
  );
}

/** The toolbar's Add token button and its menu (also opened with T). */
export function AddTokenButton({ disabled }: { disabled?: boolean }) {
  const [open] = useMapUiField('showAddMenu');
  return (
    <Popover open={open && !disabled} onOpenChange={(o) => setMapUi(o ? { showAddMenu: true, showAoeMenu: false } : { showAddMenu: false })}>
      <PopoverTrigger asChild>
        <Button variant={open ? 'secondary' : 'outline'} size="sm" disabled={disabled} data-dm="add-token" title="Add token (T)">
          <PersonStanding className="max-[1599px]:hidden" /> Add token <ChevronDown className="size-3" />
        </Button>
      </PopoverTrigger>
      <MapPanel aria-label="Add token" data-dm="add-token-menu" className="w-[330px] gap-0 overflow-hidden p-0">
        <AddTokenPanel />
      </MapPanel>
    </Popover>
  );
}
