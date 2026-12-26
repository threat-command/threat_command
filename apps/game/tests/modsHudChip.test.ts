// The in-game mod chip (docs/plans/mod-app.md 3.6, AC3: "the HUD names the mod"): what it says for each state (hudModChip), what the running game plays (modsInGameOf), and the
// view both games' HUDs mount (ModChip): hidden for Vanilla, repainted on the frame after the port changes, a click opens the mod app. Literal values throughout.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs';
import { hudModChip, hudModText, noMods } from '../src/modsStatus';
import type { ModsInGame, ModsStatus } from '../src/modsStatus';
import { modsInGameOf } from '../src/modsRuntime';
import type { ModsRead } from '../src/modsRuntime';
import { installFakeDom } from './theme2050/fakeDom';
import type { FakeElement } from './theme2050/fakeDom';

const base = noMods('2050');
const playing = (label: string | null, changes: number, nextGame = false): ModsInGame => ({ label, changes, nextGame });

describe('what the HUD chip says', () => {
  it('Vanilla says nothing: no chip at all', () => {
    expect(hudModChip(base, playing(null, 0))).toBeNull();
  });

  it('a mod in force names itself and its changes, with the accent lamp', () => {
    const chip = hudModChip({ ...base, mod: 'Cheap tanks', changes: 12 }, playing('Cheap tanks', 12));
    expect(chip).toEqual({
      name: 'Cheap tanks', prefix: true, count: '12 changes', tone: 'mod', tag: null,
      title: 'This game plays the mod "Cheap tanks", 12 changes. Click to open the mod app.',
    });
    expect(hudModText(chip!)).toBe('Mod: Cheap tanks · 12 changes');
    expect(hudModText(hudModChip({ ...base, mod: 'One', changes: 1 }, playing('One', 1))!)).toBe('Mod: One · 1 change');
  });

  it('after Reset all the mod stays named, quiet, with no changes', () => {
    const chip = hudModChip({ ...base, mod: '2050 mod', changes: 0 }, playing('2050 mod', 0));
    expect(chip?.tone).toBe('quiet');
    expect(hudModText(chip!)).toBe('Mod: 2050 mod · no changes');
  });

  it('a saved mod the game has not taken yet is tagged Next game', () => {
    const chip = hudModChip({ ...base, mod: '2050 mod', changes: 6, restartNeeded: true }, playing('2050 mod', 6, true));
    expect(chip?.tag).toEqual({ text: 'Next game', tone: 'warn' });
    expect(hudModText(chip!)).toBe('Mod: 2050 mod · 6 changes · Next game');
    expect(chip?.title).toBe('This game plays the mod "2050 mod", 6 changes. Your latest changes start with the next game. Click to open the mod app.');
  });

  it('a Vanilla game whose saved mod starts next game shows that mod, quiet and tagged', () => {
    const chip = hudModChip({ ...base, mod: 'Cheap Bisons', changes: 2 }, playing(null, 0, true));
    expect(hudModText(chip!)).toBe('Mod: Cheap Bisons · 2 changes · Next game');
    expect(chip?.tone).toBe('quiet');
    expect(chip?.title).toBe('This game plays Vanilla 2050. The saved mod "Cheap Bisons" starts with the next game. Click to open the mod app.');
  });

  it('a saved mod that does not apply: "Mod not applied" in a Vanilla game, "Check mod" beside a mod in force', () => {
    const broken: ModsStatus = { ...base, mod: 'Old', problem: 'unknown-entry u2050.Gone' };
    const vanilla = hudModChip(broken, playing(null, 0));
    expect(vanilla).toMatchObject({ name: 'Mod not applied', prefix: false, tone: 'warn', tag: null });
    expect(vanilla?.title).toBe('The saved mod "Old" does not apply: unknown-entry u2050.Gone. This game plays Vanilla 2050. Click to open the mod app.');
    const inForce = hudModChip(broken, playing('Old', 3, true));
    expect(inForce?.tag).toEqual({ text: 'Check mod', tone: 'err' });
    expect(hudModText(inForce!)).toBe('Mod: Old · 3 changes · Check mod');
  });

  it('?mods=off says so, quietly, whatever is saved', () => {
    const chip = hudModChip({ ...base, off: true, mod: 'Cheap tanks' }, playing(null, 0, true));
    expect(hudModText(chip!)).toBe('Mods off');
    expect(chip?.tone).toBe('quiet');
  });
});

