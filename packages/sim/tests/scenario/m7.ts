// Helpers for the Milestone 7 scenario tests: the committed m7 scenario files, the kits that run them (the synthetic rulesets in-process, the stock pack when the
// converted packs are there) and a way to run a scenario with its overlays or `overlay.apply` commands taken out.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OverlayV1, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, realParts, rulesetFromFiles, runScenario } from '../../src';
import type { EnginePartsProvider, RulesetInput, ScenarioResult } from '../../src';
import { baseParts, baseRuleset } from '../fixtures/baseEngine';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';
import { realPacks } from '../../../../tests/realData';

export const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const real = realPacks({ label: 'M7 scenarios on the stock ruleset', need: ['zh-rules/rules/objects.json'] });
export const PACKS = real.dir;
export const havePacks = real.have;

export function load(dir: 'synthetic' | 'zh', name: string): ScenarioV2 {
  const parsed = parseScenario(readFileSync(join(repo, 'packages/sim/scenarios', dir, `${name}.json`), 'utf8'));
  if (parsed.scenario === null) throw new Error(`${name}: ${JSON.stringify(parsed.errors)}`);
  return parsed.scenario as ScenarioV2;
}

export interface Kit { ruleset: RulesetInput; parts: EnginePartsProvider }

const zhFiles = (): Record<string, { entries: unknown[] }> => {
  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi']) {
    const f = join(PACKS, 'zh-rules/rules', `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
  }
  return files;
};

let zh: Kit | null = null;
export function kitFor(pack: string): Kit {
  if (pack === 'fixture:mini') return { ruleset: miniRuleset(), parts: miniParts };
  if (pack === 'fixture:base') return { ruleset: baseRuleset(), parts: baseParts };
  if (pack === 'zh-rules') return (zh ??= { ruleset: rulesetFromFiles(zhFiles()), parts: realParts });
  throw new Error(`no kit for ${pack}`);
}

/** Runs a scenario the way the CLI does: `content` compiled from the kit's ruleset, the overlay files read from the repo. */
export function run(sc: ScenarioV2, extra: { hashEvery?: number } = {}): ScenarioResult {
  const kit = kitFor(sc.ruleset.pack);
  const overlayFiles: Record<string, OverlayV1> = {};
  for (const entry of [...(sc.overlays ?? []), ...sc.commands.flatMap((c) => c.stack ?? [])]) {
    if (typeof entry === 'string') overlayFiles[entry] = JSON.parse(readFileSync(join(repo, entry), 'utf8')) as OverlayV1;
  }
  return runScenario(sc, { content: compileContent(kit.ruleset), ruleset: kit.ruleset, parts: kit.parts, overlayFiles, ...extra });
}

/** The scenario with its start overlays and its `overlay.apply` commands removed. */
export function withoutOverlays(sc: ScenarioV2): ScenarioV2 {
  const { overlays: _overlays, ...rest } = sc;
  void _overlays;
  return { ...rest, commands: sc.commands.filter((c) => c.type !== 'overlay.apply') } as ScenarioV2;
}
