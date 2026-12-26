"""Unit tests on synthetic geometry. Expected values are hard-coded from the geometry, never derived from the code under test."""
import math
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.environ.get("MAPSTATS_SRC", os.path.join(os.path.dirname(__file__), "..")))
import metrics as M  # noqa: E402

TILE = (0.0, 0.0, 1000.0, 1000.0)


def grid_edges(pitch=100.0, offset=50.0, lo=-1500.0, hi=2500.0, rot=0.0, mtfcc="S1400"):
    """Lines every `pitch` metres both ways, cut into one edge per block side (so nodes are shared)."""
    ks = np.arange(offset + math.floor((lo - offset) / pitch) * pitch, hi, pitch)
    edges = []
    for a in ks:
        for b0, b1 in zip(ks[:-1], ks[1:]):
            edges.append(M.Edge(np.array([[a, b0], [a, b1]]), mtfcc))
            edges.append(M.Edge(np.array([[b0, a], [b1, a]]), mtfcc))
    if rot:
        c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        R = np.array([[c, -s], [s, c]])
        cen = np.array([500.0, 500.0])
        edges = [M.Edge((e.coords - cen) @ R.T + cen, e.mtfcc) for e in edges]
    return M.snap_ids(edges)


def cul_de_sac_tree(n=10, spur=80.0):
    """A straight spine through the tile with a dead-end spur on each side every 100 m."""
    edges = []
    xs = [50.0 + 100.0 * i for i in range(n)]
    pts = [(-500.0, 500.0)] + [(x, 500.0) for x in xs] + [(1500.0, 500.0)]
    for p, q in zip(pts[:-1], pts[1:]):
        edges.append(M.Edge(np.array([p, q]), "S1400"))
    for x in xs:
        edges.append(M.Edge(np.array([[x, 500.0], [x, 500.0 + spur]]), "S1400"))
        edges.append(M.Edge(np.array([[x, 500.0], [x, 500.0 - spur]]), "S1400"))
    return M.snap_ids(edges)


def m(edges):
    return M.tile_metrics(edges, TILE)


def test_grid_counts_and_degree_mix():
    r = m(grid_edges())
    assert r["intersections_per_km2"] == pytest.approx(100.0, abs=0.5)  # 10 x 10 four-way nodes in 1 km2
    assert r["degree_mix"]["four_way"] == pytest.approx(1.0, abs=0.02)
    assert r["dead_end_node_share"] == pytest.approx(0.0, abs=0.01)
    assert r["network_km_per_km2"] == pytest.approx(20.0, abs=0.1)  # 20 lines x 1 km


def test_grid_is_ordered_and_right_angled():
    r = m(grid_edges())
    assert r["orientation_order"] > 0.97
    assert r["grid_alignment"] > 0.99
    assert r["junction_right_share"] == pytest.approx(1.0, abs=0.001)
    assert r["junction_acute_share"] == 0.0


def test_rotated_grid_stays_a_grid_but_axes_move():
    r = m(grid_edges(rot=33.0))
    assert r["grid_alignment"] > 0.97  # the best rotation is found, not assumed 0
    assert r["junction_right_share"] > 0.99


def test_random_directions_are_not_a_grid():
    rng = np.random.default_rng(1)
    edges = []
    for _ in range(120):
        c = rng.uniform(0, 1000, 2)
        a = rng.uniform(0, math.pi)
        d = np.array([math.sin(a), math.cos(a)]) * 200
        edges.append(M.Edge(np.array([c - d, c + d]), "S1400"))
    r = m(M.snap_ids(edges))
    assert r["orientation_order"] < 0.3
    assert r["grid_alignment"] < 0.6


def test_blocks_and_spacing_of_a_100m_grid():
    r = m(grid_edges())
    b = r["block_ha"]
    assert len(b) == 81  # block centres at 100..900 m each way
    assert np.median(b) == pytest.approx(1.0, abs=0.01)  # 100 m x 100 m = 1 ha
    assert np.median(r["parallel_spacing_m"]) == pytest.approx(100.0, abs=1.0)


def test_blocks_scale_with_pitch():
    r = m(grid_edges(pitch=200.0))
    assert np.median(r["block_ha"]) == pytest.approx(4.0, abs=0.05)
    assert np.median(r["parallel_spacing_m"]) == pytest.approx(200.0, abs=1.0)


def test_cul_de_sac_tree():
    r = m(cul_de_sac_tree())
    assert r["degree_mix"]["dead_end"] == pytest.approx(20 / 30, abs=0.01)  # 20 spur ends, 10 four-way nodes (spine + a spur each side)
    assert r["degree_mix"]["four_way"] == pytest.approx(10 / 30, abs=0.01)
    assert r["degree_mix"]["T"] == 0.0
    assert r["dead_end_node_share"] == pytest.approx(20 / 30, abs=0.01)
    assert r["cul_de_sac_per_km2"] == pytest.approx(20.0, abs=0.1)
    # spurs: 20 x 80 m = 1600 m of 1000 m spine + 1600 m
    assert r["dead_end_length_share"] == pytest.approx(1600.0 / 2600.0, abs=0.01)
    assert r["block_ha"] == []  # a tree closes no block


