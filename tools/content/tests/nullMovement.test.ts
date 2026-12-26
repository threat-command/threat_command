// Null Directive movement follows the models (merge-owner ruling, docs/plans/2050-go-forward.md): the Mandate, Tote and Herald walk on legs, the Auger runs on tracks.
// Top speeds are those the units had before the change (Mandate 36, Tote 48, Herald 70, Auger 26).
import { describe, expect, it } from 'vitest';
import { entriesOf, objectOf, toolchain } from './helpers';

type Any = Record<string, any>;
const locoOf = (id: string): Any => {
  const ref = objectOf(toolchain().built, `u2050.${id}`)['locomotorSets'][0].refs[0] as string;
  return entriesOf(toolchain().built, 'locomotors').find((l) => l['id'] === ref) as Any;
};

describe('Null Directive running gear', () => {
  it.each([
    ['Mandate', 'twoLegs', 36, ['ground']], ['Tote', 'twoLegs', 48, ['ground']], ['Herald', 'twoLegs', 70, ['ground']], ['Auger', 'treads', 26, ['ground', 'rubble']], // merge: the Auger is an infantry-kind unit, so it passes rubble (main's infantry rule, infantryPass.test.ts)
  ])('%s moves with %s appearance at top speed %i', (id, appearance, speed, surfaces) => {
    expect(locoOf(id)).toMatchObject({ appearance, speed, surfaces });
  });

  it('the walkers take the leg numbers of their speed class and the Auger the tread numbers of the slow class', () => {
    expect(locoOf('Mandate')).toMatchObject({ acceleration: 240, braking: 800, turnRateDegPerSec: 300 });
    expect(locoOf('Tote')).toMatchObject({ acceleration: 300, braking: 900, turnRateDegPerSec: 360 });
    expect(locoOf('Herald')).toMatchObject({ acceleration: 360, braking: 900, turnRateDegPerSec: 360 });
    expect(locoOf('Auger')).toMatchObject({ acceleration: 450, braking: 800, turnRateDegPerSec: 110 });
  });
});
