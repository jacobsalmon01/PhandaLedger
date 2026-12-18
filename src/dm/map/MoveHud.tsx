/**
 * Battle mode, DM side: the readout under a ghost move ("10 / 30 ft") with
 * Move and Cancel. Sits in map coordinates but keeps its screen size at any zoom.
 * (Players see their own read-only readout from legacy.css.)
 */
import { Check as CheckIcon, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Kbd } from '../Kbd';

export function MoveHud({ x, y, zoom, usedFt, totalFt, hasMoved, onConfirm, onCancel }: {
  x: number; y: number; zoom: number; usedFt: number; totalFt: number; hasMoved: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const tone = usedFt > totalFt ? 'text-danger' : usedFt >= totalFt * 0.75 ? 'text-warn' : 'text-ok';
  return (
    <div
      className="absolute z-10 flex origin-top items-center gap-1 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-xl"
      style={{ left: x, top: y, transform: `translateX(-50%) scale(${1 / zoom})` }}
      onPointerDown={(e) => e.stopPropagation()}
      data-dm="move-hud"
    >
      <span className="px-1.5 whitespace-nowrap tabular-nums" title="Feet moved / speed">
        <span className={cn('font-semibold', tone)} data-dm="move-used">{usedFt}</span>
        <span className="text-muted-foreground"> / <span data-dm="move-total">{totalFt} ft</span></span>
      </span>
      <button
        type="button"
        className="flex h-7 items-center gap-1 rounded-md bg-heal-strong px-2 text-xs font-medium text-white hover:bg-heal-strong/90 disabled:opacity-40"
        disabled={!hasMoved}
        onPointerDown={(e) => { e.stopPropagation(); onConfirm(); }}
        title="Confirm the move"
        data-dm="move-confirm"
      >
        <CheckIcon className="size-3.5" /> Move
      </button>
      <button
        type="button"
        className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        onPointerDown={(e) => { e.stopPropagation(); onCancel(); }}
        title="Cancel the move (Esc)"
        aria-label="Cancel move"
        data-dm="move-cancel"
      >
        <X className="size-3.5" /> <Kbd>Esc</Kbd>
      </button>
    </div>
  );
}
