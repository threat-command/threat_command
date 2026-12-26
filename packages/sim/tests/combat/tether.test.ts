// `tether` (FI-6b-3, docs/components/tether.md) on the real 2050 content: the Breaker's harpoon (pin, drag down) and the pull mode the Vesper's Yank will use (6b-4), on a synthetic fixture. The
// scenarios `breaker-pin` and `breaker-drag-down` pin the harpoon end to end; these tests pin what a scenario cannot reach: the verdicts, the leash and the end of a link, the pull, a checkpoint
// mid-tether, the gate and the RNG stream.
//
// Geometry: the Breaker's rocket and the Ram's cannon reach 140, the Breaker sees 150 and the harpoon reaches 175. A Ram 145 from the Breaker is seen and tethered, and neither shoots.
import { describe, expect, it } from 'vitest';
import type { PowerSlot, SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { startTether, tetherOf, tethersOf } from '../../src/combat/tether';
import { bodyOf } from '../../src/combat/slots';
import { partsU2050 } from '../../src/parts/u2050';
import { towOf } from '../../src/scrap/tow';
import type { RulesFiles } from '../fixtures/u2050';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const POWER = 'u2050.Ability_BreakerHarpoon';
type W = ReturnType<typeof u2050World>;

/** A new Breaker starts the 25 s reload; the tests that are not about it make the power ready now. */
const arm = (w: W, o: SimObject): void => {
  for (const s of w.world.powers.slotsOf(o) as PowerSlot[]) if (s.def.id === POWER) s.setReadyTick(w.world.tick);
};
const rejects = (w: W): number => w.events.filter((e) => e.type === 'commandRejected').length;
const press = (w: W, breaker: SimObject, target: SimObject): void => {
  w.world.enqueue({ type: 'specialPower', player: breaker.owner, objects: [breaker.id], power: POWER, target: target.id } as never);
  w.run(2);
};
const harpoon = (w: W, breaker: SimObject, target: SimObject): void => {
  arm(w, breaker);
  press(w, breaker, target);
};
const move = (w: W, o: SimObject, x: number, y: number): void => w.world.enqueue({ type: 'move', player: o.owner, objects: [o.id], to: { x, y } } as never);
const dist = (a: SimObject, b: SimObject): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
const moved = (o: SimObject, from: { x: number; y: number }): number => Math.hypot(o.pos.x - from.x, o.pos.y - from.y);

describe('the gate', () => {
  it('the 2050 content registers tether; a ruleset without it registers no factory for it; the Breaker carries it and the Levy does not', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('tether');
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'tether');
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('tether');
    const w = u2050World(3);
    expect(tetherOf(w.make('u2050.Breaker', KILN, 300, 300))).toBeDefined();
    expect(tetherOf(w.make('u2050.Levy', KILN, 320, 300))).toBeUndefined();
  });
});

describe('pin: a ground vehicle', () => {
  it('cannot move for 8 seconds (240 ticks) and moves again after; neither side is disabled', () => {
    const w = u2050World(4);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    w.run(5);
    harpoon(w, breaker, ram);
    expect(tethersOf(w.world)?.of(ram.id)?.mode).toBe('pin');
    const start = { x: ram.pos.x, y: ram.pos.y };
    move(w, ram, 745, 100);
    w.run(200);
    expect(moved(ram, start)).toBeLessThan(1);
    expect(ram.disabled[0] ?? 0).toBe(0);
    expect(breaker.disabled[0] ?? 0).toBe(0);
    w.run(60); // past tick 240 of the link
    expect(tethersOf(w.world)?.size).toBe(0);
    move(w, ram, 745, 100);
    w.run(120);
    expect(start.y - ram.pos.y).toBeGreaterThan(40);
  });

  it('a Ram that is already driving stops', () => {
    const w = u2050World(4);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    w.run(5);
    move(w, ram, 745, 100);
    w.run(30);
    expect(500 - ram.pos.y).toBeGreaterThan(10);
    harpoon(w, breaker, ram);
    w.run(40);
    const y = ram.pos.y;
    w.run(100);
    expect(ram.pos.y).toBe(y);
  });

  it('a pinned Ram still fires', () => {
    const w = u2050World(4);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    const levy = w.make('u2050.Levy', KILN, 800, 500);
    w.run(5);
    const hp = bodyOf(levy)!.health;
    harpoon(w, breaker, ram);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [ram.id], target: levy.id } as never);
    w.run(100);
    expect(tethersOf(w.world)?.has(ram.id)).toBe(true);
    expect(bodyOf(levy)!.health).toBeLessThan(hp);
  });
});

