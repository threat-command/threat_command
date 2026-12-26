// WP-4F: the behaviour of the 2050 load screen, score screen, Escape menu, in-game readouts and main-menu flight, each as the pure model its screen draws.
import { describe, expect, it, vi } from 'vitest';
import { LOAD_START, advance, onMessage, stepOfMessage } from '../../src/ui/theme2050/loadModel';
import { COLUMNS, headline, scoreRows } from '../../src/ui/theme2050/scoreModel';
import { onAction, onEscapeKey } from '../../src/ui/theme2050/escapeModel';
import { groupsOf, readoutOf } from '../../src/ui/theme2050/hud';
import { loadSides, missionKind } from '../../src/ui/theme2050/screens/load';
import { startAt } from '../../src/ui/theme2050/mapPreview';
import { UI_SCALES, uiScaleOf } from '../../src/ui/theme2050/shell';
import { helpBook } from '../../src/help/helpBook';
import { BACKDROP_LIGHT, Backdrop, FLIGHT, backdropLook, backdropObjects, backdropResult, poseAt } from '../../src/ui/theme2050/backdrop';
import { lightPosDirection } from '../../src/render/light2050';
import type { CameraPose } from '../../src/app';
import type { GeneratedMapResult } from '../../src/maps/protocol';
import type { LightV0, MapLookV1, MapObjectV0 } from '@threat-command/packs';
import type { PlayerBlock } from '@threat-command/sim';

describe('the load screen\'s bar', () => {
  it('follows the App\'s map-load messages through the steps, and the objects step by its count', () => {
    let s = advance(LOAD_START, 'map');
    s = advance(s, 'map', 1);
    expect(s.fraction).toBeCloseTo(0.2, 5);
    s = onMessage(s, 'Building the terrain...');
    expect(s.step).toBe('terrain');
    s = onMessage(s, 'Building objects 50/100...');
    expect(s.step).toBe('objects');
    expect(s.fraction).toBeCloseTo(0.3 + (0.45 - 0.3) * 0.5, 5);
    expect(s.text).toBe('Placing the scenery');
    s = onMessage(s, 'Starting the game');
    expect(s.step).toBe('start');
    expect(advance(s, 'done')).toMatchObject({ step: 'done', fraction: 1 });
  });

  it('moves through the match\'s art as it downloads and again as it is built, between the roads and the start', () => {
    const roads = onMessage(advance(LOAD_START, 'map', 1), 'Laying roads and bridges...');
    const half = onMessage(roads, 'Loading art 50/100');
    expect(half.step).toBe('art');
    expect(half.text).toBe('Loading the art');
    expect(half.fraction).toBeCloseTo(0.5 + (0.9 - 0.5) * 0.5, 5);
    expect(onMessage(half, 'Loading art 100/100').fraction).toBeCloseTo(0.9, 5);
    const built = onMessage(onMessage(half, 'Starting the game'), 'Preparing art 5/10');
    expect(built.step).toBe('start');
    expect(built.fraction).toBeCloseTo(0.9 + (0.98 - 0.9) * 0.5, 5);
    // a late download message after the build began changes nothing
    expect(onMessage(built, 'Loading art 60/100')).toBe(built);
  });

  it('never runs backwards: a late message of an earlier step changes nothing', () => {
    const at = onMessage(advance(LOAD_START, 'map', 1), 'Laying roads and bridges...');
    expect(onMessage(at, 'Building the terrain...')).toBe(at);
    expect(onMessage(at, 'Building objects 1/100...')).toBe(at);
  });

  it('keeps its state for a message it does not know', () => {
    expect(stepOfMessage('something else')).toBeNull();
    expect(onMessage(LOAD_START, 'something else')).toBe(LOAD_START);
  });
});

