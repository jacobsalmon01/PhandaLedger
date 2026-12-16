import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, FileText, Lightbulb, Swords, Trash2, X } from 'lucide-react';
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

const field = 'w-full rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground';
const COMPASS: Array<[string, number]> = [['NW', 315], ['N', 0], ['NE', 45], ['W', 270], ['', -1], ['E', 90], ['SW', 225], ['S', 180], ['SE', 135]];
const AOE_COLORS = ['#e8532e', '#4aa0ff', '#c84aff', '#4add6e', '#ffd040', '#40ddff'];

function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('text-xs text-muted-foreground', className)}>{children}</span>;
}

function Section({ children, className, ...rest }: { children: React.ReactNode; className?: string; 'data-dm'?: string }) {
  return <div className={cn('flex flex-col gap-2 border-t border-border pt-2.5', className)} {...rest}>{children}</div>;
}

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
      className="flex flex-col gap-2 rounded-md border border-border bg-secondary p-2"
      onSubmit={(e) => { e.preventDefault(); mapCommands.promoteTokens(list, name, init, hp); onDone(); }}
      data-dm="promote-form"
    >
      <input className={field} placeholder="Enemy name…" aria-label="Name on the combat board" value={name} maxLength={30} autoFocus onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><Label>Init</Label><input className={field} type="number" aria-label="Initiative" value={init} onChange={(e) => setInit(e.target.value)} /></label>
        <label className="flex flex-col gap-1"><Label>HP</Label><input className={field} type="number" aria-label="Hit points" placeholder="—" value={hp} onChange={(e) => setHp(e.target.value)} /></label>
      </div>
      {batch && batch.length > 1 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-primary" checked={all} onChange={(e) => setAll(e.target.checked)} />
          All {batch.length} “{labelBase || '?'}” tokens
        </label>
      )}
      <span className="text-xs text-muted-foreground">
        {names.length > 1 ? `Join as “${names[0]}”…“${names[names.length - 1]}”, same Init` : `Joins as “${names[0]}”`}
      </span>
      <div className="flex gap-2">
        <Button type="submit" size="sm">{list.length > 1 ? `Add ${list.length} to combat` : 'Add to combat'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

function Conditions({ conditions, onChange }: { conditions: ConditionEntry[]; onChange: (c: ConditionEntry[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex flex-wrap items-center gap-1.5" data-dm="inspector-conditions">
      <Label className="w-20">Conditions</Label>
      {conditions.map((c) => {
        const def = getConditionDef(c);
        return (
          <button
            key={c.name}
            className="rounded-full border border-border bg-secondary px-2 text-xs leading-5 hover:bg-destructive/20"
            title={`Remove ${c.name}`}
            onClick={() => onChange(conditions.filter((x) => x.name !== c.name))}
          >
            {c.name}{c.rounds !== undefined ? ` · ${c.rounds} rnd` : ''} <span aria-hidden>×</span>
            <span className="sr-only">{def ? '' : ''}</span>
          </button>
        );
      })}
      <button className="rounded-full border border-dashed border-border px-2 text-xs leading-5 text-muted-foreground hover:text-foreground" onClick={() => setOpen((v) => !v)} data-dm="inspector-cond-add">+ Add</button>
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
    <div className="flex flex-col gap-2.5" data-dm="inspector-token">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 flex-none place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: token.color }}>{token.label.slice(0, 3)}</span>
        <div className="min-w-0 flex-1">
          <h2 className="dm-head truncate text-base font-semibold" data-dm="inspector-name">{name}</h2>
          <span className="text-xs text-muted-foreground">{sub}</span>
        </div>
      </div>

      {tracked && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <span className="text-2xl font-bold tabular-nums" data-dm="inspector-hp">{hp}</span>
            <span className="whitespace-nowrap text-muted-foreground">/ {max} HP</span>
            <div className="flex-1" />
            <input
              ref={amountRef}
              className={cn(field, 'w-14')}
              type="number" min={1} placeholder="0"
              aria-label="Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') apply(e.shiftKey ? 1 : -1); }}
              data-dm="inspector-amount"
            />
            <Button size="sm" variant="destructive" onClick={() => apply(-1)}>Damage</Button>
            <Button size="sm" variant="heal" onClick={() => apply(1)}>Heal</Button>
          </div>
          <span className="h-1.5 overflow-hidden rounded-full bg-border">
            <span className={cn('block h-full', hpTone(hp!, max!))} style={{ width: `${Math.max(0, Math.min(100, (hp! / max!) * 100))}%` }} />
          </span>
        </div>
      )}

      {conditions && (
        <Conditions
          conditions={conditions}
          onChange={(next) => ch ? updateCharacter(ch.id, (c) => ({ ...c, conditions: next })) : entry && updateNpcConditions(entry.id, next)}
        />
      )}

      <Section className="grid grid-cols-2 gap-x-3 gap-y-2">
        <label className="flex flex-col gap-1">
          <Label>Seen by players</Label>
          <select className={field} value={token.hidden ? 'hidden' : 'visible'} onChange={(e) => updateToken(token.id, { hidden: e.target.value === 'hidden' || undefined })} data-dm="inspector-hidden">
            <option value="visible">Visible</option>
            <option value="hidden">Hidden</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <Label>Height above floor (ft)</Label>
          <input
            className={field} type="number" min={0} step={5} placeholder="0"
            aria-label="Height above the floor (ft)"
            value={token.elevation ?? ''}
            onChange={(e) => { const v = parseInt(e.target.value, 10); updateToken(token.id, { elevation: !isNaN(v) && v > 0 ? v : undefined }); }}
            data-dm="inspector-elevation"
          />
        </label>
        <label className="flex flex-col gap-1">
          <Label>Darkvision (ft)</Label>
          <input
            className={field} type="number" min={0} step={5}
            placeholder={`${ch?.darkvision || 0} (${ch ? 'from sheet' : 'none'})`}
            aria-label="Darkvision override (ft), blank to inherit"
            value={token.darkvision ?? ''}
            onChange={(e) => {
              if (e.target.value === '') { updateToken(token.id, { darkvision: undefined }); return; }
              const v = parseInt(e.target.value, 10);
              if (!isNaN(v) && v >= 0) updateToken(token.id, { darkvision: v });
            }}
            data-dm="inspector-darkvision"
          />
        </label>
        {!token.characterId && kinds.length > 0 && (
          <label className="flex flex-col gap-1">
            <Label>3D figure</Label>
            <select className={field} aria-label="Figure" value={token.kind ?? ''} onChange={(e) => updateToken(token.id, { kind: e.target.value || undefined })} data-dm="inspector-figure">
              <option value="">Plain pillar</option>
              {token.kind && !kinds.includes(token.kind) && <option value={token.kind}>{token.kind} (not in this model)</option>}
              {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        )}
      </Section>

      {!token.characterId && kinds.length > 0 && (
        <Section data-dm="inspector-facing">
          <div className="flex items-start gap-3">
            <div className="flex flex-col gap-1">
              <Label>Faces {Math.round(token.facing ?? 0)}°</Label>
              <div className="grid grid-cols-3 gap-0.5">
                {COMPASS.map(([n, deg]) => deg < 0 ? <span key="mid" /> : (
                  <button
                    key={n}
                    aria-pressed={Math.round(token.facing ?? 0) === deg}
                    className={cn('h-6 w-8 rounded text-[10px] font-semibold', Math.round(token.facing ?? 0) === deg ? 'bg-primary text-primary-foreground' : 'bg-secondary hover:bg-accent')}
                    onClick={() => updateToken(token.id, { facing: deg })}
                  >{n}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1 pt-4 text-sm">
              {([['asleep', 'Asleep', 'Lies asleep and never turns'], ['alert', 'Alert', 'Turns to the nearest party member it can see, even out of combat'], ['pinned', 'Never turns', 'Keeps this facing, even in combat']] as const).map(([f, text, hint]) => (
                <label key={f} className="flex items-center gap-2" title={hint}>
                  <input type="checkbox" className="accent-primary" checked={!!token[f]} onChange={(e) => updateToken(token.id, { [f]: e.target.checked || undefined })} />
                  {text}
                </label>
              ))}
            </div>
          </div>
        </Section>
      )}

      <Section>
        {promoting && promotable
          ? <PromoteForm targets={[token]} batch={mapCommands.promoteBatchFor(token)} onDone={() => setPromoting(false)} />
          : (
            <div className="flex flex-wrap gap-2">
              {ch && <Button size="sm" variant="outline" onClick={() => selectCharacterSheet(ch.id)}><FileText /> Open character sheet</Button>}
              {promotable && <Button size="sm" variant="outline" onClick={() => setPromoting(true)} data-dm="inspector-promote"><Swords /> Add to combat board</Button>}
              <Button size="sm" variant="outline" onClick={() => updateToken(token.id, { hidden: !token.hidden || undefined })}>
                {token.hidden ? <><Eye /> Reveal</> : <><EyeOff /> Hide</>}
              </Button>
            </div>
          )}
      </Section>
      <Section className="items-end">
        <Button size="sm" variant="danger" onClick={() => { removeToken(token.id); setMapUi({ selectedTokenId: null }); }} data-dm="inspector-remove">
          <Trash2 /> Remove from map
        </Button>
      </Section>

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
    <div className="flex flex-col gap-2.5" data-dm="inspector-group">
      <div className="flex items-center justify-between">
        <h2 className="dm-head text-base font-semibold"><span data-dm="group-count">{group.length}</span> tokens selected</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Clear selection" title="Clear selection (Esc)" onClick={() => setMapUi({ groupIds: [] })}><X /></Button>
      </div>
      <p className="text-xs text-muted-foreground">Shift+click a token to add or remove it, Shift+drag a box to add more, drag any of them to move them together.</p>
      <div className="flex flex-wrap gap-1">
        {group.map((t) => <span key={t.id} className="rounded bg-secondary px-1.5 text-xs">{t.label}</span>)}
      </div>
      <Section>
        {promoting && targets.length > 0
          ? <PromoteForm targets={targets} onDone={() => setPromoting(false)} />
          : (
            <Button size="sm" variant="outline" disabled={targets.length === 0} onClick={() => setPromoting(true)} aria-label="Add group to combat board" data-dm="group-promote">
              <Swords /> {targets.length ? `Add ${targets.length} to combat board` : 'All party or already on the board'}
            </Button>
          )}
        {skipped > 0 && targets.length > 0 && <span className="text-xs text-muted-foreground">{skipped} party or already on the board: left as they are</span>}
        <Button
          size="sm" variant="outline"
          aria-label={anyVisible ? 'Hide group' : 'Reveal group'}
          onClick={() => { const p: Record<string, { hidden: boolean | undefined }> = {}; for (const t of group) p[t.id] = { hidden: anyVisible || undefined }; updateTokens(p); }}
        >
          {anyVisible ? <><EyeOff /> Hide all {group.length} from players</> : <><Eye /> Reveal all {group.length}</>}
        </Button>
      </Section>
      <Section className="items-end">
        {armed ? (
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>
            <Button size="sm" variant="destructive" autoFocus onClick={() => { removeTokens(group.map((t) => t.id)); setMapUi({ groupIds: [] }); }}>Remove {group.length}?</Button>
          </div>
        ) : (
          <Button size="sm" variant="danger" aria-label="Remove group" onClick={() => setArmed(true)}><Trash2 /> Remove all from map</Button>
        )}
      </Section>
    </div>
  );
}

function TemplateInspector({ t }: { t: MapTemplate }) {
  const { updateTemplate, removeTemplate } = useBattleMapStore();
  return (
    <div className="flex flex-col gap-2.5" data-dm="inspector-template">
      <h2 className="dm-head text-base font-semibold">Spell area</h2>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><Label>Shape</Label>
          <select className={field} value={t.type} onChange={(e) => updateTemplate(t.id, { type: e.target.value as MapTemplate['type'] })} aria-label="Shape">
            <option value="circle">Circle (radius)</option><option value="cone">Cone</option><option value="line">Line</option><option value="cube">Cube</option>
          </select>
        </label>
        <label className="flex flex-col gap-1"><Label>Size (ft)</Label>
          <input className={field} type="number" min={5} step={5} value={t.size} aria-label="Size (ft)" onChange={(e) => { const v = parseInt(e.target.value, 10); if (v > 0) updateTemplate(t.id, { size: v }); }} />
        </label>
      </div>
      <div className="flex items-center gap-1.5">
        <Label className="w-16">Colour</Label>
        {AOE_COLORS.map((c) => (
          <button key={c} aria-label={`Colour ${c}`} aria-pressed={t.color === c} className={cn('size-6 rounded-full border-2', t.color === c ? 'border-foreground' : 'border-transparent')} style={{ background: c }} onClick={() => updateTemplate(t.id, { color: c })} />
        ))}
      </div>
      <label className="flex items-center gap-2">
        <Label className="w-16">Rotate</Label>
        <input type="range" min={0} max={359} value={Math.round(t.rotation)} aria-label="Rotation (degrees)" className="flex-1 accent-primary" onChange={(e) => updateTemplate(t.id, { rotation: Number(e.target.value) })} />
        <span className="w-10 text-right text-xs tabular-nums">{Math.round(t.rotation)}°</span>
      </label>
      <Section className="items-end">
        <Button size="sm" variant="danger" onClick={() => { removeTemplate(t.id); setMapUi({ selectedTemplateId: null }); }}><Trash2 /> Remove</Button>
      </Section>
    </div>
  );
}

function LightInspector({ id }: { id: string }) {
  const { lightSources, tokens, updateLightSource, removeLightSource } = useBattleMapStore();
  const ls = lightSources.find((l) => l.id === id);
  if (!ls) return null;
  return (
    <div className="flex flex-col gap-2.5" data-dm="inspector-light">
      <h2 className="dm-head flex items-center gap-2 text-base font-semibold"><Lightbulb className="size-4 text-primary" /> Light source</h2>
      <label className="flex flex-col gap-1"><Label>Label</Label><input className={field} value={ls.label} aria-label="Light label" onChange={(e) => updateLightSource(ls.id, { label: e.target.value })} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><Label>Bright (ft)</Label><input className={field} type="number" min={0} step={5} value={ls.brightRadius} aria-label="Bright radius (ft)" onChange={(e) => { const v = parseInt(e.target.value, 10); if (v >= 0) updateLightSource(ls.id, { brightRadius: v }); }} /></label>
        <label className="flex flex-col gap-1"><Label>Dim beyond (ft)</Label><input className={field} type="number" min={0} step={5} value={ls.dimRadius} aria-label="Dim radius (ft)" onChange={(e) => { const v = parseInt(e.target.value, 10); if (v >= 0) updateLightSource(ls.id, { dimRadius: v }); }} /></label>
      </div>
      <label className="flex flex-col gap-1"><Label>Carried by</Label>
        <select className={field} value={ls.attachedTokenId ?? ''} aria-label="Attach to token" onChange={(e) => updateLightSource(ls.id, { attachedTokenId: e.target.value || undefined })}>
          <option value="">Nobody (stays put)</option>
          {tokens.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <Section className="items-end">
        <Button size="sm" variant="danger" onClick={() => { removeLightSource(ls.id); setMapUi({ selectedLightSourceId: null }); }}><Trash2 /> Remove</Button>
      </Section>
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
          <div className="flex flex-col gap-1 text-sm text-muted-foreground" data-dm="inspector-empty">
            <span className="dm-head text-[11px] font-semibold tracking-wider uppercase">Inspector</span>
            Select a token, a group, a spell area or a light on the map, or a row on the combat board.
          </div>
        )}
    </section>
  );
}
