// Which archive holds which blob (docs/tools/assets-release.md). Pure: the same index gives the same plan.
import type { ContentIndexV0 } from '@threat-command/packs';

/** The payload of one archive (blob bytes, before the tar headers). Two of these is under 2 GiB with room to spare. */
export const ARCHIVE_PAYLOAD_BYTES = Math.floor(1.5 * 1024 ** 3);
/** GitHub's per-asset limit, and the limit this tool keeps every archive under (the hard check is in pack.ts). */
export const ARCHIVE_HARD_LIMIT_BYTES = 2 * 1024 ** 3;
/** The archive that holds the content index (`index.json`, `report.json`). It is applied last, so the index only appears once every blob is in place. */
export const CONTENT_INDEX_ARCHIVE = 'content-index.tar';

export interface PlannedBlob {
  hash: string;
  size: number;
}

export interface ArchivePlan {
  name: string;
  role: 'pack' | 'index';
  pack: string | null;
  blobs: PlannedBlob[];
  payloadBytes: number;
}

/**
 * One archive per pack while it fits the payload limit. A pack over the limit is split by group (a unit's art, its close-ups, its sounds) in
 * name order, each archive holding whole groups. A blob two packs share goes in the first archive that needs it (the index lists it under both).
 * A single group over the limit is an error: the split does not cut inside a group.
 */
export function planArchives(index: ContentIndexV0, maxPayloadBytes: number = ARCHIVE_PAYLOAD_BYTES): ArchivePlan[] {
  const assigned = new Set<string>();
  const plans: ArchivePlan[] = [];
  for (const pack of Object.keys(index.packs).sort()) {
    const groups = new Map<string, Map<string, number>>();
    for (const file of Object.values(index.packs[pack] ?? {})) {
      const key = file.group ?? '';
      let g = groups.get(key);
      if (g === undefined) {
        g = new Map();
        groups.set(key, g);
      }
      g.set(file.hash, file.size);
    }
    const bins: { blobs: PlannedBlob[]; bytes: number }[] = [];
    let cur: { blobs: PlannedBlob[]; bytes: number } | null = null;
    for (const key of [...groups.keys()].sort()) {
      const fresh = [...(groups.get(key) ?? new Map<string, number>())].filter(([hash]) => !assigned.has(hash));
      if (fresh.length === 0) continue;
      const bytes = fresh.reduce((n, [, size]) => n + size, 0);
      if (bytes > maxPayloadBytes) throw new Error(`group ${JSON.stringify(key)} of ${pack} is ${bytes} bytes, over the ${maxPayloadBytes} byte archive payload limit`);
      if (cur === null || cur.bytes + bytes > maxPayloadBytes) {
        cur = { blobs: [], bytes: 0 };
        bins.push(cur);
      }
      for (const [hash, size] of fresh) {
        cur.blobs.push({ hash, size });
        cur.bytes += size;
        assigned.add(hash);
      }
    }
    bins.forEach((bin, i) => {
      plans.push({
        name: bins.length === 1 ? `${pack}.tar` : `${pack}-${i + 1}.tar`,
        role: 'pack',
        pack,
        blobs: bin.blobs,
        payloadBytes: bin.bytes,
      });
    });
  }
  plans.push({ name: CONTENT_INDEX_ARCHIVE, role: 'index', pack: null, blobs: [], payloadBytes: 0 });
  return plans;
}
