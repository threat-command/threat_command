// The game client's glue (plan 11.1): the sim worker, the renderer, input, HUD and data. Everything that can be pure
// is in its own module and unit-tested; this file is wiring, covered by the browser walkthrough.
// Milestone 6: start screen and setup with AI slots and colours, the shroud and fog, the minimap, the end screen, control groups and hotkeys, audio.
import { bootGate } from './boot/bootGate';
import { PATROL_POINT_LIMIT, SPAWN_KINDS, createTerrain, fromMapPack, parseScenario, stockMapsOf } from '@threat-command/sim';
import type { AiDebugView, BattlePlanKind, Command, Difficulty, GuardMode, LegalBuildCode, MapPackInput, Relationship, SimEvent, VictoryCause, VictoryMode } from '@threat-command/sim';
import { decodePng } from '@threat-command/formats';
import { contextOrders } from '@threat-command/client/input/context';
import { specialsOf } from '@threat-command/client/input/specials';
import type { ContextEnv, ContextTarget, ContextUnit } from '@threat-command/client/input/context';
import { cursorFor, defaultLeftClick, doubleClickButton, guardTargetOf, mouseModelOf, rightClickAction } from '@threat-command/client/input/mouse';
import type { ClickKeys, MouseModel } from '@threat-command/client/input/mouse';
import { installCursors, setCursor } from './input/cursors';
import { isCivilianBuilding, markerFor, markerForCommands, ordersFor, queuedCommands } from '@threat-command/client/input/orders';
import type { OrderAction } from '@threat-command/client/input/orders';
import { ControlGroups } from '@threat-command/client/input/groups';
import { homeTarget } from './input/home';
import { runLostText } from './ui/runLost';
import { bakeMinimap } from '@threat-command/client/map/minimapBake';
import type { MinimapImage } from '@threat-command/client/map/minimapBake';
import { ackCue, cuesFor, ownModeCue, rankUpCue, refusedButtonCue } from '@threat-command/client/audio/cues';
import type { AudioCue } from '@threat-command/client/audio/cues';
import { LoopTracker } from '@threat-command/client/audio/loops';
import type { LoopState } from '@threat-command/client/audio/loops';
import { interceptionCues } from '@threat-command/client/audio/munitions';
import { MovementLoops, movementProfiles } from './audio/movement';
import { isProjectileKinds } from '@threat-command/client/render/overlayRules';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { BarCell } from '@threat-command/client/ui/controlBarModel';
import { outcomeFor } from '@threat-command/client/ui/endStats';
import { applyOverrides, boundKeysOf, cameraDirections, chordLabel, defaultKeymap, holdsCameraKey } from '@threat-command/client/input/keymap';
import { AlertLog } from '@threat-command/client/input/alerts';
import { trackAlerts } from './sim/alertTracker';
import { dispatchKey, modalUp } from './input/keys';
import type { KeyHost } from './input/keys';
import type { Action, Keymap } from '@threat-command/client/input/keymap';
import { armedKind } from '@threat-command/client/input/armed';
import { groundClickStep } from '@threat-command/client/input/groundClick';
import type { GroundClick } from '@threat-command/client/input/groundClick';
import { gammaOf } from '@threat-command/client/ui/optionsModel';
import { previewMarks } from '@threat-command/client/ui/previewMarks';
import type { PreviewMarks } from '@threat-command/client/ui/previewMarks';
import { loadColorOptions, loadKeyOverrides, loadSettings, pageGame, saveAdaptiveQuality, saveColorOptions, saveKeyOverrides, saveAlternateMouse, saveDetail, saveDoubleClickGuard, saveGamma, saveRes, saveRetaliation, saveScrollSpeed, saveWasdCamera } from './settings';
import { blackoutNote, brownoutTierNote, dockExhaustedNote, hackNote, radarPanelState } from '@threat-command/client/ui/hudModel';
import { addMark, addPing, livePings, minimapMarks, shroudAt } from '@threat-command/client/ui/minimapModel';
import type { Ping } from '@threat-command/client/ui/minimapModel';
import type { PlacementWhy } from '@threat-command/client/ui/placement';
import { BLOCKED_TEXT, blockedExplanation, dragAnchor, placementHints, ghostState, movePointer, nextQuery, onAnswer, pressAnchor, releaseAnchor, rotate, settle, startPlacement } from '@threat-command/client/ui/placement';
import type { PlacementState } from '@threat-command/client/ui/placement';
import { choiceFromParams, skirmishMapLists } from '@threat-command/client/ui/skirmishChoice';
import { RELATION_COLORS, playerPalette } from '@threat-command/client/ui/colorVision';
import type { ColorOptions } from '@threat-command/client/ui/colorVision';
import { defaultSetup, noRushTicksOf, problems, requestOf, setupFromParams } from '@threat-command/client/ui/skirmishSetup';
import type { AiLevel, SetupModel } from '@threat-command/client/ui/skirmishSetup';
import { CameraShaker, EA_CAMERA, rotateBy, pan, edgePan, zoomBy, limitCamera, openingCamera, REACH_2050, zoomLimits, scrollScale } from './input/camera';
import { TextureDetail } from './render/textureDetail';
import type { CameraState } from './input/camera';
import { defaultGroupOf, defaultKindsOf, inView, isOfKind, pickOne } from './input/defaultGroups';
import type { DefaultKind } from './input/defaultGroups';
import { applySelection, armyUnits, boxInspect, boxSelect, convexHull, isDrag, isGroundEffect, isWorker, ownUnits, pickClicked, pickObject, pickOfTwo, projectToScreen, sameTypeAnywhere, sameTypeOnScreen } from './input/selection';
import type { Pickable, Rect } from './input/selection';
import type { LoadedMap } from '@threat-command/client/data/mapSource';
import { AudioPlayer } from './audio/player';
import { setMusicVolumeSink, zhMusicPlayer } from './audio/music';
import { MusicController } from './music/controller';
import { MusicPanel } from './music/panel';
import { browserStorage } from './music/prefsStore';
import { sideOfFaction } from '@threat-command/client/audio/realCatalog';
import { audioCatalogFor, loadSkinAudioDoc, readSkinAudioFile, SKIN_AUDIO_DIR } from './audio/skinAudioPack';
import { configureSides, otherSide, sideFromParam, sideInfo, sideOfFaction as skirmishSideOf } from '@threat-command/client/ui/skirmishChoice';
import { RetryLedger } from './content/retryLedger';
import { mountArtWarning } from './ui/artWarning';
import { onOnline } from '@threat-command/client/content/online';
import { activeContentSet, hasActiveContentSet, mapIdOf } from '@threat-command/client/content/contentSet';
import { rulesSkirmishOf } from './sim/rulesSkirmish';
import { PromotionCards, pickCommand } from './ui/theme2050/promotionCards';
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { factionRowsOf, sideTable } from '@threat-command/client/content/sides';
import { localName } from '@threat-command/client/content/ids';
import { ensureContentSet, loadRosters, rosterByStem } from './content/games';
import type { AudioEventsV0, OverlayV1 } from '@threat-command/packs';
import { GameDataSource } from './data/gameData';
import type { ContentSource } from './data/contentSource';
import type { RulesFiles } from './data/gameData';
import { Overlays } from './debug/overlays';
import { describeScenario, findScenarioKey, scenarioIndex } from './debug/scenarioMode';
import { PlacementGhost } from './render/ghost';
import { PlacementHints3d } from './render/placementHints';
import { PlacementLabel } from './ui/placementLabel';
import { MapLayer } from './render/mapLayer';
import { readMapDecor } from '@threat-command/client/map/mapDecor';
import type { EditorSeam } from './editor/seam';
import { damageOfConditions } from '@threat-command/client/map/bridgeLayer';
import { conditionBit } from '@threat-command/packs/sim';
import type { MissionStart } from '@threat-command/packs/sim';
import { forcedConditionWords } from '@threat-command/client/map/stateForMap';
import { lookLink } from './render/lookLink';
import { footprintRadius } from './render/shadows';
import type { Pose } from './sim/snapshotStore';
import { ClickMarkers, RallyFlags } from './render/markers';
import { EffectStandIns } from './render/effects';
import { pulseRadii, pulseRingFor } from './render/pulseRules';
import { SILENCE_RIM } from '@threat-command/client/ui/silenceModel';
import { SuperweaponTells } from './render/tells';
import { PowerLayer } from './render/fx/powerLayer';
import { RabbleCrowd } from './render/crowd';
import { crowdTemplates, tellProfiles } from './render/tellRules';
import { fxLive, setFxDataSource } from './render/fx/fxData';
import { chooseRoster } from './roster';
import { PowerUi } from './ui/powerUi';
import { HackPicker, hackCategoryLabel } from './ui/hackPicker';
import { PLAN_LABELS, battlePlanOf, readoutOf } from '@threat-command/client/ui/powerModel';
import { QueuePaths } from './ui/queuePaths';
import type { QueuePath } from './ui/queuePaths';
import { ZoneRings } from './ui/zoneRings';
import { MeshOverlay, type ScreenPt } from './ui/meshOverlay';
import { MissionAreaLayer, groundProjector } from './render/missionAreas';
import { MarkPointerLayer, hudBoxes, markPointers, type PointerView } from './render/markPointers';
import type { ShownArea } from './ui/theme2050/campaign/areas';
import { circlePoints, meshLine, meshMinimapLayer, meshOutline, meshOverlayPlan, placingNote, type MeshMarks, type MeshOverlayPlan, type Pt } from '@threat-command/client/ui/meshModel';
import { heatGroupLine, heatReadout, type HeatState } from '@threat-command/client/ui/heatModel';
import { stealthCue, stealthLine, type StealthCue } from '@threat-command/client/ui/stealthModel';
import { LineCursor } from './ui/lineCursor';
import { LINE_MIN_LENGTH, lineAim, lineCheck, lineCommand, lineMarkPoints, lineMarksFrom, lineRefusal, lineRuleOf, reachArc, stripOutline } from '@threat-command/client/ui/lineTarget';
import type { LineMarks } from '@threat-command/client/ui/lineTarget';
import { pointGuardCircles, ringPoints, zoneOrder, zoneRadius, zonesOf, ZONE_MIN_DRAG_PX } from '@threat-command/client/input/guardZone';
import { NO_RUSH_OVER_TEXT, buildTimers, dominationChange, dominationLeft, noRushLeft, superweaponName } from '@threat-command/client/ui/timersModel';
import type { HoldSeen } from '@threat-command/client/ui/timersModel';
import { doctrineNotice, planBadgeAfter } from '@threat-command/client/ui/battlePlanModel';
import type { DoctrineNumbers, PlanBadge } from '@threat-command/client/ui/battlePlanModel';
import { promotionPointNotice, promotionToast } from '@threat-command/client/ui/promotionModel';
import { immediateCommand, confirmCommand, ringFor, startDropTargeting, startEnterTargeting, startFireTargeting, startTargeting, startTowTargeting, cursorModeOf } from '@threat-command/client/ui/targeting';
import { TOW_ACTION, fieldButtons, fieldRefusal, fitPlaceWords, towCursorText, towTags } from '@threat-command/client/ui/fieldOrders';
import { HIDDEN_TUNNEL_PANEL, HoleTimers, SALVAGE_FLASH, SHIELD_CURSOR, WRECK_CURSOR, showsWreckHint, busState, enterCursor, enterCursorKindOf, powerMeterVisible, recrewCursor, riderLine, rulesRecrew, riderToast, salvageText, tunnelEvacuateCommand, tunnelExitCommand, tunnelPanel } from '@threat-command/client/ui/glaModel';
import type { EnterCursor } from '@threat-command/client/ui/glaModel';
import { GlaUi } from './ui/glaUi';
import { TapUi } from './ui/tapUi';
import { tapCursorText, tapMarkers, tapNotice } from '@threat-command/client/ui/tapModel';
import { hiddenFireNotice } from '@threat-command/client/ui/hiddenFireModel';
import { factionLookOf } from './ui/theme2050/factions';
import { causeShown } from './ui/theme2050/scoreModel';
import { generalFromParam } from './ui/theme2050/modeView';
import { hoverFits } from '@threat-command/client/ui/targeting';
import type { Hover, TargetingState } from '@threat-command/client/ui/targeting';
import { GameScene } from './render/scene';
import { ShroudLayer } from './render/shroudLayer';
import { DomeLayer } from './render/domeLayer';
import { GraphicsRecovery, RenderGate, RESTORING_NOTE } from './render/graphicsRecovery';
import { AdaptiveQuality, QUALITY_NOTICE_MS, ladderFor, qualityDownNotice } from './render/adaptiveQuality';
import { browserLabel, LossEvidence } from './render/lossEvidence';
import { aimSun, applyAtmosphereLight, applyLight2050, lightPosDirection } from './render/light2050';
import { atmosphereFromLocation, cloudTameFor, sunElevationDeg, type Atmosphere } from '@threat-command/client/look/atmosphere';
import { AtmosSky } from '@threat-command/client/map/atmosSky';
import { envLookFromLocation, type EnvLook } from '@threat-command/client/look/envLook';
import { AnisoLayer } from './render/anisoLayer';
import { ANISO_LEVEL, planPost, postLookFromLocation, type PostRung } from '@threat-command/client/look/postLook';
import { waterStyleFor } from './render/water2050';
import { FrameCostMeter } from './render/frameCost';
import { purgeDuplicateTextures } from './render/textureLeaks';
import type { BaseTexture } from '@babylonjs/core';
import { auditGpu, estimateGpuMemory, gpuInfo, sizeBoundMb } from './render/gpuAudit';
import { glContextCount } from './render/glContexts';
import { GpuTimeline } from './render/gpuTimeline';
import { flight } from './flight';
import { restoreDynamicTextures } from '@threat-command/client/render/dynamicPixels';
import type { GraphicsReport } from '@threat-command/client/report/model';
import { SkinTemplate } from './render/skin';
import { UnitLayer } from './render/units';
import { DOCK_LOOK, GarrisonBadges, StructureBadges, structureGlyphOf, type BadgeEntry, type StructureBadgeEntry } from './render/garrisonBadge';
import { garrisonPips } from '@threat-command/client/ui/garrisonModel';
import { isStockedDock } from './ui/dockMark';
import { TurncoatNotice } from './ui/turncoatNotice';
import { claimLine, factoryGroupNotice, holderStanding, objectiveInfoLines, objectiveOwnerNotice, type ObjectiveFacts } from './ui/objectiveModel';
import { SimClient } from './sim/client';
import type { Roster, ScenarioWatch, SkirmishReady, SkirmishSetup, SkirmishSlotSetup, TemplateInfo } from './sim/protocol';
import type { ThemedArt } from './games/native2050';
import { SUPERWEAPON_LIMIT_2050, clockOf, freshPlan, needsArmy, nextOpening, openingMessage, openingNote, preludeDifficulty, preludeOf, stageOf, ticksOfMinutes } from './sim/inProgress';
import type { Opening, Wipe } from './sim/inProgress';
import type { WorkerLike } from './sim/client';
import { LOCAL_PLAYER } from './sim/protocol';
import { isFriendOf, relationOf } from './sim/relations';
import type { SimSetup, SpawnSpec, UiState } from './sim/protocol';
import { skirmishSpawns } from './sim/skirmish';
import { AiDebugPanel } from './ui/aiDebugPanel';
import { CameoImages } from './ui/cameoImages';
import { ControlBar, reasonText } from './ui/controlBar';
import type { SelectionFacts } from './ui/controlBar';
import { EndScreen } from './ui/endScreen';
import { Hud } from './ui/hud';
import { TuningPanel } from './ui/tuningPanel';
import { sameStack } from '@threat-command/client/tuning/presets';
import { modsTab, modsUrl } from './frontDoor/route';
import { skipsServerData, useServerData, zhDataChoice } from './frontDoor/dataSource';
import { firstIssues, isModded, isOverlayRefusal, listenForMods, modsInGameOf, modsOff, newModStore, modsSavedNotice, readMods, showRefuseDialog, statusOf } from './modsRuntime';
import type { ModsRead } from './modsRuntime';
import { modsLabel } from './modsStatus';
import { Minimap } from './ui/minimap';
import { SetupScreen } from './ui/setupScreen';
import { StartScreen } from './ui/startScreen';
import { prefetchArtFor } from './games/altSkins';
import { preloadPlan, scenarioArtTemplates } from './content/preload';
import { artDemand } from './content/artDemand';
import { PRIORITY } from '@threat-command/client/content/download';
import type { Priority } from '@threat-command/client/content/download';
import { coreFeed, mbText } from './content/coreDownload';
import type { CommandRow, CommandSetRow, FactionRow, ObjectRow } from './content/preload';
import { nativeSlots } from './games/nativeSlots';
import type { AltSkins } from './games/altSkins';
import { LookHost } from './look/host';
import { LOOK_FACTORIES } from './look/registry';
import { UiHost } from './ui/host';
import { reportSources } from './report/facts';
import { autoReport } from './report/reporter';
import type { ReportFacts } from './report/facts';
import type { UiActions, UiBridge, UiFrameState } from './ui/host';
import { qaLookHooks, runBench } from './debug/qaLook';
import type { BenchResult } from './debug/qaLook';
import { lodFor, parseLookParams, parseResParam } from '@threat-command/client/look/params';
import type { LookParams } from '@threat-command/client/look/params';
import type { LookCamera, LookLod, LookMapInfo, LookSnapshot } from '@threat-command/client/look/contracts';
import type { RestorePlan } from './sim/protocol';
import type { SaveStart, SaveView } from './save/types';
import { SaveService, isQuickloadKey } from './save/saveService';
import { QUALITY_DEVICE_MAX_AGE_MS, deviceCarry, deviceStore, recallQuality, recordReload, reloadAllowed, rememberQuality, sessionStore } from './save/contextResume';
import type { ResumeStore } from './save/contextResume';
import type { MapV4 } from '@threat-command/packs';
import simVersion from 'virtual:gen-sim-version';
import { ReplayService } from './replay/service';
import type { ReplayRecord } from './replay/record';
import type { ReplayView } from './replay/port';

// The save and replay services open storage on demand, not while constructing the App.
const openMapStore = () => import('./editor/store').then((m) => m.openMapStore());

const LOCAL = LOCAL_PLAYER;
/** The message a default group leaves when none of its kind is in view: the next number that selects something takes it down. */
const NOT_IN_VIEW = 'default-group';
/** How often the snapshot is swept for structure hums that no event announces (`sweepLoops`). */
/** The first tip's ring round a supply dock, world units. */
const DOCK_RING_RADIUS = 130;
const LOOP_SWEEP_MS = 250;
const bitOf = (c: Uint32Array, i: number): boolean => (((c[i >> 5] ?? 0) >>> (i & 31)) & 1) === 1;
/** The War Factory's door condition (raised as each group leaves; docs/components/objective.md "Door"). */
const DOOR_OPENING_BIT = conditionBit('door1Opening');
/** How far over a building's rules height its owner badge floats (world units), clear of the roof and its health bar. */
const GARRISON_BADGE_LIFT = 22;
/** How far over a map structure's top its badge floats (world units): clear of the roof and the health bar. */
const STRUCTURE_BADGE_LIFT = 18;

/** Fixture template to the unit whose art stands in for it when game data is open (the fixture has no art of its own). */
const SKIN_ALIAS: Readonly<Record<string, string>> = {
  'fx.Crusader': 'zh.AmericaTankCrusader', 'fx.Overlord': 'zh.ChinaTankOverlord', 'fx.Comanche': 'zh.AmericaVehicleComanche',
};

const scenarioModules = import.meta.glob('../../../packages/sim/scenarios/**/*.json', { query: '?raw', import: 'default' }) as Record<string, () => Promise<unknown>>;

function skirmish(crusader: string, overlord: string, comanche: string): SpawnSpec[] {
  const out: SpawnSpec[] = [];
  for (let i = 0; i < 5; i++) out.push({ template: crusader, owner: 1, x: 250, y: 340 + i * 70, yawDeg: 0 });
  for (let i = 0; i < 3; i++) out.push({ template: overlord, owner: 2, x: 950, y: 380 + i * 110, yawDeg: 180 });
  out.push({ template: comanche, owner: 1, x: 200, y: 200, yawDeg: 0 });
  return out;
}

/**
 * Which roster a match plays (decisions M6-D4, M6b-D5 and G-D7), named by the game's manifest: its own roster by default, and `?roster=<alias>` for the manifest's aliases (Zero Hour: `core`,
 * `m6b`). A skirmish on real data builds and researches only what is listed; the client reads the answer from the sim, it holds no rule of its own. A game with no roster plays unfiltered.
 */
function matchRoster(): Roster | undefined {
  const c = activeContentSet();
  const alias = (name: string): Roster | undefined => rosterByStem(c.rosterAliases[name]);
  return chooseRoster(typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('roster'), alias('core'), alias('m6b'), rosterByStem(c.roster));
}

/** How long after the first loss of a page it reports itself: long enough to show how the recovery went. */
const LOSS_REPORT_DELAY_MS = 20000;

/** A catalogue hit's file under this root is read from the bundled 2050 pack, not from the install. */
const SKIN_FILE = 'pack:';

const FALLBACK_COLOR = '#888888';
/** `?bench=look`: the tick the fixed replay (two Hard AIs on Tournament Desert) is fast-forwarded to before the measured stretch (plan 7: about five minutes of game). */
const BENCH_TICK = 9000;
/** EA's default RTS view (GameData.ini CameraPitch 37.5, CameraHeight 232, View.cpp:77 field of view 50), as the viewer's `game` preset. */
const GAME_PITCH_DEG = 37.5;
const GAME_ZOOM = 232 / Math.sin((GAME_PITCH_DEG * Math.PI) / 180);
const GAME_HFOV_DEG = 50;

/** The toast tag of the "Placing ..." hint: placement ending (a building placed, Escape, another mode) takes it down. */
const PLACING_HINT = 'placing';
/** The tag of the message a refused placement click says at the top (hovering only labels the pointer): it is about the ghost, so it comes down with it. */
const PLACING_REFUSED = 'placing-refused';

/** WP-4F: what the 2050 skirmish setup (ui/theme2050) hands `beginRulesSkirmishOn`: every slot (the human first), the start money, the build queue size, the seed, and a listener for the load's steps. */
export interface RulesSkirmishSetup {
  slots: SkirmishSlotSetup[];
  startingCash: number;
  queueLimit?: number;
  /** No rush, in minutes: AI players start no attack that long (`SimConfig.noRushTicks`). */
  noRush?: number;
  /** The setup's "Superweapons" (`SimConfig.superweaponRestriction`, 0 is no limit); absent is `SUPERWEAPON_LIMIT_2050`, as every 2050 start was before the setting. */
  superweaponRestriction?: number;
  /** The setup's Superweapons "None" (`SimConfig.noSuperweapons`); absent is off. */
  noSuperweapons?: boolean;
  /** The setup's win condition (ways to win, `SkirmishSetup.victoryMode`); absent is the last alliance standing. */
  victoryMode?: VictoryMode;
  /** Campaign: the mission this game plays (`SkirmishSetup.mission`); the slots are its slot players, the sim adds its script players. Absent: a plain skirmish. */
  mission?: MissionStart;
  seed?: number;
  /** "Start in progress": the opening the sim plays before the person takes over (`SkirmishSetup.prelude`); its seed is the game's. A load passes the save's. */
  prelude?: Opening;
  /** The replay port has taken ownership of this launch. */
  replay?: true;
  progress?(step: string): void;
}

/** WP-4F: a camera for a screen with no game (the 2050 main menu's slow pan over a map); the App's own scroll and limits are off while it is set. */
export type CameraPose = { x: number; y: number; zoom: number; yaw: number; pitchDeg?: number };

export class App {
  readonly gs: GameScene;
  readonly client: SimClient;
  readonly replays: ReplayService;
  private replayView: ReplayView = LOCAL;
  private replayLookMap: LookMapInfo | null = null;
  get replayActive(): boolean { return this.replays.recording !== null; }
  private get sceneViewer(): number { return this.replayActive ? this.replayView ?? 0 : LOCAL; }
  readonly hud: Hud;
  readonly controlBar: ControlBar;
  readonly setup: SetupScreen;
  readonly startScreen: StartScreen;
  readonly endScreen: EndScreen;
  readonly minimap: Minimap;
  readonly aiPanel: AiDebugPanel;
  /** Milestone 7: the tuning panel (`T`). */
  readonly tuning: TuningPanel;
  /** Look milestone (phase 0 seams, frozen after it): the QA parameters, the host the packages' subsystems run in, the UI host, and the harness hooks. */
  readonly look: LookParams;
  readonly lookHost: LookHost;
  readonly uiHost: UiHost;
  readonly qa: ReturnType<typeof qaLookHooks>;
  /** `?bench=look`: the measurement, once the fixed replay has run. */
  benchResult: Promise<BenchResult> | null = null;
  private shaker = new CameraShaker();
  private lastFacts: SelectionFacts | null = null;
  /** Queue limit of each selected producer (`QueueView.maxEntries`), for the "queue is full" message. */
  private queueMax: Map<number, number> = new Map();
  readonly audio = new AudioPlayer();
  /** The in-match music player (music/panel.ts): a button at the top right with the match playlist. Both games; nothing on the menus. */
  private musicPanel: MusicPanel | null = null;
  /** The 2050 game's promotion pick (generals P1): made by `setThemedArt`, which only the 2050 shell calls; null in the Zero Hour game. */
  private promoCards: PromotionCards | null = null;
  readonly groups = new ControlGroups();
  readonly data = new GameDataSource();
  private readonly overlays: Overlays;
  private shroud: ShroudLayer | null = null;
  /** 2050 Canopy: the hard-light domes (render/domeLayer.ts), made at the first frame. */
  domeLayer: DomeLayer | null = null;
  private aniso: AnisoLayer | null = null;
  /** The adaptive quality ladder's MSAA samples, for a shroud layer made after the governor set them. */
  private qualitySamples = 1;
  /** What the quality rung keeps of the 2050 post stack (`?postlook=proof`, look/postLook.ts). */
  private qualityPost: PostRung = { bloom: true, grain: true, ao: true, contact: true };
  /** Survives WebGL context loss, and the gate that stops frames while the page is hidden or the 3D view is being recovered. */
  readonly recovery: GraphicsRecovery;
  readonly gate: RenderGate;
  /** Gives frame time back when frames run slow: render scale, then shadows, then particles (render/adaptiveQuality.ts). */
  readonly quality: AdaptiveQuality;
  /** The running cost of a frame (CPU, draw calls, the GPU timer where there is one), for the issue report. */
  private readonly frameCost: FrameCostMeter;
  private readonly timeline: GpuTimeline;
  /** The detail preset the player chose; what the look host runs is this with the quality governor's cuts applied (`effectiveLod`). */
  private baseLod: LookLod;
  private qualityShadows = true;
  private qualityParticles = 1;
  private readonly restoreNote: HTMLElement;
  /** Set once the page has decided to save the game and reload because the WebGL context keeps being lost (`reloadToRecover`). */
  private reloadingForGraphics = false;
  private units: UnitLayer | null = null;
  private readonly mapLayer: MapLayer;
  private readonly rally: RallyFlags;
  private readonly clickMarks: ClickMarkers;
  private readonly effects: EffectStandIns;
  private readonly powerUi: PowerUi;
  /** Null Directive pilot P4: the list the hack button opens (an enemy and what to hack there). */
  private readonly hackPicker: HackPicker;
  /** The hack button the picker was opened from, for the command a pick sends. */
  private hackFrom: { power: string; shortcut: boolean; sources: readonly number[] } | null = null;
  /** GLA milestone (WP-D): the tunnel panel, the labels over holes and the enter-type cursor badge, and the hole timers fed by the sim's events. */
  private readonly glaUi: GlaUi;
  /** 2050 Taps (FI-5d): the tags over tapped structures. */
  private readonly tapUi: TapUi;
  /** The tick of the last "a hidden enemy is attacking" line. */
  private hiddenFireTick: number | null = null;
  /** Fray's wrecks in tow (FI-5f UI): a tag over each, in the faction light, or red where it has no room to be set down. */
  private readonly towUi: TapUi;
  private readonly holeTimers = new HoleTimers();
  /** The local player was browned out at the last `powerChanged` (the toast is said on the edge, not at every building that finishes while the grid is short). */
  private brownedOut = false;
  private readonly lossEvidence = new LossEvidence(() => performance.now(), browserLabel());
  private lossReported = false;
  /** The flight recorder (flight/): null where it is not installed. */
  private readonly fl = flight();
  private lastRungName = '';
  /** The players the cue path knows to be browned out: the 2050 game announces low power once when a brown-out begins, not at every power report during it (`cuesFor`). */
  private readonly brownOuts = new Set<number>();
  /** The 2050 game's structure hums (`@threat-command/client/audio/loops`): who is humming, fed by the sim's events and by a sweep of the snapshot every `LOOP_SWEEP_MS`. Null in the Zero Hour game. */
  private loopTracker: LoopTracker | null = null;
  private loopSweepAt = 0;
  private movementLoops: MovementLoops | null = null;
  /** Milestone 6b: the power being aimed (its ring follows the cursor), the sim's last verdict for the hover, and the HUD's plan badge. */
  private targeting: TargetingState | null = null;
  private targetVerdict: { id: number; verdict: string | null } | null = null;
  private targetAsked = { id: 0, key: '' };
  private planBadge: PlanBadge | null = null;
  /** The purchase points last seen (null before the first look), for the "Promotion available" notice. */
  private lastPromoPoints: number | null = null;
  /** The doctrine numbers of a themed game (from its ruleset), and the doctrine names by plan, for the tooltips' twin: the notice when one is chosen. */
  private doctrines: DoctrineNumbers | null = null;
  private lastRank = 1;
  private targetCommand = '';

  /** The stock map now shown, for QA hooks and the HUD. */
  mapInfo: { id: string; heightAt(x: number, y: number): number; start1: { x: number; y: number }; start2: { x: number; y: number } } | null = null;
  readonly selected = new Set<number>();
  private cam: CameraState = { x: 600, y: 480, zoom: 700, yaw: 0 };
  /** MK-10: while the map editor is up its hook runs in place of the game's frame and keys (`editorSeam`). */
  private editorHook: ((dt: number) => void) | null = null;
  /** The zoom range of EA's camera height limits (`input/camera.ts`). */
  /** The zoom range of the game being played: Zero Hour's camera heights, or the content set's own (2050 lets the camera rise higher). */
  private get zoomRange(): ReturnType<typeof zoomLimits> {
    const c = hasActiveContentSet() ? activeContentSet().camera : null;
    return zoomLimits(c?.minHeight ?? EA_CAMERA.minHeight, c?.maxHeight ?? EA_CAMERA.maxHeight);
  }
  private bounds = { minX: 0, minY: 0, maxX: 1600, maxY: 1000 };
  private readonly keys = new Set<string>();
  private pointer = { x: 0, y: 0, inside: false };
  private dragStart: { x: number; y: number } | null = null;
  private rotating: { x: number; yaw: number } | null = null;
  private armedAttackMove = false;
  /** Browser-kept settings: "WASD camera" (on by default). */
  private settings = loadSettings();
  /** The colours drawn (K7): the player palette and relation colours, this game's (Zero Hour never sets them, so it keeps the standard colours). */
  private colorOptions: ColorOptions = loadColorOptions(pageGame());
  /** Which key does what: the game's table (the WASD option's variant) with the player's overrides (`gen.settings.keys.<game>`) on top. */
  /** The keys in force (the 2050 shell reads it: F1 for the Field Manual and the manual's key labels). */
  keymap = this.buildKeymap();
  /** The dev build adds the 2050 debug views (`KeyTable.dev`); a shipped build leaves F1 to the Field Manual. */
  private buildKeymap(): Keymap { const game = pageGame(); return applyOverrides(defaultKeymap(game, this.settings.wasdCamera, import.meta.env.DEV), loadKeyOverrides(game)).keymap; }
  /** The keys the keymap answers: a command button's automatic hotkey never takes one of them (`ui/cardKeys.ts`). */
  boundKeys(): ReadonlySet<string> { return boundKeysOf(this.keymap); }
  /** EA's pending guard command (`GUI_COMMAND_GUARD` and its two variants): the next click on the ground is where the selection guards. */
  private armedGuard: GuardMode | null = null;
  /** The 2050 Guard Area: armed (the next press on the ground starts the circle) and being dragged (the press point, on the ground and on the screen). */
  private armedZone = false;
  /** 2050 K5: a patrol waiting for its points (the clicks so far); null when none is armed. */
  private armedPatrol: { x: number; y: number }[] | null = null;
  private zoneDrag: { center: { x: number; y: number }; sx: number; sy: number } | null = null;
  private zoneRings!: ZoneRings;
  private missionAreas!: MissionAreaLayer;
  private markPointers!: MarkPointerLayer;
  /** 2050 Argent: the Mesh's cover on the ground (ui/meshOverlay.ts), and the words by the pointer when a node being placed would join nothing. */
  private meshOverlay!: MeshOverlay;
  private meshNote: string | null = null;
  /** This frame's Mesh overlay plan (null: nothing drawn on the ground), for the minimap's Mesh strength. */
  private meshPlan: MeshOverlayPlan | null = null;
  /** The armed units the latest tick says are inside the Mesh (`MeshMarks.inside`), for the mark on their health bar; rebuilt when a new tick's marks arrive. */
  private meshInside: { of: MeshMarks | null; ids: ReadonlySet<number> } = { of: null, ids: new Set() };
  /**
   * FI-6a-10: a line power being aimed: the pressed start (ground point) and the last ground point the pointer was over (kept while the pointer is off the ground, above the horizon),
   * set by the press and cleared by the release, Escape or a right-click. The drawing is `lineCursor` (ui/lineCursor.ts).
   */
  private lineDrag: { a: { x: number; y: number }; last: { x: number; y: number } | null } | null = null;
  private lineCursor!: LineCursor;
  /** What each line power marks on its line (`lineMarksFrom`), read once per ruleset. */
  private lineMarks: { rules: RulesFiles; marks: Map<string, LineMarks> } | null = null;
  private queuePaths!: QueuePaths;
  private lastClick = { t: 0, id: -1 };
  /** 2050 K3: the camera views in bookmarks 1-4 (Ctrl+F6..F9 saves one, F6..F9 goes back; saved with the game), the alerts of the viewer's objects (read from every tick the client ingests, `sim/alertTracker.ts`), and the idle unit each idle key selected last. */
  private bookmarks: (CameraPose | null)[] = [null, null, null, null];
  private alerts = new AlertLog();
  private readonly idleCursor: Record<'worker' | 'army', number> = { worker: -1, army: -1 };
  /** The modifier keys as the last key or pointer event saw them: Ctrl is force-attack, Alt force-move, Shift prefer-selection (`@threat-command/client/input/mouse`). */
  private mods: ClickKeys = { ctrl: false, alt: false, shift: false };
  /** "Double Click Guard": the last click on empty ground (`input/groundClick.ts`). */
  private lastGround: GroundClick | null = null;
  private debug = { paths: false, ranges: false, grid: false };
  private frames = 0;
  private frameNo = 0;
  private fps = 0;
  private fpsAt = performance.now();
  private readonly scenarios = scenarioIndex(scenarioModules);
  private readonly diagnostics: string[] = [];

  // Milestone 5: base building
  /** True while a base-building skirmish is running: the control bar, readouts and context orders are live. */
  skirmishLive = false;
  private book: CameoBook | null = null;
  private names = new Map<string, string>();
  private mapPlayers = new Map<string, number>();
  private mapSize = { width: 0, height: 0 };
  private lastSelectionKey = '';
  /**
   * An object that is not the player's (an enemy, an ally, a neutral) that a left click picked to be looked at (EA selects a lone enemy, SelectionXlat.cpp:703): the panel shows its name and
   * health, with no command buttons. It is not in `selected`, so no order, hotkey or group ever names it. Gone when the player selects anything, clicks the ground, or it leaves sight.
   */
  private inspected: number | null = null;
  /** The structure being placed, or null. Read by QA hooks. */
  placement: PlacementState | null = null;
  private ghost: PlacementGhost | null = null;
  /** The red outlines and exit lanes that explain a red ghost, and the label by the pointer that says it in words. */
  private placementHints3d: PlacementHints3d | null = null;
  private readonly reasonLabel = new PlacementLabel();
  private rallyArmed = false;
  private readonly skinTemplates = new Map<string, SkinTemplate>();
  private readonly skinRequested = new Set<string>();
  /** The art requests still on their way, so a second asker (a load screen holding for them) can wait too. */
  private readonly skinLoading = new Map<string, Promise<SkinTemplate | null>>();
  /** A unit's art that failed to load is asked for again after a pause (`requestSkin`), then every minute for as long as the match is up; `skinEpoch` drops the late answers and timers of the match before. */
  private readonly skinRetries = new RetryLedger([2000, 6000, 15000, 40000, 60000, 60000], { repeatMs: 60_000 });
  private skinEpoch = 0;
  /** True from a match setting up to leaving it: only then does a failed unit art load keep asking (a timer scheduled as the game is left must not). */
  private skinsLive = false;

  // Milestone 6
  private lastSetup: SetupModel | null = null;
  private skirmishPlayers: NonNullable<SkirmishReady['players']> = [];
  /** The game's no-rush window in ticks (`World.noRushTicks`), or null; `noRushSeen` is set once the HUD has seen it running, so only a window that ends in view is announced. */
  private noRushTicks: number | null = null;
  private noRushSeen = false;
  /** Ways to win: the domination hold as the HUD last saw it (`dominationChange`), so a hold that starts or breaks in view is said once. */
  private holdSeen: HoldSeen = undefined;
  /** Ways to win: the person's own defeat, when it was reported before the game ended (its cause words the score screen: `causeShown`). */
  private ownDefeat: { cause: VictoryCause | undefined } | null = null;
  /** "Start in progress": the opening the next `beginGame` plays (set by `beginRulesSkirmishOn`, taken by `beginGame`). */
  private opening: Opening | null = null;
  private pings: Ping[] = [];
  /** The person's units made in the last moments (objectives O11: the War Factory's notice counts its group from these) and each factory's door as last seen. */
  private madeLately: { id: number; template: string; tick: number }[] = [];
  private readonly factoryDoors = new Map<number, boolean>();
  /** 2050: the owner badges over occupied buildings (objectives O11); null in Zero Hour, which keeps its pip row. */
  private garrisonBadges: GarrisonBadges | null = null;
  /** 2050: the badge over each map structure (glyph, holder ring, claim arc); null in Zero Hour. */
  private structureBadges: StructureBadges | null = null;
  private hoverId: number | null = null;
  private fogLevel = 127;
  private fogOn = true;
  private endShown = false;
  private overShown = false;
  private aiDebugOn = false;
  /** `?instancing=1`: shared materials and hardware instances for the unit models (Milestone 6 plan 7.4 item 8). */
  private instancing = false;
  private cameraCorners: { x: number; y: number }[] = [];
  /** The mods this game plays (docs/plans/mod-app.md 3.6): the store the mod app writes, the last read of it, and the stack in the running game. A mod edit never changes a running game (solar.io, 2026-11-15). */
  private readonly modStore = newModStore();
  private modsRead: ModsRead | null = null;
  private modInForce: readonly OverlayV1[] = [];
  /** A mod changes this game, or did at some point in it (the start stack, or a live tuning change): a challenge keeps no medal for it. */
  modded = false;
  private readonly modListeners = new Set<() => void>();
  /** M7 WP-B: the last game's setup, so the tuning panel can restart it (same setup and seed) with a stack applied before the compile. */
  private lastGame: { setup: SimSetup; focus?: { x: number; y: number } } | null = null;
  /**
   * Save and load (apps/game/src/save, docs/plans/save-load.md): a start path sets `pendingStart` (how to start this game again) before its `beginGame`, which makes it `gameStart`;
   * null for a game that cannot be saved. A load sets `pendingRestore` for the next `beginGame`, which then waits for the worker's replay and throws when the save is refused.
   */
  pendingStart: SaveStart | null = null;
  gameStart: SaveStart | null = null;
  pendingRestore: RestorePlan | null = null;
  /** Save and load: the library, autosave, quicksave and loads (apps/game/src/save/saveService.ts). */
  readonly saves: SaveService;
  /** QA: the last cues made, and the end screen's last outcome. */
  readonly cueLog: string[] = [];
  lastOutcome: 'victory' | 'defeat' | null = null;