describe('what the running game plays (modsInGameOf)', () => {
  const ov = (label: string, patches: number): OverlayV1 => ({
    schema: 'gen.overlay/1', id: label.toLowerCase().replace(/\s+/g, '-'), label, targets: { pack: 'u2050-rules', schema: '^6' },
    patches: Array.from({ length: patches }, (_, i) => ({ op: 'set', kind: 'objects', entry: `u2050.Unit${i}`, path: 'cost.money', value: 100 + i })),
  }) as unknown as OverlayV1;
  const read = (stack: OverlayV1[]): ModsRead => ({ ok: true, stack, label: stack[stack.length - 1]?.label ?? null, changes: stack.reduce((n, o) => n + o.patches.length, 0), rev: 4 });
  const tracked = { tracksSaved: true };

  it('names the top overlay in force and counts its patches; an empty stack is Vanilla', () => {
    const mod = ov('Cheap tanks', 3);
    expect(modsInGameOf([mod], read([mod]), tracked)).toEqual({ label: 'Cheap tanks', changes: 3, nextGame: false });
    expect(modsInGameOf([], read([]), tracked)).toEqual({ label: null, changes: 0, nextGame: false });
  });

  it('a saved mod that differs from the stack in force waits for the next game', () => {
    expect(modsInGameOf([ov('Cheap tanks', 3)], read([ov('Cheap tanks', 4)]), tracked).nextGame).toBe(true);
    expect(modsInGameOf([], read([ov('Cheap tanks', 1)]), tracked).nextGame).toBe(true);
  });

  it('a scenario or QA scene (not started from the saved mod) says nothing about the next game, and a broken read is the status line\'s to tell', () => {
    expect(modsInGameOf([], read([ov('Cheap tanks', 1)]), { tracksSaved: false }).nextGame).toBe(false);
    expect(modsInGameOf([], { ok: false, label: 'Old', message: 'gone', rev: 2 }, tracked).nextGame).toBe(false);
    expect(modsInGameOf([], null, tracked).nextGame).toBe(false);
  });
});

describe('the chip view (ModChip)', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); });
  afterEach(() => dom.restore());

  /** A port whose state the test sets; `fire()` is the App's notifyMods. */
  const portOf = (status: ModsStatus, game: ModsInGame) => {
    const p = { status, game, opened: 0, listeners: [] as (() => void)[] };
    return {
      p,
      port: { open: () => { p.opened++; }, label: () => '', status: () => p.status, inGame: () => p.game, onChange: (l: () => void) => { p.listeners.push(l); return () => { p.listeners = p.listeners.filter((x) => x !== l); }; } },
      fire: () => { for (const l of p.listeners) l(); },
    };
  };

  it('is hidden for Vanilla and out of a game, and shows the mod in a game', async () => {
    const { ModChip } = await import('../src/ui/modChip');
    const { p, port } = portOf(base, playing(null, 0));
    const chip = new ModChip(port, 'sh-hudmod');
    const el = chip.el as unknown as FakeElement;
    chip.frame(true);
    expect(el.hidden).toBe(true);
    p.status = { ...base, mod: 'Cheap tanks', changes: 2 };
    p.game = playing('Cheap tanks', 2);
    chip.frame(false);
    expect(el.hidden).toBe(true);
    chip.frame(true);
    expect(el.hidden).toBe(false);
    expect(el.className).toBe('mod-chip sh-hudmod');
    expect(el.dataset.tone).toBe('mod');
    expect(el.all('mod-chip__name')[0]!.textContent).toBe('Cheap tanks');
    expect(el.all('mod-chip__n')[0]!.textContent).toBe('2 changes');
    expect(el.all('mod-chip__tag')[0]!.hidden).toBe(true);
    expect(el.attrs.get('aria-label')).toBe('Mod: Cheap tanks · 2 changes. This game plays the mod "Cheap tanks", 2 changes. Click to open the mod app.');
  });

  it('repaints on the frame after the port changes (a saved edit, a Reset all), not before', async () => {
    const { ModChip } = await import('../src/ui/modChip');
    const { p, port, fire } = portOf({ ...base, mod: '2050 mod', changes: 8 }, playing('2050 mod', 8));
    const chip = new ModChip(port);
    const el = chip.el as unknown as FakeElement;
    chip.frame(true);
    expect(el.all('mod-chip__n')[0]!.textContent).toBe('8 changes');
    p.status = { ...base, mod: '2050 mod', changes: 0 };
    p.game = playing('2050 mod', 0);
    chip.frame(true);
    expect(el.all('mod-chip__n')[0]!.textContent).toBe('8 changes');
    fire();
    expect(el.all('mod-chip__n')[0]!.textContent).toBe('8 changes');
    chip.frame(true);
    expect(el.all('mod-chip__n')[0]!.textContent).toBe('no changes');
    expect(el.dataset.tone).toBe('quiet');
  });

  it('a click opens the mod app; dispose stops listening', async () => {
    const { ModChip } = await import('../src/ui/modChip');
    const { p, port } = portOf({ ...base, mod: 'x', changes: 1 }, playing('x', 1));
    const chip = new ModChip(port);
    (chip.el as unknown as FakeElement).fire('click', { detail: 0 });
    expect(p.opened).toBe(1);
    expect(p.listeners).toHaveLength(1);
    chip.dispose();
    expect(p.listeners).toHaveLength(0);
  });
});
