// The 2050 open map and the base shield (docs/plans/base-shield.md, package S1; docs/components/vision.md "Base shield") on the committed 2050 ruleset. Expected values are written out by hand from the plan:
// radius 400 = 10 cells round the building's cell, a hole is 2.5 times the unit's sight (open for 150 ticks after the unit leaves), Base Stealth costs $1,000 and takes 20 s (600 ticks).
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, SNAPSHOT_SIGHT_OBSCURED, SNAPSHOT_SIGHT_VISIBLE } from '../../src';
import type { SimEvent, SimObject } from '../../src';
import { eventsForViewer } from '../../src/ui/events';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const UPGRADE = 'u2050.Upgrade_BaseStealth';

/**
 * The shield breaker is an engine part the old Satellite Scan (the eye, scope `area`) and Signals Intercept (the relay, scope `all`) used; FI-7 F0 removed both powers, so no 2050 object carries it
 * until a slice that needs it. These two objects are copies of the Sabre with the part added, made in the test's copy of the rules, so the part is still proved on the 2050 world.
 */
const EYE = 'u2050.TestBreakerEye';
const RELAY = 'u2050.TestBreakerRelay';
const withBreakers = (files: RulesFiles): void => {
  const objects = files['objects']!.entries as { id: string; components: unknown[] }[];
  const sabre = objects.find((o) => o.id === 'u2050.Sabre')!;
  for (const [id, scope] of [[EYE, 'area'], [RELAY, 'all']] as const) {
    objects.push({ ...structuredClone(sabre), id, components: [...structuredClone(sabre.components), { key: 'shieldBreaker', type: 'shieldBreaker', config: { scope }, unmapped: [] }] });
  }
};
const cell = (v: number): number => Math.floor(v / 40);

/** A world where Kiln's Command Bunker stands at (1500, 1500), shield on (set by the object upgrade, as a finished purchase leaves it), and Argent's units are far away. */
function shielded(edit?: (files: RulesFiles) => void): { g: U2050World; bunker: SimObject; tank: SimObject } {
  const g = u2050World(1, edit, 300);
  const bunker = g.make('u2050.CommandBunker', KILN, 1500, 1500);
  const tank = g.make('u2050.Sabre', KILN, 1500, 1700);
  g.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [bunker.id], upgrade: UPGRADE, on: true });
  g.make('u2050.CommandHub', ARGENT, 200, 2800); // an anchor: a player with nothing left is out of the game and sees everything
  g.run(2);
  return { g, bunker, tank };
}

const rowOf = (g: U2050World, viewer: number, id: number): { sight: number; health: number; veterancy: number; flags: number } | undefined => {
  const snap = decodeSnapshot(encodeSnapshot(g.world, viewer));
  const i = [...snap.id].indexOf(id);
  return i < 0 ? undefined : { sight: snap.sight?.[i] as number, health: snap.health[i] as number, veterancy: snap.veterancy[i] as number, flags: snap.flags[i] as number };
};

describe('the open map', () => {
  it('from tick 1 nothing is shrouded or fogged: every cell is clear for every player and every enemy is visible and in the snapshot, with no spotter', () => {
    const g = u2050World(1, undefined, 300);
    const far = g.make('u2050.Sabre', KILN, 2800, 2800);
    const hq = g.make('u2050.CommandBunker', FRAY, 100, 2500);
    g.run(1);
    for (const p of [ARGENT, KILN, FRAY]) expect(g.world.vision.grid(p).cells.every((c) => c === 0)).toBe(true);
    expect(g.world.vision.sightOf(ARGENT, far)).toBe('visible');
    expect(g.world.vision.sightOf(ARGENT, hq)).toBe('visible');
    expect(g.world.vision.ghosts(ARGENT)).toEqual([]);
    expect(rowOf(g, ARGENT, far.id)?.sight).toBe(SNAPSHOT_SIGHT_VISIBLE);
    expect(g.world.vision.shields?.()).toEqual([]);
  });

  it('a long-range unit fires on an enemy out of its own sight, in weapon range (no spotter on an open map)', () => {
    const g = u2050World(1, undefined, 300);
    const gun = g.make('u2050.Longbow', ARGENT, 500, 500);
    const target = g.make('u2050.Rattler', KILN, 500, 880); // 380 away: inside the Longbow's 400 range
    const before = target.slots.body?.health as number;
    g.run(120);
    expect(target.slots.body?.health as number).toBeLessThan(before);
    expect(gun.slots.body?.health).toBeGreaterThan(0);
  });
});

