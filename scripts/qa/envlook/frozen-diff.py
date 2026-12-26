"""Mean absolute difference per channel and the count of pixels differing by more than 8 levels, over the 3D area (the HUD rows are excluded) of two frozen frames."""
import sys
from PIL import Image, ImageChops

a = Image.open(sys.argv[1]).convert('RGB')
b = Image.open(sys.argv[2]).convert('RGB')
if a.size != b.size:
    sys.exit(f'sizes differ: {a.size} {b.size}')
w, h = a.size
box = (0, 0, w, int(h * 0.78))
d = ImageChops.difference(a.crop(box), b.crop(box))
px = list(d.getdata())
n = len(px)
mean = [sum(p[i] for p in px) / n for i in range(3)]
over = sum(1 for p in px if max(p) > 8)
exact = sum(1 for p in px if max(p) > 0)
print(f'mean abs diff r,g,b = {mean[0]:.3f} {mean[1]:.3f} {mean[2]:.3f}; pixels over 8 levels = {over}; pixels differing at all = {exact} of {n}')
