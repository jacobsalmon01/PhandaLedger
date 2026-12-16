import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { PortraitCrop } from '../../types/character';
import { DmDialog } from '../kit';

const PREVIEW_SIZE = 248; // px, square; offsets are stored as a fraction of it

interface Props {
  src: string;
  initialCrop: PortraitCrop;
  onSave: (crop: PortraitCrop) => void;
  onCancel: () => void;
}

/** Portrait crop: drag to move, wheel or slider to zoom. Enter applies, Esc cancels. */
export function PortraitCropDialog({ src, initialCrop, onSave, onCancel }: Props) {
  const [scale, setScale] = useState(initialCrop.scale);
  const [offsetX, setOffsetX] = useState(initialCrop.offsetX);
  const [offsetY, setOffsetY] = useState(initialCrop.offsetY);
  const [dragging, setDragging] = useState(false);
  const last = useRef({ x: 0, y: 0 });
  const [preview, setPreview] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') onSave({ scale, offsetX, offsetY }); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scale, offsetX, offsetY, onSave]);

  // Wheel zoom needs a non-passive listener to keep the page from scrolling
  useEffect(() => {
    if (!preview) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setScale((s) => Math.max(0.5, Math.min(4, s - e.deltaY * 0.002)));
    };
    preview.addEventListener('wheel', onWheel, { passive: false });
    return () => preview.removeEventListener('wheel', onWheel);
  }, [preview]);

  const clamp = (v: number) => Math.max(-1, Math.min(1, v));

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onCancel(); }}
      title="Adjust portrait"
      description="Drag to move · scroll or use the slider to zoom"
      className="w-[min(372px,calc(100vw-2rem))]"
      data-dm="crop"
      footer={(
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => { setScale(1); setOffsetX(0); setOffsetY(0); }}>Reset</Button>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={() => onSave({ scale, offsetX, offsetY })}>Apply</Button>
        </>
      )}
    >
      <div className="flex flex-col items-center gap-3">
        <div
          ref={setPreview}
          className="relative touch-none overflow-hidden rounded-lg border border-border bg-background select-none"
          style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE, cursor: dragging ? 'grabbing' : 'grab' }}
          onPointerDown={(e) => {
            setDragging(true);
            last.current = { x: e.clientX, y: e.clientY };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            e.preventDefault();
          }}
          onPointerMove={(e) => {
            if (!dragging) return;
            const dx = e.clientX - last.current.x;
            const dy = e.clientY - last.current.y;
            last.current = { x: e.clientX, y: e.clientY };
            setOffsetX((v) => clamp(v + dx / PREVIEW_SIZE));
            setOffsetY((v) => clamp(v + dy / PREVIEW_SIZE));
          }}
          onPointerUp={() => setDragging(false)}
          onPointerLeave={() => setDragging(false)}
          data-dm="crop-preview"
        >
          <img
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 size-full max-w-none object-cover"
            style={{ transform: `translate(${offsetX * 100}%, ${offsetY * 100}%) scale(${scale})` }}
          />
          <span className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-primary/50 ring-inset" />
        </div>
        <label className="flex w-full items-center gap-3 text-sm">
          <span className="text-muted-foreground">Zoom</span>
          <input
            type="range"
            min={0.5}
            max={4}
            step={0.01}
            value={scale}
            onChange={(e) => setScale(Number(e.target.value))}
            className="min-w-0 flex-1 accent-primary"
            aria-label="Zoom"
          />
          <span className="w-12 text-right tabular-nums" data-dm="crop-zoom">{Math.round(scale * 100)}%</span>
        </label>
      </div>
    </DmDialog>
  );
}
