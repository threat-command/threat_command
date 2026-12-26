// Live content (Milestone 7 WP-A, plan 7.2 and 7.3; docs/components/live-content.md): `overlay.apply` on a running world.
// Behaviour tests (an existing unit fires, moves, swaps), the refusals, isolation between worlds, the hash rule, the incremental compile against a full one,
// and one named pickup test per row of the live-field registry. Expected values are hand-derived from the fixture, not read back from the sim.
import { describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs/sim';
import type { LocomotionImpl } from '../../src/move/locomotion';
import type { CombatWeaponsSlot } from '../../src/combat/slots';
import type { Locomotor } from '../../src/move/locomotor';
import { scatterOf } from '../../src/combat/data';
import type { SimEvent, SimObject, WeaponDef } from '../../src';
import { LIVE_FIELDS, compileContent, flat, realParts } from '../../src';
import { createSim, runScenario } from '../../src';
import { kitFor, load } from '../scenario/m7';
import { LIVE_PLAYERS, liveRuleset, liveWorld, overlay } from '../fixtures/liveWorld';
import type { LiveWorld } from '../fixtures/liveWorld';
import { miniRuleset } from '../fixtures/mini';

const set = (kind: string, entry: string, path: string, value: unknown): OverlayV1['patches'][number] => ({ op: 'set', kind, entry, path, value } as never);
const mul = (kind: string, entry: string, path: string, value: number): OverlayV1['patches'][number] => ({ op: 'mul', kind, entry, path, value } as never);
const clone = (kind: string, entry: string, from: string): OverlayV1['patches'][number] => ({ op: 'clone', kind, entry, from } as never);
const rejections = (events: readonly SimEvent[]): Extract<SimEvent, { type: 'commandRejected' }>[] => events.filter((e): e is Extract<SimEvent, { type: 'commandRejected' }> => e.type === 'commandRejected');
const weapons = (o: SimObject): CombatWeaponsSlot => o.slots.weapons as CombatWeaponsSlot;
const loco = (o: SimObject): Locomotor => (o.slots.locomotion as LocomotionImpl & { locomotor: Locomotor }).locomotor;

describe('live › an existing object picks the change up', () => {
  it('an existing fx.Crusader fires with the new damage', () => {
    const lw = liveWorld();
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    const d = lw.spawn('fx.Dummy', 2, 160, 100);
    const log = lw.watch(d.id);
    lw.world.enqueue({ type: 'attackObject', player: 1, objects: [c.id], target: d.id });
    lw.step(100); // shots at ticks 6 and 66 (60 ticks apart): 60 damage each, armour 100%
    const applied = lw.apply([overlay('x2', [mul('weapons', 'fx.CrusaderGun', 'damage.primary', 2)])]); // takes effect at tick 101
    expect(applied.filter((e) => e.type === 'overlayApplied')).toEqual([{ type: 'overlayApplied', tick: 101, stackHash: expect.stringMatching(/^[0-9a-f]{8}$/), changed: 1, live: 1, newObjects: 0 }]);
    lw.step(100); // shots at 126 and 186: 120 each
    expect(log).toEqual([{ tick: 6, delta: -60 }, { tick: 66, delta: -60 }, { tick: 126, delta: -120 }, { tick: 186, delta: -120 }]);
    // what other objects HOLD follows too: the target's body keeps the armour object it resolved at creation, so the armour must be updated in place. The full stack
    // now halves armour-piercing damage; the hit at tick 246 is 120 x 50% = 60.
    lw.apply([overlay('x2', [mul('weapons', 'fx.CrusaderGun', 'damage.primary', 2)]), overlay('armour', [set('armors', 'fx.TankArmor', 'damagePercent.armorPiercing', 50)])]);
    lw.step(70);
    expect(log.slice(4)).toEqual([{ tick: 246, delta: -60 }]);
  });

  it('a live mid-fight weapon damage change has an observable effect and the shared gun reaches the other user too (Comanche shares fx.CrusaderGun)', () => {
    const lw = liveWorld();
    const heli = lw.spawn('fx.Comanche', 1, 100, 100);
    const d = lw.spawn('fx.Dummy', 2, 150, 100);
    const log = lw.watch(d.id);
    lw.world.enqueue({ type: 'attackObject', player: 1, objects: [heli.id], target: d.id });
    lw.step(40);
    lw.apply([overlay('x', [set('weapons', 'fx.CrusaderGun', 'damage.primary', 90)])]);
    lw.step(150);
    const after = log.filter((l) => l.tick > 41);
    expect(log[0]?.delta).toBe(-60);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((l) => l.delta === -90)).toBe(true);
  });

  it('an existing tank moves at the new speed', () => {
    const run = (stack: OverlayV1[]): number => {
      const lw = liveWorld();
      const c = lw.spawn('fx.Crusader', 1, 100, 100);
      if (stack.length > 0) lw.apply(stack);
      lw.world.enqueue({ type: 'move', player: 1, objects: [c.id], to: { x: 700, y: 100 } });
      lw.step(150);
      return c.pos.x - 100;
    };
    const slow = run([]);
    const fast = run([overlay('s', [mul('locomotors', 'fx.TreadLoco', 'speed', 2), mul('locomotors', 'fx.TreadLoco', 'acceleration', 4)])]);
    // 60 units/s over 5 s: about 300 less the acceleration ramp; doubled speed covers clearly more than 1.5 times that
    expect(slow).toBeGreaterThan(150);
    expect(fast).toBeGreaterThan(slow * 1.5);
  });

  it('a speed change in the middle of a move takes effect: the tank speeds up from the tick of the apply', () => {
    const lw = liveWorld();
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    lw.world.enqueue({ type: 'move', player: 1, objects: [c.id], to: { x: 900, y: 100 } });
    lw.step(90);
    const at = c.pos.x;
    lw.step(30);
    const slowPerTick = (c.pos.x - at) / 30;
    lw.apply([overlay('s', [mul('locomotors', 'fx.TreadLoco', 'speed', 2), mul('locomotors', 'fx.TreadLoco', 'acceleration', 10)])]);
    lw.step(60);
    const mark = c.pos.x;
    lw.step(30);
    const fastPerTick = (c.pos.x - mark) / 30;
    expect(slowPerTick).toBeCloseTo(2, 0); // 60 / 30
    expect(fastPerTick).toBeGreaterThan(slowPerTick * 1.7);
  });

  it('ref swap keeps the clip and reload state (the Overlord fires once, then its gun is swapped to a clone)', () => {
    const lw = liveWorld();
    const o = lw.spawn('fx.Overlord', 1, 100, 100);
    const d = lw.spawn('fx.Dummy', 2, 170, 100);
    lw.world.enqueue({ type: 'attackObject', player: 1, objects: [o.id], target: d.id });
    lw.step(7); // the first shot, then 300 ms (9 ticks) between the two rounds of the clip
    const slot = weapons(o);
    expect(slot.ammoOf('primary')).toEqual({ remaining: 1, clipSize: 2 });
    lw.apply([overlay('swap', [
      clone('weapons', 'ov.OverlordGun_MOD_Overlord', 'fx.OverlordGun'), set('weapons', 'ov.OverlordGun_MOD_Overlord', 'damage.primary', 200),
      set('objects', 'fx.Overlord', 'weaponSets[key=].weapons[slot=primary].ref', 'ov.OverlordGun_MOD_Overlord'),
    ])]);
    expect(slot.def('primary')?.id).toBe('ov.OverlordGun_MOD_Overlord');
    expect(slot.ammoOf('primary')).toEqual({ remaining: 1, clipSize: 2 });
    expect(slot.status('primary')).not.toBe('outOfAmmo');
  });

  it('"only this unit": a clone changes the Crusader and leaves the Comanche that shares the gun alone', () => {
    const lw = liveWorld();
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    const h = lw.spawn('fx.Comanche', 1, 100, 140);
    lw.apply([overlay('only', [
      clone('weapons', 'ov.CrusaderGun_MOD_Crusader', 'fx.CrusaderGun'), set('weapons', 'ov.CrusaderGun_MOD_Crusader', 'damage.primary', 120),
      set('objects', 'fx.Crusader', 'weaponSets[key=].weapons[slot=primary].ref', 'ov.CrusaderGun_MOD_Crusader'),
    ])]);
    expect(weapons(c).def('primary')?.primaryDamage).toBe(120);
    expect(weapons(h).def('primary')?.primaryDamage).toBe(60);
    // a unit created afterwards sees the new set
    expect(weapons(lw.spawn('fx.Crusader', 1, 100, 180)).def('primary')?.primaryDamage).toBe(120);
  });

  it('removing the stack puts an ref-swapped unit back on the original gun, and the clone entry goes away', () => {
    const lw = liveWorld();
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    lw.apply([overlay('only', [
      clone('weapons', 'ov.G', 'fx.CrusaderGun'), set('objects', 'fx.Crusader', 'weaponSets[key=].weapons[slot=primary].ref', 'ov.G'),
    ])]);
    expect(lw.world.content.weapons?.has('ov.G')).toBe(true);
    expect(weapons(c).def('primary')?.id).toBe('ov.G');
    lw.apply([]);
    expect(weapons(c).def('primary')?.id).toBe('fx.CrusaderGun');
    expect(lw.world.content.weapons?.has('ov.G')).toBe(false);
  });
});

