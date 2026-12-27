// The 2050 game's shell (WP-4F): the main menu over its backdrop, the skirmish setup, the load screen, the in-game bar's own parts and the Escape menu, the score screen, options and
// credits; one controller that moves between them and starts games. It reaches the game only through `ShellHost` (host.ts) and the UI host's bridge, and it takes the App's main
// menu and score screen over through their theme hooks, so the App's own flow (exit to menu, game over) arrives here unchanged.
import { bootGate } from '../../boot/bootGate';
import type { PackSource } from '@threat-command/packs';
import type { UiStringsV0 } from '@threat-command/packs';
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import { configureSides, SIDE_KEYS, sideInfo, sideLabel } from '@threat-command/client/ui/skirmishChoice';
import type { Side } from '@threat-command/client/ui/skirmishChoice';
import { shownColors } from './playerColors';
import { factionRowsOf, sideTable } from '@threat-command/client/content/sides';
import { activeContentSet } from '@threat-command/client/content/contentSet';
import { gameClock } from '@threat-command/client/ui/endStats';
import type { Outcome } from '@threat-command/client/ui/endStats';
import type { AltSkins } from '../../games/altSkins';
import type { GeneratedMapResult } from '../../maps/protocol';
import { LOCAL_PLAYER } from '../../sim/protocol';
import type { SkirmishSlotSetup } from '../../sim/protocol';
import { clockOf, preludeDifficulty, stageOf, ticksOfMinutes } from '../../sim/inProgress';
import type { Opening } from '../../sim/inProgress';
import { NativeSource, nativeRulesSource, skinsFromRules } from '../../games/native2050';
import type { ThemedArt } from '../../games/native2050';
import { installGenericLook } from '../../games/placeholder2050';
import { defaultForm, settingsOf } from '../../editor/ui/generate';
import type { GenerateForm } from '../../editor/ui/generate';
import { loadCampaign, loadChallenges, loadFirstGame, loadTermsAccepted, loadTipsOn, loadTipsSeen, saveCampaign, saveChallenges, saveFirstGame, saveQueueLimit, saveTermsAccepted, saveTipsOn, saveTipsSeen } from '../../settings';
import { Tips } from './tips';
import { SaveRefusedError, saveProblem } from '../../save/saveService';
import { isTestSave, listedTestSaves, readTestSave } from '../../save/testSaves';
import { testSaveThumbnail } from './testSaveThumb';
import { gameUrl } from '../../frontDoor/route';
import { CHANGE_GAME_EVENT } from '../../frontDoor/changeGame';
import { coreFeed, coreLine, idleLine, paceCore } from '../../content/coreDownload';
import { downloadFacts, removeOlderFiles, startCoreDownload } from '../../content/coreBoot';
import type { DownloadFacts } from '../../content/coreBoot';
import { coreDownloadWanted } from '../../content/coreWanted';
import { downloadChoiceDue, loadDownloadChoice, saveDownloadChoice } from '../../content/downloadChoice';
import type { DownloadChoice } from '../../content/downloadChoice';
import { sizeText } from '../../content/releaseSize';
import type { EndRow } from '../endScreen';
import type { RulesSkirmishSetup } from '../../app';
import type { ShellHost } from './host';
import { h } from './dom';
import { factsOf, nameOf } from './book';
import { rulesBook } from './rulesBook';
import { doctrineNumbersFrom, doctrineTip } from '@threat-command/client/ui/battlePlanModel';
import type { DoctrineNumbers } from '@threat-command/client/ui/battlePlanModel';
import type { BattlePlanKind, VictoryCause, SimEvent } from '@threat-command/sim';
import { IconImages, ICONS, artImg } from './icons';
import { FACTION_KEYS, FACTION_LABEL, factionLookOf, identityOf } from './factions';
import type { FactionKey } from './factions';
import { BIOME_2050, biome2050Of, PALETTE_2050, coreCards, generatedMapId, keptMapSource, launchMap, SIZE_NAMES } from './maps';
import type { MapServices } from './maps';
import { ownModeLabel, publicSlots } from './modeView';
import { loadGeneralLine, ownGeneralLabel } from './generalView';
import { GENERAL_STANDARD, MEMORY_KEY, VICTORY_CHOICES, decodeSetup, describeSetup, encodeSetup, mapKey, setupForSavedMap, noSuperweaponsOf, slotsForGame, superweaponRestrictionOf, victoryChoiceOf, victoryModeOf } from './setupModel';
import { objectiveCountOf } from './mapPreview';
import type { MapPick, Setup2050 } from './setupModel';
import { onEscapeKey, sidesAround } from './escapeModel';
import type { EscapeStep } from './escapeModel';
import { Backdrop, backdropResult } from './backdrop';
import { Hud2050View, groupsOf } from './hud';
import { MainMenu } from './screens/mainMenu';
import type { MainMenuActions } from './screens/mainMenu';
import { SetupScreen } from './screens/setup';
import { LoadScreen, missionKind, scriptedOpponents } from './screens/load';
import { ScoreScreen } from './screens/score';
import { ReplaysScreen } from './screens/replays';
import { ProfileScreen } from './screens/profile';
import type { SaveStart } from '../../save/types';
import { OptionsScreen } from './screens/options';
import { CreditsScreen } from './screens/credits';
import { EscapeMenu } from './screens/escape';
import { SavesScreen } from './screens/saves';
import { offerDownload } from '../../save/download';
import { ManualScreen } from './screens/manual';
import { TERMS_TOPIC, TERMS_VERSION, TermsScreen, termsDue } from './screens/terms';
import { ALL_LABEL, DownloadScreen } from './screens/downloads';
import { CoachPanel } from './firstGame/coach';
import { FirstGameGuide } from './firstGame/guide';
import { firstGameOfferDue } from './firstGame/offer';
import { OfferCard } from './firstGame/offerCard';
import { firstGameSetup } from './firstGame/setup';
import { ChallengePanel } from './challenges/challengePanel';
import { ChallengeRun } from './challenges/run';
import { challengeOf, challengeSetup } from './challenges/defs';
import { templateSetsOf } from './challenges/facts';
import type { TemplateSets } from './challenges/facts';
import { cardWordsOf, challengeScoreNote } from './challenges/medalLook';
import type { ChallengeWords } from './challenges/medalLook';
import { mergeBest } from './challenges/store';
import type { ChallengeBest, ChallengeDef, ChallengeId, ChallengeVerdict, RunKind } from './challenges/types';
import { ChallengesScreen } from './screens/challenges';
import { BriefingScreen, CampaignScreen } from './campaign/screens';
import type { CampaignAct } from './campaign/screens';
import { MissionPanel } from './campaign/panel';
import { MissionRun } from './campaign/run';
import { MISSIONS, actsOf, campaignWords, missionOf } from './campaign/content';
import type { CampaignWords } from './campaign/content';
import {
  DIFFICULTY_LABEL as MISSION_DIFFICULTY_LABEL, clockOf as missionClock, asMissionStart, briefingDifficulty, briefingGeneral, briefingObjectives, briefingSide, campaignFinaleOf, cardStates, difficultyLine, finaleOf,
  generalChoices, isBare, missionFaction, missionLinkOf, missionSetup, missionSlots, picksGeneral, picksSide, playerFaction, sideChoices, sideDoc, sideName, sidesOf, stagesOf, teaser,
} from './campaign/model';
import type { GeneralChoice } from './campaign/model';
import type { CampaignComplete, SideView } from './campaign/screens';
import { withLast, withWin } from './campaign/store';
import { compileMission } from '@threat-command/packs';
import { seasonOf } from '@threat-command/packs';
import type { MissionDifficulty, MissionDoc, MissionStart } from '@threat-command/packs';
import { actionOf, chordLabel, defaultKeymap } from '@threat-command/client/input/keymap';
import type { Chord } from '@threat-command/client/input/keymap';
import type { Keymap } from '@threat-command/client/input/keymap';
import { keymapLabels } from '@threat-command/client/ui/helpKeys';
import type { SavesPort } from './screens/saves';
import { toggleFullscreen } from '../fullscreen';
import { helpBook, helpSources, modeNote, randomTip } from '../../help/helpBook';
import { modeGifts } from './modeGifts';
import type { GiftObject, ModeGift } from './modeGifts';
import { defaultTitle } from '@threat-command/client/save/format';
import type { SaveV1 } from '@threat-command/client/save/format';

export type ShellState = 'starting' | 'menu' | 'setup' | 'loading' | 'game' | 'score' | 'replay';

/**
 * The shell's bar art for a page with no shell, a scenario watched in the page (`?game=2050&scenario=`, through index.ts `scenarioArt2050`): the ruleset's book with the icon index's
 * pictures, so its shortcut column and promotion cards draw the power renders. Null when the pack has no strings (the labelled tiles stay).
 */
export async function themedArtOf(rules: { buildRules(): Promise<Record<string, { entries?: readonly unknown[] } | undefined>> }, rulesPack: PackSource): Promise<ThemedArt | null> {
  try {
    const strings = JSON.parse(new TextDecoder().decode(await rulesPack.read('ui/strings/en.json'))) as UiStringsV0;
    return { book: rulesBook(await rules.buildRules(), strings, ICONS), images: new IconImages(ICONS) };
  } catch { return null; }
}

export interface ShellDeps {
  maps: MapServices;
  /** The bundled ruleset pack (content/packs/u2050-rules): rules, unit bindings, strings. */
  rulesPack: PackSource;
  /** The generic look and the 2050 world pack the maps draw from. */
  skinPack(): PackSource;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  navigate(url: string): void;
  search: string;
  /** Whether the page opens the main menu (index.ts `opensShell`); a direct start does not, and never shows the first-run terms. */
  opensMenu?: boolean;
}

/**
 * The backdrop's map, generated on the spot (the seed is the year): a large 4-player map of high relief, plateaus and cliffs with roads, so a low camera sees ridges against the sky.
 * No water: the water's surface reads poorly from the menu's low camera.
 */
export const BACKDROP_FORM = (): GenerateForm => ({ ...defaultForm(2050, BIOME_2050), players: 4, size: 'L', water: 'none', roads: 'some', relief: 88, plateaus: 3, cliffs: 65 });

