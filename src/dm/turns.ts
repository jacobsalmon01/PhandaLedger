/** Turn order helpers for the new DM screen (groups share a turn). */
import { useEffect, useState } from 'react';
import { advanceTurn } from '../store/useCombatUi';
import { getAppState } from '../store/useStore';
import { onPlayerCountChange, onStatusChange, type WsStatus } from '../store/wsClient';
import { turnUnits } from './combatGroups';

/** Move the turn forward or back by one unit (a group of enemies is one unit). */
export function nextTurn(dir: 1 | -1) {
  // Read the roster at call time so key handlers never act on a stale render.
  const units = turnUnits(getAppState().initiative);
  advanceTurn(units.map((u) => u.leaderId), dir);
}

/** The player-watcher count, for the DM (0 while no server or no players). */
export function useWatchers(): { count: number; status: WsStatus } {
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState<WsStatus>('connecting');
  useEffect(() => onStatusChange(setStatus), []);
  useEffect(() => onPlayerCountChange(setCount), []);
  return { count, status };
}
