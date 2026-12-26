// The faults Kaiya's hand playthrough of 1.2, 2.2 and 3.1 found, each on the committed mission through `SimHost` (the page's start path): the panel's convoy count, the Misfire Cannon warnings,
// the relief that moved the camera, the unannounced attacks at Redcut, a radar click with an order armed, and the load screen's empty opponents list.
import { describe, expect, it, vi } from 'vitest';
import type { Command, SimEvent } from '@threat-command/sim';
import { App } from '../../src/app';
import { MissionRun } from '../../src/ui/theme2050/campaign/run';
import type { MissionPanelState } from '../../src/ui/theme2050/campaign/panel';
import { scriptedOpponents } from '../../src/ui/theme2050/screens/load';
import { lastMission, missionDoc, missionSetupOf, startMission } from './missionHost';
import type { Run } from './missionHost';
import { MINUTE, order, owned } from './missionDriver';
import { pushHeads } from './redcutDriver';
import { commandButtons } from '../../../../packages/sim/src/ui/query';

/** Every event of the run from here on (the host drops the per-tick messages). */
function eventsOf(run: Run): SimEvent[] {
  const seen: SimEvent[] = [];
  const step = run.world.step.bind(run.world);
  (run.world as { step: unknown }).step = (o?: unknown) => { const r = (step as (o?: unknown) => { events: SimEvent[] })(o); seen.push(...r.events); return r; };
  return seen;
}
const said = (seen: SimEvent[], line: string) => seen.filter((e): e is Extract<SimEvent, { type: 'missionSay' }> => e.type === 'missionSay' && e.line === line);
const steps = (run: Run, n: number): void => { for (let i = 0; i < n; i++) run.host.stepOnce(); };

/** The panel's title of 2.2's primary objective, as the real `MissionRun` words it from the host's newest `ui`. */
function panelTitle(run: Run, difficulty: 'easy' | 'normal' | 'hard'): string {
  let shown: MissionPanelState | null = null;
  const panel = new MissionRun({
    doc: missionDoc('rail-ghosts'), difficulty, fresh: true, mark: () => undefined, save: () => undefined,
    view: { show: (s: MissionPanelState) => { shown = s; }, result: () => undefined, hide: () => undefined } as never,
    words: { say: () => null, objective: () => ({ title: 'Trains wrecked', runs: [] }), timer: () => ({ title: '', runs: [] }), brief: () => null, debrief: () => null } as never,
  });
  panel.frame({ mission: lastMission(run.messages) ?? null, tick: run.world.tick, outcome: null });
  return (shown as MissionPanelState | null)!.objectives[0]!.title;
}

describe('2.2 Rail Ghosts: the panel counts the convoys', () => {
  for (const [difficulty, need] of [['easy', 3], ['normal', 4], ['hard', 5]] as const) {
    it(`${difficulty}: 0 of ${need} at the start`, async () => {
      const run = await startMission('rail-ghosts', { difficulty });
      steps(run, 60);
      expect(lastMission(run.messages)?.objectives.find((o) => o.id === 'trains')?.tally).toEqual({ done: 0, need });
      expect(panelTitle(run, difficulty)).toBe(`Trains wrecked: 0 of ${need}`);
    }, 240_000);
  }

  it('a convoy with one truck left counts on Normal, and one with two does not', async () => {
    const run = await startMission('rail-ghosts', { difficulty: 'normal' });
    steps(run, 135 * 30 + 90);
    const train = owned(run, 2).filter((o) => o.template.id === 'u2050.Hauler');
    expect(train).toHaveLength(4);
    const wreck = (ids: number[]): void => { for (const id of ids) run.world.get(id)!.slots.body!.kill(); steps(run, 90); };
    wreck(train.slice(0, 2).map((o) => o.id));
    expect(panelTitle(run, 'normal')).toBe('Trains wrecked: 0 of 4');
    wreck([train[2]!.id]);
    expect(run.world.get(train[3]!.id)).toBeDefined();
    expect(panelTitle(run, 'normal')).toBe('Trains wrecked: 1 of 4');
  }, 600_000);
});

