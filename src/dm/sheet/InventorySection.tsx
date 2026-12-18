import { useEffect, useState } from 'react';
import { ArrowRight, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Character, Gold, InventoryItem, StatKey, StatModifier } from '../../types/character';
import { createInventoryItem, formatGP, totalInventoryValue } from '../../utils/inventory';
import { Card, Chip, Field, Hint, Section, SelectInput, Stepper, TextArea, TextInput } from '../kit';
import { IconAction, NumField } from './rowControls';

interface Props {
  ch: Character;
  characters: Character[];
  updateSelected: (updater: (ch: Character) => Character) => void;
  onTransfer: (fromCharId: string, toCharId: string, itemId: string) => void;
}

const STAT_OPTIONS: Array<{ key: StatKey; label: string }> = [
  { key: 'ac', label: 'AC' }, { key: 'speed', label: 'Speed' }, { key: 'initiative', label: 'Initiative' }, { key: 'hp.max', label: 'HP max' },
  { key: 'abilities.str', label: 'STR' }, { key: 'abilities.dex', label: 'DEX' }, { key: 'abilities.con', label: 'CON' },
  { key: 'abilities.int', label: 'INT' }, { key: 'abilities.wis', label: 'WIS' }, { key: 'abilities.cha', label: 'CHA' },
];
const COINS: Array<{ key: keyof Gold; label: string; title: string }> = [
  { key: 'pp', label: 'pp', title: 'Platinum' }, { key: 'gp', label: 'gp', title: 'Gold' }, { key: 'ep', label: 'ep', title: 'Electrum' },
  { key: 'sp', label: 'sp', title: 'Silver' }, { key: 'cp', label: 'cp', title: 'Copper' },
];
const COLS = 'grid grid-cols-[minmax(0,1fr)_6rem_5.5rem_4.5rem] items-center gap-3';

function formatModifier(m: StatModifier): string {
  const label = STAT_OPTIONS.find((o) => o.key === m.stat)?.label ?? m.stat;
  if (m.op === 'add') return `${m.value >= 0 ? '+' : ''}${m.value} ${label}`;
  if (m.op === 'mul') return `×${m.value} ${label}`;
  return `=${m.value} ${label}`;
}

// ── Row ──────────────────────────────────────────────────────────────────────

