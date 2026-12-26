// Zero Hour's own supply art, read from the converted skin pack (real data; skipped without it, as the other *.real tests): the Chinook's rope and box, a truck's cargo, the numbered boxes of a pile.
// The sim now sets CARRYING and DOCKING (supply/truck.ts, dock/dockCore.ts), so these states are the ones a real Chinook and truck show; the pile's boxes hide by `W3DSupplyDraw`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { conditionBit } from '@threat-command/packs/sim';
import type { VisualStatesV1 } from '@threat-command/packs';
import { chooseState, compilePart } from '../src/render/stateChoice';
import { realPacks } from '../../../tests/realData';

const real = realPacks({ label: 'supply art from the zh-skin pack', need: ['visual-states'], env: ['GEN_ZH_SKIN'], defaultSub: 'zh-skin' });
const DIR = real.dir;
const have = existsSync(join(DIR, 'visual-states'));
if (!have && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`GEN_REAL_REQUIRED=1 but ${DIR} is missing`);

const load = (id: string): VisualStatesV1 => JSON.parse(readFileSync(join(DIR, 'visual-states', `${id}.json`), 'utf8')) as VisualStatesV1;
const words = (...names: string[]): Uint32Array => {
  const w = new Uint32Array(4);
  for (const n of names) w[conditionBit(n) >> 5] = ((w[conditionBit(n) >> 5] ?? 0) | (1 << (conditionBit(n) & 31))) >>> 0;
  return w;
};
const modelOf = (doc: VisualStatesV1, partKey: string, ...conds: string[]): string | null | undefined => {
  const part = doc.parts.find((p) => p.key === partKey)!;
  const i = chooseState(compilePart(part), words(...conds));
  return i < 0 ? undefined : part.states[i]!.model;
};

describe.skipIf(!have)('Zero Hour supply art picks its loaded and docking states from the conditions the sim now sets', () => {
  it('the Chinook: the net and box with CARRYING, the rope with DOCKING, both together, nothing otherwise', () => {
    const d = load('zh.AmericaVehicleChinook');
    expect(modelOf(d, 'ModuleTag_02')).toBeNull();
    expect(modelOf(d, 'ModuleTag_02', 'carrying')).toBe('models/avchinook_a.glb');
    expect(modelOf(d, 'ModuleTag_02', 'docking')).toBe('models/avchinook_a1msh.glb');
    expect(modelOf(d, 'ModuleTag_02', 'docking', 'carrying')).toBe('models/avchinook_a1msh.glb');
  });

  it('a supply truck draws its cargo only with CARRYING', () => {
    const d = load('zh.ChinaVehicleSupplyTruck');
    const part = d.parts[0]!;
    const hiddenWhen = (...c: string[]): string[] => part.states[chooseState(compilePart(part), words(...c))]!.hiddenNodes;
    expect(hiddenWhen()).toContain('NVSSUPPLYTK.CARGO01');
    expect(hiddenWhen('carrying')).not.toContain('NVSSUPPLYTK.CARGO01');
  });

  it('the pile, warehouse and dock number their boxes for W3DSupplyDraw', () => {
    expect(load('zh.SupplyPile').parts.find((p) => p.procedural?.kind === 'supply')?.procedural).toEqual({ kind: 'supply', bonePrefix: 'SUPPLYBONE' });
    for (const id of ['zh.SupplyWarehouse', 'zh.SupplyDock', 'zh.SupplyPileSmall']) {
      expect(load(id).parts.find((p) => p.procedural?.kind === 'supply')?.procedural).toEqual({ kind: 'supply', bonePrefix: 'SUP' });
    }
  });
});
