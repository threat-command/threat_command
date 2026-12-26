// One frozen frame for the flag-off check of the 2050 environment look proof: the sim runs to a tick and pauses (`?freeze=`), the camera is the game's, and the page is shot at 1280x720.
// Take it on the parent commit and on the head, then compare with frozen-diff.py: with `?envlook=proof` absent the two must be pixel-identical.
//   node scripts/qa/envlook/frozen.mjs <cdpUrl> <qaPort> <out.png> [extraQuery] [game=2050&mapseed=7&mapsize=M]
import { openTab } from './cdp-session.mjs';

const [cdp, port, out, extra = '', base = 'game=2050&mapseed=7&mapsize=M'] = process.argv.slice(2);
if (!cdp || !port || !out) { console.error('usage: node frozen.mjs <cdpUrl> <qaPort> <out.png> [extraQuery] [base]'); process.exit(2); }
const url = `http://127.0.0.1:${port}/?${base}&res=1280x720&aq=0&quality=full&freeze=900&cam=game&qa=frozen${extra === '' ? '' : `&${extra}`}`;
const tab = await openTab(cdp, url, { width: 1280, height: 720 });
try {
  await tab.waitFor('window.__game?.app?.client?.store?.tick >= 900', 600);
  await tab.sleep(2000);
  // the clouds scroll and the look clock runs on wall time, which a frozen sim does not stop: pin both so two loads of one build give the same frame
  await tab.evaluate(`(() => { const v = window.__game.app.lookHost.world.values; for (const [k, val] of [['cloudOffset', [0.37, 0.21]], ['timeSeconds', 12.5]]) Object.defineProperty(v, k, { get: () => val, set: () => {}, configurable: true, enumerable: true }); return 'pinned'; })()`);
  await tab.sleep(1500);
  await tab.shot(out);
  if (tab.logs.length > 0) console.log('console:', JSON.stringify(tab.logs.slice(0, 6)));
} finally { await tab.close(); }
