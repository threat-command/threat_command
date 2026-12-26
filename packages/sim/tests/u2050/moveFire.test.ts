// 2050 rule F (docs/decisions.md, "2050 units fight back"; solar.io: "Units walk away under fire"): a 2050 vehicle with a traversing turret keeps obeying its move order and shoots what is in reach
// with the turret while it drives. The committed rules now give the Sabre a turret of its own (moveFireRealRules.test.ts plays them as shipped); here every test gives the Sabre (the Argent main tank, Coilgun range 180) a turret row of its own through
// the `edit` hook of the fixture, or runs a copy of it under another id. Real engine parts, flat map.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { CheckpointRefused } from '../../src/persist/checkpoint';
import { setStatus } from '../../src/core/status';
import { MoveToState } from '../../src/ai/states/moveTo';
import { registerQuietGate } from '../../src/combat/quietOpening';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

type Entry = { id: string; components: { key: string; type: string; config: Record<string, unknown> }[] } & Record<string, unknown>;
const entries = (files: RulesFiles): Entry[] => files.objects!.entries as Entry[];

/** A copy of the Rotary Turret's turret row (the committed 2050 turret): 180 degrees a second, no pitch. */
function turretRow(controls: string[] = ['primary']): Record<string, unknown> {
  const rotary = entries(loadU2050Files()).find((e) => e.id === 'u2050.RotaryTurret')!;
  const row = (rotary.components.find((c) => c.key === 'ai')!.config.turrets as Record<string, unknown>[])[0]!;
  return { ...row, controlledSlots: controls, recenterMs: 2000 };
}

interface Rig {
  /** The turret row the Sabre gets; `none` leaves it as shipped (no turret). */
  turret?: 'none' | string[];
  /** Also run a copy of the Sabre under this id (it gets the same turret), for the test that a template outside 2050 does nothing. */
  copyAs?: string;
  autoAcquire?: boolean;
  /** A 4000-hit-point Hauler, so it outlives the whole pass. */
  tough?: boolean;
}

function edit(rig: Rig): (files: RulesFiles) => void {
  return (files) => {
    const list = entries(files);
    const sabre = list.find((e) => e.id === 'u2050.Sabre')!;
    const ai = sabre.components.find((c) => c.key === 'ai')!;
    ai.config.turrets = rig.turret === 'none' ? [] : [turretRow(rig.turret ?? ['primary'])]; // 'none': the Sabre as the rules before the vehicle turret slots had it
    if (rig.autoAcquire === false) ai.config.autoAcquire = { ...(ai.config.autoAcquire as object), whenIdle: false };
    if (rig.copyAs !== undefined) list.push({ ...JSON.parse(JSON.stringify(sabre)), id: rig.copyAs });
    if (rig.tough === true) {
      const body = list.find((e) => e.id === 'u2050.Hauler')!.components.find((c) => c.key === 'body')!;
      body.config.maxHealth = 4000;
      body.config.initialHealth = 4000;
    }
  };
}

interface Run {
  w: U2050World;
  sabre: SimObject;
  foes: SimObject[];
  /** Position and hull yaw of the Sabre after each tick. */
  track: string[];
  shots: Extract<SimEvent, { type: 'weaponFired' }>[];
}

interface Scene {
  rig?: Rig;
  /** What stands near the road: Hauler (unarmed), Ram (armed, can hit the Sabre), each `[template, x, y]`. */
  foes?: [string, number, number][];
  retaliation?: boolean;
  computer?: boolean;
  order?: 'move' | 'attackMove';
  /** The game's no-rush window in ticks (none: no window). */
  noRush?: number;
  /** The foes' side is a computer player too (the Sabre's is with `computer`). */
  foesComputer?: boolean;
  /** `forbid`: the Sabre's side has a quiet gate registered, as a live AI controller registers one, that calls nothing its own ground; none: no gate, as in a replay with the controllers off. */
  gate?: 'forbid';
  ticks?: number;
  template?: string;
  /** Called after the scene is built, before the first tick. */
  start?: (r: { w: U2050World; sabre: SimObject; foes: SimObject[] }) => void;
}

