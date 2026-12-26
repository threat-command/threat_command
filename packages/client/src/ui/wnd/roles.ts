// Owner: WP-D (The original UI and shell). The role side of `WND_ROLE_MAP` (decision L-D6): the role names the views bind to, the index of a layout by role, and which view
// component draws a window. Roles come from the importer (WP-C, `packages/importer/src/skin/ui/wndRoles.ts`); engine code binds behaviour to roles only, never to EA window names.
import type { UiLayoutV0, UiWindowV0 } from '@threat-command/packs';

/** `name[i]` for an indexed role (`commandButton[0]`). */
export const indexed = (name: string, i: number): string => `${name}[${i}]`;

/** The role and index of `commandButton[3]`, or the plain role with index -1. */
export function parseRole(role: string): { name: string; index: number } {
  const m = /^(.*)\[(\d+)\]$/.exec(role);
  return m === null ? { name: role, index: -1 } : { name: m[1] as string, index: Number(m[2]) };
}

/** Window index by role (a role names one window of its layout; a second one is ignored and reported by `duplicateRoles`). */
export function rolesOf(layout: UiLayoutV0): Map<string, number> {
  const out = new Map<string, number>();
  layout.windows.forEach((w, i) => { if (w.role !== null && !out.has(w.role)) out.set(w.role, i); });
  return out;
}

export function duplicateRoles(layout: UiLayoutV0): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const w of layout.windows) if (w.role !== null) { if (seen.has(w.role)) dup.add(w.role); seen.add(w.role); }
  return [...dup].sort();
}

/** The windows of an indexed role in index order (`commandButton[0..13]`); a missing index is null. */
export function series(layout: UiLayoutV0, name: string, count: number): (number | null)[] {
  const roles = rolesOf(layout);
  return Array.from({ length: count }, (_, i) => roles.get(indexed(name, i)) ?? null);
}

/** The control bar's roles (ControlBar.wnd). */
export const CB = {
  root: 'controlBar', commandWindow: 'commandWindow', commandButton: 'commandButton', queueWindow: 'productionQueue', queueButton: 'queueButton',
  radar: 'radar', rightHud: 'rightHud', portrait: 'portrait', cameo: 'cameoWindow', upgradeCameo: 'upgradeCameo',
  money: 'money', power: 'power', generalPoints: 'generalPoints', expBar: 'generalPoints.bar', generalButton: 'generalButton',
  optionsButton: 'optionsButton', idleWorkerButton: 'idleWorkerButton', beaconButton: 'beaconButton', chatButton: 'chatButton', uAttack: 'uAttackButton',
  sizeLarge: 'sizeButton.large', sizeSmall: 'sizeButton.small', sizeMedium: 'sizeButton.medium',
  underConstruction: 'underConstruction', cancelConstruction: 'underConstruction.cancel', underConstructionText: 'underConstruction.text',
  oclTimer: 'oclTimer', oclTimerBar: 'oclTimer.bar', oclTimerText: 'oclTimer.text', oclTimerSell: 'oclTimer.sell',
  beacon: 'beacon', observerInfo: 'observer.info', observerList: 'observer.list',
  backgroundMarker: 'backgroundMarker', foregroundMarker: 'foregroundMarker', centerBackground: 'centerBackground', onTopDraw: 'onTopDraw',
} as const;

/** The command grid: 14 buttons, 2 rows of 7 (`ButtonCommand01..14`). */
export const COMMAND_BUTTONS = 14;
export const QUEUE_BUTTONS = 9;
export const UPGRADE_CAMEOS = 5;

/** The general's shortcut bar (GenPowersShortcutBar{US,China,GLA}.wnd) and the experience panel (GeneralsExpPoints.wnd). */
export const SC = { root: 'shortcutBar', slot: 'shortcutBar.slot', button: 'shortcutBar.button', count: 11 } as const;
export const PROMO = { root: 'promotion', close: 'promotion.close', title: 'promotion.title', level: 'promotion.level', experience: 'promotion.experience', points: 'promotion.points' } as const;

