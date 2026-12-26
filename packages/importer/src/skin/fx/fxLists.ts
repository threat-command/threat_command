// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0: returns a valid, empty document until WP-A fills it (docs/plans/milestone-look.md WP-A, docs/formats/fx.md).
// Filled by WP-A: `zh-skin/fx/fxlists.json` (gen.fx/0): every `FXList` of FXList.ini (431 in stock), each an ordered list of typed nuggets, read with the field tables of
// the nugget classes of FXList.cpp (`SoundFXNugget` ... `FXListAtBonePosFXNugget`, :96-762). An unknown nugget type is an error (FXList.cpp:772 lists the eight there are).
import type { IniBlock, IniDocument } from '@threat-command/formats';
import type { FxListV0, FxListsV0, FxNuggetV0, FxRangeV0, FxScorchV0, FxViewShakeV0 } from '@threat-command/packs';
import { readIni } from '../../ini/iniFiles';
import type { SkinBuildContext } from '../docs';
import { FxIssues, bool, coord3, degToRad, isNone, msToTicks, msToTicksCeil, percentToReal, randomRange, real, rgb } from './iniFx';

const SHAKES: Readonly<Record<string, FxViewShakeV0>> = {
  SUBTLE: 'subtle', NORMAL: 'normal', STRONG: 'strong', SEVERE: 'severe', CINE_EXTREME: 'cineExtreme', CINE_INSANE: 'cineInsane',
};
const SCORCHES: Readonly<Record<string, FxScorchV0>> = {
  SCORCH_1: 'scorch1', SCORCH_2: 'scorch2', SCORCH_3: 'scorch3', SCORCH_4: 'scorch4', SHADOW_SCORCH: 'shadowScorch', RANDOM: 'random',
};

export const FX_NUGGET_BLOCKS = ['Sound', 'RayEffect', 'Tracer', 'LightPulse', 'ViewShake', 'TerrainScorch', 'ParticleSystem', 'FXListAtBonePos'] as const;

/** `INI::parseVelocityReal`: units per second in the file, per logic frame in the engine. */
const velocityReal = (n: number): number => Math.fround(n / 30);