describe('1.2 The Ford', () => {
  it('each Misfire Cannon warns, and warns once more when somebody goes back in after a minute', async () => {
    const run = await startMission('ford', { difficulty: 'easy' });
    const seen = eventsOf(run);
    steps(run, 60);
    const [a, b] = owned(run, 1).filter((o) => o.template.id === 'u2050.Warden').map((o) => o.id) as [number, number];
    // walked to a point inside the area but past the gun's reach, so nobody dies of it
    const put = (id: number, x: number, y: number): void => {
      order(run, [id], { x, y });
      for (let t = 0; t < MINUTE && Math.hypot(run.world.get(id)!.pos.x - x, run.world.get(id)!.pos.y - y) > 30; t++) run.host.stepOnce();
      expect(Math.hypot(run.world.get(id)!.pos.x - x, run.world.get(id)!.pos.y - y)).toBeLessThanOrEqual(30);
      steps(run, 30);
    };
    // the cannons stand at (1620,1165) and (1580,2035) and reach 480; the areas reach 520; a Drone Tower stands west of the first
    const west = { x: 1620, y: 665 }, east = { x: 1580, y: 2535 }, out = { x: 1100, y: 600 };
    put(a, west.x, west.y);
    expect(said(seen, 'cannon')).toHaveLength(1);
    put(a, out.x, out.y);
    put(a, west.x, west.y);
    expect(said(seen, 'cannonAgain')).toHaveLength(0); // back within the minute: no nagging
    put(a, out.x, out.y);
    // the other gun warns for itself; round by the west edge, since the straight road to it runs under the gun
    order(run, [b], { x: 600, y: 2600 }); steps(run, MINUTE);
    put(b, east.x, east.y);
    expect(said(seen, 'cannon')).toHaveLength(2);
    put(a, west.x, west.y);
    expect(said(seen, 'cannonAgain')).toHaveLength(1);
    // and no more: a gun has spoken its two lines
    put(a, out.x, out.y);
    put(a, west.x, west.y);
    expect(said(seen, 'cannonAgain')).toHaveLength(1);
  }, 900_000);

  it('the relief is marked on the radar and leaves the camera where it was', async () => {
    const run = await startMission('ford', { difficulty: 'easy' });
    const seen = eventsOf(run);
    for (let t = 0; t < 7 * MINUTE && said(seen, 'relief').length === 0; t++) run.host.stepOnce();
    expect(said(seen, 'relief')).toHaveLength(1);
    expect(seen.filter((e) => e.type === 'missionCamera')).toEqual([]);
    expect(seen.filter((e) => e.type === 'missionPing')).toEqual([expect.objectContaining({ x: 150, y: 400 })]);
  }, 900_000);
});

describe('2.1 Five Fingers', () => {
  it('the third pool marks the Kiln gate on the radar and leaves the camera where it was', async () => {
    const run = await startMission('five-fingers', { difficulty: 'easy' });
    const seen = eventsOf(run);
    steps(run, 60);
    const trigger = (run.world as unknown as { missionSpec: { triggers: { id: string; when: unknown[] }[] } }).missionSpec.triggers.find((t) => t.id === 'fingersDone')!;
    trigger.when = [{ type: 'time', atLeast: 1 }]; // the third pool, without playing the raids
    steps(run, 30);
    expect(said(seen, 'notice')).toHaveLength(1);
    expect(seen.filter((e) => e.type === 'missionCamera')).toEqual([]);
    expect(seen.filter((e) => e.type === 'missionPing')).toHaveLength(1);
  }, 240_000);

  it('Group Override is ready while any selected Jack is ready, and only a ready one fires', async () => {
    const run = await startMission('five-fingers', { difficulty: 'easy' });
    steps(run, 60);
    const jacks = owned(run, 1).filter((o) => o.template.id === 'u2050.Jack').map((o) => o.id);
    expect(jacks.length).toBeGreaterThanOrEqual(2);
    const slotOf = (id: number) => run.world.powers.slotsOf(run.world.get(id)!).find((s) => s.def.id === 'u2050.Ability_JackJackOverride')!;
    const override = (ids: number[]) => commandButtons(run.world, 1, ids).find((b) => b.action === 'specialPower')!;
    for (let t = 0; t < 2 * MINUTE && !jacks.every((id) => override([id]).state === 'active'); t++) run.host.stepOnce();
    slotOf(jacks[0]!).markTriggered();
    expect(override([jacks[0]!])).toMatchObject({ state: 'restricted', reason: 'notReady' });
    expect(override(jacks)).toMatchObject({ state: 'active' });
    expect(override(jacks).reason).toBeUndefined();
    for (const id of jacks.slice(1)) slotOf(id).markTriggered();
    expect(override(jacks)).toMatchObject({ reason: 'notReady' });
  }, 240_000);
});

describe('1.1 Landfall: the last building stays marked', () => {
  it('Easy marks it again and again while it stands', async () => {
    const run = await startMission('landfall', { difficulty: 'easy' });
    const seen = eventsOf(run);
    steps(run, 60);
    const trigger = (run.world as unknown as { missionSpec: { triggers: { id: string; when: { type: string }[] }[] } }).missionSpec.triggers.find((t) => t.id === 'lastStanding')!;
    trigger.when = trigger.when.filter((c) => c.type === 'standing'); // without playing the mission up to its second half
    const theirs = owned(run, 2).filter((o) => o.template.kinds.includes('structure') && o.template.kinds.includes('mpCountForVictory'));
    const last = theirs.find((o) => o.template.id === 'u2050.FusionFurnace')!; // a plant: it builds nothing, so the AI cannot start again
    for (const o of owned(run, 2)) if (o.id !== last.id) o.slots.body?.kill();
    for (let t = 0; t < 2 * MINUTE && said(seen, 'last').length === 0; t++) run.host.stepOnce();
    const first = seen.filter((e) => e.type === 'missionPing').length;
    expect(first).toBe(1);
    steps(run, MINUTE);
    expect(seen.filter((e) => e.type === 'missionPing').length).toBeGreaterThanOrEqual(5);
  }, 600_000);
});

