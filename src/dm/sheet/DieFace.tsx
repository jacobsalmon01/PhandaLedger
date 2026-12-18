import { cn } from '@/lib/utils';
import type { RollPhase } from './shared';

/** The d20 in the death-save and concentration dialogs, while it rolls and once it lands. */
export function DieFace({ phase, face, tone, label, ...rest }: {
  phase: RollPhase; face: number; tone?: 'ok' | 'danger' | 'primary'; label: string; 'data-dm'?: string;
}) {
  return (
    <span className="flex flex-col items-center gap-1">
      <span
        className={cn(
          'grid size-16 place-items-center rounded-lg border-2 bg-background text-3xl font-bold tabular-nums transition-transform',
          phase === 'rolling' && 'animate-pulse border-border text-muted-foreground',
          phase === 'landing' && 'scale-110 border-primary text-primary',
          phase === 'result' && (tone === 'ok' ? 'border-ok text-ok' : tone === 'danger' ? 'border-danger text-danger' : 'border-primary text-primary'),
        )}
        {...rest}
      >
        {face}
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  );
}