describe('live › refusals', () => {
  it('a geometry change is refused overlayNotLive', () => {
    const lw = liveWorld();
    lw.spawn('fx.Crusader', 1, 100, 100);
    lw.step(2);
    const hash = lw.world.hash();
    const state = lw.world.contentState();
    const events = lw.apply([overlay('g', [set('objects', 'fx.Crusader', 'cost.money', 5), set('objects', 'fx.Crusader', 'geometry.majorRadius', 30)])]);
    expect(rejections(events)).toEqual([{
      type: 'commandRejected', tick: 3, player: 1, commandType: 'overlay.apply', objects: [], reason: 'overlayNotLive',
      detail: { notLive: [{ kind: 'objects', entry: 'fx.Crusader', path: 'geometry.majorRadius' }] },
    }]);
    expect(events.filter((e) => e.type === 'overlayApplied')).toEqual([]);
    expect(lw.world.contentState()).toEqual(state);
    expect(lw.world.content.template('fx.Crusader')?.cost.money).toBe(0); // the cost patch of the same stack did not apply either
    expect(lw.world.content.template('fx.Crusader')?.geometry.majorRadius).toBe(15);
    expect(lw.world.hash()).not.toBe(0);
    void hash;
  });

  it('a geometry change is refused overlayNotLive (the world hashes as if the command was never sent)', () => {
    const a = liveWorld();
    const b = liveWorld();
    for (const lw of [a, b]) lw.spawn('fx.Crusader', 1, 100, 100);
    b.world.enqueue({ type: 'overlay.apply', player: 1, stack: [overlay('g', [set('objects', 'fx.Crusader', 'geometry.majorRadius', 30)])] });
    for (let i = 0; i < 3; i++) {
      a.step();
      b.step();
      expect(b.world.hash()).toBe(a.world.hash());
    }
  });

  it('an invalid stack is overlayInvalid with the issues, full paths included', () => {
    const lw = liveWorld();
    const events = lw.apply([overlay('bad', [set('objects', 'fx.Crusader', 'weaponSets[key=nope].weapons[slot=primary].ref', 'fx.CrusaderGun')])]);
    const [r] = rejections(events);
    expect(r).toMatchObject({ reason: 'overlayInvalid', objects: [], commandType: 'overlay.apply' });
    expect((r?.detail as { issues: { code: string; path: string; patch: number; overlay: string }[] }).issues).toMatchObject([
      { code: 'no-such-item', path: 'weaponSets[key=nope].weapons[slot=primary].ref', patch: 0, overlay: 'bad' },
    ]);
  });

  it('a new object (a clone of an object) is restart-only', () => {
    const lw = liveWorld();
    const [r] = rejections(lw.apply([overlay('o', [clone('objects', 'ov.Tank', 'fx.Crusader')])]));
    expect(r).toMatchObject({ reason: 'overlayNotLive', detail: { notLive: [{ kind: 'objects', entry: 'ov.Tank', path: '' }] } });
  });

  it('a field the registry does not list is refused, whatever it is (label-like and structural fields)', () => {
    const lw = liveWorld();
    for (const [kind, entry, path, value] of [
      ['objects', 'fx.Crusader', 'buildable', 'yes'], ['objects', 'fx.Crusader', 'kinds', ['vehicle']], ['weapons', 'fx.CrusaderGun', 'targets', ['air']],
      ['weapons', 'fx.CrusaderGun', 'damage.type', 'normal'], ['locomotors', 'fx.TreadLoco', 'surfaces', ['air']],
    ] as const) {
      const [r] = rejections(lw.apply([overlay('r', [set(kind, entry, path, value)])]));
      expect(r?.reason, `${kind} ${path}`).toBe('overlayNotLive');
    }
  });

  it('a controller never tunes and a world without live content says overlaysDisabled', () => {
    const lw = liveWorld();
    expect(rejections(lw.apply([], 'ai')).map((r) => r.reason)).toEqual(['overlayNotAllowed']);
    const plain = liveWorld({ live: false });
    expect(rejections(plain.apply([])).map((r) => r.reason)).toEqual(['overlaysDisabled']);
  });
});

