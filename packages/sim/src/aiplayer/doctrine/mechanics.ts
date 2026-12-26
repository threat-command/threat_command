// The AI's known-mechanics table (docs/plans/2050-ai-roster.md section 1, task R1).
//
// A MECHANIC is an engine concept shared by every faction, never a unit, power or upgrade name: the `power` kind of a special power
// (`power:timedCharges`), a component type (`component:stealthDetector`), a kind flag that is itself a mechanic (`kind:fsFake`), or what a
// science or upgrade does (`science:unit`, `upgrade:gate`). Every mechanic the rules use must have a row here, or `npm run content -- check`
// fails. That is how step 4's new signature mechanics stay visible: Design adds one, the check names it, and this workstream teaches the AI.
//
// Each row says what the AI does about the mechanic:
//   existing  the AI has a rule for it today (`how` names it)
//   planned   a task of the plan will give it a rule (the task id says which)
//   skipped   deliberately left alone until a named decision lands
//   engine    engine bookkeeping with no decision for a player to make (a death effect, a physics body ...)
//   exempt    solar.io has said the AI need not use it. ONLY SAM adds an `exempt` row: it needs his name, the date and his reason.
// Moving a row to `engine` or `skipped` is as much a scoping decision as `exempt`: do it only with the reason in the row.

export type PlanTask = 'R4' | 'R5' | 'R6' | 'R7' | 'E4' | 'A1' | 'FI-7' | 'G5';

export type MechanicRule =
  | { readonly status: 'existing'; readonly how: string }
  | { readonly status: 'planned'; readonly task: PlanTask; readonly note?: string }
  | { readonly status: 'skipped'; readonly until: string }
  | { readonly status: 'engine'; readonly reason: string }
  | { readonly status: 'exempt'; readonly by: 'solar.io'; readonly on: string; readonly reason: string };

const existing = (how: string): MechanicRule => ({ status: 'existing', how });
const planned = (task: PlanTask, note?: string): MechanicRule => (note === undefined ? { status: 'planned', task } : { status: 'planned', task, note });
const engine = (reason: string): MechanicRule => ({ status: 'engine', reason });
/** The pinning tether's rule (doctrine/harpoon.ts): the most costly enemy aircraft the verdict takes, else a ground vehicle that is moving (400 or more) or worth 1000 or more. The Snare Post pins by itself and the Fray build order places two on the front. */
const HARPOON_AI = 'unit ability (doctrine/harpoon.ts): the most costly perceived enemy aircraft the verdict takes, else a ground vehicle that is moving and costs 400 or more, or costs 1000 or more; the Snare Post pins by itself';
/** The Vesper's three hero powers (doctrine/vesper.ts): Grapple (a zip line to a point), Yank (an infantry unit pulled to her) and Flashover (a mark that builds no heat on shots at it). */
const GRAPPLE_AI = 'unit ability (doctrine/vesper.ts): escape under 40% health with an armed enemy within 150 (the farthest of eight points 350 away); else a jump of 250 to 450 to an own unit that is fighting with another armed own unit near';
/** The Fray in-building rule has no AI rule yet (docs/plans/fi-6c-fray.md): it needs no order, and the Fray build order buys Hard Cover, but the AI does not yet garrison on purpose to use it (fi-6c-ai.md, question 1). */
const GARRISON_SURVIVE_AI = 'a later AI task (garrisoning on purpose; the Fray build order already buys Hard Cover, last of its three Workshop upgrades)';
/** The Nomad's Resurrect (FI-6c-10) rule: a mission pass (doctrine/resurrect.ts): the most costly vehicle wreck within 300, no armed enemy within 250; the power channels 5 s and rebuilds the wreck as the caster's. */
const EAT_WRECK_AI = "a mission pass (eatWreck.ts): a unit under 60% of its health with a usable wreck within 150 eats it (the sim drives it there), unless it is shooting at something that can shoot back and is above 25% health";
const RESURRECT_AI = "a mission pass (resurrect.ts): the most costly vehicle wreck within 300 that no armed enemy stands within 250 of; the Nomad walks into the power's range, presses, and is reserved for the channel";
const YANK_AI = 'unit ability (doctrine/vesper.ts): the most costly perceived enemy infantry unit (150 or more) beyond the unit\'s weapon range that the verdict takes, with another armed own unit within 200';
const HUSH_AI = 'unit ability (doctrine/hush.ts): the Hush presses its pulse when the enemy unit abilities and aura sources within 200 are worth 400 credits or more; doctrine/hushForward.ts takes the Hush with the army so they are in reach';
const FLASHOVER_AI = 'unit ability (doctrine/vesper.ts): the enemy object that most own heat-bearing units are shooting, at least 3 of them (2 when it costs 700 or more)';
const AUDIT_AI = 'unit ability (doctrine/audit.ts): the visible enemy object that most own units are shooting, at least 3 of them';
const DECISION_2 = 'step 4 (pending solar.io decision 2)';
const skipped = (): MechanicRule => ({ status: 'skipped', until: DECISION_2 });

const GENERAL = 'player power fired from data';
/** The Levy's hold-to-claim (doctrine/claim.ts): a claim mission to a neutral structure. */
const CLAIM_AI = 'a mission pass (claim.ts): a Levy that is free and not in a fight claims the nearest neutral structure the verdict takes (700 for a unit in no team or an idle one, 350 marching) with no armed enemy within 300; held until the claim ends, then back to its team';
/** The Ram's charge (doctrine/ramCharge.ts): a mission to run a light vehicle down. */
const RAM_CHARGE_AI = 'a mission pass (ramCharge.ts): a Ram in a fight, power ready, presses when a crushable enemy vehicle stands within 200 inside 30 degrees of its nose, drives through it for the charge, then goes back to its team';

