/**
 * Building blocks for every DM surface: panels, menus, dialogs, the sheet.
 * Use these instead of hand-rolled controls so the Clean and Classic themes
 * stay consistent. Rules and examples: docs/dm-design.md.
 */
import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

// ── Text ─────────────────────────────────────────────────────────────────────

/** Small section heading: "Party", "Combat", "Saving throws". Cinzel caps in Classic. */
export function SectionTitle({ children, className, action, ...rest }: React.ComponentProps<'h3'> & { action?: React.ReactNode }) {
  const title = (
    <h3 className={cn('dm-head text-[11px] font-semibold tracking-wider text-muted-foreground uppercase', className)} {...rest}>
      {children}
    </h3>
  );
  if (!action) return title;
  return <div className="flex min-h-7 items-center justify-between gap-2">{title}{action}</div>;
}

/** Muted helper text under a control or at the foot of a panel. */
export function Hint({ className, ...rest }: React.ComponentProps<'p'>) {
  return <p className={cn('text-xs text-muted-foreground', className)} {...rest} />;
}

// ── Form controls ────────────────────────────────────────────────────────────

export const controlClass =
  'h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground tabular-nums ' +
  'placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 ' +
  'disabled:opacity-50';

export const TextInput = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(function TextInput({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(controlClass, className)} {...rest} />;
});

export const TextArea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(function TextArea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(controlClass, 'h-auto min-h-16 py-1.5 leading-snug', className)} {...rest} />;
});

export const SelectInput = React.forwardRef<HTMLSelectElement, React.ComponentProps<'select'>>(function SelectInput({ className, ...rest }, ref) {
  return <select ref={ref} className={cn(controlClass, 'pr-6', className)} {...rest} />;
});

/** Label above a control. `inline` puts the label to the left instead. */
export function Field({ label, children, className, inline, hint }: { label: React.ReactNode; children: React.ReactNode; className?: string; inline?: boolean; hint?: React.ReactNode }) {
  return (
    <label className={cn(inline ? 'flex items-center justify-between gap-3' : 'flex min-w-0 flex-col gap-1', className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** Checkbox with its label: the one checkbox style on the DM screen. */
export function Check({ checked, onChange, children, className, disabled, title, ...rest }: {
  checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; className?: string; disabled?: boolean; title?: string; 'data-dm'?: string; 'aria-label'?: string;
}) {
  return (
    <label className={cn('flex cursor-pointer items-center gap-2 text-sm select-none', disabled && 'cursor-default opacity-50', className)} title={title}>
      <input type="checkbox" className="size-3.5 flex-none accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} {...rest} />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/** A row of mutually exclusive choices (Letter / A4, Bright / Dim / Dark…). */
export function Segmented<T extends string>({ value, onChange, options, className, size = 'default', ...rest }: {
  value: T; onChange: (v: T) => void; options: Array<{ value: T; label: React.ReactNode; title?: string }>;
  className?: string; size?: 'default' | 'sm'; 'aria-label'?: string; 'data-dm'?: string;
}) {
  return (
    <div role="group" className={cn('flex rounded-md border border-border bg-background p-0.5', className)} {...rest}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-[calc(var(--radius)-2px)] font-medium whitespace-nowrap',
            size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-sm',
            value === o.value ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** − value + stepper for small counts (quantity, slots, rounds). */
export function Stepper({ value, onChange, min = 0, max = Infinity, className, label }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; className?: string; label?: string;
}) {
  const btn = 'grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40';
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} role="group" aria-label={label}>
      <button type="button" className={btn} aria-label={label ? `Decrease ${label}` : 'Decrease'} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <span className="min-w-6 text-center text-sm tabular-nums">{value}</span>
      <button type="button" className={btn} aria-label={label ? `Increase ${label}` : 'Increase'} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </span>
  );
}

// ── Display ──────────────────────────────────────────────────────────────────

/** Pill for conditions, tags and small states. */
export function Chip({ className, tone = 'default', ...rest }: React.ComponentProps<'span'> & { tone?: 'default' | 'primary' | 'danger' | 'ok' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 text-xs leading-5 whitespace-nowrap',
        tone === 'default' && 'border-border bg-secondary text-foreground',
        tone === 'primary' && 'border-primary/40 bg-primary/10 text-primary',
        tone === 'danger' && 'border-destructive/40 bg-destructive/10 text-destructive',
        tone === 'ok' && 'border-ok/40 bg-ok/10 text-ok',
        className,
      )}
      {...rest}
    />
  );
}

/** A labelled number: "AC 18", "Spell DC 14". */
export function Stat({ label, value, sub, className, ...rest }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; className?: string; 'data-dm'?: string; title?: string }) {
  return (
    <div className={cn('flex min-w-14 flex-col items-center rounded-md border border-border bg-secondary px-2 py-1.5', className)} {...rest}>
      <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className="text-lg leading-tight font-semibold tabular-nums">{value}</span>
      {sub && <span className="text-[10px] text-muted-foreground">{sub}</span>}
    </div>
  );
}

/** Thin progress bar (HP, slots, resources). `tone` is a bg-* class. */
export function Meter({ value, max, tone = 'bg-primary', className }: { value: number; max: number; tone?: string; className?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span className={cn('block h-1.5 overflow-hidden rounded-full bg-border', className)}>
      <span className={cn('block h-full', tone)} style={{ width: `${pct}%` }} />
    </span>
  );
}

/** Rounded block for grouping content inside a panel or the sheet. */
export function Card({ className, ...rest }: React.ComponentProps<'div'>) {
  return <div className={cn('rounded-md border border-border bg-card', className)} {...rest} />;
}

/** Floating surface for map menus and panels (positioned by the caller). */
export const Panel = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(function Panel({ className, ...rest }, ref) {
  return (
    <div
      ref={ref}
      className={cn('flex flex-col gap-3 rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-xl', className)}
      {...rest}
    />
  );
});

/** Clickable row inside a panel list (a party member, a saved scene, a light preset). */
export function ListRow({ className, active, ...rest }: React.ComponentProps<'button'> & { active?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
        active && 'bg-primary/10 text-primary ring-1 ring-primary/40',
        className,
      )}
      {...rest}
    />
  );
}

