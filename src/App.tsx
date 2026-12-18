import { useState, useEffect } from 'react';
import { BattleMap } from './components/BattleMap';
import { PlayerView } from './components/player/PlayerView';
import { useStore } from './store/useStore';
import { isPlayerMode, isProjectorMode } from './store/wsClient';
import { parseShareHash } from './utils/shareUrl';
import type { PartyExport } from './utils/importExport';
import { DmApp } from './dm/DmApp';
import { IncomingShareDialog } from './dm/tools/IncomingShareDialog';

// ── App ───────────────────────────────────────────────────────────────────────

export default function App() {
  const { characters, replaceParty, mergeCharacters } = useStore();
  const [incomingShare, setIncomingShare] = useState<PartyExport | null>(null);

  // Apply player-mode / projector-mode body class for CSS-based enforcement.
  useEffect(() => {
    if (isProjectorMode) document.body.classList.add('projector-mode');
    else if (isPlayerMode) document.body.classList.add('player-mode');
    return () => {
      document.body.classList.remove('player-mode');
      document.body.classList.remove('projector-mode');
    };
  }, []);

  // Detect a share hash on mount and offer to load it.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith('#share=')) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    parseShareHash(hash).then((parsed: PartyExport | null) => {
      if (parsed) setIncomingShare(parsed);
    });
  }, []);

  function handleAdd() {
    if (!incomingShare) return;
    mergeCharacters(incomingShare.characters);
    setIncomingShare(null);
  }

  function handleReplace() {
    if (!incomingShare) return;
    replaceParty(incomingShare);
    setIncomingShare(null);
  }

  if (isProjectorMode) {
    return <div className="projector-root"><BattleMap /></div>;
  }

  if (isPlayerMode) {
    return <PlayerView />;
  }

  const shareModal = incomingShare && (
    <IncomingShareDialog
      incoming={incomingShare}
      currentCount={characters.length}
      onAdd={handleAdd}
      onReplace={handleReplace}
      onCancel={() => setIncomingShare(null)}
    />
  );

  return (
    <>
      <DmApp />
      {shareModal}
    </>
  );
}