describe('live › worlds do not share', () => {
  it('an overlay in one world leaves a second world unchanged', () => {
    const a = liveWorld();
    const b = liveWorld();
    const cb = b.spawn('fx.Crusader', 1, 100, 100);
    a.spawn('fx.Crusader', 1, 100, 100);
    const before = b.world.hash();
    a.apply([overlay('o', [set('weapons', 'fx.CrusaderGun', 'damage.primary', 999), set('objects', 'fx.Crusader', 'cost.money', 1), mul('locomotors', 'fx.TreadLoco', 'speed', 3)])]);
    expect(a.world.content.weapons?.get('fx.CrusaderGun')?.primaryDamage).toBe(999);
    expect(b.world.content.weapons?.get('fx.CrusaderGun')?.primaryDamage).toBe(60);
    expect(b.world.content.template('fx.Crusader')?.cost.money).toBe(0);
    expect(b.world.content.locomotors?.get('fx.TreadLoco')?.speed).toBe(2);
    expect(weapons(cb).def('primary')?.primaryDamage).toBe(60);
    b.step();
    const c = liveWorld();
    c.spawn('fx.Crusader', 1, 100, 100);
    c.step();
    expect(b.world.hash()).toBe(c.world.hash());
    void before;
    // the same through the scenario runner: one `RunOptions.content` (the CLI shares it between scenarios) is untouched by a scenario that applies an overlay
    const kit = kitFor('fixture:mini');
    const shared = compileContent(kit.ruleset);
    expect(runScenario(load('synthetic', 'm7-live-damage'), { content: shared, ruleset: kit.ruleset, parts: kit.parts }).liveContent).toHaveLength(1);
    const baseSc = load('synthetic', 'm7-live-damage-base');
    expect(runScenario(baseSc, { content: shared, parts: kit.parts }).hashes.values).toEqual(baseSc.hashes?.values);
    expect(shared.weapons?.get('fx.CrusaderGun')?.primaryDamage).toBe(60);
  });

  it('content is claimed: a world over content that a live world updates in place is refused, in both orders', () => {
    const input = miniRuleset();
    const content = compileContent(input);
    const map = flat(120, 80);
    const mk = (c: typeof content, live: boolean): void => {
      const parts = realParts(map, c);
      createSim({
        seed: 1, content: parts.content ?? c, map, players: LIVE_PLAYERS, factories: parts.factories, services: parts.services,
        ...(live ? { live: { ruleset: input, prepare: parts.prepare as (x: typeof c) => typeof c } } : {}),
      });
    };
    mk(content, true);
    expect(() => mk(content, false)).toThrow(/belongs to a world with live content/);
    expect(() => mk(content, true)).toThrow(/already used by another world/);
    const shared = compileContent(input);
    mk(shared, false);
    expect(() => mk(shared, true)).toThrow(/already used by another world/);
    mk(shared, false); // two plain worlds may still share
  });
});

