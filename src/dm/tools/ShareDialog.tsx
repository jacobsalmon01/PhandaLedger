/**
 * Share via link: the whole party or one adventurer, encoded into the link
 * itself (src/utils/shareUrl.ts, portraits left out) and copied to the
 * clipboard. The copied link stays on screen to copy again or by hand.
 */
import { useState } from 'react';
import { Check as CheckIcon, Copy, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStore } from '../../store/useStore';
import { buildShareUrl } from '../../utils/shareUrl';
import { DmDialog, Field, Hint, Segmented, SelectInput, TextInput } from '../kit';
import { shell, useShell } from '../shellState';

type Mode = 'all' | 'one';
type Phase = 'menu' | 'building' | 'copied' | 'error';

function ShareBody({ onClose }: { onClose: () => void }) {
  const { characters, selectedId } = useStore();
  const [mode, setMode] = useState<Mode>('all');
  // Starts on the adventurer selected in the party list
  const [pickedId, setPickedId] = useState(() => selectedId ?? characters[0]?.id ?? '');
  const [phase, setPhase] = useState<Phase>('menu');
  const [url, setUrl] = useState('');

  const picked = characters.find((c) => c.id === pickedId);

  async function copy() {
    const chars = mode === 'all' ? characters : characters.filter((c) => c.id === pickedId);
    const sid = mode === 'all' ? selectedId : (pickedId || null);
    if (chars.length === 0) return;
    setPhase('building');
    try {
      const link = await buildShareUrl(chars, sid);
      setUrl(link);
      await navigator.clipboard.writeText(link);
      setPhase('copied');
    } catch {
      setPhase('error');
    }
  }

  const disabled = phase === 'building' || characters.length === 0 || (mode === 'one' && !picked);

  if (phase === 'copied' || phase === 'error') {
    const ok = phase === 'copied';
    return (
      <DmDialog
        open
        onOpenChange={(o) => { if (!o) onClose(); }}
        title={ok ? 'Link copied' : 'Could not copy the link'}
        description={ok
          ? 'Send it to your players: it opens in any browser, nothing to install.'
          : 'The browser refused clipboard access. Copy the link below by hand, or check the site permissions.'}
        data-dm="share"
        footer={
          <>
            <Button variant="outline" onClick={() => setPhase('menu')}>Back</Button>
            {url && <Button variant="outline" onClick={() => { navigator.clipboard.writeText(url).catch(() => {}); }}><Copy /> Copy again</Button>}
            <Button onClick={onClose} data-dm="share-done">Done</Button>
          </>
        }
      >
        <div className="flex flex-col gap-2" data-dm={ok ? 'share-copied' : 'share-error'}>
          {ok && (
            <p className="flex items-center gap-2 text-sm text-ok">
              <CheckIcon className="size-4" />
              {mode === 'all' ? `The whole party (${characters.length})` : picked?.name || 'One adventurer'} is in the link.
            </p>
          )}
          {url && (
            <Field label="Link">
              <TextInput readOnly value={url} onFocus={(e) => e.currentTarget.select()} data-dm="share-url" />
            </Field>
          )}
        </div>
      </DmDialog>
    );
  }

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title="Share via link"
      description="The link carries the adventurers themselves: no account, no server."
      data-dm="share"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={copy} disabled={disabled} data-dm="share-copy">
            <Link2 /> {phase === 'building' ? 'Encoding…' : 'Copy link'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[{ value: 'all', label: `Whole party (${characters.length})` }, { value: 'one', label: 'One adventurer' }]}
          aria-label="What to share"
          data-dm="share-mode"
        />
        {mode === 'one' && (
          <Field label="Adventurer">
            <SelectInput value={pickedId} onChange={(e) => setPickedId(e.target.value)} data-dm="share-pick">
              {characters.length === 0 && <option value="">No adventurers</option>}
              {characters.map((c) => <option key={c.id} value={c.id}>{c.name || 'Unnamed'}</option>)}
            </SelectInput>
          </Field>
        )}
        <Hint>Portraits are left out to keep the link short.</Hint>
      </div>
    </DmDialog>
  );
}

export function ShareDialog() {
  const { dialog } = useShell();
  if (dialog !== 'share') return null;
  return <ShareBody onClose={() => shell.close()} />;
}
