// The line-target order's client half (FI-6a-10): the button option, the clamp, the command a released drag becomes.
import { describe, expect, it } from 'vitest';
import { targetSpecOf } from '../../src/ui/powerModel';
import { clampLineEnd, lineAim, lineCheck, lineCommand, lineDropPoints, lineMarkCount, lineMarkPoints, lineMarksFrom, lineRefusal, lineRuleOf, reachArc, stripOutline } from '../../src/ui/lineTarget';
import { confirmCommand, startTargeting } from '../../src/ui/targeting';

const state = (shortcut = false, sources = [7]) => startTargeting({ power: 'u2050.Ability_CometLineRun', target: targetSpecOf(['needTargetLine:1600']), radius: 0, shortcut }, sources);

describe('the line button', () => {
  it('needTargetLine:<n> is a line target of at most n; a Zero Hour button is unchanged', () => {
    expect(targetSpecOf(['needTargetLine:1600'])).toEqual({ kind: 'line', max: 1600 });
    expect(targetSpecOf(['needTargetPos'])).toEqual({ kind: 'target', position: true, enemy: false, neutral: false, ally: false });
    expect(targetSpecOf([])).toEqual({ kind: 'none' });
    expect(targetSpecOf(['needTargetLine:0'])).toEqual({ kind: 'none' });
  });
});

describe('clampLineEnd', () => {
  it('leaves a short line alone and pulls a long one back along the drag to the maximum', () => {
    expect(clampLineEnd({ x: 100, y: 100 }, { x: 400, y: 100 }, 1600)).toEqual({ x: 400, y: 100 });
    expect(clampLineEnd({ x: 100, y: 100 }, { x: 3100, y: 100 }, 1600).x).toBeCloseTo(1700, 6);
    const p = clampLineEnd({ x: 0, y: 0 }, { x: 3000, y: 4000 }, 1000);
    expect(p.x).toBeCloseTo(600, 6);
    expect(p.y).toBeCloseTo(800, 6);
  });

  // found in the browser walkthrough: a drag past the cap was refused "Invalid target", because max / length scaling landed at 1600.0000000000002 and the sim tests the squared length
  it('a clamped line always passes the sim test (squared length at most max squared), and stays at the cap', () => {
    const a = { x: 1576.0736426729497, y: 704.7906469113728 };
    const b = clampLineEnd(a, { x: 3000, y: 1903 }, 1600); // plain scaling gives a squared length of 2560000.0000000005 here
    expect((b.x - a.x) ** 2 + (b.y - a.y) ** 2).toBeLessThanOrEqual(2560000);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(1599.999999);
    let over = 0;
    for (let i = 0; i < 360; i++) {
      const ang = (i * Math.PI) / 180;
      const e = clampLineEnd(a, { x: a.x + Math.cos(ang) * 2200, y: a.y + Math.sin(ang) * 2200 }, 1600);
      const d2 = (e.x - a.x) ** 2 + (e.y - a.y) ** 2;
      if (d2 > 2560000 || d2 < 1599.999999 ** 2) over++;
    }
    expect(over).toBe(0);
  });

  it('the command a long drag becomes is one the sim accepts', () => {
    const a = { x: 1576.0736426729497, y: 704.7906469113728 };
    const c = lineCommand(state(), 1, a, { x: 3000, y: 1903 });
    if (c === null || c.type !== 'specialPower' || c.to === undefined || c.pos === undefined) throw new Error('no line command');
    expect((c.to.x - c.pos.x) ** 2 + (c.to.y - c.pos.y) ** 2).toBeLessThanOrEqual(2560000);
  });
});