export class Shell2050 {
  state: ShellState = 'starting';
  readonly root: HTMLElement;
  /** A line on the menu (a load that failed and ended there): the HUD's own notice is under the shell. */
  private readonly notice = h('div', { class: 'sh-notice', role: 'alert', hidden: true });
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  readonly menu: MainMenu;
  readonly options: OptionsScreen;
  readonly credits: CreditsScreen;
  readonly load: LoadScreen;
  readonly score: ScoreScreen;
  /** Counts score screens shown, so a late Save replay answer for an earlier one is dropped. */
  private scoreShown = 0;
  readonly replays: ReplaysScreen | null;
  private profile?: ProfileScreen;
  readonly escape: EscapeMenu;
  /** Save and load (docs/plans/save-load.md section 8): the Escape menu's Save game and Load game, and the main menu's Load game. */
  readonly saves: SavesScreen;
  /** The Field Manual (H2): from the main menu, the Escape menu, and the manual's key (F1) in a game, which pauses it. */
  readonly manual: ManualScreen;
  /** The first-time tip cards in a game (H3), and what the Options screen switches. */
  readonly tips: Tips;
  /** The first-run terms (screens/terms.ts): the Field Manual's About and terms page over the menu, once per browser. */
  readonly terms: TermsScreen;
  /** How the player wants the game's files (screens/downloads.ts): asked after the terms, once per browser. */
  readonly downloads = new DownloadScreen();
  /** What the game's files weigh and what is still to come, for the menu's line; null until it is known, and when there is nothing to choose. */
  private files: DownloadFacts | null = null;
  /** The guided first game (ui/theme2050/firstGame): its panel and its first-run offer, which live as long as the shell, and the guide of the game running now (null in every other game). */
  readonly coach: CoachPanel;
  readonly offer: OfferCard;
  guide: FirstGameGuide | null = null;
  /** The challenges' panel (its result card too) and the challenges list (the main menu's Challenges). */
  readonly challengePanel: ChallengePanel;
  readonly challenges: ChallengesScreen;
  /** The challenge run of the game running now (null in every other game). */
  challenge: ChallengeRun | null = null;
  /** The campaign (ui/theme2050/campaign): its screen and the briefing (the main menu's Campaign), the objectives panel, and the mission run of the game running now (null in every other game). */
  readonly campaign: CampaignScreen;
  readonly briefing: BriefingScreen;
  readonly missionPanel: MissionPanel;
  mission: MissionRun | null = null;
  /** A new mission's events from before its run is mounted: the sim is already ticking while the start finishes, and on a slow load a line said in the first second came too early. Null outside that time. */
  private missionEarly: SimEvent[] | null = null;
  /** The campaign's words, read before a campaign screen or a mission game: the panel reads them synchronously. */
  private missionWords: CampaignWords | null = null;
  /** What the next `launch` starts: `startGuided` and `startChallenge` set it, and Play again and Restart carry the last game's. `launch` takes it for a new game only (a load, a replay and a re-played opening never get one). */
  private nextRun: RunKind | null = null;
  setup: SetupScreen | null = null;
  view: Hud2050View | null = null;
  private readonly backdrop: Backdrop;
  /** `bare`: drawn without some of the map's trees and rocks, whose files are not here. */
  private backdropMap: { source: NativeSource; id: string; size: { width: number; height: number } | null; caption: string; bare: boolean } | null = null;
  private book: CameoBook | null = null;
  private doctrines: DoctrineNumbers | null = null;
  private readonly images = new IconImages(ICONS);
  private strings = new Map<string, string>();
  private labels = new Map<string, string>();
  /** What each mode gives each faction (modeGifts.ts), read once the rules and strings are in. */
  private gifts = new Map<FactionKey, ModeGift[]>();
  private rulesSource: ReturnType<typeof nativeRulesSource> | null = null;
  /** The templates that keep a player in the game (the sim's `countsForVictory`: a structure or caravan flagged `mpCountForVictory`), read from the rules; the coach rings the nearest one left. */
  private victoryTemplates: ReadonlySet<string> = new Set();
  /** The templates a challenge counts by (structures, command centres, objectives), read from the rules with `victoryTemplates` (challenges/facts.ts). */
  private challengeTemplates: TemplateSets = { structure: new Set(), commandCenter: new Set(), objective: new Set() };
  /** The help book, read before a challenge's list or game: a card's words are read from it synchronously. */
  private challengeBook: Awaited<ReturnType<typeof helpBook>> | null = null;
  /** The last game: its setup, its compiled map and the slots it was started with (Restart and Play again use them). */
  last: { setup: Setup2050; map: GeneratedMapResult; slots: SkirmishSlotSetup[]; /** What the game was: Play again and Restart bring its coach or its challenge back. */ run?: RunKind; /** The guided first game's flag, beside `run` (the first game's own tests read it). */ guided?: true } | null = null;
  /** QA: what went wrong last, if anything. */
  lastError: string | null = null;
  /** The running game's map line (the Escape menu shows it). */
  private gameTitle = '';
  /** Each command's object or upgrade (the tooltip's role and strong / weak lines are the target's). */
  private readonly commandTarget = new Map<string, string>();

  constructor(private readonly app: ShellHost, private readonly skins: AltSkins, private readonly deps: ShellDeps) {
    this.backdrop = new Backdrop(app);
    const bridge = app.uiHost.bridge;
    this.replays = app.replays === undefined ? null : new ReplaysScreen(app.replays, {
      launch: (start) => this.launchReplay(start),
      leave: () => { this.toMenu(); this.menu.hide(); },
      back: () => {
        if (this.state === 'score') {
          this.score.el.hidden = false;
          this.score.el.querySelector<HTMLButtonElement>('[data-act="score-replays"]')?.focus();
        } else this.menu.show('replays');
      },
    });
    const replayAction = this.replays === null ? {} : { replays: () => {
      this.menu.hide();
      this.score.hide();
      void this.replays?.open(this.state === 'score');
    } };
    this.menu = new MainMenu({
      ...replayAction,
      ...(app.replays ? { profile: () => void this.openProfile() } : {}),
      skirmish: () => this.toSetup(),
      firstGame: () => void this.startGuided(),
      campaign: () => void this.openCampaign(),
      challenges: () => void this.openChallenges(),
      lastSetup: () => { const l = this.remembered(); if (l !== null) void this.start(l, null); },
      loadGame: () => { this.menu.hide(); void this.saves.open('load', () => this.menu.show()); },
      manual: () => this.openManual(),
      editor: () => this.openEditor(),
      options: () => this.options.open(false, () => this.menu.show()),
      credits: () => this.credits.show(),
      about: () => this.openManual(TERMS_TOPIC, 'about'),
      fullScreen: () => toggleFullscreen(),
      changeGame: () => window.dispatchEvent(new Event(CHANGE_GAME_EVENT)),
    });
    this.tips = new Tips({
      memory: { loadSeen: loadTipsSeen, saveSeen: saveTipsSeen, loadOn: loadTipsOn, saveOn: saveTipsOn },
      book: () => this.manualBook(),
      openManual: (topic) => this.openManual(topic),
      // the tips are held back while the guided game, a challenge or a mission runs: they are not marked as seen, and show in the player's first plain skirmish
      inGame: () => this.state === 'game' && this.guide?.running !== true && this.challenge?.running !== true && this.mission?.running !== true,
      onCard: (id) => app.setDockRing?.(id === 'start'),
    });
    app.eventTap = (e, viewer, ownerOf) => { this.tips.onEvent(e, viewer, ownerOf); this.guide?.event(e); this.challenge?.event(e); if (this.mission !== null) this.mission.event(e); else this.missionEarly?.push(e); };
    this.options = new OptionsScreen(bridge, { get: () => this.uiScale(), set: (v) => this.setUiScale(v) }, this.tips);
    this.credits = new CreditsScreen(() => { this.credits.hide(); this.menu.show(); });
    this.load = new LoadScreen(() => this.supplyIds(), (s) => loadGeneralLine(s, activeContentSet().generals, (k) => this.strings.get(`general.${k}.name`)));
    void helpBook(); // the tips come from the help; loading them now means the load screen has one by the time a game starts
    const replayFiles = app.replays;
    this.score = new ScoreScreen({
      ...replayAction,
      // Save replay (save/load stage 3): this match's recording, the library's own record, as a file the player keeps
      ...(replayFiles?.currentMatchFile === undefined ? {} : { saveReplay: async () => {
        const { name, bytes } = await (replayFiles.currentMatchFile as () => Promise<{ name: string; bytes: Uint8Array }>)();
        offerDownload(name, bytes);
        return name;
      } }),
      menu: () => this.exitToMenu(),
      setup: () => { this.exitToMenu(); this.toSetup(); },
      again: () => { const l = this.last; if (l !== null) { this.score.hide(); this.relaunch(l); } },
      watch: () => { this.score.hide(); this.state = 'game'; this.paintShell(); },
    });
    this.escape = new EscapeMenu((s) => this.onEscapeStep(s));
    this.saves = new SavesScreen(this.savesPort());
    this.manual = new ManualScreen((e) => this.isManualKey(e));
    this.terms = new TermsScreen(() => {
      saveTermsAccepted(TERMS_VERSION);
      if (this.state === 'menu') this.menu.show(); else if (this.state === 'setup') this.setup?.show();
      void this.afterTerms();
    });
    this.coach = new CoachPanel({ book: () => this.manualBook(), onStart: () => this.guide?.start(), onEnd: () => this.guide?.endGuidance(), onManual: (topic) => this.openManual(topic) });
    this.offer = new OfferCard({ play: () => { this.answerOffer(); void this.startGuided(); }, later: () => this.answerOffer() });
    this.challengePanel = new ChallengePanel({
      onEndChallenge: () => this.challenge?.endChallenge(), onEnd: () => this.exitToMenu(), onKeepPlaying: () => this.challenge?.keepPlaying(),
      onRestart: () => this.restartLast(), onChallenges: () => this.leaveForChallenges(), words: (def) => this.challengeWordsOf(def),
    });
    this.challenges = new ChallengesScreen({ play: (id) => { this.challenges.hide(); void this.startChallenge(id); }, back: () => { this.challenges.hide(); this.menu.show('challenges'); } });
    this.missionPanel = new MissionPanel({
      onRestart: () => this.restartLast(), onCampaign: () => this.leaveForCampaign(), onEnd: () => this.exitToMenu(), onManual: (topic) => this.openManual(topic),
    });
    this.campaign = new CampaignScreen({ open: (id) => void this.openBriefing(id), back: () => { this.campaign.hide(); this.menu.show('campaign'); } });
    this.briefing = new BriefingScreen({
      // the side goes on only for a mission that lets you pick one
      start: (id, difficulty, general, side) => { this.briefing.hide(); void (side === undefined ? this.startMission(id, difficulty, general) : this.startMission(id, difficulty, general, side)); },
      back: () => { this.briefing.hide(); void this.openCampaign(this.briefing.el.dataset['mission']); },
      manual: (topic) => this.openManual(topic, 'campaign'),
    });
    this.root = h('div', { class: 'sh', id: 'shell-2050' }, this.tips.el, this.coach.el, this.challengePanel.el, this.missionPanel.el, this.offer.el, this.challenges.el, this.campaign.el, this.briefing.el, this.menu.el, this.options.el, this.options.keys.el, this.credits.el, this.load.el, this.score.el, this.escape.el, this.saves.el, this.manual.el, this.terms.el, this.downloads.el, this.replays?.list, this.replays?.controls, this.notice);
    // the menu's buttons exist from here, but `mount` is still waiting for the ruleset (seconds, a minute under load): nothing may be pressed before it sets the sides and shows the menu
    this.root.inert = true;
    let running = false;
    coreFeed.subscribe((s) => {
      this.load.setCore(s);
      this.paintFiles();
      // a download that ended or was stopped: what is left has changed
      if (running && s.status !== 'running') void this.countFiles();
      running = s.status === 'running';
    });
  }

