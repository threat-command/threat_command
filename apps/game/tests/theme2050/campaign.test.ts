// The campaign's screens and their model (docs/plans/campaign.md sections 4 and 6, WU B2): the words of 1.1 as the screens read them, the panel's objectives (a hidden one never
// listed, the primary ones first), the setup a mission starts with, the difficulty the briefing opens on, the `?mission=` link, the progress store (a damaged value is nothing
// played; a round trip keeps it), the run that drives the panel from the sim's mission view and events, and the screens themselves on the stand-in DOM.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileMission } from '@threat-command/packs';
import type { MissionDoc } from '@threat-command/packs';
import type { MissionView, SimEvent } from '@threat-command/sim';
import { MISSIONS, actsOf, campaignWords, initialsOf, missionOf } from '../../src/ui/theme2050/campaign/content';
import type { CampaignWords } from '../../src/ui/theme2050/campaign/content';
import {
  asMissionStart, briefingDifficulty, briefingObjectives, difficultyLine, missionLinkOf, missionSetup, objectiveChanges, objectiveRows, objectivesMarker, resultOf, sidesOf, statesOf, teaser,
} from '../../src/ui/theme2050/campaign/model';
import { decodeCampaign, emptyCampaign, encodeCampaign, mergeProgress, withLast, withWin } from '../../src/ui/theme2050/campaign/store';
import { MissionPanel } from '../../src/ui/theme2050/campaign/panel';
import type { MissionPanelState, MissionPanelView, MissionResultState } from '../../src/ui/theme2050/campaign/panel';
import { MissionRun } from '../../src/ui/theme2050/campaign/run';
import { BriefingScreen, CampaignScreen } from '../../src/ui/theme2050/campaign/screens';
import { CAMPAIGN_KEY, loadCampaign, saveCampaign } from '../../src/settings';
import { FakeElement, installFakeDom } from './fakeDom';

let words: CampaignWords;
beforeAll(async () => { words = await campaignWords(); }, 30000); // the shipped rules load as separate chunks

const LANDFALL = missionOf('landfall') as MissionDoc;
const at = (root: FakeElement, act: string): FakeElement => { const b = root.querySelector(`[data-act="${act}"]`); if (b === null) throw new Error(`no ${act}`); return b; };
const view = (states: Record<string, 'hidden' | 'active' | 'complete' | 'failed'>, ended: 'win' | 'lose' | null = null): MissionView =>
  ({ id: 'landfall', objectives: Object.entries(states).map(([id, state]) => ({ id, state })), ended });

describe('the campaign content', () => {
  it('lists mission 1.1 Landfall in Act 1, and its words read without a problem', () => {
    expect(MISSIONS.map((m) => m.id)).toContain('landfall');
    // Act 1 opens with 1.1 (the missions after it are their own content's to list)
    expect(actsOf()[0]?.act).toBe(1);
    expect(actsOf()[0]?.missions[0]?.number).toBe('1.1');
    expect(words.book.problems.filter((p) => p.startsWith('campaign/'))).toEqual([]);
    expect(words.brief(LANDFALL)?.title).toBe('Landfall');
    expect(words.objective(LANDFALL, 'establish').title).toBe('Establish the landing');
    // the hint names the attack-move key in force
    expect(words.objective(LANDFALL, 'break').runs.some((r) => r.kind === 'key')).toBe(true);
  });

  it('a say line is signed by its speaker, with their side and the initials of the placeholder portrait', () => {
    const intro = words.say(LANDFALL, 'intro');
    expect(intro?.speaker).toMatchObject({ id: 'halloran', name: 'Commander Halloran', full: 'Commander Ines Halloran', faction: 'argent', initials: 'IH' });
    expect(intro?.text).toBe('Landfall confirmed. Power and a supply line first, before Kiln notices us. The haul road east of the pit is the only way they can reach us.');
    expect(words.say(LANDFALL, 'probe')?.speaker).toMatchObject({ name: 'Teo Varga', initials: 'TV' });
    expect(words.say(LANDFALL, 'nope')).toBeNull();
    // the briefing is given by the first voice of the mission's comms
    expect(words.briefer(LANDFALL)?.full).toBe('Commander Ines Halloran');
  });

  it('initials: the last two words, a quoted nickname left out; one word gives its first two letters', () => {
    expect(initialsOf('Commander Ines Halloran')).toBe('IH');
    expect(initialsOf('Juno "Splice" Ardel')).toBe('JA');
    expect(initialsOf('MERIDIAN')).toBe('ME');
    expect(initialsOf('Teo Varga')).toBe('TV');
  });

  it('an act is named by its act.<n> card; an act with none has no name', () => {
    expect(words.actName(1)).toBe('Clear Skies');
    expect(words.actName(9)).toBeNull();
  });
});

