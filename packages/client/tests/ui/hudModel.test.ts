import { describe, expect, it } from 'vitest';
import { NO_TOAST, clearToast, dockExhaustedNote, formatMoney, powerReadout, radarLabel, radarPanelState, rankStars, sayToast } from '../../src/ui/hudModel';

describe('formatMoney', () => {
  it('groups thousands and keeps the sign', () => {
    expect(formatMoney(0)).toBe('$0');
    expect(formatMoney(999)).toBe('$999');
    expect(formatMoney(10000)).toBe('$10,000');
    expect(formatMoney(1234567)).toBe('$1,234,567');
    expect(formatMoney(-2500)).toBe('-$2,500');
  });
});

describe('powerReadout', () => {
  it('shows consumption against production; the bar is full when they are equal', () => {
    expect(powerReadout({ energyProduction: 10, energyConsumption: 10, brownOut: false })).toMatchObject({ fill: 1, productionMark: 1, state: 'ok', text: '10 / 10' });
    expect(powerReadout({ energyProduction: 20, energyConsumption: 5, brownOut: false })).toMatchObject({ fill: 0.25, productionMark: 1, state: 'ok' });
  });
  it('the sim`s brown-out flag decides the state, not a comparison made here', () => {
    expect(powerReadout({ energyProduction: 5, energyConsumption: 8, brownOut: true })).toMatchObject({ state: 'brownOut', fill: 1, productionMark: 0.625 });
    expect(powerReadout({ energyProduction: 5, energyConsumption: 8, brownOut: false }).state).toBe('ok');
  });
  it('no plants and no consumers is its own state', () => {
    expect(powerReadout({ energyProduction: 0, energyConsumption: 0, brownOut: false })).toMatchObject({ state: 'none', fill: 0, text: '0 / 0' });
  });
});

describe('rank and radar', () => {
  it('stars are the rank out of five, clamped', () => {
    expect(rankStars(1)).toEqual({ filled: 1, total: 5 });
    expect(rankStars(5)).toEqual({ filled: 5, total: 5 });
    expect(rankStars(9)).toEqual({ filled: 5, total: 5 });
    expect(rankStars(-1)).toEqual({ filled: 0, total: 5 });
  });
  it('the radar panel follows the sim`s radar flag', () => {
    expect(radarPanelState({ radar: true })).toBe('on');
    expect(radarPanelState({ radar: false })).toBe('off');
  });
  it('the radar plate says why it is offline: low power when browned out, plain offline otherwise', () => {
    expect(radarLabel({ radar: true, brownOut: false })).toBe('RADAR ONLINE');
    expect(radarLabel({ radar: false, brownOut: true })).toBe('RADAR OFFLINE \u2014 LOW POWER');
    expect(radarLabel({ radar: false, brownOut: false })).toBe('RADAR OFFLINE');
  });
});

describe('toast tags', () => {
  it('the placing hint goes when placement ends, and a later message is not taken down with it', () => {
    const hint = sayToast('Placing Barracks: left-click to build', 'placing');
    expect(clearToast(hint, 'placing')).toBe(NO_TOAST);
    const refusal = sayToast('Not enough money', null);
    expect(clearToast(refusal, 'placing')).toBe(refusal);
    const other = sayToast('Promoted', 'promo');
    expect(clearToast(other, 'placing')).toBe(other);
    expect(sayToast('', 'placing')).toBe(NO_TOAST);
  });
});

describe('powerReadout tiers (2050 power upkeep)', () => {
  it('names the tier of a tiered brown-out in words, and says nothing for a player without tiers', () => {
    const p = { energyProduction: 4, energyConsumption: 9, brownOut: true };
    expect(powerReadout({ ...p, brownoutTier: 1 })).toMatchObject({ tier: 1, tierNote: 'Brownout 1: production slows', text: '9 / 4' });
    expect(powerReadout({ ...p, brownoutTier: 2 })).toMatchObject({ tier: 2, tierNote: 'Brownout 2: units fire slower' });
    expect(powerReadout({ ...p, brownoutTier: 3 })).toMatchObject({ tier: 3, tierNote: 'Brownout 3: defences offline' });
    expect(powerReadout({ energyProduction: 10, energyConsumption: 4, brownOut: false, brownoutTier: 0 })).toMatchObject({ tier: 0, tierNote: '' });
    expect(powerReadout(p)).toMatchObject({ tier: 0, tierNote: '' }); // a Zero Hour player: no tier field at all
  });
});

describe('dockExhaustedNote', () => {
  it('speaks only for the last box of a dock, taken by the viewer\x27s own gatherer', () => {
    expect(dockExhaustedNote(0, 1, 1)).toBe('Supply dock exhausted: gatherers go on to the next one in reach');
    expect(dockExhaustedNote(1, 1, 1)).toBeNull();
    expect(dockExhaustedNote(0, 2, 1)).toBeNull();
    expect(dockExhaustedNote(0, undefined, 1)).toBeNull();
  });
});
