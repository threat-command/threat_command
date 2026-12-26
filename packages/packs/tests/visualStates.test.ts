// gen.visual-states/1 and its v0 converter, and gen.map-look/1 with its converter (Look milestone, decision L-D1; plan docs/plans/milestone-look.md 5.5 and 6).
import { describe, expect, it } from 'vitest';
import { mapWeatherOf, upgradeMapLookV0, upgradeVisualStatesV0, validateMapLook, validateVisualStates, validateVisualStatesV1 } from '../src';
import { mapLookV0, mapLookV1, visualStatesV0, visualStatesV1 } from './lookSamples';

const paths = (r: { errors: { path: string }[] }): string[] => r.errors.map((e) => e.path);

describe('gen.visual-states/1', () => {
  it('accepts the sample, with a procedural part, recoil, track marks and a shadow', () => {
    expect(validateVisualStatesV1(visualStatesV1()).ok).toBe(true);
  });

  it('refuses what v0 refused: unsorted hidden nodes, a missing attach target, an out-of-range default state, a model part with no state', () => {
    const hidden: any = visualStatesV1();
    hidden.parts[0].states[0].hiddenNodes = ['B', 'A'];
    expect(paths(validateVisualStatesV1(hidden))).toEqual(['$.parts[0].states[0].hiddenNodes']);
    const attach: any = visualStatesV1();
    attach.parts[1].attachTo = { part: 'Nope', bone: 'B' };
    expect(paths(validateVisualStatesV1(attach))).toEqual(['$.parts[1].attachTo.part']);
    const def: any = visualStatesV1();
    def.parts[0].defaultState = 4;
    expect(paths(validateVisualStatesV1(def))).toEqual(['$.parts[0].defaultState']);
    const empty: any = visualStatesV1();
    empty.parts[1].renderer = 'model';
    expect(paths(validateVisualStatesV1(empty))).toEqual(['$.parts[1].states']);
    const motion: any = visualStatesV1();
    motion.parts[1].procedural = { kind: 'policeCar' };
    expect(paths(validateVisualStatesV1(motion))).toEqual(['$.parts[1].procedural']);
  });

  it('refuses the new fields when they are wrong: an unknown tire role, a procedural kind of nobody, a v0 document, a missing shadow', () => {
    const tire: any = visualStatesV1();
    tire.parts[0].procedural.truck.tires[0].role = 'spare';
    expect(validateVisualStatesV1(tire).ok).toBe(false);
    const kind: any = visualStatesV1();
    kind.parts[0].procedural = { kind: 'hovercraft' };
    expect(validateVisualStatesV1(kind).ok).toBe(false);
    expect(validateVisualStatesV1(visualStatesV0()).ok).toBe(false);
    const shadow: any = visualStatesV1();
    delete shadow.shadow;
    expect(paths(validateVisualStatesV1(shadow))).toEqual(['$.shadow']);
  });

  it('keeps the part note optional', () => {
    const d: any = visualStatesV1();
    delete d.parts[1].note;
    expect(validateVisualStatesV1(d).ok).toBe(true);
  });
});

