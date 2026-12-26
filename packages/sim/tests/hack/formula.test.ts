// The arithmetic of a hack (docs/components/hack-power.md H1, H3, H5), in whole ticks and basis points. Hard-coded expected values: nothing here is derived from the constants it pins.
import { describe, expect, it } from 'vitest';
import { baseHackTicks, cashHackAmount, shortenedHackTicks } from '../../src/hack';

const cfg = { secondsPerHacker: 1, maxSeconds: 15 };

describe('hack length', () => {
  it('is one second a hacker, capped at fifteen seconds', () => {
    expect(baseHackTicks(cfg, 1)).toBe(30);
    expect(baseHackTicks(cfg, 5)).toBe(150);
    expect(baseHackTicks(cfg, 15)).toBe(450);
    expect(baseHackTicks(cfg, 20)).toBe(450);
  });

  it('is shortened by a quarter a firewall level, rounded down, never below zero', () => {
    expect(shortenedHackTicks(150, 0, 25)).toBe(150);
    expect(shortenedHackTicks(150, 1, 25)).toBe(112);
    expect(shortenedHackTicks(150, 2, 25)).toBe(75);
    expect(shortenedHackTicks(450, 2, 25)).toBe(225);
    expect(shortenedHackTicks(150, 5, 25)).toBe(0);
  });
});

describe('cash hack', () => {
  it('takes 1.5 percent of the money for each second of the length', () => {
    expect(cashHackAmount(10000, 150, 300)).toBe(1500); // 10 s: 15 percent
    expect(cashHackAmount(10000, 150, 450)).toBe(2250); // 15 s: 22.5 percent
    expect(cashHackAmount(777, 150, 450)).toBe(174); // 174.825 rounded down
    expect(cashHackAmount(10000, 150, 0)).toBe(0);
    expect(cashHackAmount(0, 150, 450)).toBe(0);
  });
});
