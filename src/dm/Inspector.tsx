import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, FileText, Lightbulb, Plus, Swords, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStore } from '../store/useStore';
import { useBattleMapStore, currentCreatureKinds, onCurrentModelChange } from '../store/useBattleMapStore';
import { mapCommands, setMapUi, useMapUi } from '../store/useMapUi';
import { npcNameSeries } from '../types/initiative';
import type { MapTemplate, MapToken } from '../types/battlemap';
import type { Character, PreparedSpell } from '../types/character';
import type { ConditionEntry } from '../types/conditions';
import { getConditionDef } from '../types/conditions';
import { promotableInGroup, sharedLabelBase } from '../utils/tokenGroups';
import { ConditionPicker } from '../components/ConditionPicker';
import { ConcentrationCheckModal } from '../components/ConcentrationCheckModal';
import { selectCharacterSheet } from './sheetNav';
import { useShell } from './shellState';
import { hpTone } from './util';
import { Check, Chip, Field, Hint, Meter, SectionTitle, SelectInput, TextInput } from './kit';
import { FieldGroup, Swatches } from './map/MapPanel';
import { AOE_COLORS, AOE_SHAPES } from './map/constants';

const COMPASS: Array<[string, number]> = [['NW', 315], ['N', 0], ['NE', 45], ['W', 270], ['', -1], ['E', 90], ['SW', 225], ['S', 180], ['SE', 135]];

/** A block of the inspector, ruled off from the one above. */
function Block({ children, className, title, ...rest }: { children: React.ReactNode; className?: string; title?: React.ReactNode; 'data-dm'?: string }) {
  return (
    <section className={cn('flex flex-col gap-2 border-t border-border pt-3', className)} {...rest}>
      {title && <SectionTitle>{title}</SectionTitle>}
      {children}
    </section>
  );
}

