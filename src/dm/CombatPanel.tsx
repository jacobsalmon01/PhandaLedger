import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Focus, Minus, Play, Plus, Skull, Tags, Trash2, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useStore } from '../store/useStore';
import { useCombatUi, combatUi } from '../store/useCombatUi';
import { useBattleMapStore } from '../store/useBattleMapStore';
import { setMapUi, mapCommands, useMapUi } from '../store/useMapUi';
import { npcNameSeries, type InitiativeEntry } from '../types/initiative';
import { getConditionDef, type ConditionEntry } from '../types/conditions';
import { calcEffectiveAC, type Character } from '../types/character';
import { ConditionPicker } from '../components/ConditionPicker';
import { NumericInput } from '../components/NumericInput';
import { entryDisplayName, useTurnBannerBroadcast } from '../components/combatShared';
import { uuid } from '../utils/uuid';
import { turnUnits, unitOf } from './combatGroups';
import { nextTurn } from './turns';
import { hpTone, tickCondition } from './util';
import { Check, Chip, Field, ListRow, Meter, SectionTitle, TextInput } from './kit';

function CondChips({ conditions, onTick }: { conditions: ConditionEntry[]; onTick: (name: string) => void }) {
  return (
    <>
      {conditions.map((c) => {
        const def = getConditionDef(c);
        if (!def) return null;
        const isExh = c.name.startsWith('Exhaustion ');
        const label = `${isExh ? `EXH${c.name.split(' ')[1]}` : def.abbr}${c.rounds !== undefined ? `·${c.rounds}` : ''}`;
        const title = c.rounds !== undefined ? `${c.name} (${c.rounds} rnd): click to tick a round` : c.name;
        const tone = def.tier === 'danger' ? 'danger' : 'default';
        return c.rounds !== undefined ? (
          <button key={c.name} type="button" title={title} onClick={() => onTick(c.name)} data-dm="cond-chip">
            <Chip tone={tone} className="px-1.5 text-[10px] leading-4 tabular-nums hover:bg-accent">{label}</Chip>
          </button>
        ) : (
          <Chip key={c.name} tone={tone} className="px-1.5 text-[10px] leading-4" title={title} data-dm="cond-chip">{label}</Chip>
        );
      })}
    </>
  );
}

function linkedTokenId(entry: InitiativeEntry, tokens: { id: string; characterId?: string; initiativeEntryId?: string }[]): string | null {
  const t = tokens.find((x) => (entry.characterId ? x.characterId === entry.characterId : x.initiativeEntryId === entry.id));
  return t?.id ?? null;
}

