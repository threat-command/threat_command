// `holdToClaim` (FI-6b-2, docs/components/hold-to-claim.md): the Kiln Levy's capture, on the real 2050 content. The four scenarios under scenarios/u2050/units/claim pin the behaviour end to end
// (30 s, 15 s with Claim Crews, a contest, a garrison); these tests pin what a scenario cannot reach: the exact scan arithmetic, the verdict and the one-claim rule, the drain, the dead and the
// redirected Levy, the live read of the upgrade, the empty board's hash, the RNG stream and the save in the middle of a claim.
import { describe, expect, it } from 'vitest';
import type { CommandDef, HashWriter, PlayerSetup, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { ClaimBoard, claimsOf } from '../../src/combat/claims';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { garrisonOf } from '../../src/contain/garrison';
import { partsU2050 } from '../../src/parts/u2050';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const CLAIM = 'u2050.Ability_LevyCapture';
const CREWS = 'u2050.Upgrade_ClaimCrews';
const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

const rejects = (w: U2050World): number => w.events.filter((e) => e.type === 'commandRejected').length;
const button = (w: U2050World, o: SimObject): CommandDef => powerButton(w.world, o, CLAIM) as CommandDef;
const verdict = (w: U2050World, o: SimObject, target: SimObject): string | null => powerTargetVerdict(w.world, o.owner, button(w, o), { obj: target.id }, o);

/** Runs to tick `t` exactly. */
function to(w: U2050World, t: number): void {
  while (w.world.tick < t) w.run(1);
}

/** The press: enqueue, run one tick, and say whether it was taken. */
function press(w: U2050World, levy: SimObject, target: SimObject): boolean {
  const before = rejects(w);
  w.world.enqueue({ type: 'specialPower', player: levy.owner, objects: [levy.id], power: CLAIM, target: target.id } as never);
  w.run(1);
  return rejects(w) === before;
}

/** A Kiln Levy standing beside a neutral Depot (a structure with no garrison), at tick 195: the power is ready (its reload is 6 s) and the next scan beat is tick 210. */
function beside(extra?: (w: U2050World) => void, seed = 5): { w: U2050World; depot: SimObject; levy: SimObject } {
  const w = u2050World(seed);
  const depot = w.make('u2050.Depot', 0, 800, 800);
  const levy = w.make('u2050.Levy', KILN, 736, 800); // 64 from the centre: within 30 of the Depot's edge (reach 54)
  extra?.(w);
  to(w, 195);
  return { w, depot, levy };
}

const progress = (w: U2050World, depot: SimObject): number | undefined => claimsOf(w.world)?.of(depot.id)?.progress;

describe('the gate', () => {
  it('the 2050 content registers the factory; a ruleset without the component registers none', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('holdToClaim');
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'holdToClaim');
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('holdToClaim');
  });

  it('only the Levy carries the component, and its button names the neutral and the enemy object target', () => {
    const w = u2050World(5);
    const carriers = w.world.content.templates.filter((t) => t.components.some((c) => c.type === 'holdToClaim')).map((t) => t.id);
    expect(carriers).toEqual(['u2050.Levy']);
    expect(button(w, w.make('u2050.Levy', KILN, 100, 100)).options).toEqual(['needTargetNeutralObject', 'needTargetEnemyObject', 'okForMultiSelect']);
  });
});

