// The finale's screens (docs/plans/campaign-act4.md section 3, unit E3) on a stub finale shaped like F Restore (its real file is MF's): the Side picker in the briefing and the
// briefing redrawn as the side picked (its brief, its briefer, its General choices, its allies), the pick reaching the setup's slots, the `MissionStart` and Restart; the win's
// debrief as that side's, the allies and "Campaign complete" on the result card, the side saved with the win, and the board closing on the campaign's complete. The stub is
// Landfall's file with the finale's players (you pick Argent, Kiln or Fray; the two sides not picked are allied AIs; the Null Directive is the enemy) and words of its own.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileMission } from '@threat-command/packs';
import type { MissionDoc, MissionStart } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { chooseContentSet } from '../../src/content/games';
import { helpBook } from '../../src/help/helpBook';
import { BUTTON_SELECTOR } from '../../src/ui/tooltip';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { MISSIONS, campaignWords, missionOf } from '../../src/ui/theme2050/campaign/content';
import type { CampaignWords } from '../../src/ui/theme2050/campaign/content';
import {
  alliesOf, briefingSide, campaignFinaleOf, difficultyLine, missionLinkOf, picksSide, sideChoices, sideDoc, sidesOf,
} from '../../src/ui/theme2050/campaign/model';
import { emptyCampaign, withWin } from '../../src/ui/theme2050/campaign/store';
import type { CampaignStore } from '../../src/ui/theme2050/campaign/store';
import { FakeElement, installFakeDom } from './fakeDom';

// F Restore as the plan writes it (section 2, F): slot 1 is you, faction "pick"; slots 2 and 3 are the two sides not picked, in the order of `sides`, allied on team 1 (per-side
// `players` entries with `side` lists); the Null Directive AI is slot 4 on team 2. Each side has its own opening line (a side-only `say` trigger), so its briefer is its own.
const fixture = vi.hoisted(() => ({
  restore: (landfall: MissionDoc): MissionDoc => {
    const ally = { easy: 'normal', normal: 'normal', hard: 'easy' } as const;
    const ai = (slot: 2 | 3, faction: string, start: number, side: string[]) => ({ slot, kind: 'ai' as const, faction, general: 'standard', start, team: 1, level: ally, side });
    return {
      ...landfall, id: 'restore-stub', number: 'F', act: 5, words: 'restore-stub', map: { core: 'coldwater' }, sides: ['argent', 'kiln', 'fray'],
      players: [
        { slot: 1, kind: 'human', faction: 'pick', general: 'pick', start: 1, team: 1 },
        ai(2, 'kiln', 2, ['argent']), ai(2, 'argent', 2, ['kiln', 'fray']),
        ai(3, 'fray', 6, ['argent', 'kiln']), ai(3, 'kiln', 6, ['fray']),
        { slot: 4, kind: 'ai', faction: 'null-directive', general: 'standard', start: 4, team: 2, level: { easy: 'easy', normal: 'normal', hard: 'hard' } },
      ],
      units: [], teams: [], timers: [],
      objectives: [{ id: 'core', kind: 'primary', start: 'active' }],
      triggers: [
        { id: 'argentIntro', side: ['argent'], when: [{ type: 'time', atLeast: 2 }], do: [{ type: 'say', line: 'argent' }] },
        { id: 'kilnIntro', side: ['kiln'], when: [{ type: 'time', atLeast: 2 }], do: [{ type: 'say', line: 'kiln' }] },
        { id: 'frayIntro', side: ['fray'], when: [{ type: 'time', atLeast: 2 }], do: [{ type: 'say', line: 'fray' }] },
        { id: 'won', when: [{ type: 'playerDefeated', player: 4 }], do: [{ type: 'objective', id: 'core', state: 'complete' }, { type: 'end', result: 'win' }] },
        { id: 'lost', when: [{ type: 'playerDefeated', player: 1 }], do: [{ type: 'end', result: 'lose' }] },
      ],
    } as MissionDoc;
  },
  words: [
    '---', 'kind: cards', '---', '', '# Restore (test words)', '',
    '## restore-stub.brief', 'kicker: Mission F', 'title: Restore', 'Three sides stand on the same ground.', '',
    '## restore-stub.brief.kiln', 'kicker: Mission F', 'title: Restore', 'Kiln goes in first and hot, with Argent and Fray on its flanks.', '',
    '## restore-stub.objective.core', 'kicker: Primary', 'title: Break the core guard', 'Destroy the Null Directive.', '',
    '## restore-stub.say.argent', 'kicker: halloran', 'title: Commander Halloran', 'Argent takes the centre.', '',
    '## restore-stub.say.kiln', 'kicker: ostrow', 'title: Ostrow', 'Kiln takes the centre.', '',
    '## restore-stub.say.fray', 'kicker: ardel', 'title: Ardel', 'Fray takes the centre.', '',
    '## restore-stub.debrief.win', 'kicker: Mission complete', 'title: The core is open', 'The three sides walk in together.', '',
    '## restore-stub.debrief.win.kiln', 'kicker: Mission complete', 'title: Kiln holds the core', 'The foundry crews put the grid back by hand.', '',
    '## restore-stub.debrief.lose', 'kicker: Mission failed', 'title: The core sealed', 'MERIDIAN closed the doors.', '',
  ].join('\n'),
}));
vi.mock('../../src/ui/theme2050/campaign/content', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ui/theme2050/campaign/content')>();
  const { HelpBook } = await import('@threat-command/client/ui/helpModel');
  const { defaultKeyLabels, rulesLookup, withVictoryRules } = await import('../../src/help/helpBook');
  const list = [...real.MISSIONS.filter((m) => m.id !== 'restore'), fixture.restore(real.missionOf('landfall') as MissionDoc)];
  const own = new HelpBook([{ id: 'campaign/restore-stub', text: fixture.words }], { rules: withVictoryRules(rulesLookup({})), keys: defaultKeyLabels() });
  class Words extends real.CampaignWords { override card(key: string) { return own.card(key) ?? super.card(key); } }
  return {
    ...real, MISSIONS: list, missionOf: (id: string, l: readonly MissionDoc[] = list) => real.missionOf(id, l), actsOf: (l: readonly MissionDoc[] = list) => real.actsOf(l),
    campaignWords: async (...a: Parameters<typeof real.campaignWords>) => new Words((await real.campaignWords(...a)).book),
  };
});

