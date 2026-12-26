"""glb_teammask.py: the team mask of a generated model whose orange came out pale and whose vents spill amber.
Run: python3 -m unittest tools/skin-art/test_glb_teammask.py"""
import os, sys, unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb_teammask import remask

# 64 px patches side by side, colours read from the Crucible's map
PATCHES = {'team orange': (228, 108, 60), 'pale team orange': (250, 178, 150), 'hazard yellow': (176, 138, 52), 'warm steel': (150, 128, 112), 'grey': (90, 88, 84), 'vent': (229, 227, 179), 'amber spill': (120, 70, 28), 'far amber': (120, 70, 28)}
KILN = {'hue_hi': [30, 36], 'hue_lo': [4, 10], 'pale': {'sat': [0.17, 0.25], 'value': [0.68, 0.78], 'hue_hi': [26, 32]}, 'glow_gap': 28 * 8}   # a 512 px map: 28 texels of it


class TeamMask(unittest.TestCase):
    def setUp(self):
        self.rgb = np.concatenate([np.full((64, 64, 3), c, np.float32) for c in PATCHES.values()], axis=1) / 255
        self.glow = np.zeros_like(self.rgb); i = list(PATCHES).index('vent'); self.glow[:, 64 * i:64 * (i + 1)] = 1

    def score(self, glow, **opt):
        m = remask(self.rgb, glow, {**KILN, **opt}); return {n: float(m[20:44, 64 * i + 8:64 * i + 24].mean()) for i, n in enumerate(PATCHES)}

    def test_pale_paint_is_team_paint_and_stripes_steel_and_spill_are_not(self):
        got = self.score(self.glow)
        for n in ('team orange', 'pale team orange'): self.assertGreater(got[n], 0.95, n)
        for n in ('hazard yellow', 'warm steel', 'grey', 'vent', 'amber spill'): self.assertLess(got[n], 0.05, n)

    def test_the_same_amber_away_from_a_glow_stays(self):
        self.assertGreater(self.score(self.glow)['far amber'], 0.5); self.assertGreater(self.score(None)['amber spill'], 0.5)


if __name__ == '__main__': unittest.main()
