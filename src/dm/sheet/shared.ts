/** Small pieces shared by the character sheet's blocks and dialogs. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Character } from '../../types/character';
import { rollDie } from '../../utils/rng';

export type UpdateSelected = (updater: (ch: Character) => Character) => void;
export interface SheetProps {
  ch: Character;
  updateSelected: UpdateSelected;
}

export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/**
 * Inline number on the sheet: looks like text until hovered or focused. The
 * DM host (`.dm-legacy-host`) draws a border on every input, hence the `!`.
 */
export const inlineNumber =
  'h-8 w-full min-w-0 rounded-md border border-transparent! bg-transparent px-1 text-center tabular-nums text-foreground ' +
  'hover:border-input! focus-visible:border-ring! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30';

export type RollPhase = 'choose' | 'rolling' | 'landing' | 'result';

/**
 * A d20 that tumbles for a moment before it lands. The final roll is drawn
 * first (the checks feed it through crypto.getRandomValues), then the
 * animation shows random faces; `onLanded` gets the final roll.
 */
export function useD20(onLanded: (roll: number) => void) {
  const [phase, setPhase] = useState<RollPhase>('choose');
  const [face, setFace] = useState(1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const landed = useRef(onLanded);
  useEffect(() => { landed.current = onLanded; });
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const roll = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setPhase('rolling');
    const final = rollDie(20);
    let delay = 35;
    let step = 0;
    const tick = () => {
      step++;
      if (step >= 14) {
        setFace(final);
        setPhase('landing');
        timer.current = setTimeout(() => {
          setPhase('result');
          landed.current(final);
        }, 500);
        return;
      }
      setFace(rollDie(20));
      delay = Math.min(delay * 1.28, 130);
      timer.current = setTimeout(tick, delay);
    };
    tick();
  }, []);

  return { phase, face, roll, reset: () => setPhase('choose') };
}