/** The shell screens' roles. */
export const MENU = {
  root: 'menu.main', single: 'menu.single', multiplayer: 'menu.multiplayer', replay: 'menu.replayBrowse', options: 'menu.options', exit: 'menu.exit', credits: 'menu.credits',
  skirmish: 'menu.skirmish', usa: 'menu.campaign.usa', china: 'menu.campaign.china', gla: 'menu.campaign.gla', challenge: 'menu.campaign.challenge', customMission: 'menu.customMission',
  network: 'menu.network', online: 'menu.online', replayLoad: 'menu.replay', loadGame: 'menu.loadGame', singleBack: 'menu.single.back', multiBack: 'menu.multiplayer.back',
  replayBack: 'menu.replay.back', difficultyBack: 'menu.difficulty.back', easy: 'menu.difficulty.easy', medium: 'menu.difficulty.medium', hard: 'menu.difficulty.hard', logo: 'menu.logo',
} as const;
export const SETUP = {
  root: 'setup', start: 'setup.start', back: 'setup.back', selectMap: 'setup.selectMap', mapName: 'setup.mapName', mapPreview: 'setup.mapPreview', startingCash: 'setup.startingCash',
  limitSuperweapons: 'setup.limitSuperweapons', gameSpeed: 'setup.gameSpeed', playerName: 'setup.playerName', title: 'setup.title', info: 'setup.info',
  side: 'setup.slot.side', color: 'setup.slot.color', team: 'setup.slot.team', player: 'setup.slot.player', startPosition: 'setup.startPosition',
} as const;
export const MAPSEL = { root: 'mapSelect', list: 'mapSelect.list', ok: 'mapSelect.ok', back: 'mapSelect.back', preview: 'mapSelect.preview', system: 'mapSelect.systemMaps', user: 'mapSelect.userMaps', startPosition: 'mapSelect.startPosition' } as const;
export const OPTIONS = {
  root: 'options', accept: 'options.accept', back: 'options.back', defaults: 'options.defaults', detail: 'options.detail', resolution: 'options.resolution', gamma: 'options.gamma',
  scrollSpeed: 'options.scrollSpeed', music: 'options.musicVolume', sound: 'options.soundVolume', voice: 'options.voiceVolume', antiAliasing: 'options.antiAliasing',
  alternateMouse: 'options.alternateMouse', cloudShadows: 'options.cloudShadows', shadows3d: 'options.shadows3d', shadows2d: 'options.shadows2d', smoothWater: 'options.smoothWater',
  retaliation: 'options.retaliation', doubleClickGuard: 'options.doubleClickGuard',
} as const;
export const LOAD = {
  root: 'load.multiplayer', preview: 'load.preview', progress: 'load.progress', playerName: 'load.playerName', side: 'load.side', team: 'load.team', startPosition: 'load.startPosition',
  generalName: 'load.generalName', generalPortrait: 'load.generalPortrait', generalFeatures: 'load.generalFeatures',
} as const;
export const SCORE = {
  root: 'score', backdrop: 'score.backdrop', ok: 'score.ok', continue: 'score.continue', saveReplay: 'score.saveReplay', players: 'score.players', advice: 'score.advice',
  // one row per player (StaticTextPlayer0..7 and its columns)
  rowPlayer: 'score.row.player', rowUnitsBuilt: 'score.row.unitsBuilt', rowUnitsLost: 'score.row.unitsLost', rowUnitsKilled: 'score.row.unitsKilled',
  rowBuildingsBuilt: 'score.row.buildingsBuilt', rowBuildingsLost: 'score.row.buildingsLost', rowBuildingsKilled: 'score.row.buildingsKilled', rowResources: 'score.row.resources',
  rowWinner: 'score.row.winner', rowObserver: 'score.row.observer',
} as const;
export const QUIT = { root: 'quit', restart: 'quit.restart', options: 'quit.options', ret: 'quit.return', exit: 'quit.exit', saveLoad: 'quit.saveLoad' } as const;
/** Save and load (docs/plans/save-load.md section 8): the in-game popup (`popupsaveload`) and the main menu's screen (`saveload`) share these roles. */
export const SAVELOAD = {
  root: 'saveLoad', back: 'saveLoad.back', load: 'saveLoad.load', save: 'saveLoad.save', remove: 'saveLoad.delete', list: 'saveLoad.list',
  loadConfirm: 'saveLoad.loadConfirm', loadYes: 'saveLoad.loadConfirm.yes', loadNo: 'saveLoad.loadConfirm.no',
  overwrite: 'saveLoad.overwrite', overwriteYes: 'saveLoad.overwrite.yes', overwriteNo: 'saveLoad.overwrite.no',
  desc: 'saveLoad.desc', descYes: 'saveLoad.desc.yes', descNo: 'saveLoad.desc.no', descEntry: 'saveLoad.desc.entry',
  deleteConfirm: 'saveLoad.deleteConfirm', deleteYes: 'saveLoad.deleteConfirm.yes', deleteNo: 'saveLoad.deleteConfirm.no',
} as const;
export const MSG = { root: 'message', title: 'message.title', text: 'message.text', ok: 'message.ok', yes: 'message.yes', no: 'message.no', cancel: 'message.cancel' } as const;

