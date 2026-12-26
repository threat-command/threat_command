import sys
from PIL import Image, ImageDraw
d, spot = sys.argv[1], sys.argv[2]
names = sys.argv[3].split(',')
ims = [Image.open(f'{d}/{spot}-{n}.png').convert('RGB').crop((0, 0, 1600, 710)).resize((800, 355), Image.LANCZOS) for n in names]
sheet = Image.new('RGB', (1600, 710 * len(names) // 2 // 1 if False else 710))
sheet = Image.new('RGB', (1600, 355 * ((len(ims) + 1) // 2)))
for i, im in enumerate(ims):
    dr = ImageDraw.Draw(im); dr.rectangle((0, 0, 90, 16), fill=(0, 0, 0)); dr.text((4, 2), names[i], fill=(255, 255, 0))
    sheet.paste(im, ((i % 2) * 800, (i // 2) * 355))
sheet.save(f'{d}/sheet-{spot}.png')
