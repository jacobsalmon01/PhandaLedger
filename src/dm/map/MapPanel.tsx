/**
 * Shared pieces for the DM's map menus (add token, spell area, scenes, grid,
 * lights): the floating panel itself, colour swatches and shape icons.
 * Candidates for src/dm/kit.tsx once another surface needs them.
 */
import * as React from 'react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import type { MapTemplate } from '../../types/battlemap';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keep Tab inside the panel while it is open (the map stays clickable, so the popover is not modal). */
function trapTab(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/**
 * Floating map panel: the kit `Panel` look on a Radix popover, so it opens next
 * to the control that opened it (its Popover trigger or anchor), closes on Esc
 * and outside click, and keeps Tab inside. Esc stops here: it does not also
 * leave the map mode or clear the selection.
 */
export const MapPanel = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof PopoverPrimitive.Content>>(function MapPanel(
  { className, children, onEscapeKeyDown, onKeyDown, onInteractOutside, onCloseAutoFocus, align = 'start', sideOffset = 6, ...rest }, ref,
) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        onEscapeKeyDown={(e) => { e.stopPropagation(); onEscapeKeyDown?.(e); }}
        // Switching the Clean / Classic look leaves an open menu open
        onInteractOutside={(e) => { if ((e.target as Element | null)?.closest?.('[data-dm="look"]')) e.preventDefault(); onInteractOutside?.(e); }}
        onKeyDown={(e) => { trapTab(e); onKeyDown?.(e); }}
        // Switching straight to another map panel (A while Add token is open): Radix hands focus
        // back to this panel's button a tick after it closes, which the new panel would read as
        // focus moving outside and close. Leave focus where the new panel put it.
        onCloseAutoFocus={(e) => { if (document.querySelector('[data-map-panel]')) e.preventDefault(); onCloseAutoFocus?.(e); }}
        data-map-panel=""
        className={cn(
          'z-50 flex max-h-(--radix-popover-content-available-height) w-[320px] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-xl outline-none',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...rest}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
});

/** A row of colour swatches (token colours, spell-area colours). */
export function Swatches({ colors, value, onChange, className, size = 'default' }: {
  colors: Array<{ name: string; hex: string }>; value: string; onChange: (hex: string) => void; className?: string; size?: 'default' | 'sm';
}) {
  return (
    <div role="group" aria-label="Colour" className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {colors.map((c) => (
        <button
          key={c.hex}
          type="button"
          title={c.name}
          aria-label={`Colour ${c.name}`}
          aria-pressed={value === c.hex}
          data-color={c.hex}
          onClick={() => onChange(c.hex)}
          className={cn(
            'rounded-full border border-black/30 ring-offset-2 ring-offset-popover',
            size === 'sm' ? 'size-5' : 'size-6',
            value === c.hex ? 'ring-2 ring-foreground' : 'hover:ring-2 hover:ring-border',
          )}
          style={{ background: c.hex }}
        />
      ))}
    </div>
  );
}

/** Tiny outline of a spell-area shape. */
export function ShapeIcon({ type, className }: { type: MapTemplate['type']; className?: string }) {
  const s = 16;
  const c = s / 2;
  const r = s * 0.42;
  const common = { fill: 'currentColor', fillOpacity: 0.25, stroke: 'currentColor', strokeWidth: 1.5 };
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden className={cn('size-4 flex-none', className)}>
      {type === 'circle' && <circle cx={c} cy={c} r={r} {...common} />}
      {type === 'cone' && <path d={`M ${c} ${c + r * 0.6} L ${c - r} ${c - r * 0.7} Q ${c} ${c - r * 1.2} ${c + r} ${c - r * 0.7} Z`} {...common} />}
      {type === 'line' && <rect x={1.5} y={c - 2.5} width={s - 3} height={5} rx={1} {...common} />}
      {type === 'cube' && <rect x={c - r * 0.8} y={c - r * 0.8} width={r * 1.6} height={r * 1.6} {...common} />}
    </svg>
  );
}

/**
 * Label above a group of buttons (swatches, a Segmented, a Stepper). Use this
 * instead of the kit's `Field` there: a <label> names only its first button,
 * so `Field` would rename "Tiny" to "Size Tiny Medium…".
 */
export function FieldGroup({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  const id = React.useId();
  return (
    <div role="group" aria-labelledby={id} className={cn('flex min-w-0 flex-col gap-1', className)}>
      <span id={id} className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