describe('live › the hash and the content state', () => {
  it('a world that applied an overlay and a world that did not hash alike while the diff is empty, and apart while it is not', () => {
    const base = liveWorld();
    const x = liveWorld();
    for (const lw of [base, x]) lw.spawn('fx.Crusader', 1, 100, 100);
    base.step(3);
    x.step(2);
    x.apply([overlay('noop', [set('objects', 'fx.Crusader', 'cost.money', 0)])]); // sets the value it already has
    expect(x.world.contentState()).toMatchObject({ stackHash: expect.stringMatching(/^[0-9a-f]{8}$/), liveDiffHash: null, applies: 1 });
    expect(x.world.hash()).toBe(base.world.hash());
    x.apply([overlay('real', [set('objects', 'fx.Crusader', 'cost.money', 5)])]);
    base.step();
    expect(x.world.contentState().liveDiffHash).toMatch(/^[0-9a-f]{8}$/);
    expect(x.world.hash()).not.toBe(base.world.hash());
  });

  it('apply then revert in one tick keeps the base hashes, and so does a later revert once the objects are back (hashes at each tick)', () => {
    const a = liveWorld();
    const b = liveWorld();
    const drive = (lw: LiveWorld): void => {
      const c = lw.spawn('fx.Crusader', 1, 100, 100);
      const d = lw.spawn('fx.Dummy', 2, 160, 100);
      lw.world.enqueue({ type: 'attackObject', player: 1, objects: [c.id], target: d.id });
    };
    drive(a);
    drive(b);
    const s = overlay('s', [mul('weapons', 'fx.CrusaderGun', 'damage.primary', 3), mul('locomotors', 'fx.TreadLoco', 'speed', 2), set('objects', 'fx.Crusader', 'cost.money', 5)]);
    for (let t = 1; t <= 20; t++) {
      if (t === 10) {
        b.world.enqueue({ type: 'overlay.apply', player: 1, stack: [s] });
        b.world.enqueue({ type: 'overlay.apply', player: 1, stack: [] });
      }
      a.step();
      b.step();
      expect(b.world.hash(), `tick ${t}`).toBe(a.world.hash());
    }
    expect(b.world.contentState()).toMatchObject({ liveDiffHash: null, applies: 2 });
    expect(b.world.content.weapons?.get('fx.CrusaderGun')?.primaryDamage).toBe(60);
  });

  it('contentState carries the start content hash, the stack hash of the last apply and the diff hash', () => {
    const lw = liveWorld();
    const start = lw.world.content.contentHash;
    expect(lw.world.contentState()).toEqual({ startContentHash: start, stackHash: null, liveDiffHash: null, applies: 0 });
    const s = overlay('s', [set('objects', 'fx.Crusader', 'cost.money', 5)]);
    lw.apply([s]);
    const one = lw.world.contentState();
    expect(one).toMatchObject({ startContentHash: start, applies: 1 });
    expect(one.stackHash).not.toBeNull();
    lw.apply([s]); // the same stack again: idempotent
    expect(lw.world.contentState()).toEqual({ ...one, applies: 2 });
    lw.apply([]);
    expect(lw.world.contentState()).toEqual({ startContentHash: start, stackHash: expect.stringMatching(/^[0-9a-f]{8}$/), liveDiffHash: null, applies: 3 });
    expect(lw.world.contentState().stackHash).not.toBe(one.stackHash);
  });
});

describe('live › a world that started with overlays (the start stack)', () => {
  const start = overlay('start', [set('objects', 'fx.Crusader', 'cost.money', 700), set('weapons', 'fx.CrusaderGun', 'damage.primary', 70)]);

  it('applying the start stack again changes nothing, and [] is Vanilla (stock values) when the start changes are live', () => {
    const lw = liveWorld({ startStack: [start] });
    expect(lw.world.content.template('fx.Crusader')?.cost.money).toBe(700);
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    expect(rejections(lw.apply([start]))).toEqual([]);
    expect(lw.world.contentState().liveDiffHash).toBeNull();
    lw.apply([]);
    expect(lw.world.content.template('fx.Crusader')?.cost.money).toBe(0);
    expect(weapons(c).def('primary')?.primaryDamage).toBe(60);
    expect(lw.world.contentState().liveDiffHash).toMatch(/^[0-9a-f]{8}$/); // Vanilla differs from where this world started
  });

  it('undoing a restart-only change of the start stack is refused: the panel offers a restart', () => {
    const lw = liveWorld({ startStack: [overlay('geo', [set('objects', 'fx.Crusader', 'geometry.majorRadius', 20)])] });
    const [r] = rejections(lw.apply([]));
    expect(r).toMatchObject({ reason: 'overlayNotLive', detail: { notLive: [{ kind: 'objects', entry: 'fx.Crusader', path: 'geometry.majorRadius' }] } });
    expect(rejections(lw.apply([overlay('geo', [set('objects', 'fx.Crusader', 'geometry.majorRadius', 20)])]))).toEqual([]);
  });
});

