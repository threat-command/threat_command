// The 2050 game's theme and shell (WP-4F, docs/plans/two-paths.md TP4): `startShell2050` mounts the shell over a booted App (`?game=2050` with no direct-start parameter), and
// `applyGameTheme` gives any page of the 2050 game (the map editor too) the theme's custom properties. The styles load with this module, so the Zero Hour path never fetches them.
import '../../editor/ui/theme.css';
import '../../editor/ui/editor.css';
import './theme.css';
import './shell.css';
import './replays.css';
import './hud.css';
import type { AltSkins } from '../../games/altSkins';
import type { ThemedArt } from '../../games/native2050';
import type { PackSource } from '@threat-command/packs';
import { installTooltips, missingTips } from '../tooltip';
import type { ShellHost } from './host';
import type { Shell2050 } from './shell';

/** URL parameters that start a 2050 game at once, as before the shell (QA links and scenario checks): with any of them there is no main menu. */
export const DIRECT_START: readonly string[] = ['mapseed', 'mapcore', 'mapsettings', 'rules', 'autopilot', 'scenario'];

/** Whether `?game=2050...` opens the main menu (true) or starts a game at once (a direct-start parameter). */
export const opensShell = (params: URLSearchParams): boolean => !DIRECT_START.some((k) => params.has(k));

/** The theme's custom properties for the whole page (the shell, the in-game bar and the editor when it runs in the 2050 game). */
export function applyGameTheme(): void {
  document.documentElement.dataset.gameTheme = 'u2050';
}

/** A scenario watched in the page (`?game=2050&scenario=`): the theme's HUD with no shell. `data-scenario` keeps the order bar hidden as the App leaves it there (the scenario gives the orders; hud.css). */
export function applyScenarioTheme(): void {
  applyGameTheme();
  document.documentElement.dataset.scenario = '';
}

/** The shell's bar art for a scenario page (shell.ts `themedArtOf`), loaded with the shell's module as the main menu loads it. */
export async function scenarioArt2050(rules: { buildRules(): Promise<Record<string, { entries?: readonly unknown[] } | undefined>> }, rulesPack: PackSource): Promise<ThemedArt | null> {
  const { themedArtOf } = await import('./shell');
  return themedArtOf(rules, rulesPack);
}

export async function startShell2050(app: ShellHost, params: URLSearchParams, skins: AltSkins): Promise<Shell2050> {
  applyGameTheme();
  // every button's `title` shows as the theme's tooltip, with its key (ui/tooltip.ts)
  const tips = installTooltips();
  const [{ Shell2050 }, { pageMapServices }, { bundledRulesFiles }, { UrlMapPackSource, genericSkinSource }] = await Promise.all([
    import('./shell'), import('./mapServices'), import('../../games/native2050'), import('../../games/placeholder2050'),
  ]);
  let storage: Storage | null = null;
  try { storage = localStorage; } catch { /* a page with storage blocked works without memory */ }
  // dev server only (docs/plans/base-shield.md "Running the open map"): `?openmap=1` plays the open-map ruleset through the shell too, so the setup screen and the direct starts
  // (`mapseed=`, `mapcore=`) get it, not only the shell-less start; a production build holds none of this
  const rulesPack = import.meta.env.DEV && params.get('openmap') === '1'
    ? (await import('../../games/openPack')).openPackSource(UrlMapPackSource, Object.keys(bundledRulesFiles()))
    : new UrlMapPackSource(bundledRulesFiles());
  const shell = new Shell2050(app, skins, {
    maps: pageMapServices(), rulesPack, skinPack: () => genericSkinSource(), storage,
    navigate: (url) => location.assign(url), search: params.toString() === '' ? '' : `?${params.toString()}`, opensMenu: opensShell(params),
  });
  await shell.mount();
  // browser QA reads and drives the shell from the console (dev server only)
  if (import.meta.env.DEV) {
    (window as unknown as { __shell2050: Shell2050 }).__shell2050 = shell;
    (window as unknown as { __tips: { missing: typeof missingTips; layer: typeof tips } }).__tips = { missing: missingTips, layer: tips };
  }
  return shell;
}
