// Which game the page plays (apps/game/src/content/games.ts): the manifests of content/games/*.json, `?game=<id>`, the default, and a choice already made by the front door.
import { afterEach, describe, expect, it } from 'vitest';
import { activeContentSet, setActiveContentSet } from '../../../packages/client/src/content/contentSet';
import { DEFAULT_GAME, chooseContentSet, ensureContentSet, knownGames, loadRosters, rosterByStem } from '../src/content/games';

afterEach(() => setActiveContentSet(null));

describe('the games of the build', () => {
  it('reads every manifest in content/games: the stock game and the engine-native test game, each under its own id', () => {
    expect([...knownGames().keys()].sort()).toEqual(expect.arrayContaining(['2050', 'test-native', 'zh']));
    expect(knownGames().get('zh')).toMatchObject({ namespace: 'zh', layout: { rules: 'zh-rules' }, ui: { kind: 'wnd' } });
    expect(knownGames().get('test-native')).toMatchObject({ namespace: 'tn', layout: { rules: 'tn-rules' }, ui: { kind: 'html' } });
  });

  it('the front door offers the games whose manifest says card, and the routing reads the same manifests', async () => {
    const { isGameId, routeOf, gameLabel } = await import('../src/frontDoor/route');
    expect(isGameId('zh')).toBe(true);
    expect(isGameId('2050')).toBe(true);
    expect(isGameId('test-native')).toBe(false); // frontDoor: none
    expect(isGameId('nonesuch')).toBe(false);
    expect(routeOf('?game=test-native')).toEqual({ kind: 'door' });
    expect(gameLabel('zh')).toBe(knownGames().get('zh')!.label);
    expect(gameLabel('2050')).toBe('2050');
  });

  it('?game= picks a game; no parameter, or one the build lacks, is the default game', () => {
    expect(DEFAULT_GAME).toBe('zh');
    expect(chooseContentSet(new URLSearchParams('game=test-native')).id).toBe('test-native');
    expect(chooseContentSet(new URLSearchParams('')).id).toBe('zh');
    expect(chooseContentSet(new URLSearchParams('game=nonesuch')).id).toBe('zh');
  });

  it('the first call records the choice; a content set the front door already chose is kept whatever the URL says', () => {
    expect(ensureContentSet(new URLSearchParams('game=test-native')).id).toBe('test-native');
    expect(activeContentSet().id).toBe('test-native');
    expect(ensureContentSet(new URLSearchParams('')).id).toBe('test-native');
    setActiveContentSet(chooseContentSet(new URLSearchParams('')));
    expect(ensureContentSet(new URLSearchParams('game=test-native')).id).toBe('zh');
  });

  it('a roster is found by its file stem once its game has loaded it, and no stem or a missing file is no roster', async () => {
    expect(rosterByStem('no-such-roster')).toBeUndefined();
    await loadRosters(chooseContentSet(new URLSearchParams('game=2050'))); // a game with no roster loads none
    expect(rosterByStem('zh-all-sides')).toBeUndefined();
    await loadRosters(chooseContentSet(new URLSearchParams('')));
    expect(rosterByStem('zh-all-sides')?.objects.length).toBeGreaterThan(100);
    expect(rosterByStem('zh-core-m6')?.objects.length).toBeGreaterThan(10);
    expect(rosterByStem(null)).toBeUndefined();
    expect(rosterByStem('no-such-roster')).toBeUndefined();
  });
});
