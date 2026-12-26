// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/lod.json` (gen.lod/0): the Low, Medium and High presets of GameLOD.ini (`StaticGameLOD`), each joined with the `DynamicGameLOD` level of the same name (particle priority and skip
// masks), as `GameLODManager` does when a preset is applied. Track fade delay (milliseconds) becomes logic ticks at 30 per second.
import { ZERO_HOUR_INI_SYNTAX, decodeIniText, field, parseIni } from '@threat-command/formats';
import type { IniBlock, IniDocument } from '@threat-command/formats';
import type { LodPresetIdV0, LodPresetV0, LodV0, ParticlePriorityV0 } from '@threat-command/packs';
import { PARTICLE_PRIORITIES } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';

const IDS: readonly LodPresetIdV0[] = ['low', 'medium', 'high'];
const yes = (s: string | undefined, d: boolean): boolean => (s === undefined ? d : /^(yes|true|1)$/i.test(s));
const num = (s: string | undefined, d: number): number => {
  const v = s === undefined ? Number.NaN : Number.parseFloat(s);
  return Number.isFinite(v) ? v : d;
};

/** `WEAPON_EXPLOSION` to `weaponExplosion`; null for a word that is not a priority. */
export function priorityOf(word: string | undefined, fallback: ParticlePriorityV0): ParticlePriorityV0 {
  if (word === undefined) return fallback;
  const camel = word.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  const hit = PARTICLE_PRIORITIES.find((p) => p.toLowerCase() === camel.toLowerCase());
  return hit ?? fallback;
}

/** The presets of one parsed GameLOD.ini. A preset the file lacks keeps the code defaults (everything on, High's caps). */
export function lodOfIni(doc: IniDocument, gameDataMaxParticleCount: number): LodV0 {
  const find = (type: string, name: string): IniBlock | undefined => doc.blocks.find((b) => b.type.toLowerCase() === type && (b.args[0] ?? '').toLowerCase() === name);
  const presets: LodPresetV0[] = IDS.map((id) => {
    const s = find('staticgamelod', id);
    const d = find('dynamicgamelod', id);
    const v = (b: IniBlock | undefined, k: string): string | undefined => (b === undefined ? undefined : field(b, k)?.values[0]);
    return {
      id,
      maxParticleCount: Math.trunc(num(v(s, 'MaxParticleCount'), 3000)),
      useShadowVolumes: yes(v(s, 'UseShadowVolumes'), true), useShadowDecals: yes(v(s, 'UseShadowDecals'), true), useCloudMap: yes(v(s, 'UseCloudMap'), true),
      useLightMap: yes(v(s, 'UseLightMap'), true), showSoftWaterEdge: yes(v(s, 'ShowSoftWaterEdge'), true),
      maxTankTrackEdges: Math.trunc(num(v(s, 'MaxTankTrackEdges'), 100)), maxTankTrackOpaqueEdges: Math.trunc(num(v(s, 'MaxTankTrackOpaqueEdges'), 25)),
      maxTankTrackFadeTicks: Math.round((num(v(s, 'MaxTankTrackFadeDelay'), 60000) * 30) / 1000),
      useBuildupScaffolds: yes(v(s, 'UseBuildupScaffolds'), true), useTreeSway: yes(v(s, 'UseTreeSway'), true), useEmissiveNightMaterials: yes(v(s, 'UseEmissiveNightMaterials'), true),
      textureReductionFactor: Math.trunc(num(v(s, 'TextureReductionFactor'), 0)),
      sampleCount2d: Math.trunc(num(v(s, 'SampleCount2D'), 6)), sampleCount3d: Math.trunc(num(v(s, 'SampleCount3D'), 24)), streamCount: Math.trunc(num(v(s, 'StreamCount'), 2)),
      minParticlePriority: priorityOf(v(d, 'MinParticlePriority'), 'none'), minParticleSkipPriority: priorityOf(v(d, 'MinParticleSkipPriority'), 'critical'),
      particleSkipMask: Math.trunc(num(v(d, 'ParticleSkipMask'), 0)), debrisSkipMask: Math.trunc(num(v(d, 'DebrisSkipMask'), 0)),
    };
  });
  return { schema: 'gen.lod/0', presets, gameDataMaxParticleCount };
}

export async function buildLod(ctx: SkinBuildContext): Promise<LodV0> {
  const { vfs } = ctx.data;
  const read = async (path: string): Promise<IniDocument | undefined> => {
    const f = vfs.get(path);
    return f === undefined ? undefined : parseIni(decodeIniText(await vfs.read(path)), f.path, ZERO_HOUR_INI_SYNTAX);
  };
  const lod = await read('data/ini/gamelod.ini');
  const gd = await read('data/ini/gamedata.ini');
  const gdBlock = gd?.blocks.find((b) => b.type.toLowerCase() === 'gamedata');
  const max = gdBlock === undefined ? undefined : field(gdBlock, 'MaxParticleCount')?.values[0];
  return lodOfIni(lod ?? { file: 'gamelod.ini', blocks: [], diagnostics: [] }, Math.trunc(num(max, 2500)));
}
