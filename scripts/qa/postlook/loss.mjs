import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, extra = '', hide = ''] = process.argv.slice(2);
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapseed=7&mapsize=M&res=1280x720&aq=0&quality=full&qa=loss&${extra}`, { width: 1280, height: 720 });
const probe = `(() => { const p = window.__game.probe([{x:300,y:200},{x:640,y:300},{x:900,y:400},{x:200,y:500}]); return JSON.stringify(p.pixels); })()`;
try {
  await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
  await tab.sleep(3000);
  const st = async () => tab.evaluate(`JSON.stringify({ s: window.__game.ctx.state().shroud, lost: window.__game.ctx.state().contextLost, rec: window.__game.ctx.state().recovery.lastAudit, chain: window.__game.app.shroud.postPassNames, key: window.__game.app.shroud.postChain })`);
  console.log('before', await st(), await tab.evaluate(probe));
  if (hide) await tab.evaluate(`window.__game.ctx.hideExtensions(${JSON.stringify(hide.split(','))})`);
  await tab.evaluate('window.__game.ctx.lose()');
  await tab.sleep(1500);
  await tab.evaluate('window.__game.ctx.restore()');
  await tab.waitFor('window.__game.ctx.recovering() === false && window.__game.ctx.state().contextLost === false', 120);
  await tab.sleep(4000);
  console.log('after ', await st(), await tab.evaluate(probe));
  console.log('diag', await tab.evaluate('JSON.stringify(window.__game.ctx.diagnostics().slice(-4))'));
  await tab.shot(process.env.OUT ?? '/tmp/yx-lanes/tcpost/loss.png');
  console.log('logs', JSON.stringify(tab.logs.filter((l) => /error/i.test(String(l))).slice(0, 4)).slice(0, 800));
} finally { await tab.close(); }
