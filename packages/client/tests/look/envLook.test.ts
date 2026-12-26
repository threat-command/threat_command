// The proof flag of the 2050 environment look (look/envLook.ts).
import { describe, expect, it } from 'vitest';
import { DEFAULT_DECOR_COUNT, ENV_SLICES, LIT_STRENGTHS, parseEnvLook } from '../../src/look/envLook';
import { LOOK_SUBSYSTEM_IDS } from '../../src/look/contracts';

describe('?envlook=proof', () => {
  it('without the flag only the ground relief is on, whatever else is in the address, and ?look=-envGround turns it off', () => {
    const e = parseEnvLook('?game=2050&mapseed=7&envlit=bright&envdecor=500');
    expect(e.proof).toBe(false);
    expect(ENV_SLICES.map((s) => `${s}:${e.has(s)}`)).toEqual(['lit:false', 'clouds:false', 'shadows:false', 'ground:true', 'decor:false']);
    expect(parseEnvLook('?look=-envGround').has('ground')).toBe(false);
  });

  it('only the exact value proof turns it on, and then all five slices are on', () => {
    expect(parseEnvLook('?envlook=1').proof).toBe(false);
    const e = parseEnvLook('?envlook=proof');
    expect(ENV_SLICES.map((s) => e.has(s))).toEqual([true, true, true, true, true]);
  });

  it('?look=-envX switches that slice alone off', () => {
    const e = parseEnvLook('?envlook=proof&look=-envGround,-envClouds');
    expect(ENV_SLICES.map((s) => `${s}:${e.has(s)}`)).toEqual(['lit:true', 'clouds:false', 'shadows:true', 'ground:false', 'decor:true']);
    expect(parseEnvLook('?envlook=proof&look=-all').has('lit')).toBe(false);
  });

  it('the slice ids are look subsystems, so the HUD does not report them as unknown', () => {
    for (const id of ['envLit', 'envClouds', 'envShadows', 'envGround', 'envDecor']) expect(LOOK_SUBSYSTEM_IDS).toContain(id);
  });

  it('the lit strength is dim unless bright is asked, and the decor count reads a whole number', () => {
    expect(parseEnvLook('?envlook=proof').lit).toEqual(LIT_STRENGTHS.dim);
    expect(parseEnvLook('?envlook=proof&envlit=bright').lit.unexplored).toBe(0.6);
    expect(parseEnvLook('?envlook=proof').decorCount).toBe(DEFAULT_DECOR_COUNT);
    expect(parseEnvLook('?envlook=proof&envdecor=250').decorCount).toBe(250);
    expect(parseEnvLook('?envlook=proof&envdecor=x').decorCount).toBe(8000);
  });
});
