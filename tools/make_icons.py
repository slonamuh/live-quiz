"""Draws the icons of the self-study app (study/*.png). Run it only to change the design:
    python3 tools/make_icons.py        # needs: python3 -m pip install --user pillow
"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'study')
BLUE, WHITE, PALE, GREEN = '#2350b8', '#ffffff', '#c9d6f3', '#16804a'
N = 1024                                             # drawn large, then made smaller; the drawing stays in the
im = Image.new('RGB', (N, N), BLUE)                  # middle 80%, so a phone may cut the corners round
d = ImageDraw.Draw(im)
for k, y in enumerate((272, 442, 612)):              # three answer options, the last one chosen
    on = k == 2
    d.rounded_rectangle((222, y, 802, y + 130), 40, fill=WHITE if on else PALE)
    d.ellipse((248, y + 25, 328, y + 105), fill=GREEN if on else BLUE)
    d.rounded_rectangle((366, y + 50, 740 if on else 660, y + 80), 15, fill=BLUE)
d.line([(268, 678), (283, 694), (309, 662)], fill=WHITE, width=13, joint='curve')
for name, size in (('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180)):
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)
