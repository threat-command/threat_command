// The selection panel's health line, shared by the 2050 bar and the Zero Hour one.

/** "Health 12 / 324". Whatever is still alive reads at least 1: burn damage leaves fractions of a point, which rounding would show as 0. */
export const healthText = (health: number, maxHealth: number): string => `Health ${health > 0 ? Math.max(1, Math.round(health)) : 0} / ${Math.round(maxHealth)}`;