describe('live › incremental compile equals full compile (property)', () => {
  const norm = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (x instanceof Map ? Object.fromEntries([...x].sort(([a], [b]) => (a < b ? -1 : 1))) : x)));
  const contentOf = (c: { templates: readonly unknown[]; weapons?: unknown; armors?: unknown; locomotors?: unknown }): unknown =>
    norm({ templates: c.templates, weapons: c.weapons, armors: c.armors, locomotors: c.locomotors });

  /** Concrete live edits of the fixture: a patch factory per catalogue row, fed a seeded number. */
  const EDITS: ((n: number) => OverlayV1['patches'][number])[] = [
    (n) => set('weapons', 'fx.OverlordGun', 'damage.primary', 50 + n),
    (n) => mul('weapons', 'fx.OverlordGun', 'damage.secondary', 1 + n / 100),
    (n) => set('weapons', 'fx.OverlordGun', 'damage.primaryRadius', n % 20),
    (n) => mul('weapons', 'fx.CrusaderGun', 'range', 0.5 + (n % 10) / 10),
    (n) => set('weapons', 'fx.OverlordGun', 'minRange', n % 30),
    (n) => set('weapons', 'fx.OverlordGun', 'delayBetweenShotsMs.min', 100 + n * 10),
    (n) => set('weapons', 'fx.OverlordGun', 'delayBetweenShotsMs.max', 400 + n * 10),
    (n) => set('weapons', 'fx.OverlordGun', 'clipSize', 1 + (n % 5)),
    (n) => set('weapons', 'fx.OverlordGun', 'clipReloadMs', 1000 + n * 10),
    (n) => set('weapons', 'fx.OverlordGun', 'autoReloadWhenIdleMs', n * 10),
    (n) => set('weapons', 'fx.OverlordGun', 'preAttackDelayMs', n * 10),
    (n) => mul('weapons', 'fx.OverlordGun', 'projectileSpeed', 0.5 + (n % 7) / 4),
    (n) => set('weapons', 'fx.OverlordGun', 'scatter.radius', n % 9),
    (n) => set('weapons', 'fx.OverlordGun', 'scatter.vsInfantry', n % 6),
    (n) => set('weapons', 'fx.OverlordGun', 'bonuses[condition=veteran,field=damage].percent', 100 + n),
    (n) => set('armors', 'fx.TankArmor', 'damagePercent.armorPiercing', n),
    (n) => set('armors', 'fx.TankArmor', 'damagePercent.flame', n),
    (n) => mul('locomotors', 'fx.TreadLoco', 'speed', 0.5 + (n % 8) / 4),
    (n) => set('locomotors', 'fx.TreadLoco', 'speedDamaged', 10 + n),
    (n) => set('locomotors', 'fx.TreadLoco', 'acceleration', 100 + n * 10),
    (n) => set('locomotors', 'fx.TreadLoco', 'braking', 300 + n * 10),
    (n) => set('locomotors', 'fx.TreadLoco', 'turnRateDegPerSec', 30 + n),
    (n) => set('locomotors', 'fx.TreadLoco', 'lift', n),
    (n) => set('objects', 'fx.Crusader', 'cost.money', 100 + n * 10),
    (n) => set('objects', 'fx.Crusader', 'cost.buildTimeSec', 1 + n / 10),
    (n) => set('objects', 'fx.Crusader', 'vision.range', 50 + n * 3),
    (n) => set('objects', 'fx.Crusader', 'vision.shroudClearRange', 40 + n * 3),
    (n) => set('objects', 'fx.Crusader', 'experience.value', [n, n + 1, n + 2, n + 3]),
    (n) => set('objects', 'fx.Crusader', 'experience.required', [0, 100 + n, 200 + n, 300 + n]),
    (n) => set('objects', 'fx.Crusader', 'components[key=body].config.maxHealth', 100 + n * 10),
    (n) => set('objects', 'fx.Crusader', 'components[key=body].config.initialHealth', 100 + n * 5),
    (n) => set('objects', 'fx.Comanche', 'weaponSets[key=].weapons[slot=primary].ref', n % 2 === 0 ? 'fx.OverlordGun' : 'fx.CrusaderGun'),
    (n) => set('objects', 'fx.Crusader', 'armorSets[key=].armor', n % 2 === 0 ? 'fx.HeavyArmor' : 'fx.TankArmor'),
    (n) => set('objects', 'fx.Crusader', 'locomotorSets[set=normal].refs', [n % 2 === 0 ? 'fx.FastLoco' : 'fx.TreadLoco']),
  ];

  it('200 seeded random edits: the live world\'s definitions deep-equal a full compile of the overlaid ruleset (templates, weapons, armours, locomotors)', () => {
    let seed = 12345;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 0x100000000;
    };
    const catalogue = liveRuleset();
    for (let i = 0; i < 200; i++) {
      const lw = liveWorld({ ruleset: catalogue });
      lw.spawn('fx.Crusader', 1, 100, 100);
      lw.spawn('fx.Overlord', 1, 100, 140);
      const count = 1 + Math.floor(next() * 4);
      const patches: OverlayV1['patches'] = [];
      for (let k = 0; k < count; k++) patches.push((EDITS[Math.floor(next() * EDITS.length)] as (n: number) => OverlayV1['patches'][number])(Math.floor(next() * 40)));
      const stack = [overlay(`r${i}`, patches)];
      const events = lw.apply(stack);
      if (rejections(events).length > 0) throw new Error(`edit ${i} ${JSON.stringify(patches)} was refused: ${JSON.stringify(rejections(events))}`);
      // a second, different stack on the same world: the in-place state carries no history
      const second = [overlay(`s${i}`, [(EDITS[Math.floor(next() * EDITS.length)] as (n: number) => OverlayV1['patches'][number])(Math.floor(next() * 40))])];
      lw.apply(second);
      // the full compile: the same stack applied before compile, then the parts' transform
      const full = liveWorld({ ruleset: catalogue, startStack: second, live: false });
      expect(contentOf(lw.world.content), `edit ${i}: ${JSON.stringify(patches)} then ${JSON.stringify(second[0]?.patches)}`).toEqual(contentOf(full.world.content));
    }
  });
});

