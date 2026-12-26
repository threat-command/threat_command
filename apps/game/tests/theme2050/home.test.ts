// Where H looks: the headquarters, else the player's force (mission 3.3 has no base). And the selection panel's health line.
import { describe, expect, it } from 'vitest';
import { homeTarget } from '../../src/input/home';
import { runLostText } from '../../src/ui/runLost';
import { healthText } from '../../src/ui/healthText';

describe('the H key\'s target', () => {
  it('is the first headquarters when one stands', () => {
    expect(homeTarget([{ id: 9, x: 1, y: 1 }, { id: 4, x: 2, y: 2 }], [{ id: 1, x: 900, y: 900 }])).toEqual({ id: 4, x: 2, y: 2 });
  });

  it('with no headquarters is the unit in the thick of the army, not the empty ground between two groups', () => {
    const army = [{ id: 1, x: 800, y: 4000 }, { id: 2, x: 820, y: 4000 }, { id: 3, x: 840, y: 4000 }, { id: 4, x: 3000, y: 1000 }];
    expect(homeTarget([], army)).toEqual({ id: 3, x: 840, y: 4000 });
  });

  it('is nothing when nothing is left', () => { expect(homeTarget([], [])).toBeNull(); });
});

describe('the health line', () => {
  it('never reads 0 for something alive', () => {
    expect(healthText(0.3, 324)).toBe('Health 1 / 324');
    expect(healthText(0, 324)).toBe('Health 0 / 324');
    expect(healthText(99.6, 324)).toBe('Health 100 / 324');
  });
});

describe('the notice for a cut run', () => {
  it('says the shot was lost and is recharging', () => {
    expect(runLostText('u2050.Power_DeepBore')).toBe('Deep Bore shot lost: its building was knocked out. It is recharging.');
  });
});
