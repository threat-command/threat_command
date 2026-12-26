// Frame cost A/B inside one page (so the machine's load drifts the same for every arm): node bench.mjs <cdp> <port> <label> <query> <spots.json> <out.json> [rounds]
// Arms per spot: all (as the page loads), contact off, shadows off, both off. Each arm is `perf.sync` (gl.finish after every frame), median of `rounds` repeats.
// GPU timer queries are asked for too (`gpuMs`): they come back null on a context without EXT_disjoint_timer_query_webgl2, and the synced time is the number to read then.
import { readFileSync, writeFileSync } from 'node:fs';
import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, label, query, spotsFile, out, rounds = '5'] = process.argv.slice(2);
const spots = JSON.parse(readFileSync(spotsFile, 'utf8')).spots;
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapcore=calder-ford&res=1600x1000&aq=0&qa=shading&${query}`, { width: 1600, height: 1000 });
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const result = { label, query, spots: {} };
try {
  await tab.waitFor('window.__game?.objects?.().length > 0 && window.__game?.app?.client?.store?.tick >= 3', 400);
  await tab.sleep(8000);
  await tab.evaluate('window.__game.reveal(); window.__game.perf.gpuTimer(true); true');
  const hasContact = await tab.evaluate('window.__game.app.shroud?.contactOn !== undefined');
  const set = (contact, shadows) => tab.evaluate(`(() => { const a = window.__game.app; if (${hasContact}) { a.qualityPost = { ...a.qualityPost, contact: ${contact} }; a.applyPostLook(); } window.__game.perf.set({ shadows: ${shadows} }); return true; })()`);
  for (const sp of spots) {
    await tab.evaluate(`window.__game.app.setCameraPose({ x: ${sp.at[0]}, y: ${sp.at[1]}, zoom: ${sp.zoom}, yaw: 0 }); true`);
    const arms = { all: [true, true], noContact: [false, true], noShadows: [true, false], neither: [false, false] };
    const acc = Object.fromEntries(Object.keys(arms).map((k) => [k, { ms: [], draws: [], gpu: [] }]));
    for (let r = 0; r < Number(rounds); r++) {
      for (const [k, [c, s]] of Object.entries(arms)) {
        await set(c, s);
        await tab.sleep(1200);
        const m = JSON.parse(await tab.evaluate('window.__game.perf.sync(50).then((x) => JSON.stringify(x))'));
        acc[k].ms.push(m.ms.mean); acc[k].draws.push(m.drawCalls);
        if (r === 0) { const g = JSON.parse(await tab.evaluate('window.__game.perf.measure(40).then((x) => JSON.stringify({ gpu: x.gpuMs }))')); acc[k].gpu.push(g.gpu); }
      }
    }
    result.spots[sp.id] = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { ms: med(v.ms), draws: med(v.draws), gpuMs: v.gpu[0] ?? null }]));
    console.log(label, sp.id, JSON.stringify(result.spots[sp.id]));
    await set(true, true);
  }
  result.mem = JSON.parse(await tab.evaluate(`JSON.stringify({ mb: window.__game.ctx.memory().totalMb, rows: window.__game.ctx.memory().rows.filter((x) => x.what.startsWith('render target')).map((x) => x.what + ' x' + x.count + ' ' + x.mb) })`));
  console.log(label, 'mem', JSON.stringify(result.mem));
  writeFileSync(out, JSON.stringify(result, null, 1));
} finally { await tab.close(); }
