// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `WND_ROLE_MAP` (decision L-D6): the importer table from EA window names (`ControlBar.wnd:ButtonCommand01`, lowercase) to the engine role of the window (`commandButton[0]`).
// The engine binds behaviour to roles only; a window with no entry is decoration. A role names one window of its layout (the tests check that, and that every entry resolves in the stock install).
// Indexed roles are written `name[i]`, 0-based. The list is the whole control bar, the in-game shortcut bar and experience panel, and the shell screens of the skirmish loop (decision L-S7):
// main menu, skirmish setup and map select, options, quit menu, message box, victory and defeat, score screen and the load screens.
export const WND_ROLE_MAP: Readonly<Record<string, string>> = buildRoleMap();

export function roleOfWindow(name: string): string | null {
  return WND_ROLE_MAP[name.toLowerCase()] ?? null;
}

function buildRoleMap(): Record<string, string> {
  const map: Record<string, string> = {};
  /** One window of `file.wnd` (the NAME prefix) by its short name. */
  const add = (file: string, name: string, role: string): void => {
    map[`${file}.wnd:${name}`.toLowerCase()] = role;
  };
  /** `count` windows named `<name><n>` (zero padded to `pad`, numbered from `from`) get the indexed role `role[i]`. */
  const series = (file: string, name: string, role: string, count: number, from = 1, pad = 0): void => {
    for (let i = 0; i < count; i++) add(file, `${name}${String(from + i).padStart(pad, '0')}`, `${role}[${i}]`);
  };

  // ---- in-game control bar (ControlBar.wnd)
  const cb = 'ControlBar';
  for (const [name, role] of Object.entries({
    ControlBarParent: 'controlBar', CommandWindow: 'commandWindow', LeftHUD: 'radar', RightHUD: 'rightHud', WinUnitSelected: 'portrait', CameoWindow: 'cameoWindow',
    MoneyDisplay: 'money', PowerWindow: 'power', GeneralsExp: 'generalPoints', ExpBarForeground: 'generalPoints.bar', ButtonGeneral: 'generalButton',
    ButtonOptions: 'optionsButton', ButtonIdleWorker: 'idleWorkerButton', ButtonPlaceBeacon: 'beaconButton', PopupCommunicator: 'chatButton', WinUAttack: 'uAttackButton',
    ButtonSmall: 'sizeButton.small', ButtonMedium: 'sizeButton.medium', ButtonLarge: 'sizeButton.large', ProductionQueueWindow: 'productionQueue',
    UnderConstructionWindow: 'underConstruction', ButtonCancelConstruction: 'underConstruction.cancel', UnderConstructionDesc: 'underConstruction.text',
    OCLTimerWindow: 'oclTimer', OCLTimerProgressBar: 'oclTimer.bar', OCLTimerStaticText: 'oclTimer.text', OCLTimerSellButton: 'oclTimer.sell',
    BeaconWindow: 'beacon', ButtonDeleteBeacon: 'beacon.delete', EditBeaconText: 'beacon.entry', StaticTextBeaconLabel: 'beacon.label', ButtonClearBeaconText: 'beacon.clear',
    WinGeneralPortrait: 'generalPortrait', WinFlag: 'flag', BackgroundMarker: 'backgroundMarker', ForegroundMarker: 'foregroundMarker', CenterBackground: 'centerBackground',
    OnTopDraw: 'onTopDraw', ObserverPlayerInfoWindow: 'observer.info', ObserverPlayerListWindow: 'observer.list', ButtonCancel: 'observer.close',
    StaticTextPlayerName: 'observer.playerName', StaticTextNumberOfBuildings: 'observer.buildings', StaticTextNumberOfUnits: 'observer.units',
    StaticTextNumberOfUnitsKilled: 'observer.unitsKilled', StaticTextNumberOfUnitsLost: 'observer.unitsLost',
  })) add(cb, name, role);
  series(cb, 'ButtonCommand', 'commandButton', 14, 1, 2);
  series(cb, 'ButtonQueue', 'queueButton', 9, 1, 2);
  series(cb, 'UnitUpgrade', 'upgradeCameo', 5);
  series(cb, 'ButtonPlayer', 'observer.playerButton', 8, 0);
  series(cb, 'StaticTextPlayer', 'observer.playerLabel', 8, 0);

  // ---- the general's shortcut bars (one layout per side, the same window names)
  for (const file of ['GenPowersShortcutBarUS', 'GenPowersShortcutBarChina', 'GenPowersShortcutBarGLA']) {
    add(file, 'GenPowersShortcutBarParent', 'shortcutBar');
    series(file, 'ButtonParent', 'shortcutBar.slot', 11);
    series(file, 'ButtonCommand', 'shortcutBar.button', 11);
  }

  // ---- the general's experience panel
  const ge = 'GeneralsExpPoints';
  add(ge, 'GenExpParent', 'promotion'); add(ge, 'ButtonExit', 'promotion.close'); add(ge, 'StaticTextTitle', 'promotion.title'); add(ge, 'StaticTextLevel', 'promotion.level');
  add(ge, 'ProgressBarExperience', 'promotion.experience'); add(ge, 'StaticTextRankPointsAvailable', 'promotion.points');
  series(ge, 'ButtonRank1Number', 'promotion.rank1', 4, 0);
  series(ge, 'ButtonRank3Number', 'promotion.rank3', 15, 0);
  series(ge, 'ButtonRank8Number', 'promotion.rank8', 4, 0);
  add('ControlBarPopupDescription', 'Parent', 'tooltip'); add('ControlBarPopupDescription', 'StaticTextName', 'tooltip.name');
  add('ControlBarPopupDescription', 'StaticTextCost', 'tooltip.cost'); add('ControlBarPopupDescription', 'StaticTextDescription', 'tooltip.description');

  // ---- main menu
  const mm = 'MainMenu';
  for (const [name, role] of Object.entries({
    MainMenuParent: 'menu.main', ButtonSinglePlayer: 'menu.single', ButtonMultiplayer: 'menu.multiplayer', ButtonLoadReplay: 'menu.replayBrowse', ButtonOptions: 'menu.options',
    ButtonExit: 'menu.exit', ButtonCredits: 'menu.credits', ButtonSkirmish: 'menu.skirmish', ButtonUSA: 'menu.campaign.usa', ButtonChina: 'menu.campaign.china',
    ButtonGLA: 'menu.campaign.gla', ButtonChallenge: 'menu.campaign.challenge', ButtonCustomMission: 'menu.customMission', ButtonNetwork: 'menu.network', ButtonOnline: 'menu.online',
    ButtonReplay: 'menu.replay', ButtonLoadGame: 'menu.loadGame', ButtonEasy: 'menu.difficulty.easy', ButtonMedium: 'menu.difficulty.medium', ButtonHard: 'menu.difficulty.hard',
    ButtonDiffBack: 'menu.difficulty.back', ButtonSingleBack: 'menu.single.back', ButtonMultiBack: 'menu.multiplayer.back', ButtonLoadReplayBack: 'menu.replay.back',
    Logo: 'menu.logo', ShellMenuScheme: 'menu.scheme', StaticTextSelectDifficulty: 'menu.difficulty.title',
  })) add(mm, name, role);

  // ---- skirmish setup
  const so = 'SkirmishGameOptionsMenu';
  for (const [name, role] of Object.entries({
    SkirmishGameOptionsMenuParent: 'setup', ButtonStart: 'setup.start', ButtonReset: 'setup.reset', ButtonBack: 'setup.back', ButtonSelectMap: 'setup.selectMap',
    TextEntryMapDisplay: 'setup.mapName', MapWindow: 'setup.mapPreview', ComboBoxStartingCash: 'setup.startingCash', CheckboxLimitSuperweapons: 'setup.limitSuperweapons',
    SliderGameSpeed: 'setup.gameSpeed', TextEntryPlayerName: 'setup.playerName', StaticTextTitle: 'setup.title', ListboxInfo: 'setup.info',
  })) add(so, name, role);
  series(so, 'ComboBoxPlayerTemplate', 'setup.slot.side', 8, 0);
  series(so, 'ComboBoxColor', 'setup.slot.color', 8, 0);
  series(so, 'ComboBoxTeam', 'setup.slot.team', 8, 0);
  series(so, 'ComboBoxPlayer', 'setup.slot.player', 7, 1);
  series(so, 'ButtonMapStartPosition', 'setup.startPosition', 8, 0);

  // ---- skirmish map select
  const sm = 'SkirmishMapSelectMenu';
  for (const [name, role] of Object.entries({
    SkirmishMapSelectMenuParent: 'mapSelect', ListboxMap: 'mapSelect.list', ButtonOK: 'mapSelect.ok', ButtonBack: 'mapSelect.back', WinMapPreview: 'mapSelect.preview',
    RadioButtonSystemMaps: 'mapSelect.systemMaps', RadioButtonUserMaps: 'mapSelect.userMaps',
  })) add(sm, name, role);
  series(sm, 'ButtonMapStartPosition', 'mapSelect.startPosition', 8, 0);

  // ---- options
  const op = 'OptionsMenu';
  for (const [name, role] of Object.entries({
    OptionsMenuParent: 'options', ButtonAccept: 'options.accept', ButtonBack: 'options.back', ButtonDefaults: 'options.defaults', ComboBoxDetail: 'options.detail',
    ComboBoxResolution: 'options.resolution', ComboBoxAntiAliasing: 'options.antiAliasing', SliderGamma: 'options.gamma', SliderScrollSpeed: 'options.scrollSpeed',
    SliderMusicVolume: 'options.musicVolume', SliderSFXVolume: 'options.soundVolume', SliderVoiceVolume: 'options.voiceVolume', CheckCloudShadows: 'options.cloudShadows',
    Check3DShadows: 'options.shadows3d', Check2DShadows: 'options.shadows2d', CheckSmoothWater: 'options.smoothWater', CheckAlternateMouse: 'options.alternateMouse', Retaliation: 'options.retaliation', CheckDoubleClickAttackMove: 'options.doubleClickGuard',
    CheckUnlockFPS: 'options.unlockFps', ParticleCapSlider: 'options.particleCap',
  })) add(op, name, role);

  // ---- in-game quit menu, message boxes, victory and defeat
  for (const file of ['QuitMenu', 'QuitNoSave']) {
    add(file, 'QuitMenuParent', 'quit'); add(file, 'ButtonRestart', 'quit.restart'); add(file, 'ButtonOptions', 'quit.options'); add(file, 'ButtonReturn', 'quit.return');
    add(file, 'ButtonExit', 'quit.exit');
  }
  add('QuitMenu', 'ButtonSaveLoad', 'quit.saveLoad');
  // ---- save and load (docs/plans/save-load.md section 8): the in-game popup over the quit menu, and the main menu's screen; the same windows in both
  add('SaveLoad', 'SaveLoadParent', 'saveLoad.parent');
  for (const file of ['PopupSaveLoad', 'SaveLoad']) {
    for (const [name, role] of Object.entries({
      SaveLoadMenu: 'saveLoad', ButtonBack: 'saveLoad.back', ButtonLoad: 'saveLoad.load', ButtonSave: 'saveLoad.save', ButtonDelete: 'saveLoad.delete', ListboxGames: 'saveLoad.list',
      LoadConfirmParent: 'saveLoad.loadConfirm', ButtonLoadConfirm: 'saveLoad.loadConfirm.yes', ButtonLoadCancel: 'saveLoad.loadConfirm.no',
      OverwriteConfirmParent: 'saveLoad.overwrite', ButtonOverwriteConfirm: 'saveLoad.overwrite.yes', ButtonOverwriteCancel: 'saveLoad.overwrite.no',
      SaveDescParent: 'saveLoad.desc', ButtonSaveDescConfirm: 'saveLoad.desc.yes', ButtonSaveDescCancel: 'saveLoad.desc.no', EntryDesc: 'saveLoad.desc.entry',
      DeleteConfirmParent: 'saveLoad.deleteConfirm', ButtonDeleteConfirm: 'saveLoad.deleteConfirm.yes', ButtonDeleteCancel: 'saveLoad.deleteConfirm.no',
    })) add(file, name, role);
  }
  for (const file of ['MessageBox', 'QuitMessageBox']) {
    for (const [name, role] of Object.entries({
      MessageBoxParent: 'message', StaticTextTitle: 'message.title', StaticTextMessage: 'message.text', ButtonOk: 'message.ok', ButtonYes: 'message.yes', ButtonNo: 'message.no',
      ButtonCancel: 'message.cancel',
    })) add(file, name, role);
  }
  add('InGamePopupMessage', 'InGamePopupMessageParent', 'popup'); add('InGamePopupMessage', 'StaticTextMessage', 'popup.text'); add('InGamePopupMessage', 'ButtonOk', 'popup.ok');
  add('Victorious', 'Victorious', 'victorious');
  add('Defeat', 'Defeat', 'defeat'); add('Defeat', 'DefeatImage', 'defeat.image');
  add('LocalDefeat', 'Defeat', 'defeat');
  add('ObserverQuit', 'Defeat', 'defeat'); add('ObserverQuit', 'DefeatImage', 'defeat.image');

  // ---- score screen
  const sc = 'ScoreScreen';
  for (const [name, role] of Object.entries({
    ParentScoreScreen: 'score', MainBackdrop: 'score.backdrop', ButtonContinue: 'score.continue', ButtonOk: 'score.ok', ButtonSaveReplay: 'score.saveReplay', GadgetParent: 'score.players',
    StaticTextPlayerName: 'score.playerName', StaticTextUnitsBuilt: 'score.unitsBuilt', StaticTextUnitsLost: 'score.unitsLost', StaticTextUnitsDestroyed: 'score.unitsDestroyed',
    StaticTextBuildingsConstructed: 'score.buildingsBuilt', StaticTextBuildingsLost: 'score.buildingsLost', StaticTextBuildingsDestroyed: 'score.buildingsDestroyed',
    StaticTextSuppliesCollected: 'score.resources', ListboxWarschoolAdvice: 'score.advice',
  })) add(sc, name, role);

  // one row per player of the score screen (windows named <Prefix><i>)
  for (const [prefix, role] of Object.entries({
    StaticTextPlayer: 'score.row.player', StaticTextUnitsBuilt: 'score.row.unitsBuilt', StaticTextUnitsLost: 'score.row.unitsLost', StaticTextUnitsDestroyed: 'score.row.unitsKilled',
    StaticTextBuildingsBuilt: 'score.row.buildingsBuilt', StaticTextBuildingsLost: 'score.row.buildingsLost', StaticTextBuildingsDestroyed: 'score.row.buildingsKilled',
    StaticTextResources: 'score.row.resources', GameWindowWinner: 'score.row.winner', StaticTextObserver: 'score.row.observer',
  })) series(sc, prefix, role, 8, 0);

  // ---- load screens
  add('ShellGameLoadScreen', 'ParentShellGameLoadScreen', 'load.shell'); add('ShellGameLoadScreen', 'ProgressLoad', 'load.progress');
  add('SinglePlayerLoadScreen', 'ParentSinglePlayerLoadScreen', 'load.single'); add('SinglePlayerLoadScreen', 'ProgressLoad', 'load.progress');
  const ml = 'MultiplayerLoadScreen';
  add(ml, 'ParentMultiplayerLoadScreen', 'load.multiplayer'); add(ml, 'WinMapPreview', 'load.preview');
  series(ml, 'ProgressLoad', 'load.progress', 8, 0);
  series(ml, 'StaticTextPlayer', 'load.playerName', 8, 0);
  series(ml, 'StaticTextSide', 'load.side', 8, 0);
  series(ml, 'StaticTextTeam', 'load.team', 8, 0);
  series(ml, 'ButtonMapStartPosition', 'load.startPosition', 8, 0);
  add(ml, 'LocalGeneralName', 'load.generalName'); add(ml, 'LocalGeneralPortrait', 'load.generalPortrait'); add(ml, 'LocalGeneralFeatures', 'load.generalFeatures');
  return map;
}
