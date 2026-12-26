# RTS single-player campaign structure: patterns for "Threat Command"

Date: 2026-12-17. Scope: patterns only (structure, mission types, pacing, presentation, triggers, failure modes). No story, factions or IP from any game is proposed for reuse.

Method: fetched about 35 URLs (developer blogs, designer interviews, tool docs, and Wikipedia for mission counts). Wikipedia is secondary and is used only for counts and reception quotes. Developer statements are marked **[dev]**. Journalist or reviewer statements are marked **[press]**. Developer-sponsored copy is marked **[sponsored]**. Search-only leads that were not fetched are marked **[snippet]**.

## Summary

- **Structure:** The strongest pattern is a fixed narrative spine with optional or reordered missions between fixed beats (StarCraft II Wings of Liberty, Dawn of War II, Dark Crusade). Pure per-faction campaigns (Red Alert, Warcraft III, Age of Empires II) are the older norm. Four faction arcs of about 8 to 11 missions each is the scale recent RTS releases actually ship (Tempest Rising: 11 per campaign).
- **Mission variety:** Designers in the StarCraft II and Iron Harvest sources say each mission should be its own mini-game, with the same core UI. Hand-made variety is the main quality lever. Persistence between missions is usually one asset type (units, a fleet, or a meta-map), not several.
- **Presentation:** The cheapest cinematic approach with clear evidence is between-level hand-drawn black-and-white panels with voice (Homeworld). The most expensive is 20+ hand-animated in-engine cutscenes (Iron Harvest, about an hour of animation). Live-action FMV was cut-heavy in Tiberian Sun and carries storage and recording costs.
- **Triggers:** Event, condition, action model with a top-to-bottom run order (StarCraft II Galaxy). Dialog, variables, alliance changes, and unit creation are in the Galaxy docs; region entry and unit death are in community WC3 docs only. Timers, camera pan, cinematic mode and reveal were not confirmed in any fetched source.
- **Scope risk:** The sources repeatedly show campaigns taking longer than planned and dynamic systems failing (Company of Heroes 3, They Are Billions, Browder's "we frequently will throw out whole missions").

---

## 1. Structure: per-faction campaigns vs shared or converging story

### Pattern

Three models appear in the sources:

1. **Parallel per-faction campaigns that end separately.** Red Alert has Allied and Soviet campaigns with different endings. Warcraft III has four faction campaigns, each in a set chapter order, plus an optional prologue. Age of Empires II's base game has five campaigns, one per civilization. Age of Empires IV has seven (two DLC).
2. **One linear spine with a shared hub.** StarCraft II Wings of Liberty uses a Terran spine, with the briefing room replaced by an interactive battlecruiser. Heart of the Swarm uses the Leviathan as its hub. Legacy of the Void uses the Spear of Adun and a star-map style mission select.
3. **Spine with optional branching and a strategic layer.** Dawn of War II is "semi-linear": key events occur in a fixed order, and optional missions are randomized and player-ordered. Dark Crusade adds a Risk-like meta-map. They Are Billions uses a world map that reveals more missions as you clear them.

Designer position on linearity, from Browder (2009, pre-release): "There's definitely a beginning, a middle, and an end that you will experience that is linear." He said choices mainly affect secondary characters: "Like I said, the ending is the ending." [dev] (Game Informer, 2009, below.)

### Evidence

- Red Alert: two campaigns with separate endings; "the game has split routes for most missions," with the objective fixed and the layout changed. https://en.wikipedia.org/wiki/Command_%26_Conquer:_Red_Alert
- Warcraft III: four faction campaigns, each with a set chapter order; an optional tutorial prologue. https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos
- Age of Empires II: five base campaigns, "sorted numerically to distinguish difficulty." https://en.wikipedia.org/wiki/Age_of_Empires_II
- Age of Empires IV: seven single-player campaigns (two DLC); DLC campaigns are eight missions each. https://en.wikipedia.org/wiki/Age_of_Empires_IV
- StarCraft II WoL: 29 playable campaign missions, 26 in one playthrough; "non-linear," with the storyline still linear. https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty
- StarCraft II HotS: 20 missions plus seven evolution missions; hub on the Leviathan. https://en.wikipedia.org/wiki/StarCraft_II:_Heart_of_the_Swarm
- StarCraft II LotV: prologue of 3 missions; the main count is "an even number" and is not given. https://en.wikipedia.org/wiki/StarCraft_II:_Legacy_of_the_Void
- Browder on the linear spine: https://gameinformer.com/games/starcraft_ii_wings_of_liberty/b/pc/archive/2009/10/30/feature-lead-designer-dustin-browder-on-story-and-map-design-in-starcraft-ii **[dev]**
- Dawn of War II: "non-linear interplanetary campaign"; the community wiki says "semi-linear," with key events in fixed order and optional missions randomized. https://en.wikipedia.org/wiki/Dawn_of_War_II ; https://dawnofwar2.wiki.gg/wiki/Dawn_of_War_II/Campaign (community)
- Dark Crusade meta-map: "Risk-based strategic layer"; each round the player moves an army to an allied territory or attacks an enemy one; AI factions then take their turns. Attack transitions to real-time battle. https://en.wikipedia.org/wiki/Warhammer_40,000:_Dawn_of_War:_Dark_Crusade
- They Are Billions: "a big World Map where you'll be able to choose what kind of missions to play"; "Every mission accomplished will unlock new missions." https://numantiangames.com/News/2018-09-27-they-are-billions-update-campaign-development-i/ **[dev]**
- Company of Heroes 3 dynamic campaign: several options per move; the team describes the design as having to change because "designers can no longer rely on a known unit set." https://www.pcgamesn.com/company-of-heroes-3/dynamic-mission-design **[press]**

### Mission counts and playtime (approximate, as stated by each source)

| Game | Campaign shape | Missions stated | Playtime stated | Source |
|---|---|---|---|---|
| StarCraft II WoL | 3 races in trilogy; Terran spine, mission select | 29 (26 per playthrough) | none | Wikipedia (above) |
| StarCraft II HotS | Zerg, hub on Leviathan | 20 + 7 evolution | none | Wikipedia (above) |
| StarCraft II LotV | Protoss, Celestial Array select | "even number", not given | none | Wikipedia (above) |
| Red Alert (1996) | 2 sides, split routes | not in fetched text | none | Wikipedia (above) |
| Tiberian Sun | GDI and Nod, 3 theatres | not given | none | https://en.wikipedia.org/wiki/Command_%26_Conquer:_Tiberian_Sun |
| Homeworld | Kushan or Taiidan, one story | 16 levels | none | https://en.wikipedia.org/wiki/Homeworld |
| Total Annihilation | Arm and Core | 25 each | none | https://en.wikipedia.org/wiki/Total_Annihilation |
| Warcraft III | 4 faction campaigns, chapters | not given | none | Wikipedia (above) |
| Age of Empires II | 5 base campaigns | not given | none | Wikipedia (above) |
| Age of Empires IV | 7 campaigns | DLC: 8 each | none | Wikipedia (above) |
| Dawn of War II | semi-linear, campaign map | not found | none | community wiki (above) |
| Northgard | story campaign | 11 missions + 6 clans at launch | none | https://en.wikipedia.org/wiki/Northgard |
| Tempest Rising (2025) | 2 campaigns | 11 each (22 total) | none | https://www.gameshedge.com/interview-splitgate-ironworks/ **[dev]** |
| Tempest Rising, Veti DLC | 3rd faction | 11 | none | https://en.wikipedia.org/wiki/Tempest_Rising |
| They Are Billions | campaign on world map | 50 | 40 to 60 hours | https://numantiangames.com/News/2019-04-02-they-are-billions-update-campaign-development-iii/ **[dev]** |
| Iron Harvest | 3 faction campaigns | "over twenty" cutscenes, not mission count | ~1 hour of animation | https://kingart-games.com/article/43 **[dev]** |

Playtime is rarely stated. Only They Are Billions gives a figure, and that figure is the developer's own.

### Takeaway for a small team

- Four factions with a shared spine is a big campaign. Scope to about 8 to 11 missions per faction, which matches what Tempest Rising shipped and what Northgard launched with.
- Use one fixed spine per faction with a shared hub or finale. That gives convergence without writing four full branches. Dawn of War II's "fixed key beats, optional randomized missions" is the cheapest form of branching.
- Avoid a 50-mission campaign on a small team. They Are Billions shipped 50 but said the campaign was "much more time consuming than we anticipated" [dev, dev diary I].

---

## 2. Mission type variety and between-mission persistence

### Pattern

- **Base-build vs. commando/hero/fixed-army.** Dawn of War II removed base building from its campaign. The player picks four of six units per mission, with no base management or building capacity. It was praised for this. GameSpy praised "the removal of base building" (cited in the Wikipedia article). https://en.wikipedia.org/wiki/Dawn_of_War_II ; https://dawnofwar2.wiki.gg/wiki/Dawn_of_War_II/Campaign
- **Mission types in one campaign.** They Are Billions uses colony-building (survive days, collect colonists), swarm-attack (army hire and push), and tactical exploration missions with "only a handful of warriors" [dev]. https://numantiangames.com/News/2018-09-27-they-are-billions-update-campaign-development-i/
- **Defend, scripted, assassinate.** Dawn of War II's missions are typed as scripted, assassinate, and defend. The first defend mission is mandatory; most others are optional. https://dawnofwar2.wiki.gg/wiki/Dawn_of_War_II/Campaign (community wiki)
- **Timed missions.** Dawn of War II missions can expire, and the strategic asset they protect is lost [community wiki].
- **Stealth.** Not confirmed in any fetched source. Not used as evidence here.
- **Escort.** Not confirmed in any fetched source.
- **Mid-mission objective change.** Homeworld: "the mission's ultimate objective can change as the story unfolds" [Wikipedia Homeworld, citing the game]. https://en.wikipedia.org/wiki/Homeworld
- **Mission modifiers.** Warcraft III: "Missions use seamless quests instead of briefings. Main quests are required to advance... optional side quests are discovered during play." https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos
- **Designer rule: one mini-game per mission, same UI.** Browder: "We definitely try to create each mission as its own unique mini-game with its own unique mechanics." He also said: "We don't tend to go to places where you have to relearn the UI." And: "we don't want to do stuff like suddenly put you in first-person shooter mode." https://gameinformer.com/games/starcraft_ii_wings_of_liberty/b/pc/archive/2009/10/30/feature-lead-designer-dustin-browder-on-story-and-map-design-in-starcraft-ii **[dev, 2009 pre-release]**
- **Mission-level mechanics that change the fight.** WoL mentions lava that floods "every five minutes," and enemies that attack only at night [Wikipedia WoL; press summary of the game]. https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty

### Persistent upgrades and carry-over between missions

| Game | What carries | What resets | Source |
|---|---|---|---|
| StarCraft II WoL | Mercenary-style purchases with mission pay; campaign-only units | Units bought in a mission | Wikipedia WoL |
| Homeworld | The whole fleet between levels; difficulty scales with fleet size at level start | Mothership cannot move | Wikipedia Homeworld |
| Warcraft III | Heroes keep XP and grow to level 10; ultimate skill at level 6 | Items: not stated | Wikipedia WC3 |
| Dawn of War II | Units cannot die permanently; XP to level 20 carries | Nothing permanent lost | community wiki |
| Dark Crusade | Structures in a province persist; honour guards persist; garrisons | Research resets: "the player's researched technologies will not be carried over and must be reacquired" | Wikipedia Dark Crusade |
| They Are Billions | Colony progress and tech affect difficulty | Not described in fetched text | Numantian dev diary III |

### Branching and mission choice

- **StarCraft II WoL:** choice of mission on the Hyperion star map, with alternates. Browder: "There are a couple places where we demand that you make a choice." [dev]
- **Red Alert:** split routes; same objective, different map layout. [Wikipedia RA]
- **Tiberian Sun:** optional side missions that reduce difficulty later, through extra units or fewer enemy units. [Wikipedia TS]
- **Dawn of War II and Dark Crusade:** see section 1.

### Takeaway for a small team

- Pick one persistence channel and make it matter. Dark Crusade and Dawn of War II both show a small set of persistent things (units or provinces) is enough to feel like a campaign. Do not do both a fleet and a meta-map.
- For hand-made hero maps, make each map a distinct mechanic that uses the same controls. That is Browder's stated rule and it is cheap to build.
- Keep one spine of fixed beats. Optional missions give branching at a fraction of the cost.

---

## 3. Tech pacing, difficulty and bonus objectives

### Pattern

- **Introduce units by campaign progress.** Warcraft III opens each campaign with simple levels, reaches its first building mission after "one or two such levels," and ends on an "epic battle." The Night Elf campaign breaks this pattern. [Wikipedia WC3]
- **Tutorial as an in-campaign faction.** Tempest Rising's Veti campaign: "early campaign missions will serve as a tutorial for the faction," per the developer. https://www.gameshedge.com/interview-splitgate-ironworks/ (cites Slipgate's stated plan) **[dev, via press]**
- **Separate tutorial campaign.** Age of Empires II's William Wallace campaign is a tutorial; campaigns are sorted by difficulty. [Wikipedia AoE II]
- **Difficulty per mission, shown to the player.** They Are Billions shows mission difficulty as red skulls from 1 to 5. Colony development (researched tech) and play style also affect it. https://numantiangames.com/News/2019-04-02-they-are-billions-update-campaign-development-iii/ **[dev]**
- **Difficulty as a consequence of earlier choices.** Homeworld: testers found the game "much harder to play than it was for the developers"; choices in earlier levels could make later ones "very difficult to complete." [Wikipedia Homeworld, citing reviews]
- **Bonus objectives for skilled players.** Browder: "Research objectives and other bonus objectives serve that function." https://gameinformer.com/games/starcraft_ii_wings_of_liberty/b/pc/archive/2009/10/30/feature-lead-designer-dustin-browder-on-story-and-map-design-in-starcraft-ii **[dev]**
- **Campaign advantages for finished side objectives.** Tiberian Sun's side missions lower later difficulty. [Wikipedia TS]
- **Losing should still be satisfying.** Dawn of War II: Ebbert said the goal was for losing a mission to still feel satisfying. [search snippet from a GamesRadar result; article body not fetched]

