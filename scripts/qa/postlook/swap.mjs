import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, extra = ''] = process.argv.slice(2);
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapseed=7&mapsize=M&res=1280x720&aq=0&quality=full&qa=swap&${extra}`, { width: 1280, height: 720 });
const probe = `(() => JSON.stringify(window.__game.probe([{x:300,y:200},{x:640,y:300},{x:900,y:400}]).pixels))()`;
const chain = `JSON.stringify(window.__game.app.shroud.postPassNames) + ' mem=' + window.__game.ctx.memory?.().totalMb`;
const set = (p) => tab.evaluate(`(() => { const a = window.__game.app; a.qualityPost = ${JSON.stringify(p)}; a.applyPostLook(); })()`);
try {
  await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
  await tab.sleep(3000);
  console.log('top      ', await tab.evaluate(chain), await tab.evaluate(probe));
  for (const [n, p] of [['scale85', { bloom: true, grain: false, ao: false }], ['few', { bloom: false, grain: false, ao: false }], ['top again', { bloom: true, grain: true, ao: true }], ['few', { bloom: false, grain: false, ao: false }]]) {
    await set(p);
    await tab.sleep(1500);
    console.log(n.padEnd(9), await tab.evaluate(chain), await tab.evaluate(probe));
  }
  console.log('logs', JSON.stringify(tab.logs.filter((l) => /error/i.test(String(l))).slice(0, 4)).slice(0, 600));
} finally { await tab.close(); }
