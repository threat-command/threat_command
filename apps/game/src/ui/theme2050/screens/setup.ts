// The 2050 skirmish setup (WP-4F; docs/skins/2050/ui view 4): three columns and an action bar.
//   You      the faction tabs (one per playable faction, then Any), the faction's render, its identity, your colour and team;
//   Players  one row per start of the map: you, then each further slot (Easy, Medium or Hard AI, or Closed; faction, team, mode, start, colour), and the Sides block: the match
//            grouped by team, and whether it can start;
//   Map      generate one from settings, or pick a core map or one of your own; the preview marks every start in its player's colour, and a click on a start takes it for you.
//            Each row's Start picks a start for that player (none, a blank that draws a free start at game start, or a number of the preview); taking one another player has leaves them with none.
// The action bar holds Back, the start money, the build queue size, the superweapons, how the match is won (Victory), the no-rush time, Start at and Start. Every rule lives in setupModel.ts; this file draws it and hands the result to the shell.
import { NO_RUSH_CHOICES, QUEUE_CHOICES, noRushChoiceIndex, queueChoiceIndex } from '@threat-command/client/ui/skirmishSetup';
import { shownColors } from '../playerColors';
import type { SlotChoice, SlotMode } from '@threat-command/client/ui/skirmishSetup';
import { MAX_STAGE_MINUTES, MIN_STAGE_MINUTES, STAGES, stageOf } from '../../../sim/inProgress';
import { layoutsFor } from '@threat-command/mapkit';
import type { Layout } from '@threat-command/mapkit';
import type { GeneratedMapResult } from '../../../maps/protocol';
import { defaultForm, generateError, MAX_SEED, parseSeed, PreviewRunner, randomSeed, settingsOf, sizeFits, withPlayers } from '../../../editor/ui/generate';
import type { GenerateForm } from '../../../editor/ui/generate';
import { button, h, marked, pickButton, pickMenu, segmented, slider, toggle } from '../dom';
import { emblem, glyph } from '../glyphs';
import { FACTION_LABEL, SIGNATURE, factionLookOf, randomLine } from '../factions';
import type { FactionLook } from '../factions';
import { artImg } from '../icons';
import { seasonOf } from '@threat-command/packs';
import { coreCards, mapSizeName, mineCards, resolveMap, BIOME_2050, biome2050Of, SEASONS_2050, seasonLabel, SIZE_NAMES } from '../maps';
import type { MapCard, MapServices } from '../maps';
import { drawPreview, objectiveCountOf, previewPixels, startAt, suppliesOf } from '../mapPreview';
import type { PreviewImage } from '../mapPreview';
import {
  CASH, GENERAL_RANDOM, GENERAL_STANDARD, HeldMap, SLOT_CHOICES, SUPERWEAPON_CHOICES, TEAMS, VICTORY_CHOICES, dominationBlock, fillOpen, generalChoices, generalLabel, generalOf, generalsOfSlot, mapKey, modeChoices, modeLabel, modeOf, newSetup,
  openingCore, setupProblems, sidesOf, slotLabel, superweaponChoiceOf, teamLabel, victoryChoiceOf, victoryRowOf, withCash, withGeneral, withHumanStart, withMap, withMode, withNoRush, withQueue, withQuiet, withSlot, withStage, withSuperweapons, withTeam, withVictory,
} from '../setupModel';
import { RANDOM_SIDE } from '@threat-command/client/ui/skirmishChoice';
import { generalCard, randomGeneralLine, standardLine } from '../generalView';
import type { GeneralCard } from '../generalView';
import type { SuperweaponChoice } from '../setupModel';
import type { MapPick, Setup2050 } from '../setupModel';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import type { VictoryMode } from '@threat-command/sim';
import type { ModeGift } from '../modeGifts';
import { setTip } from '../../tooltip';

export interface SetupSides {
  /** The offered sides' keys in order (`argent`, `kiln`, `fray`, `null-directive`). */
  keys: readonly string[];
  label(key: string): string;
  /** A side's one-line identity (the skin's faction table, factions.ts). */
  identity(key: string): string;
  /** The skirmish modes the game offers per player (the manifest's `setup.modes`); empty for a game without, which then shows no Mode control. */
  modes: readonly ModeEntry[];
  /** What a mode does, shown under its name in the Mode picker (the help's `mode.<key>` card); none while the help loads. */
  note?(key: string): string | undefined;
  /** What each mode gives a side (modeGifts.ts: the faction's own unit or ability per mode); empty for Random or a side the game says nothing about. */
  gifts?(side: string): readonly ModeGift[];
  /** The game's generals (the content set's); a slot whose faction has some takes a General control where the others take Mode. Empty or absent: every slot takes Mode, as before. */
  generals?: readonly GeneralEntry[];
  /** A UI string of the game (`general.<key>.name`, `.tagline`, `.desc`); undefined while the strings load. */
  text?(key: string): string | undefined;
}

const noteOf = (note: string | undefined): { note?: string } => (note === undefined ? {} : { note });

export interface SetupActions {
  back(): void;
  start(setup: Setup2050, map: GeneratedMapResult | null): void;
  openEditor(): void;
  /** Remembers the setup (localStorage), and the build queue size under the game's own key. */
  remember(setup: Setup2050): void;
  /** The sides now picked (the person's first; a Random one is left out, its draw not yet made) and the objects of the chosen map once it is made. */
  armies?(sides: string[], mapTemplates: string[] | undefined): void;
}

type Tab = 'generate' | 'core' | 'mine';
/** Core maps first: the setup opens on them (solar.io, 2026-12-12). */
const TABS: readonly { value: Tab; label: string; title: string }[] = [
  { value: 'core', label: 'Core maps', title: 'Pick one of the maps that come with the game' },
  { value: 'generate', label: 'Generate', title: 'Make a new map from the settings below' },
  { value: 'mine', label: 'My maps', title: 'Pick a map you made in the map editor' },
];

/** The player table's columns, in order; each cell carries `sh-slot__<key>`, so the narrow layouts can drop a column by name (shell.css). Mode only in a game with modes. */
const SLOT_COLUMNS: readonly { key: string; label: string }[] = [
  { key: 'n', label: '#' }, { key: 'who', label: 'Player' }, { key: 'face', label: '' }, { key: 'faction', label: 'Faction' }, { key: 'team', label: 'Team' }, { key: 'mode', label: 'Mode' },
  { key: 'start', label: 'Start' }, { key: 'colour', label: 'Colour' },
];

/**
 * A start as the map preview marks it (mapPreview `drawPreview`): its number on the colour of the player who has it, a hollow ring when nobody has it, the shuffle sign for Random.
 * Decorative: the button or menu item it sits in says the start in words.
 */

/** The generator's choices as the setup offers them, each with what it does (its tooltip). */
const GEN_SIZES: readonly { value: string; label: string; title: string }[] = [
  { value: 'S', label: SIZE_NAMES.S, title: 'A small map: the bases are close together' }, { value: 'M', label: SIZE_NAMES.M, title: 'A medium map' },
  { value: 'L', label: SIZE_NAMES.L, title: 'A large map: the bases are far apart' }, { value: 'XL', label: SIZE_NAMES.XL, title: 'The largest map: the bases are furthest apart' },
];
export const LAYOUT_TIP: Readonly<Record<Layout | 'auto', string>> = {
  auto: 'The seed picks a layout that suits the players and the size',
  star: 'Bases on a ring, roads out to a hub in the middle',
  ring: 'Bases on a ring with no hub: a crater or a lake in the middle',
  fronts: 'Two sides face each other across a ridge or a river',
  valley: 'Two sides face each other across a winding divide',
  corridors: 'Each pair of facing bases fights down its own walled lane',
  scatter: 'Bases anywhere, no symmetry, winding roads',
};
const GEN_BIOME: readonly { value: string; label: string; title: string }[] = [
  { value: 'u2050.temperate', label: 'Temperate', title: 'Green country: grass, forests and fields' },
  { value: 'u2050.arid', label: 'Arid', title: 'Desert: sand and rock, dry shrub, sparse dead trees, less water' },
];
const GEN_WATER: readonly { value: string; label: string; title: string }[] = [
  { value: 'none', label: 'None', title: 'No water' }, { value: 'lakes', label: 'Lakes', title: 'Lakes here and there' },
  { value: 'river', label: 'River', title: 'A river, with bridges where the roads cross it' }, { value: 'mixed', label: 'River and lakes', title: 'A river with bridges, and lakes' },
  { value: 'coast', label: 'Coast', title: 'The sea along the edge of the map' },
];
const GEN_ROADS: readonly { value: string; label: string; title: string }[] = [
  { value: 'none', label: 'None', title: 'No roads' }, { value: 'some', label: 'Some', title: 'Roads on the main ways between the bases' }, { value: 'many', label: 'Many', title: 'Roads on most ways between the bases' },
];
const GEN_SUPPLY: readonly { value: string; label: string; title: string }[] = [
  { value: 'low', label: 'Low', title: 'Less supply to gather' }, { value: 'standard', label: 'Standard', title: 'The usual supply' }, { value: 'high', label: 'High', title: 'More supply to gather' },
];