describe('the leash and the end of a link', () => {
  it('breaks when the Breaker is pulled past 250 from the target; inside 250 it holds', () => {
    const w = u2050World(5);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    w.run(5);
    harpoon(w, breaker, ram);
    breaker.pos.x = 500; // 245 away
    w.run(3);
    expect(tethersOf(w.world)?.has(ram.id)).toBe(true);
    breaker.pos.x = 490; // 255 away
    w.run(2);
    expect(tethersOf(w.world)?.has(ram.id)).toBe(false);
    move(w, ram, 745, 200);
    w.run(60);
    expect(500 - ram.pos.y).toBeGreaterThan(20);
  });

  it('ends when the target dies, when the Breaker is disabled and when the Breaker dies (in the same tick)', () => {
    const w = u2050World(5);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    const ram2 = w.make('u2050.Ram', ARGENT, 600, 645);
    w.run(5);
    harpoon(w, breaker, ram);
    expect(tethersOf(w.world)?.size).toBe(1);
    bodyOf(ram)!.kill(null);
    w.run(2);
    expect(tethersOf(w.world)?.size).toBe(0);
    harpoon(w, breaker, ram2);
    expect(tethersOf(w.world)?.size).toBe(1);
    w.world.setDisabled(breaker, 'held', true);
    w.run(2);
    expect(tethersOf(w.world)?.size).toBe(0);
    w.world.setDisabled(breaker, 'held', false);
    harpoon(w, breaker, ram2);
    expect(tethersOf(w.world)?.size).toBe(1);
    bodyOf(breaker)!.kill(null);
    w.run(1);
    expect(tethersOf(w.world)?.size).toBe(0);
  });
});

describe('the verdict', () => {
  it('refuses a target beyond 175, an own unit, infantry, a structure and a target already tethered; takes a vehicle at 145', () => {
    const w = u2050World(6);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    w.make('u2050.Kite', KILN, 785, 500); // sees the far Ram, so only the range is in question
    const far = w.make('u2050.Ram', ARGENT, 790, 500);
    const near = w.make('u2050.Ram', ARGENT, 745, 500);
    const own = w.make('u2050.Ram', KILN, 600, 560);
    const levy = w.make('u2050.Levy', ARGENT, 640, 440);
    const bh = w.make('u2050.Blockhouse', ARGENT, 600, 640);
    w.run(5);
    arm(w, breaker);
    const before = rejects(w);
    for (const t of [far, own, levy, bh]) press(w, breaker, t);
    expect(rejects(w) - before).toBe(4);
    expect(tethersOf(w.world)?.size).toBe(0);
    press(w, breaker, near);
    expect(tethersOf(w.world)?.has(near.id)).toBe(true);
    const breaker2 = w.make('u2050.Breaker', KILN, 600, 520);
    arm(w, breaker2);
    const b2 = rejects(w);
    press(w, breaker2, near);
    expect(rejects(w) - b2).toBe(1);
  });

  it('a refused press does not start the reload: the next legal one is taken at once', () => {
    const w = u2050World(6);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const far = w.make('u2050.Ram', ARGENT, 900, 500);
    const near = w.make('u2050.Ram', ARGENT, 745, 500);
    w.run(5);
    harpoon(w, breaker, far);
    expect(tethersOf(w.world)?.size).toBe(0);
    press(w, breaker, near);
    expect(tethersOf(w.world)?.size).toBe(1);
  });

  it('reloads for 25 seconds: a second press 10 seconds after the first is refused, one 26 seconds after is taken', () => {
    const w = u2050World(6);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    const ram2 = w.make('u2050.Ram', ARGENT, 600, 645);
    w.run(5);
    harpoon(w, breaker, ram);
    w.run(300);
    const before = rejects(w);
    press(w, breaker, ram2);
    expect(tethersOf(w.world)?.size).toBe(0);
    expect(rejects(w)).toBeGreaterThan(before);
    w.run(480); // 782 ticks after the first press
    press(w, breaker, ram2);
    expect(tethersOf(w.world)?.size).toBe(1);
  });
});

