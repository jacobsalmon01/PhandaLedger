/// <reference types="node" />
/**
 * Compiles sheet.typ with the local Typst CLI against a generated fixture and
 * checks the page structure. Skipped when `typst` is not on PATH — the
 * browser build embeds its own compiler, this test only guards the template.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCharacter } from '../types/character';
import { buildSheetData } from './sheetData';

const here = dirname(fileURLToPath(import.meta.url));
const hasTypst = spawnSync('typst', ['--version'], { stdio: 'ignore' }).status === 0;

function countPages(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
}

describe.skipIf(!hasTypst)('sheet.typ (typst CLI)', () => {
  it('lays out two pages per character and starts each character on an odd page', () => {
    const fighter = createCharacter('Brick');
    fighter.class = 'Fighter';
    fighter.level = 5;

    const wizard = createCharacter('Oaf');
    wizard.class = 'Wizard';
    wizard.level = 5;
    wizard.spellSlots = [{ max: 4, used: 0 }, { max: 3, used: 1 }, { max: 2, used: 0 }];
    wizard.spells = Array.from({ length: 30 }, (_, i) => ({
      id: `s${i}`, name: `Spell ${i}`, level: i % 4, concentration: i % 3 === 0,
      duration: 'Concentration, up to 1 minute', durationRounds: 10, castingTime: '1 action', range: '60 feet',
      components: { v: true, s: true, m: i % 2 === 0, materials: '' },
      notes: 'A note long enough to wrap onto a second line in the notes column of the table.',
      description: '', prepared: i % 2 === 0, alwaysPrepared: false, fromItem: false, itemChargesEmpty: false,
      active: false, roundsRemaining: 0,
    }));

    // Loaded front page: many weapons, resources, and slot levels. Must not
    // overprint the footer — the template falls back to a flowing layout.
    const heavy = createCharacter('Heavy');
    heavy.class = 'Paladin';
    heavy.level = 11;
    heavy.spellSlots = [4, 3, 3, 3, 2, 1].map((max) => ({ max, used: 0 }));
    heavy.weapons = Array.from({ length: 7 }, (_, i) => ({
      id: `w${i}`, name: `Weapon ${i}`, attackBonus: 0, damageDice: '1d8', versatile: true, versatileDice: '1d10',
      twoHanded: false, damageType: 'Slashing', stat: 'str', finesse: false, ranged: false, proficient: true,
    }));
    heavy.resources = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, name: `Resource ${i}`, description: '', max: 4 + i * 3, used: 0, recharge: 'long' }));

    const dir = mkdtempSync(join(tmpdir(), 'phanda-sheet-'));
    const printedAt = new Date('2026-08-26T12:00:00');
    writeFileSync(join(dir, 'data.json'), JSON.stringify({
      paper: 'us-letter',
      characters: [wizard, fighter, heavy].map((c) => buildSheetData(c, { printedAt })),
    }));
    copyFileSync(join(here, 'sheet.typ'), join(dir, 'sheet.typ'));

    const out = join(dir, 'out.pdf');
    const stderr = execFileSync('typst', [
      'compile', '--root', dir, '--font-path', join(here, 'fonts'), '--ignore-system-fonts',
      join(dir, 'sheet.typ'), out,
    ], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    // The layout uses introspection (measure + page counter); it must settle.
    expect(stderr).not.toMatch(/did not converge|warning/);

    const pages = countPages(readFileSync(out));
    // Wizard: 30 spells overflow to a third page, so a ruled notes page is
    // added as page 4 (never a blank). Fighter: 2. Heavy: flowing fallback
    // spills the front to a second page → 3 pages + notes page = 4.
    expect(pages).toBe(4 + 2 + 4);
  });
});