function ItemRow({ item, editing, onToggleEdit, onUpdate, onRemove, others, onSendTo }: {
  item: InventoryItem;
  editing: boolean;
  onToggleEdit: () => void;
  onUpdate: (patch: Partial<Omit<InventoryItem, 'id'>>) => void;
  onRemove: () => void;
  others: Array<{ id: string; name: string }>;
  onSendTo: (targetId: string) => void;
}) {
  const [name, setName] = useState(item.name);
  const [desc, setDesc] = useState(item.description);
  useEffect(() => {
    if (!editing) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror outside edits while not editing
      setName(item.name);
      setDesc(item.description);
    }
  }, [item.name, item.description, editing]);

  const setMod = (idx: number, p: Partial<StatModifier>) => onUpdate({ modifiers: item.modifiers.map((m, i) => (i === idx ? { ...m, ...p } : m)) });

  return (
    <div className={cn('border-b border-border last:border-b-0', editing && 'bg-accent/30')} data-dm="item" data-name={item.name}>
      <div className={cn(COLS, 'px-3 py-1.5')}>
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button type="button" className="flex min-w-0 items-center gap-1 text-left font-medium hover:underline" onClick={onToggleEdit}
              aria-expanded={editing} title={editing ? 'Close' : 'Edit item'} data-dm="item-name">
              <ChevronRight className={cn('size-3.5 flex-none text-muted-foreground transition-transform', editing && 'rotate-90')} />
              <span className="truncate">{item.name || 'Unnamed'}</span>
            </button>
            {item.modifiers.map((m, i) => (
              <Chip key={i} tone={item.equipped ? 'primary' : 'default'} className={cn(!item.equipped && 'opacity-60')}
                title={item.equipped ? 'Applies while equipped' : 'Applies only while equipped'} data-dm="item-effect">
                {formatModifier(m)}
              </Chip>
            ))}
          </div>
          {item.description && !editing && <span className="truncate pl-[1.125rem] text-xs text-muted-foreground" title={item.description}>{item.description}</span>}
        </div>
        <Stepper value={item.quantity} min={1} label="quantity" onChange={(v) => onUpdate({ quantity: v })} className="justify-self-center" />
        <span className={cn('text-right tabular-nums', item.valuegp <= 0 && 'text-muted-foreground')} data-dm="item-value" title={item.quantity > 1 && item.valuegp > 0 ? `${formatGP(item.quantity * item.valuegp)} in all` : undefined}>
          {formatGP(item.valuegp)}
        </span>
        <span className="flex justify-center">
          <input type="checkbox" className="size-4 accent-primary" checked={item.equipped} aria-label={`Equipped: ${item.name}`} title={item.equipped ? 'Unequip' : 'Equip'}
            onChange={(e) => onUpdate({ equipped: e.target.checked })} data-dm="item-equipped" />
        </span>
      </div>

      {editing && (
        <div className="px-3 pb-3">
          <Card className="flex flex-col gap-3 bg-secondary p-3" data-dm="item-editor">
            <div className="grid grid-cols-[minmax(0,1fr)_6rem_7rem] items-end gap-2">
              <Field label="Name">
                <TextInput name="name" value={name} onChange={(e) => setName(e.target.value)}
                  onBlur={() => onUpdate({ name: name.trim() || item.name })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              </Field>
              <Field label="Quantity">
                <NumField name="quantity" className="w-full" value={item.quantity} fallback={1} min={1} onCommit={(n) => onUpdate({ quantity: Math.max(1, n) })} />
              </Field>
              <Field label="Value (gp each)">
                <NumField name="valuegp" className="w-full" value={item.valuegp} fallback={0} min={0} onCommit={(n) => onUpdate({ valuegp: Math.max(0, n) })} />
              </Field>
            </div>
            <Field label="Description">
              <TextArea name="description" value={desc} rows={2} placeholder="What it is, what it does…" onChange={(e) => setDesc(e.target.value)} onBlur={() => onUpdate({ description: desc })} />
            </Field>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Effects while equipped</span>
              {item.modifiers.map((m, idx) => (
                <div key={idx} className="flex items-center gap-2" data-dm="effect">
                  <SelectInput className="w-32" aria-label="Stat" name="stat" value={m.stat} onChange={(e) => setMod(idx, { stat: e.target.value as StatKey })}>
                    {STAT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </SelectInput>
                  <SelectInput className="w-36" aria-label="Operation" name="op" value={m.op} onChange={(e) => setMod(idx, { op: e.target.value as StatModifier['op'] })}>
                    <option value="add">add (+/−)</option>
                    <option value="mul">multiply (×)</option>
                    <option value="set">set to (=)</option>
                  </SelectInput>
                  <NumField aria-label="Value" name="value" value={m.value} fallback={1} onCommit={(v) => setMod(idx, { value: v })} />
                  <IconAction label="Remove effect" className="hover:text-destructive" onClick={() => onUpdate({ modifiers: item.modifiers.filter((_, i) => i !== idx) })} data-dm="remove-effect"><X /></IconAction>
                </div>
              ))}
              <div>
                <Button type="button" variant="outline" size="sm" onClick={() => onUpdate({ modifiers: [...item.modifiers, { stat: 'ac', op: 'add', value: 1 }] })} data-dm="add-effect"><Plus /> Add effect</Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
              {others.length > 0 && (
                <>
                  <span className="mr-1 text-xs text-muted-foreground">Give to</span>
                  {others.map((t) => (
                    <Button key={t.id} type="button" variant="outline" size="sm" title={`Send to ${t.name}`} onClick={() => onSendTo(t.id)} data-dm="send-to">
                      <ArrowRight /> {t.name || 'Unnamed'}
                    </Button>
                  ))}
                </>
              )}
              <Button type="button" variant="danger" size="sm" className="ml-auto" onClick={onRemove} data-dm="remove-item"><Trash2 /> Remove item</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

// ── Section ──────────────────────────────────────────────────────────────────

/** Inventory tab: coins, then the item list (quantity, value, equipped, effects). */
export function InventorySection({ ch, characters, updateSelected, onTransfer }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  const updateItem = (id: string, patch: Partial<Omit<InventoryItem, 'id'>>) =>
    updateSelected((c) => ({ ...c, inventory: c.inventory.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  function addItem() {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const item = createInventoryItem(trimmed);
    updateSelected((c) => ({ ...c, inventory: [...c.inventory, item] }));
    setEditingId(item.id); // a new item opens for editing
    setNewName('');
  }
  function removeItem(id: string) {
    updateSelected((c) => ({ ...c, inventory: c.inventory.filter((it) => it.id !== id) }));
    if (editingId === id) setEditingId(null);
  }
  const setCoin = (key: keyof Gold, v: number) => updateSelected((c) => ({ ...c, gold: { ...c.gold, [key]: Math.max(0, v) } }));

  const others = characters.filter((c) => c.id !== ch.id).map((c) => ({ id: c.id, name: c.name }));
  const itemsValue = totalInventoryValue(ch.inventory);

  return (
    <div className="mb-6 flex flex-col gap-6 font-dmui text-sm text-foreground" data-dm="sheet-inventory">
      <Section title="Coins">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-dm="coins">
          {COINS.map((coin) => (
            <label key={coin.key} className="flex items-center gap-1.5" title={coin.title}>
              <NumField className="w-20 text-right" value={ch.gold[coin.key] ?? 0} fallback={0} min={0} onCommit={(v) => setCoin(coin.key, v)} aria-label={`${coin.title} pieces`} data-dm={`coin-${coin.key}`} />
              <span className="text-xs text-muted-foreground">{coin.label}</span>
            </label>
          ))}
          {itemsValue > 0 && (
            <span className="ml-auto text-xs text-muted-foreground" title="Quantity × value of everything carried" data-dm="items-value">
              Items worth <span className="font-medium text-foreground tabular-nums">{formatGP(itemsValue)}</span>
            </span>
          )}
        </div>
      </Section>

      <Section title="Items">
        {ch.inventory.length === 0 ? (
          <Hint>Nothing carried yet.</Hint>
        ) : (
          <div className="flex flex-col rounded-md border border-border" data-dm="items">
            <div className={cn(COLS, 'border-b border-border px-3 py-1.5 text-xs text-muted-foreground')}>
              <span>Item</span><span className="text-center">Qty</span><span className="text-right">Value</span><span className="text-center">Equipped</span>
            </div>
            {ch.inventory.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                editing={editingId === item.id}
                onToggleEdit={() => setEditingId((p) => (p === item.id ? null : item.id))}
                onUpdate={(patch) => updateItem(item.id, patch)}
                onRemove={() => removeItem(item.id)}
                others={others}
                onSendTo={(targetId) => { onTransfer(ch.id, targetId, item.id); if (editingId === item.id) setEditingId(null); }}
              />
            ))}
          </div>
        )}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addItem(); }}>
          <TextInput placeholder="Add an item…" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New item name" data-dm="add-item-input" />
          <Button type="submit" variant="outline" disabled={!newName.trim()} data-dm="add-item"><Plus /> Add</Button>
        </form>
      </Section>
    </div>
  );
}