describe('drag down: a helicopter', () => {
  it('is dragged to the ground (layer ground, on the ground), stays there while tethered whatever it is ordered, and rises when the link ends', () => {
    const w = u2050World(7);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const kite = w.make('u2050.Kite', ARGENT, 745, 500);
    w.run(60);
    expect(kite.layer).toBe('air');
    harpoon(w, breaker, kite);
    expect(tethersOf(w.world)?.of(kite.id)?.mode).toBe('dragDown');
    expect(w.until(() => jetControlOf(kite)!.isFieldLanded(), 400)).toBe(true);
    w.run(2);
    expect(kite.layer).toBe('ground');
    expect(kite.pos.z).toBeLessThan(1.5);
    const at = { x: kite.pos.x, y: kite.pos.y };
    move(w, kite, 745, 100);
    w.run(100);
    expect(kite.layer).toBe('ground');
    expect(moved(kite, at)).toBeLessThan(1);
    expect(w.until(() => tethersOf(w.world)!.size === 0, 400)).toBe(true);
    expect(w.until(() => kite.layer === 'air', 200)).toBe(true);
    expect(jetControlOf(kite)!.isHeldDown()).toBe(false);
  });

  it('a Kite\'s config does not name fieldLanding and it is dragged down all the same; a Shade (it needs a runway) is refused', () => {
    const w = u2050World(7);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const kite = w.make('u2050.Kite', ARGENT, 745, 500);
    const shade = w.make('u2050.Shade', ARGENT, 640, 560);
    w.run(60);
    expect(jetControlOf(kite)!.cfg.fieldLanding).toBe(false);
    arm(w, breaker);
    const before = rejects(w);
    press(w, breaker, shade);
    expect(rejects(w)).toBeGreaterThan(before);
    expect(tethersOf(w.world)?.size).toBe(0);
    press(w, breaker, kite);
    expect(tethersOf(w.world)?.of(kite.id)?.mode).toBe('dragDown');
    expect(w.until(() => jetControlOf(kite)!.isFieldLanded(), 400)).toBe(true);
    expect(kite.layer).toBe('ground');
  });

  it('a Mantis in the Ram\'s sight is brought down, and the Ram\'s cannon then hurts it', () => {
    const w = u2050World(7);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    w.make('u2050.Ram', KILN, 700, 500);
    const mantis = w.make('u2050.Mantis', ARGENT, 765, 500);
    w.run(60);
    expect(bodyOf(mantis)!.health).toBe(345);
    harpoon(w, breaker, mantis);
    expect(w.until(() => jetControlOf(mantis)!.isFieldLanded(), 400)).toBe(true);
    const landed = w.world.tick;
    w.run(60);
    expect(mantis.layer).toBe('ground');
    expect(bodyOf(mantis)!.health).toBeLessThan(345);
    expect(w.events.filter((e) => e.type === 'weaponFired' && (e as { source?: number }).source !== mantis.id && e.tick > landed).length).toBeGreaterThan(0);
  });

  it('a Mantis that perched itself before the harpoon is already a ground object: it is pinned, and the link does not lift it', () => {
    const w = u2050World(7);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    w.make('u2050.Ram', KILN, 700, 500);
    const mantis = w.make('u2050.Mantis', ARGENT, 765, 500);
    w.run(60);
    w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [mantis.id], power: 'u2050.Ability_MantisPerch' } as never);
    expect(w.until(() => jetControlOf(mantis)!.isFieldLanded(), 400)).toBe(true);
    harpoon(w, breaker, mantis);
    expect(tethersOf(w.world)?.of(mantis.id)?.mode).toBe('pin');
    w.run(300);
    expect(tethersOf(w.world)?.size).toBe(0);
    expect(jetControlOf(mantis)!.isFieldLanded()).toBe(true);
  });

  it('a Mantis the harpoon holds down cannot lift off with Perch: the press is refused and it stays down until the link ends', () => {
    const w = u2050World(7);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const mantis = w.make('u2050.Mantis', ARGENT, 765, 500);
    w.run(60);
    harpoon(w, breaker, mantis);
    expect(w.until(() => jetControlOf(mantis)!.isFieldLanded(), 400)).toBe(true);
    w.run(2);
    expect(tethersOf(w.world)?.of(mantis.id)?.mode).toBe('dragDown');
    const before = rejects(w);
    w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [mantis.id], power: 'u2050.Ability_MantisPerch' } as never);
    w.run(30);
    expect(rejects(w)).toBeGreaterThan(before);
    expect(tethersOf(w.world)?.size).toBe(1); // the link is still on
    expect(jetControlOf(mantis)!.isFieldLanded()).toBe(true);
    expect(jetControlOf(mantis)!.isFieldRising()).toBe(false);
    expect(mantis.layer).toBe('ground');
    expect(mantis.pos.z).toBeLessThan(1.5);
    // the link ends, and then it rises as it always did
    expect(w.until(() => tethersOf(w.world)!.size === 0, 600)).toBe(true);
    expect(w.until(() => mantis.layer === 'air', 200)).toBe(true);
  });
});

