// A compiled map as the page gets it from a map worker (shared by the generate worker of MK-4 and the editor's map worker of MK-10).
import type { CompiledMap } from '@threat-command/mapkit';
import type { GeneratedMapResult } from './protocol';

export function resultOf(c: CompiledMap, ms: { generate: number; compile: number }): GeneratedMapResult {
  return {
    id: c.id, map: c.map, look: c.look, files: c.packFiles(), heights: c.heights, cliffs: c.cliffs,
    logicHash: c.logicHash, lookHash: c.lookHash, sourceHash: c.sourceHash,
    aiPaths: c.ai.paths.map((p) => p.name), aiIssues: c.ai.issues, ms,
  };
}
