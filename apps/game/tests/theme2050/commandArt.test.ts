// solar.io's icon picks (docs/design/icon-picker.html, saved 2026-11-14) as the game draws them: the Mesh Hack picker's target symbols carry the picker's orange parts, and the
// pictures the picker shows for the bar are the renders the bar draws (tools/skin-art/ability-renders.json, since 2026-11-15). The five commands (Guard, Guard area, Evacuate,
// Rally point, Sell) were the picker's own SVG drawings for the tile and drawing he chose until 2026-11-23, when he asked for pictures instead ("these buttons need pictures
// instead of icons"); they are renders now, in the picker's Every faction section, and the test that compared the game's SVG with the picker's composer went with the SVG.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { UiStringsV0 } from '@threat-command/packs';
import { bookDocs, ICON_PX, GLYPH_PX } from '../../src/ui/theme2050/book';
import { ICONS } from '../../src/ui/theme2050/icons';
import { HACK_ACCENTS, hackTargetGlyph } from '../../src/ui/hackPicker';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

const repo = fileURLToPath(new URL('../../../..', import.meta.url));
const page = readFileSync(join(repo, 'docs/design/icon-picker.html'), 'utf8');

/** The picker's picture symbols are the renders the bar draws, inlined (render_ability_icons.py picker): the symbol names its icon, `<faction>/<slug>`. */
const RENDER_SPEC = JSON.parse(readFileSync(join(repo, 'tools/skin-art/ability-renders.json'), 'utf8')) as { icons: Record<string, { label: string; ids: string[]; mark?: boolean; also?: { key: string; label: string; ids: string[] }[] }> };
const pictureOf = (sym: string): string | null => new RegExp(`<symbol id="${sym}" viewBox="0 0 100 100" data-icon="([a-z-]+/[a-z0-9-]+)"><image href="data:image/webp;base64,[A-Za-z0-9+/=]{1000,}" width="100" height="100"/></symbol>`).exec(page)?.[1] ?? null;

/** The per-faction notes field a page that has not had them filled in saves. */
const NO_FACTION_NOTES = { argentNote: '', kilnNote: '', frayNote: '', nullDirectiveNote: '', sharedNote: '' };

interface Picker { iconSVG(id: string, tile: string, drawing: string, colours: string): string; CATS: { label: string; accent: [string, 'fill' | 'stroke'][]; cash?: boolean }[] }
/** The picker's content section (its drawings and composer; no page or store code), run as it runs in the page. */
const picker = ((): Picker => {
  const a = page.indexOf('// ---------- the content ----------');
  const b = page.indexOf('// ---------- state ----------');
  expect(a).toBeGreaterThan(0);
  expect(b).toBeGreaterThan(a);
  return new Function(`${page.slice(a, b)}; return { iconSVG, CATS };`)() as Picker;
})();