describe('lineCommand', () => {
  it('a drag is one specialPower with pos A and to B, B clamped', () => {
    expect(lineCommand(state(), 1, { x: 100, y: 100 }, { x: 500, y: 100 })).toEqual({ type: 'specialPower', player: 1, objects: [7], power: 'u2050.Ability_CometLineRun', pos: { x: 100, y: 100 }, to: { x: 500, y: 100 } });
    const long = lineCommand(state(), 1, { x: 100, y: 100 }, { x: 5000, y: 100 }) as { to: { x: number; y: number } };
    expect(long.to.x).toBeCloseTo(1700, 6);
    expect(long.to.y).toBe(100);
  });
  it('a shortcut sends specialPowerShortcut; a click (no length) or no source sends nothing', () => {
    expect(lineCommand(state(true, []), 1, { x: 0, y: 0 }, { x: 10, y: 0 })).toMatchObject({ type: 'specialPowerShortcut', to: { x: 10, y: 0 } });
    expect(lineCommand(state(), 1, { x: 5, y: 5 }, { x: 5, y: 5 })).toBeNull();
    expect(lineCommand(state(false, []), 1, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeNull();
  });
  it('a plain click on the ground never confirms a line power (the single-click path stays closed)', () => {
    expect(confirmCommand(state(), 1, { kind: 'ground', pos: { x: 1, y: 1 } })).toBeNull();
  });
});

describe('lineAim (what the cursor draws while dragging)', () => {
  it('inside the cap: B is the pointer, not clamped, reach is the share of the cap used', () => {
    expect(lineAim({ x: 0, y: 0 }, { x: 400, y: 0 }, 1600)).toEqual({ a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, pointer: { x: 400, y: 0 }, clamped: false, reach: 0.25 });
    expect(lineAim({ x: 0, y: 0 }, { x: 1600, y: 0 }, 1600)).toMatchObject({ clamped: false, reach: 1 });
  });
  it('past the cap: B stops on the cap along the drag, the pointer stays where it is, clamped', () => {
    const aim = lineAim({ x: 100, y: 100 }, { x: 100, y: 2100 }, 1600);
    expect(aim.clamped).toBe(true);
    expect(aim.b.x).toBeCloseTo(100, 6);
    expect(aim.b.y).toBeCloseTo(1700, 6);
    expect(aim.pointer).toEqual({ x: 100, y: 2100 });
    expect(aim.reach).toBe(1);
  });
});

describe('lineDropPoints', () => {
  it('six points from A to B every fifth of the line, both ends included (the Comet scenario: 1000..1400, every 80)', () => {
    expect(lineDropPoints({ x: 1000, y: 700 }, { x: 1400, y: 700 }, 6)).toEqual([1000, 1080, 1160, 1240, 1320, 1400].map((x) => ({ x, y: 700 })));
  });
  it('two points are the ends; one is A; none for zero', () => {
    expect(lineDropPoints({ x: 0, y: 0 }, { x: 0, y: 90 }, 2)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 90 }]);
    expect(lineDropPoints({ x: 5, y: 6 }, { x: 50, y: 60 }, 1)).toEqual([{ x: 5, y: 6 }]);
    expect(lineDropPoints({ x: 5, y: 6 }, { x: 50, y: 60 }, 0)).toEqual([]);
  });
});

describe('reachArc', () => {
  it('lies on the cap circle about A, centred on the drag direction', () => {
    const arc = reachArc({ x: 100, y: 200 }, { x: 100, y: 900 }, 1600, Math.PI / 10, 4);
    expect(arc).toHaveLength(5);
    for (const p of arc) expect(Math.hypot(p.x - 100, p.y - 200)).toBeCloseTo(1600, 6);
    expect(arc[2]?.x).toBeCloseTo(100, 6);
    expect(arc[2]?.y).toBeCloseTo(1800, 6);
    expect((arc[0]?.x ?? 0) > 100).toBe(true);
    expect((arc[4]?.x ?? 0) < 100).toBe(true);
  });
  it('is empty when the pointer is on A (no direction)', () => {
    expect(reachArc({ x: 3, y: 3 }, { x: 3, y: 3 }, 1600, 0.3, 8)).toEqual([]);
  });
});