  /** The menu's line about the game's files: how far the download is, with a way to stop it; or that they come as you play, with a way to fetch the rest now. */
  private paintFiles(): void {
    const line = coreLine(coreFeed.state);
    const all = loadDownloadChoice() === 'all';
    if (line !== null) this.menu.setCore(line, all && coreFeed.state.status === 'running' ? { label: 'Stop', title: 'Stop fetching the rest. What is here stays, and each match then downloads what it needs.', act: () => this.setDownloads('play') } : null);
    else if (this.files === null || this.files.missing === 0 || all) this.menu.setCore(null);
    else this.menu.setCore(idleLine(this.files), { label: `${ALL_LABEL} (${sizeText(this.files.missing)})`, title: 'Fetch the rest of the game\'s art and sound now, in the background', act: () => this.setDownloads('all') });
  }

  private async countFiles(): Promise<void> {
    this.files = await downloadFacts().catch(() => null);
    this.paintFiles();
  }

  /** The player's choice, kept and acted on: `all` starts the background download, `play` ends it (coreBoot.ts reads the choice as it runs). */
  private setDownloads(choice: DownloadChoice): void {
    saveDownloadChoice(choice);
    this.paintFiles();
    if (choice === 'all') void startCoreDownload().catch((e) => console.warn('the download did not start', e));
  }

