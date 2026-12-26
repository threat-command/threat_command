// What the person is told when a power's run is cut (`specialPowerRunLost`): the shot is gone, not paused.

const SHOTS: Readonly<Record<string, string>> = { 'u2050.Power_DeepBore': 'Deep Bore' };

export const runLostText = (power: string): string => `${SHOTS[power] ?? 'Superweapon'} shot lost: its building was knocked out. It is recharging.`;
