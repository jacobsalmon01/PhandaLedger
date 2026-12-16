/**
 * Party data: export the party (with the combat roster and the battle map) to
 * a JSON file, or import one. Import replaces the party, so the dialog shows
 * what the file holds and asks before loading it.
 */
import { useRef, useState } from 'react';
import { AlertTriangle, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useStore } from '../../store/useStore';
import { getBattleMapExport, loadBattleMapExport } from '../../store/useBattleMapStore';
import { exportParty, ImportValidationError, parseImportFile, type PartyExport } from '../../utils/importExport';
import { Card, DmDialog, Hint } from '../kit';
import { shell, useShell } from '../shellState';
import { PartyList } from './PartyList';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ImportConfirm({ pending, currentCount }: { pending: { data: PartyExport; filename: string }; currentCount: number }) {
  const { data } = pending;
  return (
    <div className="flex flex-col gap-3" data-dm="party-import-confirm">
      <p className="text-sm">
        Replace the current <strong>{plural(currentCount, 'adventurer')}</strong> with{' '}
        <strong>{plural(data.characters.length, 'adventurer')}</strong> from <span className="text-muted-foreground">{pending.filename}</span>.
      </p>
      {currentCount > 0 && (
        <p className="flex gap-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          <AlertTriangle className="mt-0.5 size-4 flex-none" />
          <span>The current party will be lost. Export it first if you want to keep it.</span>
        </p>
      )}
      <PartyList characters={data.characters} />
      {!!(data.initiative?.length || data.battleMap) && (
        <Hint>
          Also restored:{' '}
          {[
            data.initiative?.length ? `the combat roster (${plural(data.initiative.length, 'combatant')})` : null,
            data.battleMap ? 'the battle map (tokens, grid, fog)' : null,
          ].filter(Boolean).join(' and ')}.
        </Hint>
      )}
    </div>
  );
}

export function PartyDataDialog() {
  const { dialog } = useShell();
  const { characters, selectedId, initiative, replaceParty } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: PartyExport; filename: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = dialog === 'party-data';

  function close() { setPending(null); setError(null); shell.close(); }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be picked again after Cancel
    if (!file) return;
    setError(null);
    try {
      setPending({ data: await parseImportFile(file), filename: file.name });
    } catch (err) {
      setError(err instanceof ImportValidationError || err instanceof Error
        ? err.message
        : 'Could not read the file. Make sure it is a valid PhandaLedger save.');
    }
  }

  function load() {
    if (!pending) return;
    replaceParty(pending.data);
    if (pending.data.battleMap) loadBattleMapExport(pending.data.battleMap);
    close();
  }

  return (
    <DmDialog
      open={open}
      onOpenChange={(o) => { if (!o) close(); }}
      title={pending ? 'Import party' : 'Party data'}
      description={pending ? 'Check what the file holds before loading it.' : 'Save the party to a file, or load one saved earlier.'}
      data-dm="party-data"
      footer={pending && (
        <>
          <Button variant="outline" onClick={() => setPending(null)}>Cancel</Button>
          <Button onClick={load} data-dm="party-import-load">Load party</Button>
        </>
      )}
    >
      {pending ? (
        <ImportConfirm pending={pending} currentCount={characters.length} />
      ) : (
        <div className="flex flex-col gap-3">
          <Card className="flex items-center gap-3 bg-secondary p-3">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium">Export</span>
              <Hint>The party ({plural(characters.length, 'adventurer')}), the combat roster and the battle map, as JSON.</Hint>
            </span>
            <Button
              variant="outline"
              onClick={() => exportParty(characters, selectedId, initiative, getBattleMapExport())}
              disabled={characters.length === 0}
              title="Export party to JSON"
              data-dm="party-export"
            >
              <Download /> Export
            </Button>
          </Card>
          <Card className="flex items-center gap-3 bg-secondary p-3">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium">Import</span>
              <Hint>Load a saved file. You see what it holds before it replaces the party.</Hint>
            </span>
            <Button variant="outline" onClick={() => fileRef.current?.click()} title="Import party from JSON" data-dm="party-import">
              <Upload /> Import…
            </Button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onFile} />
          </Card>
          {error && <p className="text-sm text-danger" role="alert" data-dm="party-import-error">{error}</p>}
        </div>
      )}
    </DmDialog>
  );
}