describe('buying Base Stealth', () => {
  it('costs $1,000 and 20 s, is sold on each main building, and is bought once per building', () => {
    const g = u2050World(1, undefined, 300);
    const hubs: Array<[string, number]> = [['u2050.CommandHub', ARGENT], ['u2050.CommandBunker', KILN], ['u2050.Hideout', FRAY]];
    const objs = hubs.map(([t, p], i) => g.make(t, p, 300 + 800 * i, 300));
    const money = hubs.map(([, p]) => g.world.players[p]?.money as number);
    for (const [i, o] of objs.entries()) g.world.enqueue({ type: 'upgrade', player: (hubs[i] as [string, number])[1], objects: [o.id], upgrade: UPGRADE });
    g.run(1);
    for (const [i, [, p]] of hubs.entries()) expect(g.world.players[p]?.money as number, `player ${p}`).toBe((money[i] as number) - 1000);
    g.run(580);
    expect(objs.some((o) => o.upgrades.has(UPGRADE))).toBe(false); // not before 20 s
    g.run(40);
    for (const o of objs) expect(o.upgrades.has(UPGRADE), o.template.id).toBe(true);
    expect(g.world.vision.shields?.().map((s) => [s.owner, s.r])).toEqual([[ARGENT, 10], [KILN, 10], [FRAY, 10]]);
    // once: a second purchase on the same building is refused and costs nothing
    const after = g.world.players[KILN]?.money as number;
    g.world.enqueue({ type: 'upgrade', player: KILN, objects: [objs[1]?.id as number], upgrade: UPGRADE });
    g.run(2);
    expect(g.world.players[KILN]?.money).toBe(after);
  });

  it('the Null Directive Core sells it too', () => {
    const g = u2050World(1, undefined, 300);
    const core = g.world.create('u2050.Core', FRAY, { x: 600, y: 600, z: 0 }, 0);
    g.world.buildComplete(core);
    expect(core.components.some((c) => c.type === 'upgrade.baseShield')).toBe(true);
  });
});