  /** The game this page plays (content/games/<id>.json): pack names, id namespace, roster, default map, sides and UI kind come from it. */
  readonly content: ContentSet;

  /** Art from outside the Zero Hour data (the 2050 preview's Sabre): templates it names take it, every other template keeps its stand-in. Set before the game starts. */
  altSkins: AltSkins | null = null;
  private get skinsOpen(): boolean { return this.data.isOpen || this.altSkins !== null; }
  /**
   * The 2050 game is being played (its art pack is open), so its map structures are in play (objectives O11): the owner badges over occupied buildings and structures, the
   * structure lines, notices and minimap diamonds, the capture rung and cursor for armed capturers, and town buildings picked at their pose. The one switch for all of them;
   * Zero Hour (null `altSkins`) keeps what main gives: the pip row, EA's click ladder and enter cursor, and no objective facts read at all.
   */
  private get objectives2050(): boolean { return this.altSkins !== null; }
  /** A template's map-structure facts (objectives O11), read only in the 2050 game: Zero Hour gets undefined whatever the catalog carries. */
  private objectiveOf(template: string): ObjectiveFacts | undefined { return this.objectives2050 ? this.client.catalog.get(template)?.objective : undefined; }
  /** The 2050 environment look proof (`?envlook=proof`, docs/plans/environment-look.md P0): null for the Zero Hour game, always, and for a 2050 page without the flag every slice reads off. */
  private env2050(): EnvLook | null { return this.altSkins !== null ? envLookFromLocation() : null; }
  /** The 2050 atmosphere (`?atmos=`): null for Zero Hour and for the menu's backdrop, which keep the picture they always had. */
  private atmos2050(): Atmosphere | null { return this.mapLayer.currentAtmosphere; }
  private backdropLoading = false;
  private atmosSky: AtmosSky | null = null;

  /** Puts the atmosphere on the game just begun (after `applyLight2050`, whose sun elevation it sets), or takes it off: the fog in the shroud pass, the sky dome, the sun and sky light. */
  private applyAtmosphere(on: boolean): void {
    const atmos = on ? this.atmos2050() : null;
    this.shroud?.setFog(atmos?.fog ?? null);
    if (atmos !== null) this.atmosSky ??= new AtmosSky(this.gs.scene);
    this.atmosSky?.apply(atmos);
    applyAtmosphereLight(this.gs.scene, atmos);
    if (atmos !== null && this.env2050()?.has('clouds') === true) this.lookHost.world.values.cloudTame = cloudTameFor(atmos.cloudShadow);
  }
  private startLight2050(): void {
    applyLight2050(this.gs.scene, sunElevationDeg(this.atmos2050(), this.env2050()?.has('shadows') === true));
    this.applyAtmosphere(true);
  }