const FROM = { x: 100, y: 150 };
const TO = { x: 800, y: 150 };

/** The Sabre driven from (100, 150) to (800, 150) past the foes, each tick recorded. */
function drive(scene: Scene = {}): Run {
  const w = u2050World(1, edit(scene.rig ?? {}), 300, scene.noRush);
  if (scene.computer === true) w.world.players[ARGENT]!.type = 'computer';
  if (scene.foesComputer === true) w.world.players[KILN]!.type = 'computer';
  if (scene.gate === 'forbid') registerQuietGate(w.world.players, ARGENT, { ownsGround: () => false });
  if (scene.retaliation !== false && scene.computer !== true) w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
  const sabre = w.make(scene.template ?? 'u2050.Sabre', ARGENT, FROM.x, FROM.y);
  const foes = (scene.foes ?? []).map(([t, x, y]) => w.make(t, KILN, x, y));
  scene.start?.({ w, sabre, foes });
  w.world.enqueue({ type: scene.order ?? 'move', player: ARGENT, objects: [sabre.id], to: TO }, scene.computer === true ? 'ai' : 'player');
  const track: string[] = [];
  const shots: Run['shots'] = [];
  for (let i = 0; i < (scene.ticks ?? 400); i++) {
    for (const e of w.run(1)) if (e.type === 'weaponFired' && e.source === sabre.id) shots.push(e);
    track.push(`${sabre.pos.x.toFixed(4)},${sabre.pos.y.toFixed(4)},${sabre.yaw.toFixed(5)}`);
  }
  return { w, sabre, foes, track, shots };
}

const HAULER_NEAR: [string, number, number][] = [['u2050.Hauler', 400, 210]];

describe('2050 rule F: a turreted vehicle shoots while it drives', () => {
  it('fires at an enemy in reach and keeps its position and hull yaw tick for tick, as the same move with nobody there to shoot', () => {
    const alone = drive({ rig: { tough: true } });
    expect(alone.shots).toHaveLength(0);
    const shooting = drive({ rig: { tough: true }, foes: HAULER_NEAR });
    const haulerId = shooting.foes[0]!.id;
    expect(shooting.shots.length).toBeGreaterThanOrEqual(3); // the Coilgun fires every 1.6 s; the Hauler is in reach for about 6 s
    expect(shooting.shots.every((s) => s.target.kind === 'object' && s.target.id === haulerId)).toBe(true);
    expect(shooting.track).toEqual(alone.track); // never stops, slows or leaves the path, hull yaw included
    expect(shooting.sabre.pos.x).toBeGreaterThan(780); // and it got there
    expect(shooting.sabre.slots.ai!.stateName()).toBe('idle'); // the move ended as a move ends
    // only the turret turned: while it shot at a Hauler 60 to the side of a road along +x, the turret stood about a quarter turn off the hull
    const w = u2050World(1, edit({ tough: true }));
    w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
    const sabre = w.make('u2050.Sabre', ARGENT, FROM.x, FROM.y);
    w.make('u2050.Hauler', KILN, 400, 210);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [sabre.id], to: TO });
    let widest = 0;
    for (let i = 0; i < 400; i++) {
      w.run(1);
      widest = Math.max(widest, Math.abs(sabre.slots.turrets!.yaw[0]));
    }
    expect(widest).toBeGreaterThan(1);
    expect(sabre.yaw).toBeCloseTo(0, 3);
  });

  it('with two enemies in reach it shoots the one the threat ranking puts first: an armed one that can hit it, over a nearer unarmed one', () => {
    const scene: Scene['foes'] = [['u2050.Hauler', 200, 230], ['u2050.Ram', 200, 290]];
    const r = drive({ rig: { tough: true }, foes: scene, ticks: 110 });
    const [hauler, ram] = r.foes;
    expect(r.shots.length).toBeGreaterThan(0);
    // the Hauler is nearer, the Ram is the one that can shoot back
    expect(Math.hypot(hauler!.pos.x - r.sabre.pos.x, hauler!.pos.y - r.sabre.pos.y)).toBeLessThan(Math.hypot(ram!.pos.x - r.sabre.pos.x, ram!.pos.y - r.sabre.pos.y));
    expect(r.shots.every((s) => s.target.kind === 'object' && s.target.id === ram!.id)).toBe(true);
    // the control: with no Ram it is the Hauler it shoots
    const only = drive({ rig: { tough: true }, foes: [['u2050.Hauler', 200, 230]], ticks: 110 });
    expect(only.shots.length).toBeGreaterThan(0);
    expect(only.shots.every((s) => s.target.kind === 'object' && s.target.id === only.foes[0]!.id)).toBe(true);
  });

  it('a person\'s move order is not interrupted by being shot at: it fires back at the Ram and still drives the same path', () => {
    const alone = drive({ rig: { tough: true } });
    const r = drive({ rig: { tough: true }, foes: [['u2050.Ram', 400, 210]] });
    expect(r.shots.length).toBeGreaterThanOrEqual(3);
    expect(r.track).toEqual(alone.track);
  });
});

