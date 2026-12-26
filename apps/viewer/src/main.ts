import './styles.css';
import { App } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('#app missing');
const app = new App(root);

// Start on the in-code demo pack. `?dev-data=1` (dev server with GEN_ZH_DATA) opens the real install instead,
// falling back to the demo pack, with the error shown, if that fails.
const params = new URLSearchParams(location.search);
const ready = (async () => {
  // `?compare=<packUrl>[,<packUrl>...]` opens the Zero Hour dev data (left) and those packs (right) in Compare mode.
  const compareUrls = params.get('compare');
  if (compareUrls) {
    try { await app.openCompare(compareUrls.split(',').map((u) => u.trim()).filter(Boolean)); return; } catch (e) {
      await app.useStub();
      app.report(new Error(`Compare could not start, so the demo pack is shown instead. ${e instanceof Error ? e.message : String(e)}`));
      return;
    }
  }
  // `?pack=<url>` opens a prebuilt pack (units.json + bindings.json at its root) over HTTP.
  const packUrl = params.get('pack');
  if (packUrl) {
    try { await app.openPackUrl(packUrl); return; } catch (e) {
      await app.useStub();
      app.report(new Error(`Could not open the pack, so the demo pack is shown instead. ${e instanceof Error ? e.message : String(e)}`));
      return;
    }
  }
  if (import.meta.env.DEV && params.get('dev-data') === '1') {
    try { await app.openDevData(); return; } catch (e) {
      console.warn('dev-data failed, using demo pack:', e);
      await app.useStub();
      app.report(new Error(`dev-data failed, showing the demo pack instead: ${e instanceof Error ? e.message : String(e)}`));
      return;
    }
  }
  await app.useStub();
})();
ready.catch((e) => console.error(e));

// `?map=<id>&cam=overview|game|start1..start8` opens that map, so a screenshot is repeatable from a URL.
const wantMap = params.get('map');
const startMap = ready.then(async () => {
  if (wantMap) await app.loadMap(wantMap, params.get('cam') ?? 'overview');
}).catch((e) => app.report(e));

if (import.meta.env.DEV) {
  const { installTestHooks } = await import('./dev/testHooks');
  installTestHooks(app, startMap);
}
