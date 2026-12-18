import type { Character } from '../../types/character';
import { Avatar } from './Avatar';

/** Read-only list of adventurers (what an import file or a share link holds). */
export function PartyList({ characters }: { characters: Character[] }) {
  return (
    <ul className="flex max-h-64 flex-col overflow-y-auto rounded-md border border-border" data-dm="party-list">
      {characters.map((ch) => (
        <li key={ch.id} className="flex items-center gap-2 border-t border-border px-3 py-2 first:border-t-0">
          <Avatar ch={ch} />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate font-medium">{ch.name || 'Unnamed'}</span>
            <span className="truncate text-xs text-muted-foreground">
              {[ch.class && `${ch.class} ${ch.level}`, ch.race].filter(Boolean).join(' · ') || 'No class set'}
            </span>
          </span>
        </li>
      ))}
      {characters.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">An empty party.</li>}
    </ul>
  );
}