describe('the objectives as the panel lists them', () => {
  it('never lists a hidden objective, and lists the primary ones first, each in the mission order', () => {
    const states = statesOf(LANDFALL.objectives, view({ establish: 'complete', mesh: 'active', hold: 'active', break: 'hidden' }));
    expect(objectiveRows(LANDFALL.objectives, states)).toEqual([
      { id: 'establish', kind: 'primary', state: 'complete' },
      { id: 'hold', kind: 'primary', state: 'active' },
      { id: 'mesh', kind: 'optional', state: 'active' },
    ]);
    expect(objectivesMarker(LANDFALL.objectives, states)).toBe('establish:complete,mesh:active,cannon:hidden,factory:hidden,hold:active,break:hidden');
  });

  it('before the first answer the mission starts with establish only', () => {
    const states = statesOf(LANDFALL.objectives, null);
    expect(objectiveRows(LANDFALL.objectives, states).map((r) => r.id)).toEqual(['establish']);
    expect(briefingObjectives(LANDFALL.objectives)).toEqual({ rows: [{ id: 'establish', kind: 'primary', state: 'active' }], more: true });
  });

  it('a change is an objective newly given, done or failed; one that goes hidden is not shown', () => {
    const a = statesOf(LANDFALL.objectives, null);
    const b = statesOf(LANDFALL.objectives, view({ establish: 'complete', mesh: 'active' }));
    expect(objectiveChanges(LANDFALL.objectives, a, b)).toEqual([{ id: 'establish', state: 'complete' }, { id: 'mesh', state: 'active' }]);
    expect(objectiveChanges(LANDFALL.objectives, b, b)).toEqual([]);
  });
});

describe('the setup a mission starts with', () => {
  it('pins each slot player at its slot: you as Argent at start 1 on team 1, Kiln at the difficulty\'s AI level at start 4 on team 2, Standard generals', () => {
    const s = missionSetup(compileMission(LANDFALL, 'normal'), 4); // Redcut has four starts: the two players' and two closed
    expect(s.map).toEqual({ source: 'core', slug: 'redcut' });
    expect(s.model.slots.map((x) => ({ mode: x.mode, side: x.side, start: x.start, color: x.color }))).toEqual([
      { mode: 'human', side: 'argent', start: 1, color: 2 },
      { mode: 'normal', side: 'kiln', start: 4, color: 1 },
      { mode: 'closed', side: '', start: 3, color: 0 },
      { mode: 'closed', side: '', start: 4, color: 3 },
    ]);
    expect(s.teams).toEqual([1, 2, 0, 0]);
    expect(s.generals).toEqual(['standard', 'standard', 'standard', 'standard']);
    expect(s.model.cash).toBe(10000);
    expect(s.model.noRush).toBe(8);
    expect(s.superweapons).toBe('none');
    expect(missionSetup(compileMission(LANDFALL, 'easy'), 2).model.slots[1]?.mode).toBe('easy');
    expect(missionSetup(compileMission(LANDFALL, 'hard'), 2).model.slots[1]?.mode).toBe('hard');
  });

  it('a map with more starts than slot players has the rest closed', () => {
    const s = missionSetup(compileMission(LANDFALL, 'easy'), 4);
    expect(s.model.slots.map((x) => x.mode)).toEqual(['human', 'easy', 'closed', 'closed']);
  });
});

describe('the briefing\'s difficulty', () => {
  it('opens on Easy for a first visit, on the one last started after that, and on a link\'s when it names one', () => {
    expect(briefingDifficulty(LANDFALL, null, undefined)).toBe('easy');
    expect(briefingDifficulty(LANDFALL, null, 'hard')).toBe('hard');
    expect(briefingDifficulty(LANDFALL, 'normal', 'hard')).toBe('normal');
  });

  it('says what each difficulty changes', () => {
    expect(difficultyLine(LANDFALL, 'easy')).toBe('Kiln plays as an Easy AI and sends fewer troops at you.');
    expect(difficultyLine(LANDFALL, 'normal')).toBe('Kiln plays as a Medium AI.');
    expect(difficultyLine(LANDFALL, 'hard')).toBe('Kiln plays as a Hard AI and sends more troops at you.');
    expect(sidesOf(LANDFALL)).toBe('Argent against Kiln');
  });
});

