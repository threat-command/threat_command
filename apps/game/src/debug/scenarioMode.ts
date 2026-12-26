// `?scenario=<id>`: run a scenario file in the sim worker at full speed and show its expectations and hash (plan 11.1).
// The same file runs headless with `npm run scenario`; the final state hash must match what that prints.
import type { ScenarioResult } from '@threat-command/sim';

/** Scenario files the build can see: id (file name without extension, under `scenarios/`) to a loader of the raw JSON. */
export function scenarioIndex(modules: Readonly<Record<string, () => Promise<unknown>>>): Map<string, () => Promise<string>> {
  const out = new Map<string, () => Promise<string>>();
  for (const [path, load] of Object.entries(modules)) {
    const m = /scenarios\/(.+)\.json$/.exec(path);
    if (m) out.set(m[1] as string, async () => String(await load()));
  }
  return new Map([...out].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

/** The index key a link's `?scenario=` names: the path under `scenarios/` (`u2050/mesh/longbow-in-mesh`), or the id written inside the file (`u2050.mesh.longbow-in-mesh`); null when neither is there. */
export function scenarioKey(index: ReadonlyMap<string, unknown>, id: string): string | null {
  if (index.has(id)) return id;
  const pathOf = id.replace(/\./g, '/');
  return index.has(pathOf) ? pathOf : null;
}

/**
 * `scenarioKey`, then, when the id inside the file does not follow its path (`u2050.kiln.overdrive` lives at `u2050/overdrive/kiln-overdrive`), the file whose own top-level
 * `id` is `id`: every file is read once to look, which only a link naming a scenario by such an id pays for.
 */
export async function findScenarioKey(index: ReadonlyMap<string, () => Promise<string>>, id: string): Promise<string | null> {
  const direct = scenarioKey(index, id);
  if (direct !== null) return direct;
  for (const [key, load] of index) {
    try { if ((JSON.parse(await load()) as { id?: unknown }).id === id) return key; } catch { /* a file that does not parse names nothing */ }
  }
  return null;
}

export interface ScenarioReport { headline: string; lines: string[]; ok: boolean }

/** Human-readable result: verdict, end tick, hashes and one line per expectation. */
export function describeScenario(r: ScenarioResult): ScenarioReport {
  const lines = [
    `end tick ${r.endTick} (${r.endReason})${r.winner ? `, winner ${r.winner}` : ''}`,
    `content hash ${r.contentHash}`,
    `final state hash ${r.finalHash}`,
    ...(r.hashCheck ? [`recorded hashes: ${r.hashCheck.ok ? 'match' : 'MISMATCH'} - ${r.hashCheck.detail}`] : ['recorded hashes: none in the file']),
    ...r.checks.map((c) => `${c.ok ? "PASS" : "FAIL"} ${c.check}: ${c.detail}`),
    ...(r.unported.length > 0 ? [`unported components: ${r.unported.join(', ')}`] : []),
  ];
  return { headline: `${r.id}: ${r.ok ? 'PASS' : 'FAIL'}`, lines, ok: r.ok };
}
