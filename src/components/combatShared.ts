/** Combat-board logic shared by the legacy board and the new DM screen. */
import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { useCombatUi } from '../store/useCombatUi';
import { broadcastTurnBanner, isPlayerMode } from '../store/wsClient';
import type { InitiativeEntry } from '../types/initiative';
import type { Character } from '../types/character';

/** Display name of a combat entry: a PC row shows its character's current name. */
export function entryDisplayName(entry: InitiativeEntry, characters: Character[]): string {
  if (entry.characterId) {
    const ch = characters.find((c) => c.id === entry.characterId);
    if (ch) return ch.name || 'Unnamed';
  }
  return entry.name;
}

/**
 * Broadcast the turn banner to the projector whenever the active turn moves.
 * Mounted by whichever combat board the DM screen shows (it renders nothing),
 * so ending combat clears the table display too.
 */
export function useTurnBannerBroadcast() {
  const { characters, initiative } = useStore();
  const { activeId, round } = useCombatUi();
  const sorted = [...initiative].sort((a, b) => b.initiative - a.initiative);
  const activeIdx = sorted.findIndex((e) => e.id === activeId);
  const current = activeIdx >= 0 ? sorted[activeIdx] : null;
  const next = sorted.length > 0 && activeIdx >= 0 ? sorted[(activeIdx + 1) % sorted.length] : null;
  useEffect(() => {
    if (isPlayerMode) return;
    // NPC names are DM-only lore — the table just sees "Enemy Turn" so the
    // banner can't leak what the DM called the creature.
    broadcastTurnBanner(current
      ? {
          round,
          nowName: current.type === 'npc' ? 'Enemy Turn' : entryDisplayName(current, characters),
          nextName: next && next.id !== current.id
            ? (next.type === 'npc' ? 'Enemy' : entryDisplayName(next, characters))
            : null,
        }
      : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, round, initiative, characters]);
}

