# 2050 AI difficulty ladder (2026-11-20)

Baseline at 8f6c49b6 (mirror matches, AI v AI, 96 games each): Hard beat Medium 52.2% (n=90); Medium beat Easy only 38.6% (n=88); Null Directive Easy beat Medium 19-1.

## Why

- The three levels differ only in script pacing (`tools/content/archetypes/defaults.json` `ai`: escalation seconds, wave level, launch period, gatherers). Income is the same whatever the gatherer count (the supply caps it), so gatherers do nothing.
- In AI v AI an early attacker feeds its units into the other side's defences. Null Directive and Kiln Medium waves died against a patient Easy (Easy killed 178 units for 110 lost). Faster pacing for Hard did not help either: 7 s escalation and 3 gatherers made Argent Hard lose 11 of 12.
- Team size (1.5x for Hard) moved Hard only to about 60%, within the noise of 12 games per faction.
- A combat and build-speed handicap on the AI is monotone and tunable: 1.05 gave 56%, 1.1 gave 85%, 1.2 gave 96% for Hard (all three factors together).

## What changed

- `AI_LEVEL_ASSIST` (`packages/sim/src/aiplayer/levels.ts`): Hard x1.08 build speed, armour and damage; Easy x0.9 of the same (factors below 1 are plain multipliers in the sim); Medium none. Applied only by the 2050 start paths (`aiAssistFor` in the game, `setupAiMatch` in the balance harness), so Zero Hour and every scenario hash as before.
- Easy's first attack is later: `waveAt.easy` 5 to 8 (the wave flag rises at 160 s of escalation, was 100 s). Easy already built 70% teams in the game (`SMALL_TEAM_PCT`); the harness now does the same, so its Easy plays as the game's does.
- Hard and Medium scripts are unchanged.

## Results (reduced ladder: seeds 1 to 3, maps gen-S-1..3, both starts, 18 games per faction)

| ladder | stronger side wins | Argent | Fray | Kiln | Null Directive |
|---|---|---|---|---|---|
| Hard v Medium | 69.6% (n=69) | 66.7% | 77.8% | 66.7% | 66.7% |
| Medium v Easy | 76.8% (n=69) | 94.4% | 100% | 55.6% | 53.3% (Easy won 7 of 15, was 19 of 20) |

Kiln and Null Directive stay close at Medium v Easy: their games mostly stall into long defensive stand-offs, and a bigger Easy penalty (0.85) did not move them. Confirm with the full run:
`npm run balance -- --pairings Argent-Argent,Kiln-Kiln,Fray-Fray,NullDirective-NullDirective --sides hard:normal --starts both --seeds 4 --jobs 3` and the same with `--sides normal:easy`.
