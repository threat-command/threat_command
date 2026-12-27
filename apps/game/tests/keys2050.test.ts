// 2050's K3 keys reach the app through the key host (`input/keys.ts`): H, Tab, `,` and `/`, the camera views F6..F9 (Ctrl saves), and the Ctrl+double-click that takes every unit
// of a type across the map (`sameTypeAnywhere`). A recording host stands in for the App; the keymap is the shipped 2050 one.
import { describe, expect, it } from 'vitest';
import { defaultKeymap } from '@threat-command/client/input/keymap';
import type { KeyEventLike } from '@threat-command/client/input/keymap';
import { dispatchKey } from '../src/input/keys';
import type { KeyHost } from '../src/input/keys';
import { sameTypeAnywhere } from '../src/input/selection';

const key = (k: string, mods = ''): KeyEventLike & { preventDefault(): void; calls: number } => {
  let calls = 0;
  return {
    key: k, shiftKey: mods.includes('s'), ctrlKey: mods.includes('c'), metaKey: false, altKey: false,
    preventDefault: () => { calls++; }, get calls() { return calls; },
  } as KeyEventLike & { preventDefault(): void; calls: number };
};

function recorder(): { host: KeyHost; log: string[] } {
  const log: string[] = [];
  const rec = (name: string) => (...args: unknown[]) => { log.push([name, ...args].join(' ')); };
  const host = {
    skirmishLive: () => true, menuUp: () => false, buttonCells: () => null, placing: () => false, pressButton: () => undefined,
    assignGroup: rec('assign'), addToGroup: rec('add'), recallGroup: rec('recall'), rotatePlacement: rec('rotPlace'), rotateView: rec('rotView'),
    armAttackMove: rec('armAttack'), armGuard: rec('armGuard'), armGuardArea: rec('armGuardArea'), stop: rec('stop'), toggleMute: rec('mute'),
    cancel: rec('cancel'), togglePause: rec('pause'), step: rec('step'), toggleTuning: rec('tuning'), toggleDebug: rec('debug'),
    jumpToHq: rec('hq'), lastAlert: rec('alert'), selectIdle: (k: string) => log.push(`idle ${k}`), selectAllArmy: rec('allArmy'),
    saveBookmark: (n: number) => log.push(`save ${n}`), goBookmark: (n: number) => log.push(`go ${n}`),
  } as unknown as KeyHost;
  return { host, log };
}

describe('2050 K3 keys reach the app', () => {
  const km = defaultKeymap('2050', true, false);
  it('H, Tab, comma and slash call the headquarters, the last alert, the idle builder and the idle army', () => {
    const { host, log } = recorder();
    dispatchKey(km, key('h'), host);
    const tab = key('tab');
    dispatchKey(km, tab, host);
    dispatchKey(km, key(','), host);
    dispatchKey(km, key('/'), host);
    expect(log).toEqual(['hq', 'alert', 'idle worker', 'idle army']);
    expect(tab.calls).toBe(1); // Tab must not move the browser's focus
  });

  it('F6..F9 go to a camera view and Ctrl+F6..F9 save one, each to its own number', () => {
    const { host, log } = recorder();
    for (const n of [6, 7, 8, 9]) dispatchKey(km, key(`f${n}`), host);
    for (const n of [6, 7, 8, 9]) dispatchKey(km, key(`f${n}`, 'c'), host);
    expect(log).toEqual(['go 1', 'go 2', 'go 3', 'go 4', 'save 1', 'save 2', 'save 3', 'save 4']);
  });

  it('Shift+F6 and the other unbound combinations do nothing; a Ctrl press without a bound chord is nobody\'s', () => {
    const { host, log } = recorder();
    expect(dispatchKey(km, key('f6', 's'), host)).toBe(false);
    expect(dispatchKey(km, key('h', 'c'), host)).toBe(false);
    expect(dispatchKey(km, key('f1'), host)).toBe(false); // the Field Manual's key in a shipped build
    expect(log).toEqual([]);
  });
});

describe('Ctrl+double-click takes every unit of the type on the map', () => {
  it('selects the same template among the viewer\'s objects, wherever they are, and nothing of the enemy\'s', () => {
    const items = [
      { id: 3, template: 'u2050.Sabre', owner: 1 },
      { id: 9, template: 'u2050.Sabre', owner: 1 },
      { id: 4, template: 'u2050.Phalanx', owner: 1 },
      { id: 12, template: 'u2050.Sabre', owner: 2 },
    ];
    expect(sameTypeAnywhere(items, 9, 1)).toEqual([3, 9]);
    expect(sameTypeAnywhere(items, 404, 1)).toEqual([]);
  });
});
