// WP-4F: the 2050 shell's ways into the game. The setup's maps (a core or saved map made for the fixture palette plays with the 2050 supply docks), the options through the App's
// ports (EA's rules for what applies in a game), teams in the sim's players, and the route: `?game=2050` opens the main menu, a direct-start link plays at once.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { MapPaletteV0 } from '@threat-command/packs';
import type { PlayerSetup } from '@threat-command/sim';
import { defaultForm, settingsOf } from '../../src/editor/ui/generate';
import { BIOME_2050, PALETTE_2050, generatedMapId, repalette, resolveMap } from '../../src/ui/theme2050/maps';
import type { MapServices } from '../../src/ui/theme2050/maps';
import { applyOptions, readOptions } from '../../src/ui/theme2050/optionsPorts';
import type { OptionPorts } from '../../src/ui/theme2050/optionsPorts';
import { withTeams } from '../../src/sim/simHost';
import { opensShell } from '../../src/ui/theme2050/index';

const repo = fileURLToPath(new URL('../../../..', import.meta.url));
const palette = (id: string): MapPaletteV0 => JSON.parse(readFileSync(join(repo, 'content/maps/palettes', `${id}.json`), 'utf8')) as MapPaletteV0;
const firstLight = (): Record<string, Uint8Array> => Object.fromEntries(['map.json', 'height.png', 'paint.png', 'passability.png'].map((f) => [f, new Uint8Array(readFileSync(join(repo, 'content/maps/core/s1-first-light', f)))]));

describe('the setup\'s maps', () => {
  it('move a source made for the fixture palette to the 2050 one: its supply docks become the 2050 ruleset\'s, nothing else changes', () => {
    const doc = JSON.parse(new TextDecoder().decode(firstLight()['map.json'])) as { objects: { template: string }[]; meta: { requires: { palette: string } } };
    expect(doc.meta.requires.palette).toBe('fixture');
    const out = repalette(doc, palette('fixture'), palette('u2050'));
    const moved = out.doc as typeof doc;
    expect(out.changed).toBe(doc.objects.filter((o) => o.template === 'fx.SupplyDock').length);
    expect(out.changed).toBeGreaterThan(0);
    expect(moved.objects.filter((o) => o.template.startsWith('fx.'))).toEqual([]);
    expect(moved.meta.requires.palette).toBe('u2050');
    expect(moved.objects.length).toBe(doc.objects.length);
    expect(repalette(doc, palette('u2050'), palette('u2050')).changed).toBe(0);
  });

  it('compile a core map with the 2050 palette after the move, and generate a new one with the 2050 biome under an id of its settings', async () => {
    const calls: { kind: string; palette: string; mapJson?: string; settings?: unknown; id?: string }[] = [];
    const s: MapServices = {
      generate: async (settings, p, id) => { calls.push({ kind: 'generate', palette: p, settings, id }); return {} as never; },
      compile: async (files, p) => { calls.push({ kind: 'compile', palette: p, mapJson: new TextDecoder().decode(files['map.json']) }); return {} as never; },
      paletteOf: palette, coreSlugs: () => ['s1-first-light'], coreMeta: async () => ({ id: 'x', title: 'First Light', players: 2, sizeClass: 'S' }),
      coreSource: async () => firstLight(), mine: async () => [], mineSource: async () => null,
    };
    await resolveMap(s, { source: 'core', slug: 's1-first-light' }, settingsOf);
    expect(calls[0]?.palette).toBe(PALETTE_2050);
    expect(calls[0]?.mapJson).toContain('u2050.SupplyDock');
    expect(calls[0]?.mapJson).not.toContain('fx.SupplyDock');
    const form = { ...defaultForm(41, 'generic.temperate'), players: 4 };
    await resolveMap(s, { source: 'generate', form }, settingsOf);
    expect(calls[1]).toMatchObject({ kind: 'generate', palette: PALETTE_2050, settings: { seed: 41, players: 4, biome: BIOME_2050 } });
    expect(calls[1]?.id).toBe(generatedMapId(settingsOf({ ...form, biome: BIOME_2050 })));
    expect(generatedMapId(settingsOf({ ...form, biome: BIOME_2050, players: 2 }))).not.toBe(calls[1]?.id);
    await expect(resolveMap(s, { source: 'mine', id: 'gone' }, settingsOf)).rejects.toThrow(/no longer in your library/);
  });
});