describe('pull (the mode the Vesper\'s Yank will use, 6b-4; no unit carries it yet)', () => {
  /** A synthetic fixture: a Levy carries a pull-mode tether (range 200, 300 a second), the rest of the content is the real 2050 rules. */
  const pullWorld = (): W => u2050World(8, (files: RulesFiles) => {
    const objects = files['objects'] as unknown as { entries: { id: string; components: { key: string; type: string; config: unknown }[] }[] };
    const levy = objects.entries.find((e) => e.id === 'u2050.Levy')!;
    levy.components.push({ key: 'tether.pull', type: 'tether', config: { specialPower: 'synthetic.Pull', mode: 'pull', range: 200, seconds: 3, leash: 400, pullSpeed: 300, anyKinds: ['infantry'], excludeKinds: ['hero'] } });
  });
  const pull = (src: SimObject, t: SimObject): boolean => tetherOf(src)!.initiate('synthetic.Pull', { obj: t.id } as never);

  it('moves an enemy infantry unit 10 units a tick to the source and stops against it; the verdict takes infantry and refuses a vehicle, a hero and a unit past 200', () => {
    const w = pullWorld();
    const src = w.make('u2050.Levy', KILN, 500, 500);
    const cipher = w.make('u2050.Cipher', ARGENT, 650, 500);
    const ram = w.make('u2050.Ram', ARGENT, 500, 620);
    const far = w.make('u2050.Cipher', ARGENT, 740, 500);
    const vesper = w.make('u2050.Vesper', ARGENT, 500, 440);
    w.run(2);
    const verdict = (t: SimObject): unknown => tetherOf(src)!.targetVerdict('synthetic.Pull', { obj: t.id } as never);
    expect(verdict(cipher)).toBeNull();
    expect(verdict(ram)).toBe('invalidTarget');
    expect(verdict(far)).toBe('invalidTarget');
    expect(verdict(vesper)).toBe('invalidTarget');
    const x0 = cipher.pos.x;
    expect(pull(src, cipher)).toBe(true);
    expect(tethersOf(w.world)?.of(cipher.id)?.mode).toBe('pull');
    expect(x0 - cipher.pos.x).toBeCloseTo(10, 5); // the first step is taken with the press
    w.run(1);
    expect(x0 - cipher.pos.x).toBeCloseTo(20, 5);
    w.run(30);
    expect(tethersOf(w.world)?.size).toBe(0);
    expect(dist(cipher, src)).toBeLessThan(40);
    expect(dist(cipher, src)).toBeGreaterThan(10);
  });

  it('stops at the first point it cannot stand on: a structure in the way ends the pull before it', () => {
    const w = pullWorld();
    const src = w.make('u2050.Levy', KILN, 500, 500);
    const cipher = w.make('u2050.Cipher', ARGENT, 650, 500);
    w.make('u2050.Blockhouse', ARGENT, 580, 500);
    w.run(2);
    expect(pull(src, cipher)).toBe(true);
    w.run(30);
    expect(tethersOf(w.world)?.size).toBe(0);
    expect(cipher.pos.x).toBeGreaterThan(600);
    expect(cipher.pos.x).toBeLessThan(650);
  });

  it('the victim does not walk back while it is pulled, and walks again when it is over', () => {
    const w = pullWorld();
    const src = w.make('u2050.Levy', KILN, 500, 500);
    const cipher = w.make('u2050.Cipher', ARGENT, 650, 500);
    w.run(2);
    expect(pull(src, cipher)).toBe(true);
    move(w, cipher, 900, 500);
    w.run(6);
    expect(cipher.pos.x).toBeLessThan(650);
    w.run(40);
    expect(tethersOf(w.world)?.size).toBe(0);
    const at = cipher.pos.x;
    move(w, cipher, 900, 500);
    w.run(60);
    expect(cipher.pos.x).toBeGreaterThan(at + 20);
  });

  it('a pull link ends when the source is more than the leash away', () => {
    const w = pullWorld();
    const src = w.make('u2050.Levy', KILN, 500, 500);
    const cipher = w.make('u2050.Cipher', ARGENT, 650, 500);
    w.run(2);
    expect(startTether(w.world, src, cipher, 'pull', 90, 400, 1)).toBe(true);
    src.pos.x = 100;
    w.run(2);
    expect(tethersOf(w.world)?.size).toBe(0);
  });
});