describe('the clock', () => {
  it('a claim ordered at tick 196 with the Levy beside the building gains 15 ticks at each beat from tick 210 and finishes at tick 1095: neutral at 1094, Kiln\'s at 1095', () => {
    const { w, depot, levy } = beside();
    expect(press(w, levy, depot)).toBe(true);
    expect(progress(w, depot)).toBe(0);
    to(w, 209);
    expect(progress(w, depot)).toBe(0);
    to(w, 210);
    expect(progress(w, depot)).toBe(15);
    to(w, 225);
    expect(progress(w, depot)).toBe(30);
    to(w, 1094);
    expect(depot.owner).toBe(0);
    expect(progress(w, depot)).toBe(885);
    to(w, 1095);
    expect(depot.owner).toBe(KILN);
    expect(claimsOf(w.world)?.size).toBe(0);
    expect(w.events.filter((e) => e.type === 'ownerChanged')).toEqual([{ type: 'ownerChanged', tick: 1095, id: depot.id, from: 0, to: KILN, reason: 'capture' }]);
  });

  it('with Claim Crews it gains 30 a beat and finishes at tick 645 (15 s); the upgrade is read at each beat, so one bought at tick 420 doubles the rest', () => {
    const crews = beside((x) => x.world.players[KILN]?.upgrades.add(CREWS));
    expect(press(crews.w, crews.levy, crews.depot)).toBe(true);
    to(crews.w, 644);
    expect(crews.depot.owner).toBe(0);
    to(crews.w, 645);
    expect(crews.depot.owner).toBe(KILN);

    const { w, depot, levy } = beside();
    press(w, levy, depot);
    to(w, 420); // 210..420 is 15 beats of 15: 225
    expect(progress(w, depot)).toBe(225);
    w.world.players[KILN]?.upgrades.add(CREWS);
    to(w, 435);
    expect(progress(w, depot)).toBe(255);
    to(w, 450 + 14 * 15); // 15 more beats of 30 from 225 would be 675; the 900 goal is met at the 23rd beat after the purchase
    expect(depot.owner).toBe(0);
    to(w, 435 + 22 * 15);
    expect(depot.owner).toBe(KILN);
  });

  it('a Levy that has to walk first starts the clock at the first beat it stands still within 30 of the edge', () => {
    const w = u2050World(5);
    const depot = w.make('u2050.Depot', 0, 800, 800);
    const levy = w.make('u2050.Levy', KILN, 600, 800);
    to(w, 195);
    expect(press(w, levy, depot)).toBe(true);
    const arrived = w.until(() => claimsOf(w.world)?.of(depot.id)?.arrived === true, 400);
    expect(arrived).toBe(true);
    expect(w.world.tick % 15).toBe(0); // the look is on the beat, not when the Levy got there
    expect(Math.hypot(levy.pos.x - 800, levy.pos.y - 800)).toBeLessThan(54 + 30);
    expect(progress(w, depot)).toBe(15);
  });
});

describe('the verdict', () => {
  it('takes a finished, visible, neutral structure; refuses an own, an enemy, an unfinished, a wall and a far-away unseen one, and a refused press opens nothing and starts no reload', () => {
    const { w, depot, levy } = beside((x) => {
      x.make('u2050.Depot', KILN, 700, 700);
      x.make('u2050.Depot', ARGENT, 900, 900);
      x.make('u2050.KilnWall', 0, 600, 700);
      x.world.create('u2050.Depot', 0, { x: 1100, y: 800, z: 0 }, 0, { underConstruction: true });
      x.make('u2050.Depot', 0, 2900, 2900);
    });
    const [own, enemy, wall, young, far] = [2, 3, 4, 5, 6].map((id) => w.world.get(id) as SimObject);
    expect(verdict(w, levy, depot)).toBeNull();
    for (const t of [own, enemy, wall, young, far]) expect(verdict(w, levy, t as SimObject), (t as SimObject).template.id).toBe('invalidTarget');
    expect(press(w, levy, wall as SimObject)).toBe(false);
    expect(claimsOf(w.world)?.size).toBe(0);
    expect(press(w, levy, depot)).toBe(true); // the refusal cost no reload
  });

  it('allows one claim per structure: another player\'s press is refused while it is open, an own second Levy joins it without a second record, and a lapsed claim can be opened again', () => {
    const { w, depot, levy } = beside((x) => {
      x.make('u2050.Levy', KILN, 736, 830);
      x.make('u2050.Levy', FRAY, 864, 800);
    });
    const [second, rival] = [3, 4].map((id) => w.world.get(id) as SimObject);
    expect(press(w, levy, depot)).toBe(true);
    expect(verdict(w, rival as SimObject, depot)).toBe('invalidTarget');
    expect(press(w, rival as SimObject, depot)).toBe(false);
    expect(verdict(w, second as SimObject, depot)).toBeNull();
    expect(press(w, second as SimObject, depot)).toBe(true);
    expect(claimsOf(w.world)?.size).toBe(1);
    expect(claimsOf(w.world)?.of(depot.id)?.player).toBe(KILN);
  });
});

