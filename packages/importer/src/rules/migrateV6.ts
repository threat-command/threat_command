// `threat-command migrate-rules --to 6` (two-paths TP3, docs/formats/ruleset-v6.md): a gen.rules/5 pack to gen.rules/6. Lossless and complete without the install, because everything v6 adds
// is derivable from the pack itself:
//   - every file's schema literal changes, and a `gameData` entry gains `hooks` (`upgradeRulesFileV5` of `@threat-command/packs`), filled from the ids the pack defines (`deriveHooks`);
//   - the skirmish AI plans name command buttons by their ruleset id: each button argument that is the unprefixed name of a command of the pack becomes `zh.<name>` (the exact
//     match the sim's old lookup used; a name the pack has no command for stays as written, as it did not resolve before either).
// The result equals a fresh `threat-command import` byte for byte.
import type { AiArgV3, RulesFileV5, RulesFileV6, SkirmishAiEntryV3 } from '@threat-command/packs';
import { upgradeRulesFileV5 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { deriveHooks } from './hooks';
import { ACTION_ROWS, ACTION_ROWS_V5 } from './map/skirmishAi/vocabulary';

export const MIGRATE_V6_TARGET = 6 as const;

export interface MigrateV6Result {
  files: Map<string, RulesFileV6>;
  diagnostics: Diagnostic[];
  /** Command-button arguments rewritten to ids across all plans. */
  buttonsResolved: number;
  /** Button arguments left as written because the pack has no such command. */
  buttonsUnresolved: number;
}

/** Action kind to the argument positions that hold a command button (read from the vocabulary rows, so the two cannot drift). */
export const BUTTON_ARG_POSITIONS: ReadonlyMap<string, readonly number[]> = (() => {
  const out = new Map<string, number[]>();
  for (const row of [...ACTION_ROWS, ...ACTION_ROWS_V5]) {
    const at = row.args.flatMap((a, i) => (!('lit' in a) && a[1] === 'button' ? [i] : []));
    if (at.length > 0) out.set(row.kind, at);
  }
  return out;
})();

type Step = { kind?: string; args?: AiArgV3[] };

/** Rewrites the button arguments of every step reachable in `value` (plans nest steps under `then` / `otherwise`); returns how many it resolved and left. */
function resolveButtons(value: unknown, command: (name: string) => string | undefined, count: { resolved: number; unresolved: number }): unknown {
  if (Array.isArray(value)) return value.map((v) => resolveButtons(v, command, count));
  if (value === null || typeof value !== 'object') return value;
  const step = value as Step;
  const positions = typeof step.kind === 'string' ? BUTTON_ARG_POSITIONS.get(step.kind) : undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === 'args' && positions !== undefined && Array.isArray(v)) {
      out[k] = v.map((a, i) => {
        if (!positions.includes(i) || typeof a !== 'string') return a;
        const id = command(a);
        if (id === undefined) { count.unresolved++; return a; }
        count.resolved++;
        return id;
      });
    } else out[k] = resolveButtons(v, command, count);
  }
  return out;
}

export function migrateRulesV5ToV6(rules: ReadonlyMap<string, RulesFileV5>): MigrateV6Result {
  const diagnostics: Diagnostic[] = [];
  const files = new Map<string, RulesFileV6>();
  const idsOf = (kind: string): string[] => (rules.get(kind)?.entries ?? []).map((e) => e.id);
  const hooks = deriveHooks(idsOf('upgrades'), idsOf('objects'));
  const commandIds = new Set(idsOf('commands'));
  const command = (name: string): string | undefined => (commandIds.has(`zh.${name}`) ? `zh.${name}` : undefined);
  const count = { resolved: 0, unresolved: 0 };
  for (const [kind, file] of rules) {
    const up = upgradeRulesFileV5(file);
    if (kind === 'gameData') {
      files.set(kind, { ...up, entries: up.entries.map((e) => ({ ...(e as object), hooks })) } as unknown as RulesFileV6);
    } else if (kind === 'skirmishAi') {
      files.set(kind, { ...up, entries: resolveButtons(up.entries as SkirmishAiEntryV3[], command, count) } as unknown as RulesFileV6);
    } else files.set(kind, up);
  }
  if (count.unresolved > 0) {
    diagnostics.push({ severity: 'info', code: 'migrate-v6-buttons', message: `${count.unresolved} command-button arguments of the AI plans name no command of the pack and stay as written` });
  }
  return { files, diagnostics, buttonsResolved: count.resolved, buttonsUnresolved: count.unresolved };
}
