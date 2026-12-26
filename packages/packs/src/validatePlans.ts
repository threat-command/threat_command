// A skirmish AI plan (`skirmishAi` entry) checked against the game it is for (two-paths WP-4B). `validateRulesFileV6` already checks the SHAPE of a plan; this checks what the shape cannot:
// every template, upgrade and button the plan names exists in the ruleset (and in the roster, when one is given), every script a team or an action names exists in the plan, every
// approach-path label is one the map generator's palette puts on its maps, and every kind of condition and action is one the AI interprets. A plan that fails any of these does not crash:
// it silently does less (an inert script, a team that never starts, an attack that never leaves home), which is why it is checked before the game.
import type { AiScriptV3, SkirmishAiEntryV3 } from './rules';

export interface PlanContext {
  /** Ruleset object ids. */
  objects: ReadonlySet<string>;
  upgrades: ReadonlySet<string>;
  /** Command button ids. */
  commands: ReadonlySet<string>;
  /** Faction ids of the ruleset, with their starting building where they have one. */
  factions: ReadonlyMap<string, { startingBuilding: string | null }>;
  /** The roster the match plays (object ids), when it has one: a template outside it is `notInRoster` for the AI too. */
  roster?: ReadonlySet<string> | null;
  /** The kinds the AI interprets (`aiVocabulary()` of the sim); absent skips the vocabulary check. */
  vocabulary?: { conditions: ReadonlySet<string>; actions: ReadonlySet<string> };
  /** The approach-path labels of the map palette the plan is played on (`MapPaletteV0.ai.labels`); absent skips the label check. */
  labels?: { center: string; flank: string; backdoor: string };
  /**
   * What each object waits for (`prerequisites[].anyOfObjects` of the ruleset: every inner list must have one of its objects standing). With it the validator finds the deadlock a
   * structure asked for too early causes: the AI keeps a requested structure at the head of its build list until it can be built, and builds nothing behind it, so a defence
   * requested before its prerequisite stands stops the base for good.
   */
  prerequisitesOf?: ReadonlyMap<string, readonly (readonly string[])[]>;
}

export interface PlanIssue { plan: string; where: string; message: string }

/** Kinds whose first string argument names an object (or one of the plan's object lists). */
const OBJECT_KINDS: ReadonlySet<string> = new Set([
  'hasObjectCount', 'playerHasObjectComparison', 'builtByPlayer', 'buildBuilding', 'buildSupplyCenter', 'buildStructureFront', 'buildStructureFlank', 'aiBuildTypeNearestTeam', 'unitTypeInArea',
  'teamMoveTowardsNearestObjectType', 'teamAllUseCommandButtonOnNearestObjectType',
]);
const UPGRADE_KINDS: ReadonlySet<string> = new Set(['buildUpgrade', 'builtUpgrade']);
const SCRIPT_KINDS: ReadonlySet<string> = new Set(['callSubroutine', 'enableScript', 'disableScript', 'teamExecuteSequentialScript', 'teamExecuteSequentialScriptLooping', 'teamStopSequentialScript']);
const PATH_KINDS: ReadonlySet<string> = new Set(['teamMoveToApproachPath', 'teamFollowPath', 'teamFollowApproachPath', 'skirmishFollowApproachPath']);
const BUTTON_KINDS: ReadonlySet<string> = new Set(['teamUseCommandButtonAbility', 'teamHuntWithCommandButton', 'teamPartialUseCommandButton', 'teamAllUseCommandButtonOnNearestObjectType', 'skirmishWaitForCommandButtonAvailableAll']);
const DIFFICULTIES: ReadonlySet<string> = new Set(['easy', 'normal', 'hard']);
/** Actions that put a named structure on the head of the build list; the defence kinds put the plan's `baseDefense` there. */
const BUILD_KINDS: ReadonlySet<string> = new Set(['buildBuilding', 'buildSupplyCenter', 'buildStructureFront', 'buildStructureFlank']);
const DEFENSE_KINDS: ReadonlySet<string> = new Set(['buildDefenseFront', 'buildDefenseFlank']);
/** True when the condition holds only once one of `group` stands: `builtByPlayer` of it, or a count of it that is at least one (`lt` and `le` hold when it is missing). */
function waitsFor(kind: string, args: readonly unknown[], group: readonly string[]): boolean {
  if (typeof args[0] !== 'string' || !group.includes(args[0])) return false;
  if (kind === 'builtByPlayer') return !args.some((a) => typeof a === 'object' && a !== null && 'cmp' in a && ((a as { cmp: string }).cmp === 'lt' || (a as { cmp: string }).cmp === 'le'));
  if (kind === 'hasObjectCount' || kind === 'playerHasObjectComparison') return args.some((a) => typeof a === 'object' && a !== null && 'cmp' in a && ((a as { cmp: string }).cmp === 'ge' || (a as { cmp: string }).cmp === 'gt'));
  return false;
}