describe('the ?mission= link', () => {
  it('names a mission and, when it is one of the three, a difficulty', () => {
    expect(missionLinkOf(new URLSearchParams('game=2050&mission=landfall'))).toEqual({ id: 'landfall', difficulty: null, general: null });
    expect(missionLinkOf(new URLSearchParams('game=2050&mission=landfall&difficulty=Normal'))).toEqual({ id: 'landfall', difficulty: 'normal', general: null });
    expect(missionLinkOf(new URLSearchParams('mission=landfall&difficulty=brutal'))).toEqual({ id: 'landfall', difficulty: null, general: null });
    expect(missionLinkOf(new URLSearchParams('game=2050'))).toBeNull();
    expect(missionLinkOf(new URLSearchParams('mission='))).toBeNull();
  });

  it('a save\'s start.mission is read back only when it is one', () => {
    const start = { id: 'landfall', difficulty: 'easy', mission: compileMission(LANDFALL, 'easy') };
    expect(asMissionStart(start)).toBe(start);
    expect(asMissionStart(undefined)).toBeNull();
    expect(asMissionStart({ ...start, difficulty: 'brutal' })).toBeNull();
    expect(asMissionStart({ ...start, id: 'other' })).toBeNull();
    expect(asMissionStart({ ...start, mission: { schema: 'gen.map/0', id: 'landfall' } })).toBeNull();
  });
});

