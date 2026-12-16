/**
 * Dice panel in the party column: a free roll of any die, or a skill check for
 * an adventurer, each with normal / advantage / disadvantage. One readout for
 * the current roll and a short history of the last rolls (this session).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Dices, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStore } from '../../store/useStore';
import { rollDie } from '../../utils/rng';
import { Chip, Field, Segmented, SelectInput } from '../kit';
import { DICE, SKILLS, modeShort, natural, rollWithMode, signed, skillDef, skillMod, type AdvMode, type DieType, type Natural } from './dice';
import { clearRolls, pushRoll, useRollLog } from './rollLog';

const MODES: Array<{ value: AdvMode; label: string; title: string }> = [
  { value: 'normal', label: 'Normal', title: 'Roll one die' },
  { value: 'advantage', label: 'Adv', title: 'Advantage: roll two, keep the higher' },
  { value: 'disadvantage', label: 'Dis', title: 'Disadvantage: roll two, keep the lower' },
];

function NatChip({ nat, className }: { nat: Natural; className?: string }) {
  if (!nat) return null;
  return nat === 'nat20'
    ? <Chip tone="ok" className={className} data-dm="dice-nat">Natural 20</Chip>
    : <Chip tone="danger" className={className} data-dm="dice-nat">Critical fail</Chip>;
}

// ── Free roll ──

interface FreeResult { chosen: number; other: number; die: DieType; mode: AdvMode; nat: Natural }

function useTicker() {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => clear, []);
  /** Shuffle `onTick` 14 times with a slowing delay, then call `onLand`. */
  const run = useCallback((onTick: () => void, onLand: () => void) => {
    clear();
    let delay = 35, step = 0;
    const tick = () => {
      step++;
      if (step >= 14) { onLand(); return; }
      onTick();
      delay = Math.min(delay * 1.28, 130);
      timer.current = setTimeout(tick, delay);
    };
    tick();
  }, []);
  const later = useCallback((ms: number, fn: () => void) => { timer.current = setTimeout(fn, ms); }, []);
  return { run, later };
}

/** Scroll the result into view when a roll starts or lands (the party column scrolls). */
function useKeepInView(phase: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phase !== 'idle') ref.current?.scrollIntoView({ block: 'nearest' });
  }, [phase]);
  return ref;
}

