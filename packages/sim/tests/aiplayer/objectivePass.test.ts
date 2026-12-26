// O10d of the 2050 objectives AI (doctrine/objectives.ts `ObjectivePass`): the computer player sends capturers to the map's structures, as many together as the rules say will leave one standing.
// The AI is the real one, driven one tick at a time as the controller drives it, on the four 2050 objective structures (`u2050.obj.*`) with their rules data. Each case fails on the code before this
// slice (no pass: nothing sends a capturer farther than the abilities rules' 350, or the claim's 700, to a structure).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectView, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { crewNeeded } from '../../src/aiplayer/doctrine/objectives';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';
import { enclose } from '../fixtures/objectiveGather';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const CANNON = 'u2050.obj.MisfireCannon';
const TOWER = 'u2050.obj.DroneTower';
const FACTORY = 'u2050.obj.WarFactory';
const SOLAR = 'u2050.obj.SolarTower';
const FACTION: Record<number, string> = { [ARGENT]: 'u2050.FactionArgent', [KILN]: 'u2050.FactionKiln', [FRAY]: 'u2050.FactionFray' };
const UNIT: Record<number, string> = { [ARGENT]: 'u2050.Warden', [KILN]: 'u2050.Levy', [FRAY]: 'u2050.Partisan' };

