import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, query = 'quality=full'] = process.argv.slice(2);
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapseed=7&mapsize=M&aq=0&qa=scale&${query}`, { width: 1600, height: 900 });
try {
  await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
  await tab.sleep(3000);
  console.log(query, await tab.evaluate(`(() => { const e = window.__game.app.gs.engine, c = window.__game.app.gs.canvas; return JSON.stringify({ dpr: window.devicePixelRatio, css: [c.clientWidth, c.clientHeight], canvas: [c.width, c.height], render: [e.getRenderWidth(), e.getRenderHeight()], hardwareScaling: e.getHardwareScalingLevel(), nativePx: [Math.round(c.clientWidth * window.devicePixelRatio), Math.round(c.clientHeight * window.devicePixelRatio)], rung: window.__game.app.lastRungName, maxAniso: e.getCaps().maxAnisotropy, texAniso: (() => { const h = {}; for (const t of window.__game.app.gs.scene.textures) { const k = t.anisotropicFilteringLevel; h[k] = (h[k] ?? 0) + 1; } return h; })() }); })()`));
} finally { await tab.close(); }
