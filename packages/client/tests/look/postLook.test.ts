// The post-processing stack's flag, its grades and its plan (look/postLook.ts).
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRADE, DEFAULT_SHARPEN, GRADES, GRADE_IDS, POST_SLICES, POST_TUNING, parsePostLook, planPost } from '../../src/look/postLook';
import { LOOK_SUBSYSTEM_IDS } from '../../src/look/contracts';

const ALL = { bloom: true, grain: true, ao: true, contact: true };

describe('?postlook=proof', () => {
  it('?postlook=off: no slice is on and there is no plan, whatever else is in the address', () => {
    const p = parsePostLook('?game=2050&mapseed=7&postlook=off&grade=steel&sharpen=0.8');
    expect(p.mode).toBe('off');
    for (const s of POST_SLICES) expect(p.has(s)).toBe(false);
    expect(planPost(p, ALL)).toBeNull();
  });

  it('without the flag the default is clarity plus contact shading: sharpen, aniso and contact on, no grade, bloom, vignette, grain or terrain AO (solar.io, 2026-12-05; contact added by the shading track)', () => {
    const p = parsePostLook('?game=2050&mapseed=7');
    expect(p.mode).toBe('clarity');
    expect(p.proof).toBe(false);
    expect(POST_SLICES.filter((s) => p.has(s))).toEqual(['contact', 'sharpen', 'aniso']);
    const plan = planPost(p, ALL);
    expect(plan).toEqual({ grade: GRADES.warm, bloom: false, gradeOn: false, vignette: false, grain: false, ao: false, contact: true, sharpen: DEFAULT_SHARPEN });
    // any unknown postlook value is the default too
    expect(parsePostLook('?postlook=1').mode).toBe('clarity');
  });

  it('?grade= adds that grade to the default, and ?look=-postSharpen,-postAniso,-postContact empties it', () => {
    const p = parsePostLook('?grade=steel');
    expect(POST_SLICES.filter((s) => p.has(s))).toEqual(['grade', 'contact', 'sharpen', 'aniso']);
    expect(planPost(p, ALL)?.grade.id).toBe('steel');
    expect(planPost(parsePostLook('?look=-postSharpen,-postAniso,-postContact'), ALL)).toBeNull();
  });

  it('only the exact value proof turns it on, and then all nine slices are on', () => {
    expect(POST_SLICES.map((s) => parsePostLook('?postlook=proof').has(s))).toEqual([true, true, true, true, true, true, true, true, true]);
  });

  it('?look=-postX switches that slice alone off', () => {
    const p = parsePostLook('?postlook=proof&look=-postBloom,-postAO');
    expect(POST_SLICES.map((s) => `${s}:${p.has(s)}`)).toEqual(['bloom:false', 'grade:true', 'vignette:true', 'grain:true', 'ao:false', 'contact:true', 'dof:true', 'sharpen:true', 'aniso:true']);
    expect(POST_SLICES.some((s) => parsePostLook('?postlook=proof&look=-all').has(s))).toBe(false);
  });

  it('every slice id is a look subsystem, so the HUD does not report it as unknown', () => {
    for (const id of ['postBloom', 'postGrade', 'postVignette', 'postGrain', 'postAO', 'postContact', 'postDof', 'postSharpen', 'postAniso']) expect(LOOK_SUBSYSTEM_IDS).toContain(id);
  });

  it('the grade is warm unless steel or neutral is asked; an unknown name falls back to warm', () => {
    expect(DEFAULT_GRADE).toBe('warm');
    expect(parsePostLook('?postlook=proof').grade.id).toBe('warm');
    expect(parsePostLook('?postlook=proof&grade=steel').grade.id).toBe('steel');
    expect(parsePostLook('?postlook=proof&grade=neutral').grade.id).toBe('neutral');
    expect(parsePostLook('?postlook=proof&grade=sepia').grade.id).toBe('warm');
    expect(GRADE_IDS.map((g) => GRADES[g].id)).toEqual(['warm', 'steel', 'neutral']);
  });

  it('the three grades differ, and none of them washes the players colours out', () => {
    for (const g of GRADE_IDS) expect(GRADES[g].saturation).toBeGreaterThanOrEqual(0.85);
    expect(new Set(GRADES.neutral.gain).size).toBe(1); // the same on every channel: no white-balance shift
    expect(GRADES.warm.gain[0]).toBeGreaterThan(GRADES.warm.gain[2]);
    expect(GRADES.steel.gain[2]).toBeGreaterThan(GRADES.steel.gain[0]);
  });

  it('the grades sit on top of the golden atmosphere: gains within 5% of 1, so no grade double-warms or clips a lit panel', () => {
    for (const g of GRADE_IDS) for (const c of GRADES[g].gain) expect(Math.abs(c - 1)).toBeLessThanOrEqual(0.0501);
    expect(GRADES.warm.gain).toEqual([1.03, 1.0, 0.95]);
    expect(GRADES.steel.gain).toEqual([0.97, 1.0, 1.05]);
    expect(GRADES.neutral.gain).toEqual([1.0, 1.0, 1.0]);
    expect(GRADE_IDS.map((g) => GRADES[g].filmic)).toEqual([0.2, 0.25, 0.15]);
  });

  it('grain is light (the shader also fades it out on bright panels) and the default sharpen is 0.35', () => {
    expect(POST_TUNING.grain).toBe(0.01);
    expect(DEFAULT_SHARPEN).toBe(0.35);
  });
});

