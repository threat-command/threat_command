import { field } from '@threat-command/formats';
import type { RawMap, Vfs } from '@threat-command/formats';
import type { MapV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagInfo, diagWarning } from '../diagnostics';
import { readIni } from '../ini/iniFiles';
import { DictView } from './dict';
import { parseColor } from './water';

/*
 * Players and teams (plan section 6.3). The SidesList of a map holds one dict per player (`playerName`, `playerFaction`,
 * `playerIsHuman`, `playerColor`, ...) plus each side's build list, and (v2+) one dict per team (`teamName`, `teamOwner`, ...).
 * Index 0 is the neutral player (empty name) in stock maps. Build lists and the other team keys are not imported.
 */

export interface FactionInfo {
  id: string;
  preferredColor: string | null;
  /** The template's `Side`, lower case (`civilian` for FactionCivilian); null without the key. The civilian player of a map is found through it (gen.map/2). */
  side: string | null;
}
/** Lowercase `PlayerTemplate` name -> ruleset faction id (`zh.<name>`) and its `PreferredColor`. */
export type FactionTable = ReadonlyMap<string, FactionInfo>;

export const hexRgb = (c: number): string => `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;

/** Reads `PlayerTemplate` names and `PreferredColor` from data/ini/playertemplate.ini. */
export async function loadFactionTable(vfs: Vfs): Promise<FactionTable> {
  const out = new Map<string, FactionInfo>();
  const doc = await readIni(vfs, 'data/ini/playertemplate.ini');
  if (!doc) return out;
  for (const b of doc.blocks) {
    if (b.type.toLowerCase() !== 'playertemplate' || b.args[0] === undefined) continue;
    const c = parseColor(field(b, 'PreferredColor')?.values ?? [], false);
    const preferredColor = c ? `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}` : null;
    const side = field(b, 'Side')?.values[0];
    out.set(b.args[0].toLowerCase(), { id: `zh.${b.args[0]}`, preferredColor, side: side === undefined ? null : side.toLowerCase() });
  }
  return out;
}

export interface PlayersResult {
  players: MapV0['players'];
  teams: MapV0['teams'];
  /** '#rrggbb' per player: explicit, else the faction's preferred colour, else white */
  playerColors: string[];
  /** lowercase team name -> index into `teams` */
  teamIndex: ReadonlyMap<string, number>;
  diagnostics: Diagnostic[];
}

export function convertPlayers(raw: RawMap, factions: FactionTable): PlayersResult {
  const diagnostics: Diagnostic[] = [];
  const players: MapV0['players'] = [];
  const playerColors: string[] = [];
  let buildItems = 0;
  for (const side of raw.sides) {
    const d = new DictView(side.dict);
    const name = d.string('playerName') ?? '';
    const factionName = d.string('playerFaction');
    const info = factionName === undefined || factionName === '' ? undefined : factions.get(factionName.toLowerCase());
    if (factionName !== undefined && factionName !== '' && !info) {
      diagnostics.push(diagWarning('unknown-faction', `player "${name}" names faction ${factionName}, which is not a PlayerTemplate`));
    }
    const explicit = d.int('playerColor');
    const color = explicit === undefined ? null : hexRgb(explicit);
    players.push({ name, faction: info ? info.id : null, human: d.bool('playerIsHuman') ?? false, color });
    playerColors.push(color ?? info?.preferredColor ?? '#ffffff');
    buildItems += side.buildList.length;
  }

  const teams: MapV0['teams'] = [];
  const teamIndex = new Map<string, number>();
  raw.teams.forEach((dict, i) => {
    const d = new DictView(dict);
    const name = d.string('teamName') ?? '';
    const owner = d.string('teamOwner') ?? '';
    let player = players.findIndex((p) => p.name.toLowerCase() === owner.toLowerCase());
    if (player < 0) {
      diagnostics.push(diagWarning('team-owner-unknown', `team ${i} "${name}" is owned by "${owner}", who is not a player; the neutral player (0) is used`));
      player = 0;
    }
    if (!teamIndex.has(name.toLowerCase())) teamIndex.set(name.toLowerCase(), teams.length);
    teams.push({ name, player });
  });
  if (players.length === 0) diagnostics.push(diagWarning('no-players', 'the map has no players'));
  diagnostics.push(diagInfo('sides-not-imported', `build lists (${buildItems} entries) and the team fields other than name and owner are not imported`));
  return { players, teams, playerColors, teamIndex, diagnostics };
}