/** A random 32-bit word from the browser's crypto (the seed of a new map). */
const word = (): number => { try { return crypto.getRandomValues(new Uint32Array(1))[0] as number; } catch { return Math.floor(Math.random() * MAX_SEED); } };

/** The layout families as the setup says them (generator 1.3.0; docs/plans/maps-2050.md 4.8). */
export const LAYOUT_LABEL: Readonly<Record<Layout, string>> = { star: 'Star', ring: 'Ring road', fronts: 'Fronts', valley: 'Valley', corridors: 'Corridors', scatter: 'Scattered' };

/** A biome id as the screen says it: `u2050.temperate` and `generic.temperate` are both Temperate. */
export function biomeLabel(id: string | null | undefined): string | null {
  if (id === null || id === undefined || id === '') return null;
  const tail = id.slice(id.lastIndexOf('.') + 1).replace(/[-_]/g, ' ');
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

export function defaultGenerate(): MapPick {
  return { source: 'generate', form: { ...defaultForm(randomSeed(word), BIOME_2050), roads: 'some' } };
}

const faceOf = (look: FactionLook, size: number): HTMLElement =>
  look === 'random' ? h('span', { class: 'sh-face sh-face--random', 'data-faction': 'random' }, emblem('random', size)) : h('span', { class: 'sh-face', 'data-faction': look }, artImg('icon', SIGNATURE[look], 'sh-face__img'));

export class SetupScreen {
  readonly el: HTMLElement;
  private setup: Setup2050;
  private tab: Tab = 'core';
  /** The setup opens on Core maps: until the core maps are read, the setup's own map (a generated one) is held back, then the core map that suits it is chosen (`openingCore`). */
  private openOnCore: boolean;
  /** The core map the person last chose, kept while they look at Generate or My maps: switching back to Core maps by hand picks it again (else the map that suits the setup, `openingCore`). */
  private lastCore: MapPick | null = null;
  /** Set by a hand switch to Core maps from another map source: once the core maps are read, one is chosen so the preview never keeps the other tab's map. */
  private pickCore = false;
  private form: GenerateForm;
  private readonly cache = new Map<string, GeneratedMapResult>();
  private readonly previews = new Map<string, PreviewImage>();
  private readonly held = new HeldMap<GeneratedMapResult>();
  /** The compiled map of the CHOSEN map, or null while it is not made (see `HeldMap`). */
  private get current(): GeneratedMapResult | null { return this.held.get(mapKey(this.setup.map)); }
  private set current(r: GeneratedMapResult | null) { this.held.set(mapKey(this.setup.map), r); }
  private failure: string | null = null;
  private cards: { core: MapCard[] | null; mine: MapCard[] | null } = { core: null, mine: null };
  private readonly runner: PreviewRunner;
  private resolving = 0;

  // you
  private readonly tabsYou = h('div', { class: 'sh-ftabs', role: 'radiogroup', 'aria-label': 'Your faction' });
  private readonly hero = h('figure', { class: 'sh-hero' });
  private readonly identity = h('p', { class: 'sh-you__id' });
  private readonly youFields = h('div', { class: 'sh-you__fields' });
  private readonly giftsEl = h('dl', { class: 'sh-gifts', 'aria-label': 'What each mode gives your faction' });
  /** Your general: a tile per pick and the card of the chosen one (`renderGenerals`). Shown instead of the mode gifts for a faction with generals. */
  private readonly generalsEl = h('div', { class: 'sh-gifts sh-gens' });
  /** The players table's Mode heading: "General" when every open slot takes a general, "General / Mode" when both kinds play. */
  private readonly modeHead = h('span', { class: 'sh-slot__mode', text: 'Mode' });
  // players
  private readonly count = h('span', { class: 'sh-col__count' });
  private readonly rows = h('ol', { class: 'sh-slots', id: 'sh-slots', 'aria-label': 'Players' });
  private readonly fill: HTMLButtonElement;
  private readonly sidesEl = h('div', { class: 'sh-sides' });
  private readonly verdict = h('p', { class: 'sh-verdict', role: 'status' });
  // map
  private readonly mapPane = h('div', { class: 'sh-setup__mapPane' });
  private readonly canvas = h('canvas', { class: 'sh-setup__canvas', id: 'sh-setup-preview', 'aria-label': 'Map preview: click a start to take it' });
  private readonly mapTitle = h('h3', { class: 'sh-mapfacts__name' });
  private readonly mapFacts = h('p', { class: 'sh-mapfacts__facts' });
  private readonly mapState = h('p', { class: 'sh-setup__mapState', role: 'status' });
  // bar
  private readonly cashSeg: { el: HTMLElement; set(v: number): void };
  private readonly queueSeg: { el: HTMLElement; set(v: number): void };
  private readonly noRushSeg: { el: HTMLElement; set(v: number): void };
  private readonly noRushHint = h('span', { class: 'sh-hint', id: 'sh-norush-hint' });
  private readonly swSeg: { el: HTMLElement; set(v: SuperweaponChoice): void };
  /** The lines under the cash, the build queue and the superweapons, as Victory and No rush have: what the choice shown means. */
  private readonly cashHint = h('span', { class: 'sh-hint', id: 'sh-cash-hint', text: 'What every player starts with.' });
  private readonly queueHint = h('span', { class: 'sh-hint', id: 'sh-queue-hint' });
  private readonly swHint = h('span', { class: 'sh-hint', id: 'sh-superweapons-hint' });
  /** Ways to win: the Victory choice, the line that says what the shown choice means, and why Domination is off on this map (shown even where the bar drops its other lines). */
  private readonly victorySeg: { el: HTMLElement; set(v: VictoryMode): void };
  private readonly victoryHint = h('span', { class: 'sh-hint', id: 'sh-victory-hint' });
  private readonly victoryWhy = h('span', { class: 'sh-why', id: 'sh-victory-why', role: 'note' });
  // "Start in progress" (its own block of the bar: docs/decisions.md "Start in progress")
  private readonly stageSeg: { el: HTMLElement; set(v: number): void };
  private readonly stageNum = h('input', { type: 'number', class: 'ed-num sh-stage__num', id: 'sh-stage-custom', min: MIN_STAGE_MINUTES, max: MAX_STAGE_MINUTES, step: 1, 'aria-label': 'Minutes into the game to start at' });
  private readonly stageUnit = h('span', { class: 'sh-hint sh-stage__unit', text: 'min' });
  private readonly stageHint = h('span', { class: 'sh-hint', id: 'sh-stage-hint' });
  private readonly quietBox: { el: HTMLElement; set(v: boolean): void };
  private readonly status = h('p', { class: 'sh-setup__status', role: 'status' });
  private readonly go: HTMLButtonElement;
  private readonly tabs: { el: HTMLElement; set(v: Tab): void };

  constructor(private readonly maps: MapServices, private readonly sides: SetupSides, private readonly act: SetupActions, initial: Setup2050 | null) {
    this.setup = initial ?? newSetup(defaultGenerate(), 2);
    this.form = this.setup.map.source === 'generate' ? { ...this.setup.map.form } : (defaultGenerate() as { form: GenerateForm }).form;
    // a map of your own stays yours (the map editor's "Play in a skirmish" opens on it); anything else opens on the core maps, the generator's settings kept for its tab
    this.tab = this.setup.map.source === 'mine' ? 'mine' : 'core';
    this.openOnCore = this.setup.map.source === 'generate';
    if (this.setup.map.source === 'core') this.lastCore = this.setup.map;
    // one generation at a time, always ending on the latest choice (the editor's own runner): a burst of changes makes one map
    this.runner = new PreviewRunner(async () => {
      const pick = this.setup.map;
      if (pick.source === 'generate' && !(await this.fetch(pick))) throw new Error(this.failure ?? 'the map could not be made');
    }, 300);
    this.runner.onChange(() => this.paintMapState());
    this.tabs = segmented({ name: 'map-source', label: 'Where the map comes from', value: this.tab, options: TABS, onChange: (v) => this.openTab(v) });
    this.cashSeg = segmented({ name: 'cash', label: 'Start money', value: this.setup.model.cash, options: CASH.map((c) => ({ value: c, label: `$${c.toLocaleString('en-US')}`, title: `Every player starts with $${c.toLocaleString('en-US')}` })), onChange: (v) => this.change(withCash(this.setup, v)) });
    this.queueSeg = segmented({ name: 'queue', label: 'Build queue size', value: queueChoiceIndex(this.setup.model), options: QUEUE_CHOICES.map((c, i) => ({ value: i, label: c.limit === null ? 'Original' : String(c.limit), title: c.limit === null ? 'Each building queues up to 9 orders, as in the original game' : `Each building queues up to ${c.limit} orders` })), onChange: (i) => this.change(withQueue(this.setup, QUEUE_CHOICES[i]?.limit ?? null)) });
    this.noRushSeg = segmented({ name: 'norush', label: 'No rush', value: noRushChoiceIndex(this.setup.model), options: NO_RUSH_CHOICES.map((c, i) => ({ value: i, label: c.label, title: noRushHint(c.minutes) })), onChange: (i) => this.change(withNoRush(this.setup, NO_RUSH_CHOICES[i]?.minutes ?? null)) });
    this.swSeg = segmented({ name: 'superweapons', label: 'Superweapons', value: superweaponChoiceOf(this.setup), options: SUPERWEAPON_CHOICES.map((c) => ({ value: c.value, label: c.label, title: c.title })), onChange: (v: SuperweaponChoice) => this.change(withSuperweapons(this.setup, v)) });
    this.victorySeg = segmented({ name: 'victory', label: 'Victory', value: victoryChoiceOf(this.setup), options: VICTORY_CHOICES.map((c) => ({ value: c.value, label: c.label, title: c.title })), onChange: (v: VictoryMode) => this.pickVictory(v) });
    this.stageSeg = segmented({ name: 'stage', label: 'Start at', value: stageChoice(this.setup.stage ?? null), options: STAGE_CHOICES.map((c) => ({ value: c.value, label: c.label, title: c.title })), onChange: (v) => this.pickStage(v) });
    this.stageNum.addEventListener('change', () => { const n = Number(this.stageNum.value); this.change(withStage(this.setup, Number.isFinite(n) ? Math.max(MIN_STAGE_MINUTES, Math.min(MAX_STAGE_MINUTES, Math.round(n))) : null)); });
    this.quietBox = toggle({ key: 'quiet', label: 'Quiet opening', on: this.setup.quiet === true, onChange: (v) => this.change(withQuiet(this.setup, v)), hint: 'The AIs hold their attacks until you take over, so a later stage can be reached.' });
    this.go = h('button', { type: 'button', class: 'sh-btn sh-btn--primary sh-btn--lg', 'data-act': 'start-game', id: 'sh-start-game', title: START_TIP, 'data-key': 'Enter', onclick: () => void this.submit() }, 'Start skirmish', h('kbd', { text: 'Enter' }));
    this.fill = button({ label: 'Fill open slots with Medium AI', icon: 'plus', kind: 'default', size: 'sm', act: 'fill-open', title: 'Put a Medium AI player on every open start', onClick: () => this.change(fillOpen(this.setup, this.sides.keys)) });
    const backTip = 'Back to the main menu. This setup is kept for next time.';
    const back = h('button', { type: 'button', class: 'sh-back', 'data-act': 'setup-back', title: backTip, 'data-key': 'Esc', onclick: () => act.back() }, glyph('back', 16), h('span', { text: 'Main menu' }));
    const backBar = h('button', { type: 'button', class: 'sh-btn', 'data-act': 'setup-back-bar', title: backTip, 'data-key': 'Esc', onclick: () => act.back() }, glyph('back', 16), 'Back', h('kbd', { text: 'Esc' }));
    this.canvas.addEventListener('click', (e) => this.clickPreview(e));
    this.el = h('section', { class: 'sh-screen sh-setup', id: 'sh-setup', hidden: true },
      h('header', { class: 'sh-setup__head' }, back, h('h1', { class: 'sh-title', text: 'Skirmish' }), h('span', { class: 'sh-tag sh-tag--sig', text: '2050' }),
        h('p', { class: 'sh-setup__sub', text: 'Pick your side, who plays with you and against you, and where.' })),
      h('div', { class: 'sh-setup__grid' },
        h('section', { class: 'sh-plate sh-col sh-you', 'aria-label': 'You' },
          h('div', { class: 'sh-col__head' }, h('h2', { class: 'sh-label', text: 'You' })), this.tabsYou, this.hero, this.identity, this.youFields, this.giftsEl, this.generalsEl),
        h('section', { class: 'sh-plate sh-col sh-players', 'aria-label': 'Players' },
          h('div', { class: 'sh-col__head' }, h('h2', { class: 'sh-label', text: 'Players' }), this.count),
          h('div', { class: 'sh-slot sh-slot--head', 'aria-hidden': 'true' }, ...SLOT_COLUMNS.filter((c) => c.key !== 'mode' || this.sides.modes.length > 0 || this.generals.length > 0).map((c) => (c.key === 'mode' ? this.modeHead : h('span', { class: `sh-slot__${c.key}`, text: c.label })))),
          this.rows, h('div', { class: 'sh-addrow' }, this.fill),
          h('div', { class: 'sh-teams' }, h('div', { class: 'sh-teams__head' }, h('h2', { class: 'sh-label', text: 'Sides' }), this.verdict), this.sidesEl)),
        h('section', { class: 'sh-plate sh-col sh-mapcol', 'aria-label': 'Map' },
          h('div', { class: 'sh-col__head' }, h('h2', { class: 'sh-label', text: 'Map' })), this.tabs.el,
          marked('sh-setup__frame', this.canvas, this.mapState),
          h('div', { class: 'sh-mapfacts' }, this.mapTitle, this.mapFacts),
          this.mapPane)),
      h('footer', { class: 'sh-actionbar' }, backBar,
        h('div', { class: 'sh-fld' }, h('span', { class: 'sh-label', text: 'Starting cash' }), h('div', { class: 'sh-fld__stack' }, this.cashSeg.el, this.cashHint)),
        h('div', { class: 'sh-fld' }, h('span', { class: 'sh-label', text: 'Build queue' }), h('div', { class: 'sh-fld__stack' }, this.queueSeg.el, this.queueHint)),
        h('div', { class: 'sh-fld', id: 'sh-superweapons' }, h('span', { class: 'sh-label', text: 'Superweapons' }), h('div', { class: 'sh-fld__stack' }, this.swSeg.el, this.swHint)),
        h('div', { class: 'sh-fld', id: 'sh-victory' }, h('span', { class: 'sh-label', text: 'Victory' }), h('div', { class: 'sh-fld__stack' }, this.victorySeg.el, this.victoryHint, this.victoryWhy)),
        h('div', { class: 'sh-fld' }, h('span', { class: 'sh-label', text: 'No rush' }), h('div', { class: 'sh-fld__stack' }, this.noRushSeg.el, this.noRushHint)),
        h('div', { class: 'sh-fld', id: 'sh-stage' }, h('span', { class: 'sh-label', text: 'Start at' }), h('div', { class: 'sh-fld__stack' }, h('div', { class: 'sh-fld' }, this.stageSeg.el, this.stageNum, this.stageUnit), this.stageHint, this.quietBox.el)),
        h('span', { class: 'sh-grow' }), this.status, this.go));
    this.el.addEventListener('keydown', (e) => {
      if (document.querySelector('.ed-menu') !== null || e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') { e.preventDefault(); act.back(); }
      if (e.key === 'Enter' && (e.target === this.el || e.target === document.body)) { e.preventDefault(); void this.submit(); }
    });
    new ResizeObserver(() => this.paintPreview()).observe(this.canvas);
  }

  /** The setup as the screen holds it (QA and tests). */
  get model(): Setup2050 { return this.setup; }
  /** The compiled map of the current choice, once it is ready. */
  get map(): GeneratedMapResult | null { return this.current; }

  show(): void {
    this.el.hidden = false;
    this.openTab(this.tab);
    if (this.current === null && this.failure === null && !this.openOnCore) this.ensureMap();
    this.render();
    this.go.focus({ preventScroll: true });
  }

  hide(): void { this.el.hidden = true; }

  // ── the map

  private openTab(t: Tab): void {
    if (t !== 'core') this.openOnCore = false;
    this.pickCore = t === 'core' && !this.openOnCore && this.setup.map.source !== 'core';
    this.tab = t;
    this.tabs.set(t);
    if (t === 'generate') this.renderGenerate();
    else void this.renderCards(t);
    if (t === 'generate' && this.setup.map.source !== 'generate') this.choose({ source: 'generate', form: { ...this.form } });
    else this.paintMap();
  }

  private renderGenerate(): void {
    const f = this.form;
    const set = (patch: Partial<GenerateForm>): void => {
      // a new player count brings the size that suits it, unless the player chose another (defaultSizeFor)
      const next = patch.players === undefined ? { ...this.form, ...patch } : { ...withPlayers(this.form, patch.players), ...patch };
      // a layout that does not suit the new count or size goes back to Any (the seed then picks one that does)
      if (next.layout !== undefined && next.layout !== 'auto' && !layoutsFor(next.players, next.size).includes(next.layout)) next.layout = 'auto';
      // a new biome brings its own default amount of water (the arid one is drier), unless the player set another
      if (patch.biome !== undefined && patch.waterAmount === undefined && this.form.waterAmount === defaultForm(0, this.form.biome).waterAmount) next.waterAmount = defaultForm(0, patch.biome).waterAmount;
      const reflow = next.players !== this.form.players || next.size !== this.form.size;
      this.form = next;
      this.choose({ source: 'generate', form: { ...this.form } });
      if (reflow) this.renderGenerate();
    };
    const seg = <T extends string | number>(name: string, label: string, value: T, options: readonly { value: T; label: string; title: string; disabled?: boolean }[], key: keyof GenerateForm): HTMLElement => {
      const s = segmented({ name, label, value, options, onChange: (v) => { s.set(v); set({ [key]: v } as Partial<GenerateForm>); } });
      return h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: label }), s.el);
    };
    const seed = h('input', { class: 'ed-input ed-input--mono', type: 'text', inputmode: 'numeric', value: String(f.seed), 'aria-label': 'Seed', 'data-opt': 'seed' });
    seed.addEventListener('change', () => { const v = parseSeed(seed.value); if (v === null) { seed.setAttribute('aria-invalid', 'true'); return; } seed.removeAttribute('aria-invalid'); set({ seed: v }); });
    const dice = button({ label: 'New map', icon: 'dice', act: 'random-map', title: 'A new seed: another map with the same settings', onClick: () => { const s = randomSeed(word); seed.value = String(s); set({ seed: s }); } });
    const layoutNow: string = f.layout !== undefined && f.layout !== 'auto' && layoutsFor(f.players, f.size).includes(f.layout) ? f.layout : 'auto';
    const relief = slider({ key: 'relief', label: 'Relief', min: 0, max: 100, step: 1, value: f.relief, onInput: (v) => { this.form = { ...this.form, relief: Math.round(v) }; this.choose({ source: 'generate', form: { ...this.form } }); } });
    this.mapPane.replaceChildren(h('div', { class: 'sh-gen' },
      h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Seed' }), h('div', { class: 'ed-inline' }, seed, dice)),
      seg('players', 'Players', f.players, [2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n), title: `A map with ${n} starts` })), 'players'),
      seg('size', 'Size', f.size as string, GEN_SIZES.map((z) => (sizeFits(z.value as GenerateForm['size'], f.players) ? z : { ...z, disabled: true, title: `Too small for ${f.players} players` })), 'size'),
      seg('biome', 'Biome', biome2050Of(f.biome), GEN_BIOME, 'biome'),
      seg('season', 'Season', seasonOf(f.season), SEASONS_2050, 'season'),
      seg('layout', 'Layout', layoutNow, [{ value: 'auto', label: 'Any', title: LAYOUT_TIP.auto }, ...layoutsFor(f.players, f.size).map((l) => ({ value: l as string, label: LAYOUT_LABEL[l], title: LAYOUT_TIP[l] }))], 'layout'),
      seg('water', 'Water', f.water as string, GEN_WATER, 'water'),
      seg('roads', 'Roads', f.roads as string, GEN_ROADS, 'roads'),
      seg('resources', 'Supply', f.resources as string, GEN_SUPPLY, 'resources'),
      relief.el));
  }

  private async renderCards(t: 'core' | 'mine'): Promise<void> {
    if (this.cards[t] === null) {
      this.mapPane.replaceChildren(h('p', { class: 'ed-note', text: t === 'core' ? 'Reading the core maps…' : 'Reading your maps…' }));
      this.cards[t] = t === 'core' ? await coreCards(this.maps) : await mineCards(this.maps);
      if (this.tab !== t) return;
    }
    const cards = this.cards[t] ?? [];
    if (t === 'core' && this.openOnCore) {
      this.openOnCore = false;
      const first = openingCore(cards, this.setup);
      // a build with no core maps opens on the generator, as it did
      if (first === null) { this.openTab('generate'); return; }
      this.choose(first.pick);
      return; // choose() draws the list with the pick marked
    }
    if (t === 'core' && this.pickCore) {
      this.pickCore = false;
      const last = this.lastCore === null ? undefined : cards.find((c) => mapKey(c.pick) === mapKey(this.lastCore as MapPick));
      const first = last ?? openingCore(cards, this.setup);
      if (first !== null) { this.choose(first.pick); return; }
    }
    if (cards.length === 0) {
      this.mapPane.replaceChildren(h('div', { class: 'sh-empty' },
        h('p', { text: t === 'core' ? 'This build has no core maps.' : 'You have no maps of your own yet.' }),
        t === 'mine' ? h('p', { class: 'ed-note', text: 'Make one in the map editor, save it, and it shows here.' }) : null,
        t === 'mine' ? button({ label: 'Open the map editor', icon: 'pencil', act: 'open-editor', title: 'Leave the setup for the map editor, to make a map of your own', onClick: () => this.act.openEditor() }) : null));
      return;
    }
    const chosen = mapKey(this.setup.map);
    this.mapPane.replaceChildren(h('ul', { class: 'sh-maplist', 'aria-label': t === 'core' ? 'Core maps' : 'My maps' }, ...cards.map((c) => h('li', {},
      h('button', { type: 'button', class: 'sh-maprow', 'aria-pressed': String(mapKey(c.pick) === chosen), 'data-map': mapKey(c.pick), title: `Play on ${c.title}: ${c.players} players${c.size === null ? '' : `, ${c.size.toLowerCase()} map`}`, onclick: () => this.choose(c.pick) },
        h('span', { class: 'sh-maprow__name', text: c.title }),
        h('span', { class: 'sh-maprow__facts', text: c.size ?? '' }),
        h('span', { class: 'sh-tag', text: `${c.players}P` }))))));
  }

  /** Chooses a map: the slot rows follow its start count at once (a generated map has as many as the form says), the picture when it is compiled. */
  private choose(pick: MapPick): void {
    if (pick.source === 'core') this.lastCore = pick;
    const starts = pick.source === 'generate' ? pick.form.players : this.startsOfCard(pick) ?? this.setup.starts;
    this.change(withMap(this.setup, pick, starts));
    this.failure = null;
    this.ensureMap();
    if (this.tab !== 'generate') void this.renderCards(this.tab);
    this.paintMap();
  }

  /** The current choice's compiled map from the cache, or a request for it (a generated one through the runner, so a burst of changes makes one map). */
  private ensureMap(): void {
    const pick = this.setup.map;
    this.current = this.cache.get(mapKey(pick)) ?? null;
    if (this.current !== null) return;
    if (pick.source === 'generate') this.runner.request(settingsOf({ ...pick.form, biome: biome2050Of(pick.form.biome) }));
    else void this.fetch(pick);
  }

  private startsOfCard(pick: MapPick): number | null {
    for (const list of [this.cards.core, this.cards.mine]) for (const c of list ?? []) if (mapKey(c.pick) === mapKey(pick)) return c.players;
    return null;
  }

  /** Compiles a choice (or takes it from the cache) and shows it if it is still the one chosen. False when it could not be made (the reason is on screen). */
  private async fetch(pick: MapPick): Promise<boolean> {
    const key = mapKey(pick);
    const token = ++this.resolving;
    this.paintMapState();
    try {
      const result = this.cache.get(key) ?? (await resolveMap(this.maps, pick, settingsOf));
      this.cache.set(key, result);
      if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value as string);
      if (key !== mapKey(this.setup.map)) return true;
      this.current = result;
      this.failure = null;
      // a saved map may have another start count than its card said: the map decides
      const starts = result.map.startPositions.length;
      if (starts !== this.setup.starts) this.change(withMap(this.setup, pick, starts));
      this.paintMap();
      return true;
    } catch (e) {
      if (token === this.resolving && key === mapKey(this.setup.map)) { this.failure = generateError(e instanceof Error ? e.message : String(e)); this.paintMapState(); }
      return false;
    }
  }

  private paintMap(): void {
    const p = this.setup.map;
    const r = this.current;
    this.mapTitle.textContent = r !== null && r.map.label !== null && p.source !== 'generate' ? r.map.label : p.source === 'generate' ? `Seed ${p.form.seed}` : (this.cards.core ?? this.cards.mine ?? []).find((c) => mapKey(c.pick) === mapKey(p))?.title ?? 'Map';
    const meta = r?.map.meta;
    const made = (meta?.lineage as { generator?: { settings?: { layout?: Layout } } | null } | null | undefined)?.generator?.settings?.layout;
    // the size in words: of the ground once the map is made, of the settings before that
    const extent = r?.map.boundaries[0];
    const size = extent !== undefined ? mapSizeName([extent[0] * 10, extent[1] * 10]) : p.source === 'generate' ? SIZE_NAMES[p.form.size] : undefined;
    const shownSeason = seasonOf(meta?.season ?? (p.source === 'generate' ? p.form.season : undefined));
    this.mapFacts.textContent = [`${this.setup.starts} players`, size ?? null, made === undefined ? null : `${LAYOUT_LABEL[made]} layout`, biomeLabel(meta?.biome ?? (p.source === 'generate' ? biome2050Of(p.form.biome) : null)), shownSeason === 'summer' ? null : seasonLabel(shownSeason), objectivesLabel(this.objectives)].filter((x) => x !== null).join(' · ');
    // opening on the core maps: no name or facts for the generated map that is about to be replaced; on My maps, none for another tab's map
    if (this.openOnCore || this.noPick) { this.mapTitle.textContent = ''; this.mapFacts.textContent = ''; }
    this.renderVictory();
    this.paintMapState();
    this.paintPreview();
    this.paintGo();
  }

  /** On My maps with none of your own chosen (none made yet, or none picked): the map the other tabs chose is not shown or started from here. */
  private get noPick(): boolean { return this.tab === 'mine' && this.setup.map.source !== 'mine'; }

  private paintMapState(): void {
    const busy = this.runner.busy || (this.current === null && this.failure === null);
    this.mapState.textContent = this.noPick ? '' : this.failure ?? (busy ? 'Making the map…' : '');
    this.mapState.dataset.tone = this.failure !== null ? 'error' : 'info';
    this.mapState.hidden = this.mapState.textContent === '';
    this.paintGo();
  }

  private previewImage(): PreviewImage | null {
    const r = this.current;
    if (r === null) return null;
    const key = mapKey(this.setup.map);
    let img = this.previews.get(key);
    if (img === undefined) {
      // a base's flat start area, when the generator that made the map says how large it is (1.2.0 and later: 1.5 times the build list's radius and margin)
      const version = (r.map.meta?.lineage as { generator?: { version?: string } | null } | null | undefined)?.generator?.version;
      const pad = (this.maps.paletteOf('u2050').starts.buildListRadius + 60) * 1.5;
      img = previewPixels({ map: r.map, heights: r.heights, cliffs: r.cliffs, ...(version !== undefined && /^1\.([2-9]|\d\d)\./.test(version) ? { startRadius: pad } : {}) }, 480);
      this.previews.set(key, img);
    }
    return img;
  }

  private paintPreview(): void {
    const r = this.current;
    const img = this.previewImage();
    if (r === null || img === null || this.noPick) { this.canvas.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height); return; }
    const marks = r.map.startPositions.map((_, i) => {
      const slot = this.setup.model.slots.find((s) => s.mode !== 'closed' && s.start === i + 1);
      return { color: slot === undefined ? null : (shownColors()[slot.color]?.hex ?? null), label: String(i + 1) };
    });
    const pal = this.maps.paletteOf('u2050');
    drawPreview(this.canvas, img, r.map.startPositions, suppliesOf(r.map, new Set([pal.supply.main, pal.supply.expansion])), marks);
  }

  /** A click on a start marker: the person takes that start. */
  private clickPreview(e: MouseEvent): void {
    const r = this.current;
    const img = this.previewImage();
    if (r === null || img === null || this.noPick) return;
    const box = this.canvas.getBoundingClientRect();
    const n = startAt(img, box.width, box.height, r.map.startPositions, e.clientX - box.left, e.clientY - box.top, Math.max(14, Math.min(box.width, box.height) * 0.05));
    if (n !== null) this.change(withHumanStart(this.setup, n));
  }

  // ── the players

  private change(next: Setup2050): void {
    this.setup = next;
    this.act.remember(next);
    this.render();
    this.paintPreview();
  }

  private sideLook(side: string): FactionLook { return factionLookOf(side) ?? 'random'; }

  private get generals(): readonly GeneralEntry[] { return this.sides.generals ?? []; }
  /**
   * Whether slot `i` takes a General control rather than Mode: its faction has generals. A slot on a Random faction keeps Mode, as before: what it plays is not known until the draw. If the draw
   * lands on a faction with generals, an AI plays one drawn at random, never Standard, and the person plays Standard or a general of that faction stored for the slot (`slotsForGame`).
   */
  private takesGeneral(i: number): boolean {
    const side = this.setup.model.slots[i]?.side;
    return this.generals.length > 0 && side !== undefined && side !== RANDOM_SIDE && generalChoices(this.setup, i, this.generals).length > 0;
  }
  private cardOf(g: GeneralEntry): GeneralCard { return generalCard(g, (k) => this.sides.text?.(k)); }
  /** The one line a pick says in a menu and on its card: Standard's, Random's, or the general's tagline. */
  private pickLine(i: number, key: string): string {
    const faction = FACTION_LABEL[this.sideLook(this.setup.model.slots[i]?.side ?? '')];
    if (key === GENERAL_STANDARD) return standardLine(faction);
    const own = generalsOfSlot(this.setup, i, this.generals);
    if (key === GENERAL_RANDOM) return randomGeneralLine(own.map((g) => this.cardOf(g).name));
    const g = own.find((e) => e.key === key);
    return g === undefined ? '' : this.cardOf(g).tagline;
  }
  private generalName(key: string): string {
    const g = this.generals.find((e) => e.key === key);
    return g === undefined ? generalLabel(key, this.generals) : this.cardOf(g).name;
  }

  private render(): void {
    const m = this.setup.model;
    const humanAt = m.slots.findIndex((s) => s.mode === 'human');
    const sides = [...m.slots].sort((a, b) => Number(b.mode === 'human') - Number(a.mode === 'human')).filter((s) => s.mode !== 'closed' && s.side !== RANDOM_SIDE).map((s) => s.side);
    this.act.armies?.(sides, this.current?.map.objects.map((o) => o.object));
    this.renderYou(humanAt);
    const open = m.slots.filter((s) => s.mode !== 'closed').length;
    this.count.textContent = `${open} of ${this.setup.starts} · this map holds ${this.setup.starts}`;
    this.rows.replaceChildren(...m.slots.map((s, i) => this.slotRow(s, i)));
    const kinds = m.slots.map((s, i) => (s.mode === 'closed' ? null : this.takesGeneral(i))).filter((k) => k !== null);
    this.modeHead.textContent = kinds.length > 0 && kinds.every((k) => k) ? 'General' : kinds.some((k) => k) ? 'General / Mode' : 'Mode';
    this.fill.hidden = !m.slots.some((s) => s.mode === 'closed');
    this.renderSides();
    this.cashSeg.set(m.cash);
    this.queueSeg.set(queueChoiceIndex(m));
    this.queueHint.textContent = queueHint(QUEUE_CHOICES[queueChoiceIndex(m)]?.limit ?? null);
    this.noRushSeg.set(noRushChoiceIndex(m));
    this.noRushHint.textContent = noRushHint(m.noRush ?? null);
    this.swSeg.set(superweaponChoiceOf(this.setup));
    this.swHint.textContent = SUPERWEAPON_CHOICES.find((c) => c.value === superweaponChoiceOf(this.setup))?.hint ?? '';
    this.renderVictory();
    this.renderStage();
    this.paintGo();
  }

  /**
   * The held map's objectives (the capturable structures Domination is about): their count once the chosen map is made, null before that (or on My maps with none of yours chosen, or
   * without the map palette).
   */
  private get objectives(): number | null {
    const r = this.current;
    if (r === null || this.noPick || this.openOnCore) return null;
    try { return objectiveCountOf(r.map, this.maps.paletteOf('u2050')); } catch { return null; }
  }

  /**
   * Victory: the choice the game will start with (a remembered Domination on a map with no objectives shows, and starts, as Annihilation: `victoryModeOf`), Domination off with its
   * reason in its tooltip while the map has no objectives or is not made yet, the line under the choices, and, on a map with none, the reason in words beside them.
   */
  private renderVictory(): void {
    const row = victoryRowOf(this.setup, this.objectives);
    this.victorySeg.set(row.shown);
    const dom = this.victorySeg.el.querySelector('[data-value="domination"]') as HTMLButtonElement | null;
    if (dom !== null) {
      dom.disabled = row.dominationOff !== null;
      setTip(dom, row.dominationOff ?? VICTORY_CHOICES.find((c) => c.value === 'domination')?.title ?? '');
    }
    // the reason takes the hint's place, so the row keeps the height of its neighbours and their choices stay in line
    this.victoryHint.textContent = row.hint;
    this.victoryHint.hidden = row.why !== null;
    this.victoryWhy.textContent = row.why ?? '';
    this.victoryWhy.hidden = row.why === null;
  }

  private pickVictory(v: VictoryMode): void {
    // a disabled choice takes no click in a browser; this keeps it so for any other caller
    if (v === 'domination' && dominationBlock(this.objectives) !== null) { this.renderVictory(); return; }
    this.change(withVictory(this.setup, v));
  }

  /** "Start in progress": the choice, the custom minutes (shown only for a stage that is none of the three), and the line under them. */
  private renderStage(): void {
    const stage = this.setup.stage ?? null;
    const choice = stageChoice(stage);
    this.stageSeg.set(choice);
    const custom = choice === CUSTOM_STAGE;
    this.stageNum.hidden = !custom;
    this.stageUnit.hidden = !custom;
    if (custom && document.activeElement !== this.stageNum) this.stageNum.value = String(stage);
    this.stageHint.textContent = stageHint(stage);
    this.quietBox.el.hidden = stage === null;
    this.quietBox.set(this.setup.quiet === true);
  }

  private pickStage(v: number): void {
    if (v === 0) this.change(withStage(this.setup, null));
    else if (v === CUSTOM_STAGE) this.change(withStage(this.setup, stageOf(this.setup.stage ?? null) ?? 8));
    else this.change(withStage(this.setup, v));
  }

  private renderYou(i: number): void {
    const s = this.setup.model.slots[i];
    if (s === undefined) return;
    const look = this.sideLook(s.side);
    this.tabsYou.replaceChildren(...[...this.sides.keys, 'random'].map((k) => {
      const l = this.sideLook(k);
      const on = k === s.side;
      const tip = k === 'random' ? 'Play a faction drawn at random when the game starts' : `Play as ${this.sides.label(k)}`;
      return h('button', { type: 'button', role: 'radio', class: 'sh-ftab', 'aria-checked': String(on), 'data-faction': l, 'data-act': `you-${k}`, title: tip, onclick: () => this.change(withSlot(this.setup, i, { side: k })) },
        faceOf(l, 26), h('span', { class: 'sh-ftab__name' }, l === 'random' ? null : h('span', { class: 'sh-lamp' }), k === 'random' ? 'Any' : this.sides.label(k)));
    }));
    this.hero.dataset.faction = look;
    this.hero.replaceChildren(
      look === 'random' ? h('div', { class: 'sh-hero__random' }, emblem('random', 64)) : artImg('portrait', SIGNATURE[look], 'sh-hero__img'),
      h('figcaption', {}, h('span', { class: 'sh-hero__name' }, h('span', { class: 'sh-lamp' }), FACTION_LABEL[look]), h('span', { class: 'sh-hero__sub', text: look === 'random' ? 'Drawn when the game starts' : 'Base command' })));
    this.identity.textContent = look === 'random' ? randomLine(this.sides.keys.map((k) => this.sides.label(k))) : this.sides.identity(s.side);
    const colour = this.colourButton(i, s, 'you');
    const team = this.teamButton(i, 'you');
    const general = this.takesGeneral(i);
    // a faction with generals picks one on the tiles under the fields (renderGenerals), so the fields keep to Colour and Team; any other faction keeps its Mode menu here
    const mode = !general && this.sides.modes.length > 0 ? this.modeButton(i, 'you') : null;
    this.youFields.replaceChildren(h('div', { class: 'sh-fld sh-fld--col' }, h('span', { class: 'sh-label', text: 'Colour' }), colour), h('div', { class: 'sh-fld sh-fld--col sh-grow' }, h('span', { class: 'sh-label', text: 'Team' }), team),
      ...(mode === null ? [] : [h('div', { class: 'sh-fld sh-fld--col sh-grow' }, h('span', { class: 'sh-label', text: 'Mode' }), mode)]));
    this.renderGifts(i, look === 'random' || general ? [] : this.sides.gifts?.(s.side) ?? []);
    this.renderGenerals(i, general);
  }

  /**
   * Your general, in the place the mode gifts take for other factions: a row of tiles (Standard and each general; a click picks it), and under them one card that says what the chosen
   * general adds, what it gives up and how it tilts the faction. Pointing at or tabbing to a tile shows that general on the card until the pointer leaves, so each can be read without
   * picking it. Every pick's card is built and they share one place, so the place is as tall as the longest card: pointing at another tile changes the words, never the layout (a
   * card that grew under the pointer pushed the tiles away from it). Hidden for a faction without generals.
   */
  private renderGenerals(i: number, on: boolean): void {
    this.generalsEl.hidden = !on;
    if (!on) { this.generalsEl.replaceChildren(); return; }
    const now = generalOf(this.setup, i, this.generals);
    const choices = generalChoices(this.setup, i, this.generals);
    const cards = choices.map((c) => {
      const g = this.generals.find((e) => e.key === c.key);
      const card = g === undefined ? null : this.cardOf(g);
      const facts = card === null ? [] : ([['Adds', card.adds], ['Gives up', card.loses], ['Tilt', card.tilt.join('. ')]] as [string, string][]).filter(([, v]) => v !== '');
      return h('div', { class: 'sh-gift sh-gen', 'data-on': 'true', 'data-general': c.key, ...(c.key === now ? {} : { 'data-preview': 'true' }) },
        h('span', { class: 'sh-gift__mode sh-gen__name' }, card?.name ?? generalLabel(c.key, this.generals), c.key === now ? null : h('span', { class: 'sh-gen__peek', text: 'Click to pick' })),
        h('span', { class: 'sh-gift__text sh-gen__line', text: this.pickLine(i, c.key) }),
        ...(facts.length === 0 ? [] : [h('dl', { class: 'sh-gen__facts' }, ...facts.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: `${v}.` })]))]));
    });
    const detail = h('div', { class: 'sh-gen__stack', 'aria-live': 'polite' }, ...cards);
    const paint = (key: string): void => {
      cards.forEach((c, k) => { c.dataset.shown = String(choices[k]?.key === key); });
    };
    const tiles = h('div', { class: 'sh-gens__tiles', role: 'radiogroup', 'aria-label': 'Your general', style: `--n:${choices.length}` }, ...choices.map((c) => {
      const name = c.key === GENERAL_STANDARD ? c.label : this.generalName(c.key);
      const line = this.pickLine(i, c.key);
      // the tooltip says the pick's line; while the strings load a general has none yet, and the tile still says what a click does
      const b = h('button', { type: 'button', role: 'radio', class: 'sh-gentile', 'aria-checked': String(c.key === now), 'data-general': c.key, 'data-act': `you-general-${c.key}`, title: line === '' ? `Play as ${name}` : `${name}: ${line}`, onclick: () => this.change(withGeneral(this.setup, i, c.key, this.generals)) },
        name);
      b.addEventListener('pointerenter', () => paint(c.key));
      b.addEventListener('focus', () => paint(c.key));
      b.addEventListener('pointerleave', () => paint(now));
      b.addEventListener('blur', () => paint(now));
      return b;
    }));
    paint(now);
    this.generalsEl.replaceChildren(h('span', { class: 'sh-label', text: 'General' }), tiles, detail);
  }

  /** The slot's General: Standard, a general of its faction, and for an AI slot Random (drawn when the game starts, never Standard, and kept from you). Each choice says its one line. */
  private generalButton(i: number, who: string, cls?: string): HTMLButtonElement {
    const now = generalOf(this.setup, i, this.generals);
    const b = pickButton({ act: `slot-${i}-general`, label: this.generalName(now), ...(cls === undefined ? {} : { cls }), title: `General of ${who}: what ${who === 'you' ? 'you add, give up and lean towards' : 'they add, give up and lean towards'}`, onOpen: (a) => pickMenu(a, generalChoices(this.setup, i, this.generals).map((c) => {
      const line = this.pickLine(i, c.key);
      const name = c.key === GENERAL_STANDARD || c.key === GENERAL_RANDOM ? c.label : this.generalName(c.key);
      return {
        label: name, act: `general-${c.key}`, ...(line === '' ? {} : { note: line }), checked: c.key === now, title: `${who === 'you' ? 'You play' : `${who.charAt(0).toUpperCase()}${who.slice(1)} plays`} ${name}${line === '' ? '' : `: ${line}`}`,
        onSelect: () => this.change(withGeneral(this.setup, i, c.key, this.generals)),
      };
    }), 'General') });
    b.set(this.generalName(now));
    return b.el;
  }

  /** What Defensive and Aggressive give your faction, one entry per mode, yours marked; hidden for Random and for a game without modes. */
  private renderGifts(i: number, gifts: readonly ModeGift[]): void {
    const modes = this.sides.modes;
    const now = modeOf(this.setup, i, modes);
    const shown = modes.filter((m) => gifts.some((g) => g.mode === m.key));
    this.giftsEl.hidden = shown.length === 0;
    this.giftsEl.replaceChildren(...shown.map((m) => {
      const mine = gifts.filter((g) => g.mode === m.key);
      return h('div', { class: 'sh-gift', 'data-mode': m.key, 'data-on': String(m.key === now), title: mine.map((g) => g.tip).join('\n') },
        h('dt', { class: 'sh-gift__mode', text: m.label }),
        ...mine.map((g) => h('dd', { class: 'sh-gift__what' },
          h('span', { class: 'sh-gift__name', text: g.name }), g.on === null ? null : h('span', { class: 'sh-gift__on', text: `on the ${g.on}` }),
          h('span', { class: 'sh-gift__text', text: g.text }))));
    }));
  }

  private colourButton(i: number, s: SlotChoice, who: string): HTMLButtonElement {
    const color = shownColors()[s.color];
    const b = h('button', { type: 'button', class: 'sh-sw', 'data-act': `slot-${i}-colour`, title: `Colour: ${color?.name ?? ''}`, 'aria-label': `Colour of ${who}: ${color?.name ?? ''}`, 'aria-haspopup': 'menu', style: `--pc:${color?.hex ?? '#888'}` }, h('i', {}));
    b.addEventListener('click', () => pickMenu(b, shownColors().map((c, ci) => {
      const taken = this.setup.model.slots.findIndex((o, oi) => oi !== i && o.mode !== 'closed' && o.color === ci);
      return {
        label: c.name, act: `colour-${ci}`, lead: h('span', { class: 'sh-swatch', style: `background:${c.hex}` }), checked: ci === s.color, note: taken >= 0 ? `swaps with player ${taken + 1}` : undefined,
        title: `${who === 'you' ? 'You play' : `${who.charAt(0).toUpperCase()}${who.slice(1)} plays`} in ${c.name}${taken >= 0 ? `; player ${taken + 1} takes this one's colour` : ''}`,
        onSelect: () => this.change(withSlot(this.setup, i, { color: ci })),
      };
    }), 'Colour'));
    return b;
  }

  private teamButton(i: number, who: string, cls?: string): HTMLButtonElement {
    const now = this.setup.teams[i] ?? 0;
    const t = pickButton({ act: `slot-${i}-team`, label: teamLabel(now), ...(cls === undefined ? {} : { cls }), title: `Team of ${who}: players on one team are allies`, onOpen: (a) => pickMenu(a, TEAMS.map((x) => ({
      label: teamLabel(x), act: `team-${x}`, checked: x === now, title: x === 0 ? `${who === 'you' ? 'You fight' : `${who.charAt(0).toUpperCase()}${who.slice(1)} fights`} alone, against everyone` : `Put ${who} on ${teamLabel(x)}: its players are allies`,
      onSelect: () => this.change(withTeam(this.setup, i, x)),
    })), 'Team') });
    t.set(teamLabel(now));
    return t.el;
  }

  /** The slot's Mode (P5): Defensive or Aggressive, and for an AI slot also Random. Only this setup screen ever shows it: a game shows the person their own mode and nobody else's. */
  private modeButton(i: number, who: string, cls?: string): HTMLButtonElement {
    const now = modeOf(this.setup, i, this.sides.modes);
    const b = pickButton({ act: `slot-${i}-mode`, label: modeLabel(now, this.sides.modes), ...(cls === undefined ? {} : { cls }), title: `Mode of ${who}: hidden from the other players during the game`, onOpen: (a) => pickMenu(a, modeChoices(this.setup, i, this.sides.modes).map((c) => ({
      label: c.label, act: `mode-${c.key}`, ...noteOf(this.sides.note?.(c.key)), checked: c.key === now, title: `${who === 'you' ? 'You play' : `${who.charAt(0).toUpperCase()}${who.slice(1)} plays`} ${c.label}${this.sides.note?.(c.key) === undefined ? '' : `: ${this.sides.note?.(c.key) ?? ''}`}`,
      onSelect: () => this.change(withMode(this.setup, i, c.key, this.sides.modes)),
    })), 'Mode') });
    b.set(modeLabel(now, this.sides.modes));
    return b.el;
  }

  /**
   * The slot's start on the map: none (blank: a free start is drawn when the game starts), or one of the map's starts, each drawn as the preview marks it. Taking a start another
   * open player has leaves that player with none (`setSlot`), so placing one player never moves another (solar.io, 2026-12-09); on your
   * own row it does what a click on that start in the preview does.
   */
  private startButton(i: number, s: SlotChoice, who: string): HTMLButtonElement {
    const slots = this.setup.model.slots;
    const holderName = (k: number): string => (slots[k]?.mode === 'human' ? 'you' : `player ${k + 1}`);
    const now = s.start;
    const choices: (number | 'random')[] = ['random', ...Array.from({ length: this.setup.starts }, (_, k) => k + 1)];
    const title = who === 'you'
      ? 'Your start on the map, numbered as on the preview (a click on a start in the preview takes it too). Taking another player\'s start leaves them with none (blank), to place again.'
      : `Where ${who} starts on the map, numbered as on the preview. Taking another player's start leaves them with none (blank), to place again.`;
    const b = pickButton({ act: `slot-${i}-start`, label: '', cls: 'sh-startbtn sh-slot__start', title, onOpen: (a) => pickMenu(a, choices.map((n) => {
      const holder = n === 'random' ? -1 : slots.findIndex((o, k) => k !== i && o.mode !== 'closed' && o.start === n);
      return {
        label: n === 'random' ? '— None' : `Start ${n}`, act: `start-${n}`, checked: n === now,
        ...(n === 'random' ? { note: 'a free start at game start' } : holder >= 0 ? { note: `${holderName(holder)} ${slots[holder]?.mode === 'human' ? 'are' : 'is'} left with none` } : {}),
        title: n === 'random' ? `No start for ${who} yet: if none is picked, a start nobody else has is drawn when the game starts`
          : `${who === 'you' ? 'You take' : `${who.charAt(0).toUpperCase()}${who.slice(1)} takes`} start ${n}${holder >= 0 ? `; ${holderName(holder)} ${slots[holder]?.mode === 'human' ? 'are' : 'is'} left with no start` : ''}`,
        onSelect: () => this.change(withSlot(this.setup, i, { start: n })),
      };
    }), 'Start') });
    b.set(now === 'random' ? '—' : String(now));
    b.el.setAttribute('aria-label', `${who === 'you' ? 'Your start' : `Start of ${who}`}: ${now === 'random' ? 'None' : now}`);
    return b.el;
  }

  private slotRow(s: SlotChoice, i: number): HTMLElement {
    const open = s.mode !== 'closed';
    const you = s.mode === 'human';
    const color = shownColors()[s.color];
    const look = this.sideLook(s.side);
    const row = h('li', { class: `sh-slot${open ? '' : ' sh-slot--closed'}${you ? ' sh-slot--you' : ''}`, 'data-slot': String(i), 'data-faction': open ? look : undefined, style: open ? `--pc:${color?.hex ?? '#888'}` : undefined });
    const n = h('span', { class: 'sh-slot__n', text: String(i + 1) });
    if (you) {
      row.append(n, h('span', { class: 'sh-slot__who', text: 'You' }), faceOf(look, 16), h('span', { class: 'sh-slot__static', text: look === 'random' ? 'Random' : FACTION_LABEL[look] }),
        h('span', { class: 'sh-slot__static sh-slot__team', text: teamLabel(this.setup.teams[i] ?? 0) }),
        ...(this.takesGeneral(i) ? [h('span', { class: 'sh-slot__static sh-slot__mode', 'data-general': generalOf(this.setup, i, this.generals), text: this.generalName(generalOf(this.setup, i, this.generals)) })]
          : this.sides.modes.length > 0 ? [h('span', { class: 'sh-slot__static sh-slot__mode', text: modeLabel(modeOf(this.setup, i, this.sides.modes), this.sides.modes) })] : []),
        this.startButton(i, s, 'you'), this.colourButton(i, s, 'you'));
      return row;
    }
    const who = pickButton({ act: `slot-${i}-who`, label: slotLabel(s.mode), title: 'Who plays this start', onOpen: (a) => pickMenu(a, SLOT_CHOICES.filter((c) => c.mode !== 'human').map((c) => ({
      label: c.label, act: `who-${c.mode}`, checked: c.mode === s.mode, title: c.mode === 'closed' ? 'Nobody plays this start' : `A computer player at ${c.label.replace(/ AI$/, '')} takes this start`,
      onSelect: () => this.change(withSlot(this.setup, i, { mode: c.mode as SlotMode })),
    })), 'Player') });
    who.set(slotLabel(s.mode));
    if (!open) {
      row.append(n, who.el, h('span', { class: 'sh-slot__note', text: 'Open slot. Pick an AI level to add a player here.' }));
      return row;
    }
    const faction = pickButton({ act: `slot-${i}-faction`, label: FACTION_LABEL[look], title: `Faction of player ${i + 1}`, onOpen: (a) => pickMenu(a, [...this.sides.keys, 'random'].map((k) => {
      const l = this.sideLook(k);
      return {
        label: k === 'random' ? 'Random' : this.sides.label(k), act: `faction-${k}`, lead: h('span', { class: 'sh-pick__emblem', 'data-faction': l }, emblem(l, 16)), checked: k === s.side,
        title: k === 'random' ? `Player ${i + 1} plays a faction drawn when the game starts` : `Player ${i + 1} plays ${this.sides.label(k)}`, onSelect: () => this.change(withSlot(this.setup, i, { side: k })),
      };
    }), 'Faction') });
    faction.set(FACTION_LABEL[look], h('span', { class: 'sh-pick__emblem', 'data-faction': look }, emblem(look, 15)));
    row.append(n, who.el, faceOf(look, 16), faction.el, this.teamButton(i, `player ${i + 1}`, 'sh-slot__team'),
      ...(this.takesGeneral(i) ? [this.generalButton(i, `player ${i + 1}`, 'sh-slot__mode')] : this.sides.modes.length > 0 ? [this.modeButton(i, `player ${i + 1}`, 'sh-slot__mode')] : []),
      this.startButton(i, s, `player ${i + 1}`), this.colourButton(i, s, `player ${i + 1}`));
    return row;
  }

  private renderSides(): void {
    const sides = sidesOf(this.setup);
    this.verdict.textContent = sides.verdict.text;
    this.verdict.dataset.tone = sides.verdict.ok ? 'ok' : 'bad';
    this.sidesEl.replaceChildren(...sides.groups.map((g) => h('div', { class: 'sh-side' },
      h('span', { class: 'sh-label', text: g.label }),
      h('ul', {}, ...g.slots.map((i) => {
        const s = this.setup.model.slots[i] as SlotChoice;
        const look = this.sideLook(s.side);
        return h('li', { style: `--pc:${shownColors()[s.color]?.hex ?? '#888'}` }, h('i', { class: 'sh-sq' }), faceOf(look, 14),
          h('b', { text: s.mode === 'human' ? 'You' : slotLabel(s.mode) }), h('span', { text: look === 'random' ? 'Random' : FACTION_LABEL[look] }));
      })))));
  }

  // ── start

  private paintGo(): void {
    const bad = setupProblems(this.setup);
    const mapBad = this.failure !== null;
    this.go.disabled = bad.length > 0 || mapBad || this.openOnCore || this.noPick;
    setTip(this.go, this.openOnCore ? 'The maps are still loading' : this.noPick ? 'Choose one of your maps, or a map on another tab' : mapBad ? 'This map cannot be played: choose another' : bad.length > 0 ? `Cannot start yet. ${bad.join(' ')}` : START_TIP, 'Enter');
    this.status.textContent = this.noPick ? 'Choose a map.' : mapBad ? 'Choose another map.' : this.openOnCore ? 'Loading the maps…' : '';
    this.status.dataset.tone = this.openOnCore ? 'wait' : 'warn';
    this.status.hidden = this.status.textContent === '';
  }

  private async submit(): Promise<void> {
    if (setupProblems(this.setup).length > 0 || this.failure !== null || this.openOnCore || this.noPick) { this.paintGo(); return; }
    // a generated map still being made: wait for it rather than make it twice
    if (this.current === null && this.runner.busy) { this.go.disabled = true; await this.runner.flush(); this.paintGo(); if (this.failure !== null) return; }
    this.act.start(this.setup, this.current);
  }

  /** The map's state for QA: generating, ready (with its logic hash) or failed. */
  get mapReport(): { key: string; ready: boolean; failure: string | null; logicHash: string | null; starts: number } {
    return { key: mapKey(this.setup.map), ready: this.current !== null, failure: this.failure, logicHash: this.current?.logicHash ?? null, starts: this.setup.starts };
  }
}