describe('2050 rule F: where it does not fire', () => {
  const shotsOf = (scene: Scene): number => drive({ foes: HAULER_NEAR, ...scene, rig: { tough: true, ...scene.rig } }).shots.length;

  it('the control: the same scene fires', () => {
    expect(shotsOf({})).toBeGreaterThanOrEqual(3);
  });

  it('no turret on the vehicle: the hull gun stays quiet and the path is the same', () => {
    const r = drive({ foes: HAULER_NEAR, rig: { tough: true, turret: 'none' } });
    expect(r.shots).toHaveLength(0);
    expect(r.track).toEqual(drive({ rig: { tough: true, turret: 'none' } }).track);
  });

  it('a turret that does not control the weapon it would fire (a hull gun beside a turret): no shots', () => {
    const r = drive({ foes: HAULER_NEAR, rig: { tough: true, turret: ['secondary'] } });
    expect(r.shots).toHaveLength(0);
    expect(r.track).toEqual(drive({ rig: { tough: true, turret: ['secondary'] } }).track); // and the hull is never turned toward the Hauler
  });

  it('a person\'s side with Retaliation off: no shots', () => {
    expect(shotsOf({ retaliation: false })).toBe(0);
  });

  it('the skirmish AI\'s side needs no option: it fires', () => {
    expect(shotsOf({ computer: true })).toBeGreaterThanOrEqual(3);
  });

  it('a unit that does not acquire targets on its own (autoAcquire off): no shots', () => {
    expect(shotsOf({ rig: { autoAcquire: false } })).toBe(0);
  });

  it('a template outside 2050 with the same turret: no shots', () => {
    expect(shotsOf({ template: 'test.Sabre', rig: { copyAs: 'test.Sabre' } })).toBe(0);
  });

  it('a unit that is stealthed (and not detected) or using an ability: no shots', () => {
    const quiet = (status: string): number => shotsOf({ start: ({ sabre }) => setStatus(sabre.status, status) });
    expect(quiet('usingAbility')).toBe(0);
    expect(quiet('stealthed')).toBe(0);
  });

  it('attack-move still stops to fight, as before: it halts where the Hauler comes in reach and shoots from there', () => {
    const r = drive({ foes: HAULER_NEAR, order: 'attackMove', rig: { tough: true }, ticks: 200 });
    expect(r.sabre.pos.x).toBeLessThan(300); // a move would be at about 486 by now
    expect(r.shots.length).toBeGreaterThanOrEqual(2);
  });
});