  /** What the terms held back: the question about the game's files, the scene behind the menu (it draws the release's trees and rocks, so it waits for the answer), and the offer. */
  private async afterTerms(): Promise<void> {
    const params = new URLSearchParams(this.deps.search);
    // a page that opened on the terms did not start it (main.ts): a new version of them, accepted now, by a player who chose before
    if (coreDownloadWanted(this.deps.search, { choice: loadDownloadChoice(), terms: loadTermsAccepted() })) void startCoreDownload().catch((e) => console.warn('the download did not start', e));
    else if (this.deps.opensMenu === true) void removeOlderFiles().catch((e) => console.warn('older files were not removed', e));
    await this.countFiles();
    if (this.state === 'menu' && this.files !== null && this.files.missing > 0 && downloadChoiceDue({ opensMenu: this.deps.opensMenu === true, params, choice: loadDownloadChoice() })) {
      const saver = (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData === true;
      this.setDownloads(await this.downloads.ask(this.files, [...this.root.children].filter((e): e is HTMLElement => e instanceof HTMLElement), saver));
      this.menu.show();
    }
    void this.showBackdrop();
    this.maybeOffer();
  }

  // ── start-up

  /** Mounts the shell: the rules (sides, names, the bar's book), the screen hooks, the bar's own parts, the backdrop and the main menu. */
  async mount(): Promise<void> {
    const html = document.documentElement;
    html.dataset.gameTheme = 'u2050';
    document.body.append(this.root);
    const set = this.app.content;
    this.rulesSource = nativeRulesSource(set.label, set.layout, this.deps.rulesPack);
    const [rules, stringsDoc, skins] = await Promise.all([
      this.rulesSource.buildRules(),
      this.deps.rulesPack.read('ui/strings/en.json').then((b) => JSON.parse(new TextDecoder().decode(b)) as UiStringsV0),
      skinsFromRules(this.skins, this.deps.rulesPack),
    ]);
    configureSides(sideTable(set.sides, factionRowsOf(rules['factions']?.entries ?? [])));
    // the doctrine buttons' tooltips say what the ruleset's numbers do (Siege range, Fortify armour and the centre's health, Hunt sight and stealth detection), not a fixed sentence
    this.doctrines = doctrineNumbersFrom(
      (rules['objects']?.entries ?? []) as { components?: { type: string; config?: unknown }[] }[],
      ((rules['gameData']?.entries?.[0] as { weaponBonuses?: { condition: string; field: string; percent?: number }[] } | undefined)?.weaponBonuses ?? []),
    );
    if (this.doctrines !== null) {
      const tips: [string, BattlePlanKind][] = [['siege', 'bombardment'], ['fortify', 'holdTheLine'], ['hunt', 'searchAndDestroy']];
      for (const [name, plan] of tips) for (const prefix of ['u2050.cmd_powerdoctrines', 'u2050.cmd_shortcutdoctrines']) {
        const key = `${prefix}${name}.tip`;
        const row = stringsDoc.strings.find((r) => r.key.toLowerCase() === key);
        const value = doctrineTip(plan, this.doctrines);
        if (row === undefined) stringsDoc.strings.push({ key, value }); else row.value = value;
      }
    }
    this.victoryTemplates = new Set(((rules['objects']?.entries ?? []) as { id: string; kinds?: string[] }[])
      .filter((e) => e.kinds?.includes('mpCountForVictory') === true && (e.kinds.includes('structure') || e.kinds.includes('caravan'))).map((e) => e.id));
    // what a challenge counts by: the structures, the command centres and the objectives the rules name (challenges/facts.ts)
    this.challengeTemplates = templateSetsOf((rules['objects']?.entries ?? []) as { id: string; kinds?: string[] }[]);
    this.strings = new Map(stringsDoc.strings.map((s) => [s.key.toLowerCase(), s.value]));
    for (const kind of ['objects', 'upgrades', 'sciences'] as const) for (const e of (rules[kind]?.entries ?? []) as { id: string; label?: string | null }[]) if (e.label) this.labels.set(e.id, e.label);
    const pages = new Map(helpSources().map((t) => [t.id, t.text]));
    this.gifts = modeGifts({ objects: (rules['objects']?.entries ?? []) as GiftObject[], strings: this.strings, modes: activeContentSet().modes, page: (f) => pages.get(`factions/${f}`) });
    this.book = rulesBook(rules, stringsDoc, ICONS);
    // the art at the scale and with the wrecks the bindings name (an alias alone drew every 2050 model at 1: the Command Hub 29 units wide instead of its fitted 158)
    this.app.altSkins = skins;
    // the App's main menu and score screen are this shell's
    this.app.startScreen.themed = { show: () => this.toMenu(), hide: () => {} };
    this.app.endScreen.themed = { show: (o, t, rows, cause) => this.showScore(o, t, rows, cause), hide: () => this.score.hide() };
    const bridge = this.app.uiHost.bridge;
    this.view = new Hud2050View(this.app.controlBar.root, bridge.root, () => bridge.modes?.active() ?? false, {
      inGame: () => this.state === 'game',
      frame: (state) => { this.guide?.frame({ selected: state.selected, outcome: state.outcome }); this.challenge?.frame({ outcome: state.outcome, tick: state.tick }); this.mission?.frame({ mission: state.selection?.mission ?? null, targets: state.selection?.missionTargets, tick: state.tick, outcome: state.outcome }); },
      escape: (armed) => this.escapeKey(armed),
      openMenu: () => { if (this.escape.screen === 'closed' && !this.manual.isOpen) this.escape.act('open'); },
      helpKey: (e) => this.helpKey(e),
      blocksKeys: () => this.escape.screen !== 'closed' || this.manual.isOpen,
      heldKey: (e) => { this.escape.gameKey(this.keymap(), e); },
      groups: () => {
        const cur = this.app.client.store.cur;
        // a unit an enemy has turned is not in the group while it is theirs
        return groupsOf((n) => this.app.groups.members(n).filter((id) => cur.get(id)?.owner === LOCAL_PLAYER), cur, this.app.ownedKinds());
      },
      recallGroup: (n) => this.app.recallGroup(n),
      groupKeys: (n) => {
        const b = this.keymap().bindings;
        const first = (a: string): string | null => { const c = (b as Readonly<Record<string, readonly Chord[] | undefined>>)[a]?.[0]; return c === undefined ? null : chordLabel(c); };
        return { recall: first(`group.recall.${n}`), set: first(`group.set.${n}`), add: first(`group.add.${n}`) };
      },
      groupArt: (template) => { const art = ICONS[template]; return art === undefined ? null : artImg('icon', art, 'sh-grp__img'); },
      ...(bridge.mods !== undefined ? { mods: bridge.mods } : {}),
    });
    this.app.uiHost.setView(this.view);
    // the menu's spotlight: each faction's line is the ruleset's own description of it, and its generals are the ruleset's
    this.menu.setIdentities(Object.fromEntries(FACTION_KEYS.map((k) => [k, identityOf(this.strings, k)])) as Record<FactionKey, string>);
    this.menu.setGenerals(activeContentSet().generals);
    for (const c of (rules['commands']?.entries ?? []) as { id: string; object: string | null; upgrade: string | null }[]) { const t = c.object ?? c.upgrade; if (t !== null) this.commandTarget.set(c.id, t); }
    this.applyUiScale();
    // a 2050 save starts its game again through `launch` with the save's setup, slots and map (the replay is the save service's)
    this.app.saves.register('2050.skirmish', (save) => this.loadGame(save));
    this.app.saves.onLoadFailed = (line) => this.takeLoadFailure(line);
    this.app.saves.onProgress = (tick, of, phase) => { if (this.state === 'loading') this.load.message(phase === 'checkpoint' ? 'Restoring the saved game' : `Replaying the saved game ${tick}/${of}`); };
    this.root.inert = false;
    this.toMenu();
    // the map editor's "Play in a skirmish": `&playmap=<map id>&players=<starts>` opens the setup on that saved map
    const q = new URLSearchParams(this.deps.search);
    const playMap = q.get('playmap');
    if (playMap !== null && playMap !== '') this.toSetup(playMap, Number(q.get('players')) || 2);
    // `?mission=<id>[&difficulty=easy|normal|hard][&general=<key>][&side=<key>]` opens that mission's briefing at once, for QA and links: a direct start, so neither the first-run
    // terms nor the offer
    const link = missionLinkOf(q);
    if (link !== null) { void this.countFiles(); void this.showBackdrop(); void this.openBriefing(link.id, link.difficulty, link.general, link.side ?? null); return; }
    // first run: the about and terms page over the menu, once per browser (not for a direct start or automated QA)
    if (termsDue({ opensMenu: this.deps.opensMenu === true, params: q, accepted: loadTermsAccepted() })) {
      // the rest follows the terms (`terms` accept); a page whose terms cannot be read goes on now
      void this.terms.open(helpBook(), [...this.root.children].filter((e): e is HTMLElement => e instanceof HTMLElement)).then((shown) => { if (!shown) void this.afterTerms(); });
    } else void this.afterTerms();
  }

  /** The first-run card for the guided game, when it is due (firstGame/offer.ts): a fresh browser, the menu is up, no direct start and no `qa=`. */
  private maybeOffer(): void {
    if (this.state !== 'menu') return;
    if (firstGameOfferDue({ opensMenu: this.deps.opensMenu === true, params: new URLSearchParams(this.deps.search), memory: loadFirstGame(), hasLastSetup: this.remembered() !== null })) this.offer.show();
  }

  /** Either button of the offer records that it was answered, so it shows once. */
  private answerOffer(): void { saveFirstGame({ ...loadFirstGame(), offered: true }); }

  /** The guided first game: its fixed setup straight to the load screen (no setup screen, and never written as the last setup), then the coach once the game is up. */
  async startGuided(): Promise<void> {
    if (this.state === 'starting') return;
    this.offer.hide();
    this.nextRun = { kind: 'guided' };
    try { await this.start(firstGameSetup(), null); } finally { this.nextRun = null; }
  }

  /** A challenge: its fixed setup straight to the load screen (no setup screen, never written as the last setup), then its run once the game is up. */
  async startChallenge(id: ChallengeId): Promise<void> {
    const def = challengeOf(id);
    if (this.state === 'starting' || def === undefined) return;
    this.offer.hide();
    this.challengeBook = await this.manualBook();
    this.nextRun = { kind: 'challenge', id };
    try { await this.start(challengeSetup(def), null); } finally { this.nextRun = null; }
  }

  /** The coach, the challenge run, the mission run and everything they put on the screen go (the game was left or a new one starts). */
  private endGuide(): void {
    this.guide?.dispose();
    this.guide = null;
    this.challenge?.dispose();
    this.challenge = null;
    this.mission?.dispose();
    this.mission = null;
    this.missionEarly = null;
    if (typeof document !== 'undefined') {
      delete document.documentElement.dataset['firstGame'];
      delete document.documentElement.dataset['challenge'];
      delete document.documentElement.dataset['mission'];
    }
  }

  // ── the campaign (docs/plans/campaign.md section 4)

  /** The campaign's words with the keys in force (a hint names the player's own key), kept for the panel. */
  private async loadMissionWords(): Promise<CampaignWords> {
    this.missionWords = await campaignWords(keymapLabels(this.keymap()));
    return this.missionWords;
  }

  /** The core maps' titles by slug ("First Light"), for the cards and the briefing. */
  private async coreTitles(): Promise<Map<string, string>> {
    const cards = await coreCards(this.deps.maps).catch(() => []);
    return new Map(cards.flatMap((c) => (c.pick.source === 'core' ? [[c.pick.slug, c.title] as const] : [])));
  }

  /**
   * The mission board's acts (docs/plans/campaign-act1.md section 5): each act's missions in stages (`after`), each with its words, its map, the player's best and its state (Done,
   * Next, Open or Locked, from `after` and the progress store); an act with its last mission no longer says it continues. The campaign's last act is closed once its finale is in,
   * even as an act of one (docs/plans/campaign-act4.md section 3, E3).
   */
  private campaignActs(words: CampaignWords, titles: ReadonlyMap<string, string>): CampaignAct[] {
    const store = loadCampaign();
    const states = cardStates(MISSIONS, store);
    const last = campaignFinaleOf(MISSIONS, words.lastAct());
    return actsOf().map(({ act, missions }) => ({
      act, name: words.actName(act), faction: missions[0] === undefined ? null : playerFaction(missions[0]), closed: finaleOf(missions) !== null || last?.act === act,
      stages: stagesOf(missions).map((stage) => stage.map((doc) => {
        // a mission that lets you pick your side: its shared brief, else its first side's; its band is the side its best win was won with
        const brief = words.brief(doc) ?? words.brief(doc, doc.sides?.[0]);
        const s = states.get(doc.id) ?? { state: 'open' as const, lock: null };
        const won = store.missions[doc.id]?.side;
        return {
          doc, name: brief?.title ?? doc.id, teaser: teaser(brief?.text ?? ''), mapTitle: titles.get(doc.map.core) ?? doc.map.core,
          faction: picksSide(doc) ? (won === undefined ? null : missionFaction(won)) : playerFaction(doc), sides: sidesOf(doc),
          progress: store.missions[doc.id] ?? null, state: s.state, lock: s.lock,
        };
      })),
    }));
  }

  /** The board's close once the campaign's last mission is won (`campaign.complete`, with the side and the result that won it); null before. */
  private campaignClose(words: CampaignWords): CampaignComplete | null {
    const last = campaignFinaleOf(MISSIONS, words.lastAct());
    const won = last === null ? undefined : loadCampaign().missions[last.id];
    if (won === undefined) return null;
    const close = words.campaignComplete() ?? { kicker: 'Campaign complete', title: 'Campaign complete', text: '' };
    const as = won.side === undefined ? '' : ` as ${sideName(won.side)}`;
    return { ...close, faction: won.side === undefined ? null : missionFaction(won.side), result: `Won${as} on ${MISSION_DIFFICULTY_LABEL[won.difficulty]} in ${missionClock(won.bestTime)}` };
  }

  /** The campaign screen (the main menu's Campaign, a briefing's Back, a result card's Campaign); `focus` is the mission whose card takes the focus. */
  async openCampaign(focus?: string): Promise<void> {
    if (this.state === 'starting') return;
    const [words, titles] = await Promise.all([this.loadMissionWords(), this.coreTitles()]);
    this.menu.hide();
    this.briefing.hide();
    this.campaign.show(this.campaignActs(words, titles), focus, this.campaignClose(words));
  }

  /**
   * A mission's briefing, on the difficulty a link names, else the one last started, else the mission's own (Easy). A mission that lets you pick your general opens on the link's
   * (`&general=`), when it is one of the choices, else on the one last played on this mission, else Standard. A mission that lets you pick your side (`sides`) opens on the link's
   * (`&side=`), else the side last played on it, else the side its best win was won with, else its first; picking another side redraws the briefing as that side's. An unknown
   * mission opens the campaign screen instead.
   */
  async openBriefing(id: string, difficulty: MissionDifficulty | null = null, general: string | null = null, side: string | null = null): Promise<void> {
    const doc = missionOf(id);
    if (doc === undefined) { this.lastError = `no campaign mission "${id}"`; await this.openCampaign(); return; }
    const [words, titles] = await Promise.all([this.loadMissionWords(), this.coreTitles()]);
    const store = loadCampaign();
    // the last game of this mission (a Restart's, or the one just left for the campaign) gives the side and general it was played with
    const run = this.last?.run;
    const again = run?.kind === 'mission' && run.id === id ? run : null;
    const won = store.missions[doc.id]?.side ?? null;
    const opens = briefingSide(doc, side, again?.side, won);
    const { rows, more } = briefingObjectives(doc.objectives);
    const view = (s: string | null): SideView => {
      const played = sideDoc(doc, s);
      const brief = words.brief(played, s);
      return {
        name: brief?.title ?? doc.id, faction: playerFaction(played), sides: `You play ${sidesOf(played)}`, briefer: words.briefer(played), brief: brief?.runs ?? [],
        difficultyLine: (d) => difficultyLine(played, d), generals: this.generalChoicesOf(played),
      };
    };
    const here = view(opens);
    const generals = here.generals ?? [];
    this.menu.hide();
    this.offer.hide();
    this.campaign.hide();
    this.briefing.show({
      doc, ...here, actName: words.actName(doc.act), mapTitle: titles.get(doc.map.core) ?? doc.map.core, more, progress: store.missions[doc.id] ?? null,
      objectives: rows.map((r) => { const w = words.objective(doc, r.id); return { id: r.id, kind: r.kind, title: w.title, hint: w.runs }; }),
      difficulty: briefingDifficulty(doc, difficulty, store.last),
      generals, general: briefingGeneral(generals, general ?? (again !== null && (again.side ?? null) === opens ? again.general ?? null : null)), bare: isBare(sideDoc(doc, opens)),
      ...(opens === null ? {} : { side: { choices: sideChoices(doc, (k) => identityOf(this.strings, k)), value: opens, won, of: view } }),
    });
  }

  /** The briefing's General choices for a mission that lets you pick one (Standard, then the person's faction's generals with their lines); empty for every other mission. */
  private generalChoicesOf(doc: MissionDoc): GeneralChoice[] {
    if (!picksGeneral(doc)) return [];
    const human = doc.players.find((p) => p.kind === 'human');
    const side = human === undefined ? null : factionLookOf(human.faction);
    if (side === null || side === 'random') return [];
    const info = sideInfo(side);
    return generalChoices(doc, { id: info.faction, label: info.label }, activeContentSet().generals, (k) => this.strings.get(k));
  }

  /**
   * A mission: its fixed setup straight to the load screen (no setup screen, never written as the last setup), then its panel once the game is up. `general` is the briefing's
   * pick for a mission that lets you pick one (else ignored), and `side` its side for a mission that lets you pick that (else ignored; the first side when it is not one of them);
   * the setup and the `MissionStart` both compile with them, so they agree.
   */
  async startMission(id: string, difficulty: MissionDifficulty, general: string | null = null, side: string | null = null): Promise<void> {
    const doc = missionOf(id);
    if (this.state === 'starting' || doc === undefined) return;
    this.offer.hide();
    await this.loadMissionWords();
    saveCampaign(withLast(loadCampaign(), difficulty));
    // the map's starts (a closed slot for each the mission leaves empty); a map whose details cannot be read takes the mission's own slots
    const starts = await Promise.resolve().then(() => this.deps.maps.coreMeta(doc.map.core)).then((m) => m.players, () => 0);
    const mine = briefingSide(doc, side);
    const pick = picksGeneral(sideDoc(doc, mine)) ? general ?? GENERAL_STANDARD : null;
    this.nextRun = { kind: 'mission', id, difficulty, ...(pick === null ? {} : { general: pick }), ...(mine === null ? {} : { side: mine }) };
    // the mission's slots are pinned, so they skip the skirmish setup's own rules (which want an opponent slot; a mission may have only you)
    const setup = missionSetup(compileMission(doc, difficulty, pick ?? undefined, mine ?? undefined), starts);
    try { await this.launch(setup, null, missionSlots(setup, activeContentSet().modes, activeContentSet().generals)); } finally { this.nextRun = null; }
  }

  /** The `MissionStart` a mission game is started with: the committed mission compiled for the difficulty (and the general and the side picked, for a mission that lets you pick them). */
  private missionStartOf(id: string, difficulty: MissionDifficulty, general?: string, side?: string): MissionStart | null {
    const doc = missionOf(id);
    if (doc === undefined) return null;
    const mine = briefingSide(doc, side);
    const pick = picksGeneral(sideDoc(doc, mine)) ? general ?? GENERAL_STANDARD : undefined;
    return { id, difficulty, mission: compileMission(doc, difficulty, pick, mine ?? undefined), ...(pick === undefined ? {} : { general: pick }), ...(mine === null ? {} : { side: mine }) };
  }

  /**
   * A mission's run beside its game: its panel in the coach's place, its marker, a win saved, the camera pans its `camera` actions ask for, and "Act n complete" when it closes its
   * act, "Campaign complete" when it is the campaign's last. A mission played as a side runs as that side's (its lines, its brief and debrief cards, its allies), and its win is
   * saved with the side. A loaded game takes the states it was saved with as they are.
   */
  private mountMission(start: MissionStart, fresh: boolean): void {
    const doc = missionOf(start.id);
    const words = this.missionWords;
    if (doc === undefined || words === null) return;
    const html = document.documentElement;
    const act = actsOf().find((a) => a.act === doc.act);
    const finale = act !== undefined && finaleOf(act.missions)?.id === doc.id ? { act: doc.act, name: words.actName(doc.act) } : null;
    const last = campaignFinaleOf(MISSIONS, words.lastAct())?.id === doc.id;
    const side = briefingSide(doc, start.side);
    this.mission = new MissionRun({
      view: this.missionPanel, doc: sideDoc(doc, side), difficulty: start.difficulty, words, fresh, finale, side,
      campaignComplete: last ? words.campaignComplete() ?? { kicker: 'Campaign complete', title: 'Campaign complete', text: '' } : null,
      mark: (v) => { if (v === null) delete html.dataset['mission']; else html.dataset['mission'] = v; },
      save: (seconds) => saveCampaign(withWin(loadCampaign(), doc.id, start.difficulty, seconds, Date.now(), side ?? undefined)),
      camera: (x, y) => this.app.centerCamera?.(x, y),
      areas: (a) => this.app.setMissionAreas?.(a),
      names: (n) => this.app.setMissionNames?.(n),
    });
  }

  /**
   * A mission's end: the run's result card (the win saved) is the only result shown, so the skirmish score screen stays shut. The game stays on behind the card, as it does
   * under Keep watching.
   */
  private missionEnded(outcome: Outcome, tick: number, cause?: VictoryCause): void {
    this.mission?.finish(outcome, tick, cause);
    this.tips.hide();
    this.paintShell(outcome); // the match's victory or defeat sting
    this.escape.screen = 'closed';
    this.escape.render();
    this.manual.dismiss();
  }

  /** The result card's Campaign: out of the game to the campaign screen, on this mission's card. */
  private leaveForCampaign(): void {
    const id = this.mission?.id;
    this.exitToMenu();
    void this.openCampaign(id);
  }

  /** A challenge's run beside its game: its panel in the coach's place, its marker, and the medal saved when it is earned. `map` is the game's compiled map. */
  private mountChallenge(id: ChallengeId, map: GeneratedMapResult): void {
    const def = challengeOf(id);
    if (def === undefined) return;
    const html = document.documentElement;
    // a hold needs every objective the map has: the objective structures of the compiled map's object list (`object` is the template id there)
    const objectivesTotal = map.map.objects.filter((o) => this.challengeTemplates.objective.has(o.object)).length;
    this.challenge = new ChallengeRun(def, {
      view: this.challengePanel, snapshot: () => this.app.client.store, templates: this.challengeTemplates, objectivesTotal,
      mark: (v) => { if (v === null) delete html.dataset['challenge']; else html.dataset['challenge'] = v; },
      best: () => loadChallenges().best[id] ?? null,
      modded: () => this.app.modded === true,
      save: (v, tick) => this.saveMedal(def, v, tick),
    });
    this.challenge.frame({ outcome: null, tick: 0 });
  }

  /** Merges a medal into the stored best (mergeBest: a worse run never overwrites a better one) and returns the best now. */
  private saveMedal(def: ChallengeDef, v: ChallengeVerdict, tick: number): ChallengeBest | null {
    if (v.earned === null) return null;
    const store = loadChallenges();
    const merged = mergeBest(def, store.best[def.id], { medal: v.earned, metric: v.metric, tick, at: Date.now() });
    saveChallenges({ ...store, best: { ...store.best, [def.id]: merged } });
    return merged;
  }

  /** A challenge's words (its help card) as the list and the panel show them; none until the help book is read. */
  private challengeWordsOf(def: ChallengeDef): ChallengeWords { return cardWordsOf(this.challengeBook?.card(def.card)?.text ?? ''); }

  /** Play again, Restart: the last game's setup again, with the run it had (its guide or its challenge). */
  private relaunch(l: NonNullable<Shell2050['last']>): void {
    this.nextRun = l.run ?? null;
    void this.launch(l.setup, l.map, l.slots);
  }

  /** Restart in a game: the last game again (the Escape menu's and a challenge's result card). */
  private restartLast(): void { const l = this.last; if (l !== null) this.relaunch(l); }

  /** The result card's Challenges: out of the game to the list. */
  private leaveForChallenges(): void { this.exitToMenu(); void this.openChallenges(); }

  /** The challenges list: each challenge with its fixed setup, its brief and its best medal (from the main menu, or the result card). */
  async openChallenges(): Promise<void> {
    if (this.state === 'starting') return;
    const cards = await coreCards(this.deps.maps).catch(() => []);
    const names = new Map(cards.flatMap((c) => (c.pick.source === 'core' ? [[c.pick.slug, c.title] as const] : [])));
    this.challengeBook = await this.manualBook();
    this.menu.hide();
    // the map's title is the card's own line, so the setup line leaves it out ("Argent with 1 AI · $15,000")
    this.challenges.show(loadChallenges().best, {
      mapTitle: (slug) => names.get(slug) ?? slug,
      setupLine: (def) => describeSetup(challengeSetup(def), (k) => FACTION_LABEL[k as FactionKey], () => '').replace(' ·  · ', ' · '),
      words: (def) => this.challengeWordsOf(def),
    }, !loadFirstGame().done);
  }

  private mountGuide(map: GeneratedMapResult, slots: readonly SkirmishSlotSetup[]): void {
    const foe = slots.find((s, i) => i > 0 && s.kind === 'ai');
    const at = typeof foe?.start === 'number' ? map.map.startPositions[foe.start - 1] : undefined;
    const html = document.documentElement;
    this.guide = new FirstGameGuide({
      view: this.coach, bar: this.app.controlBar, marks: (r) => this.app.setCoachMarks?.(r), cash: (on) => this.view?.setCoachCash(on),
      mark: (v) => { if (v === null) delete html.dataset['firstGame']; else html.dataset['firstGame'] = v; },
      snapshot: () => this.app.client.store, enemyStart: at === undefined ? null : { x: at[0], y: at[1] }, supplyTemplates: this.supplyIds(), victoryTemplates: this.victoryTemplates,
    });
    this.guide.frame({ selected: new Set(), outcome: null });
  }

  /** The save screen's view of the save service. */
  private savesPort(): SavesPort {
    const saves = (): ShellHost['saves'] => this.app.saves;
    const readOnly = (what: string): never => { const advice = `A test save is read-only: ${what} a copy of it instead (load it, then save).`; throw new SaveRefusedError(advice, 'other', advice); };
    return {
      // the player's saves, then the test saves the build carries (docs/qa/test-saves.md)
      list: async () => [...(await saves().list()), ...(await listedTestSaves())],
      thumbnail: (id) => (isTestSave(id) ? testSaveThumbnail(id, () => readTestSave(id), this.deps.maps, this.supplyIds()) : saves().thumbnailOf(id)),
      canSave: () => this.state === 'game' && saves().canSave(),
      suggestTitle: () => defaultTitle(this.gameTitle || 'Skirmish', this.app.uiHost.bridge.state().tick),
      save: async (title, over) => { await saves().save(title, over); },
      load: async (id) => {
        this.escape.screen = 'closed';
        this.escape.render();
        this.menu.hide();
        let ok = false;
        if (isTestSave(id)) {
          try { ok = await this.loadTestSave(await readTestSave(id), id); } catch (e) { this.app.hud.say(saveProblem('This test save cannot be read', e), 8000); }
        } else ok = await saves().load(id);
        if (ok) return;
        // the Escape menu paused the match to open this screen: a load that failed without touching it goes back to play, the message on screen
        if (this.state === 'game') this.app.uiHost.bridge.actions.hud.pause(false);
        else this.toMenu();
      },
      rename: async (id, title) => { if (isTestSave(id)) readOnly('rename'); await saves().rename(id, title); },
      remove: (id) => (isTestSave(id) ? Promise.resolve().then(() => readOnly('delete')) : saves().remove(id)),
      exportFile: (id, title) => (isTestSave(id) ? Promise.resolve().then(() => readOnly('export')) : saves().exportFile(id, title)),
      exportAll: () => saves().exportAll(),
      importFile: (file) => saves().importFile(file),
    };
  }

  /**
   * A test save (docs/qa/test-saves.md) loads like any save; when this browser refuses it (it was made on another machine, and a replay only reaches the same world where the maths
   * of the browser's JavaScript engine is the one that made it, or the rules moved since), the opening it records is played again here from its own setup, seed and stage, which is the
   * game it stands for: the same map, sides and minute, the opening played by this engine.
   */
  private async loadTestSave(save: SaveV1, id: string): Promise<boolean> {
    if (await this.app.saves.loadSave(save, id)) return true;
    if (this.app.saves.lastRefusalReason === 'map-identity') return false;
    const st = save.start as unknown as { setup: Setup2050; slots: SkirmishSlotSetup[]; prelude?: Opening };
    if (st.prelude === undefined) return false;
    // If replay failed after resolving this save's map, keep that map when playing the opening again.
    const map = this.last?.setup === st.setup ? this.last.map : null;
    await this.launch(st.setup, map, st.slots, undefined, st.prelude);
    if (this.state === 'game') this.app.hud.say(`This browser could not load the test save as it was made, so its opening was played again here: the same map, sides and ${clockOf(st.prelude.ticks)} stage.`, 14000);
    return this.state === 'game';
  }

  /** A save's game started again: the setup, the slots it was played with and its map (made again from its pick, and checked against the save's `logicHash`). */
  private async loadGame(save: SaveV1): Promise<void> {
    const st = save.start as unknown as { setup: Setup2050; slots: SkirmishSlotSetup[]; map: { logicHash: string | null }; prelude?: Opening };
    await this.launch(st.setup, null, st.slots, { logicHash: st.map.logicHash, start: save.start, ...(st.prelude === undefined ? {} : { prelude: st.prelude }) });
  }

  /** Opening can be cancelled while the map worker is still busy. */
  private replayStart: SaveStart | null = null;

  /** Keep the original slots and embedded map, but never make the recording the last playable setup. */
  private async launchReplay(start: SaveStart): Promise<void> {
    const { setup, slots } = start as SaveStart & { setup: Setup2050; slots: SkirmishSlotSetup[] };
    await this.launch(setup, null, slots, { logicHash: start.map.logicHash, start, replay: start });
  }

  /** How many objectives a compiled map holds (Domination needs one at least); 0 when the palette is not to hand. */
  private objectivesOf(map: GeneratedMapResult['map']): number {
    try { return objectiveCountOf(map, this.deps.maps.paletteOf(PALETTE_2050)); } catch { return 0; }
  }

  private supplyIds(): ReadonlySet<string> {
    const p = this.deps.maps.paletteOf(PALETTE_2050);
    return new Set([p.supply.main, p.supply.expansion]);
  }

  private newSource(label: string): NativeSource {
    const set = this.app.content;
    return new NativeSource(label, set.layout, this.deps.skinPack(), this.rulesSource ?? nativeRulesSource(set.label, set.layout, this.deps.rulesPack));
  }

  /** The backdrop's map load into the scene, while it runs: a game waits for it, so two map loads never overlap (the generation before it is not waited for). */
  private backdropLoading: Promise<{ width: number; height: number }> | null = null;

  /**
   * The backdrop: generated once, drawn again each time the main menu comes back after a game. Its trees and rocks are 77 MB of the release (2026.12.22-1), so a player who did not ask for
   * everything sees those that a match has already brought, and the bare highland before that: opening the menu is not a reason to download.
   */
  private async showBackdrop(): Promise<void> {
    try {
      const fetching = loadDownloadChoice() === 'all';
      if (this.backdropMap === null || (this.backdropMap.bare && fetching)) {
        const form = BACKDROP_FORM();
        const settings = settingsOf(form);
        const result = await this.deps.maps.generate(settings, PALETTE_2050, generatedMapId(settings));
        const source = this.newSource('2050 backdrop');
        // the backdrop's own copy of the map: its dusk look, and only the props the release has art for (backdrop.ts)
        const props = this.app.altSkins?.props ?? null;
        const art = new Set<string>();
        let bare = false;
        for (const t of new Set(result.map.objects.map((o) => o.object))) {
          if (props?.files(t) == null) continue;
          if (fetching || (await props.stored?.(t)) !== false) art.add(t); else bare = true;
        }
        const shown = backdropResult(result, (template) => art.has(template));
        this.backdropMap = { source, id: source.add(shown), size: null, caption: `Generated map · seed ${form.seed} · ${form.players} players · Temperate, at dusk`, bare };
      }
      const b = this.backdropMap;
      if (this.state !== 'menu' && this.state !== 'setup') return;
      installGenericLook(b.source);
      const load = this.app.showBackdrop(b.source, b.id);
      this.backdropLoading = load;
      try { b.size = await load; } finally { if (this.backdropLoading === load) this.backdropLoading = null; }
      if (this.state !== 'menu' && this.state !== 'setup') return;
      this.backdrop.fly(b.size);
      this.menu.setCaption(b.caption);
      document.documentElement.dataset.backdrop = 'ready';
    } catch (e) {
      this.lastError = `backdrop: ${e instanceof Error ? e.message : String(e)}`;
      document.documentElement.dataset.backdrop = 'failed';
    }
  }

  // ── screens

  /** Which shell screen covers the page (none in a game): `data-shell` on the root element scales the editor's controls for the shell and hides the game's bar. */
  private paintShell(outcome?: Outcome): void {
    const html = document.documentElement;
    if (this.state === 'game') delete html.dataset.shell; else html.dataset.shell = this.state;
    if (this.state !== 'menu') this.notice.hidden = true;
    paceCore(this.state);
    this.app.audio?.setScreen(this.state === 'replay' ? 'game' : this.state, outcome);
  }

  /** A failed load's words, shown here when no game is on screen (the HUD's line would lie under the menu or the load screen); false leaves them to the HUD. */
  private takeLoadFailure(line: string): boolean {
    if (this.state === 'game') return false;
    this.showNotice(line);
    return true;
  }

  private showNotice(line: string, reload = false): void {
    this.notice.textContent = line;
    if (reload) this.notice.append(h('button', { type: 'button', class: 'sh-notice__reload', title: 'Load the page again.', onclick: () => location.reload() }, 'Reload'));
    this.notice.hidden = false;
    if (this.noticeTimer !== null) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => { this.notice.hidden = true; }, reload ? 60_000 : 15_000);
  }

