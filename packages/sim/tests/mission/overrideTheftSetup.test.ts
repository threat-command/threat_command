// The mission field `setup.overrideTheft` (campaign act 2, Five Fingers): the mission start calls `setOverrideTheft`; a mission without the field writes nothing, so its world hashes as before.
import { describe, expect, it } from 'vitest';
import { overridesOf } from '../../src/combat/override';
import { missionDoc, missionWorld } from './missionWorld';

const JACK = 'u2050.Ability_JackJackOverride';
const withTheft = (theft?: { power: string; kinds: string[] }) => missionDoc({ setup: { cash: 0, ...(theft === undefined ? {} : { overrideTheft: theft }) } });

describe('setup.overrideTheft', () => {
  it('true: the ledger carries the power and kinds from the first tick, and the world hash differs from the same mission without it', () => {
    const on = missionWorld(withTheft({ power: JACK, kinds: ['vehicle'] }));
    const off = missionWorld(withTheft());
    expect(overridesOf(on.world)?.theft).toEqual({ power: JACK, kinds: ['vehicle'] });
    on.run(3);
    off.run(3);
    expect(on.world.hash()).not.toBe(off.world.hash());
  });

  it('false (absent): no switch is written, and the hash equals a world where nothing ever touched the ledger', () => {
    const absent = missionWorld(withTheft());
    const plain = missionWorld(missionDoc());
    expect(overridesOf(absent.world)?.theft).toBeNull();
    absent.run(3);
    plain.run(3);
    expect(absent.world.hash()).toBe(plain.world.hash());
  });
});