describe('?sharpen=', () => {
  it('is 0.35 when absent or not a number, and clamps to 0..1', () => {
    expect(parsePostLook('?postlook=proof').sharpen).toBe(DEFAULT_SHARPEN);
    expect(parsePostLook('?postlook=proof&sharpen=x').sharpen).toBe(DEFAULT_SHARPEN);
    expect(parsePostLook('?postlook=proof&sharpen=').sharpen).toBe(DEFAULT_SHARPEN);
    expect(parsePostLook('?postlook=proof&sharpen=0.25').sharpen).toBe(0.25);
    expect(parsePostLook('?postlook=proof&sharpen=7').sharpen).toBe(1);
    expect(parsePostLook('?postlook=proof&sharpen=-2').sharpen).toBe(0);
  });

  it('the plan carries it, 0 with the slice off, and sharpening alone is a plan on every rung', () => {
    const low = { bloom: false, grain: false, ao: false };
    expect(planPost(parsePostLook('?postlook=proof&sharpen=0.3'), low)?.sharpen).toBe(0.3);
    expect(planPost(parsePostLook('?postlook=proof&look=-postSharpen'), low)?.sharpen).toBe(0);
    const only = parsePostLook('?postlook=proof&look=-postBloom,-postGrade,-postVignette,-postGrain,-postAO');
    expect(planPost(only, low)).toMatchObject({ sharpen: 0.35, gradeOn: false, bloom: false });
    expect(planPost(parsePostLook('?postlook=proof&sharpen=0&look=-postBloom,-postGrade,-postVignette,-postGrain,-postAO'), low)).toBeNull();
  });
});

describe('the plan: the slices of the address that the quality rung also allows', () => {
  it('the rung switches bloom, grain and AO off; the grade and vignette stay', () => {
    const p = parsePostLook('?postlook=proof');
    expect(planPost(p, ALL)).toMatchObject({ bloom: true, gradeOn: true, vignette: true, grain: true, ao: true });
    expect(planPost(p, { bloom: true, grain: false, ao: false, contact: true })).toMatchObject({ bloom: true, gradeOn: true, vignette: true, grain: false, ao: false });
    expect(planPost(p, { bloom: false, grain: false, ao: false, contact: true })).toMatchObject({ bloom: false, gradeOn: true, vignette: true, grain: false, ao: false });
  });

  it('contact shading is a plan of its own: it is on by default, the rung switches it off, and ?look=-postContact switches it off alone (the quality-ladder switch)', () => {
    const none = { bloom: false, grain: false, ao: false, contact: false };
    // the default address with a rung that allows it: the plan has contact on and sharpen on
    expect(planPost(parsePostLook(''), ALL)?.contact).toBe(true);
    // the same address on a rung that does not: contact is off but the sharpen keeps the plan alive
    expect(planPost(parsePostLook(''), none)).toMatchObject({ contact: false, sharpen: DEFAULT_SHARPEN });
    // the address switches it off on a rung that allows it
    expect(planPost(parsePostLook('?look=-postContact'), ALL)).toMatchObject({ contact: false, sharpen: DEFAULT_SHARPEN });
    // contact alone is a plan (the shroud pass has to carry it)
    expect(planPost(parsePostLook('?look=-postSharpen,-postAniso'), ALL)).toMatchObject({ contact: true, sharpen: 0 });
    // and `?postlook=off` has none of it, whatever the rung allows
    expect(planPost(parsePostLook('?postlook=off'), ALL)).toBeNull();
  });

  it('the contact shade stays near the ground: it is gone by the height of a unit, so the units keep their own colours', () => {
    const c = POST_TUNING.contact;
    expect(c.fadeFrom).toBeLessThan(c.fadeTo);
    expect(c.strength).toBeLessThanOrEqual(0.8);   // a darkening, not a stain (solar.io: subtle, not muddy)
    expect(c.radius).toBeGreaterThanOrEqual(8);
  });

  it('the address can switch a slice off that the rung allows, and a stack with nothing left on is no plan', () => {
    expect(planPost(parsePostLook('?postlook=proof&look=-postGrain'), ALL)?.grain).toBe(false);
    // postDof is left on: it has nothing to act on in the one-camera game, so it does not make a plan
    const nothing = parsePostLook('?postlook=proof&look=-postBloom,-postGrade,-postVignette,-postGrain,-postAO,-postContact,-postSharpen');
    expect(nothing.has('dof')).toBe(true);
    expect(planPost(nothing, ALL)).toBeNull();
  });
});
