// Argument helpers for the compiled skirmish-AI vocabulary (docs/components/skirmish-ai.md). A condition or action has a kind and a list of `AiArg`s: numbers, strings,
// booleans and the tagged tokens `{cmp}`, `{area}`, `{player}`, `{team}`. The importer keeps EA's parameter order; these helpers find an argument by its shape, so a
// kind reads the same whichever side of a comparison the importer put the number on. Pure.

import type { AiArg, AreaToken, PlayerToken, TeamToken } from '../contracts';

export type Cmp = 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne';

export function compare(a: number, cmp: Cmp, b: number): boolean {
  switch (cmp) {
    case 'lt': return a < b;
    case 'le': return a <= b;
    case 'eq': return a === b;
    case 'ge': return a >= b;
    case 'gt': return a > b;
    case 'ne': return a !== b;
  }
}

export const isCmp = (a: AiArg | undefined): a is { readonly cmp: Cmp } => typeof a === 'object' && a !== null && 'cmp' in a;
export const isArea = (a: AiArg | undefined): a is { readonly area: AreaToken } => typeof a === 'object' && a !== null && 'area' in a;
export const isPlayerArg = (a: AiArg | undefined): a is { readonly player: PlayerToken } => typeof a === 'object' && a !== null && 'player' in a;
export const isTeamArg = (a: AiArg | undefined): a is { readonly team: TeamToken } => typeof a === 'object' && a !== null && 'team' in a;

/** The `index`-th plain number argument (booleans and tokens are skipped). */
export function nthNumber(args: readonly AiArg[], index: number): number | undefined {
  let n = 0;
  for (const a of args) {
    if (typeof a === 'number') {
      if (n === index) return a;
      n++;
    }
  }
  return undefined;
}

/** The `index`-th plain string argument. */
export function nthString(args: readonly AiArg[], index: number): string | undefined {
  let n = 0;
  for (const a of args) {
    if (typeof a === 'string') {
      if (n === index) return a;
      n++;
    }
  }
  return undefined;
}

export function firstCmp(args: readonly AiArg[]): Cmp | undefined {
  for (const a of args) if (isCmp(a)) return a.cmp;
  return undefined;
}

export function firstBool(args: readonly AiArg[]): boolean | undefined {
  for (const a of args) if (typeof a === 'boolean') return a;
  return undefined;
}

/** The `index`-th boolean argument. */
export function nthBool(args: readonly AiArg[], index: number): boolean | undefined {
  let n = 0;
  for (const a of args) {
    if (typeof a === 'boolean') {
      if (n === index) return a;
      n++;
    }
  }
  return undefined;
}

export function firstTeam(args: readonly AiArg[]): TeamToken | undefined {
  for (const a of args) if (isTeamArg(a)) return a.team;
  return undefined;
}

export function nthTeam(args: readonly AiArg[], index: number): TeamToken | undefined {
  let n = 0;
  for (const a of args) {
    if (isTeamArg(a)) {
      if (n === index) return a.team;
      n++;
    }
  }
  return undefined;
}

export function firstArea(args: readonly AiArg[]): AreaToken | undefined {
  for (const a of args) if (isArea(a)) return a.area;
  return undefined;
}

export function firstPlayer(args: readonly AiArg[]): PlayerToken | undefined {
  for (const a of args) if (isPlayerArg(a)) return a.player;
  return undefined;
}

/**
 * `<number> <comparison> <number>` style arguments in either order. EA writes a count comparison as (type, comparison, count) and the credits comparison as
 * (credits, comparison, player): the number before the comparison is the left operand there. `leftFirst` says which reading a kind uses when the number comes first.
 * Returns `{cmp, n, numberFirst}`.
 */
export function cmpAndNumber(args: readonly AiArg[]): { cmp: Cmp; n: number; numberFirst: boolean } | undefined {
  let cmpIndex = -1;
  for (let i = 0; i < args.length; i++) if (isCmp(args[i])) { cmpIndex = i; break; }
  if (cmpIndex < 0) return undefined;
  const cmp = (args[cmpIndex] as { cmp: Cmp }).cmp;
  for (let i = cmpIndex + 1; i < args.length; i++) {
    const a = args[i];
    if (typeof a === 'number') return { cmp, n: a, numberFirst: false };
  }
  for (let i = cmpIndex - 1; i >= 0; i--) {
    const a = args[i];
    if (typeof a === 'number') return { cmp, n: a, numberFirst: true };
  }
  return undefined;
}

export function describeArgs(args: readonly AiArg[]): string {
  return args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(',');
}