describe('save and load', () => {
  const restored = (saved: unknown, ids: number[]) => {
    const b = u2050World(11);
    b.world.restore(saved as never);
    return { b, objs: ids.map((i) => b.world.get(i) as SimObject) };
  };

  it('a checkpoint in the middle of a pin restores to the same hash, holds the Ram to the end of the link and runs on identically', () => {
    const w = u2050World(11);
    const breaker = w.make('u2050.Breaker', KILN, 600, 500);
    const ram = w.make('u2050.Ram', ARGENT, 745, 500);
    w.run(5);
    harpoon(w, breaker, ram);
    move(w, ram, 745, 100);
    w.run(100);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const { b, objs } = restored(saved, [breaker.id, ram.id]);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(tethersOf(b.world)?.of(ram.id)?.mode).toBe('pin');
    const held = { x: objs[1]!.pos.x, y: objs[1]!.pos.y };
    for (let i = 0; i < 120; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(moved(objs[1]!, held)).toBeLessThan(1); // still held in the restored world
    for (let i = 0; i < 120; i++) {
      w.run(1);
      b.run(1);
    }
    expect(b.world.hash()).toBe(w.world.hash());
    expect(tethersOf(b.world)?.size).toBe(0);
    expect(objs[1]!.pos.y).toBe(ram.pos.y);
  });

  it('a checkpoint mid-drag (the Kite is coming down) and one after it landed both restore to the same hash and run on identically, the hold included', () => {
    for (const at of [20, 150]) {
      const w = u2050World(11);
      const breaker = w.make('u2050.Breaker', KILN, 600, 500);
      const kite = w.make('u2050.Kite', ARGENT, 745, 500);
      w.run(60);
      harpoon(w, breaker, kite);
      w.run(at);
      const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
      const { b, objs } = restored(saved, [kite.id]);
      expect(b.world.hash(), `restored at +${at}`).toBe(w.world.hash());
      expect(jetControlOf(objs[0]!)!.isHeldDown()).toBe(true);
      for (let i = 0; i < 300; i++) {
        w.run(1);
        b.run(1);
        expect(b.world.hash(), `+${at} tick ${w.world.tick}`).toBe(w.world.hash());
      }
      expect(jetControlOf(objs[0]!)!.isHeldDown()).toBe(false);
    }
  });
});

describe('no random draw', () => {
  it('a Breaker that never fires its harpoon leaves the logic RNG stream where the same world without the component leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, (files) => {
        if (!strip) return;
        const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
        for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'tether');
      });
      w.make('u2050.Breaker', KILN, 300, 300);
      w.make('u2050.Ram', ARGENT, 380, 300);
      w.make('u2050.Mantis', ARGENT, 420, 300);
      w.run(300);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});