describe('lineMarksFrom', () => {
  const comet = {
    id: 'u2050.Comet',
    components: [{ type: 'lineRun', config: { specialPower: 'u2050.Ability_CometLineRun', slot: 'secondary', bombs: 6, leadIn: 300, arriveWithin: 80 } }],
    weaponSets: [{ weapons: [{ slot: 'primary', ref: 'u2050.Weapon_CometBomb' }, { slot: 'secondary', ref: 'u2050.Weapon_CometLineRun' }] }],
  };
  const weapons = [{ id: 'u2050.Weapon_CometBomb', damage: { primaryRadius: 45 } }, { id: 'u2050.Weapon_CometLineRun', damage: { primaryRadius: 30 } }];
  it('the Comet run: its bomb count, and the blast radius of the weapon in its slot (not the other slot)', () => {
    expect(lineMarksFrom([comet], weapons)).toEqual(new Map([['u2050.Ability_CometLineRun', { count: 6, radius: 30 }]]));
  });
  it('a missing weapon still marks the drops, as points (radius 0); no lineRun or no bombs marks nothing', () => {
    expect(lineMarksFrom([comet], [])).toEqual(new Map([['u2050.Ability_CometLineRun', { count: 6, radius: 0 }]]));
    expect(lineMarksFrom([{ components: [{ type: 'jetPack', config: {} }] }], weapons).size).toBe(0);
    expect(lineMarksFrom([{ ...comet, components: [{ type: 'lineRun', config: { specialPower: 'p', slot: 'secondary', bombs: 0 } }] }], weapons).size).toBe(0);
  });
  const mark = { id: 'test.Mark', geometry: { majorRadius: 12, minorRadius: 6 } };
  const caster = (cfg: object) => ({ id: 'test.Caster', components: [{ type: 'power.lineSpawn', config: { specialPower: 'test.P', template: 'test.Mark', stepTicks: 0, ...cfg } }] });
  it('power.lineSpawn: one footprint per object, sized by the template box; a spacing has no fixed count', () => {
    expect(lineMarksFrom([mark, caster({ count: 5 })], [])).toEqual(new Map([['test.P', { count: 5, radius: 12 }]]));
    expect(lineMarksFrom([mark, caster({ spacing: 50 })], [])).toEqual(new Map([['test.P', { count: 0, radius: 12, spacing: 50 }]]));
    expect(lineMarksFrom([caster({ count: 5 })], [])).toEqual(new Map([['test.P', { count: 5, radius: 0 }]]));
    expect(lineMarksFrom([mark, caster({})], []).size).toBe(0);
  });
  it('lineMarkCount: a fixed count, or one object every spacing from A (400 at 50 is 9, as the sim makes them)', () => {
    expect(lineMarkCount({ count: 6, radius: 30 }, 400)).toBe(6);
    expect(lineMarkCount({ count: 0, radius: 12, spacing: 50 }, 400)).toBe(9);
    expect(lineMarkCount({ count: 0, radius: 12, spacing: 50 }, 399)).toBe(8);
    expect(lineMarkCount({ count: 0, radius: 12, spacing: 50 }, 0)).toBe(0);
  });
});

