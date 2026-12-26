// `INI::parseCoord3D`: `X:1.5 Y:-2 Z:0`, with or without a space after each colon. Shared by the Milestone 5 mappers
// (production exits, creation list offsets, ...).
import type { IniField } from '@threat-command/formats';
import type { MapContext, Point3 } from '../contracts';
import { report } from './reader';
import type { Where } from './reader';
import { scanReal } from './tokens';

const COORD3 = /^X:\s*(\S+)\s+Y:\s*(\S+)\s+Z:\s*(\S+)$/i;

/** The point a field spells; `def` when the field is absent; an unreadable field reports and gives `def`. */
export function coord3(f: IniField | undefined, def: Point3, ctx: MapContext, w: Where): Point3 {
  if (!f) return { ...def };
  const m = COORD3.exec(f.values.join(' '));
  const x = m ? scanReal(m[1]) : undefined;
  const y = m ? scanReal(m[2]) : undefined;
  const z = m ? scanReal(m[3]) : undefined;
  if (x === undefined || y === undefined || z === undefined) {
    report(ctx, w, 'error', 'bad-value', `${f.key} = ${f.values.join(' ')} is not X:n Y:n Z:n`);
    return { ...def };
  }
  return { x, y, z };
}
