import { cn } from '@/lib/utils';
import type { Character } from '../../types/character';

/** An adventurer's cropped portrait, or their initials: party strip, rest and share lists. */
export function Avatar({ ch, className }: { ch: Pick<Character, 'name' | 'portrait' | 'portraitCrop'>; className?: string }) {
  const crop = ch.portraitCrop ?? { offsetX: 0, offsetY: 0, scale: 1 };
  if (ch.portrait) {
    return (
      <span className={cn('relative size-7 flex-none overflow-hidden rounded-full border border-border', className)}>
        <img
          src={ch.portrait}
          alt=""
          className="absolute inset-0 size-full max-w-none object-cover"
          style={{
            transform: `translate(${crop.offsetX * 100}%, ${crop.offsetY * 100}%) scale(${crop.scale})`,
          }}
        />
      </span>
    );
  }
  return (
    <span className={cn('grid size-7 flex-none place-items-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground', className)}>
      {(ch.name || '?').slice(0, 2).toUpperCase()}
    </span>
  );
}