describe('upgradeVisualStatesV0', () => {
  it('produces a valid v1 document from a valid v0 document', () => {
    const v0 = visualStatesV0();
    expect(validateVisualStates(v0).ok).toBe(true);
    const v1 = upgradeVisualStatesV0(v0);
    expect(validateVisualStatesV1(v1).errors).toEqual([]);
    expect(v1.schema).toBe('gen.visual-states/1');
  });

  it('keeps every v0 field: hiddenNodes, animations, turrets, conditions, keys, attach, transitions and notes', () => {
    const v0 = visualStatesV0();
    const v1 = upgradeVisualStatesV0(v0);
    expect(v1.id).toBe(v0.id);
    expect(v1.warnings).toEqual(v0.warnings);
    expect(v1.parts.map((p) => p.key)).toEqual(v0.parts.map((p) => p.key));
    // hiddenNodes is the field the muzzle-flash and headlight rules ride on (mutation B-6 drops it)
    expect(v1.parts[0]!.states.map((s) => s.hiddenNodes)).toEqual([['FLASH01', 'FLASH02'], ['FLASH01']]);
    expect(v1.parts[0]!.transitions[0]!.hiddenNodes).toEqual(['N']);
    for (const [i, p0] of v0.parts.entries()) {
      const p1 = v1.parts[i]!;
      expect(p1.renderer).toBe(p0.renderer);
      expect(p1.note).toBe(p0.note);
      expect(p1.attachTo).toEqual(p0.attachTo);
      expect(p1.teamColor).toBe(p0.teamColor);
      expect(p1.ignoreConditions).toEqual(p0.ignoreConditions);
      expect(p1.defaultState).toBe(p0.defaultState);
      for (const [j, s0] of p0.states.entries()) {
        const s1 = p1.states[j]!;
        expect({ ...s1, particles: undefined, fireBones: undefined, waitForFinish: undefined }).toEqual({ ...s0, particles: undefined, fireBones: undefined, waitForFinish: undefined });
      }
      for (const [j, t0] of p0.transitions.entries()) {
        const t1 = p1.transitions[j]!;
        expect({ ...t1, particles: undefined, fireBones: undefined }).toEqual({ ...t0, particles: undefined, fireBones: undefined });
      }
    }
  });

  it('fills the no-effect defaults for what v0 lacks, and an unsupported part stays unsupported', () => {
    const v1 = upgradeVisualStatesV0(visualStatesV0());
    for (const p of v1.parts) {
      expect(p.procedural).toBeNull();
      expect(p.recoil).toBeNull();
      expect(p.trackMarks).toBeNull();
      for (const s of p.states) {
        expect(s.particles).toEqual([]);
        expect(s.fireBones).toEqual([]);
        expect(s.waitForFinish).toBe(false);
      }
    }
    expect(v1.shadow).toEqual({ type: 'none', size: [0, 0], offset: [0, 0], texture: null });
    expect(v1.parts[1]!.renderer).toBe('unsupported');
  });

  it('shares nothing with its input: changing the result leaves the v0 document alone', () => {
    const v0 = visualStatesV0();
    const v1 = upgradeVisualStatesV0(v0);
    v1.parts[0]!.states[0]!.hiddenNodes.push('ZZ');
    v1.parts[0]!.states[0]!.conditions[0]!.push('x');
    v1.parts[0]!.states[0]!.turrets[0]!.yawNode = 'changed';
    v1.parts[1]!.attachTo!.bone = 'changed';
    v1.shadow.size[0] = 9;
    expect(v0).toEqual(visualStatesV0());
  });

  it('is idempotent in effect: upgrading the same v0 twice gives equal documents', () => {
    expect(upgradeVisualStatesV0(visualStatesV0())).toEqual(upgradeVisualStatesV0(visualStatesV0()));
  });
});

describe('gen.map-look/1', () => {
  it('validateMapLook accepts both versions, and v1 checks the snow block', () => {
    expect(validateMapLook(mapLookV0()).ok).toBe(true);
    expect(validateMapLook(mapLookV1()).ok).toBe(true);
    const bad: any = mapLookV1();
    bad.weather.boxDimensions = -1;
    expect(paths(validateMapLook(bad))).toEqual(['$.weather.boxDimensions']);
    const unknown: any = mapLookV1();
    unknown.weather.rain = true;
    expect(validateMapLook(unknown).ok).toBe(false);
  });

  it('a v1 document needs its weather key (null is allowed), a v0 document must not have one', () => {
    const missing: any = mapLookV1();
    delete missing.weather;
    expect(paths(validateMapLook(missing))).toEqual(['$.weather']);
    const none: any = mapLookV1();
    none.weather = null;
    expect(validateMapLook(none).ok).toBe(true);
    const stray: any = mapLookV0();
    stray.weather = null;
    expect(paths(validateMapLook(stray))).toEqual(['$.weather']);
  });

  it('upgradeMapLookV0 adds weather: null, keeps the rest, and copies the snow of a v1 document', () => {
    const v0 = mapLookV0();
    const v1 = upgradeMapLookV0(v0);
    expect(v1.schema).toBe('gen.map-look/1');
    expect(v1.weather).toBeNull();
    expect(validateMapLook(v1).errors).toEqual([]);
    expect({ ...v1, schema: 'gen.map-look/0', weather: undefined }).toEqual({ ...v0, weather: undefined });
    expect(mapWeatherOf(v0)).toBeNull();
    const again = upgradeMapLookV0(mapLookV1());
    expect(again.weather).toEqual(mapLookV1().weather);
    expect(again.weather).not.toBe(mapLookV1().weather);
  });
});