/** Unpacking a forward Hive is FI-6b-AI (the wave rule); the AI packs a Drill Yard back only when it is hurt, the forward retreat (docs/plans/2050-faction-identity.md section 5, "Hive deploy"). */
/** The Razor's Launch and its load (FI-6c-AI R2): the pass in doctrine/razor.ts orders a free Tick into an empty Razor, and throws the Tick it carries at a valuable enemy vehicle; the landing is the latch's. */
const LAUNCH_AI = 'the Razor pass (doctrine/razor.ts): loads a free Tick, then throws it at the most costly enemy vehicle in range';
const UNPACK_RULE = "caravan pass (caravan.ts): a unit that unpacks into a structure, in an attacking team whose target (with no team order left, the nearest enemy structure within 900) is over 800 from own production, unpacks within 900 of the target with no armed enemy within 300 ('forwardCamp': the Ark, and a Kiln Hive by data); a Caravan unpacks at the end of its mission. A forward base is packed back only when hurt (the pack rule)";
const PACK_RULE = "caravan pass (caravan.ts): a supply centre that packs, with no stocked pile within 500, packs, drives to the nearest safe stocked pile and unpacks ('cacheRelocate'); a hurt Hideout (below 70%, 2000 of enemy value within 600) packs, drives 800 to the safest own structure (or 800 straight away) and unpacks, with no second pack for 180 s ('hideoutEscape'); the same for a forward base made by an unpack (a Hive's Drill Yard, an Ark's Camp), which packs back into its carrier and goes home when hurt below 35% ('forwardRetreat')";

