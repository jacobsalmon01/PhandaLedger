import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check as CheckIcon, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ALL_CLASSES, SPELLS, levelLabel, normalizeClass, type SpellEntry } from '../../data/spells';
import { Check, Chip, DmDialog, Hint, ListRow, SelectInput, TextInput } from '../kit';
import { Meta, SpellText } from './rowControls';

interface Props {
  onClose: () => void;
  onAddSpell?: (spell: SpellEntry, alwaysPrepared: boolean) => void;
  characterName?: string;
  existingSpellNames?: Set<string>;
  /** Pre-select this class in the filter (e.g. the adventurer's class) */
  defaultClass?: string;
}

const LEVELS = ['C', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ALL_SCHOOLS = [...new Set(SPELLS.map((s) => s.school).filter(Boolean))].sort();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const matches = (s: SpellEntry, q: string) => !q || s._nameLower.includes(q);

function components(c: SpellEntry['components']): string {
  return [c.v && 'V', c.s && 'S', c.m && 'M'].filter(Boolean).join(' · ') || '—';
}

/** Every SRD spell: search, filter by level, class and school; add to the selected adventurer. */
export function SpellCompendium({ onClose, onAddSpell, characterName, existingSpellNames, defaultClass = '' }: Props) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<number | null>(null);
  const [classFilter, setClassFilter] = useState(() => normalizeClass(defaultClass));
  const [schoolFilter, setSchoolFilter] = useState('');
  const [selected, setSelected] = useState<SpellEntry | null>(null);
  const [added, setAdded] = useState<Set<string>>(() => new Set(existingSpellNames));
  const [alwaysPrepared, setAlwaysPrepared] = useState(false);
  const [focused, setFocused] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const target = characterName ?? 'spell list';

  const q = search.trim().toLowerCase();
  const results = useMemo(() => SPELLS.filter((s) =>
    (levelFilter === null || s.level === levelFilter)
    && (!classFilter || s.classes.includes(classFilter))
    && (!schoolFilter || s.school === schoolFilter)
    && matches(s, q)), [q, levelFilter, classFilter, schoolFilter]);

  // Per-level counts ignore the level filter, so every level shows what it holds
  const levelCounts = useMemo(() => {
    const counts = new Array(10).fill(0);
    for (const s of SPELLS) {
      if ((classFilter && !s.classes.includes(classFilter)) || (schoolFilter && s.school !== schoolFilter) || !matches(s, q)) continue;
      counts[s.level]++;
    }
    return counts;
  }, [q, classFilter, schoolFilter]);

  // A new result list resets the keyboard cursor
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the cursor on a new result list
  useEffect(() => { setFocused(-1); }, [results]);
  useEffect(() => { if (detailRef.current) detailRef.current.scrollTop = 0; }, [selected]);
  // Start in the search box (after the dialog has placed its own focus)
  useEffect(() => { const t = requestAnimationFrame(() => searchRef.current?.focus()); return () => cancelAnimationFrame(t); }, []);
  useEffect(() => {
    if (focused < 0 || !listRef.current) return;
    listRef.current.querySelectorAll<HTMLElement>('[data-dm="sc-row"]')[focused]?.scrollIntoView({ block: 'nearest' });
  }, [focused]);

  function pick(spell: SpellEntry, index: number) {
    setSelected(spell);
    setFocused(index);
  }
  function add(spell: SpellEntry) {
    onAddSpell?.(spell, alwaysPrepared);
    setAdded((prev) => new Set([...prev, spell.name]));
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault();
      const next = Math.min(focused + 1, results.length - 1);
      pick(results[next], next);
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault();
      const prev = Math.max(focused - 1, 0);
      pick(results[prev], prev);
    } else if (e.key === 'Enter' && focused >= 0 && results[focused]) {
      e.preventDefault();
      if (onAddSpell) add(results[focused]);
    }
  }

  const isAdded = selected ? added.has(selected.name) : false;

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title="Spell compendium"
      description={onAddSpell ? <>Adding to <span className="font-medium text-foreground">{target}</span>. Arrow keys move through the list, Enter adds.</> : 'Every spell in the SRD. Select an adventurer to add spells to them.'}
      headerAction={<Chip className="mt-0.5 tabular-nums" data-dm="sc-count">{results.length === SPELLS.length ? `${SPELLS.length} spells` : `${results.length} / ${SPELLS.length}`}</Chip>}
      className="h-[min(780px,calc(100vh-4rem))] w-[min(1080px,calc(100vw-2rem))] font-dmui"
      bodyClassName="flex min-h-0 overflow-hidden p-0"
      data-dm="compendium"
      footer={onAddSpell && selected && (
        <>
          <Check checked={alwaysPrepared} onChange={setAlwaysPrepared} className="mr-auto" data-dm="sc-always"
            title="Domain, subclass or oath spell: does not count against the preparation limit">
            Always prepared <span className="text-muted-foreground">(domain, subclass or oath spell)</span>
          </Check>
          {isAdded ? (
            <>
              <span className="inline-flex items-center gap-1 text-sm text-ok" data-dm="sc-already"><CheckIcon className="size-4" /> On {target}'s list</span>
              <Button type="button" variant="outline" onClick={() => add(selected)} title="Add another copy (e.g. to track it at another level)" data-dm="sc-add-again">Add again</Button>
            </>
          ) : (
            <Button type="button" onClick={() => add(selected)} data-dm="sc-add"><Plus /> Add to {target}</Button>
          )}
        </>
      )}
    >
      {/* Left: filters and results */}
      <div className="flex w-[22rem] flex-none flex-col border-r border-border">
        <div className="flex flex-col gap-2 border-b border-border p-3">
          <TextInput ref={searchRef} type="search" placeholder="Search spells…" value={search} aria-label="Search spells"
            onChange={(e) => setSearch(e.target.value)} onKeyDown={onKeyDown} data-dm="sc-search" />
          <div className="grid grid-cols-11 gap-1" role="group" aria-label="Level" data-dm="sc-levels">
            <LevelPill active={levelFilter === null} onClick={() => setLevelFilter(null)} title="Every level">All</LevelPill>
            {LEVELS.map((label, i) => (
              <LevelPill key={i} active={levelFilter === i} disabled={levelCounts[i] === 0} onClick={() => setLevelFilter(levelFilter === i ? null : i)}
                title={`${i === 0 ? 'Cantrips' : `${levelLabel(i)} level`}: ${levelCounts[i]} spell${levelCounts[i] === 1 ? '' : 's'}`}>
                {label}{levelCounts[i] > 0 && <sup className="text-[9px] font-normal opacity-70">{levelCounts[i]}</sup>}
              </LevelPill>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <SelectInput value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label="Class" data-dm="sc-class">
              <option value="">All classes</option>
              {ALL_CLASSES.map((c) => <option key={c} value={c}>{cap(c)}</option>)}
            </SelectInput>
            <SelectInput value={schoolFilter} onChange={(e) => setSchoolFilter(e.target.value)} aria-label="School" data-dm="sc-school">
              <option value="">All schools</option>
              {ALL_SCHOOLS.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
            </SelectInput>
          </div>
        </div>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5" onKeyDown={onKeyDown} data-dm="sc-results">
          {results.length === 0 ? (
            <Hint className="p-3">No spells match these filters.</Hint>
          ) : results.map((spell, idx) => (
            <ListRow
              key={spell.slug}
              active={selected?.slug === spell.slug}
              onClick={() => pick(spell, idx)}
              data-dm="sc-row"
              data-focused={idx === focused || undefined}
              className={cn('py-1', idx === focused && 'outline-2 -outline-offset-2 outline-ring/60')}
            >
              <span className="min-w-0 flex-1 truncate" data-dm="sc-row-name">{spell.name}</span>
              {spell.ritual && <Chip title="Ritual">Ritual</Chip>}
              {spell.concentration && <Chip title="Concentration">Conc.</Chip>}
              <span className="w-6 text-right text-xs text-muted-foreground tabular-nums" title={spell.level === 0 ? 'Cantrip' : `${levelLabel(spell.level)} level`}>{spell.level === 0 ? 'C' : spell.level}</span>
              <span className="w-4">{added.has(spell.name) && <CheckIcon className="size-3.5 text-ok" aria-label="On the spell list" data-dm="sc-added" />}</span>
            </ListRow>
          ))}
        </div>
      </div>

      {/* Right: the selected spell */}
      <div ref={detailRef} className="min-w-0 flex-1 overflow-y-auto px-6 py-5" data-dm="sc-detail">
        {!selected ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <span className="dm-head text-base font-semibold">No spell selected</span>
            <Hint className="max-w-sm">Search or filter on the left, then pick a spell to read it.{onAddSpell && ` Add it to ${target} from here.`}</Hint>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <h2 className="dm-head text-xl font-semibold" data-dm="sc-detail-name">{selected.name}</h2>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm text-muted-foreground">{selected.level === 0 ? 'Cantrip' : `${levelLabel(selected.level)}-level`} {selected.school.toLowerCase()}</span>
                {selected.ritual && <Chip>Ritual</Chip>}
                {selected.concentration && <Chip tone="primary">Concentration</Chip>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border border-border bg-secondary px-4 py-3">
              <Meta label="Casting time">{selected.castingTime || '—'}</Meta>
              <Meta label="Range">{selected.range || '—'}</Meta>
              <Meta label="Duration">{selected.duration || '—'}</Meta>
              <Meta label="Components">
                {components(selected.components)}
                {selected.components.m && selected.components.materials && <span className="text-muted-foreground"> — {selected.components.materials}</span>}
              </Meta>
            </div>
            <SpellText html={selected.description} />
            {selected.higherLevels && (
              <div className="text-sm"><span className="font-semibold">At higher levels. </span><SpellText html={selected.higherLevels} className="inline [&_p]:inline" /></div>
            )}
            {selected.classes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                <span className="mr-1 text-xs text-muted-foreground">Classes</span>
                {selected.classes.map((c) => (
                  <button key={c} type="button" onClick={() => setClassFilter(classFilter === c ? '' : c)} title={classFilter === c ? 'Clear the class filter' : `Show ${cap(c)} spells`}>
                    <Chip tone={classFilter === c ? 'primary' : 'default'} className="hover:border-primary/60">{cap(c)}</Chip>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </DmDialog>
  );
}

function LevelPill({ active, disabled, onClick, title, children }: { active: boolean; disabled?: boolean; onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        'inline-flex h-6 min-w-0 items-center justify-center rounded-md border px-0.5 text-xs font-medium tabular-nums',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-foreground hover:bg-accent',
        'disabled:opacity-40',
      )}
    >
      {children}
    </button>
  );
}