// T2: the Strike Corridor's line (docs/components/strike-corridor.md): 120 to 600 long, refused (not clamped) past 600, a bomb every 40 from A, 45 wide, three aircraft in from behind A.
describe('the Strike Corridor line', () => {
  const POWER = 'u2050.Power_StrikeCorridor';
  const HUB = 41;
  const hub = { id: 'u2050.CommandHub', components: [{ type: 'power.strikeCorridor', config: { specialPower: POWER, template: 'u2050.StrikeCorridorStriker', count: 3, stepTicks: 24, spacing: 40, minLength: 120, maxLength: 600 } }] };
  const striker = {
    id: 'u2050.StrikeCorridorStriker',
    components: [{ type: 'strikeRun', config: { slot: 'primary' } }],
    weaponSets: [{ weapons: [{ slot: 'primary', ref: 'u2050.Weapon_StrikeCorridorBomb' }] }],
  };
  const weapons = [{ id: 'u2050.Weapon_StrikeCorridorBomb', damage: { primaryRadius: 45 } }];
  const corridor = (shortcut = false) => startTargeting({ power: POWER, target: targetSpecOf(['needTargetLine:600', 'needSpecialPowerScience']), radius: 0, shortcut }, shortcut ? [] : [HUB]);
  const marks = lineMarksFrom([hub, striker], weapons).get(POWER);
  const rule = lineRuleOf(600, marks);

  it('the ruleset gives its marks: a bomb every 40, 45 wide, one strip; at least 120, refused past the cap; three aircraft', () => {
    expect(marks).toEqual({ count: 0, radius: 45, spacing: 40, strip: true, refuseLong: true, min: 120, approach: 3 });
    expect(rule).toEqual({ min: 120, max: 600, overMax: 'refuse' });
  });

  it('a line from 120 to 600 is one specialPower from the Command Hub, pos A and to B as drawn', () => {
    expect(lineCommand(corridor(), 1, { x: 500, y: 300 }, { x: 1100, y: 300 }, rule)).toEqual({ type: 'specialPower', player: 1, objects: [HUB], power: POWER, pos: { x: 500, y: 300 }, to: { x: 1100, y: 300 } });
    expect(lineCommand(corridor(), 1, { x: 0, y: 0 }, { x: 72, y: 96 }, rule)).toMatchObject({ to: { x: 72, y: 96 } }); // exactly 120
    expect(lineCommand(corridor(true), 1, { x: 0, y: 0 }, { x: 360, y: 480 }, rule)).toMatchObject({ type: 'specialPowerShortcut', power: POWER, to: { x: 360, y: 480 } }); // exactly 600
  });

  it('a line under 120 or over 600 sends nothing (the sim refuses both: invalidTarget), where the Comet clamps', () => {
    expect(lineCommand(corridor(), 1, { x: 500, y: 300 }, { x: 619, y: 300 }, rule)).toBeNull();
    expect(lineCommand(corridor(), 1, { x: 500, y: 300 }, { x: 1101, y: 300 }, rule)).toBeNull();
    expect(lineCommand(corridor(), 1, { x: 500, y: 300 }, { x: 500, y: 300 }, rule)).toBeNull();
    expect(lineCommand(corridor(), 1, { x: 500, y: 300 }, { x: 1101, y: 300 })).toMatchObject({ to: { x: 1100, y: 300 } }); // no rule: the old clamp
  });

  it('lineCheck says why while the line is drawn, and the release says it in words', () => {
    expect(lineCheck(rule, { x: 0, y: 0 }, { x: 60, y: 0 })).toEqual({ length: 60, end: null, fault: 'short' });
    expect(lineCheck(rule, { x: 0, y: 0 }, { x: 0, y: 700 })).toEqual({ length: 700, end: null, fault: 'long' });
    expect(lineCheck(rule, { x: 0, y: 0 }, { x: 0, y: 450 })).toEqual({ length: 450, end: { x: 0, y: 450 }, fault: null });
    expect(lineRefusal(rule, { x: 0, y: 0 }, { x: 60, y: 0 })).toBe('Line too short: release outside the dashed circle');
    expect(lineRefusal(rule, { x: 0, y: 0 }, { x: 0, y: 700 })).toBe('Line too long: release inside the arc');
    expect(lineRefusal(lineRuleOf(1600, null), { x: 3, y: 3 }, { x: 3, y: 3 })).toBe('Drag out a line');
  });

  it('the bombs lie every 40 from A, the last at or before B (16 on a 600 line, as the sim drops them)', () => {
    if (marks === undefined) throw new Error('no marks');
    const pts = lineMarkPoints(marks, { x: 500, y: 300 }, { x: 1100, y: 300 });
    expect(pts).toHaveLength(16);
    expect(pts.map((p) => p.x)).toEqual(Array.from({ length: 16 }, (_, i) => 500 + 40 * i));
    expect(lineMarkPoints(marks, { x: 0, y: 0 }, { x: 0, y: 130 }).map((p) => p.y)).toEqual([0, 40, 80, 120]);
    expect(lineMarkPoints({ count: 6, radius: 30 }, { x: 1000, y: 0 }, { x: 1400, y: 0 }).map((p) => p.x)).toEqual([1000, 1080, 1160, 1240, 1320, 1400]); // a fixed count still spreads
  });

  it('stripOutline is the ground within the blast radius of the line: every point 45 from the segment', () => {
    const loop = stripOutline({ x: 0, y: 0 }, { x: 600, y: 0 }, 45, 8);
    expect(loop).toHaveLength(18);
    for (const p of loop) {
      const t = Math.max(0, Math.min(600, p.x));
      expect(Math.hypot(p.x - t, p.y)).toBeCloseTo(45, 6);
    }
    expect(Math.max(...loop.map((p) => p.x))).toBeCloseTo(645, 6);
    expect(Math.min(...loop.map((p) => p.x))).toBeCloseTo(-45, 6);
  });
});