describe('who counts', () => {
  const setup = (): { w: U2050World; depot: SimObject; levy: SimObject } => beside();

  it('enemy infantry within 120 of the building\'s edge pauses the claim and nothing else does: 160 from the centre pauses it, 200 does not, an enemy vehicle and an allied soldier do not; it runs on when the infantry dies', () => {
    const { w, depot, levy } = setup();
    const ram = w.make('u2050.Ram', ARGENT, 800, 940); // a vehicle, 140 from the centre
    const ally = w.make('u2050.Levy', KILN, 880, 840); // a Kiln soldier that is not holding anything down
    press(w, levy, depot);
    to(w, 300);
    expect(progress(w, depot)).toBe(105); // beats 210..300: the Ram (140 away) and the Kiln soldier (80 away) paused nothing
    const warden = w.make('u2050.Warden', ARGENT, 960, 800); // 160 from the centre: inside 54 + 120
    to(w, 315 + 5 * 15);
    expect(progress(w, depot)).toBe(105); // six beats, all paused
    expect(warden.slots.body?.health).toBeGreaterThan(0);
    warden.slots.body?.kill();
    to(w, 315 + 6 * 15);
    expect(progress(w, depot)).toBe(120);
    expect([ram.slots.body?.health, ally.slots.body?.health].every((h) => (h ?? 0) > 0)).toBe(true);
  });

  it('infantry 200 from the centre (146 off the edge) does not pause it', () => {
    const { w, depot, levy } = setup();
    w.make('u2050.Cipher', ARGENT, 1000, 800);
    press(w, levy, depot);
    to(w, 270);
    expect(progress(w, depot)).toBe(75); // beats 210..270
  });

  it('another player\'s claimer that is not allied pauses the claim, with no infantry anywhere: the Kiln Levy gains 30 by tick 225, a Fray Levy (an enemy of Kiln, 72 from the centre, within 30 of the edge) stands there from 225 and holds it at 30 to tick 300, and when it is killed the claim runs again (45 at 315)', () => {
    // Layout: Depot at (800,800), Kiln Levy at (736,800), Fray Levy at (860,840), 72 from the centre (a claimer counts within 30 of the edge, reach 54). The Levy is infantry, so the enemy-infantry rule would also contest and mask the claimer rule: the Levy's infantry kind is removed here, so only the other-claimer rule can pause the claim.
    const w = u2050World(5, (files) => {
      const objects = files['objects'] as unknown as { entries: { id?: string; kinds?: string[]; template?: { kinds?: string[] } }[] };
      for (const o of objects.entries) {
        const kinds = o.kinds ?? o.template?.kinds;
        if (o.id === 'u2050.Levy' && kinds) {
          const k = kinds.filter((x) => x !== 'infantry');
          if (o.kinds) o.kinds = k;
          else if (o.template) o.template.kinds = k;
        }
      }
    });
    const depot = w.make('u2050.Depot', 0, 800, 800);
    const levy = w.make('u2050.Levy', KILN, 736, 800);
    to(w, 195);
    expect(press(w, levy, depot)).toBe(true);
    to(w, 225);
    expect(progress(w, depot)).toBe(30); // beats 210 and 225
    const fray = w.make('u2050.Levy', FRAY, 860, 840);
    to(w, 300);
    expect(progress(w, depot)).toBe(30); // six beats, all paused by the Fray Levy
    expect(levy.slots.body?.health).toBeGreaterThan(0);
    expect(fray.slots.body?.health).toBeGreaterThan(0);
    fray.slots.body?.kill();
    to(w, 315);
    expect(progress(w, depot)).toBe(45); // the beat at 315 runs again
  });
});

