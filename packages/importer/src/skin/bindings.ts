import type { SkinBindingsV0 } from '@threat-command/packs';

/** Pack path of a unit's visual states, relative to the skin pack: 'visual-states/zh.AmericaTankCrusader.json'. */
export function visualStatesPath(unitId: string): string {
  return `visual-states/${unitId}.json`;
}

/** `zh-skin/bindings.json`: every unit id (the rules pack's id) mapped to its visual-states file. */
export function buildBindings(unitIds: readonly string[]): SkinBindingsV0 {
  const bindings: SkinBindingsV0['bindings'] = {};
  for (const id of [...unitIds].sort()) bindings[id] = { visualStates: visualStatesPath(id) };
  return { schema: 'gen.skin-bindings/0', bindings };
}