### Takeaway for a small team

- Use the tech unlock schedule as the tutorial. Tie each new unit to a mission that needs it, and give the first two missions a tutorial job only.
- Show difficulty on the map or mission select, as They Are Billions does. This is cheap and reduces spikes.
- Bonus objectives are the cheapest challenge modifier. Make them reward something concrete (Tiberian Sun's later-mission easing).
- Playtest the difficulty curve on the earlier choices, since Homeworld's choices created a later cliff.

---

## 4. Presentation: briefings and cutscenes on a small budget

### Pattern and evidence

- **Full-motion video with live actors (expensive, dated).** Tiberian Sun used professional actors "for the first time." Recording began "when plot lines were not fully developed," and re-recording was avoided because it "would be too expensive and interfere with localisation schedules." Digitized video storage and network requirements "did not meet the demands." https://en.wikipedia.org/wiki/Command_%26_Conquer:_Tiberian_Sun (citing developer material)
- **FMV briefings gated by progress.** Red Alert: Retaliation has 19 exclusive briefing FMV clips; they play only when a theatre is started fresh or all its missions are complete. Otherwise a text briefing shows. https://en.wikipedia.org/wiki/Command_%26_Conquer:_Red_Alert
- **Hand-drawn panels between levels (cheap).** Homeworld: "Between each of the 16 levels is a hand-drawn, black-and-white cutscene with narrative voiceovers." Relic used the game engine rather than prerecorded video. https://en.wikipedia.org/wiki/Homeworld ; GamePro's reviewer praise is quoted in the same article [press].
- **In-engine seamless quests (cheap).** Warcraft III "uses seamless quests instead of briefings." Its cutscenes were praised: critics called them "most impressive feats of video rendering." https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos
- **Between-mission cinematics at high cost.** Iron Harvest: "over 20 cutscenes between missions, all in all close to an hour of animations," with "scenes of maybe one or two minutes." KING Art says: "we won't be using rendered CGI animations, but instead captured in-engine animations." Humanoids use motion capture; creatures and mechs are animated by hand. "A huge amount of work." https://kingart-games.com/article/43 **[dev, 2018-05-08]**
- **Interactive briefing room.** StarCraft II WoL replaced the briefing room with an interactive version of the battlecruiser Hyperion. https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty
- **Developer-sponsored claim, not verified.** Tempest Rising's sponsored piece says characters "address the camera" to explain each mission and calls the style "FMV-style storytelling." https://www.pcgamer.com/games/rts/classic-real-time-strategy-campaign-storytelling-golden-age-tempest-rising **[sponsored]**. Interactive briefings with dialogue options and cinematic cutscenes are described in a review [press, snippet].

### Source conflict resolved

A search summary described Iron Harvest's cutscenes as "CGI film animations." The KING Art dev blog says the opposite: "we won't be using rendered CGI animations, but instead captured in-engine animations." The dev blog is used here.

### Takeaway for a small team

- Use the Homeworld pattern: between-mission black-and-white panels with voice. It was praised by reviewers and is far cheaper than Iron Harvest's approach.
- Reserve in-engine cinematics for 2 or 3 key beats (the opening and finale). Iron Harvest's approach implies about an hour of animation for 20 cutscenes.
- Avoid live-action FMV unless a cast and budget are fixed up front. Tiberian Sun's record shows recording was started before the script was settled.
- Use the Warcraft III approach of "seamless quests" for objectives. It avoids a separate briefing screen per mission.

---

## 5. Engine features: triggers and scripting

### Pattern

The sources describe three trigger models.

**(a) StarCraft II Galaxy: event, condition, action.**
- "A trigger runs in order: events, then conditions, then actions." [s2editor-guides, search summary] https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/035_Events/
- "The trigger then proceeds from top to bottom, creating changes in the game." https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/035_Events/
- Events and actions come from a "library of events available to your current project." Built-in events come from the StarCraft trigger libraries; custom definitions can add more. https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/035_Events/

Named actions confirmed in the Galaxy docs: Text Message (subtitle), Create Dialog, Create Unit (Facing Angle), Play Sound, Show/Hide Dialog Item, Set Alliance, Remove Unit, Remove Behavior, Remove Inventory Item, and Set Variable. https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/034_Actions/

Confirmed UI event: Key Pressed. Map Initialization is called "Melee Initialization" in the same page. https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/035_Events/

**(b) Warcraft III World Editor: event with GUI actions and region checks.**
- Community sources describe "Unit - A unit Dies," which fires for any unit on the map; "Unit - A unit enters Region," with a matching "Leaves Region" event; and type filters such as Unit-type of (Entering unit). **[snippet only, not fetched]** https://www.hiveworkshop.com/threads/unit-dies-in-region.219652 and https://www.hiveworkshop.com/threads/units-enters-region.257239
- No built-in "unit dies in region" event exists. Workaround: check the position inside the "Unit Dies" trigger. **[community, not official]**
- The Wikipedia WC3 article says the World Editor is "powerful enough to allow modders to change almost any aspect of the game" but does not describe its trigger system. https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos

**(c) Red Alert 2 / Yuri's Revenge INI triggers.**
- Triggers live in a [Triggers] section. Each entry has a name (editor-only), a disabled flag, and a persistence setting. Actions that need a location reference a waypoint cell. https://modenc.renegadeprojects.com/Maps/Section:_Triggers ; search summary of the Ares docs [snippet].
- The Ares extension adds events such as "object disabled by EMP," and needs editor support. The English Ares page returned 404 when fetched; the zh-cn page was seen in search. [snippet]
- The fetched RA2 page does not list event and action names. The event list is not verified here.

### Primitive list: what the sources confirm

| Primitive | Status | Evidence |
|---|---|---|
| Area entered (region) | Confirmed in WC3 community docs | Hive Workshop snippet **[snippet]** |
| Unit killed | Confirmed in WC3 community docs | Hive Workshop snippet **[snippet]** |
| Dialog and subtitle | Confirmed | Galaxy Actions doc (Create Dialog, Text Message, Show/Hide Dialog Item) |
| Set variable | Confirmed | Galaxy Actions doc |
| Set alliance | Confirmed | Galaxy Actions doc |
| Spawn unit | Confirmed (single unit with facing) | Galaxy Actions doc (Create Unit, Facing Angle). Wave logic not confirmed |
| Remove unit / behavior / item | Confirmed | Galaxy Actions doc |
| Play sound | Confirmed | Galaxy Actions doc |
| Objective complete | Mission design in every source; trigger name not confirmed | Homeworld and WC3 Wikipedia |
| Timer | **Not confirmed** in any fetched source | — |
| Spawn wave (timed or conditional) | **Not confirmed** | — |
| Reveal (fog/map) | **Not confirmed** | — |
| Camera pan | **Not confirmed** (Galaxy Actions doc did not list it) | — |
| Cinematic mode | **Not confirmed** | — |
| Teams (RA2) | Named in PPM forum index, not fetched | **[snippet]** |

### Takeaway for a small team

- Use the Galaxy model: a trigger is one event, then conditions, then actions, run top to bottom. It is easy to author and to debug.
- Ship a small primitive set first: region entered, unit killed, timer, objective complete, dialog and subtitle, variable, spawn unit, remove unit, play sound, alliance. These are confirmed as useful in the sources above.
- Before committing to the rest of the list, check your own engine's documentation for timers, camera pan, cinematic mode and fog reveal. The sources here do not confirm them.

---

## 6. Known failure modes and what players praised

### Failure modes (with source)

- **Repetitive missions and recycled maps.** Dawn of War II: GameSpy said reused maps made "the missions feel pretty same-y by the end of the campaign," and 1UP criticized "the continual use of the same maps in single player." https://en.wikipedia.org/wiki/Dawn_of_War_II (citing reviews)
- **Generic defend missions.** PC Gamer's review reportedly notes generic defense missions recurring; the review text was truncated on fetch. [snippet only] https://pcgamer.com/games/rts/dawn-of-war-2-review-2009
- **Campaign with weak AI or few random elements.** Dark Crusade: some critics found the campaign "not particularly challenging" and cited "weak AI strategy and few random elements in skirmish missions." https://en.wikipedia.org/wiki/Warhammer_40,000:_Dawn_of_War:_Dark_Crusade (citing reviews)
- **Dynamic campaign too big.** Company of Heroes 3: the team's own headline, per PC Gamer: "We bit off more than we could chew." Subtitle: "Conceptually, it was great, but it was also quite broken." Speaker not named in the fetched text. Published 2026-09-16 per the fetched page. https://www.pcgamer.com/games/strategy/relic-thought-company-of-heroes-3s-ambitious-dynamic-campaign-would-eventually-come-together-but-it-didnt-we-bit-off-more-than-we-could-chew/ **[press, quoting Relic]**
- **Scope overrun.** They Are Billions: the campaign was "much more time consuming than we anticipated" [dev]. Vice criticized it for not doing "anything special with most of its map design" and not imposing "many novel constraints," per the search summary. https://numantiangames.com/News/2018-09-27-they-are-billions-update-campaign-development-i/ ; Vice piece [snippet].
- **Story disconnected from play.** Homeworld: Ryan called the single-player game "meager," and Keefer wrote that "the overall theme is the same: Kill the enemy." Eurogamer called the story "(mostly) engaging." https://en.wikipedia.org/wiki/Homeworld (citing reviews). Northgard: Fraser Brown (PC Gamer) wrote that it is "a surprising, elegant RTS that's laden with a very dull story." https://en.wikipedia.org/wiki/Northgard (citing PC Gamer)
- **Flat dialogue.** WoL: Eurogamer found the dialogue "flat" with characters "either clichéd, banal or both." https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty (citing reviews)
- **Shallow learning curve.** WoL: GameSpy said the single-player was "less inspiring, mostly because of the extremely shallow learning curve." https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty (citing reviews)
- **Early-mission urgency.** WoL: IGN said the early missions "lack the kind of urgency" expected from the story. https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty (citing reviews)
- **Single-race campaign.** WoL: PC World noted buyer dissatisfaction with the campaign being "limited to the Terran race." https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty (citing reviews)
- **Presentation sensitivity.** Warcraft III cut child villagers and panic sounds from one mission because "Both were considered too disturbing and turned off." https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos (quoting a designer)
- **Playtesting gap.** Homeworld testers found the game "much harder to play than it was for the developers." https://en.wikipedia.org/wiki/Homeworld

Tutorial length: no fetched source gave a complaint about an overlong tutorial. This is not confirmed.

### What players praised

- **Connected structure.** Homeworld reviewers praised how the connected missions turned "disconnected missions into 'chapters' of a continuous game." https://en.wikipedia.org/wiki/Homeworld (citing reviews)
- **Meta-map.** Dark Crusade: "non-linear single-player campaign" design was valued; the expansion won Computer Games Magazine's "Expansion of the Year." https://en.wikipedia.org/wiki/Warhammer_40,000:_Dawn_of_War:_Dark_Crusade
- **Removal of base building.** Dawn of War II was praised by GameSpy for this. https://en.wikipedia.org/wiki/Dawn_of_War_II
- **Diverse campaign.** StarCraft II HotS: GameSpot's 8/10 review praised a "fantastically diverse campaign." https://en.wikipedia.org/wiki/StarCraft_II:_Heart_of_the_Swarm (citing GameSpot)
- **Shorter, focused campaigns.** Age of Empires II: Computer and Video Games approved of the "shorter, more focused campaigns, compared to its predecessor." https://en.wikipedia.org/wiki/Age_of_Empires_II (citing CVG)
- **Historical narrative.** Age of Empires II: "even in slower sections of the campaign, the historical narrative helped maintain player interest." https://en.wikipedia.org/wiki/Age_of_Empires_II (citing Game Revolution)
- **Balance feel.** Age of Empires IV: the Washington Post praised the campaign balancing: "Every battle feels like it could tip any way at any moment." https://en.wikipedia.org/wiki/Age_of_Empires_IV (citing WaPo)
- **Cinematics.** Warcraft III: critics praised the cinematics as "most impressive feats of video rendering," and the campaign as avoiding stereotypes. https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos (citing critics)

---

## Copy / Don't copy

### Copy (patterns, not IP)

- Fixed narrative beats with optional or reordered missions between them (WoL, Dawn of War II).
- One mini-game mechanic per hero map, using the same core UI (Browder rule).
- A persistence channel that matters: units that cannot permanently die, or a persistent province/structure meta-map (Dawn of War II, Dark Crusade). Pick one.
- Connected chapters with a carried-over fleet or army (Homeworld).
- Black-and-white between-level panels with voice (Homeworld).
- In-engine seamless quests in place of separate briefings (Warcraft III).
- Difficulty shown on the mission select (They Are Billions skulls).
- Bonus objectives that ease later missions (Tiberian Sun side missions; Browder research objectives).
- Map that reveals progressively as missions clear (They Are Billions).
- Event, condition, action triggers, top to bottom (Galaxy model).
- A playable prototype in about two weeks, then a three to four month polish cycle, with heavy retuning. Browder's own schedule: "Playable is sometimes as little as two weeks"; "Good for Blizzard is often three to four months"; "We often retune, rewrite, and change missions five, six, seven, eight times." [dev, 2009]

### Don't copy

- A single-race or single-faction campaign that buyers resent (WoL, per PC World).
- Recycled maps and repeated generic defend missions (Dawn of War II).
- Dynamic campaign systems with many moving parts before they are tested (Company of Heroes 3, per Relic's own headline).
- Early live-action FMV with professional actors before the script is locked (Tiberian Sun).
- Hand-animated in-engine cutscene volume on a small team (Iron Harvest: over 20 cutscenes, about an hour of animation).
- Choices in early missions that silently make later missions very hard (Homeworld).
- Story-first narrative that the mission design does not reflect (Homeworld, Northgard reviews).
- A 50-mission campaign on a small team without a dated plan (They Are Billions).
- Any specific story, character, faction, unit name, or setting from the reviewed games. None is proposed here.

---

## Gaps and confidence

- **Primary sources:** Browder (2009 Game Informer), Iron Harvest (2018 KING Art dev blog), They Are Billions (2018 and 2019 dev diaries), Northgard (Vidal, Game Developer 2017), Galaxy editor docs, Tempest Rising (GamesHedge, Casteel, 2025). These carry most of the weight.
- **Secondary:** Wikipedia for counts and reception quotes (cites reviews, not fetched individually).
- **Not reached:** GDC Vault talks (Browder GDC 2011 talk not transcribed; a search-summary claim of "12 missions per race" was not verified and is not used). Company of Heroes Designer Diary 7 returned 403. Gaming Nexus Dawn of War II postmortem interview returned an empty page. GameSpot Dark Crusade review and GameSpot "state of the strategy genre" returned 403. Supreme Commander: only a disambiguation page was returned, so no data is included.
- **Not confirmed:** tutorial-length complaints, timer, camera pan, cinematic mode, reveal and spawn-wave trigger primitives, mission counts for Legacy of the Void, Red Alert and Tiberian Sun, and playtime for almost every game except They Are Billions.
- **Date caveat:** Browder's Wings of Liberty interview is a 2009 pre-release source. Iron Harvest is a 2018 pre-release dev blog. Tempest Rising's 11-missions figure is from a March 2025 interview.
- **Conflicts:** Iron Harvest's cutscene method (CGI vs in-engine) resolved in favor of the developer's blog. They Are Billions campaign length: the dev diary says 40 to 60 hours; a search snippet said 60 to 80 hours, which the dev diary does not support, so 40 to 60 is used.

## Sources (fetched unless marked)

Developer and designer primary:
- https://gameinformer.com/games/starcraft_ii_wings_of_liberty/b/pc/archive/2009/10/30/feature-lead-designer-dustin-browder-on-story-and-map-design-in-starcraft-ii
- https://www.gamedeveloper.com/design/crafting-the-multiple-victory-states-of-the-rts-i-northgard-i-
- https://www.gamedeveloper.com/business/the-design-of-i-starcraft-ii-i- (no campaign content)
- https://www.gamedeveloper.com/game-platforms/gdc-2011-strategy-game-veterans-look-at-the-genre-s-biggest-challenges
- https://kingart-games.com/article/43
- https://numantiangames.com/News/2018-09-27-they-are-billions-update-campaign-development-i/
- https://numantiangames.com/News/2019-04-02-they-are-billions-update-campaign-development-iii/
- https://www.gameshedge.com/interview-splitgate-ironworks/
- https://www.gamewatcher.com/tempest-rising-creative-director-frederik-schreiber-slipgate-ironworks-interview-highlights
- https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/035_Events/
- https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/034_Actions/
- https://modenc.renegadeprojects.com/Maps/Section:_Triggers

Press and community:
- https://www.pcgamesn.com/company-of-heroes-3/dynamic-mission-design
- https://www.pcgamer.com/games/strategy/relic-thought-company-of-heroes-3s-ambitious-dynamic-campaign-would-eventually-come-together-but-it-didnt-we-bit-off-more-than-we-could-chew/
- https://www.pcgamer.com/games/rts/classic-real-time-strategy-campaign-storytelling-golden-age-tempest-rising (sponsored)
- https://dawnofwar2.wiki.gg/wiki/Dawn_of_War_II/Campaign (community)

Wikipedia (mission counts and reception quotes; secondary):
- https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty
- https://en.wikipedia.org/wiki/StarCraft_II:_Heart_of_the_Swarm
- https://en.wikipedia.org/wiki/StarCraft_II:_Legacy_of_the_Void
- https://en.wikipedia.org/wiki/Command_%26_Conquer:_Red_Alert
- https://en.wikipedia.org/wiki/Command_%26_Conquer:_Tiberian_Sun
- https://en.wikipedia.org/wiki/Homeworld
- https://en.wikipedia.org/wiki/Dawn_of_War_II
- https://en.wikipedia.org/wiki/Warhammer_40,000:_Dawn_of_War:_Dark_Crusade
- https://en.wikipedia.org/wiki/Iron_Harvest
- https://en.wikipedia.org/wiki/Tempest_Rising
- https://en.wikipedia.org/wiki/Northgard
- https://en.wikipedia.org/wiki/Total_Annihilation
- https://en.wikipedia.org/wiki/Age_of_Empires_IV
- https://en.wikipedia.org/wiki/Age_of_Empires_II
- https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos
- https://en.wikipedia.org/wiki/They_Are_Billions
- https://en.wikipedia.org/wiki/Mindustry (no campaign detail beyond sector capture)

Search-only leads (not fetched): https://www.hiveworkshop.com/threads/unit-dies-in-region.219652 ; https://www.hiveworkshop.com/threads/units-enters-region.257239 ; https://vice.com/en_us/article/qv7my5/they-are-billions-gets-the-single-player-campaign-nobody-needed ; https://ares-docs.readthedocs.io/zh-cn/latest/new/triggerevents.html
