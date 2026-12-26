---
title: Power
order: 5
---

# Power

Buildings and units use power. The Power used meter in the command bar, beside your cash, shows how much you use against how much you make. A {{rules:objects/u2050.FusionPlant/label}} makes {{rules:objects/u2050.FusionPlant/energy/production}} power.

## When you run short

When you use more power than you make, the bar turns red and your base slows down: production runs slower until power catches up.

Factions without brown-out tiers also lose the buildings that need power, such as the Argent {{rules:objects/u2050.RailBattery/label}}, and the radar goes dark. Power coming back restores all of it. Nothing is destroyed.

## Brown-out tiers

The {{rules:factions/u2050.FactionNullDirective/label}} has tiers. The tier depends on the shortfall, which is what you use minus what you make.

- **First tier:** any shortfall. Production slows, and the radar stays on.
- **Second tier:** a shortfall of {{rules:factions/u2050.FactionNullDirective/brownoutTiers/fireDeficit}} or more. Your units fire slower.
- **Third tier:** a shortfall of {{rules:factions/u2050.FactionNullDirective/brownoutTiers/offlineDeficit}} or more. Buildings that need power go offline, including the {{rules:objects/u2050.Sentinel/label}}, and the radar goes dark.

The two higher tiers end the moment the shortfall ends.