describe('live › the registry: one pickup test per row', () => {
  interface Row {
    /** What the row's patch is applied to. */
    kind: string; entry: string; path: string; value: unknown;
    /** Reads the field THROUGH an existing object, before and after. */
    observe(lw: LiveWorld, subject: SimObject): unknown;
    spawn: string;
    before: unknown; after: unknown;
    /** `newObjects` rows: what an object created afterwards sees. */
    created?: unknown;
    /** The observation changes the object (it adds points): read "after" on a second object that existed before the apply. */
    second?: true;
  }
  const w = (f: (d: WeaponDef, s: CombatWeaponsSlot) => unknown) => (_lw: LiveWorld, o: SimObject): unknown => f(weapons(o).def('primary') as WeaponDef, weapons(o));
  const wRow = (path: string, value: unknown, observe: (d: WeaponDef, s: CombatWeaponsSlot) => unknown, before: unknown, after: unknown): Row => ({
    kind: 'weapons', entry: 'fx.OverlordGun', path, value, observe: w(observe), spawn: 'fx.Overlord', before, after,
  });
  const lRow = (path: string, value: unknown, observe: (l: Locomotor) => unknown, before: unknown, after: unknown): Row => ({
    kind: 'locomotors', entry: 'fx.TreadLoco', path, value, observe: (_lw, o) => observe(loco(o)), spawn: 'fx.Crusader', before, after,
  });
  const oRow = (path: string, value: unknown, observe: Row['observe'], before: unknown, after: unknown, extra: Partial<Row> = {}): Row => ({
    kind: 'objects', entry: 'fx.Crusader', path, value, observe, spawn: 'fx.Crusader', before, after, ...extra,
  });
  const near = (v: unknown): unknown => (typeof v === 'number' ? Number(v.toFixed(6)) : v);

  const DRIVERS: Record<string, Row> = {
    'weapons|damage.primary': wRow('damage.primary', 100, (d) => d.primaryDamage, 80, 100),
    'weapons|damage.secondary': wRow('damage.secondary', 30, (d) => d.secondaryDamage, 20, 30),
    'weapons|damage.primaryRadius': wRow('damage.primaryRadius', 8, (d) => d.primaryRadius, 5, 8),
    'weapons|damage.secondaryRadius': wRow('damage.secondaryRadius', 12, (d) => d.secondaryRadius, 10, 12),
    'weapons|range': wRow('range', 190, (_d, s) => s.rangeOf('primary'), 172.5, 187.5),
    'weapons|minRange': wRow('minRange', 20, (d) => d.minRange, 0, 20),
    'weapons|delayBetweenShotsMs.min': wRow('delayBetweenShotsMs.min', 450, (d) => d.delayMinTicks, 9, 14),
    'weapons|delayBetweenShotsMs.max': wRow('delayBetweenShotsMs.max', 450, (d) => d.delayMaxTicks, 9, 14),
    'weapons|clipSize': wRow('clipSize', 3, (_d, s) => s.ammoOf('primary'), { remaining: 2, clipSize: 2 }, { remaining: 2, clipSize: 3 }),
    'weapons|clipReloadMs': wRow('clipReloadMs', 3000, (_d, s) => s.clipReloadTicks('primary'), 60, 90),
    'weapons|autoReloadWhenIdleMs': wRow('autoReloadWhenIdleMs', 2000, (d) => d.native.autoReloadWhenIdleTicks, 30, 60),
    'weapons|preAttackDelayMs': wRow('preAttackDelayMs', 600, (d) => d.preAttackDelayTicks, 9, 18),
    'weapons|projectileSpeed': wRow('projectileSpeed', 600, (d) => d.projectileSpeed, 10, 20),
    'weapons|scatter.radius': wRow('scatter.radius', 6, (d) => scatterOf(d).radius, 3, 6),
    'weapons|scatter.vsInfantry': wRow('scatter.vsInfantry', 5, (d) => scatterOf(d).vsInfantry, 2, 5),
    'weapons|bonuses[].percent': wRow('bonuses[condition=veteran,field=damage].percent', 150, (d) => d.bonuses[0]?.multiplier, 1.25, 1.5),
    'armors|damagePercent.*': {
      kind: 'armors', entry: 'fx.TankArmor', path: 'damagePercent.armorPiercing', value: 40, spawn: 'fx.Crusader',
      observe: (_lw, o) => o.slots.body?.armorAdjust('armorPiercing', 100), before: 100, after: 40,
    },
    'locomotors|speed': lRow('speed', 90, (l) => near(l.maxSpeed('pristine')), 2, 3),
    'locomotors|speedDamaged': lRow('speedDamaged', 50, (l) => near(l.maxSpeed('reallyDamaged')), near(40 / 30), near(50 / 30)),
    'locomotors|minSpeed': lRow('minSpeed', 6, (l) => near(l.minSpeed), 0, 0.2),
    'locomotors|acceleration': lRow('acceleration', 900, (l) => near(l.maxAcceleration('pristine')), near(600 / 900), 1),
    'locomotors|accelerationDamaged': lRow('accelerationDamaged', 450, (l) => near(l.maxAcceleration('reallyDamaged')), near(400 / 900), 0.5),
    'locomotors|braking': lRow('braking', 1800, (l) => near(l.braking), 1, 2),
    'locomotors|turnRateDegPerSec': lRow('turnRateDegPerSec', 90, (l) => near(l.maxTurnRate('pristine')), near(Math.PI / 30), near(Math.PI / 60)),
    'locomotors|turnRateDamagedDegPerSec': lRow('turnRateDamagedDegPerSec', 45, (l) => near(l.maxTurnRate('reallyDamaged')), near(Math.PI / 60), near(Math.PI / 120)),
    'locomotors|lift': lRow('lift', 90, (l) => near(l.maxLift('pristine')), 0, 0.1),
    'locomotors|liftDamaged': lRow('liftDamaged', 90, (l) => near(l.maxLift('reallyDamaged')), 0, 0.1),
    'objects|cost.money': oRow('cost.money', 675, (lw, o) => lw.world.services.economy.calcCostToBuild(1, o.template), 900, 675),
    // 10 s is 300 frames; the unpowered player of the fixture takes the stock low-energy factor (x2) on it, and 8 s keeps the ratio 0.8: 600 -> 480
    'objects|cost.buildTimeSec': oRow('cost.buildTimeSec', 8, (lw, o) => lw.world.services.economy.calcTimeToBuild(1, o.template), 600, 480),
    'objects|vision.range': oRow('vision.range', 250, (_lw, o) => o.template.visionRange, 150, 250),
    'objects|vision.shroudClearRange': oRow('vision.shroudClearRange', 250, (lw, o) => {
      // a cell 200 away from the Crusader: shrouded while it sees 150, clear once it sees 250 (a vision pass has run in between)
      const v = lw.world.vision;
      const size = v.cellSize;
      return v.cell(1, Math.floor((o.pos.x + 200) / size), Math.floor(o.pos.y / size));
    }, 'shrouded', 'clear'),
    'objects|experience.value': oRow('experience.value', [300, 100, 200, 400], (_lw, o) => o.slots.experience?.experienceValue(), 100, 300),
    // 150 points: regular while veteran needs 200, veteran once it needs 100. Observing adds the points, so the "after" is read on a second object that existed before the apply
    'objects|experience.required': oRow('experience.required', [0, 100, 300, 600], (_lw, o) => {
      o.slots.experience?.addScaled(150);
      return (o.slots.experience as unknown as { level: string }).level;
    }, 'regular', 'veteran', { second: true }),
    'objects|components[].config.maxHealth': oRow('components[key=body].config.maxHealth', 600, (_lw, o) => o.slots.body?.maxHealth, 480, 480, { created: 600 }),
    'objects|components[].config.initialHealth': oRow('components[key=body].config.initialHealth', 300, (_lw, o) => o.slots.body?.health, 480, 480, { created: 300 }),
    'objects|weaponSets[].weapons[].ref': oRow('weaponSets[key=].weapons[slot=primary].ref', 'fx.OverlordGun', (_lw, o) => weapons(o).def('primary')?.id, 'fx.CrusaderGun', 'fx.OverlordGun'),
    'objects|armorSets[].armor': oRow('armorSets[key=].armor', 'fx.HeavyArmor', (_lw, o) => o.slots.body?.armorAdjust('armorPiercing', 100), 100, 50),
    'objects|locomotorSets[].refs': oRow('locomotorSets[set=normal].refs', ['fx.FastLoco'], (_lw, o) => near(loco(o).maxSpeed('pristine')), 2, 3),
    // Milestone 6b (plan 5.11): the kernel reads the definitions in place, at the next purchase / recharge
    'sciences|purchaseCost': {
      kind: 'sciences', entry: 'fx.SciStrike', path: 'purchaseCost', value: 3, spawn: 'fx.Crusader',
      observe: (lw) => lw.world.content.sciences.get('fx.SciStrike')?.purchaseCost, before: 1, after: 3,
    },
    // GLA milestone: the tunnel networks read the game data at every enter; the apply assigns it into the world's (private) game data
    'gameData|maxTunnelCapacity': {
      kind: 'gameData', entry: 'gameData', path: 'maxTunnelCapacity', value: 4, spawn: 'fx.Crusader',
      observe: (lw) => lw.world.players[1]?.tunnels.capacity(), before: 10, after: 4,
    },
    'specialPowers|reloadMs': {
      kind: 'specialPowers', entry: 'fx.PowerStrike', path: 'reloadMs', value: 60000, spawn: 'fx.Crusader',
      observe: (lw) => lw.world.content.specialPowers.get('fx.PowerStrike')?.reloadTicks, before: 900, after: 1800,
    },
  };

  it('every row of the registry has a driver, and no driver is for a row that does not exist', () => {
    expect(LIVE_FIELDS).toHaveLength(41);
    expect(Object.keys(DRIVERS).sort()).toEqual(LIVE_FIELDS.map((r) => `${r.kind}|${r.pattern}`).sort());
  });

  it.each(LIVE_FIELDS.map((r) => [`${r.kind} ${r.pattern} (${r.policy})`, r] as const))('%s', (_name, rowDef) => {
    const d = DRIVERS[`${rowDef.kind}|${rowDef.pattern}`] as Row;
    const lw = liveWorld({ ruleset: liveRuleset() });
    const subject = lw.spawn(d.spawn, 1, 100, 100);
    const other = d.second === true ? lw.spawn(d.spawn, 1, 100, 140) : subject;
    expect(d.observe(lw, subject), 'before').toEqual(d.before);
    const events = lw.apply([overlay('row', [set(d.kind, d.entry, d.path, d.value)])]);
    expect(rejections(events)).toEqual([]);
    expect(events.filter((e) => e.type === 'overlayApplied')).toHaveLength(1);
    lw.step(2); // a vision pass and a scheduler pass over the changed content
    expect(d.observe(lw, other), 'after, on an object that existed before').toEqual(d.after);
    if (rowDef.policy === 'newObjects') {
      const fresh = lw.spawn(d.spawn, 1, 100, 140);
      expect(d.observe(lw, fresh), 'a new object sees it').toEqual(d.created);
    }
  });

  it.each([['weapons'], ['armors'], ['locomotors']])('%s clone: a new entry in the same map, usable at once', (kind) => {
    const from = { weapons: 'fx.CrusaderGun', armors: 'fx.TankArmor', locomotors: 'fx.TreadLoco' }[kind] as string;
    const lw = liveWorld({ ruleset: liveRuleset() });
    const map = (lw.world.content as unknown as Record<string, Map<string, unknown>>)[kind] as Map<string, unknown>;
    const old = map.get(from);
    const events = lw.apply([overlay('c', [clone(kind, 'ov.X', from)])]);
    expect(rejections(events)).toEqual([]);
    expect(map.get('ov.X')).toEqual({ ...(old as object), id: 'ov.X' });
    expect(map.get(from)).toBe(old); // the source keeps its identity
  });
});

