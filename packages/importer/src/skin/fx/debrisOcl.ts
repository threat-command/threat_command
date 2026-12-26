// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0: returns a valid, empty document until WP-A fills it (docs/plans/milestone-look.md WP-A, docs/formats/fx.md).
// Filled by WP-A: The `CreateDebris` nuggets of the object creation lists (473 in stock) for `zh-skin/fx/objects.json` `debris`, read with the field tables of
// `GenericObjectCreationNugget::parseDebris` and `getCommonFieldParse` (ObjectCreationList.cpp:825-905). WP-B's debris runtime reads them: it draws the pieces, A only imports them.
// Angles are radians, rates radians per tick, times ticks, as the schema says.
import type { IniBlock } from '@threat-command/formats';
import type { DebrisDispositionV0, FxDebrisNuggetV0, FxDebrisOclV0 } from '@threat-command/packs';
import { DEBRIS_DISPOSITIONS } from '@threat-command/packs';
import { applyBitList } from '../../ini/conditions';
import { loadRulesSource } from '../../rules/source/loadRulesSource';
import { moduleRow } from '../../rules/moduleMap';
import type { RulesSource } from '../../rules/contracts';
import type { SkinBuildContext } from '../docs';
import { ZERO_HOUR_NAMESPACE } from '../../packLayout';
import { FxIssues, bool, coord3, degToRad, isNone, msToTicksCeil, real } from './iniFx';

/** `DebrisDispositionNames` (ObjectCreationList.h) in the order of the schema's `DEBRIS_DISPOSITIONS`. */
const DISPOSITION_INI = ['LIKE_EXISTING', 'ON_GROUND_ALIGNED', 'SEND_IT_FLYING', 'SEND_IT_UP', 'SEND_IT_OUT', 'RANDOM_FORCE', 'FLOATING', 'INHERIT_VELOCITY', 'WHIRLING'];
const PER_TICK = Math.fround(1 / 30);

const KNOWN = new Set([
  'modelnames', 'mass', 'animationset', 'fxfinal', 'oktochangemodelcolor', 'minlodrequired', 'shadow', 'bouncesound', 'putincontainer', 'particlesystem', 'count', 'ignoreprimaryobstacle',
  'orientinforcedirection', 'extrabounciness', 'extrafriction', 'offset', 'disposition', 'dispositionintensity', 'spinrate', 'yawrate', 'rollrate', 'pitchrate', 'minforcemagnitude',
  'maxforcemagnitude', 'minforcepitch', 'maxforcepitch', 'minlifetime', 'maxlifetime', 'spreadformation', 'mindistanceaformation', 'mindistancebformation', 'maxdistanceformation',
  'fadein', 'fadeout', 'fadetime', 'fadesound', 'preservelayer', 'diesonbadland',
]);

