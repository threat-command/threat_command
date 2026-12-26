// The look inventory (Look milestone phase 0, docs/plans/milestone-look.md section 4): what the install holds that the look pass must carry — particle systems, FX lists, draw modules,
// shadow types, `.wnd` windows and images, music tracks and scripts — as names and counts only (decision L-S8: no file contents), each item with the work package that owns it and whether the
// skin pack carries it today. `threat-command inventory --look ... --check docs/plans/look-inventory.json` fails when a count moves, so an importer change that drops an item cannot pass unnoticed.
//
// The scan reads the stock INI and `.wnd` text directly (block by block, comments stripped), independent of the importer's own parsers: it is the oracle, not a copy of them.
import { parseScb } from '@threat-command/formats';
import type { Vfs } from '@threat-command/formats';
import type { GameData } from '../../contracts';
import { rulesLoadOrder } from '../../rules/source/iniOrder';

export type LookOwnerLetter = 'A' | 'B' | 'C' | 'D';
export interface LookInventoryItem {
  section: string;
  item: string;
  count: number;
  owner: LookOwnerLetter;
  /** Whether the skin pack carries it at the end of phase 0 (`carried`), partly (`partly`) or not (`not carried`). */
  carried: 'carried' | 'partly' | 'not carried';
}
export interface LookInventory {
  schema: 'gen.look-inventory/0';
  generator: string;
  profile: string;
  /** The headline totals the real-data test pins (plan section 4). */
  headline: {
    particleSystems: number; fxLists: number; damageFx: number; drawModuleTypes: number; shadowTypes: number; wndFiles: number; wndWindows: number; wndImages: number; musicTracks: number;
  };
  items: LookInventoryItem[];
}

const dec = new TextDecoder('latin1');
const strip = (l: string): string => l.replace(/;.*$/, '').trim();
async function lines(vfs: Vfs, key: string): Promise<string[]> {
  return vfs.get(key) === undefined ? [] : dec.decode(await vfs.read(key)).split(/\r?\n/).map(strip);
}
interface Block { name: string; lines: string[] }
function blocks(all: string[], head: RegExp): Block[] {
  const out: Block[] = [];
  let cur: Block | null = null;
  for (const l of all) {
    const m: RegExpExecArray | null = cur === null ? head.exec(l) : null;
    if (m) { cur = { name: m[1] as string, lines: [] }; continue; }
    if (cur !== null && /^End$/i.test(l)) { out.push(cur); cur = null; continue; }
    if (cur !== null) cur.lines.push(l);
  }
  return out;
}
const tally = (values: Iterable<string>): Map<string, number> => {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
};
const valueOf = (b: Block, key: string): string | null => {
  const re = new RegExp(`^${key}\\s*=\\s*(\\S+)`, 'i');
  for (const l of b.lines) { const m = re.exec(l); if (m) return m[1] as string; }
  return null;
};
const countKey = (b: Block, key: string): number => b.lines.filter((l) => new RegExp(`^${key}\\s*=`, 'i').test(l)).length;