const START_TIP = 'Start the game with these players on this map';
const CUSTOM_STAGE = -1;
/** The "Start at" choices: a new game, the three stages, and a number of minutes of one's own. */
const STAGE_CHOICES: readonly { value: number; label: string; title: string }[] = [
  { value: 0, label: 'New game', title: 'Start from the beginning.' },
  ...STAGES.map((st) => ({ value: st.minutes, label: `${st.label} ${st.minutes}:00`, title: `Start ${st.minutes} minutes into the game, your base and army already built.` })),
  { value: CUSTOM_STAGE, label: 'Custom', title: 'Start at a minute of your choosing.' },
];
export const stageChoice = (stage: number | null): number => (stage === null ? 0 : STAGES.some((st) => st.minutes === stage) ? stage : CUSTOM_STAGE);

/** The line under the "Start at" choices. */
export function stageHint(stage: number | null): string {
  return stage === null ? 'The match starts from the first minute.'
    : `The match is played ahead to ${stage}:00 with an AI on your side, then you take over. It takes from a few seconds to a minute or more, longer for later stages and more players.`;
}

/** The map facts' objectives: "8 objectives", "1 objective", "No objectives"; nothing while the map is not made. */
export function objectivesLabel(n: number | null): string | null {
  return n === null ? null : n === 0 ? 'No objectives' : n === 1 ? '1 objective' : `${n} objectives`;
}

/** What a Build queue choice means, for the line under the choices. Original is each building's own limit: 9 on every one of the 2050 rules' (`maxQueueEntries`), as in the original game. */
export function queueHint(limit: number | null): string {
  return `Each building can line up ${limit ?? 9} units.`;
}

/** What a No rush choice means, for the line under the choices and each choice's tooltip: only the AI players are held back. */
export function noRushHint(minutes: number | null): string {
  return minutes === null ? 'AI players may attack at any time.' : `AI players will not attack for the first ${minutes === 1 ? 'minute' : `${minutes} minutes`}. You can.`;
}