function nuggetOf(block: IniBlock, ocl: string, file: string, issues: FxIssues): FxDebrisNuggetV0 {
  const get = (key: string): readonly string[] | undefined => {
    for (let i = block.entries.length - 1; i >= 0; i--) {
      const e = block.entries[i] as IniBlock['entries'][number];
      if (e.kind === 'field' && e.key.toLowerCase() === key) return e.values;
    }
    return undefined;
  };
  const lineOf = (key: string): number => {
    for (let i = block.entries.length - 1; i >= 0; i--) {
      const e = block.entries[i] as IniBlock['entries'][number];
      if (e.kind === 'field' && e.key.toLowerCase() === key) return e.line;
    }
    return block.line;
  };
  const bad = (key: string) => (code: string, message: string): void => issues.error(code, `OCL ${ocl} CreateDebris.${key}: ${message}`, file, lineOf(key));
  for (const e of block.entries) if (e.kind === 'field' && !KNOWN.has(e.key.toLowerCase())) issues.warning('unknown-debris-key', `OCL ${ocl} CreateDebris: unknown key ${e.key}`, file, e.line);
  const num = (key: string, dflt: number): number => {
    const v = get(key);
    if (v === undefined) return dflt;
    const n = real(v[0]);
    if (Number.isNaN(n)) { bad(key)('bad-number', `not a number: "${v[0] ?? ''}"`); return dflt; }
    return n;
  };
  const flag = (key: string): boolean => {
    const v = get(key);
    if (v === undefined) return false;
    const b = bool(v[0]);
    if (b === null) { bad(key)('bad-bool', `not Yes or No: "${v[0] ?? ''}"`); return false; }
    return b;
  };
  const optName = (key: string): string | null => { const v = get(key)?.[0]; return v === undefined || isNone(v) ? null : v; };
  const disp = get('disposition');
  let disposition: DebrisDispositionV0[] = ['onGroundAligned'];
  if (disp !== undefined) {
    const r = applyBitList([], disp, DISPOSITION_INI);
    for (const u of r.unknown) bad('disposition')('bad-disposition', `unknown disposition ${u}`);
    disposition = r.names.filter((n) => DISPOSITION_INI.includes(n)).map((n) => DEBRIS_DISPOSITIONS[DISPOSITION_INI.indexOf(n)] as DebrisDispositionV0);
  }
  const shadow = get('shadow');
  const off = get('offset');
  const rate = (key: string): number => { const n = num(key, -1); return n === -1 ? -1 : Math.fround(degToRad(n) * PER_TICK); };
  return {
    models: (get('modelnames') ?? []).filter((m) => !isNone(m)).map((m) => m.toLowerCase()),
    count: Math.trunc(num('count', 1)), mass: num('mass', 0), disposition, dispositionIntensity: num('dispositionintensity', 0),
    offset: off === undefined ? [0, 0, 0] : coord3(off, bad('offset')),
    minForceMagnitude: num('minforcemagnitude', 0), maxForceMagnitude: num('maxforcemagnitude', 0), minForcePitch: degToRad(num('minforcepitch', 0)), maxForcePitch: degToRad(num('maxforcepitch', 0)),
    spinRate: rate('spinrate'), yawRate: rate('yawrate'), rollRate: rate('rollrate'), pitchRate: rate('pitchrate'),
    minLifetime: msToTicksCeil(num('minlifetime', 0)), maxLifetime: msToTicksCeil(num('maxlifetime', 0)),
    fadeIn: flag('fadein'), fadeOut: flag('fadeout'), fadeTicks: msToTicksCeil(num('fadetime', 0)),
    bounciness: num('extrabounciness', 0), friction: Math.fround(num('extrafriction', 0) * PER_TICK),
    particleSystem: optName('particlesystem'), finalFx: optName('fxfinal'), bounceSound: optName('bouncesound'),
    shadow: shadow === undefined || isNone(shadow[0]) ? null : shadow.join(' '),
  };
}

/** The debris of every object creation list that has any, sorted by lowercase id. */
export function debrisOclsFrom(source: RulesSource, issues: FxIssues): FxDebrisOclV0[] {
  const out: FxDebrisOclV0[] = [];
  for (const e of source.entries) {
    if (e.kind !== 'objectCreationList') continue;
    const nuggets: FxDebrisNuggetV0[] = [];
    for (const b of e.blocks) if (b.node.type.toLowerCase() === 'createdebris') nuggets.push(nuggetOf(b.node, e.name, b.file, issues));
    if (nuggets.length > 0) out.push({ ocl: `${ZERO_HOUR_NAMESPACE}.${e.name}`, nuggets });
  }
  return out.sort((a, b) => (a.ocl.toLowerCase() < b.ocl.toLowerCase() ? -1 : a.ocl.toLowerCase() > b.ocl.toLowerCase() ? 1 : 0));
}

export async function buildDebrisOcls(ctx: SkinBuildContext): Promise<FxDebrisOclV0[]> {
  const issues = new FxIssues();
  const out = debrisOclsFrom(await loadRulesSource(ctx.data.vfs, moduleRow), issues);
  issues.throwIfErrors('ObjectCreationList.ini');
  return out;
}