describe('the pin and a speed cap of another source (the Fray wreck tow) compose', () => {
  const FRAY = 3;
  /** A Tinker driven east for 200 ticks. `cap`: it has a wreck on the hitch, so the tow's own cap (the real one, FI-6c-4) is put back on every tick by the component. `pinTicks` > 0: pinned for that long first, while it is ordered east. Returns how far it drove after the link. */
  const drive = (cap: boolean, pinTicks: number): number => {
    const w = u2050World(1);
    const tinker = w.make('u2050.Tinker', FRAY, 560, 500);
    const breaker = w.make('u2050.Breaker', KILN, 560, 700);
    if (cap) {
      w.world.players[FRAY]?.upgrades.add('u2050.Upgrade_GeneralGhostCell');
      w.make('u2050.Ram', KILN, 580, 500).slots.body?.kill();
      w.run(2);
      const wreck = w.world.objects().find((o) => o.template.id === 'u2050.Wreck') as SimObject;
      w.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: wreck.id });
      w.run(60);
      expect(towOf(tinker)?.hitched, 'the wreck is on the hitch').toBe(wreck.id);
    }
    const step = (n: number): void => w.run(n);
    if (pinTicks > 0) {
      expect(startTether(w.world, breaker, tinker, 'pin', pinTicks, 400)).toBe(true);
      const held = { x: tinker.pos.x, y: tinker.pos.y };
      move(w, tinker, 1400, 500);
      step(pinTicks - 2);
      expect(moved(tinker, held), 'pinned while the tow re-applies its cap').toBeLessThan(1);
      step(5);
      expect(tethersOf(w.world)?.size).toBe(0);
    }
    const from = { x: tinker.pos.x, y: tinker.pos.y };
    move(w, tinker, 1400, 500);
    step(200);
    return moved(tinker, from);
  };

  it('a capped Tinker that was pinned drives as slowly as one that was not pinned, and slower than an uncapped one', () => {
    const free = drive(false, 0);
    const capped = drive(true, 0);
    const pinnedThenFree = drive(true, 30);
    expect(capped).toBeLessThan(free * 0.8); // the cap slows it
    expect(pinnedThenFree).toBeGreaterThan(capped - 1);
    expect(pinnedThenFree).toBeLessThan(capped + 1); // the old pin shared the cap's override: it lifted the cap when it ended, and the cap lifted the pin while it lasted
  });
});

describe('auto: the Fray Snare Post (FI-6c-11)', () => {
  const FRAY = 3;
  const POST = 'u2050.SnarePost';

  it('pins the nearer of two enemy ground vehicles, never an aircraft, and never its own side', () => {
    const w = u2050World(5);
    const post = w.make(POST, FRAY, 500, 500);
    const far = w.make('u2050.Ram', KILN, 500, 610); // 110 away
    const near = w.make('u2050.Ram', KILN, 580, 500); // 80 away
    const own = w.make('u2050.Rattler', FRAY, 520, 500);
    const air = w.make('u2050.Mantis', KILN, 500, 440);
    w.run(40);
    expect(tethersOf(w.world)?.of(near.id)?.mode).toBe('pin');
    expect(tethersOf(w.world)?.of(near.id)?.source).toBe(post.id);
    expect(tethersOf(w.world)?.has(far.id)).toBe(false);
    expect(tethersOf(w.world)?.has(own.id)).toBe(false);
    expect(tethersOf(w.world)?.has(air.id)).toBe(false);
  });

  it('ignores a vehicle beyond 120, and a second pin waits for the 15 s reload (450 ticks after the first)', () => {
    const w = u2050World(5);
    w.make(POST, FRAY, 500, 500);
    const out = w.make('u2050.Ram', KILN, 500, 640); // 140 away
    const a = w.make('u2050.Ram', KILN, 590, 500);
    w.run(40);
    expect(tethersOf(w.world)?.has(out.id)).toBe(false);
    expect(tethersOf(w.world)?.has(a.id)).toBe(true);
    const b = w.make('u2050.Ram', KILN, 500, 590);
    w.run(300); // a's 5 s pin is over (150 ticks), the reload is not
    expect(tethersOf(w.world)?.size).toBe(0);
    expect(tethersOf(w.world)?.has(b.id)).toBe(false);
    w.run(200); // past 450 ticks since the first pin
    expect(tethersOf(w.world)?.size).toBe(1);
  });

  it('a disabled post does not pin', () => {
    const w = u2050World(5);
    const post = w.make(POST, FRAY, 500, 500);
    w.make('u2050.Ram', KILN, 580, 500);
    post.disabled[0] = 1;
    w.run(60);
    expect(tethersOf(w.world)?.size).toBe(0);
  });

  it('a post with nothing in reach leaves the logic RNG stream where the same world without the component leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, (files) => {
        if (!strip) return;
        const objects = files['objects'] as unknown as { entries: { id: string; components: { type: string }[] }[] };
        for (const o of objects.entries) if (o.id === POST) o.components = o.components.filter((c) => c.type !== 'tether');
      });
      w.make(POST, FRAY, 300, 300);
      w.make('u2050.Ram', KILN, 600, 300);
      w.run(300);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});