function Row({ entry, leaderId, ch, indent, active, selected, onSelect }: {
  entry: InitiativeEntry; leaderId: string; ch: Character | undefined; indent: boolean; active: boolean; selected: boolean; onSelect: () => void;
}) {
  const { updateInitiativeEntry, removeInitiativeEntry, updateCharacter, updateNpcHp, updateNpcConditions } = useStore();
  const { characters } = useStore();
  const [picker, setPicker] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  const isPc = !!ch;
  const hp = isPc ? ch!.hp.current : entry.hp;
  const max = isPc ? ch!.hp.max : entry.maxHp;
  const tracked = hp !== undefined && max !== undefined && max > 0;
  const down = tracked && hp! <= 0;
  const conditions = isPc ? ch!.conditions : entry.conditions ?? [];
  const conc = isPc ? ch!.spells.find((s) => s.concentration && s.active) : undefined;
  const name = entryDisplayName(entry, characters);

  function step(e: React.MouseEvent, sign: 1 | -1) {
    const d = (e.shiftKey ? 5 : 1) * sign;
    if (isPc) updateCharacter(ch!.id, (c) => ({ ...c, hp: { ...c.hp, current: Math.max(0, Math.min(c.hp.max, c.hp.current + d)) } }));
    else if (tracked) updateNpcHp(entry.id, Math.max(0, Math.min(max!, hp! + d)));
  }
  function setConds(next: ConditionEntry[]) {
    if (isPc) updateCharacter(ch!.id, (c) => ({ ...c, conditions: next }));
    else updateNpcConditions(entry.id, next);
  }

  return (
    <div
      ref={ref}
      className={cn(
        'group relative rounded-md border px-1.5 py-1',
        selected ? 'border-primary' : 'border-transparent',
        active ? 'bg-primary/15' : 'hover:bg-accent/60',
        down && 'opacity-55',
      )}
      data-dm="combat-row"
      data-name={name}
      data-active={active || undefined}
      data-selected={selected || undefined}
    >
      <div className="flex items-center gap-1.5">
        {indent ? <span className="w-9" /> : (
          <NumericInput
            className="w-9 rounded border border-transparent bg-transparent px-0.5 text-right font-bold tabular-nums hover:border-input focus:border-input"
            value={entry.initiative}
            onCommit={(v) => updateInitiativeEntry(entry.id, v)}
            aria-label={`Initiative for ${name}`}
          />
        )}
        <span className="w-1 self-stretch rounded" style={{ background: isPc ? 'var(--primary)' : 'var(--danger)' }} />
        <button type="button" className="flex min-w-0 flex-1 flex-col gap-1 text-left" onClick={onSelect} onDoubleClick={() => combatUi.setActiveId(leaderId)} title="Select on the map (double-click: make it their turn)">
          <span className="flex items-baseline gap-1.5">
            <span className="truncate font-semibold">{name}</span>
            {entry.type === 'npc' && down && <Skull className="size-3 flex-none text-danger" />}
            {conc && <span className="flex min-w-0 items-center gap-1 truncate text-[11px] text-primary" data-dm="row-conc" title={`Concentrating: ${conc.name}`}><Focus className="size-3 flex-none" />{conc.name}</span>}
          </span>
          {tracked && <Meter value={hp!} max={max!} tone={hpTone(hp!, max!)} className="h-1" />}
        </button>
        {tracked ? (
          <span className="flex items-center gap-0.5">
            <button type="button" className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`${name} HP down (Shift: 5)`} title="HP −1 (Shift: −5)" onClick={(e) => step(e, -1)}><Minus className="size-3" /></button>
            <span className={cn('w-12 text-center text-xs tabular-nums', down && 'text-muted-foreground')} data-dm="row-hp">{down ? 'Down' : `${hp}/${max}`}</span>
            <button type="button" className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`${name} HP up (Shift: 5)`} title="HP +1 (Shift: +5)" onClick={(e) => step(e, 1)}><Plus className="size-3" /></button>
          </span>
        ) : <span className="w-[76px] text-center text-xs text-muted-foreground">no HP</span>}
        <span className="w-9 text-right text-[11px] text-muted-foreground group-focus-within:hidden group-hover:hidden">{isPc ? `AC ${calcEffectiveAC(ch!)}` : ''}</span>
        <span className="hidden items-center group-focus-within:flex group-hover:flex">
          <button type="button" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" title="Conditions" onClick={() => setPicker((v) => !v)} aria-label={`Conditions for ${name}`} data-dm="row-cond-add"><Tags className="size-3" /></button>
          <button type="button" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`Make it ${name}'s turn`} title="Make it their turn" onClick={() => combatUi.setActiveId(leaderId)} data-dm="row-activate"><Play className="size-3" /></button>
          <button type="button" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive" title="Remove from combat" aria-label={`Remove ${name} from combat`} onClick={() => removeInitiativeEntry(entry.id)} data-dm="row-remove"><X className="size-3" /></button>
        </span>
      </div>
      <div className="relative ml-[46px] flex flex-wrap items-center gap-1">
        {conditions.length > 0 && <span className="flex flex-wrap gap-1 pt-0.5"><CondChips conditions={conditions} onTick={(n) => setConds(tickCondition(conditions, n))} /></span>}
        {picker && (
          <div className="dm-legacy-host absolute top-5 left-0 z-30">
            <ConditionPicker conditions={conditions} onChange={setConds} onClose={() => setPicker(false)} />
          </div>
        )}
      </div>
    </div>
  );
}