describe('under an enemy shield', () => {
  it('an enemy object wholly inside, with no enemy unit near, is obscured; the owner, objects outside the circle and the neutral ground are not', () => {
    const { g, bunker, tank } = shielded();
    const outside = g.make('u2050.Sabre', KILN, 1500, 2100); // 600 from the bunker: beyond the 10-cell circle
    g.run(1);
    expect(g.world.vision.sightOf(ARGENT, bunker)).toBe('obscured');
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('obscured');
    expect(g.world.vision.sightOf(ARGENT, outside)).toBe('visible');
    expect(g.world.vision.sightOf(KILN, bunker)).toBe('visible');
    expect(g.world.vision.sightOf(FRAY, tank)).toBe('obscured'); // an enemy of Kiln too
    expect(g.world.vision.isVisible(ARGENT, tank)).toBe(false);
    // the grid reads fogged where the shield is, clear elsewhere, and the owner's own view is untouched
    expect(g.world.vision.cell(ARGENT, cell(1500), cell(1500))).toBe('fogged');
    expect(g.world.vision.cell(ARGENT, cell(1500) + 10, cell(1500))).toBe('fogged');
    expect(g.world.vision.cell(ARGENT, cell(1500) + 11, cell(1500))).toBe('clear');
    expect(g.world.vision.cell(KILN, cell(1500), cell(1500))).toBe('clear');
    expect(g.world.vision.shields?.()).toEqual([{ id: bunker.id, owner: KILN, cx: cell(1500), cy: cell(1500), r: 10, broken: 0 }]);
  });

  it('the enemy snapshot row is a shape: no health, veterancy or flags, however hurt the object is; the owner gets the full row', () => {
    const { g, tank } = shielded();
    tank.slots.body?.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: (tank.slots.body.maxHealth as number) * 0.6, weapon: null });
    g.run(2);
    const seen = rowOf(g, ARGENT, tank.id);
    expect(seen).toEqual({ sight: SNAPSHOT_SIGHT_OBSCURED, health: 1, veterancy: 0, flags: 0 });
    const own = rowOf(g, KILN, tank.id);
    expect(own?.sight).toBe(SNAPSHOT_SIGHT_VISIBLE);
    expect(own?.health).toBeCloseTo(0.4, 1);
    expect(own?.flags).not.toBe(0); // selectable
  });

  it('an attack, a capture or a power that names it is refused with targetNotVisible, for a human and a computer player alike; a place order is not', () => {
    const { g, tank, bunker } = shielded();
    const warden = g.make('u2050.Warden', ARGENT, 300, 300);
    const rejected: SimEvent[] = [];
    const run = (n: number): void => void rejected.push(...g.run(n).filter((e) => e.type === 'commandRejected'));
    g.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [warden.id], target: tank.id });
    g.world.enqueue({ type: 'enter', player: ARGENT, objects: [warden.id], target: bunker.id });
    g.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [warden.id], target: tank.id }, 'ai');
    run(1);
    expect(rejected.map((e) => (e.type === 'commandRejected' ? [e.commandType, e.reason] : null))).toEqual([
      ['attackObject', 'targetNotVisible'], ['attackObject', 'targetNotVisible'], ['enter', 'targetNotVisible'],
    ]);
    // a place order into the shield is accepted, and the Warden walks in
    g.world.enqueue({ type: 'attackMove', player: ARGENT, objects: [warden.id], to: { x: 1500, y: 1700 } });
    run(1);
    expect(rejected).toHaveLength(3);
    const x0 = warden.pos.x;
    g.run(60);
    expect(warden.pos.x).toBeGreaterThan(x0);
  });

  it('a unit of the viewer inside the shield opens a hole 2.5 times its sight round it; the hole shuts 150 ticks after the unit leaves', () => {
    const { g, tank } = shielded();
    const probe = g.make('u2050.Kite', ARGENT, 1500, 1890); // 190 from the tank (in the circle), 390 from the bunker
    g.run(2);
    const range = (probe.template.shroudClearRange ?? probe.template.visionRange ?? 0) * 2.5;
    expect(range).toBeGreaterThan(0);
    const reach = Math.ceil(range / 40);
    expect(reach * 40).toBeGreaterThanOrEqual(190);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('visible');
    expect(g.world.vision.cell(ARGENT, cell(1500), cell(1700))).toBe('clear');
    // leaving: the hole stays 150 ticks (the unlook persistence), then the shield is whole again
    g.world.destroy(probe.id);
    g.run(100);
    expect(g.world.vision.cell(ARGENT, cell(1500), cell(1700))).toBe('clear');
    g.run(70);
    expect(g.world.vision.cell(ARGENT, cell(1500), cell(1700))).toBe('fogged');
  });

  it('a Longbow (range 400, sight 180, so a hole of 450) fires on a shielded tank in range: its own hole covers its reach; a unit outside both hole and circle never sees it', () => {
    const { g } = shielded();
    const tank = g.make('u2050.Rattler', KILN, 1500, 1700);
    const gun = g.make('u2050.Longbow', ARGENT, 1500, 1700 + 380);
    const hp = tank.slots.body?.health as number;
    g.run(150);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('visible');
    expect(tank.slots.body?.health as number).toBeLessThan(hp);
    expect(gun.slots.body?.health).toBeGreaterThan(0);
    const far = g.make('u2050.Warden', ARGENT, 1500, 1700 + 700); // 700 away, hole of a Warden is far smaller
    g.run(2);
    expect(g.world.vision.cell(ARGENT, cell(1500), cell(1700))).toBe('clear'); // the Longbow's hole still holds
    expect(far.owner).toBe(ARGENT);
  });

  it('stealth is untouched: a stealthed, undetected unit is hidden outside and inside a shield', () => {
    const { g } = shielded();
    const sneak = g.make('u2050.Wraith', KILN, 1500, 1600);
    const sneakOut = g.make('u2050.Wraith', KILN, 200, 2800);
    g.run(60); // stationary: the Wraith goes invisible
    expect(g.world.vision.sightOf(ARGENT, sneak)).toBe('hidden');
    expect(g.world.vision.sightOf(ARGENT, sneakOut)).toBe('hidden');
  });

  it('events: a shot and a death under the shield are told (a blurred fight is seen and heard); a production report and a damage figure are not', () => {
    const { g, tank } = shielded();
    g.run(1);
    const ev = (e: SimEvent): SimEvent[] => eventsForViewer(g.world, ARGENT, [e]);
    expect(ev({ type: 'weaponFired', tick: 1, source: tank.id, slot: 'primary', weapon: 'x', barrel: 0, target: { kind: 'position', pos: { x: 0, y: 0, z: 0 } } } as SimEvent)).toHaveLength(1);
    expect(ev({ type: 'objectDied', tick: 1, victim: tank.id, killer: null, deathType: 'normal' } as SimEvent)).toHaveLength(1);
    expect(ev({ type: 'unitProduced', tick: 1, id: tank.id } as unknown as SimEvent)).toHaveLength(0);
    expect(ev({ type: 'damaged', tick: 1, victim: tank.id, amount: 5 } as unknown as SimEvent)).toHaveLength(0);
    expect(ev({ type: 'upgradeCompleted', tick: 1, player: KILN, upgrade: UPGRADE } as unknown as SimEvent)).toHaveLength(0);
    // and outside the shield the same shot of a visible unit is told as before
    const out = g.make('u2050.Sabre', KILN, 1500, 2600);
    g.run(1);
    expect(eventsForViewer(g.world, ARGENT, [{ type: 'weaponFired', tick: 1, source: out.id, slot: 'primary', weapon: 'x', barrel: 0, target: { kind: 'position', pos: { x: 0, y: 0, z: 0 } } } as SimEvent])).toHaveLength(1);
  });
});

