import { cn } from '@/lib/utils';

/** A key cap, e.g. <Kbd>N</Kbd>. */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd className={cn('rounded border border-current/40 px-1 font-mono text-[10px] leading-4 opacity-80', className)}>
      {children}
    </kbd>
  );
}