/** Which view component draws a window: the role's behaviour where it has one, else the gadget's generic draw. */
export type WndComponent =
  | 'commandButton' | 'queueButton' | 'upgradeCameo' | 'radar' | 'portrait' | 'money' | 'power' | 'expBar' | 'schemeButton' | 'shortcutButton' | 'scienceButton'
  | 'mapPreview' | 'startPosition' | 'pushButton' | 'checkBox' | 'radioButton' | 'comboBox' | 'listBox' | 'slider' | 'entry' | 'staticText' | 'progressBar' | 'user';

const ROLE_COMPONENTS: Readonly<Record<string, WndComponent>> = {
  [CB.commandButton]: 'commandButton', [CB.queueButton]: 'queueButton', [CB.upgradeCameo]: 'upgradeCameo', [CB.radar]: 'radar', [CB.cameo]: 'portrait', [CB.money]: 'money',
  [CB.power]: 'power', [CB.generalPoints]: 'expBar', [CB.optionsButton]: 'schemeButton', [CB.idleWorkerButton]: 'schemeButton', [CB.beaconButton]: 'schemeButton',
  [CB.chatButton]: 'schemeButton', [CB.generalButton]: 'schemeButton', [CB.sizeLarge]: 'schemeButton', [CB.uAttack]: 'schemeButton', [SC.button]: 'shortcutButton',
  [SETUP.mapPreview]: 'mapPreview', [MAPSEL.preview]: 'mapPreview', [LOAD.preview]: 'mapPreview',
  [SETUP.startPosition]: 'startPosition', [MAPSEL.startPosition]: 'startPosition', [LOAD.startPosition]: 'startPosition',
};
const GADGET_COMPONENTS: Readonly<Record<UiWindowV0['gadget'], WndComponent>> = {
  button: 'pushButton', checkbox: 'checkBox', radio: 'radioButton', combo: 'comboBox', list: 'listBox', slider: 'slider', entry: 'entry', text: 'staticText', progress: 'progressBar',
  user: 'user', track: 'user',
};

/** The component of a window: by role first (an indexed role by its name), the science buttons of the experience panel by their role prefix, then by gadget. */
export function componentFor(w: Pick<UiWindowV0, 'role' | 'gadget'>): WndComponent {
  if (w.role !== null) {
    const { name } = parseRole(w.role);
    const byRole = ROLE_COMPONENTS[name];
    if (byRole !== undefined) return byRole;
    if (name.startsWith('promotion.rank')) return 'scienceButton';
  }
  return GADGET_COMPONENTS[w.gadget];
}