function FreeRoll() {
  const [die, setDie] = useState<DieType>(20);
  const [mode, setMode] = useState<AdvMode>('normal');
  const [phase, setPhase] = useState<'idle' | 'rolling' | 'done'>('idle');
  const [anim, setAnim] = useState<[number, number]>([1, 1]);
  const [result, setResult] = useState<FreeResult | null>(null);
  const { run, later } = useTicker();
  const resultRef = useKeepInView(phase);

  function roll() {
    setPhase('rolling'); setResult(null);
    const { chosen, other } = rollWithMode(die, mode);
    const nat = natural(die, chosen);
    const d = die, m = mode;
    run(
      () => setAnim([rollDie(d), rollDie(d)]),
      () => {
        setAnim([chosen, other]);
        later(500, () => {
          setPhase('done');
          setResult({ chosen, other, die: d, mode: m, nat });
          pushRoll({ label: `d${d}${m !== 'normal' ? ` · ${modeShort(m)}` : ''}`, value: chosen, detail: m !== 'normal' ? `dropped ${other}` : '', nat });
        });
      },
    );
  }

  const rolling = phase === 'rolling';
  const two = (result?.mode ?? mode) !== 'normal';
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Die">
        {DICE.map((d) => (
          <button
            key={d}
            type="button"
            data-dm="die"
            aria-pressed={die === d}
            onClick={() => setDie(d)}
            className={cn(
              'h-8 rounded-md border text-xs font-medium tabular-nums',
              die === d ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-accent',
            )}
          >
            d{d}
          </button>
        ))}
      </div>
      <Segmented size="sm" value={mode} onChange={setMode} options={MODES} aria-label="Roll mode" data-dm="dice-mode" />
      <Button onClick={roll} disabled={rolling} data-dm="dice-roll">
        <Dices /> {rolling ? 'Rolling…' : `Roll d${die}`}
      </Button>
      {phase !== 'idle' && (
        <div ref={resultRef} className="flex items-center gap-3 rounded-md border border-border bg-secondary px-3 py-2" data-dm="dice-result" aria-live="polite">
          {rolling ? (
            <span className="text-3xl leading-none font-semibold text-muted-foreground tabular-nums">
              {anim[0]}{two && <span className="ml-2 text-lg">{anim[1]}</span>}
            </span>
          ) : result && (
            <>
              <span
                className={cn('text-3xl leading-none font-semibold tabular-nums', result.nat === 'nat20' && 'text-ok', result.nat === 'nat1' && 'text-danger')}
                data-dm="dice-kept"
              >
                {result.chosen}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-muted-foreground">
                <span>d{result.die}{result.mode !== 'normal' && ` · ${modeShort(result.mode)}`}</span>
                {result.mode !== 'normal' && <span>dropped <s className="tabular-nums" data-dm="dice-dropped">{result.other}</s></span>}
              </span>
              <NatChip nat={result.nat} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── Skill check ──

interface SkillResult { raw: number; other: number | null; mod: number; total: number; label: string; who: string; mult: number; mode: AdvMode; nat: Natural }
type SkillPhase = 'idle' | 'rolling' | 'raw' | 'mod' | 'done';

function SkillCheck() {
  const { characters, selectedId } = useStore();
  const [pickedId, setPickedId] = useState('');
  const [key, setKey] = useState('perception');
  const [mode, setMode] = useState<AdvMode>('normal');
  const [phase, setPhase] = useState<SkillPhase>('idle');
  const [anim, setAnim] = useState(1);
  const [result, setResult] = useState<SkillResult | null>(null);
  const { run, later } = useTicker();
  const resultRef = useKeepInView(phase);

  // The picked adventurer, else the one selected in the party list
  const charId = characters.some((c) => c.id === pickedId) ? pickedId : (selectedId && characters.some((c) => c.id === selectedId) ? selectedId : characters[0]?.id ?? '');
  const ch = characters.find((c) => c.id === charId) ?? null;
  const current = ch ? skillMod(ch, key) : null;

  function roll() {
    if (!ch) return;
    const { mod, mult } = skillMod(ch, key);
    const { chosen, other } = rollWithMode(20, mode);
    const res: SkillResult = {
      raw: chosen, other: mode !== 'normal' ? other : null, mod, total: chosen + mod,
      label: skillDef(key).label, who: ch.name || 'Character', mult, mode, nat: natural(20, chosen),
    };
    setPhase('rolling'); setResult(null);
    run(
      () => setAnim(rollDie(20)),
      () => {
        setAnim(chosen);
        later(380, () => {
          setPhase('raw'); setResult(res);
          later(400, () => {
            setPhase('mod');
            later(500, () => {
              setPhase('done');
              pushRoll({ label: `${res.who} · ${res.label}`, value: res.total, detail: `${res.raw} ${signed(res.mod)}${res.mode !== 'normal' ? ` · ${modeShort(res.mode)}` : ''}`, nat: res.nat });
            });
          });
        });
      },
    );
  }

  const rolling = phase === 'rolling';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2">
        <Field label="Adventurer">
          <SelectInput value={charId} onChange={(e) => setPickedId(e.target.value)} data-dm="skill-char">
            {characters.length === 0 && <option value="">No adventurers</option>}
            {characters.map((c) => <option key={c.id} value={c.id}>{c.name || 'Unnamed'}</option>)}
          </SelectInput>
        </Field>
        <Field label="Skill">
          <SelectInput value={key} onChange={(e) => setKey(e.target.value)} data-dm="skill-key">
            {SKILLS.map((s) => {
              if (!ch) return <option key={s.key} value={s.key}>{s.label}</option>;
              const { mod, mult } = skillMod(ch, s.key);
              return <option key={s.key} value={s.key}>{s.label} ({signed(mod)}{mult === 2 ? ', expertise' : mult === 1 ? ', proficient' : ''})</option>;
            })}
          </SelectInput>
        </Field>
      </div>
      <Segmented size="sm" value={mode} onChange={setMode} options={MODES} aria-label="Roll mode" data-dm="skill-mode" />
      <Button onClick={roll} disabled={rolling || !ch} data-dm="skill-roll">
        <Dices /> {rolling ? 'Rolling…' : `Roll ${skillDef(key).label}${current ? ` (${signed(current.mod)})` : ''}`}
      </Button>
      {phase !== 'idle' && (
        <div ref={resultRef} className="flex flex-col gap-1 rounded-md border border-border bg-secondary px-3 py-2" data-dm="skill-result" aria-live="polite">
          {rolling || !result ? (
            <span className="text-3xl leading-none font-semibold text-muted-foreground tabular-nums">{anim}</span>
          ) : (
            <>
              <span className="flex items-baseline gap-1.5 tabular-nums">
                <span className={cn('text-lg font-semibold', result.nat === 'nat20' && 'text-ok', result.nat === 'nat1' && 'text-danger')} data-dm="skill-raw">{result.raw}</span>
                {phase !== 'raw' && (
                  <>
                    <span className="text-lg text-muted-foreground" data-dm="skill-mod">{signed(result.mod)}</span>
                    {phase === 'done' && (
                      <>
                        <span className="text-lg text-muted-foreground">=</span>
                        <span className={cn('text-3xl leading-none font-semibold', result.nat === 'nat20' && 'text-ok', result.nat === 'nat1' && 'text-danger')} data-dm="skill-total">{result.total}</span>
                      </>
                    )}
                  </>
                )}
                <NatChip nat={phase === 'done' ? result.nat : null} className="ml-auto self-center" />
              </span>
              <span className="text-xs text-muted-foreground">
                {result.who} · {result.label}
                {result.mult >= 1 && ` · ${result.mult === 2 ? 'Expertise' : 'Proficient'}`}
                {result.mode !== 'normal' && ` · ${modeShort(result.mode)}`}
                {result.other !== null && <> · dropped <s className="tabular-nums">{result.other}</s></>}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── Panel ──

export function DicePanel() {
  const [tab, setTab] = useState<'free' | 'skill'>('free');
  const history = useRollLog();
  return (
    <div className="flex flex-col gap-3" data-dm="dice">
      <Segmented
        value={tab}
        onChange={setTab}
        options={[{ value: 'free', label: 'Free roll' }, { value: 'skill', label: 'Skill check' }]}
        aria-label="Roll type"
        data-dm="dice-tab"
      />
      {/* Both stay mounted, so a roll in one survives a look at the other */}
      <div hidden={tab !== 'free'}><FreeRoll /></div>
      <div hidden={tab !== 'skill'}><SkillCheck /></div>
      {history.length > 0 && (
        <div className="flex flex-col gap-1" data-dm="dice-history">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Recent rolls</span>
            <Button variant="ghost" size="icon-sm" className="size-6" onClick={clearRolls} aria-label="Clear recent rolls" title="Clear recent rolls">
              <Trash2 className="size-3.5" />
            </Button>
          </div>
          <ol className="flex flex-col">
            {history.map((h) => (
              <li key={h.id} className="flex items-baseline gap-2 border-t border-border py-1 text-xs first:border-t-0">
                <span className="min-w-0 flex-1 truncate">{h.label}</span>
                {h.detail && <span className="text-muted-foreground tabular-nums">{h.detail}</span>}
                <span className={cn('w-7 text-right text-sm font-semibold tabular-nums', h.nat === 'nat20' && 'text-ok', h.nat === 'nat1' && 'text-danger')}>{h.value}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
