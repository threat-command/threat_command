"""Break each measure in a scratch copy of metrics.py and show the test that catches it. Exit 1 if any mutant survives.

    python tools/mapstats/mutate.py        (from the repo root, with the mapstats venv)
"""
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = open(os.path.join(HERE, "metrics.py")).read()

MUTANTS = [
    ("four-way counted as T", "n4 = sum(1 for d in deg.values() if d == 4)", "n4 = 0"),
    ("intersection density ignores 5+", 'out["intersections_per_km2"] = (n3 + n4 + n5) / area_km2', 'out["intersections_per_km2"] = (n3 + n4) / area_km2 * 0.5'),
    ("dead ends not counted", "n1 = sum(1 for d in deg.values() if d == 1)", "n1 = 0"),
    ("entropy of a flat histogram", "ent = float(-(nz * np.log(nz)).sum())", "ent = math.log(2.0)"),
    ("grid alignment only checks one axis", "d2 = np.abs((b - th - 90.0 + 90.0) % 180.0 - 90.0)", "d2 = np.full_like(b, 999.0)"),
    ("grid alignment fixed at 0 degrees", "for th in np.arange(0.0, 90.0, 2.0):", "for th in np.arange(0.0, 1.0, 2.0):"),
    ("right angle band too narrow", "((g >= 75) & (g <= 105))", "((g >= 89.99) & (g <= 90.01) & (g > 1000))"),
    ("blocks keep faces on the window edge", "poly.area < 500.0 or poly.intersects(wedge)", "poly.area < 500.0"),
    ("block area in m2 not ha", "out.append(poly.area / 1e4)", "out.append(poly.area / 1e3)"),
    ("parallel spacing accepts any angle", "if diff <= tol_deg and d >= min_d:", "if d >= min_d:"),
    ("sinuosity is always 1", "sin.append(ln / chord)", "sin.append(1.0)"),
    ("no curvature", "out[\"curvature_deg_per_km\"] = sum(_turning(p.line) for p in net) / (total / 1000.0)", "out[\"curvature_deg_per_km\"] = 0.0"),
    ("alleys count as network", 'NETWORK_CLASSES = ("S1100", "S1200", "S1400", "S1500", "S1630", "S1640", "S1740")', 'NETWORK_CLASSES = ("S1100", "S1200", "S1400", "S1500", "S1630", "S1640", "S1740", "S1730")'),
    ("dead-end length share counts nothing", "dead_len += ln", "dead_len += 0.0"),
    ("cul-de-sacs not counted", "cds += 1", "cds += 0"),
    ("bridge runs counted per edge", "runs = len(comp_len)", "runs = len(br)"),
    ("bridge length run not summed", "comp_len[find(i)] = comp_len.get(find(i), 0.0) + p.line.length", "comp_len[find(i)] = p.line.length"),
    ("grade ignores the deck exclusion", "and not p.bridge]\n    grades", "]\n    grades"),
    ("grade uses terrain slope", "g = np.abs(np.diff(zs)) / step", "g = np.hypot(sample(gx, (xs[:-1] + xs[1:]) / 2, (ys[:-1] + ys[1:]) / 2), sample(gy, (xs[:-1] + xs[1:]) / 2, (ys[:-1] + ys[1:]) / 2))"),
    ("contour cosine uses the cross product's twin", "dirn = np.abs(sx * hx + sy * hy)", "dirn = np.abs(sx * hy - sy * hx)"),
    ("clip keeps the whole edge", "g = ls.intersection(rect)", "g = ls"),
]


def main() -> int:
    survivors = []
    for name, old, new in MUTANTS:
        if old not in SRC:
            print(f"STALE   {name}: pattern not found")
            survivors.append(name)
            continue
        with tempfile.TemporaryDirectory() as d:
            open(os.path.join(d, "metrics.py"), "w").write(SRC.replace(old, new, 1))
            env = dict(os.environ, MAPSTATS_SRC=d)
            r = subprocess.run([sys.executable, "-m", "pytest", os.path.join(HERE, "tests"), "-q", "-x", "--no-header", "-p", "no:cacheprovider"], env=env, capture_output=True, text=True)
            failed = [l.split("::")[1].split(" ")[0] for l in r.stdout.splitlines() if l.startswith("FAILED")]
            if r.returncode == 0:
                print(f"SURVIVED {name}")
                survivors.append(name)
            else:
                print(f"killed   {name}  <- {', '.join(failed) or 'error'}")
    print(f"{len(MUTANTS) - len(survivors)}/{len(MUTANTS)} killed")
    return 1 if survivors else 0


if __name__ == "__main__":
    sys.exit(main())
