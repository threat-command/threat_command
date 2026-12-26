// Synthetic `.wnd` text for the importer tests (no EA data).
const nine = (image: string): string => Array.from({ length: 9 }, (_, i) => `IMAGE: ${i === 0 ? image : 'NoImage'}, COLOR: 10 20 30 255, BORDERCOLOR: 1 2 3 4`).join(',\n');

export const WND_HEAD = `FILE_VERSION = 2;
STARTLAYOUTBLOCK
  LAYOUTINIT = Init;
  LAYOUTUPDATE = [None];
  LAYOUTSHUTDOWN = Shut;
ENDLAYOUTBLOCK
`;

export interface WinSpec {
  name: string; type: string; rect: [number, number, number, number]; style?: string; status?: string; text?: string; tooltip?: string; tooltipDelay?: number; image?: string;
  font?: string; header?: string; extra?: string; tail?: string;
}

export function wnd(s: WinSpec): string {
  return `WINDOW
  WINDOWTYPE = ${s.type};
  SCREENRECT = UPPERLEFT: ${s.rect[0]} ${s.rect[1]},
               BOTTOMRIGHT: ${s.rect[2]} ${s.rect[3]},
               CREATIONRESOLUTION: 800 600;
  NAME = "${s.name}";
  STATUS = ${s.status ?? 'ENABLED+SMOOTH_TEXT'};
  STYLE = ${s.style ?? s.type};
  SYSTEMCALLBACK = "Sys";
  INPUTCALLBACK = "[None]";
  TOOLTIPCALLBACK = "[None]";
  DRAWCALLBACK = "W3DNoDraw";
  FONT = ${s.font ?? 'NAME: "Arial", SIZE: 12, BOLD: 1'};
  HEADERTEMPLATE = "${s.header ?? '[None]'}";
  TOOLTIPDELAY = ${s.tooltipDelay ?? -1};
${s.text === undefined ? '' : `  TEXT = "${s.text}";\n`}${s.tooltip === undefined ? '' : `  TOOLTIPTEXT = "${s.tooltip}";\n`}  TEXTCOLOR = ENABLED:  1 2 3 4, ENABLEDBORDER:  5 6 7 8,
              DISABLED: 9 10 11 12, DISABLEDBORDER: 13 14 15 16,
              HILITE:   17 18 19 20, HILITEBORDER:   21 22 23 24;
  ENABLEDDRAWDATA = ${nine(s.image ?? 'NoImage')};
  DISABLEDDRAWDATA = ${nine('NoImage')};
  HILITEDRAWDATA = ${nine('NoImage')};
${s.extra ?? ''}  ${s.tail ?? 'END'}
`;
}