  toMenu(): void {
    const fromGame = this.state === 'game' || this.state === 'score' || this.state === 'loading' || this.state === 'replay';
    this.replayStart = null;
    this.state = 'menu';
    this.endGuide();
    this.tips.hide();
    this.paintShell();
    bootGate.shellVisible(); // the menu is on display: the boot splash goes and the shell music may start
    this.setup?.hide();
    this.load.hide();
    this.score.hide();
    this.escape.screen = 'closed';
    this.escape.render();
    this.manual.dismiss();
    this.view?.setFaction(null);
    this.view?.setMode(null);
    this.paintLastSetup();
    this.paintManualKey();
    this.menu.show();
    if (fromGame && this.backdropMap !== null) void this.showBackdrop();
    if (fromGame) void this.countFiles(); // the match brought some
  }

  // The shell itself is a lazy 2050 chunk. Build the panel and read the archive only on demand.
  private async openProfile(): Promise<void> {
    const { replays } = this;
    if (!this.app.replays || !replays) return;
    if (!this.profile) {
      this.profile = new ProfileScreen(this.app.replays, {
        general: (key) => loadGeneralLine({ general: key }, this.app.content.generals, (k) => this.strings.get(`general.${k}.name`)),
        watch: (entry, back) => replays.openRecording(entry, back),
        back: () => this.menu.show('profile'),
      });
      this.root.append(this.profile.el);
    }
    this.menu.hide();
    await this.profile.open();
  }