describe('2050 rule F: the no-rush window', () => {
  const quiet = (scene: Scene): Run => drive({ foes: HAULER_NEAR, computer: true, foesComputer: true, noRush: 1000, ...scene, rig: { tough: true } });

  it('a computer player\'s turret fires at no computer player\'s unit while the window lasts, with or without the AI controller\'s gate, and the two runs are the same world', () => {
    const live = quiet({ gate: 'forbid' });
    const replay = quiet({});
    expect(live.shots).toHaveLength(0);
    expect(replay.shots).toHaveLength(0); // before the fix the replay (no gate) fired here and the live run (gate) did not
    expect(replay.track).toEqual(live.track);
    expect(replay.w.world.hash()).toBe(live.w.world.hash());
  });

  it('once the window is over it fires, gate or none', () => {
    expect(quiet({ noRush: 10 }).shots.length).toBeGreaterThanOrEqual(3);
    expect(quiet({ noRush: 10, gate: 'forbid' }).shots.length).toBeGreaterThanOrEqual(3);
  });

  it('a person\'s side is never held back, and a person\'s units are always answered', () => {
    expect(drive({ foes: HAULER_NEAR, noRush: 1000, foesComputer: true, rig: { tough: true } }).shots.length).toBeGreaterThanOrEqual(3); // the Sabre is a person's
    expect(quiet({ foesComputer: false }).shots.length).toBeGreaterThanOrEqual(3); // the Hauler is a person's
  });
});

describe('2050 rule F: cost', () => {
  it('a moving turreted unit asks for a target no oftener than its mood check rate, and one without a turret never', () => {
    const count = (turret: 'none' | undefined, foes: [string, number, number][]): number => {
      let calls = 0;
      const r = drive({
        rig: { tough: true, ...(turret === undefined ? {} : { turret }) },
        foes,
        ticks: 300,
        start: ({ w, sabre }) => {
          const targeting = w.world.services.combat.targeting;
          const was = targeting.findRanked.bind(targeting);
          targeting.findRanked = (obj, range, query) => {
            if (obj === sabre) calls++;
            return was(obj, range, query);
          };
        },
      });
      expect(r.sabre.pos.x).toBeGreaterThan(600);
      return calls;
    };
    // the Sabre's mood check rate is 30 ticks (1000 ms): 300 ticks of driving hold at most 10 picks
    const turreted = count(undefined, [['u2050.Hauler', 250, 250], ['u2050.Ram', 600, 290]]);
    expect(turreted).toBeGreaterThanOrEqual(5);
    expect(turreted).toBeLessThanOrEqual(10);
    expect(count('none', [['u2050.Hauler', 250, 250]])).toBe(0);
  });
});

describe('2050 rule F: save and load', () => {
  const scene = (): { w: U2050World; sabre: SimObject } => {
    const w = u2050World(1, edit({ tough: true }));
    w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
    const sabre = w.make('u2050.Sabre', ARGENT, FROM.x, FROM.y);
    w.make('u2050.Hauler', KILN, 400, 210);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [sabre.id], to: TO });
    return { w, sabre };
  };
  const copy = (w: U2050World): ReturnType<U2050World['world']['checkpoint']> => JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<U2050World['world']['checkpoint']>;

  it('saved mid-move with a victim and restored, the game runs on hash for hash', () => {
    const a = scene();
    a.w.run(120); // in the Hauler's reach, a shot fired
    expect(a.w.events.some((e) => e.type === 'weaponFired' && e.source === a.sabre.id)).toBe(true);
    const saved = copy(a.w);
    const b = scene();
    b.w.world.restore(saved as never);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
    const shots = (w: U2050World): number => w.events.filter((e) => e.type === 'weaponFired' && e.source === (w === a.w ? a.sabre.id : b.sabre.id)).length;
    const before = shots(a.w);
    for (let i = 0; i < 160; i++) {
      a.w.run(1);
      b.w.run(1);
      expect(b.w.world.hash()).toBe(a.w.world.hash());
    }
    expect(shots(b.w)).toBeGreaterThan(0); // the restored Sabre went on shooting
    expect(shots(a.w)).toBeGreaterThan(before);
    expect(a.sabre.pos.x).toBeGreaterThan(500); // the run went on past the checkpoint
  });

  it('a save that leaves the victim out is caught: the restored world is not the saved one', () => {
    const a = scene();
    a.w.run(120);
    const omitted = JSON.parse(JSON.stringify(a.w.world.checkpoint({ omit: { match: (v: object) => v instanceof MoveToState, field: 'victim' } }))) as ReturnType<typeof a.w.world.checkpoint>;
    const b = scene();
    expect(() => b.w.world.restore(omitted as never)).toThrow(CheckpointRefused);
  });
});