// ── Dialog ───────────────────────────────────────────────────────────────────

/**
 * The DM dialog: title, optional description, scrolling body, footer of
 * actions (right-aligned; primary action last). Closes on Esc and outside click
 * unless `dismissable` is false.
 */
export function DmDialog({ open, onOpenChange, title, description, children, footer, className, bodyClassName, dismissable = true, headerAction, ...rest }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: React.ReactNode; description?: React.ReactNode;
  children?: React.ReactNode; footer?: React.ReactNode; className?: string; bodyClassName?: string; dismissable?: boolean;
  headerAction?: React.ReactNode; 'data-dm'?: string;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-[1200] bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          onEscapeKeyDown={(e) => { if (!dismissable) e.preventDefault(); }}
          onPointerDownOutside={(e) => { if (!dismissable) e.preventDefault(); }}
          onInteractOutside={(e) => { if (!dismissable) e.preventDefault(); }}
          className={cn(
            'fixed top-1/2 left-1/2 z-[1201] flex max-h-[calc(100vh-4rem)] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-lg border border-border bg-card text-card-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            className,
          )}
          {...rest}
        >
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <DialogPrimitive.Title className="dm-head text-base font-semibold">{title}</DialogPrimitive.Title>
              {description
                ? <DialogPrimitive.Description className="text-sm text-muted-foreground">{description}</DialogPrimitive.Description>
                : <DialogPrimitive.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</DialogPrimitive.Description>}
            </div>
            {headerAction}
            {dismissable && (
              <DialogPrimitive.Close className="-mr-1 grid size-7 flex-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Close">
                <X className="size-4" />
              </DialogPrimitive.Close>
            )}
          </div>
          {children !== undefined && <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>{children}</div>}
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Titled block on the character sheet and in dialogs: SectionTitle (+ action on
 * the right) over its content.
 */
export function Section({ title, action, children, className, ...rest }: {
  title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; 'data-dm'?: string;
}) {
  return (
    <section className={cn('flex flex-col gap-2', className)} {...rest}>
      <SectionTitle action={action}>{title}</SectionTitle>
      {children}
    </section>
  );
}
