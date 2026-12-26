// Scenario loading (plan 10.2): text or parsed JSON to a validated `ScenarioV0`. Pure: file access is the CLI's job.

import { validateScenario } from '@threat-command/packs/sim';
import type { ScenarioIssue, ScenarioV0 } from '@threat-command/packs/sim';

export interface LoadResult {
  scenario: ScenarioV0 | null;
  errors: ScenarioIssue[];
}

export function parseScenario(json: string): LoadResult {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (e) {
    return { scenario: null, errors: [{ path: '', message: `invalid JSON: ${(e as Error).message}` }] };
  }
  return loadScenario(value);
}

export function loadScenario(value: unknown): LoadResult {
  const r = validateScenario(value);
  return { scenario: r.ok ? (r.value as ScenarioV0) : null, errors: r.errors };
}
