import sys
from PIL import Image, ImageChops
a = Image.open(sys.argv[1]).convert('RGB')
b = Image.open(sys.argv[2]).convert('RGB')


def region(name, box):
    d = ImageChops.difference(a.crop(box), b.crop(box))
    px = list(d.getdata())
    n = len(px)
    over = sum(1 for p in px if max(p) > int(__import__('os').environ.get('THR', '2')))
    print(f'{name:30s} box={box} pixels differing by more than THR levels: {over} of {n}; max {max(max(p) for p in px)}')


for spec in sys.argv[3:]:
    name, box = spec.split('=')
    region(name, tuple(int(v) for v in box.split(',')))