/** Special-power kinds (`specialPowers.json` `power`). */
const POWERS: Record<string, MechanicRule> = {
  thermiteDrop: existing("unit ability: a drop on the enemy value packed in the radius (abilities.ts, 'area')"),
  thermalPurge: existing('unit ability (abilities.ts): fires at or above 25% heat with a visible ground enemy inside the blast radius'),
  missileDefenderLaserGuidedMissiles: existing("unit ability: paints the victim when it is an enemy vehicle in reach ('paint')"),
  infantryCaptureBuilding: existing("unit ability: captures an undefended enemy or neutral structure in reach ('capture')"),
  stealthCaptureBuilding: existing("unit ability: captures an undefended enemy or neutral structure in reach ('capture')"),
  jetPack: existing("skirmishFireJetPack's plan, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  boobyTrap: existing("unit ability: a charge on the nearest enemy structure in reach ('charge')"),
  hackerDisableBuilding: existing("unit ability: disables a valuable enemy defence while the unit is in the fight ('disableBuilding')"),
  disguiseAsVehicle: existing("unit ability: copies the nearest enemy ground vehicle while the unit moves and is not fighting ('disguise')"),
  remoteDisableVehicle: existing("unit ability: disables a valuable enemy vehicle while the unit is in the fight ('disableVehicle')"),
  remoteStealCash: existing("unit ability: steals cash from an enemy supply centre or headquarters in reach ('stealCash')"),
  remoteCharges: existing("unit ability: a charge on the nearest enemy structure in reach ('charge')"),
  timedCharges: existing("unit ability: a charge on the nearest enemy structure in reach ('charge')"),
  tankHunterTntAttack: existing("unit ability: the Breaker's Thermite Charge on the most costly perceived enemy ground vehicle in reach that costs 1000 or more and that the verdict takes ('thermite')"),
  hackPower: existing("hack: skirmishFireHack's plan, fired by the registry with 3 hackers inside (abilities.ts, GLOBAL_PLANS)"),
  cashHack: existing("hack: skirmishFireHack's plan with the cash category, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  feedHijack: existing("unit ability: a vehicle in reach with no escort ('feedHijack')"),
  repairVehicles: existing("repair on damaged vehicles: the powers feature fires it (doctrine/powers.ts, POWER_USE); the abilities registry does not"),
  blackout: existing("skirmishFireBlackout's plan, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  hardline: existing("doctrine pass: a line of Hardline walls across the approach 250 ahead of a base structure when 1500 of enemy ground value is within 900 of it and moving toward it (doctrine/hardline.ts)"),
  leanDraw: existing("Null Directive card: pressed at brown-out tier 1 or worse that has lasted 5 s (doctrine/nullCards.ts)"),
  overclock: existing("Null Directive card: pressed in deficit while engaged, and not within 30 s of the side's own Blackout launch (doctrine/nullCards.ts)"),
  poweredWeaponMode: existing('unit ability: switches a power-funded mode (High-Draw, Overdraw) on with spare power and a visible target worth it in reach of the mode\'s weapon (a vehicle or structure; for Overdraw also an aircraft), and off when the target is gone (doctrine/highDraw.ts)'),
  pounce: existing('unit ability: a Ripper leaps onto the nearest visible enemy 50 to 110 away, then goes back to its team\'s order (doctrine/pounce.ts)'),
  weaponMode: existing('unit ability: a Thresher goes to anti-air flak when an enemy aircraft is seen within twice its range (and no ground enemy is in range, unless the aircraft is too), and back to suppression flak when none is within three times its range (doctrine/flakMode.ts)'),
  brace: existing("unit ability: a Warden that is not walking kneels when an enemy ground unit stands in its front arc in reach ('brace'); the team's next move order stands it up"),
  overwatch: existing("unit ability: a Lancer that is not under an order turns its stance on when an enemy aircraft is within twice its range or an enemy vehicle within one and a quarter times, and no other enemy ground unit is in range, and off again when they are gone or infantry comes into range ('overwatch')"),
  blink: existing("unit ability: a Wraith below 40% health with an armed enemy within 150 blinks to the legal point of eight directions farthest from the armed enemies it sees; with its Override ready it blinks into Override range of a worthwhile defence ('blink')"),
  holdToClaim: existing(CLAIM_AI),
  ramCharge: existing(RAM_CHARGE_AI),
  unpack: existing(UNPACK_RULE),
  pack: existing(PACK_RULE),
  override: existing("unit ability: the most costly enemy defence in range that at least two own units stand within the range of is turned for 20 seconds ('override')"),
  harpoon: existing(HARPOON_AI),
  grapple: existing(GRAPPLE_AI),
  yank: existing(YANK_AI),
  overdrive: existing("the Fusion Furnace's Overdrive toggle: on below 30% of the heat cap, off at 80% or more, at most 3 furnaces on, one turn-on per furnace per 5 s (doctrine/overdrive.ts, the pass 'overdrive')"),
  sellScrap: existing("the Chop Shop's Sell Scrap toggle: on at 700 scrap, off at 400 while the side owns a scrap-firing unit, one press per 30 s (doctrine/scrapSale.ts, the pass 'scrapSale')"),
  gridLease: existing("the Reactor's Lease Power toggle: leased while the side's spare power is at least 6 plus 12 (the largest team threshold), ended at the first deficit, one press per 10 s (doctrine/lease.ts, the pass 'lease')"),
  hop: existing('doctrine pass: a Skitter whose goal or victim is not reachable on the ground hops to the legal landing point within 250 nearest it, from which it is reachable (doctrine/hop.ts)'),
  jackOverride: existing("unit ability: the most costly enemy machine in Override range that the verdict accepts is turned, while the Jack's wave is engaged or the Jack is still ('jack.ts')"),
  eatWreck: existing(EAT_WRECK_AI),
  resurrect: existing(RESURRECT_AI),
  flashover: existing(FLASHOVER_AI),
  auditMark: existing(AUDIT_AI),
  silence: existing(HUSH_AI),
  tickDetonate: existing("doctrine pass: a latched Tick presses Detonate when the blast kills its host now, or enemy value of 500 or more other than the host stands within the blast radius; otherwise the 15 s hold runs (latch.ts)"),
  razorLaunch: existing(LAUNCH_AI),
  recall: existing("unit ability: a Mender whose carried infantry hold under half of their health (or that is itself under 30%) puts them out at its nearest own Muster Point ('recall')"),
  projector: existing("unit ability: a Vigil whose team holds raises a hard-light wall when two enemy ground vehicles stand in its front arc, each within its own weapon range ('projector')"),
  perch: existing("unit ability: a Mantis with no order lands where it is; a Mantis engaged with a ground target lands when no enemy anti-air stands within its perched range plus 100 ('perch'); the team's next order lifts it"),
  lineRun: existing("unit ability: a Comet draws a line 400 long, starting 200 short of the most valuable of the three richest enemy clusters on the side of the headquarters, when the enemy value within 60 of its six drop points minus twice its own is at least 2000 ('lineRun')"),
  sensorStake: existing("unit ability: a Mesh node at the unit's feet while its wave is engaged, three weapon units stand near and no node covers them ('sensorStake')"),
  conscription: existing("a doctrine pass (conscription.ts): two Levy batches at the own Drill Yard or Hive nearest to at least 800 of enemy value within 700 of own structures, else at a forward Hive with three own units engaged within 300"),
  radarVanScan: existing("recon at the enemy's greatest worth (doctrine/powers.ts)"),
  artilleryBarrage: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  blightBomb: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  cashBounty: existing("passive: bought as a science, nothing to fire (doctrine/powers.ts)"),
  sneakAttack: existing("summon at the centre of the fight (doctrine/powers.ts)"),
  carpetStrike: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  changeBattlePlans: existing("battle plan by posture (doctrine/powers.ts)"),
  dropPods: existing("summon at the centre of the fight (doctrine/powers.ts)"),
  empPulse: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  contagion: existing("Contagion: fired at the enemy's richest crowd of machines (vehicles, aircraft, drones, robots; never soldiers) within the cast radius, worth at least 2000 (doctrine/contagion.ts, doctrine/powers.ts)"),
  clusterMines: existing("mines across the enemy's approach (doctrine/powers.ts)"),
  droneCloud: existing("Nanite Cloud: launched over the enemy's greatest value the cloud can destroy in 20 s (cost times min(1, 1,500 / max health), units at half), worth at least 1,500, then steered after that value every second ('droneCloud', doctrine/droneCloud.ts)"),
  frenzy: existing("buff on the AI's own units (doctrine/powers.ts)"),
  gunshipOverwatch: existing("summon at the centre of the fight (doctrine/powers.ts)"),
  spyDrone: existing("recon at the enemy's greatest worth (doctrine/powers.ts)"),
  spySatellite: existing("recon at the enemy's greatest worth (doctrine/powers.ts)"),
  gpsScrambler: existing("buff on the AI's own units (doctrine/powers.ts)"),
  ciaIntelligence: existing("recon at the enemy's greatest worth (doctrine/powers.ts)"),
  blastMissileStrike: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  a10ThunderboltStrike: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  napalmStrike: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  thermobaricDrop: existing("damage power: fired at the enemy's greatest worth (doctrine/powers.ts)"),
  ambush: existing("summon at the centre of the fight (doctrine/powers.ts)"),
  coolantBurst: existing("heat power: fired at the spot with the most in-fight Kiln units at 90% of their cap or more (doctrine/heatPowers.ts)"),
  stoke: existing("heat power: fired at the spot with the most in-fight Kiln units that are cold and worth 600 or more (doctrine/heatPowers.ts)"),
  // FI-7 (docs/plans/2050-fi7-powers.md): each slice that adds a power kind adds its row here as planned('FI-7', '<slice>') and moves it to existing with its rule; G requires none left
  relayDrop: existing("doctrine pass: an own wave of three armed units outside the Mesh, one of them engaged, gets a Relay Pylon and two Kites at the legal spot nearest its middle (relayDrop.ts)"),
  recallUnits: existing("doctrine pass (recallUnits.ts): in a lost fight (enemy value within 400 at least 1.5 times own) up to 6 own ground units under 40% health and over 1200 from their nearest hub are recalled, most valuable first; the press goes through the sim's own verdict"),
  deepBore: existing("the rule of the power it hosts: the line through the richest enemy structures, fired when the enemy structure value it collapses is at least 3000; a fifth of the cost of each enemy unit on the line is added, a fifth of each of its own is taken off (doctrine/deepBore.ts)"),
  blind: existing("doctrine pass (doctrine/visionPowers.ts): at the centre of the enemy's units and defences that own units are engaged with, when enemy value of 1000 or more stands within 200 of it ('blind')"),
  smokeLine: existing("doctrine pass (doctrine/visionPowers.ts): when an own wave stands within 600 of enemy defences, a line across the wave's path, centred halfway between the wave and the defences ('smokeLine')"),
  scrapRepair: existing("repair on the AI's own damaged vehicles (doctrine/powers.ts, 'own'); the sim's verdict holds it back while the scrap is short"),
  scrapRain: existing("scrap piles at a free spot near the Chop Shop while scrap is short and a gatherer lives (doctrine/scrapRain.ts)"),
  // generals track (docs/plans/2050-generals-build.md, G5): the capstone powers exist in the rules and no card grants them yet; the computer player's use of them is the G5 slice
  strikeCorridor: existing("doctrine pass (doctrine/strikeCorridor.ts): the line of 520 through the most enemy structure value (a strip 110 wide), pressed when it covers 3000 or more, from the second minute; the press goes through the sim's own verdict"),
  scrapDetonation: existing('doctrine pass (doctrine/scrapDetonation.ts): the wreck circle of 250 whose blasts reach the most enemy value, pressed at 500 or more, never on the reload alone'),
  turncoat: existing('doctrine pass (doctrine/turncoat.ts): the circle of 200 with the most enemy ground vehicles under a third of their health, pressed with three or more, never on the reload alone'),
  locustRun: existing('doctrine pass (doctrine/strikeCorridor.ts): a line of 560 through the most enemy value where a harvester counts three times its cost, pressed at 3000 or more, from the first minute'),
  project: existing('unit ability (doctrine/abilities.ts): a Mirage with two or more perceived enemy ground units within 400 projects its decoy column; no enemy near, no press'),
  totalNetwork: existing("doctrine pass (doctrine/totalNetwork.ts): pressed when an own wave of 5 or more armed units worth 3000 or more, none carrying the Mesh range, is fighting; never on cooldown alone"),
  standFast: existing("doctrine pass (doctrine/standFast.ts): pressed while a hurt hard-light wall (under 70% health) or Canopy dome (under 60% charge) has enemy units worth 1000 or more within 450 of it; never on cooldown alone"),
  ghostArmy: existing("decoy: ten ghost vehicles at the far side of the enemy base while an AI wave is out attacking (doctrine/powers.ts decoyPoint, POWER_USE 'decoy')"),
  // Null generals track (docs/plans/2050-generals-null-build.md, N10): the capstones' passes; a card's kind is its effect, and the rule finds its module from the rules (doctrine/nullShared.ts)
  printSurge: existing("doctrine pass (doctrine/rapidPrintSurge.ts): pressed when two or more `printSurge` producers have a unit entry queued and a team of the side's own is being built or waits to be sent, at brown-out tier 0 or 1 and with no surge running; never on cooldown alone"),
  foreclosure: existing("doctrine pass (doctrine/foreclosure.ts): pressed when three or more enemy structures are unpowered now, or within 2 s of the side's own Blackout with at least one unpowered; never on cooldown alone"),
  finalNotice: existing("doctrine pass (doctrine/finalNotice.ts): pressed on an own `finalNotice` unit that is in a fight under half health, or within the reach of two or more enemy defences; the unit is then sent at the nearest enemy structure and held until the notice ends"),
  // Kiln generals track (docs/plans/2050-generals-kiln-build.md, K11): the capstone exists in the rules and no card grants it yet; the AI pass is K14 (doctrine/firebreak.ts)
  firebreak: existing("doctrine pass (doctrine/firebreak.ts): a line of 600 across the path of an enemy wave of 2500 or more that is moving toward the nearest own structure, from 450 to 1500 away, centred 300 in front of the wave and clear of own units; the press goes through the sim's own verdict; never on cooldown alone"),
  unbroken: existing("doctrine pass (doctrine/unbroken.ts): pressed when own `unbroken` vehicles under half health, in a fight, are worth 3000 or more; never on cooldown alone"),
  totalMobilisation: existing("doctrine pass (doctrine/totalMobilisation.ts): pressed when a producer with the `mobilise` marker stands and a wave is gathering (a team being built or waiting to be sent) or armed enemy units worth 800 or more stand within 600 of an own structure; never on cooldown alone"),
};

const ENGINE_BODY = 'engine bookkeeping (body, death, physics, spawn or lifetime)';
const ENGINE_TARGET = 'the target side of an ability; the ability itself has its own row';
const ENGINE_RUNTIME = 'runtime of a power; the power has its own row';
const ENGINE_CREATE = 'runs once when the object is created';
const ENGINE_EXIT = 'where produced units appear';
const ENGINE_MOUNT = 'a turret mount';
const UPGRADE_EFFECT = 'worth of the owned objects it changes, against its cost (doctrine/purchases.ts)';

/** Component types (`objects.json` `components[].type`). */
const COMPONENTS: Record<string, MechanicRule> = {
  // builders, supply and production: the plan engine already drives them from the build order
  production: existing('plan engine: build and team orders'),
  'ai.dozer': existing('plan engine: base building'),
  'ai.worker': existing('plan engine: base building'),
  'ai.supplyTruck': existing('plan engine: harvesters'),
  'dock.supplyCenter': existing('plan engine: harvesters'),
  'dock.supplyWarehouse': existing('plan engine: harvesters'),
  powerPlant: planned('E4', 'power planned ahead of the draw'),
  powerUpkeep: planned('E4', 'power planned ahead of the draw'),
  'upgrade.powerPlant': planned('E4', 'power planned ahead of the draw'),
  // 2050 base shield (docs/plans/base-shield.md, package A1): the plans buy Base Stealth (build-order `upgrades`, `object: true`), and the rules that name an enemy object leave out one a shield hides (`shieldHides`)
  'upgrade.baseShield': existing('the plan researches Base Stealth at the main building from the first minute (buildObjectUpgrade); rules that would name an object inside an enemy shield skip it (aiplayer/world.ts shieldHides), and units go in by attack-move or hunt, where their own look opens a hole'),
  // the breaker is on the helper object of Satellite Scan and Signals Intercept: the power's own rule fires it, the object decides nothing
  shieldBreaker: engine('on the helper object of a power (Satellite Scan, Signals Intercept): the power is fired by its own rule and the object only lives'),
  infantryPass: engine('on the Tank Trap: its cells are rubble cells, so infantry walk through it and every other ground mover goes round; the AI decides nothing (the build order places the walls)'),
  strikeSight: engine('on the helper object of a superweapon (Nanite Cloud, Contagion): it says where the strike lands for the base shield and decides nothing'),
  jetPack: existing("skirmishFireJetPack's plan, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  // abilities
  'power.ability': existing("the rule of the power it hosts, dispatched by the power's kind (abilities.ts)"),
  specialAbility: existing("the rule of the power it hosts, dispatched by the power's kind (abilities.ts)"),
  commandButtonHunt: existing("hunt with an enter button (sabotage, hijack, car bomb): started when its target is in reach (abilities.ts, 'teamRules')"),
  hijacker: existing("the hijack button hunt, when an enemy vehicle with no escort is in reach (abilities.ts, 'teamRules')"),
  stickyBomb: existing("the charge rule of the power it hosts, dispatched by the power's kind (abilities.ts)"),
  overcharge: existing("power plant overcharge: on while the AI is short of power, off once it would not be (abilities.ts)"),
  'ai.hackInternet': existing('plan engine: a money hacker enters an internet center (teamGarrisonNearestBuilding)'),
  'container.hackers': existing("hack: the hackers inside count toward a hack (skirmishFireHack's minimum, abilities.ts)"),
  'container.internetHack': existing("hack: the hackers inside count toward a hack (skirmishFireHack's minimum, abilities.ts)"),
  'power.hackPower': existing("hack: the power it hosts, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  'power.cashHack': existing("hack: the power it hosts, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  'power.blackout': existing("skirmishFireBlackout's plan, fired by the registry (abilities.ts, GLOBAL_PLANS)"),
  'power.strikeCorridor': existing('the Strike Corridor line, fired by its power kind (doctrine/strikeCorridor.ts)'),
  'power.scrapDetonation': existing('the Scrap Detonation press, fired by its power kind (doctrine/scrapDetonation.ts)'),
  'power.turncoat': existing('the Turncoat press, fired by its power kind (doctrine/turncoat.ts)'),
  'power.totalNetwork': existing('the Total Network launch, fired by its power kind (doctrine/totalNetwork.ts)'),
  'power.standFast': existing('the Stand Fast launch, fired by its power kind (doctrine/standFast.ts)'),
  'power.finalNotice': existing('the Final Notice launch on an own marked unit, fired by its power kind (doctrine/finalNotice.ts)'),
  'power.unbroken': existing('the Unbroken launch, fired by its power kind (doctrine/unbroken.ts)'),
  'power.totalMobilisation': existing('the Total Mobilisation launch, fired by its power kind (doctrine/totalMobilisation.ts)'),
  'power.lineSpawn': existing('hosts a line power that makes objects along the drawn line (the Hardline wall); fired by its power kind (doctrine/hardline.ts)'),
  'power.heatSet': existing('hosts a heat power (Coolant Burst, Stoke), fired by its power kind (doctrine/powers.ts, doctrine/heatPowers.ts)'),
  'power.thermalPurge': existing('hosts the Thermal Purge blast, fired by its power kind (doctrine/abilities.ts)'),
  'power.scrapRepair': existing("hosts the Bolt-on repair power, fired by its power kind (doctrine/powers.ts)"),
  'power.nullCard': existing("the rule of the card it hosts, dispatched by the power's kind (doctrine/nullCards.ts)"),
  // general powers hosted by a structure
  'power.dropSite': existing("target condition of the Relay Drop point power; the power is fired by its doctrine pass (relayDrop.ts)"),
  'power.recallUnits': existing("the Recall power it hosts, fired by its doctrine pass (recallUnits.ts)"),
  'power.spawn': existing('hosts a general power, fired by its power kind (doctrine/powers.ts)'),
  'power.cashBounty': existing('hosts a passive bounty power (doctrine/powers.ts)'),
  battlePlan: existing('hosts the battle-plan power, switched by posture (doctrine/powers.ts)'),
  // support fields, stealth and detection (R4 scores them as roles, R7 makes them follow the wave centre)
  stealth: existing('composition: stealth evidence in the threat picture (doctrine/threat.ts)'),
  grantStealth: existing('composition: support role (doctrine/composition.ts)'),
  stealthDetector: existing('composition: detector escort role and the static detector of the defence choice; support: the detector follows the wave centre'),
  autoHeal: existing('composition: support role (doctrine/composition.ts)'),
  coverShield: existing('composition: support role (doctrine/composition.ts)'),
  frontShield: existing('a damage rule of the Auger (combat/frontShield.ts): no press; the Auger walks at a structure on its own orders and the rule holds the cut'),
  drillFeed: existing('an income rule of the Auger (upkeep/drillFeed.ts): no press; its shots at a structure feed the grid'),
  dropCover: engine('the sim keeps a Comet on a bombing order untargetable and undamageable from take-off until its first bomb leaves, for at most 33 seconds (combat/dropCover.ts); its attack, hunt and line-run orders are bombing orders and its move and guard orders are not, and it decides nothing more'),
  hardLight: engine('the sim has the wall take the direct shots that cross it (combat/hardLight.ts); the AI draws the line (doctrine/hardline.ts) and decides nothing more'),
  heraldField: existing('composition: support role (doctrine/composition.ts)'),
  lattice: existing('composition: support role (doctrine/composition.ts)'),
  heatDraw: engine("the sim takes heat off the owner's Kiln units around the Stoker once a second (combat/heatDraw.ts); the AI never decides it; fielding the Stoker is the K15 plan"),
  heat: engine('the sim applies heat on every shot (combat/heat.ts); the AI buying Coolant and Heat Sinks is step 5, docs/plans/2050-faction-identity.md section 12 hand-offs'),
  tap: existing('a free hacker goes into the enemy structure its faction\'s Tap effect suits best, within the Tap limit, and keeps out of guns, detectors and armed units on a mission (doctrine/taps.ts); a flush is bought and sent only on a sign the player would have (doctrine/abilities.ts flush), docs/plans/2050-faction-identity.md section 5'),
  aura: existing('the sim sets the Mesh condition on the units near a joined node by itself (combat/aura.ts); the AI builds Relay Pylons through its build order (tools/content/ai/build-orders/argent.json), and a doctrine pass (doctrine/kiteForward.ts) holds each Kite at the point nearest the middle of the army outside the base from which it is joined (within its reach of the Hub, a drop anchor or a joined pylon), so it carries the Mesh one hop past the last pylon; `aiRule` kiteForward is told once for each order to a point held through a pylon'),
  contagion: engine('runs in the seed helper the Contagion power makes (combat/contagion.ts); the power has its own row'),
  crowd: engine('the sim counts the unit\'s own kind within 60 every half second and turns on its damage bonus by itself (combat/crowd.ts); the AI has nothing to decide'),
  scorchField: engine('the sim runs the field by itself while the owner holds the Defensive grant (combat/scorchField.ts); the AI has nothing to decide'),
  escortLaser: engine('the sim shoots down missiles aimed at the carrier\'s friends by itself (combat/pointDefense.ts); the AI has nothing to decide'),
  interceptorDefense: engine('the sim shoots down shells and missiles aimed at the Interceptor or its neighbours by itself, spending one missile of its clip each (combat/pointDefense.ts); the AI builds Interceptors through its build order (tools/content/ai/build-orders/argent.json) and has nothing more to decide'),
  aaPointDefense: engine('the sim shoots down shells, rockets and missiles aimed at the Lumen or Packet or a friend nearby by itself, only while no enemy aircraft is near (combat/pointDefense.ts); the AI builds the unit through its build order (tools/content/ai/build-orders) and has nothing more to decide'),
  standFast: engine('the sim doubles the health of the hard-light walls and the charge of the domes that carry it while the power runs (combat/standFast.ts); the AI has nothing to decide'),
  finalNotice: existing('the marker of the unit Final Notice can cover (doctrine/finalNotice.ts picks it); the sim keeps it untargetable and undamageable while the notice runs (combat/finalNotice.ts)'),
  lienDrain: existing("a target rule of the Lien (doctrine/lien.ts): the enemy structure in reach with the most power output, away from two or more defences; the drain itself is the sim's (upkeep/lienDrain.ts)"),
  unbroken: engine('the sim keeps the marked vehicle at 1 health or more while the owner\'s power runs (combat/unbroken.ts); the AI has nothing to decide'),
  mobilise: engine('the sim makes the free Levy batches of the marked producer while the owner\'s power runs (production/mobilise.ts); the AI has nothing to decide'),
  domeShield: engine('the sim soaks enemy fire aimed at the carrier\'s friends and stops missiles at the dome\'s surface by itself (combat/dome.ts); the AI has nothing to decide'),
  pointDefenseLaser: engine('the sim shoots down incoming missiles and shells by itself (combat/pointDefense.ts); the AI has nothing to decide'),
  wreck: engine('the sim leaves and removes wrecks on its own (scrap/index.ts); the AI treats a wreck as a neutral obstacle'),
  wreckOnDeath: engine('the sim leaves a wreck when the object dies (scrap/index.ts)'),
  plow: engine('the sim cuts the damage a shooter in the front arc does to a fitted Plow (combat/plow.ts); the AI buys it through the kit lists of its build order (scrapKits) and decides nothing more'),
  scrapGather: engine('an idle computer-player gatherer takes the nearest wreck with scrap by itself (scrap/index.ts); the AI sending gatherers and buying kits is step 5, docs/plans/2050-faction-identity.md section 12 hand-offs'),
  scrapKits: existing('the build order lists each kit-taking vehicle\'s kits in order, and the kits an enemy field calls forward (the anti-air kit against aircraft); a unit near a fitting place is fitted with the first it lacks, paid in scrap (doctrine/scrapKits.ts)'),
  campSnare: engine('the sim makes the free Snare Post beside a Ghost Cell Camp by itself when the Camp is finished (production/campSnare.ts); the AI has nothing to decide'),
  scrapSweep: engine('the sim takes scrap from every wreck beside the War Rig by itself (scrap/sweep.ts); the AI has nothing to decide'),
  wreckCover: engine('the sim sets and clears the cover condition of every infantry object by itself (scrap/cover.ts); the AI has nothing to decide'),
  wreckTow: existing('the Tinker wreck wall under the Ghost Cell general (doctrine/abilities.ts, towRule); the Bandit salvages the wreck with the most scrap to its Chop Shop for the yield, and rescues a disabled friendly (doctrine/salvage.ts). Towing itself is a player order (towWreck, releaseWreck; scrap/tow.ts)'),
  wreckGuise: engine('the sim covers and uncovers each Fray unit by itself (combat/wreckGuise.ts); the enemy AI skips a covered unit in perceives (doctrine/threat.ts)'),
  mirage: engine('the sim scans for the units to cover by itself (combat/wreckGuise.ts); the AI has nothing to decide'),
  scrapPrice: engine('production asks the scrap bank for the unit and takes no money (production/scrapPrice.ts); the Heap is named in no build order until a general gives it, so the AI buys it nowhere yet'),
  wreckRepair: engine('the sim heals the object beside a wreck and drains the wreck by itself (scrap/wreckRepair.ts); the AI has nothing to decide'),
  tickRestock: engine('the sim puts the next Tick aboard the Buzzard by itself (combat/tickRestock.ts); the Buzzard\'s throw is the Razor pass (doctrine/razor.ts)'),
  propagandaTower: existing('composition: support role (doctrine/composition.ts)'),
  // transports and garrisons
  'container.transport': existing('support: a wave loads its infantry and unloads short of the target; hurt infantry use a healing transport (doctrine/support.ts)'),
  'container.garrison': existing('support: idle home-guard infantry garrison the structures nearest an attack (doctrine/support.ts)'),
  'container.riderChange': existing('support: an empty rider vehicle takes the idle infantry whose weapon set hits hardest (doctrine/support.ts, riderDuty)'),
  'ai.flyingHarvester': existing("plan engine: harvesters (the supply truck machine on a flying harvester; the economy's harvesters() finds it by its harvester kind)"),
  brace: existing("the rule of the power it hosts: kneels while an enemy ground unit stands in the front arc and the team is not moving (abilities.ts, 'brace')"),
  blink: existing("the rule of the power it hosts: an escape below 40% health, and a jump into Override range (abilities.ts, 'blink')"),
  garrisonSurvive: engine(GARRISON_SURVIVE_AI),
  holdToClaim: existing(CLAIM_AI),
  ramCharge: existing(RAM_CHARGE_AI),
  unpack: existing(UNPACK_RULE),
  pack: existing(PACK_RULE),
  override: existing("the rule of the power it hosts: turns the most costly defence that two own units stand in the range of (abilities.ts, 'override')"),
  tether: existing("the rules of the powers it hosts: the harpoon (harpoon.ts) and the Yank (vesper.ts); an `auto` tether (the Snare Post) pins by itself"),
  flashover: existing(FLASHOVER_AI),
  auditMark: existing(AUDIT_AI),
  silence: existing(HUSH_AI),
  eatWreck: existing(EAT_WRECK_AI),
  resurrect: existing(RESURRECT_AI),
  latch: existing("doctrine pass: a Tick, idle or marching with its wave, is sent at the most valuable enemy ground vehicle (500 or more) in reach that the enter verdict accepts (latch.ts)"),
  launchPassenger: existing(LAUNCH_AI),
  recall: existing("the rule of the power it hosts: puts the carried infantry out at the nearest own Muster Point when they are badly hurt (abilities.ts, 'recall')"),
  projector: existing("the rule of the power it hosts: raises the wall when two enemy ground vehicles are in the front arc and in range, while the team holds (abilities.ts, 'projector')"),
  perch: existing("the rule of the power it hosts: lands an idle Mantis, or an engaged one with no enemy anti-air near its perched range (abilities.ts, 'perch')"),
  lineRun: existing("the rule of the power it hosts: the best of three lines through the richest enemy clusters, flown when its score is at least 2000 (abilities.ts, 'lineRun')"),
  bore: existing("the rule of the power it hosts: the Deep Bore's line through the richest enemy structures (doctrine/deepBore.ts)"),
  meshReload: existing("a Shrike that has run dry in the air flies to the nearest own Mesh node, where the sim reloads it a round every 5 seconds, and goes back to its team's order once half its clip is back (abilities.ts, 'meshRefill')"),
  poweredWeaponMode: existing('the rule of the power it hosts (doctrine/highDraw.ts); the grid sheds it automatically if power falls short'),
  weaponMode: existing('the rule of the power it hosts (doctrine/flakMode.ts)'),
  overwatch: existing("the rule of the power it hosts: on while an enemy aircraft or vehicle is near and no other ground foe is in range (abilities.ts, 'overwatch')"),
  shield: engine('a unit property: the sim absorbs weapon damage in the pool and refills it by itself (combat/shield.ts); the AI has nothing to decide'),
  crushBlade: engine('the sim crushes the walls, tank traps and wrecks in front of the Anvil (crush/blade.ts); the AI never decides it'),
  exchange: engine('the sim pays the owner every 10 seconds for the power surplus the Drop Pad converts, every second for the scrap the Chop Shop sells while its toggle is on and every 10 seconds for each Reactor leased (supply/exchange/); the AI decides only whether to build them, by its build order; the Sell Scrap toggle is the sellScrap row and the Lease Power toggle the gridLease row'),
  loiter: engine('the munition a Shade strike makes looks for an enemy ground unit within 150 by itself and dives on the nearest the owner sees, or is gone after 20 seconds (combat/loiter.ts); the AI has nothing to decide'),
  pierce: engine('a weapon property: the shot goes on through a line of enemies by itself (combat/lineHit.ts); the AI has nothing to decide'),
  chain: engine('a weapon property: the beam jumps between enemy aircraft by itself (combat/lineHit.ts); the AI has nothing to decide'),
  'ai.cargoLifter': existing("the economy's harvest: an AI-built supply flyer gathers boxes and delivers money like any harvester (economy.ts, harvesters(); ai-abilities scenario, supplyDelivered)"),
  'container.tunnel': skipped(),
  demoTrap: skipped(),
  // what an upgrade changes: the upgrade's own row is `upgrade:research` or `upgrade:gate`; it is bought for the worth of what it changes (purchases.ts)
  'upgrade.spawn': existing(UPGRADE_EFFECT),
  'upgrade.passengersFire': existing(UPGRADE_EFFECT),
  'upgrade.weaponBonus': existing(UPGRADE_EFFECT),
  'upgrade.locomotorSet': existing(UPGRADE_EFFECT),
  'upgrade.armorSet': existing(UPGRADE_EFFECT),
  'upgrade.ablativeLayer': existing(UPGRADE_EFFECT),
  'upgrade.unpausePower': existing(UPGRADE_EFFECT),
  'upgrade.maxHealth': existing(UPGRADE_EFFECT),
  'upgrade.speed': engine('a general\'s own tilt, granted at tick 0 (generals.json `speed`): the unit just moves at the new rate; the AI has nothing to decide'),
  'upgrade.modelCondition': existing(UPGRADE_EFFECT),
  'upgrade.experienceScalar': existing(UPGRADE_EFFECT),
  'upgrade.radar': existing(UPGRADE_EFFECT),
  'upgrade.replaceObject': existing(UPGRADE_EFFECT),
  'upgrade.stealth': existing(UPGRADE_EFFECT),
  'upgrade.grantScience': existing(UPGRADE_EFFECT),
  'upgrade.commandSet': existing(UPGRADE_EFFECT),
  'upgrade.weaponSet': existing(UPGRADE_EFFECT),
  // engine internals: no decision for the AI
  'body.structure': engine(ENGINE_BODY),
  'body.active': engine(ENGINE_BODY),
  'body.undead': engine(ENGINE_BODY),
  'body.immortal': engine(ENGINE_BODY),
  'death.destroy': engine(ENGINE_BODY),
  'death.fireWeapon': engine(ENGINE_BODY),
  'death.powerCompletion': engine(ENGINE_BODY),
  'death.rebuildHole': engine(ENGINE_BODY),
  'slowDeath.wreckBunker': engine(ENGINE_BODY),
  'slowDeath.blastMissile': engine(ENGINE_BODY),
  heightDie: engine(ENGINE_BODY),
  physics: engine(ENGINE_BODY),
  squish: engine(ENGINE_BODY),
  lifetime: engine(ENGINE_BODY),
  poisoned: engine(ENGINE_BODY),
  rebuildHole: engine(ENGINE_BODY),
  spawn: engine(ENGINE_BODY),
  periodicSpawn: engine(ENGINE_BODY),
  horde: engine(ENGINE_BODY),
  mobMemberSlaved: engine(ENGINE_BODY),
  slaved: engine(ENGINE_BODY),
  weaponBonus: engine(ENGINE_BODY),
  'crate.money': engine(ENGINE_BODY),
  autoDeposit: engine(ENGINE_BODY),
  'onCreate.veterancy': engine(ENGINE_CREATE),
  'onCreate.specialPower': engine(ENGINE_CREATE),
  'onCreate.grantUpgrade': engine(ENGINE_CREATE),
  'onCreate.supplyCenter': engine(ENGINE_CREATE),
  'onCreate.supplyWarehouse': engine(ENGINE_CREATE),
  'productionExit.default': engine(ENGINE_EXIT),
  'productionExit.queue': engine(ENGINE_EXIT),
  'productionExit.supplyCenter': engine(ENGINE_EXIT),
  parkingPlace: engine('airfield parking; the aircraft rules are R4'),
  generateMinefield: engine(ENGINE_BODY),
  minefield: engine(ENGINE_BODY),
  radar: engine('the minimap and fog the player sees; the AI reads the world directly'),
  'ai.basic': engine('the default object AI'),
  'ai.jet': engine('how an aircraft flies'),
  'ai.deliverPayload': engine('how a payload carrier flies'),
  'ai.deployStyle': engine('how a unit deploys'),
  'container.roofMount': engine(ENGINE_MOUNT),
  'container.rotorMount': engine(ENGINE_MOUNT),
  'container.parachute': engine('a paratrooper in the air'),
  gunshipOrbitDeployment: engine(ENGINE_RUNTIME),
  gunshipOrbit: engine(ENGINE_RUNTIME),
  blastMissile: engine(ENGINE_RUNTIME),
  missileLauncherBuilding: engine(ENGINE_RUNTIME),
  emp: engine(ENGINE_RUNTIME),
  spyVision: engine(ENGINE_RUNTIME),
  feedHijackPulse: engine(ENGINE_RUNTIME),
  assistedTargeting: engine('the receiving side of paint target'),
  'infiltrate.powerPlant': engine(ENGINE_TARGET),
  'infiltrate.militaryFactory': engine(ENGINE_TARGET),
  'infiltrate.commandCenter': engine(ENGINE_TARGET),
  'infiltrate.superweapon': engine(ENGINE_TARGET),
  'infiltrate.internetCenter': engine(ENGINE_TARGET),
  'infiltrate.fakeBuilding': engine(ENGINE_TARGET),
  'infiltrate.supplyCenter': engine(ENGINE_TARGET),
  'infiltrate.hijack': engine(ENGINE_TARGET),
};

/** Kind flags that are mechanics in themselves. Every other kind is a label and is not checked. */
const KINDS: Record<string, MechanicRule> = {
  fsFake: skipped(),
  defensiveWall: existing("plan engine: the build order's walls (a few segments beside the front defences, off the base's approaches; base/walls.ts)"),
  harvester: existing('plan engine: harvesters'),
  dozer: existing('plan engine: base building'),
  transport: existing('support: a wave transport loads, unloads short of the target (doctrine/support.ts)'),
};

/** What a science or an upgrade is used for. */
const PURCHASES: Record<string, MechanicRule> = {
  'science:power': existing('buys a science that unlocks a power'),
  'science:unit': existing('buys a science that unlocks a unit'),
  'science:upgrade': existing('buys a science that unlocks an upgrade'),
  'science:command': existing('buys a science that unlocks a command'),
  'science:prerequisite': existing('buys a science that leads to another'),
  'upgrade:research': existing('a research command buys it (doctrine/purchases.ts)'),
  'upgrade:gate': existing('an upgrade that another command or structure needs is worth what it opens (doctrine/purchases.ts)'),
};

/** The table. Keys are `power:<kind>`, `component:<type>`, `kind:<flag>`, `science:<use>` or `upgrade:<use>`. */
export const MECHANICS: Readonly<Record<string, MechanicRule>> = Object.freeze({
  ...Object.fromEntries(Object.entries(POWERS).map(([k, v]) => [`power:${k}`, v])),
  ...Object.fromEntries(Object.entries(COMPONENTS).map(([k, v]) => [`component:${k}`, v])),
  ...Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [`kind:${k}`, v])),
  ...PURCHASES,
});

/** The kind flags `kind:<flag>` that count as mechanics. */
export const MECHANIC_KINDS: ReadonlySet<string> = new Set(Object.keys(KINDS));

/** One phrase saying what the AI does about a mechanic, for the report. */
export function describeRule(r: MechanicRule | undefined): string {
  if (r === undefined) return 'UNKNOWN MECHANIC';
  switch (r.status) {
    case 'existing': return `used today: ${r.how}`;
    case 'planned': return `planned ${r.task}${r.note === undefined ? '' : `: ${r.note}`}`;
    case 'skipped': return `not used: skipped until ${r.until}`;
    case 'engine': return `not used: ${r.reason}`;
    case 'exempt': return `not used: exempt (${r.by}, ${r.on}) ${r.reason}`;
  }
}