export async function collectLookInventory(data: Pick<GameData, 'vfs' | 'readLoose'>, meta: { generator: string; profile: string }): Promise<LookInventory> {
  const vfs = data.vfs;
  const items: LookInventoryItem[] = [];
  const add = (section: string, item: string, count: number, owner: LookOwnerLetter, carried: LookInventoryItem['carried'] = 'not carried'): void => void items.push({ section, item, count, owner, carried });

  // ---- particle systems
  const ps = blocks(await lines(vfs, 'data/ini/particlesystem.ini'), /^ParticleSystem\s+(\S+)/);
  add('particles', 'ParticleSystem templates', ps.length, 'A');
  for (const key of ['Type', 'Shader', 'Priority', 'VelocityType', 'VolumeType', 'WindMotion']) {
    for (const [v, n] of [...tally(ps.map((b) => (valueOf(b, key) ?? 'none').toUpperCase()))].sort(([a], [b]) => (a < b ? -1 : 1))) add('particles', `${key} = ${v}`, n, 'A');
  }
  add('particles', 'systems with a SlaveSystem', ps.filter((b) => (valueOf(b, 'SlaveSystem') ?? 'None').toLowerCase() !== 'none').length, 'A');
  add('particles', 'systems with a PerParticleAttachedSystem', ps.filter((b) => (valueOf(b, 'PerParticleAttachedSystem') ?? 'None').toLowerCase() !== 'none').length, 'A');
  add('particles', 'distinct ParticleName textures', new Set(ps.map((b) => (valueOf(b, 'ParticleName') ?? '').toLowerCase()).filter((n) => n.endsWith('.tga'))).size, 'A');

  // ---- FX lists and DamageFX
  const fx = blocks(await lines(vfs, 'data/ini/fxlist.ini'), /^FXList\s+(\S+)/);
  add('fx', 'FXList templates', fx.length, 'A');
  const nuggets = tally(fx.flatMap((b) => b.lines.map((l) => /^(ParticleSystem|Sound|ViewShake|LightPulse|TerrainScorch|Tracer|RayEffect|FXListAtBonePos)$/i.exec(l)?.[1] ?? null).filter((n): n is string => n !== null)));
  for (const [t, n] of [...nuggets].sort(([a], [b]) => (a < b ? -1 : 1))) add('fx', `nugget ${t}`, n, 'A');
  add('fx', 'DamageFX templates', blocks(await lines(vfs, 'data/ini/damagefx.ini'), /^DamageFX\s+(\S+)/).length, 'A');

  // ---- object draw modules, shadows and look keys (every object INI in load order)
  const draws = new Map<string, number>();
  const shadows = new Map<string, number>();
  const keyCounts = new Map<string, number>();
  const lookKeys = [
    'ParticleSysBone', 'TrackMarks', 'WeaponFireFXBone', 'WeaponLaunchBone', 'WeaponMuzzleFlash', 'WeaponRecoilBone', 'ShadowTexture', 'ShadowSizeX', 'InitialRecoilSpeed', 'TreadAnimationRate',
    'TireRotationMultiplier',
  ];
  const moduleTypes = ['TransitionDamageFX', 'FXListDie', 'BoneFXUpdate', 'BoneFXDamage', 'AnimatedParticleSysBoneClientUpdate', 'SwayClientUpdate', 'LaserUpdate'];
  for (const key of rulesLoadOrder(vfs).filter((k) => k.startsWith('data/ini/object/') || k === 'data/ini/default/object.ini')) {
    for (const l of await lines(vfs, key)) {
      const d = /^Draw\s*=\s*(\w+)/.exec(l);
      if (d) draws.set(d[1] as string, (draws.get(d[1] as string) ?? 0) + 1);
      const s = /^Shadow\s*=\s*(\w+)/.exec(l);
      if (s) shadows.set((s[1] as string).toUpperCase(), (shadows.get((s[1] as string).toUpperCase()) ?? 0) + 1);
      for (const k of lookKeys) if (new RegExp(`^${k}\\b`, 'i').test(l)) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
      for (const m of moduleTypes) if (new RegExp(`^(Behavior|Die|ClientUpdate|Body|Damage)\\s*=\\s*${m}\\b`, 'i').test(l)) keyCounts.set(m, (keyCounts.get(m) ?? 0) + 1);
    }
  }
  for (const [t, n] of [...draws].sort(([a], [b]) => (a < b ? -1 : 1))) add('draw modules', t, n, ['W3DLaserDraw', 'W3DProjectileStreamDraw', 'W3DTracerDraw', 'W3DRopeDraw', 'W3DDebrisDraw'].includes(t) ? 'B' : 'B', t === 'W3DModelDraw' || t === 'W3DDefaultDraw' || t === 'W3DTreeDraw' || t === 'W3DDependencyModelDraw' ? 'partly' : 'not carried');
  for (const [t, n] of [...shadows].sort(([a], [b]) => (a < b ? -1 : 1))) add('shadows', `Shadow = ${t}`, n, 'B');
  for (const k of [...lookKeys, ...moduleTypes]) add('object look keys', k, keyCounts.get(k) ?? 0, k.startsWith('Weapon') || k === 'ParticleSysBone' || k.includes('Shadow') || k.includes('Tread') || k.includes('Tire') || k === 'TrackMarks' || k === 'InitialRecoilSpeed' || k === 'SwayClientUpdate' ? 'B' : 'A', k === 'WeaponMuzzleFlash' ? 'partly' : 'not carried');
  const weaponLines = await lines(vfs, 'data/ini/weapon.ini');
  for (const k of ['FireFX', 'VeterancyFireFX', 'ProjectileDetonationFX', 'VeterancyProjectileDetonationFX', 'ProjectileExhaust', 'VeterancyProjectileExhaust', 'FireSound', 'WeaponRecoil', 'LaserName']) {
    add('weapon look keys', k, weaponLines.filter((l) => new RegExp(`^${k}\\s*=`, 'i').test(l)).length, k === 'FireSound' ? 'C' : 'A');
  }
  add('object creation lists', 'CreateDebris nuggets', (await lines(vfs, 'data/ini/objectcreationlist.ini')).filter((l) => /^CreateDebris\b/i.test(l)).length, 'A');

  // ---- detail levels
  const gl = await lines(vfs, 'data/ini/gamelod.ini');
  add('lod', 'StaticGameLOD presets', gl.filter((l) => /^StaticGameLOD\s*=/i.test(l)).length, 'C');
  add('lod', 'DynamicGameLOD levels', gl.filter((l) => /^DynamicGameLOD\s*=/i.test(l)).length, 'C');

  // ---- UI: .wnd windows, images, gadget styles, callbacks, fonts, schemes
  const wnds = vfs.list('window/').filter((f) => f.key.endsWith('.wnd'));
  const images = new Set<string>();
  const styles = new Map<string, number>();
  const callbacks = new Set<string>();
  const fonts = new Set<string>();
  const faces = new Map<string, number>();
  let windows = 0;
  for (const f of wnds) {
    for (const l of await lines(vfs, f.key)) {
      if (/^SCREENRECT\b/.test(l)) windows++;
      for (const m of l.matchAll(/IMAGE:\s*([^\s,]+)/g)) if ((m[1] as string).toLowerCase() !== 'noimage') images.add((m[1] as string).toLowerCase());
      const st = /^STYLE\s*=\s*(.+?);?$/.exec(l);
      if (st) for (const s of (st[1] as string).split('+')) styles.set(s.trim().toUpperCase(), (styles.get(s.trim().toUpperCase()) ?? 0) + 1);
      const cb = /^(?:SYSTEMCALLBACK|INPUTCALLBACK|TOOLTIPCALLBACK|DRAWCALLBACK)\s*=\s*"?([^"\s]+)"?/.exec(l);
      if (cb && !/default/i.test(cb[1] as string)) callbacks.add((cb[1] as string).toLowerCase());
      const fn = /^FONT\s*=\s*NAME:\s*"([^"]+)",?\s*SIZE:\s*(\d+),?\s*BOLD:\s*(\d+)/.exec(l);
      if (fn) { fonts.add(`${fn[1]}|${fn[2]}|${fn[3]}`); faces.set(fn[1] as string, (faces.get(fn[1] as string) ?? 0) + 1); }
    }
  }
  add('ui', '.wnd files', wnds.length, 'C');
  add('ui', '.wnd windows (SCREENRECT)', windows, 'C');
  add('ui', 'distinct images named by .wnd files (NoImage excluded)', images.size, 'C', 'partly');
  for (const [s, n] of [...styles].sort(([a], [b]) => (a < b ? -1 : 1))) add('ui', `gadget style ${s}`, n, 'C');
  add('ui', 'distinct non-default callbacks', callbacks.size, 'C');
  add('ui', 'distinct (face, size, bold) fonts', fonts.size, 'C');
  for (const [face, n] of [...faces].sort(([a], [b]) => (a < b ? -1 : 1))) add('ui', `font face ${face}`, n, 'C');
  add('ui', 'ControlBarScheme schemes', (await lines(vfs, 'data/ini/controlbarscheme.ini')).filter((l) => /^ControlBarScheme\s/i.test(l)).length, 'C');
  add('ui', 'ShellMenuScheme schemes', (await lines(vfs, 'data/ini/shellmenuscheme.ini')).filter((l) => /^ShellMenuScheme\s/i.test(l)).length, 'C');

  // ---- music
  const tracks = (await lines(vfs, 'data/ini/music.ini')).filter((l) => /^MusicTrack\s/.test(l));
  add('music', 'MusicTrack entries', tracks.length, 'C');
  const bytes = await data.readLoose?.('Data/Scripts/SkirmishScripts.scb');
  if (bytes) {
    const scb = await parseScb(bytes);
    const kinds = new Map<string, number>();
    let scripts = 0;
    let groups = 0;
    for (const list of scb.lists) {
      for (const g of list.groups.filter((x) => /music/i.test(x.name))) {
        groups++;
        for (const s of g.scripts) {
          scripts++;
          for (const c of [...s.conditions.flat(), ...s.actions, ...s.actionsFalse]) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1);
        }
      }
    }
    add('music', 'skirmish music script groups', groups, 'C');
    add('music', 'skirmish music scripts', scripts, 'C');
    for (const [k, n] of [...kinds].sort(([a], [b]) => (a < b ? -1 : 1))) add('music', `script kind ${k}`, n, 'C');
  }

  const get = (section: string, item: string): number => items.find((i) => i.section === section && i.item === item)?.count ?? 0;
  return {
    schema: 'gen.look-inventory/0', generator: meta.generator, profile: meta.profile,
    headline: {
      particleSystems: get('particles', 'ParticleSystem templates'), fxLists: get('fx', 'FXList templates'), damageFx: get('fx', 'DamageFX templates'), drawModuleTypes: draws.size,
      shadowTypes: shadows.size, wndFiles: wnds.length, wndWindows: windows, wndImages: images.size, musicTracks: tracks.length,
    },
    items,
  };
}

