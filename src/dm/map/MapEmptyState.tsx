/** DM, no map yet: upload an image or open a saved scene. (Players see their own "no map yet" note.) */
import { useState } from 'react';
import { ChevronDown, FolderOpen, ImageUp, Map as MapIcon } from 'lucide-react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Hint } from '../kit';
import { MapPanel } from './MapPanel';
import { ScenePanel } from './SceneMenu';
import { holdWhileConfirming } from '../mapActions';

export function MapEmptyState({ onUpload }: { onUpload: () => void }) {
  const [scenesOpen, setScenesOpen] = useState(false);
  return (
    <div className="flex flex-1 items-center justify-center p-6" data-dm="map-empty">
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-card/60 px-8 py-7 text-center">
        <MapIcon className="size-8 text-muted-foreground" aria-hidden />
        <h2 className="dm-head text-lg font-semibold">No map yet</h2>
        <Hint className="text-sm">Upload a map image to place tokens, fog and light, or open a saved scene.</Hint>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button onClick={onUpload} data-dm="empty-upload"><ImageUp /> Upload map image</Button>
          <Popover open={scenesOpen} onOpenChange={setScenesOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" data-dm="empty-scenes"><FolderOpen /> Scenes <ChevronDown className="size-3" /></Button>
            </PopoverTrigger>
            <MapPanel
              aria-label="Scenes"
              data-dm="scene-menu"
              className="w-[360px] gap-0 overflow-hidden p-0"
              onInteractOutside={holdWhileConfirming}
              onFocusOutside={holdWhileConfirming}
            >
              <ScenePanel />
            </MapPanel>
          </Popover>
        </div>
      </div>
    </div>
  );
}