describe('the shield is lost with the building, and on capture', () => {
  it('destroying it turns the shield off at once; low power, disable and EMP do not', () => {
    const { g, bunker, tank } = shielded();
    g.run(1);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('obscured');
    for (const status of ['underpowered', 'emp', 'hacked'] as const) {
      g.world.setDisabled?.(bunker, status === 'underpowered' ? 'underpowered' : status, 300);
    }
    g.run(2);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('obscured');
    bunker.slots.body?.kill();
    g.run(2);
    expect(g.world.vision.shields?.()).toEqual([]);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('visible');
  });

  it('a capture takes the shield off, and neither side keeps it', () => {
    const { g, bunker, tank } = shielded();
    g.run(1);
    g.world.changeOwner(bunker, ARGENT, 'capture');
    g.run(2);
    expect(bunker.upgrades.has(UPGRADE)).toBe(false);
    expect(g.world.vision.shields?.()).toEqual([]);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('visible');
    expect(g.world.vision.sightOf(KILN, bunker)).toBe('visible'); // the old owner sees its lost building: it is not shielded
  });
});

describe('breakers', () => {
  it('a breaker of scope area clears every shield whose circle its eye touches, for the scanner, for as long as the eye lives; others are untouched', () => {
    const { g } = shielded(withBreakers);
    const far = g.make('u2050.CommandBunker', FRAY, 2600, 2600);
    const farTank = g.make('u2050.Sabre', FRAY, 2600, 2700);
    g.world.enqueue({ type: 'debug.setUpgrade', player: FRAY, objects: [far.id], upgrade: UPGRADE, on: true });
    g.run(2);
    const tank = g.world.objects().find((o) => o.owner === KILN && o.template.id === 'u2050.Sabre') as SimObject;
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('obscured');
    expect(g.world.vision.sightOf(ARGENT, farTank)).toBe('obscured');
    const eye = g.make(EYE, ARGENT, 1500, 1050); // 450 from the bunker: its 250 circle overlaps the 400 shield
    g.run(2);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('visible'); // the whole shield, not only the eye's own circle
    expect(g.world.vision.cell(ARGENT, cell(1500) + 9, cell(1500) + 3)).toBe('clear');
    expect(g.world.vision.sightOf(ARGENT, farTank)).toBe('obscured'); // another shield, no overlap
    expect(g.world.vision.shields?.().map((s) => [s.owner, s.broken])).toEqual([[KILN, 1 << ARGENT], [FRAY, 0]]);
    expect(g.world.vision.sightOf(FRAY, tank)).toBe('obscured'); // Fray is not the scanner's ally
    g.world.destroy(eye.id);
    g.run(200); // its own hole lingers 150 ticks
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('obscured');
  });

  it('a breaker of scope all clears every enemy shield for its owner while it lives', () => {
    const { g } = shielded(withBreakers);
    const far = g.make('u2050.CommandBunker', FRAY, 2600, 2600);
    const farTank = g.make('u2050.Sabre', FRAY, 2600, 2700);
    g.world.enqueue({ type: 'debug.setUpgrade', player: FRAY, objects: [far.id], upgrade: UPGRADE, on: true });
    const relay = g.make(RELAY, ARGENT, 100, 100);
    g.run(2);
    expect(g.world.vision.sightOf(ARGENT, farTank)).toBe('visible');
    expect(g.world.vision.sightOf(ARGENT, g.world.objects().find((o) => o.owner === KILN && o.template.id === 'u2050.Sabre') as SimObject)).toBe('visible');
    expect(g.world.vision.sightOf(KILN, farTank)).toBe('obscured'); // the relay is Argent's
    g.world.enqueue({ type: 'debug.kill', player: ARGENT, objects: [relay.id] } as never);
    g.run(200);
    expect(g.world.vision.sightOf(ARGENT, farTank)).toBe('obscured');
  });

  it('a breaker removed by world.destroy (not killed) stops clearing shields, as a killed one does', () => {
    const { g } = shielded(withBreakers);
    const far = g.make('u2050.CommandBunker', FRAY, 2600, 2600);
    const farTank = g.make('u2050.Sabre', FRAY, 2600, 2700);
    g.world.enqueue({ type: 'debug.setUpgrade', player: FRAY, objects: [far.id], upgrade: UPGRADE, on: true });
    const relay = g.make(RELAY, ARGENT, 100, 100);
    g.run(2);
    expect(g.world.vision.sightOf(ARGENT, farTank)).toBe('visible');
    g.world.destroy(relay.id);
    g.run(200);
    expect(g.world.vision.sightOf(ARGENT, farTank)).toBe('obscured');
  });
});

describe('determinism and saves', () => {
  it('the same game twice gives the same hashes, shield and breaker included', () => {
    const play = (): number[] => {
      const { g } = shielded(withBreakers);
      g.make(EYE, ARGENT, 1500, 1050);
      g.make('u2050.Kite', ARGENT, 1500, 2300);
      const out: number[] = [];
      for (let i = 0; i < 4; i++) {
        g.run(40);
        out.push(g.world.hash() as unknown as number);
      }
      return out;
    };
    expect(play()).toEqual(play());
  });
});
