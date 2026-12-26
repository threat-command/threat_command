// A Medium 2050 match plays exactly as it did before the Easiest level (docs/plans/EASIER_DIFFICULTY_2026-11-08.md): the world hash at tick 300 was recorded on main @ 4daaae60
// (before any assist code existed) and must never move.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { bundledRulesFiles, nativeRulesSource } from '../src/games/native2050';
import { nativeSlots } from '../src/games/nativeSlots';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import type { SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const game = contentSetOf(JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>);
const rosterFile = JSON.parse(readFileSync(join(ROOT, 'content/rosters/u2050-skirmish.json'), 'utf8')) as { objects: string[]; upgrades: string[] };
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};

describe('a Medium 2050 match is unchanged', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  it('hashes tick 300 as it did on main before the Easiest level', async () => {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const host = new SimHost({ now: () => 0 }, () => undefined);
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln');
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: {
        faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000,
        slots: slots.map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'normal' as const, faction: s.faction, color: s.color, start: s.start })),
      },
    };
    host.handle({ t: 'init', setup });
    for (let i = 1; i <= 300; i++) host.stepOnce();
    // repinned when the 2050 missiles and shells began to fly as objects (step 3, task S), again for Fray's Scrap (FI-4: the Wreck object, the scrap kits and the retired Bazaar upgrades),
    // and again for the Zero Hour strip (FI-1: the cut kit is gone from the roster and the rules),
    // and again for the Argent Mesh (FI-3: the Relay Pylon joins the roster and the Argent AI's build slots)
    // and again for the Argent Command Hub's Tap Cannon (FI-5c: the Hub has a weapon slot)
    // and again for the Argent and Kiln mode payoffs (FI-5e: the Pylon's arc gun, the Forward Relay, the Furnace smog, the Forge Crawler, the machine armour)
    // and again for the Fray mode payoffs (FI-5f: the wreck tow, the sweep and the cover components, the cover armour sets, the War Rig's scrap cannon)
    // and again for the derived script offsets and pinned base centres of the 2050 plans (FI-6 piece 1: every 2050 AI game is re-rolled once)
    // and again for the open map and Base Stealth (docs/plans/base-shield.md: the computer players buy it at tick ~1500)
    // and again for the FI-7 F0 cards framework (the old powers and sciences are gone, the Foundry waits for the Muster Point, the Vesper for the Assembly Plant, two skill-point ranks)
    // and again for the FI-7 slices after A3 (the new powers and their rules, the Null Directive cards, the AI's card purchases and plan; the content hash moved with them)
    // and again for the mirrored AI bases (2026-11-27: the 2050 AI turns its base to face the enemy and the starting units turn with it; rotateSkirmishBases on) and again when every facing in the base turns with its position
    // and again for the footprint fixes and the faction retune (2026-11-28: centred 2050 footprints; Rattler 700, Pyre 1150, Spindle 300)
    // and again for the lobby-manual rules (2026-12-12: Mine Sweep gone from Mason and Rigger, special powers need their promotion card, the Argent AI waits for the Hardline card)
    // and again for the Argent generals (2026-12-13: the rank ladder and cards, the refill stations, the four general units; the same value on kamino at 123e4a81a and on hoth at the merge)
    // and again for the Kiln pass (2026-12-17: the Pyre's Slag field, the Breaker's thermite charge, the Thresher's flak mode, the Furnace death blast replacing its gas, the Splicer's cost, the Kiln defences' cool burn; the Kiln side of this match plays differently)
    // and again for the merged Kiln generals K0 to K12 (2026-12-18: the Crucible, the Stoker, the Cinder, three generals and their cards, five Kiln ranks, the Firebreak; content changes, the Kiln AI plan gains notBuilt entries)
    // and again for the Kiln cards and ladders K13 (2026-12-18: 25 trait cards, 10 Kiln cards, four ladders, the Unbroken and Total Mobilisation powers; content only)
    // and again for the finished Fray track (generals-fray stabilisation: the new templates moved the template index)
    // and again for the Kiln stat trial (2026-12-23: Kiln units +10% health, -10% cost; Hive $1,260, Thresher $720)
    expect(host.currentWorld!.hash()).toBe(11649650); // income B, C and E: the Argent cap, Overdrive and Grid Lease moved the content hash; FI-6: the five Argent upgrades left the rules and the Argent AI's upgrade orders; moves with the content: the rules are in the world's content hash // merge: re-pinned over main + Kiln + Fray generals (1356900943 on the Kiln track alone, 647188806 on main)
  }, 120_000);
});