describe('the drain', () => {
  it('with nobody there the progress drains by 15 a beat; at 0 the claim is gone and the structure stays neutral', () => {
    const { w, depot, levy } = beside();
    press(w, levy, depot);
    to(w, 300);
    expect(progress(w, depot)).toBe(105);
    w.world.enqueue({ type: 'move', player: KILN, objects: [levy.id], to: { x: 500, y: 800 } } as never);
    to(w, 315);
    expect(claimsOf(w.world)?.of(depot.id)?.arrived).toBe(true);
    expect(progress(w, depot)).toBe(90); // the Levy is walking: not standing still, so not there
    to(w, 330);
    expect(progress(w, depot)).toBe(75);
    to(w, 404);
    expect(progress(w, depot)).toBe(15);
    to(w, 405);
    expect(claimsOf(w.world)?.size).toBe(0);
    expect(depot.owner).toBe(0);
  });

  it('Levies sent together keep the claim when the first of them dies on the way: the next one still walking carries it, and takes the building', () => {
    const w = u2050World(5);
    const depot = w.make('u2050.Depot', 0, 800, 800);
    const first = w.make('u2050.Levy', KILN, 620, 800);
    const second = w.make('u2050.Levy', KILN, 560, 800);
    to(w, 195);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [first.id, second.id], power: CLAIM, target: depot.id } as never);
    w.run(1);
    first.slots.body?.kill();
    to(w, 225);
    expect(claimsOf(w.world)?.of(depot.id)?.by).toBe(second.id);
    w.until(() => depot.owner === KILN, 1500);
    expect(depot.owner).toBe(KILN);
  });

  it('a claim the first Levy reached is not lost with it while another sent with it is still walking: the progress drains and the next one finishes it', () => {
    const w = u2050World(5);
    const depot = w.make('u2050.Depot', 0, 800, 800);
    const first = w.make('u2050.Levy', KILN, 736, 800); // already beside it
    const second = w.make('u2050.Levy', KILN, 300, 800);
    to(w, 195);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [first.id, second.id], power: CLAIM, target: depot.id } as never);
    to(w, 225);
    expect(progress(w, depot)).toBe(30);
    first.slots.body?.kill();
    to(w, 270); // drained to nothing, the second still far off
    expect(progress(w, depot)).toBe(0);
    expect(claimsOf(w.world)?.of(depot.id)?.arrived).toBe(false);
    w.until(() => depot.owner === KILN, 2000);
    expect(depot.owner).toBe(KILN);
  });

  it('a Levy that is killed or given another order on the way ends its claim at the next beat; one that is already there when ordered away is not "on the way" (it drains)', () => {
    const killed = u2050World(5);
    const d1 = killed.make('u2050.Depot', 0, 800, 800);
    const l1 = killed.make('u2050.Levy', KILN, 620, 800);
    to(killed, 195);
    press(killed, l1, d1);
    expect(claimsOf(killed.world)?.size).toBe(1);
    l1.slots.body?.kill();
    to(killed, 225);
    expect(claimsOf(killed.world)?.size).toBe(0);

    const turned = u2050World(5);
    const d2 = turned.make('u2050.Depot', 0, 800, 800);
    const l2 = turned.make('u2050.Levy', KILN, 620, 800);
    to(turned, 195);
    press(turned, l2, d2);
    turned.run(10);
    turned.world.enqueue({ type: 'move', player: KILN, objects: [l2.id], to: { x: 300, y: 300 } } as never);
    to(turned, 225);
    expect(claimsOf(turned.world)?.size).toBe(0);
    expect(d2.owner).toBe(0);
  });
});

