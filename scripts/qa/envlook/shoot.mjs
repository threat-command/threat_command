// Before and after pictures of the 2050 environment look proof (docs/plans/environment-look.md P0): the same map seed at four fixed camera spots, with and without `?envlook=proof`, on the
// "full" rung and on the lowest one, in the VM browser (docs/qa/vm-browser.md). Needs a QA dev server on <qaPort> (GEN_CONTENT_DIR / GEN_PACKS_DIR as the QA notes say) and the VM's CDP URL.
//
//   node scripts/qa/envlook/shoot.mjs <cdpUrl> <qaPort> <outDir> [--variants label=extraQuery,...] [--spots base,forest,river,out,plain] [--map mapseed=7&mapsize=M] [--res 1600x900]
//
// The default variants: for each rung (full, low) `off` (no flag) and `on` (`envlook=proof`). The map is revealed (`__game.reveal()`) for the ground spots so both sides show ground; the `lit`
// spot is taken with the fog as it is at the start, which is the picture of the lit map slice. Prints the memory estimate and the proof's own counters for each load.
import { mkdirSync } from 'node:fs';
import { openTab } from './cdp-session.mjs';

const [cdp, port, outDir, ...rest] = process.argv.slice(2);
if (!cdp || !port || !outDir) { console.error('usage: node shoot.mjs <cdpUrl> <qaPort> <outDir> [--variants label=query,...] [--spots a,b] [--map q] [--res WxH]'); process.exit(2); }
const opt = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : fallback; };
const map = opt('map', 'mapseed=7&mapsize=M');
const res = opt('res', '1600x900');
const [W, H] = res.split('x').map(Number);

/** Sim coordinates of seed 7 size M: the player's base, a river crossing in a forest, the river bank, a grass plain. `zoom` is the camera's distance, `pitch` degrees. */
const SPOTS = {
  base: { x: 1600, y: 690, zoom: 381, pitch: 37.5, reveal: false },
  forest: { x: 1195, y: 990, zoom: 381, pitch: 37.5, reveal: true },
  river: { x: 1400, y: 800, zoom: 381, pitch: 37.5, reveal: true },
  plain: { x: 2350, y: 1500, zoom: 381, pitch: 37.5, reveal: true },
  out: { x: 1600, y: 1250, zoom: 2600, pitch: 50, reveal: true },
  lit: { x: 1600, y: 1250, zoom: 1500, pitch: 50, reveal: false },
  horizon: { x: 1600, y: 900, zoom: 600, pitch: 18, reveal: true },
};
const wanted = opt('spots', 'base,forest,river,out').split(',');
const variants = (opt('variants', '') || 'full-off=quality=full,full-on=quality=full&envlook=proof,low-off=quality=few%20particles,low-on=quality=few%20particles&envlook=proof')
  .split(',').map((v) => { const i = v.indexOf('='); return { label: v.slice(0, i), query: v.slice(i + 1) }; });

mkdirSync(outDir, { recursive: true });
for (const v of variants) {
  const url = `http://127.0.0.1:${port}/?game=2050&${map}&res=${res}&aq=0&qa=envshoot&${v.query}`;
  const tab = await openTab(cdp, url, { width: W, height: H });
  try {
    await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
    await tab.sleep(4000);
    const info = await tab.evaluate(`JSON.stringify({ memory: window.__game.ctx?.memory?.(), bake: window.__game.app.mapLayer.bakeStats, decor: window.__game.app.mapLayer.decorStats, rung: window.__game.app.lastRungName })`);
    console.log(`${v.label}: ${info}`);
    let revealed = false;
    for (const name of wanted) {
      const s = SPOTS[name];
      if (s === undefined) continue;
      if (s.reveal && !revealed) { await tab.evaluate('window.__game.reveal()'); await tab.sleep(1500); revealed = true; }
      await tab.evaluate(`window.__game.app.cam = { x: ${s.x}, y: ${s.y}, zoom: ${s.zoom}, yaw: 0, pitchDeg: ${s.pitch} }`);
      await tab.sleep(2500);
      await tab.shot(`${outDir}/${name}-${v.label}.png`);
    }
    if (tab.logs.length > 0) console.log(`${v.label} console:`, JSON.stringify(tab.logs.slice(0, 8)));
  } finally { await tab.close(); }
}
