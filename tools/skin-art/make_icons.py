#!/usr/bin/env python3
"""512 px build-button / portrait masters from the concept renders (unit asset contract, "Icons").

    python3 tools/skin-art/make_icons.py [faction ...]     # default: argent kiln fray

For each docs/skins/2050/<faction>/art/<slug>.webp: trim the studio backdrop (fuzzy match to the corner colour), square
the subject's box around its centre with a 6% margin, keep it inside the image, and write a 512 px WebP to
docs/skins/2050/<faction>/icon512/<slug>.webp. The 256 px icons in icon/ are left as they are.
"""
import os, subprocess, sys

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

def box(path):
    """The subject's bounding box: everything that differs from the backdrop by more than the fuzz."""
    out = subprocess.run(['magick', path, '-fuzz', '18%', '-trim', '-format', '%w %h %X %Y %[fx:page.width] %[fx:page.height]', 'info:'],
                         capture_output=True, text=True, check=True).stdout.split()
    w, h, x, y, W, H = (int(float(v)) for v in out)
    return w, h, x, y, W, H

def icon(src, dst, size=512, margin=0.06):
    w, h, x, y, W, H = box(src)
    side = int(max(w, h) * (1 + 2 * margin)); side = min(side, W, H)
    cx, cy = x + w / 2, y + h / 2
    left = int(min(max(cx - side / 2, 0), W - side)); top = int(min(max(cy - side / 2, 0), H - side))
    subprocess.run(['magick', src, '-crop', f'{side}x{side}+{left}+{top}', '+repage', '-resize', f'{size}x{size}',
                    '-quality', '90', dst], check=True)
    return side

if __name__ == '__main__':
    for fac in sys.argv[1:] or ['argent', 'kiln', 'fray']:
        art = os.path.join(REPO, 'docs', 'skins', '2050', fac, 'art'); out = os.path.join(REPO, 'docs', 'skins', '2050', fac, 'icon512')
        os.makedirs(out, exist_ok=True); n = 0
        for f in sorted(os.listdir(art)):
            if f.endswith('.webp'): icon(os.path.join(art, f), os.path.join(out, f)); n += 1
        print(fac, n, 'icons')