export function renderLookInventory(inv: LookInventory): { markdown: string; json: string } {
  const json = `${JSON.stringify(inv, null, 2)}\n`;
  const h = inv.headline;
  const md: string[] = [
    '# Look inventory',
    '',
    `Generated by \`${inv.generator}\` (profile ${inv.profile}). Names and counts only; no file contents (decision L-S8). \`threat-command inventory --look ... --check docs/plans/look-inventory.json\` fails when a count moves.`,
    '',
    'Counts of per-object keys are raw lines of the stock INI; the plan\'s figures for modules and shadows are per resolved object (inherited modules included), so they are higher.',
    '',
    '## Headline totals (pinned by the real-data test)',
    '',
    `particle systems ${h.particleSystems} · FX lists ${h.fxLists} · DamageFX ${h.damageFx} · draw module types ${h.drawModuleTypes} · shadow types ${h.shadowTypes} · .wnd files ${h.wndFiles} · .wnd windows ${h.wndWindows} · distinct .wnd images ${h.wndImages} · music tracks ${h.musicTracks}`,
    '',
  ];
  let section = '';
  for (const i of inv.items) {
    if (i.section !== section) {
      section = i.section;
      md.push('', `## ${section}`, '', '| item | count | owner | carried |', '|---|--:|---|---|');
    }
    md.push(`| ${i.item} | ${i.count} | ${i.owner} | ${i.carried} |`);
  }
  md.push('');
  return { markdown: md.join('\n'), json };
}

/** The differences between a committed inventory and a fresh one: one line per item whose count or owner changed, appeared or vanished. Empty when they agree. */
export function diffLookInventory(committed: LookInventory, fresh: LookInventory): string[] {
  const out: string[] = [];
  const key = (i: LookInventoryItem): string => `${i.section}: ${i.item}`;
  const was = new Map(committed.items.map((i) => [key(i), i]));
  const now = new Map(fresh.items.map((i) => [key(i), i]));
  for (const [k, i] of now) {
    const w = was.get(k);
    if (w === undefined) out.push(`new item ${k} = ${i.count}`);
    else if (w.count !== i.count) out.push(`${k}: ${w.count} became ${i.count}`);
    else if (w.owner !== i.owner) out.push(`${k}: owner ${w.owner} became ${i.owner}`);
  }
  for (const [k, w] of was) if (!now.has(k)) out.push(`item gone ${k} (was ${w.count})`);
  for (const [k, v] of Object.entries(fresh.headline) as [keyof LookInventory['headline'], number][]) if (committed.headline[k] !== v) out.push(`headline ${k}: ${committed.headline[k]} became ${v}`);
  return out;
}
