/**
 * Shared setup for the new DM screen's Playwright checks (scripts/dm-*.mjs).
 *
 *   npm run build
 *   SCENE_LIBRARY=path/to/grudd-haug.3d.scene-library.json node scripts/dm-shell.mjs
 *
 * Starts server/index.js on its own port, opens the DM page with the seed
 * party, and offers helpers to load Grudd Haug, take screenshots in both
 * themes, and assert. Each check script prints "<name>: OK" when it passes.
 */
import { chromium } from '@playwright/test';
import { spawn } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import assert from 'assert/strict';

export { assert };
export const OUT = path.join(process.cwd(), 'tmp', 'screenshots');

export async function startServer(port) {
  const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  let log = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => { log += d; if (log.includes('Live Session')) { clearTimeout(t); resolve(); } });
  });
  const dmToken = (log.match(/dm=([0-9a-f]+)/) ?? [])[1];
  return { server, dmToken };
}

export async function seedState({ initiative = [] } = {}) {
  const seed = JSON.parse(await readFile('our_party_setup_seed.json', 'utf8'));
  return { characters: seed.characters, selectedId: seed.characters[0].id, initiative };
}

/**
 * Run a check: fn({ page, browser, port, ... }) with a DM page already open.
 * Options: theme, viewport, state, query, layoutPref (a leftover value for the
 * retired phandaLedger_dmLayout key, to prove it is ignored).
 */
export async function runCheck(name, fn, opts = {}) {
  const port = opts.port ?? 3300 + Math.floor(Math.random() * 400);
  await mkdir(OUT, { recursive: true });
  const { server, dmToken } = await startServer(port);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const state = opts.state ?? await seedState();
    const page = await browser.newPage({ viewport: opts.viewport ?? { width: 1500, height: 950 } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(([s, layoutPref, theme]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('dm-check-seeded')) {
        localStorage.setItem('phandaLedger_state', s);
        if (layoutPref) localStorage.setItem('phandaLedger_dmLayout', layoutPref);
        if (theme) localStorage.setItem('phandaLedger_dmTheme', theme);
        localStorage.setItem('dm-check-seeded', '1');
      }
    }, [JSON.stringify(state), opts.layoutPref ?? null, opts.theme ?? 'clean']);
    await page.goto(`http://127.0.0.1:${port}/${opts.query ?? ''}`);
    await page.waitForTimeout(700);
    await fn({ page, browser, port, dmToken, errors });
    assert.deepEqual(errors, [], 'no page errors');
    console.log(`${name}: OK`);
  } catch (e) {
    console.error(e);
    console.log(`${name}: FAILED`);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.kill();
  }
}

/** Import the scene library file and load its first scene (Grudd Haug), from the new top bar. */
export async function loadGruddHaug(page, { reveal = /^(Orc [1-5]|Hruk)$/ } = {}) {
  const lib = JSON.parse(await readFile(process.env.SCENE_LIBRARY, 'utf8'));
  if (reveal) for (const t of lib.scenes[0].meta.tokens) if (reveal.test(t.label)) t.hidden = false;
  const file = path.join(OUT, 'dm-scene.json');
  await writeFile(file, JSON.stringify(lib));
  await page.locator('[data-dm="scene"]').click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('[title^="Import scenes"]').click();
  await (await chooser).setFiles(file);
  const row = page.locator('.bm-scene-row').first();
  await row.waitFor();
  await row.click();
  await page.getByRole('button', { name: 'Load Scene', exact: true }).click();
  await page.locator('.bm-token').first().waitFor();
  await page.waitForTimeout(800);
  return lib;
}

/**
 * Screenshot in both themes, and check each against the consistency guard
 * (assertConsistent). Uses the top bar switch when it can be reached;
 * over a modal dialog it sets the theme on <body> directly (what the switch does).
 */
export async function shotBoth(page, name) {
  const group = page.getByRole('group', { name: 'Look' });
  const covered = await page.locator('.lr-modal-overlay, [data-slot="dialog-overlay"]').count();
  const reachable = !covered && await group.isVisible().catch(() => false);
  const original = await page.evaluate(() => document.body.dataset.dmTheme);
  for (const theme of ['clean', 'classic']) {
    if (reachable) await group.getByRole('button', { name: theme }).click();
    else await page.evaluate((t) => { document.body.dataset.dmTheme = t; }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `dm-${name}-${theme}.png`) });
    // DM_GUARD_SKIP=<regex>: skip the guard for screenshots another piece of work owns (never in a final run)
    const skip = process.env.DM_GUARD_SKIP && new RegExp(process.env.DM_GUARD_SKIP).test(name);
    if (!skip) await assertConsistent(page, `${name}, ${theme}`);
  }
  if (reachable) await group.getByRole('button', { name: original ?? 'clean' }).click();
  else await page.evaluate((t) => { document.body.dataset.dmTheme = t; }, original);
}

export const token = (page, label) =>
  page.locator('.bm-token', { has: page.locator('.bm-token__label', { hasText: new RegExp(`^${label}$`) }) });

export async function centreOf(locator) {
  const b = await locator.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height };
}

export const appState = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('phandaLedger_state')));
export const mapState = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('phandaLedger_battleMap')));

/**
 * Consistency guard (docs/dm-design.md): fails when a visible element on the DM
 * screen still uses a legacy stylesheet class, a monospace face (other than
 * <kbd>), or, in Clean, a Classic face (Cinzel / Gentium). Elements off screen
 * or covered (by an open sheet or dialog) are not judged. Map content shared
 * with the players and projector (inside .bm-world) is exempt. `where` names
 * the state in the failure message.
 */
export async function assertConsistent(page, where) {
  const bad = await page.evaluate(() => {
    const clean = document.body.dataset.dmTheme === 'clean';
    const LEGACY = /^(lr-|bm-|sheet-|attr-|dice-|dr-|rest-|rs-|cb-|ie-|share-|print-|ps-|sc-|death-|conc-|crop-|cond-|spell-|slot-|weapon-|inv-|res-|char-|hp-|def-|skill-|id-|insp-|btn-|section-|compendium-|main$|card-|modal)/;
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (out.length >= 12) break;
      // Map content the players and projector see too: the map, tokens, turn banner, compass
      if (el.matches('.main.bm, .bm-viewport') || el.closest('.bm-world, .bm-turn-banner, .bm-compass, .eye-view, svg, canvas, [data-dm-exempt]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      // Only what the DM can see: skip elements off screen or covered by something else
      // (the map under an open sheet or dialog). The centre point decides.
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) continue;
      const cls = [...el.classList].find((c) => LEGACY.test(c));
      const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const font = cs.fontFamily.toLowerCase();
      const desc = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''} "${(el.textContent || '').trim().slice(0, 30)}"`;
      if (cls) out.push(`legacy class ${cls}: ${desc}`);
      else if (ownText && el.tagName !== 'KBD' && /mono|courier|consolas/.test(font)) out.push(`monospace: ${desc}`);
      else if (ownText && clean && /cinzel|gentium/.test(font)) out.push(`Classic face in Clean: ${desc}`);
    }
    return out;
  });
  assert.deepEqual(bad, [], `consistent DM styling (${where})`);
}
