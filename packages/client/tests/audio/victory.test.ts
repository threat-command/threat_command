// The sound of victory and defeat (Look milestone WP-C): MultiplayerScripts.scb's timers, per side, and the sequencer that runs one ending once.
import { describe, expect, it } from 'vitest';
import { EndSequencer, baseSide, endSequence } from '../../src/audio/victory';

describe('endSequence', () => {
  it('victory: End_<Side> at once, the Eva voice at 4 s, the cheer at 5 s, the end screen at 6 s', () => {
    expect(endSequence('victory', 'America')).toEqual([
      { atMs: 0, kind: 'music', id: 'End_USA' }, { atMs: 4000, kind: 'event', id: 'EvaUSA_Victory' }, { atMs: 5000, kind: 'event', id: 'UI_AllCheerSound' }, { atMs: 6000, kind: 'declare', id: 'victory' },
    ]);
  });
  it('defeat: End_<Side>_Failure at once, the Eva voice at 5 s (no cheer), the end screen at 6 s', () => {
    expect(endSequence('defeat', 'GLA')).toEqual([
      { atMs: 0, kind: 'music', id: 'End_GLA_Failure' }, { atMs: 5000, kind: 'event', id: 'EvaGLA_Defeat' }, { atMs: 6000, kind: 'declare', id: 'defeat' },
    ]);
  });
  it('China says Chi in the track and China in the dialog, as the stock scripts name them', () => {
    expect(endSequence('victory', 'China').map((s) => s.id)).toEqual(['End_Chi', 'EvaChina_Victory', 'UI_AllCheerSound', 'victory']);
    expect(endSequence('defeat', 'China').map((s) => s.id)).toEqual(['End_Chi_Failure', 'EvaChina_Defeat', 'defeat']);
  });
  it('a general plays his base side\'s ending', () => {
    expect(baseSide('AmericaLaserGeneral')).toBe('America');
    expect(baseSide('ChinaNukeGeneral')).toBe('China');
    expect(baseSide('GLAToxinGeneral')).toBe('GLA');
    expect(baseSide('usa')).toBe('America');
    expect(baseSide(null)).toBe('America');
  });
});

describe('EndSequencer', () => {
  it('hands out each step once, when its time has come', () => {
    const s = new EndSequencer();
    expect(s.start('victory', 'America', 1000)).toBe(true);
    expect(s.poll(1000).map((x) => x.id)).toEqual(['End_USA']);
    expect(s.poll(4999)).toEqual([]);
    expect(s.poll(5000).map((x) => x.id)).toEqual(['EvaUSA_Victory']);
    expect(s.poll(9000).map((x) => x.id)).toEqual(['UI_AllCheerSound', 'victory']);
    expect(s.poll(20000)).toEqual([]);
  });
  it('runs one ending: a defeat after a victory does nothing, until reset', () => {
    const s = new EndSequencer();
    s.start('victory', 'America', 0);
    expect(s.start('defeat', 'America', 10)).toBe(false);
    expect(s.running).toBe('victory');
    s.reset();
    expect(s.active).toBe(false);
    expect(s.start('defeat', 'China', 0)).toBe(true);
    expect(s.poll(0).map((x) => x.id)).toEqual(['End_Chi_Failure']);
  });
});