def test_sinuosity_and_curvature():
    straight = M.snap_ids([M.Edge(np.array([[0.0, 500.0], [1000.0, 500.0]]))])
    xs = np.linspace(0, 1000, 201)
    wavy = M.snap_ids([M.Edge(np.column_stack([xs, 500 + 60 * np.sin(xs / 1000 * 4 * math.pi)]))])
    rs, rw = m(straight), m(wavy)
    assert rs["sinuosity_median"] == pytest.approx(1.0, abs=1e-6)
    assert rs["curvature_deg_per_km"] == pytest.approx(0.0, abs=1e-6)
    # arc length of 60 sin(4 pi x / 1000) over 1 km is 1.1297 km (numeric integral)
    assert rw["sinuosity_median"] == pytest.approx(1.1297, abs=0.005)
    assert rw["curvature_deg_per_km"] > 100.0


def test_class_shares_and_lengths():
    e = [M.Edge(np.array([[0.0, 100.0], [1000.0, 100.0]]), "S1100"), M.Edge(np.array([[0.0, 500.0], [1000.0, 500.0]]), "S1400"),
         M.Edge(np.array([[0.0, 700.0], [500.0, 700.0]]), "S1400"), M.Edge(np.array([[0.0, 900.0], [500.0, 900.0]]), "S1730")]
    r = m(M.snap_ids(e))
    assert r["class_share"]["S1100"] == pytest.approx(1000 / 2500, abs=1e-6)  # the alley is not in the network
    assert r["class_share"]["S1400"] == pytest.approx(1500 / 2500, abs=1e-6)
    assert r["road_km_per_km2_by_class"]["S1730"] == pytest.approx(0.5, abs=1e-6)


def test_bridge_runs_join_connected_edges():
    e = M.snap_ids([M.Edge(np.array([[0.0, 500.0], [300.0, 500.0]]), "S1200", True), M.Edge(np.array([[300.0, 500.0], [400.0, 500.0]]), "S1200", True),
                    M.Edge(np.array([[400.0, 500.0], [900.0, 500.0]]), "S1200", False), M.Edge(np.array([[100.0, 800.0], [200.0, 800.0]]), "S1200", True)])
    r = M.bridge_stats(e, TILE, lambda x, y: (x > 100) & (x < 400))
    assert r["bridge_runs"] == 2
    assert r["bridge_km"] == pytest.approx(0.5, abs=1e-6)
    assert r["bridge_lengths_m"] == [100.0, 400.0]  # a 300 m + 100 m run and the 100 m deck on its own
    assert r["road_km_over_water"] == pytest.approx(0.4, abs=0.03)


def _plane(slope, direction_deg, n=200, res=10.0):
    """A DEM tile (1 km + margin) tilted `slope` (rise/run) towards `direction_deg` (compass, downhill to the east = 90)."""
    xs = (np.arange(n) + 0.5) * res - 500.0
    ys = 2000.0 - 500.0 - (np.arange(n) + 0.5) * res
    xx, yy = np.meshgrid(xs, ys)
    d = math.radians(direction_deg)
    return slope * (xx * math.sin(d) + yy * math.cos(d)), -500.0, 1500.0, res


def test_road_down_the_fall_line_has_the_terrain_grade():
    dem, xo, yo, res = _plane(0.10, 90.0)  # rises 10% towards the east
    e = M.snap_ids([M.Edge(np.array([[0.0, 500.0], [1000.0, 500.0]]), "S1400")])  # runs east, straight up the slope
    g = M.grade_stats(e, TILE, dem, xo, yo, res)
    assert g["road_grade_pct_median"] == pytest.approx(10.0, abs=0.3)
    assert g["slope_at_roads_pct_median"] == pytest.approx(10.0, abs=0.3)
    assert g["contour_cos_mean"] == pytest.approx(1.0, abs=0.02)


def test_road_along_a_contour_has_no_grade():
    dem, xo, yo, res = _plane(0.10, 90.0)
    e = M.snap_ids([M.Edge(np.array([[500.0, 0.0], [500.0, 1000.0]]), "S1400")])  # runs north, along the contour
    g = M.grade_stats(e, TILE, dem, xo, yo, res)
    assert g["road_grade_pct_median"] == pytest.approx(0.0, abs=0.3)
    assert g["slope_at_roads_pct_median"] == pytest.approx(10.0, abs=0.3)
    assert g["contour_cos_mean"] < 0.05
    assert g["grade_over_slope"] < 0.05


def test_grade_ignores_bridge_decks():
    dem, xo, yo, res = _plane(0.10, 90.0)
    e = M.snap_ids([M.Edge(np.array([[0.0, 500.0], [1000.0, 500.0]]), "S1400", True)])
    assert M.grade_stats(e, TILE, dem, xo, yo, res)["road_grade_pct_median"] is None


def test_only_parallel_roads_give_spacing():
    e = M.snap_ids([M.Edge(np.array([[0.0, 500.0], [900.0, 500.0]])), M.Edge(np.array([[0.0, 600.0], [400.0, 1000.0]]))])  # 45 degrees apart
    assert m(e)["parallel_spacing_m"] == []