function AddCombatants() {
  const { characters, initiative, addInitiativeEntry } = useStore();
  const [name, setName] = useState('');
  const [init, setInit] = useState('');
  const [count, setCount] = useState('');
  const [hp, setHp] = useState('');
  const used = new Set(initiative.filter((e) => e.characterId).map((e) => e.characterId));
  const available = characters.filter((c) => !used.has(c.id));

  const addPc = (ch: Character) => addInitiativeEntry({ id: uuid(), name: ch.name || 'Unnamed', initiative: 0, type: 'pc', characterId: ch.id });
  function addReinforcements() {
    const n = name.trim();
    if (!n) return;
    const max = parseInt(hp, 10) || 0;
    for (const entryName of npcNameSeries(initiative, n, Math.max(1, parseInt(count, 10) || 1))) {
      addInitiativeEntry({ id: uuid(), name: entryName, initiative: parseInt(init, 10) || 0, type: 'npc', ...(max > 0 ? { hp: max, maxHp: max } : {}) });
    }
    setName(''); setInit(''); setCount(''); setHp('');
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-dm="combat-add"><UserPlus /> Add</Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="flex w-80 flex-col gap-3 p-3 text-sm shadow-xl" data-dm="combat-add-panel">
        <section className="flex flex-col gap-1.5">
          <SectionTitle
            action={<Button size="sm" variant="outline" onClick={() => available.forEach(addPc)} disabled={available.length === 0} data-dm="add-all-pcs">Add all{available.length ? ` ${available.length}` : ''}</Button>}
          >
            Party
          </SectionTitle>
          {available.length === 0 && <p className="text-xs text-muted-foreground">Every adventurer is on the board.</p>}
          <div className="flex flex-col gap-0.5">
            {available.map((c) => (
              <ListRow key={c.id} onClick={() => addPc(c)} aria-label={`Add ${c.name || 'Unnamed'} to combat`}>
                <Plus className="size-3.5 text-muted-foreground" />
                <span className="flex-1 truncate">{c.name || 'Unnamed'}</span>
                <span className="text-xs text-muted-foreground">{c.class}</span>
              </ListRow>
            ))}
          </div>
        </section>
        <form className="flex flex-col gap-2.5 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); addReinforcements(); }} data-dm="reinforcements">
          <SectionTitle>Enemies</SectionTitle>
          <Field label="Name"><TextInput placeholder="Goblin" aria-label="Enemy name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Initiative"><TextInput type="number" aria-label="Initiative" value={init} onChange={(e) => setInit(e.target.value)} /></Field>
            <Field label="Count"><TextInput type="number" min={1} placeholder="1" aria-label="Count" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
            <Field label="Max HP"><TextInput type="number" placeholder="—" aria-label="Max HP" value={hp} onChange={(e) => setHp(e.target.value)} /></Field>
          </div>
          <p className="text-xs text-muted-foreground">Numbered automatically: Goblin 1, Goblin 2…</p>
          <div className="flex justify-end">
            <Button size="sm" type="submit" disabled={!name.trim()}>Add enemies</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function CombatPanel() {
  const { characters, initiative, clearDeadNpcs } = useStore();
  const { activeId, round } = useCombatUi();
  const { tokens } = useBattleMapStore();
  const { selectedTokenId, battleMode, mapLoaded } = useMapUi();
  useTurnBannerBroadcast();

  const units = turnUnits(initiative);
  const activeUnit = unitOf(units, activeId);
  const selectedToken = tokens.find((t) => t.id === selectedTokenId);
  const hasDeadNpc = initiative.some((e) => e.type === 'npc' && e.maxHp !== undefined && (e.hp ?? 0) <= 0);

  function select(entry: InitiativeEntry) {
    const id = linkedTokenId(entry, tokens);
    setMapUi({ selectedTokenId: id, groupIds: [], selectedTemplateId: null, selectedLightSourceId: null });
    if (id) mapCommands.focusToken(id);
  }
  const isSelected = (e: InitiativeEntry) => !!selectedToken && (e.characterId ? selectedToken.characterId === e.characterId : selectedToken.initiativeEntryId === e.id);

  return (
    <section className="flex min-h-0 flex-col border-b border-border" data-dm="combat">
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2 whitespace-nowrap">
        <SectionTitle className="min-w-0 flex-1 truncate">Combat · Round <span className="tabular-nums" data-dm="combat-round">{round}</span></SectionTitle>
        <Check
          className="text-xs text-muted-foreground"
          title="Battle mode: party moves are limited to their speed and wait for confirmation"
          checked={battleMode}
          disabled={!mapLoaded}
          onChange={(v) => { setMapUi({ battleMode: v }); if (!v) mapCommands.cancelMove(); }}
          data-dm="battle-mode"
        >
          Limit moves
        </Check>
        <Button variant="ghost" size="icon-sm" aria-label="Previous turn" onClick={() => nextTurn(-1)} disabled={!initiative.length}><ChevronLeft /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Next turn" onClick={() => nextTurn(1)} disabled={!initiative.length}><ChevronRight /></Button>
        {hasDeadNpc && <Button variant="ghost" size="sm" onClick={() => clearDeadNpcs()} title="Remove enemies at 0 HP" data-dm="clear-dead" aria-label="Clear dead"><Trash2 /> Dead</Button>}
        <AddCombatants />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" data-dm="combat-list">
        {units.length === 0 && <p className="px-1 pb-2 text-sm text-muted-foreground">No one in combat yet. Use Add for the party and enemies, or add tokens from the map.</p>}
        {units.map((u) => (
          <div key={u.leaderId} data-dm={u.group ? 'combat-group' : undefined} className={cn(u.group && 'rounded-md', u.group && activeUnit === u && 'bg-primary/10')}>
            {u.group && (
              <div className="flex items-center gap-2 px-1.5 pt-1.5 text-xs text-muted-foreground" data-dm="group-header">
                <span className="w-9 text-right font-bold text-foreground tabular-nums">{u.group.initiative}</span>
                <span className="font-semibold text-foreground">{u.group.name}</span>
                <span>· group of {u.group.count}, shared turn</span>
              </div>
            )}
            {u.entries.map((e) => (
              <Row
                key={e.id}
                entry={e}
                leaderId={u.leaderId}
                ch={e.characterId ? characters.find((c) => c.id === e.characterId) : undefined}
                indent={!!u.group}
                active={activeUnit === u}
                selected={isSelected(e)}
                onSelect={() => select(e)}
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
