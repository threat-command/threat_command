// A bundled test save from before the ten-aircraft rules is refused by the ordinary content check, not migrated or replayed. The twelve committed saves carry no checkpoint
// (`sim.state` is absent), so the "made by another build" sim-version fallback cannot be the refusal here: the message must be the content mismatch one, unchanged.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSave } from '@threat-command/client/save/format';
import { REPO, host, planOf, restoredOf, simSetupOfSave } from '../../../../scripts/testSaves/lib';

/** The content hash all twelve bundled saves carried before the 2050 airfields gained their capacity key (`content/packs/u2050-rules`). */
const PRE_CHANGE_CONTENT_HASH = 'a3639d51';

describe('a stale bundled save', () => {
  it('is refused by the normal content mismatch, before any replay or migration, and that route is distinct from the sim-version fallback', async () => {
    const save = parseSave(JSON.parse(readFileSync(`${REPO}content/test-saves/argent-1v1-hard-mid.tcsave`, 'utf8')));
    expect(save.sim.state).toBeUndefined(); // the bundled saves carry no checkpoint, so no sim-version fallback exists for them
    const setup = await simSetupOfSave(save);
    const plan = { ...(await planOf(save, false)), contentHash: PRE_CHANGE_CONTENT_HASH };
    const x = host();
    x.h.handle({ t: 'init', setup, restore: plan });

    expect(restoredOf(x.posted)).toBeUndefined();
    const error = x.posted.find((p) => p.t === 'error') as unknown as { message: string } | undefined;
    expect(error).toBeDefined();
    expect(error!.message).toMatch(
      new RegExp(`^This save was made with different game content \\(content hash ${PRE_CHANGE_CONTENT_HASH}; this build has [0-9a-f]{8}\\)\\. The ruleset, the importer or the start overlays changed since\\.$`),
    );
    expect(error!.message).not.toMatch(/made by another build/); // a different route and message
    expect(x.h.isRestoring).toBe(false);
    expect(x.h.currentWorld).toBeNull(); // refused before a world exists: nothing was migrated or half-loaded

    const current = /this build has ([0-9a-f]{8})/.exec(error!.message)![1] as string;
    expect(current).not.toBe(PRE_CHANGE_CONTENT_HASH); // the bundled content really is stale, not a same-hash coincidence
  }, 120_000);
});