let words: CampaignWords;
beforeAll(async () => { await helpBook(); words = await campaignWords(); }, 30000);

const restore = (): MissionDoc => { const d = missionOf('restore-stub'); if (d === undefined) throw new Error('no stub finale'); return d; };
const at = (root: FakeElement, act: string): FakeElement => { const b = root.querySelector(`[data-act="${act}"]`); if (b === null) throw new Error(`no ${act}`); return b; };

/** The controls under `root` the tooltip layer counts as buttons (ui/tooltip.ts `BUTTON_SELECTOR`, as tooltips.test.ts reads it) that have no `title`. */
function untipped(root: FakeElement): string[] {
  const tests = BUTTON_SELECTOR.split(',').map((s) => s.trim()).map((sel) => {
    const [, tag, attr, value] = /^([a-z]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(sel) ?? [];
    return (e: FakeElement): boolean => (tag === '' || e.tagName.toLowerCase() === tag) && (attr === undefined || (value === undefined ? e.getAttribute(attr) !== null : e.getAttribute(attr) === value));
  });
  const out: string[] = [];
  const walk = (e: FakeElement): void => {
    for (const c of e.children) {
      if (c.tagName !== '#text' && tests.some((t) => t(c)) && (c.getAttribute('title') ?? '').trim() === '') out.push(`${c.tagName}[${c.getAttribute('data-act') ?? c.className}]`);
      walk(c);
    }
  };
  walk(root);
  return out;
}

describe('the side pick, as data', () => {
  it('only a mission with two or more sides lets you pick; the choices are its sides in order, each with its look and its line', () => {
    expect([picksSide(restore()), picksSide(missionOf('landfall') as MissionDoc), picksSide({ sides: ['kiln'] })]).toEqual([true, false, false]);
    expect(sideChoices(restore(), (k) => `${k} line`)).toEqual([
      { key: 'argent', faction: 'argent', name: 'Argent', line: 'argent line' },
      { key: 'kiln', faction: 'kiln', name: 'Kiln', line: 'kiln line' },
      { key: 'fray', faction: 'fray', name: 'Fray', line: 'fray line' },
    ]);
    expect(sideChoices(missionOf('landfall') as MissionDoc, () => 'x')).toEqual([]);
  });

  it('the briefing opens on the first preferred side the mission offers (the link\'s, the last played, the best win\'s), else its first; none without a pick', () => {
    expect(briefingSide(restore(), 'fray', 'kiln')).toBe('fray');
    expect(briefingSide(restore(), 'null-directive', null, 'kiln')).toBe('kiln');
    expect(briefingSide(restore())).toBe('argent');
    expect(briefingSide(missionOf('landfall') as MissionDoc, 'kiln')).toBeNull();
  });

  it('a side\'s mission is the projection compileMission makes: you as that side, the other two allied, its own lines; no side list left', () => {
    const kiln = sideDoc(restore(), 'kiln');
    expect(kiln.players.map((p) => `${p.slot}:${p.kind}:${p.faction}:team${p.team}`)).toEqual(['1:human:kiln:team1', '2:ai:argent:team1', '3:ai:fray:team1', '4:ai:null-directive:team2']);
    expect(kiln.triggers.map((t) => t.id)).toEqual(['kilnIntro', 'won', 'lost']);
    expect(JSON.stringify(kiln)).not.toMatch(/"side":/);
    expect(compileMission(kiln, 'normal', 'ironclad')).toEqual(compileMission(restore(), 'normal', 'ironclad', 'kiln'));
    // an unknown side plays as the first; a mission with no pick is left as it is
    expect(sideDoc(restore(), 'null-directive').players[0]?.faction).toBe('argent');
    const landfall = missionOf('landfall') as MissionDoc;
    expect(sideDoc(landfall, 'kiln')).toBe(landfall);
  });

  it('the words name the allies: the sides line, the result card\'s list, and the difficulty line with the allies\' level', () => {
    expect(sidesOf(restore())).toBe('Argent, Kiln or Fray against Null Directive');
    expect(sidesOf(sideDoc(restore(), 'kiln'))).toBe('Kiln with Argent and Fray against Null Directive');
    expect(sidesOf(missionOf('landfall') as MissionDoc)).toBe('Argent against Kiln');
    expect(alliesOf(sideDoc(restore(), 'fray'))).toEqual(['Argent', 'Kiln']);
    expect(alliesOf(missionOf('landfall') as MissionDoc)).toEqual([]);
    expect(difficultyLine(sideDoc(restore(), 'kiln'), 'normal')).toBe('Null Directive plays as a Medium AI. Argent and Fray fight beside you as Medium AIs.');
    expect(difficultyLine(sideDoc(restore(), 'kiln'), 'hard')).toBe('Null Directive plays as a Hard AI. Argent and Fray fight beside you as Easy AIs.');
    expect(difficultyLine(missionOf('landfall') as MissionDoc, 'normal')).toBe('Kiln plays as a Medium AI.');
  });

  it('the words read the side\'s own brief and win debrief first, then the shared ones; a loss is the same for every side', () => {
    const doc = restore();
    expect(words.brief(doc, 'kiln')?.text).toBe('Kiln goes in first and hot, with Argent and Fray on its flanks.');
    expect(words.brief(doc, 'fray')?.text).toBe('Three sides stand on the same ground.');
    expect(words.debrief(doc, 'win', 'kiln')?.title).toBe('Kiln holds the core');
    expect(words.debrief(doc, 'win', 'argent')?.title).toBe('The core is open');
    expect(words.debrief(doc, 'lose', 'kiln')?.title).toBe('The core sealed');
  });

  it('the campaign\'s last mission is the last act\'s finale, or its only mission; an act still being written never closes the campaign', () => {
    expect(words.lastAct()).toBe(5);
    expect(campaignFinaleOf(MISSIONS, words.lastAct())?.id).toBe('restore-stub');
    expect(campaignFinaleOf(MISSIONS.filter((m) => m.id !== 'restore-stub'), 5)).toBeNull();
    expect(campaignFinaleOf(MISSIONS, null)).toBeNull();
    // two missions of the last act with no finale yet: not complete on either
    expect(campaignFinaleOf([restore(), { ...restore(), id: 'other' }], 5)).toBeNull();
    expect(words.campaignComplete()).toEqual({ kicker: 'Campaign complete', title: 'The grid is back', text: 'The load is shared again, and the lamps in the Marches stay on.' });
  });

  it('`&side=` is read lower-cased beside the rest of the link, and only when given', () => {
    expect(missionLinkOf(new URLSearchParams('mission=restore-stub&general=ironclad&side=Kiln'))).toEqual({ id: 'restore-stub', difficulty: null, general: 'ironclad', side: 'kiln' });
    expect(missionLinkOf(new URLSearchParams('mission=restore-stub&side='))).toEqual({ id: 'restore-stub', difficulty: null, general: null });
  });
});

describe('the shell with the finale', () => {
  const hash = 'a'.repeat(64);
  type Started = { slots: { kind: string; faction: string; difficulty?: string | null; start: number; team?: number; general?: string }[]; mission?: MissionStart };
  let dom: ReturnType<typeof installFakeDom>;
  const store = (): Pick<Storage, 'getItem' | 'setItem'> & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
  };
  beforeEach(() => {
    dom = installFakeDom();
    Object.assign(document, { getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: () => 0, clearInterval: vi.fn(), matchMedia: () => ({ matches: true }), innerWidth: 1280, innerHeight: 720 });
    vi.stubGlobal('localStorage', store());
    vi.stubGlobal('ResizeObserver', class { observe(): void {} });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });
  afterEach(() => { setActiveContentSet(null); dom.restore(); vi.unstubAllGlobals(); });

  function rig(progress: CampaignStore = emptyCampaign()) {
    localStorage.setItem('gen.2050.campaign', JSON.stringify(progress));
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    setActiveContentSet(content);
    configureSides([
      ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
      ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }], ['null-directive', { faction: 'u2050.FactionNullDirective', label: 'Null Directive', family: 'null-directive' }],
    ]);
    const started: Started[] = [];
    const app = {
      content, uiHost: { bridge: { state: () => ({ tick: 0 }) } }, controlBar: { radarCanvasEl: {}, coach: new Set<string>() as ReadonlySet<string> }, pendingStart: null as unknown,
      eventTap: null as ((e: SimEvent, v: number, o: (x: number) => number | undefined) => void) | null, client: { store: { cur: new Map(), prev: new Map() } },
      beginRulesSkirmishOn: vi.fn(async (_s: unknown, _id: unknown, _p: unknown, setup: unknown) => { const { progress: _p2, ...rest } = setup as { progress?: unknown }; started.push(structuredClone(rest) as Started); }),
      setCameraPose: vi.fn(), setCoachMarks: vi.fn(), centerCamera: vi.fn(), hud: { say: vi.fn(), root: new FakeElement('div') },
    };
    const starts: [number, number, number][] = [[800, 800, 0], [800, 4000, 0], [4000, 4000, 0], [4000, 800, 0], [2400, 800, 0], [2400, 4000, 0]];
    const maps = {
      coreSlugs: () => ['redcut', 'coldwater'],
      coreMeta: async (id: string) => ({ id, title: id === 'coldwater' ? 'Coldwater' : 'Redcut Quarry', players: 6, sizeClass: 'M' }),
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 'coldwater', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'Coldwater', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: starts, objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'u2050.SupplyDock', expansion: 'u2050.SupplyDock' } }),
    };
    const shell = new Shell2050(app as never, {} as never, { maps, skinPack: () => ({}), storage: store() } as never);
    shell.state = 'menu';
    return { shell, app, started };
  }
  async function start(r: ReturnType<typeof rig>, general: string | null, side?: string, difficulty: 'easy' | 'normal' | 'hard' = 'easy'): Promise<void> {
    vi.useFakeTimers();
    try { await r.shell.startMission('restore-stub', difficulty, general, side); } finally { vi.useRealTimers(); }
  }
  const score = (r: ReturnType<typeof rig>, outcome: 'victory' | 'defeat', tick = 9000): void =>
    (r.shell as unknown as { showScore(o: string, t: number, x: unknown[], c?: string): void }).showScore(outcome, tick, [], 'mission');
  const restart = async (r: ReturnType<typeof rig>): Promise<void> => {
    vi.useFakeTimers();
    try { at(r.shell.missionPanel.el as unknown as FakeElement, 'mission-restart').fire('click'); await vi.advanceTimersByTimeAsync(1000); } finally { vi.useRealTimers(); }
  };
  const pick = (b: FakeElement, side: string): void => (b.querySelector(`[data-side="${side}"]`) as FakeElement).fire('click');
  const radios = (b: FakeElement): string[] => b.querySelectorAll('.cp-sidecard').map((c) => `${c.getAttribute('data-side')}:${c.getAttribute('aria-checked')}:${c.getAttribute('tabindex')}`);

  it('the briefing opens with the Side picker first: three radio cards in their factions\' looks, every one titled; the rest is the first side\'s', async () => {
    const r = rig();
    await r.shell.openBriefing('restore-stub');
    const b = r.shell.briefing.el as unknown as FakeElement;
    expect(b.hidden).toBe(false);
    const picker = b.querySelector('.cp-side') as FakeElement;
    expect(b.querySelector('.cp-brief__body')?.children[0]).toBe(picker);
    expect(picker.querySelector('.sh-section-title')?.textContent).toBe('Side');
    expect(picker.querySelector('.cp-sides')?.getAttribute('role')).toBe('radiogroup');
    expect(radios(b)).toEqual(['argent:true:0', 'kiln:false:-1', 'fray:false:-1']);
    expect(b.querySelectorAll('.cp-sidecard').map((c) => `${c.getAttribute('role')}|${c.getAttribute('data-faction')}|${c.querySelector('.cp-sidecard__name')?.textContent}|${c.getAttribute('title')}`)).toEqual([
      'radio|argent|Argent|Play this mission as Argent', 'radio|kiln|Kiln|Play this mission as Kiln', 'radio|fray|Fray|Play this mission as Fray',
    ]);
    expect(untipped(b)).toEqual([]);
    expect(r.shell.briefing.side).toBe('argent');
    expect(b.dataset['side']).toBe('argent');
    expect(b.dataset['faction']).toBe('argent');
    expect(b.querySelector('.cp-brief__kicker')?.textContent).toBe('Act 5: Restore · Mission F');
    expect(b.querySelector('.cp-brief__sub')?.textContent).toBe('Coldwater · You play Argent with Kiln and Fray against Null Directive');
    expect(b.querySelector('.cp-brief__text')?.textContent).toBe('Three sides stand on the same ground.');
    expect(b.querySelector('.cp-brief__name')?.textContent).toBe('Commander Ines Halloran');
    expect((b.querySelector('.cp-gen') as FakeElement).querySelectorAll('.ed-seg__item').map((x) => x.getAttribute('data-value'))).toEqual(['standard', 'skyward', 'hardlight', 'netrunner']);
  });

  it('picking Kiln redraws the briefing as Kiln\'s (its brief, its briefer, its allies, its generals); Start mission carries the side and the Kiln general', async () => {
    const r = rig();
    await r.shell.openBriefing('restore-stub', 'normal');
    const b = r.shell.briefing.el as unknown as FakeElement;
    pick(b, 'kiln');
    expect(r.shell.briefing.side).toBe('kiln');
    expect(radios(b)).toEqual(['argent:false:-1', 'kiln:true:0', 'fray:false:-1']);
    expect(b.dataset['faction']).toBe('kiln');
    expect(b.querySelector('.cp-brief__sub')?.textContent).toBe('Coldwater · You play Kiln with Argent and Fray against Null Directive');
    expect(b.querySelector('.cp-brief__text')?.textContent).toBe('Kiln goes in first and hot, with Argent and Fray on its flanks.');
    expect(b.querySelector('.cp-brief__name')?.textContent).toBe('Foreman-General Brask Ostrow');
    expect(b.querySelector('.cp-brief__from')?.getAttribute('data-faction')).toBe('kiln');
    expect(b.querySelectorAll('.cp-diff__line').map((l) => l.textContent)).toContain('Null Directive plays as a Medium AI. Argent and Fray fight beside you as Medium AIs.');
    // the difficulty stays where it was through the side change
    expect(r.shell.briefing.difficulty).toBe('normal');
    const gen = b.querySelector('.cp-gen') as FakeElement;
    expect(gen.querySelectorAll('.ed-seg__item').map((x) => x.getAttribute('data-value'))).toEqual(['standard', 'ironclad', 'host', 'firestorm']);
    (gen.querySelector('[data-value="ironclad"]') as FakeElement).fire('click');
    expect(at(b, 'briefing-start').getAttribute('title')).toBe('Start mission F, Restore, on Normal, as Kiln with the Ironclad general');
    expect(untipped(b)).toEqual([]);
    const go = vi.spyOn(r.shell, 'startMission').mockResolvedValue();
    at(b, 'briefing-start').fire('click');
    expect(go).toHaveBeenCalledWith('restore-stub', 'normal', 'ironclad', 'kiln');
  });

  it('the arrow keys move the pick round the group; a general the new side does not have goes back to Standard', async () => {
    const r = rig();
    await r.shell.openBriefing('restore-stub', null, 'hardlight');
    const b = r.shell.briefing.el as unknown as FakeElement;
    expect(r.shell.briefing.general).toBe('hardlight');
    const key = (k: string): void => (b.querySelector('.cp-sides') as FakeElement).fire('keydown', { key: k, preventDefault: vi.fn() });
    key('ArrowRight');
    expect(r.shell.briefing.side).toBe('kiln');
    expect(r.shell.briefing.general).toBe('standard');
    key('ArrowDown');
    expect(r.shell.briefing.side).toBe('fray');
    key('ArrowRight');
    expect(r.shell.briefing.side).toBe('argent');
    key('ArrowLeft');
    expect(r.shell.briefing.side).toBe('fray');
    key('Enter');
    expect(r.shell.briefing.side).toBe('fray');
    expect(b.querySelector('.cp-brief__name')?.textContent).toBe('Juno "Splice" Ardel');
  });

  it('a link\'s side opens the briefing on it; a side the mission does not offer opens on its first', async () => {
    const r = rig();
    await r.shell.openBriefing('restore-stub', null, null, 'fray');
    expect(r.shell.briefing.side).toBe('fray');
    await r.shell.openBriefing('restore-stub', null, null, 'null-directive');
    expect(r.shell.briefing.side).toBe('argent');
    // a mission with no pick has no picker and no side
    await r.shell.openBriefing('landfall');
    expect((r.shell.briefing.el as unknown as FakeElement).querySelector('.cp-side')).toBeNull();
    expect(r.shell.briefing.side).toBeNull();
  });

  it('Kiln and a Kiln general: slot 1 plays Kiln with Ironclad, Argent and Fray are allied AIs on its team, the Null Directive alone against; the MissionStart and the run carry the side', async () => {
    const r = rig();
    await start(r, 'ironclad', 'kiln', 'normal');
    expect(r.shell.lastError).toBeNull();
    const s = r.started[0] as Started;
    expect(s.slots.map((x) => ({ kind: x.kind, faction: x.faction, difficulty: x.difficulty ?? null, start: x.start, team: x.team, general: x.general }))).toEqual([
      { kind: 'human', faction: 'u2050.FactionKiln', difficulty: null, start: 1, team: 1, general: 'ironclad' },
      { kind: 'ai', faction: 'u2050.FactionArgent', difficulty: 'normal', start: 2, team: 1, general: 'standard' },
      { kind: 'ai', faction: 'u2050.FactionFray', difficulty: 'normal', start: 6, team: 1, general: 'standard' },
      { kind: 'ai', faction: 'u2050.FactionNullDirective', difficulty: 'normal', start: 4, team: 2, general: 'standard' },
    ]);
    expect(s.mission?.side).toBe('kiln');
    expect(s.mission?.general).toBe('ironclad');
    expect(s.mission?.mission).toEqual(compileMission(restore(), 'normal', 'ironclad', 'kiln'));
    expect((r.app.pendingStart as { mission?: MissionStart }).mission?.side).toBe('kiln');
    expect(r.shell.last?.run).toEqual({ kind: 'mission', id: 'restore-stub', difficulty: 'normal', general: 'ironclad', side: 'kiln' });
    // the panel is Kiln's: its look, and the comms the Kiln line opens
    const p = r.shell.missionPanel.el as unknown as FakeElement;
    r.app.eventTap?.({ type: 'missionSay', tick: 60, line: 'kiln' } as SimEvent, 1, () => undefined);
    expect(p.querySelector('.cp-comms__name')?.textContent).toBe('Ostrow');
  });

  it('the win: Kiln\'s debrief, "Campaign complete" over it, the side and the allies; the win is saved with the side, and the board closes on the campaign', async () => {
    const r = rig();
    await start(r, 'ironclad', 'kiln');
    score(r, 'victory', 9000);
    const p = r.shell.missionPanel.el as unknown as FakeElement;
    expect(p.dataset['result']).toBe('won');
    const card = p.querySelector('.cp-result') as FakeElement;
    expect(card.getAttribute('data-campaign-complete')).toBe('1');
    expect(card.getAttribute('data-act-complete')).toBeNull();
    expect(card.getAttribute('data-faction')).toBe('kiln');
    expect(card.querySelector('.cp-result__actkicker')?.textContent).toBe('Campaign complete');
    expect(card.querySelector('.cp-result__campaigntitle')?.textContent).toBe('The grid is back');
    expect(card.querySelector('.cp-result__title')?.textContent).toBe('Kiln holds the core');
    expect(card.querySelector('.cp-result__text')?.textContent).toBe('The foundry crews put the grid back by hand.');
    expect(card.querySelector('[data-fact="side"]')?.textContent).toBe('SideKiln');
    expect(card.querySelector('[data-fact="allies"]')?.textContent).toBe('AlliesArgent and Fray');
    expect(at(p, 'mission-campaign').getAttribute('title')).toBe('Leave this game for the campaign screen, where the campaign now shows complete. Your result is saved.');
    expect(untipped(p)).toEqual([]);
    expect(JSON.parse(localStorage.getItem('gen.2050.campaign') ?? '{}').missions?.['restore-stub']).toMatchObject({ done: true, difficulty: 'easy', bestTime: 300, side: 'kiln' });
    at(p, 'mission-campaign').fire('click');
    const c = r.shell.campaign.el as unknown as FakeElement;
    await vi.waitFor(() => expect(c.querySelector('.cp-done')).not.toBeNull());
    const done = c.querySelector('.cp-done') as FakeElement;
    expect(c.querySelector('.cp-done')).toBe(c.querySelector('section'));
    expect(done.getAttribute('data-faction')).toBe('kiln');
    expect(done.querySelector('.cp-done__kicker')?.textContent).toBe('Campaign complete');
    expect(done.querySelector('.cp-done__title')?.textContent).toBe('The grid is back');
    expect(done.querySelector('.cp-done__text')?.textContent).toBe('The load is shared again, and the lamps in the Marches stay on.');
    expect(done.querySelector('.cp-done__result')?.textContent).toBe('Won as Kiln on Easy in 5:00');
    const act5 = c.querySelector('[data-act-number="5"]') as FakeElement;
    expect(act5.getAttribute('data-complete')).toBe('1');
    expect(act5.querySelector('.cp-act__more')).toBeNull();
    const fin = c.querySelector('[data-mission="restore-stub"]') as FakeElement;
    expect(fin.getAttribute('data-faction')).toBe('kiln');
    expect(fin.querySelector('.cp-card__best')?.textContent).toBe('BestEasy · 5:00 · as Kiln');
  });

  it('before the win the board has no close, and the finale\'s card offers the three sides with no faction of its own', async () => {
    const r = rig();
    await r.shell.openCampaign();
    const c = r.shell.campaign.el as unknown as FakeElement;
    expect(c.querySelector('.cp-done')).toBeNull();
    const fin = c.querySelector('[data-mission="restore-stub"]') as FakeElement;
    expect(fin.getAttribute('data-faction')).toBeNull();
    expect(fin.querySelector('.cp-card__name')?.textContent).toBe('Restore');
    expect(fin.textContent).toContain('Argent, Kiln or Fray against Null Directive');
    expect((c.querySelector('[data-act-number="5"]') as FakeElement).querySelector('.cp-act__more')).toBeNull();
  });

  it('a loss: the shared debrief, no "Campaign complete", nothing saved; Restart plays the same side and general again', async () => {
    const r = rig();
    await start(r, 'host', 'kiln', 'hard');
    score(r, 'defeat', 3000);
    const p = r.shell.missionPanel.el as unknown as FakeElement;
    expect(p.querySelector('.cp-result')?.getAttribute('data-campaign-complete')).toBeNull();
    expect(p.querySelector('.cp-result__campaign')).toBeNull();
    expect(p.querySelector('.cp-result__title')?.textContent).toBe('The core sealed');
    expect(p.querySelector('[data-fact="side"]')?.textContent).toBe('SideKiln');
    expect(JSON.parse(localStorage.getItem('gen.2050.campaign') ?? '{}').missions).toEqual({});
    await restart(r);
    expect(r.started).toHaveLength(2);
    expect(r.started[1]?.mission?.side).toBe('kiln');
    expect(r.started[1]?.slots[0]).toMatchObject({ faction: 'u2050.FactionKiln', general: 'host' });
    expect(r.started[1]?.mission?.difficulty).toBe('hard');
  });

  it('back to the briefing after a game, it opens on the side and general just played; with only a saved win, on the side that won it, which says Won', async () => {
    const r = rig();
    await start(r, 'firestorm', 'kiln');
    score(r, 'defeat');
    await r.shell.openBriefing('restore-stub');
    expect([r.shell.briefing.side, r.shell.briefing.general]).toEqual(['kiln', 'firestorm']);
    const fresh = rig(withWin(emptyCampaign(), 'restore-stub', 'normal', 1500, 1, 'fray'));
    await fresh.shell.openBriefing('restore-stub');
    const b = fresh.shell.briefing.el as unknown as FakeElement;
    expect(fresh.shell.briefing.side).toBe('fray');
    expect(b.querySelectorAll('.cp-sidecard__won').map((t) => t.parentElement?.parentElement?.getAttribute('data-side'))).toEqual(['fray']);
    expect((b.querySelector('[data-side="fray"]') as FakeElement).getAttribute('title')).toBe('Play this mission as Fray. Your best win was as Fray');
    expect(b.querySelectorAll('.cp-tag--done').find((t) => !t.classList.contains('cp-sidecard__won'))?.getAttribute('title')).toBe('You won this mission on Normal in 25:00 as Fray');
  });

  it('winning another mission says nothing of the campaign', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.startMission('landfall', 'easy'); } finally { vi.useRealTimers(); }
    score(r, 'victory');
    const p = r.shell.missionPanel.el as unknown as FakeElement;
    expect(p.querySelector('.cp-result__campaign')).toBeNull();
    expect(p.querySelector('[data-fact="side"]')).toBeNull();
    expect(p.querySelector('[data-fact="allies"]')).toBeNull();
    expect(r.shell.last?.run).toEqual({ kind: 'mission', id: 'landfall', difficulty: 'easy' });
  });
});