  /** `probeDev: false` (the 2050 preview) makes no request for Zero Hour data at all, not even the "is dev data here" probe. */
  constructor(private readonly root: HTMLElement, opts: { probeDev?: boolean } = {}) {
    this.content = ensureContentSet(new URLSearchParams(typeof location === 'undefined' ? '' : location.search));
    // WP-A: the FX subsystems read their skin documents and textures through the game data (a look factory gets no data; see render/fx/fxData.ts)
    setFxDataSource(this.data);
    const canvas = document.createElement('canvas');
    canvas.id = 'scene';
    root.append(canvas);
    this.gs = new GameScene(canvas);
    this.audio.attachDom();
    this.audio.visibility = (x, y) => shroudAt(this.client.store.shroud, x, y); // shrouded sounds are not played over ground the viewer cannot see
    this.look = parseLookParams(new URLSearchParams(typeof location === 'undefined' ? '' : location.search), this.content.ui.kind);
    // the options menu's resolution is remembered; `?res=` (QA) wins over it
    const savedRes = this.look.res ?? parseResParam(this.settings.res === '' ? null : this.settings.res);
    if (savedRes !== null) this.gs.setRenderSize(savedRes.width, savedRes.height);
    this.applyGamma();
    this.baseLod = lodFor(this.look.lod ?? this.settings.detail, null);
    this.lookHost = new LookHost({
      scene: this.gs.scene, engine: this.gs.engine, toggles: this.look.toggles, lod: this.baseLod, audio: this.audio,
      camera: { shake: (kind, at) => this.shaker.shake(kind, this.cam, at) },
      diag: (line) => this.diagLate(line), boneSource: () => this.units?.boneLocator ?? null, colorOf: (o) => this.colorOf(o), factories: LOOK_FACTORIES,
    });
    this.overlays = new Overlays(this.gs.scene);
    // `?propart=off` draws the map props as stand-ins even when the release has their art (the before/after of a look or cost comparison)
    const propArtOff = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('propart') === 'off';
    this.mapLayer = new MapLayer(this.gs.scene, this.lookHost.world, () => (propArtOff ? null : this.altSkins?.props ?? null), () => this.env2050(),
      (mapId, season) => this.altSkins !== null && !this.backdropLoading ? atmosphereFromLocation(mapId, season) : null);
    this.mapLayer.seasons = () => this.altSkins !== null && !this.backdropLoading;
    // `?propshadow=off`: the trees, buildings and bridges cast no sun shadow (what the shadow pass costs with them)
    this.mapLayer.propShadows = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('propshadow') !== 'off';
    // the 2050 game's lakes and rivers get its own water look (the 2050 release's skins are what make the game the 2050 one, as for the unit looks below); Zero Hour keeps EA's
    this.mapLayer.waterStyle = () => waterStyleFor(this.altSkins !== null ? '2050' : 'zh', new URLSearchParams(typeof location === 'undefined' ? '' : location.search));
    this.rally = new RallyFlags(this.gs.scene, () => this.heightFn());
    this.clickMarks = new ClickMarkers(this.gs.scene, () => this.heightFn());
    this.effects = new EffectStandIns(this.gs.scene, () => this.heightFn());
    const worker = new Worker(new URL('./sim/simWorker.ts', import.meta.url), { type: 'module' });
    this.client = new SimClient(worker as unknown as WorkerLike);
    trackAlerts(this.client, () => this.alerts, LOCAL);
    this.client.onError = (m) => { this.diag(`sim: ${m}`); this.hud.setPaused(true); };
    this.client.onUi = (ui) => this.onUi(ui);
    this.client.onPlacement = (id, code, why) => this.onPlacementAnswer(id, code, why);
    this.client.onGameOver = (m) => this.onGameOver(m);
    this.replays = new ReplayService({
      store: openMapStore, simVersion, send: (control) => this.client.replayControl(control),
      stopMatch: () => this.stopReplayScene(), warn: (text) => this.hud.say(text, 8000),
      currentMatch: () => (typeof this.gameStart?.replayMatchId === 'string' ? this.gameStart.replayMatchId : null),
    });
    this.client.onReplayFinish = (finish) => { if (this.gameStart !== null) this.replays.capture(this.gameStart, finish); };
    this.client.onReplayStatus = (state) => {
      this.replayView = state.viewer;
      this.shroud?.setEnabled(state.viewer !== null);
      this.replays.status(state);
    };
    this.client.onReplayReset = () => this.resetReplayPresentation();
    this.saves = new SaveService(this, openMapStore, typeof __GEN_BUILD__ === 'undefined' ? null : __GEN_BUILD__.id);
    this.saves.register('setup.skirmish', (s) => this.beginSkirmish(s.start.model as SetupModel, (s.start.autopilot as string | null) ?? null, s.start.request as ReturnType<typeof requestOf>, (s.start.prelude as Opening | undefined) ?? null));
    this.saves.register('fixture.skirmish', (s) => this.beginFixtureSkirmish(new URLSearchParams(String(s.start.params ?? ''))));
    if (typeof window !== 'undefined') {
      this.saves.start(window);
      window.addEventListener('keydown', (e) => {
        if (this.replayActive && (e.key === 'F5' || isQuickloadKey(e))) { e.preventDefault(); e.stopImmediatePropagation(); }
      }, true);
    }
    this.hud = new Hud(root, {
      onPause: (p) => (p ? this.client.pause() : this.client.resume()),
      onStep: () => this.client.stepOnce(),
      onSpeed: (s) => this.client.setSpeed(s),
      onSaves: () => { const port = this.uiHost?.bridge.saves; if (port !== undefined) void import('./save/plainDialog').then((m) => m.openPlainSaves(port, this.saves.canSave() ? 'save' : 'load')); },
      onDebug: (c) => { this.debug = c; this.client.setDebug(c); if (!c.grid) this.overlays.showGrid(null, false); },
      onRunScenario: (id) => void this.runScenario(id),
      onLoadMap: (id) => void this.beginArmies(id).catch((e) => this.diag(`map ${id}: ${e instanceof Error ? e.message : String(e)}`)),
      onOpenDev: () => void this.openData('dev').catch((e) => this.diag(String(e))),
      onOpenFolder: () => void this.openData('picker').catch((e) => this.diag(String(e))),
      onTuning: () => { if (!this.replayActive) this.tuning.toggle(); },
      onWasdCamera: (on) => this.setWasdCamera(on),
      onAlternateMouse: (on) => this.setAlternateMouse(on),
    });
    this.hud.setWasdCamera(this.settings.wasdCamera);
    this.hud.setAlternateMouse(this.settings.alternateMouse);
    installCursors();
    mountArtWarning(root);
    this.controlBar = new ControlBar(this.hud.root, { onButton: (c) => this.onButton(c), onCancelQueue: (p, e) => this.client.command({ type: 'cancel', player: LOCAL, objects: [p], entry: e }), onRefused: (c) => this.refuseButton(c) });
    this.controlBar.root.hidden = true;
    this.powerUi = new PowerUi(this.hud.root, {
      onShortcut: (c) => {
        if (c.plan !== null) this.chooseDoctrine(c.plan, c.label.text, this.client.ui?.panel.battlePlan?.sources ?? []);
        else if (c.click.kind === 'power') this.firePower(c.click, c.command, []);
      },
      onScience: (c) => this.client.command({ type: 'purchaseScience', player: LOCAL, science: c.science }),
    });
    this.hackPicker = new HackPicker(this.hud.root, {
      onPick: (targetPlayer, category) => {
        const from = this.hackFrom;
        if (from === null) return;
        this.client.command(from.shortcut
          ? { type: 'specialPowerShortcut', player: LOCAL, power: from.power, targetPlayer, category }
          : { type: 'specialPower', player: LOCAL, objects: [...from.sources], power: from.power, targetPlayer, category });
      },
    });
    // made first, so a mission's shown areas sit under the Mesh and the Guard Area rings
    this.missionAreas = new MissionAreaLayer(this.hud.root);
    this.markPointers = new MarkPointerLayer(this.hud.root);
    this.zoneRings = new ZoneRings(this.hud.root);
    this.meshOverlay = new MeshOverlay(this.hud.root);
    this.lineCursor = new LineCursor(this.hud.root);
    this.queuePaths = new QueuePaths(this.hud.root);
    this.glaUi = new GlaUi(this.hud.root, {
      onExit: (passenger) => { const t = [...this.selected][0]; if (t !== undefined) this.client.command(tunnelExitCommand(LOCAL, t, passenger)); },
      onEvacuate: () => this.client.command(tunnelEvacuateCommand(LOCAL, [...this.selected])),
    });
    this.tapUi = new TapUi(this.hud.root);
    this.towUi = new TapUi(this.hud.root, 'tow-marks');
    this.client.onPowerTarget = (id, verdict) => { this.targetVerdict = { id, verdict }; };
    this.minimap = new Minimap(this.controlBar.radarCanvasEl, {
      onLook: (x, y) => { this.cam = { ...this.cam, x, y }; },
      onOrder: (x, y) => this.issue({ kind: 'smart', ground: { x, y }, target: null }),
      onAim: (x, y, shift) => this.minimapAim(x, y, shift),
      looksWhenDark: () => this.content.id === '2050',
    });
    this.aiPanel = new AiDebugPanel(this.hud.root);
    this.tuning = new TuningPanel(this.hud.root, {
      describe: (template, stack) => this.client.tuningDescribe(template, stack),
      preview: (stack, templates) => this.client.tuningPreview(stack, templates),
      apply: (stack) => this.client.applyOverlayStack(stack),
      // M7 WP-B: the HUD stack chip, pause while tuning, and the unit finder
      stackLabel: (label) => this.hud.setStack(this.chipLabel(label)),
      setPaused: (paused) => this.hud.setPaused(paused, true),
      isPaused: () => this.hud.isPaused,
      templates: () => [...this.client.catalog.keys()].filter((id) => this.names.has(id)).map((id) => ({ id, label: this.names.get(id) as string })).sort((a, b) => a.label.localeCompare(b.label)),
      restart: (stack) => { const g = this.lastGame; if (g) void this.beginGame({ ...g.setup, overlays: [...stack] }, g.focus).catch((e) => this.diag(`restart: ${e instanceof Error ? e.message : String(e)}`)); },
    });
    // the mod app's saves arrive over a BroadcastChannel; the first read tells the options screens what the next game plays
    listenForMods(this.content.id, () => void this.onModsSaved());
    void this.refreshMods();
    this.client.onTuning = (id, result) => this.tuning.onDescribe(id, result);
    this.client.onTuningPreview = (id, result) => this.tuning.onPreview(id, result);
    this.setup = new SetupScreen(root, {
      onStart: (m) => void this.beginSkirmish(m).catch((e) => this.setupFailed(e)),
      preview: (id) => this.previewOf(id),
      onBack: () => { this.setup.hide(); this.showStart(); },
    });
    this.startScreen = new StartScreen(root, { onSkirmish: () => void this.showSetup().catch((e) => this.setupFailed(e)), onOpenFolder: () => void this.openData('picker').then(() => this.showStart()).catch((e) => this.diag(String(e))) });
    this.endScreen = new EndScreen(root, {
      onWatch: () => { this.hud.say('Watching: the game goes on. Reload to play again.', 5000); },
      onSetup: () => void this.returnToSetup(),
    });
    this.hud.setScenarios([...this.scenarios.keys()], null);
    if (opts.probeDev !== false) void GameDataSource.probeDev().then((ok) => { if (ok) this.hud.showDevButton(); });
    this.uiHost = new UiHost({ mode: this.look.ui, scale: this.look.uiScale, bridge: this.makeUiBridge() });
    setMusicVolumeSink({ set: (v) => this.audio.setVolume('music', v), get: () => this.audio.volumes.music });
    this.musicPanel = new MusicPanel(this.hud.root, new MusicController({
      game: () => (this.skinAudioOnly ? '2050' : 'zh'),
      // the 2050 game's own player (null until its music.json loads); Zero Hour's is the adapter over the install's music programs (audio/zhMusicPlayer.ts)
      getPlayer: () => (this.skinAudioOnly ? this.audio.musicPlayer : zhMusicPlayer()),
      storage: browserStorage(),
    }));
    const gsRef = this.gs;
    this.qa = qaLookHooks({ get canvas() { return gsRef.canvas; }, scene: this.gs.scene, engine: this.gs.engine, host: this.lookHost, ui: this.uiHost, tick: () => this.client.store.tick });
    this.bindInput(canvas);
    this.gs.scene.onBeforeRenderObservable.add(() => this.frame());
    // WebGL context loss: the loop draws nothing while the 3D view is being recovered or the page is hidden (render/graphicsRecovery.ts)
    this.restoreNote = document.createElement('div');
    this.restoreNote.className = 'gfx-restoring';
    this.restoreNote.setAttribute('role', 'status');
    this.restoreNote.hidden = true;
    root.append(this.restoreNote);
    this.recovery = new GraphicsRecovery({
      engine: this.gs.engine, scene: this.gs.scene, diag: (line) => this.diag(line),
      targets: () => [...(this.shroud !== null ? [this.shroud] : []), { name: 'look', rebuild: () => this.lookHost.graphicsRestored() }],
      replaceContext: () => this.gs.adoptFreshContext(),
      audit: (engine, scene) => auditGpu(engine, scene, { extraLive: () => this.containerTextures() }),
      repaint: () => this.repaintCanvasTextures(),
      lossFacts: () => this.lossFacts(),
      onLost: () => { this.quality.noteLoss(); this.rememberQuality(); this.reportFirstLoss(); }, // the rung in use could not be held: this session does not go back up to it
      onRecovered: () => { this.quality.noteRecovered(performance.now()); this.purgeTextureCopies(); },
      onCascade: (info) => { void this.reloadToRecover(`${info.losses} losses in ${(info.spanMs / 1000).toFixed(1)} s`); },
      onIncomplete: () => { void this.reloadToRecover('the recovery came back incomplete'); },
      onStuck: (why) => { void this.graphicsStuck(why); },
      note: (text) => { if (this.reloadingForGraphics) return; this.restoreNote.hidden = text === null; if (text !== null) this.restoreNote.textContent = text; },
    });
    this.frameCost = new FrameCostMeter(this.gs.engine, this.gs.scene);
    this.timeline = new GpuTimeline(() => {
      const memoryMb = estimateGpuMemory(this.gs.engine, this.gs.scene, { width: this.gs.canvas.width, height: this.gs.canvas.height }, this.gs.preserveDrawingBuffer).totalMb;
      this.quality.noteMemory(memoryMb, performance.now()); // a jump of tens of MB between two samples is a texture burst: the governor does not judge its stalled frame
      const gl = (this.gs.engine as unknown as { _gl: WebGL2RenderingContext | null })._gl;
      if (gl !== null) this.lossEvidence.sample(gl);
      return { memoryMb, textures: (this.gs.engine as unknown as { _internalTexturesCache: unknown[] })._internalTexturesCache.length };
    });
    this.gs.onCanvasReplaced((c) => { this.bindCanvasInput(c); this.fl?.note('canvas', { what: 'main canvas replaced', w: c.width, h: c.height }); });
    this.gs.onResized(() => this.fl?.note('rt', { what: 'render target fitted', w: this.gs.engine.getRenderWidth(), h: this.gs.engine.getRenderHeight(), scale: this.gs.renderScale }));
    this.fl?.setEngineProbe(() => {
      const e = this.gs.engine as unknown as { _internalTexturesCache: unknown[] };
      return {
        gpuMb: estimateGpuMemory(this.gs.engine, this.gs.scene, { width: this.gs.canvas.width, height: this.gs.canvas.height }, this.gs.preserveDrawingBuffer).totalMb,
        textures: e._internalTexturesCache.length, renderWidth: this.gs.engine.getRenderWidth(), renderHeight: this.gs.engine.getRenderHeight(), quality: this.quality.current.name,
      };
    });
    // an upload names the asset behind it: the engine's internal texture whose GL texture is the one bound
    this.fl?.setTextureLabeler((glTexture) => {
      for (const t of (this.gs.engine as unknown as { _internalTexturesCache: { url?: string; label?: string; _hardwareTexture?: { underlyingResource?: unknown; _webGLTexture?: unknown } }[] })._internalTexturesCache) {
        const hw = t._hardwareTexture;
        if (hw !== undefined && (hw.underlyingResource === glTexture || hw._webGLTexture === glTexture)) return (t.label ?? '') !== '' ? String(t.label) : t.url !== undefined ? t.url.slice(-96) : 'unnamed';
      }
      return null;
    });
    document.addEventListener('webglcontextlost', (e) => this.lossEvidence.noteLostEvent((e as WebGLContextEvent).statusMessage), true); // the capture phase: every canvas, a replaced one too
    // `?aq=0` (the QA scripts, which assert exact render sizes) and a fixed `?res=` turn the governor off, `?aq=1` forces it on over the player's option
    const pageParams = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    const aq = pageParams.get('aq');
    const aqOn = aq === '1' || (aq !== '0' && this.settings.adaptiveQuality && this.look.res === null && !this.look.bench);
    this.quality = new AdaptiveQuality({
      setRenderScale: (scale) => this.gs.setRenderScale(scale),
      setSamples: (samples) => { this.qualitySamples = samples; this.shroud?.setSamples(samples); },
      setShadows: (on) => { this.qualityShadows = on; this.applyQualityLod(); },
      setPost: (post) => { this.qualityPost = post; this.applyPostLook(); },
      setParticleShare: (share) => { this.qualityParticles = share; this.applyQualityLod(); },
      setFineDecals: (on) => this.mapLayer.setDropFineDecals(!on),
      setGroundCover: (share) => this.mapLayer.setGroundCoverShare(share),
      // a cut the player is not told about reads as a bug (meadow flowers that vanished mid-game): one line on the HUD's message plate per step down, none for a step up
      steppedDown: () => this.hud.say(qualityDownNotice(document.documentElement.dataset.gameTheme === 'u2050'), QUALITY_NOTICE_MS),
    }, aqOn, {
      ladder: ladderFor(window.devicePixelRatio, pageParams.get('quality')),
      memory: () => { const m = estimateGpuMemory(this.gs.engine, this.gs.scene, { width: this.gs.canvas.width, height: this.gs.canvas.height }, this.gs.preserveDrawingBuffer); return { totalMb: m.totalMb, sizeBoundMb: sizeBoundMb(m) }; },
    });
    // a page that reloaded after a loss starts at the rung the last one had (or the floor the loss set), never back at the top (docs/client/context-loss.md, "Icon churn and the reload's rung")
    // (this tab's own carry first; a new tab after a loss takes the floor the device kept, `deviceStore`)
    const tabStore = sessionStore();
    const device = deviceStore();
    const carried = !this.quality.enabled ? null
      : (tabStore !== null ? recallQuality(tabStore as ResumeStore, Date.now()) : null) ?? (device !== null ? recallQuality(device, Date.now(), QUALITY_DEVICE_MAX_AGE_MS) : null);
    if (carried !== null) {
      this.quality.resume(carried.rung, carried.floor);
      this.qualityShadows = this.quality.current.shadows;
      this.qualityParticles = this.quality.current.particles;
      this.qualityPost = this.quality.current.post;
      this.mapLayer.setDropFineDecals(!(this.quality.current.fineDecals ?? true));
      this.mapLayer.setGroundCoverShare(this.quality.current.groundCover ?? 1);
      this.diagLate(`graphics: resumed at quality "${this.quality.current.name}" (the last page of this tab ended at "${carried.rung}", best allowed "${carried.floor}")`);
    }
    // the governor starts at its top rung without stepping to it, so the scene takes that rung's density and samples now
    this.gs.setRenderScale(this.quality.current.renderScale);
    this.qualitySamples = this.quality.current.samples;
    this.qualityPost = this.quality.current.post;
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clearMovementAudio(); });
    this.gate = new RenderGate(document, () => this.recovery.reconcile());
    const detail = new TextureDetail(this.gs.scene, () => ({ zoom: this.cam.zoom, rows: this.gs.engine.getRenderHeight() }));
    this.gs.engine.runRenderLoop(() => { if (this.gate.allow(this.recovery.busy)) { detail.update(performance.now()); this.gs.scene.render(); } });
    window.addEventListener('error', (e) => this.diag(`window error: ${e.message}`));
    window.addEventListener('unhandledrejection', (e) => this.diag(`unhandled rejection: ${String(e.reason)}`));
  }

  /**
   * The WebGL context keeps being lost (render/lossCascade.ts): recovering in place did not hold, so the running game is saved, the page reloads, and `resumeAfterReload` (main.ts)
   * loads that save again at the same tick with the camera where it was. Not done when there is no game to save, when the browser will not keep the marker, or when the page already
   * did this twice in ten minutes (a reload that keeps losing the context must not loop: the in-place recovery carries on).
   */
  /** Keeps the quality rung and floor for the next page of this tab (a loss, a reload for recovery). */
  private rememberQuality(): void {
    const store = sessionStore();
    const carry = { ...this.quality.carry(), at: Date.now() };
    if (store !== null && this.quality.enabled) rememberQuality(store, carry);
    const device = deviceStore();
    if (device !== null && this.quality.enabled) rememberQuality(device, deviceCarry(carry));
  }

  private async reloadToRecover(reason: string): Promise<void> {
    if (this.reloadingForGraphics) return;
    const why = (text: string): void => this.diag(`graphics: ${reason}, not reloading: ${text}`);
    const store = sessionStore();
    if (store === null) return why('this browser keeps no session storage');
    if (!reloadAllowed(store, Date.now())) return why('the page already reloaded for this twice in the last ten minutes');
    if (!this.saves.canSave()) return why('there is no game that can be saved');
    this.reloadingForGraphics = true;
    this.restoreNote.hidden = false;
    this.restoreNote.textContent = 'The graphics keep failing. Saving your game and reloading the page…';
    try {
      const saved = await this.saves.saveForReload();
      if (!recordReload(store, { id: saved.id, game: this.content.id, tick: saved.tick, at: Date.now() })) throw new Error('the marker could not be kept');
      this.rememberQuality();
      this.diag(`graphics: game saved at tick ${saved.tick}, reloading the page`);
      this.reloadPage();
    } catch (e) {
      this.reloadingForGraphics = false;
      why(`the game could not be saved (${e instanceof Error ? e.message : String(e)})`);
      this.restoreNote.hidden = !this.recovery.busy;
      if (this.recovery.busy) this.restoreNote.textContent = RESTORING_NOTE;
    }
  }

  /**
   * The 3D view has not come back (graphicsRecovery `onStuck`): the browser keeps refusing a new WebGL context. Saves and reloads when there is a game (`reloadToRecover`); when that
   * is not possible (no game, as at the menu, or the reload limit), the banner becomes a message with a Reload button, never a permanent "Restoring graphics". The recovery keeps trying
   * underneath, and a success clears the message.
   */
  private async graphicsStuck(why: string): Promise<void> {
    this.diag(`graphics: ${why}`);
    await this.reloadToRecover(why);
    if (this.reloadingForGraphics || !this.recovery.busy) return;
    this.restoreNote.replaceChildren('The browser is not giving this page graphics. ');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Reload the page';
    b.addEventListener('click', () => this.reloadPage());
    this.restoreNote.append(b);
    this.restoreNote.hidden = false;
  }

  /** The page reload of `reloadToRecover`; QA replaces it to look at the state first. */
  reloadPage = (): void => { location.reload(); };

  /** Draws the 3D view once, now, if it can be drawn (not lost, not being recovered): what a screenshot calls before it reads the canvas. */
  renderNow(): void {
    if (!this.recovery.busy) this.gs.scene.render();
  }

  private diag(line: string): void {
    this.diagnostics.push(line);
    this.hud.setDiagnostics(this.diagnostics);
  }

  /** `diag` for code that may run before the HUD exists (the look host is built first). */
  private diagLate(line: string): void {
    this.diagnostics.push(line);
    if ((this as { hud?: Hud }).hud !== undefined) this.hud.setDiagnostics(this.diagnostics);
  }

  /** The UI host's view of the game: what a click can do (the same handlers the HTML views get), and what the UI shows, built on demand. */
  private makeUiBridge(): UiBridge {
    const actions: UiActions = {
      button: (cell) => this.onButton(cell),
      cancelQueue: (producer, entry) => this.client.command({ type: 'cancel', player: LOCAL, objects: [producer], entry }),
      shortcut: (click, command) => this.firePower(click, command, []),
      purchaseScience: (science) => this.client.command({ type: 'purchaseScience', player: LOCAL, science }),
      tunnelExit: (passenger) => { const t = [...this.selected][0]; if (t !== undefined) this.client.command(tunnelExitCommand(LOCAL, t, passenger)); },
      tunnelEvacuate: () => this.client.command(tunnelEvacuateCommand(LOCAL, [...this.selected])),
      radarLook: (x, y) => { this.cam = { ...this.cam, x, y }; },
      radarOrder: (x, y) => this.issue({ kind: 'smart', ground: { x, y }, target: null }),
      hud: {
        pause: (p) => (p ? this.client.pause() : this.client.resume()), step: () => this.client.stepOnce(), speed: (v) => this.client.setSpeed(v), tuning: () => { if (!this.replayActive) this.tuning.toggle(); },
      },
      startSkirmish: (m) => void this.beginSkirmish(m).catch((e) => this.setupFailed(e)),
      showSetup: () => void this.showSetup().catch((e) => this.setupFailed(e)),
      showStart: () => this.showStart(),
      openFolder: () => void this.openData('picker').then(() => this.showStart()).catch((e) => this.diag(String(e))),
      endScreen: { watch: () => this.hud.say('Watching: the game goes on. Reload to play again.', 5000), backToSetup: () => void this.returnToSetup() },
    };
    const state = (): UiFrameState => ({
      tick: this.client.store.tick, paused: this.client.paused, fps: this.fps, status: this.hud.statusText, skirmishLive: this.skirmishLive, selected: this.selected, selection: this.client.ui, facts: this.lastFacts,
      player: this.client.store.players[LOCAL], usesPower: this.client.ready?.usesPower, power: this.powerUiState(), gla: this.glaState(),
      art: { book: this.book, images: this.cameoImages, nameOf: (ref) => this.nameOf(ref) }, outcome: this.lastOutcome, setup: this.lastSetup,
    });
    return {
      actions, state, minimap: this.minimap, root: this.hud.root,
      // WP-D's .wnd UI (look-seams.md "UiBridge ports"): the skin documents, the options menu's three volumes and its detail level
      data: this.data,
      audio: { setVolume: (kind, volume) => this.audio.setVolume(kind, volume), getVolume: (kind) => this.audio.volumes[kind] },
      look: {
        setLod: (lod) => { this.baseLod = lod; this.applyQualityLod(); saveDetail(lod.id); },
        getLod: () => this.lookHost.currentLod,
        // the detail the player chose last time; its numbers come from the skin's presets once the UI has loaded them (`?lod=` QA wins over it)
        restoreDetail: this.look.lod === null ? this.settings.detail : null,
      },
      camera: { getWasd: () => this.settings.wasdCamera, setWasd: (on) => this.setWasdCamera(on) },
      keys: { overrides: () => loadKeyOverrides(pageGame()), setOverrides: (o) => this.setKeyOverrides(o) },
      colors: { get: () => this.colorOptions, set: (o) => this.setColorOptions(o) },
      quality: { get: () => this.settings.adaptiveQuality, set: (on) => this.setAdaptiveQuality(on) },
      // an open hack picker counts as aiming: Escape closes it (its own listener) instead of opening the game menu over it
      modes: { active: () => this.placement !== null || this.targeting !== null || this.rallyArmed || this.armedAttackMove || this.armedPatrol !== null || this.armedGuard !== null || this.armedZone || this.hackPicker.isOpen },
      session: { exitToMenu: () => this.returnToMenu() },
      mods: {
        open: () => { window.open(modsUrl(location.search, this.content.id), modsTab(this.content.id)); },
        label: () => modsLabel(this.modsStatus()),
        status: () => this.modsStatus(),
        inGame: () => modsInGameOf(this.modInForce, this.modsRead, { tracksSaved: this.liveModsGame }),
        onChange: (listener) => { this.modListeners.add(listener); return () => { this.modListeners.delete(listener); }; },
      },
      saves: {
        list: () => this.saves.list(), canSave: () => this.saves.canSave(), suggestTitle: () => this.saves.suggestTitle(),
        save: (title, over) => this.saves.save(title, over), load: (id) => this.saves.load(id), remove: (id) => this.saves.remove(id),
      },
      options: {
        get: () => ({ scroll: this.settings.scrollSpeed, gamma: this.settings.gamma, retaliation: this.settings.retaliation, doubleClickGuard: this.settings.doubleClickGuard, alternateMouse: this.settings.alternateMouse, res: this.settings.res }),
        apply: (v) => this.applyGameOptions(v),
        setResolution: (res) => this.setResolution(res),
      },
    };
  }

  /** The textures of every skin container decoded so far: held by the container, not the scene, until a unit is instantiated. */
  private containerTextures(): BaseTexture[] { return [...this.skinTemplates.values()].flatMap((s) => s.liveTextures()); }

  /** After a context loss: the copies of textures a loss during their reload left on the GPU (render/textureLeaks.ts); again every 2 s for half a minute for loads that were still finishing. */
  /** Canvas-drawn textures come back blank with the GL context (`dynamicPixels.ts`): paint them again from the kept pixels, and say which have none. */
  private repaintCanvasTextures(): void {
    const r = restoreDynamicTextures(this.gs.scene.textures);
    this.minimap.repaintAfterLoss();
    this.diag(`graphics: repainted ${r.restored} canvas texture(s)${r.unkept.length > 0 ? `; no kept pixels for ${r.unkept.join(', ')}` : ''}`);
  }

  /** What the page looked like when the WebGL context went (CPU-side state only), kept with the `lost` event in the issue report so the next report says why. */
  private lossFacts(): Record<string, unknown> {
    const mem = estimateGpuMemory(this.gs.engine, this.gs.scene, { width: this.gs.canvas.width, height: this.gs.canvas.height }, this.gs.preserveDrawingBuffer);
    const q = this.quality.snapshot();
    const now = performance.now();
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    const gl = glContextCount();
    return {
      pageUptimeS: Math.round(now / 1000),
      tick: this.client.store.tick,
      // the canvas reads 0 x 0 once the context is gone, which the estimate's drawing-buffer rows divide by: the last timeline sample was taken while it was alive
      memoryMb: Number.isFinite(mem.totalMb) ? mem.totalMb : (this.timeline.recent(now, 10000).at(-1)?.memoryMb ?? null),
      memoryTop: mem.rows.slice(0, 4),
      textureCache: (this.gs.engine as unknown as { _internalTexturesCache: unknown[] })._internalTexturesCache.length,
      sceneTextures: this.gs.scene.textures.length,
      meshes: this.gs.scene.meshes.length,
      materials: this.gs.scene.materials.length,
      render: { width: this.gs.engine.getRenderWidth(), height: this.gs.engine.getRenderHeight(), scale: this.gs.renderScale },
      quality: { name: q.name, floor: q.floor, memoryBlocked: q.memoryBlocked, trialsTakenBack: q.trialsTakenBack, steps: q.steps, sinceLastStepMs: q.lastStepAt === null ? null : Math.round(now - q.lastStepAt), worstFrameMs: q.worstMs, meanMs: q.meanMs },
      cpuFrameMs: this.frameCost.snapshot().cpuMs,
      jsHeapMb: heap === undefined ? null : Math.round(heap.usedJSHeapSize / 1048576),
      visible: document.visibilityState,
      focused: document.hasFocus(),
      canvases: document.querySelectorAll('canvas').length,
      glContextsMade: gl.made,
      lossKind: this.fl?.verdictNow().kind ?? null,
      glContextMadeAgoMs: gl.lastMadeAgoMs,
      replacements: this.recovery.stats.replacements,
      dpr: window.devicePixelRatio,
      /** The last 40 seconds, a sample every two: did memory climb, did textures arrive in a burst, did one frame stall. */
      timeline: this.timeline.recent(now, 40000),
      ...this.lossEvidence.facts(),
    };
  }

  /** The first loss of a page reports itself: a loss is the moment nobody wants to stop and file one, and what followed it is in the report. Later losses are in that report's sequel, if any. Private builds only (report/reporter.ts `auto`). */
  private reportFirstLoss(): void {
    if (this.lossReported) return;
    this.lossReported = true;
    window.setTimeout(() => void autoReport('Automatic report: the WebGL context was lost.', ['graphics']), LOSS_REPORT_DELAY_MS);
  }

  private purgeTextureCopies(): void {
    const run = (): void => {
      if (this.recovery.busy) return;
      const n = purgeDuplicateTextures(this.gs.engine, this.gs.scene, () => this.containerTextures());
      if (n > 0) this.diag(`graphics: ${n} duplicate texture(s) freed`);
    };
    run();
    // a 4096 x 4096 texture can take ten seconds to decode on a busy machine: a second copy whose load was still in flight at the loss turns up that late, so every 2 s for 30 s
    let n = 0;
    const timer = setInterval(() => { run(); if (++n >= 15) clearInterval(timer); }, 2000);
  }

  /** The detail preset with the governor's cuts: no shadow map, a share of the particle budget. */
  private effectiveLod(): LookLod {
    const b = this.baseLod;
    return { ...b, useShadowVolumes: b.useShadowVolumes && this.qualityShadows, maxParticleCount: Math.round(b.maxParticleCount * this.qualityParticles) };
  }

  /** The sim's relationship between two players as the page knows it (allies from the setup's teams; every other pair an enemy). */
  private readonly relation = (a: number, b: number): Relationship => relationOf(this.client.ready?.relations ?? null, a, b);

  /** The 2050 post stack (look/postLook.ts: clarity by default, `?postlook=proof` all of it, `?postlook=off` none): the slices of the address that this quality rung also keeps; null for the Zero Hour game, which draws as it always did. */
  private applyPostLook(): void {
    const look = this.altSkins !== null ? postLookFromLocation() : null;
    this.shroud?.setPost(look === null ? null : planPost(look, this.qualityPost));
    // the clarity slice's anisotropic filtering: on every rung (it costs no memory), for the textures of this scene and the ones that come later
    if (look?.has('aniso') === true) {
      if (this.aniso === null || this.aniso.scene !== this.gs.scene) { this.aniso?.stop(); this.aniso = new AnisoLayer(this.gs.scene, this.gs.engine, ANISO_LEVEL); }
      this.aniso.start();
    } else if (this.aniso !== null) { this.aniso.stop(); this.aniso = null; }
  }

  private applyQualityLod(): void { this.lookHost.setLod(this.effectiveLod()); }

  /** The options menu's "Adaptive quality" (the .wnd menu has no place for it: it stays at its saved value there). Off puts everything back at full quality. */
  private setAdaptiveQuality(on: boolean): void {
    this.settings = { ...this.settings, adaptiveQuality: on };
    saveAdaptiveQuality(on);
    this.quality.setEnabled(on && this.look.res === null && !this.look.bench, performance.now());
  }

  private heightFn(): (x: number, y: number) => number {
    return this.mapInfo ? this.mapInfo.heightAt : () => 0;
  }

  /** The hex colour of a player, from its colour index (the snapshot's player block); neutral is grey. */
  colorOf = (owner: number): string => {
    if (owner === 0) return FALLBACK_COLOR;
    const idx = this.client.store.players[owner]?.color;
    const colors = playerPalette(this.colorOptions.palette);
    return idx === undefined ? FALLBACK_COLOR : (colors[idx % colors.length]?.hex ?? FALLBACK_COLOR);
  };

  /** Options → Colours (K7): kept for this game and drawn at once; the house colours go back on every object at the next frame. The slots' colour indexes do not change. */
  setColorOptions(o: ColorOptions): void {
    if (o.palette === this.colorOptions.palette && o.relations === this.colorOptions.relations) return;
    const repaint = o.palette !== this.colorOptions.palette;
    this.colorOptions = { ...o };
    saveColorOptions(o, pageGame());
    if (repaint) this.units?.repaintTeams();
  }

  // ── start-up ────────────────────────────────────────────────────────────

  async start(params: URLSearchParams): Promise<void> {
    const scenario = params.get('scenario');
    const mapId = params.get('map');
    // `?data=store` plays from the player's stored install even where the dev data endpoint answers (QA and the TP2 gate); without a dev endpoint `?game=zh` does the same.
    // The front door's "use my own install instead" is the same thing, remembered per browser (frontDoor/dataSource.ts); `?dev-data=1` still wins over it.
    const dataChoice = zhDataChoice();
    const forceStore = skipsServerData(params, dataChoice);
    // the rosters and the dev-data probe are independent requests: one wave, not two
    const [, probed] = await Promise.all([loadRosters(this.content), !forceStore && params.get('dev-data') !== '1' && (mapId !== null || params.get('game') === 'zh') ? GameDataSource.probeDev() : Promise.resolve(false)]);
    const dev = useServerData(params, probed, dataChoice);
    this.aiDebugOn = params.get('debug') === 'ai';
    this.fogOn = params.get('fog') !== '0';
    this.instancing = params.get('instancing') === '1';
    if (params.get('fixture') === 'skirmish') {
      await this.beginFixtureSkirmish(params);
      return;
    }
    if (params.get('fixture') === 'gla') {
      await this.beginFixtureGla();
      return;
    }
    let rules: RulesFiles | null = null;
    if (dev) {
      try { bootGate.progress('Reading the Zero Hour data'); await this.openData('dev'); bootGate.progress('Building the rules'); rules = await this.prepareRules(); } catch (e) { this.diag(`dev data: ${e instanceof Error ? e.message : String(e)}`); }
    } else if (forceStore || (params.get('game') === 'zh' && params.get('fixture') === null && params.get('sandbox') !== '1')) {
      try { rules = await this.openStored(); } catch (e) { this.diag(`stored install: ${e instanceof Error ? e.message : String(e)}`); }
    }
    if (this.look.bench) {
      if (!rules) { this.diag('?bench=look needs the Zero Hour data: add dev-data=1'); return; }
      this.benchResult = this.runBenchGame();
      await this.benchResult.catch((e) => this.diag(`bench: ${e instanceof Error ? e.message : String(e)}`));
      return;
    }
    if (mapId) {
      if (!rules) { this.diag(`?map=${mapId} needs the Zero Hour data: add dev-data=1 or open the game folder, then pick the map`); return; }
      if (params.get('armies') === '1') { await this.beginArmies(mapIdOf(this.content, mapId)); return; }
      await this.openMapList();
      const choice = choiceFromParams(params, this.content.namespace);
      const id = (choice as { mapId: string }).mapId;
      const model = setupFromParams(params, id, this.mapPlayers.get(id) ?? 2);
      if (params.get('setup') === '1') { await this.showSetup(model); return; }
      // `&stage=<minutes>` (docs/decisions.md "Start in progress"): the match is played ahead that long with a controller on the person's side, then handed over; `&quiet=1` holds the AIs' attacks meanwhile
      const stage = stageOf(Number(params.get('stage')));
      await this.beginSkirmish(model, params.get('autopilot'), undefined, stage === null ? null : { ticks: ticksOfMinutes(stage), difficulty: preludeDifficulty(requestOf(model).slots), seed: 1 + Math.floor(Math.random() * 0x7ffffffe), ...(params.get('quiet') === '1' ? { quiet: true } : {}) });
      return;
    }
    if (scenario) {
      this.hud.setMode(`scenario ${scenario}`);
      this.rulesFiles = rules;
      await this.runScenario(scenario);
      return;
    }
    if ((rules || params.get('game') === 'zh') && params.get('sandbox') !== '1' && params.get('fixture') !== '1') {
      // game data is open: the start screen is the front door
      this.hud.setMode('threat_command');
      bootGate.progress('Preparing the menu');
      if (params.get('setup') === '1') await this.showSetup();
      else this.showStart();
      return;
    }
    const useRules = rules !== null && params.get('fixture') !== '1';
    const setup: SimSetup = useRules
      ? { kind: 'rules', seed: 1, files: rules as RulesFiles, spawns: skirmish('zh.AmericaTankCrusader', 'zh.ChinaTankOverlord', 'zh.AmericaVehicleComanche') }
      : { kind: 'fixture', seed: 1, spawns: skirmish('fx.Crusader', 'fx.Overlord', 'fx.Comanche') };
    this.hud.setMode(useRules ? 'Zero Hour rules' : 'fixture ruleset (stand-in parts)');
    await this.beginGame(setup);
  }

  private showStart(): void {
    this.startScreen.show(this.data.isOpen ? `Game data: ${this.data.label}` : 'Open your Zero Hour folder to play.', !this.data.isOpen);
  }

  private rulesFiles: RulesFiles | null = null;
  /** Whether the ruleset has the re-crew rule (`rulesRecrew`), read once per ruleset. */
  private recrewCache: { rules: RulesFiles | null; on: boolean } | null = null;
  private recrewOn(): boolean {
    if (this.recrewCache === null || this.recrewCache.rules !== this.rulesFiles) this.recrewCache = { rules: this.rulesFiles, on: rulesRecrew(this.rulesFiles) };
    return this.recrewCache.on;
  }
  /** The pulse powers' reach (`pulseRules.ts`), read once per ruleset. */
  private pulseRadiiCache: { rules: RulesFiles | null; radii: Map<string, number> } | null = null;
  private pulseRadii(): Map<string, number> {
    if (this.pulseRadiiCache?.rules !== this.rulesFiles) this.pulseRadiiCache = { rules: this.rulesFiles, radii: this.rulesFiles === null ? new Map() : pulseRadii(this.rulesFiles as never) };
    return this.pulseRadiiCache.radii;
  }
  /** The 2050 game's superweapon tells and Rabble crowd (render/tells.ts, render/crowd.ts), built once the unit layer and the ruleset exist. */
  private tellLayers: { units: UnitLayer; rules: RulesFiles; tells: SuperweaponTells; crowd: RabbleCrowd } | null = null;

  /** The looks of the 2050 powers that touch a whole army or base (render/fx/powerLayer.ts), rebuilt with the unit layer and the ruleset. */
  private powerLayer: { units: UnitLayer; rules: RulesFiles; layer: PowerLayer } | null = null;

  private advancePowers(nowMs: number): void {
    if (!this.skinAudioOnly || this.units === null || this.rulesFiles === null) return;
    const units = this.units; const rules = this.rulesFiles;
    if (this.powerLayer === null || this.powerLayer.units !== units || this.powerLayer.rules !== rules) {
      this.powerLayer?.layer.dispose();
      const sizes = new Map<string, { r: number; h: number }>();
      const layer = new PowerLayer(this.gs.scene, {
        rules: rules as never,
        world: { viewer: LOCAL, enemies: (a, b) => this.relation(a, b) === 'enemies', allies: (a, b) => a === b || this.relation(a, b) === 'allies' },
        ground: (x, y) => this.heightFn()(x, y),
        size: (t) => {
          let s = sizes.get(t);
          if (s === undefined) { const g = this.client.catalog.get(t)?.geometry; s = g === undefined ? { r: 16, h: 14 } : { r: Math.max(g.majorRadius, g.minorRadius), h: Math.max(8, g.height) }; if (g !== undefined) sizes.set(t, s); }
          return s;
        },
        density: () => Math.min(1, this.lookHost.currentLod.maxParticleCount / 3000),
      });
      units.powerDress = layer;
      this.powerLayer = { units, rules, layer };
    }
    const store = this.client.store;
    this.powerLayer.layer.advance(store.tick, store.alpha(nowMs), store.cur, store.prev, store.players);
  }

  private updateTells(nowMs: number): void {
    if (!this.skinAudioOnly || this.units === null || this.rulesFiles === null) return;
    const units = this.units;
    const rules = this.rulesFiles;
    if (this.tellLayers === null || this.tellLayers.units !== units || this.tellLayers.rules !== rules) {
      this.tellLayers?.tells.dispose();
      this.tellLayers?.crowd.dispose();
      const profiles = tellProfiles(rules as never);
      const mobs = crowdTemplates(rules as never);
      const heightAt = (): ((x: number, y: number) => number) => this.heightFn();
      const tells = new SuperweaponTells(this.gs.scene, {
        heightAt, local: LOCAL, ownerHex: (o) => this.colorOf(o) ?? null, profileOf: (p) => profiles.get(p), friend: (o) => isFriendOf(this.client.ready?.relations ?? null, this.sceneViewer, o),
        radiusOf: (t) => { const g = this.client.catalog.get(t)?.geometry; return g === undefined ? 40 : Math.max(g.majorRadius, g.minorRadius); },
        topOf: (id) => units.topOf(id),
      });
      const crowd = new RabbleCrowd(this.gs.scene, {
        heightAt, ownerHex: (o) => this.colorOf(o) ?? null, isMob: (t) => mobs.has(t),
        hideBody: (id) => { const s = units.skinOf(id); if (s !== null) s.skin.root.setEnabled(false); },
      });
      this.tellLayers = { units, rules, tells, crowd };
    }
    const store = this.client.store;
    this.tellLayers.tells.update(nowMs, store.tick, store.players, store.cur);
    this.tellLayers.crowd.update(nowMs, store.cur);
  }

  private cameoImages: CameoImages | null = null;

  /** The skin's SCVeter1..3 pictures for the chevrons over veteran units (Milestone 6): the stand-in chevrons stay when the install has no UI atlas. */
  private wireVeteranIcons(): void {
    const book = this.book;
    const images = this.cameoImages;
    if (this.units === undefined || this.units === null) return;
    if (book === null || book === undefined || images === null) { this.units.setVeteranIcons(null); return; }
    this.units.setVeteranIcons(async (level) => {
      const ref = book.image(`SCVeter${level}`);
      return ref === null ? null : images.crop(ref);
    });
  }

  /**
   * The themed (2050) shell builds its own cameo book from the ruleset and never hands the App a UI document, so the power UI (shortcut bar, promotion button), the names
   * and the toasts had no book and stayed hidden. The shell gives the book here, with the doctrine numbers read from the ruleset.
   */
  setThemedArt(book: CameoBook, images: CameoImages, doctrines: DoctrineNumbers | null): void {
    this.book = book;
    this.doctrines = doctrines;
    this.powerUi.setArt(book, images);
    this.promoCards ??= new PromotionCards(this.hud.root, { buy: (science) => this.client.command(pickCommand(LOCAL, { science })), chime: () => this.sound([rankUpCue()]) }, book, images);
    this.promoCards.setArt(book, images);
  }

  /** A doctrine / battle-plan click: the `battlePlan` command for the objects that hold the module, and a notice that says what it does and when. */
  private chooseDoctrine(plan: BattlePlanKind, name: string, objects: readonly number[]): void {
    if (objects.length === 0) { this.hud.say('Build an Ops Center first: it carries the doctrines.', 4500); return; }
    this.client.command({ type: 'battlePlan', player: LOCAL, objects: [...objects], plan });
    const state = this.client.ui?.panel.battlePlan ?? null;
    if (this.doctrines !== null) this.hud.say(doctrineNotice(name, plan, this.doctrines, state?.active != null && state.active !== plan), 9000);
  }

  /** The control bar's and the powers' art from a game's UI documents: button pictures, labels and tooltips. */
  private applyUiDocs(ui: NonNullable<typeof this.data.ui>): void {
    this.applyArt(new CameoBook(ui), new CameoImages(ui.atlases));
  }

  /** The control bar's and the powers' art from a book and the pictures it names. */
  private applyArt(book: CameoBook, images: CameoImages): void {
    this.book = book;
    this.cameoImages = images;
    this.controlBar.setArt(book, images, (ref) => this.nameOf(ref));
    this.powerUi.setArt(book, images);
  }

  /** The ruleset, built once, with the cameo and label documents it brings (the control bar's art). */
  private async prepareRules(): Promise<RulesFiles> {
    if (this.rulesFiles) return this.rulesFiles;
    const files = await this.data.buildRules();
    this.rulesFiles = files;
    // the sides the setup offers come from this ruleset's factions and the game's manifest
    configureSides(sideTable(this.content.sides, factionRowsOf(files['factions']?.entries ?? [])));
    this.names = new Map();
    for (const kind of ['objects', 'upgrades', 'sciences'] as const) {
      for (const e of (files[kind]?.entries ?? []) as { id: string; label?: string | null }[]) if (e.label) this.names.set(e.id, e.label);
    }
    const ui = this.data.ui;
    if (ui) this.applyUiDocs(ui);
    else this.diag('no cameo data in this install: the control bar draws labelled tiles');
    void this.loadAudioCatalog();
    return files;
  }

  /**
   * The install's audio catalogue (`gen.audio/0`): the Zero Hour game plays Zero Hour's own sounds and nothing else (solar.io, 2026-10-22: "zero hour should always
   * remain with zero hour sounds"). No skin pack is layered over it, and a cue the install has no event for is silent, as in the original, not a stand-in.
   * Samples are read from the install one at a time, when first played.
   */
  private audioDoc: AudioEventsV0 | null = null;
  /** The 2050 game's own pack (`useSkinAudioOnly`); never set in the Zero Hour game. */
  private skinAudioDoc: AudioEventsV0 | null = null;
  private skinAudioOnly = false;
  private audioSide: string | null = null;

  private async loadAudioCatalog(): Promise<void> {
    if (this.skinAudioOnly) return;
    this.audio.standIns = false;
    try {
      this.audioDoc = await this.data.audioCatalog();
    } catch (e) {
      this.diag(`audio catalog: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (this.skinAudioOnly || this.audioDoc === null) return;
    this.audio.readFile = async (path) => {
      const bytes = await this.data.audioSample(path);
      if (bytes === null) throw new Error(`no playable sample ${path}`);
      return bytes;
    };
    this.rebuildAudioCatalog();
  }

  /**
   * The 2050 game's sounds: its own audio pack (content/packs/u2050-audio, bundled) is the whole catalogue, since that game reads nothing of Zero Hour. Without it
   * every cue of the 2050 game played a stand-in (solar.io, 2026-10-22: "the people/tanks shooting all sound the same ... tick..tick..tick").
   */
  async useSkinAudioOnly(): Promise<void> {
    this.skinAudioOnly = true;
    this.audioDoc = null;
    this.audio.standIns = true;
    this.audio.screenMusic = true; // the 2050 shell's screens have music; the Zero Hour game's is the look milestone's director
    this.audio.deathFallback = true; // a unit whose FX list names no death sound still dies with its `<Unit>Die` event
    this.audio.catalogPending = true; // cues raised before the catalogue is attached are dropped, not sounded as stand-ins
    try {
      await this.loadSkinAudioDoc();
      if (this.skinAudioDoc === null) return;
      this.audio.readFile = (path) => this.readSkinFile(path);
      await this.audio.loadMusicDoc(); // the in-match music player (audio/music.json); without it the catalogue's music events play as before
      this.rebuildAudioCatalog();
    } finally {
      this.audio.catalogPending = false;
    }
  }

  /** The 2050 pack bundled into the build (content/packs/u2050-audio). */
  private async loadSkinAudioDoc(): Promise<void> {
    try {
      this.skinAudioDoc = await loadSkinAudioDoc();
      if (this.skinAudioDoc === null) this.diag(`skin audio ${SKIN_AUDIO_DIR}: not in this build`);
    } catch (e) {
      this.diag(`skin audio ${SKIN_AUDIO_DIR}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** A `pack:u2050-audio/<path>` sample of the bundled pack. */
  private async readSkinFile(path: string): Promise<Uint8Array> {
    const bytes = await readSkinAudioFile(path, SKIN_FILE);
    if (bytes === null) throw new Error(`no skin sample ${path}`);
    return bytes;
  }

  /** The lookup for the viewer's side: the 2050 game's pack, or the install's catalogue alone. */
  private rebuildAudioCatalog(): void {
    this.audio.catalog = audioCatalogFor(this.skinAudioOnly ? null : this.audioDoc, this.skinAudioOnly ? this.skinAudioDoc : null, this.audioSide);
    // A new catalogue means new answers to "does this template hum", so restart the audio trackers.
    this.clearMovementAudio();
    this.audio.stopLoops();
    this.loopTracker = this.skinAudioOnly ? new LoopTracker((t) => this.hasLoop(t), (t, st) => this.hasLoopVariant(t, st)) : null;
  }

  /** The template has a hum of its own for this state (`<Stem>AmbientDamaged`), not just the plain one the catalogue falls back to. */
  private hasLoopVariant(template: string, state: LoopState): boolean {
    const cat = this.audio.catalog;
    const v = cat?.find('loop.start', template, state, true) ?? null;
    return v !== null && v.id !== (cat?.find('loop.start', template, undefined, true)?.id ?? null);
  }

  /** A template with an `<Stem>Ambient` event in the skin's pack: a structure's hum, and (step 3, 2026-11-11) a munition's flight, a field's ground and the Static's field. */
  private hasLoop(template: string): boolean {
    return this.audio.catalog?.find('loop.start', template, undefined, true) != null;
  }

  /** The EVA speaks for the viewer's side: set once the faction of the person at the keyboard is known. */
  private setAudioSide(faction: string): void {
    this.audioSide = sideOfFaction(faction);
    this.brownOuts.clear(); // a new game starts with power
    this.audio.stopLoops();
    this.loopTracker?.reset();
    if (this.audioDoc !== null || this.skinAudioDoc !== null) this.rebuildAudioCatalog();
  }

  /** The last power run of the person's that was cut, for the notice of the hack that cut it. */
  private lostRun: { tick: number; text: string } | null = null;
  private hackCash: { tick: number; delta: number } | null = null;

  /** The running mission's own names for templates (`MissionDoc.names`). */
  private missionNames: Readonly<Record<string, string>> = {};

  /** `owner`, where the caller knows it, lets a mission name one player's copy of a template (`template@player`). */
  private nameOf(ref: string, owner?: number): string {
    return this.missionNames[`${ref}@${owner}`] ?? this.missionNames[ref] ?? this.names.get(ref) ?? ref.replace(/^[a-z]+\./, '');
  }

  /** The player's stored install (docs/plans/two-paths.md 5.1): read from the library, or the intake/Manage screens until there is one. The importer is not loaded on this path. */
  private async openStored(): Promise<RulesFiles> {
    bootGate.progress('Opening your Zero Hour library');
    const [{ inspectLibrary, installLayout }, { resolveInstalled }] = await Promise.all([import('./intake/library'), import('./games/zhStore')]);
    const installed = await resolveInstalled(this.root, await inspectLibrary(), () => window.dispatchEvent(new Event('gen:change-game')));
    bootGate.progress('Building the rules');
    await this.data.openStore(installed.store, installed.install.root, `Stored install (${installed.store.label})`, installLayout());
    this.hud.setSource(this.data.label);
    void this.openMapList();
    return this.prepareRules();
  }

  async openData(how: 'dev' | 'picker'): Promise<void> {
    if (how === 'dev') await this.data.openDev(); else await this.data.openPicker();
    this.hud.setSource(this.data.label);
    void this.openMapList();
  }

  private async openMapList(): Promise<void> {
    try {
      const index = await this.data.mapIndex();
      this.mapPlayers = new Map(index.maps.map((m) => [m.id, m.players]));
      this.hud.setMaps(index.maps.map((m) => ({ id: m.id, label: `${m.label} (${m.players})` })), this.mapInfo?.id ?? null);
    } catch (e) {
      this.diag(`map list: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** The skirmish setup screen over an empty scene. */
  async showSetup(initial?: SetupModel): Promise<void> {
    if (!this.data.isOpen) { this.showStart(); return; }
    this.startScreen.hide();
    this.endScreen.hide();
    const index = await this.data.mapIndex();
    this.mapPlayers = new Map(index.maps.map((m) => [m.id, m.players]));
    const lists = skirmishMapLists(index);
    this.setup.show(lists.official, this.lastSetup?.mapId, initial ?? this.lastSetup ?? undefined, lists.custom);
    this.hud.setMode('Skirmish setup');
  }

  /** A preview for the setup screen: the map's relief and water from the heights alone, with its start positions and the supply and tech markers EA's preview shows (`previewMarks`). */
  private async previewOf(mapId: string): Promise<{ image: MinimapImage; starts: { x: number; y: number }[]; marks: PreviewMarks } | null> {
    const loaded = await this.data.loadMap(mapId, false);
    const img = await decodePng(await loaded.mapPack.read(loaded.map.heights));
    const grey = new Uint8Array(img.width * img.height);
    for (let i = 0; i < grey.length; i++) grey[i] = (img.data as Uint8Array)[i * img.channels] as number;
    const g = loaded.map.grid;
    const image = bakeMinimap({ map: loaded.map, heights: grey, cells: new Uint16Array((g.samplesX - 1) * (g.samplesY - 1) * 4), slotImages: [] }, 180);
    const kinds = new Map<string, readonly string[]>();
    for (const e of (this.rulesFiles?.['objects']?.entries ?? []) as { id: string; kinds?: string[] }[]) kinds.set(e.id, e.kinds ?? []);
    return { image, starts: loaded.map.startPositions.map((p) => ({ x: p[0], y: p[1] })), marks: previewMarks(loaded.map.objects, (t) => kinds.get(t)) };
  }

  /**
   * Ends the match's art retry lifetime: its timers stop and `skinEpoch` drops the answers still in flight, so none of them reaches the next match. Called when a
   * match is left (`leaveGame`), when a start fails in the App's own setup (`setupFailed`), and when the 2050 shell's start does (ui/theme2050/shell.ts).
   */
  endArtRetries(): void {
    this.skinsLive = false;
    this.skinEpoch++;
    this.skinRetries.clear();
  }

  /**
   * Ways to win: the person gives up (the 2050 Escape menu's Surrender, once confirmed): the `surrender` command for the local player. Only in a live match that is not decided for them;
   * the sim also ignores it from a player already out and after the game is over.
   */
  surrender(): void {
    if (!this.skirmishLive || this.lastOutcome !== null) return;
    this.client.command({ type: 'surrender', player: LOCAL });
  }

  private setupFailed(e: unknown): void {
    const message = e instanceof Error ? e.message : String(e);
    this.diag(`skirmish: ${message}`);
    console.error(`skirmish could not start: ${message}`);
    // a start that failed after its art began has no match to retry for
    this.endArtRetries();
    this.setup.busy(null);
    // a RangeError here is the setup's own words about what to change
    this.hud.say(e instanceof RangeError ? `Could not start: ${message}` : 'The game could not start. Try again, or pick another map. If it keeps happening, reload the page.', 8000);
  }

  private async returnToSetup(): Promise<void> {
    this.leaveGame();
    await this.showSetup();
  }

  /** The quit menu's Exit (`exitQuitMenu`, QuitMenu.cpp:140-161): the game ends and the shell shows this game's main menu (and with it the front door's "Change game"). */
  returnToMenu(): void {
    this.leaveGame();
    this.setup.hide();
    this.showStart();
  }

  private stopReplayScene(): void {
    this.leaveGame();
    this.gameStart = null;
    this.pendingStart = null;
    this.lastGame = null;
    this.endScreen.hide();
    this.tuning.close();
    this.clearSelection();
    this.endPlacement();
    this.replayView = LOCAL;
  }

  private resetReplayPresentation(): void {
    this.lookHost.setMap(this.replayLookMap);
    this.effects.update(Infinity);
    this.domeLayer?.dispose();
    this.domeLayer = null;
    this.tellLayers?.tells.dispose();
    this.tellLayers?.crowd.dispose();
    this.tellLayers = null;
    this.powerLayer?.layer.dispose();
    this.powerLayer = null;
    this.units?.sync([], this.syncOptions(0));
    this.audio.stopLoops();
    this.loopTracker?.reset();
    this.shaker = new CameraShaker();
    this.pings = [];
    this.brownedOut = false;
    for (const node of this.hud.root.querySelectorAll('.float-text')) node.remove();
  }

  leaveGame(): void {
    this.skirmishLive = false;
    this.clearSelection();
    this.clearBar();
    // the match's art retries stop with it: no timer of it fires after the return to the menu or setup
    this.endArtRetries();
    this.audio.stopLoops();
    this.loopTracker?.reset();
    this.movementLoops = null;
    this.endTargeting();
    this.powerUi.reset();
    this.controlBar.root.hidden = true;
    // a message of the match ("You took the Solar Tower") must not stay over the menu or the campaign list
    this.hud.say('', 0);
    this.hud.setSkirmishLayout(false);
    this.client.pause();
    this.units?.sync([], this.syncOptions(0));
    this.shroud?.setEnabled(false);
    this.applyAtmosphere(false); // the menu's backdrop is drawn as it always was
    this.audio.setAtmosphere(null);
  }

  /**
   * A base-building skirmish on a stock map (plan 6.12 step 5, 6.13): the map drawn by the shared renderer, the sim started with `spawnMapObjects` and
   * `startSkirmish`, the control bar live. Player 1 is the person at the keyboard; the AI slots and the colours come from the setup (Milestone 6).
   */
  async beginSkirmish(model: SetupModel, autopilot: string | null = null, resolved?: ReturnType<typeof requestOf>, opening: Opening | null = null): Promise<void> {
    const bad = problems(model);
    if (bad.length > 0) throw new RangeError(bad.join(' '));
    this.lastSetup = model;
    // a load passes the request the save was started with (its Random sides and starts were drawn then)
    const request = resolved ?? requestOf(model);
    const rules = await this.prepareRules();
    const progress = (t: string): void => { this.setup.busy(t); this.hud.setMode(`${model.mapId}: ${t}`); };
    this.setup.busy('Loading the map...');
    const loaded = await this.data.loadMap(model.mapId, true, progress);
    const input = await this.data.simMap(loaded);
    const source = fromMapPack(input);
    const terrain = createTerrain(source);
    await this.loadMapOnScreen(loaded, progress);
    this.syncLookMap(loaded);
    this.gs.setTerrain((x, y) => terrain.heightAt(x, y));
    const startOf = (n: number): { x: number; y: number } => {
      const p = input.map.startPositions[n - 1];
      return p ? { x: p[0], y: p[1] } : { x: 0, y: 0 };
    };
    this.mapInfo = { id: model.mapId, heightAt: (x, y) => terrain.heightAt(x, y), start1: startOf(request.slots[0]?.start ?? 1), start2: startOf(request.slots[1]?.start ?? 2) };
    this.hud.setMaps(null, model.mapId);
    this.hud.setMode(`${loaded.map.label} - skirmish (${this.mapLayer.stats?.instances ?? 0} scenery objects)`);
    this.clearSelection();
    this.endPlacement();
    this.setup.busy('Starting...');
    const human = request.slots[0]!;
    this.setAudioSide(human.faction);
    this.pendingStart = { kind: 'setup.skirmish', map: { id: model.mapId, label: loaded.map.label ?? model.mapId, logicHash: null }, model, request, autopilot, ...(opening === null ? {} : { prelude: opening }) };
    // "Start in progress": a new game plays its opening in the worker before the first frame (a load already has its plan: the save's)
    if (opening !== null && this.pendingRestore === null) { this.opening = opening; this.pendingRestore = freshPlan(opening.ticks, true); }
    const difficulty = autopilot === 'easy' || autopilot === 'hard' ? autopilot : autopilot === 'normal' || autopilot === 'medium' ? 'normal' : undefined;
    await this.beginGame({
      kind: 'rules', seed: opening?.seed ?? 1, files: rules, spawns: [], map: input, fromPlayer: true,
      skirmish: {
        faction: human.faction, start: human.start, opponent: { kind: 'none' }, startingCash: request.startingCash,
        ...(opening === null ? {} : { prelude: preludeOf(opening) }),
        ...(request.queueLimit === undefined ? {} : { queueLimit: request.queueLimit }),
        ...(request.noRush === undefined ? {} : { noRushTicks: noRushTicksOf(request.noRush) }),
        superweaponRestriction: SUPERWEAPON_LIMIT_2050,
        slots: request.slots.map((s) => ({ kind: s.kind, difficulty: s.difficulty, faction: s.faction, color: s.color, start: s.start, ...(s.team === undefined ? {} : { team: s.team }) })),
        ...(difficulty === undefined ? {} : { autopilot: difficulty }),
      },
      ...(matchRoster() === undefined ? {} : { roster: matchRoster() as Roster }),
    }, undefined, [], (t) => progress(t.replace(/^Playing the opening (\d+)\/(\d+)$/, (_m, at: string, of: string) => `Playing the opening ${clockOf(Number(at))} of ${clockOf(Number(of))}`)));
    this.hideSimOwnedScenery(loaded);
    this.skirmishLive = true;
    this.sendRetaliation();
    this.controlBar.root.hidden = false;
    this.hud.setSkirmishLayout(true);
    this.startScreen.hide();
    this.setup.hide();
    this.setup.busy(null);
    this.minimap.setMap(this.mapLayer.minimap, { width: this.mapSize.width, height: this.mapSize.height });
    if (opening === null) this.hud.say('Select your dozer to build. Right-click a producer to set its rally point.', 6000);
  }

  /**
   * `?fixture=skirmish` (Milestone 6, decision M6-D7): the skirmish AI's fixture plans with the real controller on the fixture map, so an AI opponent can be watched with no
   * game data. Player 1 is the person at the keyboard (or a controller under `&autopilot=<easy|normal|hard>`), player 2 an AI of `&ai=<easy|normal|hard>` (default normal).
   * Each side owns an `fx.Hq` (a structure that counts for victory) beside its start building, so a destroyed base ends the game: the fixture's other structures do not count.
   * `&cash=<n>` is the starting cash of both players (default 10000).
   */
  async beginFixtureSkirmish(params: URLSearchParams): Promise<void> {
    const level = (v: string | null): Difficulty | undefined => (v === 'easy' || v === 'hard' ? v : v === 'normal' || v === 'medium' ? 'normal' : undefined);
    const autopilot = level(params.get('autopilot'));
    const ai = level(params.get('ai')) ?? 'normal';
    const cash = Math.max(0, Math.floor(Number(params.get('cash') ?? '10000')) || 10000);
    this.hud.setMode('fixture skirmish (AI fixture plans, stand-in art)');
    this.clearSelection();
    this.endPlacement();
    this.mapLayer.clear();
    this.rulesFiles = null;
    this.pendingStart = { kind: 'fixture.skirmish', map: { id: 'fixture.skirmish', label: 'Fixture skirmish', logicHash: null }, params: params.toString() };
    await this.beginGame({
      kind: 'fixture', fixture: 'skirmish', seed: 61,
      spawns: [
        { template: 'fx.SupplyDock', owner: 0, x: 300, y: 260, yawDeg: 0 }, { template: 'fx.SupplyDock', owner: 0, x: 880, y: 1000, yawDeg: 0 },
        { template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 },
      ],
      skirmish: {
        faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: cash,
        slots: [
          { kind: 'human', difficulty: null, faction: 'fx.AiUsa', color: 2, start: 1 },
          { kind: 'ai', difficulty: ai, faction: 'fx.AiChina', color: 1, start: 2 },
        ],
        ...(autopilot === undefined ? {} : { autopilot }),
      },
    });
    this.skirmishLive = true;
    this.sendRetaliation();
    this.controlBar.root.hidden = autopilot !== undefined;
    this.hud.setSkirmishLayout(autopilot === undefined);
    this.startScreen.hide();
    this.setup.hide();
  }

  /**
   * The fixture skirmish (`beginFixtureSkirmish`) on a map a `ContentSource` supplies instead of the fixture's flat one (docs/plans/maps-2050.md MK-4): the map is drawn by the shared
   * renderer from `source.loadMap`, the sim is built on `source.mapForSim` and places the map's own objects (supply sites) and each player's start, and each side owns an `fx.Hq`
   * 80 units east of its start (the structure that counts for victory, as in the fixture skirmish). `&cash=`, `&ai=` and `&autopilot=` are those of `beginFixtureSkirmish`.
   */
  showMapIdentity(text: string, logicHash: string): void {
    // the debug readout of the map being played (`?debug`): its id, how it was made and the full `logicHash` (the identity replays and the CLI's `npm run map -- hash` agree on)
    let el = document.getElementById('map-identity');
    if (el === null) {
      el = document.createElement('div');
      el.id = 'map-identity';
      el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:50;font:11px/1.35 ui-monospace,monospace;color:#d8f0d8;background:rgba(0,0,0,.62);padding:4px 8px;border-radius:4px;pointer-events:none;max-width:96vw;word-break:break-all';
      document.body.appendChild(el);
    }
    el.hidden = !new URLSearchParams(location.search).has('debug');
    el.dataset.logicHash = logicHash;
    this.mapIdentity = { text, logicHash };
    el.textContent = `${text}\nlogicHash ${logicHash}`;
    el.style.whiteSpace = 'pre-wrap';
  }

  /**
   * The unit layer and the art templates of the game that ended go, with their meshes, materials, textures and canvases. They used to be replaced and left in the scene: each game kept its
   * whole model set (about 130 textures, 100 meshes and 90 MB of GPU memory in the 2050 game), so a page that went from game to game ran the GPU out of memory (docs/client/context-loss.md).
   */
  private dropUnits(): void {
    this.units?.sync([], this.syncOptions(0));
    this.units?.disposeAll();
    this.units = null;
    for (const t of this.skinTemplates.values()) t.dispose();
    this.skinTemplates.clear();
    this.garrisonBadges?.clear();
    this.structureBadges?.clear();
    this.factoryDoors.clear(); // a new match (ids start again): no factory has been seen
    this.madeLately = [];
  }

  /**
   * Every map load into the scene goes through here. The world still in the client is the last map's: its destructible objects (a quarry's haul trucks) would be added to the new map's
   * props as boxes, for that map has no art loaded for them, so it is forgotten first.
   */
  private loadMapOnScreen(...args: Parameters<MapLayer['load']>): ReturnType<MapLayer['load']> {
    this.client.endWorld();
    return this.mapLayer.load(...args);
  }

  /**
   * WP-4F: a map on screen with no game (the 2050 main menu's backdrop): drawn with its look and its terrain, the sim untouched. Returns the playable size in world units; the camera is
   * the caller's (`setCameraPose`).
   */
  async showBackdrop(source: ContentSource, mapId: string): Promise<{ width: number; height: number }> {
    // a game that was on screen (exit to the menu) leaves nothing on the backdrop: its units, their rings and the rally flags go with the unit layer (the next game makes a new one)
    this.clearSelection();
    this.dropUnits();
    this.rally.set([]);
    const loaded = await source.loadMap(mapId, true);
    const simMap = await source.mapForSim(mapId);
    if (!('map' in simMap)) throw new Error(`${source.label}: map ${mapId} is not a map pack`);
    const terrain = createTerrain(fromMapPack(simMap.map));
    this.backdropLoading = true; // the backdrop is lit by its look's own key light below, so no atmosphere bakes its ground
    try { await this.loadMapOnScreen(loaded); } finally { this.backdropLoading = false; }
    this.syncLookMap(loaded);
    // the objects and their shadows take the sun the ground was baked with (the look's key light), so a tree and the ridge behind it are lit from the same side; the 2050 clouds, tamed
    const key = loaded.look.lighting[loaded.look.timeOfDay]?.terrain[0];
    if (key !== undefined) aimSun(this.gs.scene, lightPosDirection(key.direction));
    this.lookHost.world.values.cloudTame = 1;
    this.gs.setTerrain((x, y) => terrain.heightAt(x, y));
    const g = loaded.map.grid;
    const size = { width: (g.samplesX - 1 - 2 * g.border) * 10, height: (g.samplesY - 1 - 2 * g.border) * 10 };
    this.bounds = { minX: 0, minY: 0, maxX: size.width, maxY: size.height };
    return size;
  }

  /** WP-4F: a camera the caller drives (null gives the camera back to the player's keys and the scroll limits). */
  private posed: CameraPose | null = null;
  setCameraPose(pose: CameraPose | null): void {
    this.posed = pose === null ? null : { ...pose };
    if (pose !== null) this.cam = { ...pose };
  }

  /** MK-10: what the map editor (apps/game/src/editor) borrows: the scene, the look uniforms, a frame hook in place of the game's, and test-play (the fixture skirmish on the edited map). */
  editorSeam(): EditorSeam {
    return {
      gs: this.gs, worldLook: this.lookHost.world, root: this.root,
      setFrameHook: (fn) => { this.editorHook = fn; this.hud.root.style.display = fn === null ? '' : 'none'; },
      beginTestPlay: (source, id, params) => this.beginFixtureSkirmishOn(source, id, params),
      endTestPlay: () => { this.leaveGame(); this.mapLayer.clear(); this.syncLookMap(null); this.hud.root.style.display = 'none'; },
      setTestPlayPaused: (paused) => this.hud.setPaused(paused, true),
    };
  }

  async beginFixtureSkirmishOn(source: ContentSource, mapId: string, params: URLSearchParams): Promise<void> {
    const level = (v: string | null): Difficulty | undefined => (v === 'easy' || v === 'hard' ? v : v === 'normal' || v === 'medium' ? 'normal' : undefined);
    const autopilot = level(params.get('autopilot'));
    const ai = level(params.get('ai')) ?? 'normal';
    const cash = Math.max(0, Math.floor(Number(params.get('cash') ?? '10000')) || 10000);
    this.hud.setMode(`loading ${mapId}...`);
    this.clearSelection();
    this.endPlacement();
    this.rulesFiles = null;
    const progress = (t: string): void => this.hud.setMode(`${mapId}: ${t}`);
    const loaded = await source.loadMap(mapId, true, progress);
    const simMap = await source.mapForSim(mapId);
    if (!('map' in simMap)) throw new Error(`${source.label}: map ${mapId} is not a map pack`);
    const input = simMap.map;
    const terrain = createTerrain(fromMapPack(input));
    await this.loadMapOnScreen(loaded, progress);
    this.syncLookMap(loaded);
    this.gs.setTerrain((x, y) => terrain.heightAt(x, y));
    const startOf = (n: number): { x: number; y: number } => {
      const p = input.map.startPositions[n - 1];
      return p ? { x: p[0], y: p[1] } : { x: 0, y: 0 };
    };
    // the map editor's test-play setup names who plays where (`slots`, editor/testPlaySlots.ts); without it, you at start 1 against an AI at start 2
    const slots = params.has('slots')
      ? (await import('./editor/testPlaySlots')).decodeTestSlots(params.get('slots') ?? '', input.map.startPositions.length, ['fx.AiUsa', 'fx.AiChina'])
      : [{ start: 1, who: 'you' as const, side: 'fx.AiUsa', color: 2 }, { start: 2, who: 'ai' as const, side: 'fx.AiChina', color: 1 }];
    const first = slots[0] as (typeof slots)[number];
    this.mapInfo = { id: mapId, heightAt: (x, y) => terrain.heightAt(x, y), start1: startOf(first.start), start2: startOf(slots[1]?.start ?? 2) };
    this.hud.setMaps(null, mapId);
    this.hud.setMode(`${loaded.map.label} - fixture skirmish on a generated map (stand-in art)`);
    const hq = (owner: number, start: number): { template: string; owner: number; x: number; y: number; yawDeg: number } => ({ template: 'fx.Hq', owner, x: startOf(start).x + 80, y: startOf(start).y, yawDeg: 0 });
    await this.beginGame({
      kind: 'fixture', fixture: 'skirmish', seed: 61, map: input,
      spawns: slots.map((sl, i) => hq(i + 1, sl.start)),
      skirmish: {
        faction: first.side, start: first.start, opponent: { kind: 'none' }, startingCash: cash,
        slots: slots.map((sl, i) => (i === 0 && (sl.who === 'you' || autopilot !== undefined)
          ? { kind: 'human' as const, difficulty: null, faction: sl.side, color: sl.color, start: sl.start }
          : { kind: 'ai' as const, difficulty: ai, faction: sl.side, color: sl.color, start: sl.start })),
        ...(autopilot === undefined ? {} : { autopilot }),
      },
    });
    this.hideSimOwnedScenery(loaded);
    this.skirmishLive = true;
    this.sendRetaliation();
    this.controlBar.root.hidden = autopilot !== undefined;
    this.hud.setSkirmishLayout(autopilot === undefined);
    this.startScreen.hide();
    this.setup.hide();
    this.minimap.setMap(this.mapLayer.minimap, { width: this.mapSize.width, height: this.mapSize.height });
  }

  /**
   * A skirmish on a native game's own ruleset (the 2050 game, docs/plans/two-paths.md TP4/TP5): the ruleset comes from `source.buildRules()` (the game's packs, not an importer), the map
   * from `source`, the sides from the game's manifest and that ruleset's factions. The person at the keyboard is start 1 as `?side=`, and every other start is an AI: the first
   * of `?opponent=` (default: the first side of another army), the next of the person's side, and so on. `&ai=`, `&autopilot=` and `&cash=` are those of `beginFixtureSkirmish`.
   * `setup` (WP-4F, the 2050 skirmish setup) names every slot instead (the human first), the start money and the build queue size, and hears the load's progress.
   */
  async beginRulesSkirmishOn(source: ContentSource, mapId: string, params: URLSearchParams, setup?: RulesSkirmishSetup): Promise<void> {
    const replay = this.replays.recording;
    if ((setup?.replay === true) !== (replay !== null)) throw new Error('Replay opening was cancelled.');
    const checkReplay = (): void => {
      if (replay !== null && this.replays.recording !== replay) throw new Error('Replay opening was cancelled.');
    };
    const level = (v: string | null): Difficulty | undefined => (v === 'easy' || v === 'hard' ? v : v === 'normal' || v === 'medium' ? 'normal' : undefined);
    const autopilot = level(params.get('autopilot') === 'easiest' ? 'easy' : params.get('autopilot')); // the sim has no Easiest: an autopilot plays Easy's AI
    const ai: AiLevel = params.get('ai') === 'easiest' ? 'easiest' : level(params.get('ai')) ?? 'normal'; // `ai=easiest` is the 2050 game's own level
    const cash = setup?.startingCash ?? (Math.max(0, Math.floor(Number(params.get('cash') ?? '10000')) || 10000));
    this.hud.setMode(`loading ${mapId}...`);
    this.clearSelection();
    this.endPlacement();
    await loadRosters(this.content);
    const rules = await source.buildRules();
    this.rulesFiles = rules;
    configureSides(sideTable(this.content.sides, factionRowsOf(rules['factions']?.entries ?? [])));
    this.names = new Map();
    for (const kind of ['objects', 'upgrades', 'sciences'] as const) {
      for (const e of (rules[kind]?.entries ?? []) as { id: string; label?: string | null }[]) if (e.label) this.names.set(e.id, e.label);
    }
    // a game with its own strings (the native 2050 ruleset): the buttons carry their names and tooltips, not raw ids
    if (source.ui !== null) this.applyUiDocs(source.ui);
    const progress = (t: string): void => { this.hud.setMode(`${mapId}: ${t}`); setup?.progress?.(t); };
    const loaded = await source.loadMap(mapId, true, progress);
    const simMap = await source.mapForSim(mapId);
    if (!('map' in simMap)) throw new Error(`${source.label}: map ${mapId} is not a map pack`);
    const input = simMap.map;
    const terrain = createTerrain(fromMapPack(input));
    checkReplay();
    await this.loadMapOnScreen(loaded, progress);
    checkReplay();
    this.syncLookMap(loaded, replay !== null);
    this.gs.setTerrain((x, y) => terrain.heightAt(x, y));
    const startOf = (n: number): { x: number; y: number } => {
      const p = input.map.startPositions[n - 1];
      return p ? { x: p[0], y: p[1] } : { x: 0, y: 0 };
    };
    const archiveStart = replay?.start ?? this.pendingStart;
    const mapDoc = input.map as typeof input.map & { schema?: string };
    const canRecord = this.content.id === '2050' && archiveStart?.kind === '2050.skirmish' && archiveStart.map.logicHash !== null && mapDoc.schema === 'gen.map/4';
    let mapHash: string | undefined;
    if (canRecord || replay !== null) {
      // Check the exact inputs the worker will see; bridge definitions live outside map.json.
      if (mapDoc.schema !== 'gen.map/4') throw new Error('This replay map format is not supported.');
      const { logicHashOf, sha256Hex, sortedJson } = await import('@threat-command/mapkit');
      const logic = await logicHashOf(mapDoc as MapV4, input.heights, input.cliffs);
      if (replay !== null && logic !== replay.start.map.logicHash) throw new Error('The map of this replay has changed and cannot be played.');
      mapHash = await sha256Hex(new TextEncoder().encode(`${logic}\n${sortedJson(input.roads ?? null)}`));
    }
    checkReplay();
    let slots: SkirmishSlotSetup[];
    if (setup !== undefined) slots = setup.slots;
    else {
      const mine = sideFromParam(params.get('side'));
      const theirs = params.has('opponent') ? sideFromParam(params.get('opponent')) : otherSide(mine);
      slots = nativeSlots(input.map.startPositions.length, sideInfo(mine).faction, sideInfo(theirs).faction)
        .map((sl) => (sl.human ? { kind: 'human' as const, difficulty: null, faction: sl.faction, color: sl.color, start: sl.start } : { kind: 'ai' as const, difficulty: ai, faction: sl.faction, color: sl.color, start: sl.start }));
      // `&general=` names the person's general on this start too (QA); the setup-screen start carries its slots' own
      const general = generalFromParam(params.get('general'), sideInfo(mine).faction, activeContentSet().generals);
      if (general !== null) slots[0] = { ...(slots[0] as SkirmishSlotSetup), general };
    }
    slots = replay?.finish.setup.skirmish.slots ?? slots;
    const human = slots[0]!;
    this.mapInfo = { id: mapId, heightAt: (x, y) => terrain.heightAt(x, y), start1: startOf(human.start), start2: startOf(slots[1]?.start ?? 2) };
    this.hud.setMaps(null, mapId);
    this.hud.setMode(`${loaded.map.label} - ${source.label}`);
    this.setAudioSide(human.faction);
    const decor = this.altSkins === null ? null : await readMapDecor(loaded.mapPack, loaded.map.heights);
    const preload = await this.preloadMatchArt(rules as never, slots, loaded.map.objects.map((o) => o.object), progress);
    if (decor !== null) coreFeed.want(slots.map((sl) => sl.faction), [...loaded.map.objects.map((o) => o.object), ...decor.map((d) => `u2050.prop.${d.template}`)]);
    setup?.progress?.('Starting the game');
    checkReplay();
    if (replay !== null) {
      const { seed, skirmish, roster, overlays, rulesPack } = replay.finish.setup;
      await this.beginGame({ kind: 'rules', seed, files: rules, spawns: [], map: input, skirmish,
        ...(roster === undefined ? {} : { roster }), ...(overlays === undefined ? {} : { overlays }), ...(rulesPack === undefined ? {} : { rulesPack }),
      }, undefined, preload, progress, { replay, mapHash: mapHash as string });
      checkReplay();
      this.hideSimOwnedScenery(loaded);
      this.startLight2050();
      this.minimap.setMap(this.mapLayer.minimap, { width: this.mapSize.width, height: this.mapSize.height });
      return;
    }
    // A new in-progress game plays its opening before the first frame; a replay instead plays it on its timeline.
    if (setup?.prelude !== undefined && this.pendingRestore === null) { this.opening = setup.prelude; this.pendingRestore = freshPlan(setup.prelude.ticks, true); }
    const newMatch = this.pendingRestore === null || this.pendingRestore.fresh === true;
    await this.beginGame({
      kind: 'rules', seed: setup?.prelude?.seed ?? setup?.seed ?? 61, files: rules, spawns: [], map: input, fromPlayer: true,
      skirmish: {
        ...rulesSkirmishOf({ slots, startingCash: cash, modes: activeContentSet().modes, generals: activeContentSet().generals, ...(setup?.queueLimit === undefined ? {} : { queueLimit: setup.queueLimit }), ...(setup?.noRush === undefined ? {} : { noRush: setup.noRush }), ...(setup?.prelude === undefined ? {} : { prelude: setup.prelude }), ...(setup?.superweaponRestriction === undefined ? {} : { superweaponRestriction: setup.superweaponRestriction }), ...(setup?.noSuperweapons === true ? { noSuperweapons: true } : {}), ...(setup?.victoryMode === undefined ? {} : { victoryMode: setup.victoryMode }), ...(setup?.mission === undefined ? {} : { mission: setup.mission }) }),
        ...(autopilot === undefined ? {} : { autopilot }),
        ...(autopilot !== undefined && params.get('autopilotHuman') === '1' ? { autopilotHuman: true } : {}), // QA: the autopilot plays the slot while it stays a human player (and keeps its assist)
      },
      ...(matchRoster() === undefined ? {} : { roster: matchRoster() as Roster }),
    }, undefined, preload, progress, mapHash === undefined ? undefined : { mapHash });
    this.hideSimOwnedScenery(loaded);
    this.startLight2050(); // only the 2050 game starts here; Zero Hour keeps the studio light and its maps' own
    this.skirmishLive = true;
    // the local player's own mode, once, from the setup's local slot and nothing else (a mode is hidden from opponents)
    const modeCue = newMatch ? ownModeCue(human as { mode?: unknown }) : null; // `mode` is the setup slot's hero mode (the core lane's P5); until a slot carries one there is no cue
    if (modeCue !== null) this.sound([modeCue]);
    this.sendRetaliation();
    this.controlBar.root.hidden = autopilot !== undefined;
    this.hud.setSkirmishLayout(autopilot === undefined);
    this.startScreen.hide();
    this.setup.hide();
    this.minimap.setMap(this.mapLayer.minimap, { width: this.mapSize.width, height: this.mapSize.height });
  }

  /**
   * `?game=2050&scenario=<id>`: a scenario of the game's own ruleset played where a person can watch it, with the game's art, sounds and HUD. The sim worker runs the scenario at full speed
   * and plays its ticks back at the game's pace (`SimSetup.scenario`); the result, when the last tick is shown, is `window.__scenarioResult` and the HUD's scenario panel, as for a
   * Zero Hour scenario. `mapId` is a map of `source` to draw it on (a scenario that names a map by `{ ref }`); without one the ground is the plain stand-in of a synthetic map.
   * The sides are the scenario's players, the first being the one the page looks as; the order bar is hidden, since the scenario gives the orders.
   */
  async beginScenarioOn(source: ContentSource, given: ScenarioWatch, mapId: string | null, art?: ThemedArt): Promise<void> {
    let watch = given;
    this.hud.setMode(`scenario ${watch.id}`);
    this.clearSelection();
    this.endPlacement();
    await loadRosters(this.content);
    const rules = await source.buildRules();
    this.rulesFiles = rules;
    configureSides(sideTable(this.content.sides, factionRowsOf(rules['factions']?.entries ?? [])));
    this.names = new Map();
    for (const kind of ['objects', 'upgrades', 'sciences'] as const) {
      for (const e of (rules[kind]?.entries ?? []) as { id: string; label?: string | null }[]) if (e.label) this.names.set(e.id, e.label);
    }
    // the 2050 theme's art when the page brings it (the shortcut column and the promotion cards draw the power renders, as in the shell's game), else the source's labelled tiles
    if (art !== undefined) this.applyArt(art.book, art.images);
    else if (source.ui !== null) this.applyUiDocs(source.ui);
    const progress = (t: string): void => this.hud.setMode(`${watch.id}: ${t}`);
    const scenario = parseScenario(watch.text).scenario;
    if (!scenario) throw new Error(`scenario ${watch.id} is not a valid scenario file`);
    // a scenario names its roster by file path (content/rosters/<stem>.json); the page has loaded the content set's rosters at boot
    const rosters: Record<string, Roster> = {};
    if (typeof scenario.roster === 'string') { const r = rosterByStem(scenario.roster.replace(/^.*\//, '').replace(/\.json$/, '')); if (r !== undefined) rosters[scenario.roster] = r; }
    if (Object.keys(rosters).length > 0) watch = { ...watch, rosters };
    const slots: SkirmishSlotSetup[] = scenario.players.map((p, i) => ({ kind: 'human' as const, difficulty: null, faction: p.faction, color: p.color ?? i + 1, start: i + 1 }));
    let loaded: Awaited<ReturnType<ContentSource['loadMap']>> | null = null;
    let input: MapPackInput | undefined;
    if (mapId !== null) {
      loaded = await source.loadMap(mapId, true, progress);
      const simMap = await source.mapForSim(mapId);
      if (!('map' in simMap)) throw new Error(`${source.label}: map ${mapId} is not a map pack`);
      input = simMap.map;
      const terrain = createTerrain(fromMapPack(input));
      await this.loadMapOnScreen(loaded, progress);
      this.syncLookMap(loaded);
      this.gs.setTerrain((x, y) => terrain.heightAt(x, y));
      this.mapInfo = { id: mapId, heightAt: (x, y) => terrain.heightAt(x, y), start1: { x: 0, y: 0 }, start2: { x: 0, y: 0 } };
      this.hud.setMaps(null, mapId);
    } else {
      this.mapLayer.clear();
      this.gs.setTerrain(() => 0);
    }
    this.setAudioSide(slots[0]?.faction ?? '');
    // the art of what the scenario places (and of the map's own objects) is downloaded and built on the load screen, as a skirmish's is: the first frame shows the real models, not stand-ins
    const placed = scenarioArtTemplates(scenario.objects, loaded === null ? [] : loaded.map.objects);
    const preload = await this.preloadMatchArt(rules as never, [], placed, progress);
    const done = this.client.scenarioDone(watch.id);
    await this.beginGame({ kind: 'rules', seed: scenario.seed, files: rules, spawns: [], ...(input === undefined ? {} : { map: input }), scenario: watch }, undefined, preload, progress);
    if (loaded !== null) this.hideSimOwnedScenery(loaded);
    this.startLight2050();
    this.skirmishLive = true;
    this.controlBar.root.hidden = true;
    this.hud.setSkirmishLayout(false);
    this.hud.setMode(`scenario ${watch.id}`);
    this.hud.showScenario(`${watch.id}: playing...`, []);
    this.startScreen.hide();
    this.setup.hide();
    if (loaded !== null) this.minimap.setMap(this.mapLayer.minimap, { width: this.mapSize.width, height: this.mapSize.height });
    bootGate.shellVisible(); // the scenario is on display: the boot splash goes now, not after the whole playback
    const result = await done;
    const r = describeScenario(result);
    this.hud.showScenario(r.headline, r.lines);
    (window as unknown as { __scenarioResult?: unknown }).__scenarioResult = result;
  }

  /**
   * `?fixture=gla` (GLA milestone, WP-D): the GLA fixture with its stand-in modules, so the GLA client (the tunnel panel, the disguise, the hole labels, the cursors, the bar without a
   * power meter) can be watched with no game data. Player 1 is GLA, player 2 the USA fixture side; a neutral tank stands for an unmanned vehicle.
   */
  async beginFixtureGla(): Promise<void> {
    this.hud.setMode('fixture GLA (stand-in modules, stand-in art)');
    this.clearSelection();
    this.endPlacement();
    this.mapLayer.clear();
    this.rulesFiles = null;
    const at = (template: string, owner: number, x: number, y: number) => ({ template, owner, x, y, yawDeg: 0 });
    await this.beginGame({
      kind: 'fixture', fixture: 'gla', seed: 7,
      spawns: [
        at('fxg.GlaCC', 1, 300, 300), at('fxg.TunnelA', 1, 420, 300), at('fxg.TunnelB', 1, 760, 520),
        at('fxg.Rebel', 1, 400, 360), at('fxg.Rebel', 1, 420, 360), at('fxg.Rebel', 1, 440, 360), at('fxg.Terrorist', 1, 460, 360), at('fxg.Hijacker', 1, 480, 360), at('fxg.Saboteur', 1, 500, 360),
        at('fxg.Worker', 1, 340, 400), at('fxg.BombTruck', 1, 560, 560), at('fxg.RealBike', 1, 620, 400), at('fxg.Bus', 1, 700, 330),
        at('fxg.Barracks', 1, 300, 520), at('fxg.HoleBarracks', 1, 220, 440), at('fxg.Salvager', 1, 600, 470), at('fxg.SalvageCrate', 1, 660, 470),
        at('fxg.Radio', 2, 560, 700), at('fx.Tank', 2, 1100, 800), at('fx.Tank', 0, 640, 700),
      ],
    }, { x: 520, y: 480 });
    this.skirmishLive = true;
    this.controlBar.root.hidden = false;
    this.hud.setSkirmishLayout(true);
    this.startScreen.hide();
    this.setup.hide();
  }

  /**
   * The M4 sandbox on a stock map (`?map=<id>&armies=1`, or the top bar's map list): a USA force at start position 1 under the
   * player's control and China on guard at start position 2.
   */
  async beginArmies(mapId: string): Promise<void> {
    const rules = await this.prepareRules();
    this.hud.setMode(`loading ${mapId}...`);
    const loaded = await this.data.loadMap(mapId, true, (t) => this.hud.setMode(`${mapId}: ${t}`));
    const input = await this.data.simMap(loaded);
    const source = fromMapPack(input);
    const terrain = createTerrain(source);
    const spawns = skirmishSpawns(source, terrain);
    await this.loadMapOnScreen(loaded, (t) => this.hud.setMode(`${mapId}: ${t}`));
    this.syncLookMap(loaded);
    this.gs.setTerrain((x, y) => terrain.heightAt(x, y));
    const s1 = source.waypoints.find((w) => w.name === 'player1Start')?.pos ?? { x: 0, y: 0 };
    const s2 = source.waypoints.find((w) => w.name === 'player2Start')?.pos ?? { x: 0, y: 0 };
    this.mapInfo = { id: mapId, heightAt: (x, y) => terrain.heightAt(x, y), start1: { x: s1.x, y: s1.y }, start2: { x: s2.x, y: s2.y } };
    this.hud.setMaps(null, mapId);
    this.hud.setMode(`${loaded.map.label} (${this.mapLayer.stats?.instances ?? 0} objects, ${this.mapLayer.stats?.ms ?? 0} ms)`);
    this.clearSelection();
    this.skirmishLive = false;
    this.endTargeting();
    this.powerUi.reset();
    this.controlBar.root.hidden = true;
    this.hud.setSkirmishLayout(false);
    this.startScreen.hide();
    this.setup.hide();
    await this.beginGame({ kind: 'rules', seed: 1, files: rules, spawns, map: input }, { x: s1.x, y: s1.y });
    this.hideSimOwnedScenery(loaded);
  }

  /**
   * The map's structures, supply sources and units are sim objects the unit layer draws with their own art (and removes when they die); the scenery layer drew them
   * too, as static copies that would stay behind when one is destroyed. So each placement the sim took over is hidden in the scenery (`SPAWN_KINDS`, as `spawnMapObjects`).
   */
  private hideSimOwnedScenery(loaded: LoadedMap): number {
    let hidden = 0;
    for (const o of loaded.map.objects) {
      const info = this.client.catalog.get(o.object);
      if (info === undefined || !SPAWN_KINDS.some((k) => info.kinds.includes(k))) continue;
      const g = info.geometry;
      hidden += this.mapLayer.hideScenery({ center: { x: o.position[0], y: o.position[1] }, halfX: g.majorRadius, halfY: g.minorRadius, yaw: o.angle });
    }
    return hidden;
  }

  // ── mods (docs/plans/mod-app.md 3.6) ─────────────────────────────────────

  /** For a refused load (save/saveService.ts): the mod this page's last start took, when it changes anything. */
  modOn(): string | null {
    const { label, changes } = modsInGameOf(this.modInForce, null, { tracksSaved: false });
    return changes > 0 ? label : null;
  }

  /** What the options screens and the Mod Units tooltip say about the game's mod. */
  private modsStatus(): ReturnType<typeof statusOf> {
    return statusOf(this.modsRead, this.content.label, this.modsDisabled(), false);
  }

  private modsDisabled(): boolean { return typeof location !== 'undefined' && modsOff(location.search); }

  private notifyMods(): void { for (const l of [...this.modListeners]) l(); }

  /** The HUD stack chip names the active mod ("Mod: Cheap tanks"); a stack the tuning panel built keeps its own label. */
  private chipLabel(label: string): string {
    const mod = this.modsRead !== null && this.modsRead.ok ? this.modsRead.label : null;
    return mod !== null && label === mod && this.modInForce.length > 0 ? `Mod: ${label}` : label;
  }

  /** Reads the saved mod (the options screens say what the next game plays). */
  private async refreshMods(): Promise<ModsRead | null> {
    if (this.modsDisabled()) { this.notifyMods(); return null; }
    try {
      this.modsRead = await readMods(this.modStore, this.content.id, this.content.layout.rules);
    } catch (e) {
      this.diag(`mods: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.notifyMods();
    return this.modsRead;
  }

  /**
   * The mod app saved (solar.io, 2026-11-15, Q4): refresh what the options screens and the HUD chip say, and tell a running real skirmish that the edit plays from the next game.
   * A running game is never changed by a mod edit: nothing is sent to the sim.
   */
  private async onModsSaved(): Promise<void> {
    if (this.modsDisabled()) return;
    const read = await this.refreshMods();
    if (read === null || !this.skirmishLive || !this.liveModsGame) return;
    const notice = modsSavedNotice(read, this.modInForce);
    if (notice !== null) this.hud.say(notice, 8000);
  }

  /** True while the running game is a real skirmish that took its start stack from the saved mod (scenarios and QA scenes never compare with it). */
  private liveModsGame = false;

  /**
   * A real skirmish start reads the saved mod (docs/plans/mod-app.md 3.6): `setup.overlays` is the active profile's overlay, or `[]` for Vanilla. Anything with explicit overlays (the
   * tuning panel's restart), anything not marked `fromPlayer` (scenarios, fixtures, QA scenes) and `?mods=off` is left as it is. A mod that cannot be read or made for another game
   * asks the player: Start Vanilla, or Open mod app (the start is cancelled).
   */
  private async withMods(setup: SimSetup, fromPlayer: boolean): Promise<SimSetup> {
    const withPack: SimSetup = setup.kind === 'rules' ? { ...setup, rulesPack: this.content.layout.rules } : setup;
    this.liveModsGame = false;
    if (!fromPlayer || withPack.overlays !== undefined || this.modsDisabled()) {
      this.modInForce = withPack.overlays ?? [];
      return withPack;
    }
    const read = await this.refreshMods();
    if (read === null) return withPack;
    if (!read.ok) {
      const choice = await showRefuseDialog(this.root, { label: read.label, message: read.message });
      if (choice === 'open') { this.mods_open(); throw new Error('The start was cancelled: fix the mod in the mod app, then start again.'); }
      this.modInForce = [];
      return { ...withPack, overlays: [] };
    }
    this.liveModsGame = true;
    this.modInForce = read.stack;
    return { ...withPack, overlays: read.stack };
  }

  private mods_open(): void { window.open(modsUrl(location.search, this.content.id), modsTab(this.content.id)); }

  private async beginGame(given: SimSetup & { fromPlayer?: true }, focus?: { x: number; y: number }, preload: readonly string[] = [], progress?: (t: string) => void, archive?: { mapHash: string; replay?: ReplayRecord }): Promise<void> {
    const replay = archive?.replay;
    const checkReplay = (): void => {
      if ((replay ?? null) !== this.replays.recording) throw new Error('This replay launch is no longer active.');
    };
    checkReplay();
    this.clearMovementAudio();
    this.movementLoops = null;
    this.quality.noteLoad(performance.now()); // a game started or loaded in a page that already ran one: its loading hitches are not load (the page's own start grace ended long ago)
    const fromPlayer = given.fromPlayer === true;
    const bare: SimSetup & { fromPlayer?: true } = { ...given };
    delete bare.fromPlayer; // a page-side mark: the worker never sees it
    let setup = replay === undefined ? await this.withMods(bare, fromPlayer) : bare;
    checkReplay();
    if (replay !== undefined) { this.liveModsGame = false; this.modInForce = setup.overlays ?? []; }
    this.lastGame = replay === undefined ? { setup, ...(focus ? { focus } : {}) } : null;
    this.gameStart = replay === undefined ? this.pendingStart : null;
    this.pendingStart = null;
    const restore = replay === undefined ? this.pendingRestore : null;
    this.pendingRestore = null;
    const recording = archive !== undefined && replay === undefined && this.gameStart !== null
      ? { id: typeof this.gameStart.replayMatchId === 'string' ? this.gameStart.replayMatchId : crypto.randomUUID(), mapHash: archive.mapHash } : undefined;
    if (this.gameStart !== null && recording !== undefined) this.gameStart = { ...this.gameStart, replayMatchId: recording.id };
    if (restore === null && replay === undefined) this.saves.gameStarted();
    const opening = restore?.fresh === true ? this.opening : null;
    this.opening = null;
    this.endScreen.hide();
    this.endShown = false;
    this.overShown = false;
    this.lastOutcome = null;
    this.ownDefeat = null;
    this.pings = [];
    this.groups.clear();
    this.endTargeting();
    this.powerUi.reset();
    this.planBadge = null;
    this.resetMatchNotices();
    this.hoverId = null;
    this.cueLog.length = 0;
    let ready: Awaited<ReturnType<SimClient['init']>>;
    try {
      ready = await this.client.init(setup, restore ?? undefined, replay === undefined ? undefined : { tape: replay.finish.tape, mapHash: archive!.mapHash }, recording);
    } catch (e) {
      // the sim refused the saved mod (a renamed unit, a field that no longer exists): the player decides, the game never starts on a half-applied mod
      if (!(fromPlayer && this.liveModsGame && isOverlayRefusal(e))) throw e;
      const choice = await showRefuseDialog(this.root, { label: this.modsRead !== null && this.modsRead.ok ? this.modsRead.label : null, message: firstIssues((e as Error).message) });
      if (choice === 'open') { this.mods_open(); throw new Error('The start was cancelled: fix the mod in the mod app, then start again.'); }
      this.liveModsGame = false;
      this.modInForce = [];
      setup = { ...setup, overlays: [] };
      this.lastGame = { setup, ...(focus ? { focus } : {}) };
      ready = await this.client.init(setup, restore ?? undefined, undefined, recording);
    }
    checkReplay();
    // again: while the worker built the new world, the frame loop still read the last match's state and could say its news (a promotion at its rank) over this one
    this.resetMatchNotices();
    this.tuning.worldStarted(setup.overlays ?? []);
    this.modded = isModded(setup.overlays ?? [], restore?.log);
    // the HUD's mod chip and the options read the stack this world started on
    this.notifyMods();
    this.skirmishPlayers = ready.skirmish?.players ?? [];
    this.tapUi.setFaction(factionLookOf(this.skirmishPlayers.find((p) => p.player === LOCAL)?.faction ?? null));
    this.towUi.setFaction(factionLookOf(this.skirmishPlayers.find((p) => p.player === LOCAL)?.faction ?? null));
    this.noRushTicks = ready.skirmish?.noRushTicks ?? null;
    this.noRushSeen = false;
    this.holdSeen = undefined;
    this.bounds = { minX: 0, minY: 0, maxX: ready.map.width, maxY: ready.map.height };
    this.mapSize = ready.map;
    const at = ready.skirmish?.focus ?? focus;
    // EA starts at the highest allowed camera (`W3DView::setZoomToDefault`: "default zoom has to be max, otherwise players will just zoom to max always")
    this.posed = null;
    // ...but inside the scroll limits, on the start: the highest zoom at which the start can be centred (`openingCamera`)
    const open = at ?? { x: ready.map.width * 0.4, y: ready.map.height * 0.45 };
    this.cam = openingCamera(open, this.bounds, this.gs.camera.fov, this.gs.width / Math.max(1, this.gs.height), this.zoomRange, 0, this.cameraReach);
    if (!setup.map) {
      this.gs.setMap(ready.map.width, ready.map.height);
      this.mapLayer.clear();
      this.mapInfo = null;
      this.lookHost.setMap(null);
    }
    this.minimap.setMap(this.mapLayer.minimap, { width: ready.map.width, height: ready.map.height });
    this.applyLookCamera();
    const freeze = this.look.freeze ?? (this.look.bench ? BENCH_TICK : null);
    if (freeze !== null && replay === undefined) this.client.freezeAt(freeze);
    this.dropUnits();
    this.units = new UnitLayer(this.gs.scene, this.client.catalog, this.colorOf);
    this.units.expectSkins = this.skinsOpen;
    this.units.offlineFlicker = this.altSkins !== null; // an unpowered structure is dark in both games; the faint flicker is the 2050 look
    this.units.hiddenCue = this.altSkins !== null; // the 2050 cue over the player's own hidden stealth units; Zero Hour keeps EA's shimmer alone
    this.units.garrisonPipRow = !this.objectives2050; // Zero Hour keeps EA's pip row; the 2050 game draws its owner badge instead (below)
    this.garrisonBadges?.clear();
    this.garrisonBadges = this.objectives2050 ? (this.garrisonBadges ?? new GarrisonBadges(this.gs.scene)) : null;
    this.structureBadges?.clear();
    this.structureBadges = this.objectives2050 ? (this.structureBadges ?? new StructureBadges(this.gs.scene)) : null;
    this.missionAreas.badges = () => { const m = this.gs.transform(); return this.structureBadges?.onScreen((x, y, z) => projectToScreen(m, x, y, z, this.gs.width, this.gs.height)) ?? []; };
    // a map structure wears its own badge, so its stand-in (while it has no art) takes no kind icon over it
    if (this.objectives2050) for (const [id, info] of this.client.catalog) if (info.objective !== undefined) this.units.markOwnBadge(id);
    this.units.procedural = this.altSkins !== null;// the engine-side death, damage and construction looks are for art that has none of its own (the 2050 release)
    this.units.modelFit = this.altSkins !== null; // the 2050 art fits its own footprint: bars and rings follow the model; Zero Hour keeps EA's rule
    this.units.selectionRings = this.altSkins !== null; // Zero Hour marks a selection with the health bar alone, as EA does; the 2050 game keeps its thin rings
    this.units.pendingStandIns = this.altSkins !== null; // art on its way shows a neutral stand-in, not a dark footprint
    for (const t of this.altSkins?.noModel ?? []) this.units.markNoModel(t); // helper objects the ruleset says draw nothing: no stand-in for them either
    this.wireVeteranIcons();
    this.shroud ??= new ShroudLayer(this.gs.scene, this.gs.camera, this.gs.engine);
    this.shroud.setSamples(this.qualitySamples);
    this.shroud.setEnabled(replay !== undefined || this.fogOn);
    const env = this.env2050();
    this.applyPostLook();
    this.shroud.setLit(env?.has('lit') === true ? env.lit : null); // the lit map of the environment look proof: unexplored ground dimmed instead of black (the sim still hides what stands on it)
    this.minimap.setLitFog(env?.has('lit') === true ? env.lit : null);
    this.lookHost.world.values.cloudTame = env?.has('clouds') === true ? 1 : 0; // the tamed 2050 clouds of the proof; 0 (EA's clouds, unchanged) in Zero Hour
    this.skinRequested.clear();
    this.skinLoading.clear();
    this.skinRetries.clear();
    this.skinEpoch++;
    this.skinsLive = true; // this match's art retries are its own: leaving the match stops them
    this.lastSelectionKey = '';
    this.clearBar(); // the last match's card and buttons are not this one's: the sim's `ready` drops its UiState without telling the bar
    // 2050 K3: per-game state; a load puts its own bookmarks back after this (`loadView`)
    this.bookmarks = [null, null, null, null];
    this.alerts = new AlertLog();
    this.idleCursor.worker = -1;
    this.idleCursor.army = -1;
    this.hud.setSource(this.data.isOpen ? this.data.label : this.altSkins?.label ?? 'no game data (stand-in art)');
    // art for the templates on the field; the rest is requested as objects appear (a built structure, a produced unit)
    if (this.skinsOpen) {
      const first = [...new Set([...setup.spawns.map((sp) => sp.template), ...preload])];
      // the load screen's art (already downloaded by `preloadMatchArt`) is built before the first frame; anything else is requested as before
      if (preload.length > 0) await this.loadSkins(first, (i, n) => progress?.(`Preparing art ${i}/${n}`)); else void this.loadSkins(first);
    }
    if (ready.skirmish) {
      this.diag(`skirmish: ${ready.skirmish.mapObjects.created} map objects (${Object.entries(ready.skirmish.mapObjects.byKind).map(([k, n]) => `${n} ${k}`).join(', ')}), ${Object.values(ready.skirmish.mapObjects.skipped).reduce((a, b) => a + b, 0)} left to the scenery`);
      for (const p of ready.skirmish.players) if (p.kind === 'ai') this.diag(`player ${p.player}: ${p.difficulty ?? 'inert'} AI, ${p.controller === true ? 'controller running' : 'no controller in this build (idle)'}`);
    }
    if (this.aiDebugOn) this.client.askAiDebug(2);
    if (restore !== null && opening === null) {
      const r = await (this.client.restored as NonNullable<SimClient['restored']>);
      if (!r.ok) { this.gameStart = null; throw new Error(r.message); }
    }
    checkReplay();
    if (opening !== null) await this.playOpening(setup, opening, progress, recording);
    if (this.skinAudioOnly && setup.kind === 'rules') this.movementLoops = new MovementLoops(movementProfiles(setup.files));
    this.quality.noteLoad(performance.now()); // and again once it is on screen: the skins and shaders of its first seconds arrive now
  }

  /** Takes down the HUD message and forgets what the notices last saw, so a new match (a restart, a load) starts with neither. */
  private resetMatchNotices(): void {
    this.hud.say('');
    this.lastPromoPoints = null;
    this.lastRank = 1;
    this.brownedOut = false;
    this.lostRun = null;
  }

  /**
   * "Start in progress": waits for the worker's fast-forward to the handover tick (the load screen shows how far it got). A fast-forward that ends because the person's side was defeated
   * is played again from the next seed, and after `SEED_TRIES` of them to a shorter stage (`nextOpening`); one that hands over no armed unit is played again from the next seed
   * (`needsArmy`). The person is told when that happened. Then the game runs, the person in
   * control.
   */
  private async playOpening(first: SimSetup, firstOpening: Opening, progress?: (t: string) => void, recording?: { id: string; mapHash: string }): Promise<void> {
    const wipes: Wipe[] = [];
    let setup = first;
    let now = firstOpening;
    this.client.onRestoreProgress = (t, of) => progress?.(openingMessage(t, of));
    progress?.(openingMessage(0, now.ticks));
    let r = await (this.client.restored as NonNullable<SimClient['restored']>);
    while (!r.ok && (r.code === 'wiped' || r.code === 'unarmed')) {
      wipes.push({ seed: now.seed, ticks: now.ticks, at: r.tick, ...(r.code === 'unarmed' ? { unarmed: true } : {}) });
      const next = nextOpening(firstOpening, wipes);
      if (next === null) { this.gameStart = null; this.client.onRestoreProgress = () => undefined; throw new Error(`Your side was defeated in every simulated opening (${wipes.filter((w) => w.unarmed !== true).map((w) => clockOf(w.at)).join(', ')}). Try an earlier stage.`); }
      now = next.opening;
      const sk = (setup as { skirmish: SkirmishSetup }).skirmish;
      setup = { ...setup, seed: now.seed, skirmish: { ...sk, prelude: preludeOf(now) } } as SimSetup;
      this.lastGame = { ...(this.lastGame ?? { setup }), setup };
      progress?.(openingMessage(0, now.ticks));
      await this.client.init(setup, freshPlan(now.ticks, needsArmy(wipes)), undefined, recording);
      r = await (this.client.restored as NonNullable<SimClient['restored']>);
    }
    this.client.onRestoreProgress = () => undefined;
    if (!r.ok) { this.gameStart = null; throw new Error(r.message); }
    // a save of this game starts it again with the opening that was played: the seed and the stage that worked
    if (this.gameStart !== null) this.gameStart = { ...this.gameStart, prelude: { ...now } };
    this.saves.gameStarted(r.tick);
    await this.holdForStartingArt(progress);
    this.client.resume();
    const note = openingNote(firstOpening, now, wipes);
    if (note !== '') this.hud.say(note, 12000);
  }

  /**
   * A start in progress hands over a base and an army the load screen's art (`preloadMatchArt`) did not count on: with the art downloading as the person plays, they stood as
   * stand-in boxes for most of a minute. The load screen stays until the art of what the person owns at the handover is in.
   */
  private async holdForStartingArt(progress?: (t: string) => void): Promise<void> {
    if (!this.skinsOpen) return;
    // the person's own only: every unit is some 20 MB, and the map's objects were on the load screen's list already
    const templates = [...new Set([...this.client.store.cur.values()].filter((p) => p.owner === LOCAL).flatMap((p) => (p.disguise === null ? [p.template] : [p.template, p.disguise.template])))];
    const alt = this.altSkins;
    if (alt?.preload !== undefined) {
      const ids = [...new Set(templates.flatMap((t) => alt.alias[t] ?? []))];
      await alt.preload(ids, (f, waiting) => progress?.(`Loading your forces: ${Math.round(f * 100)}%${waiting === undefined ? '' : ` · ${mbText(waiting.done, waiting.total, waiting.files)}`}`));
    }
    await this.loadSkins(templates, (i, n) => progress?.(`Loading your forces: ${i} of ${n}`));
  }

  /** Save and load: the 3D view's canvas (the save's thumbnail) and the toast line. */
  sceneCanvas(): HTMLCanvasElement | null { return this.gs.engine.getRenderingCanvas(); }
  /** The 2050 game draws a frame right before its thumbnail is read: outside a frame the WebGL canvas reads back blank. Zero Hour keeps its capture as it was. */
  renderForThumbnail(): void { if (this.altSkins !== null && !this.recovery.busy) this.gs.scene.render(); }
  say(text: string, ms = 4000): void { this.hud.say(text, ms); }

  /** Save and load: the viewer's part of a save (the camera, the selection and the control groups), and putting one back after a load. */
  saveView(): SaveView {
    const groups: Record<string, number[]> = {};
    for (let n = 1; n <= 9; n++) { const m = this.groups.members(n); if (m.length > 0) groups[String(n)] = [...m]; }
    const bookmarks: Record<string, CameraPose> = {};
    this.bookmarks.forEach((b, i) => { if (b !== null) bookmarks[String(i + 1)] = { ...b }; });
    return { camera: { ...this.cam }, selection: [...this.selected], groups, bookmarks };
  }

  loadView(v: SaveView): void {
    this.posed = null;
    this.cam = { ...v.camera };
    this.clearSelection();
    for (const id of v.selection) this.selected.add(id);
    this.groups.clear();
    for (const [n, ids] of Object.entries(v.groups)) this.groups.assign(Number(n), ids);
    this.bookmarks = [null, null, null, null];
    for (const [n, c] of Object.entries(v.bookmarks ?? {})) { const i = Number(n) - 1; if (Number.isInteger(i) && i >= 0 && i < this.bookmarks.length) this.bookmarks[i] = { ...c }; }
  }

  /** A build button was pressed: start fetching the unit's art now, so its build time hides the download (DS-3), and ask for its skin as the stand-in is replaced. */
  private prefetchArt(template: string): void {
    prefetchArtFor(this.altSkins, template);
    if (this.skinsOpen && !this.skinRequested.has(template)) void this.requestSkin(template, PRIORITY.interactive);
  }

  /** Real art for each template (or the unit it stands in for); a unit that will not convert keeps its stand-in. */
  private async loadSkins(templates: readonly string[], onEach?: (done: number, total: number) => void): Promise<void> {
    const epoch = this.skinEpoch; // these templates belong to the match that asked: the next one asks for its own
    // four at a time: reading a unit's group back from the content store is most of the cost of a warm load, and it overlaps
    let i = 0;
    for (let at = 0; at < templates.length; at += 4) {
      if (epoch !== this.skinEpoch) return;
      await Promise.all(templates.slice(at, at + 4).map(async (t) => { await this.requestSkin(t, PRIORITY.needed); onEach?.(++i, templates.length); }));
    }
  }

  /**
   * The art a match needs before its first frame (content/preload.ts): downloads it on the load screen, "Loading art N/100". Returns the templates to build the skins of (the always set) once the game is
   * set up. Nothing without a downloader (the art is in the bundle) or without alternative art.
   */
  private async preloadMatchArt(rules: Record<string, { entries: unknown[] } | undefined>, slots: readonly SkirmishSlotSetup[], mapTemplates: readonly string[], progress: (t: string) => void): Promise<string[]> {
    const alt = this.altSkins;
    if (alt === null || alt.preload === undefined) return [];
    // every army of the match and everything on its map jumps the background download's queue (a saved game, a replay and a Random draw are known here too)
    coreFeed.want(slots.map((sl) => sl.faction), mapTemplates);
    const unitOf = (t: string): string | undefined => alt.alias[t];
    const plan = preloadPlan({
      slotFactions: slots.map((sl) => sl.faction),
      factions: (rules['factions']?.entries ?? []) as FactionRow[],
      objects: (rules['objects']?.entries ?? []) as ObjectRow[],
      commandSets: (rules['commandSets']?.entries ?? []) as CommandSetRow[],
      commands: (rules['commands']?.entries ?? []) as CommandRow[],
      mapTemplates: [...new Set(mapTemplates)],
      bytesOf: (t) => { const u = unitOf(t); return u === undefined ? 0 : alt.bytesOf?.(u) ?? 0; },
      groupOf: (t) => { const u = unitOf(t); return u === undefined ? t : alt.groupOf?.(u) ?? u; },
    });
    const ids = [...new Set(plan.templates.flatMap((t) => { const u = unitOf(t); return u === undefined ? [] : [u]; }))];
    this.diag(`art for the match: ${plan.always.length} always, ${plan.tierOne.length} of the first tier, ${plan.streamed.length} left to stream`);
    await alt.preload(ids, (f, waiting) => progress(`Loading art ${Math.round(f * 100)}/100${waiting === undefined ? '' : ` · ${mbText(waiting.done, waiting.total, waiting.files)}`}`));
    // only the always set is built before the first frame; the first tier is on disk by now, so its skins build from the store the moment something asks (a build button, a placed structure)
    return plan.always;
  }

  /** Tells the downloader how soon the match wants each unit's art (content/artDemand.ts). */
  private demandArt(radius: number): void {
    const alt = this.altSkins;
    if (alt?.demand === undefined) return;
    const store = this.client.store;
    const wanted = artDemand(store.cur.values(), {
      viewer: this.sceneViewer, clear: (x, y) => shroudAt(store.shroud, x, y) === 0, onScreen: (x, y) => Math.hypot(x - this.cam.x, y - this.cam.y) <= radius,
    });
    const units = new Map<string, Priority>();
    for (const [t, priority] of wanted) {
      const id = t.startsWith('wreck:') ? alt.wreck?.[t.slice('wreck:'.length)] : alt.alias[t];
      if (id !== undefined && priority < (units.get(id) ?? Infinity)) units.set(id, priority);
    }
    alt.demand(units);
  }

  /** `priority` is how soon the art is wanted if nothing on the field says sooner (`demandArt`). */
  private async requestSkin(t: string, priority: Priority = PRIORITY.unseen): Promise<SkinTemplate | null> {
    if (this.skinRequested.has(t)) return this.skinTemplates.get(t) ?? this.skinLoading.get(t) ?? null;
    this.skinRequested.add(t);
    const loading = this.fetchSkin(t, priority);
    this.skinLoading.set(t, loading);
    try { return await loading; } finally { if (this.skinLoading.get(t) === loading) this.skinLoading.delete(t); }
  }

  private async fetchSkin(t: string, priority: Priority): Promise<SkinTemplate | null> {
    const epoch = this.skinEpoch; // the match that asked: an answer after a quit or a new start is not this match's to apply
    const alt = this.altSkins;
    // `wreck:<template>` asks for the wreck art the bindings name for that template; its scale is the template's own
    const wreckOf = t.startsWith('wreck:') ? t.slice('wreck:'.length) : null;
    // a helper object with no model by design (a field, an eye) draws nothing: no art is asked for, and the stand-in box is not made either
    if (wreckOf === null && alt?.noModel?.has(t) === true) { this.units?.markNoModel(t); return null; }
    const unitId = wreckOf !== null ? alt?.wreck?.[wreckOf] : alt !== null ? alt.alias[t] : SKIN_ALIAS[t] ?? t;
    // a fixture unit with no real counterpart keeps its stand-in (and with alternative art, so does everything it does not name)
    if (unitId === undefined || (alt === null && t.startsWith('fx.') && !(t in SKIN_ALIAS))) { this.units?.markNoSkin(t); return null; }
    try {
      const unit = await (alt !== null ? alt.load(unitId, priority) : this.data.loadUnit(unitId));
      // the match before left while this loaded: no cache, ledger, layer or wreck entry of the next match may take it
      if (epoch !== this.skinEpoch) return null;
      const skin = new SkinTemplate(unit, this.gs.scene, { shared: this.instancing, scale: alt?.scale?.[wreckOf ?? t], turn: alt?.turn?.[wreckOf ?? t], offset: wreckOf === null ? alt?.offset?.[t] : undefined, stretch: wreckOf === null ? alt?.stretch?.[t] : undefined, tint: wreckOf === null ? alt?.tint?.[t] : undefined, muzzle: wreckOf === null ? alt?.muzzle?.[t] : undefined, pile: wreckOf === null ? alt?.pile?.[t] : undefined });
      this.skinTemplates.set(t, skin);
      this.skinRetries.forget(t);
      this.units?.setSkin(t, skin);
      // the wreck art travels with the unit's own download group: ask for it as soon as the unit has its art
      if (wreckOf === null && alt?.wreck?.[t] !== undefined) void this.requestSkin(`wreck:${t}`);
      return skin;
    } catch (e) {
      // a failure of the match before: it neither marks this match's layer nor arms (or deletes) anything of its own
      if (epoch !== this.skinEpoch) return null;
      this.diag(`no art for ${t} (${unitId}): ${e instanceof Error ? e.message : String(e)}`);
      this.units?.markNoSkin(t); // the stand-in meanwhile
      // a load that failed once (a stalled or dropped answer from the server) is not final: ask again after a pause, then every minute for as long as the
      // match is up (the request has its own timeout, so a stalled one is abandoned and tried again), and at once when the browser is back online; the model replaces the stand-in when it arrives
      const wait = this.skinsLive ? this.skinRetries.next(t) : null;
      if (wait !== null) {
        let off = (): void => undefined;
        const again = (): void => {
          off();
          if (epoch !== this.skinEpoch || !this.skinsOpen || !this.skinsLive) return;
          this.skinRequested.delete(t);
          void this.requestSkin(t);
        };
        const timer = window.setTimeout(again, wait);
        off = onOnline(() => { window.clearTimeout(timer); again(); }); // the connection is back: do not sit out the pause
      }
      return null;
    }
  }

  /** The scenario file a link names: by its path under `packages/sim/scenarios` (`u2050/mesh/longbow-in-mesh`) or by the id inside it (`u2050.mesh.longbow-in-mesh`). */
  async scenarioText(id: string): Promise<{ id: string; text: string } | null> {
    const key = await findScenarioKey(this.scenarios, id);
    const load = key === null ? undefined : this.scenarios.get(key);
    return load === undefined ? null : { id, text: await load() };
  }

  private async runScenario(id: string): Promise<void> {
    const load = this.scenarios.get(id);
    if (!load) { this.diag(`unknown scenario "${id}"`); return; }
    this.hud.showScenario(`${id}: running...`, []);
    try {
      const text = await load();
      // a scenario on a stock map needs that map's terrain images: the same bytes the headless runner reads from the pack
      const maps: Record<string, MapPackInput> = {};
      const parsed = parseScenario(text).scenario;
      if (parsed) for (const mid of stockMapsOf(parsed.map)) maps[mid] = await this.data.simMap(await this.data.loadMap(mid, false));
      // a scenario names its roster by file path (content/rosters/<stem>.json); the page has loaded the content set's rosters at boot
      const rosters: Record<string, Roster> = {};
      if (parsed && typeof parsed.roster === 'string') { const r = rosterByStem(parsed.roster.replace(/^.*\//, '').replace(/\.json$/, '')); if (r !== undefined) rosters[parsed.roster] = r; }
      const result = await this.client.runScenario(id, text, this.rulesFiles ?? undefined, Object.keys(maps).length > 0 ? maps : undefined, Object.keys(rosters).length > 0 ? rosters : undefined);
      const r = describeScenario(result);
      this.hud.showScenario(r.headline, r.lines);
      (window as unknown as { __scenarioResult?: unknown }).__scenarioResult = result;
    } catch (e) {
      this.diag(`scenario ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // ── the end of the game ─────────────────────────────────────────────────

  private readonly turncoat = new TurncoatNotice();
  /** One line to each side of a Turncoat (ui/turncoatNotice.ts); it counts up as the vehicles turn, in one toast. */
  private sayTurncoat(e: SimEvent): void {
    const line = this.turncoat.line(e, LOCAL, (p) => this.nameOfPlayer(p));
    if (line !== null) this.hud.say(line, 5000, 'turncoat');
  }

  private nameOfPlayer(p: number): string {
    const info = this.skirmishPlayers.find((x) => x.player === p);
    const known = info?.faction === undefined ? null : skirmishSideOf(info.faction);
    const side = known !== null ? sideInfo(known).label : info?.faction?.includes('China') ? 'China' : info?.faction?.includes('America') ? 'USA' : 'Player';
    const d = info?.difficulty;
    return `${side}${d ? ` (${d === 'normal' ? 'Medium' : d === 'easiest' ? 'Easiest' : d === 'easy' ? 'Easy' : 'Hard'} AI)` : ''}`;
  }

  private onGameOver(m: { tick: number; winners: number[]; over: boolean; stats: { player: number; stats: import('@threat-command/client/ui/endStats').PlayerStats }[]; cause?: VictoryCause }): void {
    if (this.endShown && !m.over) return;
    if (this.overShown) return;
    this.endShown = true;
    this.overShown = m.over;
    const outcome = m.over ? outcomeFor(LOCAL, m.winners) : 'defeat';
    // ways to win: a person out before the game ended keeps the words of their own fall ("You surrendered") when the game's end comes
    if (!m.over) this.ownDefeat = { cause: m.cause };
    const cause = m.over ? causeShown(outcome, m.cause, this.ownDefeat) : m.cause;
    this.lastOutcome = outcome;
    // the no-rush row goes with the match, and its end is not announced as the window running out
    this.noRushSeen = false;
    this.powerUi.setNoRush(null);
    this.powerUi.hidePromotion();
    this.shroud?.setEnabled(false); // the map is revealed to the defeated; the winner has no use for the fog any more
    // every player of the game gets a row, those that never did anything with zeros
    const have = new Map(m.stats.map((s) => [s.player, s.stats]));
    const players = new Set<number>([...this.skirmishPlayers.map((p) => p.player), ...have.keys()]);
    const zero = { unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 };
    this.endScreen.show(outcome, m.tick, [...players].sort((a, b) => a - b).map((player) => ({
      player, name: this.nameOfPlayer(player), color: this.colorOf(player), stats: have.get(player) ?? zero, winner: m.winners.includes(player), you: player === LOCAL,
    })), cause);
  }

  // ── the control bar's side ───────────────────────────────────────────────

  /** Fray's places that fit kits, in words ("Chop Shop or War Rig"), from the last selection that took kits; what a refused kit fit names. */
  private fitPlace = 'Chop Shop or War Rig';

  /**
   * FI-5f UI: the selection's field buttons (Tow, Set down, the kits) go into the slots its command set leaves free. They are in no command set (the Tinker's set is its build list, and
   * the Rattler shares the armed vehicles' set), so they come from the worker's field facts, worded by fieldOrders.ts.
   */
  private withFieldButtons(ui: UiState): UiState {
    const f = ui.field;
    if (f === undefined) return ui;
    if (f.fitAt.length > 0) this.fitPlace = fitPlaceWords(f.fitAt, (id) => this.nameOf(id));
    const lead = this.client.store.cur.get(ui.selection[0] ?? -1)?.template ?? f.fitAt[0] ?? f.kits[0]?.kit ?? 'u2050.';
    const ns = lead.slice(0, Math.max(0, lead.indexOf('.')));
    const taken = new Set(ui.buttons.filter((b) => b.state !== 'hidden').map((b) => b.slot));
    const extra = fieldButtons(f, ns, taken, (id) => this.nameOf(id));
    return extra.length === 0 ? ui : { ...ui, buttons: [...ui.buttons, ...extra] };
  }

  /** The sim's answers for the selection arrived: redraw the bar, the portrait and the rally flags. */
  private onUi(ui: UiState): void {
    if (!this.skirmishLive) return;
    const counts = new Map<string, number>();
    for (const id of ui.selection) {
      const o = this.client.store.cur.get(id);
      if (o === undefined) continue;
      const name = this.nameOf(o.template, o.owner);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const firstTemplate = ui.selection.length > 0 ? (this.client.store.cur.get(ui.selection[0] as number)?.template ?? null) : null;
    const looked = ui.selection.length === 1 ? this.client.store.cur.get(ui.selection[0] as number) : undefined;
    const objective = looked === undefined ? undefined : this.objectiveOf(looked.template);
    // a map structure says who holds it in its own first line (`objectiveInfoLines`), so it takes no stance line
    const stance = looked === undefined || looked.owner === LOCAL || objective !== undefined ? undefined : this.relation(LOCAL, looked.owner) === 'enemies' ? 'Enemy' : this.relation(LOCAL, looked.owner) === 'allies' ? 'Ally' : 'Neutral';
    const objectiveLines = looked === undefined || objective === undefined ? null : objectiveInfoLines(objective, holderStanding(looked.owner, LOCAL, this.relation), this.nameOfPlayer(looked.owner));
    const mesh = meshLine(ui.mesh);
    const facts: SelectionFacts = {
      count: ui.selection.length, template: firstTemplate, name: firstTemplate === null ? '' : this.nameOf(firstTemplate, this.client.store.cur.get(ui.selection[0] as number)?.owner), breakdown: [...counts], extra: this.glaFacts(ui),
      ...(stance === undefined ? {} : { stance }), ...(mesh === null ? {} : { mesh }),
      ...(objectiveLines === null || looked === undefined ? {} : { objective: {
        holder: objectiveLines[0] as string, color: looked.owner === 0 ? null : this.colorOf(looked.owner), does: objectiveLines[1] as string,
        ...(ui.claim === undefined ? {} : { claim: { text: claimLine(ui.claim.player, ui.claim.fraction, LOCAL, (p) => this.nameOfPlayer(p)), color: this.colorOf(ui.claim.player), fraction: ui.claim.fraction } }),
      } }),
    };
    this.lastFacts = facts;
    this.controlBar.setUi(this.withFieldButtons(ui), facts);
    this.refreshPower();
    this.queueMax = new Map(ui.queues.map((q) => [q.producer, q.maxEntries]));
    const markers = ui.queues.flatMap((q) => {
      const p = this.client.store.cur.get(q.producer);
      return q.rally !== null && p ? [{ from: { x: p.x, y: p.y }, to: { x: q.rally.x, y: q.rally.y } }] : [];
    });
    this.rally.set(markers);
  }

  /** "Alternate Mouse Setup" (the HTML top bar's box; the two options screens apply it with the rest on Accept): applies at once and is remembered. */
  setAlternateMouse(on: boolean): void {
    this.settings = { ...this.settings, alternateMouse: on };
    saveAlternateMouse(on);
    this.lastGround = null;
  }

  /** The mouse model in force: Zero Hour's default, or the alternate one. The scenario viewer (no skirmish) always uses the alternate one: its left click selects and its right click orders. */
  private get mouseModel(): MouseModel { return this.skirmishLive ? mouseModelOf(this.settings.alternateMouse) : 'alternate'; }

  /** The "WASD camera" option (both UIs' options screens): applies at once and is remembered. */
  setWasdCamera(on: boolean): void {
    this.settings = { ...this.settings, wasdCamera: on };
    saveWasdCamera(on);
    this.hud.setWasdCamera(on);
    this.keymap = this.buildKeymap();
    this.keys.clear(); // a held W must not stay held when the letter changes meaning
  }

  /** The 2050 keys screen's Accept (K6): the player's own keys are kept and in force from the next key press. */
  setKeyOverrides(overrides: Readonly<Record<string, readonly string[]>>): void {
    saveKeyOverrides(overrides, pageGame());
    this.keymap = this.buildKeymap();
    this.keys.clear();
  }

  /**
   * The options menu's Accept for what the game itself owns (EA `saveOptions`, OptionsMenu.cpp:1180-1290): scroll speed (:1193), gamma (:1264), retaliation (:1185) and the double click
   * (:1188); each applies at once and is remembered. Volumes, detail and the WASD camera go through their own ports.
   */
  private applyGameOptions(v: { scroll: number; gamma: number; retaliation: boolean; doubleClickGuard: boolean; alternateMouse: boolean }): void {
    this.settings = { ...this.settings, scrollSpeed: v.scroll, gamma: v.gamma, retaliation: v.retaliation, doubleClickGuard: v.doubleClickGuard, alternateMouse: v.alternateMouse };
    saveAlternateMouse(v.alternateMouse);
    saveScrollSpeed(v.scroll);
    saveGamma(v.gamma);
    saveRetaliation(v.retaliation);
    saveDoubleClickGuard(v.doubleClickGuard);
    this.applyGamma();
    if (this.skirmishLive) this.sendRetaliation();
    this.lastGround = null;
  }

  /** The client's Retaliation choice to the sim (EA posts `MSG_ENABLE_RETALIATION_MODE` whenever the client's flag differs from the logical one). */
  private sendRetaliation(): void {
    this.client.command({ type: 'setRetaliation', player: LOCAL, on: this.settings.retaliation });
  }

  /**
   * Gamma (EA `TheDisplay->setGamma`, a display gamma ramp: out = in ^ (1 / gamma)): an SVG filter on the whole page, so the original UI and the scene are corrected together as a ramp
   * does. The middle of the slider (gamma 1) takes the filter off, so the default costs nothing.
   */
  private applyGamma(): void {
    const gamma = gammaOf(this.settings.gamma);
    const doc = document.documentElement;
    let svg: Element | null = document.getElementById('gen-gamma-defs');
    if (gamma === 1) { doc.style.removeProperty('filter'); doc.dataset.gamma = '1'; return; }
    if (svg === null) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'gen-gamma-defs';
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('style', 'position:absolute');
      svg.innerHTML = '<filter id="gen-gamma" color-interpolation-filters="sRGB"><feComponentTransfer>'
        + ['R', 'G', 'B'].map((c) => `<feFunc${c} type="gamma" amplitude="1" exponent="1" offset="0"/>`).join('') + '</feComponentTransfer></filter>';
      document.body.append(svg);
    }
    for (const f of svg.querySelectorAll('feFuncR, feFuncG, feFuncB')) f.setAttribute('exponent', String(1 / gamma));
    doc.style.filter = 'url(#gen-gamma)';
    doc.dataset.gamma = String(gamma);
  }

  /** The options menu's Resolution, live (EA `setDisplayMode` on Accept): the render size, '' for the window's; remembered. */
  private setResolution(res: string): void {
    this.settings = { ...this.settings, res };
    saveRes(res);
    const size = parseResParam(res === '' ? null : res);
    if (size !== null) this.gs.setRenderSize(size.width, size.height);
    else this.gs.resetRenderSize();
  }

  /** The Guard buttons and the G key: wait for the click that says where (Escape or a right-click cancels). */
  private armGuard(mode: GuardMode): void {
    if (this.selected.size === 0) return;
    this.armedGuard = mode;
    this.hud.say('Click the ground to guard it (Escape cancels).', 4000);
  }

  /** The Guard Area button and the P key: wait for the press-and-drag that draws the circle (Escape or a right-click cancels). */
  private armZone(): void {
    if (this.selected.size === 0) return;
    this.armedGuard = null;
    this.armedAttackMove = false;
    this.armedZone = true;
    this.hud.say('Press on the ground and drag out the area to guard (Escape cancels).', 5000);
  }

  private cancelZone(): void {
    this.armedZone = false;
    this.zoneDrag = null;
  }

  /** The release of the drag: a circle, or (a plain click) the normal Guard at the press point. */
  private finishZone(x: number, y: number): void {
    const z = this.zoneDrag;
    this.cancelZone();
    if (z === null) return;
    this.issue(zoneOrder(z.center, this.gs.groundAt(x, y), Math.hypot(x - z.sx, y - z.sy)));
  }

  /** The guided first game's rings (ui/theme2050/firstGame): circles on the ground the coach marks, drawn each frame with the guard rings until set again. */
  private coachMarks: readonly { x: number; y: number; radius: number }[] = [];
  setCoachMarks(marks: readonly { x: number; y: number; radius: number }[]): void { this.coachMarks = marks; }

  /** A campaign mission's shown areas (ui/theme2050/campaign/areas.ts): rings on the ground and the radar, every frame until set again; an empty list clears them. */
  setMissionAreas(areas: readonly ShownArea[]): void { this.missionRings = areas; this.missionAreas.set([...areas, ...this.dockRing]); }
  private missionRings: readonly ShownArea[] = [];
  private dockRing: readonly ShownArea[] = [];
  /** The first skirmish tip (ui/theme2050/tips.ts): while it is up, a ring on the supply dock nearest the player's headquarters, on the ground and the radar. */
  setDockRing(on: boolean): void {
    this.dockRing = on ? this.nearestDockRing() : [];
    this.setMissionAreas(this.missionRings);
  }

  private nearestDockRing(): ShownArea[] {
    const all = [...this.client.store.cur.values()].filter((p) => !p.dead);
    const mine = all.filter((p) => p.owner === LOCAL && !p.ghost);
    const home = homeTarget(mine.filter((p) => this.kindsOf(p.id).includes('commandCenter')), mine.filter((p) => p.selectable));
    if (home === null) return [];
    const from = (p: { x: number; y: number }): number => Math.hypot(p.x - home.x, p.y - home.y);
    const dock = all.filter((p) => this.kindsOf(p.id).includes('supplySource')).sort((a, b) => from(a) - from(b))[0];
    return dock === undefined ? [] : [{ id: 'tip-dock', x: dock.x, y: dock.y, r: DOCK_RING_RADIUS, name: 'Supply dock' }];
  }
  setMissionNames(names: Readonly<Record<string, string>>): void { this.missionNames = names; }

  /** Per frame: the shown areas' edges, each point at the ground's height, projected onto the screen. */
  private updateMissionAreas(): void {
    if (this.missionAreas.areas.length === 0) { this.markPointers.clear(); return; }
    const project = groundProjector(this.gs.transform(), this.heightFn(), this.gs.width, this.gs.height);
    this.missionAreas.frame(project);
    this.updateMarkPointers(project);
  }

  /** The HUD's rectangles as last measured (`hudBoxes`): read now and then, not each frame, since a read lays the page out. */
  private hudBoxes: ReturnType<typeof hudBoxes> | null = null;
  /** With the radar offline, small arrows at the edge of the view to the rings that are off it (render/markPointers.ts); none while the radar shows them. */
  private updateMarkPointers(project: PointerView['project']): void {
    const me = this.client.store.players[LOCAL];
    if (!this.skirmishLive || me === undefined || radarPanelState(me) === 'on') { this.markPointers.clear(); this.hudBoxes = null; return; }
    if (this.hudBoxes === null || this.frameNo % 15 === 0) this.hudBoxes = hudBoxes(this.hud.root);
    const { width, height } = this.gs;
    const field = { left: 0, top: 0, right: width, bottom: this.hudBoxes.barTop ?? height };
    const look = this.gs.groundAt(field.right / 2, field.bottom / 2);
    if (look === null) { this.markPointers.clear(); return; }
    const level = this.heightFn()(look.x, look.y);
    const view: PointerView = {
      project, look, field, plates: this.hudBoxes.plates, names: this.missionAreas.nameBoxes, unit: Math.max(1, Math.min(width / 1920, height / 1080)),
      flat: groundProjector(this.gs.transform(), () => level, width, height),
    };
    this.markPointers.show(markPointers(this.missionAreas.areas, view), view);
  }

  /** Per frame: the circle being dragged out (dashed) and the circles the selected units guard, projected onto the screen. */
  private updateZoneRings(): void {
    const circles: { kind: 'preview' | 'active' | 'coach'; x: number; y: number; radius: number }[] = this.coachMarks.map((c) => ({ kind: 'coach' as const, ...c }));
    const z = this.zoneDrag;
    if (z !== null && this.pointer.inside && Math.hypot(this.pointer.x - z.sx, this.pointer.y - z.sy) >= ZONE_MIN_DRAG_PX) {
      const g = this.gs.groundAt(this.pointer.x, this.pointer.y);
      if (g) circles.push({ kind: 'preview', x: z.center.x, y: z.center.y, radius: zoneRadius(z.center, g) });
    }
    // while armed, the circle a plain click would guard: at the cursor, or at the press point until the drag passes the threshold
    const ui = this.client.ui?.inspect ?? [];
    if (this.armedZone && this.pointer.inside && (z === null || Math.hypot(this.pointer.x - z.sx, this.pointer.y - z.sy) < ZONE_MIN_DRAG_PX)) {
      const at = z !== null ? z.center : this.gs.groundAt(this.pointer.x, this.pointer.y);
      if (at) for (const c of pointGuardCircles(at, ui)) circles.push({ kind: 'preview', ...c });
    }
    if (z === null && this.selected.size > 0) for (const c of zonesOf(this.client.ui?.inspect ?? [])) circles.push({ kind: 'active', x: c.x, y: c.y, radius: c.radius });
    if (circles.length === 0) { this.zoneRings.show([]); return; }
    const m = this.gs.transform();
    const height = this.heightFn();
    this.zoneRings.show(circles.map((c) => ({
      kind: c.kind,
      points: ringPoints(c, c.radius).flatMap((p) => { const s = projectToScreen(m, p.x, height(p.x, p.y) + 1, -p.y, this.gs.width, this.gs.height); return s === null ? [] : [{ x: s.x, y: s.y }]; }),
    })));
  }

  /**
   * 2050 Argent, per frame: the Mesh on the ground while a node is placed or the selection holds the person's own nodes or armed units (`meshOverlayPlan`), projected onto the screen.
   * Flying nodes are drawn where the frame draws them (the blended pose), not where the last tick left them.
   */
  private updateMeshOverlay(now: number): void {
    const store = this.client.store;
    const marks = this.client.mesh;
    const catalog = this.client.catalog;
    const placingFacts = this.placement !== null ? catalog.get(this.placement.template)?.mesh : undefined;
    const nodes: number[] = [];
    let armed = 0;
    let nodeFacts = null as import('@threat-command/client/ui/meshModel').MeshNodeFacts | null;
    if (marks !== null) {
      for (const id of this.selected) {
        const p = store.cur.get(id);
        if (p === undefined || p.owner !== LOCAL) continue;
        const info = catalog.get(p.template);
        if (info?.mesh !== undefined) { nodes.push(id); nodeFacts ??= info.mesh; }
        if (info?.armed === true) armed++;
      }
    }
    const a = store.alpha(now);
    const positionOf = (id: number): Pt | undefined => {
      const c = store.cur.get(id);
      if (c === undefined) return undefined;
      const p = store.prev.get(id);
      return p === undefined ? { x: c.x, y: c.y } : { x: p.x + (c.x - p.x) * a, y: p.y + (c.y - p.y) * a };
    };
    const plan = meshOverlayPlan({
      marks, selectedNodes: nodes, selectedArmed: armed, nodeFacts, positionOf,
      placing: placingFacts === undefined || this.placement === null ? null : { facts: placingFacts, at: this.placement.pos },
    });
    this.meshPlan = plan;
    const anchor = placingFacts?.anchors[0];
    this.meshNote = placingNote(plan, anchor === undefined ? 'base' : this.nameOf(anchor));
    if (plan === null) { this.meshOverlay.show(null); return; }
    const m = this.gs.transform();
    const height = this.heightFn();
    // a run of world points to screen runs, broken where a point falls behind the camera
    const project = (run: readonly Pt[]): ScreenPt[][] => {
      const out: ScreenPt[][] = [];
      let cur: ScreenPt[] = [];
      for (const q of run) {
        const sp = projectToScreen(m, q.x, height(q.x, q.y) + 1, -q.y, this.gs.width, this.gs.height);
        if (sp === null) { if (cur.length > 0) out.push(cur); cur = []; continue; }
        cur.push({ x: sp.x, y: sp.y });
      }
      if (cur.length > 0) out.push(cur);
      return out;
    };
    const ring = (c: { x: number; y: number; r: number }): ScreenPt[] => project(circlePoints(c, 72)).flat();
    this.meshOverlay.show({
      strength: plan.strength,
      cover: plan.cover.map(ring),
      edge: meshOutline(plan.cover).flatMap(project),
      reach: plan.reach.map(ring),
      loose: plan.loose.map(ring),
      preview: plan.preview === null ? null : { points: ring(plan.preview), joins: plan.preview.joins },
    });
  }

  /** 2050 Kiln, per frame: the selected unit's heat in the panel (`heatReadout`), or for a group the count of its overheated units. */
  private updateHeatPanel(): void {
    const store = this.client.store;
    const sel = [...this.selected];
    const heats: { id: number; heat: HeatState; template: string; own: boolean }[] = [];
    for (const id of sel) {
      const p = store.cur.get(id);
      if (p?.heat !== undefined && !p.dead) heats.push({ id, heat: p.heat, template: p.template, own: p.owner === LOCAL });
    }
    const one = sel.length === 1 ? heats[0] : undefined;
    const coolant = this.client.ui?.heat?.coolant === true;
    const readout = one === undefined ? null : heatReadout(one.heat, this.client.catalog.get(one.template)?.heat, one.own ? { coolant } : null);
    this.controlBar.setHeat(readout, sel.length > 1 ? heatGroupLine(heats.filter((h) => h.own).map((h) => h.heat)) : null);
  }

  /**
   * 2050, per frame: the plate's stealth line for the selected units of the player's that can stealth (`stealthLine`): hidden, detected or not hidden right now. Zero Hour shows none.
   */
  private updateStealthPanel(): void {
    if (this.altSkins === null) { this.controlBar.setStealth(null); return; }
    const cues: (StealthCue | null)[] = [];
    for (const id of this.selected) {
      const p = this.client.store.cur.get(id);
      if (p === undefined || p.dead || p.owner !== LOCAL || this.client.catalog.get(p.template)?.stealth !== true) continue;
      cues.push(stealthCue(p, LOCAL));
    }
    this.controlBar.setStealth(stealthLine(cues));
  }

  /** 2050 K5: Shift on a command click queues it. Zero Hour's clicks never queue (the order queue is 2050's). */
  /** How much of the view must stay inside the map: all of it in Zero Hour (EA's constraint), `REACH_2050` in the 2050 game. */
  private get cameraReach(): number { return this.keymap.game === '2050' ? REACH_2050 : 1; }

  private queueing(shift: boolean): boolean { return shift && this.keymap.game === '2050'; }

  /** 2050 K5: a click while a patrol is armed adds its point. Shift adds a point and stays armed; a plain click adds the last point and gives the patrol. */
  private patrolClick(x: number, y: number, shift: boolean): void {
    const g = this.gs.groundAt(x, y);
    if (g !== null) this.patrolPoint({ x: g.x, y: g.y }, shift);
  }

  private patrolPoint(to: { x: number; y: number }, shift: boolean): void {
    if (this.armedPatrol === null) return;
    const points = [...this.armedPatrol, to];
    if (shift && points.length < PATROL_POINT_LIMIT) { this.armedPatrol = points; return; }
    this.armedPatrol = null;
    this.issue({ kind: 'patrol', points });
  }

  /** Per frame (2050 K5): the queued path and the patrol loop of each selected unit, and the patrol being armed, projected onto the screen. */
  private updateQueuePaths(): void {
    const paths: QueuePath[] = [];
    const m = this.gs.transform();
    const height = this.heightFn();
    const onScreen = (pts: readonly { x: number; y: number }[]) => pts.flatMap((p) => {
      const s = projectToScreen(m, p.x, height(p.x, p.y) + 1, -p.y, this.gs.width, this.gs.height);
      return s === null ? [] : [{ x: s.x, y: s.y }];
    });
    if (this.armedPatrol !== null && this.armedPatrol.length > 0) paths.push({ kind: 'preview', points: onScreen(this.armedPatrol), marks: onScreen(this.armedPatrol), closed: false });
    if (this.selected.size > 0) {
      for (const v of this.client.ui?.inspect ?? []) {
        const at = this.client.store.cur.get(v.id);
        if (at === undefined) continue;
        // a patrol refills the sim's queue from its loop, so while one runs the loop is the line (no second copy of its points)
        if (v.queue !== undefined && v.queue.length > 0 && v.patrol === undefined) paths.push({ kind: 'queue', points: onScreen([{ x: at.x, y: at.y }, ...v.queue]), marks: onScreen(v.queue), closed: false });
        if (v.patrol !== undefined && v.patrol.length > 0) paths.push({ kind: 'patrol', points: onScreen(v.patrol), marks: onScreen(v.patrol), closed: true });
      }
    }
    this.queuePaths.show(paths);
  }

  /**
   * A dimmed bar button pressed, by the mouse or its hotkey: the message line says why it cannot be used (its tooltip's words, "The queue is full (9 entries)"), as it says
   * the sim's own refusals (`commandRejected`), with the short refusal buzz.
   */
  private refuseButton(cell: BarCell): void {
    this.hud.say(this.controlBar.refusal(cell));
    this.sound([refusedButtonCue()]);
  }

  /** A click on a bar button: the command it stands for, or a mode (placement, rally) that waits for the next click. */
  private onButton(cell: BarCell): void {
    const click = cell.click;
    const ids = [...this.selected].sort((a, b) => a - b);
    const first = ids[0];
    if (first === undefined) return;
    const player = LOCAL;
    switch (click.kind) {
      case 'train': this.prefetchArt(click.template); this.client.command({ type: 'train', player, objects: [first], template: click.template }); break;
      case 'construct': {
        const dozer = ids.find((id) => this.kindsOf(id).includes('dozer')) ?? first;
        this.startPlacementMode(click.template, dozer);
        break;
      }
      case 'upgrade': this.client.command({ type: 'upgrade', player, objects: ids, upgrade: click.upgrade }); break;
      case 'sell': this.client.command({ type: 'sell', player, objects: ids }); break;
      case 'rally': this.rallyArmed = true; this.hud.say('Click the ground to set the rally point (Escape cancels).', 5000); break;
      case 'evacuate': this.client.command({ type: 'evacuate', player, objects: ids }); break;
      case 'exit': {
        const passenger = click.passenger ?? this.client.ui?.inspect[0]?.passengers[0];
        if (passenger !== undefined) this.client.command({ type: 'exit', player, objects: [first], passenger });
        break;
      }
      case 'overcharge': this.client.command({ type: 'toggleOvercharge', player, objects: ids }); break;
      case 'cancelBuild': this.client.command({ type: 'cancelBuild', player, objects: ids }); break;
      case 'attackMove': this.armedAttackMove = true; break;
      case 'guard': this.armGuard(click.mode); break;
      case 'guardZone': this.armZone(); break;
      case 'stop': this.issue({ kind: 'stop' }); break;
      case 'power': this.firePower(click, cell.command, ids); break;
      case 'battlePlan': this.chooseDoctrine(click.plan, cell.label.text, ids); break;
      case 'science': this.client.command({ type: 'purchaseScience', player, science: click.science }); break;
      case 'switchWeapon': this.client.command({ type: 'switchWeapon', player, objects: ids, slot: click.slot }); break;
      case 'fireWeapon':
        if (click.target.kind === 'none') this.client.command({ type: 'fireWeapon', player, objects: ids, slot: click.slot });
        else this.armTargeting(startFireTargeting(click, cell.command, ids), cell.command, `Aim ${cell.label.text}`);
        break;
      case 'enter': this.armTargeting(startEnterTargeting(click, cell.command, ids), cell.command, `${cell.label.text}: left-click a target`); break;
      case 'powerConstruct': this.startPowerPlacement(click, first); break;
      case 'hackInternet': this.client.command({ type: 'hackInternet', player, objects: ids }); break;
      case 'combatDrop':
        if (click.target.kind === 'none') this.client.command({ type: 'combatDrop', player, objects: ids });
        else this.armTargeting(startDropTargeting(click, cell.command, ids), cell.command, `${cell.label.text}: left-click a point or a target`);
        break;
      // FI-5f: Fray's field orders. Tow goes from the selected Tinkers with a free hitch; Set down and a kit go to the whole selection (the sim skips a unit they do not concern)
      case 'towWreck': {
        const tow = this.client.ui?.field?.tow;
        const free = (tow?.tinkers ?? []).filter((id) => !(tow?.towing ?? []).includes(id));
        if (free.length > 0) this.armTargeting(startTowTargeting(cell.command, free), cell.command, `${cell.label.text}: left-click a wreck`);
        break;
      }
      case 'releaseWreck': this.client.command({ type: 'releaseWreck', player, objects: ids }); break;
      case 'fitKit': this.client.command({ type: 'fitKit', player, objects: ids, kit: click.kit }); break;
      case 'none': break;
    }
  }

  // ── Milestone 6b: powers, targeting, promotion, timers ──────────────────────

  /** The shortcut bar, the promotion panel and the timer list from the sim's latest answers. */
  private refreshPower(): void {
    const ui = this.client.ui;
    const store = this.client.store;
    const me = store.players[LOCAL];
    if (!this.skirmishLive || ui === null || me === undefined) return;
    this.powerUi.setShortcuts(ui.panel, me.powers, store.tick, this.altSkins !== null ? me : undefined, (ref) => this.nameOf(ref)); // 2050: a power whose card is not taken reads its rank, not a clock
    // a match that has ended has no promotion left to take: the Rank button stays down
    this.powerUi.setPromotion(ui.panel, this.lastOutcome === null ? { rank: me.rank, skillPoints: me.skillPoints, sciencePurchasePoints: me.sciencePurchasePoints } : undefined);
    // a purchase point is easy to miss (nobody told solar.io the button existed): say so when one arrives, and the button itself is drawn in the accent
    if (this.book !== null && ui.panel.purchase.length > 0 && this.lastOutcome === null) {
      const note = promotionPointNotice(this.book, me.rank, this.lastPromoPoints, me.sciencePurchasePoints);
      if (note !== null) this.hud.say(note, 7000);
      this.lastPromoPoints = me.sciencePurchasePoints;
    }
    // the doctrine badge from the modules (the sim emits no `battlePlanChanged`): the active plan, named as its button is
    const bp = ui.panel.battlePlan?.active ?? null;
    if (bp !== this.planBadge?.plan) {
      this.planBadge = bp === null ? null : { plan: bp, label: this.doctrineName(bp) ?? PLAN_LABELS[bp] };
      this.powerUi.setBadge(this.planBadge);
    }
    const noRush = this.lastOutcome === null ? noRushLeft(store.tick, this.noRushTicks) : null; // a match that has ended has no window to count down
    this.powerUi.setNoRush(noRush === null ? null : noRush.text);
    // the window ends while the player watches: say so once (a game loaded after the end, or with no window, never saw it running)
    if (noRush !== null) this.noRushSeen = true;
    else if (this.noRushSeen) { this.noRushSeen = false; this.hud.say(NO_RUSH_OVER_TEXT, 6000, 'norush'); }
    // ways to win: the domination countdown, from the sim's `ui` answer (so it is right after a load), and one line when a hold starts or breaks in view
    const friend = (p: number): boolean => this.relation(LOCAL, p) === 'allies';
    const hold = dominationLeft(store.tick, ui.domination, LOCAL, friend);
    this.powerUi.setDomination(hold === null ? null : { text: hold.text, ours: hold.ours, progress: hold.progress });
    this.powerUi.setObjectives(this.lastOutcome === null ? ui.objectives ?? null : null);
    const change = dominationChange(this.holdSeen, ui.domination, LOCAL, this.lastOutcome !== null, friend);
    this.holdSeen = change.seen;
    if (change.notice !== null) this.hud.say(change.notice, 7000, 'domination');
    // the sim keeps a paused (unpowered, EMP'd, hacked) superweapon's row: the 2050 list shows it frozen with its reason; the Zero Hour list keeps showing the running ones only
    const shown = this.skinAudioOnly ? store.players : store.players.map((p) => ({ publicTimers: p.publicTimers.filter((t) => !t.paused) }));
    this.powerUi.setTimers(buildTimers(shown, store.tick, LOCAL, (power) => (this.book === null ? null : superweaponName(power, (k) => this.book?.string(k) ?? null)) ?? this.powerLabel(power)));
  }

  /** The name of a doctrine as its shortcut button reads (Siege, Fortify, Hunt); null when the faction has no such button. */
  private doctrineName(plan: BattlePlanKind): string | null {
    const b = this.client.ui?.panel.shortcuts.find((s) => battlePlanOf(s.options ?? []) === plan);
    return b === undefined ? null : this.book?.command(b.command).label?.text ?? null;
  }

  /** The label of a power: the name on its shortcut button when the player has one, else the ruleset id made readable (`pk.SuperweaponNapalmStrike` is "Napalm Strike"). */
  private powerLabel(power: string): string {
    const button = this.client.ui?.panel.shortcuts.find((b) => b.power?.power === power);
    const text = button === undefined ? undefined : this.book?.command(button.command).label?.text;
    if (text !== undefined) return text;
    return localName(power).replace(/^[A-Za-z]{3,5}_/, '').replace(/^(Superweapon|SpecialPower)/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim() || power;
  }

  /** A power button was clicked: fire it at once, or start aiming it. */
  private firePower(click: Extract<import('@threat-command/client/ui/controlBarModel').ButtonClick, { kind: 'power' }>, command: string, selection: readonly number[]): void {
    if (click.target.kind === 'none' || click.target.kind === 'selection') { this.client.command(immediateCommand(click, LOCAL, selection)); return; }
    if (click.target.kind === 'enemyPlayer') { this.openHackPicker(click, selection); return; }
    this.endPlacement();
    this.rallyArmed = false;
    this.targeting = startTargeting(click, selection);
    this.targetCommand = command;
    this.targetVerdict = null;
    this.targetAsked = { id: 0, key: '' };
    // the clicked button's own name (a unit's ability, the Comet's "Line run", is on no shortcut button, so `powerLabel` alone fell back to the raw power id)
    const name = this.book?.command(command).label?.text ?? this.powerLabel(click.power);
    this.powerUi.setBanner(click.target.kind === 'line'
      ? `Aim ${name}: press where the line starts, drag, release where it ends (right-click or Escape cancels)`
      : `Aim ${name}: left-click a target, right-click or Escape cancels`);
  }

  /** Null Directive pilot P4: the hack button lists the enemies still in the game and what can be hacked; the pick is one command (`targetPlayer`, `category`). */
  private openHackPicker(click: Extract<import('@threat-command/client/ui/controlBarModel').ButtonClick, { kind: 'power' }>, selection: readonly number[]): void {
    const facts = click.hack;
    if (facts === undefined) { this.hud.say('Select the headquarters to hack from.', 3000); return; }
    if (facts.enemies.length === 0) { this.hud.say('No enemy left to hack.', 3000); return; }
    if (facts.hackers < 1) { this.hud.say('Put hackers inside the headquarters first: each adds a second to the hack.', 4500); return; }
    this.hackFrom = { power: click.power, shortcut: click.shortcut, sources: [...selection] };
    const view = this.client.store.players[LOCAL]?.powers.find((p) => p.power === click.power);
    this.hackPicker.open({
      title: this.powerLabel(click.power), facts, nameOf: (p) => this.nameOfPlayer(p), colorOf: (p) => this.colorOf(p),
      factionOf: (p) => this.skirmishPlayers.find((x) => x.player === p)?.faction ?? null,
      cooldown: readoutOf(view, this.client.store.tick).label || 'Ready',
    });
  }

  /** GLA milestone: aim a button that is not a special power (an enter-type or a weapon button) with the same targeting machinery. */
  private armTargeting(state: TargetingState, command: string, banner: string): void {
    this.endPlacement();
    this.rallyArmed = false;
    this.targeting = state;
    this.targetCommand = command;
    this.targetVerdict = null;
    this.targetAsked = { id: 0, key: '' };
    this.powerUi.setBanner(`${banner} (right-click or Escape cancels)`);
  }

  /** The Sneak Attack: the ghost of the button's object follows the pointer like a structure's; a click at a legal spot fires the power there. */
  private startPowerPlacement(click: Extract<import('@threat-command/client/ui/controlBarModel').ButtonClick, { kind: 'powerConstruct' }>, source: number): void {
    this.endPlacement();
    this.endTargeting();
    this.placement = startPlacement(click.object, click.shortcut ? 0 : source, 0, { power: click.power, shortcut: click.shortcut });
    this.makeGhost(click.object);
    this.hud.say(`Placing ${this.nameOf(click.object)}: left-click to call it in, wheel or Z / X to turn, right-click or Escape to cancel.`, 6000, PLACING_HINT);
    if (!this.skinTemplates.has(click.object) && this.skinsOpen) {
      prefetchArtFor(this.altSkins, click.object);
      void this.requestSkin(click.object, PRIORITY.interactive).then((skin) => { if (skin && this.placement?.template === click.object) this.makeGhost(click.object); });
    }
  }

  private endTargeting(): void {
    this.targeting = null;
    this.lineDrag = null;
    this.lineCursor?.show(null);
    this.powerUi?.setBanner(null);
    this.powerUi?.showRing(null, true);
    if (this.gs) this.gs.canvas.style.cursor = '';
  }

  /** What the pointer is over while aiming: an object when the button takes one, else the ground point. */
  private targetHover(x: number, y: number): Hover | null {
    const t = this.targeting;
    if (t === null) return null;
    const ground = this.gs.groundAt(x, y);
    if (t.tow === true) {
      // a wreck is not selectable, so it is not among the pickables: the Tow picks among the wrecks in sight
      const id = pickObject(this.wreckPickables(), x, y, 40);
      const p = id === null ? undefined : this.client.store.cur.get(id);
      if (p !== undefined) return { kind: 'object', id: p.id, relation: 'neutral', pos: { x: p.x, y: p.y } };
      return ground === null ? null : { kind: 'ground', pos: { x: ground.x, y: ground.y } };
    }
    if (t.target.kind === 'target' && (t.target.enemy || t.target.ally || t.target.neutral)) {
      // the badge floating over a map structure reads as the thing to click (it is the capture point's mark), and it stands clear above the building's own pick area
      const m = this.gs.transform();
      const id = this.structureBadges?.at(x, y, (sx, sy, sz) => projectToScreen(m, sx, sy, sz, this.gs.width, this.gs.height)) ?? pickObject(this.pickables(), x, y, 34);
      const p = id === null ? undefined : this.client.store.cur.get(id);
      if (p !== undefined) return { kind: 'object', id: p.id, relation: p.owner === LOCAL ? 'ally' : p.owner === 0 ? 'neutral' : 'enemy', pos: { x: p.x, y: p.y } };
    }
    return ground === null ? null : { kind: 'ground', pos: { x: ground.x, y: ground.y } };
  }

  /** Per frame while aiming: asks the sim about the hover, draws the ring (projected from the def's radius) and the cursor. */
  private updateTargeting(): void {
    const t = this.targeting;
    if (t === null) return;
    if (t.target.kind === 'line') { this.updateLineCursor(t.power, t.target.max); return; }
    const hover = this.pointer.inside ? this.targetHover(this.pointer.x, this.pointer.y) : null;
    if (hover !== null) {
      const key = `${this.targetCommand}:${hover.kind === 'object' ? hover.id : ''}:${Math.round(hover.pos.x / 10)},${Math.round(hover.pos.y / 10)}`;
      if (key !== this.targetAsked.key) {
        const id = this.client.askPowerTarget({ command: this.targetCommand, ...(t.tow === true ? { action: TOW_ACTION } : {}), ...(t.sources[0] !== undefined ? { actor: t.sources[0] } : {}), ...(hover.kind === 'object' ? { obj: hover.id } : { x: hover.pos.x, y: hover.pos.y }) });
        this.targetAsked = { id, key };
      }
    }
    const answered = this.targetVerdict !== null && this.targetVerdict.id === this.targetAsked.id ? this.targetVerdict.verdict : undefined;
    const ring = ringFor(t, hover, answered as string | null | undefined);
    const valid = ring !== null ? ring.valid : hover !== null && answered === undefined ? true : answered === null;
    if (ring === null) this.powerUi.showRing(null, true);
    else {
      const m = this.gs.transform();
      const height = this.heightFn();
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const wx = ring.x + Math.cos(a) * ring.radius;
        const wy = ring.y + Math.sin(a) * ring.radius;
        const s = projectToScreen(m, wx, height(wx, wy) + 1, -wy, this.gs.width, this.gs.height);
        if (s !== null) pts.push({ x: s.x, y: s.y });
      }
      this.powerUi.showRing(pts, ring.valid);
    }
    this.gs.canvas.style.cursor = hover === null ? 'default' : valid ? (cursorModeOf(t.target) === 'ground' ? 'crosshair' : 'cell') : 'not-allowed';
  }

  /**
   * FI-6a-10: per frame while a line power is aimed. Before the press, the start marker under the pointer; while dragging, the line from the press to the pointer clamped to the
   * button's maximum (`lineAim`), what lands on it (`lineMarksOf`: the Comet's six blasts at their radius), the cap's arc near B and, past the cap, the tail to the pointer. Every
   * point is worked out on the ground and projected here; ui/lineCursor.ts draws them.
   */
  private updateLineCursor(power: string, max: number): void {
    const drag = this.lineDrag;
    const ground = this.pointer.inside ? this.gs.groundAt(this.pointer.x, this.pointer.y) : null;
    this.gs.canvas.style.cursor = 'crosshair';
    const m = this.gs.transform();
    const height = this.heightFn();
    // a point on the ground, or (`z` given) at that height: a footprint is drawn flat at its centre's height, so a blast on a slope reads as a clean ellipse, not a torn one
    const proj = (p: { x: number; y: number }, z?: number): { x: number; y: number } | null => {
      const s = projectToScreen(m, p.x, (z ?? height(p.x, p.y)) + 1, -p.y, this.gs.width, this.gs.height);
      return s === null ? null : { x: s.x, y: s.y };
    };
    const projAll = (list: readonly { x: number; y: number }[], z?: number): { x: number; y: number }[] => list.flatMap((p) => { const s = proj(p, z); return s === null ? [] : [s]; });
    if (drag === null) {
      const at = ground === null ? null : proj(ground);
      this.lineCursor.show(at === null ? null : { phase: 'hover', from: at, to: at, valid: true, clamped: false, pointer: null, drops: [], reach: [], reachShare: 0 });
      return;
    }
    if (ground !== null) drag.last = { x: ground.x, y: ground.y };
    const aim = lineAim(drag.a, drag.last ?? drag.a, max);
    const from = proj(aim.a);
    const to = proj(aim.b);
    if (from === null || to === null) { this.lineCursor.show(null); return; }
    const marks = this.lineMarksOf(power);
    // T2: the power's length rule (the Strike Corridor: 120 to 600, refused past the cap), its bombed strip and its approach (lineTarget.ts)
    const rule = lineRuleOf(max, marks);
    const check = lineCheck(rule, aim.a, aim.pointer);
    const len = Math.hypot(aim.b.x - aim.a.x, aim.b.y - aim.a.y);
    const drops = marks === null ? [] : lineMarkPoints(marks, aim.a, aim.b).flatMap((c) => {
      const centre = proj(c);
      return centre === null ? [] : [{ centre, ring: marks.radius > 0 && marks.strip !== true ? projAll(ringPoints(c, marks.radius, 28), height(c.x, c.y)) : [] }];
    });
    this.lineCursor.show({
      phase: 'drag', from, to, valid: check.fault === null, clamped: aim.clamped, pointer: aim.clamped ? proj(aim.pointer) : null,
      drops, reach: projAll(reachArc(aim.a, aim.pointer, max, 0.2, 16)), reachShare: aim.reach,
      fault: rule.min > LINE_MIN_LENGTH || rule.overMax === 'refuse' ? check.fault : null,
      strip: marks?.strip === true ? projAll(stripOutline(aim.a, aim.b, marks.radius), height(aim.a.x, aim.a.y)) : [],
      minRing: rule.min > LINE_MIN_LENGTH && check.fault === 'short' ? projAll(ringPoints(aim.a, rule.min, 40), height(aim.a.x, aim.a.y)) : [],
      approach: (marks?.approach ?? 0) > 0,
      approachFrom: marks?.strip === true && len > 0 ? proj({ x: aim.a.x - ((aim.b.x - aim.a.x) / len) * marks.radius, y: aim.a.y - ((aim.b.y - aim.a.y) / len) * marks.radius }, height(aim.a.x, aim.a.y)) : null,
    });
  }

  /** What the line power `power` marks on its line, from the running game's ruleset (null: the line alone). */
  private lineMarksOf(power: string): LineMarks | null {
    const rules = this.rulesFiles;
    if (rules === null) return null;
    if (this.lineMarks?.rules !== rules) {
      this.lineMarks = { rules, marks: lineMarksFrom((rules['objects']?.entries ?? []) as Parameters<typeof lineMarksFrom>[0], (rules['weapons']?.entries ?? []) as Parameters<typeof lineMarksFrom>[1]) };
    }
    return this.lineMarks.marks.get(power) ?? null;
  }

  /** The press of a line aim: the ground point under the pointer is A. */
  private linePress(x: number, y: number): void {
    const g = this.gs.groundAt(x, y);
    if (g) this.lineDrag = { a: { x: g.x, y: g.y }, last: { x: g.x, y: g.y } };
  }

  /** The release of a line aim: one command from A to the released ground point (clamped to the maximum length; off the ground, the last ground point dragged over); a plain click draws nothing and the aim stays. */
  private lineRelease(x: number, y: number): void {
    const t = this.targeting;
    const drag = this.lineDrag;
    this.lineDrag = null;
    this.lineCursor.show(null);
    const g = this.gs.groundAt(x, y) ?? drag?.last ?? null;
    if (t === null || drag === null || g === null) return;
    const rule = t.target.kind === 'line' ? lineRuleOf(t.target.max, this.lineMarksOf(t.power)) : undefined;
    const command = lineCommand(t, LOCAL, drag.a, { x: g.x, y: g.y }, rule);
    if (command === null) { this.hud.say(lineRefusal(rule, drag.a, { x: g.x, y: g.y }), 2400); return; }
    this.client.command(command);
    this.endTargeting();
  }

  /** Left-click while aiming: the command the confirmed target becomes, unless the sim already said the target is invalid. */
  private targetClick(x: number, y: number): void {
    const t = this.targeting;
    if (t === null) return;
    const hover = this.targetHover(x, y);
    if (hover === null) return;
    const refused = this.targetVerdict !== null && this.targetVerdict.id === this.targetAsked.id && this.targetVerdict.verdict !== null;
    const command = refused ? null : confirmCommand(t, LOCAL, hover);
    if (command === null) { this.hud.say('Invalid target', 1200); return; }
    this.client.command(command);
    this.endTargeting();
  }

  /**
   * A left press on the minimap while a power is armed fires it at that world point (the usual RTS way to aim a superweapon at a base the camera is not over). Only a one-click ground target
   * does: a line, an object-only power, a Tow or an enter order has no point to give, so the press looks as before. The sim judges the point; a refusal is said on the message line. With no power armed, an armed order takes the point (`minimapArmedOrder`).
   */
  private minimapAim(x: number, y: number, shift: boolean): boolean {
    const t = this.targeting;
    if (t === null) return this.minimapArmedOrder({ x, y }, shift);
    const command = confirmCommand(t, LOCAL, { kind: 'ground', pos: { x, y } });
    if (command === null) return false;
    this.client.command(command);
    this.endTargeting();
    return true;
  }

  /** The same press with an order armed (Attack Move, Guard, Guard Area, Patrol, a rally point): it takes the radar's point as it would a point on the ground, instead of moving the camera. */
  private minimapArmedOrder(to: { x: number; y: number }, shift: boolean): boolean {
    if (this.rallyArmed) {
      const ids = [...this.selected];
      if (ids.length > 0) this.client.command({ type: 'setRally', player: LOCAL, objects: ids, to });
      this.rallyArmed = false;
    } else if (this.armedZone) {
      this.cancelZone();
      this.issue(zoneOrder(to, to, 0));
    } else if (this.armedGuard !== null) {
      this.issue({ kind: 'guard', mode: this.armedGuard, at: to });
      this.armedGuard = null;
    } else if (this.armedAttackMove) {
      this.issue({ kind: 'attackMove', ground: to, queue: this.queueing(shift) });
      this.armedAttackMove = false;
    } else if (this.armedPatrol !== null) this.patrolPoint(to, shift);
    else return false;
    return true;
  }

  /** QA: what the power UI shows now. */
  powerUiState(): { shortcuts: unknown; promotion: unknown; timers: unknown; ring: { shown: boolean; valid: boolean; targeting: string | null } } {
    const u = this.powerUi;
    return { shortcuts: u.shortcuts, promotion: u.promotion, timers: u.timers, ring: { shown: u.ringShown, valid: u.ringValid, targeting: this.targeting?.power ?? null } };
  }

  /** QA: starts aiming a ground-target power as the button would (the buttons need a selected source and a power the ruleset names). */
  armPower(command: string, power: string, radius: number, selection: readonly number[]): void {
    this.firePower({ kind: 'power', power, target: { kind: 'target', position: true, enemy: false, neutral: false, ally: false }, radius, shortcut: false }, command, selection);
  }

  /** QA hook: draws rally flags directly (the sim's production slot, which supplies real rally points, is another package's). */
  showRallyFlags(markers: readonly { from: { x: number; y: number }; to: { x: number; y: number } }[]): number {
    this.rally.set(markers);
    return this.rally.shown;
  }

  /** Milestone 3b: the model of each map bridge follows the damage condition of its sim object (the generic bridge object stands at the bridge's middle). */
  private syncBridgeModels(poses: Iterable<Pose>): void {
    for (const p of poses) {
      const kinds = this.client.catalog.get(p.template)?.kinds;
      if (kinds === undefined || !kinds.includes('bridge') || kinds.includes('landmarkBridge')) continue;
      const has = (name: string): boolean => (((p.conditions[conditionBit(name) >> 5] ?? 0) >>> (conditionBit(name) & 31)) & 1) === 1;
      this.mapLayer.setBridgeState(p.x, p.y, damageOfConditions(has));
    }
  }

  private kindsOf(id: number): readonly string[] {
    const p = this.client.store.cur.get(id);
    return p ? (this.client.catalog.get(p.template)?.kinds ?? []) : [];
  }

  private startPlacementMode(template: string, dozer: number): void {
    this.endPlacement();
    this.placement = startPlacement(template, dozer);
    this.makeGhost(template);
    this.hud.say(`Placing ${this.nameOf(template)}: left-click to build, wheel or Z / X to turn, right-click or Escape to cancel.`, 6000, PLACING_HINT);
    if (!this.skinTemplates.has(template) && this.skinsOpen) {
      prefetchArtFor(this.altSkins, template);
      void this.requestSkin(template, PRIORITY.interactive).then((skin) => { if (skin && this.placement?.template === template) this.makeGhost(template); });
    }
  }

  private makeGhost(template: string): void {
    this.ghost?.dispose();
    this.ghost = new PlacementGhost(this.gs.scene, this.client.catalog.get(template), this.skinTemplates.get(template), this.heightFn());
    this.placementHints3d ??= new PlacementHints3d(this.gs.scene, this.client.catalog, this.heightFn());
  }

  private endPlacement(): void {
    this.hud.clearSaid(PLACING_HINT);
    // a refused click's reason would otherwise outlive the placement, and read as the new building being refused
    this.hud.clearSaid(PLACING_REFUSED);
    this.placement = null;
    this.ghost?.dispose();
    this.ghost = null;
    this.placementHints3d?.dispose();
    this.placementHints3d = null;
    this.reasonLabel.show(null, 0, 0);
  }

  private onPlacementAnswer(id: number, code: LegalBuildCode, why: PlacementWhy): void {
    if (this.placement) this.placement = onAnswer(this.placement, id, code, why);
  }

  // ── per frame ───────────────────────────────────────────────────────────

  private syncOptions(dt: number): Parameters<UnitLayer['sync']>[1] {
    return {
      selected: this.shownSelection(), hovered: this.hoverId, viewer: this.sceneViewer, isFriend: (o) => isFriendOf(this.client.ready?.relations ?? null, this.sceneViewer, o), dt, nowMs: performance.now(), prev: this.client.store.prev, cur: this.client.store.cur,
      relationColors: this.sceneViewer !== 0 && this.colorOptions.relations, meshInside: this.meshInsideIds(),
      // a paused sim sends no snapshots: the store's last moving pair must not keep the walk cycles running
      tick: this.client.store.tick, tickMs: this.client.store.tickMs, paused: this.client.paused,
      // the applied playback speed the sim echoes: a tick's displacement is drawn at that many ticks per wall-clock second
      speed: this.client.stats?.speed ?? 1,
      seen: (x, y) => shroudAt(this.client.store.shroud, x, y) === 0, seenRev: this.client.store.shroudRev,
      ammo: (id) => this.client.ui?.inspect.find((v) => v.id === id)?.ammo,
    };
  }

  /** 2050 Argent: the person's armed units inside the Mesh as the latest tick told them; empty for a side with no Mesh. */
  private meshInsideIds(): ReadonlySet<number> {
    const marks = this.client.mesh;
    if (this.meshInside.of !== marks) this.meshInside = { of: marks, ids: new Set(marks?.inside ?? []) };
    return this.meshInside.ids;
  }

  private frame(): void {
    const now = performance.now();
    this.frameNo++;
    const frameMs = this.gs.engine.getDeltaTime();
    const dt = Math.min(0.1, frameMs / 1000);
    if (frameMs < 5000) this.timeline.frame(frameMs, now);
    if (this.fl !== null) {
      this.fl.frame(now, frameMs, this.frameCost.lastCpuMs, this.frameCost.lastDraws, this.frameCost.lastIndices);
      const rung = this.quality.current.name;
      if (rung !== this.lastRungName) { if (this.lastRungName !== '') this.fl.note('quality', { from: this.lastRungName, to: rung }); this.lastRungName = rung; }
    }
    if (frameMs < 1000) this.quality.frame(frameMs, now); // a longer gap is a pause (a hidden page, a recovery), not a slow frame
    if (this.editorHook !== null) { this.editorHook(dt); return; }
    // a Guard or Attack Move waiting for its click shows as a crosshair over the ground (EA changes the cursor); the original UI has no status line to say so (`html[data-armed]`, styles.css)
    const armed = armedKind(this.armedGuard, this.armedAttackMove || this.armedPatrol !== null, this.armedZone);
    if (armed !== (document.documentElement.dataset.armed ?? '')) { if (armed === '') delete document.documentElement.dataset.armed; else document.documentElement.dataset.armed = armed; }
    // Arrow keys (and W, A, S, D while the "WASD camera" option is on) and the screen edges pan; with the option off A, G and S are orders, as in the original game.
    const dir = cameraDirections(this.keymap, this.keys);
    const edge = this.pointer.inside ? edgePan(this.pointer.x, this.pointer.y, this.gs.width, this.gs.height) : { left: false, right: false, up: false, down: false };
    if (this.posed !== null) this.cam = { ...this.posed };
    else {
      this.cam = pan(this.cam, {
        left: dir.left || edge.left, right: dir.right || edge.right, up: dir.up || edge.up, down: dir.down || edge.down,
      }, dt, this.bounds, scrollScale(this.settings.scrollSpeed));
      // EA's camera limits: the height range of GameData.ini and the scroll bounds that keep the view inside the map (W3DView.cpp:1926, :473); `?cam=` presets and the bench keep their fixed cameras
      if (this.look.cam === null && !this.look.bench) this.cam = limitCamera(this.cam, this.bounds, this.gs.camera.fov, this.gs.width / Math.max(1, this.gs.height), this.zoomRange, this.cameraReach);
    }
    const shake = this.shaker.update(dt);
    this.gs.placeCamera(shake.x === 0 && shake.y === 0 ? this.cam : { ...this.cam, x: this.cam.x + shake.x, y: this.cam.y + shake.y });
    this.audio.listener = { x: this.cam.x, y: this.cam.y };
    if (this.skinAudioOnly) {
      this.audio.loopZoom = this.cam.zoom;
      this.audio.loopYaw = this.cam.yaw;
      const playing = this.skirmishLive && !this.client.paused && this.lastOutcome === null;
      this.audio.setAtmosphere(playing ? this.atmos2050()?.id ?? null : null);
    }
    void this.audio.pump(performance.now());

    this.clickMarks.update(now);
    const store = this.client.store;
    // the shroud: a new grid from the worker becomes the texture
    if (this.shroud && store.shroud !== null && store.shroudRev !== this.shroudSeen) {
      this.shroudSeen = store.shroudRev;
      this.shroud.update(store.shroud, this.fogLevel);
    }
    // 2050 open map (docs/plans/base-shield.md): the domes, in their owners' colours; null on a fog-of-war map, which leaves the pass exactly as it was
    this.shroud?.setOpen(this.client.shields, store.shroud?.cellSize ?? 40, this.colorOf);
    const poses = this.mapLayer.takeProps(store.frame(now));
    const viewRadius = lookLink.frame !== null ? footprintRadius(lookLink.frame) : Math.max(300, Math.min(1500, this.cam.zoom));
    this.mapLayer.cullProps(this.cam.x, this.cam.y, viewRadius);
    // art for any template that appeared (a built structure, a produced unit)
    if (this.skinsOpen) {
      // before the requests below, so what they ask for is queued in the right order; twice a second is often enough for a camera or a march
      let unrequested = false;
      for (const p of store.cur.values()) if (!this.skinRequested.has(p.template)) { unrequested = true; break; }
      if (unrequested || this.frameNo % 30 === 0) this.demandArt(viewRadius);
      for (const p of store.cur.values()) {
        if (!this.skinRequested.has(p.template)) void this.requestSkin(p.template);
        if (p.disguise !== null && !this.skinRequested.has(p.disguise.template)) void this.requestSkin(p.disguise.template);
        // a wreck draws the burnt-out art of the unit that died there, which may never have been in view (a wreck from a save, a death out of sight)
        if (p.deadTemplate != null && !this.skinRequested.has(`wreck:${p.deadTemplate}`)) void this.requestSkin(`wreck:${p.deadTemplate}`);
      }
    }
    if (this.frameNo % 3 === 0) {
      const over = this.pointer.inside && !this.dragStart;
      const items = over ? this.pickables() : [];
      this.hoverId = over ? pickObject(items, this.pointer.x, this.pointer.y, 30) : null;
      this.updateCursor(over);
    }
    this.advancePowers(now);
    this.units?.sync(poses, this.syncOptions(dt));
    if (this.garrisonBadges !== null) this.syncGarrisonBadges();
    if (this.frameNo % 6 === 0) this.syncBridgeModels(store.cur.values());
    const drained = this.client.drainEvents();
    for (const e of drained) this.onEvent(e, now);
    if (this.skinAudioOnly && this.skirmishLive) this.sound(interceptionCues(drained, (id) => {
      const p = store.cur.get(id) ?? store.prev.get(id);
      if (p === undefined || p.ghost || p.obscured || shroudAt(store.shroud, p.x, p.y) !== 0) return undefined;
      return isProjectileKinds(this.client.catalog.get(p.template)?.kinds ?? []) ? { x: p.x, y: p.y } : undefined;
    }));
    (this.domeLayer ??= new DomeLayer(this.gs.scene)).frame(this.client.domes, drained, store, now, this.heightFn(), this.colorOf);
    // after the events, so an `objectReplaced` has moved a selected Hive to its Drill Yard before the gone one is dropped
    for (const id of [...this.selected]) if (!store.cur.has(id) || store.cur.get(id)?.dead || store.cur.get(id)?.ghost) this.selected.delete(id);
    if (this.loopTracker !== null && now - this.loopSweepAt >= LOOP_SWEEP_MS) this.sweepLoops(now);
    const movement = this.movementLoops?.update(store, now, this.skirmishLive && this.audio.loopsAllowed && this.audio.catalog !== null && !this.client.paused);
    if (movement !== undefined && movement.length > 0) void this.audio.play(movement, now);
    this.overlays.showFrame(this.client.debugFrame, this.debug.paths, this.debug.ranges, (id) => this.units?.worldPoint(id) ?? null, this.heightFn());
    this.overlays.showGrid(this.client.debugGrid, this.debug.grid);
    this.syncSelection();
    this.updatePlacement(dt);
    this.updateTargeting();
    this.updateMissionAreas();
    this.updateZoneRings();
    this.updateMeshOverlay(now);
    this.updateQueuePaths();
    this.updateGla();
    this.updateTaps();
    this.updateTows();
    this.effects.update(now);
    this.updateTells(now);
    this.powerLayer?.layer.render();
    this.lookHost.frame({
      dt, nowMs: now, tick: store.tick, alpha: store.alpha(now), camera: this.lookCamera(), snapshot: this.lookSnapshot(), simEvents: drained, viewer: this.sceneViewer,
    });
    this.uiHost.frame(now, dt);
    this.musicPanel?.frame(this.skirmishLive);
    this.promoCards?.frame(this.skirmishLive && this.lastOutcome === null ? this.client.ui?.panel ?? null : null, store.players[LOCAL], store.tick);

    this.frames++;
    if (now - this.fpsAt > 1000) { this.fps = Math.round((this.frames * 1000) / (now - this.fpsAt)); this.frames = 0; this.fpsAt = now; }
    if (this.frames % 6 === 0) this.updateHud();
    if (this.frameNo % 4 === 0) this.drawMinimap();
    if (this.aiDebugOn) {
      if (this.frameNo % 30 === 0) for (const p of this.skirmishPlayers) if (p.kind === 'ai') this.client.askAiDebug(p.player);
      this.aiPanel.render(this.client.aiViews as ReadonlyMap<number, AiDebugView | null>, store.tick);
    }
  }

  // ── Look milestone seams (phase 0) ──────────────────────────────────────────

  private lookSnap: LookSnapshot | null = null;
  /** The two latest snapshots as the look systems read them (live views, no copies). */
  private lookSnapshot(): LookSnapshot {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const app = this;
    this.lookSnap ??= {
      get tick() { return app.client.store.tick; },
      get cur() { return app.client.store.cur; },
      get prev() { return app.client.store.prev; },
      kindsOf: (t) => app.client.catalog.get(t)?.kinds ?? [],
    };
    return this.lookSnap;
  }

  private lookCamera(): LookCamera {
    const gs = this.gs;
    const height = this.heightFn();
    return { x: this.cam.x, y: this.cam.y, yaw: this.cam.yaw, zoom: this.cam.zoom, width: gs.width, height: gs.height, heightAt: height, groundAt: (px, py) => gs.groundAt(px, py) };
  }

  /** What the look systems know of the map on screen (time of day, shadow colour, snow); null when none is shown. */
  private syncLookMap(loaded: LoadedMap | null, replay = false): void {
    this.replayLookMap = null;
    if (loaded === null) { this.lookHost.setMap(null); lookLink.forcedConditions = null; return; }
    const info: LookMapInfo = {
      id: loaded.id, timeOfDay: loaded.look.timeOfDay, shadowColor: loaded.look.shadowColor, snowy: loaded.map.weather === 'snowy',
      width: (loaded.map.grid.samplesX - 1 - 2 * loaded.map.grid.border) * 10, height: (loaded.map.grid.samplesY - 1 - 2 * loaded.map.grid.border) * 10,
    };
    this.lookHost.setMap(info);
    if (replay) this.replayLookMap = info;
    // every drawable follows the map's time of day and weather, the sim's own objects included (EA ForceModelsToFollowTimeOfDay / Weather)
    lookLink.forcedConditions = forcedConditionWords({ weather: info.snowy ? 'snowy' : 'normal', timeOfDay: info.timeOfDay }, conditionBit);
  }

  /** `?cam=` (QA): a fixed camera. `game` is EA's default view (pitch 37.5, height 232, 50 degrees of horizontal field of view). */
  private applyLookCamera(): void {
    const preset = this.look.cam;
    if (preset === null) return;
    const w = this.mapSize.width;
    const h = this.mapSize.height;
    if (preset.kind === 'game' || preset.kind === 'start') {
      const at = preset.kind === 'start' ? (this.mapInfo !== null ? (preset.index === 1 ? this.mapInfo.start2 : this.mapInfo.start1) : null) : null;
      this.cam = { x: at?.x ?? this.cam.x, y: at?.y ?? this.cam.y, zoom: GAME_ZOOM, yaw: 0, pitchDeg: GAME_PITCH_DEG };
      this.gs.setHorizontalFov(GAME_HFOV_DEG);
    } else {
      // straight down over the playable area, north up, fitted to the render aspect with a 4 percent margin
      const aspect = this.gs.width / Math.max(1, this.gs.height);
      const tanH = Math.tan((GAME_HFOV_DEG * Math.PI) / 360);
      const dist = Math.max(w / 2 / tanH, h / 2 / (tanH / aspect)) * 1.04;
      this.cam = { x: w / 2, y: h / 2, zoom: dist, yaw: 0, pitchDeg: 89.9 };
      this.gs.setHorizontalFov(GAME_HFOV_DEG);
    }
  }

  /** `?bench=look`: Tournament Desert with two Hard AIs fast-forwarded to tick 9000, the camera on the fight, then `seconds` of measured play. */
  private async runBenchGame(seconds = 30): Promise<BenchResult> {
    await this.openMapList();
    const id = 'zh.tournament-desert';
    const model = setupFromParams(new URLSearchParams('faction=usa&ai=hard'), id, this.mapPlayers.get(id) ?? 2);
    await this.beginSkirmish(model, 'hard');
    // WP-A: the sources of the forced superweapons are made now, while the replay runs to the bench tick, so the particle cannon (a 7,200 tick reload) is ready when it is used
    this.benchPlaceSuperweapons();
    const target = this.look.freeze ?? BENCH_TICK;
    const deadline = performance.now() + 15 * 60_000;
    // the sim pauses itself at the target; the last tick message was sent just before that, so its `paused` flag is stale: the tick alone says it is there
    while (this.client.store.tick < target) {
      if (performance.now() > deadline) throw new Error(`bench: the replay did not reach tick ${target}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    this.client.command({ type: 'debug.reveal', player: 1, to: 1 });
    this.client.stepOnce();
    await new Promise((r) => setTimeout(r, 300));
    // the camera on the fight: the centre of everything alive that belongs to a player
    let sx = 0, sy = 0, n = 0;
    for (const p of this.client.store.cur.values()) if (p.owner > 0 && !p.dead) { sx += p.x; sy += p.y; n++; }
    if (n > 0) this.cam = { ...this.cam, x: sx / n, y: sy / n };
    this.hud.setMode(`bench: ${this.look.res ? `${this.look.res.width}x${this.look.res.height}` : 'window size'}, tick ${this.client.store.tick}`);
    this.client.resume();
    const stop = this.benchForceSuperweapons({ x: sx / Math.max(1, n), y: sy / Math.max(1, n) });
    try {
      return await runBench(this.gs.scene, this.gs.engine, this.lookHost, () => this.client.store.tick, { seconds });
    } finally {
      stop();
    }
  }

  /** WP-A bench: spawns the particle cannon with its power, and the artillery, near a corner of the map, for the human player. */
  private benchPlaceSuperweapons(): void {
    const { width: w, height: h } = this.mapSize;
    const put = (template: string, x: number, y: number): void => this.client.command({ type: 'debug.spawn', player: LOCAL, template, owner: LOCAL, pos: { x, y, z: 0 }, yaw: 0 });
    put('zh.AmericaParticleCannonUplink', w * 0.5, h * 0.06);
    put('zh.AmericaPowerPlant', w * 0.5 + 90, h * 0.06);
    put('zh.AmericaPowerPlant', w * 0.5 - 90, h * 0.06);
  }

  /**
   * WP-A bench: at fixed ticks after the bench tick, a particle cannon shot, a neutron missile blast and an artillery barrage at the centre of the fight (the sim's own powers and weapons; the
   * nuke's 10,800 tick reload is out of reach of a 30 s window, so its missile is made at the target and killed, which runs the missile's own death: the blast, the shock rings, the flash and the shake).
   * Returns the function that stops the schedule.
   */
  private benchForceSuperweapons(at: { x: number; y: number }): () => void {
    const plan: { tick: number; run: () => void; done: boolean }[] = [
      { tick: BENCH_TICK + 90, done: false, run: () => {
        const src = [...this.client.store.cur.values()].find((p) => p.template === 'zh.AmericaParticleCannonUplink' && p.owner === LOCAL);
        if (src !== undefined) this.client.command({ type: 'specialPower', player: LOCAL, objects: [src.id], power: 'zh.SuperweaponParticleUplinkCannon', pos: { x: at.x, y: at.y } });
      } },
      { tick: BENCH_TICK + 240, done: false, run: () => this.client.command({ type: 'debug.spawn', player: LOCAL, template: 'zh.NeutronMissile', owner: LOCAL, pos: { x: at.x + 160, y: at.y - 120, z: 20 }, yaw: 0 }) },
      { tick: BENCH_TICK + 245, done: false, run: () => {
        const m = [...this.client.store.cur.values()].filter((p) => p.template === 'zh.NeutronMissile' && p.owner === LOCAL).map((p) => p.id);
        if (m.length > 0) this.client.command({ type: 'debug.kill', player: LOCAL, objects: m });
      } },
      { tick: BENCH_TICK + 420, done: false, run: () => {
        for (let i = 0; i < 4; i++) this.client.command({ type: 'debug.spawn', player: LOCAL, template: 'zh.ChinaVehicleInfernoCannon', owner: LOCAL, pos: { x: at.x - 160 + i * 40, y: at.y - 200, z: 0 }, yaw: Math.PI / 2 });
      } },
      { tick: BENCH_TICK + 430, done: false, run: () => {
        const ids = [...this.client.store.cur.values()].filter((p) => p.template === 'zh.ChinaVehicleInfernoCannon' && p.owner === LOCAL).map((p) => p.id);
        if (ids.length > 0) this.client.command({ type: 'attackPosition', player: LOCAL, objects: ids, to: { x: at.x, y: at.y } });
      } },
    ];
    const iv = setInterval(() => {
      const t = this.client.store.tick;
      for (const p of plan) if (!p.done && t >= p.tick) { p.done = true; p.run(); }
    }, 40);
    return () => clearInterval(iv);
  }

  private shroudSeen = -1;

  /** The 2050 shell's tap on the events (the first-time tips; ui/theme2050/tips.ts). */
  eventTap: ((e: SimEvent, viewer: number, ownerOf: (object: number) => number | undefined) => void) | null = null;

  private onEvent(e: SimEvent, nowMs: number): void {
    if (!this.replayActive) {
      this.eventTap?.(e, LOCAL, (o) => this.client.store.cur.get(o)?.owner ?? this.client.store.prev.get(o)?.owner);
      if (e.type === 'overlayApplied' && e.changed > 0) this.modded = true;
      if (e.type === 'overlayApplied' || (e.type === 'commandRejected' && e.commandType === 'overlay.apply')) this.tuning.onSimEvent(e);
    }
    this.holeTimers.onEvent(e);
    this.powerLayer?.layer.event(e);
    switch (e.type) {
      case 'objectReplaced': {
        // a Hive that unpacked, a Drill Yard that packed (docs/components/pack-unpack.md): the selection follows the new id
        if (this.selected.delete(e.from)) this.selected.add(e.to);
        break;
      }
      case 'objectDied': {
        this.selected.delete(e.victim);
        const store = this.client.store;
        this.units?.noteDied(e.victim, store.cur.get(e.victim) ?? store.prev.get(e.victim), nowMs);
        break;
      }
      case 'commandRejected':
        // Fray's field orders (FI-5f UI) say what to do about it: no room to set the wreck down, too far from a place that fits kits, a wreck that cannot be towed
        if (e.player === LOCAL && fieldRefusal(e.commandType, e.reason, this.fitPlace) !== null) { this.hud.say(fieldRefusal(e.commandType, e.reason, this.fitPlace) as string, 5000, 'field'); break; }
        if (e.player === LOCAL) this.hud.say(`${reasonText(e.reason, e.objects.map((o) => this.queueMax.get(o)).find((n) => n !== undefined)) ?? e.reason}`);
        break;
      case 'supplyDelivered': {
        const w = this.units?.worldPoint(e.center);
        if (w) this.floatText(`+$${e.amount}`, w);
        break;
      }
      case 'boxGained': {
        // the 2050 game only, as the low power notice: a drained dock was silent, and the gatherers go on to the next one (or wait, with none left)
        const note = this.skinAudioOnly ? dockExhaustedNote(e.stock, this.client.store.cur.get(e.truck)?.owner, LOCAL) : null;
        if (note !== null) this.hud.say(note, 6000, 'supply');
        break;
      }
      case 'powerChanged':
        if (e.player === LOCAL && this.skinAudioOnly) { // the 2050 game only (`skinAudioOnly` is set by it alone): Zero Hour has the announcer's "Low power" and its power bar
          // a faction with brown-out tiers (the Null Directive) says its tier instead, below; the others keep the one message
          if (e.brownOut && !this.brownedOut && e.brownoutTier === undefined) this.hud.say('Low power: production is slower, radar and powered defences are offline', 6000, 'low-power');
          else if (!e.brownOut && this.brownedOut) this.hud.say('Power restored', 3000, 'low-power');
          this.brownedOut = e.brownOut;
        }
        break;
      case 'brownoutTierChanged':
        // the tier changed (docs/components/power-upkeep.md): name it; recovery is the 'Power restored' above
        if (e.player === LOCAL && this.skinAudioOnly && e.tier > 0) this.hud.say(brownoutTierNote(e.tier), 6000, 'low-power');
        break;
      case 'cashReceived': {
        // a Drop Pad took its crate in, a Bazaar paid its period. The 2050 game only: Zero Hour's derricks and crates keep drawing what they drew (the sim event is the same in both)
        const w = this.skinAudioOnly ? this.units?.worldPoint(e.source) : undefined;
        if (w) this.floatText(`+$${e.amount}`, w);
        break;
      }
      case 'clearedForConstruction': {
        const g = this.client.catalog.get(e.footprint.template)?.geometry;
        if (g) this.mapLayer.hideScenery({ center: e.footprint.center, halfX: g.majorRadius, halfY: g.minorRadius, yaw: e.footprint.yaw });
        break;
      }
      case 'weaponFired': this.units?.flash(e.source, nowMs); break;
      case 'salvaged': {
        // the pickup flash over the unit that took the crate (the crate itself is already gone) and what it gave
        const by = this.client.store.cur.get(e.by) ?? this.client.store.prev.get(e.by);
        if (by !== undefined) {
          this.effects.flash({ x: by.x, y: by.y }, SALVAGE_FLASH[e.kind], nowMs);
          const w = this.units?.worldPoint(e.by);
          if (w && by.owner === LOCAL) this.floatText(salvageText(e.kind, e.amount), w);
        }
        break;
      }
      case 'riderChanged': {
        const p = this.client.store.cur.get(e.id);
        if (p !== undefined && p.owner === LOCAL) {
          const w = this.units?.worldPoint(e.id);
          const rider = e.rider === null ? undefined : this.client.store.cur.get(e.rider) ?? this.client.store.prev.get(e.rider);
          if (w) this.floatText(riderToast(e.rider === null ? null : rider === undefined ? 'rider' : this.nameOf(rider.template)), w);
        }
        break;
      }
      case 'ownerChanged': {
        // 2050 map structures (objectives O11): the person took one or lost one. Garrisoned buildings change owner too, but carry no `objective` facts: their badge says it
        const t = (this.client.store.cur.get(e.id) ?? this.client.store.prev.get(e.id))?.template;
        const f = t === undefined || e.reason === 'debug' ? undefined : this.objectiveOf(t);
        const note = f === undefined || t === undefined ? null : objectiveOwnerNotice(e, f, this.nameOf(t), LOCAL, (p) => this.nameOfPlayer(p));
        if (note !== null) this.hud.say(note.text, note.ms, note.tag);
        this.sayTurncoat(e);
        break;
      }
      case 'objectCreated':
        // remembered a moment for the War Factory's notice (`noteFactoryGroups`): which of the person's new units came out of it
        if (e.owner === LOCAL && this.objectives2050) { this.madeLately.push({ id: e.id, template: e.template, tick: e.tick }); if (this.madeLately.length > 64) this.madeLately.splice(0, this.madeLately.length - 64); }
        break;
      case 'vehicleSniped': this.hud.say('A vehicle was left unmanned: any infantry can take it.', 2500); break;
      case 'caveIn': if (e.player === LOCAL) this.hud.say(`The last tunnel fell: ${e.killed.length} lost`, 4000); break;
      case 'specialPowerFired': {
        this.sayTurncoat(e);
        const store = this.client.store;
        const at = e.pos ?? (e.target !== undefined ? store.cur.get(e.target) : undefined);
        const src = store.cur.get(e.source);
        if (at !== undefined) this.effects.fire({ x: at.x, y: at.y }, src === undefined ? null : { x: src.x, y: src.y, z: src.z }, nowMs);
        // a pulse with no point (the Argent Hush's silence): its ring on the source, as wide as its reach, for every viewer who sees the source
        const ring = pulseRingFor(e, this.pulseRadii(), (id) => store.cur.get(id));
        if (ring !== null) this.effects.pulse(ring, ring.radius, SILENCE_RIM, nowMs);
        // the target marker (the 2050 game): public to every player, a flash unless the strike is still on its way. A line launch (the Deep Bore: `to`) has its lane drawn by its field look instead
        // (fieldLook.ts), so no ring is put at its start; a line strike's event has no B, so only the player who ordered it knows where it ends
        if (at !== undefined && e.to === undefined) {
          const line = e.player === LOCAL ? this.client.orderedLines.get(e.power) : undefined;
          const to = line !== undefined && Math.hypot(line.a.x - at.x, line.a.y - at.y) < 2 ? { to: line.b } : {};
          this.tellLayers?.tells.fired({ source: e.source, power: e.power, pos: { x: at.x, y: at.y }, ...to }, e.player, nowMs, e.tick);
        }
        break;
      }
      case 'specialPowerCompleted': this.tellLayers?.tells.completed(e.creator, e.power, nowMs); break;
      case 'specialAbilityEnded': this.tellLayers?.tells.completed(e.source, e.power, nowMs); break; // a capture or hack has no object to die: the unit's ability ending ends its marker
      case 'specialPowerReady': if (e.player === LOCAL) this.powerUi.flashReady(e.power); break;
      case 'specialPowerRunLost':
        if (e.player === LOCAL) {
          this.lostRun = { tick: e.tick, text: runLostText(e.power) };
          this.hud.say(this.lostRun.text, 9000);
        }
        break;
      // the money a cash hack moved, told to the player it is taken from or paid to, just before the hack itself
      case 'moneyChanged': if (e.reason === 'hack') this.hackCash = { tick: e.tick, delta: e.delta }; break;
      // Null Directive pilot P4: the target is warned (the announcer line "Incoming hack" is the audio lane's), the hacker is told it went out
      case 'hackIncoming': {
        // a run the hack cut in the same tick is said first: the one line on screen must not be replaced by the hack's
        const lost = this.lostRun?.tick === e.tick ? `${this.lostRun.text} ` : '';
        const note = hackNote(e, LOCAL, hackCategoryLabel(e.category), this.nameOfPlayer(e.target), this.hackCash?.tick === e.tick ? this.hackCash.delta : 0);
        if (note !== null) this.hud.say(`${lost}${note.text}`, lost === '' ? note.ms : 9000);
        break;
      }
      // the Null Directive's Blackout (public events: the victims see the cut and the restore, the launcher its own): the notice lasts the cut, the structures and the minimap already go dark
      case 'blackoutStarted':
      case 'blackoutEnded': {
        const note = blackoutNote(e, LOCAL);
        if (note !== null) this.hud.say(note.text, note.ms, 'blackout');
        break;
      }
      // the sim says when an outage is over (a cash hack has none: it ends as it is taken, so only the outage hacks are told)
      case 'hackEnded':
        if (e.category !== 'cash') {
          if (e.target === LOCAL) this.hud.say(`Systems restored: ${hackCategoryLabel(e.category).toLowerCase()} back online`, 4000);
          else if (e.by === LOCAL) this.hud.say(`Hack on ${this.nameOfPlayer(e.target)} ended: ${hackCategoryLabel(e.category).toLowerCase()} back online`, 3000);
        }
        break;
      // 2050 Taps (FI-5d): the viewer filter already keeps an unmarked enemy Tap out of what reached here
      case 'tapPlaced':
      case 'tapDetected':
      case 'tapEnded': {
        const note = tapNotice(e, LOCAL, this.client.ui?.taps, this.tapNames());
        if (note !== null) this.hud.say(note.text, note.ms, 'tap');
        break;
      }
      case 'battlePlanChanged': if (e.player === LOCAL) { this.planBadge = planBadgeAfter(this.planBadge, [e], LOCAL); this.powerUi.setBadge(this.planBadge); } break;
      case 'rankChanged':
        if (e.player === LOCAL && this.book !== null) {
          const text = promotionToast(this.book, this.lastRank, e.level);
          if (text !== null) this.hud.say(text, 3500);
          this.lastRank = e.level;
        }
        break;
      case 'damaged': {
        const v = this.client.store.cur.get(e.victim);
        if (v && v.owner === LOCAL && e.source !== null) this.pings = addPing(this.pings, v.x, v.y, this.client.store.tick);
        if (v && e.hiddenSource === true) {
          const line = hiddenFireNotice(this.nameOf(v.template, v.owner), this.client.store.tick, this.hiddenFireTick);
          if (line !== null) { this.hud.say(line, 6000, 'hidden-fire'); this.hiddenFireTick = this.client.store.tick; }
        }
        break;
      }
      // the mission marks a point on the radar. Its `camera` action does the same: a view that jumps mid-battle takes the fight away from the player (Kaiya's playtest, 2026-12-22)
      case 'missionCamera':
      case 'missionPing': this.pings = addMark(this.pings, e.x, e.y, this.client.store.tick); break;
      default: break;
    }
    this.playCues([e]);
  }

  private clearMovementAudio(): void {
    this.audio.stopMovementLoops();
    this.movementLoops?.update(this.client.store, 0, false);
  }

  /**
   * The structure hums that no event announces (`loops.ts`): the structures standing when a match or a save starts, an enemy structure coming into sight, a structure going into or out of
   * a brown-out. Not while the game screen is left (`loopsAllowed`) or no match is live: the tracker then forgets, and the sweep starts them all again when one is.
   */
  private sweepLoops(now: number): void {
    const tracker = this.loopTracker;
    if (tracker === null) return;
    this.loopSweepAt = now;
    if (!this.audio.loopsAllowed || !this.skirmishLive) { if (tracker.size > 0) tracker.reset(); return; }
    const cues: AudioCue[] = [];
    tracker.sweep(this.client.store.cur.values(), cues);
    if (cues.length > 0) void this.audio.play(cues, now);
  }

  private playCues(events: readonly SimEvent[]): void {
    const store = this.client.store;
    const cues = cuesFor(events, {
      viewer: this.sceneViewer,
      ownerOf: (id) => store.cur.get(id)?.owner,
      kindsOf: (id) => { const t = store.cur.get(id)?.template; return t === undefined ? undefined : this.client.catalog.get(t)?.kinds; },
      templateOf: (id) => store.cur.get(id)?.template,
      posOf: (id) => { const p = store.cur.get(id); return p === undefined ? undefined : { x: p.x, y: p.y }; },
      relation: (a, b) => this.relation(a, b),
      fxLive: fxLive(this.gs.scene),
      endSounds: this.audio.screenMusic,
      ...(this.skinAudioOnly ? { brownOuts: this.brownOuts } : {}),
      ...(this.loopTracker !== null && this.audio.loopsAllowed ? { loops: { tracker: this.loopTracker, objectOf: (id: number) => store.cur.get(id) } } : {}),
    });
    this.sound(cues);
  }

  private sound(cues: readonly AudioCue[]): void {
    if (cues.length === 0) return;
    for (const c of cues) { this.cueLog.push(c.name); if (this.cueLog.length > 60) this.cueLog.shift(); }
    void this.audio.play(cues, performance.now());
  }

  /** A short rising text over a point of the scene (`+$300` on a delivery). */
  private floatText(text: string, at: { x: number; y: number; z: number }): void {
    const s = projectToScreen(this.gs.transform(), at.x, at.y, at.z, this.gs.width, this.gs.height);
    if (!s) return;
    const d = document.createElement('div');
    d.className = 'float-text';
    d.textContent = text;
    d.style.left = `${s.x}px`;
    d.style.top = `${s.y}px`;
    this.hud.root.append(d);
    window.setTimeout(() => d.remove(), 1500);
  }

  /** The extra facts lines of the selection (GLA milestone): a Combat Bike's rider, a Battle Bus in its second life, an own disguise. */
  private glaFacts(ui: UiState): string[] {
    const first = ui.selection[0];
    const p = first === undefined ? undefined : this.client.store.cur.get(first);
    if (p === undefined) return [];
    const gla = this.client.catalog.get(p.template)?.gla;
    const lines: string[] = [];
    if (gla?.rider === true) {
      const rider = ui.inspect[0]?.passengers[0];
      const rp = rider === undefined ? undefined : this.client.store.cur.get(rider);
      lines.push(riderLine(rp === undefined ? (rider === undefined ? null : 'rider') : this.nameOf(rp.template)));
    }
    if (gla?.undead === true && busState(true, bitOf(p.conditions, conditionBit('secondLife'))) === 'secondLife') lines.push('Second life: an immobile bunker, its passengers keep firing');
    if (p.disguise !== null && p.owner === LOCAL) lines.push(`Disguised as ${this.nameOf(p.disguise.template)}`);
    return lines;
  }

  /** Per frame: the tunnel panel of the selected tunnel, the labels over holes and the badge of the enter-type cursor. */
  private updateGla(): void {
    const store = this.client.store;
    const sel = [...this.selected].flatMap((id) => {
      const p = store.cur.get(id);
      return p === undefined ? [] : [{ id, owner: p.owner, tunnel: this.client.catalog.get(p.template)?.gla?.tunnel === true }];
    });
    const panel = this.skirmishLive ? tunnelPanel(sel, LOCAL, store.players[LOCAL], (id) => { const q = store.cur.get(id); return q === undefined ? undefined : { template: q.template, health: q.health }; }, (t) => this.nameOf(t)) : HIDDEN_TUNNEL_PANEL;
    this.glaUi.setTunnel(panel, 'Tunnel network');

    const m = this.gs.transform();
    const labels: { id: number; x: number; y: number; text: string }[] = [];
    for (const p of store.cur.values()) {
      const hole = this.client.catalog.get(p.template)?.gla?.hole;
      if (hole === undefined || p.masked || p.dead || p.ghost) continue;
      const w = this.units?.worldPoint(p.id);
      const s = w === null || w === undefined ? null : projectToScreen(m, w.x, w.y + 6, w.z, this.gs.width, this.gs.height);
      if (s === null) continue;
      labels.push({ id: p.id, x: s.x, y: s.y - 14, text: this.holeTimers.label(p.id, store.tick, hole.respawnDelayMs).text });
    }
    this.glaUi.setHoles(labels);

    let cursor: EnterCursor | null = null;
    const t = this.targeting;
    if (t !== null && this.pointer.inside) {
      const action = t.enter !== undefined ? ({ hijack: 'hijackVehicle', carBomb: 'convertToCarBomb', sabotage: 'sabotageBuilding', tap: 'tapBuilding', latch: 'latchOnto' } as const)[t.enter] : 'specialPower';
      const kind = t.tow === true ? 'tow' : enterCursorKindOf(action, this.targetCommand, t.power);
      const hover = this.targetHover(this.pointer.x, this.pointer.y);
      if (hover !== null && hover.kind === 'ground' && this.obscuredAt(this.pointer.x, this.pointer.y) !== null) cursor = SHIELD_CURSOR; // aiming at a shape under an enemy shield: say why it is no target
      else if (kind !== null && hover !== null && hover.kind === 'object') {
        const answered = this.targetVerdict !== null && this.targetVerdict.id === this.targetAsked.id ? this.targetVerdict.verdict : undefined;
        cursor = enterCursor(kind, answered === undefined ? (hoverFits(t.target, hover) ? undefined : 'invalidTarget') : answered);
        // a Tap names how many are left, or that all are in use (the sim's `maxSimultaneous`)
        if (kind === 'tap') cursor = { ...cursor, label: tapCursorText(cursor.reason, this.client.ui?.taps), reason: cursor.valid ? null : cursor.reason };
        // the Tow says why a wreck cannot be taken (the worker's `towVerdict`: no Defensive mode, a wreck already in tow, not a free wreck)
        if (kind === 'tow') cursor = { ...cursor, label: towCursorText(cursor.valid ? null : cursor.reason) };
      }
    } else if (this.skirmishLive && this.pointer.inside && this.hoverId !== null && !this.placement) {
      const hp = store.cur.get(this.hoverId);
      const hoverKinds = hp === undefined ? [] : this.client.catalog.get(hp.template)?.kinds ?? [];
      const infantry = sel.length > 0 && [...this.selected].every((id) => (this.client.catalog.get(store.cur.get(id)?.template ?? '')?.kinds ?? []).includes('infantry') && store.cur.get(id)?.owner === LOCAL);
      if (hp !== undefined && this.recrewOn()) cursor = recrewCursor(infantry, hoverKinds.includes('vehicle'), hp.owner === 0);
    } else if (this.skirmishLive && this.pointer.inside && !this.placement && !this.dragStart && this.selected.size > 0 && this.obscuredAt(this.pointer.x, this.pointer.y) !== null) {
      cursor = SHIELD_CURSOR; // with a selection, over a shape under an enemy base shield: it cannot be attacked from here, and a right-click is a move
    }
    if (cursor === null && t === null && this.skirmishLive && this.pointer.inside && !this.placement && !this.dragStart && this.wreckHint()) cursor = WRECK_CURSOR;
    this.glaUi.setCursor(cursor, this.pointer.x, this.pointer.y);
  }

  /** The names a Tap notice needs: the structure (with its owner's name when it is not the person's). */
  private tapNames(): import('@threat-command/client/ui/tapModel').TapNames {
    return {
      building: (id) => {
        const p = this.client.store.cur.get(id);
        if (p === undefined) return 'the structure';
        const name = this.nameOf(p.template, p.owner);
        return p.owner === LOCAL ? name : `${this.nameOfPlayer(p.owner).replace(/ \(.*\)$/, '')}'s ${name}`;
      },
      player: (p) => this.nameOfPlayer(p),
    };
  }

  /** Per frame: a tag over each structure the person taps and over each own structure whose enemy Tap a detector found (the sim worker's `taps` facts). */
  private updateTaps(): void {
    const facts = this.skirmishLive ? this.client.ui?.taps : undefined;
    if (facts === undefined || (facts.mine.length === 0 && facts.marked.length === 0)) { if (this.tapUi.markers.length > 0) this.tapUi.set([]); return; }
    const names = this.tapNames();
    const m = this.gs.transform();
    const placed = tapMarkers(facts).flatMap((t) => {
      const p = this.client.store.cur.get(t.building);
      if (p === undefined || p.dead) return [];
      const w = this.units?.worldPoint(p.id);
      const top = (this.client.catalog.get(p.template)?.geometry.height ?? 20) + 6;
      const s = w === null || w === undefined ? null : projectToScreen(m, w.x, w.y + top, w.z, this.gs.width, this.gs.height);
      // a tag whose structure is off screen is not drawn (it would sit outside the view, or over the edge of it)
      return s === null || s.x < 0 || s.x > this.gs.width || s.y < 0 || s.y > this.gs.height ? [] : [{ ...t, x: s.x, y: s.y - 6 }];
    });
    this.tapUi.set(placed);
  }

  /** Per frame (FI-5f UI): a tag over each wreck the person's Tinkers tow, "In tow" in the faction light or "No room" in red where it could not be set down (the worker's `towMarks`). */
  private updateTows(): void {
    const marks = this.skirmishLive ? this.client.ui?.towMarks : undefined;
    if (marks === undefined || marks.length === 0) { if (this.towUi.markers.length > 0) this.towUi.set([]); return; }
    const m = this.gs.transform();
    const height = this.heightFn();
    const placed = towTags(marks).flatMap((t) => {
      const p = this.client.store.cur.get(t.building);
      if (p === undefined || p.dead) return [];
      const top = (this.client.catalog.get(p.template)?.geometry.height ?? 10) + 8;
      const s = projectToScreen(m, p.x, height(p.x, p.y) + top, -p.y, this.gs.width, this.gs.height);
      return s === null ? [] : [{ ...t, x: s.x, y: s.y - 4 }];
    });
    this.towUi.set(placed);
  }

  /** QA: the field orders now (FI-5f UI): the bar's field buttons with their states and words, the tags over wrecks in tow, and the aim. */
  fieldState(): { buttons: unknown; tags: unknown; aiming: boolean; cursor: unknown } {
    const cells = this.controlBar.cells.filter((c) => c !== null && ['towWreck', 'releaseWreck', 'fitKit'].includes(c.action));
    return {
      buttons: cells.map((c) => ({ slot: c?.slot, command: c?.command, label: c?.label.text, state: c?.state, warn: c?.warn, why: c?.why, badge: c?.badge, costText: c?.costText })),
      tags: this.towUi.markers, aiming: this.targeting?.tow === true, cursor: this.glaUi.cursor,
    };
  }

  /** QA: the Tap tags drawn now (structure, kind, words, screen point). */
  tapState(): { markers: unknown; counter: string | null } {
    return { markers: this.tapUi.markers, counter: document.getElementById('sh-taps')?.hidden === false ? document.getElementById('sh-taps')?.textContent ?? null : null };
  }

  /** QA: what the GLA UI shows now (the tunnel panel, the hole labels, the cursor badge) and whether the bar draws a power meter. */
  glaState(): { tunnel: unknown; holes: unknown; cursor: unknown; powerMeter: boolean; usesPower: boolean | undefined; masked: number[]; disguised: { id: number; template: string; owner: number; draws: string; colour: number }[] } {
    const store = this.client.store;
    return {
      tunnel: this.glaUi.tunnel, holes: this.glaUi.holes, cursor: this.glaUi.cursor, powerMeter: !this.controlBar.root.classList.contains('no-power'), usesPower: this.client.ready?.usesPower,
      masked: [...store.cur.values()].filter((p) => p.masked).map((p) => p.id),
      disguised: [...store.cur.values()].filter((p) => p.disguise !== null).map((p) => ({ id: p.id, template: p.template, owner: p.owner, draws: p.disguise?.template ?? '', colour: p.disguise?.player ?? 0 })),
    };
  }

  /** Empties the control bar's selection card and buttons (no selection, no facts). */
  private clearBar(): void {
    this.lastFacts = null;
    this.controlBar.clear();
  }

  /** Empties the selection and the object being looked at. */
  private clearSelection(): void {
    this.selected.clear();
    this.inspected = null;
  }

  /** Looks at one object that is not the player's: the own selection gives way to it (EA's new group), the sim answers the panel's facts for it, and it takes no orders. */
  private inspect(id: number): void {
    this.clearSelection();
    this.inspected = id;
    this.lastClick = { t: performance.now(), id };
  }

  private readonly shown = new Set<number>();
  /** What the unit layer draws as selected (ring, health bar): the own selection, else the object being looked at. */
  private shownSelection(): ReadonlySet<number> {
    if (this.inspected === null || this.selected.size > 0) return this.selected;
    this.shown.clear();
    this.shown.add(this.inspected);
    return this.shown;
  }

  /** What the sim is told is selected: the own selection, else the object being looked at. */
  private selectionIds(): number[] {
    if (this.selected.size > 0) this.inspected = null;
    return this.selected.size > 0 ? [...this.selected] : this.inspected !== null ? [this.inspected] : [];
  }

  private syncSelection(): void {
    const ids = this.selectionIds().sort((a, b) => a - b);
    const key = ids.join(',');
    if (key === this.lastSelectionKey) return;
    this.lastSelectionKey = key;
    if (this.skirmishLive) this.client.select(ids);
    this.tuning.setSelection(this.selected.size > 0 ? this.client.store.cur.get(ids[0] as number)?.template ?? null : null);
  }

  private updatePlacement(dt: number): void {
    if (!this.placement) return;
    const ground = this.pointer.inside ? this.gs.groundAt(this.pointer.x, this.pointer.y) : null;
    this.placement = movePointer(this.placement, ground);
    const n = nextQuery(this.placement);
    this.placement = n.state;
    if (n.query) this.client.askPlacement(n.query);
    // after the button went up: place once the sim has answered for this spot and angle (EA places on the release, PlaceEventTranslator.cpp:156-323)
    const done = settle(this.placement, LOCAL);
    this.placement = done.state;
    if (done.commands.length > 0) { this.client.commands(done.commands as Command[]); this.endPlacement(); return; }
    if (done.blocked !== null) this.hud.say(blockedExplanation(this.placement, (t) => this.nameOf(t)) ?? BLOCKED_TEXT[done.blocked], 1500, PLACING_REFUSED);
    this.ghost?.update(this.placement.pos, this.placement.yawDeg, ghostState(this.placement), dt);
    // the sim's explanation of a red ghost: red outlines on what is in the way, the exit lanes, and the reason in words by the pointer
    this.placementHints3d?.set(placementHints(this.placement));
    const reason = this.pointer.inside ? blockedExplanation(this.placement, (t) => this.nameOf(t)) : null;
    const rect = this.gs.canvas.getBoundingClientRect();
    // a legal spot for a Mesh node that would join nothing gets a note instead (the overlay's grey circle says the same)
    const note = reason === null && this.pointer.inside ? this.meshNote : null;
    this.reasonLabel.show(reason ?? note, rect.left + this.pointer.x, rect.top + this.pointer.y, reason === null && note !== null ? 'note' : 'warn');
  }

  private updateHud(): void {
    const s = this.client.stats;
    const hash = this.client.lastHash;
    this.hud.setStatus(`tick ${this.client.store.tick}${s ? ` | ${s.objects} objects | ${s.tickMs.toFixed(2)} ms/tick` : ''} | ${this.fps} fps${hash ? ` | hash@${hash.tick} ${hash.hash}` : ''}${this.armedAttackMove ? ' | ATTACK-MOVE: click a target' : ''}${this.armedPatrol !== null ? ` | PATROL: click the points (Shift adds one), ${this.armedPatrol.length} so far` : ''}${this.armedGuard !== null ? ' | GUARD: click the ground' : ''}`);
    // what was being looked at is gone, dead or out of sight: the panel must not go on telling its health from under the fog
    if (this.inspected !== null) {
      const seen = this.client.store.cur.get(this.inspected);
      if (seen === undefined || seen.dead || seen.ghost || seen.masked) this.inspected = null;
    }
    const byTemplate = new Map<string, number>();
    let health = 0;
    for (const id of this.selected) {
      const p = this.client.store.cur.get(id);
      if (!p) continue;
      byTemplate.set(p.template, (byTemplate.get(p.template) ?? 0) + 1);
      health += p.health;
    }
    this.hud.setSelection({ count: this.selected.size, byTemplate: [...byTemplate], avgHealth: this.selected.size > 0 ? health / this.selected.size : 0 });
    if (this.skirmishLive) {
      const me = this.client.store.players[LOCAL];
      if (me) {
        this.hud.setMoney(me.money);
        this.hud.setRank(me.rank);
        this.controlBar.setPlayer(me);
        this.updateHeatPanel();
        this.updateStealthPanel();
        this.controlBar.setPowerMeter(powerMeterVisible(this.client.ready?.usesPower, me));
        this.refreshPower();
      }
    }
  }

  /** The minimap: marks from the latest snapshot, the shroud, the camera's footprint on the ground and the pings. */
  private drawMinimap(): void {
    if (!this.skirmishLive) return;
    const store = this.client.store;
    const me = store.players[LOCAL];
    const radarOn = me !== undefined && radarPanelState(me) === 'on';
    const w = this.gs.width;
    const h = this.gs.height;
    const corners = [this.gs.groundAt(0, h * 0.0), this.gs.groundAt(w, 0), this.gs.groundAt(w, h), this.gs.groundAt(0, h)];
    this.cameraCorners = corners.flatMap((c) => (c === null ? [] : [{ x: Math.max(0, Math.min(this.mapSize.width, c.x)), y: Math.max(0, Math.min(this.mapSize.height, c.y)) }]));
    const objectives = new Map<number, string>(); // 2050 map structures (objectives O11), from the same pass: their minimap glyph, and the War Factory's notice. Zero Hour: always empty
    const docks = new Set<number>(); // 2050 supply docks with boxes left (ui/dockMark.ts): their crate on the radar and over the dock. Zero Hour: always empty
    const poses = [...store.cur.values()].map((p) => {
      const info = this.client.catalog.get(p.template);
      const kinds = info?.kinds ?? [];
      const objective = this.objectiveOf(p.template);
      if (objective !== undefined && !p.dead) {
        objectives.set(p.id, objective.role);
        if (objective.role === 'factory') this.noteFactoryGroup(p.id, p.template, p.owner, p.ghost ? false : bitOf(p.conditions, DOOR_OPENING_BIT), objective.spawnTemplates ?? [], store.tick);
      }
      if (this.objectives2050 && !p.dead && isStockedDock(info, p.supply)) docks.add(p.id);
      return { id: p.id, owner: p.owner, x: p.x, y: p.y, structure: kinds.includes('structure'), ghost: p.ghost, contained: p.contained, dead: p.dead, projectile: isProjectileKinds(kinds), ...(p.obscured === true ? { obscured: true } : {}) };
    });
    const shields = this.client.shields; // 2050 open map: no fog, a frost over enemy shields and plain dots under them (null on a fog-of-war map)
    const marks = minimapMarks(poses, LOCAL, this.relation, store.shroud, shields !== null);
    this.pings = livePings(this.pings, store.tick);
    const mesh = meshMinimapLayer(this.client.mesh, this.meshPlan); // 2050 Argent: the Mesh's cover, under the marks (null for a side with no Mesh)
    this.minimap.draw({ radarOn, marks, shroud: store.shroud, camera: this.cameraCorners, pings: this.pings, tick: store.tick, colorOf: this.colorOf, relations: this.colorOptions.relations ? RELATION_COLORS : null, shields, mesh, objectives, docks, coach: this.coachMarks, areas: this.missionAreas.areas }, store.shroudRev);
    if (this.structureBadges !== null) this.syncStructureBadges(objectives, docks);
  }

  /**
   * The 2050 map-structure badges (objectives O11): one over each structure of the minimap pass's list that the person sees now (a ghost under the fog, a structure masked or under an
   * enemy shield has none, as the holder and a claim there are not known), its glyph from the role, its ring from the holder, its arc from the worker's claims. The layer redraws a
   * picture only when that look changes. Each stocked supply dock wears its crate from the same layer; one remembered under the fog keeps it, as a dock has no holder to be wrong about.
   */
  private syncStructureBadges(objectives: ReadonlyMap<number, string>, docks: ReadonlySet<number>): void {
    const store = this.client.store;
    const out: StructureBadgeEntry[] = [];
    const topOf = (id: number, info: TemplateInfo | undefined): number => Math.max(info?.geometry.height ?? 40, this.units?.baseOf(id)?.height ?? 0) + STRUCTURE_BADGE_LIFT;
    for (const id of docks) {
      const p = store.cur.get(id);
      if (p === undefined || p.masked || p.obscured === true) continue;
      out.push({ id, x: p.x, y: p.y, z: p.z, top: topOf(id, this.client.catalog.get(p.template)), look: DOCK_LOOK });
    }
    for (const [id, role] of objectives) {
      const p = store.cur.get(id);
      if (p === undefined || p.ghost || p.dead || p.masked || p.obscured === true) continue;
      const info = this.client.catalog.get(p.template);
      const claim = this.client.claims.get(id);
      out.push({ id, x: p.x, y: p.y, z: p.z, top: topOf(id, info), look: { glyph: structureGlyphOf(role), holder: p.owner === 0 ? null : this.colorOf(p.owner), claim: claim === undefined || claim.step <= 0 ? null : { hex: this.colorOf(claim.player), step: claim.step } } });
    }
    this.structureBadges?.sync(out);
  }

  /**
   * The 2050 owner badges (objectives O11): one over each occupied building in the worker's list (`client.garrisonOwners`: the person's own and those it sees, with the occupants' player),
   * its seats from the snapshot and the template's capacity. Looks at those few buildings only.
   */
  private syncGarrisonBadges(): void {
    const store = this.client.store;
    const out: BadgeEntry[] = [];
    for (const [id, owner] of this.client.garrisonOwners) {
      const p = store.cur.get(id);
      if (p === undefined || p.ghost || p.dead || p.masked || p.obscured === true) continue;
      const info = this.client.catalog.get(p.template);
      const pips = garrisonPips(p.garrison, info?.garrisonMax ?? 0, owner);
      if (pips === null) continue;
      out.push({ id, x: p.x, y: p.y, z: p.z, top: (info?.geometry.height ?? 40) + GARRISON_BADGE_LIFT, pips, hex: this.colorOf(pips.colorOf ?? p.owner) });
    }
    this.garrisonBadges?.sync(out);
  }

  /**
   * A held War Factory sent the person its group (objectives O11): its door goes up (`door1Opening`, raised by the factory's release and held for the door clip) while the person holds it.
   * The notice names the units the person was given in the last second whose templates the factory can send (`spawnTemplates`), so a unit trained elsewhere at the same moment is not
   * counted. Called from the minimap's pass over the snapshot, for factories only: no pass of its own.
   */
  private noteFactoryGroup(id: number, template: string, owner: number, doorUp: boolean, sends: readonly string[], tick: number): void {
    const was = this.factoryDoors.get(id);
    this.factoryDoors.set(id, doorUp);
    if (was === undefined || was || !doorUp || owner !== LOCAL) return; // first sight (a loaded save with the door up) is not a release
    const can = new Set(sends);
    const mine = this.madeLately.filter((m) => tick - m.tick <= 30 && can.has(m.template));
    this.madeLately = this.madeLately.filter((m) => !mine.includes(m));
    const note = factoryGroupNotice(this.nameOf(template), mine.map((m) => this.nameOf(m.template)));
    this.hud.say(note?.text ?? `The ${this.nameOf(template)} sent you its group`, note?.ms ?? 5000, 'objective');
  }

  // ── input ───────────────────────────────────────────────────────────────

  /** Every drawn object projected to the screen (ghosts and shells are not pickable). */
  /** The wrecks a click can mean while a Tinker is selected (a wreck is never selectable, so the other rules must not see one): salvage's target. */
  private salvagePickables(): Pickable[] {
    for (const id of this.selected) {
      const p = this.client.store.cur.get(id);
      if (p !== undefined && this.client.catalog.get(p.template)?.scrapGather === true) return this.wreckPickables();
    }
    return [];
  }

  /** FI-5f: the wrecks in sight, as the Tow's cursor picks them (a wreck is never selectable, so `pickables` leaves it out). Drawn at the sim's place, not the art's. */
  private wreckPickables(): Pickable[] {
    const m = this.gs.transform();
    const height = this.heightFn();
    const out: Pickable[] = [];
    for (const p of this.client.store.cur.values()) {
      if (p.dead || p.ghost || p.masked || p.obscured === true) continue; // a wreck under an enemy base shield is not a target either
      const info = this.client.catalog.get(p.template);
      if (info === undefined || !info.kinds.includes('wreck')) continue;
      const s = projectToScreen(m, p.x, height(p.x, p.y), -p.y, this.gs.width, this.gs.height);
      if (s === null) continue;
      out.push({ id: p.id, owner: p.owner, template: p.template, sx: s.x, sy: s.y, structure: true, hull: this.footprintHull(p, info.geometry, m) });
    }
    return out;
  }

  /**
   * 2050 open map: a shape under an enemy base shield within 30 pixels of the pointer (the snapshot's obscured rows; none on a fog-of-war map). Only to say why it is no target: it is never a
   * pickable, so nothing can select, hover or order it.
   */
  private obscuredAt(x: number, y: number): number | null {
    if (this.client.shields === null) return null;
    const m = this.gs.transform();
    const items: Pickable[] = [];
    for (const p of this.client.store.cur.values()) {
      if (p.obscured !== true || p.dead) continue;
      const w = this.units?.worldPoint(p.id);
      if (!w) continue;
      const s = projectToScreen(m, w.x, w.y, w.z, this.gs.width, this.gs.height);
      if (s === null) continue;
      const info = this.client.catalog.get(p.template);
      const structure = (info?.kinds ?? []).includes('structure');
      const item: Pickable = { id: p.id, owner: p.owner, template: p.template, sx: s.x, sy: s.y, structure };
      if (structure && info) item.hull = this.footprintHull(p, info.geometry, m); // a click anywhere on a blurred building is on it, as it is on a clear one
      items.push(item);
    }
    return items.length === 0 ? null : pickObject(items, x, y, 30);
  }

  pickables(): Pickable[] {
    const m = this.gs.transform();
    const out: Pickable[] = [];
    for (const p of this.client.store.cur.values()) {
      // an unselectable object (a slaved drone, a hidden hijacker, a shape under an enemy base shield) is never picked: not by a click, a box or a same-type double click, so a right-click on
      // an obscured one is a move to that point
      if (p.dead || p.ghost || p.masked || !p.selectable || p.obscured === true) continue;
      const info = this.client.catalog.get(p.template);
      if (isProjectileKinds(info?.kinds ?? []) || isGroundEffect(info?.kinds ?? [])) continue;
      // a 2050 town building that takes a garrison is drawn by the prop layer, not as a unit view, so it is picked at its pose (objectives O11: the enter cursor and the click need it)
      const propBase = this.objectives2050 && info !== undefined && info.garrisonMax > 0 && this.units?.baseOf(p.id) == null ? { x: p.x, y: p.z, z: -p.y, height: info.geometry.height, radius: info.geometry.majorRadius } : null;
      const w = propBase !== null ? { x: propBase.x, y: propBase.y + Math.max(8, propBase.height * 0.5), z: propBase.z } : this.units?.worldPoint(p.id);
      if (!w) continue;
      const s = projectToScreen(m, w.x, w.y, w.z, this.gs.width, this.gs.height);
      if (!s) continue;
      const structure = (info?.kinds ?? []).includes('structure');
      const item: Pickable = { id: p.id, owner: p.owner, template: p.template, sx: s.x, sy: s.y, depth: s.depth, structure };
      if (structure && info) item.hull = this.footprintHull(p, info.geometry, m, propBase ?? undefined);
      else if (!structure) item.outline = this.drawnHull(p.id, m);
      out.push(item);
    }
    return out;
  }

  /** The screen outline of a unit's drawn art (the 2050 models are drawn much bigger than a point pick covers), worked out when first asked for. */
  private drawnHull(id: number, m: ArrayLike<number>): Pickable['outline'] {
    const art = this.units?.drawnOutline(id);
    if (!art) return undefined;
    let hull: { x: number; y: number }[] | null = null;
    return {
      reach: art.reach,
      hull: () => hull ??= convexHull(art.points().flatMap((q) => { const s = projectToScreen(m, q.x, q.y, q.z, this.gs.width, this.gs.height); return s === null ? [] : [s]; })),
    };
  }

  /** The screen outline of an object's footprint box and height: what a click on a whole structure is tested against (the original picks the model, not a point). */
  private footprintHull(p: { id: number; yaw: number }, g: { shape: string; majorRadius: number; minorRadius: number; height: number }, m: ArrayLike<number>, base?: { x: number; y: number; z: number; height: number }): { x: number; y: number }[] | undefined {
    const b = base ?? this.units?.baseOf(p.id);
    if (!b) return undefined;
    const a = Math.max(g.majorRadius, 4);
    const c = g.shape === 'box' ? Math.max(g.minorRadius, 4) : a;
    const top = Math.max(g.height, b.height, 6);
    const cos = Math.cos(p.yaw), sin = Math.sin(p.yaw);
    const pts: { x: number; y: number }[] = [];
    for (const [lx, ly] of [[a, c], [a, -c], [-a, c], [-a, -c]] as const) {
      // sim-space offset (x forward, y left) to scene space (scene z = -sim y)
      const dx = lx * cos - ly * sin;
      const dy = lx * sin + ly * cos;
      for (const h of [0, top]) {
        const s = projectToScreen(m, b.x + dx, b.y + h, b.z - dy, this.gs.width, this.gs.height);
        if (s) pts.push({ x: s.x, y: s.y });
      }
    }
    return pts.length >= 3 ? convexHull(pts) : undefined;
  }

  private issue(action: OrderAction): void {
    const selection = [...this.selected].flatMap((id) => { const p = this.client.store.cur.get(id); return p ? [{ id, x: p.x, y: p.y }] : []; });
    const commands = ordersFor(action, selection, LOCAL, this.relation);
    this.client.commands(commands);
    const mark = commands.length > 0 ? markerFor(action, selection.length, LOCAL, this.relation) : null;
    if (mark !== null) this.clickMarks.add(mark.kind, mark.x, mark.y, performance.now());
    // the unit's own voice answers an order
    const first = [...this.selected][0];
    const template = first === undefined ? undefined : this.client.store.cur.get(first)?.template;
    if (template !== undefined) {
      if (action.kind === 'smart') this.sound([ackCue(action.target ? 'attack' : 'move', template)]);
      else if (action.kind === 'attackMove' || action.kind === 'forceFire') this.sound([ackCue('attack', template)]);
    }
  }

  private enemyAt(x: number, y: number): { id: number; owner: number; x: number; y: number } | null {
    const items = this.pickables().filter((p) => p.owner !== LOCAL && p.owner !== 0);
    const id = pickObject(items, x, y, 30);
    const p = id === null ? undefined : this.client.store.cur.get(id);
    return p ? { id: p.id, owner: p.owner, x: p.x, y: p.y } : null;
  }

  /** Whether the pointer is on a wreck that the selection could be told to shoot (`showsWreckHint`). */
  private wreckHint(): boolean {
    const mine = [...this.selected].flatMap((id) => {
      const p = this.client.store.cur.get(id);
      if (p === undefined || p.owner !== LOCAL) return [];
      const info = this.client.catalog.get(p.template);
      return [{ armed: info?.armed === true, salvages: info?.scrapGather === true }];
    });
    // the hover may be the wreck itself (it carries a health bar); anything living under the pointer comes first
    const over = this.hoverId === null ? undefined : this.client.store.cur.get(this.hoverId);
    if (over !== undefined && this.client.catalog.get(over.template)?.kinds.includes('wreck') !== true) return false;
    return showsWreckHint(mine, this.mods.ctrl) && this.wreckAt(this.pointer.x, this.pointer.y) !== null;
  }

  /** A wreck under the pointer, for Ctrl + click: force-fire shoots it down as an object, whoever's units are selected (a wreck is neutral and never selectable, so `pickables` leaves it out). */
  private wreckAt(x: number, y: number): { id: number; owner: number; x: number; y: number; wreck: true } | null {
    const id = pickObject(this.wreckPickables(), x, y, 34);
    const p = id === null ? undefined : this.client.store.cur.get(id);
    return p ? { id: p.id, owner: p.owner, x: p.x, y: p.y, wreck: true } : null;
  }

  /** A civilian building under the pointer, for Ctrl + click: force-fire burns the building itself (`isCivilianBuilding`). */
  private civilianAt(x: number, y: number): { id: number; owner: number; x: number; y: number; civilian: true } | null {
    const items = this.pickables().filter((p) => isCivilianBuilding(p.owner, this.client.catalog.get(p.template)?.kinds ?? []));
    const id = pickObject(items, x, y, 30);
    const p = id === null ? undefined : this.client.store.cur.get(id);
    return p ? { id: p.id, owner: p.owner, x: p.x, y: p.y, civilian: true } : null;
  }

  /** A plain click sent armed units past a civilian building: say how to fire on it, or the player waits at it for a fire that was never ordered. */
  private hintCivilian(target: ContextTarget | null, commands: readonly Command[]): void {
    if (target === null || !isCivilianBuilding(target.owner, target.kinds)) return;
    if (commands.length === 0 || commands.some((c) => c.type !== 'move') || !this.contextUnits().some((u) => u.owner === LOCAL && u.armed !== false)) return;
    this.hud.say(`A civilian building: hold Ctrl and ${this.mouseModel === 'default' ? 'click' : 'right-click'} to fire on it.`, 3500);
  }

  /** The pickables a click may hit: the units and buildings, and the wrecks when a Tinker is selected or Ctrl is held (Ctrl + click shoots a wreck). */
  private clickPickables(): Pickable[] {
    return [...this.pickables(), ...(this.mods.ctrl ? this.wreckPickables() : this.salvagePickables())];
  }

  /** Any object under the pointer that is not selected (the target of a context right-click). */
  private objectAt(x: number, y: number): ContextTarget | null {
    const items = this.clickPickables().filter((p) => !this.selected.has(p.id));
    const id = pickObject(items, x, y, 34);
    const p = id === null ? undefined : this.client.store.cur.get(id);
    return p ? this.contextTargetOf(p) : null;
  }

  /** The object as the click rules see it (`@threat-command/client/input/context`): its kinds, health, construction and, for a garrisonable building, the seats and the occupants. */
  private contextTargetOf(p: { id: number; owner: number; x: number; y: number; template: string; health: number; construction: number; garrison: number }): ContextTarget {
    const info = this.client.catalog.get(p.template);
    return { id: p.id, owner: p.owner, x: p.x, y: p.y, kinds: info?.kinds ?? [], health: p.health, construction: p.construction, ...(info !== undefined && info.garrisonMax > 0 ? { garrisonMax: info.garrisonMax, garrison: p.garrison } : {}), ...(info?.hackerBay === true ? { hackerBay: true } : {}), ...(info !== undefined ? { reach: info.geometry.shape === 'box' ? Math.hypot(info.geometry.majorRadius, info.geometry.minorRadius) : info.geometry.majorRadius } : {}), ...(info?.carBombable === true ? { carBombable: true } : {}) };
  }

  /**
   * Any object under the pointer, selected or not and whoever owns it (EA picks every drawable under a left click, SelectionXlat.cpp:610): an enemy within 30 pixels, anything else within 22 (a
   * click that near a unit of one's own is a click on it, further out it is the ground), the nearer of the two when both qualify.
   */
  private anyObjectAt(x: number, y: number): ContextTarget | null {
    const items = this.clickPickables();
    const enemy = items.filter((p) => p.owner !== LOCAL && this.relation(LOCAL, p.owner) === 'enemies');
    const rest = items.filter((p) => !enemy.includes(p));
    const best = pickOfTwo(enemy, 30, rest, 22, x, y);
    const pose = best === null ? undefined : this.client.store.cur.get(best.id);
    return pose === undefined ? null : this.contextTargetOf(pose);
  }

  /**
   * The cursor over the scene shows what a click would do (EA changes it from the same evaluation): attack, move, enter, dock, repair, rally, select, guard, attack-move, or the no-go one
   * (`@threat-command/client/input/mouse` `cursorFor`, art in `input/cursors.ts`). Placement, aiming and rally keep the plain arrow; the viewer's scenario mode has no orders to show.
   */
  private updateCursor(over: boolean): void {
    const busy = this.placement !== null || this.targeting !== null || this.rallyArmed;
    if (!over || busy || !this.skirmishLive) { setCursor(this.armedGuard !== null || this.armedAttackMove || this.armedPatrol !== null || this.armedZone ? cursorFor({ model: this.mouseModel, armed: armedKind(this.armedGuard, this.armedAttackMove || this.armedPatrol !== null, this.armedZone), selection: [], ground: null, target: null, env: this.contextEnv(), keys: this.mods }) : 'arrow'); return; }
    const x = this.pointer.x, y = this.pointer.y;
    setCursor(cursorFor({
      model: this.mouseModel, armed: armedKind(this.armedGuard, this.armedAttackMove || this.armedPatrol !== null, this.armedZone), selection: this.contextUnits(), ground: this.gs.groundAt(x, y), target: this.anyObjectAt(x, y), env: this.contextEnv(), keys: this.mods,
    }));
  }

  private contextEnv(): ContextEnv {
    const buttons = this.client.ui?.buttons ?? [];
    const lead = this.client.ui?.selection[0];
    const first = lead === undefined ? undefined : this.client.store.cur.get(lead)?.template;
    return { player: LOCAL, relation: this.relation, canRally: buttons.some((b) => b.action === 'setRallyPoint'), specials: specialsOf(buttons), ...(first === undefined ? {} : { specialsTemplate: first }), ...(this.objectives2050 ? { objectives: true } : {}) };
  }

  private contextUnits(): ContextUnit[] {
    return [...this.selected].flatMap((id) => {
      const p = this.client.store.cur.get(id);
      if (!p) return [];
      const info = this.client.catalog.get(p.template);
      return [{ id, x: p.x, y: p.y, owner: p.owner, kinds: info?.kinds ?? [], health: p.health, construction: p.construction, template: p.template, airborne: p.airborne, ...(info?.armed === undefined ? {} : { armed: info.armed }), ...(info?.scrapGather === true ? { gatherer: true } : {}) }];
    });
  }

  private bindInput(canvas: HTMLCanvasElement): void {
    this.bindCanvasInput(canvas);
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
  }

  /** The pointer and wheel listeners of the 3D canvas; attached again to the new canvas when the browser never gave the lost WebGL context back. */
  private bindCanvasInput(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, inside: true };
      this.mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
      if (this.dragStart) this.hud.setBox({ x0: this.dragStart.x, y0: this.dragStart.y, x1: this.pointer.x, y1: this.pointer.y });
      if (this.rotating) this.cam = { ...this.cam, yaw: this.rotating.yaw + (this.pointer.x - this.rotating.x) * 0.006 };
      if (this.placement?.anchor !== undefined) this.placement = dragAnchor(this.placement, this.pointer, this.gs.groundAt(this.pointer.x, this.pointer.y)); // holding the button turns the ghost about its anchor
    });
    canvas.addEventListener('pointerleave', () => { this.pointer.inside = false; });
    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      canvas.setPointerCapture(e.pointerId);
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      this.mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
      if (e.button === 1) { this.rotating = { x, yaw: this.cam.yaw }; e.preventDefault(); return; }
      if (e.button === 2) { this.rightClick(x, y, e.ctrlKey, e.shiftKey); return; }
      if (e.button === 0) {
        if (this.targeting) { if (this.targeting.target.kind === 'line') this.linePress(x, y); else this.targetClick(x, y); return; }
        if (this.placement) { this.placement = pressAnchor(this.placement, { x, y }, this.gs.groundAt(x, y)); return; }
        if (this.rallyArmed) {
          const g = this.gs.groundAt(x, y);
          const ids = [...this.selected];
          if (g && ids.length > 0) this.client.command({ type: 'setRally', player: LOCAL, objects: ids, to: { x: g.x, y: g.y } });
          this.rallyArmed = false;
          return;
        }
        if (this.armedZone) {
          const g = this.gs.groundAt(x, y);
          if (g) this.zoneDrag = { center: { x: g.x, y: g.y }, sx: x, sy: y };
          return;
        }
        if (this.armedGuard !== null) { this.guardClick(x, y, this.armedGuard); this.armedGuard = null; return; }
        if (this.armedAttackMove) {
          const g = this.gs.groundAt(x, y);
          if (g) this.issue({ kind: 'attackMove', ground: g, queue: this.queueing(e.shiftKey) });
          this.armedAttackMove = false;
          return;
        }
        if (this.armedPatrol !== null) { this.patrolClick(x, y, e.shiftKey); return; }
        this.dragStart = { x, y };
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (e.button === 1) { this.rotating = null; return; }
      if (e.button === 0 && this.placement?.anchor !== undefined) { this.placement = releaseAnchor(this.placement); return; }
      if (e.button === 0 && this.lineDrag !== null) { this.lineRelease(x, y); return; }
      if (e.button === 0 && this.zoneDrag !== null) { this.finishZone(x, y); return; }
      if (e.button !== 0 || !this.dragStart) return;
      const rect: Rect = { x0: this.dragStart.x, y0: this.dragStart.y, x1: x, y1: y };
      this.dragStart = null;
      this.hud.setBox(null);
      this.mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
      // a box selects in both mouse models; a click is the order under the cursor in Zero Hour's default one, a pick in the alternate one
      if (!isDrag(rect) && this.mouseModel === 'default') this.defaultClick(x, y, this.mods);
      else this.selectBy(rect, e.shiftKey);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.placement) this.placement = rotate(this.placement, e.deltaY > 0 ? 1 : -1);
      else this.cam = zoomBy(this.cam, e.deltaY);
    }, { passive: false });
  }

  /**
   * "Double Click Guard" (CommandXlat.cpp:3661 and :3724): with the option on, the second click of a double click of the model's ORDER button (the left in Zero Hour's default model, the
   * right in the alternate one) on the ground sends the selection to guard there instead of giving the second order. True when the click was that second one and is taken here.
   */
  private doubleClickGuards(x: number, y: number): boolean {
    if (!this.settings.doubleClickGuard || !this.skirmishLive || this.selected.size === 0) return false;
    const step = groundClickStep(this.lastGround, { t: performance.now(), x, y });
    this.lastGround = step.next;
    if (!step.guard) return false;
    const g = this.gs.groundAt(x, y);
    if (g) this.issue({ kind: 'guard', at: { x: g.x, y: g.y }, mode: 'normal' });
    return true;
  }

  /**
   * Zero Hour's default left click on a point (`@threat-command/client/input/mouse`): the order the cursor showed (attack the enemy, move to the ground, enter the transport or the building, repair,
   * dock, force-fire with Ctrl ...), or, over an own object that nothing fits, that object selected.
   */
  private defaultClick(x: number, y: number, keys: ClickKeys): void {
    const ground = this.gs.groundAt(x, y);
    const target = this.anyObjectAt(x, y);
    if (ground === null && target === null) return;
    if (target === null) { if (this.doubleClickGuards(x, y)) return; } else this.lastGround = null;
    const here = ground ?? { x: target?.x ?? 0, y: target?.y ?? 0 };
    const r = defaultLeftClick(this.contextUnits(), here, target, this.contextEnv(), keys);
    if (r.type === 'select' && target !== null) this.selectPicked(target.id, keys.shift, keys.ctrl);
    else if (r.type === 'inspect' && target !== null) this.inspect(target.id);
    else if (r.type === 'commands') { this.hintCivilian(target, r.commands); this.sendContext(this.queueing(keys.shift) ? queuedCommands(r.commands) : r.commands); }
  }

  /** The Guard click (EA `doGuardCommand`): a friendly object is guarded (the guards follow it), anything else is a place: the spot under an enemy or a neutral, or the ground. */
  private guardClick(x: number, y: number, mode: GuardMode): void {
    const g = this.gs.groundAt(x, y);
    const obj = this.anyObjectAt(x, y);
    const guardee = guardTargetOf(obj, { player: LOCAL, relation: this.relation });
    const at = guardee === null && obj !== null ? { x: obj.x, y: obj.y } : g;
    if (guardee === null && at === null) return;
    this.issue({ kind: 'guard', mode, ...(guardee !== null ? { target: guardee } : {}), ...(at !== null ? { at: { x: at.x, y: at.y } } : {}) });
  }

  private selectBy(rect: Rect, additive: boolean): void {
    const items = this.pickables();
    const own = items.filter((p) => p.owner === LOCAL);
    if (!isDrag(rect)) {
      // the object under the click, whoever owns it: an own one is selected, any other is looked at (it never takes orders)
      const hit = pickClicked(items, LOCAL, rect.x1, rect.y1);
      if (hit !== null && !hit.own) { this.inspect(hit.id); return; }
      this.selectPicked(hit === null ? null : hit.id, additive, this.mods.ctrl);
      return;
    }
    const lone = boxInspect(items, LOCAL, rect);
    if (lone !== null) { this.inspect(lone); return; }
    this.applyPicked(boxSelect(own, rect), additive);
  }

  /** A click that picks `id` (or nothing: the selection is cleared): a second click on the same unit within 350 ms picks every unit of its type on screen. */
  private selectPicked(id: number | null, additive: boolean, everywhere = false): void {
    const own = this.pickables().filter((p) => p.owner === LOCAL);
    const now = performance.now();
    let picked: number[];
    // Ctrl+double-click (2050 K3): every unit of the type on the map; a plain double click: the ones on screen (Zero Hour's)
    if (id !== null && this.lastClick.id === id && now - this.lastClick.t < 350 && everywhere) picked = sameTypeAnywhere(this.liveObjects(), id, LOCAL);
    else if (id !== null && this.lastClick.id === id && now - this.lastClick.t < 350) picked = sameTypeOnScreen(own, id, LOCAL, this.gs.width, this.gs.height);
    else picked = id === null ? [] : [id];
    this.lastClick = { t: now, id: id ?? -1 };
    this.applyPicked(picked, additive);
  }

  private applyPicked(picked: number[], additive: boolean): void {
    const next = applySelection([...this.selected], picked, additive && picked.length > 0);
    this.clearSelection();
    for (const id of next) this.selected.add(id);
    const first = next[0];
    const template = first === undefined ? undefined : this.client.store.cur.get(first)?.template;
    if (template !== undefined && picked.length > 0) this.sound([ackCue('select', template, this.kindsOf(first as number).includes('structure'))]);
  }

  /** Context commands to the sim, with the click marker and the unit's answer. */
  private sendContext(commands: Command[]): void {
    this.client.commands(commands);
    const mark = markerForCommands(commands, (id) => { const p = this.client.store.cur.get(id); return p ? { x: p.x, y: p.y } : null; });
    if (mark !== null) this.clickMarks.add(mark.kind, mark.x, mark.y, performance.now());
    const first = [...this.selected][0];
    const template = first === undefined ? undefined : this.client.store.cur.get(first)?.template;
    if (template !== undefined && commands.length > 0) this.sound([ackCue(commands.some((c) => c.type === 'attackObject' || c.type === 'attackPosition') ? 'attack' : 'move', template)]);
  }

  private rightClick(x: number, y: number, ctrl: boolean, shift = false): void {
    if (this.targeting) { this.endTargeting(); this.hud.say('Aiming cancelled.', 1200); return; }
    if (this.placement) { this.endPlacement(); this.hud.say('Placement cancelled.', 1500); return; }
    if (this.rallyArmed) { this.rallyArmed = false; return; }
    if (this.armedGuard !== null) { this.armedGuard = null; this.hud.say('Guard cancelled.', 1200); return; }
    if (this.armedZone) { this.cancelZone(); this.hud.say('Guard area cancelled.', 1200); return; }
    if (this.armedAttackMove) { this.armedAttackMove = false; return; }
    if (this.armedPatrol !== null) { this.armedPatrol = null; this.hud.say('Patrol cancelled.', 1200); return; }
    // Zero Hour's default mouse: the right click deselects (SelectionXlat.cpp:1040); the order button is the left one
    if (rightClickAction(this.mouseModel) === 'deselect') { this.clearSelection(); this.lastGround = null; return; }
    const ground = this.gs.groundAt(x, y);
    if (!ground) return;
    if (this.skirmishLive && !ctrl && this.doubleClickGuards(x, y)) return;
    if (ctrl || !this.skirmishLive) {
      const target = this.enemyAt(x, y) ?? (ctrl ? this.wreckAt(x, y) ?? this.civilianAt(x, y) : null);
      this.issue(ctrl ? { kind: 'forceFire', ground, target } : { kind: 'smart', ground, target, queue: this.queueing(shift) });
      return;
    }
    // base building: the context orders (resume, repair, dock, enter, rally) over the M4 ones
    const at = this.objectAt(x, y);
    const orders = contextOrders(this.contextUnits(), ground, at, this.contextEnv());
    this.hintCivilian(at, orders);
    this.sendContext(this.queueing(shift) ? queuedCommands(orders) : orders);
  }

  /** The map being played, as `showMapIdentity` last described it (the issue reporter records it). */
  private mapIdentity: { text: string; logicHash: string } | null = null;

  /** The issue reporter's view of the app (apps/game/src/report): what is on screen, what is selected, where the camera is. */
  reportFacts(): ReportFacts {
    const ids = [...this.selected];
    return {
      screen: this.editorHook !== null ? 'editor' : this.client.ready !== null ? 'game' : 'menu',
      game: this.content.id,
      ui: { kind: this.content.ui.kind, mode: this.uiHost.mode, theme: document.documentElement.dataset.gameTheme ?? null, shell: this.uiHost.report().shellEvents.slice(-5) },
      map: { id: this.mapInfo?.id ?? null, identity: this.mapIdentity?.text ?? null, logicHash: this.mapIdentity?.logicHash ?? null },
      setup: this.lastGame?.setup ?? null,
      player: { index: LOCAL, faction: this.skirmishPlayers.find((p) => p.player === LOCAL)?.faction ?? null },
      selection: { ids, templates: ids.map((id) => this.client.store.cur.get(id)?.template ?? '?') },
      camera: { ...this.cam },
      editor: reportSources.editor?.() ?? null,
      graphics: this.graphicsReport(),
    };
  }

  /** The GPU, what a frame costs, the memory estimate, the quality level and the context history, for the issue report (`context.json`, `graphics`). */
  private graphicsReport(): GraphicsReport {
    const cost = this.frameCost.snapshot();
    const mem = estimateGpuMemory(this.gs.engine, this.gs.scene, { width: this.gs.canvas.width, height: this.gs.canvas.height }, this.gs.preserveDrawingBuffer);
    const q = this.quality.snapshot();
    const rs = this.recovery.stats;
    return {
      gpu: gpuInfo(this.gs.engine),
      render: { width: this.gs.engine.getRenderWidth(), height: this.gs.engine.getRenderHeight(), scale: this.gs.renderScale },
      frame: { cpuMs: cost.cpuMs, gpuMs: cost.gpuMs, drawCalls: cost.drawCalls, activeMeshes: cost.activeMeshes, activeIndices: cost.activeIndices },
      memoryMb: mem.totalMb,
      memoryRows: mem.rows.slice(0, 8),
      quality: { enabled: q.enabled, level: q.level, name: q.name, steps: q.steps, meanMs: q.meanMs },
      context: { state: rs.state, losses: rs.losses, restores: rs.restores, recoveries: rs.recoveries, replacements: rs.replacements, lastMs: rs.lastMs, events: this.recovery.events.slice(-20) },
      ...(this.fl !== null ? { flight: this.fl.snapshot() } : {}),
    };
  }

  /** QA: put the camera over a point. */
  centerCamera(x: number, y: number): void { this.cam = { ...this.cam, x, y }; }

  /**
   * A control-group recall as the keys do it: select the live members, and centre on them for a double tap. In the 2050 game a number whose group is not set, or has no unit of
   * the player's left, takes its default kind instead (`recallDefault`); a group whose units are all inside something keeps its number and says so.
   */
  recallGroup(n: number, held = false): void {
    const store = this.client.store;
    if (this.defaultGroupsOn) {
      const living = this.groups.members(n).flatMap((id) => { const p = store.cur.get(id); return p === undefined || p.dead || p.ghost ? [] : [p]; });
      if (living.length === 0) this.groups.assign(n, []); // forgotten, as a recall does; a unit an enemy has turned may come back, so it stays in its group
      const mine = living.filter((p) => p.owner === LOCAL);
      if (mine.length === 0) { this.recallDefault(n, held); return; }
      if (!mine.some((p) => p.selectable)) { this.hud.say(`Group ${n} is aboard a transport or inside a building.`, 2000); return; }
    }
    const r = this.groups.recall(n, (id) => { const p = store.cur.get(id); return p !== undefined && !p.dead && !p.ghost && p.selectable; }, performance.now());
    this.clearSelection();
    for (const id of r.ids) this.selected.add(id);
    if (r.center && r.ids.length > 0) {
      let sx = 0, sy = 0;
      for (const id of r.ids) { const p = store.cur.get(id); if (p) { sx += p.x; sy += p.y; } }
      this.cam = { ...this.cam, x: sx / r.ids.length, y: sy / r.ids.length };
    }
  }

  /** The 2050 keys give a number with no group a default kind of unit; Zero Hour's numbers are groups only. */
  private get defaultGroupsOn(): boolean { return this.keymap.game === '2050'; }

  /**
   * 2050: selects the units of number `n`'s default kind that are in view, or on the second press in a row every one on the map; the camera stays. With none to take the selection
   * stays too, and a line says why. The builders' number takes one of them first (`oneOf`), wherever it is. A held key is one press.
   */
  private recallDefault(n: number, held: boolean): void {
    if (!this.skirmishLive || held) return;
    const g = defaultGroupOf(n);
    if (g === null) { this.hud.say(`Group ${n} is empty.`, 1500); return; }
    const again = this.groups.tapAgain(n, performance.now());
    const all = ownUnits(this.client.store.cur.values(), LOCAL, (id) => this.kindsOf(id), (k) => isOfKind(g.kind, k));
    if (all.length === 0) { this.hud.say(`You have no ${g.kind}.`, 1500); return; }
    const picked = again ? all : g.single ? this.oneOf(all) : inView(all, this.pickables(), this.gs.width, this.fieldBottom());
    if (picked.length === 0) {
      const key = this.keymap.bindings[`group.recall.${n}` as Action]?.[0];
      this.hud.say(`No ${g.kind} in view.${key === undefined ? '' : ` Press ${chordLabel(key)} twice for the whole map.`}`, 2000, NOT_IN_VIEW);
      return;
    }
    this.hud.clearSaid(NOT_IN_VIEW);
    this.applyPicked(picked, false);
  }

  /** One of `ids` (`pickOne`): how far one in view is from the middle of the view is counted on the screen, as the player sees it; for one out of view it is the way across the map. */
  private oneOf(ids: readonly number[]): number[] {
    const items = this.pickables();
    const bottom = this.fieldBottom();
    const seen = new Set(inView(ids, items, this.gs.width, bottom));
    const at = new Map(items.map((p) => [p.id, Math.hypot(p.sx - this.gs.width / 2, p.sy - bottom / 2)]));
    const one = pickOne(ids.map((id) => {
      const p = this.client.store.cur.get(id);
      return { id, seen: seen.has(id), idle: p?.idle === true, away: seen.has(id) ? (at.get(id) ?? 0) : Math.hypot((p?.x ?? 0) - this.cam.x, (p?.y ?? 0) - this.cam.y) };
    }));
    return one === null ? [] : [one];
  }

  /** Where the battlefield ends on the canvas: the command bar's top edge, as the picture goes on behind the bar. */
  private fieldBottom(): number {
    const bar = this.controlBar.root.getBoundingClientRect();
    return bar.height > 0 ? Math.min(this.gs.height, bar.top - this.gs.canvas.getBoundingClientRect().top) : this.gs.height;
  }

  /** The default kinds the player has a unit of, anywhere on the map: the group tiles of the others are drawn as empty. */
  ownedKinds(): ReadonlySet<DefaultKind> {
    const out = new Set<DefaultKind>();
    for (const id of ownUnits(this.client.store.cur.values(), LOCAL, () => [], () => true)) for (const kind of defaultKindsOf(this.kindsOf(id))) out.add(kind);
    return out;
  }

  /** Ctrl+number: the selection becomes the group. In the 2050 game, with nothing selected the number goes back to its default. */
  private assignGroup(n: number): void {
    this.groups.assign(n, [...this.selected]);
    if (this.selected.size > 0 || !this.defaultGroupsOn) { this.hud.say(`Group ${n} set (${this.selected.size})`, 1200); return; }
    const g = defaultGroupOf(n);
    this.hud.say(`Group ${n} cleared.${g === null ? '' : ` It selects ${g.kind} again.`}`, 1500);
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (this.editorHook !== null) return;
    this.mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
    if (down) { if (holdsCameraKey(this.keymap, e)) this.keys.add(e.key.toLowerCase()); this.audio.unlock(); } else this.keys.delete(e.key.toLowerCase());
    if (down) dispatchKey(this.keymap, e, this.keyHost);
  }

  /** Every object the viewer can select right now, from the snapshot (not limited to what is on screen). */
  private liveObjects(): { id: number; template: string; owner: number }[] {
    const out: { id: number; template: string; owner: number }[] = [];
    for (const p of this.client.store.cur.values()) if (!p.dead && !p.ghost && !p.masked && p.selectable) out.push({ id: p.id, template: p.template, owner: p.owner });
    return out;
  }

  /** K3: the camera on the player's headquarters (the first command centre of theirs), or with none on their force (`input/home.ts`). */
  private jumpToHq(): void {
    if (!this.skirmishLive) return;
    const mine = [...this.client.store.cur.values()].filter((p) => p.owner === LOCAL && !p.dead && !p.ghost);
    const home = homeTarget(mine.filter((p) => this.kindsOf(p.id).includes('commandCenter')), mine.filter((p) => p.selectable));
    if (home === null) { this.hud.say('No headquarters standing.', 2000); return; }
    this.centerCamera(home.x, home.y);
  }

  /** K3: the camera on the last alert; each press goes one older, and past the fifth it starts again at the newest (`input/alerts.ts`). */
  private lastAlert(): void {
    if (!this.skirmishLive) return;
    const a = this.alerts.next();
    if (a === null) { this.hud.say('No alert yet.', 1500); return; }
    this.centerCamera(a.x, a.y);
  }

  /** K3: select the next idle builder or gatherer (`worker`) or idle army unit (`army`) alone and centre on it; the next press goes on to the next one, and past the last it starts again. */
  private selectIdle(kind: 'worker' | 'army'): void {
    if (!this.skirmishLive) return;
    const mine = [...this.client.store.cur.values()]
      .filter((p) => p.owner === LOCAL && p.idle === true && !p.dead && !p.ghost && p.selectable && this.isWorkerKind(p.id) === (kind === 'worker'))
      .sort((a, b) => a.id - b.id);
    const pick = mine.find((p) => p.id > this.idleCursor[kind]) ?? mine[0];
    if (pick === undefined) { this.hud.say(kind === 'worker' ? 'No idle builder or gatherer.' : 'No idle army unit.', 1500); return; }
    this.idleCursor[kind] = pick.id;
    this.clearSelection();
    this.selected.add(pick.id);
    this.centerCamera(pick.x, pick.y);
  }

  /** Ctrl+A (2050): selects the whole army across the map; the camera stays. With none, the selection stays too. */
  private selectAllArmy(): void {
    if (!this.skirmishLive) return;
    const army = armyUnits(this.client.store.cur.values(), LOCAL, (id) => this.kindsOf(id));
    if (army.length === 0) { this.hud.say('No army units.', 1500); return; }
    this.applyPicked(army, false);
  }

  private isWorkerKind(id: number): boolean { return isWorker(this.kindsOf(id)); }

  /** K3: Ctrl+F6..F9 saves the camera view in bookmark `n`; F6..F9 goes back to it. */
  private saveBookmark(n: number): void {
    if (!this.skirmishLive) return;
    const c = this.cam;
    this.bookmarks[n - 1] = { x: c.x, y: c.y, zoom: c.zoom, yaw: c.yaw, ...(c.pitchDeg === undefined ? {} : { pitchDeg: c.pitchDeg }) };
    this.hud.say(`Camera view ${n} saved.`, 1500);
  }

  private goBookmark(n: number): void {
    if (!this.skirmishLive) return;
    const b = this.bookmarks[n - 1];
    if (b === null || b === undefined) { this.hud.say(`Camera view ${n} is empty (Ctrl+F${n + 5} saves it).`, 2000); return; }
    this.posed = null;
    this.cam = { ...this.cam, ...b };
  }

  /** What a key may do here (`input/keys.ts` decides which action a press is; these are the calls). */
  private readonly keyHost: KeyHost = {
    skirmishLive: () => this.skirmishLive,
    menuUp: () => modalUp(document),
    placing: () => this.placement !== null,
    buttonCells: () => (this.skirmishLive && this.selected.size > 0 && !this.placement ? this.controlBar.cells : null),
    pressButton: (cell) => this.onButton(cell),
    refuseButton: (cell) => this.refuseButton(cell),
    assignGroup: (n) => this.assignGroup(n),
    addToGroup: (n) => this.groups.add(n, [...this.selected]),
    recallGroup: (n, held) => this.recallGroup(n, held),
    rotatePlacement: (dir) => { if (this.placement) this.placement = rotate(this.placement, dir); },
    rotateView: (d) => { this.cam = rotateBy(this.cam, d); },
    armAttackMove: () => { this.armedAttackMove = this.selected.size > 0; },
    armGuard: () => this.armGuard('normal'),
    armGuardArea: () => { if (this.controlBar.cells.some((c) => c !== null && c.enabled && c.click.kind === 'guardZone')) this.armZone(); },
    armPatrol: () => { this.armedPatrol = this.selected.size > 0 ? [] : null; },
    scatter: () => this.issue({ kind: 'scatter' }),
    stop: () => this.issue({ kind: 'stop' }),
    toggleMute: () => { this.audio.setMuted(!this.audio.muted); this.hud.say(this.audio.muted ? 'Sound off' : 'Sound on', 1200); },
    cancel: () => {
      if (this.placement) this.endPlacement();
      this.endTargeting();
      this.rallyArmed = false;
      this.armedAttackMove = false;
      this.armedPatrol = null;
      this.armedGuard = null;
      this.cancelZone();
      // the `.wnd` UI: Escape cancels the armed mode only (with none armed it opened the quit menu before this handler, ui/wnd/ui.ts); EA's Escape never deselects
      if (this.uiHost.mode !== 'wnd') this.clearSelection();
    },
    togglePause: () => this.hud.setPaused(!this.hud.isPaused, true),
    step: () => this.client.stepOnce(),
    toggleTuning: () => { if (!this.replayActive) this.tuning.toggle(); },
    toggleDebug: (kind) => this.hud.toggleDebug(kind),
    jumpToHq: () => this.jumpToHq(),
    lastAlert: () => this.lastAlert(),
    selectIdle: (kind) => this.selectIdle(kind),
    selectAllArmy: () => this.selectAllArmy(),
    saveBookmark: (n) => this.saveBookmark(n),
    goBookmark: (n) => this.goBookmark(n),
  };
}
