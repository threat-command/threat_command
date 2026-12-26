// The weapon classes of the engine-generic look (2050 audit #2: every weapon drew the same yellow dash): which look each of the 2050 weapons gets, read from the committed pack, so the table in
// the audit report is a fact. A weapon whose kind contradicts its unit's brief is a content gap (audit #16), not something to guess here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FxListsV0, FxNuggetV0, ObjectFxV0, ParticlesV0 } from '@threat-command/packs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const json = <T>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as T;
const lists = json<FxListsV0>('content/packs/engine-generic/fx/fxlists.json');
const objects = json<ObjectFxV0>('content/packs/engine-generic/fx/objects.json');
const particles = json<ParticlesV0>('content/packs/engine-generic/fx/particles.json');
const kinds = json<{ kinds: string[]; reserved: string[]; weapons: Record<string, string> }>('content/packs/engine-generic/weapon-kinds.json');

type Tracer = Extract<FxNuggetV0, { type: 'tracer' }>;
const list = (id: string): FxListsV0['lists'][number] => lists.lists.find((l) => l.id === id) as FxListsV0['lists'][number];
const fireList = (weapon: string): string => (objects.weapons.find((w) => w.weapon === weapon) as ObjectFxV0['weapons'][number]).fireFx.regular as string;
const tracers = (id: string): Tracer[] => list(id).nuggets.filter((n): n is Tracer => n.type === 'tracer');
const looksOf = (weapon: string): string[] => [...new Set(tracers(fireList(weapon)).map((t) => t.look ?? 'bolt'))];

/** The look class each kind draws with: the table of the audit report. */
const CLASS_OF_KIND: Record<string, string> = {
  rifle: 'bolt', machinegun: 'bolt', sniper: 'bolt', flak: 'bolt', cannon: 'shell', artillery: 'shell', bomb: 'shell', rocket: 'missile', missile: 'missile', laser: 'beam', flame: 'flame', pulse: 'pulse', rail: 'bolt',
};

describe('the weapon -> look table', () => {
  it('every 2050 weapon draws the look of its class: bullets, shells, missiles, beams, flames', () => {
    expect(Object.keys(kinds.weapons).length).toBeGreaterThanOrEqual(21);
    for (const [weapon, kind] of Object.entries(kinds.weapons)) expect(looksOf(weapon)[0], `${weapon} (${kind})`).toEqual(CLASS_OF_KIND[kind]);
    // a railgun draws a slug and the line it leaves; every other kind draws one class
    for (const [weapon, kind] of Object.entries(kinds.weapons)) if (kind !== 'rail' && kind !== 'laser') expect(looksOf(weapon), weapon).toHaveLength(1);
  });

  it('six classes are in use, and a class is not a kind: several kinds share a class but not a fire list', () => {
    const used = new Set(Object.keys(kinds.weapons).map((w) => looksOf(w)[0]));
    expect(used).toEqual(new Set(['bolt', 'shell', 'missile', 'beam', 'flame', 'pulse']));
    // plus the capturable cannon's own fire list (gen.fx.Fire.Siege)
    expect(new Set(Object.keys(kinds.weapons).map(fireList)).size).toBe(kinds.kinds.length + 1);
  });

  it('the pulse look is the arc gun\'s (the Hush lost its pulse in FI-6a-1, the Static its jam in FI-6b-1; the mine sweeps are gone)', () => {
    expect(kinds.reserved).toEqual([]);
    expect(kinds.weapons['u2050.Weapon_ArcGun']).toBe('pulse');
    expect(tracers('gen.fx.Fire.Pulse').map((t) => t.look)).toEqual(['pulse']);
    expect(list('gen.fx.Hit.Pulse').nuggets.some((n) => n.type === 'particles' && n.system === 'gen.ImpactPulse')).toBe(true);
  });
});