const firstString = (args: readonly unknown[]): string | undefined => args.find((a): a is string => typeof a === 'string');

/** Every problem of the plans, as issues; an empty list means the plans can play on this game. */
export function validateSkirmishPlans(plans: readonly SkirmishAiEntryV3[], ctx: PlanContext): PlanIssue[] {
  const out: PlanIssue[] = [];
  const labelSet = ctx.labels === undefined ? null : new Set([ctx.labels.center, ctx.labels.flank, ctx.labels.backdoor]);
  const seenPlans = new Set<string>();
  for (const plan of plans) {
    const at = (where: string, message: string): void => { out.push({ plan: plan.id, where, message }); };
    // a general's plan (2050) is a second entry of its faction, told apart by the general's upgrade
    const planKey = `${plan.id}|${plan.general ?? ''}`;
    if (seenPlans.has(planKey)) at('id', plan.general === undefined ? 'two plans for one faction' : `two plans for one faction and general "${plan.general}"`);
    seenPlans.add(planKey);
    if (plan.general !== undefined && !ctx.upgrades.has(plan.general)) at('general', `"${plan.general}" is not an upgrade of the ruleset`);
    const faction = ctx.factions.get(plan.id);
    if (faction === undefined) at('id', `no faction "${plan.id}" in the ruleset`);
    const listNames = new Set(plan.objectLists.map((l) => l.name));
    const scriptNames = new Set<string>();
    for (const s of plan.scripts) {
      if (scriptNames.has(s.name)) at(`script ${s.name}`, 'duplicate script name');
      scriptNames.add(s.name);
    }
    const object = (id: string, where: string): void => {
      if (listNames.has(id)) return;
      if (!ctx.objects.has(id)) at(where, `"${id}" is not an object of the ruleset`);
      else if (ctx.roster != null && !ctx.roster.has(id)) at(where, `"${id}" is not in the roster, so the AI may not build it`);
    };
    if (faction?.startingBuilding != null) {
      const first = plan.buildList[0];
      if (first === undefined) at('buildList', 'is empty: the AI has nothing to build');
      else if (first.template !== faction.startingBuilding) at('buildList[0]', `must be the starting building "${faction.startingBuilding}", not "${first.template}"`);
    }
    plan.buildList.forEach((b, i) => object(b.template, `buildList[${i}]`));
    if (plan.sideInfo.baseDefense !== null) object(plan.sideInfo.baseDefense, 'sideInfo.baseDefense');
    // a list groups or counts objects (`hasObjectCount` of the enemy's aircraft); it asks for nothing to be built, so its templates need to exist but need not be in the roster
    plan.objectLists.forEach((l) => l.templates.forEach((t, i) => { if (!ctx.objects.has(t)) at(`objectLists ${l.name}[${i}]`, `"${t}" is not an object of the ruleset`); }));
    plan.attackPrioritySets.forEach((s) => s.entries.forEach((e, i) => object(e.template, `attackPrioritySets ${s.name}[${i}]`)));
    const teamNames = new Set<string>();
    for (const t of plan.teams) {
      if (teamNames.has(t.name)) at(`team ${t.name}`, 'duplicate team name');
      teamNames.add(t.name);
      if (t.units.length === 0) at(`team ${t.name}`, 'has no units');
      t.units.forEach((u, i) => {
        object(u.template, `team ${t.name}.units[${i}]`);
        if (u.min > u.max) at(`team ${t.name}.units[${i}]`, `min ${u.min} is above max ${u.max}`);
      });
      const refs: [string, string | null][] = [['productionCondition', t.productionCondition], ['onCreate', t.onCreate], ['onDestroyed', t.onDestroyed], ['onIdle', t.onIdle], ['enemySighted', t.enemySighted], ['allClear', t.allClear], ['onUnitDestroyed', t.onUnitDestroyed], ...t.genericHooks.map((h, i): [string, string] => [`genericHooks[${i}]`, h])];
      for (const [field, ref] of refs) if (ref !== null && !scriptNames.has(ref)) at(`team ${t.name}.${field}`, `names the script "${ref}", which the plan does not have`);
    }
    const checkStep = (kind: string, args: readonly unknown[], where: string, isCondition: boolean): void => {
      const vocab = isCondition ? ctx.vocabulary?.conditions : ctx.vocabulary?.actions;
      if (vocab !== undefined && !vocab.has(kind)) at(where, `${isCondition ? 'condition' : 'action'} kind "${kind}" is not one the AI interprets`);
      const s = firstString(args);
      if (OBJECT_KINDS.has(kind)) {
        if (s === undefined) at(where, `${kind} needs an object id`);
        else object(s, where);
      }
      if (UPGRADE_KINDS.has(kind)) {
        if (s === undefined || !ctx.upgrades.has(s)) at(where, `${kind} names "${String(s)}", which is not an upgrade of the ruleset`);
      }
      if (SCRIPT_KINDS.has(kind)) {
        if (s === undefined || !scriptNames.has(s)) at(where, `${kind} names the script "${String(s)}", which the plan does not have`);
      }
      if (PATH_KINDS.has(kind) && labelSet !== null) {
        if (s === undefined || !labelSet.has(s)) at(where, `${kind} follows the path "${String(s)}", which the map palette does not label (it has ${[...labelSet].join(', ')})`);
      }
      if (BUTTON_KINDS.has(kind)) {
        if (s !== undefined && !ctx.commands.has(s)) at(where, `${kind} names the button "${s}", which is not a command of the ruleset`);
      }
    };
    plan.scripts.forEach((s: AiScriptV3) => {
      s.difficulties.forEach((d) => { if (!DIFFICULTIES.has(d)) at(`script ${s.name}`, `difficulty "${d}" is not easy, normal or hard`); });
      s.when.forEach((all, i) => all.forEach((c, j) => checkStep(c.kind, c.args, `script ${s.name}.when[${i}][${j}]`, true)));
      s.then.forEach((a, i) => checkStep(a.kind, a.args, `script ${s.name}.then[${i}]`, false));
      s.otherwise.forEach((a, i) => checkStep(a.kind, a.args, `script ${s.name}.otherwise[${i}]`, false));
      if (ctx.prerequisitesOf !== undefined) {
        // every structure the script asks for must be buildable when the script fires: each of its prerequisite groups is the starting building or something the script's own conditions wait for
        for (const [i, a] of s.then.entries()) {
          const wanted = BUILD_KINDS.has(a.kind) ? firstString(a.args) : DEFENSE_KINDS.has(a.kind) ? plan.sideInfo.baseDefense ?? undefined : undefined;
          if (wanted === undefined || !ctx.objects.has(wanted)) continue;
          for (const group of ctx.prerequisitesOf.get(wanted) ?? []) {
            if (faction?.startingBuilding != null && group.includes(faction.startingBuilding)) continue;
            const waits = s.when.length > 0 && s.when.every((all) => all.some((c) => waitsFor(c.kind, c.args, group)));
            if (!waits) at(`script ${s.name}.then[${i}]`, `asks for "${wanted}" without waiting for ${group.join(' or ')}, which it needs: the AI would hold the request at the head of its build list and build nothing else`);
          }
        }
      }
    });
    if (plan.unsupported.length > 0) at('unsupported', `the plan lists kinds the compiler could not map: ${plan.unsupported.map((u) => u.kind).join(', ')}`);
  }
  return out;
}