  toSetup(playMap?: string, starts = 2): void {
    if (this.state === 'starting') return; // `mount` has not set the sides yet: a setup made now holds no side, and `mount`'s menu would then replace it
    this.state = 'setup';
    this.offer.hide();
    this.paintShell();
    this.menu.hide();
    if (this.setup === null) {
      const last = this.remembered();
      const remembered = playMap === undefined ? last : setupForSavedMap(last, playMap, starts);
      this.setup = new SetupScreen(this.deps.maps, { keys: [...SIDE_KEYS], label: (k) => sideLabel(k), identity: (k) => { const f = factionLookOf(k); return f === null || f === 'random' ? '' : identityOf(this.strings, f); }, modes: activeContentSet().modes, generals: activeContentSet().generals, text: (k) => this.strings.get(k), note: (k) => modeNote(k), gifts: (k) => { const f = factionLookOf(k); return f === null || f === 'random' ? [] : this.gifts.get(f) ?? []; } }, {
        back: () => this.toMenu(),
        start: (s, map) => void this.start(s, map),
        openEditor: () => this.openEditor(),
        remember: (s) => { this.write(MEMORY_KEY, encodeSetup(s)); saveQueueLimit(s.model.queueLimit ?? null); },
        armies: (sides, mapTemplates) => coreFeed.want(sides.map((k) => sideInfo(k as Side).faction), mapTemplates),
      }, remembered);
      this.root.append(this.setup.el);
    }
    this.setup.show();
  }

  private openEditor(): void {
    const url = new URLSearchParams(gameUrl(this.deps.search, '2050').slice(1));
    url.set('editor', 'new');
    url.set('edscreen', 'library');
    this.deps.navigate(`?${url.toString()}`);
  }

  // ── a game

  /** Start: the map (already compiled by the setup, or now), then the game. */
  async start(setup: Setup2050, map: GeneratedMapResult | null): Promise<void> {
    if (this.state === 'starting') return;
    const slots = slotsForGame(setup, Math.random, activeContentSet().modes, activeContentSet().generals);
    await this.launch(setup, map, slots);
  }

