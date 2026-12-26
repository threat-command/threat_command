// The computer's Lumen and Packet shoot down projectiles (card B2, docs/components/aa-point-defense.md). Real matches on a small generated map as `npm run balance` plays them: the AI builds the unit
// from its own build order (tools/content/ai/build-orders) and the shots are the sim's own (`aaPointDefense`, combat/pointDefense.ts), so the AI has nothing to decide: what the test shows is that a
// built Lumen or Packet of the computer shoots down a shell, rocket or missile ("intercepted" counts the point-defence shots).
//   The Lumen: the Argent anti-air wave no longer waits for an enemy aircraft, so the computer builds it against the Fray and the Null Directive, which fly nothing, and it shoots there.
//   The Packet: the Null Directive's anti-air wave still waits for an enemy aircraft (`requiresEnemyAir` in null-directive.json, which the Null Directive track keeps), so the computer builds Packets
//   only against a side that flies; the test plays Kiln and Argent and counts the shots (the Packet shoots shells down only in the stretches with no aircraft within 220).
// A real match is chaotic (a unit may be built and never meet a shell), so each side is given the matches below in order and must show it in one of them; the match is deterministic, so which one
// does not change. The same match twice gives the same hash and the same count.
import { describe, expect, it } from 'vitest';
import { playOne } from '../cli/balance/factionUse';
import type { MatchDef, Row } from '../cli/balance/factionUse';

const NO_AIRCRAFT: MatchDef[] = [
  { opponent: 'NullDirective', seed: 1 }, { opponent: 'Fray', seed: 1 }, { opponent: 'NullDirective', seed: 2 }, { opponent: 'Fray', seed: 2 }, { opponent: 'NullDirective', seed: 3 }, { opponent: 'Fray', seed: 3 },
];

// Hardlight's Lumen is its stay-home Point Defence (argent.json, generals.hardlight), so it shoots only when the enemy shells the base. It proved on Null Directive seed 1 until the
// Null Directive's power fix (2026-12-19: no unit trained past the grid) slowed that army; then none of NO_AIRCRAFT nor Null Directive seeds 4-5 or Fray seed 4 shelled the base within 12 minutes
// (built 1, shots 0 each). Fray seed 5 does (built 1, shots 3), so Hardlight plays it first.
const HARDLIGHT_FIRST: MatchDef[] = [{ opponent: 'Fray', seed: 5 }];

const ARGENT_SIDES: { name: string; general: string }[] = [
  { name: 'Standard', general: '' },
  { name: 'Skyward', general: 'skyward' },
  { name: 'Hardlight', general: 'hardlight' },
  { name: 'Netrunner', general: 'netrunner' },
];

const lumenRow = (general: string): Row => ({ id: 'lumen', why: 'the Argent AI builds Lumens against a side with no aircraft and they shoot down projectiles', minutes: 12, ...(general === '' ? {} : { generals: { Argent: general } }), matches: NO_AIRCRAFT });

describe('the computer\'s Lumen shoots down projectiles when the enemy has no aircraft', () => {
  for (const { name, general } of ARGENT_SIDES) {
    it(`${name}: a Lumen the computer built shoots down a shell, rocket or missile of a side with no aircraft`, async () => {
      const seen: string[] = [];
      let proved: string | null = null;
      for (const def of general === 'hardlight' ? [...HARDLIGHT_FIRST, ...NO_AIRCRAFT] : NO_AIRCRAFT) {
        const m = await playOne('Argent', lumenRow(general), def);
        const side = m.sides.find((s) => s.faction === 'Argent')!;
        const built = side.created['Lumen'] ?? 0;
        const shots = side.intercepted['Lumen'] ?? 0;
        seen.push(`${def.opponent} seed ${def.seed}: built ${built}, shots ${shots}`);
        if (built >= 1 && shots >= 1) { proved = seen[seen.length - 1]!; break; }
      }
      process.stderr.write(`\n[aiAaPointDefense] ${name}: ${seen.join(' | ')}`);
      expect(proved, `Lumens built and projectiles shot down in none of: ${seen.join('; ')}`).not.toBeNull();
    }, 1_800_000);
  }

  it('is deterministic: the same match twice gives the same hash and the same number of interceptions', async () => {
    const a = await playOne('Argent', lumenRow('hardlight'), NO_AIRCRAFT[0]!);
    const b = await playOne('Argent', lumenRow('hardlight'), NO_AIRCRAFT[0]!);
    expect(b.hash).toBe(a.hash);
    expect(b.sides[0]!.intercepted).toEqual(a.sides[0]!.intercepted);
  }, 900_000);
});

const PACKET_MATCHES: MatchDef[] = [{ opponent: 'Kiln', seed: 1 }, { opponent: 'Kiln', seed: 2 }, { opponent: 'Argent', seed: 1 }, { opponent: 'Argent', seed: 2 }];
const packetRow: Row = { id: 'packet', why: 'the Null Directive AI builds Packets against a side that flies and they shoot down projectiles when no aircraft is near', minutes: 12, matches: PACKET_MATCHES };

describe('the computer\'s Packet shoots down projectiles', () => {
  it('a Packet the computer built shoots down a shell, rocket or missile', async () => {
    const seen: string[] = [];
    let proved = false;
    for (const def of PACKET_MATCHES) {
      const m = await playOne('NullDirective', packetRow, def);
      const side = m.sides.find((x) => x.faction === 'NullDirective')!;
      const built = side.created['Packet'] ?? 0;
      const shots = side.intercepted['Packet'] ?? 0;
      seen.push(`${def.opponent} seed ${def.seed}: built ${built}, shots ${shots}`);
      if (built >= 1 && shots >= 1) { proved = true; break; }
    }
    process.stderr.write(`\n[aiAaPointDefense] Null Directive: ${seen.join(' | ')}`);
    expect(proved, `Packets built and projectiles shot down in none of: ${seen.join('; ')}`).toBe(true);
  }, 1_800_000);

  it('is deterministic: the same match twice gives the same hash and the same number of interceptions', async () => {
    const a = await playOne('NullDirective', packetRow, PACKET_MATCHES[0]!);
    const b = await playOne('NullDirective', packetRow, PACKET_MATCHES[0]!);
    expect(b.hash).toBe(a.hash);
    expect(b.sides[0]!.intercepted).toEqual(a.sides[0]!.intercepted);
  }, 900_000);
});