describe('the score screen\'s rows', () => {
  const stats = (u: number, l: number, k: number, m: number) => ({ unitsBuilt: u, unitsLost: l, unitsKilled: k, structuresBuilt: 1, structuresLost: 0, structuresKilled: 0, moneyEarned: m });
  const rows = [
    { player: 1, name: 'Argent', color: '#2f6de0', stats: stats(12, 3, 9, 4000), winner: true, you: true },
    { player: 2, name: 'Kiln (Hard AI)', color: '#e0382c', stats: stats(20, 9, 3, 4000), winner: false, you: false },
  ];
  const slots = [
    { kind: 'human' as const, difficulty: null, faction: 'u2050.FactionArgent', color: 2, start: 1, team: 1 },
    { kind: 'ai' as const, difficulty: 'hard' as const, faction: 'u2050.FactionKiln', color: 1, start: 2 },
  ];

  it('names each player from the setup (You, the AI\'s difficulty), with its faction and team', () => {
    const r = scoreRows(rows, slots);
    expect(r.map((x) => [x.who, x.faction, x.team, x.winner])).toEqual([['You', 'argent', 1, true], ['Hard AI', 'kiln', 0, false]]);
  });

  it('marks the best figure of each column where more is better, ties included, and never a Lost column', () => {
    const r = scoreRows(rows, slots);
    const col = (key: string): number => COLUMNS.findIndex((c) => c.key === key);
    expect(r.map((x) => x.best[col('unitsBuilt')])).toEqual([false, true]);
    expect(r.map((x) => x.best[col('unitsKilled')])).toEqual([true, false]);
    expect(r.map((x) => x.best[col('moneyEarned')])).toEqual([true, true]);
    expect(r.map((x) => x.best[col('unitsLost')])).toEqual([false, false]);
    expect(r.map((x) => x.best[col('structuresKilled')])).toEqual([false, false]); // all zero: nothing to praise
  });

  it('keeps the App\'s own name when it has no setup', () => {
    expect(scoreRows(rows, null).map((x) => x.who)).toEqual(['You', 'Kiln (Hard AI)']);
    expect(headline('defeat', 1800)).toEqual({ title: 'Defeat', tone: 'defeat', sub: 'Game time 1:00' });
  });
});

describe('the Escape menu', () => {
  it('leaves Escape to the game while a click mode is armed (it cancels the mode), and otherwise opens the menu and pauses', () => {
    expect(onEscapeKey('closed', true)).toEqual({ screen: 'closed', effect: 'pass' });
    expect(onEscapeKey('closed', false)).toEqual({ screen: 'menu', effect: 'pause' });
  });

  it('backs out one level at a time and resumes the game from the top', () => {
    expect(onEscapeKey('options', false)).toEqual({ screen: 'menu', effect: 'none' });
    expect(onEscapeKey('confirmExit', false)).toEqual({ screen: 'menu', effect: 'none' });
    expect(onEscapeKey('menu', false)).toEqual({ screen: 'closed', effect: 'resume' });
  });

  it('asks before Restart and Exit, and only the confirmation acts', () => {
    expect(onAction('menu', 'restart')).toEqual({ screen: 'confirmRestart', effect: 'none' });
    expect(onAction('confirmRestart', 'confirm')).toEqual({ screen: 'closed', effect: 'restart' });
    expect(onAction('menu', 'exit')).toEqual({ screen: 'confirmExit', effect: 'none' });
    expect(onAction('confirmExit', 'back')).toEqual({ screen: 'menu', effect: 'none' });
    expect(onAction('confirmExit', 'confirm')).toEqual({ screen: 'closed', effect: 'exit' });
    expect(onAction('menu', 'confirm')).toEqual({ screen: 'menu', effect: 'none' });
    expect(onAction('menu', 'resume')).toEqual({ screen: 'closed', effect: 'resume' });
  });
});

