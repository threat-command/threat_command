// In-game shots for the map lookbook (docs/qa/lookbook.md): for each fixed recipe, the game's own page on the generated map at four fixed camera spots (the base, the lane crossing, the
// outskirts, fully zoomed out), as JPEGs in docs/qa/lookbook/shots/<recipe>-<version>-<spot>.jpg. The spots come from docs/qa/lookbook/measures.json (`npm run map -- lookbook`).
// The page is the QA dev server's (`?game=2050&mapseed=...`), driven in the VM's Brave over CDP (docs/qa/vm-browser.md: `vm-browser.sh up <qaPort>` first, `down` after, always).
//
//   CDP_URL=http://127.0.0.1:<cdp> node scripts/qa/lookbook/shots.mjs --base http://127.0.0.1:<qaPort> [--recipes owner-xl-2p,m-2p-2] [--spots base,zoomed-out] [--version 1.8.0] [--out docs/qa/lookbook]
//                                                                    [--wait 150] [--res 1280x720] [--envlook proof]
//   A committed core map instead of a generated recipe: `--mapcore calder-ford --spots tools/maps/hero/calder-ford.spots.json [--only p1-pocket,zoomed-out]` plays `?game=2050&mapcore=<slug>` and shoots each
//   spot of the file (`{ spots: [{ id, at: [x, y], zoom: number | 'max' }] }`), writing `<out>/<slug>-<spot>.jpg`.
// The game is revealed (no fog) and its camera set with `__game.app.setCameraPose`, so the QA server must be the dev server (the hooks are not in a production build).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const cdp = process.env.CDP_URL;
const base = args.get('base');
if (!cdp || !base) { console.error('usage: CDP_URL=http://127.0.0.1:<cdp> node scripts/qa/lookbook/shots.mjs --base http://127.0.0.1:<qaPort> [--recipes a,b] [--spots base,...] [--version 1.8.0] [--out DIR]'); process.exit(2); }
const mapcore = args.get('mapcore');
const out = resolve(args.get('out') ?? 'docs/qa/lookbook');
const version = args.get('version') ?? '1.8.0';
const spots = (args.get('spots') ?? 'base,lane-crossing,outskirts,zoomed-out').split(',');
const waitS = Number(args.get('wait') ?? 150);
const res = args.get('res') ?? '1280x720';
const envlook = args.get('envlook');
const lookArg = args.get('look'); // the page's `?look=` switches, e.g. -groundCover
const book = mapcore ? null : JSON.parse(readFileSync(join(out, 'measures.json'), 'utf8'));
const wanted = mapcore ? [mapcore] : args.has('recipes') ? args.get('recipes').split(',') : book.rows.map((r) => r.recipe.id);
mkdirSync(mapcore ? out : join(out, 'shots'), { recursive: true });

// the camera of each spot: [zoom along the view ray, yaw]; 520 shows a base and its surroundings, 1100 a stretch of lane, 2600 is the highest the camera goes
const CAMERA = { base: [520, 0], 'lane-crossing': [760, 0], outskirts: [900, 0], 'zoomed-out': [2600, 0] };

const urlOf = (recipe) => {
  const q = new URLSearchParams({ game: '2050', mapseed: String(recipe.seed), mapsize: recipe.size, res, qa: 'lookbook' });
  const extra = { ...(recipe.players !== 2 ? { players: recipe.players } : {}), ...(recipe.extra ?? {}) };
  if (Object.keys(extra).length > 0) q.set('mapsettings', JSON.stringify(extra));
  if (envlook) q.set('envlook', envlook);
  return `${base}/?${q.toString().replace(/%2C/g, ',')}`;
};

