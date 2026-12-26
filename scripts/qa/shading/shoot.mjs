// Shading track pictures and frame cost: node shoot.mjs <cdp> <port> <label> <query> <spots.json> <outDir> [res]
// One page load per call; each spot gets a PNG and a synced frame cost (gl.finish after every frame) plus the shadow counters and the memory table.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, label, query, spotsFile, out, res = '1600x1000'] = process.argv.slice(2);
const spots = JSON.parse(readFileSync(spotsFile, 'utf8')).spots;
mkdirSync(out, { recursive: true });
const [w, h] = res.split('x').map(Number);
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapcore=calder-ford&res=${res}&aq=0&qa=shading&${query}`, { width: w, height: h });
const report = { label, query, spots: {} };
try {
  await tab.waitFor('window.__game?.objects?.().length > 0 && window.__game?.app?.client?.store?.tick >= 3', 400);
  for (let s = 0; s < 60 && (await tab.evaluate(`document.body.innerText.includes('Deploying the forces')`)) === true; s += 2) await tab.sleep(2000);
  await tab.evaluate("window.__game.reveal(); window.__game.perf.gpuTimer(true); [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Got it').forEach((b) => b.click()); true");
  for (const sp of spots) {
    await tab.evaluate(`window.__game.app.setCameraPose({ x: ${sp.at[0]}, y: ${sp.at[1]}, zoom: ${sp.zoom}, yaw: 0 }); true`);
    if (sp.battle) { await tab.evaluate(`window.__game.perf.battle(${sp.battle}); true`); await tab.sleep(2500); }
    await tab.sleep(5000);
    await tab.shot(`${out}/${label}-${sp.id}.png`);
    const m = JSON.parse(await tab.evaluate(`window.__game.perf.sync(60).then((s) => JSON.stringify(s))`));
    const g = JSON.parse(await tab.evaluate(`window.__game.perf.measure(90).then((s) => JSON.stringify({ gpu: s.gpuMs, draws: s.drawCalls, look: s.look }))`));
    report.spots[sp.id] = { syncMs: m.ms, draws: m.drawCalls, gpuMs: g.gpu, shadows: g.look?.shadows ?? g.look };
    console.log(label, sp.id, JSON.stringify(report.spots[sp.id]));
  }
  report.mem = JSON.parse(await tab.evaluate(`JSON.stringify({ mb: window.__game.ctx.memory().totalMb, rt: window.__game.ctx.memory().rows.filter((x) => x.what.startsWith('render target')).map((x) => x.what + ' x' + x.count + ' ' + x.mb) })`));
  console.log(label, 'mem', JSON.stringify(report.mem));
  if (tab.logs.length) console.log('logs', tab.logs.slice(0, 5));
  writeFileSync(`${out}/${label}.json`, JSON.stringify(report, null, 1));
} finally { await tab.close(); }
