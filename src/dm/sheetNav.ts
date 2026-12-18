import { getAppState } from '../store/useStore';
import { shell } from './shellState';

let select: ((id: string) => void) | null = null;

/** Set by the shell: how to select a character (the store's selectCharacter). */
export function registerSelectCharacter(fn: (id: string) => void) {
  select = fn;
}

/** Open a character's full sheet over the map. */
export function selectCharacterSheet(id: string) {
  if (getAppState().characters.some((c) => c.id === id)) select?.(id);
  shell.openSheet();
}
