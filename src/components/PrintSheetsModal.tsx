/**
 * PrintSheetsModal
 *
 * DM tool: pick adventurers, pick paper, generate one duplex-ready PDF with a
 * printed sheet per character. Rendering happens in the browser (Typst WASM);
 * the first run loads the ~11 MB engine, later runs are quick.
 */

import { useEffect, useRef, useState } from 'react';
import type { Character } from '../types/character';
import {
  renderPartyPdf,
  countPdfPages,
  TypstCompileError,
  type PaperSize,
  type PrintPhase,
} from '../print/typstPdf';

interface Props {
  characters: Character[];
  onClose: () => void;
}

const PAPER_KEY = 'phandaLedger_printPaper';

type Phase = 'idle' | PrintPhase | 'done' | 'error';

const PHASE_TEXT: Record<PrintPhase, string> = {
  engine: 'Loading the print engine — about 11 MB, once per session…',
  compiling: 'Typesetting sheets…',
};

function readPaper(): PaperSize {
  try {
    const v = localStorage.getItem(PAPER_KEY);
    return v === 'a4' ? 'a4' : 'us-letter';
  } catch {
    return 'us-letter';
  }
}

function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function PrintSheetsModal({ characters, onClose }: Props) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(characters.filter((c) => !c.dead).map((c) => c.id)),
  );
  const [paper, setPaper] = useState<PaperSize>(readPaper);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pages, setPages] = useState(0);
  const [sheets, setSheets] = useState(0);
  const urlRef = useRef<string | null>(null);

  // Revoke the blob URL when the modal unmounts or a new PDF replaces it.
  useEffect(() => {
    urlRef.current = pdfUrl;
  }, [pdfUrl]);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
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

  const statusText =
    phase === 'done'
      ? `${pages} page${pages === 1 ? '' : 's'} · ${sheets} sheet${sheets === 1 ? '' : 's'} · print two-sided, flip on the long edge`
      : phase === 'idle' || phase === 'error'
        ? null
        : PHASE_TEXT[phase];

  return (
    <div className="lr-modal-overlay" onClick={onClose}>
      <div className="ps-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Print character sheets">
        <div className="lr-modal__header">
          <span className="lr-modal__title">Print Sheets</span>
          <span className="lr-modal__subtitle">
            One sheet per adventurer, front and back. Permanent stats print; HP, slots, and resources print empty for pencil.
          </span>
        </div>

        <div className="ps-modal__body">
          <div className="ps-options">
            <div className="ps-options__row">
              <span className="lr-modal__label">Adventurers</span>
              <span className="ps-options__links">
                <button className="ps-link" onClick={() => setSelected(new Set(characters.map((c) => c.id)))}>all</button>
                <button className="ps-link" onClick={() => setSelected(new Set())}>none</button>
              </span>
            </div>
            <ul className="ps-list">
              {characters.map((c) => (
                <li key={c.id}>
                  <label className={`ps-check${c.dead ? ' ps-check--dead' : ''}`}>
                    <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="ps-check__name">{c.dead ? '☠ ' : ''}{c.name || 'Unnamed'}</span>
                    <span className="ps-check__meta">{[c.class, `L${c.level}`].filter(Boolean).join(' · ')}</span>
                  </label>
                </li>
              ))}
              {characters.length === 0 && <li className="ps-list__empty">No adventurers in the party.</li>}
            </ul>

            <span className="lr-modal__label">Paper</span>
            <div className="ps-segment">
              <button className={`ps-segment__btn${paper === 'us-letter' ? ' ps-segment__btn--on' : ''}`} onClick={() => choosePaper('us-letter')}>Letter</button>
              <button className={`ps-segment__btn${paper === 'a4' ? ' ps-segment__btn--on' : ''}`} onClick={() => choosePaper('a4')}>A4</button>
            </div>

            <button
              className="lr-modal__btn lr-modal__btn--confirm ps-generate"
              onClick={generate}
              disabled={chosen.length === 0 || busy}
            >
              {busy ? 'Working…' : pdfUrl ? 'Regenerate' : 'Generate PDF'}
            </button>

            {statusText && <div className={`ps-status${busy ? ' ps-status--busy' : ''}`}>{statusText}</div>}
            {error && <pre className="lr-modal__warning ps-error">{error}</pre>}
          </div>

          <div className="ps-preview">
            {pdfUrl ? (
              <iframe className="ps-preview__frame" title="Character sheet preview" src={`${pdfUrl}#view=FitH`} />
            ) : (
              <div className="ps-preview__empty">
                <span className="ps-preview__glyph">⎙</span>
                <span>Choose adventurers and generate to preview the sheets here.</span>
                <span className="ps-preview__hint">Black ink, one sheet each, front and back. The party prints as one duplex file.</span>
              </div>
            )}
          </div>
        </div>

        <div className="lr-modal__footer">
          <button className="lr-modal__btn lr-modal__btn--cancel" onClick={onClose}>Close</button>
          <button className="lr-modal__btn lr-modal__btn--cancel" onClick={openTab} disabled={!pdfUrl}>Open in tab</button>
          <button className="lr-modal__btn lr-modal__btn--confirm" onClick={download} disabled={!pdfUrl}>Download PDF</button>
        </div>
      </div>
    </div>
  );
}
