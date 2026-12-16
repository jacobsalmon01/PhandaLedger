/**
 * Scenes: saved floors and set-ups (load with a confirm, save as, overwrite,
 * rename, delete) and the library file (export, import). Opened from the top
 * bar's Scene button, or from the empty map.
 */
import { useEffect, useRef, useState } from 'react';
import { Check as CheckIcon, Download, Pencil, Save, Trash2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  listScenes, saveSceneAs, overwriteScene, renameScene, deleteScene, loadScene,
  exportSceneLibrary, importSceneLibrary, type SceneSummary,
} from '../../store/useBattleMapStore';
import { useStore } from '../../store/useStore';
import { setMapUi, setSceneName, useMapUi } from '../../store/useMapUi';
import { triggerDownload } from '../../utils/importExport';
import { Chip, DmDialog, Field, Hint, SectionTitle, TextInput } from '../kit';

function fmtDate(ts: number) {
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** The scene list, library import / export and "save current scene". */
export function ScenePanel() {
  const { initiative } = useStore();
  const { mapLoaded } = useMapUi();
  const npcEntries = initiative.filter((e) => e.type === 'npc');
  const [scenes, setScenes] = useState<SceneSummary[] | null>(null);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [armed, setArmed] = useState<{ id: string; action: 'delete' | 'overwrite' } | null>(null);
  const [savedFlash, setSavedFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const refresh = () => { listScenes().then(setScenes); };
  useEffect(refresh, []);
  useEffect(() => { if (!savedFlash) return; const t = setTimeout(() => setSavedFlash(null), 1800); return () => clearTimeout(t); }, [savedFlash]);
  useEffect(() => { if (!status) return; const t = setTimeout(() => setStatus(null), 3000); return () => clearTimeout(t); }, [status]);
  // Two-step destructive buttons disarm after a moment
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 2500); return () => clearTimeout(t); }, [armed]);

  async function exportLibrary() {
    const lib = await exportSceneLibrary();
    if (!lib || lib.scenes.length === 0) { setStatus('Nothing to export'); return; }
    triggerDownload(`phandaLedger-scenes-${new Date().toISOString().slice(0, 10)}.json`, lib);
    setStatus(`${lib.scenes.length} exported`);
  }
  async function importFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const n = await importSceneLibrary(JSON.parse(await file.text()) as unknown);
      if (n < 0) setStatus('Not a scene file');
      else { setStatus(`${n} imported`); refresh(); }
    } catch {
      setStatus('Not a scene file');
    }
  }
  async function saveAs() {
    const name = newName.trim();
    if (!name || !mapLoaded || busy) return;
    setBusy(true);
    if (await saveSceneAs(name, npcEntries)) setSceneName(name);
    setNewName('');
    refresh();
    setBusy(false);
  }
  async function commitRename(id: string) {
    const name = renameVal.trim();
    if (name) await renameScene(id, name);
    setRenamingId(null);
    refresh();
  }
  async function runArmed(s: SceneSummary) {
    const action = armed?.action;
    setArmed(null);
    if (action === 'overwrite') {
      if (await overwriteScene(s.id, npcEntries)) { setSavedFlash(s.id); setSceneName(s.name); }
    } else if (action === 'delete') {
      await deleteScene(s.id);
    }
    refresh();
  }

  return (
    <>
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto p-3">
        <SectionTitle
          action={(
            <span className="flex items-center gap-0.5">
              {status && <span className="mr-1 text-xs text-muted-foreground" role="status" data-dm="scene-status">{status}</span>}
              <Button variant="ghost" size="sm" disabled={!scenes || scenes.length === 0} onClick={exportLibrary} title="Export scenes: every map, layout and enemy roster as one .json, for another machine or a backup">
                <Download /> Export
              </Button>
              <Button variant="ghost" size="sm" onClick={() => importRef.current?.click()} title="Import scenes from a .json file: scenes already here are updated, new ones added">
                <Upload /> Import
              </Button>
              <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={importFile} />
            </span>
          )}
        >
          Saved scenes
        </SectionTitle>
        {scenes === null ? (
          <Hint>Loading…</Hint>
        ) : scenes.length === 0 ? (
          <Hint data-dm="scene-empty">No scenes yet. Set up a map (tokens, fog, lighting) and save it below to swap floors in one click later.</Hint>
        ) : (
          <ul className="flex flex-col gap-0.5" data-dm="scene-list">
            {scenes.map((s) => renamingId === s.id ? (
              <li key={s.id} className="flex items-center gap-1.5 px-1 py-1" data-dm="scene-row" data-renaming="">
                <TextInput
                  value={renameVal} autoFocus maxLength={40}
                  aria-label="Scene name"
                  onChange={(e) => setRenameVal(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') commitRename(s.id); if (e.key === 'Escape') { e.stopPropagation(); setRenamingId(null); } }}
                />
                <Button variant="ghost" size="icon-sm" title="Save name" aria-label="Save name" onClick={() => commitRename(s.id)}><CheckIcon /></Button>
                <Button variant="ghost" size="icon-sm" title="Cancel" aria-label="Cancel rename" onClick={() => setRenamingId(null)}><X /></Button>
              </li>
            ) : (
              <li key={s.id} className="group flex items-center gap-1 rounded-md hover:bg-accent" data-dm="scene-row" data-name={s.name}>
                <button
                  type="button"
                  className="flex min-w-0 flex-1 flex-col px-2 py-1.5 text-left"
                  onClick={() => setMapUi({ confirmLoadScene: s })}
                  title={`Load “${s.name}”`}
                >
                  <span className="truncate font-medium">{s.name}</span>
                  <span className="truncate text-xs text-muted-foreground tabular-nums" data-dm="scene-meta">
                    {s.tokenCount} token{s.tokenCount === 1 ? '' : 's'}
                    {s.npcCount > 0 && <> · {s.npcCount} foe{s.npcCount === 1 ? '' : 's'}</>}
                    {s.has3d && <> · 3D</>}
                    {' · '}{fmtDate(s.savedAt)}
                  </span>
                </button>
                <span className="flex flex-none items-center gap-0.5 pr-1">
                  {savedFlash === s.id ? (
                    <Chip tone="ok" data-dm="scene-flash"><CheckIcon className="size-3" /> Saved</Chip>
                  ) : armed?.id === s.id ? (
                    <Button
                      size="sm" variant="destructive" autoFocus
                      title={armed.action === 'overwrite' ? 'Overwrite this scene with the current map and enemy roster' : 'Delete this scene for good'}
                      onClick={() => runArmed(s)}
                    >
                      {armed.action === 'overwrite' ? 'Overwrite?' : 'Delete?'}
                    </Button>
                  ) : (
                    <span className={cn('flex items-center gap-0.5 opacity-60 group-hover:opacity-100 group-focus-within:opacity-100')}>
                      <Button variant="ghost" size="icon-sm" title="Overwrite with current map state" aria-label={`Overwrite ${s.name}`} disabled={!mapLoaded} onClick={() => setArmed({ id: s.id, action: 'overwrite' })}><Save /></Button>
                      <Button variant="ghost" size="icon-sm" title="Rename" aria-label={`Rename ${s.name}`} onClick={() => { setRenamingId(s.id); setRenameVal(s.name); }}><Pencil /></Button>
                      <Button variant="ghost" size="icon-sm" title="Delete scene" aria-label={`Delete ${s.name}`} className="hover:text-destructive" onClick={() => setArmed({ id: s.id, action: 'delete' })}><Trash2 /></Button>
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form
        className="flex flex-none items-end gap-2 border-t border-border px-3 py-2.5"
        onSubmit={(e) => { e.preventDefault(); saveAs(); }}
        data-dm="scene-save"
      >
        <Field label="Save the current map as a scene" className="flex-1">
          <TextInput
            placeholder={mapLoaded ? 'Scene name…' : 'Upload a map first'}
            value={newName} maxLength={40} disabled={!mapLoaded}
            onChange={(e) => setNewName(e.target.value)}
          />
        </Field>
        <Button type="submit" size="default" disabled={!mapLoaded || !newName.trim() || busy}>Save scene</Button>
      </form>
    </>
  );
}

/** "Load this scene?" — replaces the map and the enemy roster for everyone. */
export function LoadSceneDialog() {
  const { confirmLoadScene: scene } = useMapUi();
  const { replaceNpcEntries } = useStore();
  async function load() {
    if (!scene) return;
    setMapUi({ confirmLoadScene: null, showSceneMenu: false, selectedTokenId: null, groupIds: [], selectedTemplateId: null, selectedLightSourceId: null });
    const result = await loadScene(scene.id);
    if (result) setSceneName(scene.name);
    // Swap the board's NPC roster to the scene's combatants so token links resolve (older scenes leave it alone)
    if (result?.npcInitiative) replaceNpcEntries(result.npcInitiative);
  }
  return (
    <DmDialog
      open={!!scene}
      onOpenChange={(o) => { if (!o) setMapUi({ confirmLoadScene: null }); }}
      title={scene ? `Load “${scene.name}”?` : 'Load scene'}
      description="This replaces the map, tokens, fog, lighting and the enemies on the combat board, for you and every player. The party and their board entries stay. Save the current set-up as a scene first if you want to come back to it."
      className="w-[min(460px,calc(100vw-2rem))]"
      data-dm="load-scene-confirm"
      footer={(
        <>
          <Button variant="outline" onClick={() => setMapUi({ confirmLoadScene: null })}>Cancel</Button>
          <Button onClick={load} data-dm="load-scene">Load scene</Button>
        </>
      )}
    />
  );
}
