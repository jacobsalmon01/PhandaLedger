/**
 * Small pieces shared by the sheet's Combat, Spells and Inventory tabs and the
 * spell compendium. Built on the kit (src/dm/kit.tsx); see docs/dm-design.md.
 */
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { NumericInput } from '../../components/NumericInput';
import { controlClass } from '../kit';

/** A number field that may be cleared while typing; commits on blur or Enter. */
export function NumField({ className, ...rest }: React.ComponentProps<typeof NumericInput>) {
  return <NumericInput className={cn(controlClass, 'w-16 text-center', className)} {...rest} />;
}

/** Icon-only row action (edit, remove…): ghost button with a name and a tooltip. */
export function IconAction({ label, className, children, ...rest }: React.ComponentProps<'button'> & { label: string }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} className={cn('size-7 text-muted-foreground hover:text-foreground [&_svg]:size-3.5', className)} {...rest}>
      {children}
    </Button>
  );
}

/** Spell text from the SRD data (HTML with <br> and <strong>), in the theme's body face. */
export function SpellText({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn('text-sm leading-relaxed text-foreground [&_p]:mb-2 [&_strong]:font-semibold [&_em]:italic [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_table]:my-2 [&_td]:pr-3 [&_th]:pr-3 [&_th]:text-left', className)}
      dangerouslySetInnerHTML={{ __html: html.replace(/<br\s*\/?>/gi, '<br/>') }}
    />
  );
}

/** Dense "label value" pair for meta lines (Range 60 ft). */
export function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm">{children}</span>
    </span>
  );
}
