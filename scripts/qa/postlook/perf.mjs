import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, label, query, rounds = '3', seconds = '20'] = process.argv.slice(2);
const rows = [];
for (let i = 0; i < Number(rounds); i++) {
  const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapseed=7&mapsize=M&res=${process.env.RES ?? "1600x900"}&aq=0&qa=perf&${query}`, { width: 1600, height: 900 });
  try {
    await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
    await tab.sleep(5000);
    await tab.evaluate(`window.__game.app.cam = { x: 1600, y: 690, zoom: 381, yaw: 0, pitchDeg: 37.5 }`);
    await tab.sleep(1500);
    const r = JSON.parse(await tab.evaluate(`window.__game.bench({ seconds: ${seconds}, warmupSeconds: 4 }).then((b) => JSON.stringify({ ok: b.ok, rej: b.rejected, fps: b.fpsMean, med: b.fpsMedian, p95: b.p95Ms, p99: b.p99Ms, max: b.maxMs, scene: b.sceneFrameMs, render: b.renderMs, draw: b.drawCalls, gpu: b.gpuMs }))`));
    const mem = await tab.evaluate(`JSON.stringify({ mb: window.__game.ctx.memory().totalMb, rt: window.__game.ctx.memory().rows.filter((x) => x.what.startsWith('render target')).map((x) => x.what + ' x' + x.count + ' ' + x.mb).join('; '), rung: window.__game.app.lastRungName, chain: window.__game.app.shroud.postPassNames })`);
    rows.push({ r, mem: JSON.parse(mem) });
    console.log(label, i, JSON.stringify(r), mem);
  } finally { await tab.close(); }
}
const avg = (k) => (rows.reduce((a, x) => a + (x.r[k] ?? 0), 0) / rows.length).toFixed(2);
console.log(`SUMMARY ${label}: meanFrameMs ${(1000 / (rows.reduce((a, x) => a + x.r.fps, 0) / rows.length)).toFixed(2)} fps ${avg('fps')} p95 ${avg('p95')} p99 ${avg('p99')} scene ${avg('scene')} render ${avg('render')} gpu ${avg('gpu')} mem ${rows[0].mem.mb}`);
