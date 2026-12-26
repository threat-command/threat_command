---
title: Hacking
order: 6
---

# Hacking

A hack takes one of an enemy's systems offline for a while, or takes a share of their cash. Hackers go inside your headquarters to run it: the {{rules:objects/u2050.CommandHub/label}} for Argent, the {{rules:objects/u2050.CommandBunker/label}} for the Kiln, the {{rules:objects/u2050.Hideout/label}} for the Fray and the {{rules:objects/u2050.Core/label}} for the Null Directive.

## Getting it

- Buy your faction's uplink upgrade first (the Null Directive's is {{rules:upgrades/u2050.Upgrade_HackUplink/label}}), for {{rules:upgrades/u2050.Upgrade_HackUplink/cost/money|money}}.
- Once it completes, the hack is ready to use. Its button shows on the building that runs it.

## How long it lasts

Each hacker inside adds {{rules:objects/u2050.Core/components/pw.Hack.0/config/secondsPerHacker}} s to the hack, up to {{rules:objects/u2050.Core/components/pw.Hack.0/config/maxSeconds}} s.

## What it can take

- One type of building: power, supply, production, defences or radar. That type stays offline for the hack's length.
- Or a share of the enemy's cash.

## Hacks against you

You get a warning when a hack starts against you, and it says what goes offline and for how long. Your headquarters sells one Firewall button with two steps. The first step makes hacks against you {{rules:objects/u2050.Core/components/pw.Hack.0/config/firewallPercentPerLevel|percent}} shorter; once you own it, the same button offers the second step, for another {{rules:objects/u2050.Core/components/pw.Hack.0/config/firewallPercentPerLevel|percent}} off. The second step cannot be bought first.

## Taps

A hacker can also Tap an enemy building: it goes inside, stays hidden, and drains that building. Every hacker can clear an enemy Tap, with no upgrade: send one beside the tapped building of yours, or keep it inside your headquarters for a Tap on the headquarters. A detector shows you which of your buildings are tapped. A hacker only clears Taps: a soldier hiding outside and shooting a building takes a detector to find and a weapon to kill.