describe('3.1 Redcut: every attack on the works is announced', () => {
  it('Normal: the second raid says it comes from the south, and the machines\' own army is called from the south-east before it reaches the works', async () => {
    // seed 2: the army arrives (8.18 min); on the default seed 64 the player can win before it reaches the works
    const run = await startMission('redcut', { difficulty: 'normal', autopilot: true, seed: 2 });
    const seen = eventsOf(run);
    let arrived: number | null = null;
    for (let t = 1; t < 12 * MINUTE && said(seen, 'won').length === 0; t++) {
      if (t % 300 === 0) pushHeads(run);
      run.host.stepOnce();
      // the AI's army (slot 2) at the edge of the works' ring, south-east of it
      if (arrived === null && t % 30 === 0 && owned(run, 2).filter((o) => o.pos.x > 2400 && o.pos.y < 2400 && Math.hypot(o.pos.x - 2400, o.pos.y - 2400) < 450).length >= 4) arrived = t;
    }
    expect(said(seen, 'raidTwo')).toHaveLength(1);
    expect(said(seen, 'raidTwo')[0]!.tick).toBeGreaterThan(said(seen, 'raid')[0]!.tick);
    expect(said(seen, 'baseAttack')).toHaveLength(1);
    expect(arrived).not.toBeNull();
    expect(said(seen, 'baseAttack')[0]!.tick).toBeLessThan(arrived!);
  }, 900_000);
});

describe('a radar click with an order armed gives the order there', () => {
  const app = (over: Record<string, unknown>) => {
    const sent: Command[] = [];
    const a = Object.assign(Object.create(App.prototype) as object, {
      targeting: null, rallyArmed: false, armedGuard: null, armedZone: false, armedAttackMove: false, armedPatrol: null, zoneDrag: null,
      selected: new Set([5]), keymap: { game: '2050' }, relation: () => 'allies',
      client: { store: { cur: new Map([[5, { id: 5, x: 0, y: 0, template: 'u2050.Warden' }]]) }, commands: (c: Command[]) => sent.push(...c), command: (c: Command) => sent.push(c) },
      clickMarks: { add: () => undefined }, sound: () => undefined, ...over,
    }) as unknown as { minimapAim(x: number, y: number, shift: boolean): boolean; armedAttackMove: boolean; armedPatrol: unknown };
    return { a, sent };
  };

  it('attack-move goes to the radar point, and is spent', () => {
    const { a, sent } = app({ armedAttackMove: true });
    expect(a.minimapAim(1200, 3400, false)).toBe(true);
    expect(sent).toEqual([expect.objectContaining({ type: 'attackMove', objects: [5], to: { x: 1200, y: 3400 } })]);
    expect(a.armedAttackMove).toBe(false);
  });
  it('guard, rally and patrol take the point too', () => {
    for (const [over, type] of [[{ armedGuard: 'normal' }, 'guardPosition'], [{ rallyArmed: true }, 'setRally'], [{ armedPatrol: [] }, 'patrol']] as const) {
      const { a, sent } = app(over);
      expect(a.minimapAim(100, 200, false), type).toBe(true);
      expect(sent.map((c) => c.type), type).toEqual([type]);
    }
  });
  it('with nothing armed the press is left to the camera', () => {
    const { a, sent } = app({});
    expect(a.minimapAim(1, 2, false)).toBe(false);
    expect(sent).toEqual([]);
  });
});

describe('the load screen of a mission with a scripted enemy', () => {
  it('2.2 lists Kiln as the opponent, in the script player\'s colour', async () => {
    const setup = await missionSetupOf('rail-ghosts', { difficulty: 'normal' });
    const sk = (setup as { skirmish: { mission: { mission: { players: never[] } } } }).skirmish;
    const slots = [{ kind: 'human' as const, difficulty: null, faction: 'u2050.FactionFray', color: 0, start: 1, team: 1 }];
    expect(scriptedOpponents(sk.mission.mission.players, slots)).toEqual([{ faction: 'kiln', color: 1 }]);
  });
});

describe('a mission\'s camera action marks the radar and leaves the view alone', () => {
  it('the App adds a mission mark at the point', () => {
    const centerCamera = vi.fn();
    const a = Object.assign(Object.create(App.prototype) as object, {
      replays: { recording: {} }, holeTimers: { onEvent: () => undefined }, playCues: () => undefined, pings: [], centerCamera, client: { store: { tick: 90 } },
    }) as unknown as { onEvent(e: SimEvent, nowMs: number): void; pings: unknown[] };
    a.onEvent({ type: 'missionCamera', tick: 90, x: 1200, y: 640 } as SimEvent, 0);
    expect(a.pings).toEqual([{ x: 1200, y: 640, tick: 90, kind: 'mark' }]);
    expect(centerCamera).not.toHaveBeenCalled();
  });
});