describe('the readouts and the clock', () => {
  const block = (p: Partial<PlayerBlock>): PlayerBlock => ({ money: 12500, energyProduction: 20, energyConsumption: 12, brownOut: false, radar: true, rank: 1, skillPoints: 0, sciencePurchasePoints: 0, defeated: false, color: 2, kind: 'human', difficulty: null, sciences: [], powers: [], publicTimers: [], tunnel: { count: 0, max: 0, ids: [] }, ...p });

  it('shows the cash, the power used against made (and how full the grid is) and the game time', () => {
    expect(readoutOf({ player: block({}), usesPower: true, tick: 30 * 75 })).toEqual({ money: '$12,500', scrap: null, power: '12 / 20', powerFill: 0.6, brownOut: false, tier: 0, tierNote: '', clock: '1:15' });
    // using more than the plants make fills the bar, never past it
    expect(readoutOf({ player: block({ energyProduction: 5, energyConsumption: 12 }), usesPower: true, tick: 0 })?.powerFill).toBe(1);
  });

  it('has no power line for a faction without a grid (Fray), and says so in a brown-out', () => {
    expect(readoutOf({ player: block({}), usesPower: false, tick: 0 })?.power).toBeNull();
    expect(readoutOf({ player: block({ energyProduction: 5, energyConsumption: 12, brownOut: true, radar: false }), usesPower: true, tick: 0 })).toMatchObject({ brownOut: true, power: '12 / 5' });
    expect(readoutOf({ player: undefined, usesPower: undefined, tick: 0 })).toBeNull();
  });

  it('shows the scrap counter to a Fray player from the first tick, to anyone else only while they hold scrap', () => {
    const at = (scrap: number, look: string | null) => readoutOf({ player: { ...block({}), scrap }, usesPower: true, tick: 0 }, look)?.scrap;
    expect(at(0, 'fray')).toBe('0');
    expect(at(135, 'fray')).toBe('135');
    expect(at(0, 'argent')).toBeNull();
    expect(at(0, null)).toBeNull();
    expect(at(40, 'kiln')).toBe('40');
  });
});

describe('the control groups in the selection plate', () => {
  const cur = new Map<number, { template: string; dead?: boolean }>([[1, { template: 'u2050.Warden' }], [2, { template: 'u2050.Lancer' }], [3, { template: 'u2050.Warden', dead: true }], [9, { template: 'u2050.Mason' }]]);
  const members = (n: number): readonly number[] => (n === 1 ? [3, 1, 2, 77] : n === 2 ? [9] : []);

  it('count only the live members, show the first live member\'s picture, and list all nine', () => {
    const g = groupsOf(members, cur);
    expect(g).toHaveLength(9);
    expect(g[0]).toEqual({ n: 1, template: 'u2050.Warden', count: 2 });
    expect(g[1]).toEqual({ n: 2, template: 'u2050.Mason', count: 1 });
    expect(g[2]).toEqual({ n: 3, template: null, count: 0, standIn: { kind: 'aircraft', name: 'Aircraft', owned: false } });
    expect(g[6]).toEqual({ n: 7, template: null, count: 0 });
  });
});

describe('the load screen\'s sides', () => {
  const human = { kind: 'human' as const, faction: 'argent', color: 2, start: 1 };
  const ai = (team: number | undefined, start: number) => ({ kind: 'ai' as const, difficulty: 'normal' as const, faction: 'kiln', color: start, start, ...(team === undefined ? {} : { team }) });

  it('puts you and your team on the left and everyone else on the right', () => {
    const s = loadSides([{ ...human, team: 1 }, ai(1, 2), ai(2, 3), ai(2, 4)]);
    expect(s.mine.map((x) => x.start)).toEqual([1, 2]);
    expect(s.theirs.map((x) => x.start)).toEqual([3, 4]);
    expect(s).toMatchObject({ mineLabel: 'Team 1 · Your side', theirsLabel: 'Team 2' });
  });

  it('without teams it is you against everyone', () => {
    const s = loadSides([human, ai(undefined, 2), ai(undefined, 3)]);
    expect(s.mine).toHaveLength(1);
    expect(s).toMatchObject({ mineLabel: 'Your side', theirsLabel: 'Opponents' });
    expect(loadSides([human, ai(undefined, 2)]).theirsLabel).toBe('Opponent');
  });
});

describe('the load screen\'s line over a mission\'s name', () => {
  it('numbers a mission and calls the last one the finale', () => {
    expect(missionKind('3.3')).toBe('Mission 3.3');
    expect(missionKind('F')).toBe('Finale');
  });
});

