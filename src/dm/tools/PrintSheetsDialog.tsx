/**
 * Print sheets: pick adventurers and paper, generate one duplex-ready PDF with
 * a printed sheet per character, preview it, download it or open it in a tab.
 * Rendering happens in the browser (Typst WASM, src/print/typstPdf.ts); the
 * first run loads the ~11 MB engine, later runs are quick.
 */
import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Printer, Skull } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Character } from '../../types/character';
import { countPdfPages, renderPartyPdf, TypstCompileError, type PaperSize, type PrintPhase } from '../../print/typstPdf';
import { Check, DmDialog, Hint, Section, Segmented } from '../kit';

const PAPER_KEY = 'phandaLedger_printPaper';

type Phase = 'idle' | PrintPhase | 'done' | 'error';

const PHASE_TEXT: Record<PrintPhase, string> = {
  engine: 'Loading the print engine (about 11 MB, once per session)…',
  compiling: 'Typesetting sheets…',
};

function readPaper(): PaperSize {
  try {
    return localStorage.getItem(PAPER_KEY) === 'a4' ? 'a4' : 'us-letter';
  } catch {
    return 'us-letter';
  }
}

function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function PrintSheetsDialog({ characters, onClose }: { characters: Character[]; onClose: () => void }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(characters.filter((c) => !c.dead).map((c) => c.id)));
  const [paper, setPaper] = useState<PaperSize>(readPaper);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pages, setPages] = useState(0);
  const [sheets, setSheets] = useState(0);
  const urlRef = useRef<string | null>(null);

  // Revoke the blob URL when the dialog closes or a new PDF replaces it.
  useEffect(() => { urlRef.current = pdfUrl; }, [pdfUrl]);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  function toggle(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  function choosePaper(p: PaperSize) {
    setPaper(p);
    try { localStorage.setItem(PAPER_KEY, p); } catch { /* storage may be unavailable */ }
  }

  const chosen = characters.filter((c) => selected.has(c.id));
  const busy = phase === 'engine' || phase === 'compiling';

  async function generate() {
    if (chosen.length === 0 || busy) return;
    setError(null);
    setPhase('engine');
    try {
      const pdf = await renderPartyPdf(chosen, { paper }, (p) => setPhase(p));
      const blob = new Blob([pdf as BlobPart], { type: 'application/pdf' });
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      setPdfUrl(URL.createObjectURL(blob));
      setPages(countPdfPages(pdf));
      setSheets(chosen.length);
      setPhase('done');
    } catch (err) {
      const msg = err instanceof TypstCompileError
        ? err.diagnostics.join('\n')
        : err instanceof Error ? err.message : String(err);
      setError(msg);
      setPhase('error');
    }
  }

  function download() {
    if (!pdfUrl) return;
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = `phandaledger-sheets-${fileStamp(new Date())}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function openTab() {
    if (pdfUrl) window.open(pdfUrl, '_blank', 'noopener');
  }

  const status = phase === 'done'
    ? `${pages} page${pages === 1 ? '' : 's'} · ${sheets} sheet${sheets === 1 ? '' : 's'}. Print two-sided, flip on the long edge.`
    : phase === 'engine' || phase === 'compiling' ? PHASE_TEXT[phase] : null;

  return (
    <DmDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title="Print sheets"
      description="One sheet per adventurer, front and back. Permanent stats print; HP, slots and resources print empty for pencil."
      className="h-[min(760px,calc(100vh-4rem))] w-[min(1000px,calc(100vw-2rem))]"
      bodyClassName="flex gap-5 overflow-hidden"
      data-dm="print"
      footer={
        <>
          <Button variant="outline" onClick={onClose} data-dm="print-close">Close</Button>
          <Button variant="outline" onClick={openTab} disabled={!pdfUrl}><ExternalLink /> Open in tab</Button>
          <Button onClick={download} disabled={!pdfUrl}><Download /> Download PDF</Button>
        </>
      }
    >
      <div className="flex w-60 flex-none flex-col gap-4 overflow-y-auto">
        <Section
          title="Adventurers"
          action={
            <span className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(characters.map((c) => c.id)))} data-dm="print-all">All</Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())} data-dm="print-none">None</Button>
            </span>
          }
        >
          <ul className="flex flex-col gap-2">
            {characters.map((c) => (
              <li key={c.id}>
                <Check checked={selected.has(c.id)} onChange={(v) => toggle(c.id, v)} data-dm="print-pick" className={c.dead ? 'text-muted-foreground' : undefined}>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="flex items-center gap-1.5">
                      {c.dead && <Skull className="size-3.5 flex-none text-danger" aria-label="Dead" />}
                      <span className="truncate">{c.name || 'Unnamed'}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{[c.class, `level ${c.level}`].filter(Boolean).join(' · ')}</span>
                  </span>
                </Check>
              </li>
            ))}
            {characters.length === 0 && <li><Hint>No adventurers in the party.</Hint></li>}
          </ul>
        </Section>
        <Section title="Paper">
          <Segmented
            value={paper}
            onChange={choosePaper}
            options={[{ value: 'us-letter', label: 'Letter' }, { value: 'a4', label: 'A4' }]}
            aria-label="Paper"
            data-dm="print-paper"
          />
        </Section>
        <Button onClick={generate} disabled={chosen.length === 0 || busy} data-dm="print-generate">
          {busy ? <Loader2 className="animate-spin" /> : <Printer />}
          {busy ? 'Working…' : pdfUrl ? 'Regenerate' : 'Generate PDF'}
        </Button>
        {status && <Hint data-dm="print-status" aria-live="polite">{status}</Hint>}
        {error && <pre className="overflow-x-auto rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs whitespace-pre-wrap text-destructive [font-family:inherit]" role="alert">{error}</pre>}
      </div>
      <div className="flex min-w-0 flex-1 overflow-hidden rounded-md border border-border bg-secondary">
        {pdfUrl ? (
          <iframe className="size-full border-0 bg-white" title="Character sheet preview" src={`${pdfUrl}#view=FitH`} data-dm="print-preview" />
        ) : (
          <div className="m-auto flex max-w-72 flex-col items-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <Printer className="size-8 opacity-60" />
            <span className="text-foreground">Choose adventurers and generate to preview the sheets here.</span>
            <span className="text-xs">Black ink, one sheet each, front and back. The party prints as one duplex file.</span>
          </div>
        )}
      </div>
    </DmDialog>
  );
}