describe('a garrison', () => {
  /** A neutral Blockhouse (a structure that takes a garrison) and a Levy beside it. */
  function compound(): { w: U2050World; comp: SimObject; levy: SimObject } {
    const w = u2050World(5);
    const comp = w.make('u2050.Blockhouse', 0, 800, 800);
    const levy = w.make('u2050.Levy', KILN, 736, 800);
    to(w, 195);
    return { w, comp, levy };
  }

  it('is refused to a Levy that has no claim open (the Blockhouse takes no neutral rider) and entered by the claimer, who makes it Kiln\'s while inside', () => {
    const { w, comp, levy } = compound();
    expect(comp.slots.contain?.canContain(levy)).toBe(false);
    expect(press(w, levy, comp)).toBe(true);
    expect(comp.slots.contain?.canContain(levy)).toBe(true);
    expect(w.until(() => levy.containedBy === comp.id, 300)).toBe(true);
    expect(comp.owner).toBe(KILN);
    expect(garrisonOf(comp)?.baseOwner()).toBe(0);
  });

  it('keeps a finished claim when it empties: Kiln\'s at the end and after the Levy walks out; one emptied before the end goes back to neutral and its claim drains away', () => {
    const { w, comp, levy } = compound();
    press(w, levy, comp);
    w.until(() => levy.containedBy === comp.id, 300);
    const inside = w.world.tick;
    expect(inside).toBeLessThan(300);
    w.until(() => claimsOf(w.world)?.size === 0, 1500);
    expect(w.world.tick).toBeGreaterThan(1100);
    expect(garrisonOf(comp)?.baseOwner()).toBe(KILN);
    w.world.enqueue({ type: 'evacuate', player: KILN, objects: [comp.id] } as never);
    w.run(60);
    expect(levy.containedBy).toBeNull();
    expect(comp.owner).toBe(KILN);
    w.run(120);
    expect(comp.owner).toBe(KILN);

    const early = compound();
    press(early.w, early.levy, early.comp);
    early.w.until(() => early.levy.containedBy === early.comp.id, 300);
    early.w.run(300);
    early.w.world.enqueue({ type: 'evacuate', player: KILN, objects: [early.comp.id] } as never);
    early.w.run(5);
    early.w.world.enqueue({ type: 'move', player: KILN, objects: [early.levy.id], to: { x: 300, y: 300 } } as never);
    early.w.run(1);
    expect(early.comp.owner).toBe(0);
    early.w.run(600);
    expect(claimsOf(early.w.world)?.size).toBe(0);
    expect(early.comp.owner).toBe(0);
  });
});

describe('the board', () => {
  function recorder(): { h: HashWriter; calls: number } {
    const rec = { calls: 0 } as { h: HashWriter; calls: number };
    const tick = (): void => { rec.calls++; };
    rec.h = { u8: tick, u32: tick, i32: tick, f64: tick, bool: tick, str: tick, bytes: tick };
    return rec;
  }

  it('writes nothing to the hash while it is empty and something once a claim is open', () => {
    const empty = recorder();
    new ClaimBoard().writeHash(empty.h);
    expect(empty.calls).toBe(0);
    const { w, depot, levy } = beside();
    press(w, levy, depot);
    const open = recorder();
    claimsOf(w.world)?.writeHash(open.h);
    expect(open.calls).toBeGreaterThan(0);
    const hashOpen = w.world.hash();
    to(w, 1095);
    expect(w.world.hash()).not.toBe(hashOpen);
    const closed = recorder();
    claimsOf(w.world)?.writeHash(closed.h);
    expect(closed.calls).toBe(0);
  });
});

describe('no random draw', () => {
  it('a Levy that is never pressed leaves the logic RNG stream where the same world without the component leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, (files) => {
        if (!strip) return;
        const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
        for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'holdToClaim');
      });
      w.make('u2050.Depot', 0, 800, 800);
      const levy = w.make('u2050.Levy', KILN, 736, 800);
      const foe = w.make('u2050.Levy', ARGENT, 900, 800);
      w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [foe.id], target: levy.id } as never);
      w.run(300);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });

  it('an open claim, a contested one and a finished one draw nothing: the stream equals the same world without the press, and a finished claim equals the same owner change made by hand', () => {
    const state = (how: 'none' | 'claim', warden: boolean, until: number): string => {
      const { w, depot, levy } = beside();
      if (warden) w.make('u2050.Warden', ARGENT, 951, 800); // 151 from the centre, 215 from the Levy: in the contest, out of everyone's range
      if (how === 'claim') press(w, levy, depot);
      to(w, until);
      return w.world.rng.getState().join(',');
    };
    expect(state('claim', false, 1000)).toBe(state('none', false, 1000)); // an open claim
    expect(state('claim', true, 1200)).toBe(state('none', true, 1200)); // a contested claim that never ends
    const finished = (how: 'claim' | 'hand'): string => {
      const { w, depot, levy } = beside();
      if (how === 'claim') press(w, levy, depot);
      to(w, 1094);
      if (how === 'hand') w.world.changeOwner(depot, KILN, 'capture');
      to(w, 1200);
      expect(depot.owner).toBe(KILN);
      return w.world.rng.getState().join(',');
    };
    expect(finished('claim')).toBe(finished('hand'));
  });
});