/** Name line at the top of each inspector view. */
function Header({ swatch, title, sub, action }: { swatch?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      {swatch}
      <div className="min-w-0 flex-1">
        {title}
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/** Integer from a number box, or undefined when blank / not a number. */
const intOf = (v: string) => { const n = parseInt(v, 10); return isNaN(n) ? undefined : n; };

/** Name, init and HP for enemies joining the combat board. */
function PromoteForm({ targets, batch, onDone }: { targets: MapToken[]; batch?: MapToken[]; onDone: () => void }) {
  const { initiative } = useStore();
  const [name, setName] = useState(() => sharedLabelBase(targets) || '');
  const [init, setInit] = useState('');
  const [hp, setHp] = useState('');
  const [all, setAll] = useState(true);
  const list = batch && batch.length > 1 && all ? batch : targets;
  const names = npcNameSeries(initiative, name.trim() || 'Enemy', Math.max(1, list.length));
  const labelBase = (targets[0]?.label || '').replace(/\d+$/, '');
  return (
    <form
      className="flex flex-col gap-2.5 rounded-md border border-border bg-secondary p-2.5"
      onSubmit={(e) => { e.preventDefault(); mapCommands.promoteTokens(list, name, init, hp); onDone(); }}
      data-dm="promote-form"
    >
      <Field label="Name on the combat board">
        <TextInput placeholder="Enemy name…" aria-label="Name on the combat board" value={name} maxLength={30} autoFocus onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Initiative"><TextInput type="number" aria-label="Initiative" value={init} onChange={(e) => setInit(e.target.value)} /></Field>
        <Field label="Hit points"><TextInput type="number" aria-label="Hit points" placeholder="—" value={hp} onChange={(e) => setHp(e.target.value)} /></Field>
      </div>
      {batch && batch.length > 1 && (
        <Check checked={all} onChange={setAll}>All {batch.length} “{labelBase || '?'}” tokens</Check>
      )}
      <Hint>
        {names.length > 1 ? `Join as “${names[0]}” … “${names[names.length - 1]}”, same initiative` : `Joins as “${names[0]}”`}
      </Hint>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" size="sm">{list.length > 1 ? `Add ${list.length} to combat` : 'Add to combat'}</Button>
      </div>
    </form>
  );
}

function Conditions({ conditions, onChange }: { conditions: ConditionEntry[]; onChange: (c: ConditionEntry[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex flex-col gap-1.5" data-dm="inspector-conditions">
      <span className="text-xs text-muted-foreground">Conditions</span>
      <div className="flex flex-wrap items-center gap-1.5">
      {conditions.map((c) => (
        <button key={c.name} type="button" title={`Remove ${c.name}`} onClick={() => onChange(conditions.filter((x) => x.name !== c.name))} className="group/chip">
          <Chip tone={getConditionDef(c)?.tier === 'danger' ? 'danger' : 'default'} className="group-hover/chip:border-destructive/60">
            {c.name}{c.rounds !== undefined ? <span className="text-muted-foreground tabular-nums">· {c.rounds} rnd</span> : null}
            <X className="size-3 opacity-60" aria-hidden />
          </Chip>
        </button>
      ))}
      <button type="button" className="inline-flex h-5 items-center gap-1 rounded-full border border-dashed border-border px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen((v) => !v)} data-dm="inspector-cond-add">
        <Plus className="size-3" /> Add
      </button>
      </div>
      {open && (
        <div className="dm-legacy-host absolute top-7 left-0 z-30">
          <ConditionPicker conditions={conditions} onChange={onChange} onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** Damage or heal a character the way the sheet does (temp HP soaks damage first). */
function applyToCharacter(update: (id: string, fn: (c: Character) => Character) => void, ch: Character, amount: number) {
  update(ch.id, (c) => {
    const hp = { ...c.hp };
    let deathSaves = c.deathSaves;
    if (amount < 0) {
      let dmg = -amount;
      const absorbed = Math.min(hp.temp, dmg);
      hp.temp -= absorbed; dmg -= absorbed;
      hp.current = Math.max(0, hp.current - dmg);
    } else {
      hp.current = Math.min(hp.current + amount, hp.max);
      if (hp.current > 0) deathSaves = { successes: 0, failures: 0 };
    }
    return { ...c, hp, deathSaves };
  });
}

function TokenInspector({ token }: { token: MapToken }) {
  const { characters, initiative, updateCharacter, updateNpcHp, updateNpcConditions } = useStore();
  const { updateToken, removeToken } = useBattleMapStore();
  const { damageFocus } = useShell();
  const [amount, setAmount] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [kinds, setKinds] = useState<string[]>(() => currentCreatureKinds());
  const [conc, setConc] = useState<{ ch: Character; spell: PreparedSpell; damage: number } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  useEffect(() => onCurrentModelChange(() => setKinds(currentCreatureKinds())), []);
  useEffect(() => { if (damageFocus) amountRef.current?.focus(); }, [damageFocus]);

  const ch = token.characterId ? characters.find((c) => c.id === token.characterId) : undefined;
  const entry = token.initiativeEntryId ? initiative.find((e) => e.id === token.initiativeEntryId) : undefined;
  const name = ch?.name || entry?.name || token.label;
  const hp = ch ? ch.hp.current : entry?.hp;
  const max = ch ? ch.hp.max : entry?.maxHp;
  const tracked = hp !== undefined && max !== undefined && max > 0;
  const conditions = ch ? ch.conditions : entry ? (entry.conditions ?? []) : undefined;
  const promotable = !token.characterId && !token.initiativeEntryId;
  const sub = ch
    ? `${[ch.race, ch.class && `${ch.class} ${ch.level}`].filter(Boolean).join(' · ')} · party`
    : entry ? 'On the combat board' : 'Not on the combat board';

  function apply(sign: 1 | -1) {
    const v = parseInt(amount, 10);
    if (!v || v <= 0) return;
    if (ch) {
      applyToCharacter(updateCharacter, ch, v * sign);
      const active = ch.spells.find((s) => s.concentration && s.active);
      if (sign < 0 && active) setConc({ ch, spell: active, damage: v });
    } else if (entry && tracked) {
      updateNpcHp(entry.id, Math.max(0, Math.min(max!, hp! + v * sign)));
    }
    setAmount('');
  }

  return (
    <div className="flex flex-col gap-3" data-dm="inspector-token">
      <Header
        swatch={<span className="grid size-9 flex-none place-items-center rounded-full text-[11px] font-bold text-white ring-1 ring-black/30" style={{ background: token.color }}>{token.label.slice(0, 3)}</span>}
        title={<h2 className="dm-head truncate text-lg font-semibold" data-dm="inspector-name">{name}</h2>}
        sub={sub}
        action={token.hidden ? <Chip title="Hidden from players"><EyeOff className="size-3" /> Hidden</Chip> : undefined}
      />

      {tracked && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl leading-none font-bold tabular-nums" data-dm="inspector-hp">{hp}</span>
            <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">/ {max} HP</span>
          </div>
          <Meter value={hp!} max={max!} tone={hpTone(hp!, max!)} />
          <div className="flex items-center gap-2">
            <TextInput
              ref={amountRef}
              className="w-16"
              type="number" min={1} placeholder="0"
              aria-label="Amount"
              title="Enter: damage · Shift+Enter: heal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') apply(e.shiftKey ? 1 : -1); }}
              data-dm="inspector-amount"
            />
            <Button size="sm" variant="destructive" className="flex-1" onClick={() => apply(-1)}>Damage</Button>
            <Button size="sm" variant="heal" className="flex-1" onClick={() => apply(1)}>Heal</Button>
          </div>
        </div>
      )}

      {conditions && (
        <Conditions
          conditions={conditions}
          onChange={(next) => ch ? updateCharacter(ch.id, (c) => ({ ...c, conditions: next })) : entry && updateNpcConditions(entry.id, next)}
        />
      )}

      <Block title="On the map" className="grid grid-cols-2 gap-x-3 gap-y-2.5 [&>h3]:col-span-2">
        <Field label="Seen by players">
          <SelectInput value={token.hidden ? 'hidden' : 'visible'} onChange={(e) => updateToken(token.id, { hidden: e.target.value === 'hidden' || undefined })} data-dm="inspector-hidden">
            <option value="visible">Visible</option>
            <option value="hidden">Hidden</option>
          </SelectInput>
        </Field>
        <Field label="Height (ft)">
          <TextInput
            type="number" min={0} step={5} placeholder="0"
            aria-label="Height above the floor (ft)"
            title="Flying, levitating or up on a ledge: shown as a badge on the token"
            value={token.elevation ?? ''}
            onChange={(e) => { const v = intOf(e.target.value); updateToken(token.id, { elevation: v !== undefined && v > 0 ? v : undefined }); }}
            data-dm="inspector-elevation"
          />
        </Field>
        <Field label="Darkvision (ft)">
          <TextInput
            type="number" min={0} step={5}
            placeholder={`${ch?.darkvision || 0} (${ch ? 'from sheet' : 'none'})`}
            aria-label="Darkvision override (ft), blank to inherit"
            value={token.darkvision ?? ''}
            onChange={(e) => {
              if (e.target.value === '') { updateToken(token.id, { darkvision: undefined }); return; }
              const v = intOf(e.target.value);
              if (v !== undefined && v >= 0) updateToken(token.id, { darkvision: v });
            }}
            data-dm="inspector-darkvision"
          />
        </Field>
        {!token.characterId && kinds.length > 0 && (
          <Field label="3D figure">
            <SelectInput aria-label="Figure" value={token.kind ?? ''} onChange={(e) => updateToken(token.id, { kind: e.target.value || undefined })} data-dm="inspector-figure">
              <option value="">Plain pillar</option>
              {token.kind && !kinds.includes(token.kind) && <option value={token.kind}>{token.kind} (not in this model)</option>}
              {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
            </SelectInput>
          </Field>
        )}
      </Block>

      {!token.characterId && kinds.length > 0 && (
        <Block title={<>Facing <span className="tabular-nums normal-case">{Math.round(token.facing ?? 0)}°</span></>} data-dm="inspector-facing">
          <div className="flex items-start gap-4">
            <div className="grid grid-cols-3 gap-0.5" role="group" aria-label="Facing">
              {COMPASS.map(([n, deg]) => deg < 0 ? <span key="mid" className="grid h-7 w-9 place-items-center"><span className="size-1.5 rounded-full bg-border" /></span> : (
                <button
                  key={n}
                  type="button"
                  aria-pressed={Math.round(token.facing ?? 0) === deg}
                  title={`Face ${n}`}
                  className={cn('h-7 w-9 rounded-md text-[11px] font-semibold', Math.round(token.facing ?? 0) === deg ? 'bg-primary text-primary-foreground' : 'bg-secondary hover:bg-accent')}
                  onClick={() => updateToken(token.id, { facing: deg })}
                >{n}</button>
              ))}
            </div>
            <div className="flex flex-col gap-1.5 pt-1">
              {([['asleep', 'Asleep', 'Lies asleep and never turns'], ['alert', 'Alert', 'Turns to the nearest party member it can see, even out of combat'], ['pinned', 'Never turns', 'Keeps this facing, even in combat']] as const).map(([f, text, hint]) => (
                <Check key={f} title={hint} checked={!!token[f]} onChange={(v) => updateToken(token.id, { [f]: v || undefined })}>{text}</Check>
              ))}
            </div>
          </div>
        </Block>
      )}

      <Block>
        {promoting && promotable
          ? <PromoteForm targets={[token]} batch={mapCommands.promoteBatchFor(token)} onDone={() => setPromoting(false)} />
          : (
            <div className="flex flex-wrap gap-2">
              {ch && <Button size="sm" variant="outline" onClick={() => selectCharacterSheet(ch.id)}><FileText /> Open character sheet</Button>}
              {promotable && <Button size="sm" variant="outline" onClick={() => setPromoting(true)} data-dm="inspector-promote"><Swords /> Add to combat board</Button>}
              <Button size="sm" variant="outline" onClick={() => updateToken(token.id, { hidden: !token.hidden || undefined })} title="Hide from players or reveal (H)">
                {token.hidden ? <><Eye /> Reveal</> : <><EyeOff /> Hide</>}
              </Button>
            </div>
          )}
      </Block>
      <Block className="items-end">
        <Button size="sm" variant="danger" onClick={() => { removeToken(token.id); setMapUi({ selectedTokenId: null }); }} data-dm="inspector-remove" title="Remove from the map (Delete)">
          <Trash2 /> Remove from map
        </Button>
      </Block>

      {conc && (
        <ConcentrationCheckModal
          ch={conc.ch}
          spell={conc.spell}
          damage={conc.damage}
          onBreak={() => { updateCharacter(conc.ch.id, (c) => ({ ...c, spells: c.spells.map((s) => s.id === conc.spell.id ? { ...s, active: false, roundsRemaining: 0 } : s) })); setConc(null); }}
          onKeep={() => setConc(null)}
        />
      )}
    </div>
  );
}

function GroupInspector({ group }: { group: MapToken[] }) {
  const { updateTokens, removeTokens } = useBattleMapStore();
  const [promoting, setPromoting] = useState(false);
  const [armed, setArmed] = useState(false);
  const targets = promotableInGroup(group);
  const skipped = group.length - targets.length;
  const anyVisible = group.some((t) => !t.hidden);
  return (
    <div className="flex flex-col gap-3" data-dm="inspector-group">
      <Header
        title={<h2 className="dm-head text-lg font-semibold"><span data-dm="group-count">{group.length}</span> tokens selected</h2>}
        action={<Button size="icon-sm" variant="ghost" aria-label="Clear selection" title="Clear selection (Esc)" onClick={() => setMapUi({ groupIds: [] })}><X /></Button>}
      />
      <div className="flex flex-wrap gap-1">
        {group.map((t) => (
          <Chip key={t.id} className={cn(t.hidden && 'border-dashed text-muted-foreground')} title={t.hidden ? `${t.label} (hidden)` : t.label}>
            <span className="size-2 rounded-full" style={{ background: t.color }} />{t.label}
          </Chip>
        ))}
      </div>
      <Hint>Shift+click a token to add or remove it, Shift+drag a box to add more, drag any of them to move them together.</Hint>
      <Block>
        {promoting && targets.length > 0
          ? <PromoteForm targets={targets} onDone={() => setPromoting(false)} />
          : (
            <Button size="sm" variant="outline" disabled={targets.length === 0} onClick={() => setPromoting(true)} aria-label="Add group to combat board" data-dm="group-promote">
              <Swords /> {targets.length ? `Add ${targets.length} to combat board` : 'All party or already on the board'}
            </Button>
          )}
        {skipped > 0 && targets.length > 0 && <Hint>{skipped} party or already on the board: left as they are</Hint>}
        <Button
          size="sm" variant="outline"
          aria-label={anyVisible ? 'Hide group' : 'Reveal group'}
          onClick={() => { const p: Record<string, { hidden: boolean | undefined }> = {}; for (const t of group) p[t.id] = { hidden: anyVisible || undefined }; updateTokens(p); }}
        >
          {anyVisible ? <><EyeOff /> Hide all {group.length} from players</> : <><Eye /> Reveal all {group.length}</>}
        </Button>
      </Block>
      <Block className="items-end">
        {armed ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Remove all {group.length} from the map?</span>
            <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>
            <Button size="sm" variant="destructive" autoFocus onClick={() => { removeTokens(group.map((t) => t.id)); setMapUi({ groupIds: [] }); }}>Remove {group.length}?</Button>
          </div>
        ) : (
          <Button size="sm" variant="danger" aria-label="Remove group" onClick={() => setArmed(true)}><Trash2 /> Remove all from map</Button>
        )}
      </Block>
    </div>
  );
}

function TemplateInspector({ t }: { t: MapTemplate }) {
  const { updateTemplate, removeTemplate } = useBattleMapStore();
  return (
    <div className="flex flex-col gap-3" data-dm="inspector-template">
      <Header
        swatch={<span className="size-9 flex-none rounded-full border-2" style={{ background: `${t.color}40`, borderColor: t.color }} />}
        title={<h2 className="dm-head text-lg font-semibold">Spell area</h2>}
        sub={`${AOE_SHAPES.find((s) => s.value === t.type)?.title ?? t.type}, ${t.size} ft`}
      />
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        <Field label="Shape">
          <SelectInput value={t.type} onChange={(e) => updateTemplate(t.id, { type: e.target.value as MapTemplate['type'] })} aria-label="Shape">
            {AOE_SHAPES.map((s) => <option key={s.value} value={s.value}>{s.title}</option>)}
          </SelectInput>
        </Field>
        <Field label="Size (ft)">
          <TextInput type="number" min={5} step={5} value={t.size} aria-label="Size (ft)" onChange={(e) => { const v = intOf(e.target.value); if (v !== undefined && v > 0) updateTemplate(t.id, { size: v }); }} />
        </Field>
      </div>
      <FieldGroup label="Colour"><Swatches colors={AOE_COLORS} value={t.color} onChange={(c) => updateTemplate(t.id, { color: c })} /></FieldGroup>
      <Field label={<span className="flex justify-between"><span>Rotation</span><span className="text-foreground tabular-nums">{Math.round(t.rotation)}°</span></span>}>
        <input type="range" min={0} max={359} value={Math.round(t.rotation)} aria-label="Rotation (degrees)" className="h-6 w-full accent-primary" onChange={(e) => updateTemplate(t.id, { rotation: Number(e.target.value) })} />
      </Field>
      <Hint>Drag the area to move it, or its white handle to turn it.</Hint>
      <Block className="items-end">
        <Button size="sm" variant="danger" onClick={() => { removeTemplate(t.id); setMapUi({ selectedTemplateId: null }); }} title="Remove (Delete)"><Trash2 /> Remove</Button>
      </Block>
    </div>
  );
}

function LightInspector({ id }: { id: string }) {
  const { lightSources, tokens, updateLightSource, removeLightSource } = useBattleMapStore();
  const ls = lightSources.find((l) => l.id === id);
  if (!ls) return null;
  return (
    <div className="flex flex-col gap-3" data-dm="inspector-light">
      <Header
        swatch={<span className="grid size-9 flex-none place-items-center rounded-full bg-primary/15"><Lightbulb className="size-4 text-primary" /></span>}
        title={<h2 className="dm-head text-lg font-semibold">Light source</h2>}
        sub={`${ls.brightRadius} ft bright, ${ls.dimRadius} ft dim beyond`}
      />
      <Field label="Label"><TextInput value={ls.label} aria-label="Light label" onChange={(e) => updateLightSource(ls.id, { label: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Bright (ft)"><TextInput type="number" min={0} step={5} value={ls.brightRadius} aria-label="Bright radius (ft)" onChange={(e) => { const v = intOf(e.target.value); if (v !== undefined && v >= 0) updateLightSource(ls.id, { brightRadius: v }); }} /></Field>
        <Field label="Dim beyond (ft)"><TextInput type="number" min={0} step={5} value={ls.dimRadius} aria-label="Dim radius (ft)" onChange={(e) => { const v = intOf(e.target.value); if (v !== undefined && v >= 0) updateLightSource(ls.id, { dimRadius: v }); }} /></Field>
      </div>
      <Field label="Carried by">
        <SelectInput value={ls.attachedTokenId ?? ''} aria-label="Attach to token" onChange={(e) => updateLightSource(ls.id, { attachedTokenId: e.target.value || undefined })}>
          <option value="">Nobody (stays put)</option>
          {tokens.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </SelectInput>
      </Field>
      <Block className="items-end">
        <Button size="sm" variant="danger" onClick={() => { removeLightSource(ls.id); setMapUi({ selectedLightSourceId: null }); }} title="Remove (Delete)"><Trash2 /> Remove</Button>
      </Block>
    </div>
  );
}

export function Inspector() {
  const ui = useMapUi();
  const { tokens, templates } = useBattleMapStore();
  const group = ui.groupIds.length >= 2 ? tokens.filter((t) => ui.groupIds.includes(t.id)) : [];
  const token = ui.selectedTokenId ? tokens.find((t) => t.id === ui.selectedTokenId) : undefined;
  const template = ui.selectedTemplateId ? templates.find((t) => t.id === ui.selectedTemplateId) : undefined;
  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-3" data-dm="inspector">
      {group.length >= 2 ? <GroupInspector key={ui.groupIds.join(',')} group={group} />
        : token ? <TokenInspector key={token.id} token={token} />
        : template ? <TemplateInspector t={template} />
        : ui.selectedLightSourceId ? <LightInspector id={ui.selectedLightSourceId} />
        : (
          <div className="flex flex-col gap-1.5" data-dm="inspector-empty">
            <SectionTitle>Inspector</SectionTitle>
            <Hint className="text-sm">Select a token, a group, a spell area or a light on the map, or a row on the combat board.</Hint>
          </div>
        )}
    </section>
  );
}