  /** `load` (a saved game, docs/plans/save-load.md): the map must have the save's `logicHash`, and a failure is thrown to the save service instead of shown here. */
  async launch(setup: Setup2050, map: GeneratedMapResult | null, slots: SkirmishSlotSetup[], load?: { logicHash: string | null; prelude?: Opening; start?: Record<string, unknown>; replay?: SaveStart }, again?: Opening): Promise<void> {
    const replay = load?.replay;
    coreFeed.want(slots.map((sl) => sl.faction));
    // a new game takes the run `startGuided` or `startChallenge` asked for (or Play again, Restart carried over); a load, a replay and a re-played opening never get one
    const next: RunKind | null = (load === undefined && again === undefined ? this.nextRun : null) ?? null;
    this.nextRun = null;
    // a campaign mission: a new one compiled from its file for the difficulty chosen; a load, a replay and a re-played opening carry the one they were started with (`start.mission`)
    const missionStart: MissionStart | null = next?.kind === 'mission' ? this.missionStartOf(next.id, next.difficulty, next.general, next.side) : asMissionStart(load?.start?.['mission']);
    this.endGuide();
    this.tips.hide(); // a card left up by the game before (Restart mission, a load) is about that game, not this one
    this.offer.hide();
    this.replayStart = replay ?? null;
    this.state = replay ? 'replay' : 'loading';
    this.paintShell();
    this.lastError = null;
    this.setup?.hide();
    this.menu.hide();
    this.escape.screen = 'closed';
    this.escape.render();
    this.manual.dismiss();
    const p = setup.map;
    // Open the loading screen immediately, even when the named map still needs compiling.
    const loadingTitle = p.source === 'generate' ? `Seed ${p.form.seed}` : map?.map.label ?? 'Map';
    // "Start in progress": a new game plays the opening of its stage (a load carries the opening it was saved with)
    const stage = stageOf(setup.stage ?? null);
    const opening: Opening | null = load !== undefined ? load.prelude ?? null : again !== undefined ? again : stage === null ? null : { ticks: ticksOfMinutes(stage), difficulty: preludeDifficulty(slots), seed: 1 + Math.floor(Math.random() * 0x7ffffffe), ...(setup.quiet === true ? { quiet: true } : {}) };
    // the win condition, when not the default: on the map the setup made when it is to hand, else as the setup says
    const winMode = map === null ? victoryChoiceOf(setup) : victoryModeOf(setup, this.objectivesOf(map.map));
    const win = winMode === 'annihilation' ? null : VICTORY_CHOICES.find((c) => c.value === winMode)?.label ?? null;
    const facts = [p.source === 'generate' ? 'Generated map' : null, `${slots.length} ${slots.length === 1 ? 'player' : 'players'}`, p.source === 'generate' ? `${SIZE_NAMES[p.form.size]} map` : null, `$${setup.model.cash.toLocaleString('en-US')} each`, win, opening === null || load !== undefined ? null : `Starts at ${clockOf(opening.ticks)}`];
    const loading = replay ? null : this.load;
    // a campaign game, new or loaded, says which mission it is, under the mission's own name from the first frame of the load to the last
    const mission = missionStart === null ? undefined : missionOf(missionStart.id);
    const words = mission === undefined || loading === null ? null : await this.loadMissionWords().catch(() => null);
    const missionName = mission === undefined ? undefined : words?.brief(mission, missionStart?.side)?.title;
    loading?.show(missionName ?? loadingTitle, facts.filter((x) => x !== null).join(' · '), publicSlots(slots), randomTip(), mission === undefined ? undefined : missionKind(mission.number), missionStart === null ? [] : scriptedOpponents(missionStart.mission.players, slots));
    try {
      loading?.reach('map');
      const result = await launchMap(this.deps.maps, p, settingsOf, map, load);
      if (replay && this.replayStart !== replay) return;
      if (load !== undefined && load.logicHash !== null && result.logicHash !== load.logicHash) {
        if (replay) throw new Error('The map has changed since this match was played. This replay cannot be opened.');
        throw new SaveRefusedError(`the map of this save is not the same map any more (logicHash ${result.logicHash.slice(0, 12)}, the save has ${load.logicHash.slice(0, 12)})`, 'map-identity');
      }
      const title = p.source === 'generate' ? loadingTitle : result.map.label ?? loadingTitle;
      // ways to win: the setup's choice, on the map as made (a remembered Domination on a map with no objectives plays as Annihilation); a save, a replay, Play again and Start at
      // all come here with their Setup2050, so each starts the mode it was played with
      const victoryMode = victoryModeOf(setup, this.objectivesOf(result.map));
      loading?.setMap(result, publicSlots(slots), missionName ?? title);
      if (!replay) this.view?.setMap(title);
      loading?.reach('map', 1);
      const source = this.newSource(this.app.content.label);
      const id = source.add(result);
      this.backdrop.stop();
      if (this.backdropLoading !== null) await this.backdropLoading.catch(() => null);
      if (replay && this.replayStart !== replay) return;
      installGenericLook(source);
      if (replay) this.app.pendingStart = replay;
      else {
        this.last = { setup, map: result, slots, ...(next === null ? {} : { run: next }), ...(next?.kind === 'guided' ? { guided: true as const } : {}) };
        const kept = await keptMapSource(result, load);
        const replayMatchId = load?.start?.['replayMatchId'];
        this.app.pendingStart = {
          kind: '2050.skirmish', map: { id: result.id, label: title, logicHash: result.logicHash }, setup, slots,
          ...(kept === null ? {} : { mapSource: kept }), ...(opening === null ? {} : { prelude: opening }),
          ...(typeof replayMatchId === 'string' ? { replayMatchId } : {}),
          // the guided first game says so in the save and replay lists; a game loaded from one is still that match
          ...(next?.kind === 'guided' || load?.start?.['guided'] === true ? { guided: true } : {}),
          // a mission game carries its mission (docs/formats/save.md `start.mission`): a load plays the same one, and the panel mounts again
          ...(missionStart === null ? {} : { mission: missionStart }),
        };
      }
      // the panel reads the mission's words as the first lines arrive, so they are in before the game starts
      if (missionStart !== null && !replay) await this.loadMissionWords();
      const rulesSetup: RulesSkirmishSetup = {
        ...(replay ? { replay: true } : {}),
        slots, startingCash: setup.model.cash, ...(setup.model.queueLimit === undefined ? {} : { queueLimit: setup.model.queueLimit }), ...(setup.model.noRush === undefined ? {} : { noRush: setup.model.noRush }),
        superweaponRestriction: superweaponRestrictionOf(setup),
        ...(noSuperweaponsOf(setup) ? { noSuperweapons: true } : {}),
        ...(victoryMode === 'annihilation' ? {} : { victoryMode }),
        ...(opening === null ? {} : { prelude: opening }),
        ...(missionStart === null ? {} : { mission: missionStart }),
        progress: (t) => loading?.message(t),
      };
      // a load's early events are its past, so only a new game keeps them
      this.missionEarly = missionStart !== null && load === undefined ? [] : null;
      await this.app.beginRulesSkirmishOn(source, id, new URLSearchParams(), rulesSetup);
      if (replay) return;
      this.dressBar(slots);
      this.load.reach('done');
      this.state = 'game';
      this.paintShell();
      this.gameTitle = title;
      if (next?.kind === 'guided') this.mountGuide(result, slots);
      else if (next?.kind === 'challenge') this.mountChallenge(next.id, result);
      else if (missionStart !== null) this.mountMission(missionStart, load === undefined);
      const early = this.missionEarly ?? [];
      this.missionEarly = null;
      for (const e of early) this.mission?.event(e);
      setTimeout(() => this.tips.trigger('start'), 600); // after the load screen has cleared
      setTimeout(() => { if (this.state === 'game') this.load.hide(); }, 180);
    } catch (e) {
      if (replay && this.replayStart !== replay) return;
      this.lastError = e instanceof Error ? e.message : String(e);
      if (replay) throw e; // the replay port owns teardown; the list explains the refusal
      // a page older than the server's build cannot start anything: the load screen stays and says to reload
      if (load === undefined && await this.load.showIfUpdated()) { this.app.endArtRetries?.(); return; }
      this.load.hide();
      // a start that failed has no match for the art begun for it: stop its retries (App.setupFailed and leaveGame do the same for their paths)
      this.app.endArtRetries?.();
      // a load's failure is the save service's to say; the main menu comes back
      if (load !== undefined) { this.toMenu(); throw e; }
      if (next !== null) this.toMenu(); else this.toSetup();
      console.error(`the game could not start: ${this.lastError}`);
      // the shell's own line: the HUD's notice is under the menu and setup screens, so the failure would look like nothing at all
      this.showNotice('The game could not start. Check the connection and try again, or pick another map. If it is refused again, reload the page; Options keeps a log to send with a report.', true);
    }
  }

  /** The bar wears the 2050 art and words, and the accent of the person's faction. */
  private dressBar(slots: readonly SkirmishSlotSetup[]): void {
    const bar = this.app.controlBar;
    if (this.book !== null) {
      bar.setArt(this.book, this.images, (ref) => nameOf(this.strings, this.labels, ref));
      // the same book for the power shortcut bar, the promotion button and the toasts, which the App draws itself
      this.app.setThemedArt?.(this.book, this.images, this.doctrines);
    }
    bar.showNames = true;
    // K2 (decision D3a): the buttons of every command set get automatic hotkeys, which the keymap's own keys never take
    bar.cardKeys = this.app.boundKeys ? { reserved: () => this.app.boundKeys?.() ?? new Set<string>() } : null;
    bar.subtitleOf = (template) => factsOf(this.strings, template).role;
    bar.tipFacts = (cell) => {
      const t = this.commandTarget.get(cell.command);
      if (t === undefined) return null;
      const f = factsOf(this.strings, t);
      return f.role === null && f.strong === null && f.weak === null ? null : f;
    };
    // the radar is drawn at about its 4K size, so it stays sharp at every screen size the bar scales to
    bar.radarCanvasEl.width = 384;
    bar.radarCanvasEl.height = 384;
    this.view?.setFaction(factionLookOf(slots[0]?.faction ?? null));
    // the person's own mode, and only theirs: the other players' modes are not shown anywhere in a game (modeView.ts)
    this.view?.setMode(ownModeLabel(slots, activeContentSet().modes));
    // a faction with generals names the person's general there instead (never another player's: the load screen is where those are shown)
    const mine = factionLookOf(slots[0]?.faction ?? null);
    const general = slots[0]?.general;
    this.view?.setGeneral(ownGeneralLabel(slots, activeContentSet().generals, mine === null ? '' : FACTION_LABEL[mine], (k) => this.strings.get(`general.${k}.name`)), general === undefined || general === 'standard' ? '' : this.strings.get(`general.${general}.tagline`) ?? '');
  }

  private showScore(outcome: Outcome, tick: number, rows: readonly EndRow[], cause?: VictoryCause): void {
    if (this.mission !== null) { this.missionEnded(outcome, tick, cause); return; }
    this.state = 'score';
    this.tips.hide();
    this.paintShell(outcome); // the match's victory or defeat sting, then the score music
    this.escape.screen = 'closed';
    this.escape.render();
    this.manual.dismiss();
    // Save replay: hidden until the recording is known to exist (it is written when the match ends, just before these scores)
    this.score.offerReplay('none');
    const asked = ++this.scoreShown;
    void this.app.replays?.currentMatchState?.().then((s) => { if (asked === this.scoreShown) this.score.offerReplay(s); }, () => undefined);
    this.score.show(outcome, tick, rows, this.last === null ? null : publicSlots(this.last.slots), cause, this.guidedScoreLine(outcome, cause) ?? this.challengeScoreLine(outcome));
    // A defeat can become a final result while the player is browsing earlier matches.
    if (this.replays && !this.replays.list.hidden) {
      this.score.hide();
      if (this.replays.browsing) void this.replays.open(true);
    }
  }