describe('the setup preview\'s start markers', () => {
  // a 100 x 50 picture of a 1000 x 500 world, on a 200 x 200 canvas: fitted at x2, centred with 50 above and below
  const img = { width: 100, height: 50, world: { width: 1000, height: 500 } };
  it('find the start under a click, within the marker\'s reach, nearest first', () => {
    const starts = [[100, 100], [900, 400], [120, 100]];
    // world (100, 100) is canvas (20, 150 - 20) = (20, 130)
    expect(startAt(img, 200, 200, starts, 20, 130, 5)).toBe(1);
    expect(startAt(img, 200, 200, starts, 180, 70, 5)).toBe(2);
    expect(startAt(img, 200, 200, starts, 100, 100, 5)).toBeNull();
  });
});

describe('the interface size and the load tips', () => {
  it('keeps only an offered size, and 100% otherwise', () => {
    expect(uiScaleOf('1.15')).toBe(1.15);
    expect(uiScaleOf('1.7')).toBe(1);
    expect(uiScaleOf(null)).toBe(1);
    expect(UI_SCALES).toEqual([0.9, 1, 1.15, 1.3]);
  });
  it('has tips to show', async () => { expect((await helpBook()).tips().length).toBeGreaterThan(2); });
});

describe('the main menu\'s flight', () => {
  it('keeps one heading and drifts east and back along one row, never into the mirrored middle', () => {
    const w = 4000;
    const h = 3000;
    expect(poseAt(0, w, h)).toEqual({ x: 700, y: 975, zoom: 950, yaw: 0, pitchDeg: 19 });
    // half a period out it is at the east end (1600), and a whole period brings it back
    expect(poseAt(FLIGHT.periodS / 2, w, h).x).toBeCloseTo(1600, 6);
    expect(poseAt(FLIGHT.periodS, w, h).x).toBeCloseTo(700, 6);
    for (const t of [0, 7, 40, 130, 300, 1234.5]) {
      const p = poseAt(t, w, h);
      expect(p.x).toBeGreaterThanOrEqual(700 - 1e-9);
      expect(p.x).toBeLessThanOrEqual(1600 + 1e-9);
      expect(p.x).toBeLessThan(w / 2);
      expect(p).toMatchObject({ y: 975, yaw: 0, zoom: 950, pitchDeg: 19 });
    }
    // eased: slow at the ends, quickest in the middle of the span
    const step = (t: number): number => Math.abs(poseAt(t + 1, w, h).x - poseAt(t, w, h).x);
    expect(step(0)).toBeLessThan(step(FLIGHT.periodS / 4 - 0.5) / 10);
  });

  it('holds the first view still when the player asks for reduced motion', () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    try {
      const poses: (CameraPose | null)[] = [];
      let clock = 0;
      const still = new Backdrop({ setCameraPose: (p) => poses.push(p) }, () => clock, () => true);
      still.fly({ width: 4000, height: 3000 });
      clock = 60_000;
      expect(frames).toHaveLength(0);
      expect(poses).toEqual([poseAt(0, 4000, 3000)]);
      still.stop();
      expect(poses.at(-1)).toBeNull();
      // without the request, the flight asks for frames and moves on with the clock
      poses.length = 0;
      clock = 0;
      const moving = new Backdrop({ setCameraPose: (p) => poses.push(p) }, () => clock, () => false);
      moving.fly({ width: 4000, height: 3000 });
      clock = 50_000;
      frames.shift()?.();
      expect(poses).toEqual([poseAt(0, 4000, 3000), poseAt(50, 4000, 3000)]);
      expect(poses[1]?.x).toBeCloseTo(1150, 6);
      moving.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the main menu\'s backdrop map', () => {
  const light = (d: [number, number, number]): LightV0 => ({ ambient: [0.2, 0.2, 0.2], diffuse: [1, 1, 1], direction: d });
  const lit = { terrain: [light([0, 0, -1]), light([0, 0, -1]), light([0, 0, -1])], objects: [light([0, 0, -1]), light([0, 0, -1]), light([0, 0, -1])] };
  const look = {
    schema: 'gen.map-look/1', id: 'm', cells: 'maps/m/cells.png', cliffUvs: [], shadowColor: null, playerColors: [], macroTexture: 'x', weather: null,
    water: { minOpacity: 0, transparentDepth: 0, color: null, texture: null, additive: null },
    timeOfDay: 'afternoon',
    textures: [
      { type: 'u2050.terrain.Grass', tilesAcross: 4 }, { type: 'u2050.terrain.MossyGrass', tilesAcross: 4 }, { type: 'u2050.terrain.Cliff', tilesAcross: 2 },
      { type: 'u2050.terrain.Dirt', tilesAcross: 4 }, { type: 'u2050.terrain.Road', tilesAcross: 8 },
    ],
    lighting: { morning: lit, afternoon: lit, evening: lit, night: lit },
  } as unknown as MapLookV1;
  const obj = (object: string): MapObjectV0 => ({ object, position: [0, 0, 0], angle: 0, team: null, name: null, health: null, snowModels: null, nightModels: null, mirror: false, unmapped: [] });

  it('swaps the camo greens, the dirt and the slate cliffs, and lights the evening, leaving the map\'s own look alone', () => {
    const before = JSON.stringify(look);
    const b = backdropLook(look);
    expect(b.textures.map((t) => t.type)).toEqual(['u2050.terrain.Meadow', 'u2050.terrain.Meadow', 'u2050.terrain.Rock', 'u2050.terrain.Loam', 'u2050.terrain.Road']);
    expect(b.textures.map((t) => t.tilesAcross)).toEqual([4, 4, 2, 4, 8]);
    expect(b.timeOfDay).toBe('evening');
    expect(b.lighting.evening.terrain[0]).toEqual({ ambient: [0.3, 0.31, 0.38], diffuse: [1.1, 0.84, 0.6], direction: [-0.87, 0.32, -0.37] });
    expect(b.lighting.evening.objects).toBe(lit.objects);
    expect(b.lighting.afternoon.terrain[0]?.direction).toEqual([0, 0, -1]);
    expect(JSON.stringify(look)).toBe(before);
  });

  it('keeps what is not a prop, drops cars and wrecks always, and drops any prop the release has no art for', () => {
    const objects = ['u2050.Supply', 'u2050.prop.TreeOak', 'u2050.prop.CarSedan', 'u2050.prop.CarWreck', 'u2050.prop.CivHouse', 'u2050.prop.RockSmall'].map(obj);
    const art = new Set(['u2050.prop.TreeOak', 'u2050.prop.CarSedan', 'u2050.prop.CarWreck', 'u2050.prop.CivHouse']);
    expect(backdropObjects(objects, (t) => art.has(t)).map((o) => o.object)).toEqual(['u2050.Supply', 'u2050.prop.TreeOak', 'u2050.prop.CivHouse']);
    expect(backdropObjects(objects, () => false).map((o) => o.object)).toEqual(['u2050.Supply']);
  });

  it('copies the generated result rather than editing it (a skirmish may reuse the generator\'s result)', () => {
    const map = { objects: [obj('u2050.prop.CarTruck'), obj('u2050.prop.TreePine')] };
    const result = { id: 'gen-1', look, map } as unknown as GeneratedMapResult;
    const shown = backdropResult(result, () => true);
    expect(shown.id).toBe('gen-1');
    expect(shown.map.objects.map((o) => o.object)).toEqual(['u2050.prop.TreePine']);
    expect(result.map.objects).toHaveLength(2);
    expect(result.look.timeOfDay).toBe('afternoon');
  });
});

describe('the backdrop\'s sun', () => {
  it('turns a look\'s light (EA lightPos, z up) into the Babylon direction the sun and its shadows take', () => {
    const d = lightPosDirection(BACKDROP_LIGHT[0]!.direction);
    // travelling west, down, and north (Babylon -z)
    expect(d.x).toBeCloseTo(-0.8717, 3);
    expect(d.y).toBeCloseTo(-0.3707, 3);
    expect(d.z).toBeCloseTo(-0.3206, 3);
    expect(d.length()).toBeCloseTo(1, 9);
  });
});
