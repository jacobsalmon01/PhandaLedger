import { Button } from '@/components/ui/button';
import type { PartyExport } from '../../utils/importExport';
import { DmDialog } from '../kit';
import { PartyList } from './PartyList';

/** A share link (#share=) was opened on the DM screen: add the adventurers, replace the party, or dismiss. */
export function IncomingShareDialog({ incoming, currentCount, onAdd, onReplace, onCancel }: {
  incoming: PartyExport; currentCount: number; onAdd: () => void; onReplace: () => void; onCancel: () => void;
}) {
  const count = incoming.characters.length;
  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onCancel(); }}
      title="Party shared with you"
      description={count === 1
        ? `${incoming.characters[0].name || 'Someone'} was shared via link.`
        : `${count} adventurers were shared via link.`}
      className="w-[min(480px,calc(100vw-2rem))]"
      data-dm="incoming-share"
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>Dismiss</Button>
          {currentCount > 0 && (
            <Button variant="danger" onClick={onReplace} title={`Removes the current party (${currentCount})`}>Replace party</Button>
          )}
          <Button onClick={onAdd}>Add to party</Button>
        </>
      }
    >
      <PartyList characters={incoming.characters} />
    </DmDialog>
  );
}
