// Direct-start links with a map play on the 2050 shell's start (ui/theme2050/directStart.ts), so they get the 2050 theme and HUD.
import { describe, expect, it } from 'vitest';
import { directSetup, isDirectMapStart } from '../src/ui/theme2050/directStart';
import { opensShell } from '../src/ui/theme2050';

const q = (s: string) => new URLSearchParams(s);

describe('direct map starts', () => {
  it('claims a link that names a seed or a core map and nothing else that starts a game', () => {
    expect(isDirectMapStart(q('game=2050&mapseed=7'))).toBe(true);
    expect(isDirectMapStart(q('game=2050&mapcore=s1-first-light'))).toBe(true);
    expect(isDirectMapStart(q('game=2050&mapseed=7&mapsize=S&qa=x'))).toBe(true);
  });

  it('leaves the other direct starts and the main menu alone', () => {
    expect(isDirectMapStart(q('game=2050'))).toBe(false);
    expect(isDirectMapStart(q('game=2050&mapseed=7&rules=fixture'))).toBe(false);
    expect(isDirectMapStart(q('game=2050&mapseed=7&mapsettings={"players":4}'))).toBe(false);
    expect(isDirectMapStart(q('game=2050&mapseed=7&autopilot=1'))).toBe(false);
    expect(isDirectMapStart(q('game=2050&mapseed=7&scenario=x'))).toBe(false);
    // the shell's own check still treats a seed link as a direct start (it does not open the menu)
    expect(opensShell(q('game=2050&mapseed=7'))).toBe(false);
  });

  it('sets up a generated map from the seed: Medium unless a size is given, two starts, you against one AI', async () => {
    const s = await directSetup(q('mapseed=7'), () => Promise.reject(new Error('no core map')));
    expect(s.map.source).toBe('generate');
    if (s.map.source !== 'generate') return;
    expect(s.map.form.seed).toBe(7);
    expect(s.map.form.size).toBe('M');
    expect(s.map.form.biome).toBe('u2050.temperate');
    expect(s.starts).toBe(2);
    expect(s.model.slots.filter((x) => x.mode === 'human')).toHaveLength(1);
    const small = await directSetup(q('mapseed=7&mapsize=S'), () => Promise.reject(new Error('x')));
    expect(small.map.source === 'generate' && small.map.form.size).toBe('S');
  });

  it('sets up a core map with the starts the map has', async () => {
    const s = await directSetup(q('mapcore=s1-first-light'), async (slug) => (slug === 's1-first-light' ? 4 : 0));
    expect(s.map).toEqual({ source: 'core', slug: 's1-first-light' });
    expect(s.starts).toBe(4);
  });

  it('takes the no-rush minutes from the link, on a core map and a generated one', async () => {
    expect((await directSetup(q('mapcore=s1-first-light&norush=5'), async () => 4)).model.noRush).toBe(5);
    expect((await directSetup(q('mapseed=7&norush=10'), async () => 2)).model.noRush).toBe(10);
    for (const none of ['mapseed=7', 'mapseed=7&norush=4']) expect((await directSetup(q(none), async () => 2)).model.noRush, none).toBeUndefined();
  });

  it('refuses a seed that is not one', async () => {
    for (const bad of ['', 'abc', '-1', '1.5', '4294967296']) await expect(directSetup(q(`mapseed=${bad}`), async () => 2)).rejects.toThrow(/is not a seed/);
  });
});