async function tab() {
  const t = await (await fetch(`${cdp}/json/new?` + encodeURIComponent('about:blank'), { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const logs = [];
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? null; };
  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  return { send, evaluate, logs, close: async () => { await send('Target.closeTarget', { targetId: t.id }).catch(() => 0); ws.close(); } };
}

// a core map's spots: the committed file's list, `zoom: 'max'` is the highest the camera goes
async function coreMap(id) {
  const file = JSON.parse(readFileSync(resolve(args.get('spots')), 'utf8'));
  const only = args.has('only') ? args.get('only').split(',') : null;
  const t = await tab();
  // a wedged page must not leave its tab behind: close it and stop after thirteen minutes
  const dog = setTimeout(() => { console.error(`${id}: gave up after 13 minutes`); t.close().finally(() => process.exit(3)); }, 780000);
  try {
    await t.send('Page.bringToFront');
    const q = new URLSearchParams({ game: '2050', mapcore: id, res, qa: 'coremap' });
    if (envlook) q.set('envlook', envlook);
    if (lookArg) q.set('look', lookArg);
    await t.send('Page.navigate', { url: `${base}/?${q.toString()}` });
    let ok = false;
    for (let s = 0; s < waitS && !ok; s += 3) {
      await new Promise((r) => setTimeout(r, 3000));
      ok = (await t.evaluate(`typeof window.__game !== 'undefined' && window.__game.objects().length > 0`)) === true;
    }
    if (!ok) { console.error(`${id}: the game did not become ready in ${waitS}s`); return 1; }
    // the loading screen stays up a while after the objects arrive: wait for it to go
    for (let s = 0; s < 90 && (await t.evaluate(`document.body.innerText.includes('Deploying the forces')`)) === true; s += 2) await new Promise((r) => setTimeout(r, 2000));
    await t.evaluate(`window.__game.reveal(); true`);
    for (const spot of file.spots.filter((s) => only === null || only.includes(s.id))) {
      const zoom = spot.zoom === 'max' ? 2600 : spot.zoom;
      await t.send('Page.bringToFront');
      await t.evaluate(`window.__game.app.setCameraPose({ x: ${spot.at[0]}, y: ${spot.at[1]}, zoom: ${zoom}, yaw: 0 }); true`);
      await new Promise((r) => setTimeout(r, 4000));
      const shot = await t.send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
      const f = join(out, `${id}-${spot.id}.jpg`);
      writeFileSync(f, Buffer.from(shot.result.data, 'base64'));
      console.log(`${id} ${spot.id}: ${f}`);
    }
    if (t.logs.length > 0) console.log(`${id}: ${t.logs.length} exceptions, first: ${t.logs[0]}`);
    return 0;
  } finally { clearTimeout(dog); await t.close(); }
}
if (mapcore) process.exit(await coreMap(mapcore));

let failed = 0;
for (const id of wanted) {
  const row = book.rows.find((r) => r.recipe.id === id);
  const entry = row?.entries.find((e) => e.version === version);
  if (!entry) { console.error(`no ${id} ${version} in measures.json`); failed++; continue; }
  const t = await tab();
  try {
    await t.send('Page.navigate', { url: urlOf(row.recipe) });
    // the game is ready when the QA hooks exist and the map's objects have arrived
    let ok = false;
    for (let s = 0; s < waitS && !ok; s += 3) {
      await new Promise((r) => setTimeout(r, 3000));
      ok = (await t.evaluate(`typeof window.__game !== 'undefined' && window.__game.objects().length > 0`)) === true;
    }
    if (!ok) { console.error(`${id}: the game did not become ready in ${waitS}s`); failed++; continue; }
    await t.evaluate(`window.__game.reveal(); true`);
    for (const spot of spots) {
      const at = entry.spots[spot];
      const [zoom, yaw] = CAMERA[spot];
      await t.evaluate(`window.__game.app.setCameraPose({ x: ${at.x}, y: ${at.y}, zoom: ${zoom}, yaw: ${yaw} }); true`);
      await new Promise((r) => setTimeout(r, 4000));
      const shot = await t.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      const file = join(out, 'shots', `${id}-${version}-${spot}.jpg`);
      writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
      console.log(`${id} ${spot}: ${file}`);
    }
    if (t.logs.length > 0) console.log(`${id}: ${t.logs.length} exceptions, first: ${t.logs[0]}`);
  } finally { await t.close(); }
}
process.exit(failed === 0 ? 0 : 1);
