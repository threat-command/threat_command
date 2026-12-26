// Owner: WP-A (Particles and FX). The lines of the skin leftovers (`zh-skin/unmapped.json`) that `objects.json`, `fxlists.json` and `damage.json` now carry, as `ui/cameos` did for the cameos:
// a line is never counted in two places. Pure; the input is not modified. What this file takes out, per kind:
//   weapons              FireFX, VeterancyFireFX, ProjectileDetonationFX, VeterancyProjectileDetonationFX, ProjectileExhaust, VeterancyProjectileExhaust
//   objectCreationLists  the keys of `CreateDebris` that debrisOcl.ts reads (the block goes when nothing is left in it)
//   objects              ArmorSet DamageFX; the keys objectFx.ts reads of the FXListDie, TransitionDamageFX, BoneFXUpdate and BoneFXDamage modules; ParticleSysBone of the (Default)ConditionStates
//                        of a Draw; the AnimatedParticleSysBoneClientUpdate module (it has no key)
import type { SkinUnmappedFileV0 } from '@threat-command/packs';

type Leftover = SkinUnmappedFileV0['entries'][number];
type Line = Leftover['entries'][number];
interface Block { block: string; entries: Line[] }

const isBlock = (l: Line): l is Block => typeof l !== 'string';
const keyOf = (l: string): string => (l.trim().split(/\s+/)[0] ?? '').toLowerCase();

const WEAPON_KEYS = new Set(['firefx', 'veterancyfirefx', 'projectiledetonationfx', 'veterancyprojectiledetonationfx', 'projectileexhaust', 'veterancyprojectileexhaust']);
const DEBRIS_KEYS = new Set([
  'modelnames', 'mass', 'fxfinal', 'shadow', 'bouncesound', 'particlesystem', 'count', 'extrabounciness', 'extrafriction', 'offset', 'disposition', 'dispositionintensity', 'spinrate', 'yawrate',
  'rollrate', 'pitchrate', 'minforcemagnitude', 'maxforcemagnitude', 'minforcepitch', 'maxforcepitch', 'minlifetime', 'maxlifetime', 'fadein', 'fadeout', 'fadetime',
]);
const EFFECT_KEY = /^(pristine|damaged|reallydamaged|rubble)(fxlist|ocl|particlesystem)\d+$/;
const MODULE_KEYS: Readonly<Record<string, (key: string) => boolean>> = {
  fxlistdie: (k) => ['deathfx', 'deathtypes', 'veterancylevels', 'exemptstatus', 'requiredstatus', 'orienttoobject', 'startsactive'].includes(k),
  transitiondamagefx: (k) => EFFECT_KEY.test(k) || k === 'damagefxtypes' || k === 'damageparticletypes',
  bonefxupdate: (k) => EFFECT_KEY.test(k) || k === 'damagefxtypes' || k === 'damageparticletypes',
  bonefxdamage: (k) => EFFECT_KEY.test(k) || k === 'damagefxtypes' || k === 'damageparticletypes',
};

export interface FxLeftoverExtraction {
  leftovers: SkinUnmappedFileV0;
  /** Lines taken out (a taken module header counts as one). */
  moved: number;
}

function stripDraw(b: Block, counter: { n: number }): Block {
  const entries: Line[] = [];
  for (const l of b.entries) {
    if (isBlock(l) && /^(defaultconditionstate|conditionstate)\b/i.test(l.block)) {
      const kept = l.entries.filter((x) => { const drop = !isBlock(x) && keyOf(x) === 'particlesysbone'; if (drop) counter.n++; return !drop; });
      if (kept.length > 0) entries.push({ ...l, entries: kept });
    } else entries.push(l);
  }
  return { ...b, entries };
}

export function stripFxLeftovers(unmapped: SkinUnmappedFileV0): FxLeftoverExtraction {
  const counter = { n: 0 };
  const entries: Leftover[] = [];
  for (const entry of unmapped.entries) {
    let kept: Line[] = entry.entries;
    if (entry.kind === 'weapons') {
      kept = entry.entries.filter((l) => { const drop = !isBlock(l) && WEAPON_KEYS.has(keyOf(l)); if (drop) counter.n++; return !drop; });
    } else if (entry.kind === 'objectCreationLists') {
      kept = [];
      for (const l of entry.entries) {
        if (isBlock(l) && l.block.trim().toLowerCase() === 'createdebris') {
          const left = l.entries.filter((x) => { const drop = !isBlock(x) && DEBRIS_KEYS.has(keyOf(x)); if (drop) counter.n++; return !drop; });
          if (left.length > 0) kept.push({ ...l, entries: left });
        } else kept.push(l);
      }
    } else if (entry.kind === 'objects') {
      kept = [];
      for (const l of entry.entries) {
        if (!isBlock(l)) { kept.push(l); continue; }
        const head = l.block.trim().split(/\s+/);
        const h0 = (head[0] ?? '').toLowerCase();
        const h1 = (head[1] ?? '').toLowerCase();
        if (h0 === 'armorset') {
          const left = l.entries.filter((x) => { const drop = !isBlock(x) && keyOf(x) === 'damagefx'; if (drop) counter.n++; return !drop; });
          if (left.length > 0) kept.push({ ...l, entries: left });
        } else if (h0 === 'draw') {
          kept.push(stripDraw(l, counter));
        } else if (h0 === 'behavior' && h1 in MODULE_KEYS) {
          const takes = MODULE_KEYS[h1] as (k: string) => boolean;
          const left = l.entries.filter((x) => { const drop = !isBlock(x) && takes(keyOf(x)); if (drop) counter.n++; return !drop; });
          if (left.length > 0) kept.push({ ...l, entries: left });
          else counter.n++;
        } else if (h0 === 'clientupdate' && h1 === 'animatedparticlesysboneclientupdate' && l.entries.length === 0) {
          counter.n++;
        } else kept.push(l);
      }
    }
    if (kept.length > 0) entries.push(kept === entry.entries ? entry : { ...entry, entries: kept });
  }
  return { leftovers: { ...unmapped, entries }, moved: counter.n };
}