describe('live › vision and experience: the read sites the plan left open', () => {
  it('vision.shroudClearRange: an existing object refreshes its look on the next update (live, not new objects only)', () => {
    const lw = liveWorld({ ruleset: liveRuleset() });
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    lw.step(2);
    const cell = (dx: number): string => lw.world.vision.cell(1, Math.floor((c.pos.x + dx) / lw.world.vision.cellSize), Math.floor(c.pos.y / lw.world.vision.cellSize));
    expect([cell(100), cell(200)]).toEqual(['clear', 'shrouded']);
    lw.apply([overlay('v', [set('objects', 'fx.Crusader', 'vision.shroudClearRange', 250)])]);
    lw.step(1);
    expect([cell(100), cell(200)]).toEqual(['clear', 'clear']);
  });

  it('vision.range: a guarding Crusader goes for an enemy beyond its guard range once the range grows (the guard state reads the template each scan)', () => {
    const lw = liveWorld({ ruleset: liveRuleset() });
    const c = lw.spawn('fx.Crusader', 1, 100, 100);
    const inner = 150 * lw.world.gameData.guardInnerModifierHuman;
    lw.spawn('fx.Dummy', 2, 100 + inner + 40, 100); // beyond the inner guard range of vision 150; map revealed so sight is not what decides
    lw.world.enqueue({ type: 'debug.reveal', player: 1, to: 1 });
    lw.world.enqueue({ type: 'guardPosition', player: 1, objects: [c.id], at: { x: 100, y: 100 } });
    const shots = (): number => lw.events.filter((e) => e.type === 'weaponFired').length;
    lw.step(150);
    expect(shots()).toBe(0);
    lw.apply([overlay('v', [set('objects', 'fx.Crusader', 'vision.range', 300)])]);
    lw.step(250);
    expect(shots()).toBeGreaterThan(0);
  });

  it('experience: the kill of an existing Crusader earns the killer the NEW value (250, not 100)', () => {
    const run = (extra: OverlayV1['patches']): number => {
      const lw = liveWorld({ ruleset: liveRuleset() });
      const killer = lw.spawn('fx.Crusader', 1, 100, 100);
      const victim = lw.spawn('fx.Crusader', 2, 160, 100);
      lw.apply([overlay('x', [set('weapons', 'fx.CrusaderGun', 'damage.primary', 5000), ...extra])]); // one shot kills the 480 HP victim
      lw.world.enqueue({ type: 'attackObject', player: 1, objects: [killer.id], target: victim.id });
      lw.step(30);
      expect(lw.events.some((e) => e.type === 'objectDied')).toBe(true);
      return (killer.slots.experience as unknown as { value: number }).value;
    };
    expect(run([])).toBe(100); // the fixture's regular-level value
    expect(run([set('objects', 'fx.Crusader', 'experience.value', [250, 100, 200, 400])])).toBe(250);
  });
});