describe('the five commands, as renders (solar.io, 2026-11-23: "these buttons need pictures instead of icons")', () => {
  const rules = (kind: string): { entries: never[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: never[] };
  const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as UiStringsV0;
  const docs = bookDocs({ commands: rules('commands').entries, objects: rules('objects').entries, upgrades: rules('upgrades').entries }, strings, ICONS);
  const book = new CameoBook(docs);
  // one command each, on every faction's bar, so one picture each in no faction's look
  const ORDERS: Record<string, [string, string]> = {
    'u2050.Cmd_Guard': ['shared/order-guard', 'Guard'], 'u2050.Cmd_GuardArea': ['shared/order-guard-area', 'Guard area'], 'u2050.Cmd_Evacuate': ['shared/order-evacuate', 'Evacuate'],
    'u2050.Cmd_Rally': ['shared/order-rally', 'Rally point'], 'u2050.Cmd_Sell': ['shared/order-sell', 'Sell'],
  };

  it('each draw its shared render at the icons\' size, keeping its name and tooltip', () => {
    for (const [cmd, [art, label]] of Object.entries(ORDERS)) {
      expect(book.command(cmd).image?.atlas, cmd).toBe(`icon:${cmd}`);
      expect(ICONS[cmd], cmd).toBe(art);
      expect(RENDER_SPEC.icons[art]?.ids, cmd).toEqual([cmd]);
      expect(docs.images.images.find((i) => i.name === `icon:${cmd}`)?.rect, cmd).toEqual([0, 0, ICON_PX, ICON_PX]);
      expect(book.command(cmd).label?.text, cmd).toBe(label);
      expect(book.command(cmd).tooltip, cmd).toBeTruthy(); // every button keeps its tooltip
    }
  });

  it('leave the line glyphs to the commands with no picture, at the glyph tiles\' size', () => {
    const glyphs = docs.images.images.filter((i) => /^(glyph|badge):/.test(i.name));
    expect(glyphs.length).toBeGreaterThan(0);
    for (const i of glyphs) expect(i.rect, i.name).toEqual([0, 0, GLYPH_PX, GLYPH_PX]);
    for (const g of ['evacuate', 'guard', 'guardArea', 'rally', 'sell']) expect(glyphs.map((i) => i.name), g).not.toContain(`glyph:${g}`);
  });
});

describe('the Mesh Hack picker\'s target symbols', () => {
  const ID: Record<string, string> = { Power: 'power', Supply: 'supply', Production: 'production', Defences: 'defences', Radar: 'radar', Cash: 'cash' };

  it('are the current symbols with the picker\'s orange parts, and cash all orange', () => {
    for (const c of picker.CATS) {
      const want = c.cash === true ? [{ kind: 'whole' }] : c.accent.map(([d, kind]) => ({ kind, d }));
      expect(HACK_ACCENTS[ID[c.label] as string], c.label).toEqual(want);
    }
  });

  describe('drawn', () => {
    let dom: ReturnType<typeof installFakeDom>;
    beforeEach(() => { dom = installFakeDom(); });
    afterEach(() => { dom.restore(); });

    it('as the grey glyph with an orange layer over it, the accent class the theme colours', () => {
      const radar = hackTargetGlyph('radar', 'hk-cat__glyph') as unknown as FakeElement;
      const layer = radar.children.find((k) => k.attrs.get('class') === 'hk-accent');
      expect(layer?.children.map((p) => [p.attrs.get('d'), p.attrs.get('fill')])).toEqual([['M12 12l6-6', 'none'], ['M12 10.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8z', 'currentColor']]);
      const cash = hackTargetGlyph('cash', 'hk-cat__glyph') as unknown as FakeElement;
      expect(cash.attrs.get('class')).toBe('hk-cat__glyph hk-accent');
      const odd = hackTargetGlyph('somethingNew', 'hk-cat__glyph') as unknown as FakeElement;
      expect(odd.children.some((k) => k.attrs.get('class') === 'hk-accent')).toBe(false);
    });
  });
});

describe('Mesh Uplink and Mesh Firewall', () => {
  it('in the picker are the renders the bar draws, each with the upgrade tag', () => {
    for (const [sym, art, id] of [['ip-s-uplink', 'argent/upgrade-mesh-uplink', 'u2050.Upgrade_MeshUplink'], ['ip-s-firewall-1', 'argent/upgrade-mesh-firewall-1', 'u2050.Upgrade_MeshFirewallI'], ['ip-s-firewall-2', 'argent/upgrade-mesh-firewall-2', 'u2050.Upgrade_MeshFirewallII']] as const) {
      expect(pictureOf(sym), sym).toBe(art);
      expect(ICONS[id], id).toBe(art);
    }
    expect(RENDER_SPEC.icons['argent/upgrade-mesh-uplink']).toMatchObject({ ids: ['u2050.Upgrade_MeshUplink'], mark: true });
    expect(RENDER_SPEC.icons['argent/upgrade-mesh-firewall-1']?.also).toEqual([expect.objectContaining({ key: 'argent/upgrade-mesh-firewall-2', ids: ['u2050.Upgrade_MeshFirewallII'] })]);
  });

  it('add their notes to the saved document as a field of their own: solar.io\'s saved answers load and save back unchanged', () => {
    // the page's content and state sections (no page or store code): its own toDoc and fromDoc
    const a = page.indexOf('// ---------- the content ----------');
    const b = page.indexOf('// ---------- this browser\'s copy ----------');
    const { toDoc, fromDoc } = new Function(`${page.slice(a, b)}; return { toDoc, fromDoc };`)() as { toDoc(st: unknown, meta: unknown): Record<string, unknown>; fromDoc(doc: unknown): { mesh: { uplink: string; firewall: string } } };
    const cmd = (name: string, key: string, tile: string, drawing: string): Record<string, unknown> => ({ name, key, tile, drawing, drawingColours: 'own', summary: tile === 'A' ? 'A Badge tile with the B Field order drawing, in its own colours' : 'B Field order tile with the A Badge drawing, in its own colours', note: '' });
    const saved = {
      schema: 'icon-picker/1', updatedAt: '2026-11-14T12:00:00.000Z', updatedBy: null,
      commands: { evacuate: cmd('Evacuate', 'V', 'A', 'B'), guard: cmd('Guard', 'U', 'B', 'A'), guardArea: cmd('Guard area', 'R', 'B', 'A'), rally: cmd('Rally point', 'Y', 'B', 'A'), sell: cmd('Sell', 'B', 'A', 'B') },
      hackPicker: { look: 'current', orange: true, summary: "Current symbols with B's orange part", note: '' },
      overallNote: 'I generally like the ones that include orange',
    };
    const loaded = fromDoc(saved);
    expect(loaded.mesh).toEqual({ uplink: '', firewall: '' });
    expect(toDoc(loaded, null)).toEqual({ ...saved, meshIcons: { uplinkNote: '', firewallNote: '' }, matchedIcons: { satelliteScanNote: '', meshHackNote: '', captureNote: '' }, factionIcons: NO_FACTION_NOTES });
    const noted = fromDoc({ ...saved, meshIcons: { uplinkNote: 'keep', firewallNote: 'bigger flame' } });
    expect(noted.mesh).toEqual({ uplink: 'keep', firewall: 'bigger flame' });
    expect(toDoc(noted, null)['meshIcons']).toEqual({ uplinkNote: 'keep', firewallNote: 'bigger flame' });
  });
});

describe('Satellite Scan, Mesh Hack and Capture building', () => {
  it('in the picker are the renders the bar draws, with no upgrade tag; each faction has a Capture building of its own (its capturing unit going in)', () => {
    for (const [sym, art] of [['ip-s-mesh-hack', 'argent/power-mesh-hack'], ['ip-s-capture', 'argent/ability-capture']] as const) {
      expect(pictureOf(sym), sym).toBe(art);
      expect(RENDER_SPEC.icons[art]?.mark, art).toBeUndefined();
    }
    expect(RENDER_SPEC.icons['argent/power-mesh-hack']).toMatchObject({ label: 'Mesh Hack', ids: ['u2050.Power_MeshHack'] });
    const captures = ['argent', 'kiln', 'fray', 'null-directive'].map((f) => readFileSync(join(repo, 'docs/skins/2050', f, 'icon', 'ability-capture.webp')));
    for (const f of ['kiln', 'fray', 'null-directive']) expect(pictureOf(`ip-s-${f}-ability-capture`), f).toBe(`${f}/ability-capture`);
    expect(new Set(captures.map((b) => b.toString('base64'))).size).toBe(4);
  });

  it('are the pictures on every bar button that carries them, each with its tooltip', () => {
    const rules = (kind: string): { entries: never[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: never[] };
    const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as UiStringsV0;
    const book = new CameoBook(bookDocs({ commands: rules('commands').entries, objects: rules('objects').entries, upgrades: rules('upgrades').entries }, strings, ICONS));
    const want: Record<string, string> = {
      'u2050.Cmd_PowerMeshHack': 'argent/power-mesh-hack',
      'u2050.Cmd_WardenCapture': 'argent/ability-capture', 'u2050.Cmd_LevyCapture': 'kiln/ability-capture', 'u2050.Cmd_PartisanCapture': 'fray/ability-capture', 'u2050.Cmd_StalkerCapture': 'null-directive/ability-capture',
    };
    for (const [cmd, art] of Object.entries(want)) {
      const atlas = book.command(cmd).image?.atlas ?? '';
      expect(atlas.startsWith('icon:'), cmd).toBe(true);
      expect(ICONS[atlas.slice('icon:'.length)], cmd).toBe(art);
      // the words stay as they were: the name on every one, and the tip where the strings have one (the powers; the capture buttons have only their name)
      expect(book.command(cmd).label?.text, cmd).toBeTruthy();
      const tip = strings.strings.find((s) => s.key === `${cmd.toLowerCase()}.tip`)?.value ?? null;
      expect(book.command(cmd).tooltip, cmd).toBe(tip);
    }
  });

  it('add their notes to the saved document as a field of their own: answers saved before load and save back unchanged', () => {
    const a = page.indexOf('// ---------- the content ----------');
    const b = page.indexOf('// ---------- this browser\'s copy ----------');
    const { toDoc, fromDoc } = new Function(`${page.slice(a, b)}; return { toDoc, fromDoc };`)() as { toDoc(st: unknown, meta: unknown): Record<string, unknown>; fromDoc(doc: unknown): { mesh: unknown; match: unknown; overall: string } };
    // feedback/icons as the previous page saved it: the five picks, the hack picker, the overall note and the Mesh notes, with no matchedIcons field
    const cmd = (name: string, key: string, tile: string, drawing: string): Record<string, unknown> => ({ name, key, tile, drawing, drawingColours: 'own', summary: tile === 'A' ? 'A Badge tile with the B Field order drawing, in its own colours' : 'B Field order tile with the A Badge drawing, in its own colours', note: '' });
    const saved = {
      schema: 'icon-picker/1', updatedAt: '2026-11-14T14:00:00.000Z', updatedBy: 'u1',
      commands: { evacuate: cmd('Evacuate', 'V', 'A', 'B'), guard: cmd('Guard', 'U', 'B', 'A'), guardArea: cmd('Guard area', 'R', 'B', 'A'), rally: cmd('Rally point', 'Y', 'B', 'A'), sell: cmd('Sell', 'B', 'A', 'B') },
      hackPicker: { look: 'current', orange: true, summary: "Current symbols with B's orange part", note: '' },
      overallNote: 'I generally like the ones that include orange',
      meshIcons: { uplinkNote: 'good', firewallNote: 'keep the flame' },
    };
    const loaded = fromDoc(saved);
    expect(loaded.match).toEqual({ satelliteScan: '', meshHack: '', capture: '' });
    expect(loaded.mesh).toEqual({ uplink: 'good', firewall: 'keep the flame' });
    expect(toDoc(loaded, { uid: 'u1' })).toEqual({ ...saved, matchedIcons: { satelliteScanNote: '', meshHackNote: '', captureNote: '' }, factionIcons: NO_FACTION_NOTES });
    const noted = fromDoc({ ...saved, matchedIcons: { satelliteScanNote: 'bigger beam', meshHackNote: 'keep', captureNote: 'flag on the left' } });
    expect(noted.match).toEqual({ satelliteScan: 'bigger beam', meshHack: 'keep', capture: 'flag on the left' });
    expect(toDoc(noted, { uid: 'u1' })['matchedIcons']).toEqual({ satelliteScanNote: 'bigger beam', meshHackNote: 'keep', captureNote: 'flag on the left' });
    expect(toDoc(noted, { uid: 'u1' })['meshIcons']).toEqual(saved.meshIcons);
    // a field of the wrong shape loads as empty rather than breaking the page
    expect(fromDoc({ ...saved, matchedIcons: 'x' }).match).toEqual({ satelliteScan: '', meshHack: '', capture: '' });
  });
});

describe('the rest of the bar, as renders (solar.io, 2026-11-15: "You can do the rest of the icons in this style")', () => {
  const glyphIcons = JSON.parse(readFileSync(join(repo, 'tools/skin-art/glyph-icons.json'), 'utf8')) as { icons: Record<string, { ids: string[] }> };
  // shown in the picker's earlier sections under their own symbol ids (tested above)
  const EARLIER = new Set(['argent/power-mesh-hack', 'argent/power-satellite-scan', 'argent/ability-capture', 'argent/upgrade-mesh-uplink', 'argent/upgrade-mesh-firewall-1', 'argent/upgrade-mesh-firewall-2']);
  type FactionIcons = Record<string, { name: string; items: { sym: string; name: string; about: string }[] }>;
  const factionIcons = JSON.parse(/ {2}const FACTION_ICONS = (\{.*\});\n/.exec(page)?.[1] ?? '{}') as FactionIcons;

  it('leave only the Audit and Veto stand-ins drawn, and every render is in its faction\'s section of the picker as the bar draws it, a firewall\'s II too', () => {
    expect(Object.keys(glyphIcons.icons).sort()).toEqual(['null-directive/stand-in-audit', 'null-directive/stand-in-veto']);
    const section: Record<string, string> = { argent: 'argent', kiln: 'kiln', fray: 'fray', 'null-directive': 'nullDirective', shared: 'shared' };
    let shown = 0;
    for (const [art, e] of Object.entries(RENDER_SPEC.icons)) {
      const buttons = [{ key: art, label: e.label }, ...(e.also ?? []).filter((x) => /\/upgrade-.+-2$/.test(x.key))];
      for (const { key, label } of buttons) {
        if (EARLIER.has(key)) continue;
        const sym = `ip-s-${key.replace('/', '-')}`;
        expect(pictureOf(sym), key).toBe(key);
        const item = factionIcons[section[key.split('/')[0] as string] as string]?.items.find((m) => m.sym === sym);
        expect(item?.name, key).toBe(label);
        expect(item?.about, key).not.toMatch(/reference image/); // what the picture shows, not the prompt's pointer to the concept render
        shown++;
      }
    }
    expect(shown).toBe(91); // B8: the four Tap-clearing upgrades went, and their four renders with them (-4: Trace Sweep and the other three, ability-renders.json). 2026-12-14 (card C3 refits): the Piercer and HE kit renders went (-2); the Plow wears the Plating Kit render (its one picture, under its new name). 2026-12-12: the two Mine Sweep buttons went (-2); superweapons v2 removed Pack Up and Reroute and their renders (-2); the five commands, as renders in the Every faction section (+5, 2026-11-23); FI-6: the five Argent upgrade renders went (-5);  103 before FI-7; FI-7 slice I added one render per new power (+18) and FI-7 F0 removed the 21 renders of the old powers and sciences (-21): 100. Every power in specialPowers.json has a render and no render is left for a removed one
    expect(Object.values(factionIcons).reduce((n, f) => n + f.items.length, 0)).toBe(shown);
  });

  it('are the pictures on the bar buttons, each keeping its name and tooltip', () => {
    const rules = (kind: string): { entries: never[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: never[] };
    const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as UiStringsV0;
    const book = new CameoBook(bookDocs({ commands: rules('commands').entries, objects: rules('objects').entries, upgrades: rules('upgrades').entries }, strings, ICONS));
    const want: Record<string, string> = {
      'u2050.Cmd_PowerWireHack': 'kiln/power-wire-hack', 'u2050.Cmd_ShortcutDeepBore': 'kiln/power-deep-bore',
      'u2050.Cmd_PowerStreetHack': 'fray/power-street-hack', 'u2050.Cmd_PowerHack': 'null-directive/power-hack', 'u2050.Cmd_ShortcutBlackout': 'null-directive/power-blackout',
    };
    for (const [cmd, art] of Object.entries(want)) {
      const atlas = book.command(cmd).image?.atlas ?? '';
      expect(atlas.startsWith('icon:'), cmd).toBe(true);
      expect(ICONS[atlas.slice('icon:'.length)], cmd).toBe(art);
      expect(RENDER_SPEC.icons[art], cmd).toBeDefined();
      expect(book.command(cmd).label?.text, cmd).toBeTruthy();
      const tip = strings.strings.find((s) => s.key === `${cmd.toLowerCase()}.tip`)?.value ?? null;
      expect(book.command(cmd).tooltip, cmd).toBe(tip);
    }
  });

  it('add a note per faction to the saved document as a field of its own: answers saved before load and save back unchanged', () => {
    const a = page.indexOf('// ---------- the content ----------');
    const b = page.indexOf('// ---------- this browser\'s copy ----------');
    const { toDoc, fromDoc } = new Function(`${page.slice(a, b)}; return { toDoc, fromDoc };`)() as { toDoc(st: unknown, meta: unknown): Record<string, unknown>; fromDoc(doc: unknown): { faction: unknown; match: unknown; mesh: unknown } };
    const saved = {
      schema: 'icon-picker/1', updatedAt: '2026-11-14T15:00:00.000Z', updatedBy: 'u1',
      commands: {}, hackPicker: { look: 'current', orange: true, summary: "Current symbols with B's orange part", note: '' },
      overallNote: 'I generally like the ones that include orange',
      meshIcons: { uplinkNote: 'good', firewallNote: '' }, matchedIcons: { satelliteScanNote: 'keep', meshHackNote: '', captureNote: '' },
    };
    const loaded = fromDoc(saved);
    expect(loaded.faction).toEqual({ argent: '', kiln: '', fray: '', nullDirective: '', shared: '' });
    const out = toDoc(loaded, { uid: 'u1' });
    expect(out['factionIcons']).toEqual(NO_FACTION_NOTES);
    for (const k of ['schema', 'overallNote', 'hackPicker', 'meshIcons', 'matchedIcons'] as const) expect(out[k], k).toEqual(saved[k]);
    const notes = { argentNote: 'lance is thin', kilnNote: '', frayNote: 'mask reads well', nullDirectiveNote: 'keep', sharedNote: 'rally beacon is clear' };
    const noted = fromDoc({ ...saved, factionIcons: notes });
    expect(noted.faction).toEqual({ argent: 'lance is thin', kiln: '', fray: 'mask reads well', nullDirective: 'keep', shared: 'rally beacon is clear' });
    expect(toDoc(noted, { uid: 'u1' })['factionIcons']).toEqual(notes);
    expect(toDoc(noted, { uid: 'u1' })['matchedIcons']).toEqual(saved.matchedIcons);
    expect(fromDoc({ ...saved, factionIcons: 'x' }).faction).toEqual({ argent: '', kiln: '', fray: '', nullDirective: '', shared: '' });
  });
});
