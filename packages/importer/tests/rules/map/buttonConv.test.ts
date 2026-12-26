// gen.rules/6: the AI plan compiler writes a command button as its ruleset id (the sim's lookup adds no prefix), and only for the five actions whose rows say `button`.
import { describe, expect, it } from 'vitest';
import type { ScbParam } from '@threat-command/formats';
import { ACTION_BY_EA, convert } from '../../../src/rules/map/skirmishAi/vocabulary';
import type { ConvEnv } from '../../../src/rules/map/skirmishAi/vocabulary';

const param = (string: string): ScbParam => ({ type: 0, typeName: 'COMMANDBUTTON_ALL_ABILITIES', int: 0, real: 0, string, coord: null } as ScbParam);
const env = (command?: ConvEnv['command']): ConvEnv => ({
  listName: 'SkirmishX', objectLists: new Map(), object: () => undefined, upgrade: () => undefined, science: () => undefined, specialPower: () => undefined,
  faction: () => undefined, dead: () => undefined, ...(command === undefined ? {} : { command }),
});

describe('the button argument conversion', () => {
  it('gives the id the environment resolves it to', () => {
    expect(convert('button', param('Command_A'), env((n) => (n === 'Command_A' ? 'zh.Command_A' : undefined)))).toBe('zh.Command_A');
  });

  it('keeps the name as written when nothing resolves it, and before schema 6, when the environment has no resolver', () => {
    expect(convert('button', param('Command_A'), env(() => undefined))).toBe('Command_A');
    expect(convert('button', param('Command_A'), env())).toBe('Command_A');
  });

  it('is what the five button actions use, and a plain name stays a name for the others', () => {
    const buttons = [...ACTION_BY_EA.values()].filter((r) => r.args.some((a) => !('lit' in a) && a[1] === 'button')).map((r) => r.kind).sort();
    expect(buttons).toEqual(['skirmishWaitForCommandButtonAvailableAll', 'teamAllUseCommandButtonOnNearestObjectType', 'teamHuntWithCommandButton', 'teamPartialUseCommandButton', 'teamUseCommandButtonAbility']);
    expect(convert('name', param('Command_A'), env(() => 'zh.Command_A'))).toBe('Command_A');
  });
});
