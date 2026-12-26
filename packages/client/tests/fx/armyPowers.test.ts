// The looks of the 2050 powers that touch a whole army or base (fx/powerLook.ts, fx/powerMarks.ts; docs/client/power-looks.md): what is lit, dark or marked at a tick, and who is shown it.
// The powers and the templates they touch are read from the shipped rules; the expected numbers are worked out by hand from the rules' seconds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MARK, MarkBuffer, PowerMarks, nightFront } from '../../src/fx/powerMarks';
import { PowerRuns, SKIN, nightPlan, noSkin, outageLevel, powerBook } from '../../src/fx/powerLook';
import type { PowerEvent, PowerPose, PowerSkin } from '../../src/fx/powerLook';

const rules = { objects: JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-rules/rules/objects.json', import.meta.url), 'utf8')) as { entries: unknown[] } };
const book = powerBook(rules);
const T = (s: string): string => `u2050.${s}`;
const pose = (id: number, template: string, owner: number, over: Partial<PowerPose> = {}): PowerPose =>
  ({ id, template: T(template), owner, x: id * 40, y: 0, z: 0, yaw: 0, health: 1, dead: false, ghost: false, contained: false, masked: false, construction: 100, ...over });

/** Player 1 and 3 are allies, everyone else an enemy. */
const allies = (a: number, b: number): boolean => a === b || (a !== 2 && b !== 2);
class Stage {
  readonly runs = new PowerRuns(book);
  readonly marks = new MarkBuffer();
  private readonly writer = new PowerMarks();
  cur = new Map<number, PowerPose>();
  prev = new Map<number, PowerPose>();
  readonly world;
  constructor(readonly viewer: number, poses: PowerPose[]) { for (const p of poses) this.cur.set(p.id, p); this.prev = new Map(this.cur); this.world = { viewer, allies, enemies: (a: number, b: number) => !allies(a, b) }; }
  tell(...e: PowerEvent[]): this { for (const x of e) this.runs.event(x); return this; }
  at(time: number): this {
    this.runs.sync(Math.floor(time), this.cur, this.prev, this.world);
    this.writer.write(this.runs, { time, cur: this.cur, prev: this.prev, alpha: 1, world: this.world, size: () => ({ r: 20, h: 16 }), ground: () => 0, density: 1 }, this.marks);
    return this;
  }
  skin(id: number, time: number): PowerSkin | null { const s = noSkin(); return this.runs.skin(this.cur.get(id) as PowerPose, time, this.world, s) ? s : null; }
  lights(id: number, time: number): number | null { return this.runs.lights(this.cur.get(id) as PowerPose, time); }
  marksOf(kind: number): { x: number; y: number; alpha: number; u: number }[] { const out = []; for (let i = 0; i < this.marks.count; i++) { const m = this.marks.at(i); if (m.kind === kind) out.push(m); } return out; }
}

describe('Blackout', () => {
  // three plants in a row at x 40, 80, 120, a factory 400 away, a depot (which needs no power) 200 away
  const base = (): PowerPose[] => [pose(1, 'FusionPlant', 2), pose(2, 'FusionPlant', 2), pose(3, 'FusionPlant', 2), pose(4, 'Foundry', 2, { x: 480 }), pose(5, 'Depot', 2, { x: 280 }), pose(6, 'Blackout', 1, { x: 3000 }), pose(7, 'Reactor', 1, { x: 2900 })];
  const started: PowerEvent = { type: 'blackoutStarted', tick: 100, by: 1, victims: [2], durationTicks: 300 };

  it('puts the power plants out first, the middle one before the others, then the buildings as the dark reaches them', () => {
    const s = new Stage(2, base()).tell(started).at(100);
    // nothing is dark at the launch; the middle plant is at its tick, the outer ones 4 and 8 ticks after it
    expect([1, 2, 3, 4].map((id) => s.lights(id, 99.9))).toEqual([0, 0, 0, 0]);
    s.at(107);
    expect(s.lights(2, 107)).toBe(0.45); // it stutters once more, then stays out
    expect(s.lights(1, 107)).toBe(0.2);
    expect(s.lights(3, 107)).toBe(0);
    expect(s.lights(4, 107)).toBe(0);
    s.at(150);
    expect([1, 2, 3, 4].map((id) => s.lights(id, 150))).toEqual([1, 1, 1, 1]);
    expect(s.lights(5, 150)).toBe(0.4); // it needs no power: dimmed by the night, and working
    // the launcher's own base keeps its ordinary look, and so does the victim's once the power is back
    expect(s.lights(7, 150)).toBeNull();
    expect(s.lights(4, 400)).toBeNull();
  });

  it('runs the dark out from the plants, not from the launcher, and lifts it in the second after the power is back', () => {
    const seen = base().filter((p) => p.owner === 2).map((p) => ({ id: p.id, x: p.x, y: p.y, plant: p.template === T('FusionPlant') }));
    const plan = nightPlan(seen)!;
    expect([plan.x, plan.y, plan.reach]).toEqual([80, 0, 530]); // the last building is 400 from the plants' middle, and 130 of land round it
    const run = { from: 100, until: 400 };
    expect(nightFront(run, plan, 104)).toEqual({ front: 0, dark: 0 });
    expect(nightFront(run, plan, 120).front).toBeCloseTo(265, 0); // half way in half a second
    expect(nightFront(run, plan, 300)).toEqual({ front: 530, dark: 1 });
    expect(nightFront(run, plan, 412).dark).toBeCloseTo(0.5, 5);
    expect(nightFront(run, plan, 424).dark).toBe(0);
  });

  it('lights the launch only for a viewer who sees the launcher', () => {
    const own = new Stage(1, base()).tell(started).at(106);
    expect(own.marksOf(MARK.beam).map((m) => m.x)).toEqual([3000]);
    const blind = new Stage(2, base().filter((p) => p.owner === 2)).tell(started).at(106);
    expect(blind.marksOf(MARK.beam)).toEqual([]);
    expect(blind.marksOf(MARK.sparks).length).toBeGreaterThan(0); // but its own plants burst in front of it
    expect(blind.marksOf(MARK.sparks).every((m) => m.x <= 120)).toBe(true);
  });

  it('leaves out what the viewer does not see: a base with nothing in sight gets no night', () => {
    const s = new Stage(1, base().filter((p) => p.owner === 1)).tell(started).at(120);
    expect([...s.runs.nights.values()].map((m) => m.size)).toEqual([0]);
    const ghosts = new Stage(1, base().map((p) => (p.owner === 2 ? { ...p, ghost: true } : p))).tell(started).at(120);
    expect([...ghosts.runs.nights.values()].map((m) => m.size)).toEqual([0]);
  });

  it('stutters twice and goes out', () => { expect([-1, 1, 3, 5, 7, 9].map(outageLevel)).toEqual([0, 0.85, 0.2, 1, 0.45, 1]); });
});

const fired = (power: string, tick: number, player: number, over: Partial<PowerEvent> = {}): PowerEvent => ({ type: 'specialPowerFired', tick, player, power: T(`Power_${power}`), ...over });

describe('the capstones', () => {
  it('last as long as the rules say', () => {
    expect(['FinalNotice', 'Unbroken', 'Foreclosure', 'TotalNetwork', 'TotalMobilisation', 'RapidPrintSurge'].map((p) => book.powers.get(T(`Power_${p}`))?.ticks)).toEqual([450, 600, 900, 900, 1350, 600]);
  });

  it('Final Notice: the one Decree it was put on wears it, with a clock that runs down its fifteen seconds', () => {
    const s = new Stage(2, [pose(1, 'Decree', 1), pose(2, 'Decree', 1)]).tell(fired('FinalNotice', 100, 1, { target: 1 })).at(220);
    expect(s.skin(1, 220)?.kind).toBe(SKIN.notice);
    expect(s.skin(2, 220)).toBeNull();
    const clock = s.marksOf(MARK.clock);
    expect(clock.map((m) => m.x)).toEqual([40]);
    expect(clock[0]!.u).toBeCloseTo((550 - 220) / 450, 5);
    s.at(551);
    expect(s.skin(1, 551)).toBeNull();
    expect(s.marks.count).toBe(0);
  });

  it('Unbroken: every vehicle of the launcher that carries the plating, no infantry, nobody else\'s; one held at its last point of health burns brighter and throws the shot off', () => {
    const s = new Stage(2, [pose(1, 'Anvil', 1), pose(2, 'Ram', 1, { health: 0.01 }), pose(3, 'Sabre', 2), pose(4, 'Anvil', 3)]).tell(fired('Unbroken', 100, 1)).at(300);
    expect([1, 2, 3, 4].map((id) => s.skin(id, 300)?.kind ?? null)).toEqual([SKIN.plate, SKIN.plate, null, null]);
    expect([s.skin(1, 300)!.a, s.skin(2, 300)!.a]).toEqual([0, 1]);
    expect(s.marksOf(MARK.sparks)).toEqual([]);
    s.tell({ type: 'damaged', tick: 300, victim: 2, source: 3, damageType: 'kinetic' }).at(302);
    expect(s.marksOf(MARK.sparks).map((m) => m.x)).toEqual([80]);
    // it starts bright and settles, so that twenty seconds of it are not tiring
    const loud = s.skin(1, 122)!; const calm = s.skin(1, 400)!;
    expect(loud.amount).toBeCloseTo(1, 1);
    expect(calm.amount).toBeCloseTo(0.72, 5);
  });

  it('Foreclosure: seals the enemy buildings without power, and only those, and strikes on the sim\'s second', () => {
    const s = new Stage(1, [pose(1, 'RailBattery', 2, { underpowered: true }), pose(2, 'RailBattery', 2), pose(3, 'Sentinel', 1, { underpowered: true })]).tell(fired('Foreclosure', 100, 1)).at(130);
    expect([1, 2, 3].map((id) => s.skin(id, 130)?.kind ?? null)).toEqual([SKIN.seized, null, null]);
    expect(s.marksOf(MARK.seal).map((m) => m.x)).toEqual([40]);
    expect(s.marksOf(MARK.tape).map((m) => m.x)).toEqual([40]);
    expect(s.skin(1, 130)!.flash).toBe(1); // 870 ticks left: a whole second, the tick `foreclosureStep` strikes on
    expect(s.skin(1, 142)!.flash).toBe(0);
    // under a Blackout every building of the victim is without power: the plants too, which carry no flag of their own
    const cut = new Stage(1, [pose(1, 'FusionPlant', 2)]).tell(fired('Foreclosure', 100, 1), { type: 'blackoutStarted', tick: 100, by: 1, victims: [2], durationTicks: 300 }).at(200);
    expect(cut.marksOf(MARK.seal).map((m) => m.x)).toEqual([40]);
  });

  it('Total Network: every fighting unit of the launcher, joined to its neighbours and to no one out of reach or out of sight', () => {
    const s = new Stage(2, [pose(1, 'Sabre', 1), pose(2, 'Sabre', 1), pose(3, 'Sabre', 1, { x: 900 }), pose(4, 'Sabre', 1, { x: 130, contained: true }), pose(5, 'CommandHub', 1), pose(6, 'Ram', 2)]).tell(fired('TotalNetwork', 100, 1)).at(200);
    expect([1, 2, 3, 4, 5, 6].map((id) => s.skin(id, 200)?.kind ?? null)).toEqual([SKIN.wave, SKIN.wave, SKIN.wave, null, null, null]);
    expect(s.marksOf(MARK.link)).toHaveLength(1); // the pair 40 apart, once
  });

  it('Total Mobilisation: a siren turns on each yard, once in two seconds, and each batch turned out rings', () => {
    const s = new Stage(1, [pose(1, 'DrillYard', 1), pose(2, 'AssemblyPlant', 1), pose(3, 'Hive', 1), pose(4, 'DrillYard', 1, { construction: 40 })]).tell(fired('TotalMobilisation', 100, 1)).at(200);
    expect([1, 2, 3, 4].map((id) => s.skin(id, 200)?.kind ?? null)).toEqual([SKIN.siren, null, SKIN.siren, null]);
    expect(s.marksOf(MARK.siren)).toHaveLength(2);
    const turn = s.skin(1, 230)!.a - s.skin(1, 200)!.a;
    expect(turn).toBeCloseTo(Math.PI, 5);
    expect(s.marksOf(MARK.ring)).toEqual([]);
    s.tell({ type: 'unitProduced', tick: 240, producer: 1, id: 77 }).at(245);
    expect(s.marksOf(MARK.ring).map((m) => m.x)).toEqual([40]);
  });

  it('Rapid Print Surge: the printers wear the print lines and four frames climb out of each', () => {
    const s = new Stage(1, [pose(1, 'Fabricator', 1), pose(2, 'Core', 1), pose(3, 'Fabricator', 2)]).tell(fired('RapidPrintSurge', 100, 1)).at(200);
    expect([1, 2, 3].map((id) => s.skin(id, 200)?.kind ?? null)).toEqual([SKIN.print, null, null]);
    expect(s.marksOf(MARK.frame).length).toBeGreaterThanOrEqual(3); // one of the four may be between two climbs
    expect(s.marksOf(MARK.frame).every((m) => m.x === 40)).toBe(true);
  });

  it('is drawn on nothing the viewer has only a memory of, or cannot see through a fog, a hold or a disguise', () => {
    const s = new Stage(2, [pose(1, 'Anvil', 1, { ghost: true }), pose(2, 'Anvil', 1, { obscured: true }), pose(3, 'Anvil', 1, { masked: true }), pose(4, 'Anvil', 1, { dead: true })]).tell(fired('Unbroken', 100, 1)).at(200);
    expect([1, 2, 3, 4].map((id) => s.skin(id, 200))).toEqual([null, null, null, null]);
    expect(s.marks.count).toBe(0);
  });
});

describe('the hacks', () => {
  const base = (): PowerPose[] => [pose(1, 'FusionPlant', 2), pose(2, 'Foundry', 2), pose(3, 'RailBattery', 2), pose(4, 'Depot', 2), pose(5, 'CommandHub', 2), pose(6, 'Foundry', 1), pose(7, 'Foundry', 3)];
  const hack = (power: string, category: string, ticks = 300): PowerEvent[] => [fired(power, 100, 1), { type: 'hackIncoming', tick: 100, target: 2, by: 1, category, durationTicks: ticks }];
  const hit = (s: Stage, time: number): number[] => [...s.cur.keys()].filter((id) => s.skin(id, time)?.kind === SKIN.glitch);

  it('puts the sign of what was hit over the victim\'s buildings of that kind, and over no other', () => {
    const seen = (category: string): [number[], number[]] => { const s = new Stage(2, base()).tell(...hack('Hack', category)).at(150); return [hit(s, 150), s.marksOf(MARK.sign).map((m) => m.u)]; };
    // the signs in the order of the shader: power 0, supply 1, production 2, defences 3, radar 4, cash 5
    expect(seen('power')).toEqual([[1], [0]]);
    expect(seen('supply')).toEqual([[4], [1]]);
    expect(seen('production')[0]).toContain(2);
    expect(new Set(seen('production')[1])).toEqual(new Set([2]));
    expect(seen('defences')).toEqual([[3], [3]]);
    expect(seen('radar')[1][0]).toBe(4);
    expect(seen('cash')).toEqual([[5], [5]]);
  });

  it('looks like whose hack it is: blocks, a grid, static or crawling arcs', () => {
    const style = (power: string): [number, number[]] => { const s = new Stage(2, base()).tell(...hack(power, 'power')).at(150); const k = s.skin(1, 150)!; return [k.a, [...k.rgb]]; };
    expect(style('Hack')).toEqual([0, [1, 0.13, 0.09]]);
    expect(style('MeshHack')).toEqual([1, [0.36, 0.84, 1]]);
    expect(style('StreetHack')).toEqual([2, [0.62, 0.95, 0.16]]);
    expect(style('WireHack')).toEqual([3, [1, 0.52, 0.1]]);
  });

  it('is over when the sim says so, and is not the ordinary dark of low power', () => {
    const s = new Stage(2, base()).tell(...hack('Hack', 'defences')).at(150);
    expect(s.lights(3, 150)).toBeNull(); // the low-power look is left alone: the hack is a skin on top of it
    s.tell({ type: 'hackEnded', tick: 200, target: 2, by: 1, category: 'defences' }).at(212);
    expect(hit(s, 212)).toEqual([]);
    expect(s.marks.count).toBe(0);
  });

  it('a cash hack, over in the tick it lands, still shows for three seconds: the money goes up out of the headquarters', () => {
    const s = new Stage(2, base()).tell(...hack('Hack', 'cash'), { type: 'hackEnded', tick: 100, target: 2, by: 1, category: 'cash' }).at(130);
    expect(s.marksOf(MARK.beam).map((m) => [m.x, m.alpha > 0.8])).toEqual([[200, true]]);
    s.at(195);
    expect(s.marks.count).toBe(0);
  });

  it('draws nothing for a player who was told of no hack', () => {
    const s = new Stage(3, base()).tell(fired('Hack', 100, 1)).at(150); // the launch is public; the category and the target are not
    expect(hit(s, 150)).toEqual([]);
    expect(s.marks.count).toBe(0);
  });
});

describe('Recall', () => {
  const moved = (id: number): PowerEvent => ({ type: 'teleported', tick: 100, id, from: { x: 1000 + id, y: 500 }, to: { x: 10 * id, y: 0 } } as unknown as PowerEvent);
  const hub = (id: number): PowerPose => pose(id, 'Sabre', 1, { x: 10 * id });
  const away = (id: number): PowerPose => pose(id, 'Sabre', 1, { x: 1000 + id, y: 500 });
  /** One tick of play: what the viewer had in sight before it and what it has after. */
  const play = (viewer: number, before: PowerPose[], after: PowerPose[], ...e: PowerEvent[]): Stage => {
    const s = new Stage(viewer, before).at(99);
    s.prev = new Map(before.map((p) => [p.id, p])); s.cur = new Map(after.map((p) => [p.id, p]));
    return s.tell(...e).at(100);
  };
  const ends = (s: Stage): [unknown, unknown][] => s.runs.jumps.map((j) => [j.from === null ? null : j.from.x, j.to === null ? null : j.to.x]);

  it('flashes at both ends for its owner, and lights the unit that landed', () => {
    const s = play(1, [away(1), away(2)], [hub(1), hub(2)], fired('Recall', 100, 1), moved(1), moved(2));
    expect(ends(s)).toEqual([[1001, 10], [1002, 20]]);
    s.at(106);
    expect(s.marksOf(MARK.beam).map((m) => m.x).sort((a, b) => a - b)).toEqual([10, 20, 1001, 1002]);
    expect(s.skin(1, 106)?.kind).toBe(SKIN.flash);
    s.at(143);
    expect(s.marks.count).toBe(0);
  });

  it('shows an enemy only the end it saw: never where a unit came from, never where it went', () => {
    expect(ends(play(2, [], [hub(1)], fired('Recall', 100, 1), moved(1)))).toEqual([[null, 10]]); // it sees the Hub, not the front the unit left
    expect(ends(play(2, [away(1)], [], fired('Recall', 100, 1)))).toEqual([[1001, null]]); // it was fighting the unit: that it is gone it sees for itself
  });

  it('leaves any other move alone', () => { expect(ends(play(1, [away(1)], [hub(1)], moved(1)))).toEqual([]); });
});

describe('Conscription, Overclock and Lean Draw', () => {
  it('Conscription: a flare on the yard that musters, over in three seconds', () => {
    const s = new Stage(1, [pose(1, 'DrillYard', 1), pose(2, 'DrillYard', 1)]).tell(fired('Conscription', 100, 1, { target: 2 })).at(110);
    expect(s.skin(1, 110)).toBeNull();
    expect(s.skin(2, 110)?.kind).toBe(SKIN.siren);
    expect(s.marksOf(MARK.beam).map((m) => m.x)).toEqual([80]);
    s.at(190);
    expect(s.marks.count).toBe(0);
  });

  it('Overclock: the plants burn hotter for thirty seconds, then stand dark for fifteen', () => {
    const s = new Stage(2, [pose(1, 'Reactor', 1), pose(2, 'Fabricator', 1)]).tell(fired('Overclock', 100, 1)).at(130);
    const early = s.skin(1, 130)!.amount;
    expect(s.skin(1, 130)!.kind).toBe(SKIN.overheat);
    expect(s.skin(2, 130)).toBeNull();
    expect(s.at(990).skin(1, 990)!.amount).toBeGreaterThan(early + 0.3);
    expect(s.lights(1, 990)).toBeNull();
    s.at(1015);
    expect([s.skin(1, 1015), s.lights(1, 1015), s.lights(2, 1015)]).toEqual([null, 1, null]);
    s.at(1450);
    expect(s.lights(1, 1450)).toBeNull();
  });

  it('Lean Draw: one breath when it starts and one when it ends, seen by its owner and allies alone', () => {
    const army = (): PowerPose[] => [pose(1, 'Mandate', 1), pose(2, 'Core', 1)];
    const own = new Stage(1, army()).tell(fired('LeanDraw', 100, 1)).at(124);
    expect(own.skin(1, 124)).toMatchObject({ kind: SKIN.dim, amount: 1 });
    expect(own.skin(2, 124)).toBeNull();
    expect(own.at(700).skin(1, 700)).toBeNull(); // a minute of it would be noise
    expect(own.at(1888).skin(1, 1888)!.amount).toBeCloseTo(0.6, 5);
    expect(new Stage(3, army()).tell(fired('LeanDraw', 100, 1)).at(124).skin(1, 124)?.kind).toBe(SKIN.dim);
    expect(new Stage(2, army()).tell(fired('LeanDraw', 100, 1)).at(124).skin(1, 124)).toBeNull(); // nothing on the map tells an enemy of it: how much power a rival draws is not its to see
  });
});

describe('Stand Fast and Hardline', () => {
  it('Stand Fast: every wall and Canopy of the launcher is hard light, with a lit edge along its top and foot', () => {
    const s = new Stage(2, [pose(1, 'VigilWall', 1), pose(2, 'Canopy', 1), pose(3, 'VigilWall', 2), pose(4, 'Sabre', 1)]).tell(fired('StandFast', 100, 1)).at(300);
    expect([1, 2, 3, 4].map((id) => s.skin(id, 300)?.kind ?? null)).toEqual([SKIN.lattice, SKIN.lattice, null, null]);
    expect(s.marksOf(MARK.link)).toHaveLength(2); // the top and the foot of player 1's one wall
    expect(s.marksOf(MARK.ring).map((m) => m.x)).toEqual([80]); // and the foot of its one dome
    const down = { type: 'domeBroken', tick: 310, dome: 2 }; const up = { type: 'domeRestored', tick: 330, dome: 2 };
    expect(s.tell(down).at(311).marksOf(MARK.ring)).toEqual([]); // shot out: no ring where no dome stands
    expect(s.tell(up).at(331).marksOf(MARK.ring)).toHaveLength(1);
    expect(s.marksOf(MARK.pane)).toEqual([]);
    expect(new Stage(2, [pose(1, 'VigilWall', 1)]).tell(fired('StandFast', 100, 1)).at(105).marksOf(MARK.pane)).toHaveLength(1); // the light that runs up the wall as it locks
  });

  it('Hardline: a segment flares as it goes up, then wears the lattice more quietly than Stand Fast does', () => {
    const s = new Stage(1, [pose(9, 'Sabre', 1)]).at(99);
    s.cur = new Map([[1, pose(1, 'HardlineWall', 1)]]);
    s.at(100);
    expect(s.at(102).marksOf(MARK.beam)).toHaveLength(1);
    expect(s.skin(1, 102)!.amount).toBeGreaterThan(0.9);
    s.at(200);
    expect(s.marks.count).toBe(0);
    expect(s.skin(1, 200)).toMatchObject({ kind: SKIN.lattice, amount: 0.45, flash: 0 });
    // a wall that already stood when the game was loaded does not go up again
    const loaded = new Stage(1, [pose(1, 'HardlineWall', 1)]);
    loaded.prev = new Map();
    expect(loaded.at(500).at(502).marks.count).toBe(0);
  });
});