describe('the options screen through the App\'s ports', () => {
  const ports = () => {
    const log: string[] = [];
    let res = '';
    let lod = 'high';
    const p: OptionPorts = {
      audio: { setVolume: (k, v) => log.push(`vol ${k} ${v}`), getVolume: (k) => (k === 'music' ? 0.3 : 0.8) },
      look: { setLod: (l) => { lod = l.id; log.push(`lod ${l.id}`); }, getLod: () => ({ id: lod }) as never },
      camera: { getWasd: () => false, setWasd: (on) => log.push(`wasd ${on}`) },
      options: { get: () => ({ scroll: 70, gamma: 50, retaliation: true, doubleClickGuard: false, res }), apply: (v) => log.push(`apply ${v.scroll} ${v.gamma} ${v.retaliation} ${v.doubleClickGuard}`), setResolution: (r) => { res = r; log.push(`res ${r}`); } },
    };
    return { p, log };
  };

  it('reads what is in force: volumes as percent, detail, the kept options', () => {
    expect(readOptions(ports().p)).toMatchObject({ music: 30, sound: 80, voice: 80, wasd: false, detail: 'high', scroll: 70, res: '' });
  });

  it('applies everything on Accept out of a game, detail and resolution included', () => {
    const { p, log } = ports();
    const r = applyOptions(p, { ...readOptions(p), music: 55, detail: 'low', res: '2560x1080', wasd: true }, false);
    expect(log).toEqual(['vol music 0.55', 'vol sound 0.8', 'vol voice 0.8', 'wasd true', 'apply 70 50 true false', 'lod low', 'res 2560x1080']);
    expect(r.previousRes).toBe('');
  });

  it('leaves detail and resolution alone in a game, as EA does', () => {
    const { p, log } = ports();
    applyOptions(p, { ...readOptions(p), detail: 'low', res: '3840x2160' }, true);
    expect(log.some((l) => l.startsWith('lod') || l.startsWith('res'))).toBe(false);
  });
});

describe('teams in the sim\'s players', () => {
  const players = (): PlayerSetup[] => [1, 2, 3, 4].map((i) => ({ index: i, faction: 'f', color: i, relations: [1, 2, 3, 4].filter((o) => o !== i).map((o) => ({ with: o, relation: 'enemies' as const })) }));
  const rel = (ps: PlayerSetup[], a: number, b: number): string | undefined => ps.find((p) => p.index === a)?.relations?.find((r) => r.with === b)?.relation;

  it('makes players of one team allies and everyone else enemies', () => {
    const out = withTeams(players(), [{ team: 1 }, { team: 2 }, { team: 1 }, {}]);
    expect([rel(out, 1, 3), rel(out, 3, 1), rel(out, 1, 2), rel(out, 2, 4), rel(out, 4, 1)]).toEqual(['allies', 'allies', 'enemies', 'enemies', 'enemies']);
  });

  it('changes nothing for a game with no team (its players hash as before)', () => {
    const before = players();
    expect(withTeams(before, [{}, { team: 0 }, {}, {}])).toEqual(before);
  });
});

describe('the 2050 route', () => {
  it('opens the main menu for ?game=2050, and starts at once for a direct-start link', () => {
    expect(opensShell(new URLSearchParams('game=2050&qa=x'))).toBe(true);
    for (const q of ['mapseed=3', 'mapcore=s1-first-light', 'rules=fixture', 'autopilot=hard', 'mapsettings={}']) expect(opensShell(new URLSearchParams(`game=2050&${q}`)), q).toBe(false);
  });

  it('start2050 hands a real App (one with a UI host) to the shell, and keeps the old path for a direct link', async () => {
    vi.resetModules();
    const shell = vi.fn(async () => ({}));
    vi.doMock('../../src/ui/theme2050/index', async (orig) => ({ ...(await orig<object>()), startShell2050: shell }));
    const { start2050, sabreSkins } = await import('../../src/games/placeholder2050');
    const calls: string[] = [];
    const host = { uiHost: {}, altSkins: null as unknown, beginFixtureSkirmish: async () => { calls.push('fixture'); } };
    await start2050(host as never, new URLSearchParams('game=2050'), sabreSkins({}));
    expect(shell).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
    await start2050(host as never, new URLSearchParams('game=2050&rules=fixture'), sabreSkins({}));
    expect(shell).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['fixture']);
    vi.doUnmock('../../src/ui/theme2050/index');
  });
});