describe('save and reload in the middle of a claim', () => {
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  function build(): { world: World; depot: SimObject; levy: SimObject } {
    const content = compileContent(rulesetFromFiles(loadU2050Files()));
    const map = flat(300, 300, 0);
    const parts = realParts(map, content);
    const world = createSim({ seed: 5, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    const make = (template: string, owner: number, x: number, y: number): SimObject => {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    };
    const depot = make('u2050.Depot', 0, 800, 800);
    const levy = make('u2050.Levy', KILN, 736, 800);
    return { world, depot, levy };
  }
  const hex = (n: number): string => (n >>> 0).toString(16);

  /** Runs a game to tick 800 (progress 585 of 900), checkpoints, restores a twin, and runs both on to the end of the claim; returns what differed (null: nothing). */
  function conform(omit: boolean): string | null {
    const a = build();
    while (a.world.tick < 195) a.world.step();
    a.world.enqueue({ type: 'specialPower', player: KILN, objects: [a.levy.id], power: CLAIM, target: a.depot.id } as never);
    while (a.world.tick < 800) a.world.step();
    const cp = a.world.checkpoint(omit ? { omit: { field: 'records', match: (v: object) => v instanceof ClaimBoard } } : {});
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash after the restore: ${hex(t.world.hash())} vs ${hex(a.world.hash())}`;
    for (let i = 0; i < 400; i++) {
      a.world.step();
      t.world.step();
      if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash ${i + 1} ticks on (tick ${a.world.tick}): ${hex(t.world.hash())} vs ${hex(a.world.hash())}`;
    }
    const ca = a.world.checkpoint();
    const cb = t.world.checkpoint();
    const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
    if (a.depot.owner !== KILN) return 'the claim never finished in the original';
    const twin = t.world.get(a.depot.id) as SimObject;
    return twin.owner !== KILN ? `the restored claim never finished (owner ${twin.owner})` : d === null ? null : `${d.path}: ${d.a} vs ${d.b}`;
  }

  it('the restored game agrees tick for tick and state for state through the conversion, which happens at tick 1095 in both', () => {
    expect(conform(false)).toBeNull();
  });

  it('a checkpoint that leaves the claim records out fails by name (the claim really is saved)', () => {
    let failure: string | null;
    try {
      failure = conform(true);
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure).not.toBeNull();
    expect(failure).toMatch(/world hash after the restore|never finished|threw: Cannot read properties of undefined \(reading 'length'\)/);
  });
});

describe('a Levy stopped short of the reach', () => {
  /** Redcut's crusher head: a neutral Solar Tower (reach 36.8, so a stand circle of 66.8) standing on a rock crusher, whose larger footprint keeps the Levy out. */
  const head = (deg: number): { w: U2050World; tower: SimObject; levy: SimObject } => {
    const w = u2050World(5);
    const tower = w.make('u2050.obj.SolarTower', 0, 800, 800);
    w.make('u2050.prop.RockCrusher', 0, 800, 800);
    const a = (deg * Math.PI) / 180;
    const levy = w.make('u2050.Levy', KILN, 800 + 200 * Math.cos(a), 800 + 200 * Math.sin(a));
    to(w, 195);
    return { w, tower, levy };
  };

  for (const deg of [180, 270, 315]) {
    it(`claims from ${deg} degrees, where the pathfinder stops it past the reach`, () => {
      const { w, tower, levy } = head(deg);
      expect(press(w, levy, tower)).toBe(true);
      to(w, 450);
      const d = Math.hypot(levy.pos.x - 800, levy.pos.y - 800);
      expect(d).toBeGreaterThan(67); // the case itself: it really did stop outside the reach
      expect(d).toBeLessThan(87);
      expect(claimsOf(w.world)?.of(tower.id)?.progress).toBeGreaterThanOrEqual(150);
      expect(w.until(() => tower.owner === KILN, 30 * 30)).toBe(true);
    });
  }

  it('does not count from further off: an open claim drains while the only Levy stands past the two cells', () => {
    const { w, depot, levy } = beside(); // reach 54, stand circle 84, stopped-short circle 104
    expect(press(w, levy, depot)).toBe(true);
    to(w, 300);
    const held = progress(w, depot) as number;
    expect(held).toBeGreaterThan(0);
    levy.pos.x = 800 - 106;
    to(w, 330);
    expect(progress(w, depot)).toBeLessThan(held);
  });
});
