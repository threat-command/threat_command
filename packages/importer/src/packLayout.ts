// Where the Zero Hour importer puts things. The importer is the one package that knows Zero Hour's names (AGENTS.md hard rule 3): the page reads these constants, never literals.

/** The three packs an install is converted into, by directory name. A game that is not Zero Hour has its own names (the content set says which). */
export interface ZeroHourPackLayout {
  readonly rules: 'zh-rules';
  readonly maps: 'zh-maps';
  readonly skin: 'zh-skin';
}

export const ZERO_HOUR_PACK_LAYOUT: ZeroHourPackLayout = { rules: 'zh-rules', maps: 'zh-maps', skin: 'zh-skin' };

/** The namespace of the ids the importer writes (`zh.AmericaTankCrusader`): the text before the first dot of a ruleset id. */
export const ZERO_HOUR_NAMESPACE = 'zh';