describe('the progress store (gen.2050.campaign)', () => {
  it('reads nothing, bad JSON, the wrong version and a non-object as nothing played', () => {
    for (const text of [null, '{', '{"v":2,"missions":{}}', '"x"', 'null', '{"v":1,"missions":[]}']) expect(decodeCampaign(text).missions).toEqual({});
  });

  it('drops a bad entry alone, and keeps last only when it is a difficulty', () => {
    const s = decodeCampaign(JSON.stringify({ v: 1, last: 'brutal', missions: {
      landfall: { done: true, difficulty: 'normal', bestTime: 812, at: 5 },
      bad1: { done: true, difficulty: 'brutal', bestTime: 1, at: 1 },
      bad2: { done: false, difficulty: 'easy', bestTime: 1, at: 1 },
      bad3: { done: true, difficulty: 'easy', bestTime: -1, at: 1 },
      bad4: 7,
    } }));
    expect(s).toEqual({ v: 1, missions: { landfall: { done: true, difficulty: 'normal', bestTime: 812, at: 5 } } });
    expect(decodeCampaign('{"v":1,"last":"hard","missions":{}}').last).toBe('hard');
  });

  it('a round trip keeps it as it was', () => {
    const s = withWin(withLast(emptyCampaign(), 'normal'), 'landfall', 'normal', 812.4, 1234);
    expect(decodeCampaign(encodeCampaign(s))).toEqual({ v: 1, last: 'normal', missions: { landfall: { done: true, difficulty: 'normal', bestTime: 812, at: 1234 } } });
  });

  it('the side a win was won with (the finale\'s pick) is kept byte for byte; progress written before it reads as it did, and a bad side costs only itself', () => {
    const text = '{"v":1,"last":"hard","missions":{"landfall":{"done":true,"difficulty":"normal","bestTime":812,"at":1234},"restore":{"done":true,"difficulty":"hard","bestTime":1500,"at":99,"side":"kiln"}}}';
    expect(encodeCampaign(decodeCampaign(text))).toBe(text);
    expect(decodeCampaign(text).missions['restore']?.side).toBe('kiln');
    const old = '{"v":1,"missions":{"landfall":{"done":true,"difficulty":"easy","bestTime":600,"at":9}}}';
    expect(encodeCampaign(decodeCampaign(old))).toBe(old);
    expect(decodeCampaign(old).missions['landfall']).not.toHaveProperty('side');
    const bad = decodeCampaign('{"v":1,"missions":{"restore":{"done":true,"difficulty":"easy","bestTime":600,"at":9,"side":"<b>"},"x":{"done":true,"difficulty":"easy","bestTime":1,"at":1,"side":7}}}');
    expect(bad.missions).toEqual({ restore: { done: true, difficulty: 'easy', bestTime: 600, at: 9 }, x: { done: true, difficulty: 'easy', bestTime: 1, at: 1 } });
    // a win records its side, and the better win keeps its own
    const won = withWin(withWin(emptyCampaign(), 'restore', 'normal', 1500, 1, 'kiln'), 'restore', 'normal', 1400, 2, 'fray');
    expect(won.missions['restore']).toEqual({ done: true, difficulty: 'normal', bestTime: 1400, at: 2, side: 'fray' });
    expect(withWin(won, 'restore', 'easy', 900, 3, 'argent').missions['restore']?.side).toBe('fray');
  });

  it('a win keeps the harder difficulty, and on the same one the faster time', () => {
    const easy = { done: true as const, difficulty: 'easy' as const, bestTime: 500, at: 1 };
    const normalSlow = { done: true as const, difficulty: 'normal' as const, bestTime: 900, at: 2 };
    const normalFast = { done: true as const, difficulty: 'normal' as const, bestTime: 700, at: 3 };
    expect(mergeProgress(undefined, easy)).toBe(easy);
    expect(mergeProgress(easy, normalSlow)).toBe(normalSlow);
    expect(mergeProgress(normalSlow, easy)).toBe(normalSlow);
    expect(mergeProgress(normalSlow, normalFast)).toBe(normalFast);
    expect(mergeProgress(normalFast, normalSlow)).toBe(normalFast);
  });

  describe('in settings', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    it('saves and loads through localStorage under its key', () => {
      const map = new Map<string, string>();
      vi.stubGlobal('localStorage', { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
      expect(loadCampaign()).toEqual({ v: 1, missions: {} });
      saveCampaign(withWin(emptyCampaign(), 'landfall', 'easy', 600, 9));
      expect(JSON.parse(map.get(CAMPAIGN_KEY) ?? '{}')).toEqual({ v: 1, missions: { landfall: { done: true, difficulty: 'easy', bestTime: 600, at: 9 } } });
      expect(loadCampaign().missions['landfall']?.difficulty).toBe('easy');
    });

    it('blocked storage reads as nothing played and a save is dropped quietly', () => {
      vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
      expect(loadCampaign()).toEqual({ v: 1, missions: {} });
      expect(() => saveCampaign(emptyCampaign())).not.toThrow();
    });
  });
});

describe('the end of a mission', () => {
  it('the sim\'s ended decides; without it the outcome does', () => {
    expect(resultOf('victory', 'win')).toBe('won');
    expect(resultOf('victory', 'lose')).toBe('lost');
    expect(resultOf('defeat', null)).toBe('lost');
    expect(resultOf('victory', undefined)).toBe('won');
  });

  it('a teaser is the brief\'s first sentences', () => {
    expect(teaser('One. Two two. Three three three.', 13)).toBe('One. Two two.');
    expect(teaser('One. Two two. Three three three.', 12)).toBe('One.');
    expect(teaser(words.brief(LANDFALL)?.text ?? '')).toBe('The treaty lapsed at midnight.');
  });
});

describe('the mission run', () => {
  function rig(fresh = true) {
    const shown: MissionPanelState[] = [];
    const results: MissionResultState[] = [];
    const marks: (string | null)[] = [];
    const saves: number[] = [];
    let hidden = 0;
    const v: MissionPanelView = { show: (s) => shown.push(s), result: (s) => results.push(s), hide: () => { hidden++; } };
    const run = new MissionRun({ view: v, doc: LANDFALL, difficulty: 'normal', words, fresh, mark: (m) => marks.push(m), save: (s) => saves.push(s) });
    return { run, shown, results, marks, saves, hidden: () => hidden, last: () => shown[shown.length - 1] as MissionPanelState };
  }

  it('starts with establish to do and the marker playing; a say line shows for 8 game seconds and stays in the log', () => {
    const r = rig();
    expect(r.marks).toEqual(['landfall:playing']);
    expect(r.last().objectives.map((o) => [o.id, o.title])).toEqual([['establish', 'Establish the landing']]);
    r.run.event({ type: 'missionSay', tick: 60, line: 'intro' } as SimEvent);
    expect(r.last().fresh?.speaker.name).toBe('Commander Halloran');
    expect(r.last().fresh?.clock).toBe('0:02');
    r.run.frame({ mission: view({ establish: 'active' }), tick: 60 + 239, outcome: null });
    expect(r.last().fresh).not.toBeNull();
    r.run.frame({ mission: view({ establish: 'active' }), tick: 60 + 240, outcome: null });
    expect(r.last().fresh).toBeNull();
    expect(r.last().comms.map((c) => c.text)).toEqual(['Landfall confirmed. Power and a supply line first, before Kiln notices us. The haul road east of the pit is the only way they can reach us.']);
  });

  it('opens a new game on the start view and hands over the mission\'s own names; a loaded one keeps its camera', () => {
    const doc = { ...LANDFALL, startView: LANDFALL.areas[0]!.id, names: { 'u2050.obj.SolarTower': 'Crusher Head' } };
    for (const fresh of [true, false]) {
      const looks: [number, number][] = [], named: unknown[] = [];
      const run = new MissionRun({ view: { show: () => undefined, result: () => undefined, hide: () => undefined }, doc, difficulty: 'normal', words, fresh, mark: () => undefined, save: () => undefined,
        camera: (x, y) => looks.push([x, y]), names: (n) => named.push(n) });
      expect(looks).toEqual(fresh ? [[doc.areas[0]!.circle[0], doc.areas[0]!.circle[1]]] : []);
      run.dispose();
      expect(named).toEqual([{ 'u2050.obj.SolarTower': 'Crusher Head' }, {}]);
    }
  });

  it('3.1 says which way the hold broke: the log gets the line the sim said, and only that one', () => {
    const doc = missionOf('redcut') as MissionDoc;
    const run = new MissionRun({ view: { show: () => undefined, result: () => undefined, hide: () => undefined }, doc, difficulty: 'normal', words, fresh: true, mark: () => undefined, save: () => undefined });
    run.event({ type: 'missionSay', tick: 330, line: 'holdBrokenRing' } as SimEvent);
    run.event({ type: 'missionSay', tick: 900, line: 'holdBrokenHead' } as SimEvent);
    expect(run.log.map((c) => c.text)).toEqual([
      'The count\'s broken. A crusher head is no longer yours. Claim it back and it starts again from two minutes.',
      'The count\'s broken. There are fewer than eight soldiers inside the ring. Fill it again and it starts again from two minutes.',
    ]);
  });

  it('flashes a change once, whether the event or the view says it first, and lists the new objective', () => {
    const r = rig();
    r.run.event({ type: 'missionObjective', tick: 900, id: 'establish', state: 'complete' } as SimEvent);
    r.run.event({ type: 'missionObjective', tick: 900, id: 'mesh', state: 'active' } as SimEvent);
    const flash = r.last().flash;
    expect(flash?.text).toBe('Objective complete · New objective');
    r.run.frame({ mission: view({ establish: 'complete', mesh: 'active', hold: 'hidden', break: 'hidden' }), tick: 901, outcome: null });
    expect(r.last().flash?.key).toBe(flash?.key);
    expect(r.last().marker).toBe('establish:complete,mesh:active,cannon:hidden,factory:hidden,hold:hidden,break:hidden');
    expect(r.last().objectives.map((o) => `${o.id}:${o.kind}:${o.state}`)).toEqual(['establish:primary:complete', 'mesh:optional:active']);
    r.run.frame({ mission: view({ establish: 'complete', mesh: 'active' }), tick: 900 + 120, outcome: null });
    expect(r.last().flash).toBeNull();
  });

  // 1.1 read "All objectives done" from 3:55 to 6:30, with the probe still to come
  it('says a primary objective is still to come while one is hidden', () => {
    const r = rig();
    r.run.frame({ mission: view({ establish: 'complete', mesh: 'complete', hold: 'hidden', break: 'hidden' }), tick: 7000, outcome: null });
    expect(r.last().more).toBe(true);
    r.run.frame({ mission: view({ establish: 'complete', mesh: 'complete', hold: 'complete', break: 'active' }), tick: 9000, outcome: null });
    expect(r.last().more).toBe(false);
  });

  it('a counted objective carries its count in its title, and the panel is drawn again when it moves', () => {
    const doc = missionOf('rail-ghosts') as MissionDoc;
    const shown: MissionPanelState[] = [];
    const run = new MissionRun({ view: { show: (s) => shown.push(s), result: () => undefined, hide: () => undefined }, doc, difficulty: 'normal', words, fresh: true, mark: () => undefined, save: () => undefined });
    const at = (tick: number, done: number): void => run.frame({ mission: { id: 'rail-ghosts', ended: null, objectives: [{ id: 'trains', state: 'active', tally: { done, need: 4 } }] }, tick, outcome: null });
    const title = (): string | undefined => shown.at(-1)?.objectives.find((o) => o.id === 'trains')?.title;
    at(30, 0);
    expect(title()).toBe('Trains wrecked: 0 of 4');
    at(60, 1);
    expect(title()).toBe('Trains wrecked: 1 of 4');
  });

  it('a loaded game takes its first reading as it is: nothing it had flashes again', () => {
    const r = rig(false);
    r.run.frame({ mission: view({ establish: 'complete', mesh: 'complete', hold: 'active', break: 'hidden' }), tick: 12000, outcome: null });
    expect(r.last().flash).toBeNull();
    expect(r.last().objectives.map((o) => o.id)).toEqual(['establish', 'hold', 'mesh']);
  });

  it('a win: the result card, the marker, the win saved with its time, the score line; the last word said reaches the card', () => {
    const r = rig();
    r.run.frame({ mission: view({ establish: 'complete', hold: 'complete', break: 'complete' }, 'win'), tick: 27000, outcome: 'victory' });
    expect(r.run.running).toBe(false);
    expect(r.marks.at(-1)).toBe('landfall:won');
    expect(r.saves).toEqual([900]);
    const card = r.results.at(-1) as MissionResultState;
    expect(card).toMatchObject({ result: 'won', kicker: 'Mission complete', title: 'The landing holds', difficulty: 'Normal', time: '15:00' });
    r.run.event({ type: 'missionSay', tick: 27000, line: 'won' } as SimEvent);
    expect(r.results.at(-1)?.comms[0]?.speaker.name).toBe('Teo Varga');
    // the score screen asks again: still once
    expect(r.run.finish('victory', 27010, 'mission')).toBe('won');
    expect(r.saves).toHaveLength(1);
  });

  it('an objective whose event is drained after the end still reads complete on the result card; dispose stops that', () => {
    const r = rig();
    r.run.frame({ mission: view({ establish: 'complete', hold: 'complete', break: 'active' }), tick: 26990, outcome: null });
    expect(r.run.finish('victory', 27000, 'mission')).toBe('won');
    r.run.event({ type: 'missionObjective', tick: 27000, id: 'break', state: 'complete' } as SimEvent);
    expect(r.results.at(-1)?.objectives.find((o) => o.id === 'break')?.state).toBe('complete');
    expect(r.saves).toEqual([900]);
    const shown = r.results.length;
    r.run.dispose();
    r.run.event({ type: 'missionObjective', tick: 27010, id: 'mesh', state: 'complete' } as SimEvent);
    expect(r.results).toHaveLength(shown);
  });

  it('the time is whole game seconds: the saved best and the result card show the same one', () => {
    const r = rig();
    // 933.67 game seconds: the second reached is 933, on the card and in the store alike
    expect(r.run.finish('victory', 28010, 'mission')).toBe('won');
    expect(r.saves).toEqual([933]);
    expect(r.results.at(-1)?.time).toBe('15:33');
  });

  it('a loss saves nothing; dispose takes the panel and the marker away', () => {
    const r = rig();
    expect(r.run.finish('defeat', 9000, 'mission')).toBe('lost');
    expect(r.saves).toEqual([]);
    expect(r.marks.at(-1)).toBe('landfall:lost');
    expect(r.results.at(-1)).toMatchObject({ kicker: 'Mission failed', title: 'The landing is lost' });
    r.run.dispose();
    expect(r.hidden()).toBe(1);
    expect(r.marks.at(-1)).toBeNull();
  });
});

describe('the screens', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => {
    dom = installFakeDom();
    Object.assign(document, { createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
  });
  afterEach(() => { dom.restore(); });

  const state = (over: Partial<MissionPanelState> = {}): MissionPanelState => {
    const intro = words.say(LANDFALL, 'intro');
    if (intro === null) throw new Error('no intro line');
    const line = { key: '60:intro', tick: 60, clock: '0:02', speaker: intro.speaker, text: intro.text };
    return {
      id: 'landfall', number: '1.1', name: 'Landfall', faction: 'argent', marker: 'establish:complete,mesh:active,cannon:hidden,factory:hidden,hold:active,break:hidden',
      objectives: [
        { id: 'establish', kind: 'primary', state: 'complete', title: 'Establish the landing', hint: [] },
        { id: 'hold', kind: 'primary', state: 'active', title: 'Hold the landing', hint: [{ kind: 'text', text: 'Destroy the Kiln probe.' }] },
        { id: 'mesh', kind: 'optional', state: 'active', title: 'Extend the Mesh', hint: [] },
      ],
      comms: [line], fresh: line, flash: { text: 'New objective', tone: 'new', key: 'f1' }, ...over,
    };
  };

  it('the panel: the comms line in its head, the objectives in order with Optional marked, the marker; Hide folds it to a pill', () => {
    const p = new MissionPanel({ onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() });
    const el = p.el as unknown as FakeElement;
    p.show(state());
    expect(el.hidden).toBe(false);
    expect(el.dataset['view']).toBe('card');
    expect(el.dataset['objectives']).toBe('establish:complete,mesh:active,cannon:hidden,factory:hidden,hold:active,break:hidden');
    expect(el.querySelector('.cp-comms__name')?.textContent).toBe('Commander Halloran');
    expect(el.querySelector('.cp-face__initials')?.textContent).toBe('IH');
    expect(el.querySelector('.cp-flash')?.textContent).toBe('New objective');
    expect(el.querySelectorAll('.cp-obj').map((o) => `${o.attrs.get('data-objective')}:${o.attrs.get('data-state')}`)).toEqual(['establish:complete', 'hold:active', 'mesh:active']);
    expect(el.querySelector('[data-objective="mesh"]')?.textContent).toContain('Optional');
    expect(el.querySelector('[data-objective="hold"]')?.textContent).toContain('Destroy the Kiln probe.');
    expect(el.textContent).not.toContain('Destroy the Kiln pit');
    // a row is read as written: its state word (said only to a screen reader while it is to do), then its hint
    expect(el.querySelector('[data-objective="hold"]')?.textContent).toBe('Hold the landingTo doDestroy the Kiln probe.');
    expect(el.querySelector('[data-objective="establish"]')?.textContent).toBe('Establish the landingDone');
    expect(el.querySelector('[data-objective="hold"]')?.attrs.has('aria-label')).toBe(false);
    // the status line says the flash and the line once
    expect(el.querySelector('[role="status"]')?.textContent).toBe('New objective. Commander Halloran: Landfall confirmed. Power and a supply line first, before Kiln notices us. The haul road east of the pit is the only way they can reach us.');
    at(el, 'mission-hide').fire('click');
    expect(el.dataset['view']).toBe('pill');
    expect(at(el, 'mission-pill').textContent).toContain('Commander Halloran: Landfall confirmed.');
    p.show(state({ fresh: null, flash: null }));
    expect(at(el, 'mission-pill').textContent).toContain('Hold the landing');
    at(el, 'mission-pill').fire('click');
    expect(el.dataset['view']).toBe('card');
    expect(el.querySelector('.cp-comms')).toBeNull();
    // the earlier lines open from the foot
    at(el, 'mission-log').fire('click');
    expect(el.querySelectorAll('.cp-log__line')).toHaveLength(1);
  });

  it('the result card: the debrief, the difficulty and the time, and its four actions', () => {
    const act = { onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() };
    const p = new MissionPanel(act);
    const el = p.el as unknown as FakeElement;
    p.result({ ...state({ fresh: null, flash: null }), result: 'won', kicker: 'Mission complete', title: 'The landing holds', text: 'The Kiln yard is gone.', difficulty: 'Normal', time: '15:00' });
    expect(el.dataset['view']).toBe('result');
    expect(el.dataset['result']).toBe('won');
    expect(el.textContent).toContain('The landing holds');
    expect(el.textContent).toContain('Normal');
    expect(el.textContent).toContain('15:00');
    expect(el.querySelectorAll('button').map((b) => b.attrs.get('data-act'))).toEqual(['mission-restart', 'mission-campaign', 'mission-keep', 'mission-endgame']);
    at(el, 'mission-restart').fire('click');
    at(el, 'mission-campaign').fire('click');
    at(el, 'mission-endgame').fire('click');
    expect([act.onRestart, act.onCampaign, act.onEnd].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    at(el, 'mission-keep').fire('click');
    expect(el.dataset['view']).toBe('pill');
    at(el, 'mission-pill').fire('click');
    expect(el.dataset['view']).toBe('result');
    p.hide();
    expect(el.hidden).toBe(true);
    expect(el.dataset['mission']).toBeUndefined();
  });

  it('the folded pill with nothing to do says to stand by while more is coming, and "All objectives done" only when nothing is', () => {
    const p = new MissionPanel({ onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() });
    const el = p.el as unknown as FakeElement;
    const done = [{ id: 'establish', kind: 'primary' as const, state: 'complete' as const, title: 'Establish the landing', hint: [] }];
    p.show(state({ objectives: done, fresh: null, flash: null, more: true }));
    at(el, 'mission-hide').fire('click');
    expect(el.querySelector('.ch-pill__state')?.textContent).toBe('Stand by for orders');
    p.show(state({ objectives: done, fresh: null, flash: null, more: false, marker: 'x' }));
    expect(el.querySelector('.ch-pill__state')?.textContent).toBe('All objectives done');
  });

  it('the result card is drawn again when an objective changes after it is shown', () => {
    const p = new MissionPanel({ onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() });
    const el = p.el as unknown as FakeElement;
    const card = (hold: 'active' | 'complete'): MissionResultState => ({
      ...state({ fresh: null, flash: null, marker: `hold:${hold}`, objectives: [{ id: 'hold', kind: 'primary', state: hold, title: 'Hold the landing', hint: [] }] }),
      result: 'won', kicker: 'Mission complete', title: 'The landing holds', text: '', difficulty: 'Normal', time: '15:00',
    });
    p.result(card('active'));
    expect(el.querySelector('[data-objective="hold"]')?.attrs.get('data-state')).toBe('active');
    p.result(card('complete'));
    expect(el.querySelector('[data-objective="hold"]')?.attrs.get('data-state')).toBe('complete');
  });

  const briefing = (progress: null | { done: true; difficulty: 'normal'; bestTime: number; at: number } = null, difficulty: 'easy' | 'normal' | 'hard' = 'easy') => ({
    doc: LANDFALL, name: 'Landfall', actName: null, mapTitle: 'First Light', faction: 'argent' as const, sides: 'You play Argent against Kiln', briefer: words.briefer(LANDFALL),
    brief: words.brief(LANDFALL)?.runs ?? [], objectives: [{ id: 'establish', kind: 'primary' as const, title: 'Establish the landing', hint: words.objective(LANDFALL, 'establish').runs }],
    more: true, progress, difficulty, difficultyLine: (d: 'easy' | 'normal' | 'hard') => difficultyLine(LANDFALL, d),
  });

  it('the briefing opens on Easy by default and starts on the difficulty chosen', () => {
    const start = vi.fn();
    const back = vi.fn();
    const b = new BriefingScreen({ start, back, manual: vi.fn() });
    const el = b.el as unknown as FakeElement;
    b.show(briefing());
    expect(el.hidden).toBe(false);
    expect(b.difficulty).toBe('easy');
    expect(el.dataset['difficulty']).toBe('easy');
    expect(el.querySelector('.cp-brief__kicker')?.textContent).toBe('Act 1 · Mission 1.1');
    expect(el.querySelector('.cp-brief__sub')?.textContent).toBe('First Light · You play Argent against Kiln');
    expect(el.querySelector('.cp-brief__name')?.textContent).toBe('Commander Ines Halloran');
    expect(el.querySelector('.cp-face__initials')?.textContent).toBe('IH');
    expect(el.textContent).toContain('The treaty lapsed at midnight.');
    expect(el.textContent).toContain('More objectives come as the mission unfolds.');
    expect(el.querySelector('.cp-diff__line')?.textContent).toBe('Kiln plays as an Easy AI and sends fewer troops at you.');
    (el.querySelector('[data-value="hard"]') as FakeElement).fire('click');
    expect(el.querySelector('.cp-diff__line')?.textContent).toBe('Kiln plays as a Hard AI and sends more troops at you.');
    at(el, 'briefing-start').fire('click');
    // a mission with no general to pick starts with none
    expect(start).toHaveBeenCalledWith('landfall', 'hard', null);
    expect(el.querySelector('.cp-gen')).toBeNull();
    expect(el.dataset['general']).toBeUndefined();
    expect(el.querySelector('.cp-brief__bare')).toBeNull();
    expect(at(el, 'briefing-start').getAttribute('title')).toBe('Start mission 1.1, Landfall, on Hard');
    at(el, 'briefing-back').fire('click');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('the briefing shows the best result when the mission is done', () => {
    const b = new BriefingScreen({ start: vi.fn(), back: vi.fn(), manual: vi.fn() });
    b.show(briefing({ done: true, difficulty: 'normal', bestTime: 812, at: 1 }, 'normal'));
    expect((b.el as unknown as FakeElement).querySelector('.cp-tag--done')?.textContent).toBe('Done · Normal · 13:32');
    expect(b.difficulty).toBe('normal');
  });

  it('the campaign screen: Act 1 with 1.1 Landfall, next (on its suggested difficulty) until it is done, then its best; Briefing opens it, Back goes back', () => {
    const open = vi.fn();
    const back = vi.fn();
    const s = new CampaignScreen({ open, back });
    const el = s.el as unknown as FakeElement;
    const card = { doc: LANDFALL, name: 'Landfall', teaser: 'The treaty lapsed at midnight.', mapTitle: 'First Light', faction: 'argent' as const, sides: 'Argent against Kiln', progress: null, state: 'next' as const, lock: null };
    s.show([{ act: 1, name: null, faction: 'argent', closed: false, stages: [[card]] }]);
    expect(el.querySelector('.cp-count')?.textContent).toBe('0 of 1 mission done');
    expect(el.querySelector('.cp-act__n')?.textContent).toBe('Act 1');
    expect(el.querySelector('.cp-card__number')?.textContent).toBe('Mission 1.1');
    expect(el.querySelector('.cp-card__name')?.textContent).toBe('Landfall');
    expect(el.querySelector('.cp-tag')?.textContent).toBe('Next');
    expect(el.querySelector('.cp-card__teaser')?.textContent).toBe('The treaty lapsed at midnight.');
    expect(el.querySelector('.cp-card__best')?.textContent).toBe('SuggestedEasy');
    // an act whose last mission is not in yet says it continues
    expect(el.querySelector('.cp-act__more')?.textContent).toBe('Act 1 continues in a later update.');
    at(el, 'campaign-open').fire('click');
    expect(open).toHaveBeenCalledWith('landfall');
    s.show([{ act: 1, name: null, faction: 'argent', closed: false, stages: [[{ ...card, state: 'done', progress: { done: true, difficulty: 'hard', bestTime: 1500, at: 1 } }]] }]);
    expect(el.querySelector('.cp-count')?.textContent).toBe('1 of 1 mission done');
    expect(el.querySelector('.cp-tag')?.textContent).toBe('Done');
    expect(el.querySelector('.cp-card__best')?.textContent).toBe('BestHard · 25:00');
    // a won card drops its teaser, so the missions still to play come up the list
    expect(el.querySelector('.cp-card__teaser')).toBeNull();
    at(el, 'campaign-back').fire('click');
    expect(back).toHaveBeenCalledTimes(1);
  });
});
