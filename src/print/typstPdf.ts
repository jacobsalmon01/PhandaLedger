/**
 * typstPdf.ts
 *
 * Compiles the party's character sheets to a PDF entirely in the browser using
 * Typst (WASM, via @myriaddreamin/typst.ts). No server, no CDN: the compiler,
 * the template, and the fonts all ship with the app as lazy-loaded assets.
 * The sheet is a per-level snapshot — see sheetData.ts for what is left out.
 *
 * The compiler module is ~11 MB gzipped, so it loads on first use only and is
 * cached for the rest of the session.
 */

import type { Character } from '../types/character';
import type { TypstCompiler } from '@myriaddreamin/typst.ts';
import { buildSheetData } from './sheetData';

import sheetSource from './sheet.typ?raw';
import wasmUrl from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url';
import cinzelRegular from './fonts/Cinzel-Regular.ttf?url';
import cinzelBold from './fonts/Cinzel-Bold.ttf?url';
import gentiumRegular from './fonts/GentiumBookPlus-Regular.ttf?url';
import gentiumBold from './fonts/GentiumBookPlus-Bold.ttf?url';
import gentiumItalic from './fonts/GentiumBookPlus-Italic.ttf?url';

const FONT_URLS = [cinzelRegular, cinzelBold, gentiumRegular, gentiumBold, gentiumItalic];

export type PaperSize = 'us-letter' | 'a4';

export interface PrintOptions {
  paper: PaperSize;
  printedAt?: Date;
}

export type PrintPhase = 'engine' | 'compiling';

export class TypstCompileError extends Error {
  diagnostics: string[];
  constructor(diagnostics: string[]) {
    super(`Typst compile failed:\n${diagnostics.join('\n')}`);
    this.name = 'TypstCompileError';
    this.diagnostics = diagnostics;
  }
}

let compilerPromise: Promise<TypstCompiler> | null = null;

/** Load (once) and return the WASM compiler with our fonts registered. */
export function loadPrintEngine(): Promise<TypstCompiler> {
  if (!compilerPromise) {
    compilerPromise = (async () => {
      const { createTypstCompiler, loadFonts } = await import('@myriaddreamin/typst.ts');
      const compiler = createTypstCompiler();
      await compiler.init({
        getModule: () => wasmUrl,
        // assets: false — never fetch the default font set from the CDN.
        beforeBuild: [loadFonts(FONT_URLS, { assets: false })],
      });
      return compiler;
    })().catch((err) => {
      compilerPromise = null; // allow a retry after a failed load
      throw err;
    });
  }
  return compilerPromise;
}

/** Count pages in a PDF by scanning for page objects. Good enough for a status line. */
export function countPdfPages(pdf: Uint8Array): number {
  const text = new TextDecoder('latin1').decode(pdf);
  const m = text.match(/\/Type\s*\/Page\b(?!s)/g);
  return m ? m.length : 0;
}

/**
 * Render one PDF containing a sheet for every character, in order. Each
 * character starts on an odd page so the file prints duplex as-is.
 */
export async function renderPartyPdf(
  characters: Character[],
  opts: PrintOptions,
  onPhase?: (phase: PrintPhase) => void,
): Promise<Uint8Array> {
  onPhase?.('engine');
  const compiler = await loadPrintEngine();

  const data = {
    paper: opts.paper,
    characters: characters.map((c) => buildSheetData(c, { printedAt: opts.printedAt })),
  };

  onPhase?.('compiling');
  compiler.resetShadow();
  compiler.addSource('/sheet.typ', sheetSource);
  compiler.mapShadow('/data.json', new TextEncoder().encode(JSON.stringify(data)));

  return compiler.runWithWorld({ mainFilePath: '/sheet.typ' }, async (world) => {
    const compiled = await world.compile({ diagnostics: 'unix' });
    if (compiled.hasError) throw new TypstCompileError(compiled.diagnostics ?? []);
    const pdf = await world.pdf({ diagnostics: 'unix' });
    if (!pdf.result) throw new TypstCompileError(pdf.diagnostics ?? ['no PDF produced']);
    return pdf.result;
  });
}