function nuggetOf(block: IniBlock, listId: string, file: string, issues: FxIssues): FxNuggetV0 | null {
  const where = `FXList ${listId}`;
  const type = block.type.toLowerCase();
  const get = (key: string): readonly string[] | undefined => {
    for (let i = block.entries.length - 1; i >= 0; i--) {
      const e = block.entries[i] as IniBlock['entries'][number];
      if (e.kind === 'field' && e.key.toLowerCase() === key) return e.values;
    }
    return undefined;
  };
  const line = (key: string): number => {
    for (let i = block.entries.length - 1; i >= 0; i--) {
      const e = block.entries[i] as IniBlock['entries'][number];
      if (e.kind === 'field' && e.key.toLowerCase() === key) return e.line;
    }
    return block.line;
  };
  const bad = (key: string) => (code: string, message: string): void => issues.error(code, `${where} ${block.type}.${key}: ${message}`, file, line(key));
  const known: Record<string, readonly string[]> = {
    sound: ['name'],
    rayeffect: ['name', 'primaryoffset', 'secondaryoffset'],
    tracer: ['tracername', 'bonename', 'speed', 'decayat', 'length', 'width', 'color', 'probability'],
    lightpulse: ['color', 'radius', 'radiusaspercentofobjectsize', 'increasetime', 'decreasetime'],
    viewshake: ['type'],
    terrainscorch: ['type', 'radius'],
    particlesystem: ['name', 'count', 'offset', 'radius', 'height', 'initialdelay', 'rotatex', 'rotatey', 'rotatez', 'orienttoobject', 'ricochet', 'attachtoobject', 'createatgroundheight', 'usecallersradius'],
    fxlistatbonepos: ['fx', 'bonename', 'orienttobone'],
  };
  const allowed = known[type];
  if (allowed === undefined) { issues.error('unknown-nugget', `${where}: unknown nugget type "${block.type}" (FXList.cpp:772 knows ${FX_NUGGET_BLOCKS.join(', ')})`, file, block.line); return null; }
  for (const e of block.entries) {
    if (e.kind === 'block') issues.warning('fx-nested-block', `${where} ${block.type}: unexpected nested block ${e.type}`, file, e.line);
    else if (!allowed.includes(e.key.toLowerCase())) issues.warning('unknown-nugget-key', `${where} ${block.type}: unknown key ${e.key}`, file, e.line);
  }
  const num = (key: string, dflt: number): number => {
    const v = get(key);
    if (v === undefined) return dflt;
    const n = real(v[0]);
    if (Number.isNaN(n)) { bad(key)('bad-number', `not a number: "${v[0] ?? ''}"`); return dflt; }
    return n;
  };
  const flag = (key: string, dflt: boolean): boolean => {
    const v = get(key);
    if (v === undefined) return dflt;
    const b = bool(v[0]);
    if (b === null) { bad(key)('bad-bool', `not Yes or No: "${v[0] ?? ''}"`); return dflt; }
    return b;
  };
  switch (type) {
    case 'sound': {
      const name = get('name')?.[0];
      if (name === undefined || isNone(name)) { issues.warning('sound-without-name', `${where}: a Sound nugget names no event`, file, block.line); return null; }
      return { type: 'sound', event: name };
    }
    case 'viewshake': {
      const t = (get('type')?.[0] ?? 'NORMAL').toUpperCase();
      const shake = SHAKES[t];
      if (shake === undefined) { bad('type')('bad-shake', `unknown shake type ${t}`); return null; }
      return { type: 'viewShake', shake };
    }
    case 'terrainscorch': {
      const t = (get('type')?.[0] ?? 'RANDOM').toUpperCase();
      // the constructor's default is -1 (random); a missing Type line keeps it
      const scorch = SCORCHES[t];
      if (scorch === undefined) { bad('type')('bad-scorch', `unknown scorch type ${t}`); return null; }
      return { type: 'terrainScorch', scorch, radius: num('radius', 0) };
    }
    case 'lightpulse': {
      const c = get('color');
      const pct = get('radiusaspercentofobjectsize');
      let radiusPct = 0;
      if (pct !== undefined) { radiusPct = percentToReal(pct[0]); if (Number.isNaN(radiusPct)) { bad('radiusaspercentofobjectsize')('bad-percent', `not a percent: "${pct[0] ?? ''}"`); radiusPct = 0; } }
      return {
        type: 'lightPulse', color: c === undefined ? [0, 0, 0] : rgb(c, bad('color')), radius: num('radius', 0), radiusAsPercentOfObjectSize: radiusPct,
        increaseTicks: msToTicksCeil(num('increasetime', 0)), decreaseTicks: msToTicksCeil(num('decreasetime', 0)),
      };
    }
    case 'tracer': {
      const c = get('color');
      const bone = get('bonename')?.[0];
      return {
        type: 'tracer', tracer: get('tracername')?.[0] ?? 'GenericTracer', bone: bone === undefined || isNone(bone) ? null : bone, speed: velocityReal(num('speed', 0)),
        decayAt: num('decayat', 1), length: num('length', 10), width: num('width', 1), color: c === undefined ? [255, 255, 255] : rgb(c, bad('color')), probability: num('probability', 1),
      };
    }
    case 'rayeffect': {
      const name = get('name')?.[0];
      if (name === undefined || isNone(name)) { issues.warning('ray-without-name', `${where}: a RayEffect nugget names no template`, file, block.line); return null; }
      const p = get('primaryoffset');
      const s = get('secondaryoffset');
      return { type: 'rayEffect', name, primaryOffset: p === undefined ? [0, 0, 0] : coord3(p, bad('primaryoffset')), secondaryOffset: s === undefined ? [0, 0, 0] : coord3(s, bad('secondaryoffset')) };
    }
    case 'fxlistatbonepos': {
      const fx = get('fx')?.[0];
      const bone = get('bonename')?.[0];
      if (fx === undefined || isNone(fx) || bone === undefined) { issues.warning('bone-fx-incomplete', `${where}: an FXListAtBonePos nugget needs FX and BoneName`, file, block.line); return null; }
      return { type: 'fxAtBone', fx, bone, orientToBone: flag('orienttobone', true) };
    }
    default: {
      // particles
      const name = get('name')?.[0];
      if (name === undefined || isNone(name)) { issues.warning('particle-nugget-without-name', `${where}: a ParticleSystem nugget names no system`, file, block.line); return null; }
      const off = get('offset');
      const radius = get('radius');
      const height = get('height');
      const delay = get('initialdelay');
      // InitialDelay is a random range in milliseconds; -1 means "keep the system's own initial delay"
      let delayTicks: FxRangeV0 = [-1, -1];
      if (delay !== undefined) {
        const r = randomRange(delay, bad('initialdelay'));
        delayTicks = [r[0] < 0 ? -1 : msToTicks(r[0]), r[1] < 0 ? -1 : msToTicks(r[1])];
      }
      return {
        type: 'particles', system: name, count: Math.trunc(num('count', 1)), offset: off === undefined ? [0, 0, 0] : coord3(off, bad('offset')),
        radius: radius === undefined ? [0, 0] : randomRange(radius, bad('radius')), height: height === undefined ? [0, 0] : randomRange(height, bad('height')), delay: delayTicks,
        rotate: [degToRad(num('rotatex', 0)), degToRad(num('rotatey', 0)), degToRad(num('rotatez', 0))],
        orientToObject: flag('orienttoobject', false), ricochet: flag('ricochet', false), attachToObject: flag('attachtoobject', false),
        createAtGroundHeight: flag('createatgroundheight', false), useCallersRadius: flag('usecallersradius', false),
      };
    }
  }
}

export function parseFxLists(docs: readonly IniDocument[], issues: FxIssues): FxListsV0 {
  const byName = new Map<string, FxListV0>();
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type.toLowerCase() !== 'fxlist') continue;
      const name = block.args[0];
      if (name === undefined) { issues.error('fxlist-without-name', 'FXList has no name', doc.file, block.line); continue; }
      const nuggets: FxNuggetV0[] = [];
      for (const e of block.entries) {
        if (e.kind === 'field') { issues.error('unknown-nugget', `FXList ${name}: "${e.key}" is a field, not a nugget block`, doc.file, e.line); continue; }
        const n = nuggetOf(e, name, doc.file, issues);
        if (n !== null) nuggets.push(n);
      }
      // a redefinition replaces the list (FXListStore::parseFXListDefinition clears it first)
      byName.set(name.toLowerCase(), { id: name, nuggets });
    }
  }
  const lists = [...byName.values()].sort((a, b) => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : a.id.toLowerCase() > b.id.toLowerCase() ? 1 : 0));
  return { schema: 'gen.fx/0', lists };
}

export async function buildFxLists(ctx: SkinBuildContext): Promise<FxListsV0> {
  const issues = new FxIssues();
  const doc = await readIni(ctx.data.vfs, 'data/ini/fxlist.ini');
  if (doc === undefined) return { schema: 'gen.fx/0', lists: [] };
  for (const d of doc.diagnostics) if (d.severity === 'error') issues.error(d.code, d.message, d.file, d.line);
  const out = parseFxLists([doc], issues);
  issues.throwIfErrors('FXList.ini');
  return out;
}
