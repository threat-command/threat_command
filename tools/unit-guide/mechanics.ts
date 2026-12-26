// Each faction's own rules, in plain words, with the numbers read from the shipped rules: Argent's Mesh, Kiln's Heat, Fray's Scrap, the Null Directive's
// power upkeep, and the two systems every faction shares (hacking with the Tap, and the lobby modes). The sentences are this tool's; every number in
// them comes from the ruleset, so a retune shows here at the next build. Sources for the wording: docs/plans/2050-faction-identity.md sections 4 to 6
// and the components' docs (docs/components/{mesh,heat,scrap,power-upkeep,tap}.md).
import type { Component, FactionKey, GuideData, RObject } from './data';
import { FACTION_IDS, expectedEntryIds } from './data';

export interface Mechanic { title: string; text: string; facts: { label: string; value: string }[] }

const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pct = (fraction: number): string => `${Math.round(fraction * 100)}%`;
const list = (xs: readonly string[], word = 'and'): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`);
/** The value most of the objects carry (ties to the smaller), so one odd unit does not set the faction's number. */
function modeOf(values: readonly number[]): number | null {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}

/** The most common config of a component type across some objects (the archetype's), so one odd unit does not set the faction's numbers. */
function typical(objects: readonly RObject[], type: string): Component | null {
  const all = objects.flatMap((o) => o.components.filter((c) => c.type === type));
  const counts = new Map<string, { c: Component; k: number }>();
  for (const c of all) {
    const key = JSON.stringify(c.config);
    const hit = counts.get(key);
    if (hit) hit.k++; else counts.set(key, { c, k: 1 });
  }
  return [...counts.values()].sort((a, b) => b.k - a.k)[0]?.c ?? null;
}

export function factionMechanics(k: FactionKey, d: GuideData, name: (id: string) => string, upgradeName: (id: string) => string): Mechanic[] {
  const ids = new Set(expectedEntryIds(d.objects, d.factions));
  const mine = d.objects.filter((o) => o.faction === FACTION_IDS[k]);
  const entries = mine.filter((o) => ids.has(o.id));
  const bonus = (condition: string, field: string): number | null => d.gameData.weaponBonuses.find((b) => b.condition === condition && b.field === field)?.percent ?? null;
  const out: Mechanic[] = [];

  if (k === 'argent') {
    const nodes = mine.filter((o) => o.components.some((c) => c.type === 'aura' && c.config['condition'] === 'mesh'));
    const aura = typical(nodes, 'aura');
    const range = bonus('mesh', 'range');
    const shrike = mine.flatMap((o) => o.components.filter((c) => c.type === 'meshReload'))[0];
    const named = nodes.filter((o) => ids.has(o.id)).map((o) => name(o.id));
    const stake = nodes.find((o) => !ids.has(o.id) && o.components.some((c) => c.type === 'aura' && c.config['anchor'] === undefined));
    out.push({
      title: 'Mesh',
      text: `Argent's network. Inside a node's reach its units get ${range === null ? 'more' : `+${range - 100}%`} weapon range, the Conductor's drones attack, and Shrikes reload in the air. `
        + `Nodes: the ${list(named)}${stake ? ", and the Dart's Sensor Stake for a short time" : ''}. A Kite or Relay Pylon only joins the Mesh near a Command Hub; the Forward Relay carries the Mesh with it. `
        + 'Kill the pylons and Kites and Argent fights at base range.',
      facts: [
        ...(aura && n(aura.config['radius']) !== null ? [{ label: 'Node radius', value: String(aura.config['radius']) }] : []),
        ...(aura && n(aura.config['reach']) !== null ? [{ label: 'Joins within', value: `${aura.config['reach']} of a Hub` }] : []),
        ...(shrike && n(shrike.config['intervalSeconds']) !== null ? [{ label: 'Shrike reload', value: `every ${shrike.config['intervalSeconds']} s in the Mesh` }] : []),
      ],
    });
  }

  if (k === 'kiln') {
    const hot = entries.filter((o) => o.components.some((c) => c.type === 'heat'));
    const h = typical(hot, 'heat');
    const tiers = ((h?.config['tiers'] as number[] | undefined) ?? []);
    const steps = [1, 2, 3].map((i) => bonus(`heat${i}`, 'damage')).filter((x): x is number => x !== null);
    const tierText = tiers.length === steps.length && steps.length > 0 ? steps.map((s, i) => `+${s - 100}% at ${pct(tiers[i]!)}`).join(', ') : 'more as it heats';
    const burn = n(h?.config['burnPerSecond']);
    const splash = n(h?.config['splashRadius']);
    const share = n(h?.config['splashShare']);
    const coolant = n(h?.config['coolantFactor']);
    const sinks = n(h?.config['heatSinkCap']);
    out.push({
      title: 'Heat',
      text: `Every Kiln weapon adds heat with each shot and cools when it stops firing. Hotter fire hits harder (${tierText} of the cap). `
        + `At the cap the unit stops to cool, burns itself${burn !== null ? ` for ${burn} a second` : ''}, and Kiln units within ${splash ?? 'a short distance'} take ${share !== null ? pct(share) : 'part'} of it, more in a crowd. `
        + `${upgradeName('u2050.Upgrade_Coolant')} ${coolant !== null ? `cuts that burn to ${pct(coolant)}` : 'cuts the burn'}; ${upgradeName('u2050.Upgrade_HeatSinks')} adds ${sinks !== null ? pct(sinks) : 'more'} to the cap. `
        + 'Spread a Kiln crowd out, or make it fire long, and it hurts itself.',
      facts: (() => {
        const caps = hot.map((o) => n(o.components.find((c) => c.type === 'heat')?.config['cap'])).filter((x): x is number => x !== null);
        const usual = modeOf(caps);
        const odd = hot.filter((o) => n(o.components.find((c) => c.type === 'heat')?.config['cap']) !== usual).map((o) => `${name(o.id)} ${n(o.components.find((c) => c.type === 'heat')?.config['cap'])}`);
        return [{ label: 'Units with Heat', value: String(hot.length) }, ...(usual !== null ? [{ label: 'Cap', value: `${usual}${odd.length > 0 ? ` (${odd.join(', ')})` : ''}` }] : [])];
      })(),
    });
  }

  if (k === 'fray') {
    const wreck = typical(d.objects, 'wreckOnDeath');
    const gather = mine.flatMap((o) => o.components.filter((c) => c.type === 'scrapGather'))[0];
    const kits = mine.flatMap((o) => o.components.filter((c) => c.type === 'scrapKits'));
    const kit = kits[0];
    const fitAt = ((kit?.config['fitAt'] as string[] | undefined) ?? []).map(name);
    const sweep = mine.find((o) => o.components.some((c) => c.type === 'scrapSweep'));
    out.push({
      title: 'Scrap',
      text: `Every destroyed vehicle and building, any faction's, leaves a wreck${wreck && n(wreck.config['scrapFraction']) !== null ? ` holding scrap worth ${pct(n(wreck.config['scrapFraction'])!)} of its cost` : ''}. `
        + `Tinkers strip it${gather && n(gather.config['perSecond']) !== null ? ` at ${gather.config['perSecond']} a second` : ''}, and each piece also pays ${gather && n(gather.config['moneyPerScrap']) !== null ? `${gather.config['moneyPerScrap']} money` : 'some money'}`
        + `${sweep ? `; the ${name(sweep.id)} sweeps up wrecks it drives past` : ''}. Scrap buys kits that refit a unit where it stands, near ${fitAt.length > 0 ? `a ${list(fitAt, 'or')}` : 'a fitting place'}. `
        + 'Wrecks block movement and give infantry cover. Fray has no aircraft and no power grid.',
      facts: [
        ...(kit && n(kit.config['fitRange']) !== null ? [{ label: 'Fit kits within', value: String(kit.config['fitRange']) }] : []),
        { label: 'Units that take kits', value: String(entries.filter((o) => o.components.some((c) => c.type === 'scrapKits')).length) },
      ],
    });
  }

  if (k === 'null-directive') {
    const f = d.factions.find((x) => x.id === FACTION_IDS[k]);
    const draws = entries.map((o) => ({ o, draw: n(o.components.find((c) => c.type === 'powerUpkeep')?.config['draw']) })).filter((x) => x.draw !== null) as { o: RObject; draw: number }[];
    const field = draws.find((x) => x.draw < 0);
    const slow = bonus('brownout', 'rateOfFire');
    out.push({
      title: 'Power upkeep',
      text: `Every living Null Directive unit draws power, and the Fabricator builds faster than any other factory, so the grid has to keep ahead of the army. `
        + `Short of power, production slows first; ${f?.brownoutTiers ? `${f.brownoutTiers.fireDeficit} short` : 'further short'}, units fire ${slow !== null ? `at ${slow}% speed` : 'slower'}; `
        + `${f?.brownoutTiers ? `${f.brownoutTiers.offlineDeficit} short` : 'deeper still'}, defences and radar go offline. Nothing dies of it, and everything recovers when power returns.`
        + `${field ? ` The ${name(field.o.id)} supplies ${-field.draw} power in the field.` : ''} Cut its power and it stalls.`,
      facts: [
        ...(() => { const ds = draws.filter((x) => x.draw > 0).map((x) => x.draw); return ds.length > 0 ? [{ label: 'Draw per unit', value: `${Math.min(...ds)} to ${Math.max(...ds)}` }] : []; })(),
        ...(f?.brownoutTiers ? [{ label: 'Slower fire at', value: `${f.brownoutTiers.fireDeficit} short` }, { label: 'Offline at', value: `${f.brownoutTiers.offlineDeficit} short` }] : []),
      ],
    });
  }

  // hacking, the shared system: the headquarters' hack and the faction hacker's Tap
  const hq = d.factions.find((x) => x.id === FACTION_IDS[k])?.startingBuilding;
  const hqObj = hq === undefined ? undefined : d.byId.get(hq);
  const hack = hqObj?.components.find((c) => c.type === 'power.hackPower');
  const hacker = entries.find((o) => o.kinds.includes('hacker'));
  const tap = hacker?.components.find((c) => c.type === 'tap');
  if (hack || tap) {
    const per = n(hack?.config['secondsPerHacker']);
    const max = n(hack?.config['maxSeconds']);
    const reload = d.powers.get(String(hack?.config['specialPower']))?.reloadMs;
    const up = hack?.config['requiresUpgrade'];
    const eff = tap?.config['effect'];
    const effText = eff === 'siphon' ? `siphons ${n(tap?.config['ratePerSecond']) ?? 'some'} money a second from its owner`
      : eff === 'disable' ? `switches the building off for ${n(tap?.config['disableSeconds']) ?? '?'} s, then lets it run ${n(tap?.config['cooldownSeconds']) ?? '?'} s, over and over`
        : eff === 'shell' ? `has the ${hqObj ? name(hqObj.id) : 'headquarters'} shell the building about every ${Math.round((n(tap?.config['periodTicks']) ?? 300) / 30)} s`
          : eff === 'power' ? `takes ${n(tap?.config['percent']) ?? '?'}% of the building's power output`
            : 'works against it';
    out.push({
      title: 'Hacking',
      text: `${hacker ? `${name(hacker.id)}s` : 'Hackers'} inside the ${hqObj ? name(hqObj.id) : 'headquarters'} power its hack: each adds ${per ?? 1} s, up to ${max ?? 15} s, and the hack takes one enemy building type offline or a share of their cash`
        + `${typeof up === 'string' ? ` (buy ${upgradeName(up)} first)` : ''}. `
        + `${tap ? `In the field a ${name(hacker!.id)} can Tap an enemy building: it goes inside, stays hidden, and ${effText}. Up to ${n(tap.config['limit']) ?? 3} Taps at once. ` : ''}`
        + `${tap ? 'Any of your hackers, with no upgrade, finds and removes enemy Taps in your buildings.' : ''}`,
      facts: reload ? [{ label: 'Hack cooldown', value: `${Math.round(reload / 1000)} s` }] : [],
    });
  }

  // the lobby modes: what each turns on for this faction, read from what in the rules depends on them
  const modes = d.design[k].faction.modes;
  const defensive = entries.flatMap((o) => o.components.filter((c) => JSON.stringify(c.config).includes('u2050.Upgrade_ModeDefensive') && c.type !== 'upgrade.modelCondition').map((c) => ({ o, c })));
  const aggressive = entries.filter((o) => o.prerequisites.some((p) => p.upgrade === 'u2050.Upgrade_ModeAggressive'));
  const DEF_WORDS: Record<string, string> = {
    scorchField: 'scorches the enemies beside it', 'upgrade.weaponSet': 'gets a weapon', wreckTow: 'drags wrecks into walls',
    lattice: 'shares incoming damage with nearby Sentinels and gets more armour',
  };
  const defText = modes?.['defensive'] ?? (defensive.length > 0 ? `${list([...new Set(defensive.map(({ o, c }) => `the ${name(o.id)} ${DEF_WORDS[c.type] ?? 'changes'}`))])}.` : null);
  const aggText = modes?.['aggressive'] ?? (aggressive.length > 0 ? `unlocks the ${list(aggressive.map((o) => name(o.id)))}.` : null);
  if (defText || aggText) {
    out.push({
      title: 'Modes',
      text: [defText ? `Defensive: ${defText}` : null, aggText ? `Aggressive: ${aggText}` : null].filter(Boolean).join(' ') + ' Opponents are not told which you picked.',
      facts: [],
    });
  }
  return out;
}
