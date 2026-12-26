/*
 * Lossless INI tree parser. Output shape:
 *   IniDocument.blocks = the top-level blocks of the file, in order.
 *   IniBlock.entries   = the block's fields and nested blocks interleaved in FILE ORDER. Order is
 *                        data: `AliasConditionState = X` is a field that belongs to the state block
 *                        before it, so reordering fields and blocks would change meaning.
 *
 * Nesting rule (reproduces the engine's schema-driven parser; plan section 3.3):
 *   - Lines are split on '\n'; text from ';' is a comment; separators are whitespace, control bytes and '='.
 *   - Blank lines are skipped. A line whose first token is `End` (any case) closes the innermost block.
 *   - At the top level every line opens a block: type = first token, args = the rest.
 *   - Inside a block a line opens a nested block when its first token is in `syntax.openersWithArgs`
 *     (Draw, Behavior, Body, ClientUpdate, ConditionState, TransitionState), or when it is a single token
 *     that is not in `syntax.singleTokenFields` (WeaponSet, DefaultConditionState, Turret, ...).
 *     Every other line is a field: key = first token, values = the rest.
 *   - A block still open at end of file is closed there with an `unterminated-block` error naming its start line.
 */
import { tokenizeIniLine } from './tokenize';
import { ZERO_HOUR_INI_SYNTAX } from './syntax';
import type { IniSyntax } from './syntax';

export interface IniField {
  readonly kind: 'field';
  readonly key: string;
  readonly values: readonly string[];
  readonly line: number;
}
export interface IniBlock {
  readonly kind: 'block';
  readonly type: string;
  readonly args: readonly string[];
  readonly line: number;
  readonly endLine: number;
  readonly entries: readonly IniEntry[];
}
export type IniEntry = IniField | IniBlock;
export interface IniDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
}
export interface IniDocument {
  readonly file: string;
  readonly blocks: readonly IniBlock[];
  readonly diagnostics: readonly IniDiagnostic[];
}

type MutableBlock = { -readonly [K in keyof IniBlock]: IniBlock[K] } & { entries: IniEntry[] };

export function parseIni(text: string, file: string, syntax: IniSyntax = ZERO_HOUR_INI_SYNTAX): IniDocument {
  const top: IniBlock[] = [];
  const diagnostics: IniDiagnostic[] = [];
  const stack: MutableBlock[] = [];
  const diag = (line: number, severity: IniDiagnostic['severity'], code: string, message: string): void => {
    diagnostics.push({ file, line, severity, code, message });
  };

  let lineNo = 0;
  let pos = 0;
  while (pos < text.length) {
    let nl = text.indexOf('\n', pos);
    if (nl === -1) nl = text.length;
    lineNo++;
    const tokens = tokenizeIniLine(text.slice(pos, nl));
    pos = nl + 1;
    if (tokens.length === 0) continue;

    const first = tokens[0]!;
    const lower = first.toLowerCase();
    const current = stack[stack.length - 1];

    if (lower === 'end') {
      if (!current) {
        diag(lineNo, 'warning', 'stray-end', 'End with no open block');
      } else {
        current.endLine = lineNo;
        stack.pop();
      }
      continue;
    }

    let opens: boolean;
    if (!current) {
      opens = true;
      if (syntax.topLevelTypes.size > 0 && !syntax.topLevelTypes.has(lower)) {
        diag(lineNo, 'warning', 'unknown-block-type', `unknown top-level block type "${first}"`);
      }
    } else {
      opens = syntax.openersWithArgs.has(lower) || (tokens.length === 1 && !syntax.singleTokenFields.has(lower));
    }

    if (opens) {
      const block: MutableBlock = { kind: 'block', type: first, args: tokens.slice(1), line: lineNo, endLine: lineNo, entries: [] };
      if (current) current.entries.push(block);
      else top.push(block);
      stack.push(block);
    } else {
      current!.entries.push({ kind: 'field', key: first, values: tokens.slice(1), line: lineNo });
    }
  }

  while (stack.length > 0) {
    const open = stack.pop()!;
    open.endLine = lineNo;
    diag(open.line, 'error', 'unterminated-block', `block "${[open.type, ...open.args].join(' ')}" starting at line ${open.line} is never closed by End`);
  }
  return { file, blocks: top, diagnostics };
}