  /**
   * The guided first game's end: the line under the result, the marker (`data-first-game` stays `done` or `lost` while the score screen is up) and, on a win, the setting that keeps it done.
   * A guided game whose guidance the player ended is a plain skirmish: no line, nothing recorded.
   */
  private guidedScoreLine(outcome: Outcome, cause?: VictoryCause): string | null {
    const g = this.guide;
    if (g === null) return null;
    g.finish(outcome);
    this.guide = null;
    if (g.result === 'done') { saveFirstGame({ ...loadFirstGame(), done: true }); return 'First game complete. Skirmish is next: pick your own map, faction and opponents.'; }
    if (g.result !== 'lost') return null;
    return cause === 'surrender' ? 'You left the guided game early. Play again to restart it from the first step.' : 'Your base fell. Play again to restart the guided game.';
  }

  /** A challenge's end: the judge's last word, the medal kept, and the line under the result (its medal chip). Null when no challenge ran. */
  private challengeScoreLine(outcome: Outcome): Node | null {
    const c = this.challenge;
    if (c === null) return null;
    c.finish(outcome);
    this.challenge = null;
    return challengeScoreNote(c.def, c.result, c.best);
  }

  /** Out of a game to the main menu: the App ends it (`exitToMenu`) and shows its main menu, which is this shell's (the start screen's theme hook). */
  exitToMenu(): void {
    this.score.hide();
    const session = this.app.uiHost.bridge.session;
    if (session !== undefined) session.exitToMenu(); else this.toMenu();
  }

  // ── the Escape menu

  /** Escape in a game; true when the shell took the key. */
  escapeKey(armed: boolean): boolean {
    if (this.manual.isOpen) { this.manual.close(); return true; }
    if (this.options.isOpen) { this.options.close(); return true; }
    if (this.saves.isOpen) { this.saves.close(); return true; }
    if (this.state !== 'game') return true;
    const step = onEscapeKey(this.escape.screen, armed);
    if (step.effect === 'pass') return false;
    this.escape.step(step);
    return true;
  }

  private onEscapeStep(s: EscapeStep): void {
    const hud = this.app.uiHost.bridge.actions.hud;
    if (s.effect === 'pause') { hud.pause(true); this.escape.setInfo(this.gameTitle, gameClock(this.app.uiHost.bridge.state().tick)); this.paintManualKey(); }
    if (s.effect === 'resume') hud.pause(false);
    if (s.screen === 'options') this.options.open(true, () => this.escape.step({ screen: 'menu', effect: 'none' }));
    if (s.screen === 'manual') void this.manual.open(this.manualBook(), { ...this.takeManualTopic(), onClose: () => { if (this.state === 'game' && this.escape.screen === 'manual') this.escape.step({ screen: 'menu', effect: 'none' }); } }, this.manualKeyLabel());
    if (s.screen === 'saves') void this.saves.open(this.escape.savesMode, () => { if (this.state === 'game' && this.escape.screen === 'saves') this.escape.step({ screen: 'menu', effect: 'none' }); });
    if (s.effect === 'pause') { this.escape.setCanSave(this.app.saves.canSave()); this.escape.setCanSurrender(this.canSurrender(), sidesAround(this.last?.slots ?? [])); }
    if (s.effect === 'surrender') { this.app.surrender?.(); hud.pause(false); }
    if (s.effect === 'restart') this.restartLast();
    if (s.effect === 'exit') this.exitToMenu();
  }

  /**
   * Surrender is offered only in a live 2050 skirmish while the person is in it: not after their defeat or the game's end (the score screen has said so), never in a replay (whose
   * playback has no Escape menu of this shell), and only where the App can send it.
   */
  private canSurrender(): boolean {
    const st = this.app.uiHost.bridge.state();
    return this.state === 'game' && this.app.surrender !== undefined && st.skirmishLive === true && (st.outcome === null || st.outcome === undefined);
  }

  // ── the Field Manual

  /** The keys in force: the App's, or the 2050 defaults before it has one. */
  private keymap(): Keymap { return this.app.keymap ?? defaultKeymap('2050', true, import.meta.env.DEV); }

  /** Whether a key press is the Field Manual's key (the keymap's `help.manual`, F1 by default). */
  isManualKey(e: KeyboardEvent): boolean { return actionOf(this.keymap(), e) === 'help.manual'; }

  /** The manual's key as a person reads it (`F1`), or null when the player unbound it. */
  private manualKeyLabel(): string | null { const c = this.keymap().bindings['help.manual']?.[0]; return c === undefined ? null : chordLabel(c); }

  private paintManualKey(): void {
    const label = this.manualKeyLabel();
    this.menu.setManualKey(label, (e) => this.isManualKey(e));
    this.escape.setManualKey(label);
  }

  /** The help book with the keys in force, so the Controls page names the player's own keys. */
  private manualBook(): ReturnType<typeof helpBook> { return helpBook(keymapLabels(this.keymap())); }

  /**
   * Opens the Field Manual (at `topic`, when given; H3's tips use this). On the main menu it covers the menu and returns to it. In a game it pauses the game and resumes it on
   * close, unless the game was paused already (Pause), which it leaves paused; with the Escape menu up it opens from there and returns there. Another screen up: nothing.
   */
  openManual(topic?: string, from: keyof MainMenuActions = 'manual'): void {
    const at = topic === undefined ? {} : { topic };
    if (this.manual.isOpen) { if (topic !== undefined) this.manual.show(topic); return; }
    if (this.state === 'menu') {
      if (this.options.isOpen || this.saves.isOpen || this.profile?.isOpen || this.replays?.list.hidden === false || !this.credits.el.hidden) return;
      this.menu.hide();
      void this.manual.open(this.manualBook(), { ...at, onClose: () => { if (this.state === 'menu') this.menu.show(from); } }, this.manualKeyLabel());
      return;
    }
    if (this.state !== 'game') return;
    if (this.escape.screen === 'menu') { this.manualTopic = topic ?? null; this.escape.act('manual'); return; }
    if (this.escape.screen !== 'closed' || this.options.isOpen || this.saves.isOpen) return;
    const hud = this.app.uiHost.bridge.actions.hud;
    const wasPaused = this.app.hud.isPaused === true;
    if (!wasPaused) hud.pause(true);
    void this.manual.open(this.manualBook(), { ...at, onClose: () => { if (!wasPaused && this.state === 'game') hud.pause(false); } }, this.manualKeyLabel());
  }

  /** The topic the Escape menu's Field Manual opens at (an `openManual(topic)` with the menu up), taken once. */
  private manualTopic: string | null = null;
  private takeManualTopic(): { topic?: string } { const t = this.manualTopic; this.manualTopic = null; return t === null ? {} : { topic: t }; }

  /** The manual's key in a game: opens the manual (pausing), or closes it. True when it was the manual's key. */
  private helpKey(e: KeyboardEvent): boolean {
    if (!this.isManualKey(e)) return false;
    if (e.repeat) return true;
    if (this.manual.isOpen) this.manual.close(); else this.openManual();
    return true;
  }

  // ── the last setup and the interface size (kept in the browser; the page works without them)

  /** The setup last started, if one is kept and still valid. */
  private remembered(): Setup2050 | null { return decodeSetup(this.read(MEMORY_KEY), [...SIDE_KEYS], formFrom, activeContentSet().generals); }

  private paintLastSetup(): void {
    const l = this.remembered();
    this.menu.setLastSetup(l === null ? null : describeSetup(l, (k) => sideLabel(k), mapName));
  }

  /** The interface size: a factor on the screen unit (`--sh-ui-scale`), 0.9 to 1.3. */
  uiScale(): number { return uiScaleOf(this.read(UI_SCALE_KEY)); }
  setUiScale(v: number): void { this.write(UI_SCALE_KEY, String(uiScaleOf(String(v)))); this.applyUiScale(); }
  private applyUiScale(): void { document.documentElement.style.setProperty('--sh-ui-scale', String(this.uiScale())); }

  // ── storage (the page works without it)

  private read(key: string): string | null { try { return this.deps.storage?.getItem(key) ?? null; } catch { return null; } }
  private write(key: string, v: string): void { try { this.deps.storage?.setItem(key, v); } catch { /* not kept */ } }

  /** QA: where the shell is and what the setup holds. */
  report(): { state: ShellState; escape: string; setup: unknown; map: unknown; load: unknown; error: string | null; colors: string[] } {
    return {
      state: this.state, escape: this.escape.screen, setup: this.setup?.model ?? null, map: this.setup?.mapReport ?? null, load: this.load.progress, error: this.lastError,
      colors: shownColors().map((c) => c.hex),
    };
  }

  /** The current map key of the setup (QA). */
  get setupMapKey(): string | null { return this.setup === null ? null : mapKey(this.setup.model.map); }
}

/** A remembered generate form, checked: every field present with the right type, else null (the setup then starts from a new one). */
export function formFrom(raw: unknown): GenerateForm | null {
  const base = defaultForm(0, BIOME_2050);
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  for (const [k, v] of Object.entries(base)) if (typeof r[k] !== typeof v) return null;
  const { season, ...rest } = r;
  const known = seasonOf(season); // a season this build does not know is no season
  return { ...base, ...(rest as Partial<GenerateForm>), ...(known === 'summer' ? {} : { season: known }), biome: biome2050Of(typeof r['biome'] === 'string' ? r['biome'] : null) };
}

/** The map's name in the menu's last-setup line. */
function mapName(p: MapPick): string {
  if (p.source === 'generate') return `Generated map, seed ${p.form.seed}`;
  if (p.source === 'mine') return 'One of your maps';
  return p.slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const UI_SCALE_KEY = 'gen.2050.ui.scale';
export const UI_SCALES: readonly number[] = [0.9, 1, 1.15, 1.3];
/** A kept interface size, checked: one of `UI_SCALES`, else 1. */
export function uiScaleOf(text: string | null): number {
  const v = Number(text);
  return UI_SCALES.includes(v) ? v : 1;
}

