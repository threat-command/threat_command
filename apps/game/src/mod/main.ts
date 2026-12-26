// The mod app's entry (`mod.html?game=<id>`, plan docs/plans/mod-app.md, decisions MOD-D1 to MOD-D6). It reads the game's ruleset (sources.ts), its roster,
// and the game's saved mods (`LayeredModStore`: the game service's store on the dev service, this browser's IndexedDB elsewhere), then mounts the shell. A bare
// `mod.html` is the game chooser. No Babylon, no sim worker and no game: this page is plain DOM over the pure model in `@threat-command/client/mods`.
import './mod.css';
import { DEFAULT_GAME, knownGames } from '../content/manifests';
import { loadRosters, rosterByStem } from '../content/games';
import { isGameId } from '../frontDoor/route';
import { DEFAULT_VISIBLE_COLUMNS, DevModStore, IdbModStore, LayeredModStore, emptyModState, labelMap, workspaceOf } from '@threat-command/client/mods/index';
import type { ModState } from '@threat-command/client/mods/index';
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { contentHashOf, rulesetFromFiles, rulesetInputToDocs } from '@threat-command/sim';
import { schemaMajorOf } from '@threat-command/packs';
import { loadRules } from './sources';
import { MODS_CHANNEL, ModSession } from './session';
import type { ChannelLike, GameMeta } from './session';
import { Shell } from './ui/shell';
import { gameName, gameUrl, linkButton, modUrl, mountChooser, plate } from './screens/chooser';
import { btn } from './ui/dom';
import { wearGame } from './ui/gameLook';
import { installFullscreenKey } from '../ui/fullscreen';
import { installTooltips, missingTips } from '../ui/tooltip';

// Alt+Enter fills the screen here too (the same key as the game pages)
installFullscreenKey();
// every button's `title` shows as a tooltip in the app's own look, with its key (ui/tooltip.ts)
const tips = installTooltips(document, 'ui-tip--mod');
if (import.meta.env.DEV) (window as unknown as { __tips: { missing: typeof missingTips; layer: typeof tips } }).__tips = { missing: missingTips, layer: tips };
const root = document.getElementById('mod');
if (!root) throw new Error('#mod missing');
const params = new URLSearchParams(location.search);
const asked = params.get('game');
// the default game first, as the front door orders its cards
const games = [...knownGames().values()].filter((g) => g.frontDoor === 'card').sort((a, b) => Number(b.id === DEFAULT_GAME) - Number(a.id === DEFAULT_GAME));

if (asked === null || !isGameId(asked)) mountChooser(root, games, params);
else void boot(root, knownGames().get(asked) as ContentSet);

async function boot(host: HTMLElement, set: ContentSet, request = false): Promise<void> {
  const label = gameName(set);
  document.title = `Mods - ${label}`;
  wearGame(document, set.id);
  plate(host, { label, title: `${label} mods`, text: `Reading ${label}'s rules…`, busy: true });
  const load = await loadRules(set, params, { request });
  if (load.kind === 'no-install') {
    plate(host, {
      label, title: `This browser has no ${label} copy yet`,
      text: `The mod app reads the copy of ${label} this browser keeps. Open ${label} to add yours, then come back.`,
      actions: [linkButton(`Open ${label}`, gameUrl(new URLSearchParams(), set.id), 'primary lg', 'open-game', `Go to ${label} to add your copy of the game, then come back here`),
        ...(load.devData ? [linkButton('Use the dev data instead', modUrl(new URLSearchParams({ ...Object.fromEntries(params), 'dev-data': '1' }), set.id), 'lg', 'use-dev-data', 'Mod the development copy of the game data on this machine instead')] : [])],
    });
    return;
  }
  if (load.kind === 'needs-permission') {
    plate(host, { label, title: 'Allow access to your game folder', text: `${label} is kept in your folder "${load.folder}". The browser asks once before the mod app may read it.`, actions: [btn({ label: 'Allow access', cls: 'primary lg', act: 'allow-folder', title: `Let the mod app read ${label} from "${load.folder}" (the browser asks you)`, onClick: () => void boot(host, set, true) })] });
    return;
  }
  if (load.kind === 'error') {
    plate(host, { label, title: `${label}'s rules could not be read`, text: load.message, actions: [btn({ label: 'Try again', cls: 'lg', title: `Read ${label}'s rules again`, onClick: () => void boot(host, set) })] });
    return;
  }

  const input = rulesetFromFiles(load.files);
  const docs = rulesetInputToDocs(input);
  const ws = workspaceOf(docs);
  const major = schemaMajorOf(docs.objects?.schema ?? '') ?? 6;
  await loadRosters(set);
  const roster = rosterByStem(set.roster)?.objects ?? null;
  const meta: GameMeta = {
    id: set.id, label, rulesPack: set.layout.rules, schema: `^${major}`, contentHash: contentHashOf(input),
    sides: Array.isArray(set.sides) ? (set.sides as readonly { key?: string; faction: string }[]).map((s) => ({ key: s.key ?? s.faction, faction: s.faction })) : [],
    roster,
  };

  const idb = new IdbModStore();
  const store = new LayeredModStore(new DevModStore(), idb);
  let initial: ModState | null = null;
  let readonlyReason: string | null = null;
  try { initial = await store.load(set.id); } catch (e) { readonlyReason = e instanceof Error ? e.message : String(e); }
  if (initial !== null && initial.game !== set.id) { readonlyReason = `the stored mods name the game "${initial.game}"`; initial = null; }
  const usingDev = await store.usingDev();
  const browserOk = usingDev ? true : await idb.available();
  const channel: ChannelLike | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(MODS_CHANNEL);
  const session = new ModSession(meta, ws, labelMap(docs), store, initial ?? emptyModState(set.id, DEFAULT_VISIBLE_COLUMNS), {
    channel, persist: () => idb.persist(), readonlyReason,
  });
  if (!browserOk && readonlyReason === null) session.status = { kind: 'unavailable', message: 'Mods cannot be saved in this browser: its storage is blocked. Export your changes to keep them.' };
  const shell = new Shell(host, { session, meta, storeKind: usingDev ? 'dev' : browserOk ? 'browser' : null, gameUrl: gameUrl(params, set.id), params });
  performance.mark('gen:mods-ready');
  if (import.meta.env.DEV) (window as unknown as { __mods: unknown }).__mods = { session, shell, meta, source: load.source };
}
