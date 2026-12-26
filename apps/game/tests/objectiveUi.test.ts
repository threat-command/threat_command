// Objectives O11: what the player is told about the 2050 map structures and the occupied town buildings. The facts read from the rule components (rules files in ms, a loaded world
// in ticks), the panel lines for each role and standing, the claim line, the notices (and the ones that must not fire), the minimap glyph's colours, the owner badge's layout and
// its upkeep (made, moved, rebuilt only on a change, dropped), and the worker's claim read (fog, the claimer's own view).
import { NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { World } from '@threat-command/sim';
import {
  claimLine, factoryGroupNotice, holderStanding, objectiveFactsOf, objectiveGlyphStyle, objectiveInfoLines, objectiveOwnerNotice,
} from '../src/ui/objectiveModel';
import type { ObjectiveFacts } from '../src/ui/objectiveModel';
import { BADGE, BADGE_WORLD_PER_PX, GarrisonBadges, STRUCTURE_BADGE, StructureBadges, badgeKey, badgeLayout, drawStructureBadge, structureBadgeKey, structureGlyphOf, type StructureBadgeLook } from '../src/render/garrisonBadge';
import { CLAIM_STEPS, claimFactsOf, claimStepOf, claimsInSight } from '../src/sim/claimFacts';

// the badge draws on a DynamicTexture; Node has no canvas, so a stand-in takes the drawing calls (as hologram.test.ts does)
class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

// the four structures as the rules files write them (u2050-rules objects.json), and the solar tower as a loaded world carries it (ticks)
const cannon = [{ type: 'objective', config: { role: 'cannon', claimSeconds: 10 } }];
const drone = [{ type: 'objective', config: { role: 'droneTower', claimSeconds: 10 } }, { type: 'autoHeal', config: { healingAmount: 6, healingDelayMs: 1000, radius: 150 } }];
const factory = [{ type: 'objective', config: { role: 'factory', periodSeconds: 60, spawns: [
  { default: [{ template: 'u2050.Warden' }, { template: 'u2050.Warden' }, { template: 'u2050.Dart' }], byGeneral: [{ groups: [{ template: 'u2050.Levy' }] }] },
] } }];
const solarMs = [{ type: 'objective', config: { role: 'solar' } }, { type: 'autoDeposit', config: { depositAmount: 40, depositTimingMs: 10000 } }];
const solarTicks = [{ type: 'objective', config: { role: 'solar' } }, { type: 'autoDeposit', config: { depositAmount: 40, depositTimingTicks: 300 } }];

const facts = (c: { type: string; config: unknown }[]): ObjectiveFacts => {
  const f = objectiveFactsOf(c);
  if (f === undefined) throw new Error('no facts');
  return f;
};
const names = (p: number): string => ['Nobody', 'Ada', 'Kiln (Medium AI)', 'Bram'][p] ?? `P${p}`;
const rel = (a: number, b: number): 'allies' | 'enemies' | 'neutral' => (a === b ? 'allies' : (a === 1 && b === 3) || (a === 3 && b === 1) ? 'allies' : b === 0 ? 'neutral' : 'enemies');

describe('the facts of a structure', () => {
  it('reads the role, the claim time, the payment (ms or ticks), the heal and every template the factory can send', () => {
    expect(objectiveFactsOf([{ type: 'autoDeposit', config: { depositAmount: 40, depositTimingMs: 10000 } }])).toBeUndefined();
    expect(facts(cannon)).toEqual({ role: 'cannon', claimSeconds: 10 });
    expect(facts(drone).heals).toEqual({ amount: 6, everyMs: 1000, radius: 150 });
    expect(facts(solarMs).pays).toEqual({ amount: 40, everyMs: 10000 });
    expect(facts(solarTicks).pays).toEqual({ amount: 40, everyMs: 10000 });
    expect(facts(factory)).toEqual({ role: 'factory', periodSeconds: 60, spawnTemplates: ['u2050.Dart', 'u2050.Levy', 'u2050.Warden'] });
  });
});

describe('the selection panel', () => {
  it('says who holds it and what it does, for every role and standing', () => {
    expect(holderStanding(0, 1, rel)).toBe('unheld');
    expect(holderStanding(1, 1, rel)).toBe('own');
    expect(holderStanding(3, 1, rel)).toBe('ally');
    expect(holderStanding(2, 1, rel)).toBe('enemy');

    expect(objectiveInfoLines(facts(cannon), 'unheld', '')).toEqual(['Neutral: take it with infantry', 'Fires on every side in range, and misfires']);
    expect(objectiveInfoLines(facts(drone), 'unheld', '')).toEqual(['Neutral: take it with infantry', 'Its drones attack every side nearby']);
    expect(objectiveInfoLines(facts(factory), 'unheld', '')).toEqual(['Neutral: take it with infantry', 'Idle. Held, it sends free units every 60 s']);
    expect(objectiveInfoLines(facts(solarTicks), 'unheld', '')).toEqual(['Neutral: take it with infantry', 'Pays nobody. Held, it pays $40 every 10 s']);

    expect(objectiveInfoLines(facts(cannon), 'own', '')).toEqual(['Held by you', 'Fires on your enemies, on target']);
    expect(objectiveInfoLines(facts(drone), 'own', '')).toEqual(['Held by you', 'Heals your side within 150 and attacks everyone else']);
    expect(objectiveInfoLines(facts(factory), 'own', '')).toEqual(['Held by you', 'Sends you a free group every 60 s']);
    expect(objectiveInfoLines(facts(solarMs), 'own', '')).toEqual(['Held by you', 'Pays you $40 every 10 s']);

    expect(objectiveInfoLines(facts(solarMs), 'enemy', 'Kiln (Medium AI)')).toEqual(['Held by Kiln (Medium AI): retake it with infantry', "Pays Kiln (Medium AI) $40 every 10 s"]);
    expect(objectiveInfoLines(facts(cannon), 'ally', 'Bram')).toEqual(['Held by Bram, your ally', "Fires on Bram's enemies, on target"]);
  });

  it('shows a claim in progress as the claimer and a floored percent', () => {
    expect(claimLine(1, 0.4, 1, names)).toBe('Your claim: 40%');
    expect(claimLine(2, 0.999, 1, names)).toBe("Kiln (Medium AI)'s claim: 99%");
    expect(claimLine(2, 1.7, 1, names)).toBe("Kiln (Medium AI)'s claim: 100%");
  });
});

describe('the notices', () => {
  const e = (from: number, to: number, reason = 'capture') => ({ from, to, reason });
  it('tells the person when they take a structure and when they lose one, and nothing else', () => {
    expect(objectiveOwnerNotice(e(0, 1), facts(solarMs), 'Solar Tower', 1, names)).toEqual({ text: 'You took the Solar Tower: it pays you $40 every 10 s', ms: 6000, tag: 'objective' });
    expect(objectiveOwnerNotice(e(2, 1), facts(factory), 'War Factory', 1, names)?.text).toBe('You took the War Factory: it sends you a free group every 60 s');
    expect(objectiveOwnerNotice(e(1, 2), facts(solarMs), 'Solar Tower', 1, names)).toEqual({ text: 'You lost the Solar Tower to Kiln (Medium AI)', ms: 6000, tag: 'objective' });
    // a holder that drops out gives it back to nobody; a change between two other players; no change at all
    expect(objectiveOwnerNotice(e(1, 0), facts(solarMs), 'Solar Tower', 1, names)).toBeNull();
    expect(objectiveOwnerNotice(e(2, 3), facts(solarMs), 'Solar Tower', 1, names)).toBeNull();
    expect(objectiveOwnerNotice(e(1, 1), facts(solarMs), 'Solar Tower', 1, names)).toBeNull();
  });

  it('names the War Factory group by unit and count, in the order first made, and says nothing for an empty one', () => {
    expect(factoryGroupNotice('War Factory', ['Warden', 'Dart', 'Warden'])).toEqual({ text: 'The War Factory sent you Warden ×2, Dart ×1', ms: 5000, tag: 'objective' });
    expect(factoryGroupNotice('War Factory', [])).toBeNull();
  });
});

describe('the minimap glyph', () => {
  it('is filled with the holder colour when held, hollow when not, inside the same pale ring', () => {
    expect(objectiveGlyphStyle(true, '#2f6de0')).toEqual({ fill: '#2f6de0', ring: '#eceae4' });
    expect(objectiveGlyphStyle(false, '#2f6de0')).toEqual({ fill: '#14171b', ring: '#eceae4' });
  });
});

describe('the owner badge', () => {
  it('lays out the pennant then one seat per place, filled from the left', () => {
    const l = badgeLayout(3, 5);
    expect(l.seats.map((s) => s.filled)).toEqual([true, true, true, false, false]);
    expect(l.h).toBe(BADGE.h);
    expect(l.flagX).toBe(BADGE.pad);
    expect(l.w).toBe(BADGE.pad + BADGE.flagW + BADGE.flagGap + 5 * BADGE.pip + 4 * BADGE.pipGap + BADGE.pad + 2);
    expect((l.seats[1]?.x ?? 0) - (l.seats[0]?.x ?? 0)).toBe(BADGE.pip + BADGE.pipGap);
    expect(badgeKey({ filled: 3, capacity: 5, colorOf: 2, text: '3/5' }, '#e0382c')).toBe('3/5/#e0382c');
  });

  describe('upkeep', () => {
    let engine: NullEngine;
    let scene: Scene;
    beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
    afterEach(() => { scene.dispose(); engine.dispose(); });

    it('makes one badge per occupied building, moves it in place, rebuilds it only when its seats or colour change, and drops it when the building empties', () => {
      const b = new GarrisonBadges(scene);
      const pips = { filled: 2, capacity: 5, colorOf: 1, text: '2/5' };
      b.sync([{ id: 7, x: 100, y: 200, z: 0, top: 60, pips, hex: '#2f6de0' }]);
      expect([...b.badges()]).toEqual([[7, '2/5/#2f6de0']]);
      const mesh = scene.meshes.find((m) => m.name.includes('7'));
      expect(mesh?.position.asArray()).toEqual([100, 60, -200]);
      b.sync([{ id: 7, x: 120, y: 200, z: 0, top: 60, pips, hex: '#2f6de0' }]);
      expect(scene.meshes.find((m) => m.name.includes('7'))).toBe(mesh);
      expect(mesh?.position.x).toBe(120);
      b.sync([{ id: 7, x: 120, y: 200, z: 0, top: 60, pips: { ...pips, filled: 3, text: '3/5' }, hex: '#2f6de0' }]);
      expect([...b.badges()]).toEqual([[7, '3/5/#2f6de0']]);
      b.sync([]);
      expect([...b.badges()]).toEqual([]);
      expect(scene.meshes.filter((m) => m.name.includes('7'))).toEqual([]);
    });
  });
});

describe('the claim read in the worker', () => {
  const world = (claim: { player: number; progress: number; goal: number } | undefined, owner: number, sight: string): World => ({
    services: { combat: { runtime: { claims: { of: (id: number) => (id === 18 ? claim : undefined) } } } },
    get: (id: number) => (id === 18 ? { id, owner } : undefined),
    vision: { sightOf: () => sight },
  }) as unknown as World;

  it('gives the claimer and the fraction for a structure the person sees, and nothing under the fog unless the claim is theirs', () => {
    expect(claimFactsOf(world({ player: 2, progress: 120, goal: 300 }, 0, 'visible'), 1, 18)).toEqual({ player: 2, fraction: 0.4 });
    expect(claimFactsOf(world({ player: 2, progress: 120, goal: 300 }, 0, 'shrouded'), 1, 18)).toBeUndefined();
    expect(claimFactsOf(world({ player: 1, progress: 300, goal: 300 }, 0, 'shrouded'), 1, 18)).toEqual({ player: 1, fraction: 1 });
    expect(claimFactsOf(world(undefined, 0, 'visible'), 1, 18)).toBeUndefined();
    expect(claimFactsOf({ services: { combat: {} }, get: () => undefined, vision: { sightOf: () => 'visible' } } as unknown as World, 1, 18)).toBeUndefined();
  });
});

describe('the structure badge', () => {
  it('takes its glyph from the rules role: one per structure, the house for anything else', () => {
    expect(['cannon', 'droneTower', 'factory', 'solar'].map((r) => structureGlyphOf(facts(r === 'cannon' ? cannon : r === 'droneTower' ? drone : r === 'factory' ? factory : solarMs).role))).toEqual(['cannon', 'droneTower', 'factory', 'solar']);
    expect(structureGlyphOf('')).toBe('house');
    expect(structureGlyphOf('townHall')).toBe('house');
  });

  it('shows the claim in steps: none before it starts, at least one once begun, all at the end', () => {
    expect(claimStepOf(0)).toBe(0);
    expect(claimStepOf(0.001)).toBe(1);
    expect(claimStepOf(0.5)).toBe(CLAIM_STEPS / 2);
    expect(claimStepOf(1)).toBe(CLAIM_STEPS);
    expect(claimStepOf(1.4)).toBe(CLAIM_STEPS);
  });

  // a canvas that records each stroke with the colour, width and arc it was drawn with
  const record = (look: StructureBadgeLook): { strokes: { color: string; width: number; from: number; to: number }[] } => {
    const strokes: { color: string; width: number; from: number; to: number }[] = [];
    let arc = { from: 0, to: 0 };
    const st = { strokeStyle: '', lineWidth: 0 };
    const ctx = new Proxy({}, {
      get: (_t, k) => {
        if (k === 'arc') return (_x: number, _y: number, _r: number, a0: number, a1: number) => { arc = { from: a0, to: a1 }; };
        if (k === 'stroke') return () => { strokes.push({ color: st.strokeStyle, width: st.lineWidth, ...arc }); };
        if (k === 'strokeStyle' || k === 'lineWidth') return st[k];
        return () => undefined;
      },
      set: (_t, k, v) => { if (k === 'strokeStyle' || k === 'lineWidth') (st as Record<string, unknown>)[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    drawStructureBadge(ctx, look);
    return { strokes };
  };

  it('rings the disc in the holder colour, a pale neutral ring while unheld, and draws a claim as an arc in the claimer colour from the top', () => {
    const unheld = record({ glyph: 'cannon', holder: null, claim: null }).strokes;
    expect(unheld[0]).toMatchObject({ width: STRUCTURE_BADGE.ring, from: 0, to: Math.PI * 2 });
    expect(unheld[0]?.color).toMatch(/^rgba\(2[0-9]{2}, 2[0-9]{2}, 2[0-9]{2}/); // pale, near white
    expect(record({ glyph: 'cannon', holder: '#2f6de0', claim: null }).strokes[0]?.color).toBe('#2f6de0');
    const claimed = record({ glyph: 'cannon', holder: null, claim: { hex: '#e0382c', step: CLAIM_STEPS / 4 } }).strokes;
    const arc = claimed.find((s) => s.color === '#e0382c');
    expect(arc).toMatchObject({ width: STRUCTURE_BADGE.arc, from: -Math.PI / 2 });
    expect(arc?.to).toBeCloseTo(0); // a quarter, clockwise from twelve o'clock
  });

  it('keys each look apart: glyph, holder, claimer and step', () => {
    const keys = new Set([
      structureBadgeKey({ glyph: 'solar', holder: null, claim: null }),
      structureBadgeKey({ glyph: 'solar', holder: '#2f6de0', claim: null }),
      structureBadgeKey({ glyph: 'solar', holder: '#e0382c', claim: null }),
      structureBadgeKey({ glyph: 'cannon', holder: null, claim: null }),
      structureBadgeKey({ glyph: 'solar', holder: null, claim: { hex: '#e0382c', step: 3 } }),
      structureBadgeKey({ glyph: 'solar', holder: null, claim: { hex: '#e0382c', step: 4 } }),
      structureBadgeKey({ glyph: 'solar', holder: null, claim: { hex: '#2f6de0', step: 4 } }),
    ]);
    expect(keys.size).toBe(7);
  });

  describe('upkeep', () => {
    let engine: NullEngine;
    let scene: Scene;
    beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
    afterEach(() => { scene.dispose(); engine.dispose(); });

    it('draws a picture only when the look changes, shares it between structures, and drops a badge whose structure went out of sight', () => {
      const b = new StructureBadges(scene);
      const at = (id: number, look: StructureBadgeLook) => ({ id, x: 100 * id, y: 200, z: 0, top: 70, look });
      const unheld: StructureBadgeLook = { glyph: 'solar', holder: null, claim: null };
      b.sync([at(1, unheld), at(2, unheld)]);
      expect(b.drawn).toBe(1); // one picture, two badges
      for (let f = 0; f < 10; f++) b.sync([at(1, unheld), at(2, unheld)]);
      expect(b.drawn).toBe(1); // frames with no change draw nothing
      const mesh = scene.meshes.find((m) => m.name === 'structureBadge1');
      expect(mesh?.position.asArray()).toEqual([100, 70, -200]);
      b.sync([at(1, { ...unheld, claim: { hex: '#e0382c', step: 5 } }), at(2, unheld)]);
      expect(b.drawn).toBe(2);
      expect(scene.meshes.find((m) => m.name === 'structureBadge1')).toBe(mesh); // the same plane, a new picture
      b.sync([at(1, { ...unheld, holder: '#e0382c' })]);
      expect(b.drawn).toBe(3);
      expect([...b.badges()]).toEqual([[1, 'solar/#e0382c/-']]);
      expect(scene.meshes.filter((m) => m.name === 'structureBadge2')).toEqual([]);
    });

    it('says where each badge is on the screen, the same size whichever way the camera is turned', () => {
      const b = new StructureBadges(scene);
      b.sync([{ id: 1, x: 100, y: 200, z: 0, top: 70, look: { glyph: 'solar', holder: null, claim: null } }]);
      const half = (STRUCTURE_BADGE.d * BADGE_WORLD_PER_PX) / 2;
      // two pixels to a unit, the camera turned by `yaw` over the middle of the map
      for (const yaw of [0, 0.7, Math.PI / 2]) {
        const [spot] = b.onScreen((x, y, z) => ({ x: 2 * (x * Math.cos(yaw) - z * Math.sin(yaw)), y: -2 * y }));
        expect(spot?.x).toBeCloseTo(2 * (100 * Math.cos(yaw) + 200 * Math.sin(yaw)), 6);
        expect(spot?.y).toBe(-140);
        expect(spot?.r).toBeCloseTo(2 * half, 6);
      }
      expect(b.onScreen(() => null)).toEqual([]); // behind the camera
    });

    it('answers a click on a badge with its structure, and a click beside it with nothing', () => {
      const b = new StructureBadges(scene);
      const look: StructureBadgeLook = { glyph: 'solar', holder: null, claim: null };
      b.sync([{ id: 7, x: 100, y: 200, z: 0, top: 70, look }, { id: 9, x: 400, y: 200, z: 0, top: 70, look }]);
      const project = (x: number, y: number): { x: number; y: number } => ({ x: 2 * x, y: -2 * y });
      const r = STRUCTURE_BADGE.d * BADGE_WORLD_PER_PX; // two pixels to a unit: the radius on screen is the badge's whole width in units
      expect(b.at(200, -140, project)).toBe(7);
      expect(b.at(800 + r - 1, -140, project)).toBe(9);
      expect(b.at(200 + r + 1, -140, project)).toBeNull();
      expect(b.at(200, 0, project)).toBeNull(); // on the ground under it
    });
  });

  it('the worker lists the claims the person can see, by step, and walks nothing while the board is empty', () => {
    const objects = [{ id: 18, owner: 0 }, { id: 19, owner: 2 }, { id: 20, owner: 0 }];
    let walked = 0;
    const claims = new Map([[18, { player: 2, progress: 150, goal: 300 }], [19, { player: 1, progress: 30, goal: 300 }]]);
    const world = (size: number, sight: (id: number) => string): World => ({
      services: { combat: { runtime: { claims: { size, of: (id: number) => claims.get(id) } } } },
      objects: () => { walked++; return objects; },
      get: (id: number) => objects.find((o) => o.id === id),
      vision: { sightOf: (_p: number, o: { id: number }) => sight(o.id) },
    }) as unknown as World;
    expect(claimsInSight(world(2, () => 'visible'), 1)).toEqual([[18, 2, CLAIM_STEPS / 2], [19, 1, 2]]);
    expect(claimsInSight(world(2, (id) => (id === 18 ? 'shrouded' : 'visible')), 1)).toEqual([[19, 1, 2]]);
    walked = 0;
    expect(claimsInSight(world(0, () => 'visible'), 1)).toEqual([]);
    expect(walked).toBe(0);
  });
});
