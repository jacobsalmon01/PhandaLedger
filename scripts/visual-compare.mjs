#!/usr/bin/env node
/**
 * Compare two folders of screenshots from scripts/visual-baseline.mjs.
 *   node scripts/visual-compare.mjs tmp/visual/before tmp/visual/after
 * Prints the share of differing pixels per image; exits 1 if any image
 * differs by more than THRESHOLD (default 0.001 = 0.1%) or is missing.
 * Writes a diff picture (changed pixels in red) next to the "after" images.
 */
import { chromium } from '@playwright/test';
import { readdir, readFile } from 'fs/promises';
import path from 'path';

const [a, b] = process.argv.slice(2);
const THRESHOLD = Number(process.env.THRESHOLD ?? 0.001);
const names = (await readdir(a)).filter((f) => f.endsWith('.png') && !f.endsWith('.diff.png'));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const page = await browser.newPage();
let failed = 0;
for (const n of names) {
  let bb;
  try { bb = await readFile(path.join(b, n)); } catch { console.log(`MISSING ${n}`); failed++; continue; }
  const aa = await readFile(path.join(a, n));
  const res = await page.evaluate(async ([x, y]) => {
    const load = (b64) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + b64; });
    const [ia, ib] = await Promise.all([load(x), load(y)]);
    if (ia.width !== ib.width || ia.height !== ib.height) return { size: true };
    const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height;
    const g = c.getContext('2d');
    g.drawImage(ia, 0, 0); const da = g.getImageData(0, 0, c.width, c.height).data;
    g.drawImage(ib, 0, 0); const img = g.getImageData(0, 0, c.width, c.height); const db = img.data;
    let diff = 0;
    for (let i = 0; i < da.length; i += 4) {
      if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) {
        diff++; db[i] = 255; db[i + 1] = 0; db[i + 2] = 0;
      }
    }
    g.putImageData(img, 0, 0);
    return { share: diff / (c.width * c.height), png: c.toDataURL('image/png').split(',')[1] };
  }, [aa.toString('base64'), bb.toString('base64')]);
  if (res.size) { console.log(`SIZE ${n}`); failed++; continue; }
  const bad = res.share > THRESHOLD;
  if (bad) {
    failed++;
    await (await import('fs/promises')).writeFile(path.join(b, n.replace('.png', '.diff.png')), Buffer.from(res.png, 'base64'));
  }
  console.log(`${bad ? 'DIFF' : 'same'} ${(res.share * 100).toFixed(3)}% ${n}`);
}
await browser.close();
process.exit(failed ? 1 : 0);