/** A world with one AI of `me`'s faction (abilities on, one team), driven the way the controller drives it. */
export function game(me: number, difficulty: 'easy' | 'normal' | 'hard' = 'normal') {
  const w = u2050World(5);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(me, difficulty, withDoctrine(def({ faction: FACTION[me] as string, teams: [teamDef('Squad', { units: [{ template: 'u2050.Warden', min: 1, max: 8 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      ai.update(ctx());
    }
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  const team = (...us: { id: number }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of us) ai.teams.join(inst, u.id);
  };
  const mission = (): number => ai.doctrine.abilities.openMissions().filter((m) => m.pass === 'objectives').length;
  const held = (id: number): boolean => ai.doctrine.abilities.passHolds(id);
  return { ...w, until, team, ai, issued, tick, mission, held, view: (o: SimObject) => o as unknown as ObjectView };
}
type G = ReturnType<typeof game>;

/** `n` units of the faction's capturer standing `dist` west of (1800, 1800), a few units apart, in one team, with their powers ready. */
function crew(g: G, me: number, n: number, dist: number): SimObject[] {
  const out: SimObject[] = [];
  for (let i = 0; i < n; i++) out.push(g.make(UNIT[me] as string, me, 1800 - dist, 1800 + (i - n / 2) * 6));
  g.team(...out);
  g.run(181);
  return out;
}

const owned = (g: G, s: SimObject, me: number): boolean => g.until(() => s.owner === me, 3000);

describe('a free crew takes a structure that does not shoot', () => {
  it.each([[ARGENT, FACTORY], [ARGENT, SOLAR], [KILN, SOLAR], [FRAY, FACTORY]])('base: faction %i takes the %s 1200 away, with the capturers it has', (me, template) => {
    const g = game(me);
    const us = crew(g, me, 1, 1200);
    const s = g.make(template, 0, 1800, 1800);
    expect(owned(g, s, me), 'the structure is the AI\'s').toBe(true);
    expect(us.some((u) => g.world.get(u.id) !== undefined)).toBe(true);
    expect(g.until(() => g.mission() === 0 && !g.held((us[0] as SimObject).id), 600), 'the unit goes back to its team').toBe(true);
  });

  it('Easy sends no mission: the same crew and structure, and nobody goes (Normal does)', () => {
    const normal = game(ARGENT);
    crew(normal, ARGENT, 1, 1200);
    normal.make(SOLAR, 0, 1800, 1800);
    normal.tick(300);
    expect(normal.mission(), 'Normal sends its capturer').toBe(1);
    const g = game(ARGENT, 'easy');
    const us = crew(g, ARGENT, 1, 1200);
    const s = g.make(SOLAR, 0, 1800, 1800);
    g.tick(900);
    expect(g.mission()).toBe(0);
    expect(s.owner).toBe(0);
    expect(g.issued.filter((c) => c.type === 'move' || c.type === 'specialPower')).toEqual([]);
    expect((us[0] as SimObject).pos.x).toBeCloseTo(600, 0);
  });

  it('Hard plays as Normal', () => {
    const g = game(ARGENT, 'hard');
    crew(g, ARGENT, 1, 1200);
    const s = g.make(SOLAR, 0, 1800, 1800);
    expect(owned(g, s, ARGENT)).toBe(true);
  });
});

describe('a crew takes a drone tower together', () => {
  it.each([[ARGENT], [FRAY], [KILN]])('base: faction %i gathers outside the tower\'s reach, presses in one tick, and one stands to the end', (me) => {
    const g = game(me);
    const probe = g.make(UNIT[me] as string, me, 100, 100);
    const t0 = g.make(TOWER, 0, 2900, 2900);
    g.run(2);
    const need = crewNeeded(g.ai, g.view(probe), g.view(t0));
    expect(need, 'the count from the rules').toBeGreaterThanOrEqual(3);
    expect(need).toBeLessThanOrEqual(6);
    const g2 = game(me);
    const us = crew(g2, me, need, 1200);
    const tower = g2.make(TOWER, 0, 1800, 1800);
    const presses: { tick: number; objects: number[] }[] = [];
    g2.until(() => {
      for (const c of g2.issued) if (c.type === 'specialPower' && c.target === tower.id && !presses.some((p) => p.objects.includes(c.objects[0] as number))) presses.push({ tick: g2.world.tick, objects: [...c.objects] });
      return tower.owner === me;
    }, 4000);
    expect(tower.owner).toBe(me);
    expect(new Set(presses.map((p) => p.tick)).size, 'every press in one tick').toBe(1);
    expect(presses.reduce((n, p) => n + p.objects.length, 0)).toBe(need);
    expect(us.some((u) => g2.world.get(u.id) !== undefined)).toBe(true);
  });

  it('one capturer short of what the rules say: nobody goes', () => {
    const g = game(ARGENT);
    const probe = g.make('u2050.Warden', ARGENT, 100, 100);
    const t0 = g.make(TOWER, 0, 2900, 2900);
    g.run(2);
    const need = crewNeeded(g.ai, g.view(probe), g.view(t0));
    const w = game(ARGENT);
    const us = crew(w, ARGENT, need - 1, 1200);
    const tower = w.make(TOWER, 0, 1800, 1800);
    w.tick(900);
    expect(w.mission()).toBe(0);
    expect(tower.owner).toBe(0);
    expect(us.every((u) => w.world.get(u.id) !== undefined)).toBe(true);
  });
});

describe('a Levy crew loses members on the way to a drone tower', () => {
  function setUp() {
    const g = game(KILN);
    const us = [650, 750, 850, 950].map((y) => g.make('u2050.Levy', KILN, 1100, y));
    const tower = g.make(TOWER, 0, 1800, 800);
    g.world.players[KILN]!.upgrades.add('u2050.Upgrade_ClaimCrews');
    g.run(181);
    return { g, us, tower };
  }

  it('drops a newly walled-in member after it stops progressing and the other three capture', () => {
    const { g, us, tower } = setUp();
    expect(g.until(() => g.mission() === 4, 30)).toBe(true);
    const trapped = us[0]!;
    enclose(g.world, trapped);
    g.tick(130);
    expect(g.held(trapped.id)).toBe(true);
    expect(g.until(() => !g.held(trapped.id), 90)).toBe(true);
    expect(g.mission()).toBe(3);
    expect(owned(g, tower, KILN)).toBe(true);
    const presses = g.issued.filter((c) => c.type === 'specialPower' && c.target === tower.id);
    expect(presses.flatMap((c) => c.objects).sort((a, b) => a - b)).toEqual(us.slice(1).map((u) => u.id));
  });

  it('releases the entire crew together without pressing if two are newly walled in', () => {
    const { g, us, tower } = setUp();
    expect(g.until(() => g.mission() === 4, 30)).toBe(true);
    enclose(g.world, us[0]!);
    enclose(g.world, us[3]!);
    const observed = new Set<number>();
    expect(g.until(() => { observed.add(g.mission()); return g.mission() === 0; }, 220)).toBe(true);
    expect([...observed]).toEqual([4, 0]);
    expect(us.map((u) => g.held(u.id))).toEqual([false, false, false, false]);
    expect(g.issued.filter((c) => c.type === 'specialPower' && c.target === tower.id)).toEqual([]);
    expect(tower.owner).toBe(0);
  });
});

describe('a crew takes the cannon', () => {
  it.each([[ARGENT], [FRAY], [KILN]])('base: faction %i crosses the ring on separate bearings and takes it', (me) => {
    const g = game(me);
    const probe = g.make(UNIT[me] as string, me, 100, 100);
    const c0 = g.make(CANNON, 0, 2900, 2900);
    g.run(2);
    const need = crewNeeded(g.ai, g.view(probe), g.view(c0));
    expect(need).toBeGreaterThanOrEqual(2);
    expect(need).toBeLessThanOrEqual(6);
    const w = game(me);
    const us = crew(w, me, need, 1200);
    const cannon = w.make(CANNON, 0, 1800, 1800);
    expect(w.until(() => cannon.owner === me, 5000), 'the cannon is the AI\'s').toBe(true);
    expect(us.some((u) => w.world.get(u.id) !== undefined)).toBe(true);
  });
});

describe('a mission ends when an armed enemy comes near', () => {
  it('base: an armed enemy within 300 of the structure drops the mission, and the units go back to their team', () => {
    const g = game(ARGENT);
    const us = crew(g, ARGENT, 1, 1200);
    const s = g.make(SOLAR, 0, 1800, 1800);
    expect(g.until(() => g.mission() > 0, 120), 'the mission opens').toBe(true);
    g.tick(60);
    g.make('u2050.Lancer', KILN, 1800, 1900); // armed, and not a capturer: the other side of no race
    g.tick(30);
    expect(g.mission()).toBe(0);
    expect(g.held((us[0] as SimObject).id), 'the unit is free to take its team\'s orders').toBe(false);
    g.tick(900);
    expect(s.owner, 'and the structure is left alone while the enemy stands there').toBe(0);
  });

  it('enemy capturers: one against one is a race (the mission stays), two against one is lost (the mission drops)', () => {
    const one = game(ARGENT);
    crew(one, ARGENT, 1, 1200);
    one.make(SOLAR, 0, 1800, 1800);
    expect(one.until(() => one.mission() > 0, 120)).toBe(true);
    one.tick(60);
    one.make('u2050.Warden', KILN, 1800, 1900);
    one.tick(30);
    expect(one.mission(), 'a lone enemy capturer does not send the crew home').toBe(1);
    const two = game(ARGENT);
    crew(two, ARGENT, 1, 1200);
    two.make(SOLAR, 0, 1800, 1800);
    expect(two.until(() => two.mission() > 0, 120)).toBe(true);
    two.tick(60);
    two.make('u2050.Warden', KILN, 1800, 1900);
    two.make('u2050.Warden', KILN, 1810, 1900);
    two.tick(30);
    expect(two.mission(), 'two of them do').toBe(0);
  });
});
