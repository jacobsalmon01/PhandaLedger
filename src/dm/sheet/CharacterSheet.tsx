import { useCallback, useState } from 'react';
import { Skull, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStore } from '../../store/useStore';
import { DefenseSection } from '../../components/sections/DefenseSection';
import { WeaponsSection } from '../../components/sections/WeaponsSection';
import { SpellsSection } from '../../components/sections/SpellsSection';
import { SpellSlotsSection } from '../../components/sections/SpellSlotsSection';
import { InventorySection } from '../../components/sections/InventorySection';
import { SheetHeader } from './SheetHeader';
import { HitPoints } from './HitPoints';
import { StatsTab } from './StatsTab';
import { CharacterTab } from './CharacterTab';

export type Tab = 'stats' | 'combat' | 'spells' | 'character' | 'inventory';

const TABS: { id: Tab; label: string }[] = [
  { id: 'stats', label: 'Stats' },
  { id: 'combat', label: 'Combat' },
  { id: 'spells', label: 'Spells' },
  { id: 'character', label: 'Character' },
  { id: 'inventory', label: 'Inventory' },
];

function SheetTabs({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  return (
    <div role="tablist" aria-label="Sheet" className="inline-flex h-9 w-fit items-center gap-0.5 rounded-lg border border-border bg-muted p-[3px]" data-dm="sheet-tabs">
      {TABS.map((t, i) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`sheet-tab-${t.id}`}
          aria-selected={active === t.id}
          aria-controls="sheet-tabpanel"
          tabIndex={active === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            const next = TABS[(i + d + TABS.length) % TABS.length];
            onChange(next.id);
            document.getElementById(`sheet-tab-${next.id}`)?.focus();
          }}
          className={cn(
            'dm-head inline-flex h-full items-center rounded-md border border-transparent px-3.5 text-sm font-semibold whitespace-nowrap transition-colors',
            active === t.id ? 'border-border bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The full character sheet, over the map on the DM screen: header, hit points
 * and five tabs. `tab` / `onTabChange` let the host keep the tab (the DM
 * screen keeps it per session).
 */
export function CharacterSheet({ tab, onTabChange }: { tab?: Tab; onTabChange?: (t: Tab) => void } = {}) {
  const { selected, characters, updateSelected, transferItem } = useStore();
  const [ownTab, setOwnTab] = useState<Tab>('stats');
  const activeTab = tab ?? ownTab;
  const setActiveTab = onTabChange ?? setOwnTab;

  const resurrect = useCallback(() => {
    updateSelected((c) => ({ ...c, dead: false, hp: { ...c.hp, current: 1 }, deathSaves: { successes: 0, failures: 0 } }));
  }, [updateSelected]);

  if (!selected) {
    return (
      <div className="grid h-full place-items-center p-8 text-center" data-dm="sheet-empty">
        <div className="flex max-w-sm flex-col items-center gap-2">
          <UserRound className="size-8 text-muted-foreground" />
          <h2 className="dm-head text-lg font-semibold">No adventurer selected</h2>
          <p className="text-sm text-muted-foreground">Pick someone in the party strip, or add a new adventurer from the Tools menu.</p>
        </div>
      </div>
    );
  }

  const props = { ch: selected, updateSelected };
  return (
    <div className="relative h-full overflow-hidden bg-background text-sm text-foreground">
      {selected.dead && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-background/85 backdrop-blur-sm" data-dm="dead-overlay">
          <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card px-10 py-8 text-center shadow-2xl">
            <Skull className="size-10 text-danger" />
            <h2 className="dm-head text-2xl font-semibold" data-dm="dead-name">{selected.name || 'The Adventurer'}</h2>
            <p className="text-muted-foreground">This adventurer has fallen.</p>
            <Button variant="outline" onClick={resurrect}>Resurrect at 1 HP</Button>
          </div>
        </div>
      )}
      <div className="h-full overflow-y-auto" key={selected.id}>
        <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-5 py-4">
          <SheetHeader {...props} />
          <HitPoints {...props} />
          <SheetTabs active={activeTab} onChange={setActiveTab} />
          <div role="tabpanel" id="sheet-tabpanel" aria-labelledby={`sheet-tab-${activeTab}`} data-dm="sheet-tab-panel" data-tab={activeTab}>
            {activeTab === 'stats' && <StatsTab {...props} />}
            {activeTab === 'combat' && (
              <>
                <DefenseSection {...props} />
                <WeaponsSection {...props} />
              </>
            )}
            {activeTab === 'spells' && (
              <>
                <SpellsSection {...props} />
                <SpellSlotsSection {...props} />
              </>
            )}
            {activeTab === 'character' && <CharacterTab {...props} />}
            {activeTab === 'inventory' && (
              <InventorySection ch={selected} characters={characters} updateSelected={updateSelected} onTransfer={transferItem} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
