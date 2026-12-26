import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { parseSave } from '@threat-command/client/save/format';
import { SaveService } from '../../src/save/saveService';
import type { SaveHost } from '../../src/save/saveService';
import type { GeneratedMapResult } from '../../src/maps/protocol';
import { Shell2050 } from '../../src/ui/theme2050/shell';

const ID = 'test:kiln-1v1-normal-late';
const save = parseSave(JSON.parse(readFileSync(new URL('../../../../content/test-saves/kiln-1v1-normal-late.tcsave', import.meta.url), 'utf8')));
const current = { id: 'map', logicHash: 'current-map-hash', map: {} } as GeneratedMapResult;

/** Real shell launch and save service; stand-ins at the map, renderer and sim boundaries. */
function game(legacyHash: string) {
  const noop = () => undefined;
  const say = vi.fn();
  const host = { content: { id: '2050', label: '2050' }, client: {}, leaveGame: noop, say, pendingRestore: null };
  const saves = new SaveService(host as unknown as SaveHost, async () => new MemoryContentStore());
  const begin = vi.fn(async () => {
    if (host.pendingRestore !== null) throw new Error('the world diverged by tick 300');
  });
  const added = vi.fn((r: GeneratedMapResult) => r.id);
  const generate = vi.fn(async (_settings: unknown, _palette: string, _id: string, version?: string) =>
    version === '1.9.0' ? { ...current, logicHash: legacyHash } : current);
  const shell = Object.assign(Object.create(Shell2050.prototype) as object, {
    app: Object.assign(host, { saves, hud: { say }, beginRulesSkirmishOn: begin }),
    deps: { maps: { generate } }, state: 'menu', last: null,
    menu: { hide: noop }, escape: { screen: 'closed', render: noop }, manual: { dismiss: noop },
    load: { show: noop, hide: noop, reach: noop, setMap: noop }, backdrop: { stop: noop }, backdropLoading: null,
    offer: { hide: noop }, paintShell: noop, dressBar: noop, tips: { trigger: noop, hide: noop },
    newSource: () => ({ add: added }),
    toMenu: () => { shell.state = 'menu'; },
  }) as Shell2050;
  saves.register('2050.skirmish', (s) => shell['loadGame'](s));
  return { shell, begin, generate, added, saves, say };
}

describe('the 2050 shell loads a bundled save', () => {
  it('refuses both mismatches without freshly playing the opening', async () => {
    const g = game('legacy-map-hash');
    expect(await g.shell['loadTestSave'](save, ID)).toBe(false);
    expect(g.begin).not.toHaveBeenCalled();
    expect(g.generate.mock.calls.map((args) => args[3])).toEqual([undefined, '1.11.0', '1.10.0', '1.9.0']);
    expect(g.saves.lastRefusalReason).toBe('map-identity');
    expect(g.say).toHaveBeenLastCalledWith('The save could not be loaded. Its map has changed since it was saved, so this version cannot open it. Start a new game on that map, or load another save.', 10000);
  });

  it('keeps recovery for replay divergence and freshly plays the opening on the matched map', async () => {
    const savedHash = 'fc9d74338228f69b45eb988c2a37f5ab127748f39cd8b97152bcee8b08ef9c1e';
    const g = game(savedHash);
    vi.useFakeTimers();
    try {
      expect(await g.shell['loadTestSave'](save, ID)).toBe(true);
      expect(g.begin).toHaveBeenCalledTimes(2);
      expect(g.added.mock.calls.map(([map]) => map.logicHash)).toEqual([savedHash, savedHash]);
      expect(g.generate).toHaveBeenCalledTimes(4);
      expect(g.saves.lastRefusalReason).toBe('other');
      expect(g.say).toHaveBeenLastCalledWith(expect.stringContaining('so its opening was played again here'), 14000);
    } finally { vi.useRealTimers(); }
  });
});