describe('each class has what makes it read', () => {
  it('missiles and rockets have a body, a smoke trail and a curving flight; a missile curves more than a rocket', () => {
    const rocket = tracers(fireList('u2050.Weapon_NestRockets'))[0] as Tracer;
    const missile = tracers(fireList('u2050.Weapon_CapacitorMissile'))[0] as Tracer;
    for (const t of [rocket, missile]) { expect(t.look).toBe('missile'); expect(t.trail).toBeTruthy(); expect(t.curve ?? 0).toBeGreaterThan(0); expect(t.width).toBeGreaterThanOrEqual(2); }
    expect(missile.curve as number).toBeGreaterThan(rocket.curve as number);
    for (const w of ['u2050.Weapon_AaMissile', 'u2050.Weapon_PacketRocket', 'u2050.Weapon_ShrikeMissile', 'u2050.Weapon_GunshipRocket']) expect(tracers(fireList(w))[0]?.look, w).toBe('missile');
  });

  it('artillery is a shell on a high arc with a smoke trail, landing in a blast and a rising plume', () => {
    for (const w of ['u2050.Weapon_Artillery', 'u2050.Weapon_HeavyArtillery', 'u2050.Weapon_ObjAccurateShell', 'u2050.Weapon_ObjMisfireShell']) {
      const t = tracers(fireList(w))[0] as Tracer;
      expect(t.look).toBe('shell');
      expect(t.arc as number).toBeGreaterThan(0.2);
      expect(t.trail).toBeTruthy();
      const hit = (objects.weapons.find((x) => x.weapon === w) as ObjectFxV0['weapons'][number]).projectileDetonationFx.regular as string;
      expect(list(hit).nuggets.some((n) => n.type === 'particles' && n.system === 'gen.ShellPlume'), w).toBe(true);
    }
  });

  it('a laser is a beam of two ribbons (a wide coloured one and a narrow white one), with an impact flash and sparks', () => {
    const t = tracers(fireList('u2050.Weapon_SentinelLance'));
    expect(t.map((x) => x.look)).toEqual(['beam', 'beam']);
    expect(Math.max(...t.map((x) => x.width))).toBeGreaterThan(Math.min(...t.map((x) => x.width)) * 2);
    const hit = list('gen.fx.Hit.Laser').nuggets.flatMap((n) => (n.type === 'particles' ? [n.system] : []));
    expect(hit).toEqual(expect.arrayContaining(['gen.ImpactFlashBlue', 'gen.ImpactSparkBlue']));
  });

  it('a flamer is a stream from the nozzle (as well as the burst of flame at the muzzle) that lands as fire', () => {
    const t = tracers(fireList('u2050.Weapon_Flamer'));
    expect(t.map((x) => x.look)).toEqual(['flame']);
    expect(list(fireList('u2050.Weapon_Flamer')).nuggets.some((n) => n.type === 'particles' && n.system === 'gen.FlameJet')).toBe(true);
    expect(list('gen.fx.Hit.Flame').nuggets.some((n) => n.type === 'particles' && n.system === 'gen.ImpactFire')).toBe(true);
  });

  it('bullets are thin and fast; a cannon shell is fat and slower; they do not look alike', () => {
    const bullet = tracers(fireList('u2050.Weapon_ConscriptRifle'))[0] as Tracer;
    const shell = tracers(fireList('u2050.Weapon_CasemateGun'))[0] as Tracer;
    expect(bullet.look).toBe('bolt');
    expect(shell.look).toBe('shell');
    expect(shell.width).toBeGreaterThan(bullet.width * 2);
    expect(shell.speed).toBeLessThan(bullet.speed);
  });

  it('names only systems the pack has', () => {
    const systems = new Set(particles.systems.map((s) => s.id));
    for (const id of [...kinds.kinds, ...kinds.reserved]) {
      const k = id.charAt(0).toUpperCase() + id.slice(1);
      for (const n of [...list(`gen.fx.Fire.${k}`).nuggets, ...list(`gen.fx.Hit.${k}`).nuggets]) {
        if (n.type === 'particles') expect(systems.has(n.system), `${id}: ${n.system}`).toBe(true);
        if (n.type === 'tracer' && n.trail) expect(systems.has(n.trail), `${id}: trail ${n.trail}`).toBe(true);
      }
    }
  });
});
